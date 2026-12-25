import Phaser from 'phaser';
import { bus, BUS } from '../../bus';
import { GAME_HEIGHT, GAME_WIDTH } from '../../config';
import { apply } from '../../core/effects';
import {
  MINIGAME_INSTRUCTION_MS,
  MINIGAME_RESULT_MS,
  minigameDef,
} from '../../core/minigames';
import type { MinigameId, MinigameResult } from '../../core/minigames';
import type { Change, GameState } from '../../core/types';

export interface MinigameLaunchData {
  id: MinigameId;
  /** RoadScene 的 state 引用；结束后由 apply 写回 */
  state: GameState;
  eventId: string;
  debug: boolean;
}

const ATTR_LABELS: Record<string, string> = {
  study: '学业',
  skill: '能力',
  exp: '经历',
  social: '人脉',
  mood: '心态',
  money: '金钱',
};

const PIXEL_FONT = '"Microsoft YaHei", "PingFang SC", sans-serif';

/**
 * 小游戏基类：说明 → 玩法 → 结算 → 交回 RoadScene。
 * 子类只实现 startGame() 和玩法画面。
 */
export abstract class MinigameScene extends Phaser.Scene {
  protected launchData!: MinigameLaunchData;
  protected dKey!: Phaser.Input.Keyboard.Key;
  protected running = false;
  protected finished = false;

  private result: MinigameResult | null = null;
  private changes: Change[] = [];
  private resultAt = 0;
  private exiting = false;

  constructor(key: string) {
    super(key);
  }

  init(data: MinigameLaunchData): void {
    this.launchData = data;
    this.running = false;
    this.finished = false;
    this.result = null;
    this.changes = [];
    this.resultAt = 0;
    this.exiting = false;
  }

  create(): void {
    const keyboard = this.input.keyboard;
    if (!keyboard) throw new Error('键盘输入插件未启用');
    this.dKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.D);

    this.cameras.main.setBackgroundColor('#0b0d14');
    this.input.on('pointerdown', this.handlePointerDown, this);
    keyboard.on('keydown-D', this.handleDKey, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);

