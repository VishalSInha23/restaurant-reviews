import type { AuthResponse, LoginBody, RegisterBody, UserDto } from '@restaurants/core';
import { useMutation, useQueryClient, type UseMutationResult } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { apiFetch, isApiError } from './client';
import { resetSession } from './query-client';

// Signed out is a valid state: a 401 from /auth/me resolves to null instead of throwing,
// so the app never renders an error page for "not signed in".
export async function fetchMe(): Promise<UserDto | null> {
  try {
    const { user } = await apiFetch<AuthResponse>('/auth/me');
    return user;
  } catch (error) {
    if (isApiError(error, 401)) {
      return null;
    }
    throw error;
  }
}

export async function register(body: RegisterBody): Promise<UserDto> {
  const { user } = await apiFetch<AuthResponse>('/auth/register', { method: 'POST', json: body });
  return user;
}

export async function login(body: LoginBody): Promise<UserDto> {
  const { user } = await apiFetch<AuthResponse>('/auth/login', { method: 'POST', json: body });
  return user;
}

export async function logout(): Promise<void> {
  await apiFetch<void>('/auth/logout', { method: 'POST' });
}

export function useLogin(): UseMutationResult<UserDto, Error, LoginBody> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: login,
    onSuccess: (user) => {
      resetSession(queryClient, user);
    },
  });
}

export function useRegister(): UseMutationResult<UserDto, Error, RegisterBody> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: register,
    onSuccess: (user) => {
      resetSession(queryClient, user);
    },
  });
}

export function useLogout(): UseMutationResult<void, Error, void> {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: logout,
    // Even if the API call fails (e.g. offline) the local session is cleared. The reason
    // rides along so the next sign-in lands on the home page instead of the page the user
    // signed out from, and the navigation replaces the current entry with no `from` state.
    onSettled: () => {
      resetSession(queryClient, null, { reason: 'signout' });
      void navigate('/login', { replace: true });
    },
  });
}
