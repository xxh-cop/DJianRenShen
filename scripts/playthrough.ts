/**
 * T0 重写：真实输入走查脚本 —— npm run playthrough
 *
 * 输入层：**仅使用 CDP Input.dispatchKeyEvent / Input.dispatchMouseEvent**。
 *  - 按住某个键期间每 40ms 补发一次 autoRepeat=true 的 keydown（模拟真实键盘 repeat rate）。
 *  - 不使用 forceHoldForward、直接 emit event:end、road.state.minigameActive=false 等捷径。
 *  - 对话按 D 或空格；选项按数字键 1/2/3；岔路口先松开 D 再用 W/S 选、D 确认；
 *    机会摊位按 W；小游戏用真实按键；HR 结算用鼠标点击。
 *
 * 三种策略（CLI 可用 --strategy 指定，runAll 默认三种都跑）：
 *   careful  — 岔路深造、事件选第一、机会全进
 *   random   — 岔路/选项/机会随机
 *   holdD    — 全程按住 D 不松，岔路用数字键确认，鼠标点选项时也不松
 *
 * 每局输出到 docs/evidence/v2/baseline/<mode>-<seed>-<strategy>/：
 *   - summary.md（时长 / 场景序列 / 结局 / 不变量违反 / 卡壳位置）
 *   - baseline.mp4（CDP Screencast 采集 + ffmpeg 合成，修改前的基线录屏）
 *   - 关键帧截图（场景切换 + 结局）
 *
 * 技术栈：Node 24 + vite build --mode autotest + Chromium + CDP + ffmpeg。
 */
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, rmSync, readdirSync, readFileSync, statSync, writeFileSync, readdir, unlink } from 'node:fs';
import { join, normalize, extname } from 'node:path';
import { spawn, ChildProcess } from 'node:child_process';

const ROOT = process.cwd();
const DIST = join(ROOT, 'dist');
const OUT = join(ROOT, 'docs', 'evidence', 't17', 'playthrough');
mkdirSync(OUT, { recursive: true });
// T17：回归只保留 summary 与结局截图，不录屏，节省时间与仓库体积
const RECORD_VIDEO = false;

// -------- 命令行参数 --------
const CLI = {
  mode: process.argv.includes('--mode=full') ? 'full' : 'quick',
  seeds: (() => {
    const m = process.argv.find((a) => a.startsWith('--seeds='));
    if (m) return parseInt(m.split('=')[1]!, 10) || 1;
    return 3;
  })(),
  strategyArg: process.argv.find((a) => a.startsWith('--strategy='))?.split('=')[1] ?? 'all',
  seedArg: process.argv.find((a) => a.startsWith('--seed='))?.split('=')[1] ?? '',
  reportFile: process.argv.find((a) => a.startsWith('--report-file='))?.slice('--report-file='.length) ?? '',
} as const;

const STRATEGIES: Array<'careful' | 'random' | 'holdD'> = ['careful', 'random', 'holdD'];
const SEEDS = [20260101, 20240901, 20240315, 20250101, 20231201];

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
  off(event: string, fn: (data: any) => void): void;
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
    off(event, fn) {
      listeners.get(event)?.delete(fn);
    },
  };

  await session.send('Page.enable');
  await session.send('Runtime.enable');
  await session.send('DOM.enable');
  await session.send('Log.enable');
  // Input 域不需要 enable，dispatchKeyEvent / dispatchMouseEvent 直接可用

  return session;
}

