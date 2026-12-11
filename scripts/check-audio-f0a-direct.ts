/**
 * F0A：直接用 HTTP 请求验证 assetUrl 拼出来的音频地址。
 * 命令：npx tsx scripts/check-audio-f0a-direct.ts
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const audioJson = JSON.parse(readFileSync(join(ROOT, 'src', 'data', 'audio.json'), 'utf-8'));

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  let file = join(DIST, normalize(url.pathname).replace(/^\/+/, ''));
  try {
    if (statSync(file).isDirectory()) file = join(file, 'index.html');
    const ext = file.slice(file.lastIndexOf('.'));
    const mime: Record<string, string> = {
      '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.html': 'text/html; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
    };
    res.writeHead(200, { 'Content-Type': mime[ext] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  } catch { res.writeHead(404).end(); }
});

function normalize(p: string) {
  return p.replace(/\\/g, '/').replace(/^\/+/, '');
}

function check(file: string, ext: 'ogg' | 'mp3'): Promise<{ ok: boolean; url: string; type: string; status: number; size: number }> {
  const url = `http://127.0.0.1:${port}/assets/audio/${file}.${ext}`;
  return new Promise((res) => {
    import('node:http').then(({ get }) => {
      get(url, (r) => {
        let n = 0;
        r.on('data', (c) => n += c.length);
        r.on('end', () => res({ ok: r.headers['content-type']?.startsWith('audio/') ?? false, url, type: r.headers['content-type'] ?? '', status: r.statusCode ?? 0, size: n }));
      }).on('error', () => res({ ok: false, url, type: '', status: 0, size: 0 }));
    });
  });
}

const port = await new Promise<number>((resolve) => {
  server.listen(0, () => {
    const a = server.address();
    resolve(typeof a === 'object' && a ? a.port : 0);
  });
});

const audioFiles = new Set<string>();
for (const section of ['music', 'ambience', 'sfx'] as const) {
  const cfg = audioJson[section] as Record<string, any>;
  if (!cfg) continue;
  for (const [cue, v] of Object.entries(cfg)) {
    const file = typeof v === 'object' && v.cue ? v.cue : cue;
    audioFiles.add(`${section}/${file}`);
  }
}

const results: any[] = [];
for (const f of audioFiles) {
  const ogg = await check(f, 'ogg');
  const mp3 = await check(f, 'mp3');
  results.push({ f, ogg, mp3 });
}

let fail = 0;
for (const r of results) {
  const ok = r.ogg.ok && r.mp3.ok && r.ogg.size > 1000 && r.mp3.size > 1000;
  if (ok) console.log(`  ✓ ${r.f}  ogg:${r.ogg.size}B(${r.ogg.type})  mp3:${r.mp3.size}B(${r.mp3.type})`);
  else {
    fail++;
    console.error(`  ✗ ${r.f}  ogg=${r.ogg.status}(${r.ogg.type},${r.ogg.size}B)  mp3=${r.mp3.status}(${r.mp3.type},${r.mp3.size}B)`);
  }
}

server.close();
console.log(`\n${results.length - fail}/${results.length} 通过`);
process.exit(fail > 0 ? 1 : 0);
