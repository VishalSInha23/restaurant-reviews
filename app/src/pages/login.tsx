import { zodResolver } from '@hookform/resolvers/zod';
import { loginBodySchema } from '@restaurants/core';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Link as MuiLink,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useState, type ReactElement } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import type { z } from 'zod';
import { useLogin } from '../api/auth';
import { applyServerErrors } from '../lib/form-errors';
import { usePageTitle } from '../lib/use-page-title';

type LoginInput = z.input<typeof loginBodySchema>;
type LoginOutput = z.output<typeof loginBodySchema>;

export function LoginPage(): ReactElement {
  const login = useLogin();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput, unknown, LoginOutput>({
    resolver: zodResolver(loginBodySchema),
  });

  usePageTitle('Sign in');

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await login.mutateAsync(values);
      // Success updates ['me']; <RequireGuest> then redirects to the remembered location.
    } catch (error) {
      setFormError(applyServerErrors(error, setError, ['email', 'password']));
    }
  });

  const pending = isSubmitting || login.isPending;

  return (
    <Box sx={{ maxWidth: 440, mx: 'auto', mt: 4 }}>
      <Card>
        <CardContent>
          <Typography variant="h5" component="h1" gutterBottom>
            Sign in
          </Typography>
          {formError !== null && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {formError}
            </Alert>
          )}
          <form onSubmit={onSubmit} noValidate>
            <Stack spacing={2}>
              <TextField
                label="Email"
                required
                type="email"
                autoComplete="email"
                error={errors.email !== undefined}
                helperText={errors.email?.message}
                {...register('email')}
              />
              <TextField
                label="Password"
                required
                type="password"
                autoComplete="current-password"
                error={errors.password !== undefined}
                helperText={errors.password?.message}
                {...register('password')}
              />
              <Button type="submit" variant="contained" disabled={pending}>
                {pending ? 'Signing in…' : 'Sign in'}
              </Button>
            </Stack>
          </form>
          <Typography variant="body2" sx={{ mt: 2 }}>
            Need an account?{' '}
            <MuiLink component={Link} to="/register">
              Register
            </MuiLink>
          </Typography>
        </CardContent>
      </Card>
    </Box>
  );
}
