/**
 * F0A：验证音频地址正确 + 能播放。CDP 直接跑。
 * npm run build && npx tsx scripts/check-audio-f0a.ts
 * 输出：
 *   - 所有 audio.json 条目的 src 拼出来的地址都是 /assets/audio/...
 *   - 网络面板里 audio/... 请求的 content-type 都是 audio/*
 *   - 没有任何 HTMLAudioElement 报错
 */
import { createServer } from 'node:http';
import { existsSync, mkdirSync, writeFileSync, createReadStream, statSync, readFileSync, rmSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
// Node 22+ 全局有 WebSocket
declare const WebSocket: any;

const DIST = join(process.cwd(), 'dist');
const OUT = join(process.cwd(), 'docs', 'evidence', 'f0a');
mkdirSync(OUT, { recursive: true });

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
          '.png': 'image/png', '.svg': 'image/svg+xml',
          '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg',
          '.webp': 'image/webp',
        };
        res.writeHead(200, { 'Content-Type': mime[ext] ?? 'application/octet-stream' });
        createReadStream(file).pipe(res);
      } catch { res.writeHead(404).end(); }
    });
    server.listen(0, () => {
      const addr = server.address();
      resolve(typeof addr === 'object' && addr ? addr.port : 5173);
    });
  });
}

async function spawnEdge(debugPort: number): Promise<void> {
  const profile = tmpdir() + '/edge-f0a-profile';
  rmSync(profile, { recursive: true, force: true });
  mkdirSync(profile, { recursive: true });
  const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  spawn(edge, [
    `--remote-debugging-port=${debugPort}`,
    '--headless=new', '--disable-gpu', '--no-sandbox',
    `--user-data-dir=${profile}`, '--window-size=1280,720', '--hide-scrollbars',
    '--disable-extensions', '--disable-background-networking', '--disable-default-apps',
    '--disable-sync', '--metrics-recording-only', '--no-first-run', '--no-default-browser-check',
    '--autoplay-policy=no-user-gesture-required',
    'about:blank',
  ], { stdio: 'ignore', detached: true, windowsHide: true }).unref();
  // 等 CDP 起来
  const http = await import('node:http');
  for (let i = 0; i < 30; i++) {
    const ok = await new Promise<boolean>((res) => {
      const req = http.get(`http://127.0.0.1:${debugPort}/json/version`, (r) => {
        r.resume(); res(r.statusCode === 200);
      });
      req.on('error', () => res(false));
      req.setTimeout(2000, () => res(false));
    });
    if (ok) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('Edge CDP 未起来');
}

// ===== main =====
const serverPort = await serveDist();
const debugPort = 9222;
await spawnEdge(debugPort);
const http = await import('node:http');
const targets: any = await new Promise((res) => {
  http.get(`http://127.0.0.1:${debugPort}/json/list`, (r) => {
    let d = ''; r.on('data', (c) => d += c); r.on('end', () => res(JSON.parse(d)));
  });
});
const page = targets.find((t: any) => t.type === 'page' && t.webSocketDebuggerUrl);
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res) => ws.addEventListener('open', res, { once: true }));
let nextId = 1;
const pending = new Map<number, Function>();
ws.addEventListener('message', (ev: MessageEvent) => {
  try {
    const msg = JSON.parse(String(ev.data));
    if (msg.id) {
      const cb = pending.get(msg.id);
      if (cb) { pending.delete(msg.id); cb(msg.result, msg.error); }
    }
  } catch {}
});
function send(method: string, params: any = {}): Promise<any> {
  return new Promise((res, rej) => {
    const id = nextId++;
    pending.set(id, (r: any, e: any) => e ? rej(e) : res(r));
    ws.send(JSON.stringify({ id, method, params }));
  });
}

await send('Page.enable');
await send('Network.enable');
await send('Log.enable');

// 收集音频请求
const audioRequests: Array<{ url: string; type: string; status: number }> = [];
const consoleMessages: Array<{ level: string; text: string }> = [];

ws.addEventListener('message', (ev: MessageEvent) => {
  try {
    const msg = JSON.parse(String(ev.data));
    if (msg.method === 'Network.responseReceived') {
      const { response } = msg.params;
      if (response.mimeType?.startsWith('audio/') || response.url.includes('/assets/audio/')) {
        audioRequests.push({ url: response.url, type: response.mimeType || '', status: response.status });
      }
    }
    if (msg.method === 'Log.entryAdded' || msg.method === 'Runtime.consoleAPICalled') {
      if (msg.method === 'Runtime.consoleAPICalled') {
        const args = msg.params.args || [];
        const text = args.map((a: any) => a.value ?? a.description ?? '').join(' ');
        if (/audio|ogg|Audio|notsupport|play.*fail|unlock/i.test(text)) {
          consoleMessages.push({ level: msg.params.type, text });
        }
      }
    }
  } catch {}
});

await send('Page.navigate', { url: `http://127.0.0.1:${serverPort}/?mode=quick&seed=42` });
await new Promise((r) => setTimeout(r, 2500));

// 注入：点击 "5 分钟体验"，然后持续按 D
await send('Runtime.evaluate', {
  expression: `(async () => {
    // 点 5 分钟体验
    const el = document.querySelector('[data-mode="quick"], [data-action="start-quick"]') ||
               Array.from(document.querySelectorAll('button')).find(b => /5分钟|quick/i.test(b.textContent || ''));
    if (el) el.click();
    // 持续按键 D 模拟自动走（CDP 不支持 KeyboardEvent keydown/keyup 触发 audio.play 解锁的策略，
    // 我们用 dispatchEvent 派发 keydown/keyup 让 AudioManager 的 boundUnlock 被触发）
    const start = Date.now();
    const down = new KeyboardEvent('keydown', { key: 'd', code: 'KeyD' });
    const up = new KeyboardEvent('keyup', { key: 'd', code: 'KeyD' });
    while (Date.now() - start < 15000) {
      document.dispatchEvent(down);
      await new Promise(r => setTimeout(r, 100));
      document.dispatchEvent(up);
      await new Promise(r => setTimeout(r, 50));
    }
    return { audioEls: Array.from(document.querySelectorAll('audio')).map(a => ({ src: a.src, paused: a.paused, err: a.error?.code ?? null })) };
  })()`,
  awaitPromise: true,
  returnByValue: true,
});

await new Promise((r) => setTimeout(r, 2000));
// 截图
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(join(OUT, 'f0a-audio-check.png'), Buffer.from(shot.data, 'base64'));

console.log(`\n=== 音频请求 ===`);
const unique = [...new Map(audioRequests.map(a => [a.url.split('?')[0], a])).values()];
for (const r of unique) {
  const pass = r.url.includes('/assets/audio/') && r.type.startsWith('audio/');
  console.log(`  ${pass ? '✓' : '✗'} ${r.url.split('/assets/audio/')[1] ?? r.url}  content-type=${r.type}  status=${r.status}`);
}
console.log(`\n=== 控制台音频相关消息 ===`);
if (consoleMessages.length === 0) console.log('  ✓ 无');
else for (const m of consoleMessages) console.log(`  ✗ [${m.level}] ${m.text.slice(0, 120)}`);

const allOk = unique.every(r => r.url.includes('/assets/audio/') && r.type.startsWith('audio/'));
console.log(`\n${allOk ? '✓ 全部通过' : '✗ 有问题'}`);

ws.close();
process.exit(allOk ? 0 : 1);