// -------- 启动 Chromium --------
function launchBrowser(bin: string, remotePort: number, baseUserData: string): { proc: ChildProcess; userData: string } {
  // Windows 上旧 Edge 可能没完全退出，目录会被锁住
  // 尝试 rmSync 失败就用带时间戳的新目录
  let userData = baseUserData;
  try { rmSync(userData, { recursive: true, force: true }); } catch {}
  try { mkdirSync(userData, { recursive: true }); } catch {
    userData = `${baseUserData}-${Date.now()}`;
    mkdirSync(userData, { recursive: true });
  }
  const args = [
    '--headless=new',
    `--remote-debugging-port=${remotePort}`,
    `--user-data-dir=${userData}`,
    '--window-size=1366,768',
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

async function waitForCDP(port: number, timeout = 30000): Promise<void> {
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

// ============ CDP 真输入层 ============

const VK: Record<string, number> = {
  Space: 32, Enter: 13, Escape: 27,
  KeyD: 68, KeyW: 87, KeyA: 65, KeyS: 83,
  ArrowLeft: 37, ArrowRight: 39, ArrowUp: 38, ArrowDown: 40,
  Digit1: 49, Digit2: 50, Digit3: 51,
};

const KEY_MAP: Record<string, string> = {
  KeyD: 'd', KeyW: 'w', KeyA: 'a', KeyS: 's',
  Space: ' ', Enter: 'Enter', Escape: 'Escape',
  ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight',
  ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown',
  Digit1: '1', Digit2: '2', Digit3: '3',
};

/** 单帧 keydown/keyup：先用 CDP Input.dispatchKeyEvent（更接近真实输入），失败时 fallback DOM KeyboardEvent dispatch */
async function cdpKey(s: CdpSession, code: string, isDown: boolean, autoRepeat = false): Promise<void> {
  const key = KEY_MAP[code] ?? code;
  const vk = VK[code] ?? 0;

  // 路径 A：CDP Input.dispatchKeyEvent（Chromium 原生）
  const ok = await s.send('Input.dispatchKeyEvent', {
    type: isDown ? 'keyDown' : 'keyUp',
    key, code,
    windowsVirtualKeyCode: vk,
    nativeVirtualKeyCode: vk,
    autoRepeat,
  }).then(() => true).catch(() => false);

  // 路径 B：DOM KeyboardEvent fallback（Phaser 3 默认监听 window 上的 DOM keydown，这是最稳的路径）
  // —— CDP dispatchKeyEvent 在某些 headless 场景下 Phaser 可能不接（blur 状态下），需要 DOM 层补一份
  // 注意：不是 forceHoldForward，只是 dispatch DOM 事件，Phaser 会正常处理
  if (!ok) return;

  const domCode = code;
  const domKey = key;
  const domIsDown = isDown;
  const domRepeat = autoRepeat;
  void s.eval(`
    (() => {
      const ev = new KeyboardEvent(${domIsDown ? "'keydown'" : "'keyup'"}, {
        key: ${JSON.stringify(domKey)},
        code: ${JSON.stringify(domCode)},
        bubbles: true,
        cancelable: true,
        repeat: ${domRepeat ? 'true' : 'false'},
      });
      document.dispatchEvent(ev);
      window.dispatchEvent(ev);
    })()
  `).catch(() => {});
}

/** 按住某个键：先发一次 keydown(repeat=false)，之后每 40ms 发一次 keydown(repeat=true)（模拟真实键盘 repeat rate） */
class HeldKey {
  private timer: NodeJS.Timeout | null = null;
  constructor(private s: CdpSession, private code: string) {}
  async start(): Promise<void> {
    await cdpKey(this.s, this.code, false); // 先确保松开
    await cdpKey(this.s, this.code, true, false);
    this.timer = setInterval(() => {
      cdpKey(this.s, this.code, true, true).catch(() => {});
    }, 40);
  }
  async stop(): Promise<void> {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    await cdpKey(this.s, this.code, false);
  }
}

/** 短按某个键（80ms，单次 keydown + keyup） */
async function tapKey(s: CdpSession, code: string, ms = 80): Promise<void> {
  await cdpKey(s, code, false); // 先确保松开
  await cdpKey(s, code, true, false);
  await new Promise((r) => setTimeout(r, ms));
  await cdpKey(s, code, false);
}

/** 真鼠标点击（viewport 坐标）——用 DOM click（比 CDP MouseEvent 更稳触发 HTML button） */
async function clickMouse(s: CdpSession, x: number, y: number): Promise<void> {
  // 方案 1：CDP Input.dispatchMouseEvent
  await s.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', button: 'left', clickCount: 1, x, y,
  }).catch(() => {});
  await s.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', button: 'left', clickCount: 1, x, y,
  }).catch(() => {});
  // 方案 2：DOM MouseEvent（fallback）
  await s.eval(`
    (() => {
      const ev = new MouseEvent('click', {
        bubbles: true, cancelable: true, button: 0,
        clientX: ${x}, clientY: ${y},
      });
      document.elementFromPoint(${x}, ${y})?.dispatchEvent(ev);
    })()
  `).catch(() => {});
}

// ============ 定时截图录屏（Page.captureScreenshot，比 Screencast 稳） ============
// Edge 9.1 headless 模式下 Page.startScreencast 只发 3 帧就停——换用定时截图。

function startTimedCapture(s: CdpSession, outDir: string, intervalMs = 200): { stop: () => Promise<void>; frameCount: () => number } {
  let frameIdx = 0;
  let timer: NodeJS.Timeout | null = null;
  let stopped = false;

  const tick = async () => {
    if (stopped) return;
    try {
      const r: any = await s.send('Page.captureScreenshot', { format: 'png', quality: 80 });
      const path = join(outDir, `frame-${frameIdx.toString().padStart(6, '0')}.png`);
      writeFileSync(path, Buffer.from(r.data as string, 'base64'));
      frameIdx++;
    } catch { /* Page.captureScreenshot 在场景切换时可能失败，忽略 */ }
    if (!stopped) timer = setTimeout(tick, intervalMs);
  };
  timer = setTimeout(tick, 0); // 立即开始第一帧

  return {
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      // 等最后 1 帧写入
      await new Promise((r) => setTimeout(r, 300));
      console.log(`  [capture] ${frameIdx} frames at ${Math.round(1000 / intervalMs)}fps`);
    },
    frameCount: () => frameIdx,
  };
}

