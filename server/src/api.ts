import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { authRoutes } from './modules/auth/routes';
import { healthRoutes } from './modules/health/routes';
import { locationRoutes } from './modules/location/routes';
import { restaurantRoutes } from './modules/restaurant/routes';
import { reviewRoutes } from './modules/review/routes';
import { userRoutes } from './modules/user/routes';

// Registered under API_PREFIX by app.ts. Later batches add their module routes here.
export const api: FastifyPluginAsyncZod = async (app) => {
  await app.register(healthRoutes);
  await app.register(authRoutes);
  await app.register(userRoutes);
  await app.register(locationRoutes);
  await app.register(restaurantRoutes);
  await app.register(reviewRoutes);
};
