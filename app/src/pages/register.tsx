import { zodResolver } from '@hookform/resolvers/zod';
import { registerBodySchema, ROLE_LABELS, SELF_ASSIGNABLE_ROLES } from '@restaurants/core';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  FormControl,
  FormControlLabel,
  FormHelperText,
  FormLabel,
  Link as MuiLink,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useState, type ReactElement } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Link } from 'react-router';
import type { z } from 'zod';
import { useRegister } from '../api/auth';
import { applyServerErrors } from '../lib/form-errors';
import { usePageTitle } from '../lib/use-page-title';

type RegisterInput = z.input<typeof registerBodySchema>;
type RegisterOutput = z.output<typeof registerBodySchema>;

export function RegisterPage(): ReactElement {
  const signUp = useRegister();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    control,
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<RegisterInput, unknown, RegisterOutput>({
    resolver: zodResolver(registerBodySchema),
    defaultValues: { role: 'REVIEWER' },
  });

  usePageTitle('Register');

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await signUp.mutateAsync(values);
      // Success updates ['me']; <RequireGuest> then redirects to the remembered location.
    } catch (error) {
      setFormError(applyServerErrors(error, setError, ['name', 'email', 'password', 'role']));
    }
  });

  const pending = isSubmitting || signUp.isPending;

  return (
    <Box sx={{ maxWidth: 480, mx: 'auto', mt: 4 }}>
      <Card>
        <CardContent>
          <Typography variant="h5" component="h1" gutterBottom>
            Create an account
          </Typography>
          {formError !== null && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {formError}
            </Alert>
          )}
          <form onSubmit={onSubmit} noValidate>
            <Stack spacing={2}>
              <TextField
                label="Name"
                required
                autoComplete="name"
                error={errors.name !== undefined}
                helperText={errors.name?.message}
                {...register('name')}
              />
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
                autoComplete="new-password"
                error={errors.password !== undefined}
                helperText={errors.password?.message ?? 'At least 8 characters'}
                {...register('password')}
              />
              <FormControl error={errors.role !== undefined}>
                <FormLabel>Role</FormLabel>
                <Controller
                  control={control}
                  name="role"
                  render={({ field }) => (
                    <RadioGroup
                      row
                      name={field.name}
                      value={field.value}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                    >
                      {SELF_ASSIGNABLE_ROLES.map((role) => (
                        <FormControlLabel
                          key={role}
                          value={role}
                          control={<Radio />}
                          label={ROLE_LABELS[role]}
                        />
                      ))}
                    </RadioGroup>
                  )}
                />
                {errors.role !== undefined && (
                  <FormHelperText>{errors.role.message}</FormHelperText>
                )}
              </FormControl>
              <Button type="submit" variant="contained" disabled={pending}>
                {pending ? 'Creating account…' : 'Create account'}
              </Button>
            </Stack>
          </form>
          <Typography variant="body2" sx={{ mt: 2 }}>
            Already have an account?{' '}
            <MuiLink component={Link} to="/login">
              Sign in
            </MuiLink>
          </Typography>
        </CardContent>
      </Card>
    </Box>
  );
}
