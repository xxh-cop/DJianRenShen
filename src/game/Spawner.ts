/**
 * 路人 / 固定 NPC 生成器。
 * 确定性布局来自 core/characters；运行时只渲染玩家附近的实例并按行为移动。
 * 路人气泡继续由 bubbles.json 选词，但挂在具体 NPC 头上并跟随移动。
 */
import Phaser from 'phaser';
import { DEPTH_STREET_TEXT, GAME_WIDTH, PLAYER_SCREEN_X } from '../config';
import { pickInner, pickPasserby } from '../core/bubbles';
import { RNG } from '../core/rng';
import {
  buildNpcSpawns,
  NPC_LANE_TINT,
  NPC_LANE_Y,
  NPC_RANDOM_LIMIT,
  npcGray,
} from '../core/characters';
import type { NpcBehavior, NpcSpawn, ResolvedNpcProfile } from '../core/characters';
import type { ScheduledEvent } from '../core/scheduler';
import type { BubbleData, GameState } from '../core/types';
import { NpcView } from './characters/NpcView';
import { preloadCharacters } from './characters/characterAssets';

const FEET_Y = 330;
/** NPC 的 feetY：按 spawn.lane 取（back=320, mid=330, front=341）；默认 mid。 */
function feetYForLane(spawn: NpcSpawn): number {
  return NPC_LANE_Y[spawn.lane ?? 'mid'];
}
/** 后排 NPC 整体 tint（远处大气感）。 */
function tintForLane(spawn: NpcSpawn): number | undefined {
  return NPC_LANE_TINT[spawn.lane ?? 'mid'];
}
/** 两次气泡遭遇的间隔距离（像素），约合 8～12 秒。 */
const GAP_MIN = 2000;
const GAP_MAX = 3000;
const NEAR_EVENT = 480;
const FONT = '"Microsoft YaHei", "PingFang SC", sans-serif';

export interface SpawnerSceneContext {
  sceneId: string;
  sceneStart: number;
  length: number;
  year: number;
  season: import('../core/sceneryTypes').ScenerySeason;
  weather: import('../core/sceneryTypes').SceneryWeather;
  term?: string;
  profile: ResolvedNpcProfile;
  seed: number;
}

export interface SpawnerContext {
  distance: () => number;
  state: () => GameState;
  scheduled: () => ScheduledEvent[];
  nextIndex: () => number;
  busy: () => boolean;
  /** 主角是否在移动，用于跑步 / 跟随类动画 */
  moving?: () => boolean;
  /** 固定镜头站台中主角的实际屏幕 x；普通场景省略时沿用 192。 */
  playerScreenX?: () => number;
}

interface ActiveNpc {
  spawn: NpcSpawn;
  view: NpcView;
  /** 行为位移后的额外世界坐标偏移 */
  offset: number;
  /** 往返行为（run）的当前朝向 */
  direction: 1 | -1;
  phase: number;
  shown: boolean;
  /** 已应用的灰度状态；只有变化时才重新 tint。 */
  gray: boolean;
  bubbleAt?: number;
}

export class Spawner {
  private readonly scene: Phaser.Scene;
  private readonly rng: RNG;
  private readonly data: BubbleData;
  private readonly ctx: SpawnerContext;
  private nextBubbleAt = 700;
  private readonly seenPasserby = new Set<string>();
  private readonly seenInner = new Set<string>();
  private npcs: ActiveNpc[] = [];
  /** 离屏 NPC 不销毁，按外观复用；destroy 时统一释放。 */
  private readonly pool: NpcView[] = [];
  private layout: NpcSpawn[] = [];
  /** 布局按 kind 预先分组，每帧只需做窗口过滤，不再 filter 整个布局。 */
  private randomLayout: NpcSpawn[] = [];
  private fixedLayout: NpcSpawn[] = [];
  private readonly wanted = new Map<string, NpcSpawn>();
  /** 已经走出屏幕范围而被回收的 NPC，本次场景内不再重新生成。 */
  private readonly leftNpcs = new Set<string>();
  private readonly visibleRandom: NpcSpawn[] = [];
  private sceneStart = 0;
  private activeInner: Phaser.GameObjects.Text | null = null;
  private elapsed = 0;

