// Tiny event bus for "session expired". The query client emits it when a request fails
// with 401 after a signed-in user; the notification provider subscribes and shows a notice.
// Kept framework-free so it can be used outside React.
type SessionExpiredListener = () => void;

const listeners = new Set<SessionExpiredListener>();

export function subscribeSessionExpired(listener: SessionExpiredListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitSessionExpired(): void {
  for (const listener of listeners) {
    listener();
  }
}
