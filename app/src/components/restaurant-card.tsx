import {
  Card,
  CardActionArea,
  CardContent,
  Chip,
  Stack,
  Typography,
  type SxProps,
  type Theme,
} from '@mui/material';
import { CUISINE_LABELS, formatLocation, type RestaurantSummaryDto } from '@restaurants/core';
import type { ReactElement } from 'react';
import { Link } from 'react-router';
import { RatingDisplay } from './rating-display';
import { RestaurantImage } from './restaurant-image';

export interface RestaurantCardProps {
  restaurant: RestaurantSummaryDto;
}

const descriptionSx: SxProps<Theme> = {
  mt: 1,
  display: '-webkit-box',
  WebkitBoxOrient: 'vertical',
  WebkitLineClamp: 2,
  overflow: 'hidden',
};

// Summary card in the restaurant grid, linking to the detail page.
export function RestaurantCard({ restaurant }: RestaurantCardProps): ReactElement {
  return (
    <Card sx={{ height: '100%', display: 'flex' }}>
      <CardActionArea
        component={Link}
        to={`/restaurants/${restaurant.id}`}
        sx={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch' }}
      >
        <RestaurantImage
          url={restaurant.thumbnailUrl}
          alt={restaurant.title}
          sx={{ width: '100%', aspectRatio: '16 / 9', objectFit: 'cover', display: 'block' }}
        />
        <CardContent sx={{ flexGrow: 1 }}>
          <Typography variant="h6" component="h2" gutterBottom noWrap>
            {restaurant.title}
          </Typography>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1, minWidth: 0 }}>
            <Chip size="small" label={CUISINE_LABELS[restaurant.cuisine]} />
            <Typography variant="body2" color="text.secondary" noWrap>
              {formatLocation(restaurant.location)}
            </Typography>
          </Stack>
          <RatingDisplay avgRating={restaurant.avgRating} reviewCount={restaurant.reviewCount} />
          <Typography variant="body2" color="text.secondary" sx={descriptionSx}>
            {restaurant.description}
          </Typography>
        </CardContent>
      </CardActionArea>
    </Card>
  );
}
