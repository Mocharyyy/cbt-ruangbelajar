/**
 * Login admin. Password disimpan sebagai hash scrypt di .env (lihat
 * set-admin-password.js). Token berisi waktu kedaluwarsa + tanda tangan HMAC.
 */
const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 10;

const attempts = new Map(); // ip -> { count, resetAt }

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

async function verifyPassword(password, stored) {
  const [saltHex, hashHex] = stored.split(':');
  const expected = Buffer.from(hashHex || '', 'hex');
  if (expected.length !== 64) return false;
  const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), 64);
  return crypto.timingSafeEqual(actual, expected);
}

// Tanpa konfigurasi lengkap, semua akses admin ditolak.
function getConfig() {
  const hash = process.env.ADMIN_PASSWORD_HASH || '';
  const secret = process.env.ADMIN_TOKEN_SECRET || '';
  return hash && secret.length >= 32 ? { hash, secret } : null;
}

const sign = (expiresAt, secret) =>
  crypto.createHmac('sha256', secret).update(`admin.${expiresAt}`).digest('hex');

function isValidToken(token, secret) {
  const match = /^(\d{13})\.([0-9a-f]{64})$/.exec(token);
  if (!match || Number(match[1]) <= Date.now()) return false;
  return crypto.timingSafeEqual(
    Buffer.from(match[2], 'hex'),
    Buffer.from(sign(match[1], secret), 'hex')
  );
}

// X-Forwarded-For hanya dipercaya jika permintaan datang dari nginx lokal,
// karena port backend juga bisa dihubungi langsung.
function getClientIp(req) {
  const remote = String(req.socket.remoteAddress || '').replace('::ffff:', '');
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim();
  return (remote === '127.0.0.1' || remote === '::1') && forwarded ? forwarded : remote;
}

function isRateLimited(ip) {
  const now = Date.now();
  for (const [key, entry] of attempts) {
    if (entry.resetAt <= now) attempts.delete(key);
  }
  const entry = attempts.get(ip) || { count: 0, resetAt: now + ATTEMPT_WINDOW_MS };
  entry.count += 1;
  attempts.set(ip, entry);
  return entry.count > MAX_ATTEMPTS;
}

async function loginAdmin(req, res) {
  try {
    const config = getConfig();
    if (!config) {
      return res.status(503).json({ success: false, message: 'Login admin belum dikonfigurasi di server.' });
    }

    const ip = getClientIp(req);
    if (isRateLimited(ip)) {
      return res.status(429).json({ success: false, message: 'Terlalu banyak percobaan. Coba lagi 15 menit lagi.' });
    }

    const password = req.body?.password;
    if (typeof password !== 'string' || password.length > 200 || !(await verifyPassword(password, config.hash))) {
      return res.status(401).json({ success: false, message: 'Password salah.' });
    }

    attempts.delete(ip);
    const expiresAt = Date.now() + TOKEN_TTL_MS;
    return res.json({ success: true, token: `${expiresAt}.${sign(expiresAt, config.secret)}` });
  } catch (error) {
    console.error('Error login admin:', error);
    return res.status(500).json({ success: false, message: 'Terjadi kesalahan sistem' });
  }
}

function requireAdmin(req, res, next) {
  const config = getConfig();
  const token = /^Bearer (\S+)$/.exec(req.headers.authorization || '')?.[1] || '';
  if (!config || !isValidToken(token, config.secret)) {
    return res.status(401).json({ success: false, message: 'Silakan login sebagai admin.' });
  }
  return next();
}

module.exports = { hashPassword, loginAdmin, requireAdmin };
