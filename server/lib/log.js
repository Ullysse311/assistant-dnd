// Journal minimal (stdout/stderr, une ligne par événement)
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };
export function createLogger(level = 'info') {
  const min = LEVELS[level] ?? 20;
  const out = (lvl, args) => {
    if (LEVELS[lvl] < min) return;
    const line = `${new Date().toISOString()} ${lvl.toUpperCase()} ${args.map((a) => (typeof a === 'string' ? a : a instanceof Error ? a.stack : JSON.stringify(a))).join(' ')}`;
    (LEVELS[lvl] >= 30 ? process.stderr : process.stdout).write(line + '\n');
  };
  return { debug: (...a) => out('debug', a), info: (...a) => out('info', a), warn: (...a) => out('warn', a), error: (...a) => out('error', a) };
}
