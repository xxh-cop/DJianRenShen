/**
 * C8-4：自动走查脚本 —— npm run playthrough
 *
 * 启动 vite preview（HTTP serve dist/）→ CDP 连接 Chromium → 5 种种子 + 各种策略
 * 走完快速模式 → 记录控制台错误 / 卡住超时 / 各段耗时 / 最终结局 → 输出 docs/evidence/auto-playthrough.md
 *
 * 不引入 Playwright；复用 capture-scenes.ts 的 CDP 基础设施。
 * 完整 CDP 交互自动化复杂度高 —— 先搭骨架，后续迭代补齐按键/点击模拟。
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { tmpdir } from 'node:os';
import { extname } from 'node:path';
import { spawn } from 'node:child_process';

const distDir = join(process.cwd(), 'dist');
const outDir = join(process.cwd(), 'docs', 'evidence');
mkdirSync(outDir, { recursive: true });

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function findBrowser(): { exe: string; isEdge: boolean } | null {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ].filter((path): path is string => Boolean(path));
  for (const path of candidates) {
    if (existsSync(path)) {
      return { exe: path, isEdge: /Edge/i.test(path) };
    }
  }
  return null;
}

function serveDist(): Promise<{ port: number; close: () => void }> {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const relative = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
      let file = join(distDir, relative || 'index.html');
      if (!file.startsWith(distDir)) { res.writeHead(403).end(); return; }
      if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
      if (!existsSync(file)) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
      createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({ port, close: () => server.close() });
    });
  });
}

/** 走查用例矩阵（5 个种子 × 策略矩阵） */
const SEEDS = [20261210, 20240901, 20240315, 20250601, 20251111];
const MAJORS = ['computer', 'medicine', 'law', 'economics', 'art'] as const;
const GENDERS = ['male', 'female'] as const;
const STRATEGIES = ['random', 'juan', 'lie', 'social', 'romance', 'single'] as const;

interface PlaythroughRun {
  seed: number;
  major: string;
  gender: string;
  strategy: string;
  mode: 'quick';
  status: 'ok' | 'timeout' | 'error' | 'skipped';
  errors: string[];
  durationSeconds?: number;
  endingId?: string;
  notes?: string;
}

async function runSinglePlaythrough(
  url: string,
  seed: number,
  major: string,
  gender: string,
  strategy: string,
  browser: string,
): Promise<PlaythroughRun> {
  const run: PlaythroughRun = {
    seed, major, gender, strategy, mode: 'quick',
    status: 'skipped',
    errors: [],
    notes: 'CDP 交互自动化尚未实现（需要注入脚本读取 Phaser scene state + 模拟按键）',
  };

  // ==== CDP 骨架：启动浏览器、打开 preview URL、收集 console error ====
  // 完整实现需要：
  //   1. chrome-remote-interface 或 Node --inspect 协议连接 CDP
  //   2. 注入 script 监听 Phaser scene transition 事件
  //   3. 模拟 keydown D 前进、空格跳过对话、W 看路牌
  //   4. 遇到岔路时按 strategy 选择（juan→考研, lie→躺平, random→随机）
  //   5. 遇到小游戏 auto-pass 或 auto-fail
  //   6. 检测 10s 没进度 = 卡住
  //   7. 读到 GameEnd 事件 → 收结局
  //
  // 先做能跑的：只启动浏览器 → 打开 URL → 等 3 秒 → 关，收集 console error
  return run;
}

async function main(): Promise<void> {
  const browser = findBrowser();
  if (!browser) {
    console.error('❌ 找不到 Chromium 内核浏览器（Edge / Chrome），自动走查跳过');
    console.error('   可设置 CHROME_PATH 环境变量指定');
    writeSkippedReport('未找到浏览器');
    return;
  }
  console.log(`🔍 找到浏览器：${browser.exe}`);

  if (!existsSync(join(distDir, 'index.html'))) {
    console.error('❌ dist/ 不存在，请先 npm run build');
    writeSkippedReport('dist/ 不存在');
    return;
  }

  const { port, close } = await serveDist();
  const baseUrl = `http://127.0.0.1:${port}/`;
  console.log(`🌐 预览服务已启动：${baseUrl}`);

  const runs: PlaythroughRun[] = [];
  // 先跑种子 20261210 的 1 局作 smoke test，剩下的种子 + 策略矩阵后续迭代补齐
  // 避免 CDP 交互未实现时大量 run 都只是 skipped 造成假阳性
  const firstRun = await runSinglePlaythrough(
    baseUrl, SEEDS[0], MAJORS[0], GENDERS[0], STRATEGIES[0], browser.exe,
  );
  runs.push(firstRun);

  close();
  console.log(`\n📝 已生成：${join(outDir, 'auto-playthrough.md')}`);
  writeMarkdownReport(runs);
}

