require('dotenv').config();
const express = require('express');
const mysql = require('mysql2/promise');
const cors = require('cors');
const multer = require('multer');
const cloudinary = require('cloudinary').v2;
const { loginAdmin, requireAdmin } = require('./admin-auth');
const { answersFromRows, isPlainObject, scoreExam } = require('./scoring');

// ==========================================
// MIDDLEWARE CONFIGURATION
// ==========================================
const app = express();
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(cors());

// Semua endpoint /api/admin/* wajib login, kecuali login itu sendiri
app.post('/api/admin/login', loginAdmin);
app.use('/api/admin', requireAdmin);

// ==========================================
// KONFIGURASI CLOUDINARY
// ==========================================
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME || 'dspyqszbi',
  api_key: process.env.CLOUDINARY_API_KEY || '857471171332955',
  api_secret: process.env.CLOUDINARY_API_SECRET
});

// ==========================================
// KONFIGURASI MULTER (MEMORY STORAGE)
// ==========================================
const storage = multer.memoryStorage();
const upload = multer({ storage });

// ==========================================
// KONEKSI DATABASE MYSQL (CONNECTION POOL)
// ==========================================
const dbConfig = {
  host: process.env.DB_HOST || '127.0.0.1',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'db_ruangbelajar',
  port: Number(process.env.DB_PORT) || 3306,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
};

if (process.env.DB_SSL === 'true') {
  dbConfig.ssl = { rejectUnauthorized: false };
}

const db = mysql.createPool(dbConfig);

async function ensureColumnExists(tableName, columnName, definition) {
  const [rows] = await db.query(
    `SHOW COLUMNS FROM \`${tableName}\` LIKE ?`,
    [columnName]
  );
  if (rows.length === 0) {
    await db.query(
      `ALTER TABLE \`${tableName}\` ADD COLUMN \`${columnName}\` ${definition}`
    );
  }
}

async function ensureColumnType(tableName, columnName, columnType) {
  const [rows] = await db.query(
    `SHOW COLUMNS FROM \`${tableName}\` LIKE ?`,
    [columnName]
  );
  if (rows.length > 0) {
    const currentType = String(rows[0].Type || '').toLowerCase();
    if (!currentType.includes(columnType.toLowerCase())) {
      await db.query(
        `ALTER TABLE \`${tableName}\` MODIFY COLUMN \`${columnName}\` ${columnType}`
      );
    }
  }
}

const CANONICAL_EXAMS = [
  {
    id: 'sd_bindo',
    mapel_id: 2,
    kode: 'SD-BINDO',
    mapel: 'Bahasa Indonesia',
    judul_ujian: 'Paket Latihan Bahasa Indonesia (SD)',
    jenjang: 'SD',
    durasi: 90,
    target_soal: 50,
    deskripsi: 'Literasi Bahasa & Pemahaman Bacaan SD (50 Soal)'
  },
  {
    id: 'sd_mtk',
    mapel_id: 1,
    kode: 'SD-MTK',
    mapel: 'Matematika',
    judul_ujian: 'Paket Latihan Matematika (SD)',
    jenjang: 'SD',
    durasi: 90,
    target_soal: 30,
    deskripsi: 'Tes Kemampuan Akademik & Pemahaman Konsep Matematika SD (30 Soal)'
  },
  {
    id: 'smp_bindo',
    mapel_id: 5,
    kode: 'SMP-BINDO',
    mapel: 'Bahasa Indonesia',
    judul_ujian: 'Paket Latihan Bahasa Indonesia (SMP)',
    jenjang: 'SMP',
    durasi: 90,
    target_soal: 50,
    deskripsi: 'Literasi Bahasa & Analisis Teks SMP (50 Soal)'
  },
  {
    id: 'smp_mtk',
    mapel_id: 4,
    kode: 'SMP-MTK',
    mapel: 'Matematika',
    judul_ujian: 'Paket Latihan Matematika (SMP)',
    jenjang: 'SMP',
    durasi: 90,
    target_soal: 30,
    deskripsi: 'Tes Kemampuan Akademik & Penalaran Matematika SMP (30 Soal)'
  },
  {
    id: 'sma_smk_bindo',
    mapel_id: 9,
    kode: 'SMA-BINDO',
    mapel: 'Bahasa Indonesia',
    judul_ujian: 'Paket Latihan Bahasa Indonesia (SMA/SMK)',
    jenjang: 'SMA/SMK',
    durasi: 90,
    target_soal: 50,
    deskripsi: 'Literasi Bahasa & Pemahaman Bacaan SMA/SMK (50 Soal)'
  },
  {
    id: 'sma_smk_mtk',
    mapel_id: 8,
    kode: 'SMA-MTK',
    mapel: 'Matematika',
    judul_ujian: 'Paket Latihan Matematika (SMA/SMK)',
    jenjang: 'SMA/SMK',
    durasi: 90,
    target_soal: 30,
    deskripsi: 'Tes Kemampuan Akademik & Penalaran Matematika SMA/SMK (30 Soal)'
  }
];

