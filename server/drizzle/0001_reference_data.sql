-- Reference data: roles, permissions and role_permission. Idempotent so it can be
-- re-applied safely (ON CONFLICT DO NOTHING) and matched by natural keys, never ids.
INSERT INTO role (name, self_assignable)
VALUES
	('REVIEWER', true),
	('OWNER', true)
ON CONFLICT (name) DO NOTHING;
--> statement-breakpoint
INSERT INTO permission ("key", description)
VALUES
	('restaurant.read', 'View restaurants and reviews'),
	('restaurant.create', 'Create restaurants'),
	('restaurant.update.own', 'Update and list own restaurants'),
	('restaurant.delete.own', 'Delete own restaurants'),
	('review.create', 'Write reviews')
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO role_permission (role_id, permission_id)
SELECT r.id, p.id
FROM role r
JOIN permission p ON p."key" IN ('restaurant.read', 'review.create')
WHERE r.name = 'REVIEWER'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO role_permission (role_id, permission_id)
SELECT r.id, p.id
FROM role r
JOIN permission p
	ON p."key" IN (
		'restaurant.read',
		'restaurant.create',
		'restaurant.update.own',
		'restaurant.delete.own'
	)
WHERE r.name = 'OWNER'
ON CONFLICT DO NOTHING;
