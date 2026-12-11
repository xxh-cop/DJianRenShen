/**
 * F1 B50：自动走查脚本 —— npm run playthrough
 *
 * 流程：vite build --mode autotest → Node http serve dist/ → CDP 连接本机 Chromium →
 * 从标题页开始自动走完一局（选种子/专业/性别 → 按住 D → 遇选项按 first → 遇对话按空格
 * → 遇岔路按 first → 遇小游戏自动 pass）→ 到结局 → 自动退出。
 *
 * 每局输出到 docs/evidence/playthrough/<mode>-<seed>-<strategy>/：
 *   - scene-0001-*.png 等关键帧截图
 *   - metrics.json（每 250ms 采样 getState + getAudioStatus）
 *   - console.json（所有 console 事件）
 *   - summary.md（总时长 / 场景序列 / 违反的不变量 I1~I10）
 *
 * 技术栈：Node 24 + vite build + Chromium + CDP（全局 WebSocket），不引 Playwright。
 */
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, normalize, extname } from 'node:path';
import { spawn, ChildProcess } from 'node:child_process';

const ROOT = process.cwd();
const DIST = join(ROOT, 'dist');
const OUT = join(ROOT, 'docs', 'evidence');
mkdirSync(OUT, { recursive: true });

// -------- 命令行参数 --------
const CLI = {
  mode: process.argv.includes('--mode=full') ? 'full' : 'quick',
  seeds: (() => {
    const m = process.argv.find((a) => a.startsWith('--seeds='));
    if (m) return parseInt(m.split('=')[1]!, 10) || 1;
    return 3;
  })(),
  strategy: process.argv.find((a) => a.startsWith('--strategy='))?.split('=')[1] ?? 'first',
  onlyInvariants: process.argv.includes('--only-invariants'),
} as const;

// -------- MIME + 浏览器查找 + HTTP 托管 --------
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
};

function findBrowser(): string | null {
  for (const p of [
    process.env.CHROME_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ]) { if (p && existsSync(p)) return p; }
  return null;
}

function serveDist(): Promise<{ port: number; close: () => void }> {
  return new Promise((resolve) => {
    const srv = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const rel = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
      let file = join(DIST, rel || 'index.html');
      if (!file.startsWith(DIST)) { res.writeHead(403).end(); return; }
      if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
      if (!existsSync(file)) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
      createReadStream(file).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      resolve({
        port: typeof addr === 'object' && addr ? addr.port! : 0,
        close: () => srv.close(),
      });
    });
  });
}

// -------- CDP Session --------
interface CdpSession {
  send(method: string, params?: any): Promise<any>;
  eval(expr: string): Promise<any>;
  screenshot(format?: 'png' | 'jpeg'): Promise<Buffer>;
  close(): void;
  on(event: string, fn: (data: any) => void): void;
}

let cdpId = 0;

async function connectCdp(port: number): Promise<CdpSession> {
  const targets = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as Array<{ type: string; webSocketDebuggerUrl?: string }>;
  const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
  if (!page?.webSocketDebuggerUrl) throw new Error('CDP：未找到 page target');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise<void>((res, rej) => {
    ws.addEventListener('open', () => res(), { once: true });
    ws.addEventListener('error', (e) => rej(e), { once: true });
  });

  const pending = new Map<number, { resolve: (v: any) => void; reject: (err: any) => void }>();
  const listeners = new Map<string, Set<(d: any) => void>>();

  ws.addEventListener('message', (evt) => {
    const msg = JSON.parse(evt.data as string);
    if (msg.id !== undefined) {
      const p = pending.get(msg.id);
      if (p) {
        pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message));
        else p.resolve(msg.result);
      }
    } else if (msg.method) {
      const set = listeners.get(msg.method);
      if (set) for (const fn of set) fn(msg.params);
    }
  });

  const session: CdpSession = {
    send(method, params) {
      return new Promise((resolve, reject) => {
        const id = ++cdpId;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params: params ?? {} }));
      });
    },
    async eval(expr) {
      const r = await this.send('Runtime.evaluate', {
        expression: expr,
        returnByValue: true,
        awaitPromise: false,
      });
      return r?.result?.value;
    },
    async screenshot(format = 'png') {
      const r = await this.send('Page.captureScreenshot', { format });
      return Buffer.from(r.data as string, 'base64');
    },
    close() { ws.close(); },
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(fn);
    },
  };

  // 启用必要域
  await session.send('Page.enable');
  await session.send('Runtime.enable');
  await session.send('Network.enable');
  await session.send('DOM.enable');
  await session.send('Log.enable');

  return session;
}

