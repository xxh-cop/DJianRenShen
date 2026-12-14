/**
 * T4 补充：处理 roommates.json 的 events 数组 + crush.json 残留
 * 用法：npx.cmd tsx scripts/t4_replace_v2.ts
 */
import fs from 'node:fs';

const nameToId: Record<string, string> = {
  '阿卷': 'juan',
  '老陈': 'chen',
  '小林': 'lin',
};

// ── roommates.json events 数组 ──
const rmPath = 'src/data/chains/roommates.json';
const rm = JSON.parse(fs.readFileSync(rmPath, 'utf-8')) as {
  roommates: Array<{ outcomes: Array<{ text: string }> }>;
  events?: Array<{
    speaker?: string;
    text: string;
    options?: Array<{ text: string }>;
  }>;
};

let eventsReplaced = 0;
if (rm.events) {
  for (const ev of rm.events) {
    const sid = ev.speaker ? nameToId[ev.speaker] : undefined;
    if (!sid) continue;
    const token = `{ta:${sid}}`;
    // 主 text
    if (ev.text) {
      ev.text = ev.text.replace(/他/g, () => { eventsReplaced++; return token; });
    }
    // options
    if (ev.options) {
      for (const opt of ev.options) {
        if (opt.text) {
          opt.text = opt.text.replace(/他/g, () => { eventsReplaced++; return token; });
        }
      }
    }
  }
}
fs.writeFileSync(rmPath, JSON.stringify(rm, null, 2) + '\n', 'utf-8');
console.log(`roommates.json events: 替换 ${eventsReplaced} 处 "他" → {ta:<speakerId>}`);

// ── crush.json 残留 小美/小帅 ──
const cPath = 'src/data/chains/crush.json';
let c = fs.readFileSync(cPath, 'utf-8');
let nxm = 0, nxs = 0;
c = c.replace(/小美/g, () => { nxm++; return '{crush}'; });
c = c.replace(/小帅/g, () => { nxs++; return '{crush}'; });
fs.writeFileSync(cPath, c, 'utf-8');
console.log(`crush.json: 替换 小美=${nxm}, 小帅=${nxs}`);

// ── 最终确认 ──
const checkFiles: string[] = [];
function walk(dir: string) {
  for (const f of fs.readdirSync(dir)) {
    const full = `${dir}/${f}`;
    if (fs.statSync(full).isDirectory()) walk(full);
    else if (f.endsWith('.json')) checkFiles.push(full);
  }
}
walk('src/data');
let leftover = 0;
for (const fp of checkFiles) {
  const c2 = fs.readFileSync(fp, 'utf-8');
  const matches = [...c2.matchAll(/小美|小帅/)]; // TA 已经换成 {crush}
  for (const m of matches) {
    console.log(`  剩余: ${fp}:${m.index} "${m[0]}"`);
    leftover++;
  }
}
// 检查未解析占位符（开发模式报错）
for (const fp of checkFiles) {
  const c2 = fs.readFileSync(fp, 'utf-8');
  const bad = [...c2.matchAll(/\{[a-z]+(?::[a-z_]+)?\}/g)];
  // 保留 cast.json 里的定义性占位符不算，只算 data files 里的
  if (bad.length > 0 && !fp.includes('cast.json')) {
    console.log(`  ${fp}: 有 ${bad.length} 个占位符（可能已正确，会在运行时解析）`);
  }
}
console.log(`\n小美/小帅残留: ${leftover}`);
