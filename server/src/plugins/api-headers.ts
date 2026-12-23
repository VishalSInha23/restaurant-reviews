import fp from 'fastify-plugin';
import type { FastifyInstance } from 'fastify';
import { API_PREFIX } from '@restaurants/core';

// Every response carries the request id; `/api` responses are never cached.
async function apiHeaders(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id);
  });

  app.addHook('onSend', async (request, reply, payload) => {
    if (request.url.startsWith(API_PREFIX)) {
      reply.header('cache-control', 'no-store');
    }
    return payload;
  });
}

export default fp(apiHeaders, { name: 'api-headers' });