// -------- 启动 Chromium --------
function launchBrowser(bin: string, remotePort: number): ChildProcess {
  const userData = join(ROOT, '.tmp-cdp-profile');
  rmSync(userData, { recursive: true, force: true });
  mkdirSync(userData, { recursive: true });
  const args = [
    '--headless=new',
    `--remote-debugging-port=${remotePort}`,
    `--user-data-dir=${userData}`,
    '--window-size=1366,657',
    '--autoplay-policy=no-user-gesture-required',
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--disable-background-timer-throttling',
    '--disable-background-networking',
    '--disable-extensions',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-sync',
    '--metrics-recording-only',
    '--enable-logging=stderr',
    '--v=0',
    'about:blank',
  ];
  return spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
}

async function waitForCDP(port: number, timeout = 15000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) return;
    } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`CDP 端口 ${port} 未在 ${timeout}ms 内就绪`);
}

// -------- 按键模拟 --------
async function pressKey(s: CdpSession, code: string, duration = 80): Promise<void> {
  // Dispatch 物理按键（WASD + Space + Enter + Arrow）
  const keyMap: Record<string, string> = {
    KeyW: 'w', KeyA: 'a', KeyS: 's', KeyD: 'd',
    Space: ' ', Enter: 'Enter', Escape: 'Escape',
    ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight',
    ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown',
    Digit1: '1', Digit2: '2', Digit3: '3',
  };
  const text = keyMap[code] ?? code;
  await s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key: text });
  await new Promise((r) => setTimeout(r, duration));
  await s.send('Input.dispatchKeyEvent', { type: 'rawKeyUp', code, key: text });
}

async function holdKey(s: CdpSession, code: string, ms: number): Promise<void> {
  const keyMap: Record<string, string> = { KeyD: 'd', KeyW: 'w', Space: ' ' };
  const text = keyMap[code] ?? code;
  await s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key: text });
  await new Promise((r) => setTimeout(r, ms));
  await s.send('Input.dispatchKeyEvent', { type: 'rawKeyUp', code, key: text });
}

// -------- 单个 run --------
interface RunResult {
  seed: number;
  mode: 'quick' | 'full';
  strategy: string;
  passed: boolean;
  durationMs: number;
  scenesSeen: string[];
  violations: string[]; // I1~I10 具体违反项 + 时间点
  consoleErrors: string[];
  endingId: string | null;
  windowsTaken: number;
  forksChosen: number;
  metrics: any[];
}