  constructor(scene: Phaser.Scene, rng: RNG, data: BubbleData, ctx: SpawnerContext) {
    this.scene = scene;
    this.rng = rng;
    this.data = data;
    this.ctx = ctx;
    preloadCharacters(scene);
  }

  /** 进入新场景：重建确定性 NPC 布局并清理上一场景对象。 */
  enterScene(start: number, context?: SpawnerSceneContext): void {
    this.clearNpcs();
    this.clearInner();
    this.leftNpcs.clear();
    this.sceneStart = context?.sceneStart ?? start;
    if (context) {
      this.layout = buildNpcSpawns({
        sceneId: context.sceneId,
        seed: context.seed,
        length: context.length,
        year: context.year,
        season: context.season,
        weather: context.weather,
        term: context.term,
        profile: {
          density: context.profile.density,
          behaviors: context.profile.behaviors,
          extras: context.profile.extras,
          fixed: context.profile.fixed,
        },
      });
      this.randomLayout = this.layout.filter((spawn) => spawn.kind === 'random');
      this.fixedLayout = this.layout.filter((spawn) => spawn.kind === 'fixed');
    } else {
      // 没有场景上下文（固定镜头站台等）：清空布局，站台不生成路人。
      this.layout = [];
      this.randomLayout = [];
      this.fixedLayout = [];
    }
    if (this.nextBubbleAt < start + 300) {
      this.nextBubbleAt = start + this.rng.int(600, 1200);
    }
  }

  update(deltaMs: number): void {
    const distance = this.ctx.distance();
    const dt = Math.min(deltaMs, 50) / 1000;
    this.elapsed += dt;
    this.updateNpcs(distance, dt);
    if (this.ctx.playerScreenX) {
      const inner = this.activeInner;
      if (inner) inner.x = this.ctx.playerScreenX();
    }
    if (this.ctx.busy()) return;
    if (distance < this.nextBubbleAt) return;

    const upcoming = this.nextUpcomingEvent();
    if (upcoming && upcoming.at - distance < NEAR_EVENT) {
      this.nextBubbleAt = upcoming.at + this.rng.int(500, 900);
      return;
    }
    this.spawnEncounter();
    this.nextBubbleAt = distance + this.rng.int(GAP_MIN, GAP_MAX);
  }

  private nextUpcomingEvent(): ScheduledEvent | null {
    const scheduled = this.ctx.scheduled();
    const idx = this.ctx.nextIndex();
    const distance = this.ctx.distance();
    for (let i = idx; i < scheduled.length; i++) {
      if (scheduled[i].at > distance) return scheduled[i];
    }
    return null;
  }

  private spawnEncounter(): void {
    const state = this.ctx.state();
    if (this.activeInner === null && this.rng.next() < 0.32) {
      const line = pickInner(state, this.rng, this.data, this.seenInner);
      if (line) {
        this.showInner(line);
        return;
      }
    }
    const line = pickPasserby(state, this.rng, this.data, this.seenPasserby);
    if (!line) return;
    // 优先把气泡挂到屏幕内最近的路人；没有时仍生成一个路人。
    const playerScreenX = this.ctx.playerScreenX?.() ?? PLAYER_SCREEN_X;
    const candidate = this.npcs
      .filter((npc) => npc.spawn.kind === 'random' && npc.view.container.x > playerScreenX - 80)
      .sort((a, b) => Math.abs(a.view.container.x - playerScreenX) - Math.abs(b.view.container.x - playerScreenX))[0];
    if (candidate) {
      candidate.view.showBubble(line);
      candidate.shown = true;
    }
  }

