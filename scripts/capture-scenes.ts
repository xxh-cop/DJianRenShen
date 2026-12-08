/**
 * 场景截图脚本：npx tsx scripts/capture-scenes.ts
 *
 * 不依赖 Playwright：直接用本机的 Chromium 内核浏览器（Edge / Chrome）走 CDP，
 * 打开预览页的 `?capture=all` 批量导出（24 场景 × 四时段 + 六个名场面），
 * 再把 canvas.toDataURL 的结果写成 PNG 落到 docs/art/scenes/。
 *
 * 需要先 `npm run build`（脚本会静态托管 dist/）。找不到浏览器时明确退出，不生成占位截图。
 */
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createReadStream, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';

const outDir = join(process.cwd(), 'docs', 'art', 'scenes');
const distDir = join(process.cwd(), 'dist');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function findBrowser(): string | null {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter((path): path is string => Boolean(path));
  return candidates.find((path) => existsSync(path)) ?? null;
}

function serveDist(): Promise<{ port: number; close: () => void }> {
  return new Promise((resolve) => {
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      const relative = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
      let file = join(distDir, relative || 'index.html');
      if (!file.startsWith(distDir)) {
        response.writeHead(403).end();
        return;
      }
      if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
      if (!existsSync(file)) {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
      createReadStream(file).pipe(response);
    });
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      resolve({ port, close: () => server.close() });
    });
  });
}

