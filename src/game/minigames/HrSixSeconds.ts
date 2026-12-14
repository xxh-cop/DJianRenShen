import Phaser from 'phaser';
import { bus, BUS } from '../../bus';
import type { HrDonePayload } from '../../bus';
import { apply } from '../../core/effects';
import { hrSixResult } from '../../core/minigames';
import { buildOwnResume } from '../../core/resume';
import opportunitiesData from '../../data/opportunities.json' with { type: 'json' };
import { GAME_HEIGHT, GAME_WIDTH } from '../../config';
import { resumeData } from '../loadStory';
import type { MinigameLaunchData } from './MinigameScene';

/**
 * HR 的 6 秒：这一关的排版和计时放在 HTML 层（见 ui/HrSix.ts），
 * Phaser 场景只负责暂停主场景、把简历数据交给界面层、收结果写回 core。
 */
export class HrSixSeconds extends Phaser.Scene {
  private launchData!: MinigameLaunchData;
  private done = false;
  private fallback?: Phaser.Time.TimerEvent;

  constructor() {
    super('HrSixSeconds');
  }

  init(data: MinigameLaunchData): void {
    this.launchData = data;
    this.done = false;
    this.fallback = undefined;
  }

  create(): void {
    this.cameras.main.setBackgroundColor('#0b0d14');
    this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT / 2, 'HR 的 6 秒', {
        fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
        fontSize: '20px',
        color: '#ffd76a',
      })
      .setOrigin(0.5)
      .setDepth(1);

    const { state, eventId, debug } = this.launchData;
    const own = buildOwnResume(state, resumeData, opportunitiesData.opportunities);
    bus.emit(BUS.HR_START, {
      eventId,
      debug,
      fictional: resumeData.fictional,
      own,
      state,
    });
    bus.on(BUS.HR_DONE, this.handleDone);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      bus.off(BUS.HR_DONE, this.handleDone);
      this.fallback?.remove(false);
    });

    // 界面层异常时兜底，避免整局卡死
    this.fallback = this.time.delayedCall(90000, () => {
      this.handleDone({ eventId, decisions: [] });
    });
  }

  private readonly handleDone = (_payload: HrDonePayload): void => {
    if (this.done) return;
    this.done = true;

    const { state, eventId, debug } = this.launchData;
    const result = hrSixResult(state, resumeData);
    const changes = apply(result.effect, state);
    bus.emit(BUS.HR_HIDE, {});
    bus.emit(BUS.MINIGAME_END, {
      id: 'hr_six',
      result,
      changes,
      eventId,
      debug,
    });
    this.scene.stop();
    this.scene.resume('RoadScene');
  };
}
