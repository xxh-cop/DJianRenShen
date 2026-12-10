import Phaser from 'phaser';
import { GAME_WIDTH } from '../../config';
import type { LayoutInstance, SceneArtConfig, SceneryFrame, SceneryManifest, ScenerySeason, SceneryTime } from '../../core/sceneryTypes';
import { sceneryManifest } from './assets';

/** 单条招牌的渲染入口 */
interface SignboardEntry {
  sprite: Phaser.GameObjects.Image;
  /** 世界坐标（场景局部距离） */
  worldX: number;
  /** 视差系数（复用 instance.factor） */
  factor: number;
  /** 目标屏幕 y（instance.y - 地标顶端 + 招牌自身高度） */
  baseY: number;
}

/** 构造参数：把 time / season / manifest 一起传进来做增强 */
interface SignboardOptions {
  time?: SceneryTime;
  season?: ScenerySeason;
  /** 精确帧高查询；不传时回退到 118×scale 估算 */
  manifest?: SceneryManifest;
  /** 非地标招牌的候选 props key（商铺门面、路灯等） */
  propKeys?: readonly string[];
}

/**
 * 运行时招牌管理器：为场景中的地标 + 部分指定 prop 生成 Canvas 纹理招牌，
 * 每帧跟随 Parallax 视差滚动。
 *
 * === C3 基础 ===
 * 1. 纹理走 scene.textures.createCanvas() —— 跟 Scenery.ts 的云 / 雨 / 倒影同路，无额外依赖；
 * 2. Phaser Image 挂在 depth=2，介于 props(0) 和主角(20) 之间，不挡主角；
 * 3. 世界→屏幕坐标公式：x = 192 + (worldX - distance) * factor（主角在屏幕 x=192 处）；
 *
 * === 4 项增强 ===
 * E1 夜晚发光：texture 用霓虹色系（金底 + 深紫字 + 柔光），sprite.setBlendMode(ADD) + setTint(0xffe090)
 *              白天：原色木纹招牌 + BlendMode(NORMAL)
 * E2 季节色：夏天木纹更浅 (#fbf1c5 底 / #e8d48e 竖条)、冬天叠雪条（顶部 3px 白、竖条 2 段白间隔）
 * E3 精确帧高：`manifest.frames[inst.frame].frame.h` 精确读 atlas JSON，不再 118×scale 估算
 * E4 非地标招牌：`isSignTarget` 扩展到 propKeys 里列出的商铺门面 / 灯箱，挂小一号招牌
 *              —— prop 基线通常 ≈ inst.y（不一定是 292），baseY = propY - 26（比地标短）
 *
 * TODO(XXX) 占位处理：strip 函数剥掉 "TODO(" 前缀和 ")" 后缀，空结果跳过。
 */