// ==========================================
// INISIALISASI TABEL & DATA AWAL (IDEMPOTENT)
// ==========================================
async function initializeDatabase() {
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        nama VARCHAR(255) NOT NULL,
        email VARCHAR(255) NULL UNIQUE,
        asal_sekolah VARCHAR(255),
        tingkat_kelas VARCHAR(50),
        kelas_id VARCHAR(50),
        exam_passcode VARCHAR(50),
        role VARCHAR(50) DEFAULT 'siswa',
        login_count INT NOT NULL DEFAULT 1,
        last_login TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await ensureColumnExists('users', 'kelas_id', 'VARCHAR(50) NULL AFTER tingkat_kelas');
    await ensureColumnExists('users', 'login_count', 'INT NOT NULL DEFAULT 1 AFTER role');
    await ensureColumnExists('users', 'last_login', 'TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP AFTER login_count');
    await ensureColumnExists('users', 'created_at', 'TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP');
    // Email tidak lagi wajib saat registrasi siswa
    await db.query('ALTER TABLE users MODIFY email VARCHAR(255) NULL');

    await db.query(`
      CREATE TABLE IF NOT EXISTS mapel (
        id INT AUTO_INCREMENT PRIMARY KEY,
        nama_mapel VARCHAR(100) NOT NULL,
        jenjang VARCHAR(20) NOT NULL
      )
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS exams (
        id VARCHAR(50) PRIMARY KEY,
        mapel_id INT NOT NULL,
        kode VARCHAR(30) DEFAULT NULL,
        judul_ujian VARCHAR(200) NOT NULL,
        jenjang VARCHAR(20) NOT NULL,
        durasi INT DEFAULT 90,
        target_soal INT DEFAULT 50,
        deskripsi TEXT DEFAULT NULL,
        INDEX idx_exams_mapel (mapel_id)
      )
    `);

    await ensureColumnType('exams', 'id', 'VARCHAR(50) NOT NULL');
    await ensureColumnExists('exams', 'target_soal', 'INT DEFAULT 50 AFTER durasi');
    // Kunci dan pembahasan baru bisa dilihat siswa setelah dibuka admin
    await ensureColumnExists('exams', 'pembahasan_dibuka', 'TINYINT(1) NOT NULL DEFAULT 0');

    await db.query(`
      CREATE TABLE IF NOT EXISTS questions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        exam_id VARCHAR(50) NOT NULL,
        tipe_soal VARCHAR(50) DEFAULT 'single',
        soal TEXT,
        image_url LONGTEXT,
        teks_sesudah_gambar TEXT,
        opsi_a TEXT,
        opsi_b TEXT,
        opsi_c TEXT,
        opsi_d TEXT,
        opsi_e TEXT,
        opsi_a_img LONGTEXT,
        opsi_b_img LONGTEXT,
        opsi_c_img LONGTEXT,
        opsi_d_img LONGTEXT,
        kunci_jawaban VARCHAR(100),
        kelompok_bacaan VARCHAR(100) NULL,
        INDEX idx_questions_exam (exam_id)
      )
    `);

    await ensureColumnType('questions', 'exam_id', 'VARCHAR(50) NOT NULL');
    await ensureColumnExists('questions', 'teks_sesudah_gambar', 'TEXT NULL AFTER image_url');
    await ensureColumnExists('questions', 'opsi_a_img', 'LONGTEXT NULL AFTER opsi_e');
    await ensureColumnExists('questions', 'opsi_b_img', 'LONGTEXT NULL AFTER opsi_a_img');
    await ensureColumnExists('questions', 'opsi_c_img', 'LONGTEXT NULL AFTER opsi_b_img');
    await ensureColumnExists('questions', 'opsi_d_img', 'LONGTEXT NULL AFTER opsi_c_img');

    // Soal dengan nama kelompok yang sama tidak dipisah saat ujian diacak
    await ensureColumnExists('questions', 'kelompok_bacaan', 'VARCHAR(100) NULL');

    await ensureColumnType('questions', 'image_url', 'LONGTEXT');
    await ensureColumnType('questions', 'opsi_a_img', 'LONGTEXT');
    await ensureColumnType('questions', 'opsi_b_img', 'LONGTEXT');
    await ensureColumnType('questions', 'opsi_c_img', 'LONGTEXT');
    await ensureColumnType('questions', 'opsi_d_img', 'LONGTEXT');

    await db.query(`
      CREATE TABLE IF NOT EXISTS student_exams (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        exam_id VARCHAR(50) NOT NULL,
        status VARCHAR(30) DEFAULT 'ongoing',
        score INT DEFAULT 0,
        skor_akhir INT DEFAULT 0,
        status_bayes VARCHAR(100) DEFAULT NULL,
        duration INT DEFAULT 0,
        detail_jawaban LONGTEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_student_exams_user (user_id),
        INDEX idx_student_exams_exam (exam_id)
      )
    `);

    await ensureColumnType('student_exams', 'exam_id', 'VARCHAR(50) NOT NULL');
    // Tabel lama belum tentu punya kolom yang dipakai untuk menyimpan hasil ujian
    await ensureColumnExists('student_exams', 'score', 'INT DEFAULT 0');
    await ensureColumnExists('student_exams', 'skor_akhir', 'INT DEFAULT 0');
    await ensureColumnExists('student_exams', 'status_bayes', 'VARCHAR(100) DEFAULT NULL');
    await ensureColumnExists('student_exams', 'duration', 'INT DEFAULT 0');
    await ensureColumnExists('student_exams', 'detail_jawaban', 'LONGTEXT NULL');
    await ensureColumnExists('student_exams', 'finished_at', 'DATETIME NULL');

    await db.query(`
      CREATE TABLE IF NOT EXISTS student_answers (
        id INT AUTO_INCREMENT PRIMARY KEY,
        student_exam_id INT NOT NULL,
        question_id INT NOT NULL,
        jawaban_terpilih LONGTEXT,
        UNIQUE KEY uniq_student_question (student_exam_id, question_id)
      )
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS dataset_naive_bayes (
        id INT AUTO_INCREMENT PRIMARY KEY,
        nilai_rata_rata DECIMAL(6,2) NOT NULL,
        kategori_kemampuan VARCHAR(50) NOT NULL
      )
    `);

    await db.query(`DELETE FROM mapel WHERE nama_mapel NOT IN ('Matematika', 'Bahasa Indonesia')`);
    await db.query(`
      INSERT INTO mapel (id, nama_mapel, jenjang) VALUES
        (1, 'Matematika', 'SD'),
        (2, 'Bahasa Indonesia', 'SD'),
        (4, 'Matematika', 'SMP'),
        (5, 'Bahasa Indonesia', 'SMP'),
        (8, 'Matematika', 'SMA/SMK'),
        (9, 'Bahasa Indonesia', 'SMA/SMK')
      ON DUPLICATE KEY UPDATE
        nama_mapel = VALUES(nama_mapel),
        jenjang = VALUES(jenjang)
    `);

    await db.query(`
      DELETE FROM exams
      WHERE id NOT IN ('sd_bindo', 'sd_mtk', 'smp_bindo', 'smp_mtk', 'sma_smk_bindo', 'sma_smk_mtk')
    `);

    for (const ex of CANONICAL_EXAMS) {
      await db.query(
        `
        INSERT INTO exams (id, mapel_id, kode, judul_ujian, jenjang, durasi, target_soal, deskripsi)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          mapel_id = VALUES(mapel_id),
          kode = VALUES(kode),
          judul_ujian = VALUES(judul_ujian),
          jenjang = VALUES(jenjang),
          durasi = VALUES(durasi),
          target_soal = VALUES(target_soal),
          deskripsi = VALUES(deskripsi)
        `,
        [ex.id, ex.mapel_id, ex.kode, ex.judul_ujian, ex.jenjang, ex.durasi, ex.target_soal, ex.deskripsi]
      );
    }

    const [nbRows] = await db.query('SELECT COUNT(*) AS total FROM dataset_naive_bayes');
    if ((nbRows[0]?.total || 0) === 0) {
      await db.query(`
        INSERT INTO dataset_naive_bayes (nilai_rata_rata, kategori_kemampuan) VALUES
          (88, 'Tinggi'),
          (92, 'Tinggi'),
          (82, 'Tinggi'),
          (70, 'Sedang'),
          (65, 'Sedang'),
          (60, 'Sedang'),
          (45, 'Rendah'),
          (35, 'Rendah'),
          (25, 'Rendah')
      `);
    }

    console.log('Database & Tables checked/created successfully.');
  } catch (e) {
    console.error('Database init error:', e);
  }
}

