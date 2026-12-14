/**
 * textResolve 单元测试。跑法：npx.cmd tsx tests/textResolve.test.ts
 * 覆盖：主角男/女 × 心动女/男 × 室友代词 + 心动代词 + 心动名字 + 校名
 */
import cast from '../src/data/cast.json';
import { textResolve, type ResolveContext } from '../src/core/textResolve';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ✗ ${name} — ${(e as Error).message}`);
    failed++;
  }
}

function assertEqual(actual: unknown, expected: unknown, msg = ''): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${msg} 期望 ${JSON.stringify(expected)}, 实际 ${JSON.stringify(actual)}`);
  }
}

function assertNoTA(text: string, msg = ''): void {
  if (/TA|小美|小帅/.test(text)) {
    throw new Error(`${msg} 发现旧占位符：${text}`);
  }
}

function assertNoPlaceholder(text: string, msg = ''): void {
  if (/\{[a-z]+(?::[a-z_]+)?\}/.test(text)) {
    throw new Error(`${msg} 有未解析占位符：${text}`);
  }
}

// ── 主角男 × 心动女 ──
{
  const ctx: ResolveContext = {
    playerGender: 'male',
    playerName: '小陈',
    crushGender: 'female',
    crushVariant: 'a',
  };

  test('主角男：阿卷代词是他', () => {
    const got = textResolve('{ta:juan} 放慢了半步', ctx);
    assertEqual(got, '他 放慢了半步');
    assertNoPlaceholder(got);
    assertNoTA(got);
  });

  test('主角男：三位室友代词全是他', () => {
    const got = textResolve('{ta:juan}、{ta:chen}、{ta:lin}', ctx);
    assertEqual(got, '他、他、他');
    assertNoPlaceholder(got);
  });

  test('主角男：心动线女 → 名字许知夏，代词她', () => {
    const got = textResolve('{crush} 递来报名表，{ta:crush} 小声说谢谢', ctx);
    assertEqual(got, '许知夏 递来报名表，她 小声说谢谢');
    assertNoPlaceholder(got);
    assertNoTA(got);
  });

  test('主角男：心动线 b 话剧社 → 名字叶小满', () => {
    const got = textResolve('{crush} 在后台忙', { ...ctx, crushVariant: 'b' });
    assertEqual(got, '叶小满 在后台忙');
  });
}

// ── 主角女 × 心动男 ──
{
  const ctx: ResolveContext = {
    playerGender: 'female',
    playerName: '小周',
    crushGender: 'male',
    crushVariant: 'a',
  };

  test('主角女：室友代词全是她', () => {
    const got = textResolve('{ta:juan}、{ta:chen}、{ta:lin}', ctx);
    assertEqual(got, '她、她、她');
    assertNoPlaceholder(got);
  });

  test('主角女：心动男 → 名字陆知行，代词他', () => {
    const got = textResolve('{crush} 递来报名表，{ta:crush} 小声说谢谢', ctx);
    assertEqual(got, '陆知行 递来报名表，他 小声说谢谢');
    assertNoPlaceholder(got);
    assertNoTA(got);
  });

  test('主角女：心动男 b → 宋一舟', () => {
    const got = textResolve('{crush} 在后台', { ...ctx, crushVariant: 'b' });
    assertEqual(got, '宋一舟 在后台');
  });
}

// ── 不依赖性别的 ──
{
  const ctx: ResolveContext = { playerGender: 'male', playerName: 'X', crushGender: 'female' };

  test('程远代词固定他', () => {
    const got = textResolve('{ta:senior} 错过过秋招', ctx);
    assertEqual(got, '他 错过过秋招');
  });

  test('校名是江州大学', () => {
    const got = textResolve('{school} 东门', ctx);
    assertEqual(got, '江州大学 东门');
  });

  test('没给 playerName 时回退"你"', () => {
    const got = textResolve('{name}', { playerGender: 'male' });
    assertEqual(got, '你');
  });
}

// ── 边界 ──
{
  test('空字符串返回空', () => {
    assertEqual(textResolve('', { playerGender: 'male' }), '');
  });

  test('没有占位符原样返回', () => {
    assertEqual(textResolve('你好世界', {}), '你好世界');
  });

  test('crush 未设置时 {crush} 抛错（开发模式）', () => {
    // 开发环境下，process.env.TRAE_CI_PROD 未设 → 抛错
    let threw = false;
    try {
      textResolve('{crush} 你好', { playerGender: 'male' });
    } catch {
      threw = true;
    }
    if (!threw) throw new Error('预期抛错但没抛');
  });
}

console.log(`\n通过 ${passed} / ${passed + failed}`);
if (failed > 0) process.exit(1);
console.log('=== textResolve 测试结束 ===');
