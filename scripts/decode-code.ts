/**
 * 试玩码解码：npm run decode-code -- DK1-xxx-yyy-zzz-aa
 * 把阶段 17 的试玩码还原成可读数据，供问卷 / 客服排查使用。
 */
import { readFileSync } from 'node:fs';
import { decodeReportCode } from '../src/core/report';
import type { EndingDef } from '../src/core/endings';
import type { TitleDef } from '../src/core/titles';
import type { GameEvent } from '../src/core/types';

function load<T>(path: string): T {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as T;
}

const events = [
  ...load<{ events: GameEvent[] }>('../src/data/events/required.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/events/test.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/events/campus.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/events/city.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/events/payoff.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/chains/crush.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/chains/roommates.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/events/major_computer.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/events/major_finance.json').events,
];
const endings = load<{ endings: EndingDef[] }>('../src/data/endings.json').endings;
const titles = load<{ titles: TitleDef[] }>('../src/data/titles.json').titles;
const majors = load<{ majors: { id: string; name: string }[] }>('../src/data/majors.json').majors;

const code = process.argv.slice(2).join(' ').trim();
if (!code) {
  console.error('用法：npm run decode-code -- DK1-xxx-yyy-zzz-aa');
  process.exit(1);
}

try {
  const decoded = decodeReportCode(code, {
    endings,
    events,
    titles,
    majorNames: Object.fromEntries(majors.map((major) => [major.id, major.name])),
  });
  console.log(JSON.stringify(decoded, null, 2));
} catch (error) {
  console.error(`试玩码无效：${(error as Error).message}`);
  process.exit(1);
}
