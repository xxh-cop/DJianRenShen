import { BOTS } from '../src/core/simulation';
import type { BotKind } from '../src/core/simulation';
import type { GameMode } from '../src/core/mode';

export interface SimulateArgs {
  runs: number;
  seed: number;
  bots: BotKind[];
  out: string;
  quiet: boolean;
  modes: GameMode[];
}

export function parseSimulateArgs(argv: string[]): SimulateArgs {
  const args: SimulateArgs = {
    runs: 1000,
    seed: 20261129,
    bots: [...BOTS],
    out: 'docs/balance',
    quiet: false,
    modes: ['full'],
  };
  for (const raw of argv) {
    if (!raw.startsWith('--')) continue;
    const [key, value] = raw.slice(2).split('=');
    if (key === 'runs') args.runs = Math.max(1, Number(value) || args.runs);
    if (key === 'seed') args.seed = Number(value) || args.seed;
    if (key === 'out') args.out = value || args.out;
    if (key === 'quiet') args.quiet = true;
    if (key === 'mode' && value) {
      if (value === 'both') args.modes = ['full', 'quick'];
      else if (value === 'full' || value === 'quick') args.modes = [value];
      else throw new Error(`未知模式 --mode=${value}，可选 full / quick / both`);
    }
    if (key === 'bot' && value) {
      const list = value.split(',').filter((item): item is BotKind =>
        (BOTS as readonly string[]).includes(item),
      );
      if (list.length > 0) args.bots = list;
    }
  }
  return args;
}

export function simulationJsonName(mode: GameMode): string {
  return mode === 'quick' ? 'simulation.quick.json' : 'simulation.json';
}

export function simulationCsvName(mode: GameMode): string {
  return mode === 'quick' ? 'summary.quick.csv' : 'summary.csv';
}