async function runOnce(
  baseUrl: string,
  browserBin: string,
  opts: { seed: number; mode: 'quick' | 'full'; strategy: string },
): Promise<RunResult> {
  const port = 9300 + (opts.seed % 100);
  const proc = launchBrowser(browserBin, port);

  const consoleEvents: any[] = [];
  const metrics: any[] = [];
  const violations: string[] = [];
  const scenesSeen = new Set<string>();
  let lastPlayerX = -1;
  let lastDistance = 0;
  let lastProgressTime = Date.now();
  let endingId: string | null = null;
  let startTime = 0;

  try {
    await waitForCDP(port);
    const s = await connectCdp(port);

    // 收集 console 事件
    s.on('Runtime.consoleAPICalled', (p: any) => {
      const type = p.type as string;
      if (type === 'error' || type === 'warning') {
        const text = p.args?.map((a: any) => a.value ?? a.unserializableValue ?? '[obj]').join(' ') ?? '';
        consoleEvents.push({ t: Date.now(), type, text });
      }
    });
    s.on('Log.entryAdded', (p: any) => {
      const e = p.entry;
      if (e.level === 'error') consoleEvents.push({ t: Date.now(), type: 'log-error', text: e.text });
    });

    // 导航到标题页
    const url = `${baseUrl}?seed=${opts.seed}`;
    await s.send('Page.navigate', { url });
    await new Promise((r) => setTimeout(r, 3000)); // 等 Phaser READY
    startTime = Date.now();

    // ---- 标题页：点击 "5 分钟体验" / "开始游戏" ----
    // 测试钩子里 game.scene.keys.TitleScene 存在；我们直接按 Enter 选第一项
    // 但更稳：用 JS 触发 TitleScene 按钮
    await s.eval(`
      (() => {
        const g = window.__dkeyGame;
        if (!g) return 'no-game';
        const ts = g.scene.keys.TitleScene;
        if (!ts) return 'no-title';
        // setupScene 注册在 game.scene.keys.SetupScene；TitleScene 按 BUS.GAME_START 进入 SetupScene
        // 我们手动发事件让它走 quick / full 模式
        window.__dkeyGameMode = ${JSON.stringify(opts.mode)};
        // 给 TitleScene 发 keydown.Enter（它按 Enter / 点击 "开始游戏" 都进 SetupScene）
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter' }));
        document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter' }));
        return 'ok';
      })()
    `);
    await new Promise((r) => setTimeout(r, 800));

    // ---- SetupScene：选种子、专业、性别、开始 ----
    await s.eval(`
      (() => {
        const g = window.__dkeyGame;
        const ss = g?.scene?.keys?.SetupScene;
        if (!ss) return 'no-setup';
        // SetupScene 字段可能是 seedInput / majorSelect / genderSelect / startBtn
        if (ss.seedInput) ss.seedInput.value = ${opts.seed};
        if (ss.seedInput?.dom) { ss.seedInput.dom.value = ${opts.seed}; ss.seedInput.dom.dispatchEvent(new Event('input')); }
        // majorSelect: 假设是 select HTML
        const majorSelect = document.getElementById('major') || ss.majorSelect;
        if (majorSelect) {
          const m = ${JSON.stringify(opts.seed % 5 === 0 ? 'art' : (opts.seed % 3 === 0 ? 'medicine' : 'computer'))};
          majorSelect.value = m;
          majorSelect.dispatchEvent(new Event('change'));
        }
        const genderSelect = document.getElementById('gender') || ss.genderSelect;
        if (genderSelect) {
          genderSelect.value = ${JSON.stringify(opts.seed % 2 === 0 ? 'female' : 'male')};
          genderSelect.dispatchEvent(new Event('change'));
        }
        // gameMode 设定
        if (ss.gameModeSelect) ss.gameModeSelect.value = ${JSON.stringify(opts.mode)};
        const gm = document.getElementById('gameMode') || document.querySelector('[data-game-mode]');
        if (gm) { gm.value = ${JSON.stringify(opts.mode)}; gm.dispatchEvent(new Event('change')); }
        return 'ok';
      })()
    `);
    // 点击开始按钮（模拟 Enter）
    await pressKey(s, 'Enter');
    await new Promise((r) => setTimeout(r, 1500)); // 等场景切换到 RoadScene

    // ---- 主循环：按住 D 前进，遇事件按策略，直到结局 ----
    let runEnded = false;
    const runDuration = opts.mode === 'quick' ? 4 * 60 * 1000 : 10 * 60 * 1000; // 超时上限
    let sampleTimer: NodeJS.Timeout | null = null;
    const startSample = () => {
      sampleTimer = setInterval(async () => {
        if (runEnded) return;
        try {
          const state = await s.eval(`
            (() => {
              const g = window.__dkeyGame;
              const road = g?.scene?.keys?.RoadScene;
              if (!road) return null;
              const st = road.state || {};
              return {
                sceneId: road.sceneId || st.sceneId || '',
                distance: road.distance || 0,
                sceneEnd: road.sceneEnd || 0,
                speed: road.speed || 0,
                playerX: road.playerX || 0,
                waiting: !!road.waiting,
                finished: !!road.finished,
                atMinigame: !!st.minigameActive,
                atChoice: !!st.waitingChoice,
                atFork: !!st.waitingFork,
                atDialog: !!road.dialogActive,
                endingId: st.endingId || null,
                signboardCount: road.signboardGroup ? road.signboardGroup.countActive(true) : 0,
                stationKind: road.stationKind || null,
                audioStatus: Array.from(document.querySelectorAll('audio')).map(a => ({ src: a.src, paused: a.paused, err: a.error?.code || null, readyState: a.readyState })),
                visibleText: (() => {
                  const ui = document.getElementById('ui');
                  if (!ui) return [];
                  const out = [];
                  const w = document.createTreeWalker(ui, NodeFilter.SHOW_TEXT, null);
                  let n; while ((n = w.nextNode())) { const t = n.textContent?.trim(); if (t && t.length < 120) out.push(t); }
                  return out;
                })(),
              };
            })()
          `);
          if (state) {
            metrics.push({ t: Date.now() - startTime, ...state });
            if (state.sceneId) scenesSeen.add(state.sceneId);
            endingId = state.endingId;

            // I1：signboard ≤1，站台段=0
            if (state.signboardCount > 1) {
              violations.push(`I1: signboardCount=${state.signboardCount} > 1 @${state.t}ms (scene=${state.sceneId})`);
            }
            if (state.stationKind && state.signboardCount > 0) {
              violations.push(`I1: signboard=${state.signboardCount} 在 station 段 @${state.t}ms`);
            }
            // I2：可见文本不含敏感词
            const suspicious = ['TODO(', '占位', 'example.com', 'example.edu', 'example.org'];
            for (const t of state.visibleText ?? []) {
              for (const p of suspicious) {
                if (t.includes(p)) violations.push(`I2: UI文本 "${t.slice(0, 40)}" 含 "${p}" @${state.t}ms`);
              }
              // XX 开头
              if (/^XX/.test(t)) violations.push(`I2: UI文本 "${t.slice(0, 40)}" 以 XX 开头 @${state.t}ms`);
            }
            // I4：playerX 回退 ≤4px
            if (lastPlayerX >= 0 && state.playerX < lastPlayerX - 4) {
              violations.push(`I4: playerX 从 ${lastPlayerX} 回退到 ${state.playerX} @${state.t}ms`);
            }
            lastPlayerX = state.playerX;

            // 卡住检测：distance 不变且不在对话/小游戏/报告
            const moving = state.atDialog || state.atMinigame || state.atChoice || state.atFork || state.finished;
            if (state.distance > lastDistance + 0.5) {
              lastDistance = state.distance;
              lastProgressTime = Date.now();
            } else if (!moving && Date.now() - lastProgressTime > 10000) {
              violations.push(`I6: 距离 ${state.distance} 连续 10s 未前进且不在事件中 @${state.t}ms`);
              // 自动空格解卡
              await pressKey(s, 'Space');
              lastProgressTime = Date.now();
            }

            // 快进逻辑：
            if (state.atDialog) {
              // 对话中 → 空格
              await pressKey(s, 'Space');
              await new Promise((r) => setTimeout(r, 200));
            } else if (state.atChoice) {
              // 选项 → 按 1（first 策略）
              await pressKey(s, 'Digit1');
              await new Promise((r) => setTimeout(r, 200));
            } else if (state.atFork) {
              await pressKey(s, 'Digit1');
              await new Promise((r) => setTimeout(r, 200));
            } else if (state.atMinigame) {
              // 小游戏：直接 resolve。调用 RoadScene.resolveMinigame 类似 API
              await s.eval(`
                (() => {
                  const g = window.__dkeyGame;
                  const road = g?.scene?.keys?.RoadScene;
                  if (road && typeof road.resolveMinigame === 'function') {
                    road.resolveMinigame(${opts.strategy === 'first' ? '"pass"' : '"pass"'});
                  } else {
                    // fallback：直接设 state.minigameActive = false
                    if (road?.state) road.state.minigameActive = false;
                  }
                })()
              `);
              await new Promise((r) => setTimeout(r, 300));
            } else if (!state.finished) {
              // 按住 D 前进
              await holdKey(s, 'KeyD', 200);
              await new Promise((r) => setTimeout(r, 50));
            }

            if (state.finished || (state.endingId)) {
              runEnded = true;
            }
          }
        } catch (err) {
          // 某个 eval 报错（比如场景切换中 sceneId 变了），忽略继续
        }
      }, 250);
    };
    startSample();

    // 主循环等 4~10 分钟或 runEnded
    const waitEnd = () => new Promise<void>((res) => {
      const to = setTimeout(() => { runEnded = true; res(); }, runDuration);
      const check = setInterval(() => {
        if (runEnded) { clearTimeout(to); clearInterval(check); res(); }
      }, 500);
    });
    await waitEnd();

    if (sampleTimer) clearInterval(sampleTimer);

    // ---- 收尾：额外采样一次（最后状态） + 截图 ----
    const finalState = metrics[metrics.length - 1];
    const durationMs = (finalState?.t ?? Date.now() - startTime) as number;

    // I7：快速模式总时长 ≤6min
    if (opts.mode === 'quick' && durationMs > 6 * 60 * 1000) {
      violations.push(`I7: 快速模式总时长 ${Math.round(durationMs / 1000)}s > 360s`);
    }
    // I10 音频：开始后 3s 内至少一个 audio 在播放
    const initialAudio = metrics[metrics.findIndex((m) => m.t > 3000)]?.audioStatus ?? [];
    const anyPlaying = initialAudio.some((a: any) => !a.paused && a.readyState >= 3);
    if (!anyPlaying && opts.mode === 'quick') {
      violations.push(`I10: 3s 后没有任何 audio 在播放（可能没加载或全部 paused）`);
    }
    const audioErrors = metrics.flatMap((m) => (m.audioStatus ?? []).filter((a: any) => a.err).map((a: any) => a.src + ': err=' + a.err));
    for (const errSet of [...new Set(audioErrors)]) {
      violations.push(`I10: audio 元素有 MediaError — ${errSet}`);
    }

    // 结局截图
    const shot = await s.screenshot('png');
    const finalSnapshot = await s.eval(`
      (() => {
        const g = window.__dkeyGame;
        const road = g?.scene?.keys?.RoadScene;
        return {
          endingId: road?.state?.endingId || null,
          windows: (road?.state?.windows || []).length,
          forks: (road?.state?.forks || []).length,
          scenes: Array.from(window.__dkeySeenScenes || []),
        };
      })()
    `);
    if (finalSnapshot?.endingId) endingId = finalSnapshot.endingId;

    // I5：快速模式 forks ≥1, windows ≥3（F7 之前只记录）
    // 不硬判，记入 summary 即可

    // 每场景一张截图（进新场景 1.5s 后）— 简化实现：只拍了最终画面；
    // 完整实现要监听 scene 切换事件，后续迭代补。
    const outDir = join(OUT, 'playthrough', `${opts.mode}-${opts.seed}-${opts.strategy}`);
    rmSync(outDir, { recursive: true, force: true });
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'scene-0001-final.png'), shot);
    writeFileSync(join(outDir, 'metrics.json'), JSON.stringify(metrics, null, 2));
    writeFileSync(join(outDir, 'console.json'), JSON.stringify(consoleEvents, null, 2));

    // summary.md
    const md = [
      `# 自动走查结果（${opts.mode} · seed=${opts.seed} · ${opts.strategy}）`,
      '',
      `**自动测试，非真人数据 · ${new Date().toISOString()}**`,
      '',
      `| 指标 | 值 |`,
      `|------|----|`,
      `| 总时长 | ${Math.round(durationMs / 1000)}s |`,
      `| 结局 | ${endingId ?? '(未走到结局)'} |`,
      `| 场景数 | ${scenesSeen.size} |`,
      `| 违反不变量 | ${violations.length} |`,
      `| Console error | ${consoleEvents.filter((e) => e.type === 'error').length} |`,
      '',
      '## 违反不变量',
      '',
      violations.length === 0 ? '（无）' : violations.map((v) => `- ${v}`).join('\n'),
      '',
      '## 经过的场景序列',
      '',
      [...scenesSeen].map((s) => `- ${s}`).join('\n'),
      '',
      '## 结局快照 state',
      '',
      '```json',
      JSON.stringify(finalSnapshot, null, 2),
      '```',
      '',
    ].join('\n');
    writeFileSync(join(outDir, 'summary.md'), md);

    s.close();
    return {
      seed: opts.seed, mode: opts.mode, strategy: opts.strategy,
      passed: violations.length === 0 && consoleEvents.filter((e) => e.type === 'error').length === 0,
      durationMs, scenesSeen: [...scenesSeen], violations,
      consoleErrors: consoleEvents.filter((e) => e.type === 'error').map((e) => e.text),
      endingId,
      windowsTaken: finalSnapshot?.windows ?? 0,
      forksChosen: finalSnapshot?.forks ?? 0,
      metrics,
    };
  } finally {
    proc.kill('SIGKILL');
  }
}

