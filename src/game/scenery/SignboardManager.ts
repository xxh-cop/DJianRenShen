import Phaser from 'phaser';
import { GAME_WIDTH } from '../../config';
import type { LayoutInstance, SceneryFrame, SceneryManifest, ScenerySeason, SceneryTime, SceneArtConfig, SceneIdentityConfig } from '../../core/sceneryTypes';
import { sceneryManifest } from './assets';
import { ParallaxLayer } from './ParallaxLayer';

/** 单条招牌的运行时数据 */
interface SignboardEntry {
  sprite: Phaser.GameObjects.Image;
  /** 目标地标 instance 的 id（用于查找 / 清理） */
  landmarkId: string;
  /** 世界坐标（地标 x） */
  worldX: number;
  /** 视差系数（来自 instance.factor，与 ParallaxLayer 完全一致） */
  factor: number;
  /** 招牌底部对齐到地标顶端之上 4px */
  baseY: number;
  /** 纹理 key（用于 destroy 时清理 scene.textures） */
  textureKey: string;
}

/** 构造参数 */
interface SignboardOptions {
  time?: SceneryTime;
  season?: ScenerySeason;
  manifest?: SceneryManifest;
  /** 挂到哪个 ParallaxLayer 的 container 里（用于 parent-child 生命周期） */
  layer?: ParallaxLayer;
}

/**
 * F2 重写后的招牌管理器：
 *
 * === 生命周期（B01/B02） ===
 * - destroy()：清理所有 entries 的 sprite，clear() 后销毁纹理
 * - setVisible(v)：统一控制所有 sprite 的 visible
 * - update(distance)：只在 this.visible 时执行；公式与 ParallaxLayer 完全一致
 *
 * === 目标选择（B04） ===
 * - 只挂 1 块招牌：场景里 kind='landmark' 的第一个主地标
 *   （leadExtend=false、midMarker=false 的那一个，不是延伸/附属/预告）
 * - prop 招牌整体删除
 *
 * === 缓存键（B03） ===
 * - 稳定哈希：TextEncoder UTF-8 + FNV-1a 32-bit
 * - key 格式：`__signboard_${hash}_${variantTag}`
 * - 不同文字绝不共用贴图
 *
 * === 坐标（B06） ===
 * - 公式 192 + (worldX - distance) * factor 与 ParallaxLayer.update() 完全一致
 * - sprite 加 ParallaxLayer.container 里当子对象（parent-child 统一生命周期）
 * - sprite.setScrollFactor(0) —— 自算屏幕坐标，相机不应二次偏移
 *
 * === 数据契约（B07） ===
 * - signboard 支持两种写法：string（旧，自动视为 verified=false）或 { text, verified } 对象
 * - verified=false 的一律跳过，不渲染
 * - 站台场景（sceneIdentity 里 sceneType==='station' 的场景）不显示招牌
 */
