-- HOSCO Portail — schéma initial
-- Conventions : snake_case, uuid partout, horodatage timestamptz, organisation (établissement) sur chaque donnée métier.

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ─────────────────────────────── Établissements ───────────────────────────────
CREATE TABLE organizations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  slug        text NOT NULL UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ─────────────────────────────── Authentification (Better Auth) ───────────────
CREATE TABLE users (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                text NOT NULL,
  email               text NOT NULL UNIQUE,
  email_verified      boolean NOT NULL DEFAULT false,
  image               text,
  role                text NOT NULL DEFAULT 'patient'
                      CHECK (role IN ('patient','practitioner','secretary','admin')),
  organization_id     uuid REFERENCES organizations(id),
  two_factor_enabled  boolean NOT NULL DEFAULT false,
  active              boolean NOT NULL DEFAULT true,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CHECK (role = 'patient' OR organization_id IS NOT NULL)
);

CREATE TABLE sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token       text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  ip_address  text,
  user_agent  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions(user_id);

CREATE TABLE accounts (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id                text NOT NULL,
  provider_id               text NOT NULL,
  access_token              text,
  refresh_token             text,
  id_token                  text,
  access_token_expires_at   timestamptz,
  refresh_token_expires_at  timestamptz,
  scope                     text,
  password                  text,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX accounts_user_idx ON accounts(user_id);

CREATE TABLE verifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identifier  text NOT NULL,
  value       text NOT NULL,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verifications_identifier_idx ON verifications(identifier);

CREATE TABLE two_factors (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  secret                     text NOT NULL,
  backup_codes               text NOT NULL,
  verified                   boolean DEFAULT true,
  failed_verification_count  integer DEFAULT 0,
  locked_until               timestamptz
);
CREATE INDEX two_factors_user_idx ON two_factors(user_id);
CREATE INDEX two_factors_secret_idx ON two_factors(secret);

CREATE TABLE rate_limits (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key           text NOT NULL UNIQUE,
  count         integer NOT NULL,
  last_request  bigint NOT NULL
);

-- ─────────────────────────────── Référentiel médical ──────────────────────────
CREATE TABLE medical_services (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES organizations(id),
  name             text NOT NULL,
  slug             text NOT NULL,
  bookable         boolean NOT NULL DEFAULT true,
  active           boolean NOT NULL DEFAULT true,
  UNIQUE (organization_id, slug)
);

CREATE TABLE practitioners (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES organizations(id),
  user_id          uuid NOT NULL UNIQUE REFERENCES users(id),
  service_id       uuid NOT NULL REFERENCES medical_services(id),
  title            text NOT NULL DEFAULT 'Dr',
  specialty        text NOT NULL,
  can_validate     boolean NOT NULL DEFAULT false,
  slot_minutes     integer NOT NULL DEFAULT 30 CHECK (slot_minutes BETWEEN 10 AND 120),
  active           boolean NOT NULL DEFAULT true
);
CREATE INDEX practitioners_service_idx ON practitioners(service_id);

-- Disponibilités hebdomadaires (gérées par le praticien ou le secrétariat)
CREATE TABLE practitioner_availabilities (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  practitioner_id  uuid NOT NULL REFERENCES practitioners(id) ON DELETE CASCADE,
  weekday          smallint NOT NULL CHECK (weekday BETWEEN 1 AND 7), -- ISO : 1 = lundi
  start_time       time NOT NULL,
  end_time         time NOT NULL,
  CHECK (end_time > start_time)
);
CREATE INDEX availabilities_practitioner_idx ON practitioner_availabilities(practitioner_id, weekday);

-- ─────────────────────────────── Patients ─────────────────────────────────────
CREATE TABLE patients (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id       uuid NOT NULL REFERENCES organizations(id),
  ipp                   text NOT NULL,
  last_name             text NOT NULL,
  first_name            text NOT NULL,
  birth_date            date NOT NULL,
  sex                   text CHECK (sex IN ('F','M')),
  phone                 text,
  email                 text,
  user_id               uuid UNIQUE REFERENCES users(id),
  identity_document     text,
  identity_verified_at  timestamptz,
  created_by            uuid REFERENCES users(id),
  created_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, ipp)
);
CREATE INDEX patients_name_idx ON patients(organization_id, lower(last_name), lower(first_name));

