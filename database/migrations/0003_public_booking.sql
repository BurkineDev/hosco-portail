-- Prise de rendez-vous publique (sans compte).
-- Un dossier « provisoire » porte le rendez-vous en attendant que le secrétariat le rattache à un dossier existant
-- ou le valide comme nouveau dossier. Le créneau est ainsi protégé par la même contrainte d'exclusion.

ALTER TABLE patients ADD COLUMN provisional boolean NOT NULL DEFAULT false;
CREATE INDEX patients_provisional_idx ON patients(organization_id) WHERE provisional;

CREATE TABLE appointment_requests (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id      uuid NOT NULL REFERENCES organizations(id),
  appointment_id       uuid NOT NULL UNIQUE REFERENCES appointments(id),
  provisional_patient_id uuid REFERENCES patients(id) ON DELETE SET NULL,
  last_name            text NOT NULL,
  first_name           text NOT NULL,
  birth_date           date NOT NULL,
  phone                text NOT NULL,
  email                text,
  status               text NOT NULL DEFAULT 'submitted'
                       CHECK (status IN ('awaiting_verification','submitted','linked','rejected','expired')),
  code_hash            text,
  code_attempts        integer NOT NULL DEFAULT 0,
  code_expires_at      timestamptz,
  linked_patient_id    uuid REFERENCES patients(id),
  handled_by           uuid REFERENCES users(id),
  handled_at           timestamptz,
  ip_address           text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'awaiting_verification' OR (email IS NOT NULL AND code_hash IS NOT NULL))
);
CREATE INDEX appointment_requests_status_idx ON appointment_requests(organization_id, status, created_at DESC);
CREATE INDEX appointment_requests_phone_idx ON appointment_requests(phone) WHERE status IN ('awaiting_verification','submitted');

INSERT INTO feature_flags(key, enabled, locked, description)
VALUES ('public_booking', true, false, 'Prise de rendez-vous sans compte (site public)')
ON CONFLICT (key) DO NOTHING;

-- Une demande publique n'a pas d'utilisateur créateur.
ALTER TABLE appointments ALTER COLUMN created_by DROP NOT NULL;