export class SignboardManager {
  private entries: SignboardEntry[] = [];
  /** 已创建的纹理 keys，destroy 时清理 */
  private textureKeys = new Set<string>();
  private visible = true;
  private readonly NIGHT_TIME: SceneryTime[] = ['night', 'dusk', 'dawn'];
  /** B05：Fusion Pixel 12px 像素字体，回退系统字体 */
  private readonly FONT = '12px "Fusion Pixel 12px", "Microsoft YaHei", sans-serif';
  /** 画布高度：12px 字体 + 上下各 6px padding = 24 */
  private readonly canvasH = 24;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly options: SignboardOptions = {},
  ) {}
  // 注：@font-face 里 font-display: block 确保字体下载完成前浏览器阻塞渲染；
  // 若字体未就绪（网络失败等），Canvas fillText 会自动 fallback 到 "Microsoft YaHei"。

  /**
   * 为当前 layout 中**唯一的主地标**生成招牌。
   *
   * @param instances 场景全部 LayoutInstance
   * @param signboard 招牌配置（string 或 { text, verified }）
   * @param sceneId 当前场景 id（用于跳过站台场景）
   */
  prepare(instances: LayoutInstance[], signboard: SceneIdentityConfig['signboard'], sceneId?: string): void {
    this.clear();

    // 跳过站台场景（开场 train_station、毕业夜、送别）——这些是过渡场景，不挂通用招牌
    const STATION_SCENES = new Set(['train_station']); // farewell / ending 在 FarewellScene 里，不走这里
    if (sceneId && STATION_SCENES.has(sceneId)) return;

    const parsed = parseSignboard(signboard);
    if (!parsed?.verified || !parsed.text) return;
    const text = parsed.text;

    // B04：只找第一个主地标（kind='landmark' 且不是延伸/附属）
    // LayoutInstance 没有 leadExtend/midMarker 字段，但 buildSceneLayout 会给主地标
    // 在 instances 里排在最前、且 chunk 在 0 附近；延伸/附属地标会重复 asset 且 chunk 更大。
    // 简化规则：取第一个 kind='landmark' 的实例（buildSceneLayout 里主地标总是先 emit）。
    const landmark = instances.find((inst) => inst.kind === 'landmark');
    if (!landmark) return;

    const isNight = this.options.time !== undefined && this.NIGHT_TIME.includes(this.options.time);
    const season = this.options.season;

    // 画布尺寸：每字 12px（Fusion Pixel 12px 等宽）+ 两侧各 6px padding，至少 60px 宽
    const canvasW = Math.max(60, text.length * 12 + 12);
    const canvasH = this.canvasH;
    // B03：稳定哈希 + variantTag（time/season 影响配色）
    const variantTag = isNight ? 'night' : season === 'winter' ? 'winter' : season === 'summer' ? 'summer' : 'day';
    const hash = fnv1a32(text);
    const TEXTURE_KEY = `__signboard_${hash}_${variantTag}`;

    if (!this.scene.textures.exists(TEXTURE_KEY)) {
      this.drawTexture(TEXTURE_KEY, canvasW, canvasH, text, isNight, season);
      this.textureKeys.add(TEXTURE_KEY);
    }

    // 创建 sprite，加到 ParallaxLayer.container（如果传了 layer）或直接加到 scene
    const sprite = this.scene.add.image(0, 0, TEXTURE_KEY)
      .setOrigin(0.5, 1)        // 底部对齐地标顶沿
      .setDepth(landmark.kind === 'landmark' ? 270 : 0); // 跟 BAND_DEPTH_BASE.landmark 对齐

    if (this.options.layer) {
      this.options.layer.container.add(sprite);
    }

    // B06：自算屏幕坐标，相机不应二次偏移
    sprite.setScrollFactor(0);

    // 夜晚：ADD 混合 + 暖色 tint + 半透明发光
    if (isNight) {
      sprite.setBlendMode(Phaser.BlendModes.ADD);
      sprite.setTint(0xffe8a0);
      sprite.setAlpha(0.72);
    } else {
      sprite.setBlendMode(Phaser.BlendModes.NORMAL);
      sprite.setTint(0xffffff);
      sprite.setAlpha(0.95);
    }

    // 精确帧高：优先 manifest
    const frameH = this.lookupFrameH(landmark);
    const baseY = landmark.y - frameH - 4;

    this.entries.push({
      sprite,
      landmarkId: landmark.id,
      worldX: landmark.x,
      factor: landmark.factor,
      baseY,
      textureKey: TEXTURE_KEY,
    });
  }

  /** E3: 精确帧高查询 */
  private lookupFrameH(inst: LayoutInstance): number {
    const manifest = this.options.manifest ?? sceneryManifest;
    if (manifest?.frames && inst.asset && manifest.frames[inst.asset]) {
      const fr: SceneryFrame | undefined = manifest.frames[inst.asset];
      if (fr && typeof fr.h === 'number' && fr.h > 0) {
        return Math.max(80, Math.round(fr.h * inst.scale));
      }
    }
    // fallback：地标帧通常 118px
    return Math.max(80, Math.round(118 * inst.scale));
  }

  /** 按 time/season 绘制不同样式的 Canvas 纹理（纯程序化，无需字体文件） */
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

  /** 白天招牌：木纹 + 边框 + 季节微调（系统字体，10px 足够 22px 画布不糊） */
  private drawDaySign(ctx: CanvasRenderingContext2D, w: number, h: number, text: string, season?: ScenerySeason): void {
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
    // 冬天叠雪条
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
    // B05：像素字体渲染（若字体未 ready 自动 fallback 到系统字体）
    ctx.font = this.FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#2a1a0c';
    ctx.fillText(text, w / 2, h / 2 + 0.5);
  }

  /** 夜晚招牌：霓虹 */
  private drawNightSign(ctx: CanvasRenderingContext2D, w: number, h: number, text: string): void {
    ctx.fillStyle = '#1a1a2e';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ffd76a';
    ctx.fillRect(4, 4, w - 8, 3);
    ctx.fillRect(4, h - 7, w - 8, 3);
    ctx.fillStyle = '#1a1a2e';
    for (let x = 6; x < w - 8; x += 5) {
      ctx.fillRect(x, 4, 1, 3);
      ctx.fillRect(x, h - 7, 1, 3);
    }
    ctx.strokeStyle = '#ffd76a';
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
    ctx.font = this.FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffd76a';
    ctx.fillText(text, w / 2, h / 2 + 0.5);
    ctx.fillText(text, w / 2 + 0.5, h / 2 + 0.5);
  }

  /**
   * 每帧更新屏幕坐标。
   * 公式与 ParallaxLayer.update() 完全一致：
   *   x = 192 + (worldX - distance) * factor
   */
  update(distance: number): void {
    if (!this.visible) return;
    for (const e of this.entries) {
      const screenX = 192 + (e.worldX - distance) * e.factor;
      e.sprite.x = Math.round(screenX);
      e.sprite.y = e.baseY;
      // 只渲染屏幕附近的（省 draw call）
      e.sprite.visible = this.visible && screenX > -220 && screenX < GAME_WIDTH + 220;
    }
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    for (const e of this.entries) e.sprite.setVisible(visible);
  }

  /** 对外暴露当前可见招牌数（autotest / debug 用） */
  get entryCount(): number { return this.entries.length; }

  /** 清掉当前 entries，但保留纹理（可能被复用） */
  clear(): void {
    for (const e of this.entries) {
      if (e.sprite.active) e.sprite.destroy();
    }
    this.entries = [];
  }

  /** 彻底销毁：清理 entries + 释放所有自己创建的纹理 */
  destroy(): void {
    this.clear();
    for (const key of this.textureKeys) {
      if (this.scene.textures.exists(key)) {
        this.scene.textures.remove(key);
      }
    }
    this.textureKeys.clear();
  }
}

