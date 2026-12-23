import { Container } from '@mui/material';
import type { ReactElement } from 'react';
import { Outlet } from 'react-router';
import { BRAND_HEIGHT, BRAND_TOP, NavBar } from './nav-bar';

// App shell: the floating nav plus a centered content column capped at 1152 px. The top
// padding clears the fixed brand (its top gap and height plus 32 px), which has no height of its own in
// the flow.
export function Layout(): ReactElement {
  return (
    <>
      <NavBar />
      <Container
        maxWidth="lg"
        sx={{ pt: `${BRAND_TOP + BRAND_HEIGHT + 32}px`, pb: 3, maxWidth: 1152 }}
      >
        <Outlet />
      </Container>
    </>
  );
}
