-- Khoi tao schema co lap cho phan he Phim 18+ (/phim18)
DO $$ BEGIN
    CREATE EXTENSION IF NOT EXISTS pg_trgm;
    CREATE EXTENSION IF NOT EXISTS unaccent;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- 1. Ho so nguoi dung & tuoi cho /phim18
CREATE TABLE IF NOT EXISTS adult_user_profile (
    user_id            VARCHAR(64) PRIMARY KEY,
    handle             VARCHAR(64) UNIQUE,
    display_name       VARCHAR(80),
    dob                DATE,
    adult_confirmed_at TIMESTAMPTZ,
    uploader_status    VARCHAR(24) NOT NULL DEFAULT 'none',
    trusted_uploader   BOOLEAN NOT NULL DEFAULT FALSE,
    bio                TEXT NOT NULL DEFAULT '',
    avatar_url         TEXT NOT NULL DEFAULT '',
    privacy_json       JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS adult_gate_log (
    id                 BIGSERIAL PRIMARY KEY,
    user_id            VARCHAR(64),
    ip_hash            VARCHAR(128) NOT NULL,
    country_code       VARCHAR(16) NOT NULL DEFAULT '',
    user_agent         VARCHAR(255) NOT NULL DEFAULT '',
    action             VARCHAR(32) NOT NULL,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_adult_gate_log_created_at ON adult_gate_log (created_at DESC);

CREATE TABLE IF NOT EXISTS uploader_application (
    id                 BIGSERIAL PRIMARY KEY,
    user_id            VARCHAR(64) NOT NULL,
    email              VARCHAR(160) NOT NULL,
    full_name          VARCHAR(120) NOT NULL DEFAULT '',
    id_doc_r2_key      TEXT NOT NULL,
    selfie_r2_key      TEXT NOT NULL,
    status             VARCHAR(24) NOT NULL DEFAULT 'pending',
    reviewer_actor     VARCHAR(80),
    reject_reason      TEXT,
    reviewed_at        TIMESTAMPTZ,
    kyc_purge_at       TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_uploader_app_user_status ON uploader_application (user_id, status);

-- 2. Danh muc, the tag & kho video 18+
CREATE TABLE IF NOT EXISTS adult_category (
    slug               VARCHAR(64) PRIMARY KEY,
    name               VARCHAR(120) NOT NULL,
    description        TEXT NOT NULL DEFAULT '',
    sort_order         INT NOT NULL DEFAULT 0,
    enabled            BOOLEAN NOT NULL DEFAULT TRUE,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS adult_tag (
    slug               VARCHAR(64) PRIMARY KEY,
    name               VARCHAR(120) NOT NULL,
    usage_count        BIGINT NOT NULL DEFAULT 0,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS adult_video (
    id                 BIGSERIAL PRIMARY KEY,
    slug               VARCHAR(160) NOT NULL UNIQUE,
    type               VARCHAR(24) NOT NULL,
    title              VARCHAR(255) NOT NULL,
    description        TEXT NOT NULL DEFAULT '',
    category_slug      VARCHAR(64) REFERENCES adult_category(slug) ON UPDATE CASCADE ON DELETE SET NULL,
    uploader_user_id   VARCHAR(64),
    source_kind        VARCHAR(24) NOT NULL DEFAULT 'user_upload',
    status             VARCHAR(32) NOT NULL DEFAULT 'DRAFT',
    duration_sec       INT NOT NULL DEFAULT 0,
    width              INT NOT NULL DEFAULT 0,
    height             INT NOT NULL DEFAULT 0,
    file_size_bytes    BIGINT NOT NULL DEFAULT 0,
    sha256_hash        VARCHAR(64),
    poster_url         TEXT NOT NULL DEFAULT '',
    thumb_url          TEXT NOT NULL DEFAULT '',
    preview_url        TEXT NOT NULL DEFAULT '',
    hls_master_url     TEXT NOT NULL DEFAULT '',
    private_token      VARCHAR(64),
    view_count         BIGINT NOT NULL DEFAULT 0,
    like_count         BIGINT NOT NULL DEFAULT 0,
    dislike_count      BIGINT NOT NULL DEFAULT 0,
    comment_count      BIGINT NOT NULL DEFAULT 0,
    published_at       TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_adult_video_status_pub ON adult_video (status, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_adult_video_type_cat ON adult_video (type, category_slug, status);
CREATE INDEX IF NOT EXISTS idx_adult_video_uploader ON adult_video (uploader_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_adult_video_sha256 ON adult_video (sha256_hash);

DO $$ BEGIN
    CREATE INDEX IF NOT EXISTS idx_adult_video_title_trgm ON adult_video USING GIN (title gin_trgm_ops);
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS adult_video_asset (
    id                 BIGSERIAL PRIMARY KEY,
    video_id           BIGINT NOT NULL REFERENCES adult_video(id) ON DELETE CASCADE,
    asset_kind         VARCHAR(32) NOT NULL,
    r2_key             TEXT NOT NULL,
    content_type       VARCHAR(120) NOT NULL DEFAULT '',
    size_bytes         BIGINT NOT NULL DEFAULT 0,
    visibility         VARCHAR(16) NOT NULL DEFAULT 'private',
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_adult_video_asset_video ON adult_video_asset (video_id, asset_kind);

CREATE TABLE IF NOT EXISTS adult_video_tag (
    video_id           BIGINT NOT NULL REFERENCES adult_video(id) ON DELETE CASCADE,
    tag_slug           VARCHAR(64) NOT NULL REFERENCES adult_tag(slug) ON UPDATE CASCADE ON DELETE CASCADE,
    PRIMARY KEY (video_id, tag_slug)
);

-- 3. Kiem duyet, hash chan & bao cao vi pham
CREATE TABLE IF NOT EXISTS moderation_review (
    id                 BIGSERIAL PRIMARY KEY,
    video_id           BIGINT NOT NULL REFERENCES adult_video(id) ON DELETE CASCADE,
    reviewer_actor     VARCHAR(80) NOT NULL,
    decision           VARCHAR(32) NOT NULL,
    reason             TEXT NOT NULL DEFAULT '',
    notes              TEXT NOT NULL DEFAULT '',
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_mod_review_video ON moderation_review (video_id, created_at DESC);

CREATE TABLE IF NOT EXISTS blocked_hash (
    sha256_hash        VARCHAR(64) PRIMARY KEY,
    reason             TEXT NOT NULL DEFAULT '',
    added_by           VARCHAR(80) NOT NULL DEFAULT 'system',
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS banned_term (
    id                 BIGSERIAL PRIMARY KEY,
    term               VARCHAR(160) NOT NULL UNIQUE,
    match_mode         VARCHAR(24) NOT NULL DEFAULT 'contains',
    severity           VARCHAR(24) NOT NULL DEFAULT 'block',
    added_by           VARCHAR(80) NOT NULL DEFAULT 'system',
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS adult_report (
    id                 BIGSERIAL PRIMARY KEY,
    target_type        VARCHAR(24) NOT NULL,
    target_id          VARCHAR(64) NOT NULL,
    reporter_user_id   VARCHAR(64),
    reason_code        VARCHAR(48) NOT NULL,
    detail             TEXT NOT NULL DEFAULT '',
    status             VARCHAR(24) NOT NULL DEFAULT 'open',
    resolved_by        VARCHAR(80),
    resolved_at        TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_adult_report_status ON adult_report (status, created_at DESC);

CREATE TABLE IF NOT EXISTS takedown_request (
    id                 BIGSERIAL PRIMARY KEY,
    video_id           BIGINT REFERENCES adult_video(id) ON DELETE SET NULL,
    requester_name     VARCHAR(160) NOT NULL DEFAULT '',
    requester_email    VARCHAR(160) NOT NULL DEFAULT '',
    claim_type         VARCHAR(32) NOT NULL,
    evidence_url       TEXT NOT NULL DEFAULT '',
    description        TEXT NOT NULL DEFAULT '',
    status             VARCHAR(24) NOT NULL DEFAULT 'open',
    handled_by         VARCHAR(80),
    handled_at         TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Tuong tac, lich su xem, playlist, binh luan & thong ke
CREATE TABLE IF NOT EXISTS adult_video_reaction (
    video_id           BIGINT NOT NULL REFERENCES adult_video(id) ON DELETE CASCADE,
    user_id            VARCHAR(64) NOT NULL,
    reaction           VARCHAR(16) NOT NULL,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (video_id, user_id)
);

CREATE TABLE IF NOT EXISTS adult_watch_history (
    user_id            VARCHAR(64) NOT NULL,
    video_id           BIGINT NOT NULL REFERENCES adult_video(id) ON DELETE CASCADE,
    position_sec       INT NOT NULL DEFAULT 0,
    duration_sec       INT NOT NULL DEFAULT 0,
    last_watched_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, video_id)
);
CREATE INDEX IF NOT EXISTS idx_adult_watch_history_recent ON adult_watch_history (user_id, last_watched_at DESC);

CREATE TABLE IF NOT EXISTS adult_playlist (
    id                 BIGSERIAL PRIMARY KEY,
    user_id            VARCHAR(64) NOT NULL,
    name               VARCHAR(120) NOT NULL,
    visibility         VARCHAR(16) NOT NULL DEFAULT 'private',
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_adult_playlist_user ON adult_playlist (user_id);

CREATE TABLE IF NOT EXISTS adult_playlist_item (
    playlist_id        BIGINT NOT NULL REFERENCES adult_playlist(id) ON DELETE CASCADE,
    video_id           BIGINT NOT NULL REFERENCES adult_video(id) ON DELETE CASCADE,
    sort_order         INT NOT NULL DEFAULT 0,
    added_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (playlist_id, video_id)
);

CREATE TABLE IF NOT EXISTS adult_comment (
    id                 BIGSERIAL PRIMARY KEY,
    video_id           BIGINT NOT NULL REFERENCES adult_video(id) ON DELETE CASCADE,
    user_id            VARCHAR(64) NOT NULL,
    parent_id          BIGINT REFERENCES adult_comment(id) ON DELETE CASCADE,
    body               TEXT NOT NULL,
    status             VARCHAR(24) NOT NULL DEFAULT 'visible',
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_adult_comment_video ON adult_comment (video_id, created_at DESC);

CREATE TABLE IF NOT EXISTS adult_view_event (
    id                 BIGSERIAL PRIMARY KEY,
    video_id           BIGINT NOT NULL REFERENCES adult_video(id) ON DELETE CASCADE,
    user_id            VARCHAR(64),
    session_hash       VARCHAR(128) NOT NULL,
    watched_sec        INT NOT NULL DEFAULT 0,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_adult_view_event_video_time ON adult_view_event (video_id, created_at DESC);

CREATE TABLE IF NOT EXISTS adult_daily_video_stat (
    stat_date          DATE NOT NULL,
    video_id           BIGINT NOT NULL REFERENCES adult_video(id) ON DELETE CASCADE,
    views              BIGINT NOT NULL DEFAULT 0,
    unique_viewers     BIGINT NOT NULL DEFAULT 0,
    likes              BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (stat_date, video_id)
);

-- 5. Xa hoi toan site & phong xem chung 18+
CREATE TABLE IF NOT EXISTS social_friendship (
    requester_id       VARCHAR(64) NOT NULL,
    addressee_id       VARCHAR(64) NOT NULL,
    status             VARCHAR(24) NOT NULL DEFAULT 'pending',
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (requester_id, addressee_id)
);
CREATE INDEX IF NOT EXISTS idx_social_friendship_addressee ON social_friendship (addressee_id, status);

CREATE TABLE IF NOT EXISTS social_block (
    blocker_id         VARCHAR(64) NOT NULL,
    blocked_id         VARCHAR(64) NOT NULL,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (blocker_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS social_notification (
    id                 BIGSERIAL PRIMARY KEY,
    user_id            VARCHAR(64) NOT NULL,
    kind               VARCHAR(32) NOT NULL,
    title              VARCHAR(160) NOT NULL,
    body               TEXT NOT NULL DEFAULT '',
    link_url           TEXT NOT NULL DEFAULT '',
    read_at            TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_social_notif_user ON social_notification (user_id, read_at, created_at DESC);

CREATE TABLE IF NOT EXISTS social_dm_message (
    id                 BIGSERIAL PRIMARY KEY,
    sender_id          VARCHAR(64) NOT NULL,
    recipient_id       VARCHAR(64) NOT NULL,
    body               TEXT NOT NULL,
    read_at            TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_social_dm_pair ON social_dm_message (sender_id, recipient_id, created_at DESC);

CREATE TABLE IF NOT EXISTS community_message_adult (
    id                 BIGSERIAL PRIMARY KEY,
    user_id            VARCHAR(64) NOT NULL,
    room_channel       VARCHAR(32) NOT NULL DEFAULT 'general',
    body               TEXT NOT NULL,
    reply_to_id        BIGINT,
    status             VARCHAR(24) NOT NULL DEFAULT 'visible',
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_community_msg_adult_time ON community_message_adult (room_channel, created_at DESC);

CREATE TABLE IF NOT EXISTS adult_watch_room_log (
    id                 BIGSERIAL PRIMARY KEY,
    room_code          VARCHAR(32) NOT NULL,
    host_user_id       VARCHAR(64),
    video_id           BIGINT REFERENCES adult_video(id) ON DELETE SET NULL,
    max_members        INT NOT NULL DEFAULT 5,
    event_type         VARCHAR(32) NOT NULL,
    detail_json        JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_adult_room_log_code ON adult_watch_room_log (room_code, created_at DESC);

-- 6. Bang xep hang nguoi dong gop & quang cao / banner / thong bao / cai dat / worker
CREATE TABLE IF NOT EXISTS contributor_score (
    user_id            VARCHAR(64) PRIMARY KEY,
    uploads_approved   INT NOT NULL DEFAULT 0,
    total_views        BIGINT NOT NULL DEFAULT 0,
    total_likes        BIGINT NOT NULL DEFAULT 0,
    penalties          INT NOT NULL DEFAULT 0,
    score              BIGINT NOT NULL DEFAULT 0,
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_contributor_score_rank ON contributor_score (score DESC);

CREATE TABLE IF NOT EXISTS contributor_ledger (
    id                 BIGSERIAL PRIMARY KEY,
    user_id            VARCHAR(64) NOT NULL,
    reason_code        VARCHAR(32) NOT NULL,
    delta_points       INT NOT NULL,
    ref_video_id       BIGINT REFERENCES adult_video(id) ON DELETE SET NULL,
    note               TEXT NOT NULL DEFAULT '',
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_contributor_ledger_user ON contributor_ledger (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS adult_ad_event (
    id                 BIGSERIAL PRIMARY KEY,
    placement          VARCHAR(64) NOT NULL,
    ad_id              VARCHAR(64) NOT NULL,
    event_type         VARCHAR(24) NOT NULL,
    ip_hash            VARCHAR(128) NOT NULL DEFAULT '',
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_adult_ad_event_time ON adult_ad_event (created_at DESC);

CREATE TABLE IF NOT EXISTS adult_hero_banner (
    id                 BIGSERIAL PRIMARY KEY,
    title              VARCHAR(160) NOT NULL,
    subtitle           VARCHAR(255) NOT NULL DEFAULT '',
    video_id           BIGINT REFERENCES adult_video(id) ON DELETE SET NULL,
    image_url          TEXT NOT NULL DEFAULT '',
    target_url         TEXT NOT NULL DEFAULT '',
    sort_order         INT NOT NULL DEFAULT 0,
    enabled            BOOLEAN NOT NULL DEFAULT TRUE,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS adult_announcement (
    id                 BIGSERIAL PRIMARY KEY,
    title              VARCHAR(160) NOT NULL,
    content            TEXT NOT NULL,
    severity           VARCHAR(24) NOT NULL DEFAULT 'info',
    enabled            BOOLEAN NOT NULL DEFAULT TRUE,
    starts_at          TIMESTAMPTZ,
    ends_at            TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS adult_site_setting (
    setting_key        VARCHAR(120) PRIMARY KEY,
    setting_value      TEXT NOT NULL,
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS adult_transcode_job (
    id                 BIGSERIAL PRIMARY KEY,
    video_id           BIGINT NOT NULL REFERENCES adult_video(id) ON DELETE CASCADE,
    raw_r2_key         TEXT NOT NULL,
    output_r2_prefix   TEXT NOT NULL,
    status             VARCHAR(24) NOT NULL DEFAULT 'queued',
    attempts           INT NOT NULL DEFAULT 0,
    worker_id          VARCHAR(80),
    error_message      TEXT,
    started_at         TIMESTAMPTZ,
    finished_at        TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_adult_transcode_status ON adult_transcode_job (status, created_at ASC);

-- 7. Du lieu mac dinh (idempotent)
INSERT INTO adult_category (slug, name, description, sort_order, enabled) VALUES
    ('clip-ngan', 'Clip Ngắn', 'Video ngắn dọc và ngang 18+', 1, TRUE),
    ('phim-18', 'Phim 18+', 'Phim người lớn chọn lọc', 2, TRUE),
    ('hentai', 'Hentai', 'Hoạt hình người lớn 2D/3D', 3, TRUE),
    ('chau-au', 'Châu Âu', 'Nội dung 18+ Âu Mỹ', 4, TRUE),
    ('nhat-ban', 'Nhật Bản', 'Nội dung 18+ Nhật Bản', 5, TRUE),
    ('viet-nam', 'Việt Nam', 'Nội dung 18+ Việt Nam', 6, TRUE)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO adult_site_setting (setting_key, setting_value) VALUES
    ('adult.enabled', 'false'),
    ('adult.approval.mode', 'manual_all'),
    ('adult.rooms.maxMembers', '5'),
    ('adult.neutralExitUrl', '/phimhay'),
    ('adult.gateCookieTtlDays', '30'),
    ('adult.reviewEtaHours', '24-72'),
    ('adult.kycRetentionDays', '30'),
    ('adult.quickExitEscEnabled', 'true')
ON CONFLICT (setting_key) DO NOTHING;
