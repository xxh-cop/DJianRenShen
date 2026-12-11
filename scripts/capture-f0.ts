/**
 * F0 快速截图：CDP 直接调 Edge 截两张。
 *   npm run build && npx tsx scripts/capture-f0.ts
 * 输出：docs/evidence/f0/intro-station.png + report.png
 */
import { createServer } from 'node:http';
import { existsSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { createReadStream, statSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, normalize } from 'node:path';
import { tmpdir } from 'node:os';
// Node 22+ 内置 WebSocket，零运行时依赖
declare const WebSocket: typeof globalThis extends { WebSocket: infer W } ? W : any;

const DIST = join(process.cwd(), 'dist');
const OUT = join(process.cwd(), 'docs', 'evidence', 'f0');
mkdirSync(OUT, { recursive: true });

// 1) 起 HTTP 托管 dist
function serveDist(): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const rel = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
      let file = join(DIST, rel || 'index.html');
      if (!file.startsWith(DIST)) { res.writeHead(403).end(); return; }
      try {
        if (statSync(file).isDirectory()) file = join(file, 'index.html');
        const ext = file.slice(file.lastIndexOf('.'));
        const mime: Record<string, string> = {
          '.html': 'text/html; charset=utf-8',
          '.js': 'application/javascript; charset=utf-8',
          '.css': 'text/css; charset=utf-8',
          '.json': 'application/json; charset=utf-8',
          '.png': 'image/png', '.svg': 'image/svg+xml', '.ogg': 'audio/ogg',
          '.mp3': 'audio/mpeg', '.webp': 'image/webp',
        };
        res.writeHead(200, { 'Content-Type': mime[ext] ?? 'application/octet-stream' });
        createReadStream(file).pipe(res);
      } catch {
        res.writeHead(404).end();
      }
    });
    server.listen(0, () => {
      const addr = server.address();
      resolve(typeof addr === 'object' && addr ? addr.port : 5173);
    });
  });
}

// 2) 起 Edge --remote-debugging-port
async function spawnEdge(debugPort: number): Promise<string> {
  const profile = tmpdir() + '/edge-f0-profile';
  rmSync(profile, { recursive: true, force: true });
  mkdirSync(profile, { recursive: true });
  const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  console.log(`spawn Edge ${edge} --remote-debugging-port=${debugPort}`);
  const child = spawn(edge, [
    `--remote-debugging-port=${debugPort}`,
    '--headless=new', '--disable-gpu', '--no-sandbox',
    `--user-data-dir=${profile}`, '--window-size=1280,720', '--hide-scrollbars',
    '--disable-extensions', '--disable-background-networking', '--disable-default-apps',
    '--disable-sync', '--metrics-recording-only', '--no-first-run', '--no-default-browser-check',
    'about:blank',
  ], { stdio: 'ignore', detached: true, windowsHide: true });
  child.unref();
  child.on('error', (e) => console.error('Edge spawn error:', e));

  // 等 DevToolsActivePort 文件出现（最多 20 秒）
  const portFile = join(profile, 'DevToolsActivePort');
  console.log('waiting for', portFile);
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setTimeout(r, 200));
    if (existsSync(portFile)) {
      console.log('DevToolsActivePort ready');
      return readFileSync(portFile, 'utf-8').trim();
    }
  }
  // 退一步：直接用 HTTP 探测 CDP 端口
  for (let i = 0; i < 20; i++) {
    try {
      const http = await import('node:http');
      const ok = await new Promise<boolean>((res) => {
        const req = http.get(`http://127.0.0.1:${debugPort}/json/version`, (r) => {
          r.resume(); res(r.statusCode === 200);
        });
        req.on('error', () => res(false));
        req.setTimeout(2000, () => res(false));
      });
      if (ok) {
        console.log('CDP port ready');
        return String(debugPort);
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('Edge CDP 未起来');
}

// 3) 截一张屏
async function capture(wsUrl: string, file: string, script?: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 1;
    const pending = new Map<number, (err: unknown, res?: any) => void>();
    function send(method: string, params: any = {}) {
      const myId = id++;
      return new Promise<any>((res, rej) => {
        pending.set(myId, (e, r) => e ? rej(e) : res(r));
        ws.send(JSON.stringify({ id: myId, method, params }));
      });
    }
    ws.addEventListener('message', (ev: MessageEvent) => {
      try {
        const msg = JSON.parse(String(ev.data));
        if (msg.id) {
          const cb = pending.get(msg.id);
          if (cb) { pending.delete(msg.id); cb(null, msg.result); }
        }
      } catch {}
    });
    ws.addEventListener('open', async () => {
      try {
        if (script) {
          await send('Runtime.evaluate', { expression: script, awaitPromise: true, returnByValue: true });
        }
        // 等 1.2s 让 canvas 渲染完
        await new Promise((r) => setTimeout(r, 1200));
        const res = await send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(file, Buffer.from(res.data, 'base64'));
        console.log(`  ✓ ${file}`);
        ws.close();
        resolve();
      } catch (e) { reject(e); }
    });
    ws.addEventListener('error', reject);
  });
}

