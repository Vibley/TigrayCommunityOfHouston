-- Apply once to existing databases before deploying the event editor.
BEGIN;
ALTER TABLE community_posts ADD COLUMN IF NOT EXISTS facebook_url text;
ALTER TABLE community_posts ADD COLUMN IF NOT EXISTS facebook_label text;
UPDATE community_posts
SET facebook_url='https://www.facebook.com/HoustonTigrayCommunity/videos/press-release-waela-2027-houston-tx/2277298286152397/',
    facebook_label='Watch the Press Release on Facebook'
WHERE kind='events' AND lower(translate(title,'''’',''))='waela 2027'
  AND facebook_url IS NULL AND facebook_label IS NULL;
COMMIT;