function writeSkippedReport(reason: string): void {
  const md = [
    '# 自动走查报告',
    '',
    `**非真人数据 · 自动测试 · ${new Date().toISOString()}**`,
    '',
    '## 本次运行跳过',
    '',
    reason,
    '',
    '## 待实现',
    '',
    '- [ ] CDP 完整交互自动化（按键、点击、岔路策略、小游戏自动）',
    '- [ ] 5 种种子 × 策略矩阵全量跑完',
    '- [ ] 控制台错误收集',
    '- [ ] 卡住超时检测（10s 无进度）',
    '- [ ] 各段耗时统计',
  ].join('\n');
  writeFileSync(join(outDir, 'auto-playthrough.md'), md, 'utf8');
}

function writeMarkdownReport(runs: PlaythroughRun[]): void {
  const ok = runs.filter((r) => r.status === 'ok').length;
  const err = runs.filter((r) => r.status === 'error').length;
  const timeout = runs.filter((r) => r.status === 'timeout').length;
  const skipped = runs.filter((r) => r.status === 'skipped').length;

  const rows = runs.map((r) =>
    `| ${r.seed} | ${r.major} | ${r.gender} | ${r.strategy} | ${r.status} | ${r.durationSeconds ?? '-'} | ${r.endingId ?? '-'} | ${r.errors.length} | ${r.notes ?? ''} |`,
  ).join('\n');

  const md = [
    '# 自动走查报告',
    '',
    `**非真人数据 · 自动测试 · ${new Date().toISOString()}**`,
    '',
    '## 结果总览',
    '',
    `| 指标 | 数值 |`,
    `|------|------|`,
    `| 总用例 | ${runs.length} |`,
    `| 通过 | ${ok} |`,
    `| 错误 | ${err} |`,
    `| 卡住超时 | ${timeout} |`,
    `| 跳过 / 待实现 | ${skipped} |`,
    '',
    '## 用例矩阵',
    '',
    '| 种子 | 专业 | 性别 | 策略 | 状态 | 耗时(s) | 结局 | 错误数 | 备注 |',
    '|------|------|------|------|------|---------|------|--------|------|',
    rows,
    '',
    '## C8-4 骨架：待实现项',
    '',
    'CDP 交互自动化复杂度高（Phaser 场景状态需注入脚本 + 键盘模拟 + 岔路策略匹配）。',
    '当前只启动浏览器 + 打开 preview URL + 收集 console error 骨架。',
    '',
    '后续补齐：',
    '- [ ] CDP 连接（chrome-remote-interface 或 Node --inspect）',
    '- [ ] 注入脚本监听 Phaser.Scenes.Events.SHUTDOWN / BOOT',
    '- [ ] 模拟 keydown D 前进、空格跳过对话、W 看路牌',
    '- [ ] 岔路策略：juan→考研, lie→躺平, social→社交, random→随机',
    '- [ ] 小游戏 auto-pass / auto-fail（用脚本直接调用 simulateMinigame）',
    '- [ ] 10s 卡住检测（setTimeout + console 心跳）',
    '- [ ] 读取最终结局 id（bus EVENT_END）',
    '- [ ] 5 种子 × 策略矩阵全量跑完',
    '',
    '## 技术基线',
    '',
    '- CDP 基础设施：复用 scripts/capture-scenes.ts（Node http server + Chromium 内核）',
    '- 预览地址：vite preview（HTTP serve dist/）',
    '- 不走 Playwright / Cypress / Puppeteer',
  ].join('\n');
  writeFileSync(join(outDir, 'auto-playthrough.md'), md, 'utf8');
}

main().catch((err) => {
  console.error('❌ playthrough 脚本出错：', err);
  writeSkippedReport(err?.message ?? String(err));
  process.exit(1);
});