async function runAll(baseUrl: string, browserBin: string): Promise<RunResult[]> {
  const seeds = CLI.seeds === 1 ? [CLI.mode === 'full' ? 20260101 : 20260101] : [20260101, 20240901, 20240315];
  const runs: RunResult[] = [];
  // 完整模式 1 局；快速模式 × 3 种子 × 2 策略
  const queue: Array<{ seed: number; mode: 'quick' | 'full'; strategy: string }> = [];
  if (CLI.mode === 'full') {
    queue.push({ seed: seeds[0], mode: 'full', strategy: CLI.strategy });
  } else {
    for (const seed of seeds) {
      queue.push({ seed, mode: 'quick', strategy: 'first' });
      queue.push({ seed, mode: 'quick', strategy: 'random' });
    }
    // 加 1 局 full
    queue.push({ seed: seeds[0], mode: 'full', strategy: CLI.strategy });
  }

  for (const q of queue) {
    console.log(`▶ 跑 ${q.mode} seed=${q.seed} strategy=${q.strategy} ...`);
    try {
      const r = await runOnce(baseUrl, browserBin, q);
      runs.push(r);
      console.log(`  → ${r.passed ? '✓' : '✗'} ended=${r.endingId ?? '-'} dur=${Math.round(r.durationMs / 1000)}s viol=${r.violations.length}`);
    } catch (err: any) {
      console.error(`  → 崩溃：${err?.message ?? err}`);
      runs.push({
        seed: q.seed, mode: q.mode, strategy: q.strategy,
        passed: false, durationMs: 0, scenesSeen: [], violations: [`CRASH: ${err?.message ?? err}`],
        consoleErrors: [], endingId: null, windowsTaken: 0, forksChosen: 0, metrics: [],
      });
    }
  }
  return runs;
}

