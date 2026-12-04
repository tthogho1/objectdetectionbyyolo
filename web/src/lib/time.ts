/** Zero-pad a number to `len` digits. */
export const pad = (n: number, len = 2) => String(n).padStart(len, '0');

/** Local time of an epoch-ms timestamp as `HH:mm:ss`. */
export function formatClock(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
