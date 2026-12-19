CREATE TABLE IF NOT EXISTS local_videos (
  id uuid PRIMARY KEY,
  scope text NOT NULL CHECK (scope IN ('events','news','pages')),
  mime text NOT NULL CHECK (mime IN ('video/mp4','video/webm')),
  content bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE community_posts ADD COLUMN IF NOT EXISTS video_id uuid REFERENCES local_videos(id);
