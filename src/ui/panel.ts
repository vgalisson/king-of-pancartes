import type { ScoreRow, SignResult } from '../types';
import { formatGap, signLabel } from './format';

export class SidePanel {
  private root: HTMLElement;
  private selectCb: (signId: string) => void = () => {};
  private resolveCb: (signId: string, winnerId: string) => void = () => {};
  private dismissCb: (signId: string) => void = () => {};
  private toggleMapCb: (signId: string, show: boolean) => void = () => {};
  private toggleAllMapCb: (signIds: string[], show: boolean) => void = () => {};
  private replayCb: (signId: string) => void = () => {};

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

  // Toggle whether a not-passed sign is drawn on the map.
  onToggleMap(cb: (signId: string, show: boolean) => void): void {
    this.toggleMapCb = cb;
  }

  // Toggle every not-passed sign on/off the map at once.
  onToggleMapAll(cb: (signIds: string[], show: boolean) => void): void {
    this.toggleAllMapCb = cb;
  }

  // Start the on-map replay for a contested sign.
  onReplay(cb: (signId: string) => void): void {
    this.replayCb = cb;
  }

  render(
    ordered: SignResult[],
    leaderboard: ScoreRow[],
    nameById: Map<string, string>,
    colorById: Map<string, string>,
    shownOnMap: Set<string>,
  ): void {
    this.root.innerHTML = '';

    const tabs = document.createElement('div');
    tabs.className = 'kp-tabs';
    const timelineBtn = document.createElement('button');
    timelineBtn.textContent = 'Timeline';
    const boardBtn = document.createElement('button');
    boardBtn.textContent = 'Leaderboard';
    tabs.append(timelineBtn, boardBtn);

    // Contested signs (a rider entered) go in the timeline; the rest go in a
    // separate "not passed" section below it.
    const contested = ordered.filter((r) => r.status !== 'no-contest');
    const notPassed = ordered.filter((r) => r.status === 'no-contest');

    const timeline = document.createElement('div');
    timeline.append(this.renderTimeline(contested, nameById, colorById));
    if (notPassed.length > 0) {
      timeline.append(this.renderNotPassed(notPassed, shownOnMap));
    }

    const board = this.renderLeaderboard(leaderboard);
    board.style.display = 'none';

    timelineBtn.onclick = () => { timeline.style.display = ''; board.style.display = 'none'; };
    boardBtn.onclick = () => { timeline.style.display = 'none'; board.style.display = ''; };

    this.root.append(tabs, timeline, board);
  }

  private renderTimeline(
    contested: SignResult[],
    nameById: Map<string, string>,
    colorById: Map<string, string>,
  ): HTMLElement {
    const list = document.createElement('div');
    list.className = 'kp-timeline';

    for (const [i, res] of contested.entries()) {
      const row = document.createElement('div');
      row.className = 'kp-row';
      // A direction chevron on the rail below every third sign, so the
      // top-to-bottom flow stays visible on long timelines. Skip the last row,
      // which already has the terminal arrowhead beneath it.
      if (i % 3 === 2 && i !== contested.length - 1) row.classList.add('kp-row--arrow');
      // Tint the rail dot with the winner's color (gray while undecided),
      // matching the sign flags on the map.
      const dotColor = res.winnerId ? colorById.get(res.winnerId) ?? '#9e9e9e' : '#9e9e9e';
      row.style.setProperty('--kp-dot', dotColor);

      const head = document.createElement('div');
      head.className = 'kp-row-top';

      const title = document.createElement('div');
      title.className = 'kp-row-title';
      title.style.cursor = 'pointer';
      title.textContent = signLabel(res);
      // Clicking a contested row opens its replay (which zooms to the sign as
      // it starts). The ▶ Replay button stays as an explicit cue.
      title.onclick = () => this.replayCb(res.sign.id);

      const replayBtn = document.createElement('button');
      replayBtn.className = 'kp-replay-btn';
      replayBtn.textContent = '▶ Replay';
      replayBtn.onclick = () => this.replayCb(res.sign.id);

      head.append(title, replayBtn);
      row.append(head);

      const detail = document.createElement('div');
      detail.className = 'kp-row-detail';

      if (res.status === 'photo-finish') {
        detail.append(this.renderPhotoFinish(res, nameById));
      } else {
        const winner = res.winnerId ? nameById.get(res.winnerId) ?? res.winnerId : '—';
        const text = document.createElement('span');
        text.textContent = `🥇 ${winner} · ${res.points} pt${res.points === 1 ? '' : 's'}` +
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
        if (res.crossings.length >= 2) {
          detail.append(this.renderRunnerUps(res, nameById));
        }
      }

      row.append(detail);
      list.append(row);
    }
    return list;
  }

