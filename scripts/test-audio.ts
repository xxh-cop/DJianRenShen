/** 音频设置与选曲规则测试：npm run test:audio */
import { readFileSync, existsSync } from 'node:fs';
import {
  AUDIO_SETTINGS_KEY,
  DEFAULT_AUDIO_SETTINGS,
  MUSIC_CUES,
  SFX_KEYS,
  ambienceVolumeForTime,
  isHeartbreak,
  mergeAudioSettings,
  musicRateForYear,
  resolveMusicCue,
  shouldPlaySfx,
} from '../src/core/audio';
import audioData from '../src/data/audio.json';

let failures = 0;
function check(name: string, condition: boolean): void {
  if (condition) console.log(`✓ ${name}`);
  else {
    failures += 1;
    console.error(`✗ ${name}`);
  }
}

check('默认音量均在 0～1', ['master', 'music', 'sfx', 'ambience'].every((key) => {
  const value = DEFAULT_AUDIO_SETTINGS[key as keyof typeof DEFAULT_AUDIO_SETTINGS];
  return typeof value === 'number' && value >= 0 && value <= 1;
}));
check('损坏设置回退默认值', JSON.stringify(mergeAudioSettings({ master: 9, music: -2, sfx: 'x' })) === JSON.stringify({
  ...DEFAULT_AUDIO_SETTINGS, master: 1, music: 0,
}));
check('局部设置合并保留其他项', mergeAudioSettings({ music: 0.2 }).music === 0.2
  && mergeAudioSettings({ music: 0.2 }).sfx === DEFAULT_AUDIO_SETTINGS.sfx);
check('设置存储 key 独立于存档', AUDIO_SETTINGS_KEY === 'dkey-life-audio-settings');

const state = { attrs: { mood: 10 }, flags: [] as string[] };
check('道心破碎优先于学年曲', resolveMusicCue({ screen: 'game', year: 2, state }) === 'heartbreak');
check('心碎标记优先', isHeartbreak({ attrs: { mood: 80 }, flags: ['heartbroken'] }));
check('名场面按 musicCue 切换', resolveMusicCue({ screen: 'game', year: 1, vista: 'winter_library', musicCue: 'vista' }) === 'vista');
check('未知 cue 回退 vista', resolveMusicCue({ screen: 'game', year: 1, vista: 'x', musicCue: 'unknown' }) === 'vista');
check('送别与结局优先', resolveMusicCue({ screen: 'farewell', year: 4, state }) === 'farewell'
  && resolveMusicCue({ screen: 'ending', year: 4 }) === 'farewell');
check('标题曲', resolveMusicCue({ screen: 'title', year: 1 }) === 'title');
check('学年曲 1～4', [1, 2, 3, 4].every((year) => resolveMusicCue({ screen: 'game', year }) === `year${year}`));
check('学年速率递增', musicRateForYear(4) > musicRateForYear(1));
check('夜晚降低人声音量', ambienceVolumeForTime(0.5, 'night') < ambienceVolumeForTime(0.5, 'day'));
check('音效节流', !shouldPlaySfx(100, 150, 100) && shouldPlaySfx(100, 250, 100));

check('audio.json 覆盖 8 首音乐', MUSIC_CUES.every((cue) => Boolean(audioData.music[cue as keyof typeof audioData.music])));
const sceneIds = (JSON.parse(readFileSync(new URL('../src/data/scenes.json', import.meta.url), 'utf8')) as { scenes: Array<{ id: string }> }).scenes.map((scene) => scene.id);
check('24 场景都有环境音映射', sceneIds.every((id) => Boolean(audioData.ambience[id as keyof typeof audioData.ambience])));
check('音效表覆盖全部 SFX key', SFX_KEYS.every((key) => Boolean(audioData.sfx[key as keyof typeof audioData.sfx])));

const manifest = JSON.parse(readFileSync(new URL('../public/assets/audio/manifest.json', import.meta.url), 'utf8')) as {
  music: Record<string, { ogg: string; mp3: string }>;
  ambience: Record<string, { ogg: string; mp3: string }>;
  sfx: Record<string, { ogg: string; mp3: string }>;
};
check('manifest 覆盖 8 首音乐', MUSIC_CUES.every((cue) => Boolean(manifest.music[cue])));
check('manifest 覆盖全部环境音', Object.values(audioData.ambience).every((item) => Boolean(manifest.ambience[item.cue]))
  && Object.values(audioData.weather).every((item) => Boolean(manifest.ambience[item.cue])));
check('manifest 覆盖全部音效', SFX_KEYS.every((key) => Boolean(manifest.sfx[key])));
const files = [
  ...Object.values(manifest.music), ...Object.values(manifest.ambience), ...Object.values(manifest.sfx),
].flatMap((item) => [item.ogg, item.mp3]);
check('每个音频都有 ogg / mp3 文件', files.every((file) => existsSync(new URL(`../public/assets/audio/${file}`, import.meta.url))));

if (failures === 0) {
  console.log('\n🎉 音频测试全部通过');
  process.exit(0);
}
console.error(`\n💥 ${failures} 个音频测试失败`);
process.exit(1);
