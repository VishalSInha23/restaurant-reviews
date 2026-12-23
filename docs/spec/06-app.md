# 06. App

## Routes

| Path | Access | Page |
| --- | --- | --- |
| /login, /register | public; signed-in users redirected to / | Login, Register |
| / | session | redirect: `restaurant.update.own` -> /owner/restaurants, else /restaurants |
| /restaurants | restaurant.read | RestaurantList |
| /restaurants/:id | restaurant.read | RestaurantDetail |
| /profile | session | Profile |
| /owner/restaurants | restaurant.update.own | OwnerDashboard |
| /owner/restaurants/new | restaurant.create | RestaurantForm (create) |
| /owner/restaurants/:id/edit | restaurant.update.own | RestaurantForm (edit) |
| * | public | NotFound |

Pages load on first visit through each route's `lazy` property (the shell stays in the main chunk), and the build groups React, MUI and data libraries into separate vendor chunks.

- `RequireAuth`: spinner while loading; else redirect to /login with the location (and, when a session just ended, the id of the user it belonged to, plus the reason) in router state.
- `RequireGuest`: sends the person who signed in to the remembered location only when it belongs to them (or to an anonymous deep link, where no session ended); anyone else goes to / (HomeRedirect). An explicit sign-out always goes to /.
- `RequirePermission`: renders NotFound when the permission is missing.

## Layout

Floating header over the top of the page. Left: the brand (logo and/or name per `headerDisplay`) as a translucent rounded rectangle 8 px from the top edge, linking to /, whose redirect leads to the right home for the viewer. Right: separate round translucent buttons in a row, vertically centred with the brand: the light/dark toggle and then — signed out — nothing else, or — signed in — the profile avatar (the user's photo, the name's initial when there is none) linking to /profile and a Sign out icon (confirm first). The list and dashboard are reached through the brand redirect and, for owners, the dashboard's "Browse all restaurants" button — the header carries no navigation links. Snackbar notifications via `NotificationProvider`. The shell adds top padding (the brand's top offset plus its height plus 32 px) so content clears the brand.

## Pages

**Login / Register**: Register has name, email, password, role radio (default Reviewer). Zod validation via core schemas. Server `fields` shown on inputs, other errors in an Alert. Submit disabled while pending. On success set `['me']` and go to the remembered location or /.

**RestaurantList**: filters (cuisine Any/each, min rating Any/5/4+/3+/2+/1+, sort, Reset; "Nearest first" is disabled with a hint to set a home location when the signed-in user has none). Card grid: thumbnail (placeholder on error), title, cuisine chip, location (city and state), stars + "4.3 (12)" or "No reviews yet", description clamped to 2 lines; card links to detail. Pagination. States: skeleton, error + Retry, empty, empty-with-filters + Clear. Filter or sort change resets page to 1.

**Persistence**: URL params (`cuisine`, `minRating`, `sort`, `page`) are the current state. On change, save `{ cuisine, minRating, sort }` to localStorage key `rr:listPrefs:<userId>`. On open with none of those params in the URL, load, `listPrefsSchema.safeParse`, and if valid write to the URL (`replace`). Invalid URL params ignored. localStorage wrapped in try/catch. Code: `lib/list-prefs.ts` (pure functions) + `useListParams` hook.

