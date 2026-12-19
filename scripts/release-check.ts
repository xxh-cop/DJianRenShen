/**
 * 正式构建检查清单（C9 / F1）。
 *
 * 用法：
 *   npm run release-check            # 默认：warnings 只提醒，不阻断
 *   npm run release-check -- --strict  # --strict：任何 warning 都当 error 处理
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');
const SRC = join(ROOT, 'src');
const SCRIPTS = join(ROOT, 'scripts');

const STRICT = process.argv.includes('--strict');

let errors = 0;
let warnings = 0;

function fail(label: string, detail: string): void {
  errors += 1;
  console.error(`  ✗ ${label}: ${detail}`);
}

function warn(label: string, detail: string): void {
  if (STRICT) {
    errors += 1;
    console.error(`  ✗ ${label} (--strict): ${detail}`);
  } else {
    warnings += 1;
    console.warn(`  ⚠ ${label}: ${detail}`);
  }
}

function ok(label: string): void {
  console.log(`  ✓ ${label}`);
}

function walkDir(dir: string, fn: (filePath: string, rel: string) => void): void {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name);
    const rel = relative(ROOT, p);
    if (ent.isDirectory()) walkDir(p, fn);
    else fn(p, rel);
  }
}

// --------------------------------------------------------------
// 1. 构建产物不得包含调试标记
// --------------------------------------------------------------
console.log('\n=== 1. 构建产物调试标记检查 ===');

const forbiddenPatterns = [
  { pattern: /\[debug\]/g, label: '[debug] 调试标签' },
  { pattern: /console\.log\s*\(\s*[\'"][^\'"]*debug/gi, label: 'debug console.log' },
  { pattern: /\/\*[\s\S]{0,20}HACK|\/\/[\s\S]{0,5}HACK/gi, label: 'HACK 注释' },
  { pattern: /__dkeyTest/g, label: 'testHooks 泄漏（__dkeyTest）' },
];

if (!existsSync(DIST)) {
  fail('dist 目录', '未找到，请先 npm run build');
} else {
  const jsChunks = readdirSync(join(DIST, 'assets')).filter((f) => f.endsWith('.js'));
  if (jsChunks.length === 0) {
    fail('JS chunk', 'dist/assets 中未找到 .js 文件');
  } else {
    let found = false;
    for (const jsChunk of jsChunks) {
      const jsContent = readFileSync(join(DIST, 'assets', jsChunk), 'utf-8');
      for (const { pattern, label } of forbiddenPatterns) {
        const m = jsContent.match(pattern);
        if (m) {
          fail(label, `${jsChunk} 发现 ${m.length} 处（示例：${m[0].slice(0, 50)}）`);
          found = true;
        }
      }
    }
    if (!found) ok(`无调试标记泄漏（检查 ${jsChunks.length} 个 JS chunk）`);
  }
}

// --------------------------------------------------------------
// 2. SAVE_VERSION 检查
// --------------------------------------------------------------
console.log('\n=== 2. 存档版本检查 ===');

const savePath = join(SRC, 'game', 'save.ts');
if (existsSync(savePath)) {
  const saveContent = readFileSync(savePath, 'utf-8');
  const versionMatch = saveContent.match(/export const SAVE_VERSION\s*=\s*(\d+)/);
  if (versionMatch) {
    ok(`SAVE_VERSION = ${versionMatch[1]}`);
    if (saveContent.includes('parsed.version !== SAVE_VERSION')) ok('版本不匹配时有作废逻辑');
    else warn('版本迁移', 'save.ts 中未见版本不匹配时的清除/作废逻辑');
    if (saveContent.includes('state.counters') || saveContent.includes('state.windows')) ok('旧存档字段补齐逻辑存在');
  } else {
    fail('SAVE_VERSION', 'save.ts 中未找到 SAVE_VERSION 常量');
  }
}

// --------------------------------------------------------------
// 3. 未接入 npm test 的 test-*.ts（B47）
// --------------------------------------------------------------
console.log('\n=== 3. test-*.ts 接入检查 ===');

const pkgRaw = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8'));
const pkgTestScript: string = pkgRaw.scripts?.test ?? '';
const pkgTestDeps = new Set<string>();
// 从主 test 里拆出各个 test:xxx 子项
const allTestScripts = Object.keys(pkgRaw.scripts || {}).filter((k) => k.startsWith('test:'));
for (const key of allTestScripts) pkgTestDeps.add(key);
// 主 test 里引用的所有 test:xxx
const mainRefs = pkgTestScript.match(/test:\w+/g) || [];
for (const r of mainRefs) pkgTestDeps.add(r);
// 从每个 test:xxx 的命令中再拆出 script 引用（比如 test:scenery 依赖 test-art-validation 已在其命令里）

const testFiles = new Set<string>();
if (existsSync(SCRIPTS)) {
  for (const f of readdirSync(SCRIPTS).filter((x) => x.endsWith('.ts') && x.startsWith('test-'))) {
    const base = f.replace(/^test-/, '').replace(/\.ts$/, '');
    testFiles.add(base);
  }
}

const missing = [...testFiles].filter((b) => !pkgTestDeps.has(`test:${b}`));
if (missing.length === 0) ok('所有 test-*.ts 都已接入 npm test');
else {
  fail(`未接入的 test-*.ts（${missing.length} 个）`, missing.map((m) => `test-${m}.ts`).join(', '));
}

// --------------------------------------------------------------
// 4. 构建产物中的玩家可见占位文本（B49）
//    只抓玩家直接能看到的。data JSON 里的 TODO/example 是
//    待填充数据，由 sanitizeVisibleText() 过滤掉。
// --------------------------------------------------------------
console.log('\n=== 4. 构建产物可见占位文本检查 ===');

if (existsSync(DIST)) {
  let leak = 0;
  walkDir(DIST, (_f, rel) => {
    if (!rel.endsWith('.js') && !rel.endsWith('.html') && !rel.endsWith('.css')) return;
    const content = readFileSync(join(ROOT, rel), 'utf-8');
    // 只抓 F0 明确修掉的、非 data JSON 的占位痕迹
    const dangerous: Array<[RegExp, string]> = [
      [/插画占位/g, '插画占位（B13 已关闭不应再出现）'],
      [/TODO\(content\)/g, 'TODO(content)（应该被 sanitizeVisibleText 过滤）'],
      [/TODO\(资料来源\)/g, 'TODO(资料来源)'],
      [/TODO\(目标用户\)/g, 'TODO(目标用户)'],
      [/TODO\(创作过程\)/g, 'TODO(创作过程)'],
    ];
    for (const [p, label] of dangerous) {
      const m = content.match(p);
      if (m) {
        leak++;
        warn(`${rel}`, `${label} × ${m.length}`);
      }
    }
  });
  if (leak === 0) ok('构建产物无玩家可见占位泄漏');
}

// --------------------------------------------------------------
// 5. 数据文件里的 TODO( 全变体（B49 — 扫描所有 JSON）
// --------------------------------------------------------------
console.log('\n=== 5. src/data 中 TODO( 变体清单 ===');

const dataDir = join(SRC, 'data');
let todoHits = 0;
function scanAllTODO(dir: string): void {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name);
    if (ent.isDirectory()) { scanAllTODO(p); continue; }
    if (!ent.name.endsWith('.json')) continue;
    const content = readFileSync(p, 'utf-8');
    const matches = [...content.matchAll(/TODO\(([^)]*)\)/g)];
    if (matches.length > 0) {
      const rel = relative(ROOT, p);
      // 统计并输出前 5 条
      const samples = matches.slice(0, 5).map((m) => m[0].slice(0, 30));
      warn(`${rel}`, `${matches.length} 处 TODO(…)` + (matches.length > 5 ? `；示例：${samples.join(' / ')} 等` : `；示例：${samples.join(' / ')}`));
      todoHits += matches.length;
    }
  }
}
if (existsSync(dataDir)) scanAllTODO(dataDir);
if (todoHits === 0) ok('数据文件无 TODO( 变体');

// --------------------------------------------------------------
// 6. 未核实关键节点
// --------------------------------------------------------------
console.log('\n=== 6. 未核实关键节点清单 ===');

const keyNodesPath = join(SRC, 'data', 'keyNodes.json');
if (existsSync(keyNodesPath)) {
  const raw = JSON.parse(readFileSync(keyNodesPath, 'utf-8'));
  const nodes: any[] = Array.isArray(raw) ? raw : (raw.nodes ?? []);
  let unverified = 0;
  for (const node of nodes) {
    if (!node.verified) unverified++;
  }
  // N20：关键节点允许部分未核实——报告只展示已核实部分并附说明，因此不视为发布阻断项。
  if (unverified === 0) ok('所有关键节点已核实');
  else ok(`已核实 ${nodes.length - unverified}/${nodes.length} 个关键节点（未核实的 ${unverified} 个按 N20 不导出日历/只在报告说明中提示）`);
}

// --------------------------------------------------------------
// 7. 构建体积
// --------------------------------------------------------------
console.log('\n=== 7. 构建体积 ===');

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
  if (totalKB > 20 * 1024) warn('体积超 20MB', 'dist 总大小超过 20MB 阈值');
  else ok('体积在 20MB 阈值内');
}

// --------------------------------------------------------------
// 总结
// --------------------------------------------------------------
console.log(`\n=== 总结${STRICT ? '（--strict 模式）' : ''} ===`);
console.log(`  硬错误：${errors}  ${errors === 0 ? '✓' : '✗ 请修复后再发布'}`);
console.log(`  提醒${STRICT ? '（--strict 下已转硬错误）' : '（不阻断）'}：${warnings}`);

if (errors > 0) process.exit(1);