initializeDatabase();

// ==========================================
// HELPER & ALGORITMA NAIVE BAYES
// ==========================================

function getMean(array) {
  return array.reduce((a, b) => a + b, 0) / array.length;
}

function getStdDev(array, mean) {
  if (array.length <= 1) return 1;
  const variance = array.reduce((sq, n) => sq + Math.pow(n - mean, 2), 0) / (array.length - 1);
  return Math.sqrt(variance) || 1;
}

function calculateGaussianPDF(x, mean, stdDev) {
  const exponent = Math.exp(-Math.pow(x - mean, 2) / (2 * Math.pow(stdDev, 2)));
  return (1 / (Math.sqrt(2 * Math.PI) * stdDev)) * exponent;
}

async function predictNaiveBayes(nilaiSiswa, dbConn) {
  const [trainingData] = await dbConn.query(
    'SELECT nilai_rata_rata, kategori_kemampuan FROM dataset_naive_bayes'
  );

  if (trainingData.length === 0) return 'Sedang TKA';

  const categories = ['Tinggi', 'Sedang', 'Rendah'];
  const results = {};

  categories.forEach((category) => {
    const scores = trainingData
      .filter((d) => d.kategori_kemampuan === category)
      .map((d) => Number(d.nilai_rata_rata));

    if (scores.length === 0) {
      results[category] = 0;
      return;
    }

    const priorProb = scores.length / trainingData.length;
    const mean = getMean(scores);
    const stdDev = getStdDev(scores, mean);
    const likelihood = calculateGaussianPDF(nilaiSiswa, mean, stdDev);

    results[category] = priorProb * likelihood;
  });

  let predictedClass = 'Sedang';
  let maxProb = -1;

  for (const [category, prob] of Object.entries(results)) {
    if (prob > maxProb) {
      maxProb = prob;
      predictedClass = category;
    }
  }

  const mapStatusTKA = {
    Tinggi: 'Sangat Siap TKA',
    Sedang: 'Sedang TKA',
    Rendah: 'Belum Siap TKA'
  };

  return mapStatusTKA[predictedClass] || 'Sedang TKA';
}

function resolveJenjangLabel(rawKelas, rawJenjang) {
  const jenjangUpper = String(rawJenjang || '').trim().toUpperCase();
  if (jenjangUpper.includes('SD') || jenjangUpper.includes('MI')) return 'SD';
  if (jenjangUpper.includes('SMP') || jenjangUpper.includes('MTS')) return 'SMP';
  if (jenjangUpper.includes('SMA') || jenjangUpper.includes('SMK') || jenjangUpper.includes('MA')) {
    return 'SMA/SMK';
  }

  const kelasNum = Number(rawKelas);
  if (!Number.isNaN(kelasNum) && kelasNum > 0) {
    if (kelasNum <= 6) return 'SD';
    if (kelasNum <= 9) return 'SMP';
    return 'SMA/SMK';
  }

  return 'SD';
}

function normalizeExamIdValue(rawExamId) {
  const cleaned = String(rawExamId ?? '').trim().toLowerCase();
  return cleaned || 'sd_bindo';
}

function normalizeQuestionPayload(body) {
  const {
    exam_id,
    tipe_soal,
    teks_sebelum_gambar,
    soal,
    pertanyaan,
    gambar_soal,
    image_url,
    teks_sesudah_gambar,
    teks_lanjutan,
    opsi_a_text,
    opsi_a,
    opsi_b_text,
    opsi_b,
    opsi_c_text,
    opsi_c,
    opsi_d_text,
    opsi_d,
    opsi_e_text,
    opsi_e,
    opsi_a_img,
    opsi_b_img,
    opsi_c_img,
    opsi_d_img,
    kunci_jawaban,
    jawaban_benar,
    kelompok_bacaan
  } = body;

  const rawKunci = kunci_jawaban ?? jawaban_benar ?? '';
  let formattedKunci = '';
  if (Array.isArray(rawKunci)) {
    formattedKunci = rawKunci.join(',').trim();
  } else if (typeof rawKunci === 'object' && rawKunci !== null) {
    formattedKunci = Object.values(rawKunci).join(',').trim();
  } else {
    formattedKunci = String(rawKunci).trim();
  }

  const normalizedExamId = normalizeExamIdValue(exam_id);

  return {
    examId: normalizedExamId,
    tipeSoal: tipe_soal || 'single',
    questionText: teks_sebelum_gambar ?? soal ?? pertanyaan ?? '',
    questionImg: gambar_soal ?? image_url ?? null,
    afterText: teks_sesudah_gambar ?? teks_lanjutan ?? '',
    optA: opsi_a_text ?? opsi_a ?? '',
    optB: opsi_b_text ?? opsi_b ?? '',
    optC: opsi_c_text ?? opsi_c ?? '',
    optD: opsi_d_text ?? opsi_d ?? '',
    optE: opsi_e_text ?? opsi_e ?? '',
    optAImg: opsi_a_img || null,
    optBImg: opsi_b_img || null,
    optCImg: opsi_c_img || null,
    optDImg: opsi_d_img || null,
    formattedKunci,
    // null = tidak dikirim (nilai lama dipertahankan saat update), '' = dikosongkan
    kelompokBacaan: kelompok_bacaan == null ? null : String(kelompok_bacaan).trim().slice(0, 100)
  };
}

