/**
 * F0A：统一资源地址构造器。
 *
 * Vite 会把 public/ 下的文件原样放到构建产物根目录，默认 import.meta.env.BASE_URL
 * 就是 '/'；部署到子路径时会自动变成 '/my-sub-path/'。
 *
 * 所有代码不要再写死 '/assets/...' 或 '/music/...'，统一通过 assetUrl() 构造。
 */

/** 归一化基础路径：去尾斜杠，开头保留一个 / */
function norm(base: string): string {
  const trimmed = base.replace(/\/+$/, '');
  if (!trimmed || trimmed === '/') return '';
  return trimmed.startsWith('/') ? trimmed : '/' + trimmed;
}

/** 构造 public/assets/{relative} 形式的 URL；重复斜杠会合并。 */
export function assetUrl(relative: string): string {
  const base = norm((import.meta as any).env?.BASE_URL ?? '/');
  const clean = relative.replace(/^\/+/, '').replace(/^assets\/+/, '');
  return `${base}/assets/${clean}`.replace(/\/+/g, '/');
}

/** 专门给音频文件用：传 "music/title"、"ambience/campus"、"sfx/choice_confirm" 这种。 */
export function audioUrl(file: string, ext: 'ogg' | 'mp3'): string {
  const clean = file.replace(/^\/+/, '').replace(/^audio\//, '');
  return assetUrl(`audio/${clean}.${ext}`);
}
