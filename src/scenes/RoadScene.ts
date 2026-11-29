import Phaser from 'phaser';
import {
  GAME_HEIGHT,
  GAME_WIDTH,
  PARALLAX,
  PLAYER_SCREEN_X,
  WALK_ACCELERATION,
  WALK_DECELERATION,
  WALK_SPEED,
} from '../config';

const PLAYER_FEET_Y = 330;
const SKY_TEXTURE = 'road-sky';
const DISTANT_TEXTURE = 'road-distant';
const GROUND_TEXTURE = 'road-ground';

/** 核心行走场景：角色固定在屏幕上，distance 驱动整个世界向前。 */
export class RoadScene extends Phaser.Scene {
  private distance = 0;
  private speed = 0;
  private walkPhase = 0;
  private aPressCount = 0;

  private forwardKey!: Phaser.Input.Keyboard.Key;
  private rightKey!: Phaser.Input.Keyboard.Key;
  private aKey!: Phaser.Input.Keyboard.Key;
  private leftKey!: Phaser.Input.Keyboard.Key;
  private readonly rightHalfTouches = new Set<number>();

  private sky!: Phaser.GameObjects.TileSprite;
  private distant!: Phaser.GameObjects.TileSprite;
  private ground!: Phaser.GameObjects.TileSprite;
  private player!: Phaser.GameObjects.Container;
  private debugText!: Phaser.GameObjects.Text;
  private rewindText!: Phaser.GameObjects.Text;
  private rewindTween?: Phaser.Tweens.Tween;
  private turnTimer?: Phaser.Time.TimerEvent;

  constructor() {
    super('RoadScene');
  }

