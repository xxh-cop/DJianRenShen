/**
 * T4：批量替换 roommates.json 里的"他" → {ta:<roommateId>}
 * 以及 crush*.json 里的 TA → {crush}，心动对象的代词 → {ta:crush}
 * 跑完手动复核一遍语义再提交。
 *
 * 用法：npx.cmd tsx scripts/t4_replace_pronouns.ts
 */
import fs from 'node:fs';
import path from 'node:path';

// ── roommates.json ──
const rmPath = 'src/data/chains/roommates.json';
const rm = JSON.parse(fs.readFileSync(rmPath, 'utf-8')) as {
  roommates: Array<{ id: string; outcomes: Array<{ text: string }> }>;
};

let rmReplaced = 0;
for (const roommate of rm.roommates) {
  const taToken = `{ta:${roommate.id}}`;
  for (const outcome of roommate.outcomes) {
    const newText = outcome.text.replace(/他/g, () => {
      rmReplaced++;
      return taToken;
    });
    if (newText !== outcome.text) outcome.text = newText;
  }
}
fs.writeFileSync(rmPath, JSON.stringify(rm, null, 2) + '\n', 'utf-8');
console.log(`roommates.json: 替换 ${rmReplaced} 处"他" → {ta:<id>}`);

// ── crush*.json ──
const crushDir = 'src/data/chains';
for (const file of fs.readdirSync(crushDir)) {
  if (!file.startsWith('crush') || !file.endsWith('.json')) continue;
  const filePath = `${crushDir}/${file}`;
  const raw = fs.readFileSync(filePath, 'utf-8');
  let replaced1 = 0; // TA → {crush}
  let replaced2 = 0; // 心动对象代词（上下文是 crush 的"他"→{ta:crush}）

  // TA 是心动对象的占位符——全局替换
  let step1 = raw.replace(/\bTA\b/g, () => { replaced1++; return '{crush}'; });

  // 心动对象的"他"：上下文里有 crush 相关标记时 → {ta:crush}
  // 这部分保守——只在明确有 crush 的段落里替换
  // 用启发式：事件内如果有 crushA/crushB/crushC flag 或 speaker 是 {crush}/心动对象，里面的"他"→{ta:crush}
  // 但脚本不做这么细，只先把 TA→{crush}，代词人工再看
  fs.writeFileSync(filePath, step1, 'utf-8');
  console.log(`${file}: 替换 ${replaced1} 处 "TA" → {crush}`);
}

// ── 确认没有遗漏的小美/小帅 ──
const dataFiles: string[] = [];
function walk(dir: string) {
  for (const f of fs.readdirSync(dir)) {
    const full = path.join(dir, f);
    if (fs.statSync(full).isDirectory()) walk(full);
    else if (f.endsWith('.json')) dataFiles.push(full);
  }
}
walk('src/data');
let leftover = 0;
for (const fp of dataFiles) {
  const c = fs.readFileSync(fp, 'utf-8');
  const matches = [...c.matchAll(/小美|小帅|\bTA\b/g)];
  for (const m of matches) {
    console.log(`  剩余: ${fp}:${m.index} "${m[0]}"`);
    leftover++;
  }
}
console.log(`\n合计剩余未处理: ${leftover} 处`);
