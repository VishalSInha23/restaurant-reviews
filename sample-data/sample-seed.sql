-- Sample data for the Restaurant Reviews demo. This file is not application code.
--
-- What it does: creates the demo places in the shared `location` table (one row per distinct
-- place, reused by every entity in it), gives reviewer1 and reviewer2 a home location (from
-- the same dataset) that drives the "Nearest first" sort, replaces only the two demo owners'
-- restaurants (their reviews cascade), inserts 11 restaurants, one per cuisine that has a
-- photo, then the demo reviews, and finally recomputes the rating aggregates from the review
-- table. Everything runs in one transaction: either the whole file applies or nothing does.
--
-- Prerequisite: the five demo users must already exist. They are registered through the API
-- (a SQL file cannot create sign-in-able users, because every password hash is encrypted with
-- the installation's own KEYSTORE_KEYS). Register owner1@example.com and owner2@example.com
-- as OWNER, and reviewer1@example.com through reviewer3@example.com as REVIEWER, then run
-- this file. See sample-data/README.md for the exact commands.
--
-- Run it from the repository root: psql "<DATABASE_URL>" -f sample-data/sample-seed.sql
-- Safe to re-run: the locations are inserted with ON CONFLICT DO NOTHING and the demo
-- restaurants are deleted first, so re-running replaces them instead of duplicating them.
-- Other users' data is never touched.

BEGIN;

-- Fail loudly (and roll back) if any demo user is missing.
DO $$
DECLARE
  missing text;
BEGIN
  SELECT string_agg(expected.email, ', ' ORDER BY expected.email)
  INTO missing
  FROM (VALUES
    ('owner1@example.com'),
    ('owner2@example.com'),
    ('reviewer1@example.com'),
    ('reviewer2@example.com'),
    ('reviewer3@example.com')
  ) AS expected(email)
  WHERE NOT EXISTS (SELECT 1 FROM app_user AS u WHERE u.email = expected.email);

  IF missing IS NOT NULL THEN
    RAISE EXCEPTION
      'Demo users missing: %. Register them through the API first (see sample-data/README.md).',
      missing;
  END IF;
END $$;

-- The demo places, exactly as the API resolves them from the bundled countries/states/cities
-- dataset. `place_key` is the natural key (country[/state[/city id]]) built by core `placeKey`;
-- the unique constraint on it makes the insert idempotent. Coordinates are the dataset's own
-- (a city, or the state/country it falls back to), so every row has them.
INSERT INTO location (
  place_key, country_code, country, state_code, state, city_id, city, latitude, longitude
)
VALUES
  ('IN/WB/142001', 'IN', 'India', 'WB', 'West Bengal', 142001, 'Kolkata', 22.54111111, 88.33777778),
  ('IN/KA/57933', 'IN', 'India', 'KA', 'Karnataka', 57933, 'Bengaluru', 12.97194, 77.59369),
  ('IN/DL/133210', 'IN', 'India', 'DL', 'Delhi', 133210, 'New Delhi', 28.63576, 77.22445),
  ('IN/WB/141966', 'IN', 'India', 'WB', 'West Bengal', 141966, 'Howrah', 22.57688, 88.31857),
  ('FR/75C/44856', 'FR', 'France', '75C', 'Paris', 44856, 'Paris', 48.8534, 2.3486),
  ('IN/WB/142088', 'IN', 'India', 'WB', 'West Bengal', 142088, 'Siliguri', 26.71004, 88.42851),
  ('IN/MH/133024', 'IN', 'India', 'MH', 'Maharashtra', 133024, 'Mumbai', 19.07283, 72.88261),
  ('BD/13/153863', 'BD', 'Bangladesh', '13', 'Dhaka', 153863, 'Dhaka', 23.7841798, 89.9285983),
  ('IN/MH/133504', 'IN', 'India', 'MH', 'Maharashtra', 133504, 'Pune', 18.51957, 73.85535),
  ('IN/OR/58000', 'IN', 'India', 'OR', 'Odisha', 58000, 'Bhubaneswar', 20.27241, 85.83385)
ON CONFLICT (place_key) DO NOTHING;

-- Home locations for the demo reviewers, pointing at the shared `location` rows above.
-- reviewer1 (Sofia Alvarez) is based in Kolkata, so she shares the row with the three Kolkata
-- restaurants; reviewer2 (Daniel Okafor) is based in Pune, a place no restaurant uses, so the
-- "Nearest first" list differs from person to person. reviewer3 (Hana Kim) and the owners keep
-- no location on purpose, so a location-less viewer is demoable.
UPDATE app_user
SET location_id = (SELECT id FROM location WHERE place_key = 'IN/WB/142001')
WHERE email = 'reviewer1@example.com';

UPDATE app_user
SET location_id = (SELECT id FROM location WHERE place_key = 'IN/MH/133504')
WHERE email = 'reviewer2@example.com';

-- Replace the demo restaurants only. Reviews and image references cascade.
DELETE FROM restaurant
WHERE owner_id IN (
  SELECT id FROM app_user
  WHERE email IN ('owner1@example.com', 'owner2@example.com')
);

-- 11 restaurants, one per cuisine that has a photo, split across the two demo owners.
-- owner_id, created_by and updated_by are resolved by email, never hard-coded; the location is
-- resolved through its `place_key`. Nonna's Table, Golden Dragon and Fusion Corner share the
-- Kolkata row with reviewer1; the other eight restaurants are each in their own place, and
-- reviewer2's Pune row is the tenth place, so the demo uses 10 distinct places in total.
INSERT INTO restaurant (owner_id, title, description, cuisine, address,
  location_id, image_key, created_by, updated_by)
VALUES
  (
    (SELECT id FROM app_user WHERE email = 'owner1@example.com'),
    'Nonna''s Table',
    'Family-run trattoria serving hand-rolled pasta and wood-fired pizza.',
    'italian',
    '412 Cedar Street',
    (SELECT id FROM location WHERE place_key = 'IN/WB/142001'),
    '7ab978de-e0bb-4e10-b914-50285cd414a9',
    (SELECT id FROM app_user WHERE email = 'owner1@example.com'),
    (SELECT id FROM app_user WHERE email = 'owner1@example.com')
  ),
  (
    (SELECT id FROM app_user WHERE email = 'owner1@example.com'),
    'Sakura Sushi House',
    'Seasonal omakase and sashimi sourced fresh from the morning market.',
    'japanese',
    '88 Willow Avenue',
    (SELECT id FROM location WHERE place_key = 'IN/KA/57933'),
    'b7decf6c-6c82-424d-a7be-00a8826bcf6e',
    (SELECT id FROM app_user WHERE email = 'owner1@example.com'),
    (SELECT id FROM app_user WHERE email = 'owner1@example.com')
  ),
  (
    (SELECT id FROM app_user WHERE email = 'owner1@example.com'),
    'El Farolito Taqueria',
    'Street-style tacos, house salsas and aguas frescas made daily.',
    'mexican',
    '7 South Congress Avenue',
    (SELECT id FROM location WHERE place_key = 'IN/DL/133210'),
    '4ea6f655-0c72-4248-a8ce-73f8962edfca',
    (SELECT id FROM app_user WHERE email = 'owner1@example.com'),
    (SELECT id FROM app_user WHERE email = 'owner1@example.com')
  ),
  (
    (SELECT id FROM app_user WHERE email = 'owner1@example.com'),
    'Curry Palace',
    'Northern Indian curries, tandoor breads and generous vegetarian thalis.',
    'north_indian',
    '221 Pike Street',
    (SELECT id FROM location WHERE place_key = 'IN/WB/141966'),
    '6d6cfa64-2f2b-4e58-aad4-e7a6551983cf',
    (SELECT id FROM app_user WHERE email = 'owner1@example.com'),
    (SELECT id FROM app_user WHERE email = 'owner1@example.com')
  ),
  (
    (SELECT id FROM app_user WHERE email = 'owner1@example.com'),
    'Le Petit Bistro',
    'A cosy neighbourhood bistro with classic French plates and a deep wine list.',
    'french',
    '14 Alder Lane',
    (SELECT id FROM location WHERE place_key = 'FR/75C/44856'),
    'c464528b-e50c-4a13-8a1d-62d41a5903b5',
    (SELECT id FROM app_user WHERE email = 'owner1@example.com'),
    (SELECT id FROM app_user WHERE email = 'owner1@example.com')
  ),
  (
    (SELECT id FROM app_user WHERE email = 'owner2@example.com'),
    'Bangkok Street Kitchen',
    'Bold Thai street food: noodles, curries and charcoal-grilled skewers.',
    'thai',
    '96 Rainier Road',
    (SELECT id FROM location WHERE place_key = 'IN/WB/142088'),
    'e0d221c0-e620-41e9-968d-5cd587c5f161',
    (SELECT id FROM app_user WHERE email = 'owner2@example.com'),
    (SELECT id FROM app_user WHERE email = 'owner2@example.com')
  ),
  (
    (SELECT id FROM app_user WHERE email = 'owner2@example.com'),
    'The Smokehouse',
    'Slow-smoked brisket, ribs and house-made barbecue sauces.',
    'american',
    '530 Congress Avenue',
    (SELECT id FROM location WHERE place_key = 'IN/MH/133024'),
    '43c8ba90-2790-4814-ae9e-298b0efa7e22',
    (SELECT id FROM app_user WHERE email = 'owner2@example.com'),
    (SELECT id FROM app_user WHERE email = 'owner2@example.com')
  ),
  (
    (SELECT id FROM app_user WHERE email = 'owner2@example.com'),
    'Golden Dragon',
    'Cantonese dim sum by day and wok classics by night.',
    'chinese',
    '18 Federal Boulevard',
    (SELECT id FROM location WHERE place_key = 'IN/WB/142001'),
    'e79dc133-ef43-4f58-b65f-9788a94f50ab',
    (SELECT id FROM app_user WHERE email = 'owner2@example.com'),
    (SELECT id FROM app_user WHERE email = 'owner2@example.com')
  ),
  (
    (SELECT id FROM app_user WHERE email = 'owner2@example.com'),
    'Olive & Vine',
    'Mezze, grilled seafood and lamb in a whitewashed dining room.',
    'greek',
    '76 Larimer Street',
    (SELECT id FROM location WHERE place_key = 'BD/13/153863'),
    '5d98b4b4-5df0-4d0b-890c-1608c0f73d35',
    (SELECT id FROM app_user WHERE email = 'owner2@example.com'),
    (SELECT id FROM app_user WHERE email = 'owner2@example.com')
  ),
  (
    (SELECT id FROM app_user WHERE email = 'owner2@example.com'),
    'Fusion Corner',
    'A rotating menu that blends influences from several kitchens.',
    'multi',
    '203 Burnside Street',
    (SELECT id FROM location WHERE place_key = 'IN/WB/142001'),
    '71722d86-c83f-4d56-adf7-815386c5d5a1',
    (SELECT id FROM app_user WHERE email = 'owner2@example.com'),
    (SELECT id FROM app_user WHERE email = 'owner2@example.com')
  ),
  (
    (SELECT id FROM app_user WHERE email = 'owner2@example.com'),
    'Dosa Junction',
    'Crispy dosas, tangy sambar and coconut chutneys in a cheerful South Indian canteen.',
    'south_indian',
    '310 Rainier Avenue',
    (SELECT id FROM location WHERE place_key = 'IN/OR/58000'),
    'cf5d5ffa-9986-456b-9dd4-047f232dc082',
    (SELECT id FROM app_user WHERE email = 'owner2@example.com'),
    (SELECT id FROM app_user WHERE email = 'owner2@example.com')
  );

-- Reviews: reviewers only, one per user per restaurant, joined by title and email so no ids
-- are hard-coded. created_by = updated_by = the author.
INSERT INTO review (restaurant_id, user_id, rating, comment, created_by, updated_by)
SELECT r.id, u.id, v.rating, v.comment, u.id, u.id
FROM (VALUES
  ('Nonna''s Table', 'reviewer1@example.com', 5, 'The tagliatelle was perfectly al dente and the service was warm.'),
  ('Nonna''s Table', 'reviewer2@example.com', 4, 'Great pizza, though the room gets loud on weekend evenings.'),
  ('Nonna''s Table', 'reviewer3@example.com', 5, 'The best tiramisu I have had outside of Italy.'),
  ('Sakura Sushi House', 'reviewer1@example.com', 5, 'Impeccable sashimi and a thoughtful, well-paced omakase menu.'),
  ('Sakura Sushi House', 'reviewer2@example.com', 5, 'Fresh fish, a calm room and genuinely attentive service.'),
  ('El Farolito Taqueria', 'reviewer1@example.com', 2, 'Tacos were fine but the wait was long and the salsa lacked heat.'),
  ('El Farolito Taqueria', 'reviewer3@example.com', 1, 'Our order came out cold and the staff seemed overwhelmed.'),
  ('Curry Palace', 'reviewer2@example.com', 3, 'Solid butter chicken and generous portions for the price.'),
  ('Le Petit Bistro', 'reviewer1@example.com', 4, 'Steak frites done right, with a lovely by-the-glass wine list.'),
  ('Le Petit Bistro', 'reviewer2@example.com', 4, 'Charming room and attentive staff; the duck was excellent.'),
  ('Le Petit Bistro', 'reviewer3@example.com', 3, 'Good food, but the tables are packed very close together.'),
  ('Bangkok Street Kitchen', 'reviewer1@example.com', 2, 'The pad thai was bland and the noodles arrived clumped together.'),
  ('Bangkok Street Kitchen', 'reviewer2@example.com', 3, 'Decent curries, though the spice was toned down more than I expected.'),
  ('The Smokehouse', 'reviewer1@example.com', 4, 'The brisket had a proper bark and the sides were hearty.'),
  ('The Smokehouse', 'reviewer3@example.com', 4, 'Ribs were smoky and tender, and the sauce is excellent.'),
  ('Golden Dragon', 'reviewer2@example.com', 5, 'Excellent dim sum and quick, friendly service.'),
  ('Golden Dragon', 'reviewer3@example.com', 4, 'Great wok dishes and a lively dining room.')
) AS v(title, email, rating, comment)
JOIN restaurant AS r ON r.title = v.title
  AND r.owner_id IN (
    SELECT id FROM app_user
    WHERE email IN ('owner1@example.com', 'owner2@example.com')
  )
JOIN app_user AS u ON u.email = v.email;

-- Recompute the aggregates for the demo restaurants only, from the review table, in one
-- statement: 0 and NULL for unrated restaurants so the CHECK constraints hold.
UPDATE restaurant AS r
SET rating_sum = agg.rating_sum,
    review_count = agg.review_count,
    avg_rating = agg.avg_rating
FROM (
  SELECT
    demo.id,
    COALESCE(SUM(rv.rating), 0) AS rating_sum,
    COUNT(rv.id) AS review_count,
    CASE
      WHEN COUNT(rv.id) = 0 THEN NULL
      ELSE ROUND(SUM(rv.rating)::numeric / COUNT(rv.id), 2)
    END AS avg_rating
  FROM restaurant AS demo
  LEFT JOIN review AS rv ON rv.restaurant_id = demo.id
  WHERE demo.owner_id IN (
    SELECT id FROM app_user
    WHERE email IN ('owner1@example.com', 'owner2@example.com')
  )
  GROUP BY demo.id
) AS agg
WHERE r.id = agg.id;

COMMIT;
