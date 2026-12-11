// @ts-nocheck // 直接用 tsx 跑，类型不严格
import { sanitizeVisibleText, sanitizeTextList, _resetSanitizeWarnings } from '../src/core/visibleText';

let pass = 0, fail = 0;
function check(cond: boolean, label: string) {
  if (cond) { pass++; console.log(`  ✓ ${label}`); }
  else { fail++; console.error(`  ✗ ${label}`); }
}

_resetSanitizeWarnings();

console.log('\n=== sanitizeVisibleText 基本边界 ===');
check(sanitizeVisibleText('') === '', '空字符串 → 空');
check(sanitizeVisibleText(undefined as any) === '', 'undefined → 空');
check(sanitizeVisibleText(null as any) === '', 'null → 空');
check(sanitizeVisibleText(123 as any) === '', '非字符串 → 空');
check(sanitizeVisibleText('   ') === '', '纯空白 → 空');

console.log('\n=== 真实可见文本（应原样返回） ===');
check(sanitizeVisibleText('按住 D 走路') === '按住 D 走路', '普通中文原样返回');
check(sanitizeVisibleText('期末复习') === '期末复习', '期末复习原样返回');
check(sanitizeVisibleText('12345') === '12345', '纯数字原样返回');
check(sanitizeVisibleText('Hello world') === 'Hello world', '英文原样返回');
check(sanitizeVisibleText('  前后有空白  ') === '前后有空白', '前后空白被 trim');

console.log('\n=== TODO 过滤 ===');
check(sanitizeVisibleText('TODO(content) 目标用户') === '', 'TODO(content) → 空');
check(sanitizeVisibleText('TODO(资料来源) 高校官网') === '', 'TODO(...) → 空');
check(sanitizeVisibleText('前缀 TODO(content) 后缀') === '', '包含 TODO( → 空');

console.log('\n=== 占位过滤 ===');
check(sanitizeVisibleText('插画占位 · 最终版在后续阶段替换') === '', '插画占位 → 空');
check(sanitizeVisibleText('这是一个占位示例') === '', '包含占位 → 空');

console.log('\n=== example. 占位域名过滤 ===');
check(sanitizeVisibleText('联系我们：support@example.com') === '', 'example.com → 空');
check(sanitizeVisibleText('example.org/something') === '', 'example.org → 空');

console.log('\n=== XX 开头过滤 ===');
check(sanitizeVisibleText('XXxxx 占位') === '', 'XX 开头 → 空');
check(sanitizeVisibleText('xxxxx') === '', '小写 xx 开头 → 空');
check(sanitizeVisibleText('Xyxxy') !== '', 'Xyxxy 不是 XX 开头，保留');

console.log('\n=== sanitizeTextList ===');
const list = [
  'TODO(content) fill me',
  '按住 D 走路',
  '插画占位 · 最终版替换',
  'XXxxx 占位',
  '空格',
  null,
  123,
];
const cleaned = sanitizeTextList(list);
check(cleaned.length === 2, '7 项输入过滤后剩 2 项');
check(cleaned.includes('按住 D 走路'), '按住 D 走路保留');
check(cleaned.includes('空格'), '空格保留');

console.log(`\n通过 ${pass} / ${pass + fail}${fail ? `（失败 ${fail}）` : ''}`);
if (fail > 0) process.exit(1);
