/**
 * 路上风景：纯数据与纯函数，不依赖 Phaser / DOM。
 * 玩家在风景路段松开前进键站定 VIEW_STAY_SECONDS 秒，即算「看完」并记一个 flag。
 */
export interface RoadView {
  kind: string;
  year: number;
  name: string;
  short: string;
  caption: string;
  seen: string;
  color: string;
  keep: string[];
  ground?: string;
}

export const ROAD_VIEWS: RoadView[] = [
  {
    kind: 'fireworks',
    year: 1,
    name: '除夕烟花',
    short: '烟花',
    caption: '除夕 · 老家',
    seen: '手机一直在响，你没有看。',
    color: '#b8392f',
    keep: ['buildings'],
    ground: 'ground_snow',
  },
  {
    kind: 'cherry',
    year: 2,
    name: '操场樱花',
    short: '樱花',
    caption: '三月 · 操场边',
    seen: '有人喊你去拍照，你说再等一会儿。',
    color: '#b9506c',
    keep: [],
  },
  {
    kind: 'ginkgo',
    year: 3,
    name: '银杏大道',
    short: '银杏',
    caption: '十一月 · 图书馆外',
    seen: '叶子落了一肩，你才想起要走。',
    color: '#96661a',
    keep: ['buildings'],
    ground: 'ground_leaves',
  },
  {
    kind: 'lights',
    year: 4,
    name: '毕业灯海',
    short: '灯海',
    caption: '毕业那晚 · 操场',
    seen: '歌唱完了，没有人先走。',
    color: '#2f5f96',
    keep: [],
  },
];

export const VIEW_STAY_SECONDS = 2.6;

export function viewOf(kind: string): RoadView | null {
  return ROAD_VIEWS.find((view) => view.kind === kind) ?? null;
}

export function seenViews(state: { flags: string[] }): RoadView[] {
  return ROAD_VIEWS.filter((view) => state.flags.includes(`view_${view.kind}`));
}

export function recordView(state: { flags: string[] }, kind: string): boolean {
  const flag = `view_${kind}`;
  if (state.flags.includes(flag)) return false;
  state.flags.push(flag);
  return true;
}
