import type { BatchStatement, DbAdapter } from './dbAdapter.ts';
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
    is_manual_entry INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    UNIQUE (full_name, class_id)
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

  // Safe migration for existing evidence_files table missing data_base64
  try {
    const cols = await db.all<{ name: string }>('PRAGMA table_info(evidence_files)');
    if (cols.length > 0 && !cols.some((c) => c.name === 'data_base64')) {
      await db.run("ALTER TABLE evidence_files ADD COLUMN data_base64 TEXT NOT NULL DEFAULT ''");
    }
  } catch {
    // ignore if unsupported or already present
  }

  const row = await db.get<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM classes');
  if (row && Number(row.cnt) > 0) {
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
