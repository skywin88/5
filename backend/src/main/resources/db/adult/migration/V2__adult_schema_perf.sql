-- Toi uu hieu nang truy van & bo rang buoc NOT NULL cua cot CCCD cu cho /phim18
ALTER TABLE IF EXISTS uploader_application
    ALTER COLUMN id_doc_r2_key SET DEFAULT '',
    ALTER COLUMN id_doc_r2_key DROP NOT NULL,
    ALTER COLUMN selfie_r2_key SET DEFAULT '',
    ALTER COLUMN selfie_r2_key DROP NOT NULL;

-- Covering composite indexes cho catalog va bang xep hang luot xem
CREATE INDEX IF NOT EXISTS idx_adult_video_status_type_pub
    ON adult_video (status, type, published_at DESC);

CREATE INDEX IF NOT EXISTS idx_adult_video_status_views
    ON adult_video (status, view_count DESC);
