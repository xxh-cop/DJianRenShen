/**
 * 玩家可见文案检查：字数、禁用词、占位符与跨文件重复句。
 * 被 validate.ts 调用，也可单独运行：npm run lint:text。
 * 退出码 0 表示没有错误；重复句只输出警告。
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const root = join(scriptDir, '..');
const dataDir = join(root, 'src', 'data');
const bannedPath = join(root, 'docs', 'banned-words.txt');

export const TEXT_LIMITS = {
  text: 60,
  option: 12,
  feedback: 30,
  title: 16,
} as const;

export interface LintOptions {
  /** 额外扫描的文本，用于负例测试 */
  samples?: Array<{ file: string; path: string; text: string; kind: keyof typeof TEXT_LIMITS | 'other' }>;
  /** 打印正常摘要 */
  verbose?: boolean;
}

export interface LintIssue {
  severity: 'error' | 'warning';
  file: string;
  at: string;
  message: string;
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8')) as unknown;
}

function dataFiles(): string[] {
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

export function visibleLength(text: string): number {
  // T4：先把合法占位符替换成 1 个虚拟字符再算长度（运行时 {ta:juan}→他 只有 1 字）
  const canonical = text.replace(/\{[a-z]+(?::[a-z_]+)?\}/g, '·');
  return [...canonical].filter((char) => !/\s/.test(char)).length;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function collectStrings(
  value: unknown,
  file: string,
  at: string,
  kind: keyof typeof TEXT_LIMITS | 'other',
  output: Array<{ file: string; at: string; text: string; kind: keyof typeof TEXT_LIMITS | 'other' }>,
): void {
  if (typeof value === 'string') {
    output.push({ file, at, text: value, kind });
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectStrings(item, file, `${at}[${index}]`, kind, output));
    return;
  }
  const record = asRecord(value);
  if (!record) return;

  for (const [key, child] of Object.entries(record)) {
    const childAt = at ? `${at}.${key}` : key;
    let childKind = kind;
    if (key === 'text') childKind = 'text';
    else if (key === 'feedback') childKind = 'feedback';
    else if (key === 'title') childKind = 'title';
    else if (key === 'name' || key === 'desc' || key === 'advice' || key === 'how' || key === 'where') childKind = 'other';
    collectStrings(child, file, childAt, childKind, output);
  }
}

/** 只收集真正会显示给玩家的字段，避免校验 id / condition / 数值枚举。 */
function collectVisible(file: string, raw: unknown) {
  const out: Array<{ file: string; at: string; text: string; kind: keyof typeof TEXT_LIMITS | 'other' }> = [];
  const rootRecord = asRecord(raw);
  if (!rootRecord) return out;

  const visitEvent = (event: Record<string, unknown>, at: string): void => {
    for (const key of ['title', 'text', 'speaker']) {
      if (event[key] !== undefined) collectStrings(event[key], file, `${at}.${key}`, key === 'speaker' ? 'other' : (key as 'title' | 'text'), out);
    }
    if (Array.isArray(event.chat)) {
      event.chat.forEach((line, index) => {
        const item = asRecord(line);
        collectStrings(item?.text, file, `${at}.chat[${index}].text`, 'text', out);
      });
    }
    if (event.call && typeof event.call === 'object') {
      collectStrings(event.call, file, `${at}.call`, 'text', out);
    }
    if (event.checklist && typeof event.checklist === 'object') {
      collectStrings(event.checklist, file, `${at}.checklist`, 'text', out);
    }
    if (event.wall && typeof event.wall === 'object') {
      collectStrings(event.wall, file, `${at}.wall`, 'text', out);
    }
    if (Array.isArray(event.options)) {
      event.options.forEach((option, index) => {
        const record = asRecord(option);
        if (!record) return;
        const optionAt = `${at}.options[${index}]`;
        collectStrings(record.text, file, `${optionAt}.text`, 'option', out);
        if (record.feedback !== undefined) collectStrings(record.feedback, file, `${optionAt}.feedback`, 'feedback', out);
      });
    }
    const adviceKey = asRecord(event.key);
    if (adviceKey) {
      for (const field of ['replay', 'ifNot']) {
        if (adviceKey[field] !== undefined) {
          collectStrings(adviceKey[field], file, `${at}.key.${field}`, 'other', out);
        }
      }
    }
  };

  if (Array.isArray(rootRecord.events)) {
    rootRecord.events.forEach((event, index) => {
      const record = asRecord(event);
      if (record) visitEvent(record, `events[${index}](${String(record.id ?? '?')})`);
    });
  }
  if (Array.isArray(rootRecord.roommates)) {
    rootRecord.roommates.forEach((roommate, rmIndex) => {
      const record = asRecord(roommate);
      if (!record || !Array.isArray(record.outcomes)) return;
      record.outcomes.forEach((outcome, index) => {
        const item = asRecord(outcome);
        if (!item) return;
        collectStrings(item.name, file, `roommates[${rmIndex}].outcomes[${index}].name`, 'other', out);
        collectStrings(item.text, file, `roommates[${rmIndex}].outcomes[${index}].text`, 'text', out);
      });
    });
  }
  if (Array.isArray(rootRecord.cards)) {
    rootRecord.cards.forEach((card, index) => {
      const record = asRecord(card);
      if (!record) return;
      for (const key of ['advice', 'how', 'where']) collectStrings(record[key], file, `cards[${index}].${key}`, 'other', out);
    });
  }
  if (Array.isArray(rootRecord.titles)) {
    rootRecord.titles.forEach((title, index) => {
      const record = asRecord(title);
      if (!record) return;
      collectStrings(record.name, file, `titles[${index}].name`, 'other', out);
      collectStrings(record.desc, file, `titles[${index}].desc`, 'other', out);
    });
  }
  if (Array.isArray(rootRecord.endings)) {
    rootRecord.endings.forEach((ending, index) => {
      const record = asRecord(ending);
      if (!record) return;
      collectStrings(record.name, file, `endings[${index}].name`, 'other', out);
      collectStrings(record.text, file, `endings[${index}].text`, 'text', out);
    });
  }
  if (Array.isArray(rootRecord.passersby)) {
    rootRecord.passersby.forEach((group, index) => {
      const record = asRecord(group);
      collectStrings(record?.lines, file, `passersby[${index}].lines`, 'other', out);
    });
  }
  if (Array.isArray(rootRecord.inner)) {
    rootRecord.inner.forEach((group, index) => {
      const record = asRecord(group);
      collectStrings(record?.lines, file, `inner[${index}].lines`, 'other', out);
    });
  }
  if (rootRecord.crush && typeof rootRecord.crush === 'object') {
    collectStrings(rootRecord.crush, file, 'crush', 'other', out);
  }
  for (const key of ['single', 'shareQuotes', 'threeYears']) {
    if (rootRecord[key] !== undefined) collectStrings(rootRecord[key], file, key, 'other', out);
  }
  if (Array.isArray(rootRecord.smallTasks)) {
    rootRecord.smallTasks.forEach((task, index) => collectStrings(task, file, `smallTasks[${index}]`, 'other', out));
  }
  if (Array.isArray(rootRecord.cast)) {
    rootRecord.cast.forEach((member, index) => {
      const record = asRecord(member);
      if (!record) return;
      collectStrings(record.name, file, `cast[${index}].name`, 'other', out);
      collectStrings(record.role, file, `cast[${index}].role`, 'other', out);
      collectStrings(record.lines, file, `cast[${index}].lines`, 'other', out);
      if (record.afterstory) collectStrings(record.afterstory, file, `cast[${index}].afterstory`, 'other', out);
    });
  }
  const farewellCrush = asRecord(rootRecord.crush);
  if (farewellCrush) {
    for (const key of ['lines', 'together', 'friend', 'pursuing', 'missed']) {
      if (farewellCrush[key] !== undefined) {
        collectStrings(farewellCrush[key], file, `crush.${key}`, 'other', out);
      }
    }
  }
  if (rootRecord.single !== undefined) {
    collectStrings(rootRecord.single, file, 'single', 'other', out);
  }
  if (rootRecord.own && typeof rootRecord.own === 'object') {
    const own = asRecord(rootRecord.own)!;
    for (const key of ['headline', 'education', 'emptyHint']) {
      collectStrings(own[key], file, `own.${key}`, 'other', out);
    }
    if (Array.isArray(own.entries)) {
      own.entries.forEach((entry, index) => {
        const item = asRecord(entry);
        if (!item) return;
        for (const key of ['section', 'time', 'title']) {
          collectStrings(item[key], file, `own.entries[${index}].${key}`, 'other', out);
        }
        collectStrings(item.bullets, file, `own.entries[${index}].bullets`, 'other', out);
      });
    }
    if (own.advice) collectStrings(own.advice, file, 'own.advice', 'other', out);
  }
  if (Array.isArray(rootRecord.fictional)) {
    rootRecord.fictional.forEach((resume, index) => {
      const item = asRecord(resume);
      if (!item) return;
      for (const key of ['id', 'name', 'headline', 'tag', 'verdictText', 'analysis']) {
        if (key !== 'id') collectStrings(item[key], file, `fictional[${index}].${key}`, 'other', out);
      }
      if (Array.isArray(item.sections)) {
        item.sections.forEach((section, sectionIndex) => {
          const sectionRecord = asRecord(section);
          collectStrings(sectionRecord?.title, file, `fictional[${index}].sections[${sectionIndex}].title`, 'other', out);
          collectStrings(sectionRecord?.lines, file, `fictional[${index}].sections[${sectionIndex}].lines`, 'other', out);
        });
      }
    });
  }
  if (Array.isArray(rootRecord.questions)) {
    rootRecord.questions.forEach((question, index) => {
      const item = asRecord(question);
      if (!item) return;
      collectStrings(item.ask, file, `questions[${index}].ask`, 'other', out);
      if (item.followUp) {
        const follow = asRecord(item.followUp);
        collectStrings(follow?.ask, file, `questions[${index}].followUp.ask`, 'other', out);
      }
      if (Array.isArray(item.options)) {
        item.options.forEach((option, optionIndex) => {
          const choice = asRecord(option);
          collectStrings(choice?.label, file, `questions[${index}].options[${optionIndex}].label`, 'other', out);
          collectStrings(choice?.tip, file, `questions[${index}].options[${optionIndex}].tip`, 'other', out);
          collectStrings(choice?.lockedHint, file, `questions[${index}].options[${optionIndex}].lockedHint`, 'other', out);
        });
      }
    });
  }
  const config = asRecord(rootRecord.config);
  if (config) {
    collectStrings(config.slip, file, 'config.slip', 'other', out);
    const grades = asRecord(config.grades);
    if (grades) {
      for (const [grade, value] of Object.entries(grades)) collectStrings(value, file, `config.grades.${grade}`, 'other', out);
    }
  }
  if (Array.isArray(rootRecord.majors)) {
    rootRecord.majors.forEach((major, index) => {
      const item = asRecord(major);
      collectStrings(item?.name, file, `majors[${index}].name`, 'other', out);
      collectStrings(item?.desc, file, `majors[${index}].desc`, 'other', out);
    });
  }
  if (Array.isArray(rootRecord.traits)) {
    rootRecord.traits.forEach((trait, index) => {
      const item = asRecord(trait);
      collectStrings(item?.name, file, `traits[${index}].name`, 'other', out);
      collectStrings(item?.desc, file, `traits[${index}].desc`, 'other', out);
    });
  }
  return out;
}

export function lintText(options: LintOptions = {}): { errors: number; warnings: number; issues: LintIssue[] } {
  const issues: LintIssue[] = [];
  const banned = readFileSync(bannedPath, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));

  const samples: Array<{ file: string; at: string; text: string; kind: keyof typeof TEXT_LIMITS | 'other' }> = [];
  for (const file of dataFiles()) {
    const relativeFile = relative(root, file).replace(/\\/g, '/');
    samples.push(...collectVisible(relativeFile, readJson(file)));
  }
  for (const sample of options.samples ?? []) {
    samples.push({ file: sample.file, at: sample.path, text: sample.text, kind: sample.kind });
  }

  const seen = new Map<string, { file: string; at: string }>();
  for (const sample of samples) {
    const text = sample.text.trim();
    if (!text) continue;
    const length = visibleLength(text);
    const limit = sample.kind === 'other' ? undefined : TEXT_LIMITS[sample.kind];
    if (limit !== undefined && length > limit) {
      issues.push({
        severity: 'error',
        file: sample.file,
        at: sample.at,
        message: `长度 ${length} 超过 ${sample.kind} 上限 ${limit}：${text}`,
      });
    }
    for (const word of banned) {
      if (text.includes(word)) {
        issues.push({ severity: 'error', file: sample.file, at: sample.at, message: `命中禁用词「${word}」：${text}` });
      }
    }
    const placeholders = [...text.matchAll(/\{([^{}]+)\}/g)].map((match) => match[1]);
    // T4：合法占位符清单，与 textResolve.ts resolveToken 对齐
    const ALLOWED_TOP = new Set(['name', 'crush', 'school']);
    const ALLOWED_TA_SUBS = new Set(['juan', 'chen', 'lin', 'senior', 'crush']);
    for (const raw of placeholders) {
      let allowed = false;
      if (raw.includes(':')) {
        const [top, sub] = raw.split(':');
        allowed = top === 'ta' && ALLOWED_TA_SUBS.has(sub);
      } else {
        allowed = ALLOWED_TOP.has(raw) || (raw === 'major' && sample.file.includes('resumes.json'));
      }
      if (!allowed) {
        issues.push({ severity: 'error', file: sample.file, at: sample.at, message: `未知占位符 {${raw}}` });
      }
      if (raw === 'crush' && !sample.file.includes('chains/crush') && !sample.file.includes('farewell.json')) {
        issues.push({ severity: 'error', file: sample.file, at: sample.at, message: '{crush} 只允许用于心动事件或送别' });
      }
    }
    // 完全相同的长句才提示，避免「谢谢」等短对白制造噪音。
    if (length >= 12) {
      const previous = seen.get(text);
      if (previous && (previous.file !== sample.file || previous.at !== sample.at)) {
        issues.push({
          severity: 'warning',
          file: sample.file,
          at: sample.at,
          message: `与 ${previous.file} ${previous.at} 重复：${text}`,
        });
      } else {
        seen.set(text, { file: sample.file, at: sample.at });
      }
    }
  }

  const errors = issues.filter((issue) => issue.severity === 'error').length;
  const warnings = issues.filter((issue) => issue.severity === 'warning').length;
  if (options.verbose) {
    for (const issue of issues) {
      console.log(`${issue.severity === 'error' ? '✗' : '⚠'} ${issue.file} ${issue.at}：${issue.message}`);
    }
    console.log(`文案检查：${samples.length} 条文本，${errors} 个错误，${warnings} 个重复句警告`);
  }
  return { errors, warnings, issues };
}

// 直接运行时打印完整报告；被 validate 导入时不自动退出。
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const result = lintText({ verbose: true });
  process.exit(result.errors > 0 ? 1 : 0);
}
