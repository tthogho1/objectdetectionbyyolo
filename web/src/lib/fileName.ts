import { pad } from './time';

/** Local time as `YYYYMMDD-HHmmss` (with `-SSS` when withMs). */
export function formatTimestamp(d: Date, withMs: boolean): string {
  const date = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const time = `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  return withMs ? `${date}-${time}-${pad(d.getMilliseconds(), 3)}` : `${date}-${time}`;
}

/** `{label}_{YYYYMMDD-HHmmss-SSS}_{conf%}.jpg`, e.g. `cell-phone_20261204-153012-123_87.jpg`. */
export function buildFileName(label: string, d: Date, confidence: number): string {
  const safeLabel = label.trim().replace(/\s+/g, '-');
  return `${safeLabel}_${formatTimestamp(d, true)}_${Math.round(confidence * 100)}.jpg`;
}

/** `crops_{YYYYMMDD-HHmmss}.zip` */
export function buildZipName(d: Date): string {
  return `crops_${formatTimestamp(d, false)}.zip`;
}

function splitExt(name: string): [string, string] {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
}

/** Make names unique by appending `_2`, `_3`, … before the extension. */
export function dedupeFileNames(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map(name => {
    let candidate = name;
    const [base, ext] = splitExt(name);
    for (let n = 2; used.has(candidate); n++) candidate = `${base}_${n}${ext}`;
    used.add(candidate);
    return candidate;
  });
}