    const def = minigameDef(this.launchData.id);
    this.showInstruction(def.instruction, () => {
      this.running = true;
      this.startGame();
    });
  }

  /** 子类在这里创建玩法画面；说明页结束后调用 */
  protected abstract startGame(): void;

  /** 说明页附加的“昨晚”提示；默认没有。有内容时说明页停留 3 秒。 */
  protected instructionNotes(): Array<{ ok: boolean; text: string }> {
    return [];
  }

  protected isRightPointerDown(): boolean {
    const pointer = this.input.activePointer;
    return pointer.isDown && pointer.x >= GAME_WIDTH / 2;
  }

  /** 玩法结束：写回 core、展示结算，再返回主场景 */
  protected finishWith(result: MinigameResult): void {
    if (this.finished) return;
    this.finished = true;
    this.running = false;
    this.result = result;
    this.changes = apply(result.effect, this.launchData.state);
    this.showResult(result, this.changes);
    this.resultAt = this.time.now;
    this.time.delayedCall(MINIGAME_RESULT_MS + 1400, () => this.exit());
  }

  private showInstruction(text: string, onStart: () => void): void {
    const notes = this.instructionNotes();
    const hasNotes = notes.length > 0;
    const stayMs = hasNotes ? 3000 : MINIGAME_INSTRUCTION_MS;
    const layer = this.add.container(0, 0).setDepth(1050);
    layer.add(this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x0b0d14, 0.92).setOrigin(0));

    const def = minigameDef(this.launchData.id);
    const title = this.add
      .text(GAME_WIDTH / 2, hasNotes ? 78 : 122, def.title, {
        fontFamily: PIXEL_FONT,
        fontSize: '28px',
        color: '#ffd76a',
      })
      .setOrigin(0.5);
    const hint = this.add
      .text(GAME_WIDTH / 2, hasNotes ? 122 : 176, text, {
        fontFamily: PIXEL_FONT,
        fontSize: '22px',
        color: '#ffffff',
      })
      .setOrigin(0.5);
    const sub = this.add
      .text(GAME_WIDTH / 2, hasNotes ? 282 : 220, `${Math.round(stayMs / 1000)} 秒后开始`, {
        fontFamily: PIXEL_FONT,
        fontSize: '12px',
        color: '#9fb0cc',
      })
      .setOrigin(0.5);

    layer.add([title, hint, sub]);
    if (hasNotes) {
      layer.add(
        this.add
          .text(GAME_WIDTH / 2, 160, '昨晚', {
            fontFamily: PIXEL_FONT,
            fontSize: '14px',
            color: '#9fb0cc',
          })
          .setOrigin(0.5),
      );
      notes.forEach((note, index) => {
        layer.add(
          this.add
            .text(GAME_WIDTH / 2, 189 + index * 27, `${note.ok ? '✓' : '✗'} ${note.text}`, {
              fontFamily: PIXEL_FONT,
              fontSize: '16px',
              color: note.ok ? '#8fe08a' : '#ffb27a',
            })
            .setOrigin(0.5),
        );
      });
    }
    hint.setScale(0.9);
    this.tweens.add({
      targets: hint,
      scale: 1,
      duration: 420,
      yoyo: true,
      repeat: 3,
      ease: 'Quad.easeInOut',
    });

    this.time.delayedCall(stayMs, () => {
      this.tweens.killTweensOf(hint);
      layer.destroy(true);
      onStart();
    });
  }

  private showResult(result: MinigameResult, changes: Change[]): void {
    const layer = this.add.container(0, 0).setDepth(1060);
    layer.add(this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x0b0d14, 0.9).setOrigin(0));

    const good = result.outcome === 'good' || result.outcome === 'pass';
    const title = this.add
      .text(GAME_WIDTH / 2, 104, good ? '成功' : '失败', {
        fontFamily: PIXEL_FONT,
        fontSize: '34px',
        color: good ? '#8fe08a' : '#ff7a7a',
        stroke: '#252533',
        strokeThickness: 5,
      })
      .setOrigin(0.5);
    const feedback = this.add
      .text(GAME_WIDTH / 2, 160, result.feedback, {
        fontFamily: PIXEL_FONT,
        fontSize: '15px',
        color: '#f2f5ff',
        align: 'center',
        wordWrap: { width: 520 },
      })
      .setOrigin(0.5);

    const parts = changes
      .filter((change) => change.delta !== undefined && ATTR_LABELS[change.key])
      .map((change) => {
        const delta = change.delta ?? 0;
        return `${ATTR_LABELS[change.key]} ${delta > 0 ? '+' : ''}${delta}`;
      });
    const summary = this.add
      .text(GAME_WIDTH / 2, 220, parts.length > 0 ? parts.join('   ') : '属性没有变化', {
        fontFamily: PIXEL_FONT,
        fontSize: '14px',
        color: '#ffd76a',
      })
      .setOrigin(0.5);
    const hint = this.add
      .text(GAME_WIDTH / 2, 280, '按 D / 点击右半屏继续', {
        fontFamily: PIXEL_FONT,
        fontSize: '12px',
        color: '#9fb0cc',
      })
      .setOrigin(0.5);

    layer.add([title, feedback, summary, hint]);
    this.tweens.add({ targets: hint, alpha: 0.35, duration: 500, yoyo: true, repeat: -1 });
  }

  private readonly handlePointerDown = (pointer: Phaser.Input.Pointer): void => {
    if (pointer.x < GAME_WIDTH / 2) return;
    if (this.result && this.time.now - this.resultAt >= 700) this.exit();
  };

  private readonly handleDKey = (): void => {
    if (this.result && this.time.now - this.resultAt >= 700) this.exit();
  };

  private exit(): void {
    if (!this.result || this.exiting) return;
    this.exiting = true;
    const payload = {
      id: this.result.id,
      result: this.result,
      changes: this.changes,
      eventId: this.launchData.eventId,
      debug: this.launchData.debug,
    };
    this.scene.stop();
    this.scene.resume('RoadScene');
    bus.emit(BUS.MINIGAME_END, payload);
  }

  private cleanup(): void {
    this.input.off('pointerdown', this.handlePointerDown);
    this.input.keyboard?.off('keydown-D', this.handleDKey, this);
  }
}
