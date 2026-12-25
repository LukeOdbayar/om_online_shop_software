-- Services: the list of what the shop does, and jobs at the customer's place.
-- Finishing a job makes a normal sale (work + parts), so money, debts and stock stay in one place.
-- Money is whole tögrög (bigint).

-- ---------- Service list ----------
CREATE TABLE services (
  id    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name  text   NOT NULL,
  kind  text   NOT NULL DEFAULT 'fixed' CHECK (kind IN ('fixed', 'from', 'unit')), -- one price, starting price, price per item
  price bigint NOT NULL CHECK (price > 0),
  unit  text   NOT NULL DEFAULT '',       -- per what, for kind 'unit': "camera"
  time_text       text    NOT NULL DEFAULT '', -- "1–2 hours"
  warranty_months int     NOT NULL DEFAULT 0 CHECK (warranty_months IN (0, 1, 3, 6, 12)),
  active          boolean NOT NULL DEFAULT true, -- off = not offered now, old jobs keep it
  sort            int     NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid, updated_by uuid, deleted_at timestamptz, version int NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX services_name_uq ON services (lower(name)) WHERE deleted_at IS NULL;
SELECT add_standard_triggers('services');

-- The checklist of a service. Copied to every new job, so changing it never changes old jobs.
CREATE TABLE service_steps (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id uuid NOT NULL REFERENCES services(id),
  sort       int  NOT NULL,
  text       text NOT NULL
);
CREATE INDEX service_steps_service_idx ON service_steps (service_id, sort);

-- ---------- Jobs ----------
CREATE SEQUENCE job_code_seq;
CREATE TABLE jobs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code          text   NOT NULL DEFAULT next_code('J-', 'job_code_seq', 4),
  service_id    uuid   NOT NULL REFERENCES services(id),
  customer_id   uuid   NOT NULL REFERENCES customers(id),
  qty           int    NOT NULL DEFAULT 1 CHECK (qty > 0), -- how many cameras, for 'unit' services
  address       text   NOT NULL DEFAULT '',
  note          text   NOT NULL DEFAULT '',
  scheduled_at  timestamptz NOT NULL,
  assignee_id   uuid   NOT NULL REFERENCES users(id),      -- who goes
  status        text   NOT NULL DEFAULT 'booked' CHECK (status IN ('booked', 'working', 'done', 'cancelled')),
  work_price    bigint NOT NULL CHECK (work_price > 0),    -- without parts
  started_at    timestamptz,
  finished_at   timestamptz,
  sale_id       uuid REFERENCES sales(id),                 -- filled when the job is finished
  cancel_reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid, updated_by uuid, deleted_at timestamptz, version int NOT NULL DEFAULT 1, -- created_by = who booked it
  CHECK ((status = 'done') = (sale_id IS NOT NULL))
);
CREATE UNIQUE INDEX jobs_code_uq       ON jobs (code);
CREATE UNIQUE INDEX jobs_sale_uq       ON jobs (sale_id) WHERE sale_id IS NOT NULL;
CREATE INDEX        jobs_scheduled_idx ON jobs (scheduled_at) WHERE deleted_at IS NULL;
CREATE INDEX        jobs_customer_idx  ON jobs (customer_id)  WHERE deleted_at IS NULL;
CREATE INDEX        jobs_assignee_idx  ON jobs (assignee_id, scheduled_at) WHERE status IN ('booked', 'working');
SELECT add_standard_triggers('jobs');

-- No audit trigger: done_at and done_by already say who ticked it and when.
CREATE TABLE job_checks (
  id      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id  uuid    NOT NULL REFERENCES jobs(id),
  sort    int     NOT NULL,
  text    text    NOT NULL,
  done    boolean NOT NULL DEFAULT false,
  done_at timestamptz,
  done_by uuid REFERENCES users(id)
);
CREATE INDEX job_checks_job_idx ON job_checks (job_id, sort);

