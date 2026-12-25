/**
 * 分享卡：用 html2canvas 把 DOM 卡片渲染成图片，
 * 界面层用 <img src=dataURL> 展示，手机和微信里都能长按保存。
 */
import type { ShareReport } from '../core/report';
import { ROAD_VIEWS } from '../core/views';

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
      'display:flex',
      'flex-direction:column',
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

    // 毕业车票：米色一块，用到站的实线 / 走过去的虚线替换原来的五维雷达图
    const ticket = document.createElement('div');
    ticket.style.cssText = [
      'margin-top:8px',
      'height:148px',
      'box-sizing:border-box',
      'padding:10px 12px',
      'background:#f3e9cf',
      'color:#2a2116',
      'display:flex',
      'flex-direction:column',
      'justify-content:space-between',
      'overflow:hidden',
    ].join(';');

    const ticketHead = document.createElement('div');
    ticketHead.textContent = `江州大学 / 2022.09 → 2026.06 / ${share.endingName}`;
    ticketHead.style.cssText =
      'font-size:11px;font-weight:bold;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';

    const barcode = document.createElement('div');
    barcode.style.cssText =
      'display:flex;align-items:stretch;gap:2px;width:100%;height:72px;overflow:hidden;';
    for (const stub of share.stubs) {
      const bar = document.createElement('div');
      if (stub.status === 'caught') {
        bar.style.cssText = [
          'flex:1 1 0',
          'min-width:0',
          'height:72px',
          'box-sizing:border-box',
          'display:flex',
          'gap:1px',
          'background:#f3e9cf',
        ].join(';');
        for (const weight of ['2', '5', '1']) {
          const ink = document.createElement('div');
          ink.style.cssText = `flex:${weight};background:#2a2116;`;
          bar.appendChild(ink);
        }
      } else {
        bar.style.cssText = [
          'flex:1 1 0',
          'min-width:0',
          'height:72px',
          'box-sizing:border-box',
          'border:1px dashed #b06a4a',
          'background:transparent',
        ].join(';');
      }
      barcode.appendChild(bar);
    }

    const caughtCount = share.stubs.filter((stub) => stub.status === 'caught').length;
    const missedStubs = share.stubs.filter((stub) => stub.status !== 'caught');
    const stats = document.createElement('div');
    stats.style.cssText =
      'display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:9px;line-height:1.4;';
    const statsText = document.createElement('span');
    statsText.textContent = `停下来 ${caughtCount} 次 · 走过去 ${missedStubs.length} 次`;
    statsText.style.cssText = 'min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
    const stamps = document.createElement('div');
    stamps.style.cssText = 'display:flex;align-items:center;gap:4px;flex:0 0 auto;';
    for (const view of ROAD_VIEWS) {
      const seen = share.views.includes(view.kind);
      const stamp = document.createElement('div');
      stamp.textContent = view.short;
      stamp.style.cssText = [
        'width:30px',
        'height:30px',
        'box-sizing:border-box',
        'border-radius:50%',
        'display:flex',
        'align-items:center',
        'justify-content:center',
        'font-size:10px',
        'line-height:1',
        'white-space:nowrap',
        'transform:rotate(8deg)',
        seen ? `background:${view.color}` : 'background:transparent',
        `color:${seen ? '#fff6e0' : '#a08560'}`,
        seen ? 'border:0' : 'border:1px dashed #b06a4a',
      ].join(';');
      stamps.appendChild(stamp);
    }
    stats.append(statsText, stamps);

    ticket.append(ticketHead, barcode, stats);

    const realBlock = document.createElement('div');
    realBlock.style.cssText = [
      'margin-top:8px',
      'padding:7px 10px',
      'box-sizing:border-box',
      'border:1px solid #2a3245',
      'background:#141a2a',
    ].join(';');
    const realTitle = document.createElement('div');
    realTitle.textContent = missedStubs.length > 0
      ? '走过去的，现实里在这几个月'
      : '这一局都赶上了，现实里也记一下';
    realTitle.style.cssText = 'font-size:10px;color:#ffd76a;margin-bottom:4px;';
    realBlock.appendChild(realTitle);
    const realStubs = missedStubs.length > 0 ? missedStubs : share.stubs;
    for (const stub of realStubs.slice(0, 3)) {
      const row = document.createElement('div');
      row.style.cssText =
        'display:flex;justify-content:space-between;gap:8px;font-size:9px;line-height:1.5;color:#cfd6e6;';
      const name = document.createElement('span');
      name.textContent = stub.opportunity.name;
      name.style.cssText = 'min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
      const month = document.createElement('span');
      month.textContent = stub.opportunity.month
        ? `每年 ${stub.opportunity.month}`
        : '看学院通知';
      month.style.cssText = 'flex:0 0 auto;color:#9fb0cc;white-space:nowrap;';
      row.append(name, month);
      realBlock.appendChild(row);
    }

    const quote = document.createElement('div');
    quote.textContent = `「${share.quote}」`;
    quote.style.cssText =
      'margin:6px 8px 0;font-size:12px;line-height:1.6;color:#ffe9a8;text-align:center;';

    const foot = document.createElement('div');
    foot.style.cssText =
      'margin-top:auto;padding-top:8px;border-top:1px solid #2a3245;' +
      'display:flex;align-items:center;justify-content:space-between;font-size:9px;color:#8a93a8;';
    const seed = document.createElement('span');
    seed.textContent = `人生编号 NO.${share.seed.toString(36).toUpperCase()}`;
    const mark = document.createElement('span');
    mark.textContent = '游戏里错过一次，现实里别再错过';
    foot.append(seed, mark);

    card.append(kicker, title, ending, ticket, realBlock, quote, foot);
    return card;
  }
}
