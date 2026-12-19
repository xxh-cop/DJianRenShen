/**
 * C1 开场验收截图：npx tsx scripts/capture-c1.ts [baseURL]
 * 默认连接已启动的 http://127.0.0.1:4173（npm run preview）。
 * 使用本机 Edge / Chrome 的 CDP，不增加依赖；输出 docs/art/review/c1/。
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const baseUrl = process.argv[2] ?? 'http://127.0.0.1:4173';
const outDir = join(process.cwd(), 'docs', 'art', 'review', 'c1');

function findBrowser(): string | null {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ].filter((path): path is string => Boolean(path));
  return candidates.find((path) => existsSync(path)) ?? null;
}

interface CdpSession {
  send(method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>>;
  close(): void;
  errors: string[];
}

async function connectCdp(port: number): Promise<CdpSession> {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json() as Array<{
    type: string;
    webSocketDebuggerUrl?: string;
  }>;
  const page = targets.find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
  if (!page?.webSocketDebuggerUrl) throw new Error('未找到 Chromium page target');
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener('open', () => resolve(), { once: true });
    socket.addEventListener('error', () => reject(new Error('CDP 连接失败')), { once: true });
  });
  let nextId = 1;
  const pending = new Map<number, (value: Record<string, unknown>) => void>();
  const errors: string[] = [];
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data)) as {
      id?: number;
      result?: Record<string, unknown>;
      method?: string;
      params?: Record<string, unknown>;
    };
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)?.(message.result ?? {});
      pending.delete(message.id);
      return;
    }
    if (message.method === 'Runtime.exceptionThrown') {
      const details = message.params?.exceptionDetails as { text?: string } | undefined;
      errors.push(details?.text ?? 'Runtime.exceptionThrown');
    }
  });
  return {
    errors,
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
  const result = await session.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
  return (result.result as { value?: T } | undefined)?.value as T;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor<T>(session: CdpSession, expression: string, label: string, timeout = 15_000): Promise<T> {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const value = await evaluate<T>(session, expression);
    if (value) return value;
    await sleep(150);
  }
  throw new Error(`等待超时：${label}`);
}

async function capture(session: CdpSession, name: string): Promise<void> {
  const result = await session.send('Page.captureScreenshot', { format: 'png' });
  const data = String(result.data ?? '');
  if (!data) throw new Error(`截图失败：${name}`);
  writeFileSync(join(outDir, `${name}.png`), Buffer.from(data, 'base64'));
  console.log(`  📷 ${name}.png`);
}

async function key(session: CdpSession, type: 'keyDown' | 'keyUp', code: string, keyName: string, vk: number): Promise<void> {
  await session.send('Input.dispatchKeyEvent', {
    type,
    code,
    key: keyName,
    windowsVirtualKeyCode: vk,
    nativeVirtualKeyCode: vk,
  });
}

async function main(): Promise<void> {
  const browserPath = findBrowser();
  if (!browserPath) throw new Error('未找到 Edge / Chrome，可用 CHROME_PATH 指定');
  const profile = mkdtempSync(join(tmpdir(), 'dkey-c1-'));
  const { spawn } = await import('node:child_process');
  const child = spawn(browserPath, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--window-size=1366,768',
    'about:blank',
  ], { stdio: 'ignore' });

  let session: CdpSession | null = null;
  try {
    const portFile = join(profile, 'DevToolsActivePort');
    let port = 0;
    for (let i = 0; i < 100 && !port; i++) {
      if (existsSync(portFile)) port = Number.parseInt(readFileSync(portFile, 'utf8').split('\n')[0] ?? '', 10) || 0;
      if (!port) await sleep(200);
    }
    if (!port) throw new Error('浏览器未暴露 CDP 端口');
    session = await connectCdp(port);
    await session.send('Page.enable');
    await session.send('Runtime.enable');
    await session.send('Emulation.setDeviceMetricsOverride', {
      width: 1366,
      height: 657,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await session.send('Page.navigate', { url: baseUrl });
    await waitFor(session, `Boolean(document.querySelector('[data-action="quick"]'))`, '标题页');
    await sleep(500);

    const title = await evaluate<{ canvasTexts: string[]; htmlSubtitle: string }>(session, `(() => {
      const scene = window.__dkeyGame.scene.getScene('TitleScene');
      return {
        canvasTexts: scene.children.list.filter(o => o.type === 'Text').map(o => o.text),
        htmlSubtitle: document.querySelector('.screen-title-sub')?.textContent ?? '',
      };
    })()`);
    console.log('标题检查：', JSON.stringify(title));

    await evaluate(session, `document.querySelector('[data-action="quick"]').click()`);
    await waitFor(session, `Boolean(document.querySelector('[data-action="confirm"]')?.offsetParent)`, '设置页');
    await evaluate(session, `document.querySelector('[data-action="confirm"]').click()`);
    await waitFor(session, `(() => {
      const s = window.__dkeyGame.scene.getScene('RoadScene');
      return s?.scene?.isActive() && s.player && s.scheduled?.length >= 0;
    })()`, 'RoadScene');
    await sleep(1200);

    const layout = await evaluate<Record<string, number | string>>(session, `(() => {
      const canvas = document.querySelector('canvas');
      const rect = canvas.getBoundingClientRect();
      const s = window.__dkeyGame.scene.getScene('RoadScene');
      return {
        width: rect.width,
        height: rect.height,
        left: rect.left,
        top: rect.top,
        expectedScale: 657 / 360,
        station: s.stationKind,
      };
    })()`);
    console.log('布局检查：', JSON.stringify(layout));
    mkdirSync(outDir, { recursive: true });
    await capture(session, '01-before-walk');

    await key(session, 'keyDown', 'KeyD', 'd', 68);
    await sleep(550);
    await capture(session, '02-walking');
    await waitFor(session, `window.__dkeyGame.scene.getScene('RoadScene').waiting`, '序章事件触发', 6000);
    await key(session, 'keyUp', 'KeyD', 'd', 68);

    // T10：首次序章前会先弹 Quiz 前测；截图流程跳过答题，直接进入序章事件。
    await waitFor(session, `Boolean(document.querySelector('.quiz-skip') && !document.querySelector('.quiz-skip').classList.contains('hidden'))`, '前测跳过按钮', 6000);
    await evaluate(session, `document.querySelector('.quiz-skip').click()`);

    await waitFor(session, `Boolean(document.querySelector('.narrative-skip') && !document.querySelector('.narrative-skip').classList.contains('hidden'))`, '序章跳过按钮');
    await evaluate(session, `document.querySelector('.narrative-skip').click()`);
    await waitFor(session, `window.__dkeyGame.scene.getScene('RoadScene').timeFlipActive`, '年份翻转开始');
    await sleep(680);
    await capture(session, '03-time-flip');
    await waitFor(session, `!window.__dkeyGame.scene.getScene('RoadScene').timeFlipActive && window.__dkeyGame.scene.getScene('RoadScene').introArrived`, '四年前后站台');
    await sleep(350);
    await capture(session, '04-arrival-2022');

    const arrival = await evaluate<Record<string, unknown>>(session, `(() => {
      const s = window.__dkeyGame.scene.getScene('RoadScene');
      return {
        scene: s.state.sceneId,
        station: s.stationKind,
        playerX: s.playerX,
        luggageVisible: s.player.luggage.visible,
        distance: s.distance,
        cameraScrollX: s.cameras.main.scrollX,
      };
    })()`);
    console.log('到达检查：', JSON.stringify(arrival));
    if (session.errors.length) throw new Error(`浏览器异常：${session.errors.join('; ')}`);
    console.log('✅ C1 浏览器开场流程通过');
  } finally {
    session?.close();
    child.kill();
    setTimeout(() => rmSync(profile, { recursive: true, force: true }), 300);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
