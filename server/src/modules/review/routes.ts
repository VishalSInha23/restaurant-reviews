import {
  PERMISSIONS,
  createReviewBodySchema,
  idParamSchema,
  listReviewsQuerySchema,
  myReviewDtoSchema,
  myReviewsQuerySchema,
  paginatedSchema,
  reviewDtoSchema,
  reviewParamSchema,
  updateReviewBodySchema,
} from '@restaurants/core';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { currentUser, requireAuth, requirePermission } from '../../plugins/guards';
import { createReviewService } from './service';

const reviewPage = paginatedSchema(reviewDtoSchema);
const myReviewPage = paginatedSchema(myReviewDtoSchema);

export const reviewRoutes: FastifyPluginAsyncZod = async (app) => {
  const service = createReviewService({
    db: app.db,
    images: app.images,
    reviewEditWindowMinutes: app.config.reviews.editWindowMinutes,
  });

  // The caller's own reviews, shown on their profile. Auth only: the caller is the author.
  app.get(
    '/me/reviews',
    {
      preHandler: requireAuth,
      schema: {
        querystring: myReviewsQuerySchema,
        response: { 200: myReviewPage },
      },
    },
    async (request) => service.listMine({ user: currentUser(request) }, request.query),
  );

  app.get(
    '/restaurants/:id/reviews',
    {
      preHandler: requirePermission(PERMISSIONS.RESTAURANT_READ),
      schema: {
        params: idParamSchema,
        querystring: listReviewsQuerySchema,
        response: { 200: reviewPage },
      },
    },
    async (request) =>
      service.list({ user: currentUser(request) }, request.params.id, request.query),
  );

  app.post(
    '/restaurants/:id/reviews',
    {
      preHandler: requirePermission(PERMISSIONS.REVIEW_CREATE),
      schema: {
        params: idParamSchema,
        body: createReviewBodySchema,
        response: { 201: reviewDtoSchema },
      },
    },
    async (request, reply) => {
      const review = await service.create(
        { user: currentUser(request) },
        request.params.id,
        request.body,
      );
      request.log.info(
        { event: 'review.created', restaurantId: request.params.id, reviewId: review.id },
        'review created',
      );
      reply.status(201);
      return review;
    },
  );

  app.patch(
    '/restaurants/:id/reviews/:reviewId',
    {
      preHandler: requirePermission(PERMISSIONS.REVIEW_UPDATE_OWN),
      schema: {
        params: reviewParamSchema,
        body: updateReviewBodySchema,
        response: { 200: reviewDtoSchema },
      },
    },
    async (request) => {
      const review = await service.update(
        { user: currentUser(request) },
        request.params.id,
        request.params.reviewId,
        request.body,
      );
      request.log.info(
        {
          event: 'review.updated',
          restaurantId: request.params.id,
          reviewId: request.params.reviewId,
        },
        'review updated',
      );
      return review;
    },
  );

  app.delete(
    '/restaurants/:id/reviews/:reviewId',
    {
      preHandler: requirePermission(PERMISSIONS.REVIEW_DELETE_OWN),
      schema: { params: reviewParamSchema },
    },
    async (request, reply) => {
      await service.remove(
        { user: currentUser(request) },
        request.params.id,
        request.params.reviewId,
      );
      request.log.info(
        {
          event: 'review.deleted',
          restaurantId: request.params.id,
          reviewId: request.params.reviewId,
        },
        'review deleted',
      );
      return reply.status(204).send();
    },
  );
};
