import { buildCountdown, COUNTDOWN_ROUTES, COUNTDOWN_STAGES, gradeOf } from '../core/countdown';
import type { CountdownItem, CountdownRoute, CountdownStage } from '../core/countdown';
import { generateICS } from '../core/ics';
import type { KeyNodeDef } from '../core/report';
import { enrollYearOf } from '../core/reminders';
import { keyNodes } from '../game/loadStory';

export interface CountdownHandle {
  el: HTMLElement;
  setStage: (stage: CountdownStage) => void;
}

/** 选年级 / 方向，列出接下来 12 个月的报名节点；报告和标题页共用。 */
export function createCountdown(initial: CountdownStage): CountdownHandle {
  let stage: CountdownStage = initial;
  let route: CountdownRoute = 'all';
  let currentItems: CountdownItem[] = [];

  const wrap = document.createElement('div');
  wrap.className = 'report-countdown';

  const intro = document.createElement('div');
  intro.className = 'report-muted';
  intro.textContent = '选一选你现在在哪一年、想走哪条路，看看接下来 12 个月要赶的节点（只列已核实的）。';
  wrap.appendChild(intro);

  // N20：已核实的少于全部时，显示已核实的部分并附一句说明
  const verifiedCount = keyNodes.filter((n) => n.verified).length;
  if (verifiedCount < keyNodes.length) {
    const note = document.createElement('div');
    note.className = 'report-muted';
    note.textContent = `关键节点共 ${keyNodes.length} 条，已核实 ${verifiedCount} 条；先列出已核实的部分，其余核实后陆续补上。`;
    wrap.appendChild(note);
  }

  const stageRow = document.createElement('div');
  stageRow.className = 'report-countdown-chips';
  const routeRow = document.createElement('div');
  routeRow.className = 'report-countdown-chips';

  const list = document.createElement('div');
  list.className = 'report-countdown-list';

  const icsBtn = document.createElement('button');
  icsBtn.type = 'button';
  icsBtn.className = 'report-btn report-btn-secondary countdown-ics hidden';
  icsBtn.textContent = '把这些加进我的日历（.ics）';
  icsBtn.addEventListener('click', () => {
    if (currentItems.length === 0) return;
    const today = new Date();
    const byId = new Map(keyNodes.map((node) => [node.id, node]));
    const nodes = currentItems
      .map((item) => byId.get(item.id))
      .filter((node): node is KeyNodeDef => Boolean(node));
    const ics = generateICS({ enrollYear: enrollYearOf(gradeOf(stage), today), nodes }, today);
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '大学报名提醒.ics';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  const renderList = (): void => {
    list.replaceChildren();
    const items = buildCountdown({ stage, route, nodes: keyNodes });
    currentItems = items;
    if (items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'report-muted';
      empty.textContent = '接下来 12 个月暂时没有已核实的节点，先把眼前的事做好。';
      list.appendChild(empty);
      icsBtn.classList.add('hidden');
      return;
    }
    for (const it of items) {
      const row = document.createElement('div');
      row.className = 'report-countdown-item';

      const when = document.createElement('div');
      when.className = 'report-countdown-when';
      when.textContent = it.monthLabel;

      const title = document.createElement('div');
      title.className = 'report-countdown-title';
      title.textContent = it.title;

      const action = document.createElement('div');
      action.className = 'report-countdown-action';
      action.textContent = `现在就能做的一件事：${it.action}`;

      row.append(when, title, action);

      if (it.officialUrl) {
        const a = document.createElement('a');
        a.className = 'report-countdown-official';
        a.href = it.officialUrl;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = `官方入口：${it.officialName || it.officialUrl}`;
        row.appendChild(a);
      } else if (it.officialName) {
        const span = document.createElement('div');
        span.className = 'report-countdown-official';
        span.textContent = `官方入口：${it.officialName}`;
        row.appendChild(span);
      }

      list.appendChild(row);
    }
    icsBtn.classList.remove('hidden');
  };

  for (const st of COUNTDOWN_STAGES) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'report-countdown-chip';
    if (st.id === stage) chip.classList.add('active');
    chip.textContent = st.label;
    chip.addEventListener('click', () => {
      stage = st.id;
      stageRow.querySelectorAll('.report-countdown-chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      renderList();
    });
    stageRow.appendChild(chip);
  }

  for (const rt of COUNTDOWN_ROUTES) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'report-countdown-chip';
    if (rt.id === route) chip.classList.add('active');
    chip.textContent = rt.label;
    chip.addEventListener('click', () => {
      route = rt.id;
      routeRow.querySelectorAll('.report-countdown-chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      renderList();
    });
    routeRow.appendChild(chip);
  }

  wrap.append(stageRow, routeRow, list, icsBtn);
  renderList();

  return {
    el: wrap,
    setStage: (next: CountdownStage) => {
      stage = next;
      stageRow.querySelectorAll<HTMLButtonElement>('.report-countdown-chip').forEach((chip, index) => {
        chip.classList.toggle('active', COUNTDOWN_STAGES[index]?.id === stage);
      });
      renderList();
    },
  };
}