// ====== 主流程 ======
const serverPort = await serveDist();
const debugPort = 9222;
const edge = await spawnEdge(debugPort);
console.log(`Edge ready, CDP port=${edge}, preview=http://127.0.0.1:${serverPort}`);

// 先开一个页，等一下让 Page.target 出来
const wsBase = `ws://127.0.0.1:${debugPort}`;

// 简单办法：直接 open 目标页 + 等渲染 + 截图
await (async () => {
  // 用 HTTP 拿到 list targets
  const http = await import('node:http');
  const targets: any = await new Promise((res) => {
    http.get(`http://127.0.0.1:${debugPort}/json/list`, (r) => {
      let d = ''; r.on('data', (c) => d += c); r.on('end', () => res(JSON.parse(d)));
    });
  });
  const page = targets.find((t: any) => t.type === 'page' && t.webSocketDebuggerUrl);
  if (!page) throw new Error('找不到页面 target');
  const wsUrl = page.webSocketDebuggerUrl;

  // 导航到快速模式开场
  await capture(wsUrl, join(OUT, 'intro.png'),
    `location.href='http://127.0.0.1:${serverPort}/?mode=quick';`);
})();

// 第二次：用新页走完整局到报告
await (async () => {
  const http = await import('node:http');
  const targets: any = await new Promise((res) => {
    http.get(`http://127.0.0.1:${debugPort}/json/list`, (r) => {
      let d = ''; r.on('data', (c) => d += c); r.on('end', () => res(JSON.parse(d)));
    });
  });
  const page = targets.find((t: any) => t.type === 'page' && t.webSocketDebuggerUrl);
  if (!page) throw new Error('找不到页面 target');
  const wsUrl = page.webSocketDebuggerUrl;

  // 等页面加载完，注入脚本一直按 D 直到出现 "结局报告" 文字
  const script = `
(async () => {
  location.href = 'http://127.0.0.1:${serverPort}/?mode=quick&seed=42';
  await new Promise(r => setTimeout(r, 2500));
  // 简单：持续触发键盘事件直到看到报告 DOM
  const start = Date.now();
  const keyD = new KeyboardEvent('keydown', { key: 'd', code: 'KeyD' });
  const keyDUp = new KeyboardEvent('keyup', { key: 'd', code: 'KeyD' });
  while (Date.now() - start < 60000) {
    if (document.querySelector('.report-panel')) break;
    document.dispatchEvent(keyD);
    await new Promise(r => setTimeout(r, 120));
    document.dispatchEvent(keyDUp);
    await new Promise(r => setTimeout(r, 60));
  }
  return { hasReport: !!document.querySelector('.report-panel'), elapsed: Date.now() - start };
})();
  `;
  await capture(wsUrl, join(OUT, 'report.png'), script);
})();

console.log('\n完成。目录：', OUT);