export class SignboardManager {
  private entries: SignboardEntry[] = [];
  private readonly FONT = '10px "Microsoft YaHei", "PingFang SC", sans-serif';
  private readonly NIGHT_TIME: SceneryTime[] = ['night', 'dusk', 'dawn'];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly options: SignboardOptions = {},
  ) {}

  /**
   * 为当前 layout 的所有候选实例生成招牌 Sprite。
   */
  prepare(instances: LayoutInstance[], signboard: string | undefined): void {
    this.clear();
    const text = stripTodo(signboard);
    if (!text) return;

    const isNight = this.options.time !== undefined && this.NIGHT_TIME.includes(this.options.time);
    const season = this.options.season;
    const propKeys = new Set(this.options.propKeys ?? []);

    // 每字约 11px + 两侧各 8px padding，至少 80px 宽
    const canvasW = Math.max(80, text.length * 11 + 16);
    const canvasH = 22;
    // 纹理 key 加入 time+season 维度——同文字白天/夜晚/夏冬纹理不同
    const variantTag = isNight ? 'night' : season === 'winter' ? 'winter' : season === 'summer' ? 'summer' : 'day';
    const TEXTURE_KEY = `__signboard_${variantTag}_${text.length}`;

    if (!this.scene.textures.exists(TEXTURE_KEY)) {
      this.drawTexture(TEXTURE_KEY, canvasW, canvasH, text, isNight, season);
    }

    for (const inst of instances) {
      if (!isSignTarget(inst, propKeys)) continue;
      if (inst.asset !== inst.asset) continue;

      const sprite = this.scene.add.image(0, 0, TEXTURE_KEY)
        .setOrigin(0.5, 1)        // 底部对齐顶沿
        .setDepth(2)              // 介于 props(0) 和 foreground(20) 之间
        .setScrollFactor(0);      // 我们自己管坐标，不依赖相机

      // E4: prop 类小招牌（商铺门面 / 灯箱）—— 固定 baseY，比地标短
      // E3: 精确帧高 —— 优先 manifest.frames[frame].frame.h
      const isPropTarget = inst.kind === 'prop' && propKeys.has(inst.asset);
      let baseY: number;
      if (isPropTarget) {
        baseY = inst.y - 26;
      } else {
        const frameH = this.lookupFrameH(inst);
        baseY = inst.y - frameH - 4;
      }

      // E1 夜晚：ADD 混合 + 暖色 tint + 半透明发光
      if (isNight) {
        sprite.setBlendMode(Phaser.BlendModes.ADD);
        sprite.setTint(0xffe8a0);
        sprite.setAlpha(0.72);
      } else {
        sprite.setBlendMode(Phaser.BlendModes.NORMAL);
        sprite.setTint(0xffffff);
        sprite.setAlpha(0.95);
      }

      this.entries.push({
        sprite,
        worldX: inst.x,
        factor: inst.factor,
        baseY,
      });
    }
  }

  /** E3: 精确帧高查询 —— manifest.frames[asset].h 直接读顶层，fallback 估算 */
  private lookupFrameH(inst: LayoutInstance): number {
    const manifest = this.options.manifest ?? sceneryManifest;
    if (manifest?.frames && inst.asset && manifest.frames[inst.asset]) {
      const fr: SceneryFrame | undefined = manifest.frames[inst.asset];
      if (fr && typeof fr.h === 'number' && fr.h > 0) {
        return Math.max(80, Math.round(fr.h * inst.scale));
      }
    }
    // fallback：地标帧通常 118px；prop 帧通常更小
    const fallback = inst.kind === 'prop' ? 30 : 118;
    return Math.max(40, Math.round(fallback * inst.scale));
  }

  /** E1/E2: 按 time/season 绘制不同样式的 Canvas 纹理 */
  private drawTexture(
    key: string,
    w: number,
    h: number,
    text: string,
    isNight: boolean,
    season?: ScenerySeason,
  ): void {
    const tex = this.scene.textures.createCanvas(key, w, h);
    const ctx = tex?.getContext();
    if (!tex || !ctx) return;

    if (isNight) {
      this.drawNightSign(ctx, w, h, text);
    } else {
      this.drawDaySign(ctx, w, h, text, season);
    }
    tex.refresh();
  }

  /** 白天招牌：木纹 + 边框 + 季节微调 */
  private drawDaySign(ctx: CanvasRenderingContext2D, w: number, h: number, text: string, season?: ScenerySeason): void {
    // E2 季节底：夏天浅米黄 / 春秋默认 / 冬天偏冷米白
    const bg = season === 'summer' ? '#fbf1c5' : season === 'winter' ? '#e8e0d0' : '#f5e6b8';
    const stripe = season === 'summer' ? '#e8d48e' : season === 'winter' ? '#b8b0a0' : '#cdb57a';
    const border = season === 'winter' ? '#4a3a28' : '#5a3826';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    // 木纹竖条
    ctx.fillStyle = stripe;
    ctx.fillRect(6, 0, 1, h);
    ctx.fillRect(w / 2, 0, 1, h);
    ctx.fillRect(w - 7, 0, 1, h);
    // E2 冬天叠雪条 —— 顶部整条白 + 竖条间隔
    if (season === 'winter') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, 3);
      ctx.fillStyle = '#d8d0c0';
      ctx.fillRect(6, 10, 1, 4);
      ctx.fillRect(w / 2, 6, 1, 3);
      ctx.fillRect(w - 7, 12, 1, 3);
    }
    // 边框
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
    // 顶高光
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(2, 2, w - 4, 2);
    // 底阴影
    ctx.fillStyle = border;
    ctx.fillRect(2, h - 4, w - 4, 2);
    // 文字：深棕
    ctx.font = this.FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#2a1a0c';
    ctx.fillText(text, w / 2, h / 2 + 0.5);
  }

  /** E1 夜晚招牌：霓虹 —— 暗底 + 金灯 + 深紫字 + 柔光层（Phaser ADD 混合后显成发光） */
  private drawNightSign(ctx: CanvasRenderingContext2D, w: number, h: number, text: string): void {
    // 暗底（深靛蓝 + 微暖）
    ctx.fillStyle = '#1a1a2e';
    ctx.fillRect(0, 0, w, h);
    // 灯牌底条（两排暖金灯珠）
    ctx.fillStyle = '#ffd76a';
    ctx.fillRect(4, 4, w - 8, 3);
    ctx.fillRect(4, h - 7, w - 8, 3);
    // 灯珠竖间隔（透明间隙，制造 LED 灯牌感）
    ctx.fillStyle = '#1a1a2e';
    for (let x = 6; x < w - 8; x += 5) {
      ctx.fillRect(x, 4, 1, 3);
      ctx.fillRect(x, h - 7, 1, 3);
    }
    // 边框（暖色发光描边）
    ctx.strokeStyle = '#ffd76a';
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
    // 文字：暖金黄，稍微加粗（多画一次做粗体）
    ctx.font = this.FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffd76a';
    ctx.fillText(text, w / 2, h / 2 + 0.5);
    ctx.fillText(text, w / 2 + 0.5, h / 2 + 0.5);
  }

  /** 每帧更新屏幕坐标 —— 跟 ParallaxLayer 视差同公式 */
  update(distance: number): void {
    for (const e of this.entries) {
      const screenX = 192 + (e.worldX - distance) * e.factor;
      e.sprite.x = Math.round(screenX);
      e.sprite.y = e.baseY;
      // 只渲染在屏幕附近的（省 draw call）
      e.sprite.visible = screenX > -220 && screenX < GAME_WIDTH + 220;
    }
  }

  /** 清掉当前场景的所有招牌 Sprite（切场景 / 切时间时调用） */
  clear(): void {
    for (const e of this.entries) {
      if (e.sprite.active) e.sprite.destroy();
    }
    this.entries = [];
  }
}

/** 判断一个 LayoutInstance 是否需要挂招牌：
 *  - 地标家族（主 / 延伸 / 中段附属）→ kind === 'landmark'
 *  - E4 扩展：propKeys 里列出的商铺门面 / 灯箱类 prop
 */
function isSignTarget(inst: LayoutInstance, propKeys: Set<string>): boolean {
  if (inst.kind === 'landmark') return true;
  if (inst.kind === 'prop' && propKeys.has(inst.asset)) return true;
  return false;
}

/** 剥掉 "TODO(...)" 占位壳 —— 返回内部文本，空或全 TODO 返回 undefined */
export function stripTodo(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  let s = raw.trim();
  if (s.startsWith('TODO(') && s.endsWith(')')) s = s.slice(5, -1).trim();
  // 双重兜底：内容仍为 TODO / todo / 空 → 跳过
  if (!s || s.toUpperCase() === 'TODO') return undefined;
  return s;
}

/** 暴露给 validate 的纯函数：sceneArt 是否提供了可渲染的招牌文本 */
export function hasRenderableSignboard(config: SceneArtConfig): boolean {
  return typeof config.sceneIdentity?.signboard === 'string'
    && stripTodo(config.sceneIdentity.signboard) !== undefined;
}
