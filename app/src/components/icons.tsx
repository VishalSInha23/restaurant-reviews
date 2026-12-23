// The only file that imports `@mui/icons-material`. Components use these semantic names, so
// changing an icon is a one-line edit here.
//
// To use a client-supplied SVG instead: put the file in `app/public/icons/`, then replace the
// export with a small component, for example
//   export function SignOutIcon(): JSX.Element {
//     return <Box component="img" src="/icons/sign-out.svg" alt="" sx={{ width: 24, height: 24 }} />;
//   }
// or, when only the SVG path data is given, `export const SignOutIcon = createSvgIcon(<path d="..." />, 'SignOut');`
// (`createSvgIcon` comes from `@mui/material/utils`). Tooltips and `aria-label`s stay on the
// buttons, so accessibility does not change.
export { default as AddIcon } from '@mui/icons-material/Add';
export { default as BackIcon } from '@mui/icons-material/ArrowBack';
export { default as DarkModeIcon } from '@mui/icons-material/DarkModeOutlined';
export { default as DeleteIcon } from '@mui/icons-material/DeleteOutlined';
export { default as EditIcon } from '@mui/icons-material/EditOutlined';
export { default as LightModeIcon } from '@mui/icons-material/LightModeOutlined';
export { default as PhotoIcon } from '@mui/icons-material/PhotoCameraOutlined';
export { default as ProfileIcon } from '@mui/icons-material/PersonOutlined';
export { default as SignOutIcon } from '@mui/icons-material/LogoutOutlined';
export { default as MenuIcon } from '@mui/icons-material/Menu';
export { default as RemoveLocationIcon } from '@mui/icons-material/WrongLocationOutlined';
export { default as ViewIcon } from '@mui/icons-material/VisibilityOutlined';
