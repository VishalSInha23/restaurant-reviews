import { z } from 'zod';

// Dev-only settings for `vite dev`, read from `app/dev-server.json` (a local copy of
// `dev-server.example.json`). `vite build` never reads them.
export const devServerSchema = z.object({
  port: z.number().int().min(1).max(65535),
  apiTarget: z.url(),
});

export type DevServerConfig = z.infer<typeof devServerSchema>;

// Parses raw dev-server.json data. On failure the thrown message lists every offending field.
export function parseDevServerConfig(value: unknown): DevServerConfig {
  const result = devServerSchema.safeParse(value);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid dev-server.json: ${details}`);
  }
  return result.data;
}
