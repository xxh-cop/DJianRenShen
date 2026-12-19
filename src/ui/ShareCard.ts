/**
 * 分享卡：用 html2canvas 把 DOM 卡片渲染成图片，
 * 界面层用 <img src=dataURL> 展示，手机和微信里都能长按保存。
 */
import type { ShareReport } from '../core/report';
import { majorDefs } from '../game/loadStory';

const ATTR_KEYS = [
  { key: 'study', label: '学业' },
  { key: 'skill', label: '能力' },
  { key: 'exp', label: '经历' },
  { key: 'social', label: '人脉' },
  { key: 'mood', label: '心态' },
] as const;

const WIDTH = 340;
const HEIGHT = 430;

export class ShareCard {
  /** 生成 PNG dataURL；卡片临时挂到 body 外层，不参与 #ui 的缩放 */
  async render(share: ShareReport): Promise<string> {
    const card = this.build(share);
    card.style.position = 'fixed';
    card.style.left = '-9999px';
    card.style.top = '0';
    document.body.appendChild(card);
    try {
      // T17：html2canvas 按需动态加载，不进入首屏主包
      const { default: html2canvas } = await import('html2canvas');
      const canvas = await html2canvas(card, {
        backgroundColor: '#0f1320',
        scale: 2,
        logging: false,
        useCORS: true,
      });
      return canvas.toDataURL('image/png');
    } finally {
      card.remove();
    }
  }

  private build(share: ShareReport): HTMLDivElement {
    const card = document.createElement('div');
    card.style.cssText = [
      `width:${WIDTH}px`,
      `height:${HEIGHT}px`,
      'box-sizing:border-box',
      'padding:18px 20px',
      'background:#0f1320',
      'border:2px solid #e8e8f0',
      'box-shadow:inset 0 0 0 2px #1b1b24',
      'color:#ffffff',
      'font-family:"Microsoft YaHei","PingFang SC",sans-serif',
      'user-select:none',
    ].join(';');

    const kicker = document.createElement('div');
    kicker.textContent = 'D 键人生 · 毕业报告';
    kicker.style.cssText =
      'font-size:10px;letter-spacing:4px;color:#8a93a8;text-align:center;';

    const title = document.createElement('div');
    title.textContent = share.title;
    title.style.cssText =
      'margin-top:6px;font-size:26px;color:#ffd76a;text-align:center;letter-spacing:2px;';

    const ending = document.createElement('div');
    ending.textContent = `${share.endingName} · ${share.majorName}`;
    ending.style.cssText =
      'margin-top:4px;font-size:12px;color:#cfd6e6;text-align:center;';

    const radar = document.createElement('canvas');
    radar.width = 600;
    radar.height = 360;
    radar.style.cssText = 'display:block;width:300px;height:180px;margin:8px auto 0;';
    this.drawRadar(radar, share);

    const quote = document.createElement('div');
    quote.textContent = `「${share.quote}」`;
    quote.style.cssText =
      'margin:6px 8px 0;font-size:12px;line-height:1.6;color:#ffe9a8;text-align:center;';

    const foot = document.createElement('div');
    foot.style.cssText =
      'margin-top:12px;padding-top:8px;border-top:1px solid #2a3245;' +
      'display:flex;align-items:center;justify-content:space-between;font-size:9px;color:#8a93a8;';
    const seed = document.createElement('span');
    seed.textContent = `人生编号 NO.${share.seed.toString(36).toUpperCase()}`;
    const mark = document.createElement('span');
    mark.textContent = '按住 D，走完大学四年';
    foot.append(seed, mark);

    card.append(kicker, title, ending, radar, quote, foot);
    return card;
  }

  /** 五维雷达图：网格 + 数据多边形 + 轴标签 */
  private drawRadar(canvas: HTMLCanvasElement, share: ShareReport): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(2, 2);

    const cx = 150;
    const cy = 86;
    const radius = 52;
    const step = (Math.PI * 2) / ATTR_KEYS.length;
    const angle = (index: number) => -Math.PI / 2 + index * step;
    const point = (index: number, value: number) => ({
      x: cx + Math.cos(angle(index)) * radius * value,
      y: cy + Math.sin(angle(index)) * radius * value,
    });

    // 背景网格
    ctx.strokeStyle = '#2a3245';
    ctx.lineWidth = 1;
    for (const ratio of [0.25, 0.5, 0.75, 1]) {
      ctx.beginPath();
      for (let i = 0; i < ATTR_KEYS.length; i++) {
        const p = point(i, ratio);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
      ctx.stroke();
    }
    for (let i = 0; i < ATTR_KEYS.length; i++) {
      const p = point(i, 1);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }

    // 数据多边形
    ctx.beginPath();
    ATTR_KEYS.forEach((item, index) => {
      const value = Math.max(0.05, Math.min(1, (share.attrs[item.key] ?? 0) / 100));
      const p = point(index, value);
      if (index === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 215, 106, 0.28)';
    ctx.fill();
    ctx.strokeStyle = '#ffd76a';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 轴标签与数值
    ctx.font = '10px "Microsoft YaHei", "PingFang SC", sans-serif';
    ATTR_KEYS.forEach((item, index) => {
      const p = point(index, 1.24);
      ctx.fillStyle = '#cfd6e6';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(item.label, p.x, p.y - 6);
      ctx.fillStyle = '#ffd76a';
      ctx.fillText(String(share.attrs[item.key] ?? 0), p.x, p.y + 7);
    });

    // 专业名放雷达图底部
    const major = majorDefs.find((item) => item.name === share.majorName);
    ctx.fillStyle = '#8a93a8';
    ctx.textAlign = 'center';
    ctx.fillText(major ? major.desc : '', cx, cy + radius + 30);
  }
}