// ==========================================
// ENDPOINT AUTH & PENDAFTARAN SISWA
// ==========================================

const cleanText = (value) => String(value ?? '').trim().replace(/\s+/g, ' ');

// Siswa yang sama = nama, sekolah, dan kelas sama (huruf besar/kecil diabaikan)
const SAME_STUDENT_SQL = `
  role = 'siswa'
  AND LOWER(TRIM(nama)) = LOWER(?)
  AND LOWER(TRIM(COALESCE(asal_sekolah, ''))) = LOWER(?)
  AND COALESCE(NULLIF(tingkat_kelas, ''), kelas_id, '') = ?
`;

async function hasFinishedAllExams(user) {
  const jenjang = resolveJenjangLabel(user.tingkat_kelas || user.kelas_id || 6);
  const [rows] = await db.query(
    `SELECT COUNT(DISTINCT e.id) AS total, COUNT(DISTINCT se.exam_id) AS selesai
     FROM exams e
     LEFT JOIN student_exams se
       ON LOWER(TRIM(se.exam_id)) = e.id AND se.user_id = ? AND se.status = 'completed'
     WHERE e.jenjang = ?`,
    [user.id, jenjang]
  );
  const total = Number(rows[0]?.total || 0);
  return total > 0 && Number(rows[0].selesai) >= total;
}

async function hasOpenReview(user) {
  const [rows] = await db.query(
    'SELECT id FROM exams WHERE jenjang = ? AND pembahasan_dibuka = 1 LIMIT 1',
    [resolveJenjangLabel(user.tingkat_kelas || user.kelas_id || 6)]
  );
  return rows.length > 0;
}

app.post('/api/student/register', async (req, res) => {
  try {
    const nama = cleanText(req.body.nama);
    const sekolah = cleanText(req.body.sekolah);
    const email = cleanText(req.body.email) || null;
    const kelasValue = cleanText(req.body.tingkat_kelas ?? req.body.kelas_id);
    if (!nama) {
      return res.status(400).json({ success: false, message: 'Nama wajib diisi' });
    }

    // Satu siswa hanya mendapat satu token. Token lama tidak dikirim ulang
    // supaya orang lain tidak bisa mengambilnya hanya dengan mengetik nama.
    const [existing] = await db.query(
      `SELECT id FROM users WHERE (${SAME_STUDENT_SQL}) OR (? IS NOT NULL AND email = ?) LIMIT 1`,
      [nama, sekolah, kelasValue, email, email]
    );
    if (existing.length > 0) {
      return res.json({
        success: true,
        already_registered: true,
        message: 'Anda sudah terdaftar. Masukkan token yang sudah Anda terima, atau tanyakan ke admin jika lupa.'
      });
    }

    const generatedPasscode = 'TK' + Math.random().toString(36).substring(2, 6).toUpperCase();
    const [result] = await db.query(
      `INSERT INTO users (nama, email, asal_sekolah, tingkat_kelas, kelas_id, exam_passcode, role, login_count, last_login)
       VALUES (?, ?, ?, ?, ?, ?, 'siswa', 0, CURRENT_TIMESTAMP)`,
      [nama, email, sekolah, kelasValue, kelasValue, generatedPasscode]
    );

    return res.json({
      success: true,
      message: 'Registrasi berhasil',
      data: {
        id: result.insertId,
        nama,
        email,
        sekolah,
        kelas_id: kelasValue,
        tingkat_kelas: kelasValue,
        passcode: generatedPasscode
      }
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, message: 'Gagal: ' + err.message });
  }
});

app.post('/api/student/verify-passcode', async (req, res) => {
  try {
    const { user_id, email, passcode } = req.body;
    const nama = cleanText(req.body.nama);
    if (!passcode || (!user_id && !email && !nama)) {
      return res.status(400).json({ success: false, message: 'Data verifikasi tidak lengkap' });
    }

    let results;
    if (user_id) {
      [results] = await db.query('SELECT * FROM users WHERE id = ? AND exam_passcode = ? AND role = ?', [user_id, passcode, 'siswa']);
    } else if (email) {
      [results] = await db.query('SELECT * FROM users WHERE email = ? AND exam_passcode = ? AND role = ?', [email, passcode, 'siswa']);
    } else {
      [results] = await db.query(
        `SELECT * FROM users WHERE ${SAME_STUDENT_SQL} AND exam_passcode = ?`,
        [nama, cleanText(req.body.sekolah), cleanText(req.body.tingkat_kelas ?? req.body.kelas_id), passcode]
      );
    }

    if (results.length === 0) {
      return res.status(401).json({ success: false, message: 'Token salah atau tidak ditemukan!' });
    }

    const user = results[0];
    // Setelah semua ujian selesai, token hanya berlaku untuk melihat pembahasan
    if ((await hasFinishedAllExams(user)) && !(await hasOpenReview(user))) {
      return res.status(403).json({
        success: false,
        is_finished: true,
        message: 'Semua ujian Anda telah selesai. Anda bisa masuk lagi setelah admin membuka pembahasan.'
      });
    }

    await db.query(
      'UPDATE users SET login_count = COALESCE(login_count, 0) + 1, last_login = CURRENT_TIMESTAMP WHERE id = ?',
      [user.id]
    );

    const kelasVal = user.tingkat_kelas || user.kelas_id || '';
    return res.json({
      success: true,
      message: 'Login berhasil',
      data: {
        id: user.id,
        nama: user.nama,
        email: user.email,
        sekolah: user.asal_sekolah,
        kelas_id: kelasVal,
        tingkat_kelas: kelasVal,
        login_count: Number(user.login_count || 0) + 1
      }
    });
  } catch (err) {
    console.error('Error Verify Passcode:', err);
    return res.status(500).json({ success: false, message: 'Terjadi kesalahan sistem' });
  }
});

