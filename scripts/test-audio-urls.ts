// @ts-nocheck
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// -------- 纯函数测试 --------
// 在 Node 环境下 import.meta.env 是 undefined，我们手动给 assetUrl 一个最小模拟
// 直接测它的核心逻辑：路径拼接 + BASE_URL 替换 + 斜杠归一化
async function testAssetUrl(): Promise<{ ok: boolean; label: string; got?: string; want?: string }[]> {
  const envProxy = new Proxy({}, {
    get(_, prop) {
      if (prop === 'BASE_URL') return '/';
      return undefined;
    },
  });
  (globalThis as any).import = { meta: { env: envProxy } };
  const { assetUrl, audioUrl } = await import('../src/core/assetUrl.ts');
  const results: { ok: boolean; label: string; got?: string; want?: string }[] = [];

  function eq(label: string, got: string, want: string) {
    results.push({ ok: got === want, label, got, want });
  }

  eq('assetUrl("music/title.png")', assetUrl('music/title.png'), '/assets/music/title.png');
  eq('assetUrl("/music/title.png")', assetUrl('/music/title.png'), '/assets/music/title.png');
  eq('assetUrl("assets/music/title.png")', assetUrl('assets/music/title.png'), '/assets/music/title.png');
  eq('audioUrl("music/title", ogg)', audioUrl('music/title', 'ogg'), '/assets/audio/music/title.ogg');
  eq('audioUrl("music/title", mp3)', audioUrl('music/title', 'mp3'), '/assets/audio/music/title.mp3');
  eq('audioUrl("sfx/choice_confirm", ogg)', audioUrl('sfx/choice_confirm', 'ogg'), '/assets/audio/sfx/choice_confirm.ogg');
  eq('audioUrl("ambience/campus", ogg)', audioUrl('ambience/campus', 'ogg'), '/assets/audio/ambience/campus.ogg');

  return results;
}

// -------- 真实文件存在性测试（B61）--------
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const audioJson = JSON.parse(readFileSync(join(ROOT, 'src', 'data', 'audio.json'), 'utf-8'));

function checkAudioFiles(): { ok: boolean; label: string; got?: string }[] {
  const results: { ok: boolean; label: string; got?: string }[] = [];
  const find = (prefix: string, configs: Record<string, any>) => {
    for (const [cue, cfg] of Object.entries(configs)) {
      // cfg 可能是 volume: number（标题音乐）或 { cue, volume } 或 string/object
      let file = cue;
      const c = cfg as any;
      if (typeof c === 'object' && c.cue) file = c.cue;
      const ogg = join(ROOT, 'public', 'assets', 'audio', prefix, `${file}.ogg`);
      const mp3 = join(ROOT, 'public', 'assets', 'audio', prefix, `${file}.mp3`);
      const okOgg = existsSync(ogg);
      const okMp3 = existsSync(mp3);
      results.push({
        ok: okOgg && okMp3,
        label: `${prefix}/${cue}`,
        got: okOgg ? 'ogg✓' : 'ogg✗',
      });
    }
  };
  find('music', audioJson.music || {});
  find('ambience', audioJson.ambience || {});
  find('sfx', audioJson.sfx || {});
  return results;
}

// -------- 运行 --------
async function run() {
  const urlResults = await testAssetUrl();
  console.log('\n=== 路径拼接（assetUrl / audioUrl） ===');
  for (const r of urlResults) {
    if (r.ok) console.log(`  ✓ ${r.label} = ${r.got}`);
    else console.error(`  ✗ ${r.label}: got ${r.got}, want ${r.want}`);
  }

  console.log('\n=== 真实文件存在性（B61） ===');
  const fileResults = checkAudioFiles();
  let failed = 0;
  for (const r of fileResults) {
    if (r.ok) console.log(`  ✓ ${r.label}`);
    else { console.error(`  ✗ ${r.label} 缺少 ogg 或 mp3`); failed++; }
  }

  const allOk = urlResults.every((r) => r.ok) && failed === 0;
  console.log(`\n通过 ${urlResults.filter((r) => r.ok).length + fileResults.length - failed} / ${urlResults.length + fileResults.length}`);
  if (!allOk) process.exit(1);
}
run().catch((e) => { console.error(e); process.exit(1); });
