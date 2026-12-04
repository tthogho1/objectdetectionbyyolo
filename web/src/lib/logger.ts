/**
 * Console logger (detailed design 3-3). frameId is the trace key.
 * Never log image data, Blobs, Object URLs or detection lists.
 */
type Level = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';

interface LogContext {
  frameId?: number;
  error?: unknown;
}

function format(level: Level, message: string, ctx?: LogContext): string {
  const frame = ctx?.frameId !== undefined ? ` frame=${ctx.frameId}` : '';
  return `[yolo-app] ${new Date().toISOString()} ${level}${frame} ${message}`;
}

function errorDetail(error: unknown): unknown[] {
  if (error === undefined) return [];
  if (error instanceof Error) return [`${error.name}: ${error.message}`, error.stack ?? ''];
  return [String(error)];
}

export const logger = {
  debug(message: string, ctx?: LogContext) {
    if (import.meta.env.DEV) console.debug(format('DEBUG', message, ctx), ...errorDetail(ctx?.error));
  },
  info(message: string, ctx?: LogContext) {
    console.info(format('INFO', message, ctx), ...errorDetail(ctx?.error));
  },
  warn(message: string, ctx?: LogContext) {
    console.warn(format('WARN', message, ctx), ...errorDetail(ctx?.error));
  },
  error(message: string, ctx?: LogContext) {
    console.error(format('ERROR', message, ctx), ...errorDetail(ctx?.error));
  },
};
