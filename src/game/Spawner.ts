/**
 * 路人气泡 / 主角内心 OS 生成器。
 * 在事件之间按距离生成路人剪影，玩家经过时头顶冒一句话；
 * 偶尔在玩家头顶冒出一句内心 OS。道心破碎（心态极低）时气泡切 emo 版。
 * 选词用 core/rng 且本局尽量不重复，保证同种子可复现。
 */
import Phaser from 'phaser';
import { GAME_WIDTH, PLAYER_SCREEN_X } from '../config';
import { pickInner, pickPasserby } from '../core/bubbles';
import { RNG } from '../core/rng';
import type { ScheduledEvent } from '../core/scheduler';
import type { BubbleData, GameState } from '../core/types';

/** 与 RoadScene 保持一致：角色脚底的屏幕 y */
const FEET_Y = 330;
const PASSER_TEX = 'spawner-passerby';
/** 两次气泡遭遇的间隔距离（像素），约合 8～12 秒（WALK_SPEED = 250） */
const GAP_MIN = 2000;
const GAP_MAX = 3000;
/** 路人生成在玩家前方多远（屏幕右侧外） */
const SPAWN_AHEAD = 660;
/** 离下个事件点这么近时不冒气泡，避免和事件重叠 */
const NEAR_EVENT = 480;
const BUBBLE_HOLD_MS = 2400;
const PASSER_TINTS = [0x2a2a3a, 0x333352, 0x243a3a, 0x3a2a3a, 0x2a3a2a];
const FONT = '"Microsoft YaHei", "PingFang SC", sans-serif';

export interface SpawnerContext {
  distance: () => number;
  state: () => GameState;
  scheduled: () => ScheduledEvent[];
  nextIndex: () => number;
  /** 玩家停下 / 转场 / 结束时为 true，不生成新气泡 */
  busy: () => boolean;
}

interface Passer {
  container: Phaser.GameObjects.Container;
  sprite: Phaser.GameObjects.Image;
  bubble: Phaser.GameObjects.Text;
  worldAt: number;
  shown: boolean;
  phase: number;
}

export class Spawner {
  private readonly scene: Phaser.Scene;
  private readonly rng: RNG;
  private readonly data: BubbleData;
  private readonly ctx: SpawnerContext;
  private nextBubbleAt = 700;
  private readonly seenPasserby = new Set<string>();
  private readonly seenInner = new Set<string>();
  private passers: Passer[] = [];
  private activeInner: Phaser.GameObjects.Text | null = null;

  constructor(scene: Phaser.Scene, rng: RNG, data: BubbleData, ctx: SpawnerContext) {
    this.scene = scene;
    this.rng = rng;
    this.data = data;
    this.ctx = ctx;
    this.ensureTexture();
  }

  private ensureTexture(): void {
    if (this.scene.textures.exists(PASSER_TEX)) return;
    const g = this.scene.make.graphics({ x: 0, y: 0 }, false);
    g.fillStyle(0xffffff, 1);
    g.fillRect(4, 0, 4, 4); // 头
    g.fillRect(3, 4, 6, 10); // 身
    g.fillRect(3, 14, 2, 8); // 左腿
    g.fillRect(7, 14, 2, 8); // 右腿
    g.generateTexture(PASSER_TEX, 12, 24);
    g.destroy();
  }

  /** 进入新场景：清掉上一场景残留，安排本场景第一次气泡 */
  enterScene(sceneStart: number): void {
    this.clearPassers();
    this.clearInner();
    if (this.nextBubbleAt < sceneStart + 300) {
      this.nextBubbleAt = sceneStart + this.rng.int(600, 1200);
    }
  }

