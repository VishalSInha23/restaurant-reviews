import { Avatar, Stack, Typography } from '@mui/material';
import { useState, type ReactElement } from 'react';

export interface ReviewAuthorData {
  name: string;
  avatarThumbnailUrl: string | null;
}

export interface ReviewAuthorProps {
  author: ReviewAuthorData;
  size?: number;
}

// The author line shared by the review list and the pinned own review: the avatar thumbnail,
// falling back to the name's initial when there is no photo (or the URL fails to load), then
// the name. Keeping it in one place means the same person looks the same everywhere, and a
// profile change that refetches the review data updates both at once.
export function ReviewAuthor({ author, size = 28 }: ReviewAuthorProps): ReactElement {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const initial = author.name.trim().charAt(0).toUpperCase();
  const showImage = author.avatarThumbnailUrl !== null && failedUrl !== author.avatarThumbnailUrl;

  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0 }}>
      <Avatar
        src={showImage ? (author.avatarThumbnailUrl ?? undefined) : undefined}
        alt={author.name}
        onError={() => setFailedUrl(author.avatarThumbnailUrl)}
        sx={{ width: size, height: size, fontSize: size * 0.5 }}
      >
        {initial}
      </Avatar>
      <Typography variant="subtitle2" noWrap>
        {author.name}
      </Typography>
    </Stack>
  );
}
