import { Avatar, Box, Button, IconButton, Stack, Tooltip } from '@mui/material';
import { useColorScheme, useTheme } from '@mui/material/styles';
import { useState, type ReactElement } from 'react';
import { Link } from 'react-router';
import { brand } from 'virtual:brand';
import { useLogout } from '../api/auth';
import { useCurrentUser } from '../auth/use-current-user';
import { ConfirmDialog } from './confirm-dialog';
import { DarkModeIcon, LightModeIcon, ProfileIcon, SignOutIcon } from './icons';

// Header toggle for the light/dark scheme, shown to everyone. Clicking switches to the opposite
// of what is currently shown (resolved from `system` when the mode follows the OS) and MUI
// stores the explicit choice. The icon shows the target: a moon when light, a sun when dark.
function ColorModeToggle({ sx }: { sx: object }): ReactElement {
  const { colorScheme, setMode } = useColorScheme();
  const isDark = colorScheme === 'dark';
  const label = isDark ? 'Switch to light mode' : 'Switch to dark mode';

  return (
    <Tooltip title={label}>
      <IconButton
        aria-label={label}
        size="small"
        sx={sx}
        onClick={() => setMode(isDark ? 'light' : 'dark')}
      >
        {isDark ? <LightModeIcon fontSize="small" /> : <DarkModeIcon fontSize="small" />}
      </IconButton>
    </Tooltip>
  );
}

// Height of the brand in px and its gap from the top edge; the layout's top padding is derived
// from both.
export const BRAND_HEIGHT = 48;
export const BRAND_TOP = 8;

// The translucent surface every floating header control shares. The paper colour arrives as an
// `R G B` channel, so it can be made semi-transparent without breaking the active colour
// scheme; the blur keeps the page readable behind the fixed bar.
function usePillSx() {
  const theme = useTheme();
  return {
    display: 'flex',
    alignItems: 'center',
    gap: 0.5,
    px: 1,
    bgcolor: `rgb(${theme.vars.palette.background.paperChannel} / 0.72)`,
    backdropFilter: 'blur(8px)',
    border: 1,
    borderColor: 'divider',
    borderRadius: 999,
    boxShadow: 1,
  } as const;
}

// One round floating button of the right-hand group.
function useRoundSx() {
  const pillSx = usePillSx();
  return {
    ...pillSx,
    justifyContent: 'center',
    width: 40,
    height: 40,
    p: 0,
    pointerEvents: 'auto',
    '&:hover': { bgcolor: pillSx.bgcolor },
  } as const;
}

export function NavBar(): ReactElement {
  const { user } = useCurrentUser();
  const logout = useLogout();
  const [signOutOpen, setSignOutOpen] = useState(false);
  const pillSx = usePillSx();
  const roundSx = useRoundSx();

  return (
    <>
      {/* Fixed, full-width and transparent: only the two pills take pointer events, so the
          page underneath stays clickable at the edges. */}
      <Box
        component="header"
        sx={{
          position: 'fixed',
          top: `${BRAND_TOP}px`,
          left: 0,
          right: 0,
          zIndex: 'appBar',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 1,
          px: 1.5,
          pointerEvents: 'none',
        }}
      >
        <Button
          component={Link}
          to="/"
          color="inherit"
          aria-label={brand.headerDisplay === 'text' ? undefined : brand.name}
          sx={{
            ...pillSx,
            pointerEvents: 'auto',
            height: BRAND_HEIGHT,
            px: 1.5,
            borderRadius: '12px',
            fontSize: '1.05rem',
            fontWeight: 600,
            color: 'text.primary',
          }}
        >
          {brand.headerDisplay !== 'text' && (
            <Box component="img" src={brand.logo} alt="" sx={{ height: 28, display: 'block' }} />
          )}
          {brand.headerDisplay !== 'icon' && (
            <Box
              component="span"
              sx={{
                // On phones a logo plus a long name can overflow, so icon_text drops the
                // text there and relies on the link's aria-label instead.
                display:
                  brand.headerDisplay === 'icon_text' ? { xs: 'none', sm: 'inline' } : 'inline',
              }}
            >
              {brand.name}
            </Box>
          )}
        </Button>

        <Stack direction="row" spacing={0} sx={{ gap: 1, alignItems: 'center' }}>
          <ColorModeToggle sx={roundSx} />

          {user === null ? null : (
            <>
              <Tooltip title={user.name}>
                <IconButton
                  component={Link}
                  to="/profile"
                  aria-label="Your profile"
                  size="small"
                  sx={roundSx}
                >
                  <Avatar
                    src={user.avatarThumbnailUrl ?? undefined}
                    sx={{
                      width: 28,
                      height: 28,
                      bgcolor: 'background.paper',
                      color: 'primary.main',
                      fontSize: '0.9rem',
                    }}
                  >
                    {user.name !== '' ? (
                      user.name.charAt(0).toUpperCase()
                    ) : (
                      <ProfileIcon fontSize="small" />
                    )}
                  </Avatar>
                </IconButton>
              </Tooltip>
              <Tooltip title="Sign out">
                <IconButton
                  aria-label="Sign out"
                  size="small"
                  sx={roundSx}
                  onClick={() => setSignOutOpen(true)}
                >
                  <SignOutIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </>
          )}
        </Stack>
      </Box>

      <ConfirmDialog
        open={signOutOpen}
        title="Sign out?"
        message="Do you want to sign out?"
        confirmLabel="Sign out"
        pending={logout.isPending}
        onConfirm={() => logout.mutate(undefined, { onSettled: () => setSignOutOpen(false) })}
        onClose={() => setSignOutOpen(false)}
      />
    </>
  );
}
