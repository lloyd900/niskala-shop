import pg from 'pg';
import { env } from './env.js';

const { Pool } = pg;

export const pool = new Pool({
  connectionString: env.databaseUrl,
  connectionTimeoutMillis: 10_000,
  query_timeout: 30_000,
  keepAlive: true,
});

// Database online biasa memutus koneksi yang menganggur. Tanpa penerima, galat itu menghentikan seluruh server.
pool.on('error', (error) => console.error('Koneksi database terputus:', error.message));
pool.on('connect', (client) => client.on('error', () => {}));

/**
 * Menjalankan callback di dalam satu transaksi PostgreSQL (ACID).
 */
export async function withTransaction(callback) {
  const client = await pool.connect();
  let broken;
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    // Koneksi yang rusak dibuang. Galat ROLLBACK tidak boleh menutupi penyebab aslinya
    await client.query('ROLLBACK').catch((failure) => { broken = failure; });
    throw error;
  } finally {
    client.release(broken);
  }
}
