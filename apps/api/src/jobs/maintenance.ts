// Tâches de maintenance : expiration des ordonnances, purge selon la politique de conservation configurable.
// Le journal d'audit est en ajout seul : sa purge passe par une fonction dédiée exécutée par le propriétaire de la base
// (voir docs/OPERATIONS.md) et non par l'application.
import { db, pool, schema } from '../db/client.js';
import { logger } from '../lib/logger.js';
import { expireUnverifiedRequests } from '../modules/public-booking.js';

async function setting(key: string, fallback: number) {
  const r = await pool.query('SELECT value FROM settings WHERE key = $1', [key]);
  return typeof r.rows[0]?.value === 'number' ? r.rows[0].value : fallback;
}

export async function runMaintenance() {
  await expireUnverifiedRequests();
  const notifDays = await setting('retention.notifications_days', 365);
  const sessionDays = await setting('retention.expired_sessions_days', 7);
  const r1 = await pool.query(`UPDATE prescriptions SET status = 'expired' WHERE status = 'active' AND valid_until < current_date`);
  const r2 = await pool.query(`DELETE FROM notifications WHERE created_at < now() - make_interval(days => $1)`, [notifDays]);
  const r3 = await pool.query(`DELETE FROM sessions WHERE expires_at < now() - make_interval(days => $1)`, [sessionDays]);
  const r4 = await pool.query(`UPDATE patient_invitations SET revoked_at = now() WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at < now()`);
  await db.insert(schema.auditLogs).values({ action: 'system.maintenance', resourceType: 'system', outcome: 'success', metadata: { expiredPrescriptions: r1.rowCount ?? 0, purgedNotifications: r2.rowCount ?? 0, purgedSessions: r3.rowCount ?? 0, expiredInvitations: r4.rowCount ?? 0 } });
}

export function startMaintenance(): () => void {
  if (process.env.NODE_ENV === 'test') return () => {};
  const run = () => runMaintenance().catch((e) => logger.error({ err: e.message }, 'maintenance_failed'));
  const first = setTimeout(run, 30_000);
  const timer = setInterval(run, 6 * 3600 * 1000);
  return () => { clearTimeout(first); clearInterval(timer); };
}
