import Phaser from 'phaser';
import { bus, BUS } from '../../bus';
import type { InterviewAnswerPayload, InterviewBreathePayload } from '../../bus';
import { apply } from '../../core/effects';
import {
  answerInterview,
  breathPercent,
  breatheInterview,
  createInterview,
  currentRoundView,
  interviewOutcome,
} from '../../core/interview';
import type { InterviewBreathResult, InterviewOutcome, InterviewSession } from '../../core/interview';
import type { MinigameResult } from '../../core/minigames';
import { RNG } from '../../core/rng';
import { GAME_HEIGHT, GAME_WIDTH } from '../../config';
import { interviewData } from '../loadStory';
import type { MinigameLaunchData } from './MinigameScene';

/**
 * 秋招面试：答题、紧张值与「说错话」替换都在 core/interview.ts，
 * 选项与结果页放在 HTML 层（见 ui/Interview.ts）。
 * 本场景只负责暂停主场景、按轮次驱动 core 会话，并把评级标记写回 state。
 */
export class Interview extends Phaser.Scene {
  private launchData!: MinigameLaunchData;
  private session!: InterviewSession;
  private outcome: InterviewOutcome | null = null;
  private done = false;
  private fallback?: Phaser.Time.TimerEvent;

  constructor() {
    super('Interview');
  }

  init(data: MinigameLaunchData): void {
    this.launchData = data;
    this.done = false;
    this.outcome = null;
    this.fallback = undefined;
  }

  create(): void {
    this.cameras.main.setBackgroundColor('#0b0d14');
    this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT / 2, '秋招面试', {
        fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
        fontSize: '20px',
        color: '#ffd76a',
      })
      .setOrigin(0.5)
      .setDepth(1);

    const { state } = this.launchData;
    // 调试直达时还没选方向，临时借用 job 方向的题库
    const source = this.launchData.debug && !state.path ? { ...state, path: 'job' as const } : state;
    this.session = createInterview(
      source,
      interviewData,
      new RNG((state.seed ^ 0x4f1bbcdc) >>> 0),
    );

    bus.on(BUS.INTERVIEW_ANSWER, this.handleAnswer);
    bus.on(BUS.INTERVIEW_BREATHE, this.handleBreathe);
    bus.on(BUS.INTERVIEW_DONE, this.handleDone);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      bus.off(BUS.INTERVIEW_ANSWER, this.handleAnswer);
      bus.off(BUS.INTERVIEW_BREATHE, this.handleBreathe);
      bus.off(BUS.INTERVIEW_DONE, this.handleDone);
      this.fallback?.remove(false);
    });

    if (this.session.finished) {
      this.showResult();
    } else {
      this.emitRound();
    }

    // 界面层异常时兜底，避免整局卡死
    this.fallback = this.time.delayedCall(300000, () => {
      this.outcome = this.outcome ?? interviewOutcome(this.session, interviewData);
      this.finish();
    });
  }

  private emitRound(breath?: InterviewBreathResult): void {
    const { eventId, debug } = this.launchData;
    bus.emit(BUS.INTERVIEW_START, {
      eventId,
      debug,
      round: currentRoundView(this.session),
      mood: this.launchData.state.attrs.mood,
      breathPercent: breathPercent(this.launchData.state, interviewData),
      ...(breath ? { breath } : {}),
    });
  }

  private showResult(): void {
    const { eventId, debug } = this.launchData;
    this.outcome = interviewOutcome(this.session, interviewData);
    bus.emit(BUS.INTERVIEW_RESULT, { eventId, debug, outcome: this.outcome });
  }

  private readonly handleAnswer = (payload: InterviewAnswerPayload): void => {
    if (this.done || this.outcome || this.session.finished) return;
    const before = this.session.roundIndex;
    answerInterview(this.session, payload.optionId, this.launchData.state, interviewData);
    if (this.session.roundIndex === before) {
      // 选项不可用（例如界面与状态不同步）时重发本题，避免卡住
      this.emitRound();
      return;
    }

    if (this.session.finished) {
      this.showResult();
      return;
    }
    this.emitRound();
  };

  private readonly handleBreathe = (payload: InterviewBreathePayload): void => {
    if (this.done || this.outcome || this.session.finished) return;
    if (payload.eventId && payload.eventId !== this.launchData.eventId) return;
    const result = breatheInterview(this.session, this.launchData.state, interviewData);
    if (!result) return;
    this.emitRound(result);
  };

  private readonly handleDone = (): void => {
    this.finish();
  };

  private finish(): void {
    if (this.done) return;
    this.done = true;

    const { state, eventId, debug } = this.launchData;
    const outcome = this.outcome ?? interviewOutcome(this.session, interviewData);
    const result: MinigameResult = {
      id: 'interview',
      outcome: outcome.grade === 'C' ? 'fail' : 'pass',
      score: outcome.score,
      feedback: `${outcome.title}：${outcome.feedback}`,
      effect: outcome.effect,
    };
    const changes = apply(result.effect, state);
    bus.emit(BUS.INTERVIEW_HIDE, {});
    bus.emit(BUS.MINIGAME_END, {
      id: 'interview',
      result,
      changes,
      eventId,
      debug,
    });
    this.scene.stop();
    this.scene.resume('RoadScene');
  }
}
