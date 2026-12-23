/**
 * 剧情文本占位符统一解析器。
 * 纯逻辑：不依赖 DOM，可用 tsx 单测。
 *
 * 支持占位符：
 *   {name}        主角名字（默认 "你"）
 *   {crush}       心动对象名字（根据 crushGender + crushVariant a/b 选）
 *   {school}      学校全名
 *   {ta:juan}     阿卷的代词（随主角性别：他/她）
 *   {ta:chen}     老陈的代词（随主角性别：他/她）
 *   {ta:lin}      小林的代词（随主角性别：他/她）
 *   {ta:crush}    心动对象的代词（随 crushGender：他/她）
 *   {ta:senior}   程远代词（固定 "他"）
 *
 * 开发模式（process.env.NODE_ENV !== 'production'）遇到未识别占位符会抛错；
 * 生产模式下原样保留，让 validate 后处理。
 */
import cast from '../data/cast.json';

export type Gender = 'male' | 'female';

export interface ResolveContext {
  /** 主角性别，决定室友代词（'male' | 'female'，或同源 string 都行） */
  playerGender?: Gender | string;
  /** 主角名字 */
  playerName?: string;
  /** 心动对象性别（开局选的） */
  crushGender?: Gender | string;
  /** 心动对象是 a（图书馆）还是 b（话剧社） */
  crushVariant?: 'a' | 'b';
}

const PRONOUNS_FROM_PLAYER: Record<string, keyof ResolveContext> = {
  juan: 'playerGender',
  chen: 'playerGender',
  lin: 'playerGender',
};

export function textResolve(text: string, ctx: ResolveContext): string {
  if (!text) return text;
  return text.replace(/\{([a-z]+)(?::([a-z_]+))?\}/g, (match, key: string, sub?: string) => {
    const value = resolveToken(key, sub, ctx);
    if (value === undefined) {
      // 未解析：开发模式报错，生产模式保留占位符让 validate 抓到
      if (!isProduction()) {
        throw new Error(
          `[textResolve] 未知占位符 ${match}，ctx=${JSON.stringify(ctx)}`,
        );
      }
      return match;
    }
    return value;
  });
}

/** 批量解析数组，保留空元素。 */
export function textResolveAll(lines: string[], ctx: ResolveContext): string[] {
  return lines.filter(Boolean).map((l) => textResolve(l, ctx));
}

function resolveToken(key: string, sub: string | undefined, ctx: ResolveContext): string | undefined {
  switch (key) {
    case 'name':
      return ctx.playerName?.trim() || '你';
    case 'school':
      return cast.school.fullName;
    case 'crush': {
      const g = normalizeGender(ctx.crushGender);
      const v = ctx.crushVariant ?? 'a';
      if (!g) return undefined;
      const names = (cast.crush.names as Record<string, Record<string, string>>)[g];
      return names?.[v];
    }
    case 'ta': {
      if (!sub) return undefined;
      if (sub === 'crush') return genderPronoun(ctx.crushGender);
      if (sub === 'senior') return '他';
      const ctxKey = PRONOUNS_FROM_PLAYER[sub];
      if (ctxKey) return genderPronoun(ctx.playerGender);
      return undefined;
    }
    default:
      return undefined;
  }
}

function normalizeGender(g: Gender | string | undefined): Gender | undefined {
  if (g === 'male' || g === 'female') return g;
  return undefined;
}

function genderPronoun(g: Gender | string | undefined): string | undefined {
  const ng = normalizeGender(g);
  if (!ng) return undefined;
  return ng === 'male' ? '他' : '她';
}

function isProduction(): boolean {
  try {
    // 直接写 import.meta.env.PROD：Vite 构建时会静态替换成 true / false。
    // 不能先赋给局部变量再走可选链，否则产物里会留下运行时不存在的 import.meta.env，
    // 导致正式构建仍按开发模式抛错，事件文本解析失败直接卡死游戏。
    const prod = import.meta.env.PROD;
    if (typeof prod === 'boolean') return prod;
  } catch { /* Node 下没有 import.meta.env */ }
  try {
    // Node 测试里没有 import.meta.env
    const env = (globalThis as unknown as { process?: { env?: Record<string, string> } }).process?.env;
    if (env?.NODE_ENV === 'production') return true;
    return !!env?.TRAE_CI_PROD; // validate/build 时可以设这个
  } catch {
    return false;
  }
}