  // 2nd and 3rd place under the winner, each with its gap behind the first
  // crosser. Caller guarantees at least two crossings.
  private renderRunnerUps(res: SignResult, nameById: Map<string, string>): HTMLElement {
    const list = document.createElement('div');
    list.className = 'kp-standings';
    const first = res.crossings[0].time.getTime();
    for (let i = 1; i <= 2 && i < res.crossings.length; i++) {
      const c = res.crossings[i];
      const line = document.createElement('div');
      line.className = 'kp-standing';
      const name = nameById.get(c.riderId) ?? c.riderId;
      line.textContent = `${i === 1 ? '🥈' : '🥉'} ${name} · +${formatGap(c.time.getTime() - first)}`;
      list.append(line);
    }
    return list;
  }

  // Signs no rider entered: never crossed, or crossed only while leaving town.
  // Each can be toggled on/off the map.
  private renderNotPassed(notPassed: SignResult[], shownOnMap: Set<string>): HTMLElement {
    const section = document.createElement('div');
    section.className = 'kp-notpassed';

    const header = document.createElement('div');
    header.className = 'kp-section-header kp-row-top';
    const headerLabel = document.createElement('span');
    headerLabel.textContent = `Not passed (${notPassed.length})`;

    // Master toggle: "hide all" when every sign is already shown, else "show all".
    const shownCount = notPassed.filter((r) => shownOnMap.has(r.sign.id)).length;
    const allShown = shownCount === notPassed.length;
    const allToggle = document.createElement('button');
    allToggle.className = 'kp-maptoggle';
    allToggle.type = 'button';
    allToggle.textContent = allShown ? 'hide all' : 'show all';
    allToggle.onclick = () => this.toggleAllMapCb(notPassed.map((r) => r.sign.id), !allShown);

    header.append(headerLabel, allToggle);
    section.append(header);

    const sorted = [...notPassed].sort((a, b) => signLabel(a).localeCompare(signLabel(b)));
    for (const res of sorted) {
      const row = document.createElement('div');
      row.className = 'kp-row';

      const top = document.createElement('div');
      top.className = 'kp-row-top';

      const title = document.createElement('span');
      title.className = 'kp-row-title';
      title.style.cursor = 'pointer';
      title.textContent = signLabel(res);
      title.onclick = () => this.selectCb(res.sign.id);

      const shown = shownOnMap.has(res.sign.id);
      const toggle = document.createElement('button');
      toggle.className = 'kp-maptoggle';
      toggle.type = 'button';
      toggle.textContent = shown ? 'hide' : 'show';
      toggle.onclick = () => this.toggleMapCb(res.sign.id, !shown);

      top.append(title, toggle);

      const detail = document.createElement('div');
      detail.className = 'kp-row-detail';
      detail.textContent = res.crossed ? 'Passed only while leaving.' : 'No rider passed this sign.';

      row.append(top, detail);
      section.append(row);
    }
    return section;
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
    // Cup for 1st, medals for 2nd and 3rd; nothing for the rest.
    const medals = ['🏆', '🥈', '🥉'];
    leaderboard.forEach((row, i) => {
      const tr = document.createElement('tr');
      const name = document.createElement('td');
      const medal = medals[i];
      name.textContent = medal ? `${medal} ${row.riderName}` : row.riderName;
      const pts = document.createElement('td');
      pts.textContent = String(row.totalPoints);
      tr.append(name, pts);
      table.append(tr);
    });
    return table;
  }
}
