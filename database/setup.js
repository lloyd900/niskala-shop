// Menyiapkan database toko: npm run setup
// - DATABASE_URL masih contoh: membuat pengguna dan database di PostgreSQL komputer ini, lalu mengisi .env.
// - DATABASE_URL sudah diisi, termasuk database online: hanya memasang atau memperbarui tabel.
// Aman dijalankan berulang. Data yang sudah ada tidak dihapus.
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';

const ENV_FILE = process.env.ENV_FILE || fileURLToPath(new URL('../.env', import.meta.url));
const EXAMPLE_DB = 'postgres://postgres:postgres@localhost:5432/ppob_db';
const EXAMPLE_TOKEN = 'ganti-dengan-admin-token-rahasia';
const HOST = 'localhost';
const PORT = Number(process.env.PGPORT || 5432);
const ROLE = 'niskala';
const DATABASE = 'ppob_db';

const readEnv = (key) => dotenv.parse(readFileSync(ENV_FILE, 'utf8'))[key]?.trim() ?? '';
function writeEnv(key, value) {
  const text = readFileSync(ENV_FILE, 'utf8');
  const line = new RegExp(`^${key}=.*$`, 'm');
  writeFileSync(ENV_FILE, line.test(text) ? text.replace(line, () => `${key}=${value}`) : `${text.trimEnd()}\n${key}=${value}\n`);
}

/** Yang diketik tidak ditampilkan di layar. */
function askSecret(question) {
  process.stdout.write(question);
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const prompt = createInterface({ input: process.stdin, output: silent, terminal: Boolean(process.stdin.isTTY) });
  return new Promise((resolve) => {
    prompt.once('line', (answer) => {
      prompt.close();
      process.stdout.write('\n');
      resolve(answer);
    });
  });
}

async function connected(config, job) {
  const client = new pg.Client({ connectionTimeoutMillis: 10_000, ...config });
  await client.connect();
  try { return await job(client); } finally { await client.end(); }
}

async function createLocalDatabase() {
  const password = await askSecret('Kata sandi PostgreSQL yang Anda buat saat memasang (tidak terlihat saat diketik): ');
  const secret = randomBytes(24).toString('hex');
  await connected({ host: HOST, port: PORT, user: 'postgres', password, database: 'postgres' }, async (client) => {
    const role = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [ROLE]);
    // Nama dan sandi di sini bukan masukan pengguna, dan sandinya hanya berisi 0-9 dan a-f
    await client.query(`${role.rows.length ? 'ALTER' : 'CREATE'} ROLE ${ROLE} LOGIN PASSWORD '${secret}'`);
    const database = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [DATABASE]);
    if (!database.rows.length) await client.query(`CREATE DATABASE ${DATABASE} OWNER ${ROLE}`);
  });
  const url = `postgres://${ROLE}:${secret}@${HOST}:${PORT}/${DATABASE}`;
  writeEnv('DATABASE_URL', url);
  console.log(`Database ${DATABASE} siap di komputer ini, dan DATABASE_URL di ${ENV_FILE} sudah diisi.`);
  return url;
}

const hints = {
  '28P01': 'Kata sandi salah. Jalankan perintah ini lagi.',
  ECONNREFUSED: 'PostgreSQL belum berjalan atau belum terpasang.',
  ENOTFOUND: 'Alamat database di DATABASE_URL tidak ditemukan.',
  ENOENT: 'Berkas .env belum ada. Salin dulu dari .env.example.',
};

try {
  const current = readEnv('DATABASE_URL');
  const url = !current || current === EXAMPLE_DB ? await createLocalDatabase() : current;
  await connected({ connectionString: url }, async (client) => {
    await client.query(readFileSync(new URL('schema.sql', import.meta.url), 'utf8'));
    const { rows } = await client.query('SELECT COUNT(*)::int AS total FROM products');
    console.log(`Tabel siap di ${new URL(url).hostname}. Produk tersimpan: ${rows[0].total}.`);
  });
  if ([EXAMPLE_TOKEN, ''].includes(readEnv('ADMIN_API_TOKEN'))) {
    writeEnv('ADMIN_API_TOKEN', randomBytes(24).toString('hex'));
    console.log(`Token admin baru dibuat. Lihat nilainya di ${ENV_FILE}, baris ADMIN_API_TOKEN.`);
  }
  console.log('Selesai. Jalankan toko dengan: npm start');
} catch (error) {
  const code = error.code || error.errors?.[0]?.code;
  console.error(`Belum berhasil: ${hints[code] || error.message}`);
  process.exitCode = 1;
}
