import { Box, CircularProgress } from '@mui/material';
import type { ReactElement } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { ErrorState } from '../components/page-state';
import { sessionEndReason, sessionEndedUserId } from '../lib/last-user';
import { redirectTargetAfterSignIn } from '../lib/navigation';
import { useCurrentUser } from './use-current-user';

function CenteredSpinner(): ReactElement {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
      <CircularProgress />
    </Box>
  );
}

export function RequireAuth(): ReactElement {
  const { user, isLoading, isError, refetch } = useCurrentUser();
  const location = useLocation();

  if (isLoading) {
    return <CenteredSpinner />;
  }
  // A failed session check is not "signed out": show a retry rather than the login page.
  if (isError) {
    return (
      <ErrorState
        message="Cannot reach the server. Check your connection and try again."
        onRetry={refetch}
      />
    );
  }
  if (user === null) {
    // An explicit sign-out always lands on the home page next: the redirect carries no
    // `from`, only the reason. Otherwise remember where the user was going so sign-in can
    // return there; the id of the user whose session just ended rides along (when there was
    // one), so a *different* person signing in next is not sent to the previous user's page.
    // The read is pure (no clearing): `<Navigate>` re-runs whenever its `state` prop changes,
    // and a second StrictMode render must see the same value.
    if (sessionEndReason() === 'signout') {
      return <Navigate to="/login" replace state={{ reason: 'signout' }} />;
    }
    const fromUserId = sessionEndedUserId() ?? undefined;
    return <Navigate to="/login" replace state={{ from: location, fromUserId }} />;
  }
  return <Outlet />;
}

export function RequireGuest(): ReactElement {
  const { user, isLoading } = useCurrentUser();
  const location = useLocation();

  if (isLoading) {
    return <CenteredSpinner />;
  }
  if (user !== null) {
    // The guard is the single place that redirects after sign-in: login/register only
    // update ['me'] and let this redirect fire, so the two navigations cannot race. The
    // remembered location is used only for the same user (or an anonymous deep link), so
    // user B does not inherit user A's page after A signs out on it.
    const target = redirectTargetAfterSignIn(location.state, user.id);
    return <Navigate to={target} replace />;
  }
  return <Outlet />;
}