  create(): void {
    this.createPlaceholderTextures();

    this.sky = this.add
      .tileSprite(0, 0, GAME_WIDTH, GAME_HEIGHT, SKY_TEXTURE)
      .setOrigin(0);
    this.distant = this.add
      .tileSprite(0, 140, GAME_WIDTH, 130, DISTANT_TEXTURE)
      .setOrigin(0);
    this.ground = this.add
      .tileSprite(0, 270, GAME_WIDTH, 90, GROUND_TEXTURE)
      .setOrigin(0);

    this.player = this.add.container(PLAYER_SCREEN_X, PLAYER_FEET_Y);
    const body = this.add.rectangle(0, -24, 32, 48, 0xffd166);
    const face = this.add.rectangle(9, -34, 6, 6, 0x252533);
    this.player.add([body, face]);

    this.rewindText = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT / 2, '时间不能倒流', {
        fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
        fontSize: '24px',
        color: '#ffffff',
        stroke: '#252533',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setAlpha(0)
      .setDepth(10);

    this.debugText = this.add
      .text(8, 8, '', {
        fontFamily: 'monospace',
        fontSize: '12px',
        color: '#ffffff',
        backgroundColor: '#252533',
        padding: { x: 6, y: 4 },
      })
      .setDepth(10);

    const keyboard = this.input.keyboard;
    if (!keyboard) {
      throw new Error('键盘输入插件未启用');
    }
    this.forwardKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.D);
    this.rightKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.RIGHT);
    this.aKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.A);
    this.leftKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.LEFT);

    this.bindTouchInput();
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.removeTouchInput, this);
    this.updateDebugText();
  }

  update(_time: number, delta: number): void {
    // 限制异常长帧，避免切回页面时角色瞬移。
    const dt = Math.min(delta, 50) / 1000;

    if (Phaser.Input.Keyboard.JustDown(this.aKey) || Phaser.Input.Keyboard.JustDown(this.leftKey)) {
      this.playRewindEasterEgg();
    }

    const isForwardHeld =
      this.forwardKey.isDown || this.rightKey.isDown || this.rightHalfTouches.size > 0;
    const targetSpeed = isForwardHeld ? WALK_SPEED : 0;
    const rate = isForwardHeld ? WALK_ACCELERATION : WALK_DECELERATION;

    if (this.speed < targetSpeed) {
      this.speed = Math.min(targetSpeed, this.speed + rate * dt);
    } else if (this.speed > targetSpeed) {
      this.speed = Math.max(targetSpeed, this.speed - rate * dt);
    }

    this.distance += this.speed * dt;

    this.sky.tilePositionX = Math.round(this.distance * PARALLAX.sky);
    this.distant.tilePositionX = Math.round(this.distance * PARALLAX.distant);
    this.ground.tilePositionX = Math.round(this.distance * PARALLAX.ground);

    this.walkPhase += dt * 10 * (this.speed / WALK_SPEED);
    const bob = this.speed > 0 ? Math.round(Math.abs(Math.sin(this.walkPhase)) * 2) : 0;
    this.player.y = PLAYER_FEET_Y - bob;

    this.updateDebugText();
  }

  private playRewindEasterEgg(): void {
    this.aPressCount += 1;

    this.turnTimer?.remove(false);
    this.player.setScale(-1, 1);
    this.turnTimer = this.time.delayedCall(500, () => {
      this.player.setScale(1, 1);
    });

    this.rewindTween?.stop();
    this.rewindText.setAlpha(0);
    this.rewindTween = this.tweens.add({
      targets: this.rewindText,
      alpha: 1,
      duration: 180,
      hold: 450,
      yoyo: true,
      onComplete: () => this.rewindText.setAlpha(0),
    });
  }

  private updateDebugText(): void {
    this.debugText.setText(
      `distance ${Math.floor(this.distance)} px\nspeed ${this.speed.toFixed(1)} px/s\nA ${this.aPressCount}`,
    );
  }

  private readonly handleTouch = (event: TouchEvent): void => {
    event.preventDefault();
    const isEnding = event.type === 'touchend' || event.type === 'touchcancel';

    for (const touch of Array.from(event.changedTouches)) {
      if (isEnding) {
        this.rightHalfTouches.delete(touch.identifier);
      } else if (touch.clientX >= window.innerWidth / 2) {
        this.rightHalfTouches.add(touch.identifier);
      } else {
        this.rightHalfTouches.delete(touch.identifier);
      }
    }
  };

  private readonly clearTouches = (): void => {
    this.rightHalfTouches.clear();
  };

  private bindTouchInput(): void {
    window.addEventListener('touchstart', this.handleTouch, { passive: false });
    window.addEventListener('touchmove', this.handleTouch, { passive: false });
    window.addEventListener('touchend', this.handleTouch, { passive: false });
    window.addEventListener('touchcancel', this.handleTouch, { passive: false });
    window.addEventListener('blur', this.clearTouches);
  }

  private removeTouchInput(): void {
    window.removeEventListener('touchstart', this.handleTouch);
    window.removeEventListener('touchmove', this.handleTouch);
    window.removeEventListener('touchend', this.handleTouch);
    window.removeEventListener('touchcancel', this.handleTouch);
    window.removeEventListener('blur', this.clearTouches);
    this.clearTouches();
  }

  private createPlaceholderTextures(): void {
    this.createTexture(SKY_TEXTURE, 256, GAME_HEIGHT, (context) => {
      context.fillStyle = '#79a7c7';
      context.fillRect(0, 0, 256, GAME_HEIGHT);
      context.fillStyle = '#a9c9d8';
      context.fillRect(0, 180, 256, 180);
      context.fillStyle = '#e7f0dc';
      context.fillRect(24, 48, 56, 12);
      context.fillRect(36, 36, 32, 12);
      context.fillRect(164, 92, 64, 12);
      context.fillRect(176, 80, 36, 12);
    });

    this.createTexture(DISTANT_TEXTURE, 256, 130, (context) => {
      context.fillStyle = '#66877f';
      for (let x = 0; x < 256; x += 64) {
        context.beginPath();
        context.moveTo(x, 130);
        context.lineTo(x + 32, 40);
        context.lineTo(x + 64, 130);
        context.fill();
      }
      context.fillStyle = '#4f6d62';
      for (let x = 0; x < 256; x += 64) {
        context.fillRect(x + 12, 100, 16, 30);
        context.fillRect(x + 40, 112, 20, 18);
      }
    });

    this.createTexture(GROUND_TEXTURE, 128, 90, (context) => {
      context.fillStyle = '#334c3c';
      context.fillRect(0, 0, 128, 90);
      context.fillStyle = '#55704a';
      context.fillRect(0, 0, 128, 16);
      context.fillStyle = '#50505a';
      context.fillRect(0, 30, 128, 60);
      context.fillStyle = '#c7bd83';
      context.fillRect(8, 56, 40, 4);
      context.fillRect(72, 56, 40, 4);
      context.fillStyle = '#6d7f52';
      context.fillRect(16, 8, 4, 8);
      context.fillRect(88, 4, 4, 12);
    });
  }

  private createTexture(
    key: string,
    width: number,
    height: number,
    draw: (context: CanvasRenderingContext2D) => void,
  ): void {
    const texture = this.textures.createCanvas(key, width, height);
    if (!texture) {
      throw new Error(`无法创建纹理：${key}`);
    }
    const context = texture.getContext();
    context.imageSmoothingEnabled = false;
    draw(context);
    texture.refresh();
  }
}