-- Parts from stock. The price is the product's sell price when the job is finished.
CREATE TABLE job_parts (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id     uuid NOT NULL REFERENCES jobs(id),
  product_id uuid NOT NULL REFERENCES products(id),
  qty        int  NOT NULL CHECK (qty > 0),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid, updated_by uuid, deleted_at timestamptz, version int NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX job_parts_product_uq ON job_parts (job_id, product_id) WHERE deleted_at IS NULL;
SELECT add_standard_triggers('job_parts');

-- Before and after photos, kept here so the nightly database backup has them too.
CREATE TABLE job_photos (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id       uuid  NOT NULL REFERENCES jobs(id),
  content_type text  NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png')),
  bytes        bytea NOT NULL CHECK (octet_length(bytes) <= 5242880), -- 5 MB
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX job_photos_job_idx ON job_photos (job_id, created_at);

-- ---------- Permissions ----------
INSERT INTO permissions (code, description) VALUES
  ('services:read',  'See services and jobs'),
  ('services:write', 'Book jobs and change the service list'),
  ('services:work',  'Do jobs: start, tick, add parts, finish')
ON CONFLICT (code) DO UPDATE SET description = EXCLUDED.description;

INSERT INTO roles (code, name) VALUES ('installer', 'Installer') ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, p
FROM roles r CROSS JOIN LATERAL unnest(CASE r.code
  WHEN 'installer' THEN ARRAY['services:read', 'services:work']
  ELSE ARRAY['services:read', 'services:write', 'services:work']
END) AS p
WHERE r.code IN ('owner', 'seller', 'installer')
ON CONFLICT DO NOTHING;

-- ---------- The starting list (the website shows these words in Mongolian too) ----------
INSERT INTO services (name, kind, price, unit, time_text, warranty_months, active, sort) VALUES
  ('Camera install',               'unit',   45000, 'camera', '1 hour per camera', 6, true,  1),
  ('Recorder (NVR) setup',         'fixed',  60000, '',       '1–2 hours',         6, true,  2),
  ('Network setup',                'from',   80000, '',       '2–4 hours',         3, true,  3),
  ('Computer repair or cleaning',  'from',   40000, '',       '1–2 days',          1, true,  4),
  ('Windows install',              'fixed',  35000, '',       '2–3 hours',         1, true,  5),
  ('Website for a small business', 'from',  600000, '',       '2–3 weeks',         3, false, 6);

INSERT INTO service_steps (service_id, sort, text)
SELECT s.id, x.sort, x.text
FROM (VALUES
  ('Camera install', ARRAY[
    'Agree with the customer where each camera goes', 'Run the cables', 'Put up the cameras',
    'Connect the power and the recorder', 'Check the picture by day and by night',
    'Set up the app on the customer''s phone', 'Clean up and show the customer']),
  ('Recorder (NVR) setup', ARRAY[
    'Put in the hard disk', 'Connect all cameras', 'Set the date, time and recording', 'Set a strong password',
    'Set up the app on the customer''s phone', 'Play back a recording to test it']),
  ('Network setup', ARRAY[
    'Check the internet line and its speed', 'Choose a place for the router and switch', 'Run and label the cables',
    'Set the Wi-Fi name and password', 'Test the speed in every room', 'Give the customer the passwords']),
  ('Computer repair or cleaning', ARRAY[
    'Ask the customer what is wrong', 'Back up the customer''s files', 'Clean out the dust',
    'Fix or change the broken part', 'Check for viruses', 'Test it for 30 minutes']),
  ('Windows install', ARRAY[
    'Back up the customer''s files', 'Install Windows', 'Install the drivers', 'Install all updates',
    'Install the programs and the Mongolian keyboard', 'Put the files back and test']),
  ('Website for a small business', ARRAY[
    'Agree on the pages, texts and photos', 'Show the design to the customer', 'Build the pages',
    'Test on a phone and a computer', 'Connect the web address', 'Show the customer how to change it'])
) AS list(name, steps)
JOIN services s ON s.name = list.name
CROSS JOIN LATERAL unnest(list.steps) WITH ORDINALITY AS x(text, sort);