  update(deltaMs: number): void {
    const distance = this.ctx.distance();
    this.updatePassers(distance, deltaMs);
    if (this.ctx.busy()) return;
    if (distance < this.nextBubbleAt) return;

    const upcoming = this.nextUpcomingEvent();
    if (upcoming && upcoming.at - distance < NEAR_EVENT) {
      // 紧挨着事件点：把气泡推到事件之后
      this.nextBubbleAt = upcoming.at + this.rng.int(500, 900);
      return;
    }
    this.spawnEncounter(distance);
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

  private spawnEncounter(distance: number): void {
    const state = this.ctx.state();
    // 约三分之一概率是内心 OS，其余是路人气泡
    if (this.activeInner === null && this.rng.next() < 0.32) {
      const line = pickInner(state, this.rng, this.data, this.seenInner);
      if (line) {
        this.showInner(line);
        return;
      }
    }
    const line = pickPasserby(state, this.rng, this.data, this.seenPasserby);
    if (line) this.spawnPasser(distance, line);
  }

  private spawnPasser(distance: number, line: string): void {
    const worldAt = distance + SPAWN_AHEAD;
    const x = worldAt - distance + PLAYER_SCREEN_X;
    const container = this.scene.add.container(x, FEET_Y).setDepth(4);
    const tint = PASSER_TINTS[this.rng.int(0, PASSER_TINTS.length - 1)];
    const sprite = this.scene.add.image(0, 0, PASSER_TEX).setOrigin(0.5, 1).setTint(tint);
    const bubble = this.scene.add
      .text(0, -48, line, {
        fontFamily: FONT,
        fontSize: '11px',
        color: '#ffffff',
        backgroundColor: '#252533',
        stroke: '#000000',
        strokeThickness: 3,
        padding: { x: 6, y: 3 },
      })
      .setOrigin(0.5, 1)
      .setAlpha(0);
    container.add([sprite, bubble]);
    this.passers.push({
      container,
      sprite,
      bubble,
      worldAt,
      shown: false,
      phase: this.rng.next() * Math.PI * 2,
    });
  }

  private updatePassers(distance: number, deltaMs: number): void {
    const dt = deltaMs / 1000;
    const t = this.scene.time.now;
    for (const p of this.passers) {
      // 路人迎面走来：世界坐标缓慢左移
      p.worldAt -= 24 * dt;
      const x = p.worldAt - distance + PLAYER_SCREEN_X;
      p.container.x = Math.round(x);
      p.sprite.y = Math.round(Math.sin(t * 0.008 + p.phase) * 1.5);
      if (!p.shown && x <= PLAYER_SCREEN_X + 96 && x >= PLAYER_SCREEN_X - 170) {
        p.shown = true;
        this.scene.tweens.add({ targets: p.bubble, alpha: 1, duration: 180 });
        this.scene.time.delayedCall(BUBBLE_HOLD_MS, () => {
          if (p.bubble.active) {
            this.scene.tweens.add({ targets: p.bubble, alpha: 0, duration: 450 });
          }
        });
      }
    }
    const keep: Passer[] = [];
    for (const p of this.passers) {
      if (p.container.x < -140 || p.worldAt < distance - 200) {
        p.container.destroy();
      } else {
        keep.push(p);
      }
    }
    this.passers = keep;
  }

  private showInner(line: string): void {
    const text = this.scene.add
      .text(PLAYER_SCREEN_X, FEET_Y - 72, line, {
        fontFamily: FONT,
        fontSize: '11px',
        color: '#ffe9a8',
        stroke: '#252533',
        strokeThickness: 4,
        padding: { x: 4, y: 2 },
      })
      .setOrigin(0.5, 0.5)
      .setAlpha(0)
      .setDepth(7);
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

  private clearPassers(): void {
    for (const p of this.passers) p.container.destroy();
    this.passers = [];
  }

  private clearInner(): void {
    if (this.activeInner) {
      this.activeInner.destroy();
      this.activeInner = null;
    }
  }

  destroy(): void {
    this.clearPassers();
    this.clearInner();
  }
}

// 防止 GAME_WIDTH 未使用告警（用于可读性，未来扩展气泡宽度时会用到）
void GAME_WIDTH;
