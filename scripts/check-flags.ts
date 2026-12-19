/**
 * T4：flag 一致性检查——设置但从未读取 / 读取但从未设置。
 * 同时扫描 JSON 数据文件 和 TypeScript 源码。
 * 默认只报告，--strict 才阻断。
 */
import fs from 'node:fs';
import path from 'node:path';

// 白名单：
//   1) 流程控制 / 开局签 / 分支标记 / 达成标记（本身就是终点标记，不一定要读）
//   2) 里程碑标记（xxx_done / xxx_entered / xxx_start 等——纯统计）
//   3) 运行时代码会读但脚本暂时扫不到的特殊 key
const WHITELIST: ReadonlySet<string> = new Set([
  // 1) 流程控制
  'sign_中签',
  'branch_study', 'branch_job', 'branch_civil', 'branch_free',
  'dorm_greeting_done', 'orientation_done',
  // 2) 室友线达成标记
  'roommate_juan_close', 'roommate_chen_close', 'roommate_lin_close',
  'roommate_juan_apart', 'roommate_chen_apart', 'roommate_lin_apart',
  // 3) 心动线达成标记
  'crushA_together', 'crushB_together', 'crushC_together',
  'crushA_friend', 'crushB_friend', 'crushC_friend',
  'crushA_pursuing', 'crushB_pursuing', 'crushC_pursuing',
  'crushA_lost', 'crushB_lost', 'crushC_lost',
]);

// 里程碑 flag 后缀：xxx_done / xxx_entered / xxx_start / xxx_seed / xxx_launched 等
// 这些本身就是"走到了这一步"的纯日志标记
const MILESTONE_SUFFIXES = [
  '_done', '_entered', '_start', '_started', '_seed', '_launched',
  '_picked', '_handled', '_published', '_merged', '_grad',
  '_graduation', '_portfolio_start', '_portfolio_done', '_portfolio',
  '_taken', // T8：机会系统固定标记 opt_xxx_taken，运行时代码 push，checkFlags 扫不到
];

function isMilestoneFlag(flag: string): boolean {
  return MILESTONE_SUFFIXES.some((s) => flag.endsWith(s));
}

const DATA_DIRS = ['src/data'];
const SRC_DIRS = ['src'];

function walkFiles(dir: string, out: string[], exts: string[]): void {
  if (!fs.existsSync(dir)) return;
  for (const f of fs.readdirSync(dir)) {
    const full = path.join(dir, f);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) walkFiles(full, out, exts);
    else if (exts.some((e) => full.endsWith(e))) out.push(full);
  }
}

interface FlagMap { flags: Map<string, string[]>; }

function add(map: Map<string, string[]>, key: string, loc: string): void {
  if (!map.has(key)) map.set(key, []);
  map.get(key)!.push(loc);
}

// ── JSON 扫描 ──

function scanJson(): { setFlags: Map<string, string[]>; readFlags: Map<string, string[]> } {
  const setFlags = new Map<string, string[]>();
  const readFlags = new Map<string, string[]>();
  const files: string[] = [];
  walkFiles('src/data', files, ['.json']);

  for (const filePath of files) {
    const rel = path.relative(process.cwd(), filePath).replace(/\\/g, '/');
    try {
      const json = JSON.parse(fs.readFileSync(filePath, 'utf-8'));

      // T8：opportunities.json 里每个 id 都会被运行时代码设成 flag
      // （opportunities.ts tryTakeOpportunity → changes.push({ key: `flag:${o.id}`, value: true }))
      // checkFlags 扫不到这个动态 push，这里手动补
      if (rel.endsWith('opportunities.json')) {
        const list = json.opportunities ?? [];
        for (const o of list) {
          if (o.id) add(setFlags, o.id, `${rel}.opportunities[].id (运行时 flag 推送)`);
        }
      }

      walkJson(json, (v, ctx) => {
        const loc = rel + ctx.location;
        // traits.json 里的 flags 数组是 setup 层面的设置（玩家抽到该 trait 就会设置这些 flag）
        const isTraitFlags = rel.includes('traits.json');

        if ((ctx.lastKey === 'flag' || ctx.lastKey === 'flags') && typeof v === 'string') {
          if (isTraitFlags || isEffectCtx(ctx.location)) add(setFlags, v, loc);
          else if (isConditionCtx(ctx.location)) add(readFlags, v, loc);
        }
        if ((ctx.lastKey === 'flag' || ctx.lastKey === 'flags') && Array.isArray(v)) {
          for (const f of v) if (typeof f === 'string') {
            if (isTraitFlags || isEffectCtx(ctx.location)) add(setFlags, f, loc);
            else if (isConditionCtx(ctx.location)) add(readFlags, f, loc);
          }
        }
        if (ctx.lastKey === 'clearFlag' && typeof v === 'string') add(setFlags, v, loc + '(clearFlag)');
        if (ctx.lastKey === 'clearFlag' && Array.isArray(v)) {
          for (const f of v) if (typeof f === 'string') add(setFlags, f, loc + '(clearFlag)');
        }
        // T8：opportunities.json unlocks 数组也是运行时设 flag 的来源
        if (ctx.lastKey === 'unlocks' && Array.isArray(v)) {
          for (const f of v) if (typeof f === 'string') add(setFlags, f, loc + '(unlocks)');
        }
      });
    } catch { /* skip */ }
  }
  return { setFlags, readFlags };
}

