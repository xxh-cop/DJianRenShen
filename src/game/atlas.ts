/**
 * 图鉴：结局与称号的收集进度。属于浏览器层，读取失败时静默降级。
 */
const ATLAS_KEY = 'dkey-life-atlas.v1';

export interface AtlasData {
  endings: string[];
  titles: string[];
}

function emptyAtlas(): AtlasData {
  return { endings: [], titles: [] };
}

export function loadAtlas(): AtlasData {
  try {
    const raw = localStorage.getItem(ATLAS_KEY);
    if (!raw) return emptyAtlas();
    const parsed = JSON.parse(raw) as Partial<AtlasData>;
    return {
      endings: Array.isArray(parsed.endings) ? parsed.endings : [],
      titles: Array.isArray(parsed.titles) ? parsed.titles : [],
    };
  } catch {
    return emptyAtlas();
  }
}

/** 解锁一个结局与若干称号，返回更新后的图鉴 */
export function unlockAtlas(endingId: string, titleNames: string[]): AtlasData {
  const atlas = loadAtlas();
  if (endingId && !atlas.endings.includes(endingId)) atlas.endings.push(endingId);
  for (const name of titleNames) {
    if (name && !atlas.titles.includes(name)) atlas.titles.push(name);
  }
  try {
    localStorage.setItem(ATLAS_KEY, JSON.stringify(atlas));
  } catch (error) {
    console.warn('[atlas] 写入图鉴失败', error);
  }
  return atlas;
}
