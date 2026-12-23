import { Box, Button, Typography } from '@mui/material';
import type { ReactElement } from 'react';
import { Link } from 'react-router';
import { usePageTitle } from '../lib/use-page-title';

export interface NotFoundPageProps {
  // Optional override so callers can be specific (for example a deleted restaurant).
  message?: string;
}

export function NotFoundPage({ message }: NotFoundPageProps = {}): ReactElement {
  usePageTitle('Page not found');

  return (
    <Box sx={{ textAlign: 'center', py: 8 }}>
      <Typography variant="h4" component="h1" gutterBottom>
        Page not found
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        {message ?? 'The page you are looking for does not exist or is not available to you.'}
      </Typography>
      <Button component={Link} to="/" variant="contained">
        Back to home
      </Button>
    </Box>
  );
}
