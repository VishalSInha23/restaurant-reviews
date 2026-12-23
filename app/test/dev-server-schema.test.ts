import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { parseDevServerConfig } from '../src/config/dev-server-schema';

const valid = { port: 9000, apiTarget: 'http://localhost:9001' };

describe('parseDevServerConfig', () => {
  it('accepts a valid config', () => {
    expect(parseDevServerConfig(valid)).toEqual(valid);
  });

  it('names the port when it is out of range or not an integer', () => {
    expect(() => parseDevServerConfig({ ...valid, port: 0 })).toThrow(/port/);
    expect(() => parseDevServerConfig({ ...valid, port: 70000 })).toThrow(/port/);
    expect(() => parseDevServerConfig({ ...valid, port: 90.5 })).toThrow(/port/);
  });

  it('names apiTarget when it is not a URL', () => {
    expect(() => parseDevServerConfig({ ...valid, apiTarget: 'localhost' })).toThrow(/apiTarget/);
  });

  it('ships an example that passes the schema', async () => {
    const raw: unknown = JSON.parse(
      await readFile(new URL('../dev-server.example.json', import.meta.url), 'utf8'),
    );
    expect(() => parseDevServerConfig(raw)).not.toThrow();
  });
});
