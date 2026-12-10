/**
 * C6-2：事件属性语义启发式规则（warnings 级别，不阻断构建）。
 * 四条规则：a. 回避语义 → 加 exp/skill；b. 单选项效果超量；c. 同事件选项同质化；d. 文案与效果属性错配。
 * 被 validate.ts 和 lint-text.ts 调用；也可单独跑：npx tsx scripts/lint-events.ts
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AttrKey, GameEvent } from '../src/core/types';
import { lintText, LintIssue } from './lint-text';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const root = join(scriptDir, '..');
const dataDir = join(root, 'src', 'data');

/** 属性语义关键词表 —— 供规则 d 文案错配检查 */
export const ATTR_SEMANTICS: Record<AttrKey, string[]> = {
  study: ['课', '考', '书', '作业', '自习', '图书馆', '成绩', '挂科', '复习', '课程', '讲座', '笔记', '真题', '奖学金', '期末'],
  skill: ['项目', '技能', '练', '工具', '作品', '代码', '实验', '比赛', '证书', '实验', '动手', '实战', '作品', '开发'],
  exp:   ['实习', '见', '见识', '社会', '实践', '外出', '尝试', '经历', '认识', '走遍', '出差', '调研', '参观'],
  social: ['聊', '朋友', '室友', '社团', '聚会', '认识', '人脉', '打招呼', '群', '合作', '团队', '一起', '伙伴', '圈子'],
  mood:  ['累', '烦', '郁闷', '开心', '难过', '心态', 'emo', '躺平', '振奋', '焦虑', '孤独', '放松', '畅快', '治愈', '暖', '舒服', '安稳', '踏实', '平静', '沮丧', '失落', '失望', '疲惫', '累了', '消沉', '低落'],
};

/** 回避语义关键词 —— 规则 a */
const AVOID_KEYWORDS = ['躲', '装睡', '逃', '不去', '算了', '溜', '避开', '推掉', '请假', '旷课'];

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8')) as unknown;
}

function dataEventFiles(): string[] {
  const result: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.json')) result.push(full);
    }
  };
  walk(dataDir);
  return result.sort();
}

function collectEvents(): Array<{ file: string; event: GameEvent }> {
  const out: Array<{ file: string; event: GameEvent }> = [];
  for (const file of dataEventFiles()) {
    const rel = relative(root, file).replace(/\\/g, '/');
    const raw = readJson(file) as Record<string, unknown>;
    const arr = Array.isArray(raw.events) ? raw.events : [];
    for (const ev of arr) {
      if (ev && typeof ev === 'object' && 'id' in ev) out.push({ file: rel, event: ev as GameEvent });
    }
  }
  return out;
}

/** 把 effect.attrs 展开成 [{ key, delta }] 数组 */
function effectAttrs(effect: any): Array<{ key: AttrKey; delta: number }> {
  if (!effect || !effect.attrs || typeof effect.attrs !== 'object') return [];
  const out: Array<{ key: AttrKey; delta: number }> = [];
  for (const [k, v] of Object.entries(effect.attrs)) {
    if (typeof v === 'number' && v !== 0) out.push({ key: k as AttrKey, delta: v });
  }
  return out;
}

/** 展平文本为纯字符串 */
function flattenText(text: unknown): string {
  if (typeof text === 'string') return text;
  if (Array.isArray(text)) return text.map(flattenText).join(' ');
  if (text && typeof text === 'object') {
    const obj = text as Record<string, unknown>;
    return flattenText(obj.default ?? Object.values(obj)[0] ?? '');
  }
  return '';
}

export interface EventHeuristicReport {
  warnings: number;
  issues: LintIssue[];
}

