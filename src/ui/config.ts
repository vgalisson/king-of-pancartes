import type { Track } from '../types';
import { parseGpx } from '../parser';
import { riderColor } from './colors';

type DraftEntry = { track: Track; fileName: string };

export class ConfigModal {
  private host: HTMLElement;
  private backdrop: HTMLElement;
  private dialog!: HTMLElement;
  private listEl!: HTMLElement;
  private logEl!: HTMLElement;
  private processBtn!: HTMLButtonElement;
  private fileInput!: HTMLInputElement;

  private draft: DraftEntry[] = [];
  private dirty = false;
  private shown = false;
  private processCb: (tracks: Track[], ridesChanged: boolean) => Promise<void> =
    async () => {};
  private renameCb: (riderId: string, newName: string) => void = () => {};

  constructor(host: HTMLElement) {
    this.host = host;
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'kp-modal-backdrop';
    this.backdrop.style.display = 'none';
    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) this.close();
    });
    this.buildDialog();
    this.host.append(this.backdrop);
  }

  isOpen(): boolean {
    return this.shown;
  }

  onProcess(cb: (tracks: Track[], ridesChanged: boolean) => Promise<void>): void {
    this.processCb = cb;
  }

  // Fires when an existing rider is renamed in the modal, so the change can be
  // applied live (panel + top bar) without waiting for Process. New, not-yet-
  // processed files have no live counterpart and are simply ignored by the host.
  onRename(cb: (riderId: string, newName: string) => void): void {
    this.renameCb = cb;
  }

  setStatus(text: string): void {
    this.logEl.textContent = text;
    this.logEl.classList.remove('kp-config-error');
  }

  open(currentTracks: Track[]): void {
    this.draft = currentTracks.map((t) => ({
      track: { ...t },
      fileName: t.riderName,
    }));
    this.dirty = false;
    this.logEl.textContent = '';
    this.logEl.classList.remove('kp-config-error');
    this.renderList();
    this.backdrop.style.display = 'flex';
    this.shown = true;
  }

  close(): void {
    this.backdrop.style.display = 'none';
    this.shown = false;
    this.draft = [];
  }

  private buildDialog(): void {
    this.dialog = document.createElement('div');
    this.dialog.className = 'kp-modal';

    const title = document.createElement('h2');
    title.textContent = 'Configure ride';

    this.listEl = document.createElement('div');
    this.listEl.className = 'kp-config-list';

    const addBtn = document.createElement('button');
    addBtn.className = 'kp-config-add';
    addBtn.type = 'button';
    addBtn.textContent = '+ Add GPX';
    addBtn.onclick = () => this.fileInput.click();

    this.fileInput = document.createElement('input');
    this.fileInput.type = 'file';
    this.fileInput.accept = '.gpx';
    this.fileInput.multiple = true;
    this.fileInput.style.display = 'none';
    this.fileInput.addEventListener('change', () => this.addFiles());

    this.processBtn = document.createElement('button');
    this.processBtn.className = 'kp-config-process';
    this.processBtn.type = 'button';
    this.processBtn.textContent = 'Process';
    this.processBtn.onclick = () => this.process();

    this.logEl = document.createElement('div');
    this.logEl.className = 'kp-config-log';

    this.dialog.append(title, this.listEl, addBtn, this.fileInput, this.processBtn, this.logEl);
    this.backdrop.append(this.dialog);
  }

  private renderList(): void {
    this.listEl.innerHTML = '';
    this.draft.forEach((entry, i) => {
      const row = document.createElement('div');
      row.className = 'kp-config-row';

      const swatch = document.createElement('span');
      swatch.className = 'kp-swatch';
      swatch.style.background = riderColor(i);

      const name = document.createElement('input');
      name.className = 'kp-config-name';
      name.value = entry.track.riderName;
      name.setAttribute('aria-label', `Rider ${i + 1} name`);
      name.addEventListener('input', () => { entry.track.riderName = name.value; });
      // Commit on blur: apply the rename live so it sticks even without Process.
      name.addEventListener('change', () => {
        const next = name.value.trim();
        if (!next) {
          name.value = entry.track.riderName;
          return;
        }
        entry.track.riderName = next;
        this.renameCb(entry.track.riderId, next);
      });

      const file = document.createElement('span');
      file.className = 'kp-config-file';
      file.textContent = entry.fileName;

      const remove = document.createElement('button');
      remove.className = 'kp-config-remove';
      remove.type = 'button';
      remove.textContent = '✕';
      remove.setAttribute('aria-label', `Remove ${entry.fileName}`);
      remove.onclick = () => {
        this.draft.splice(i, 1);
        this.dirty = true;
        this.renderList();
      };

      row.append(swatch, name, file, remove);
      this.listEl.append(row);
    });
    this.processBtn.disabled = this.draft.length === 0;
  }

  private async addFiles(): Promise<void> {
    const files = Array.from(this.fileInput.files ?? []);
    this.fileInput.value = ''; // allow re-picking the same file later
    if (files.length === 0) return;

    const errors: string[] = [];
    for (const file of files) {
      try {
        const track = parseGpx(await file.text(), file.name);
        this.draft.push({ track, fileName: file.name });
        this.dirty = true;
      } catch (e) {
        errors.push(`${file.name}: ${(e as Error).message}`);
      }
    }
    this.renderList();
    if (errors.length) {
      this.logEl.textContent = errors.join(' | ');
      this.logEl.classList.add('kp-config-error');
    }
  }

  private async process(): Promise<void> {
    if (this.draft.length === 0) return;
    const tracks = this.draft.map((e) => e.track);
    const ridesChanged = this.dirty;

    this.processBtn.disabled = true;
    this.processBtn.textContent = 'Processing…';
    try {
      await this.processCb(tracks, ridesChanged);
      this.close();
    } catch (e) {
      this.logEl.textContent = (e as Error).message ?? String(e);
      this.logEl.classList.add('kp-config-error');
    } finally {
      this.processBtn.disabled = this.draft.length === 0;
      this.processBtn.textContent = 'Process';
    }
  }
}
