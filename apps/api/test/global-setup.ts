import pg from 'pg';

export default async function setup() {
  await import('./env.ts');
  const url = process.env.DATABASE_URL!;
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  await c.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await c.end();
  const { migrate } = await import('../src/db/migrate.ts');
  await migrate(url, () => {});
  const { seedDemo } = await import('../src/db/seed.ts');
  await seedDemo({ log: () => {} });
  const { pool } = await import('../src/db/client.ts');
  await pool.end();
}
