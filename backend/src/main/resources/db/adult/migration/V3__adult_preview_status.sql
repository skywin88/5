-- Bo sung trang thai va metadata clip xem truoc video (/phim18) + loai job worker PREVIEW_ONLY
ALTER TABLE IF EXISTS adult_video
    ADD COLUMN IF NOT EXISTS preview_status VARCHAR(24) NOT NULL DEFAULT 'NONE',
    ADD COLUMN IF NOT EXISTS preview_duration_ms INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS preview_updated_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS preview_webm_url TEXT NOT NULL DEFAULT '';

ALTER TABLE IF EXISTS adult_transcode_job
    ADD COLUMN IF NOT EXISTS job_kind VARCHAR(24) NOT NULL DEFAULT 'FULL_UPLOAD',
    ADD COLUMN IF NOT EXISTS source_url TEXT NOT NULL DEFAULT '';

-- Backfill cac ban ghi da co preview_url san sang
UPDATE adult_video
SET preview_status = 'READY',
    preview_updated_at = COALESCE(preview_updated_at, updated_at, NOW())
WHERE preview_url <> ''
  AND preview_status = 'NONE';

CREATE INDEX IF NOT EXISTS idx_adult_video_preview_status
    ON adult_video (preview_status);

CREATE INDEX IF NOT EXISTS idx_adult_transcode_job_kind_status
    ON adult_transcode_job (job_kind, status, created_at ASC);