// ==========================================
// ENDPOINT ADMIN (BANK SOAL & CLOUDINARY UPLOAD)
// ==========================================

app.post('/api/admin/upload', upload.single('image'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Tidak ada file diunggah' });
    }

    const uploadToCloudinary = (fileBuffer) => {
      return new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          { folder: 'cbt_ruangbelajar' },
          (error, result) => {
            if (error) reject(error);
            else resolve(result);
          }
        );
        stream.end(fileBuffer);
      });
    };

    const result = await uploadToCloudinary(req.file.buffer);

    return res.json({
      success: true,
      imageUrl: result.secure_url
    });
  } catch (error) {
    console.error('Cloudinary Upload Error:', error);
    return res.status(500).json({ success: false, message: 'Gagal mengunggah ke Cloudinary: ' + error.message });
  }
});

app.get('/api/admin/questions/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const [rows] = await db.query('SELECT * FROM questions WHERE id = ?', [id]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Soal tidak ditemukan' });
    }
    return res.json({ success: true, data: rows[0], question: rows[0] });
  } catch (error) {
    console.error('Error get single question:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/admin/questions', async (req, res) => {
  try {
    const q = normalizeQuestionPayload(req.body);

    const query = `
      INSERT INTO questions
      (exam_id, tipe_soal, soal, image_url, teks_sesudah_gambar, opsi_a, opsi_b, opsi_c, opsi_d, opsi_e, opsi_a_img, opsi_b_img, opsi_c_img, opsi_d_img, kunci_jawaban, kelompok_bacaan)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    const [result] = await db.query(query, [
      q.examId,
      q.tipeSoal,
      q.questionText,
      q.questionImg,
      q.afterText,
      q.optA,
      q.optB,
      q.optC,
      q.optD,
      q.optE,
      q.optAImg,
      q.optBImg,
      q.optCImg,
      q.optDImg,
      q.formattedKunci,
      q.kelompokBacaan
    ]);

    const [createdRows] = await db.query('SELECT * FROM questions WHERE id = ?', [result.insertId]);

    return res.json({
      success: true,
      id: result.insertId,
      exam_id: q.examId,
      data: createdRows[0] || { id: result.insertId, exam_id: q.examId },
      message: 'Soal berhasil disimpan ke bank soal!'
    });
  } catch (error) {
    console.error('Error insert question:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

app.put('/api/admin/questions/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const q = normalizeQuestionPayload(req.body);

    const query = `
      UPDATE questions SET
        exam_id = ?, tipe_soal = ?, soal = ?, image_url = ?, teks_sesudah_gambar = ?,
        opsi_a = ?, opsi_b = ?, opsi_c = ?, opsi_d = ?, opsi_e = ?,
        opsi_a_img = ?, opsi_b_img = ?, opsi_c_img = ?, opsi_d_img = ?,
        kunci_jawaban = ?, kelompok_bacaan = COALESCE(?, kelompok_bacaan)
      WHERE id = ?
    `;

    await db.query(query, [
      q.examId,
      q.tipeSoal,
      q.questionText,
      q.questionImg,
      q.afterText,
      q.optA,
      q.optB,
      q.optC,
      q.optD,
      q.optE,
      q.optAImg,
      q.optBImg,
      q.optCImg,
      q.optDImg,
      q.formattedKunci,
      q.kelompokBacaan,
      id
    ]);

    const [updatedRows] = await db.query('SELECT * FROM questions WHERE id = ?', [id]);

    return res.json({
      success: true,
      data: updatedRows[0] || null,
      message: 'Soal berhasil diperbarui!'
    });
  } catch (error) {
    console.error('Error update question:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

app.delete('/api/admin/questions/:id', async (req, res) => {
  const { id } = req.params;

  try {
    const [rows] = await db.query('SELECT * FROM questions WHERE id = ?', [id]);

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Soal tidak ditemukan' });
    }

    await db.query('DELETE FROM questions WHERE id = ?', [id]);

    return res.json({ success: true, message: 'Soal berhasil dihapus!' });
  } catch (error) {
    console.error('Error deleting question:', error);
    return res.status(500).json({ success: false, message: 'Gagal menghapus soal' });
  }
});

app.delete('/api/questions', requireAdmin, async (req, res) => {
  const id = req.query.id;
  if (!id) {
    return res.status(400).json({ success: false, message: 'Parameter id wajib diisi' });
  }

  try {
    const [rows] = await db.query('SELECT * FROM questions WHERE id = ?', [id]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Soal tidak ditemukan' });
    }
    await db.query('DELETE FROM questions WHERE id = ?', [id]);
    return res.json({ success: true, message: 'Soal berhasil dihapus!' });
  } catch (error) {
    console.error('Error deleting question via query:', error);
    return res.status(500).json({ success: false, message: 'Gagal menghapus soal' });
  }
});

app.get('/api/admin/questions', async (req, res) => {
  try {
    const examId = req.query.exam_id;
    let query = 'SELECT * FROM questions ORDER BY id ASC';
    let params = [];

    if (examId) {
      query = 'SELECT * FROM questions WHERE LOWER(TRIM(exam_id)) = ? ORDER BY id ASC';
      params = [normalizeExamIdValue(examId)];
    }

    const [rows] = await db.query(query, params);
    return res.json({ success: true, total: rows.length, questions: rows, data: rows });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// ==========================================
// ENDPOINT SISWA (AMBIL SOAL & UJIAN)
// ==========================================

// Kunci jawaban tidak boleh sampai ke siswa sebelum ujiannya selesai
const withoutAnswerKey = ({ kunci_jawaban, ...question }) => question;

const getExamQuestions = async (examId) => {
  const [rows] = await db.query(
    'SELECT * FROM questions WHERE LOWER(TRIM(exam_id)) = ? ORDER BY id ASC',
    [normalizeExamIdValue(examId)]
  );
  return rows;
};

const isReviewOpen = async (examId) => {
  const [rows] = await db.query('SELECT pembahasan_dibuka FROM exams WHERE id = ?', [normalizeExamIdValue(examId)]);
  return Boolean(rows[0]?.pembahasan_dibuka);
};

/** Jawaban tersimpan selama ujian, ditimpa oleh kiriman terakhir. */
const getSessionAnswers = async (studentExamId, latest) => {
  const [rows] = await db.query(
    'SELECT question_id, jawaban_terpilih FROM student_answers WHERE student_exam_id = ?',
    [studentExamId]
  );
  return { ...answersFromRows(rows), ...(isPlainObject(latest) ? latest : {}) };
};

app.get('/api/exams', async (req, res) => {
  try {
    const userId = req.query.user_id;

    if (!userId) {
      const queryAll = `
        SELECT exams.*, mapel.nama_mapel AS mapel
        FROM exams
        JOIN mapel ON exams.mapel_id = mapel.id
        WHERE mapel.nama_mapel IN ('Matematika', 'Bahasa Indonesia')
        ORDER BY FIELD(exams.id, 'sd_bindo', 'sd_mtk', 'smp_bindo', 'smp_mtk', 'sma_smk_bindo', 'sma_smk_mtk')
      `;
      const [rows] = await db.query(queryAll);
      return res.json({ success: true, exams: rows });
    }

    const [userRows] = await db.query('SELECT * FROM users WHERE id = ?', [userId]);
    if (userRows.length === 0) {
      return res.status(404).json({ success: false, message: 'User tidak ditemukan' });
    }

    const user = userRows[0];
    const rawKelas = user.tingkat_kelas || user.kelas_id || req.query.kelas_id || req.query.tingkat_kelas || 6;
    const tingkatKelas = Number(rawKelas) || 6;
    const jenjangLabel = resolveJenjangLabel(tingkatKelas, req.query.jenjang);

    const queryStudent = `
      SELECT exams.*, mapel.nama_mapel AS mapel
      FROM exams
      JOIN mapel ON exams.mapel_id = mapel.id
      WHERE exams.jenjang = ?
        AND mapel.nama_mapel IN ('Matematika', 'Bahasa Indonesia')
      ORDER BY FIELD(exams.id, 'sd_bindo', 'sd_mtk', 'smp_bindo', 'smp_mtk', 'sma_smk_bindo', 'sma_smk_mtk')
    `;

    const [examRows] = await db.query(queryStudent, [jenjangLabel]);
    const [doneRows] = await db.query(
      `SELECT LOWER(TRIM(exam_id)) AS exam_id, score FROM student_exams
       WHERE user_id = ? AND status = 'completed' ORDER BY id DESC`,
      [user.id]
    );
    // Urut id menurun, jadi hasil pertama (id terkecil) yang dipakai
    const doneScores = new Map(doneRows.map((row) => [row.exam_id, Number(row.score || 0)]));
    const exams = examRows.map((exam) => ({
      ...exam,
      is_completed: doneScores.has(exam.id),
      score: doneScores.get(exam.id) ?? null
    }));

    return res.json({
      success: true,
      user: {
        id: user.id,
        nama: user.nama,
        email: user.email,
        sekolah: user.asal_sekolah || 'Sekolah',
        tingkat_kelas: tingkatKelas,
        kelas_id: tingkatKelas,
        jenjang: jenjangLabel
      },
      exams
    });
  } catch (error) {
    console.error('Error API exams:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/student/start-exam', async (req, res) => {
  try {
    const { user_id, exam_id } = req.body;
    if (!user_id || !exam_id) {
      return res.status(400).json({ success: false, message: 'user_id dan exam_id wajib diisi' });
    }

    const examIdStr = normalizeExamIdValue(exam_id);

    const [completedExam] = await db.query(
      `SELECT id, score FROM student_exams WHERE user_id = ? AND LOWER(TRIM(exam_id)) = ? AND status = 'completed' ORDER BY id LIMIT 1`,
      [user_id, examIdStr]
    );

    if (completedExam.length > 0) {
      return res.json({
        success: false,
        is_completed: true,
        message: 'Ujian ini sudah Anda selesaikan dan tidak dapat dikerjakan lagi.',
        student_exam_id: completedExam[0].id,
        final_score: Number(completedExam[0].score || 0),
        review_open: await isReviewOpen(examIdStr)
      });
    }

    const [existingExam] = await db.query(
      `SELECT id FROM student_exams WHERE user_id = ? AND LOWER(TRIM(exam_id)) = ? AND status = 'ongoing' ORDER BY id LIMIT 1`,
      [user_id, examIdStr]
    );

    let student_exam_id;
    if (existingExam.length > 0) {
      student_exam_id = existingExam[0].id;
    } else {
      const [insertResult] = await db.query(
        `INSERT INTO student_exams (user_id, exam_id, status) VALUES (?, ?, 'ongoing')`,
        [user_id, examIdStr]
      );
      student_exam_id = insertResult.insertId;
    }

    return res.json({
      success: true,
      is_completed: false,
      student_exam_id
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/student/answer', async (req, res) => {
  try {
    const { student_exam_id, question_id, jawaban } = req.body;

    if (!student_exam_id) {
      return res.status(400).json({
        success: false,
        message: 'student_exam_id tidak boleh kosong!'
      });
    }

    const [sessionRows] = await db.query('SELECT status FROM student_exams WHERE id = ?', [student_exam_id]);
    if (sessionRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Sesi ujian tidak ditemukan' });
    }
    if (sessionRows[0].status === 'completed') {
      return res.status(409).json({ success: false, is_completed: true, message: 'Ujian sudah selesai, jawaban tidak dapat diubah.' });
    }

    const formattedJawaban = typeof jawaban === 'object'
      ? JSON.stringify(jawaban)
      : jawaban;

    const query = `
      INSERT INTO student_answers (student_exam_id, question_id, jawaban_terpilih)
      VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE jawaban_terpilih = VALUES(jawaban_terpilih)
    `;

    await db.query(query, [student_exam_id, question_id, formattedJawaban]);

    return res.json({
      success: true,
      message: 'Jawaban berhasil disimpan'
    });
  } catch (error) {
    console.error('Error Simpan Jawaban:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal menyimpan jawaban: ' + error.message
    });
  }
});

app.post('/api/exam/finish', async (req, res) => {
  try {
    const { student_exam_id, duration } = req.body;
    const durationVal = Math.max(0, Math.round(Number(duration) || 0));

    const [examRow] = await db.query('SELECT user_id, exam_id FROM student_exams WHERE id = ?', [student_exam_id]);
    if (examRow.length === 0) {
      return res.status(404).json({ success: false, message: 'Sesi ujian tidak ditemukan' });
    }
    const userId = examRow[0].user_id;

    const questions = await getExamQuestions(examRow[0].exam_id);
    if (questions.length === 0) {
      return res.status(400).json({ success: false, message: 'Belum ada soal untuk ujian ini' });
    }

    // Gabungkan jawaban yang tersimpan selama ujian dengan kiriman terakhir,
    // supaya jawaban yang gagal terkirim di salah satu jalur tetap dinilai.
    const allAnswers = await getSessionAnswers(student_exam_id, req.body.answers);
    const finalAnswers = Object.fromEntries(
      questions.filter((q) => q.id in allAnswers).map((q) => [q.id, allAnswers[q.id]])
    );
    const { score: scoreVal, review: fullReview } = scoreExam(questions, finalAnswers);
    const review = (await isReviewOpen(examRow[0].exam_id)) ? fullReview : undefined;

    const findCompleted = async () => {
      const [rows] = await db.query(
        `SELECT score, status_bayes FROM student_exams
         WHERE user_id = ? AND LOWER(TRIM(exam_id)) = ? AND status = 'completed' ORDER BY id LIMIT 1`,
        [userId, normalizeExamIdValue(examRow[0].exam_id)]
      );
      return rows[0];
    };

    // Nilai pertama yang tersimpan bersifat final. Syarat status di UPDATE
    // mencegah dua permintaan bersamaan saling menimpa.
    let completed = await findCompleted();
    if (!completed) {
      const [updated] = await db.query(
        `UPDATE student_exams
         SET score = ?, skor_akhir = ?, status = 'completed', duration = ?, detail_jawaban = ?, finished_at = NOW()
         WHERE id = ? AND status <> 'completed'`,
        [scoreVal, scoreVal, durationVal, JSON.stringify(finalAnswers), student_exam_id]
      );
      if (updated.affectedRows === 0) completed = await findCompleted();
    }
    if (completed) {
      return res.status(409).json({
        success: false,
        is_completed: true,
        message: 'Ujian ini sudah selesai. Nilai yang tersimpan tidak dapat diubah.',
        final_score: Number(completed.score || 0),
        status_bayes: completed.status_bayes,
        review
      });
    }

    let bayesStatus = 'Sedang TKA';
    if (userId) {
      const [allCompleted] = await db.query(
        `SELECT score FROM student_exams WHERE user_id = ? AND status = 'completed'`,
        [userId]
      );

      if (allCompleted.length > 0) {
        const totalScoreAll = allCompleted.reduce((acc, curr) => acc + Number(curr.score || 0), 0);
        const averageScore = totalScoreAll / allCompleted.length;

        bayesStatus = await predictNaiveBayes(averageScore, db);

        await db.query(
          `UPDATE student_exams SET status_bayes = ? WHERE user_id = ? AND status = 'completed'`,
          [bayesStatus, userId]
        );
      }
    }

    return res.json({
      success: true,
      message: 'Ujian berhasil diselesaikan!',
      final_score: scoreVal,
      status_bayes: bayesStatus,
      review
    });
  } catch (error) {
    console.error('Error finish exam:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/student/review', async (req, res) => {
  try {
    const { user_id } = req.body;
    const examId = normalizeExamIdValue(req.body.exam_id);
    if (!(await isReviewOpen(examId))) {
      return res.status(403).json({ success: false, message: 'Pembahasan belum dibuka oleh admin.' });
    }

    const [sessions] = await db.query(
      `SELECT id, score, detail_jawaban FROM student_exams
       WHERE user_id = ? AND LOWER(TRIM(exam_id)) = ? AND status = 'completed' ORDER BY id LIMIT 1`,
      [user_id ?? null, examId]
    );
    if (sessions.length === 0) {
      return res.status(403).json({ success: false, message: 'Selesaikan ujian ini dulu untuk melihat pembahasan.' });
    }

    const [session] = sessions;
    let submitted = null;
    try {
      submitted = JSON.parse(session.detail_jawaban);
    } catch {}
    const answers = await getSessionAnswers(session.id, submitted);
    const { review } = scoreExam(await getExamQuestions(examId), answers);
    return res.json({
      success: true,
      student_exam_id: session.id,
      final_score: Number(session.score || 0),
      answers,
      review
    });
  } catch (error) {
    console.error('Error student review:', error);
    return res.status(500).json({ success: false, message: 'Terjadi kesalahan sistem' });
  }
});

app.get('/api/questions', async (req, res) => {
  try {
    const examId = req.query.exam_id;
    let query = 'SELECT * FROM questions ORDER BY id ASC';
    let params = [];

    if (examId) {
      query = 'SELECT * FROM questions WHERE LOWER(TRIM(exam_id)) = ? ORDER BY id ASC';
      params = [normalizeExamIdValue(examId)];
    }

    const [allRows] = await db.query(query, params);
    const rows = allRows.map(withoutAnswerKey);
    return res.json({ success: true, total: rows.length, questions: rows, data: rows });
  } catch (error) {
    console.error('Error fetching /api/questions:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/exams/:examId/questions', async (req, res) => {
  try {
    const examId = normalizeExamIdValue(req.params.examId);

    const questions = (await getExamQuestions(examId)).map(withoutAnswerKey);
    const [examInfo] = await db.query('SELECT * FROM exams WHERE LOWER(TRIM(id)) = ?', [examId]);

    return res.json({
      success: true,
      data: questions,
      questions,
      exam: examInfo.length > 0 ? examInfo[0] : null
    });
  } catch (error) {
    console.error('Error fetching questions:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

// ==========================================
// LEADERBOARD & ADMIN USERS
// ==========================================

app.get('/api/leaderboard', async (req, res) => {
  try {
    const currentUserId = req.query.user_id;
    const rawJenjang = String(req.query.jenjang || '').trim();
    const jenjangFilter = rawJenjang ? resolveJenjangLabel(null, rawJenjang) : '';

    let whereClause = "WHERE se.status = 'completed'";
    const params = [];

    if (jenjangFilter) {
      whereClause += ' AND e.jenjang = ?';
      params.push(jenjangFilter);
    }

    const topQuery = `
      SELECT
        u.id AS user_id,
        u.nama AS nama_siswa,
        u.asal_sekolah,
        COALESCE(NULLIF(e.jenjang, ''), '') AS jenjang,
        SUM(COALESCE(se.score, se.skor_akhir, 0)) AS score,
        SUM(COALESCE(se.duration, 0)) AS duration,
        MAX(COALESCE(se.status_bayes, 'Selesai')) AS status_bayes,
        COUNT(se.id) AS total_ujian_dikerjakan
      FROM student_exams se
      JOIN users u ON se.user_id = u.id
      LEFT JOIN exams e ON se.exam_id = e.id
      ${whereClause}
      GROUP BY u.id, u.nama, u.asal_sekolah, e.jenjang
      ORDER BY score DESC, duration ASC
    `;
    const [allRankings] = await db.query(topQuery, params);
    const leaderboardTop10 = allRankings.slice(0, 10);

    const [totalUsersRows] = await db.query(
      `SELECT COUNT(DISTINCT se.user_id) AS total
       FROM student_exams se
       LEFT JOIN exams e ON se.exam_id = e.id
       ${whereClause}`,
      params
    );
    const totalSiswaSelesai = totalUsersRows[0]?.total || allRankings.length;

    let userRankInfo = null;
    if (currentUserId && currentUserId !== 'undefined' && currentUserId !== 'null') {
      const userIndex = allRankings.findIndex((r) => String(r.user_id) === String(currentUserId));
      if (userIndex !== -1) {
        userRankInfo = {
          rank: userIndex + 1,
          ...allRankings[userIndex]
        };
      }
    }

    return res.json({
      success: true,
      jenjang: jenjangFilter || 'ALL',
      leaderboard: leaderboardTop10,
      userRank: userRankInfo,
      totalSiswa: totalSiswaSelesai
    });
  } catch (error) {
    console.error('Error leaderboard API:', error);
    return res.status(500).json({
      success: false,
      message: error.message,
      leaderboard: [],
      userRank: null,
      totalSiswa: 0
    });
  }
});

app.get('/api/admin/users', async (req, res) => {
  try {
    const query = `
      SELECT
        id,
        kelas_id,
        nama,
        email,
        exam_passcode,
        asal_sekolah,
        tingkat_kelas,
        role,
        COALESCE(login_count, 1) AS login_count,
        COALESCE(last_login, created_at) AS last_login,
        created_at
      FROM users
      ORDER BY created_at DESC, id DESC
    `;
    const [rows] = await db.query(query);
    const totalSiswa = rows.filter((u) => (u.role || 'siswa') !== 'admin').length;
    const totalAdmin = rows.filter((u) => u.role === 'admin').length;

    return res.json({
      success: true,
      users: rows,
      totalUsers: rows.length,
      totalSiswa,
      totalAdmin
    });
  } catch (error) {
    console.error('Error fetching users:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/admin/exams', async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT e.id, e.pembahasan_dibuka,
        (SELECT COUNT(DISTINCT se.user_id) FROM student_exams se
         JOIN users u ON u.id = se.user_id
         WHERE LOWER(TRIM(se.exam_id)) = e.id AND se.status <> 'completed') AS belum_selesai
      FROM exams e
    `);
    return res.json({
      success: true,
      exams: rows.map((row) => ({ ...row, pembahasan_dibuka: Boolean(row.pembahasan_dibuka) }))
    });
  } catch (error) {
    console.error('Error fetching admin exams:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

app.put('/api/admin/exams/:id/pembahasan', async (req, res) => {
  try {
    const { dibuka } = req.body || {};
    if (typeof dibuka !== 'boolean') {
      return res.status(400).json({ success: false, message: 'Nilai dibuka harus true atau false' });
    }
    const examId = normalizeExamIdValue(req.params.id);
    const [rows] = await db.query('SELECT id FROM exams WHERE id = ?', [examId]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Ujian tidak ditemukan' });
    }
    await db.query('UPDATE exams SET pembahasan_dibuka = ? WHERE id = ?', [dibuka ? 1 : 0, examId]);
    return res.json({ success: true, pembahasan_dibuka: dibuka });
  } catch (error) {
    console.error('Error update pembahasan:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/admin/results', async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT
        se.id, se.user_id, se.exam_id, se.status, se.status_bayes, se.finished_at,
        COALESCE(se.score, se.skor_akhir, 0) AS score,
        COALESCE(se.duration, 0) AS duration,
        u.nama, u.asal_sekolah,
        COALESCE(NULLIF(u.tingkat_kelas, ''), u.kelas_id) AS kelas,
        e.judul_ujian, e.jenjang
      FROM student_exams se
      LEFT JOIN users u ON u.id = se.user_id
      LEFT JOIN exams e ON e.id = LOWER(TRIM(se.exam_id))
      ORDER BY se.id DESC
    `);
    return res.json({
      success: true,
      results: rows.map((row) => ({ ...row, score: Number(row.score) }))
    });
  } catch (error) {
    console.error('Error fetching results:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

app.delete('/api/admin/users/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await db.query('DELETE FROM users WHERE id = ?', [id]);
    return res.json({ success: true, message: 'User berhasil dihapus' });
  } catch (error) {
    console.error('Error deleting user:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

// ==========================================
// RUN SERVER
// ==========================================
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Server Backend berjalan di http://localhost:${PORT}`);
});