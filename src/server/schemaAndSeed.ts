import type { BatchStatement, DbAdapter } from './dbAdapter.ts';
import { normalizePhoneNumber } from './phoneUtils.ts';
import { recalculateAllPeriods } from './scoring.ts';
import { newId } from './webCryptoAuth.ts';

const SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS admin_profiles (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'admin',
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS admin_auth_config (
    id TEXT PRIMARY KEY,
    passcode_hash TEXT NOT NULL,
    passcode_salt TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS app_settings (
    id TEXT PRIMARY KEY,
    app_name TEXT NOT NULL,
    institution_name TEXT NOT NULL,
    logo_url TEXT NOT NULL DEFAULT '',
    allow_manual_name INTEGER NOT NULL DEFAULT 1,
    default_bonus_points REAL NOT NULL DEFAULT 10,
    deadline_policy TEXT NOT NULL DEFAULT 'allow_edit_before_verify',
    max_photo_size_kb INTEGER NOT NULL DEFAULT 512,
    photo_compression_quality REAL NOT NULL DEFAULT 0.75,
    leaderboard_enabled INTEGER NOT NULL DEFAULT 1,
    leaderboard_name_format TEXT NOT NULL DEFAULT 'full',
    active_period_id TEXT,
    allowed_methods_json TEXT NOT NULL DEFAULT '["checklist","photo","voice_note","video_url","text"]',
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS classes (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    sort_order INTEGER NOT NULL DEFAULT 1,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS students (
    id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE RESTRICT,
    student_code TEXT NOT NULL DEFAULT '',
    parent_name TEXT NOT NULL DEFAULT '',
    parent_phone1 TEXT NOT NULL DEFAULT '',
    parent_phone2 TEXT NOT NULL DEFAULT '',
    halaqah TEXT NOT NULL DEFAULT '',
    is_manual_entry INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    UNIQUE (full_name, class_id)
  )`,
  `CREATE TABLE IF NOT EXISTS schema_migrations (
    id TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS holiday_periods (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    academic_year TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    banner_url TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS holiday_tasks (
    id TEXT PRIMARY KEY,
    period_id TEXT NOT NULL REFERENCES holiday_periods(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    instructions TEXT NOT NULL DEFAULT '',
    day_number INTEGER NOT NULL,
    task_date TEXT NOT NULL,
    min_target REAL NOT NULL DEFAULT 1,
    target_unit TEXT NOT NULL DEFAULT 'Kali',
    submission_method TEXT NOT NULL DEFAULT 'checklist',
    deadline TEXT NOT NULL,
    requires_verification INTEGER NOT NULL DEFAULT 0,
    require_murojaah_detail INTEGER NOT NULL DEFAULT 0,
    require_quran_log INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 1,
    vocabulary_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS task_class_assignments (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES holiday_tasks(id) ON DELETE CASCADE,
    class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    UNIQUE (task_id, class_id)
  )`,
  `CREATE TABLE IF NOT EXISTS task_hadith_details (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES holiday_tasks(id) ON DELETE CASCADE,
    hadith_number INTEGER NOT NULL,
    hadith_title TEXT NOT NULL,
    is_selected INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS task_submissions (
    id TEXT PRIMARY KEY,
    period_id TEXT NOT NULL REFERENCES holiday_periods(id) ON DELETE CASCADE,
    task_id TEXT NOT NULL REFERENCES holiday_tasks(id) ON DELETE CASCADE,
    student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE RESTRICT,
    target_value REAL NOT NULL,
    realization_value REAL NOT NULL DEFAULT 0,
    text_response TEXT NOT NULL DEFAULT '',
    video_url TEXT NOT NULL DEFAULT '',
    evidence_key TEXT NOT NULL DEFAULT '',
    evidence_mime TEXT NOT NULL DEFAULT '',
    submission_meta_json TEXT NOT NULL DEFAULT '',
    base_score REAL NOT NULL DEFAULT 0,
    bonus_score REAL NOT NULL DEFAULT 0,
    total_score REAL NOT NULL DEFAULT 0,
    verification_status TEXT NOT NULL DEFAULT 'auto_approved',
    admin_note TEXT NOT NULL DEFAULT '',
    submitted_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (task_id, student_id)
  )`,
  `CREATE TABLE IF NOT EXISTS submission_history (
    id TEXT PRIMARY KEY,
    submission_id TEXT NOT NULL,
    student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    task_id TEXT NOT NULL REFERENCES holiday_tasks(id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    previous_realization REAL,
    new_realization REAL,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS daily_progress (
    id TEXT PRIMARY KEY,
    period_id TEXT NOT NULL REFERENCES holiday_periods(id) ON DELETE CASCADE,
    student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    task_date TEXT NOT NULL,
    day_number INTEGER NOT NULL,
    total_tasks INTEGER NOT NULL DEFAULT 0,
    completed_tasks INTEGER NOT NULL DEFAULT 0,
    completion_percent REAL NOT NULL DEFAULT 0,
    bonus_points REAL NOT NULL DEFAULT 0,
    achievement_score REAL NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    UNIQUE (period_id, student_id, task_date)
  )`,
  `CREATE TABLE IF NOT EXISTS period_progress (
    id TEXT PRIMARY KEY,
    period_id TEXT NOT NULL REFERENCES holiday_periods(id) ON DELETE CASCADE,
    student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE RESTRICT,
    total_assigned_tasks INTEGER NOT NULL DEFAULT 0,
    completed_tasks INTEGER NOT NULL DEFAULT 0,
    completion_percent REAL NOT NULL DEFAULT 0,
    total_bonus REAL NOT NULL DEFAULT 0,
    achievement_score REAL NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    UNIQUE (period_id, student_id)
  )`,
  `CREATE TABLE IF NOT EXISTS evidence_files (
    file_key TEXT PRIMARY KEY,
    owner_student_id TEXT,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    is_public_asset INTEGER NOT NULL DEFAULT 0,
    data_base64 TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`,
];

function addDaysIso(baseIsoDate: string, offsetDays: number): string {
  const date = new Date(`${baseIsoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

const initializedDbs = new WeakSet<DbAdapter>();
const initInFlight = new WeakMap<DbAdapter, Promise<void>>();

async function runSchemaAndSeed(db: DbAdapter): Promise<void> {
  await db.batch(SCHEMA_STATEMENTS.map((sql) => ({ sql })));

  // Safe migration for existing tables missing newer columns
  try {
    const evCols = await db.all<{ name: string }>('PRAGMA table_info(evidence_files)');
    if (evCols.length > 0 && !evCols.some((c) => c.name === 'data_base64')) {
      await db.run("ALTER TABLE evidence_files ADD COLUMN data_base64 TEXT NOT NULL DEFAULT ''");
    }

    const taskCols = await db.all<{ name: string }>('PRAGMA table_info(holiday_tasks)');
    if (taskCols.length > 0 && !taskCols.some((c) => c.name === 'require_murojaah_detail')) {
      await db.run(
        'ALTER TABLE holiday_tasks ADD COLUMN require_murojaah_detail INTEGER NOT NULL DEFAULT 0',
      );
    }
    if (taskCols.length > 0 && !taskCols.some((c) => c.name === 'require_quran_log')) {
      await db.run(
        'ALTER TABLE holiday_tasks ADD COLUMN require_quran_log INTEGER NOT NULL DEFAULT 0',
      );
    }

    const subCols = await db.all<{ name: string }>('PRAGMA table_info(task_submissions)');
    if (subCols.length > 0 && !subCols.some((c) => c.name === 'submission_meta_json')) {
      await db.run(
        "ALTER TABLE task_submissions ADD COLUMN submission_meta_json TEXT NOT NULL DEFAULT ''",
      );
    }

    const studentCols = await db.all<{ name: string }>('PRAGMA table_info(students)');
    if (studentCols.length > 0) {
      if (!studentCols.some((c) => c.name === 'student_code')) {
        await db.run("ALTER TABLE students ADD COLUMN student_code TEXT NOT NULL DEFAULT ''");
      }
      if (!studentCols.some((c) => c.name === 'parent_name')) {
        await db.run("ALTER TABLE students ADD COLUMN parent_name TEXT NOT NULL DEFAULT ''");
      }
      if (!studentCols.some((c) => c.name === 'parent_phone1')) {
        await db.run("ALTER TABLE students ADD COLUMN parent_phone1 TEXT NOT NULL DEFAULT ''");
      }
      if (!studentCols.some((c) => c.name === 'parent_phone2')) {
        await db.run("ALTER TABLE students ADD COLUMN parent_phone2 TEXT NOT NULL DEFAULT ''");
      }
      if (!studentCols.some((c) => c.name === 'halaqah')) {
        await db.run("ALTER TABLE students ADD COLUMN halaqah TEXT NOT NULL DEFAULT ''");
      }
    }
  } catch {
    // ignore if unsupported or already present
  }

  const row = await db.get<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM classes');
  if (row && Number(row.cnt) > 0) {
    await applyCsvStudentsMigration(db);
    return;
  }

  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const activePeriodId = 'per_sem_ganjil_1448';
  const pastPeriodId = 'per_akhir_tahun_1447';

  const seedStmts: BatchStatement[] = [
    {
      sql: `INSERT OR IGNORE INTO admin_profiles (id, email, display_name, role, is_active, created_at)
            VALUES (?, ?, ?, ?, ?, ?)`,
      params: [
        'admin_mahad_root',
        'mahad.annama2627@gmail.com',
        "Admin Utama Ma'had An-Nama'",
        'super_admin',
        1,
        now,
      ],
    },
    {
      sql: `INSERT OR IGNORE INTO holiday_periods (id, name, academic_year, start_date, end_date, description, banner_url, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        activePeriodId,
        'Liburan Semester Ganjil 1448 H',
        '2026/2027',
        today,
        addDaysIso(today, 13),
        "Program pemantauan murojaah Al-Qur'an, hadits, nazham, kosakata bahasa Arab, dan ibadah harian santri selama masa liburan semester.",
        '/src/assets/images/period_banner_ramadhan_1797348313601.jpg',
        'active',
        now,
      ],
    },
    {
      sql: `INSERT OR IGNORE INTO holiday_periods (id, name, academic_year, start_date, end_date, description, banner_url, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        pastPeriodId,
        'Liburan Akhir Tahun 1447 H',
        '2025/2026',
        addDaysIso(today, -90),
        addDaysIso(today, -76),
        'Arsip jurnal kegiatan liburan akhir tahun ajaran sebelumnya.',
        '/src/assets/images/period_banner_semester_1797348314971.jpg',
        'completed',
        now,
      ],
    },
    {
      sql: `INSERT OR IGNORE INTO app_settings (
              id, app_name, institution_name, logo_url, allow_manual_name,
              default_bonus_points, deadline_policy, max_photo_size_kb,
              photo_compression_quality, leaderboard_enabled, leaderboard_name_format,
              active_period_id, allowed_methods_json, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        'global',
        "JURNAL LIBURAN MA'HAD AN-NAMA'",
        "Ma'had An-Nama'",
        '/src/assets/images/mahad_logo_emblem_1797348313136.jpg',
        1,
        10,
        'allow_edit_before_verify',
        512,
        0.75,
        1,
        'full',
        activePeriodId,
        JSON.stringify(['checklist', 'photo', 'voice_note', 'video_url', 'text']),
        now,
      ],
    },
  ];

  const classesSeed = [
    { id: 'cls_4sd', name: 'Kelas 4 SD', sortOrder: 1 },
    { id: 'cls_5sd', name: 'Kelas 5 SD', sortOrder: 2 },
    { id: 'cls_6sd', name: 'Kelas 6 SD', sortOrder: 3 },
    { id: 'cls_7smp', name: 'Kelas 7 SMP', sortOrder: 4 },
    { id: 'cls_8smp', name: 'Kelas 8 SMP', sortOrder: 5 },
    { id: 'cls_9smp', name: 'Kelas 9 SMP', sortOrder: 6 },
  ];

  for (const cls of classesSeed) {
    seedStmts.push({
      sql: 'INSERT OR IGNORE INTO classes (id, name, sort_order, is_active, created_at) VALUES (?, ?, ?, 1, ?)',
      params: [cls.id, cls.name, cls.sortOrder, now],
    });
  }

  const studentsSeed = [
    { id: 'stu_ahmad_fauzan', fullName: 'Ahmad Fauzan', classId: 'cls_4sd' },
    { id: 'stu_muhammad_zaid', fullName: 'Muhammad Zaid', classId: 'cls_5sd' },
    { id: 'stu_abdullah_firdaus', fullName: 'Abdullah Firdaus', classId: 'cls_6sd' },
    { id: 'stu_abdurrahman', fullName: 'Abdurrahman', classId: 'cls_7smp' },
    { id: 'stu_muhammad_ibrahim', fullName: 'Muhammad Ibrahim', classId: 'cls_8smp' },
    { id: 'stu_ahmad_syafiq', fullName: 'Ahmad Syafiq', classId: 'cls_9smp' },
    { id: 'stu_muhammad_harits', fullName: 'Muhammad Harits', classId: 'cls_4sd' },
    { id: 'stu_abdullah_fikri', fullName: 'Abdullah Fikri', classId: 'cls_5sd' },
  ];

  for (const s of studentsSeed) {
    seedStmts.push({
      sql: 'INSERT OR IGNORE INTO students (id, full_name, class_id, is_manual_entry, is_active, created_at) VALUES (?, ?, ?, 0, 1, ?)',
      params: [s.id, s.fullName, s.classId, now],
    });
  }

  const allClassIds = classesSeed.map((c) => c.id);
  const sdClassIds = ['cls_4sd', 'cls_5sd', 'cls_6sd'];
  const smpClassIds = ['cls_7smp', 'cls_8smp', 'cls_9smp'];

  const tasksSeed = [
    {
      id: 'tsk_d1_quran',
      periodId: activePeriodId,
      title: "Murojaah Hafalan Al-Qur'an",
      instructions: 'Murajaah hafalan minimal 1 halaman bersama orang tua atau kirim rekaman voice note.',
      dayNumber: 1,
      taskDate: today,
      minTarget: 1,
      targetUnit: 'Halaman',
      submissionMethod: 'checklist',
      deadline: `${today}T21:00:00`,
      requiresVerification: 0,
      sortOrder: 1,
      classes: allClassIds,
      vocab: [],
      hadiths: [],
    },
    {
      id: 'tsk_d1_hadits',
      periodId: activePeriodId,
      title: "Murojaah Hadits Arba'in",
      instructions: "Menghafal dan mengulang Hadits Arba'in pilihan sesuai daftar hadits.",
      dayNumber: 1,
      taskDate: today,
      minTarget: 3,
      targetUnit: 'Hadits',
      submissionMethod: 'checklist',
      deadline: `${today}T21:00:00`,
      requiresVerification: 0,
      sortOrder: 2,
      classes: smpClassIds,
      vocab: [],
      hadiths: [
        { num: 1, title: 'Niat' },
        { num: 2, title: 'Islam, Iman, dan Ihsan' },
        { num: 3, title: 'Rukun Islam' },
      ],
    },
    {
      id: 'tsk_d1_nazham',
      periodId: activePeriodId,
      title: 'Murojaah Nazham Tuhfatul Athfal',
      instructions: 'Ulangi bacaan nazham minimal 5 bait dengan tartil dan kirimkan voice note.',
      dayNumber: 1,
      taskDate: today,
      minTarget: 5,
      targetUnit: 'Bait',
      submissionMethod: 'voice_note',
      deadline: `${today}T21:00:00`,
      requiresVerification: 0,
      sortOrder: 3,
      classes: allClassIds,
      vocab: [],
      hadiths: [],
    },
    {
      id: 'tsk_d1_mufrodat',
      periodId: activePeriodId,
      title: 'Setoran Kosakata Bahasa Arab',
      instructions: 'Tuliskan ulang kosakata bahasa Arab beserta artinya dan hafalkan bersama orang tua.',
      dayNumber: 1,
      taskDate: today,
      minTarget: 5,
      targetUnit: 'Kosakata',
      submissionMethod: 'text',
      deadline: `${today}T21:00:00`,
      requiresVerification: 0,
      sortOrder: 4,
      classes: sdClassIds,
      vocab: [
        'Kitabun (Buku)',
        'Qolamun (Pena)',
        'Baitun (Rumah)',
        'Masjidun (Masjid)',
        'Madrasatun (Sekolah)',
      ],
      hadiths: [],
    },
    {
      id: 'tsk_d1_sholat',
      periodId: activePeriodId,
      title: 'Shalat Berjamaah & Birrul Walidain',
      instructions:
        'Foto kegiatan membantu orang tua di rumah atau dokumentasi tadarus setelah shalat berjamaah.',
      dayNumber: 1,
      taskDate: today,
      minTarget: 5,
      targetUnit: 'Waktu',
      submissionMethod: 'photo',
      deadline: `${today}T22:00:00`,
      requiresVerification: 1,
      sortOrder: 5,
      classes: allClassIds,
      vocab: [],
      hadiths: [],
    },
    {
      id: 'tsk_d2_quran',
      periodId: activePeriodId,
      title: "Murojaah Hafalan Al-Qur'an",
      instructions: 'Lanjutkan murojaah minimal 1 halaman dari surat terakhir yang dihafal.',
      dayNumber: 2,
      taskDate: addDaysIso(today, 1),
      minTarget: 1,
      targetUnit: 'Halaman',
      submissionMethod: 'voice_note',
      deadline: `${addDaysIso(today, 1)}T21:00:00`,
      requiresVerification: 0,
      sortOrder: 1,
      classes: allClassIds,
      vocab: [],
      hadiths: [],
    },
    {
      id: 'tsk_d2_video',
      periodId: activePeriodId,
      title: 'Praktik Adab & Doa Harian',
      instructions:
        'Kirimkan tautan video singkat (YouTube Unlisted / Google Drive) praktik doa sehari-hari.',
      dayNumber: 2,
      taskDate: addDaysIso(today, 1),
      minTarget: 2,
      targetUnit: 'Doa',
      submissionMethod: 'video_url',
      deadline: `${addDaysIso(today, 1)}T21:00:00`,
      requiresVerification: 0,
      sortOrder: 2,
      classes: allClassIds,
      vocab: [],
      hadiths: [],
    },
    {
      id: 'tsk_d2_hadits',
      periodId: activePeriodId,
      title: "Murojaah Hadits Arba'in Lanjutan",
      instructions: 'Setorkan hafalan hadits ke-4 dan ke-5 beserta intisari hadits.',
      dayNumber: 2,
      taskDate: addDaysIso(today, 1),
      minTarget: 2,
      targetUnit: 'Hadits',
      submissionMethod: 'text',
      deadline: `${addDaysIso(today, 1)}T21:00:00`,
      requiresVerification: 0,
      sortOrder: 3,
      classes: smpClassIds,
      vocab: [],
      hadiths: [
        { num: 4, title: 'Proses Penciptaan Manusia' },
        { num: 5, title: 'Larangan Mengada-ada dalam Agama' },
      ],
    },
    {
      id: 'tsk_past_quran',
      periodId: pastPeriodId,
      title: 'Khataman & Murojaah Akhir Tahun',
      instructions: 'Menyelesaikan target murojaah akhir tahun ajaran.',
      dayNumber: 1,
      taskDate: addDaysIso(today, -90),
      minTarget: 2,
      targetUnit: 'Halaman',
      submissionMethod: 'checklist',
      deadline: `${addDaysIso(today, -89)}T21:00:00`,
      requiresVerification: 0,
      sortOrder: 1,
      classes: allClassIds,
      vocab: [],
      hadiths: [],
    },
  ];

  for (const t of tasksSeed) {
    seedStmts.push({
      sql: `INSERT OR IGNORE INTO holiday_tasks (
        id, period_id, title, instructions, day_number, task_date,
        min_target, target_unit, submission_method, deadline,
        requires_verification, is_active, sort_order, vocabulary_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
      params: [
        t.id,
        t.periodId,
        t.title,
        t.instructions,
        t.dayNumber,
        t.taskDate,
        t.minTarget,
        t.targetUnit,
        t.submissionMethod,
        t.deadline,
        t.requiresVerification,
        t.sortOrder,
        JSON.stringify(t.vocab),
        now,
      ],
    });
    for (const cid of t.classes) {
      seedStmts.push({
        sql: 'INSERT OR IGNORE INTO task_class_assignments (id, task_id, class_id, created_at) VALUES (?, ?, ?, ?)',
        params: [newId('tca'), t.id, cid, now],
      });
    }
    for (const h of t.hadiths) {
      seedStmts.push({
        sql: 'INSERT OR IGNORE INTO task_hadith_details (id, task_id, hadith_number, hadith_title, is_selected, created_at) VALUES (?, ?, ?, ?, 1, ?)',
        params: [newId('thd'), t.id, h.num, h.title, now],
      });
    }
  }

  const sampleSubs = [
    {
      id: 'sub_seed_1',
      periodId: activePeriodId,
      taskId: 'tsk_d1_quran',
      studentId: 'stu_ahmad_fauzan',
      classId: 'cls_4sd',
      target: 1,
      real: 2,
      text: 'Alhamdulillah murojaah Juz 30 (An-Naba - An-Naziat)',
      status: 'auto_approved',
    },
    {
      id: 'sub_seed_2',
      periodId: activePeriodId,
      taskId: 'tsk_d1_mufrodat',
      studentId: 'stu_ahmad_fauzan',
      classId: 'cls_4sd',
      target: 5,
      real: 6,
      text: 'Kitabun, Qolamun, Baitun, Masjidun, Madrasatun, Maktabun',
      status: 'auto_approved',
    },
    {
      id: 'sub_seed_3',
      periodId: activePeriodId,
      taskId: 'tsk_d1_quran',
      studentId: 'stu_abdurrahman',
      classId: 'cls_7smp',
      target: 1,
      real: 3,
      text: 'Murojaah Surah Al-Mulk lengkap',
      status: 'auto_approved',
    },
    {
      id: 'sub_seed_4',
      periodId: activePeriodId,
      taskId: 'tsk_d1_hadits',
      studentId: 'stu_abdurrahman',
      classId: 'cls_7smp',
      target: 3,
      real: 4,
      text: 'Sudah menyetorkan Hadits 1, 2, 3, dan 4 kepada Abi.',
      status: 'auto_approved',
    },
    {
      id: 'sub_seed_5',
      periodId: activePeriodId,
      taskId: 'tsk_d1_quran',
      studentId: 'stu_muhammad_zaid',
      classId: 'cls_5sd',
      target: 1,
      real: 1,
      text: 'Selesai murojaah 1 halaman',
      status: 'auto_approved',
    },
    {
      id: 'sub_seed_6',
      periodId: pastPeriodId,
      taskId: 'tsk_past_quran',
      studentId: 'stu_abdurrahman',
      classId: 'cls_7smp',
      target: 2,
      real: 3,
      text: 'Tuntas murojaah akhir tahun',
      status: 'auto_approved',
    },
    {
      id: 'sub_seed_7',
      periodId: pastPeriodId,
      taskId: 'tsk_past_quran',
      studentId: 'stu_ahmad_fauzan',
      classId: 'cls_4sd',
      target: 2,
      real: 2,
      text: 'Tuntas target 2 halaman',
      status: 'auto_approved',
    },
  ];

  for (const sub of sampleSubs) {
    seedStmts.push({
      sql: `INSERT OR IGNORE INTO task_submissions (
        id, period_id, task_id, student_id, class_id, target_value, realization_value,
        text_response, video_url, evidence_key, evidence_mime, base_score, bonus_score, total_score,
        verification_status, admin_note, submitted_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', '', '', 0, 0, 0, ?, '', ?, ?)`,
      params: [
        sub.id,
        sub.periodId,
        sub.taskId,
        sub.studentId,
        sub.classId,
        sub.target,
        sub.real,
        sub.text,
        sub.status,
        now,
        now,
      ],
    });
    seedStmts.push({
      sql: `INSERT OR IGNORE INTO submission_history (id, submission_id, student_id, task_id, action, previous_realization, new_realization, note, created_at)
            VALUES (?, ?, ?, ?, 'created', NULL, ?, 'Pengumpulan awal tercatat', ?)`,
      params: [newId('hist'), sub.id, sub.studentId, sub.taskId, sub.real, now],
    });
  }

  await db.batch(seedStmts);
  await applyCsvStudentsMigration(db);
  await recalculateAllPeriods(db);
}

const CSV_STUDENTS_SEED: Array<{
  code: string;
  fullName: string;
  halaqah: string;
  phone1: string;
  phone2: string;
  className: string;
  parentName: string;
}> = [
  { code: 'SNT-024', fullName: 'Abdullah Al Fattah', halaqah: 'Halaqah Ust Rido', phone1: '08113645589', phone2: '082245524506', className: 'Kelas 7', parentName: 'Pak Aries' },
  { code: 'SNT-009', fullName: 'Ahmad Nicholas Arkana Widyanto', halaqah: 'Halaqah Ust Abdullah', phone1: '082331482010', phone2: '', className: 'Kelas 8', parentName: 'Pak Dani' },
  { code: 'SNT-010', fullName: 'Ahsan Yusuf Damar Mustika', halaqah: 'Halaqah Ust Safara', phone1: '085259378800', phone2: '081335294978', className: 'Kelas 8', parentName: 'Bu Anindita' },
  { code: 'SNT-001', fullName: 'Akhdan Naufal Nayif Daeng', halaqah: 'Halaqah Ust Rido', phone1: '082339414262', phone2: '', className: 'Kelas 9', parentName: 'Pak Usman' },
  { code: 'SNT-011', fullName: 'Akhtar Shidqi Ardiona', halaqah: 'Halaqah Ust Umar', phone1: '081317787780 (Bunda)', phone2: '', className: 'Kelas 8', parentName: 'Pak Cahyo' },
  { code: 'SNT-012', fullName: 'Akira Ahmad Deedat', halaqah: 'Halaqah Ust Abdullah', phone1: '082335364832', phone2: '082335364832', className: 'Kelas 8', parentName: 'Pak Kukuh Santoso' },
  { code: 'SNT-002', fullName: 'Andromeda Asmara', halaqah: 'Halaqah Ust Safara', phone1: '085777897667', phone2: '085791811130', className: 'Kelas 9', parentName: 'Bu Ning Khotimah' },
  { code: 'SNT-003', fullName: 'Daffa Sufyaan Kamiil', halaqah: 'Halaqah Ust Rido', phone1: '085706615069', phone2: '', className: 'Kelas 9', parentName: 'Bu Rita' },
  { code: 'SNT-013', fullName: 'Fadhil Irsyad Muhammad', halaqah: 'Halaqah Ust Umar', phone1: '081332474893', phone2: '', className: 'Kelas 8', parentName: 'Pak Salahudin' },
  { code: 'SNT-014', fullName: 'Faeyza Ahmad Barra A.Z.F', halaqah: 'Halaqah Ust Safara', phone1: '08986343935', phone2: '081217896419', className: 'Kelas 8', parentName: 'Pak Barokah' },
  { code: 'SNT-004', fullName: 'Faeyza Alvian Djajasinga', halaqah: 'Halaqah Ust Safara', phone1: '08986343935', phone2: '081217896419', className: 'Kelas 9', parentName: 'Bu Novi' },
  { code: 'SNT-005', fullName: 'Hans Ramadhan Tristian Parama', halaqah: 'Halaqah Ust Safara', phone1: '081333710208', phone2: '085236607919', className: 'Kelas 9', parentName: 'Bu Kurnia' },
  { code: 'SNT-007', fullName: 'M. Syafiq Al Khawarismi', halaqah: 'Halaqah Ust Umar', phone1: '085755345517', phone2: '085646793369', className: 'Kelas 9', parentName: 'Pak Syaifudin' },
  { code: 'SNT-015', fullName: 'Maher Hisyam Abdullah Alkatiri', halaqah: 'Halaqah Ust Abdullah', phone1: '081239502038', phone2: '081236788115', className: 'Kelas 8', parentName: 'Bu Rakhmi' },
  { code: 'SNT-006', fullName: 'Muhammad', halaqah: 'Halaqah Ust Umar', phone1: '081259013248', phone2: '', className: 'Kelas 9', parentName: 'Bu Lusiana' },
  { code: 'SNT-016', fullName: 'Muhammad Akhtar Al Ehsan', halaqah: 'Halaqah Ust Abdullah', phone1: '08139170204', phone2: '08139170204', className: 'Kelas 8', parentName: 'Pak Abdullah' },
  { code: 'SNT-025', fullName: 'Muhammad Alzam Razky Al Ghafiqi', halaqah: 'Halaqah Ust Rido', phone1: '082277224614', phone2: '', className: 'Kelas 7', parentName: 'Pak Ismala' },
  { code: 'SNT-017', fullName: 'Muhammad Athallah Sultansyah', halaqah: 'Halaqah Ust Umar', phone1: '0851-8465-9595', phone2: '0813-8797-343', className: 'Kelas 8', parentName: 'Bu Nilam' },
  { code: 'SNT-018', fullName: 'Muhammad Azmi Fauzan Muhyiddin', halaqah: 'Halaqah Ust Abdullah', phone1: '087841345615', phone2: '', className: 'Kelas 8', parentName: 'Pak Farhan' },
  { code: 'SNT-019', fullName: 'Muhammad Danish Naufal El Haq', halaqah: 'Halaqah Ust Umar', phone1: '085707802573', phone2: '085707802573', className: 'Kelas 8', parentName: 'Pak Dani' },
  { code: 'SNT-020', fullName: 'Muhammad Gibran Athar Romadhon', halaqah: 'Halaqah Ust Umar', phone1: '085850406407', phone2: '', className: 'Kelas 8', parentName: 'Pak Akhirul Romadhon' },
  { code: 'SNT-021', fullName: 'Muhammad Raziq Haidar', halaqah: 'Halaqah Ust Safara', phone1: '085258055015', phone2: '085334882516', className: 'Kelas 8', parentName: 'Pak Andi' },
  { code: 'SNT-022', fullName: 'Rakha Ardiansyah', halaqah: 'Halaqah Ust Rido', phone1: '081235060675', phone2: '0877-3118-4910', className: 'Kelas 8', parentName: 'Pak Yusriel' },
  { code: 'SNT-026', fullName: 'Raziq Hanan Fahrizal', halaqah: 'Halaqah Ust Rido', phone1: '08117740909', phone2: '08117740808 (ayah)', className: 'Kelas 7', parentName: 'Bu Binar' },
  { code: 'SNT-008', fullName: 'Saif Kafeela Al Islam', halaqah: 'Halaqah Ust Safara', phone1: '081331211221', phone2: '', className: 'Kelas 9', parentName: 'Pak Endy' },
  { code: 'SNT-023', fullName: 'Syauqi Arkan', halaqah: 'Halaqah Ust Abdullah', phone1: '081271461926', phone2: '081357312234', className: 'Kelas 8', parentName: 'Pak Edhi' },
];

async function applyCsvStudentsMigration(db: DbAdapter): Promise<void> {
  const migrationId = 'seed_csv_students_20261216';
  const applied = await db.get<{ id: string }>(
    'SELECT id FROM schema_migrations WHERE id = ?',
    migrationId,
  );
  if (applied) return;

  const now = new Date().toISOString();
  const existingClasses = await db.all<{ id: string; name: string; sort_order: number }>(
    'SELECT id, name, sort_order FROM classes',
  );
  const classIdByLowerName = new Map<string, string>();
  for (const c of existingClasses) {
    classIdByLowerName.set(c.name.trim().toLowerCase(), c.id);
  }

  let nextSort =
    existingClasses.reduce((mx, c) => Math.max(mx, Number(c.sort_order || 0)), 0) + 1;
  const targetClasses = [
    { defaultId: 'cls_7', name: 'Kelas 7', smpFallbackId: 'cls_7smp' },
    { defaultId: 'cls_8', name: 'Kelas 8', smpFallbackId: 'cls_8smp' },
    { defaultId: 'cls_9', name: 'Kelas 9', smpFallbackId: 'cls_9smp' },
  ];

  const stmts: BatchStatement[] = [];
  const resolvedClassMap = new Map<string, string>();
  const smpToCsvPairs: Array<{ smpId: string; csvId: string }> = [];

  for (const tc of targetClasses) {
    const existingId = classIdByLowerName.get(tc.name.toLowerCase());
    if (existingId) {
      resolvedClassMap.set(tc.name, existingId);
      smpToCsvPairs.push({ smpId: tc.smpFallbackId, csvId: existingId });
    } else {
      stmts.push({
        sql: 'INSERT OR IGNORE INTO classes (id, name, sort_order, is_active, created_at) VALUES (?, ?, ?, 1, ?)',
        params: [tc.defaultId, tc.name, nextSort++, now],
      });
      resolvedClassMap.set(tc.name, tc.defaultId);
      smpToCsvPairs.push({ smpId: tc.smpFallbackId, csvId: tc.defaultId });
    }
  }

  const existingStudents = await db.all<{ id: string; full_name: string; student_code: string }>(
    'SELECT id, full_name, student_code FROM students',
  );
  const studentByCode = new Map<string, string>();
  const studentByLowerName = new Map<string, string>();
  for (const s of existingStudents) {
    if (s.student_code) studentByCode.set(s.student_code.trim().toLowerCase(), s.id);
    studentByLowerName.set(s.full_name.trim().toLowerCase(), s.id);
  }

  for (const item of CSV_STUDENTS_SEED) {
    const targetClassId = resolvedClassMap.get(item.className);
    if (!targetClassId) continue;

    const p1 = normalizePhoneNumber(item.phone1);
    const p2 = normalizePhoneNumber(item.phone2);
    const existingId =
      studentByCode.get(item.code.toLowerCase()) ||
      studentByLowerName.get(item.fullName.toLowerCase());

    if (existingId) {
      stmts.push({
        sql: `UPDATE students
              SET student_code = ?, parent_name = ?, parent_phone1 = ?, parent_phone2 = ?, halaqah = ?, is_active = 1
              WHERE id = ?`,
        params: [item.code, item.parentName, p1, p2, item.halaqah, existingId],
      });
    } else {
      const stuId = `stu_${item.code.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
      stmts.push({
        sql: `INSERT OR IGNORE INTO students (
                id, full_name, class_id, student_code, parent_name, parent_phone1, parent_phone2, halaqah,
                is_manual_entry, is_active, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?)`,
        params: [stuId, item.fullName, targetClassId, item.code, item.parentName, p1, p2, item.halaqah, now],
      });
    }
  }

  // Link existing tasks that cover SMP classes to Kelas 7 / 8 / 9 so seeded tasks appear right away
  const taskAssignments = await db.all<{ task_id: string; class_id: string }>(
    'SELECT task_id, class_id FROM task_class_assignments',
  );
  const existingTaskSet = new Set(taskAssignments.map((ta) => `${ta.task_id}::${ta.class_id}`));
  for (const pair of smpToCsvPairs) {
    for (const ta of taskAssignments) {
      if (ta.class_id === pair.smpId && !existingTaskSet.has(`${ta.task_id}::${pair.csvId}`)) {
        stmts.push({
          sql: 'INSERT OR IGNORE INTO task_class_assignments (id, task_id, class_id, created_at) VALUES (?, ?, ?, ?)',
          params: [newId('tca'), ta.task_id, pair.csvId, now],
        });
        existingTaskSet.add(`${ta.task_id}::${pair.csvId}`);
      }
    }
  }

  stmts.push({
    sql: 'INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES (?, ?)',
    params: [migrationId, now],
  });

  if (stmts.length > 0) {
    await db.batch(stmts);
  }
  await recalculateAllPeriods(db);
}

export async function ensureDatabaseReady(db: DbAdapter): Promise<void> {
  if (initializedDbs.has(db)) return;
  const existing = initInFlight.get(db);
  if (existing) {
    await existing;
    return;
  }
  const promise = runSchemaAndSeed(db)
    .then(() => {
      initializedDbs.add(db);
    })
    .finally(() => {
      initInFlight.delete(db);
    });
  initInFlight.set(db, promise);
  await promise;
}
