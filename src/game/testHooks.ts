/**
 * F1 B50：自动走查钩子。
 *
 * 仅当 import.meta.env.MODE === 'autotest' 时启用；正式构建中
 * vite 会 DCE 掉所有 console 里的 import.meta.env.MODE !== 'autotest' 分支。
 *
 * 调用路径：npm run build 产物用 vite build --mode autotest 构建，
 * 然后 vite preview 起 CDP 驱动浏览器自动走查。
 */
type MinigameResult = 'pass' | 'fail';

interface TestSnapshot {
  sceneId: string;
  year: number;
  term: string;
  distance: number;
  sceneEnd: number;
  speed: number;
  playerScreenX: number;
  stationKind: string | null;
  waiting: boolean;
  finished: boolean;
  currentEventId: string | null;
  windows: Array<{ id: string; at: number; status: 'available' | 'taken' | 'missed' }>;
  forks: Array<{ id: string; branch: string }>;
  endingId: string | null;
  // 不变量辅助
  visibleSignboards: number;
  visibleNpcs: number;
  timeSinceLastDialog: number;
}

interface TestHooks {
  /** 当前游戏状态快照（每 250ms 采样一次） */
  getState(): TestSnapshot;
  /** resolveMinigame：让当前小游戏以 pass / fail 直接结束 */
  resolveMinigame(result: MinigameResult): void;
  /** 手动设置某条 window 已被 take（测试用） */
  forceTakeWindow(windowId: string): void;
  /** 手动设置某条 fork 已选分支 */
  forceForkBranch(forkId: string, branchId: string): void;
  /** 清空 state.windows / state.forks（快速模式 baseline 用） */
  resetChoices(): void;
  /** 当前所有 <audio> 元素状态快照（I10） */
  getAudioStatus(): Array<{ src: string; paused: boolean; error: number | null; readyState: number }>;
  /** 当前所有可见文本节点文字（I2 检查） */
  getVisibleText(): string[];
}

function findScene(): any {
  // Phaser scene "road" / "title" / "farewell" — game 上注册了 scenes
  const g = (window as any).__PHASER_GAME__;
  if (!g) return null;
  return g.scene.getScene('road') ?? g.scene.getScene('farewell') ?? g.scene.getScene('title');
}

function safe<T>(label: string, fn: () => T): T | null {
  try { return fn(); } catch (err) { console.warn(`[testHooks] ${label} error`, err); return null; }
}

function install(): void {
  if ((window as any).__dkeyTest) return; // 已安装
  const hooks: TestHooks = {
    getState() {
      const scene = findScene();
      const state = (scene as any)?.state;
      return {
        sceneId: state?.sceneId ?? (scene as any)?.sceneId ?? '',
        year: state?.year ?? 0,
        term: state?.term ?? '',
        distance: (scene as any)?.distance ?? 0,
        sceneEnd: (scene as any)?.sceneEnd ?? 0,
        speed: (scene as any)?.speed ?? 0,
        playerScreenX: (scene as any)?.playerX ?? 0,
        stationKind: (scene as any)?.stationKind ?? null,
        waiting: (scene as any)?.waiting ?? false,
        finished: (scene as any)?.finished ?? false,
        currentEventId: (scene as any)?.currentEvent?.id ?? null,
        windows: (state?.windows ?? []).map((w: any) => ({
          id: w.id, at: w.at, status: w.status ?? 'available',
        })),
        forks: (state?.forks ?? []).map((f: any) => ({ id: f.id, branch: f.branch })),
        endingId: state?.endingId ?? null,
        visibleSignboards: safe('signboards', () => {
          // F2 招牌系统：SignboardManager.entries 数量（通过 Scenery.signboardCount 暴露）
          // 站台场景 / verified=false 跳过的场景都返回 0
          return (scene as any)?.scenery?.signboardCount ?? 0;
        }) ?? 0,
        visibleNpcs: safe('npcs', () => {
          const group = (scene as any)?.npcGroup;
          return group ? group.countActive(true) : 0;
        }) ?? 0,
        timeSinceLastDialog: 0, // track via bus in future
      };
    },
    resolveMinigame(result: MinigameResult) {
      // 正式游戏里的小游戏结束由内部事件驱动；测试钩子这里仅作 noop，
      // 真正的"让小游戏结束"由 playthrough 脚本直接操作 scene 内部状态
      // （CDP Runtime.evaluate 调用 game.scene.keys.RoadScene 上的 resolve）。
      // 这里留给 playthrough 用 window 回调方式来注入。
      const cb = (window as any).__dkeyMinigameResolver;
      if (cb) cb(result);
    },
    forceTakeWindow(windowId: string) {
      const cb = (window as any).__dkeyWindowForceTake;
      if (cb) cb(windowId);
    },
    forceForkBranch(forkId: string, branchId: string) {
      const cb = (window as any).__dkeyForkForceChoose;
      if (cb) cb(forkId, branchId);
    },
    resetChoices() {
      const scene = findScene();
      if (scene) {
        scene.state.windows = [];
        scene.state.forks = [];
      }
    },
    getAudioStatus() {
      // F1 I10：优先用 AudioManager.getDebugStatus() —— AudioManager 用 new Audio()
      // 创建的元素是游离的（不 appendChild），document.querySelectorAll('audio') 永远拿不到。
      const mgr = (window as any).__dkeyAudio;
      if (mgr?.getDebugStatus) {
        const s = mgr.getDebugStatus();
        // 展开 music/ambience/weather 为扁平数组，保持与原接口兼容
        const out: Array<{ src: string; paused: boolean; error: number | null; readyState: number }> = [];
        const push = (el: { src: string; paused: boolean; readyState: number } | null) => {
          if (el?.src) out.push({ src: el.src, paused: el.paused, error: null, readyState: el.readyState });
        };
        push(s.music);
        push(s.ambience);
        push(s.weather);
        return out;
      }
      // fallback：DOM query（手动 devtools 调试时 AudioManager 可能没挂到 window）
      return Array.from(document.querySelectorAll('audio')).map((a: HTMLAudioElement) => ({
        src: a.src, paused: a.paused, error: a.error?.code ?? null, readyState: a.readyState,
      }));
    },
    getVisibleText() {
      const out: string[] = [];
      // canvas 画布文字：Phaser.Text 会被渲染到 canvas，DOM 层取不到
      // 但 #ui 里可见的 DOM 文本可以读
      const ui = document.getElementById('ui');
      if (ui) {
        const walker = document.createTreeWalker(ui, NodeFilter.SHOW_TEXT, null);
        while (walker.nextNode()) {
          const t = (walker.currentNode as Text).textContent?.trim();
          if (t && t.length > 0 && t.length < 120) out.push(t);
        }
      }
      return out;
    },
  };
  (window as any).__dkeyTest = hooks;
  console.log('[testHooks] 已安装 window.__dkeyTest');
}

// 只在 autotest 模式下安装
// import.meta.env.MODE 由 vite --mode 传入
const MODE = (import.meta as any).env?.MODE ?? '';
if (MODE === 'autotest') {
  // DOM 就绪后再挂
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', install, { once: true });
  } else {
    install();
  }
}
