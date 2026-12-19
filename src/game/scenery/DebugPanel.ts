/**
 * 开发环境调试面板：独立于 RoadScene 之外，仅在 import.meta.env.DEV 下创建。
 * 正式构建中所有调用点会被 Vite dead-code elimination 完全移除。
 *
 * 职责：
 *  - 管理调试文字的创建 / 显隐切换
 *  - 捕获 Z/X/C/V/B/N/1-5 热键快速修改属性
 *  - 提供 DEV 截图辅助入口
 */
import Phaser from 'phaser';
import { resolveTimeline, sceneStart } from '../../core/timeline';
import type { Change, GameState } from '../../core/types';
import { timelineForMode } from '../loadStory';

export interface DebugPanelHost {
  /** state 对象引用，内部字段变化自动可见 */
  state: GameState;
  /** 以下为 getter 函数，每次访问取最新值 */
  distance: () => number;
  sceneEnd: () => number;
  speed: () => number;
  nextIndex: () => number;
  scheduled: () => unknown[];
  waiting: () => boolean;
  finished: () => boolean;
  gameMode: () => string;
  timeline: () => { segments: unknown[] };
  scenery: () => { getStats(): { fps: number; objects: number; memoryMB: number } } | null;
  timing: () => { snapshot(): { totalSeconds: number; byCategory: Record<string, number> } };
  spawner: () => { getStats(): { count: number } } | null;
  sceneDefs: () => { id: string; name: string }[];
  transition: () => { isActive: boolean };
  refreshAppearance(): void;
  emitStateChanged(changes: Change[]): void;
  launchMinigame(id: string, debug: boolean): void;
  enterScene(segmentIndex: number, sceneIndex: number): void;
  setDistance(v: number): void;
  setGameMode(v: string): void;
  setTimeline(v: unknown): void;
}

export class DebugPanel {
  private host: DebugPanelHost;
  private debugText: Phaser.GameObjects.Text | null = null;
  private debugVisible = false;
  private debugToggleKey: Phaser.Input.Keyboard.Key | null = null;
  private debugKeys: Phaser.Input.Keyboard.Key[] = [];

