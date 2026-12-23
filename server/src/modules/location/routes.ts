import {
  LIMITS,
  cityOptionSchema,
  countryOptionSchema,
  stateOptionSchema,
} from '@restaurants/core';
import { z } from 'zod';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { notFound } from '../../lib/errors';
import { requireAuth } from '../../plugins/guards';

// Country codes are normalised to the dataset's upper-case form. The state code is left
// exactly as sent: the dataset's own state codes are the only values the picker and
// `resolve` accept.
const countryParams = z.object({
  countryCode: z
    .string()
    .trim()
    .min(1)
    .max(LIMITS.countryCodeMax)
    .transform((value) => value.toUpperCase()),
});

const stateParams = z.object({
  countryCode: countryParams.shape.countryCode,
  stateCode: z.string().trim().min(1).max(LIMITS.stateCodeMax),
});

// Read-only endpoints that feed the location picker. They only require a session (any signed
// in user may browse the dataset); an unknown country/state code is a 404, while a malformed
// one is a 400 from the params schema.
export const locationRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/locations/countries',
    {
      preHandler: requireAuth,
      schema: { response: { 200: z.array(countryOptionSchema) } },
    },
    async () => app.locations.countries(),
  );

  app.get(
    '/locations/countries/:countryCode/states',
    {
      preHandler: requireAuth,
      schema: { params: countryParams, response: { 200: z.array(stateOptionSchema) } },
    },
    async (request) => {
      const states = await app.locations.states(request.params.countryCode);
      if (states === null) {
        throw notFound();
      }
      return states;
    },
  );

  app.get(
    '/locations/countries/:countryCode/states/:stateCode/cities',
    {
      preHandler: requireAuth,
      schema: { params: stateParams, response: { 200: z.array(cityOptionSchema) } },
    },
    async (request) => {
      const cities = await app.locations.cities(
        request.params.countryCode,
        request.params.stateCode,
      );
      if (cities === null) {
        throw notFound();
      }
      return cities;
    },
  );
};
