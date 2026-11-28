// Schéma Drizzle — miroir de database/migrations/*.sql (les migrations SQL font foi).
import {
  pgTable, uuid, text, boolean, timestamp, integer, smallint, time, date, jsonb, bigserial, bigint,
} from 'drizzle-orm/pg-core';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const organizations = pgTable('organizations', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  slug: text('slug').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

// ── Better Auth (les clés TS suivent les noms de champs attendus par Better Auth)
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  role: text('role').notNull().default('patient'),
  organizationId: uuid('organization_id'),
  twoFactorEnabled: boolean('two_factor_enabled').notNull().default(false),
  active: boolean('active').notNull().default(true),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const sessions = pgTable('sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  token: text('token').notNull(),
  expiresAt: ts('expires_at').notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const accounts = pgTable('accounts', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: ts('access_token_expires_at'),
  refreshTokenExpiresAt: ts('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const verifications = pgTable('verifications', {
  id: uuid('id').primaryKey().defaultRandom(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: ts('expires_at').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const twoFactors = pgTable('two_factors', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  secret: text('secret').notNull(),
  backupCodes: text('backup_codes').notNull(),
  verified: boolean('verified').default(true),
  failedVerificationCount: integer('failed_verification_count').default(0),
  lockedUntil: ts('locked_until'),
});

export const rateLimits = pgTable('rate_limits', {
  id: uuid('id').primaryKey().defaultRandom(),
  key: text('key').notNull(),
  count: integer('count').notNull(),
  lastRequest: bigint('last_request', { mode: 'number' }).notNull(),
});

// ── Référentiel
export const medicalServices = pgTable('medical_services', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull(),
  name: text('name').notNull(),
  slug: text('slug').notNull(),
  bookable: boolean('bookable').notNull().default(true),
  active: boolean('active').notNull().default(true),
});

export const practitioners = pgTable('practitioners', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull(),
  userId: uuid('user_id').notNull(),
  serviceId: uuid('service_id').notNull(),
  title: text('title').notNull().default('Dr'),
  specialty: text('specialty').notNull(),
  canValidate: boolean('can_validate').notNull().default(false),
  slotMinutes: integer('slot_minutes').notNull().default(30),
  active: boolean('active').notNull().default(true),
});

export const practitionerAvailabilities = pgTable('practitioner_availabilities', {
  id: uuid('id').primaryKey().defaultRandom(),
  practitionerId: uuid('practitioner_id').notNull(),
  weekday: smallint('weekday').notNull(),
  startTime: time('start_time').notNull(),
  endTime: time('end_time').notNull(),
});

// ── Patients
export const patients = pgTable('patients', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull(),
  ipp: text('ipp').notNull(),
  lastName: text('last_name').notNull(),
  firstName: text('first_name').notNull(),
  birthDate: date('birth_date', { mode: 'string' }).notNull(),
  sex: text('sex'),
  phone: text('phone'),
  email: text('email'),
  userId: uuid('user_id'),
  identityDocument: text('identity_document'),
  identityVerifiedAt: ts('identity_verified_at'),
  provisional: boolean('provisional').notNull().default(false),
  createdBy: uuid('created_by'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const patientProfiles = pgTable('patient_profiles', {
  patientId: uuid('patient_id').primaryKey(),
  address: text('address'),
  emergencyContactName: text('emergency_contact_name'),
  emergencyContactPhone: text('emergency_contact_phone'),
  insurer: text('insurer'),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const patientInvitations = pgTable('patient_invitations', {
  id: uuid('id').primaryKey().defaultRandom(),
  patientId: uuid('patient_id').notNull(),
  codeHash: text('code_hash').notNull(),
  email: text('email').notNull(),
  expiresAt: ts('expires_at').notNull(),
  usedAt: ts('used_at'),
  revokedAt: ts('revoked_at'),
  attempts: integer('attempts').notNull().default(0),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const patientAccessGrants = pgTable('patient_access_grants', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull(),
  patientId: uuid('patient_id').notNull(),
  practitionerId: uuid('practitioner_id').notNull(),
  reason: text('reason').notNull(),
  grantedBy: uuid('granted_by'),
  startsAt: ts('starts_at').notNull().defaultNow(),
  expiresAt: ts('expires_at'),
  revokedAt: ts('revoked_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const consents = pgTable('consents', {
  id: uuid('id').primaryKey().defaultRandom(),
  patientId: uuid('patient_id').notNull(),
  type: text('type').notNull(),
  version: text('version').notNull(),
  acceptedAt: ts('accepted_at').notNull().defaultNow(),
  revokedAt: ts('revoked_at'),
  ipAddress: text('ip_address'),
});

// ── Rendez-vous
export const appointments = pgTable('appointments', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull(),
  patientId: uuid('patient_id').notNull(),
  practitionerId: uuid('practitioner_id').notNull(),
  serviceId: uuid('service_id').notNull(),
  startsAt: ts('starts_at').notNull(),
  endsAt: ts('ends_at').notNull(),
  status: text('status').notNull().default('pending'),
  reason: text('reason'),
  rescheduledFromId: uuid('rescheduled_from_id'),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

// ── Dossier médical
export const medicalEncounters = pgTable('medical_encounters', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull(),
  patientId: uuid('patient_id').notNull(),
  practitionerId: uuid('practitioner_id').notNull(),
  appointmentId: uuid('appointment_id'),
  encounterAt: ts('encounter_at').notNull().defaultNow(),
  vitalsEnc: text('vitals_enc'),
  notesEnc: text('notes_enc'),
  conclusionEnc: text('conclusion_enc'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const medicalDocuments = pgTable('medical_documents', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull(),
  patientId: uuid('patient_id').notNull(),
  encounterId: uuid('encounter_id'),
  category: text('category').notNull(),
  title: text('title').notNull(),
  status: text('status').notNull().default('draft'),
  storageKey: text('storage_key').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  sha256: text('sha256').notNull(),
  createdBy: uuid('created_by').notNull(),
  validatedBy: uuid('validated_by'),
  validatedAt: ts('validated_at'),
  publishedAt: ts('published_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const labResults = pgTable('lab_results', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull(),
  patientId: uuid('patient_id').notNull(),
  documentId: uuid('document_id'),
  testName: text('test_name').notNull(),
  valueEnc: text('value_enc').notNull(),
  unit: text('unit'),
  referenceRange: text('reference_range'),
  status: text('status').notNull().default('pending_validation'),
  collectedAt: ts('collected_at').notNull().defaultNow(),
  enteredBy: uuid('entered_by').notNull(),
  validatedBy: uuid('validated_by'),
  validatedAt: ts('validated_at'),
  publishedAt: ts('published_at'),
});

export const prescriptions = pgTable('prescriptions', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull(),
  patientId: uuid('patient_id').notNull(),
  practitionerId: uuid('practitioner_id').notNull(),
  encounterId: uuid('encounter_id'),
  documentId: uuid('document_id').notNull(),
  issuedAt: ts('issued_at').notNull().defaultNow(),
  validUntil: date('valid_until', { mode: 'string' }),
  status: text('status').notNull().default('active'),
});

// ── Facturation
export const invoices = pgTable('invoices', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull(),
  patientId: uuid('patient_id').notNull(),
  number: text('number').notNull(),
  label: text('label').notNull(),
  amountXof: integer('amount_xof').notNull(),
  status: text('status').notNull().default('issued'),
  issuedAt: ts('issued_at').notNull().defaultNow(),
  createdBy: uuid('created_by').notNull(),
});

export const payments = pgTable('payments', {
  id: uuid('id').primaryKey().defaultRandom(),
  invoiceId: uuid('invoice_id').notNull(),
  amountXof: integer('amount_xof').notNull(),
  method: text('method').notNull(),
  reference: text('reference'),
  receivedBy: uuid('received_by').notNull(),
  paidAt: ts('paid_at').notNull().defaultNow(),
});

// ── Communication
export const notifications = pgTable('notifications', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  type: text('type').notNull(),
  title: text('title').notNull(),
  link: text('link'),
  readAt: ts('read_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const conversations = pgTable('conversations', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull(),
  patientId: uuid('patient_id').notNull(),
  practitionerId: uuid('practitioner_id'),
  subject: text('subject').notNull(),
  closedAt: ts('closed_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const messages = pgTable('messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  conversationId: uuid('conversation_id').notNull(),
  senderUserId: uuid('sender_user_id').notNull(),
  bodyEnc: text('body_enc').notNull(),
  readAt: ts('read_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const admissionRequests = pgTable('admission_requests', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull(),
  patientId: uuid('patient_id').notNull(),
  serviceId: uuid('service_id').notNull(),
  plannedDate: date('planned_date', { mode: 'string' }).notNull(),
  emergencyContactName: text('emergency_contact_name'),
  emergencyContactPhone: text('emergency_contact_phone'),
  insurer: text('insurer'),
  status: text('status').notNull().default('submitted'),
  reviewNote: text('review_note'),
  reviewedBy: uuid('reviewed_by'),
  reviewedAt: ts('reviewed_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

// ── Administration
export const featureFlags = pgTable('feature_flags', {
  key: text('key').primaryKey(),
  enabled: boolean('enabled').notNull().default(false),
  locked: boolean('locked').notNull().default(false),
  description: text('description').notNull(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedBy: uuid('updated_by'),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const incidents = pgTable('incidents', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull(),
  title: text('title').notNull(),
  severity: text('severity').notNull(),
  status: text('status').notNull().default('open'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  resolvedAt: ts('resolved_at'),
});

export const auditLogs = pgTable('audit_logs', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  organizationId: uuid('organization_id'),
  actorUserId: uuid('actor_user_id'),
  actorRole: text('actor_role'),
  action: text('action').notNull(),
  resourceType: text('resource_type').notNull(),
  resourceId: text('resource_id'),
  patientId: uuid('patient_id'),
  outcome: text('outcome').notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  metadata: jsonb('metadata').notNull().default({}),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const appointmentRequests = pgTable('appointment_requests', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull(),
  appointmentId: uuid('appointment_id').notNull(),
  provisionalPatientId: uuid('provisional_patient_id'),
  lastName: text('last_name').notNull(),
  firstName: text('first_name').notNull(),
  birthDate: date('birth_date', { mode: 'string' }).notNull(),
  phone: text('phone').notNull(),
  email: text('email'),
  status: text('status').notNull().default('submitted'),
  codeHash: text('code_hash'),
  codeAttempts: integer('code_attempts').notNull().default(0),
  codeExpiresAt: ts('code_expires_at'),
  linkedPatientId: uuid('linked_patient_id'),
  handledBy: uuid('handled_by'),
  handledAt: ts('handled_at'),
  ipAddress: text('ip_address'),
  createdAt: ts('created_at').notNull().defaultNow(),
});
