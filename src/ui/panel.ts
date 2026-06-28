import type { ScoreRow, SignResult } from '../types';
import { formatGap, signLabel } from './format';

export class SidePanel {
  private root: HTMLElement;
  private selectCb: (signId: string) => void = () => {};
  private resolveCb: (signId: string, winnerId: string) => void = () => {};
  private dismissCb: (signId: string) => void = () => {};

  constructor(container: HTMLElement) {
    this.root = container;
  }

  onSelectSign(cb: (signId: string) => void): void {
    this.selectCb = cb;
  }

  onResolve(cb: (signId: string, winnerId: string) => void): void {
    this.resolveCb = cb;
  }

  onDismiss(cb: (signId: string) => void): void {
    this.dismissCb = cb;
  }

  render(ordered: SignResult[], leaderboard: ScoreRow[], nameById: Map<string, string>): void {
    this.root.innerHTML = '';

    const tabs = document.createElement('div');
    tabs.className = 'kp-tabs';
    const timelineBtn = document.createElement('button');
    timelineBtn.textContent = 'Timeline';
    const boardBtn = document.createElement('button');
    boardBtn.textContent = 'Leaderboard';
    tabs.append(timelineBtn, boardBtn);

    const timeline = this.renderTimeline(ordered, nameById);
    const board = this.renderLeaderboard(leaderboard);
    board.style.display = 'none';

    timelineBtn.onclick = () => { timeline.style.display = ''; board.style.display = 'none'; };
    boardBtn.onclick = () => { timeline.style.display = 'none'; board.style.display = ''; };

    this.root.append(tabs, timeline, board);
  }

  private renderTimeline(ordered: SignResult[], nameById: Map<string, string>): HTMLElement {
    const list = document.createElement('div');
    list.className = 'kp-timeline';

    for (const res of ordered) {
      const row = document.createElement('div');
      row.className = 'kp-row';
      row.style.cursor = 'pointer';

      const title = document.createElement('div');
      title.className = 'kp-row-title';
      title.textContent = signLabel(res);
      title.onclick = () => this.selectCb(res.sign.id);
      row.append(title);

      const detail = document.createElement('div');
      detail.className = 'kp-row-detail';

      if (res.status === 'no-contest') {
        detail.textContent = 'No rider passed this sign.';
      } else if (res.status === 'photo-finish') {
        detail.append(this.renderPhotoFinish(res, nameById));
      } else {
        const winner = res.winnerId ? nameById.get(res.winnerId) ?? res.winnerId : '—';
        const gap = res.crossings.length >= 2
          ? ` · +${formatGap(res.crossings[1].time.getTime() - res.crossings[0].time.getTime())}`
          : '';
        const text = document.createElement('span');
        text.textContent = `🏆 ${winner} · ${res.points} pt${res.points === 1 ? '' : 's'}${gap}` +
          (res.resolvedManually ? ' · (manual)' : '');
        detail.append(text);
        if (res.lowConfidence) {
          const warn = document.createElement('span');
          warn.className = 'kp-lowconf';
          warn.textContent = ' ⚠️ entry uncertain';
          const dismiss = document.createElement('button');
          dismiss.className = 'kp-dismiss';
          dismiss.textContent = 'Not an entry';
          dismiss.onclick = () => this.dismissCb(res.sign.id);
          detail.append(warn, dismiss);
        }
      }

      row.append(detail);
      list.append(row);
    }
    return list;
  }

  private renderPhotoFinish(res: SignResult, nameById: Map<string, string>): HTMLElement {
    const wrap = document.createElement('div');
    const label = document.createElement('span');
    label.textContent = '📸 Photo finish — pick winner: ';
    const select = document.createElement('select');
    for (const c of res.crossings) {
      const opt = document.createElement('option');
      opt.value = c.riderId;
      opt.textContent = nameById.get(c.riderId) ?? c.riderId;
      select.append(opt);
    }
    const btn = document.createElement('button');
    btn.textContent = 'Resolve';
    btn.onclick = () => this.resolveCb(res.sign.id, select.value);
    wrap.append(label, select, btn);
    return wrap;
  }

  private renderLeaderboard(leaderboard: ScoreRow[]): HTMLElement {
    const table = document.createElement('table');
    table.className = 'kp-board';
    for (const row of leaderboard) {
      const tr = document.createElement('tr');
      const name = document.createElement('td');
      name.textContent = row.riderName;
      const pts = document.createElement('td');
      pts.textContent = String(row.totalPoints);
      tr.append(name, pts);
      table.append(tr);
    }
    return table;
  }
}
