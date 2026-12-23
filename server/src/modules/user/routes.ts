import { authResponseSchema, updateProfileBodySchema } from '@restaurants/core';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { badRequest } from '../../lib/errors';
import { readMultipartForm } from '../../lib/multipart';
import { currentUser, requireAuth } from '../../plugins/guards';
import { toUserDto } from './dto';
import { createUserService, type UserContext } from './service';

// Self-service profile endpoints. Every route is `requireAuth` only: a signed-in user edits
// their own row, so no permission key is involved (spec 04-auth).
export const userRoutes: FastifyPluginAsyncZod = async (app) => {
  const service = createUserService({
    db: app.db,
    images: app.images,
    locations: app.locations,
  });

  app.patch(
    '/me',
    {
      preHandler: requireAuth,
      schema: {
        body: updateProfileBodySchema,
        response: { 200: authResponseSchema },
      },
    },
    async (request) => {
      const ctx: UserContext = { user: currentUser(request), log: request.log };
      const user = await service.updateProfile(ctx, request.body);
      request.log.info({ event: 'user.profile_updated', userId: user.id }, 'profile updated');
      return { user: toUserDto(user, app.images) };
    },
  );

  app.put(
    '/me/avatar',
    {
      preHandler: requireAuth,
      schema: { response: { 200: authResponseSchema } },
    },
    async (request) => {
      const ctx: UserContext = { user: currentUser(request), log: request.log };
      const { file } = await readMultipartForm(request, { fileField: 'image' });
      if (file === null) {
        throw badRequest('Invalid input', { image: 'Image is required' });
      }
      const user = await service.saveAvatar(ctx, file);
      request.log.info({ event: 'user.avatar_updated', userId: user.id }, 'avatar updated');
      return { user: toUserDto(user, app.images) };
    },
  );

  app.delete(
    '/me/avatar',
    {
      preHandler: requireAuth,
      schema: {},
    },
    async (request, reply) => {
      const ctx: UserContext = { user: currentUser(request), log: request.log };
      await service.removeAvatar(ctx);
      request.log.info({ event: 'user.avatar_removed', userId: ctx.user.id }, 'avatar removed');
      return reply.status(204).send();
    },
  );
};
