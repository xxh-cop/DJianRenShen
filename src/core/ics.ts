/**
 * C7：.ics 日历文件生成（纯函数，不依赖 DOM / Phaser）。
 * 用法：const ics = generateICS({ enrollYear: 2024, keyNodes: [...], campusEvents: [...] });
 *      → 前端触发 <a download="人生节点.ics" href="data:text/calendar;base64,...">
 * 节点标题前统一加"【以官方通知为准】"。
 */

export interface ICSEvent {
  summary: string;       // 显示标题
  description?: string;  // 描述
  dtStart: string;       // ISO 日期 YYYY-MM-DD（C7 简化为整天事件）
  url?: string;          // 官方入口链接
}

export interface ICSInput {
  enrollYear: number;
  // 接受 KeyNodeDef（数据层）或 KeyNodeEntry（报告层）——两者共享 when/prepare/official/tags 字段
  nodes: Array<{ id: string; stage: string; title: string; when: string; prepare: string; official: { name: string; domain: string }; tags: string[] }>;
}

/** 把相对时间标签换算成具体月份。简化映射：stage → month */
const STAGE_TO_MONTH: Record<string, number> = {
  '大一上': 9, '大一下': 2,
  '大二上': 9, '大二下': 2,
  '大三上': 9, '大三下': 2,
  '大四上': 9, '大四下': 2,
};

const YEAR_MAP: Record<string, number> = {
  '大一上': 0, '大一下': 1,
  '大二上': 1, '大二下': 2,
  '大三上': 2, '大三下': 3,
  '大四上': 3, '大四下': 4,
};

function toICSDatetime(year: number, month: number, day = 1): string {
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}${mm}${dd}`;
}

/** 从 nodes 生成 ICS 事件数组 */
export function buildICSEvents(input: ICSInput): ICSEvent[] {
  const { enrollYear, nodes } = input;
  if (!enrollYear || !Number.isFinite(enrollYear)) return [];
  return nodes.map((n) => {
    const yearOffset = YEAR_MAP[n.stage] ?? 0;
    const month = STAGE_TO_MONTH[n.stage] ?? 9;
    // 大四下 → 毕业年是 enrollYear + 4；大四上 → enrollYear + 3，9月开学；大一下 enrollYear+1，2月
    // 简化统一：stage 里 year-offset = 0→大一（enrollYear）, 1→大二（enrollYear+1）, ..., 4→毕业（enrollYear+4）
    const year = enrollYear + yearOffset;
    return {
      summary: `【以官方通知为准】${n.title}`,
      description: `${n.when}\n准备方式：${n.prepare}\n来源：${n.official.name}`,
      dtStart: toICSDatetime(year, month),
      url: n.official?.domain ? `https://${n.official.domain}` : undefined,
    };
  });
}

/** 生成完整 .ics 文本 */
export function generateICS(input: ICSInput): string {
  const events = buildICSEvents(input);
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//人生模拟器//DKey Life//CN',
    'CALSCALE:GREGORIAN',
  ];
  for (const ev of events) {
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${cryptoRandomId()}@dkey-life`);
    lines.push(`DTSTAMP:${icsNow()}`);
    lines.push(`DTSTART:${ev.dtStart}`);
    lines.push(`SUMMARY:${ev.summary.replace(/\n/g, '\\n')}`);
    if (ev.description) lines.push(`DESCRIPTION:${ev.description.replace(/\n/g, '\\n')}`);
    if (ev.url) lines.push(`URL:${ev.url}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

function icsNow(): string {
  const d = new Date();
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}T${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}${String(d.getUTCSeconds()).padStart(2, '0')}Z`;
}

function cryptoRandomId(): string {
  // Node / 浏览器都兼容：用 Math.random + 时间戳
  const a = Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0');
  const b = Math.floor(Date.now() / 1000).toString(16);
  return `${a}-${b}`;
}
