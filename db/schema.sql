CREATE TABLE IF NOT EXISTS contact_messages (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
    email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254),
    topic text NOT NULL CHECK (topic IN ('General question', 'Volunteering', 'Community programs')),
    message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 2000),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS membership_applications (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    first_name varchar(80) NOT NULL CHECK (btrim(first_name) <> ''),
    middle_name varchar(80),
    last_name varchar(80) NOT NULL CHECK (btrim(last_name) <> ''),
    gender varchar(60),
    marital_status varchar(60),
    street_address varchar(180) CHECK (btrim(street_address) <> ''),
    city varchar(80) NOT NULL CHECK (btrim(city) <> ''),
    state varchar(60) NOT NULL CHECK (btrim(state) <> ''),
    zip varchar(10) NOT NULL CHECK (btrim(zip) <> ''),
    cell varchar(32) NOT NULL CHECK (btrim(cell) <> ''),
    home_phone varchar(32),
    email varchar(254),
    spouse_first_name varchar(80),
    spouse_middle_name varchar(80),
    spouse_last_name varchar(80),
    spouse_cell varchar(32),
    spouse_email varchar(254),
    membership_fee varchar(60),
    payment_method varchar(20),
    created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE membership_applications ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'Pending'
    CHECK (status IN ('Pending','Active','Inactive','Declined'));

ALTER TABLE membership_applications ALTER COLUMN street_address DROP NOT NULL;
ALTER TABLE membership_applications ADD COLUMN IF NOT EXISTS member_since date;
ALTER TABLE membership_applications ADD COLUMN IF NOT EXISTS dues_by_year jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE membership_applications ADD COLUMN IF NOT EXISTS note text;

CREATE TABLE IF NOT EXISTS community_posts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('events', 'news')),
  title text NOT NULL,
  summary text NOT NULL,
  body text NOT NULL,
  image_url text,
  published_at timestamptz,
  starts_at timestamptz,
  ends_at timestamptz,
  location text,
  CHECK (kind <> 'events' OR (starts_at IS NOT NULL AND location IS NOT NULL)),
  CHECK (ends_at IS NULL OR ends_at > starts_at)
);

ALTER TABLE community_posts ADD COLUMN IF NOT EXISTS photo bytea;
ALTER TABLE community_posts ADD COLUMN IF NOT EXISTS photo_alt text;
ALTER TABLE community_posts ADD COLUMN IF NOT EXISTS photo_position text NOT NULL DEFAULT 'right'
  CHECK (photo_position IN ('right','left','top'));
ALTER TABLE community_posts ADD COLUMN IF NOT EXISTS facebook_url text;
ALTER TABLE community_posts ADD COLUMN IF NOT EXISTS facebook_label text;
ALTER TABLE community_posts ADD COLUMN IF NOT EXISTS video_id uuid;
CREATE TABLE IF NOT EXISTS administrators (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text UNIQUE NOT NULL,
  password_hash text NOT NULL
);
CREATE TABLE IF NOT EXISTS site_pages (
  name text PRIMARY KEY,
  live jsonb NOT NULL,
  draft jsonb,
  publish_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  CHECK (publish_at IS NULL OR draft IS NOT NULL)
);
CREATE TABLE IF NOT EXISTS page_images (
  id uuid PRIMARY KEY,
  photo bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE membership_applications
  ADD COLUMN IF NOT EXISTS review_history jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS resolved boolean NOT NULL DEFAULT false;
