/**
 * T15：.ics 日历文件生成（纯函数，不依赖 DOM / Phaser）。
 * 遵循 RFC 5545：
 *  - CRLF 换行；
 *  - 每行不超过 75 字节，超长在 75 字节内折行，续行以一个空格开头；
 *  - 每个事件包含 UID / DTSTAMP；
 *  - 全天事件用 DTSTART;VALUE=DATE / DTEND;VALUE=DATE；
 *  - TEXT 值做转义（\\ ; , 换行）；
 *  - 只导出 verified=true 的节点。
 */

export interface ICSNodeInput {
  id: string;
  stage: string;
  title: string;
  when: string;
  prepare: string;
  official: { name: string; domain: string };
  verified?: boolean;
}

export interface ICSInput {
  enrollYear: number;
  nodes: ICSNodeInput[];
}

export interface ICSEvent {
  uid: string;
  summary: string;
  description: string;
  url?: string;
  /** 全天事件日期 YYYYMMDD */
  dtStart: string;
  /** 全天事件结束日期（不包含）YYYYMMDD */
  dtEnd: string;
}

/** stage → 相对入学年份的偏移 + 月份（大一上 = 入学当年 9 月） */
const STAGE_DATE: Record<string, { yearOffset: number; month: number }> = {
  '大一上': { yearOffset: 0, month: 9 },
  '大一下': { yearOffset: 1, month: 2 },
  '大二上': { yearOffset: 1, month: 9 },
  '大二下': { yearOffset: 2, month: 2 },
  '大二暑假': { yearOffset: 2, month: 7 },
  '大三上': { yearOffset: 2, month: 9 },
  '大三下': { yearOffset: 3, month: 2 },
  '大三暑假': { yearOffset: 3, month: 7 },
  '大四上': { yearOffset: 3, month: 9 },
  '大四下': { yearOffset: 4, month: 2 },
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** YYYYMMDD（全天事件日期） */
function dateStamp(year: number, month: number, day: number): string {
  return `${year}${pad2(month)}${pad2(day)}`;
}

/** 次日的 YYYYMMDD（DTEND 是独占日期） */
function nextDayStamp(year: number, month: number, day: number): string {
  const d = new Date(Date.UTC(year, month - 1, day + 1));
  return dateStamp(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** RFC 5545 TEXT 转义：反斜杠、分号、逗号、换行 */
export function escapeICSText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n/g, '\\n')
    .replace(/\r/g, '\\n')
    .replace(/\n/g, '\\n');
}

/**
 * 折行：每行不超过 75 个字节（UTF-8），续行以一个空格开头。
 * 按码点切分，避免把多字节字符劈开。
 */
export function foldICSLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let currentBytes = 0;
  for (const ch of line) {
    const bytes = encoder.encode(ch).length;
    if (currentBytes + bytes > 75) {
      parts.push(current);
      current = ' ' + ch;
      currentBytes = 1 + bytes;
    } else {
      current += ch;
      currentBytes += bytes;
    }
  }
  if (current.length > 0) parts.push(current);
  return parts.join('\r\n');
}

/** UTC DTSTAMP：YYYYMMDDTHHMMSSZ */
function dtStamp(now: Date): string {
  const y = now.getUTCFullYear();
  const mo = pad2(now.getUTCMonth() + 1);
  const d = pad2(now.getUTCDate());
  const h = pad2(now.getUTCHours());
  const mi = pad2(now.getUTCMinutes());
  const s = pad2(now.getUTCSeconds());
  return `${y}${mo}${d}T${h}${mi}${s}Z`;
}

/** 只取 verified=true 的节点，生成事件数组 */
export function buildICSEvents(input: ICSInput): ICSEvent[] {
  const { enrollYear, nodes } = input;
  if (!enrollYear || !Number.isFinite(enrollYear)) return [];
  const events: ICSEvent[] = [];
  for (const n of nodes) {
    if (n.verified !== true) continue;
    const slot = STAGE_DATE[n.stage];
    if (!slot) continue;
    const year = enrollYear + slot.yearOffset;
    const month = slot.month;
    const domain = n.official?.domain?.trim() ?? '';
    const officialUrl = domain ? `https://${domain}` : '';
    const descriptionLines = [
      `时间：${n.when}`,
      `准备：${n.prepare}`,
      officialUrl ? `官方入口：${officialUrl}` : `官方机构：${n.official?.name ?? ''}`,
      '以当年官方公告为准',
    ];
    events.push({
      uid: `${enrollYear}-${n.id}@dkey-life`,
      summary: `【提醒】留意${n.title}相关公告`,
      description: descriptionLines.join('\n'),
      url: officialUrl || undefined,
      dtStart: dateStamp(year, month, 1),
      dtEnd: nextDayStamp(year, month, 1),
    });
  }
  return events;
}

/** 生成完整 .ics 文本（CRLF 换行 + 75 字节折行） */
export function generateICS(input: ICSInput, now: Date = new Date()): string {
  const events = buildICSEvents(input);
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//DKey Life//Graduation Report//ZH-CN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];
  for (const ev of events) {
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${ev.uid}`);
    lines.push(`DTSTAMP:${dtStamp(now)}`);
    lines.push(`DTSTART;VALUE=DATE:${ev.dtStart}`);
    lines.push(`DTEND;VALUE=DATE:${ev.dtEnd}`);
    lines.push(`SUMMARY:${escapeICSText(ev.summary)}`);
    lines.push(`DESCRIPTION:${escapeICSText(ev.description)}`);
    if (ev.url) lines.push(`URL:${ev.url}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map((line) => foldICSLine(line)).join('\r\n') + '\r\n';
}
