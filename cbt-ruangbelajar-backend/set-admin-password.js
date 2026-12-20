/**
 * Membuat atau mengganti password admin di .env.
 * Pakai: node set-admin-password.js, lalu restart backend.
 * Semua admin yang sedang login otomatis keluar.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { hashPassword } = require('./admin-auth');

const ENV_PATH = path.join(__dirname, '.env');

const rl = readline.createInterface({ input: process.stdin });
process.stdout.write('Password admin baru (minimal 12 karakter): ');
rl.once('line', async (line) => {
  rl.close();
  const password = line.trim();
  if (password.length < 12) {
    console.error('\nGagal: password minimal 12 karakter.');
    process.exitCode = 1;
    return;
  }

  const current = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, 'utf8') : '';
  const kept = current
    .split(/\r?\n/)
    .filter((row) => !/^ADMIN_(PASSWORD_HASH|TOKEN_SECRET)=/.test(row))
    .join('\n')
    .trimEnd();
  const added = [
    `ADMIN_PASSWORD_HASH=${await hashPassword(password)}`,
    `ADMIN_TOKEN_SECRET=${crypto.randomBytes(32).toString('hex')}`
  ].join('\n');

  fs.writeFileSync(ENV_PATH, `${kept}${kept ? '\n' : ''}${added}\n`, { mode: 0o600 });
  fs.chmodSync(ENV_PATH, 0o600);
  console.log('\nPassword tersimpan. Restart backend: pm2 restart cbt-backend');
});
