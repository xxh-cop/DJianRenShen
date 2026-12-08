/** 场景预览 URL 参数解析；纯函数便于 Node 测试。 */
import type { ScenerySeason, SceneryTime, SceneryWeather } from './sceneryTypes';

export interface PreviewParams {
  sceneId: string;
  time: SceneryTime;
  season: ScenerySeason;
  weather: SceneryWeather;
  invalid: string[];
}

const TIMES: SceneryTime[] = ['dawn', 'day', 'dusk', 'night'];
const SEASONS: ScenerySeason[] = ['spring', 'summer', 'autumn', 'winter'];
const WEATHERS: SceneryWeather[] = ['clear', 'cloudy', 'rain', 'snow'];

export function parsePreviewParams(
  search: string,
  sceneIds: readonly string[],
  defaults: { time?: SceneryTime; season?: ScenerySeason; weather?: SceneryWeather } = {},
): PreviewParams {
  const params = new URLSearchParams(search);
  const invalid: string[] = [];
  const requestedScene = params.get('preview') ?? 'dorm';
  const sceneId = sceneIds.includes(requestedScene) ? requestedScene : 'dorm';
  if (!sceneIds.includes(requestedScene)) invalid.push(`preview=${requestedScene}`);

  const read = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => {
    const value = params.get(key);
    if (!value) return fallback;
    if (allowed.includes(value as T)) return value as T;
    invalid.push(`${key}=${value}`);
    return fallback;
  };

  return {
    sceneId,
    time: read('time', TIMES, defaults.time ?? 'day'),
    season: read('season', SEASONS, defaults.season ?? 'autumn'),
    weather: read('weather', WEATHERS, defaults.weather ?? 'clear'),
    invalid,
  };
}

export const PREVIEW_OPTIONS = { times: TIMES, seasons: SEASONS, weathers: WEATHERS } as const;