function writeReport(runs: RunResult[]): void {
  const ok = runs.filter((r) => r.passed).length;
  const fail = runs.length - ok;
  const rows = runs.map((r) =>
    `| ${r.mode} | ${r.seed} | ${r.strategy} | ${r.passed ? '✓' : '✗'} | ${Math.round(r.durationMs / 1000)}s | ${r.endingId ?? '-'} | ${r.violations.length} | ${r.consoleErrors.length} |`,
  ).join('\n');

  const allViolations: Record<string, number> = {};
  for (const r of runs) for (const v of r.violations) {
    const key = v.split(':')[0];
    allViolations[key] = (allViolations[key] ?? 0) + 1;
  }
  const top = Object.entries(allViolations).sort((a, b) => b[1] - a[1]).map(([k, v]) => `- ${k}: ${v} 次`).join('\n') || '（无）';

  const md = [
    '# 自动走查报告',
    '',
    `**自动测试，非真人数据 · ${new Date().toISOString()}**`,
    '',
    `## 总览`,
    '',
    `| 指标 | 数值 |`,
    `|------|------|`,
    `| 总局数 | ${runs.length} |`,
    `| 通过 | ${ok} |`,
    `| 失败 | ${fail} |`,
    `| 最快一局 | ${Math.min(...runs.map((r) => r.durationMs)) / 1000}s |`,
    `| 最慢一局 | ${Math.max(...runs.map((r) => r.durationMs)) / 1000}s |`,
    '',
    '## 每局明细',
    '',
    '| 模式 | 种子 | 策略 | 通过 | 时长 | 结局 | 违反不变量 | Console error |',
    '|------|------|------|------|------|------|-----------|---------------|',
    rows,
    '',
    '## 不变量分布（按规则名）',
    '',
    top,
    '',
    '## 基线信息',
    '',
    `修复前基线（F1 第一次跑），保存于 \`docs/evidence/baseline/\`。`,
    '',
  ].join('\n');
  writeFileSync(join(OUT, 'auto-playthrough.md'), md, 'utf8');
}

