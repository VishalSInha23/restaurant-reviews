import {
  PERMISSIONS,
  idParamSchema,
  listRestaurantsQuerySchema,
  myRestaurantsQuerySchema,
  paginatedSchema,
  restaurantCreateFormSchema,
  restaurantDetailDtoSchema,
  restaurantSummaryDtoSchema,
  restaurantUpdateFormSchema,
} from '@restaurants/core';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { parseFields } from '../../lib/fields';
import { readMultipartForm } from '../../lib/multipart';
import { currentUser, requirePermission } from '../../plugins/guards';
import { createRestaurantService, type RestaurantContext } from './service';

const summaryPage = paginatedSchema(restaurantSummaryDtoSchema);

export const restaurantRoutes: FastifyPluginAsyncZod = async (app) => {
  const service = createRestaurantService({
    db: app.db,
    images: app.images,
    locations: app.locations,
    reviewEditWindowMinutes: app.config.reviews.editWindowMinutes,
  });

  app.get(
    '/restaurants',
    {
      preHandler: requirePermission(PERMISSIONS.RESTAURANT_READ),
      schema: {
        querystring: listRestaurantsQuerySchema,
        response: { 200: summaryPage },
      },
    },
    async (request) => {
      const ctx: RestaurantContext = { user: currentUser(request), log: request.log };
      return service.list(ctx, request.query);
    },
  );

  app.get(
    '/restaurants/:id',
    {
      preHandler: requirePermission(PERMISSIONS.RESTAURANT_READ),
      schema: {
        params: idParamSchema,
        response: { 200: restaurantDetailDtoSchema },
      },
    },
    async (request) => {
      const ctx: RestaurantContext = { user: currentUser(request), log: request.log };
      return service.get(ctx, request.params.id);
    },
  );

  app.post(
    '/restaurants',
    {
      preHandler: requirePermission(PERMISSIONS.RESTAURANT_CREATE),
      schema: { response: { 201: restaurantDetailDtoSchema } },
    },
    async (request, reply) => {
      const ctx: RestaurantContext = { user: currentUser(request), log: request.log };
      const { fields, file } = await readMultipartForm(request, { fileField: 'image' });
      // One 400 covers every field problem before any image work. The image is optional.
      const parsed = parseFields(restaurantCreateFormSchema, fields);
      const restaurant = await service.create(ctx, parsed, file);
      request.log.info(
        { event: 'restaurant.created', restaurantId: restaurant.id },
        'restaurant created',
      );
      reply.status(201);
      return restaurant;
    },
  );

  app.patch(
    '/restaurants/:id',
    {
      preHandler: requirePermission(PERMISSIONS.RESTAURANT_UPDATE_OWN),
      schema: {
        params: idParamSchema,
        response: { 200: restaurantDetailDtoSchema },
      },
    },
    async (request) => {
      const ctx: RestaurantContext = { user: currentUser(request), log: request.log };
      const { fields, file } = await readMultipartForm(request, { fileField: 'image' });
      const parsed = parseFields(restaurantUpdateFormSchema, fields);
      const { restaurant, imageReplaced } = await service.update(
        ctx,
        request.params.id,
        parsed,
        file,
      );
      request.log.info(
        { event: 'restaurant.updated', restaurantId: restaurant.id, imageReplaced },
        'restaurant updated',
      );
      return restaurant;
    },
  );

  app.delete(
    '/restaurants/:id',
    {
      preHandler: requirePermission(PERMISSIONS.RESTAURANT_DELETE_OWN),
      schema: { params: idParamSchema },
    },
    async (request, reply) => {
      const ctx: RestaurantContext = { user: currentUser(request), log: request.log };
      await service.remove(ctx, request.params.id);
      request.log.info(
        { event: 'restaurant.deleted', restaurantId: request.params.id },
        'restaurant deleted',
      );
      return reply.status(204).send();
    },
  );

  app.get(
    '/me/restaurants',
    {
      preHandler: requirePermission(PERMISSIONS.RESTAURANT_UPDATE_OWN),
      schema: {
        querystring: myRestaurantsQuerySchema,
        response: { 200: summaryPage },
      },
    },
    async (request) => {
      const ctx: RestaurantContext = { user: currentUser(request), log: request.log };
      return service.listMine(ctx, request.query);
    },
  );
};
