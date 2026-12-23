import { Box, Button, Stack, Typography } from '@mui/material';
import { useEffect, type ReactElement } from 'react';
import { Link, useRouteError } from 'react-router';
import { usePageTitle } from '../lib/use-page-title';

// Root route's errorElement. React Router renders this instead of its developer error screen
// when a render, loader or action throws. The error is logged in development only so a
// production console stays clean.
export function RouteError(): ReactElement {
  const error = useRouteError();

  useEffect(() => {
    if (import.meta.env.DEV) {
      console.error(error);
    }
  }, [error]);

  usePageTitle('Something went wrong');

  return (
    <Box sx={{ maxWidth: 480, mx: 'auto', textAlign: 'center', py: 8, px: 2 }}>
      <Typography variant="h4" component="h1" gutterBottom>
        Something went wrong
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        An unexpected error occurred. Try reloading the page, or go back home.
      </Typography>
      <Stack direction="row" spacing={1} sx={{ justifyContent: 'center' }}>
        <Button variant="contained" onClick={() => window.location.reload()}>
          Reload
        </Button>
        <Button component={Link} to="/">
          Go home
        </Button>
      </Stack>
    </Box>
  );
}
