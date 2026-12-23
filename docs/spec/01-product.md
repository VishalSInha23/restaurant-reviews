# 01. Product

## Roles

| Role | Can |
| --- | --- |
| Reviewer | list, filter and sort all restaurants; view details and reviews; review each restaurant once; edit or delete their own review within the edit window |
| Owner | create restaurants; list, update and delete own restaurants; view any restaurant |

Chosen at registration (only these two are self-assignable). Checks are permission-based (04-auth.md).

## Requirements

- Register (name, email, password, role) signs the user in. Sign in, sign out. Emails case-insensitive, unique.
- Every page except sign in and register requires authentication.
- Restaurant fields: title, cuisine, description, an optional address, an optional image, and a required location picked from a bundled countries/states/cities dataset, down to the most specific level the dataset offers (a country without states or a state without cities stops there); plus reviews, average rating, review count, owner. A new image replaces the old one; a restaurant without one shows a placeholder. The location's dataset codes, names and coordinates are stored in a shared `location` row, so every entity in the same place reuses it.
- Users may set an optional home location on their profile from the same dataset; it can be changed or removed and powers "Nearest first".
- Profile page: avatar photo (upload, change, remove), name, home location, and for reviewers their own reviews, each linking to its restaurant. The avatar appears in the header and next to the user's reviews.
- Deleting a restaurant deletes its reviews and image.
- List: cards with image, title, cuisine, location, rating and review count, short description. Filter by cuisine and minimum average rating. Default sort best to worst, switchable to worst to best or to nearest first (by distance from the viewer's profile location: same city first, then same state and country, then same country, then any other place with a location, then restaurants without one). Unrated restaurants are last in both rating orders and excluded by a minimum rating filter. "Nearest first" needs a profile location and is disabled without one. Paginated.
- Last filters and sort are restored when the user returns (per user, per browser).
- Detail page: all fields, owner name, reviews newest first (paginated). Review form for eligible reviewers (not shown once they have reviewed); Edit and Delete for the owner. The viewer's own review is shown first and highlighted, with Edit and Delete while its edit window is open.
- One review per user per restaurant; nobody reviews their own restaurant. Rating aggregate updates immediately, including after an edit or delete. A review may be edited or deleted only by its author, within `REVIEW_EDIT_WINDOW_MINUTES` of posting (default 15, `0` disables editing).
- Owner dashboard: own restaurants (a row opens the restaurant) with Edit, Delete (confirmation), Add, and a button to browse all restaurants.
- Branding (name, logo, fonts, colours) comes from one config file, `app/brand.json`; light and dark mode for everyone.

## Edge cases

- Unauthenticated: redirect to sign in, then back to the requested page. After an expired session the same user returns to the page they were on; a different user, or anyone after an explicit sign-out, lands on their home page.
- Session expired mid-use: 401, cached data cleared, redirect to sign in.
- Reviewer on owner pages or endpoints: blocked by UI and API.
- Owner editing another owner's restaurant: not found (404).
- Restaurant deleted while viewed: not-found state; review submit shows an error.
- Double submit: buttons disabled; duplicate review rejected by the DB (409).
- Duplicate email, including concurrent: 409 on the email field.
- Invalid filter values in URL or storage: ignored. localStorage unavailable: app still works.
- Malformed id in URL: not found.
- Image too large, wrong type, or non-image renamed: clear error.
- "Nearest first" without a profile location: the option is disabled in the app and a direct API call behaves as the default sort. A stale or unknown location identifier (for example from an old link) is rejected when saved, with a field error.
- Empty states: no restaurants, no filter results, no reviews, owner with none.
- Missing or broken image: placeholder.

## Non-goals (possible improvements)

Strong password policy (NIST 15+ chars, blocklist), login throttling, MFA, email verification, password reset, moderator role, owner replies, server-side preferences, search, city filter, real-time updates, Redis cache, CDN in front of S3, log shipping to S3, review images, restaurant photo gallery, polished visual design.
