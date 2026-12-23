import { CardMedia } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import { useState, type ReactElement } from 'react';

export const RESTAURANT_PLACEHOLDER = '/images/restaurant-placeholder.jpg';

export interface RestaurantImageProps {
  url: string | null;
  alt: string;
  sx?: SxProps<Theme>;
}

// Restaurant image with a fallback that follows the URL. The URL that failed is
// remembered rather than a boolean, so a later different `url` on the same component
// (for example after an image is replaced) is loaded instead of staying on the
// placeholder. The placeholder itself is never marked as failed, so an unloadable
// placeholder cannot trigger an onError loop. Shared by the list, detail and dashboard.
export function RestaurantImage({ url, alt, sx }: RestaurantImageProps): ReactElement {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  return (
    <CardMedia
      component="img"
      src={url === null || failedUrl === url ? RESTAURANT_PLACEHOLDER : url}
      alt={alt}
      loading="lazy"
      onError={() => setFailedUrl(url)}
      sx={sx}
    />
  );
}
