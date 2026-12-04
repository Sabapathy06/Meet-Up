import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      idleTimeoutMillis: 20000,
      connectionTimeoutMillis: 15000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
    });

    global._postgresPool.on('error', (err: Error & { code?: string }) => {
      const message = err?.message || String(err);
      const code = err?.code || '';
      const isTransientIdleDisconnect =
        message.includes('Connection terminated unexpectedly') ||
        code === 'ECONNRESET' ||
        code === '57P01' ||
        code === '57P02' ||
        code === '57P03';

      if (isTransientIdleDisconnect) {
        console.warn(`[DB] Idle SQL pool client closed by server (${code || 'terminated'}); pool will reconnect on next query.`);
        return;
      }

      console.error(`[DB] Unexpected error on idle SQL pool client: ${message}`);
    });
  }
  return global._postgresPool;
};

const pool = createPool();

export const db = drizzle(pool, { schema });