interface CdpSession {
  send(method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>>;
  close(): void;
}

async function connectCdp(port: number): Promise<CdpSession> {
  const targets = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as Array<{
    type: string;
    webSocketDebuggerUrl?: string;
  }>;
  const page = targets.find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
  if (!page?.webSocketDebuggerUrl) throw new Error('未找到可用的页面 target');
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener('open', () => resolve(), { once: true });
    socket.addEventListener('error', () => reject(new Error('CDP 连接失败')), { once: true });
  });
  let nextId = 1;
  const pending = new Map<number, (value: Record<string, unknown>) => void>();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data)) as { id?: number; result?: Record<string, unknown> };
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)?.(message.result ?? {});
      pending.delete(message.id);
    }
  });
  return {
    send(method, params = {}) {
      const id = nextId++;
      return new Promise((resolve) => {
        pending.set(id, resolve);
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
    close: () => socket.close(),
  };
}

async function evaluate<T>(session: CdpSession, expression: string): Promise<T> {
  const result = await session.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  const value = (result.result as { value?: T } | undefined)?.value;
  return value as T;
}

async function main(): Promise<void> {
  const browserPath = findBrowser();
  if (!browserPath) {
    console.error('未找到 Chromium 内核浏览器（可用 CHROME_PATH 指定）。未生成伪造截图。');
    process.exitCode = 2;
    return;
  }
  if (!existsSync(join(distDir, 'index.html'))) {
    console.error('缺少 dist/，请先运行 npm run build。未生成伪造截图。');
    process.exitCode = 2;
    return;
  }

  const server = await serveDist();
  const profile = mkdtempSync(join(tmpdir(), 'scenery-capture-'));
  const { spawn } = await import('node:child_process');
  const child = spawn(browserPath, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--window-size=1280,720',
    'about:blank',
  ], { stdio: 'ignore' });

  let session: CdpSession | null = null;
  try {
    const portFile = join(profile, 'DevToolsActivePort');
    let port = 0;
    for (let attempt = 0; attempt < 100 && !port; attempt++) {
      if (existsSync(portFile)) {
        const [line] = readFileSync(portFile, 'utf8').split('\n');
        port = Number.parseInt(line ?? '', 10) || 0;
      }
      if (!port) await new Promise((resolve) => setTimeout(resolve, 200));
    }
    if (!port) throw new Error('浏览器未暴露调试端口');

    session = await connectCdp(port);
    await session.send('Page.enable');
    await session.send('Runtime.enable');
    const portraitOnly = process.argv.includes('--portrait-only');
    const npcOnly = process.argv.includes('--npc-only');
    let captures: Record<string, string> = {};
    if (portraitOnly) {
      await session.send('Page.navigate', {
        url: `http://127.0.0.1:${server.port}/?preview=dorm&capture=1&portrait=juan&mood=smile`,
      });
    } else if (npcOnly) {
      // 只重出角色 / NPC 验收图，避免为小幅素材修正重跑全部场景。
      const npcScenes = [
        'school_gate', 'dorm', 'playground', 'library', 'canteen',
        'train_station', 'shopping_street', 'convenience_store', 'exam_hall', 'job_fair',
      ];
      for (const sceneId of npcScenes) {
        for (const time of ['day', 'night']) {
          await session.send('Page.navigate', {
            url: `http://127.0.0.1:${server.port}/?preview=${sceneId}&time=${time}&weather=clear&capture=1`,
          });
          let dataUrl = '';
          for (let attempt = 0; attempt < 100 && !dataUrl; attempt++) {
            await new Promise((resolve) => setTimeout(resolve, 200));
            dataUrl = await evaluate<string>(session, `window.__sceneryCaptures?.current ?? ''`);
          }
          if (!dataUrl) throw new Error(`NPC 截图超时：${sceneId}-${time}`);
          captures[`npc-${sceneId}-${time}`] = dataUrl;
        }
      }
    } else {
      await session.send('Page.navigate', { url: `http://127.0.0.1:${server.port}/?preview=dorm&capture=all` });

      let done = false;
      // 每张截图都要预热粒子（雨雪 / 落叶 / 烟花），整批需要十几分钟量级的余量。
      for (let attempt = 0; attempt < 1800 && !done; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        done = await evaluate<boolean>(
          session,
          `document.querySelector('canvas')?.dataset.previewCaptureDone === '1'`,
        );
      }
      if (!done) {
        const progress = await evaluate<string>(
          session,
          `document.querySelector('canvas')?.dataset.previewCaptureProgress ?? 'unknown'`,
        );
        throw new Error(`批量导出未在 15 分钟内完成，最后进度：${progress}`);
      }
      const captureError = await evaluate<string>(
        session,
        `document.querySelector('canvas')?.dataset.previewCaptureError ?? ''`,
      );
      if (captureError) throw new Error(`预览页导出失败：${captureError}`);

      // 先取出本页批量截图，再导航到头像验收页，避免 window 状态被重置。
      const payload = await evaluate<string>(session, 'JSON.stringify(window.__sceneryCaptures ?? {})');
      captures = JSON.parse(payload) as Record<string, string>;

      // 额外导出一张对话头像的实际渲染图（64×64 源图，显示在预览中央）。
      await session.send('Page.navigate', {
        url: `http://127.0.0.1:${server.port}/?preview=dorm&capture=1&portrait=juan&mood=smile`,
      });
    }
    let portraitReady = false;
    if (!npcOnly) {
      for (let attempt = 0; attempt < 100 && !portraitReady; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 200));
        portraitReady = await evaluate<boolean>(
          session,
          `document.querySelector('canvas')?.dataset.previewCapture === 'portrait'`,
        );
      }
      if (portraitReady) {
        const portrait = await evaluate<string>(
          session,
          `window.__sceneryCaptures?.portrait ?? ''`,
        );
        if (portrait) {
          const base64 = portrait.slice(portrait.indexOf(',') + 1);
          writeFileSync(join(outDir, '..', 'characters', 'dialog-portrait-preview.png'), Buffer.from(base64, 'base64'));
        }
      }
    }

    mkdirSync(outDir, { recursive: true });
    let written = 0;
    for (const [name, dataUrl] of Object.entries(captures)) {
      const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
      writeFileSync(join(outDir, `${name}.png`), Buffer.from(base64, 'base64'));
      written += 1;
    }
    if (portraitOnly) console.log('✓ 已导出头像验收图到 docs/art/characters/dialog-portrait-preview.png');
    else if (npcOnly) console.log(`✓ 已导出 ${written} 张 NPC 验收图到 docs/art/scenes/`);
    else console.log(`✓ 已导出 ${written} 张截图到 docs/art/scenes/`);
    if (written === 0 && !portraitOnly) process.exitCode = 1;
  } catch (error) {
    console.error(`截图未完成：${String(error)}`);
    process.exitCode = 1;
  } finally {
    session?.close();
    child.kill();
    server.close();
    // 等浏览器退出后再清理临时 profile；清理失败不影响已导出的截图。
    await new Promise<void>((resolve) => {
      if (child.exitCode !== null) resolve();
      else {
        child.once('exit', () => resolve());
        setTimeout(resolve, 2000);
      }
    });
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    } catch {
      // 浏览器可能仍在释放临时目录，忽略。
    }
  }
}

void main();
