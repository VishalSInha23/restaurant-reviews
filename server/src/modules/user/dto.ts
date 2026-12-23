import type { UserDto } from '@restaurants/core';
import type { AuthUser } from '../../security/sessions';
import type { ImageService } from '../../storage/images';

// Adds the derived avatar URLs to a session user. The stored `avatar_key` never leaves the
// server; the URLs come from the configured storage driver, so the DTO stays engine-neutral.
export function toUserDto(user: AuthUser, images: ImageService): UserDto {
  const urls = images.imageUrls('user', user.avatarKey);
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    roles: user.roles,
    permissions: user.permissions,
    avatarUrl: urls.imageUrl,
    avatarThumbnailUrl: urls.thumbnailUrl,
    location: user.location,
  };
}
