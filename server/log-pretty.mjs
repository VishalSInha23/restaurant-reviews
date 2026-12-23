// Dev-only pino transport (plain ESM so the worker loads it without a build): pino-pretty
// with every entry on one line:
//   [time] LEVEL (pid) requestId elapsedMs ms: message, key: value, ...
// (`(pid)` only outside a request; strings print as-is, other values as compact JSON).
// Used when NODE_ENV=development.
import pinoPretty from 'pino-pretty';

// Shown in the prefix, so not repeated in the key list.
const SKIPPED_KEYS = new Set([
  'level',
  'time',
  'pid',
  'hostname',
  'msg',
  'err',
  'requestId',
  'elapsedMs',
]);

// pino-pretty hands `level` its already filtered entry, so the prefix is built here from the
// full entry (messageFormat runs first, synchronously, for the same entry).
let prefix = '';

function buildPrefix(log) {
  let text = ` (${log.pid})`;
  if (log.requestId !== undefined) {
    text += ` ${log.requestId}`;
    if (log.elapsedMs !== undefined) {
      text += ` ${log.elapsedMs} ms`;
    }
  }
  return text;
}

function messageFormat(log, messageKey) {
  prefix = buildPrefix(log);
  const parts = [String(log[messageKey] ?? '')];
  for (const [key, value] of Object.entries(log)) {
    if (key === messageKey || SKIPPED_KEYS.has(key)) {
      continue;
    }
    parts.push(`${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`);
  }
  let line = parts.join(', ');
  const err = log.err;
  if (err !== undefined && err !== null) {
    line += `\n${typeof err === 'object' && err.stack ? err.stack : JSON.stringify(err)}`;
  }
  return line;
}

export default function build(options = {}) {
  return pinoPretty({
    ...options,
    hideObject: true,
    ignore: 'pid,hostname',
    messageFormat,
    customPrettifiers: {
      level: (_level, _key, _log, { labelColorized }) => `${labelColorized}${prefix}`,
    },
  });
}
