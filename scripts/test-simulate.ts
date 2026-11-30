/**
 * 固定种子回放测试：同一种子 + 同一套机器人策略，结果必须完全一致。
 */
import { readFileSync } from 'node:fs';
import type { AppearanceData } from '../src/core/appearance';
import type { EndingDef } from '../src/core/endings';
import type { InterviewData } from '../src/core/interview';
import type { MajorDef, TraitDef } from '../src/core/setup';
import type { ResumeData } from '../src/core/resume';
import { BOTS, simulateRun } from '../src/core/simulation';
import type { BotKind, SimulationInput } from '../src/core/simulation';
import type { TimelineData } from '../src/core/timeline';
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
];
const endings = load<{ endings: EndingDef[] }>('../src/data/endings.json').endings;
const majors = load<{ majors: MajorDef[] }>('../src/data/majors.json').majors;
const traits = load<{ traits: TraitDef[] }>('../src/data/traits.json').traits;
const appearance = load<AppearanceData>('../src/data/appearance.json');
const resumes = load<ResumeData>('../src/data/resumes.json');
const interview = load<InterviewData>('../src/data/interview.json');
const timeline = load<TimelineData>('../src/data/timeline.json');

const base = {
  timeline,
  events,
  endings,
  majors,
  traits,
  appearance,
  resumes,
  interview,
} satisfies Omit<SimulationInput, 'bot' | 'seed'>;

let failed = 0;

function check(name: string, condition: boolean): void {
  if (condition) {
    console.log(`✓ ${name}`);
  } else {
    failed += 1;
    console.error(`✗ ${name}`);
  }
}

for (const bot of BOTS) {
  const first = simulateRun({ ...base, bot, seed: 424242, collectSequence: true });
  const second = simulateRun({ ...base, bot, seed: 424242, collectSequence: true });
  const same = JSON.stringify(first) === JSON.stringify(second);
  check(`${bot}：同种子两次结果完全一致`, same);
  check(`${bot}：事件序列完整`, (first.sequence?.length ?? 0) === first.eventCount);
  check(`${bot}：能走到结局`, endings.some((ending) => ending.id === first.endingId));

  const other = simulateRun({ ...base, bot, seed: 424243 });
  check(
    `${bot}：不同种子产生不同的过程或结局`,
    JSON.stringify(first.sequence) !== JSON.stringify(other.sequence) ||
      first.endingId !== other.endingId ||
      first.major !== other.major ||
      first.trait !== other.trait,
  );
}

// 不同机器人共用种子时，选择策略必须产生差异，避免「六个机器人其实一样」
const signatures = new Set(
  BOTS.map((bot: BotKind) => {
    const result = simulateRun({ ...base, bot, seed: 777, collectSequence: true });
    return (result.sequence ?? []).join('|');
  }),
);
check('六个机器人的选择序列互不相同', signatures.size === BOTS.length);

if (failed > 0) {
  console.error(`\n${failed} 项固定种子回放测试失败`);
  process.exit(1);
}

console.log('\n固定种子回放测试全部通过');
