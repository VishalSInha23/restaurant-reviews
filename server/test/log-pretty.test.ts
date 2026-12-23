import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM file without types
import build from '../log-pretty.mjs';

async function pretty(entry: Record<string, unknown>): Promise<string> {
  let out = '';
  const destination = new Writable({
    write(chunk: Buffer, _encoding, done) {
      out += chunk.toString();
      done();
    },
  });
  const stream = build({ colorize: false, destination });
  const time = Date.UTC(2026, 0, 1, 9, 58, 28, 690);
  stream.write(`${JSON.stringify({ level: 30, time, pid: 1808, ...entry })}\n`);
  await new Promise((resolve) => setTimeout(resolve, 50));
  return out.trim();
}

describe('log-pretty', () => {
  it('prefixes request lines with pid, requestId and elapsedMs', async () => {
    const line = await pretty({
      level: 20,
      requestId: '651D6344',
      elapsedMs: 11.2,
      msg: 'db query',
      sql: 'select 1',
      durationMs: 4.417,
    });
    expect(line).toMatch(
      /\] DEBUG \(1808\) 651D6344 11\.2 ms: db query, sql: select 1, durationMs: 4\.417$/,
    );
  });

  it('prints only the pid outside a request', async () => {
    const line = await pretty({ msg: 'started', port: 9001 });
    expect(line).toMatch(/\] INFO \(1808\): started, port: 9001$/);
  });
});
