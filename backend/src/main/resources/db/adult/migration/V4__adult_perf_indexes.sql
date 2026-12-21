-- Bo sung composite index cho thong ke ngay, tin nhan chua doc, ban be, binh luan va yeu cau go bo
CREATE INDEX IF NOT EXISTS idx_adult_daily_stat_video_date
    ON adult_daily_video_stat (video_id, stat_date DESC);

CREATE INDEX IF NOT EXISTS idx_social_dm_unread_inbox
    ON social_dm_message (recipient_id, read_at, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_social_friendship_requester
    ON social_friendship (requester_id, status);

CREATE INDEX IF NOT EXISTS idx_adult_comment_video_status_created
    ON adult_comment (video_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_takedown_status_created
    ON takedown_request (status, created_at DESC);
