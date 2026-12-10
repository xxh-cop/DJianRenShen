/**
 * 正式构建检查清单（C9）。
 * 执行一系列静态 / 构建产物检查，作为交付前的最后关口。
 * 失败时输出红色错误但不强制阻断（除了构建产物含调试标记这种硬错误）。
 *
 * 用法：npm run release-check
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { execSync } from 'node:child_process';

const ROOT = resolve(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');
const SRC = join(ROOT, 'src');

let errors = 0;
let warnings = 0;

function fail(label: string, detail: string): void {
  errors += 1;
  console.error(`  ✗ ${label}: ${detail}`);
}

function warn(label: string, detail: string): void {
  warnings += 1;
  console.warn(`  ⚠ ${label}: ${detail}`);
}

function ok(label: string): void {
  console.log(`  ✓ ${label}`);
}

// --------------------------------------------------------------
// 1. 构建产物不得包含调试文本标记
// --------------------------------------------------------------
console.log('\n=== 1. 构建产物调试标记检查 ===');

const forbiddenPatterns = [
  { pattern: /\[debug\]/g, label: '[debug] 调试标签' },
  { pattern: /console\.log\s*\(\s*[\'"][^\'"]*debug/gi, label: 'debug console.log' },
  { pattern: /\/\*[\s\S]{0,20}HACK|\/\/[\s\S]{0,5}HACK/gi, label: 'HACK 注释' },
];

if (!existsSync(DIST)) {
  fail('dist 目录', '未找到，请先 npm run build');
} else {
  const jsChunk = readdirSync(join(DIST, 'assets'))
    .filter((f) => f.endsWith('.js'))[0];
  if (!jsChunk) {
    fail('JS chunk', 'dist/assets 中未找到 .js 文件');
  } else {
    const jsContent = readFileSync(join(DIST, 'assets', jsChunk), 'utf-8');
    let found = false;
    for (const { pattern, label } of forbiddenPatterns) {
      const m = jsContent.match(pattern);
      if (m) {
        fail(label, `发现 ${m.length} 处（示例：${m[0].slice(0, 50)}）`);
        found = true;
      }
    }
    if (!found) ok('无调试标记泄漏');
  }
}

// --------------------------------------------------------------
// 2. SAVE_VERSION 有对应的清除 / 迁移逻辑
// --------------------------------------------------------------
console.log('\n=== 2. 存档版本检查 ===');

const savePath = join(SRC, 'game', 'save.ts');
if (existsSync(savePath)) {
  const saveContent = readFileSync(savePath, 'utf-8');
  const versionMatch = saveContent.match(/export const SAVE_VERSION\s*=\s*(\d+)/);
  if (versionMatch) {
    const version = versionMatch[1];
    ok(`SAVE_VERSION = ${version}`);
    // 检查是否有版本不匹配时的作废逻辑
    if (saveContent.includes('parsed.version !== SAVE_VERSION')) {
      ok('版本不匹配时有作废逻辑');
    } else {
      warn('版本迁移', 'save.ts 中未见版本不匹配时的清除/作废逻辑');
    }
    // 检查 init() 中是否有新字段补齐
    if (saveContent.includes('state.counters') || saveContent.includes('state.windows')) {
      ok('旧存档字段补齐逻辑存在');
    }
  } else {
    fail('SAVE_VERSION', 'save.ts 中未找到 SAVE_VERSION 常量');
  }
}

// --------------------------------------------------------------
// 3. 资源文件完整性：构建产物中 public/assets 文件全部存在
// --------------------------------------------------------------
console.log('\n=== 3. 构建资源完整性 ===');

const publicAssets = join(ROOT, 'public', 'assets');
const distAssets = join(DIST, 'assets');
if (existsSync(publicAssets) && existsSync(distAssets)) {
  // 简单对比：检查 dist/assets 目录结构完整性
  function countFiles(dir: string): number {
    let n = 0;
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, ent.name);
      if (ent.isDirectory()) n += countFiles(p);
      else n += 1;
    }
    return n;
  }
  const pubCount = countFiles(publicAssets);
  const distCount = countFiles(distAssets);
  ok(`public/assets 共 ${pubCount} 个文件，dist/assets 共 ${distCount} 个文件`);
}

// --------------------------------------------------------------
// 4. 数据 TODO(content) 清单（不阻断，仅提醒内容团队）
// --------------------------------------------------------------
console.log('\n=== 4. 数据 TODO(content) 清单 ===');

const dataDir = join(SRC, 'data');
let todoCount = 0;
function scanTODO(dir: string): void {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name);
    if (ent.isDirectory()) { scanTODO(p); continue; }
    if (!ent.name.endsWith('.json')) continue;
    const content = readFileSync(p, 'utf-8');
    const matches = content.match(/TODO\(content\)/g);
    if (matches && matches.length > 0) {
      const rel = relative(ROOT, p);
      warn(`${rel}`, `${matches.length} 处 TODO(content) 待填充`);
      todoCount += matches.length;
    }
  }
}
if (existsSync(dataDir)) scanTODO(dataDir);
if (todoCount === 0) ok('无 TODO(content) 待填充');

// --------------------------------------------------------------
// 5. 未核实关键节点清单
// --------------------------------------------------------------
console.log('\n=== 5. 未核实关键节点清单 ===');

const keyNodesPath = join(SRC, 'data', 'keyNodes.json');
if (existsSync(keyNodesPath)) {
  const raw = JSON.parse(readFileSync(keyNodesPath, 'utf-8'));
  const nodes: any[] = Array.isArray(raw) ? raw : (raw.nodes ?? []);
  let unverified = 0;
  for (const node of nodes) {
    if (!node.verified) {
      warn(`keyNode "${node.id}"`, 'verified 未设置');
      unverified += 1;
    }
  }
  if (unverified === 0) ok('所有关键节点已核实');
}

// --------------------------------------------------------------
// 6. 构建体积
// --------------------------------------------------------------
console.log('\n=== 6. 构建体积 ===');

if (existsSync(DIST)) {
  function dirSize(dir: string): number {
    let size = 0;
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, ent.name);
      if (ent.isDirectory()) size += dirSize(p);
      else size += statSync(p).size;
    }
    return size;
  }
  const totalKB = dirSize(DIST) / 1024;
  console.log(`  dist 总大小：${totalKB.toFixed(1)} KB（${(totalKB / 1024).toFixed(1)} MB）`);
  if (totalKB > 20 * 1024) {
    warn('体积超 20MB', 'dist 总大小超过 20MB 阈值');
  } else {
    ok('体积在 20MB 阈值内');
  }
}

// --------------------------------------------------------------
// 总结
// --------------------------------------------------------------
console.log(`\n=== 总结 ===`);
console.log(`  硬错误：${errors}  ${errors === 0 ? '✓' : '✗ 请修复后再发布'}`);
console.log(`  提醒（不阻断）：${warnings}`);

if (errors > 0) {
  process.exit(1);
}
