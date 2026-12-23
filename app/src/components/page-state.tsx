import { Alert, Box, Button, CircularProgress, Typography } from '@mui/material';
import type { ReactElement, ReactNode } from 'react';

export interface LoadingStateProps {
  children?: ReactNode;
}

// Renders a centered spinner, or the passed skeleton/content when provided.
export function LoadingState({ children }: LoadingStateProps): ReactElement {
  if (children !== undefined) {
    return <>{children}</>;
  }
  return (
    <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
      <CircularProgress />
    </Box>
  );
}

export interface ErrorStateProps {
  message: string;
  onRetry?: () => void;
}

export function ErrorState({ message, onRetry }: ErrorStateProps): ReactElement {
  return (
    <Alert
      severity="error"
      action={
        onRetry ? (
          <Button color="inherit" size="small" onClick={onRetry}>
            Retry
          </Button>
        ) : undefined
      }
    >
      {message}
    </Alert>
  );
}

export interface RefreshWarningProps {
  onRetry: () => void;
}

// Shown above content that is still on screen after a failed background refetch (for
// example an invalidation or a refetch on focus). The cached data stays usable, so this is
// a warning with a Retry rather than a full-page error.
export function RefreshWarning({ onRetry }: RefreshWarningProps): ReactElement {
  return (
    <Alert
      severity="warning"
      action={
        <Button color="inherit" size="small" onClick={onRetry}>
          Retry
        </Button>
      }
    >
      Could not refresh. Showing the last loaded data.
    </Alert>
  );
}

export interface EmptyStateProps {
  title: string;
  action?: ReactNode;
}

export function EmptyState({ title, action }: EmptyStateProps): ReactElement {
  return (
    <Box sx={{ textAlign: 'center', py: 8 }}>
      <Typography variant="h6" color="text.secondary" gutterBottom>
        {title}
      </Typography>
      {action}
    </Box>
  );
}
