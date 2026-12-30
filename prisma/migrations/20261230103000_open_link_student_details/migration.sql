-- Store the student's own details on each open-link join.
ALTER TABLE "exam_open_link_entries"
  ADD COLUMN IF NOT EXISTS "full_name" TEXT,
  ADD COLUMN IF NOT EXISTS "email" TEXT;

CREATE INDEX IF NOT EXISTS "exam_open_link_entries_exam_id_email_idx"
  ON "exam_open_link_entries" ("exam_id", "email");

CREATE INDEX IF NOT EXISTS "exam_open_link_entries_exam_id_user_id_idx"
  ON "exam_open_link_entries" ("exam_id", "user_id");
