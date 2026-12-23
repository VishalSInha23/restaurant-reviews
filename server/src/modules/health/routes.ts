import { z } from 'zod';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { createHealthService } from './service';

const healthResponseSchema = z.object({
  status: z.enum(['ok', 'error']),
  db: z.enum(['up', 'down']),
});

// Probes must fail fast rather than hang a load balancer's check.
const DB_CHECK_TIMEOUT_MS = 2000;

export const healthRoutes: FastifyPluginAsyncZod = async (app) => {
  const health = createHealthService({ db: app.db });

  app.get(
    '/health',
    {
      schema: {
        response: { 200: healthResponseSchema, 503: healthResponseSchema },
      },
    },
    async (request, reply) => {
      if (await health.checkDatabase(DB_CHECK_TIMEOUT_MS)) {
        return { status: 'ok' as const, db: 'up' as const };
      }
      request.log.warn({ event: 'health.db_down' }, 'database unreachable');
      return reply.status(503).send({ status: 'error' as const, db: 'down' as const });
    },
  );
};