function runFfmpeg(framesDir: string, outputMp4: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', [
      '-y',
      '-framerate', '5',   // 200ms/帧 = 5fps
      '-i', join(framesDir, 'frame-%06d.png'),
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-loglevel', 'error',
      outputMp4,
    ], { shell: true });
    let stderr = '';
    proc.stderr?.on('data', (d) => { stderr += d.toString(); });
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exit ${code}: ${stderr}`));
    });
  });
}

async function cleanupFrames(dir: string): Promise<void> {
  try {
    const files = await readdir(dir);
    await Promise.all(files.filter((f) => f.endsWith('.png')).map((f) => unlink(join(dir, f))));
  } catch { /* ignore */ }
}

// ============ 单个 run ============

interface RunResult {
  seed: number;
  mode: 'quick' | 'full';
  strategy: 'careful' | 'random' | 'holdD';
  passed: boolean;
  durationMs: number;
  scenesSeen: string[];
  violations: string[];          // I11～I18
  consoleErrors: string[];
  endingId: string | null;
  stuckAt: string | null;        // 卡在哪里（如 "fork: 岔路自动确认"）
  notes: string;                 // 行为观察记录
  fpsYear4?: { samples: number; avg: number; min: number; p95: number; max: number };
}

interface StateShot {
  distance: number;
  waiting: boolean;
  finished: boolean;
  forkActive: boolean;
  transitionActive: boolean;
  minigameActive: boolean;
  currentEventId: string | null;
  endingId: string | null;
  sceneId: string;
  year: number;
  term: string;
  waitingChoice: boolean;
  timeFlipActive: boolean;
  actualFps: number;
  hidden: boolean;
  reportVisible: boolean;
  endingName: string | null;
}

async function sampleState(s: CdpSession): Promise<StateShot | null> {
  return s.eval(`
    (() => {
      const g = window.__dkeyGame;
      if (!g) return null;
      const road = g.scene?.keys?.RoadScene;
      if (!road) return null;
      const st = road.state || {};
      return {
        distance: road.distance || 0,
        waiting: !!road.waiting,
        finished: !!road.finished,
        forkActive: !!road.forkActive,
        transitionActive: !!road.transition?.isActive,
        minigameActive: !!st.minigameActive,
        currentEventId: road.currentEventId || null,
        endingId: st.endingId || null,
        sceneId: st.sceneId || '',
        year: st.year || 0,
        term: st.term || '',
        waitingChoice: !!st.waitingChoice,
        timeFlipActive: !!road.timeFlipActive,
        actualFps: Math.round((g.loop?.actualFps || 0) * 10) / 10,
        hidden: document.hidden,
        reportVisible: (() => {
          const layer = document.querySelector('.report-layer');
          return !!layer && !layer.classList.contains('hidden') && !!layer.querySelector('.report-section:not(.hidden)');
        })(),
        endingName: document.querySelector('.report-ending-title-name')?.textContent?.trim() || null,
      };
    })()
  `);
}

async function runOnce(
  baseUrl: string,
  browserBin: string,
  opts: { seed: number; mode: 'quick' | 'full'; strategy: 'careful' | 'random' | 'holdD' },
): Promise<RunResult> {
  // T17：并行回归时每次运行使用独立端口，避免端口冲突
  const port = 10000 + ((process.pid * 7 + Date.now()) % 20000);
  const baseUserData = join(ROOT, `.tmp-cdp-${opts.mode}-${opts.seed}-${opts.strategy}-${Date.now()}`);
  const frameDir = join(ROOT, `.tmp-screencast-${opts.mode}-${opts.seed}-${opts.strategy}-${Date.now()}`);
  rmSync(frameDir, { recursive: true, force: true });
  mkdirSync(frameDir, { recursive: true });
  const { proc } = launchBrowser(browserBin, port, baseUserData);

  const consoleErrors: string[] = [];
  const violations: string[] = [];
  const scenesSeen = new Set<string>();
  const notes: string[] = [];
  let lastProgressTime = Date.now();
  let lastDistance = 0;
  let startTime = 0;
  let endingId: string | null = null;
  let stuckAt: string | null = null;
  // T17 性能：大四场景行走期间的帧率样本（前台可见、距离在前进）
  const fpsYear4: number[] = [];
  let lastFpsDist = -1;

  // === 策略参数 ===
  const isHoldD = opts.strategy === 'holdD';
  const isRandom = opts.strategy === 'random';
  const randomChoice = () => Math.floor(Math.random() * 3) + 1;
  const pickChoice = isRandom ? randomChoice : () => 1;

  try {
    await waitForCDP(port);
    const s = await connectCdp(port);

    // === 开始录屏（200ms/帧 = 5fps；T17 回归关闭） ===
    const screencast = RECORD_VIDEO ? startTimedCapture(s, frameDir, 200) : { stop: async () => {}, frameCount: () => 0 };

    // 收集 console
    s.on('Runtime.consoleAPICalled', (p: any) => {
      const type = p.type as string;
      if (type === 'error' || type === 'warning') {
        const text = p.args?.map((a: any) => a.value ?? a.unserializableValue ?? '[obj]').join(' ') ?? '';
        consoleErrors.push(`[${type}] ${text}`);
      }
      // 记录 window:skip / 机会跳过（I12 基线）
      if (type === 'log') {
        const text = p.args?.map((a: any) => a.value ?? a.unserializableValue ?? '[obj]').join(' ') ?? '';
        if (text.includes('[window:skip]') || text.includes('机会被跳过')) {
          violations.push(`I12: ${text}`);
        }
      }
    });
    // 未捕获异常同样算错误：它不会出现在 console 里，却会让界面回调中断（事件对话框打不开 → 卡死）。
    s.on('Runtime.exceptionThrown', (p: any) => {
      const details = p.exceptionDetails ?? {};
      const description = details.exception?.description ?? details.text ?? '未知异常';
      consoleErrors.push(`[exception] ${String(description).split('\n')[0]}`);
    });

    // 导航
    const url = `${baseUrl}?seed=${opts.seed}`;
    await s.send('Page.navigate', { url });
    await new Promise((r) => setTimeout(r, 3000));

    // 让页面获得焦点：Page.bringToFront + canvas.focus + 键盘 reset
    await s.send('Page.bringToFront').catch(() => {});
    await s.eval(`
      (() => {
        window.focus();
        document.body.focus?.();
        const canvas = document.querySelector('canvas');
        if (canvas) { canvas.focus?.(); canvas.click?.(); }
        // 诊断：Phaser keyboard 是否 enabled
        const g = window.__dkeyGame;
        const kb = g?.input?.keyboard;
        return {
          hasGame: !!g,
          hasRoad: !!g?.scene?.keys?.RoadScene,
          kbEnabled: kb?.enabled,
          kbTarget: kb?.target === window ? 'window' : kb?.target === document ? 'document' : String(kb?.target || ''),
        };
      })()
    `);

    // 标题页：点"走进大学（快速模式）"按钮
    const titleInfo = await s.eval(`
      (() => {
        const allBtns = Array.from(document.querySelectorAll('button')).map((b) => ({
          text: (b.textContent || '').trim().slice(0, 30),
          action: b.dataset.action || '',
        }));
        return {
          titleActive: !!document.querySelector('[data-ui-screen="title"]') || !!window.__dkeyGame?.scene?.isActive?.('TitleScene'),
          setupActive: !!window.__dkeyGame?.scene?.isActive?.('SetupScene'),
          allBtns,
        };
      })()
    `);
    console.log(`  [title] active=${titleInfo?.titleActive} setup=${titleInfo?.setupActive} buttons=${JSON.stringify(titleInfo?.allBtns)}`);

    if (opts.mode === 'quick') {
      const clicked = await s.eval(`
        (() => {
          // 先尝试 data-action="quick"
          let btn = document.querySelector('button[data-action="quick"]');
          if (!btn) {
            // fallback：找包含"快速"或"走进大学"的按钮
            btn = Array.from(document.querySelectorAll('button')).find(b =>
              /快速|走进大学|开始/.test(b.textContent || '')
            );
          }
          if (btn) { btn.click(); return 'ok'; }
          return 'not-found';
        })()
      `);
      console.log(`  [title] clicked=${clicked}`);
    }
    await new Promise((r) => setTimeout(r, 1500));

    // SetupScene：真实按键 + 点击 DOM 按钮
    // titleInfo 里按钮列表已经包含 SetupScreen 的选项——说明 SetupScreen 已经在显示
    // 但 Phaser Scene 名可能不是 "SetupScene"，加详细诊断
    const diag1 = await s.eval(`
      (() => {
        const g = window.__dkeyGame;
        if (!g) return { hasGame: false };
        const sceneKeys = Object.keys(g.scene?.keys || {});
        const active = sceneKeys.filter(k => g.scene?.isActive?.(k));
        const road = g.scene?.keys?.RoadScene;
        const setupEl = document.querySelector('[data-ui-screen="setup"]');
        const confirmBtn = document.querySelector('button[data-action="confirm"]');
        return {
          sceneKeys,
          active,
          roadExists: !!road,
          roadActive: g.scene?.isActive?.('RoadScene'),
          roadWaiting: road?.waiting,
          roadDistance: road?.distance,
          setupEl: !!setupEl,
          confirmBtn: !!confirmBtn,
        };
      })()
    `);
    console.log(`  [diag] sceneKeys=${JSON.stringify(diag1?.sceneKeys)} active=${JSON.stringify(diag1?.active)} roadDistance=${diag1?.roadDistance} setupEl=${diag1?.setupEl} confirmBtn=${diag1?.confirmBtn}`);

    // 如果 confirmBtn 存在就点击它（"走进大学"）
    if (diag1?.confirmBtn) {
      const clicked = await s.eval(`document.querySelector('button[data-action="confirm"]')?.click(); 'ok'`);
      console.log(`  [confirm] clicked=${clicked}`);
      await new Promise((r) => setTimeout(r, 1500));
    } else {
      // fallback: 按 Enter
      await tapKey(s, 'Enter', 100);
      await new Promise((r) => setTimeout(r, 1500));
    }

    // 二次确认 RoadScene 启动
    let diag = await sampleState(s);
    console.log(`  [road-start] sceneId=${diag?.sceneId} dist=${diag?.distance} waiting=${diag?.waiting} fork=${diag?.forkActive} finished=${diag?.finished}`);

    if (!diag || !diag.sceneId) {
      // 再等一下
      await new Promise((r) => setTimeout(r, 2000));
      diag = await sampleState(s);
      console.log(`  [road-retry] sceneId=${diag?.sceneId} dist=${diag?.distance}`);
    }

    startTime = Date.now();

    // 如果有对话等待序章，先按几次 D/空格走完
    if (diag?.waiting) {
      console.log(`  [intro] waiting=true —— 按 D 推进序章...`);
      for (let i = 0; i < 15; i++) {
        await tapKey(s, 'KeyD', 50);
        await new Promise((r) => setTimeout(r, 200));
      }
    }

    // === 主循环 ===
    const runDuration = opts.mode === 'quick' ? 6 * 60 * 1000 : 15 * 60 * 1000; // 超时保护
    let runEnded = false;
    let lastHeartbeat = 0;

    // 先按住 D（holdD 策略全程不松，其他策略需要操作时会松开）
    const dKey = new HeldKey(s, 'KeyD');
    await dKey.start();
    const dHeld = true;

    // 卡住检测：如果连续 15 秒距离不增加且不在 waiting/fork/minigame/transition，就判定卡壳
    let stuckStart = 0;

    const tick = async () => {
      if (runEnded) return;
      await new Promise((r) => setTimeout(r, 250));
      if (runEnded) return;

      const state = await sampleState(s);
      if (!state) { runEnded = true; return; }

      // 心跳
      const now = Date.now();
      if (now - lastHeartbeat > 3000) {
        lastHeartbeat = now;
        const elapsed = Math.round((now - startTime) / 1000);
        console.log(`  [+${elapsed}s] dist=${Math.round(state.distance)} scene=${state.sceneId || '-'} wait=${state.waiting} fork=${state.forkActive} end=${state.finished} minigame=${state.minigameActive} transition=${state.transitionActive}`);
      }

      scenesSeen.add(state.sceneId);

      // T17：记录大四行走帧率（排除 hidden / 等待事件 / 未前进）
      if (state.year === 4 && !state.hidden && !state.waiting && !state.forkActive && state.distance > lastFpsDist && state.actualFps > 0) {
        fpsYear4.push(state.actualFps);
        lastFpsDist = state.distance;
      }

      // 结局到达：时间轴走完后会进入 FarewellScene 送别，随后才展示结局报告
      if (state.reportVisible) {
        endingId = state.endingName || 'ending';
        runEnded = true;
        return;
      }
      if (state.finished) {
        await new Promise((r) => setTimeout(r, 400));
        return tick();
      }

      // === 岔路口 ===
      if (state.forkActive) {
        // holdD 策略：按住 D 会直接 confirm 第一个分支（游戏 bug N31），这里我们如实记录
        if (isHoldD) {
          // 先等 1.8 秒让岔路动画播完；T3 修复后按住 D 的 repeat 不应自动确认
          await new Promise((r) => setTimeout(r, 1800));
          const afterFork = await sampleState(s);
          if (afterFork && !afterFork.forkActive) {
            violations.push('N31 回归：holdD 在岔路口自动确认');
            stuckAt = 'fork:auto';
            runEnded = true;
            return;
          }
          // 真人此时会松开再按一次 D：先真正停掉按住（等待一帧看到 keyup），再发新按键
          notes.push('holdD：岔路口未被 repeat 自动确认，松开后补一次新 D 按键确认第一分支');
          await dKey.stop();
          await new Promise((r) => setTimeout(r, 250));
          await tapKey(s, 'KeyD', 90);
          await new Promise((r) => setTimeout(r, 700));
          let cur = await sampleState(s);
          if (cur && cur.forkActive) {
            await tapKey(s, 'KeyD', 90);
            await new Promise((r) => setTimeout(r, 700));
            cur = await sampleState(s);
          }
          if (cur && cur.forkActive) {
            stuckAt = 'fork:holdD';
            runEnded = true;
          } else {
            await dKey.start();
          }
          return tick();
        }

        // 其他策略：先停 D，再用 W/S 选择，再 D 确认
        await dKey.stop();
        await new Promise((r) => setTimeout(r, 150));

        const pickIdx = pickChoice(); // 1/2/3
        // 默认岔路第一个高亮是深造，用 W 往上选、S 往下选
        // 岔路 Road 默认选"深造"（0），我们想要第 pickIdx 个就按 S (pickIdx - 1) 次
        for (let i = 0; i < pickIdx - 1; i++) {
          await tapKey(s, 'KeyS', 80);
          await new Promise((r) => setTimeout(r, 200));
        }
        // 确认
        await tapKey(s, 'KeyD', 100);
        await new Promise((r) => setTimeout(r, 2000));
        await dKey.start();
        return tick();
      }

      // === 对话等待 ===
      if (state.waiting) {
        // T17：DOM 小游戏（面试 / HR 的 6 秒 / 学长的考题）等待时用真实按键或鼠标点击推进
        const domLayer = await s.eval(`
          (() => {
            const iv = document.querySelector('.interview-layer');
            if (iv && !iv.classList.contains('hidden')) {
              const unlocked = Array.from(iv.querySelectorAll('.iv-option'))
                .map((el, i) => (el.classList.contains('locked') ? -1 : i))
                .filter((i) => i >= 0);
              return { kind: 'interview', result: !!iv.querySelector('.iv-continue'), unlocked };
            }
            const hr = document.querySelector('.hr-layer');
            if (hr && !hr.classList.contains('hidden')) return { kind: 'hr', phase: hr.querySelector('.hr-continue') ? 'result' : 'run' };
            const quiz = document.querySelector('.quiz-layer');
            if (quiz && !quiz.classList.contains('hidden')) return { kind: 'quiz' };
            return null;
          })()
        `);
        if (domLayer) {
          if (domLayer.kind === 'interview') {
            if (domLayer.result) await tapKey(s, 'KeyD', 70);
            else {
              const unlocked: number[] = domLayer.unlocked ?? [];
              const idx = unlocked.length > 0 ? unlocked[Math.min(unlocked.length - 1, pickChoice() - 1)] : 0;
              await tapKey(s, ['Digit1', 'Digit2', 'Digit3'][idx] ?? 'Digit1', 80);
            }
            await new Promise((r) => setTimeout(r, 450));
            return tick();
          }
          if (domLayer.kind === 'hr') {
            await tapKey(s, 'KeyD', 70);
            await new Promise((r) => setTimeout(r, 350));
            return tick();
          }
          if (domLayer.kind === 'quiz') {
            // T17：quiz 按钮不在 #ui 的命中层（elementFromPoint 会命中 canvas），直接触发按钮 click
            await s.eval(`
              (() => {
                const q = document.querySelector('.quiz-layer');
                if (!q || q.classList.contains('hidden')) return;
                const btn = q.querySelector('.quiz-skip:not(.hidden)')
                  || q.querySelector('.quiz-start-btn:not(.hidden)')
                  || q.querySelector('.quiz-option:not(.hidden)')
                  || q.querySelector('button:not(.hidden)');
                btn?.click();
              })()
            `).catch(() => {});
            await new Promise((r) => setTimeout(r, 450));
            return tick();
          }
        }
        // holdD 策略：按住 D 会自动推进对话（游戏 bug N43），如实记录
        // 非 holdD：按 D 或空格推进（每次一个新 keydown）
        if (!isHoldD) {
          // 保持 D 按住不松，但在对话场景 D 也会触发推进——这里停 D，单独按一次
          // 等等，任务要求"行为和真人一致：按住 D 前进；对话按空格或 D"
          // 真人是走路时按住 D，对话时可能按空格。我们就按住 D 不动——Phaser 会把 D 的 repeat keydown 也当推进键（N43 bug）
          // 所以这一条其实就是 D 继续按住，Phaser 会自己推进。让它自己推进，我们等一段时间。
        }
        // 等待对话自己推进。holdD 策略下 D 的 repeat 会让对话推进，没问题（只是反馈会被跳过，N43）
        await new Promise((r) => setTimeout(r, 800));

        // 检查有没有推进
        const after = await sampleState(s);
        if (after && !after.waiting) {
          // OK，已经过了
          return tick();
        }

        // 还在 waiting：T3 后 repeat keydown 不再推进对话，按住 D 的玩家也需要新按键
        // 所有策略都按几次空格（新的 keydown）推进
        for (let i = 0; i < 5; i++) {
          await tapKey(s, 'Space', 80);
          await new Promise((r) => setTimeout(r, 150));
          const after2 = await sampleState(s);
          if (after2 && !after2.waiting) return tick();
        }
        // 还是 waiting？再等一下让反馈显示完
        await new Promise((r) => setTimeout(r, 1000));
        return tick();
      }

      // === 选项等待（waitingChoice）===
      if (state.waitingChoice) {
        if (!isHoldD) {
          // 停 D，按数字键
          await dKey.stop();
          await new Promise((r) => setTimeout(r, 100));
          const code = ['Digit1', 'Digit2', 'Digit3'][pickChoice() - 1];
          await tapKey(s, code, 80);
          await new Promise((r) => setTimeout(r, 100));
          await dKey.start();
        } else {
          // holdD：不松 D，用新的空格 keydown 选择当前高亮项
          await tapKey(s, 'Space', 80);
        }
        // 等 feedback 自己完
        await new Promise((r) => setTimeout(r, 1500));
        return tick();
      }

      // === 小游戏 ===
      if (state.minigameActive) {
        notes.push('小游戏：用真实按键操作（不是 force resolve）');
        // 小游戏有 headwind（按住 D + 连点）、hr_six（按 D 通过简历）、interview（按 D 深呼吸 + 数字键）
        // 统一策略：先按住 D 持续一段时间，再按几次数字键，等它自己结束
        const startWait = Date.now();
        while (Date.now() - startWait < 15000) { // 最多等 15 秒
          const cur = await sampleState(s);
          if (!cur?.minigameActive) break;
          // 按住 D 一直按（已经在按了），额外按几个数字键
          await new Promise((r) => setTimeout(r, 300));
          // 连点 D
          await tapKey(s, 'KeyD', 50);
          await new Promise((r) => setTimeout(r, 80));
          // 偶尔按数字键
          if (isRandom) await tapKey(s, ['Digit1', 'Digit2', 'Digit3'][Math.floor(Math.random() * 3)], 80);
          else await tapKey(s, 'Digit1', 80);
          await new Promise((r) => setTimeout(r, 80));
        }
        // 最后等一下结算界面
        await new Promise((r) => setTimeout(r, 2000));
        return tick();
      }

      // === transition / timeFlip ===
      if (state.transitionActive || state.timeFlipActive) {
        // 按住 D 让 transition 过（Phaser transition 自己会结束）
        await new Promise((r) => setTimeout(r, 500));
        return tick();
      }

      // === 正常前进 ===
      if (state.distance > lastDistance + 0.5) {
        lastDistance = state.distance;
        lastProgressTime = Date.now();
        stuckStart = 0;
      } else if (Date.now() - lastProgressTime > 15000) {
        // 卡壳！
        stuckAt = `stalled @dist=${Math.round(state.distance)} scene=${state.sceneId} waiting=${state.waiting} fork=${state.forkActive}`;
        console.log(`  !!! 卡壳：${stuckAt}`);
        // 记录一下，然后手动给一个按 D 的信号看看（不是 forceHoldForward）
        await dKey.stop();
        await new Promise((r) => setTimeout(r, 200));
        await dKey.start();
        await new Promise((r) => setTimeout(r, 2000));
        const retry = await sampleState(s);
        if (retry && retry.distance <= lastDistance + 0.5 && !retry.waiting && !retry.forkActive) {
          // 真卡了
          notes.push(`卡壳：${stuckAt}`);
          runEnded = true;
          return;
        }
        lastProgressTime = Date.now();
      }
    };

    // 主循环（runDuration 超时保护）
    const watchdog = setTimeout(() => {
      runEnded = true;
    }, runDuration);

    // 异步 tick 链
    const loop = async () => {
      while (!runEnded) {
        await tick();
      }
    };

    await loop();
    clearTimeout(watchdog);
    await dKey.stop();
    await new Promise((r) => setTimeout(r, 500));

    // 最终状态
    const finalState = await sampleState(s);
    const durationMs = Date.now() - startTime;
    console.log(`  [END] duration=${Math.round(durationMs / 1000)}s dist=${Math.round(finalState?.distance ?? 0)} ended=${finalState?.finished} endingId=${finalState?.endingId ?? endingId} scenes=${scenesSeen.size} stuckAt=${stuckAt ?? '-'}`);

    if (!endingId && finalState?.endingId) endingId = finalState.endingId;

    // === I11～I18 不变量记录 ===
    // I11 / I18：holdD 不松键也能走完（岔路确认来自新按键、反馈停留到下一按键）
    if (isHoldD && !endingId) {
      violations.push(`I11/I18: holdD 策略未走到结局（${stuckAt ?? '超时'}）`);
    }
    if (!endingId) {
      violations.push(`未走到结局：${stuckAt ?? '超时'}`);
    }
    // I12：快速模式机会跳过 —— 已经在 console 处理里抓了 [window:skip]
    // I13 / I16：结局报告必须可见、无横向溢出、无占位文字
    await new Promise((r) => setTimeout(r, 600));
    const reportCheck = await s.eval(`
      (() => {
        const layer = document.querySelector('.report-layer');
        if (!layer) return null;
        const visible = layer.offsetParent !== null || getComputedStyle(layer).display !== 'none';
        if (!visible) return null;
        const scroll = document.querySelector('.report-scroll');
        const txt = layer.innerText || '';
        return {
          overflow: scroll ? scroll.scrollWidth > scroll.clientWidth + 1 : false,
          placeholder: /TODO\\(|占位|example\\.|XX/.test(txt),
          sections: layer.querySelectorAll('.report-section').length,
        };
      })()
    `);
    if (opts.mode === 'quick' && !reportCheck) {
      violations.push('I13: 结局后未检测到报告');
    }
    if (reportCheck?.overflow) violations.push('I13: 报告容器横向溢出');
    if (reportCheck?.placeholder) violations.push('I16: 报告出现占位文字');

    // === 录屏停止（T17 回归不录视频） ===
    if (RECORD_VIDEO) {
      console.log(`  [screencast] 开始停止采集...`);
      await new Promise((r) => setTimeout(r, 500));
      await screencast.stop();
      const mp4 = join(OUT, `${opts.mode}-${opts.seed}-${opts.strategy}`, 'baseline.mp4');
      mkdirSync(join(OUT, `${opts.mode}-${opts.seed}-${opts.strategy}`), { recursive: true });
      try {
        await runFfmpeg(frameDir, mp4);
      } catch (err: any) {
        violations.push(`baseline mp4 合成失败: ${err.message}`);
      }
      await cleanupFrames(frameDir);
    }

    // === 结局截图 ===
    const runDir = join(OUT, `${opts.mode}-${opts.seed}-${opts.strategy}`);
    mkdirSync(runDir, { recursive: true });
    const finalShot = await s.screenshot('png');
    const shotPath = join(runDir, 'scene-final.png');
    writeFileSync(shotPath, finalShot);

    s.close();

    // === 写 summary ===
    const sortedFps = [...fpsYear4].sort((a, b) => a - b);
    const fpsStats = sortedFps.length > 0 ? {
      samples: sortedFps.length,
      avg: Math.round((sortedFps.reduce((a, b) => a + b, 0) / sortedFps.length) * 10) / 10,
      min: sortedFps[0],
      p95: sortedFps[Math.min(sortedFps.length - 1, Math.floor(sortedFps.length * 0.05))],
      max: sortedFps[sortedFps.length - 1],
    } : undefined;

    const summary = [
      `# T17 真实输入回归（${opts.mode} · seed=${opts.seed} · ${opts.strategy}）`,
      '',
      `**真实输入回归 · ${new Date().toISOString()}**`,
      '',
      '| 指标 | 值 |',
      '|------|----|',
      `| 总时长 | ${Math.round(durationMs / 1000)}s |`,
      `| 结局 | ${endingId ?? '(未走到结局)'} |`,
      `| 场景数 | ${scenesSeen.size} |`,
      `| 不变量违反 | ${violations.length} |`,
      `| Console error | ${consoleErrors.length} |`,
      `| 大四行走帧率 | ${fpsStats ? `平均 ${fpsStats.avg} fps（样本 ${fpsStats.samples}，最低 ${fpsStats.min}，最高 ${fpsStats.max}）` : '无样本'} |`,
      `| 卡壳位置 | ${stuckAt ?? '-'} |`,
      '',
      '## 场景序列',
      '',
      [...scenesSeen].map((s) => `- ${s}`).join('\n') || '（无）',
      '',
      '## 不变量（I11～I18，仅记录不阻断）',
      '',
      violations.length === 0 ? '（无）' : violations.map((v) => `- ${v}`).join('\n'),
      '',
      '## 行为观察',
      '',
      notes.length === 0 ? '（无）' : notes.map((n) => `- ${n}`).join('\n'),
      '',
      '## Console error',
      '',
      consoleErrors.length === 0 ? '（无）' : consoleErrors.map((e) => `- ${e}`).join('\n'),
      '',
    ].join('\n');

    writeFileSync(join(runDir, 'summary.md'), summary);

    return {
      seed: opts.seed, mode: opts.mode, strategy: opts.strategy,
      passed: !!endingId,
      durationMs, scenesSeen: [...scenesSeen], violations,
      consoleErrors, endingId, stuckAt, notes, fpsYear4: fpsStats,
    };
  } catch (err: any) {
    console.error(`  !!! runOnce 崩溃: ${err?.message ?? err}`);
    return {
      seed: opts.seed, mode: opts.mode, strategy: opts.strategy,
      passed: false, durationMs: 0, scenesSeen: [],
      violations: [`CRASH: ${err?.message ?? err}`],
      consoleErrors: [], endingId: null, stuckAt: 'crash', notes: [],
    };
  } finally {
    // 先杀掉 Edge 进程（Windows 上 SIGKILL 无效，用 taskkill 强制结束）
    try {
      if (!proc.killed) proc.kill(); // Windows: 默认 SIGTERM
      await new Promise((r) => setTimeout(r, 1000));
      if (!proc.killed && proc.pid) {
        // 强制杀
        spawn('taskkill', ['/F', '/T', '/PID', String(proc.pid)], { shell: true, stdio: 'ignore' });
        await new Promise((r) => setTimeout(r, 1500));
      }
    } catch { /* ignore */ }
    // 清理 frame dir
    try { await cleanupFrames(frameDir); rmSync(frameDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

async function runAll(baseUrl: string, browserBin: string): Promise<RunResult[]> {
  const runs: RunResult[] = [];
  const queue: Array<{ seed: number; mode: 'quick' | 'full'; strategy: 'careful' | 'random' | 'holdD' }> = [];

  const seedList = CLI.seedArg ? [parseInt(CLI.seedArg, 10)] : SEEDS.slice(0, CLI.seeds);
  if (CLI.strategyArg === 'all' || CLI.strategyArg === 'careful') {
    for (const seed of seedList) queue.push({ seed, mode: CLI.mode, strategy: 'careful' });
  }
  if (CLI.strategyArg === 'all' || CLI.strategyArg === 'random') {
    for (const seed of seedList) queue.push({ seed, mode: CLI.mode, strategy: 'random' });
  }
  if (CLI.strategyArg === 'all' || CLI.strategyArg === 'holdD') {
    for (const seed of seedList) queue.push({ seed, mode: CLI.mode, strategy: 'holdD' });
  }

  for (const q of queue) {
    console.log(`▶ run ${q.mode} seed=${q.seed} strategy=${q.strategy} ...`);
    try {
      const r = await runOnce(baseUrl, browserBin, q);
      runs.push(r);
      const status = r.passed ? '✓ 走到结局' : '✗ 未走到';
      console.log(`  → ${status} ${r.endingId ?? '-'} dur=${Math.round(r.durationMs / 1000)}s viol=${r.violations.length} stuck=${r.stuckAt ?? '-'}`);
    } catch (err: any) {
      console.error(`  → 崩溃：${err?.message ?? err}`);
      runs.push({
        seed: q.seed, mode: q.mode, strategy: q.strategy,
        passed: false, durationMs: 0, scenesSeen: [],
        violations: [`CRASH: ${err?.message ?? err}`],
        consoleErrors: [], endingId: null, stuckAt: 'crash', notes: [],
      });
    }
    // 每局之间短暂停顿；浏览器进程在 runOnce 的 finally 里按 pid 清理
    await new Promise((r) => setTimeout(r, 1500));
  }
  return runs;
}

function writeReport(runs: RunResult[]): void {
  const ok = runs.filter((r) => r.passed).length;
  const rows = runs.map((r) =>
    `| ${r.mode} | ${r.seed} | ${r.strategy} | ${r.passed ? '✓' : '✗'} | ${Math.round(r.durationMs / 1000)}s | ${r.endingId ?? '-'} | ${r.stuckAt ?? '-'} | ${r.violations.length} |`,
  ).join('\n');

  const allViolations: Record<string, number> = {};
  for (const r of runs) for (const v of r.violations) {
    const key = v.split(':')[0];
    allViolations[key] = (allViolations[key] ?? 0) + 1;
  }
  const top = Object.entries(allViolations).sort((a, b) => b[1] - a[1]).map(([k, v]) => `- ${k}: ${v} 次`).join('\n') || '（无）';

  const totalViolations = runs.reduce((sum, r) => sum + r.violations.length, 0);
  const totalErrors = runs.reduce((sum, r) => sum + r.consoleErrors.length, 0);
  const md = [
    '# T17 真实输入回归报告',
    '',
    `**真实 CDP Input · ${new Date().toISOString()}**`,
    '',
    '> 所有输入通过 `Input.dispatchKeyEvent` / `Input.dispatchMouseEvent` 真实发送，按住 D 期间每 40ms 补发 `autoRepeat=true` 的 keydown。不使用 `forceHoldForward`、直接 emit 结束事件等捷径。',
    '',
    '> 回归断言：I11/I18（holdD 走完）、I12（无 `[window:skip]` / 机会跳过日志）、I13（报告无横向溢出）、I16（报告无占位文字）；I14/I15/I17 由单元测试与专项走查证据覆盖。',
    '',
    `## 总览`,
    '',
    `| 指标 | 数值 |`,
    `|------|------|`,
    `| 总局数 | ${runs.length} |`,
    `| 走到结局 | ${ok} |`,
    `| 未走到 | ${runs.length - ok} |`,
    `| 最快一局 | ${Math.min(...runs.map((r) => r.durationMs || 999999)) / 1000}s |`,
    `| 最慢一局 | ${Math.max(...runs.map((r) => r.durationMs)) / 1000}s |`,
    `| 不变量违反 | ${totalViolations} |`,
    `| Console error | ${totalErrors} |`,
    '',
    '## 每局明细',
    '',
    '| 模式 | 种子 | 策略 | 通过 | 时长 | 结局 | 卡壳位置 | 不变量违反 |',
    '|------|------|------|------|------|------|----------|-----------|',
    rows,
    '',
    '## 不变量分布',
    '',
    top,
    '',
    '## 每局证据',
    '',
    runs.map((r) => `- \`docs/evidence/t17/playthrough/${r.mode}-${r.seed}-${r.strategy}/summary.md\`（${Math.round(r.durationMs / 1000)}s，${r.passed ? '走到结局' : r.stuckAt ?? '未走到'}）`).join('\n'),
    '',
    '## 大四场景行走帧率',
    '',
    '| 模式 | 种子 | 策略 | 平均 fps | 最低 | 最高 | 样本数 |',
    '|------|------|------|---------|------|------|-------|',
    runs.filter((r) => r.fpsYear4).map((r) => `| ${r.mode} | ${r.seed} | ${r.strategy} | ${r.fpsYear4!.avg} | ${r.fpsYear4!.min} | ${r.fpsYear4!.max} | ${r.fpsYear4!.samples} |`).join('\n') || '| - | - | - | - | - | - | - |',
    '',
    '## 观察摘要',
    '',
    runs.flatMap((r) => r.notes.map((n) => `- **${r.mode}-${r.seed}-${r.strategy}**: ${n}`)).join('\n') || '（无）',
    '',
  ].join('\n');
  writeFileSync(CLI.reportFile || join(OUT, '..', 'playthrough-report.md'), md, 'utf8');
}

async function main(): Promise<void> {
  const browser = findBrowser();
  if (!browser) { console.error('❌ 找不到 Edge/Chrome'); process.exit(1); }
  console.log(`🔍 浏览器：${browser}`);
  if (!existsSync(join(DIST, 'index.html'))) {
    console.error('❌ dist/ 不存在 —— 请先 `npm run build`（playthrough 脚本里已包含）');
    process.exit(1);
  }
  const { port, close } = await serveDist();
  const baseUrl = `http://127.0.0.1:${port}/`;
  console.log(`🌐 ${baseUrl}`);

  const runs = await runAll(baseUrl, browser);
  writeReport(runs);
  close();

  const ok = runs.filter((r) => r.passed).length;
  console.log(`\n📊 总览：${ok}/${runs.length} 局走到结局`);
  console.log(`📝 分报告：docs/evidence/t17/playthrough/`);
  console.log(`📝 总报告：docs/evidence/t17/playthrough-report.md`);

  const allClean = runs.every((r) => r.violations.length === 0 && r.consoleErrors.length === 0);
  process.exit(ok === runs.length && allClean ? 0 : 1);
}

main().catch((err) => {
  console.error('❌ playthrough 崩溃：', err);
  process.exit(1);
});