**RestaurantDetail**: back through history when the page was reached in-app (keeping the list's filters and scroll), else to the home redirect. Title, stars, cuisine, address (hidden when null), location (city, state and country when set), owner, large image, description. Owner: Edit, Delete (ConfirmDialog -> /owner/restaurants). Reviews: the viewer's own review pinned first and highlighted (edit/delete icon buttons while the shared `isWithinEditWindow` rule holds, with `uiEditMarginMs` as a safety margin so they disappear before the server deadline; edit swaps in the review form; delete asks for confirmation); form if `canReview` (Rating 1 to 5, comment); list newest first skipping the own review, each with the author's avatar thumbnail, with Load more; "No reviews yet". 409 -> "already reviewed" + refetch; 404 -> "no longer exists"; 403 `REVIEW_EDIT_WINDOW_CLOSED` on edit/delete -> "The edit window has closed", close the form/dialog and refetch. Not-found state for 404/malformed id.

**Profile**: the user's avatar with Upload/Change/Remove photo icon buttons (tooltip and `aria-label`; local `IMAGE` pre-check and preview while uploading; server `image` field errors and 413 shown on the control; Remove asks for confirmation first), email and role read-only, and an editable name (`updateProfileBodySchema` via React Hook Form; Save disabled until dirty; success seeds `['me']`). The home location section uses the three-level `LocationPicker` (country -> state -> city, each level from `/api/locations/*`), with Save and Remove; the picker's value is remounted when the stored location changes, and the below-picker error surfaces a failed resolve. Below, the caller's own reviews (`GET /me/reviews`) for users with `review.create`: paginated cards linking to each restaurant with its thumbnail, rating and comment, plus skeleton, error + Retry and empty states; other users (owners) get a "My restaurants" link to /owner/restaurants instead.

**OwnerDashboard**: own restaurants (thumbnail, title, cuisine, location, rating, count), each row opens the restaurant, Edit/Delete icon actions (Delete with confirmation), header buttons (outlined "Browse all restaurants" and contained "Add restaurant"), pagination, empty state.

**RestaurantForm**: title, cuisine, address, location (`LocationPicker`, required), description (counter), ImageInput with preview. Create: title, cuisine and location required; address and image optional. Edit: prefilled, image optional, send only changed fields (a blank picker leaves the location untouched; a blank address clears it); NotFound if not owner or missing. ImageInput pre-checks `IMAGE` limits. Server `fields` mapped (including `image` and the location identifiers). Success -> notify, go to /owner/restaurants.

## API client (`api/client.ts`)

`fetch` with `credentials: 'same-origin'` and `API_PREFIX`. Non-2xx parsed with `errorBodySchema` and thrown as `ApiError { status, code, message, fields? }`; network failure -> status 0, code `NETWORK_ERROR`. 204 -> undefined.

## TanStack Query

| Key                       | Data                                           |
| ------------------------- | ---------------------------------------------- |
| `['me']`                  | user or null (401 -> null)                     |
| `['restaurants', params]` | list                                           |
| `['restaurant', id]`      | detail (carries `viewer.myReview`)             |
| `['reviews', id]`         | infinite reviews (`['reviews']` = all)         |
| `['myRestaurants', page]` | dashboard                                      |
| `['myReviews', page]`     | profile's own reviews (`['myReviews']` = all)  |
| `['location', ...]`       | countries/states/cities options for the picker |

- `staleTime` 30 s, query retry 1 (none on 4xx), mutation retry 0, refetch on focus.
- Invalidate: review created, updated or deleted -> restaurant, reviews, restaurants, myReviews. Restaurant created -> myRestaurants, restaurants. Updated -> restaurant, myRestaurants, restaurants. Deleted -> remove restaurant and reviews, invalidate myRestaurants, restaurants. Profile updated (name or location changed; response seeds `['me']`) -> reviews, restaurant details, restaurants. Avatar uploaded -> reviews, restaurant details; avatar removed -> `['me']` patched to null avatar URLs, reviews, restaurant details. Restaurant details are refreshed because each carries the viewer's own review, whose author line changes with the profile; the author line is one shared component across the review list and the pinned own review.
- Any 401 outside `['me']`: remove every query except `['me']`, set `['me']` null (RequireAuth then redirects to /login remembering the location) and show a "session expired" notice.
- Login, register and logout: remove every query except `['me']`, then set `['me']` to the user or null (logout also navigates to /login). `queryClient.clear()` is not used: it detaches the mounted `['me']` observer, so the UI would keep the old user.

## Branding and theme

`app/brand.json` is the single source for the look: name, logo, header display, fonts and colours. It is a gitignored local copy of the committed `app/brand.example.json`; a missing file fails with `brand.json not found: copy brand.example.json to brand.json`. Likewise `app/dev-server.json` (copied from `dev-server.example.json`, validated by `src/config/dev-server-schema.ts`) holds the dev port and API target and is read only by `vite dev`. `app/src/config/brand-schema.ts` defines and validates it (zod; its schema is the only definition of the `BrandConfig` type). The Vite plugin `app/vite-plugin-brand.ts` (wired into `vite.config.ts`) validates and watches the file, serves a `virtual:brand` module exporting the parsed config and the resolved font families (importing the matching Fontsource CSS), and sets the HTML `<title>` and favicon link. The app never imports the raw JSON; page titles come from the `usePageTitle` hook (`Name`, or `Page | Name`).

`app/src/theme.ts` builds the MUI theme from that module: CSS variables with `light`/`dark` colour schemes selected by a `data-mui-color-scheme` attribute, the body and heading fonts, a custom `palette.rating` slot for stars, radius 12, flat buttons and outlined cards. The header offers a dark/light toggle to everyone (default mode `system`, choice remembered). `app/public/color-scheme-init.js` applies the stored scheme before the app renders, replacing MUI's inline script which the production CSP (`script-src 'self'`) blocks. In development only, a contrast guard warns when a scheme's primary colour is below WCAG AA (4.5:1) on its background or paper.

## Styling

Content max width 1152 px. Grid 1/2/3 columns. Images have alt text. Owner dashboard uses thumbnails.
