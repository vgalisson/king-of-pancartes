import type { SignResult } from '../types';

export function formatGap(ms: number): string {
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const totalSec = Math.round(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

export function signLabel(result: SignResult): string {
  const { name, type } = result.sign;
  return name ? `${name} (${type})` : type;
}