export function lintEventHeuristics(): EventHeuristicReport {
  const issues: LintIssue[] = [];
  const events = collectEvents();

  for (const { file, event } of events) {
    const opts = event.options ?? [];
    const eventText = flattenText(event.text);
    const eventCtx = `${event.id}`;

    // ---- 规则 b：单个选项效果绝对值之和超过 10 ----
    for (let i = 0; i < opts.length; i++) {
      const opt = opts[i];
      const attrs = effectAttrs(opt.effect);
      const sumAbs = attrs.reduce((s, a) => s + Math.abs(a.delta), 0);
      if (sumAbs > 10) {
        issues.push({
          severity: 'warning',
          file,
          at: `${eventCtx}.options[${i}].effect`,
          message: `效果合计 |attr|=${sumAbs}，建议 ≤10：${opt.id ?? ''}`,
        });
      }
    }

    // ---- 规则 c：同一事件的所有选项效果完全相同 ----
    if (opts.length >= 2) {
      const effectSigs = opts.map((o) => {
        const attrs = effectAttrs(o.effect).map((a) => `${a.key}:${a.delta}`).sort().join(',');
        const money = o.effect?.money ?? 0;
        return `${attrs}|m:${money}`;
      });
      const firstSig = effectSigs[0];
      if (effectSigs.every((s) => s === firstSig)) {
        issues.push({
          severity: 'warning',
          file,
          at: eventCtx,
          message: `${opts.length} 个选项效果完全相同（玩家选哪个都一样），建议拉开差异`,
        });
      }
    }

    // ---- 规则 a + d：每个选项的反馈 + 选项文案 + 效果属性 ----
    for (let i = 0; i < opts.length; i++) {
      const opt = opts[i];
      const optText = flattenText(opt.text);
      const fbText = flattenText(opt.feedback);
      const combined = optText + fbText;
      const attrs = effectAttrs(opt.effect);

      // a. 回避语义 + 非零 exp/skill 增加
      if (attrs.some((a) => (a.key === 'exp' || a.key === 'skill') && a.delta > 0)) {
        if (AVOID_KEYWORDS.some((kw) => combined.includes(kw))) {
          issues.push({
            severity: 'warning',
            file,
            at: `${eventCtx}.options[${i}]`,
            message: `反馈含回避语义(${AVOID_KEYWORDS.find((kw) => combined.includes(kw))})却加 exp/skill，可能矛盾`,
          });
        }
      }

      // d. 选项文案 + 反馈 + 正文 中完全没有效果属性相关语义（每段至少命中一个关键词才合格）
      if (combined.trim().length > 4 && eventText.trim().length > 4) {
        const fullText = eventText + ' ' + combined;
        const attrHit = attrs.length > 0 ? new Set<string>() : null;
        if (attrHit) {
          for (const { key } of attrs) {
            const words = ATTR_SEMANTICS[key] ?? [];
            if (words.some((w) => fullText.includes(w))) attrHit.add(key);
          }
          const missed = attrs.filter((a) => !attrHit.has(a.key));
          if (missed.length > 0) {
            issues.push({
              severity: 'warning',
              file,
              at: `${eventCtx}.options[${i}]`,
              message: `选项加了 ${missed.map((a) => `${a.key}${a.delta > 0 ? '+' : ''}${a.delta}`).join('/')} 但文案里没找到对应语义关键词，可能对不上`,
            });
          }
        }
      }
    }
  }

  return { warnings: issues.length, issues };
}

// 直接运行：同时跑基础文案 lint + 启发式 lint，合并输出
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const base = lintText({ verbose: true });
  const heur = lintEventHeuristics();
  if (heur.issues.length > 0) {
    console.log('\n=== 属性语义启发式 warnings（不阻断，人工复核） ===');
    for (const issue of heur.issues) {
      console.log(`⚠ ${issue.file} ${issue.at}：${issue.message}`);
    }
    console.log(`启发式合计：${heur.warnings} 条`);
  }
  const totalErrors = base.errors;
  const totalWarnings = base.warnings + heur.warnings;
  console.log(`\n总计：${totalErrors} 个错误，${totalWarnings} 条警告`);
  process.exit(totalErrors > 0 ? 1 : 0);
}
