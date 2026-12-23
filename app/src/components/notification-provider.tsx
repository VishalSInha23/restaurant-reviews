import { Alert, Snackbar, type AlertColor } from '@mui/material';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { subscribeSessionExpired } from '../lib/session-events';

export type Notify = (message: string, severity?: AlertColor) => void;

const NotificationContext = createContext<Notify | null>(null);

interface Notification {
  message: string;
  severity: AlertColor;
  open: boolean;
}

export function NotificationProvider({ children }: { children: ReactNode }): ReactElement {
  const [notification, setNotification] = useState<Notification>({
    message: '',
    severity: 'success',
    open: false,
  });

  const notify = useCallback<Notify>((message, severity = 'success') => {
    setNotification({ message, severity, open: true });
  }, []);

  const close = useCallback((): void => {
    setNotification((current) => ({ ...current, open: false }));
  }, []);

  // Session expiry is reported by the query client through the session event bus.
  useEffect(
    () =>
      subscribeSessionExpired(() =>
        notify('Your session has expired. Please sign in again.', 'warning'),
      ),
    [notify],
  );

  const value = useMemo(() => notify, [notify]);

  return (
    <NotificationContext.Provider value={value}>
      {children}
      <Snackbar
        open={notification.open}
        autoHideDuration={5000}
        onClose={close}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert severity={notification.severity} variant="filled" onClose={close}>
          {notification.message}
        </Alert>
      </Snackbar>
    </NotificationContext.Provider>
  );
}

export function useNotify(): Notify {
  const notify = useContext(NotificationContext);
  if (notify === null) {
    throw new Error('useNotify must be used within a <NotificationProvider>');
  }
  return notify;
}