CREATE TABLE patient_profiles (
  patient_id               uuid PRIMARY KEY REFERENCES patients(id) ON DELETE CASCADE,
  address                  text,
  emergency_contact_name   text,
  emergency_contact_phone  text,
  insurer                  text,
  updated_at               timestamptz NOT NULL DEFAULT now()
);

-- Invitations à activer l'espace patient (code à usage unique, haché)
CREATE TABLE patient_invitations (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id   uuid NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  code_hash    text NOT NULL UNIQUE,
  email        text NOT NULL,
  expires_at   timestamptz NOT NULL,
  used_at      timestamptz,
  revoked_at   timestamptz,
  attempts     integer NOT NULL DEFAULT 0,
  created_by   uuid NOT NULL REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX invitations_patient_idx ON patient_invitations(patient_id);

-- Droits d'accès d'un professionnel à un patient
CREATE TABLE patient_access_grants (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES organizations(id),
  patient_id       uuid NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  practitioner_id  uuid NOT NULL REFERENCES practitioners(id),
  reason           text NOT NULL CHECK (reason IN ('appointment','care_team','delegation','emergency')),
  granted_by       uuid REFERENCES users(id),
  starts_at        timestamptz NOT NULL DEFAULT now(),
  expires_at       timestamptz,
  revoked_at       timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX grants_lookup_idx ON patient_access_grants(practitioner_id, patient_id) WHERE revoked_at IS NULL;

CREATE TABLE consents (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id   uuid NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  type         text NOT NULL CHECK (type IN ('portal_terms','data_processing','admission','messaging')),
  version      text NOT NULL,
  accepted_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at   timestamptz,
  ip_address   text
);
CREATE INDEX consents_patient_idx ON consents(patient_id);

-- ─────────────────────────────── Rendez-vous ──────────────────────────────────
CREATE TABLE appointments (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id      uuid NOT NULL REFERENCES organizations(id),
  patient_id           uuid NOT NULL REFERENCES patients(id),
  practitioner_id      uuid NOT NULL REFERENCES practitioners(id),
  service_id           uuid NOT NULL REFERENCES medical_services(id),
  starts_at            timestamptz NOT NULL,
  ends_at              timestamptz NOT NULL,
  status               text NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending','confirmed','cancelled','rescheduled','completed','no_show')),
  reason               text CHECK (char_length(reason) <= 200),
  rescheduled_from_id  uuid REFERENCES appointments(id),
  created_by           uuid NOT NULL REFERENCES users(id),
  updated_by           uuid REFERENCES users(id),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  -- Anti double réservation : un professionnel ne peut avoir deux créneaux actifs qui se chevauchent.
  CONSTRAINT appointments_no_practitioner_overlap EXCLUDE USING gist (
    practitioner_id WITH =, tstzrange(starts_at, ends_at) WITH &&
  ) WHERE (status IN ('pending','confirmed')),
  -- Un patient ne peut pas être à deux endroits en même temps.
  CONSTRAINT appointments_no_patient_overlap EXCLUDE USING gist (
    patient_id WITH =, tstzrange(starts_at, ends_at) WITH &&
  ) WHERE (status IN ('pending','confirmed'))
);
CREATE INDEX appointments_patient_idx ON appointments(patient_id, starts_at DESC);
CREATE INDEX appointments_practitioner_idx ON appointments(practitioner_id, starts_at);

-- ─────────────────────────────── Dossier médical ──────────────────────────────
CREATE TABLE medical_encounters (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL REFERENCES organizations(id),
  patient_id        uuid NOT NULL REFERENCES patients(id),
  practitioner_id   uuid NOT NULL REFERENCES practitioners(id),
  appointment_id    uuid UNIQUE REFERENCES appointments(id),
  encounter_at      timestamptz NOT NULL DEFAULT now(),
  vitals_enc        text,   -- chiffré (AES-256-GCM)
  notes_enc         text,   -- chiffré
  conclusion_enc    text,   -- chiffré
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX encounters_patient_idx ON medical_encounters(patient_id, encounter_at DESC);

CREATE TABLE medical_documents (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL REFERENCES organizations(id),
  patient_id        uuid NOT NULL REFERENCES patients(id),
  encounter_id      uuid REFERENCES medical_encounters(id),
  category          text NOT NULL CHECK (category IN ('report','lab_result','imaging','prescription','other')),
  title             text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 200),
  status            text NOT NULL DEFAULT 'draft'
                    CHECK (status IN ('draft','pending_validation','validated','published','archived')),
  storage_key       text NOT NULL UNIQUE,
  mime_type         text NOT NULL CHECK (mime_type IN ('application/pdf','image/jpeg','image/png')),
  size_bytes        integer NOT NULL CHECK (size_bytes > 0),
  sha256            text NOT NULL,
  created_by        uuid NOT NULL REFERENCES users(id),
  validated_by      uuid REFERENCES users(id),
  validated_at      timestamptz,
  published_at      timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  -- Règle non négociable : jamais de publication sans validation.
  CONSTRAINT documents_published_requires_validation
    CHECK (status NOT IN ('validated','published') OR (validated_by IS NOT NULL AND validated_at IS NOT NULL)),
  CONSTRAINT documents_published_has_date
    CHECK (status <> 'published' OR published_at IS NOT NULL)
);
CREATE INDEX documents_patient_idx ON medical_documents(patient_id, status, created_at DESC);

CREATE TABLE lab_results (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL REFERENCES organizations(id),
  patient_id        uuid NOT NULL REFERENCES patients(id),
  document_id       uuid REFERENCES medical_documents(id),
  test_name         text NOT NULL,
  value_enc         text NOT NULL,  -- chiffré
  unit              text,
  reference_range   text,
  status            text NOT NULL DEFAULT 'pending_validation'
                    CHECK (status IN ('pending_validation','validated','published')),
  collected_at      timestamptz NOT NULL DEFAULT now(),
  entered_by        uuid NOT NULL REFERENCES users(id),
  validated_by      uuid REFERENCES users(id),
  validated_at      timestamptz,
  published_at      timestamptz,
  CONSTRAINT lab_published_requires_validation
    CHECK (status = 'pending_validation' OR (validated_by IS NOT NULL AND validated_at IS NOT NULL))
);
CREATE INDEX lab_results_patient_idx ON lab_results(patient_id, status);

CREATE TABLE prescriptions (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL REFERENCES organizations(id),
  patient_id        uuid NOT NULL REFERENCES patients(id),
  practitioner_id   uuid NOT NULL REFERENCES practitioners(id),
  encounter_id      uuid REFERENCES medical_encounters(id),
  document_id       uuid NOT NULL UNIQUE REFERENCES medical_documents(id),
  issued_at         timestamptz NOT NULL DEFAULT now(),
  valid_until       date,
  status            text NOT NULL DEFAULT 'active' CHECK (status IN ('active','expired','cancelled'))
);
CREATE INDEX prescriptions_patient_idx ON prescriptions(patient_id);

-- ─────────────────────────────── Facturation ──────────────────────────────────
CREATE TABLE invoices (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES organizations(id),
  patient_id       uuid NOT NULL REFERENCES patients(id),
  number           text NOT NULL,
  label            text NOT NULL,
  amount_xof       integer NOT NULL CHECK (amount_xof > 0),
  status           text NOT NULL DEFAULT 'issued' CHECK (status IN ('issued','paid','cancelled')),
  issued_at        timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NOT NULL REFERENCES users(id),
  UNIQUE (organization_id, number)
);
CREATE INDEX invoices_patient_idx ON invoices(patient_id, issued_at DESC);

CREATE TABLE payments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id   uuid NOT NULL REFERENCES invoices(id),
  amount_xof   integer NOT NULL CHECK (amount_xof > 0),
  method       text NOT NULL CHECK (method IN ('cash','mobile_money','card','other')),
  reference    text,
  received_by  uuid NOT NULL REFERENCES users(id),
  paid_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payments_invoice_idx ON payments(invoice_id);

-- ─────────────────────────────── Communication ────────────────────────────────
-- Les notifications ne contiennent jamais d'information médicale (titre générique).
CREATE TABLE notifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type        text NOT NULL,
  title       text NOT NULL,
  link        text,
  read_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications(user_id, created_at DESC);

CREATE TABLE conversations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES organizations(id),
  patient_id       uuid NOT NULL REFERENCES patients(id),
  practitioner_id  uuid REFERENCES practitioners(id),   -- NULL = secrétariat
  subject          text NOT NULL CHECK (char_length(subject) BETWEEN 3 AND 120),
  closed_at        timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX conversations_patient_idx ON conversations(patient_id);

CREATE TABLE messages (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id  uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_user_id   uuid NOT NULL REFERENCES users(id),
  body_enc         text NOT NULL,  -- chiffré
  read_at          timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_conversation_idx ON messages(conversation_id, created_at);

CREATE TABLE admission_requests (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id          uuid NOT NULL REFERENCES organizations(id),
  patient_id               uuid NOT NULL REFERENCES patients(id),
  service_id               uuid NOT NULL REFERENCES medical_services(id),
  planned_date             date NOT NULL,
  emergency_contact_name   text,
  emergency_contact_phone  text,
  insurer                  text,
  status                   text NOT NULL DEFAULT 'submitted'
                           CHECK (status IN ('submitted','needs_info','accepted','rejected')),
  review_note              text,
  reviewed_by              uuid REFERENCES users(id),
  reviewed_at              timestamptz,
  created_at               timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admissions_org_status_idx ON admission_requests(organization_id, status);

-- ─────────────────────────────── Administration ───────────────────────────────
CREATE TABLE feature_flags (
  key          text PRIMARY KEY,
  enabled      boolean NOT NULL DEFAULT false,
  locked       boolean NOT NULL DEFAULT false,  -- verrouillé : prérequis non satisfaits
  description  text NOT NULL,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT (locked AND enabled))
);

-- Paramètres configurables (ex. politique de conservation : retention.*)
CREATE TABLE settings (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_by  uuid REFERENCES users(id),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE incidents (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES organizations(id),
  title            text NOT NULL,
  severity         text NOT NULL CHECK (severity IN ('low','medium','high','critical')),
  status           text NOT NULL DEFAULT 'open' CHECK (status IN ('open','investigating','resolved')),
  created_by       uuid NOT NULL REFERENCES users(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  resolved_at      timestamptz
);

-- Journal d'audit : ajout seul. Aucune donnée médicale dans metadata.
CREATE TABLE audit_logs (
  id               bigserial PRIMARY KEY,
  organization_id  uuid REFERENCES organizations(id),
  actor_user_id    uuid REFERENCES users(id),
  actor_role       text,
  action           text NOT NULL,
  resource_type    text NOT NULL,
  resource_id      text,
  patient_id       uuid,
  outcome          text NOT NULL CHECK (outcome IN ('success','denied','error')),
  ip_address       text,
  user_agent       text,
  metadata         jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_created_idx ON audit_logs(created_at DESC);
CREATE INDEX audit_logs_patient_idx ON audit_logs(patient_id, created_at DESC);

CREATE FUNCTION audit_logs_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs est en ajout seul';
END $$;
CREATE TRIGGER audit_logs_no_update BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION audit_logs_immutable();
