import { Box, Button, Stack, Typography } from '@mui/material';
import { useEffect, useRef, useState, type ChangeEvent, type ReactElement } from 'react';
import { checkImageFile } from '../lib/restaurant-form-data';

const ACCEPT = 'image/jpeg,image/png,image/webp';

export interface ImageInputProps {
  value: File | null;
  // Existing image shown in edit mode until a new file is chosen.
  currentUrl?: string | null;
  // Marks the label as required (asterisk) when the image must be provided.
  required?: boolean;
  // Server-reported error on the `image` field (or the 413 equivalent).
  error?: string;
  onChange: (file: File | null) => void;
}

// File picker with a preview, kept outside React Hook Form because a `File` is not a form
// value. The preview of a chosen file is an object URL revoked on change and unmount; in
// edit mode the current image is shown until a replacement is chosen. Anything that fails
// the local `IMAGE` check is reported instead of accepted.
export function ImageInput({
  value,
  currentUrl = null,
  required = false,
  error,
  onChange,
}: ImageInputProps): ReactElement {
  const inputRef = useRef<HTMLInputElement>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  // The URL of an image that failed to load, so a broken current image falls back to the
  // "No image" placeholder instead of a broken-image icon.
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);

  useEffect(() => {
    if (value === null) {
      setObjectUrl(null);
      return;
    }
    const url = URL.createObjectURL(value);
    setObjectUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [value]);

  const previewUrl = objectUrl ?? currentUrl;
  const showPreview = previewUrl !== null && previewUrl !== brokenUrl;
  const message = error ?? localError;

  const handleChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0] ?? null;
    // Reset the input so picking the same file again still fires a change event.
    event.target.value = '';
    if (file === null) {
      return;
    }
    const problem = checkImageFile(file);
    if (problem !== null) {
      setLocalError(problem);
      return;
    }
    setLocalError(null);
    onChange(file);
  };

  const handleRemove = (): void => {
    setLocalError(null);
    onChange(null);
  };

  return (
    <Box>
      <Typography variant="body2" color="text.secondary" gutterBottom>
        Image
        {required && (
          <Box component="span" aria-hidden="true" sx={{ color: 'error.main' }}>
            {' *'}
          </Box>
        )}
      </Typography>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ alignItems: { sm: 'center' } }}
      >
        <Box
          sx={{
            width: 160,
            height: 120,
            flexShrink: 0,
            borderRadius: 1,
            overflow: 'hidden',
            bgcolor: 'grey.100',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {showPreview ? (
            <Box
              component="img"
              src={previewUrl}
              alt="Restaurant image preview"
              onError={() => setBrokenUrl(previewUrl)}
              sx={{ width: '100%', height: '100%', objectFit: 'cover' }}
            />
          ) : (
            <Typography variant="caption" color="text.secondary">
              No image
            </Typography>
          )}
        </Box>
        <Stack spacing={1} sx={{ minWidth: 0 }}>
          <Stack direction="row" spacing={1}>
            <Button variant="outlined" size="small" onClick={() => inputRef.current?.click()}>
              {value !== null ? 'Change image' : 'Choose image'}
            </Button>
            {value !== null && (
              <Button size="small" color="inherit" onClick={handleRemove}>
                Remove
              </Button>
            )}
          </Stack>
          <Typography variant="body2" color="text.secondary" noWrap>
            {value !== null ? value.name : currentUrl !== null ? 'Current image' : 'No file chosen'}
          </Typography>
        </Stack>
      </Stack>
      <input ref={inputRef} type="file" accept={ACCEPT} hidden onChange={handleChange} />
      {message !== null && (
        <Typography variant="caption" color="error" sx={{ display: 'block', mt: 0.5 }}>
          {message}
        </Typography>
      )}
    </Box>
  );
}
