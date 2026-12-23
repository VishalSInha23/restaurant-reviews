# Sample data

Optional demo data for the Restaurant Reviews app. It is not part of the application code: it lives here as a PostgreSQL file and pre-processed images.

Demo users are registered through the API first, because a SQL file cannot create sign-in-able users (every password hash is encrypted with the installation's own `KEYSTORE_KEYS`). The SQL then creates the demo places in the shared `location` table, adds the restaurants (each pointing at one of them), reviews and image references for those users, and gives two of the reviewers a home location.

The places come from the countries/states/cities dataset the server bundles: each `location` row stores the dataset's country/state codes and names, city id and name, and coordinates, and is reused by every entity in it (the 11 restaurants and 2 reviewers share 10 rows; Kolkata is used by three restaurants and reviewer1, and reviewer2's Pune is a place no restaurant uses). In the demo, reviewer1 is based in Kolkata and reviewer2 in Pune (reviewer3 and the owners have no location), so the "Nearest first" sort on the Restaurants page shows a different order for each of them.

## 1. Register the demo users

Start the API (`npm run dev:server` from the repository root), then run this loop. All five accounts share the password `password123`. The `origin` header must equal `APP_ORIGIN` (the CSRF check); it defaults to `http://localhost:9000`. Users that already exist answer `409`, which is fine.

```bash
while IFS='|' read -r email name role; do
  curl -s -X POST http://localhost:9001/api/auth/register \
    -H 'content-type: application/json' \
    -H 'origin: http://localhost:9000' \
    -d "{\"email\":\"$email\",\"name\":\"$name\",\"password\":\"password123\",\"role\":\"$role\"}"
  printf '\n'
done <<'USERS'
owner1@example.com|Olivia Bennett|OWNER
owner2@example.com|Marcus Reid|OWNER
reviewer1@example.com|Sofia Alvarez|REVIEWER
reviewer2@example.com|Daniel Okafor|REVIEWER
reviewer3@example.com|Hana Kim|REVIEWER
USERS
```

## 2. Load the data

From the repository root, using the `DATABASE_URL` from `server/.env`:

```bash
psql "<DATABASE_URL>" -f sample-data/sample-seed.sql
```

On Homebrew, where `psql` connects as your OS user, `psql -d restaurant_reviews -f sample-data/sample-seed.sql` works too. The script replaces only the demo owners' restaurants and is safe to re-run.

## 3. Copy the images

The image files in `images/` are named `<key>-large.webp` and `<key>-thumb.webp`, matching the `image_key` values in the SQL. They are restaurant images, so copy them into the `restaurant/` folder of whatever storage the server uses.

Local driver (`STORAGE_DRIVER=local`, upload directory `server/uploads/`):

```bash
cp sample-data/images/*.webp server/uploads/restaurant/
```

S3 driver:

```bash
aws s3 cp sample-data/images "s3://<bucket>/<S3_KEY_PREFIX>restaurant/" --recursive \
  --content-type image/webp --cache-control "public, max-age=31536000, immutable"
```