  private updateNpcs(distance: number, dt: number): void {
    if (this.layout.length === 0) return;
    const state = this.ctx.state();
    const gray = npcGray(state);
    const playerScreenX = this.ctx.playerScreenX?.() ?? PLAYER_SCREEN_X;
    // 布局使用场景局部坐标，ctx.distance() 是全局累计距离。
    const localDistance = Math.max(0, distance - this.sceneStart);

    // 可见集合每帧重算（NPC 会走位），但复用容器避免每帧分配。
    const wanted = this.wanted;
    wanted.clear();
    const random = this.visibleRandom;
    random.length = 0;
    const from = localDistance - 260;
    const to = localDistance + 700;
    const randomLayout = this.randomLayout;
    for (let i = 0; i < randomLayout.length; i++) {
      const spawn = randomLayout[i];
      if (spawn.worldX > from && spawn.worldX < to) random.push(spawn);
    }
    if (random.length > NPC_RANDOM_LIMIT) {
      // 超出上限时只保留离玩家最近的一批（与 core.visibleRandomNpcs 同一规则）。
      random.sort((a, b) => Math.abs(a.worldX - localDistance) - Math.abs(b.worldX - localDistance));
      random.length = NPC_RANDOM_LIMIT;
    }
    for (let i = 0; i < random.length; i++) wanted.set(random[i].id, random[i]);
    const fixedLayout = this.fixedLayout;
    for (let i = 0; i < fixedLayout.length; i++) {
      const spawn = fixedLayout[i];
      if (spawn.worldX > localDistance - 500 && spawn.worldX < localDistance + 900) wanted.set(spawn.id, spawn);
    }

    for (let i = this.npcs.length - 1; i >= 0; i--) {
      const npc = this.npcs[i];
      if (wanted.has(npc.spawn.id)) continue;
      const screenX = npc.view.container.x;
      if (screenX < -60 || screenX > GAME_WIDTH + 60) this.releaseNpcAt(i);
    }
    for (const spawn of wanted.values()) {
      if (this.leftNpcs.has(spawn.id)) continue;
      let exists = false;
      for (let i = 0; i < this.npcs.length; i++) {
        if (this.npcs[i].spawn.id === spawn.id) { exists = true; break; }
      }
      if (exists) continue;
      const view = this.acquireNpc(spawn);
      view.setGray(gray);
      const active: ActiveNpc = {
        spawn, view, offset: 0, direction: 1, phase: this.rng.next() * Math.PI * 2, shown: false, gray,
      };
      this.npcs.push(active);
      if (spawn.bubble) {
        view.scheduleBubble(spawn.bubble, 500 + this.rng.int(0, 500));
      }
    }

    for (let i = this.npcs.length - 1; i >= 0; i--) {
      const npc = this.npcs[i];
      const behavior = npc.spawn.behavior;
      const speed = this.behaviorSpeed(behavior);
      npc.offset += speed * npc.direction * dt;
      if (behavior === 'run') {
        // 操场往返：在 ±90px 内折返。
        if (npc.offset > 90) {
          npc.offset = 90;
          npc.direction = -1;
        } else if (npc.offset < -90) {
          npc.offset = -90;
          npc.direction = 1;
        }
      }
      npc.view.worldX = npc.spawn.worldX + npc.offset;
      const alive = npc.view.updatePosition(localDistance, playerScreenX);
      if (!alive) {
        this.leftNpcs.add(npc.spawn.id);
        this.releaseNpcAt(i);
        continue;
      }
      if (npc.gray !== gray) {
        npc.gray = gray;
        npc.view.setGray(gray);
      }
      this.applyBehavior(npc);

      if (!npc.shown && npc.view.container.x <= playerScreenX + 96 && npc.view.container.x >= playerScreenX - 170) {
        npc.shown = true;
      }
    }
  }

  /** 行为相对玩家的世界速度（px/s）；正数表示与玩家同向。 */
  private behaviorSpeed(behavior: NpcBehavior): number {
    switch (behavior) {
      case 'walk_toward': return -46;
      case 'walk_along': return 40;
      case 'bike': return 150;
      case 'drag_luggage': return -30;
      case 'run': return 70;
      default: return 0;
    }
  }

