-- Review-edit permissions: reviewers may edit and delete their own reviews within the
-- window. Idempotent and matched by natural keys, like 0001_reference_data.sql.
INSERT INTO permission ("key", description)
VALUES
	('review.update.own', 'Edit own reviews within the edit window'),
	('review.delete.own', 'Delete own reviews within the edit window')
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO role_permission (role_id, permission_id)
SELECT r.id, p.id
FROM role r
JOIN permission p ON p."key" IN ('review.update.own', 'review.delete.own')
WHERE r.name = 'REVIEWER'
ON CONFLICT DO NOTHING;
