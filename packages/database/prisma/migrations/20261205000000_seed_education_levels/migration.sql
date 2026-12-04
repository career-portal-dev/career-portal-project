-- Seed the "Trình độ học vấn" (education level) catalogue with the HRIS codes ED1–ED7.
-- English names are left empty for admins to fill in. A code that already exists
-- (entered by an admin, or soft-deleted) is left untouched.
-- created_at is staggered so the list keeps the ED1 → ED7 order.
INSERT INTO "taxonomies" ("id", "code", "type", "name", "slug", "created_at", "updated_at", "usercreate_at")
SELECT gen_random_uuid()::TEXT,
       item.code,
       'education',
       jsonb_build_object('vi', item.vi, 'en', ''),
       'education-' || item.code,
       CURRENT_TIMESTAMP + (item.sort * INTERVAL '1 millisecond'),
       CURRENT_TIMESTAMP,
       'system'
FROM (VALUES
    (1, 'ED1', 'Tiểu học'),
    (2, 'ED2', 'Trung học cơ sở'),
    (3, 'ED3', 'Phổ Thông Trung Học'),
    (4, 'ED4', 'Trung cấp'),
    (5, 'ED5', 'Cao Đẳng'),
    (6, 'ED6', 'Đại học'),
    (7, 'ED7', 'Sau Đại Học')
) AS item (sort, code, vi)
ON CONFLICT DO NOTHING;