function walkJson(node: unknown, cb: (v: unknown, ctx: { lastKey: string; location: string }) => void, loc = ''): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { node.forEach((v, i) => walkJson(v, cb, `${loc}[${i}]`)); return; }
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    cb(v, { lastKey: k, location: `${loc}.${k}` });
    if (v && typeof v === 'object') walkJson(v, cb, `${loc}.${k}`);
  }
}

function isEffectCtx(loc: string): boolean {
  // 面试评级里的 flag 也是「达成即设置」的标记
  return /\.effect(\b|\.)/.test(loc) || /\.grades\./.test(loc);
}
function isConditionCtx(loc: string): boolean {
  return /\.require(\b|\.)/.test(loc)
    || /\.when(\b|\.)/.test(loc)
    || /\.trigger(\b|\.)/.test(loc)
    || /\.condition(\b|\.)/.test(loc)
    || /\.quickCondition(\b|\.)/.test(loc);
}

// ── TypeScript 扫描：flags.includes('xxx') ──

function scanTs(): Map<string, string[]> {
  const readFlags = new Map<string, string[]>();
  const files: string[] = [];
  walkFiles('src', files, ['.ts', '.tsx']);
  for (const filePath of files) {
    const rel = path.relative(process.cwd(), filePath).replace(/\\/g, '/');
    const c = fs.readFileSync(filePath, 'utf-8');
    for (const m of c.matchAll(/flags\??\.includes\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      add(readFlags, m[1], rel);
    }
  }
  return readFlags;
}

/** TS 里通过 effect 对象设置的 flag（如小游戏结果 flag: ['graduate_exam_pass']） */
function scanTsSetFlags(): Map<string, string[]> {
  const setFlags = new Map<string, string[]>();
  const files: string[] = [];
  walkFiles('src', files, ['.ts', '.tsx']);
  for (const filePath of files) {
    const rel = path.relative(process.cwd(), filePath).replace(/\\/g, '/');
    const c = fs.readFileSync(filePath, 'utf-8');
    for (const m of c.matchAll(/flag:\s*\[([^\]]*)\]/g)) {
      for (const s of m[1].matchAll(/['"]([^'"]+)['"]/g)) add(setFlags, s[1], rel);
    }
    for (const m of c.matchAll(/flag:\s*['"]([^'"]+)['"]/g)) add(setFlags, m[1], rel);
  }
  return setFlags;
}

// ── 主 ──

export function checkFlags(opts: { strict?: boolean } = {}): number {
  const jsonRes = scanJson();
  const tsRead = scanTs();
  for (const [k, v] of scanTsSetFlags()) add(jsonRes.setFlags, k, v.join(', '));

  // 合并读取集合
  const allRead = jsonRes.readFlags;
  for (const [k, v] of tsRead) add(allRead, k, v.join(', '));

  const strict = opts.strict ?? process.argv.includes('--strict');

  const setKeys = [...jsonRes.setFlags.keys()].filter((k) => !WHITELIST.has(k) && !isMilestoneFlag(k));
  const readKeys = [...allRead.keys()].filter((k) => !WHITELIST.has(k) && !isMilestoneFlag(k));

  const unusedSet = setKeys.filter((k) => !allRead.has(k)).sort();
  const orphanRead = readKeys.filter((k) => !jsonRes.setFlags.has(k)).sort();

  console.log(`\n=== Flag 一致性检查 ===`);
  console.log(`JSON 设置: ${jsonRes.setFlags.size} 个，JSON 条件读取: ${jsonRes.readFlags.size} 个，TS flags.includes 读取: ${tsRead.size} 个`);
  console.log(`白名单: ${WHITELIST.size} 个，里程碑后缀跳过: ${MILESTONE_SUFFIXES.length} 种`);

  if (unusedSet.length > 0) {
    console.log(`\n⚠ 设置但从未被条件或代码读取（${unusedSet.length} 个）：`);
    for (const flag of unusedSet) {
      const locs = jsonRes.setFlags.get(flag)!.slice(0, 2).join('; ');
      console.log(`  ${flag}  ← ${locs}`);
    }
  }

  if (orphanRead.length > 0) {
    console.log(`\n⚠ 条件/代码读取但从未被数据设置（${orphanRead.length} 个）：`);
    for (const flag of orphanRead) {
      const locs = allRead.get(flag)!.slice(0, 2).join('; ');
      console.log(`  ${flag}  ← 读取于 ${locs}`);
    }
  }

  if (unusedSet.length === 0 && orphanRead.length === 0) {
    console.log(`\n✅ 所有 flag 一致性检查通过`);
    return 0;
  }

  if (strict) {
    // 步骤 6：只阻断"读未设置"（真正危险——引用了不存在的 flag）
    // "设置未读"只是铺垫 flag，剧情 effect 本身有意义，不阻断
    if (orphanRead.length > 0) {
      console.error(`\n❌ flag 一致性检查失败（读未设置 ${orphanRead.length}）`);
      return 1;
    }
    if (unusedSet.length > 0) {
      console.log(`\n⚠ 设置未读 ${unusedSet.length} 个（铺垫 flag，C3~C5 剧情填充后会被读）`);
    }
    return 0;
  }

  console.log(`\n⚠ flag 一致性发现 ${unusedSet.length + orphanRead.length} 处问题（默认只报告，加 --strict 可阻断）`);
  return 0;
}

// 直接执行时用默认 strict=false
if (import.meta.url === `file://${process.argv[1]}`) {
  process.exit(checkFlags());
}