  private applyBehavior(npc: ActiveNpc): void {
    const behavior = npc.spawn.behavior;
    const view = npc.view;
    switch (behavior) {
      case 'walk_toward':
        view.play('walk', 1.5);
        view.setFacing(-1);
        break;
      case 'walk_along':
        view.play('walk', 1.3);
        view.setFacing(1);
        break;
      case 'bike':
        view.play('bike');
        view.setFacing(1);
        break;
      case 'drag_luggage':
        view.play('walk');
        view.setFacing(-1);
        break;
      case 'run':
        view.play('run', 2);
        view.setFacing(npc.direction);
        break;
      case 'sit_read':
      case 'sit_phone':
        view.play('sit');
        view.setFacing(npc.spawn.facing);
        break;
      case 'queue':
        view.play('idle');
        view.setFacing(1);
        view.sprite.y = Math.round(Math.sin(this.elapsed * 2 + npc.phase) * 0.6);
        break;
      case 'chat_pair':
        view.play('idle');
        view.setFacing(npc.spawn.facing);
        view.sprite.y = Math.round(Math.sin(this.elapsed * 2.4 + npc.phase) * 0.8);
        break;
    }
  }

  private showInner(line: string): void {
    const playerScreenX = this.ctx.playerScreenX?.() ?? PLAYER_SCREEN_X;
    const text = this.scene.add
      .text(playerScreenX, FEET_Y - 72, line, {
        fontFamily: FONT,
        fontSize: '11px',
        color: '#ffe9a8',
        stroke: '#252533',
        strokeThickness: 4,
        padding: { x: 4, y: 2 },
      })
      .setOrigin(0.5, 0.5)
      .setAlpha(0)
      .setDepth(DEPTH_STREET_TEXT);
    this.activeInner = text;
    this.scene.tweens.add({ targets: text, alpha: 1, duration: 200 });
    this.scene.tweens.add({
      targets: text,
      y: FEET_Y - 112,
      alpha: 0,
      duration: 2200,
      delay: 600,
      onComplete: () => {
        text.destroy();
        if (this.activeInner === text) this.activeInner = null;
      },
    });
  }

  private acquireNpc(spawn: NpcSpawn): NpcView {
    const index = this.pool.findIndex((view) => view.container.getData('lookId') === spawn.lookId);
    if (index >= 0) {
      const [view] = this.pool.splice(index, 1);
      view.prepare(spawn);
      view.container.setActive(true);
      return view;
    }
    return new NpcView(this.scene, spawn, feetYForLane(spawn), tintForLane(spawn));
  }

  private releaseNpcAt(index: number, destroying = false): void {
    const active = this.npcs[index];
    if (!active) return;
    this.npcs.splice(index, 1);
    const view = active.view;
    // Phaser 关闭场景时可能已先销毁显示对象；不能再访问 sprite.anims。
    if (!view.container?.active || !view.sprite?.active) return;
    view.sprite.anims.stop();
    view.cancelBubbles();
    view.container.setVisible(false);
    view.container.setActive(false);
    if (!destroying) this.pool.push(view);
  }

  private clearNpcs(destroying = false): void {
    for (let i = this.npcs.length - 1; i >= 0; i--) this.releaseNpcAt(i, destroying);
    this.npcs = [];
  }

  private clearInner(): void {
    if (this.activeInner) {
      this.activeInner.destroy();
      this.activeInner = null;
    }
  }

  /** 调试 / 预览：当前可见 NPC 数与行为列表。 */
  getStats(): { count: number; behaviors: string[] } {
    return {
      count: this.npcs.length,
      behaviors: [...new Set(this.npcs.map((npc) => npc.spawn.behavior))],
    };
  }

  destroy(): void {
    this.clearNpcs(true);
    for (const view of this.pool) {
      if (view.container?.active) view.destroy();
    }
    this.pool.length = 0;
    this.clearInner();
  }
}