  constructor(private readonly scene: Phaser.Scene, host: DebugPanelHost) {
    this.host = host;
    if (!import.meta.env.DEV) return;

    this.debugText = scene.add
      .text(8, 58, '', {
        fontFamily: 'monospace',
        fontSize: '12px',
        color: '#ffffff',
        backgroundColor: '#252533',
        padding: { x: 6, y: 4 },
      })
      .setDepth(10)
      .setVisible(false);

    const keyboard = scene.input.keyboard!;
    this.debugToggleKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.BACKTICK);
    const codes = [
      Phaser.Input.Keyboard.KeyCodes.Z,
      Phaser.Input.Keyboard.KeyCodes.X,
      Phaser.Input.Keyboard.KeyCodes.C,
      Phaser.Input.Keyboard.KeyCodes.V,
      Phaser.Input.Keyboard.KeyCodes.B,
      Phaser.Input.Keyboard.KeyCodes.N,
      Phaser.Input.Keyboard.KeyCodes.ONE,
      Phaser.Input.Keyboard.KeyCodes.TWO,
      Phaser.Input.Keyboard.KeyCodes.THREE,
      Phaser.Input.Keyboard.KeyCodes.FOUR,
      Phaser.Input.Keyboard.KeyCodes.FIVE,
    ];
    this.debugKeys = codes.map((code) => keyboard.addKey(code));
  }

  /** RoadScene.update() 每帧调用；正式构建下会被 DCE 移除。 */
  update(): void {
    if (!import.meta.env.DEV) return;
    this.handleDebugKeys();
    if (this.debugVisible) this.updateDebugText();
  }

  private updateDebugText(): void {
    if (!this.debugText) return;
    const host = this.host;
    const def = host.sceneDefs().find((item) => item.id === host.state.sceneId);
    const sceneName = def ? def.name : host.state.sceneId || '-';
    const art = host.scenery()?.getStats();
    const duration = host.timing().snapshot();
    this.debugText.setText(
      `seed ${host.state.seed}  ${sceneName} ${host.state.year}-${host.state.term}\n` +
        `distance ${Math.floor(host.distance())} / ${host.sceneEnd()}\n` +
        `speed ${host.speed().toFixed(1)}  event ${host.nextIndex()}/${host.scheduled().length}` +
        (art ? `  FPS ${art.fps} 物件 ${art.objects}/300 ${art.memoryMB}MB` : '') +
        `  NPC ${host.spawner()?.getStats().count ?? 0}  ${host.gameMode()} ${duration.totalSeconds}s ` +
        `walk ${duration.byCategory.walk}s dialog ${duration.byCategory.dialog}s ` +
        `mini ${duration.byCategory.minigame}s` +
        (host.waiting() ? '  [waiting]' : '') +
        (host.finished() ? '  [end]' : '') +
        '\n[debug] Z 心态 X 能力 C 学业 V 金钱 B 学年 N 下一场景 1 抢课 2 期末 3 考前 4 HR 5 面试',
    );
  }

  private handleDebugKeys(): void {
    if (!this.debugToggleKey) return;
    const host = this.host;

    if (Phaser.Input.Keyboard.JustDown(this.debugToggleKey)) {
      this.debugVisible = !this.debugVisible;
      this.debugText?.setVisible(this.debugVisible);
      if (this.debugVisible) this.updateDebugText();
    }
    if (this.debugKeys.length === 0) return;

    const [
      moodKey, skillKey, studyKey, moneyKey, yearKey, nextSceneKey,
      courseKey, windKey, examKey, hrKey, interviewKey,
    ] = this.debugKeys;
    const canLaunchMinigame = !host.waiting() && !host.finished() && !host.transition().isActive;
    if (courseKey && Phaser.Input.Keyboard.JustDown(courseKey) && canLaunchMinigame) {
      host.launchMinigame('course_grab', true); return;
    }
    if (windKey && Phaser.Input.Keyboard.JustDown(windKey) && canLaunchMinigame) {
      host.launchMinigame('headwind', true); return;
    }
    if (examKey && Phaser.Input.Keyboard.JustDown(examKey) && canLaunchMinigame) {
      host.launchMinigame('headwind_exam', true); return;
    }
    if (hrKey && Phaser.Input.Keyboard.JustDown(hrKey) && canLaunchMinigame) {
      host.launchMinigame('hr_six', true); return;
    }
    if (interviewKey && Phaser.Input.Keyboard.JustDown(interviewKey) && canLaunchMinigame) {
      host.launchMinigame('interview', true); return;
    }

    let changed = false;
    if (Phaser.Input.Keyboard.JustDown(moodKey)) {
      host.state.attrs.mood = host.state.attrs.mood - 15 < 0 ? 90 : host.state.attrs.mood - 15;
      changed = true;
    }
    if (Phaser.Input.Keyboard.JustDown(skillKey)) {
      host.state.attrs.skill = host.state.attrs.skill >= 75 ? 30 : host.state.attrs.skill + 15;
      changed = true;
    }
    if (Phaser.Input.Keyboard.JustDown(studyKey)) {
      host.state.attrs.study = host.state.attrs.study >= 75 ? 30 : host.state.attrs.study + 15;
      changed = true;
    }
    if (Phaser.Input.Keyboard.JustDown(moneyKey)) {
      host.state.money = host.state.money >= 80 ? 0 : 90;
      changed = true;
    }
    if (Phaser.Input.Keyboard.JustDown(yearKey)) {
      host.state.year = host.state.year === 4 ? 1 : host.state.year + 1;
      changed = true;
    }
    if (nextSceneKey && Phaser.Input.Keyboard.JustDown(nextSceneKey)) {
      host.setDistance(host.sceneEnd() - 0.5);
    }

    if (changed) {
      host.refreshAppearance();
      host.emitStateChanged([]);
    }
  }

  /** DEV 截图辅助：进入快速模式毕业站台；正式构建会被 import.meta.env.DEV 移除调用。 */
  debugEnterGraduationForCapture(): void {
    if (!import.meta.env.DEV) return;
    const host = this.host;
    host.setGameMode('quick');
    host.setTimeline(resolveTimeline(timelineForMode('quick'), host.state));
    const segments = (host.timeline() as any).segments as any[];
    const segmentIndex = segments.findIndex((s: any) => s.year === 4 && s.term === 'summer');
    const segment = segments[segmentIndex];
    const sceneIndex = segment?.scenes.findIndex((s: any) => s.vista === 'graduation_night') ?? -1;
    if (!segment || sceneIndex < 0) return;
    const start = sceneStart(host.timeline() as any, segmentIndex, sceneIndex);
    host.setDistance(start);
    host.enterScene(segmentIndex, sceneIndex);
  }

  destroy(): void {
    const keyboard = this.scene.input.keyboard;
    if (keyboard) {
      if (this.debugToggleKey) keyboard.removeKey(this.debugToggleKey, true);
      for (const key of this.debugKeys) keyboard.removeKey(key, true);
    }
    this.debugText?.destroy();
    this.debugText = null;
    this.debugToggleKey = null;
    this.debugKeys = [];
  }
}
