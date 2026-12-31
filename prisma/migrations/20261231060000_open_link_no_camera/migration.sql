-- Second open-link token for students who cannot use a camera.
ALTER TABLE "exams"
  ADD COLUMN IF NOT EXISTS "open_link_no_camera_token" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "exams_open_link_no_camera_token_key"
  ON "exams" ("open_link_no_camera_token");

ALTER TABLE "exam_open_link_entries"
  ADD COLUMN IF NOT EXISTS "camera_required" BOOLEAN NOT NULL DEFAULT true;