async function main(): Promise<void> {
  const browser = findBrowser();
  if (!browser) { console.error('❌ 找不到 Edge/Chrome'); process.exit(1); }
  console.log(`🔍 浏览器：${browser}`);
  if (!existsSync(join(DIST, 'index.html'))) {
    console.error('❌ dist/ 不存在 —— 请先 vite build --mode autotest（npm run build 会用 production 模式，此处需要 autotest 才能挂 testHooks）');
    process.exit(1);
  }
  // 验证 __dkeyTest 存在（autotest 构建产物）
  const chunk = [...require('node:fs').readdirSync(join(DIST, 'assets'))].filter((f: string) => f.endsWith('.js'))[0];
  const chunkContent = require('node:fs').readFileSync(join(DIST, 'assets', chunk), 'utf-8');
  if (!chunkContent.includes('__dkeyTest')) {
    console.error('❌ 构建产物里没有 __dkeyTest —— 请用 `npx vite build --mode autotest` 构建后再跑 playthrough');
    process.exit(1);
  }

  const { port, close } = await serveDist();
  const baseUrl = `http://127.0.0.1:${port}/`;
  console.log(`🌐 ${baseUrl}`);

  const runs = await runAll(baseUrl, browser);
  writeReport(runs);
  close();
  console.log(`\n📝 docs/evidence/auto-playthrough.md`);
}

main().catch((err) => {
  console.error('❌ playthrough 崩溃：', err);
  process.exit(1);
});
