import { z } from 'zod';
import { LIMITS, PERMISSION_KEYS, ROLES, SELF_ASSIGNABLE_ROLES } from '../constants';
import { emailField, requiredText } from './common';
import { locationDtoSchema, locationInputSchema } from './location';

export const registerBodySchema = z.object({
  name: requiredText(LIMITS.nameMax),
  email: emailField(),
  // Passwords are never trimmed: leading/trailing spaces are part of the secret.
  password: z
    .string({ error: 'Required' })
    .min(LIMITS.passwordMin, `Password must be at least ${LIMITS.passwordMin} characters`)
    .max(LIMITS.passwordMax, `Password must be at most ${LIMITS.passwordMax} characters`),
  role: z.enum(SELF_ASSIGNABLE_ROLES, { error: 'Choose a valid role' }),
});
export type RegisterBody = z.infer<typeof registerBodySchema>;

export const loginBodySchema = z.object({
  email: emailField(),
  password: z
    .string({ error: 'Required' })
    .min(1, 'Required')
    .max(LIMITS.passwordMax, `Password must be at most ${LIMITS.passwordMax} characters`),
});
export type LoginBody = z.infer<typeof loginBodySchema>;

export const userDtoSchema = z.object({
  id: z.number().int().positive(),
  email: z.string(),
  name: z.string(),
  roles: z.array(z.enum(ROLES)),
  permissions: z.array(z.enum(PERMISSION_KEYS)),
  // Absolute avatar URLs, both null when the user has no avatar. Built from the stored
  // `app_user.avatar_key`, so the DTO never carries the key itself.
  avatarUrl: z.string().nullable(),
  avatarThumbnailUrl: z.string().nullable(),
  // The user's chosen home location (used by "Nearest first"), or null when they have none.
  location: locationDtoSchema.nullable(),
});
export type UserDto = z.infer<typeof userDtoSchema>;

// Self-service profile update (PATCH /api/me). Either field may be omitted; `location: null`
// clears the saved location. At least one field must be present (checked by the service).
export const updateProfileBodySchema = z.object({
  name: requiredText(LIMITS.nameMax).optional(),
  location: locationInputSchema.nullable().optional(),
});
export type UpdateProfileBody = z.infer<typeof updateProfileBodySchema>;

export const authResponseSchema = z.object({ user: userDtoSchema });
export type AuthResponse = z.infer<typeof authResponseSchema>;