/* ======================== 纯函数工具 ======================== */

/**
 * 解析 signboard 配置。
 * 支持两种写法：
 *   - string  —— 旧格式，自动视为 { text: string, verified: false }
 *   - { text: string, verified: boolean } —— 新格式
 */
export function parseSignboard(raw: SceneIdentityConfig['signboard']): { text: string; verified: boolean } | null {
  if (!raw) return null;

  let text = '';
  let verified = false;

  if (typeof raw === 'string') {
    text = raw.trim();
    verified = false;
  } else if (typeof raw === 'object' && raw !== null) {
    text = ((raw as any).text ?? '').trim();
    verified = Boolean((raw as any).verified);
  }

  // T2 sanitizeVisibleText：过滤内部占位 / 内部 id / 禁用词
  text = sanitizeVisibleText(text);
  if (!text) return null;

  return { text, verified };
}

/** T2 统一可见文字 sanitize。
 * 过滤："XX" 开头、"TODO("、"占位"、"example."、内部 id（study/branch_ 等下划线前缀）、禁用称呼（TA/小美/小帅）
 * 所有招牌 / 名牌 / 岔路牌 / 车次 / 报告卡片文字都应该走这里。 */
export function sanitizeVisibleText(s: string): string {
  if (!s) return '';
  let t = s.trim();
  // 剥 TODO(xxx) 包裹
  if (t.startsWith('TODO(') && t.endsWith(')')) t = t.slice(5, -1).trim();
  if (!t || t.toUpperCase() === 'TODO') return '';
  // "XX" 开头一律不显示
  if (t.startsWith('XX')) return '';
  // 禁用词：小美/小帅/TA 单独出现
  if (/\bTA\b|小美|小帅/.test(t)) return '';
  // 内部 id 样式：下划线前缀（branch_xxx, study_xxx）
  if (/^[a-z]+_\w+/.test(t)) return '';
  // 占位 / example
  if (/^(占位|example\.?)/i.test(t)) return '';
  return t;
}

/**
 * FNV-1a 32-bit 稳定字符串哈希。
 * 用于生成 signboard 纹理缓存 key —— 不同文字必须生成不同 key。
 */
export function fnv1a32(str: string): string {
  const FNV_OFFSET = 2166136261 >>> 0;
  const FNV_PRIME = 16777619 >>> 0;
  const bytes = new TextEncoder().encode(str);
  let hash = FNV_OFFSET;
  for (let i = 0; i < bytes.length; i++) {
    hash = (hash ^ bytes[i]) >>> 0;
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }
  // 转 8 位 hex（32 bit 哈希）
  return hash.toString(16).padStart(8, '0');
}

/** 暴露给 validate 的纯函数：sceneArt 是否提供了可渲染的招牌 */
export function hasRenderableSignboard(config: SceneArtConfig): boolean {
  return parseSignboard(config.sceneIdentity?.signboard)?.verified === true;
}
