import { CssBaseline, ThemeProvider } from '@mui/material';
import { PERMISSIONS } from '@restaurants/core';
import { QueryClientProvider } from '@tanstack/react-query';
import { useState, type ComponentType, type ReactElement } from 'react';
import { createBrowserRouter, Navigate } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { createQueryClient } from './api/query-client';
import { RequireAuth, RequireGuest } from './auth/require-auth';
import { RequirePermission } from './auth/require-permission';
import { useAuthenticatedUser } from './auth/use-current-user';
import { Layout } from './components/layout';
import { LoadingState } from './components/page-state';
import { NotificationProvider } from './components/notification-provider';
import { RouteError } from './components/route-error';
import { NotFoundPage } from './pages/not-found';
import { theme } from './theme';

// Signed-in users land where their permissions make sense.
function HomeRedirect(): ReactElement {
  const { can } = useAuthenticatedUser();
  const target = can(PERMISSIONS.RESTAURANT_UPDATE_OWN) ? '/owner/restaurants' : '/restaurants';
  return <Navigate to={target} replace />;
}

// Pages load on first visit. The shell (layout, guards, providers) stays in the main chunk, and a
// failed chunk load rejects `lazy`, which the root errorElement renders with a reload option.
const loginRoute = async (): Promise<{ Component: ComponentType }> => ({
  Component: (await import('./pages/login')).LoginPage,
});
const registerRoute = async (): Promise<{ Component: ComponentType }> => ({
  Component: (await import('./pages/register')).RegisterPage,
});
const profileRoute = async (): Promise<{ Component: ComponentType }> => ({
  Component: (await import('./pages/profile')).ProfilePage,
});
const listRoute = async (): Promise<{ Component: ComponentType }> => ({
  Component: (await import('./pages/restaurant-list')).RestaurantListPage,
});
const detailRoute = async (): Promise<{ Component: ComponentType }> => ({
  Component: (await import('./pages/restaurant-detail')).RestaurantDetailPage,
});
const dashboardRoute = async (): Promise<{ Component: ComponentType }> => ({
  Component: (await import('./pages/owner-dashboard')).OwnerDashboardPage,
});
const editFormRoute = async (): Promise<{ Component: ComponentType }> => {
  const { RestaurantFormPage } = await import('./pages/restaurant-form');
  return { Component: () => <RestaurantFormPage mode="edit" /> };
};
const createFormRoute = async (): Promise<{ Component: ComponentType }> => {
  const { RestaurantFormPage } = await import('./pages/restaurant-form');
  return { Component: () => <RestaurantFormPage mode="create" /> };
};

const router = createBrowserRouter([
  {
    element: <Layout />,
    errorElement: <RouteError />,
    HydrateFallback: LoadingState,
    children: [
      {
        element: <RequireGuest />,
        children: [
          { path: '/login', lazy: loginRoute },
          { path: '/register', lazy: registerRoute },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          { path: '/', element: <HomeRedirect /> },
          { path: '/profile', lazy: profileRoute },
          {
            element: <RequirePermission permission={PERMISSIONS.RESTAURANT_READ} />,
            children: [
              { path: '/restaurants', lazy: listRoute },
              { path: '/restaurants/:id', lazy: detailRoute },
            ],
          },
          {
            element: <RequirePermission permission={PERMISSIONS.RESTAURANT_UPDATE_OWN} />,
            children: [
              { path: '/owner/restaurants', lazy: dashboardRoute },
              { path: '/owner/restaurants/:id/edit', lazy: editFormRoute },
            ],
          },
          {
            element: <RequirePermission permission={PERMISSIONS.RESTAURANT_CREATE} />,
            children: [{ path: '/owner/restaurants/new', lazy: createFormRoute }],
          },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);

export function App(): ReactElement {
  const [queryClient] = useState(() => createQueryClient());

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline enableColorScheme />
      <QueryClientProvider client={queryClient}>
        <NotificationProvider>
          <RouterProvider router={router} />
        </NotificationProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
