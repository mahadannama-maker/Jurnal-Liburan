import firebaseConfig from '../../firebase-applet-config.json';
import { getQuranSurah } from '../data/quranSurahs.ts';
import type { SubmissionMeta } from '../types/domain.ts';
import { base64ToUint8, type BatchStatement, type DbAdapter, type EvidenceStore } from './dbAdapter.ts';
import { normalizePhoneNumber, phonesMatch } from './phoneUtils.ts';
import { ensureDatabaseReady } from './schemaAndSeed.ts';
import { recalculateAllForPeriod, recalculateAllPeriods, recalculateStudentProgress } from './scoring.ts';
import {
  type AdminSessionPayload,
  getAdminAuthStatus,
  hashPasscode,
  newId,
  type ParentSessionPayload,
  randomHex,
  resolveSessionSecret,
  signSessionToken,
  timingSafeEqualStr,
  verifyAdminCredential,
  verifyPasscode,
  verifySessionToken,
} from './webCryptoAuth.ts';
import { buildXlsxBuffer } from './xlsx.ts';

export interface ApiEnvContext {
  db: DbAdapter;
  evidence: EvidenceStore;
  adminPasscode?: string;
  sessionSecret?: string;
  firebaseProjectId?: string;
}

function jsonResponse(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
  });
}

function csvResponse(csv: string, filename: string): Response {
  return new Response(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
}

async function readJsonBody<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    return {} as T;
  }
}

function abbreviateName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length <= 1) return fullName;
  const first = parts[0];
  const initials = parts
    .slice(1)
    .map((p) => `${p.charAt(0).toUpperCase()}.`)
    .join(' ');
  return `${first} ${initials}`;
}

function sanitizeHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function parseCsvLines(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  const normalized = csvText.replace(/^\uFEFF/, '');
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    const next = normalized[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',' || ch === ';') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
  }
  return rows;
}

function mapPeriod(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    name: String(r.name),
    academicYear: String(r.academic_year),
    startDate: String(r.start_date),
    endDate: String(r.end_date),
    description: String(r.description || ''),
    bannerUrl: String(r.banner_url || ''),
    status: String(r.status),
    createdAt: String(r.created_at),
    taskCount: r.task_count !== undefined ? Number(r.task_count) : undefined,
  };
}

function mapSubmission(r: Record<string, unknown>) {
  let submissionMeta: SubmissionMeta | null = null;
  if (r.submission_meta_json && String(r.submission_meta_json).trim()) {
    try {
      const parsed = JSON.parse(String(r.submission_meta_json));
      if (parsed && typeof parsed === 'object') {
        submissionMeta = parsed as SubmissionMeta;
      }
    } catch {
      submissionMeta = null;
    }
  }

  return {
    id: String(r.id),
    periodId: String(r.period_id),
    taskId: String(r.task_id),
    studentId: String(r.student_id),
    classId: String(r.class_id),
    targetValue: Number(r.target_value),
    realizationValue: Number(r.realization_value),
    textResponse: String(r.text_response || ''),
    videoUrl: String(r.video_url || ''),
    evidenceKey: String(r.evidence_key || ''),
    evidenceMime: String(r.evidence_mime || ''),
    submissionMeta,
    baseScore: Number(r.base_score),
    bonusScore: Number(r.bonus_score),
    totalScore: Number(r.total_score),
    verificationStatus: String(r.verification_status),
    adminNote: String(r.admin_note || ''),
    submittedAt: String(r.submitted_at),
    updatedAt: String(r.updated_at),
  };
}

async function mapTask(db: DbAdapter, r: Record<string, unknown>) {
  const taskId = String(r.id);
  const classRows = await db.all<{ class_id: string }>(
    'SELECT class_id FROM task_class_assignments WHERE task_id = ?',
    taskId,
  );
  const hadithRows = await db.all<Record<string, unknown>>(
    'SELECT * FROM task_hadith_details WHERE task_id = ? ORDER BY hadith_number ASC',
    taskId,
  );
  let vocabularyList: string[] = [];
  try {
    vocabularyList = JSON.parse(String(r.vocabulary_json || '[]'));
  } catch {
    vocabularyList = [];
  }

  return {
    id: taskId,
    periodId: String(r.period_id),
    title: String(r.title),
    instructions: String(r.instructions || ''),
    dayNumber: Number(r.day_number),
    taskDate: String(r.task_date),
    minTarget: Number(r.min_target),
    targetUnit: String(r.target_unit),
    submissionMethod: String(r.submission_method),
    deadline: String(r.deadline),
    requiresVerification: Boolean(r.requires_verification),
    requireMurojaahDetail: Boolean(r.require_murojaah_detail),
    requireQuranLog: Boolean(r.require_quran_log),
    isActive: Boolean(r.is_active),
    sortOrder: Number(r.sort_order),
    createdAt: String(r.created_at),
    assignedClassIds: classRows.map((c) => c.class_id),
    hadithDetails: hadithRows.map((h) => ({
      id: String(h.id),
      taskId: String(h.task_id),
      hadithNumber: Number(h.hadith_number),
      hadithTitle: String(h.hadith_title),
      isSelected: Boolean(h.is_selected),
    })),
    vocabularyList,
  };
}

async function getSettingsRow(db: DbAdapter) {
  const row = (await db.get<Record<string, unknown>>(
    'SELECT * FROM app_settings WHERE id = ?',
    'global',
  ))!;
  let allowedMethods: string[] = ['checklist', 'photo', 'voice_note', 'video_url', 'text'];
  try {
    allowedMethods = JSON.parse(String(row.allowed_methods_json || '[]'));
  } catch {
    // default
  }
  return {
    id: String(row.id),
    appName: String(row.app_name),
    institutionName: String(row.institution_name),
    logoUrl: String(row.logo_url || ''),
    allowManualName: Boolean(row.allow_manual_name),
    defaultBonusPoints: Number(row.default_bonus_points),
    deadlinePolicy: String(row.deadline_policy) as
      | 'lock_after_deadline'
      | 'allow_edit_before_verify'
      | 'flexible',
    maxPhotoSizeKb: Number(row.max_photo_size_kb),
    photoCompressionQuality: Number(row.photo_compression_quality),
    leaderboardEnabled: Boolean(row.leaderboard_enabled),
    leaderboardNameFormat: String(row.leaderboard_name_format) as 'full' | 'abbreviated',
    activePeriodId: row.active_period_id ? String(row.active_period_id) : null,
    allowedMethods,
    updatedAt: String(row.updated_at),
  };
}

async function getActivePeriod(db: DbAdapter) {
  const settings = await getSettingsRow(db);
  if (settings.activePeriodId) {
    const bySetting = await db.get<Record<string, unknown>>(
      'SELECT * FROM holiday_periods WHERE id = ?',
      settings.activePeriodId,
    );
    if (bySetting) return mapPeriod(bySetting);
  }
  const active = await db.get<Record<string, unknown>>(
    "SELECT * FROM holiday_periods WHERE status = 'active' ORDER BY created_at DESC LIMIT 1",
  );
  if (active) return mapPeriod(active);
  const latest = await db.get<Record<string, unknown>>(
    'SELECT * FROM holiday_periods ORDER BY created_at DESC LIMIT 1',
  );
  return latest ? mapPeriod(latest) : null;
}

async function buildMonitoringRows(
  db: DbAdapter,
  periodId: string,
  classId: string,
  dateFilter: string,
  search: string,
) {
  await recalculateAllForPeriod(db, periodId);
  const targetDate = dateFilter || new Date().toISOString().slice(0, 10);

  let sql = `
    SELECT s.id AS student_id, s.full_name, s.class_id, c.name AS class_name,
           COALESCE(pp.total_assigned_tasks, 0) AS total_assigned_tasks,
           COALESCE(pp.completed_tasks, 0) AS completed_tasks,
           COALESCE(pp.completion_percent, 0) AS period_progress,
           COALESCE(pp.total_bonus, 0) AS total_bonus,
           COALESCE(pp.achievement_score, 0) AS achievement_score,
           COALESCE((SELECT dp.completion_percent FROM daily_progress dp
                     WHERE dp.student_id = s.id AND dp.period_id = ? AND dp.task_date = ? LIMIT 1), 0) AS today_progress,
           (SELECT COUNT(*) FROM task_submissions ts
            WHERE ts.student_id = s.id AND ts.period_id = ? AND ts.verification_status = 'pending') AS pending_cnt
    FROM students s
    JOIN classes c ON c.id = s.class_id
    LEFT JOIN period_progress pp ON pp.student_id = s.id AND pp.period_id = ?
    WHERE s.is_active = 1
  `;
  const params: string[] = [periodId, targetDate, periodId, periodId];
  if (classId) {
    sql += ' AND s.class_id = ?';
    params.push(classId);
  }
  sql += ' ORDER BY c.sort_order ASC, s.full_name ASC';

  const rows = await db.all<Record<string, unknown>>(sql, ...params);
  return rows
    .filter((r) => (!search ? true : String(r.full_name).toLowerCase().includes(search)))
    .map((r) => {
      const periodProg = Number(r.period_progress);
      const pendingCnt = Number(r.pending_cnt || 0);
      const completed = Number(r.completed_tasks || 0);
      let statusLabel: 'Belum Mulai' | 'Aktif Berjalan' | 'Menunggu Verifikasi' | 'Tuntas' = 'Belum Mulai';
      if (pendingCnt > 0) statusLabel = 'Menunggu Verifikasi';
      else if (periodProg >= 100 && Number(r.total_assigned_tasks) > 0) statusLabel = 'Tuntas';
      else if (completed > 0) statusLabel = 'Aktif Berjalan';

      return {
        studentId: String(r.student_id),
        fullName: String(r.full_name),
        classId: String(r.class_id),
        className: String(r.class_name),
        todayProgress: Number(r.today_progress),
        periodProgress: periodProg,
        totalBonus: Number(r.total_bonus),
        achievementScore: Number(r.achievement_score),
        completedTasks: completed,
        totalAssignedTasks: Number(r.total_assigned_tasks),
        pendingVerificationCount: pendingCnt,
        statusLabel,
      };
    });
}

function getBearerToken(req: Request): string | null {
  const authHeader = req.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  return authHeader.slice('Bearer '.length).trim();
}

export async function handleApiRequest(req: Request, ctx: ApiEnvContext): Promise<Response> {
  const { db, evidence } = ctx;
  await ensureDatabaseReady(db);

  const sessionSecret = await resolveSessionSecret(db, ctx.sessionSecret);
  const projectId = ctx.firebaseProjectId || firebaseConfig.projectId;
  const url = new URL(req.url);
  const pathname = url.pathname;
  const method = req.method.toUpperCase();

  const requireParent = async (): Promise<ParentSessionPayload | Response> => {
    const token = getBearerToken(req);
    if (!token) {
      return jsonResponse({ error: 'Sesi orang tua tidak ditemukan. Silakan masuk kembali.' }, 401);
    }
    const payload = await verifySessionToken(token, sessionSecret);
    if (!payload || payload.role !== 'parent') {
      return jsonResponse({ error: 'Sesi orang tua telah berakhir atau tidak valid.' }, 401);
    }
    return payload;
  };

  const requireAdmin = async (): Promise<AdminSessionPayload | Response> => {
    const token = getBearerToken(req);
    if (!token) {
      return jsonResponse({ error: 'Autentikasi admin diperlukan.' }, 401);
    }
    const admin = await verifyAdminCredential(db, token, sessionSecret, projectId);
    if (!admin) {
      return jsonResponse(
        { error: 'Akses ditolak. Akun Anda tidak memiliki hak admin aktif.' },
        403,
      );
    }
    return admin;
  };

  // ---------------------------------------------------------------------------
  // PUBLIC BOOTSTRAP & LEADERBOARD
  // ---------------------------------------------------------------------------
  if (method === 'GET' && pathname === '/api/public/bootstrap') {
    const settings = await getSettingsRow(db);
    const classes = await db.all<Record<string, unknown>>(
      'SELECT * FROM classes WHERE is_active = 1 ORDER BY sort_order ASC, name ASC',
    );
    const students = await db.all<Record<string, unknown>>(
      `SELECT s.id, s.full_name, s.class_id, c.name AS class_name, s.parent_phone1, s.parent_phone2, s.is_manual_entry, s.is_active, s.created_at
       FROM students s
       JOIN classes c ON c.id = s.class_id
       WHERE s.is_active = 1 AND c.is_active = 1
       ORDER BY s.full_name ASC`,
    );
    const periods = await db.all<Record<string, unknown>>(
      "SELECT * FROM holiday_periods WHERE status != 'archived' ORDER BY start_date DESC",
    );

    return jsonResponse({
      settings,
      classes: classes.map((c) => ({
        id: String(c.id),
        name: String(c.name),
        sortOrder: Number(c.sort_order),
        isActive: Boolean(c.is_active),
        createdAt: String(c.created_at),
      })),
      students: students.map((s) => ({
        id: String(s.id),
        fullName: String(s.full_name),
        classId: String(s.class_id),
        className: String(s.class_name),
        hasPhoneRegistered: Boolean(
          String(s.parent_phone1 || '').trim() || String(s.parent_phone2 || '').trim(),
        ),
        isManualEntry: Boolean(s.is_manual_entry),
        isActive: Boolean(s.is_active),
        createdAt: String(s.created_at),
      })),
      activePeriod: await getActivePeriod(db),
      periods: periods.map(mapPeriod),
      adminAuthStatus: await getAdminAuthStatus(db, ctx.adminPasscode),
    });
  }

  if (method === 'GET' && pathname === '/api/leaderboard') {
    const settings = await getSettingsRow(db);
    const token = getBearerToken(req);
    let isAdmin = false;
    if (token) {
      const admin = await verifyAdminCredential(db, token, sessionSecret, projectId);
      if (admin) isAdmin = true;
    }

    if (!settings.leaderboardEnabled && !isAdmin) {
      return jsonResponse({ enabled: false, entries: [], periods: [] });
    }

    const activePeriod = await getActivePeriod(db);
    const periodId = url.searchParams.get('periodId') || activePeriod?.id;
    const classId = url.searchParams.get('classId') || '';
    const search = (url.searchParams.get('search') || '').trim().toLowerCase();

    const periods = await db.all<Record<string, unknown>>(
      'SELECT * FROM holiday_periods ORDER BY start_date DESC',
    );

    if (!periodId) {
      return jsonResponse({
        enabled: settings.leaderboardEnabled,
        entries: [],
        periods: periods.map(mapPeriod),
      });
    }

    let sql = `
      SELECT s.id AS student_id, s.full_name, s.class_id, c.name AS class_name,
             COALESCE(pp.total_assigned_tasks, 0) AS total_assigned_tasks,
             COALESCE(pp.completed_tasks, 0) AS completed_tasks,
             COALESCE(pp.completion_percent, 0) AS completion_percent,
             COALESCE(pp.total_bonus, 0) AS total_bonus,
             COALESCE(pp.achievement_score, 0) AS achievement_score
      FROM students s
      JOIN classes c ON c.id = s.class_id
      LEFT JOIN period_progress pp ON pp.student_id = s.id AND pp.period_id = ?
      WHERE s.is_active = 1 AND c.is_active = 1
    `;
    const params: unknown[] = [periodId];
    if (classId) {
      sql += ' AND s.class_id = ?';
      params.push(classId);
    }
    sql += ' ORDER BY achievement_score DESC, completion_percent DESC, total_bonus DESC, s.full_name ASC';

    const rows = await db.all<Record<string, unknown>>(sql, ...params);
    const formatted = rows
      .filter((r) => (!search ? true : String(r.full_name).toLowerCase().includes(search)))
      .map((r, idx) => ({
        rank: idx + 1,
        studentId: String(r.student_id),
        displayName:
          settings.leaderboardNameFormat === 'abbreviated' && !isAdmin
            ? abbreviateName(String(r.full_name))
            : String(r.full_name),
        classId: String(r.class_id),
        className: String(r.class_name),
        completionPercent: Number(r.completion_percent),
        totalBonus: Number(r.total_bonus),
        achievementScore: Number(r.achievement_score),
        completedTasks: Number(r.completed_tasks),
        totalAssignedTasks: Number(r.total_assigned_tasks),
      }));

    return jsonResponse({
      enabled: settings.leaderboardEnabled,
      nameFormat: settings.leaderboardNameFormat,
      periodId,
      periods: periods.map(mapPeriod),
      entries: formatted,
    });
  }

  // ---------------------------------------------------------------------------
  // PARENT SIMPLE LOGIN & SESSION-SCOPED JOURNAL
  // ---------------------------------------------------------------------------
  if (method === 'POST' && pathname === '/api/parent/login') {
    const { studentId, manualName, classId, phoneNumber } = await readJsonBody<{
      studentId?: string;
      manualName?: string;
      classId?: string;
      phoneNumber?: string;
    }>(req);

    const cleanPhone = normalizePhoneNumber(phoneNumber);
    if (!cleanPhone || cleanPhone.length < 8 || cleanPhone.length > 15) {
      return jsonResponse(
        { error: 'Silakan masukkan Nomor HP orang tua/wali yang valid (minimal 8 digit).' },
        400,
      );
    }

    const settings = await getSettingsRow(db);
    const activePeriod = await getActivePeriod(db);
    let studentRow: Record<string, unknown> | undefined;

    if (studentId && typeof studentId === 'string') {
      studentRow = await db.get<Record<string, unknown>>(
        `SELECT s.*, c.name AS class_name
         FROM students s
         JOIN classes c ON c.id = s.class_id
         WHERE s.id = ? AND s.is_active = 1`,
        studentId,
      );
      if (!studentRow) {
        return jsonResponse({ error: 'Data santri tidak ditemukan atau tidak aktif.' }, 404);
      }

      const regPhone1 = String(studentRow.parent_phone1 || '').trim();
      const regPhone2 = String(studentRow.parent_phone2 || '').trim();
      if (regPhone1 || regPhone2) {
        if (!phonesMatch(cleanPhone, regPhone1, regPhone2)) {
          return jsonResponse(
            {
              error:
                "Nomor HP tidak sesuai dengan data orang tua/wali santri ini. Periksa kembali nomor atau hubungi admin ma'had.",
            },
            401,
          );
        }
      } else {
        await db.run('UPDATE students SET parent_phone1 = ? WHERE id = ?', cleanPhone, studentId);
        studentRow.parent_phone1 = cleanPhone;
      }
    } else if (manualName && typeof manualName === 'string') {
      if (!settings.allowManualName) {
        return jsonResponse(
          { error: 'Pengisian nama manual saat ini dinonaktifkan oleh admin.' },
          403,
        );
      }
      const cleanName = manualName.trim();
      if (cleanName.length < 2 || cleanName.length > 120) {
        return jsonResponse(
          { error: 'Nama lengkap ananda harus terdiri dari 2 hingga 120 karakter.' },
          400,
        );
      }
      if (!classId || typeof classId !== 'string') {
        return jsonResponse({ error: 'Silakan pilih kelas ananda terlebih dahulu.' }, 400);
      }
      const cls = await db.get<{ id: string; name: string }>(
        'SELECT id, name FROM classes WHERE id = ? AND is_active = 1',
        classId,
      );
      if (!cls) {
        return jsonResponse({ error: 'Kelas yang dipilih tidak tersedia.' }, 404);
      }

      const existing = await db.get<{ id: string; parent_phone1: string; parent_phone2: string }>(
        'SELECT id, parent_phone1, parent_phone2 FROM students WHERE LOWER(full_name) = LOWER(?) AND class_id = ?',
        cleanName,
        cls.id,
      );

      if (existing) {
        const reg1 = String(existing.parent_phone1 || '').trim();
        const reg2 = String(existing.parent_phone2 || '').trim();
        if (reg1 || reg2) {
          if (!phonesMatch(cleanPhone, reg1, reg2)) {
            return jsonResponse(
              {
                error:
                  "Santri sudah terdaftar dan nomor HP tidak sesuai dengan data orang tua/wali. Silakan periksa kembali atau hubungi admin ma'had.",
              },
              401,
            );
          }
        } else {
          await db.run('UPDATE students SET parent_phone1 = ? WHERE id = ?', cleanPhone, existing.id);
        }
      }

      const targetId = existing ? existing.id : newId('stu');
      if (!existing) {
        await db.run(
          'INSERT INTO students (id, full_name, class_id, parent_phone1, is_manual_entry, is_active, created_at) VALUES (?, ?, ?, ?, 1, 1, ?)',
          targetId,
          cleanName,
          cls.id,
          cleanPhone,
          new Date().toISOString(),
        );
      }
      if (activePeriod) {
        await recalculateStudentProgress(db, targetId, activePeriod.id);
      }

      studentRow = await db.get<Record<string, unknown>>(
        `SELECT s.*, c.name AS class_name
         FROM students s
         JOIN classes c ON c.id = s.class_id
         WHERE s.id = ?`,
        targetId,
      );
    } else {
      return jsonResponse(
        { error: 'Silakan pilih Nama Lengkap Ananda atau masukkan nama secara manual.' },
        400,
      );
    }

    if (!studentRow) {
      return jsonResponse({ error: 'Data santri gagal dimuat.' }, 500);
    }

    const student = {
      id: String(studentRow.id),
      fullName: String(studentRow.full_name),
      classId: String(studentRow.class_id),
      className: String(studentRow.class_name),
      isManualEntry: Boolean(studentRow.is_manual_entry),
      isActive: Boolean(studentRow.is_active),
      createdAt: String(studentRow.created_at),
    };

    if (activePeriod) {
      await recalculateStudentProgress(db, student.id, activePeriod.id);
    }

    const token = await signSessionToken(
      {
        role: 'parent',
        studentId: student.id,
        classId: student.classId,
        fullName: student.fullName,
        sessionId: randomHex(8),
        exp: Date.now() + 1000 * 60 * 60 * 24,
      },
      sessionSecret,
    );

    return jsonResponse({ token, student, activePeriod });
  }

  if (method === 'GET' && pathname === '/api/parent/journal') {
    const authRes = await requireParent();
    if (authRes instanceof Response) return authRes;
    const session = authRes;

    const settings = await getSettingsRow(db);
    const studentRow = await db.get<Record<string, unknown>>(
      `SELECT s.*, c.name AS class_name
       FROM students s
       JOIN classes c ON c.id = s.class_id
       WHERE s.id = ?`,
      session.studentId,
    );
    if (!studentRow) {
      return jsonResponse({ error: 'Data santri tidak ditemukan.' }, 404);
    }

    const student = {
      id: String(studentRow.id),
      fullName: String(studentRow.full_name),
      classId: String(studentRow.class_id),
      className: String(studentRow.class_name),
      isManualEntry: Boolean(studentRow.is_manual_entry),
      isActive: Boolean(studentRow.is_active),
      createdAt: String(studentRow.created_at),
    };

    const periodsRows = await db.all<Record<string, unknown>>(
      "SELECT * FROM holiday_periods WHERE status != 'archived' ORDER BY start_date DESC",
    );
    const periods = periodsRows.map(mapPeriod);

    const requestedPeriodId = url.searchParams.get('periodId') || '';
    const activePeriod = await getActivePeriod(db);
    const selectedPeriod =
      periods.find((p) => p.id === requestedPeriodId) || activePeriod || periods[0] || null;

    if (!selectedPeriod) {
      return jsonResponse({
        student,
        period: null,
        periods,
        settings,
        periodSummary: {
          totalDays: 0,
          totalAssignedTasks: 0,
          completedTasks: 0,
          pendingTasks: 0,
          completionPercent: 0,
          totalBonus: 0,
          achievementScore: 0,
          averageDailyProgress: 0,
        },
        dailyProgressList: [],
        tasksByDay: [],
        history: [],
      });
    }

    await recalculateStudentProgress(db, student.id, selectedPeriod.id);

    const assignedTasksRows = await db.all<Record<string, unknown>>(
      `SELECT ht.*
       FROM holiday_tasks ht
       INNER JOIN task_class_assignments tca ON tca.task_id = ht.id
       WHERE ht.period_id = ?
         AND ht.is_active = 1
         AND tca.class_id = ?
       ORDER BY ht.day_number ASC, ht.sort_order ASC`,
      selectedPeriod.id,
      student.classId,
    );

    const submissionsRows = await db.all<Record<string, unknown>>(
      'SELECT * FROM task_submissions WHERE student_id = ? AND period_id = ?',
      student.id,
      selectedPeriod.id,
    );
    const submissionByTaskId = new Map<string, ReturnType<typeof mapSubmission>>();
    for (const sr of submissionsRows) {
      submissionByTaskId.set(String(sr.task_id), mapSubmission(sr));
    }

    const dailyRows = await db.all<Record<string, unknown>>(
      'SELECT * FROM daily_progress WHERE student_id = ? AND period_id = ? ORDER BY day_number ASC',
      student.id,
      selectedPeriod.id,
    );

    const dailyProgressList = dailyRows.map((d) => ({
      id: String(d.id),
      periodId: String(d.period_id),
      studentId: String(d.student_id),
      taskDate: String(d.task_date),
      dayNumber: Number(d.day_number),
      totalTasks: Number(d.total_tasks),
      completedTasks: Number(d.completed_tasks),
      completionPercent: Number(d.completion_percent),
      bonusPoints: Number(d.bonus_points),
      achievementScore: Number(d.achievement_score),
      updatedAt: String(d.updated_at),
    }));

    const ppRow = await db.get<Record<string, unknown>>(
      'SELECT * FROM period_progress WHERE student_id = ? AND period_id = ?',
      student.id,
      selectedPeriod.id,
    );

    type MappedTask = Awaited<ReturnType<typeof mapTask>>;
    const tasksGrouped = new Map<number, MappedTask[]>();
    for (const tr of assignedTasksRows) {
      const t = await mapTask(db, tr);
      const list = tasksGrouped.get(t.dayNumber) ?? [];
      list.push(t);
      tasksGrouped.set(t.dayNumber, list);
    }

    const nowMs = Date.now();
    const tasksByDay = Array.from(tasksGrouped.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([dayNumber, dayTasks]) => {
        const dailyWeight = dayTasks.length > 0 ? Math.round((100 / dayTasks.length) * 100) / 100 : 0;
        const dp = dailyProgressList.find((d) => d.dayNumber === dayNumber);
        const items = dayTasks.map((task) => {
          const sub = submissionByTaskId.get(task.id) ?? null;
          const deadlineMs = Date.parse(task.deadline);
          const pastDeadline = !Number.isNaN(deadlineMs) && nowMs > deadlineMs;
          let canEdit = selectedPeriod.status === 'active';
          let lockReason: string | null = null;

          if (selectedPeriod.status !== 'active') {
            canEdit = false;
            lockReason = 'Periode ini sudah tidak aktif.';
          } else if (settings.deadlinePolicy === 'lock_after_deadline' && pastDeadline) {
            canEdit = false;
            lockReason = 'Batas waktu pengumpulan telah berakhir.';
          } else if (
            settings.deadlinePolicy === 'allow_edit_before_verify' &&
            sub &&
            sub.verificationStatus === 'approved'
          ) {
            canEdit = false;
            lockReason = 'Tugas sudah diverifikasi oleh admin.';
          }

          return {
            task,
            dailyBaseWeight: dailyWeight,
            submission: sub,
            canEdit,
            lockReason,
          };
        });

        return {
          dayNumber,
          taskDate: dayTasks[0].taskDate,
          totalTasks: dp?.totalTasks ?? dayTasks.length,
          completedTasks: dp?.completedTasks ?? 0,
          completionPercent: dp?.completionPercent ?? 0,
          bonusPoints: dp?.bonusPoints ?? 0,
          achievementScore: dp?.achievementScore ?? 0,
          items,
        };
      });

    const historyRows = await db.all<Record<string, unknown>>(
      `SELECT sh.*, ht.title AS task_title
       FROM submission_history sh
       JOIN holiday_tasks ht ON ht.id = sh.task_id
       WHERE sh.student_id = ? AND ht.period_id = ?
       ORDER BY sh.created_at DESC
       LIMIT 100`,
      student.id,
      selectedPeriod.id,
    );

    const totalDays = dailyProgressList.length;
    const avgDailyProgress =
      totalDays > 0
        ? Math.round(
            (dailyProgressList.reduce((acc, d) => acc + d.completionPercent, 0) / totalDays) * 100,
          ) / 100
        : 0;

    const totalAssignedTasks = ppRow ? Number(ppRow.total_assigned_tasks) : assignedTasksRows.length;
    const completedTasks = ppRow ? Number(ppRow.completed_tasks) : 0;

    return jsonResponse({
      student,
      period: selectedPeriod,
      periods,
      settings,
      periodSummary: {
        totalDays,
        totalAssignedTasks,
        completedTasks,
        pendingTasks: Math.max(0, totalAssignedTasks - completedTasks),
        completionPercent: ppRow ? Number(ppRow.completion_percent) : 0,
        totalBonus: ppRow ? Number(ppRow.total_bonus) : 0,
        achievementScore: ppRow ? Number(ppRow.achievement_score) : 0,
        averageDailyProgress: avgDailyProgress,
      },
      dailyProgressList,
      tasksByDay,
      history: historyRows.map((h) => ({
        id: String(h.id),
        submissionId: String(h.submission_id),
        studentId: String(h.student_id),
        taskId: String(h.task_id),
        taskTitle: String(h.task_title || ''),
        action: String(h.action),
        previousRealization: h.previous_realization !== null ? Number(h.previous_realization) : null,
        newRealization: h.new_realization !== null ? Number(h.new_realization) : null,
        note: String(h.note || ''),
        createdAt: String(h.created_at),
      })),
    });
  }

  if (method === 'POST' && pathname === '/api/parent/submissions') {
    const authRes = await requireParent();
    if (authRes instanceof Response) return authRes;
    const session = authRes;

    const {
      taskId,
      realizationValue,
      textResponse,
      videoUrl,
      evidenceKey,
      evidenceMime,
      submissionMeta,
    } = await readJsonBody<{
      taskId?: string;
      realizationValue?: number;
      textResponse?: string;
      videoUrl?: string;
      evidenceKey?: string;
      evidenceMime?: string;
      submissionMeta?: SubmissionMeta | null;
    }>(req);

    if (!taskId || typeof taskId !== 'string') {
      return jsonResponse({ error: 'ID tugas tidak valid.' }, 400);
    }

    const taskRow = await db.get<Record<string, unknown>>(
      `SELECT ht.*, hp.status AS period_status
       FROM holiday_tasks ht
       JOIN holiday_periods hp ON hp.id = ht.period_id
       JOIN task_class_assignments tca ON tca.task_id = ht.id
       WHERE ht.id = ? AND ht.is_active = 1 AND tca.class_id = ?`,
      taskId,
      session.classId,
    );

    if (!taskRow) {
      return jsonResponse(
        { error: 'Tugas tidak ditemukan atau tidak dibagikan untuk kelas ananda.' },
        404,
      );
    }

    if (String(taskRow.period_status) !== 'active') {
      return jsonResponse({ error: 'Periode liburan ini tidak sedang aktif.' }, 403);
    }

    const settings = await getSettingsRow(db);
    const deadlineMs = Date.parse(String(taskRow.deadline));
    if (
      settings.deadlinePolicy === 'lock_after_deadline' &&
      !Number.isNaN(deadlineMs) &&
      Date.now() > deadlineMs
    ) {
      return jsonResponse({ error: 'Batas waktu pengumpulan tugas ini sudah lewat.' }, 403);
    }

    const realNum = Number(realizationValue);
    if (Number.isNaN(realNum) || realNum < 0 || realNum > 100000) {
      return jsonResponse({ error: 'Nilai realisasi harus berupa angka yang valid.' }, 400);
    }

    const subMethod = String(taskRow.submission_method);
    const cleanText = typeof textResponse === 'string' ? textResponse.trim().slice(0, 4000) : '';
    let cleanVideoUrl = '';
    if (typeof videoUrl === 'string' && videoUrl.trim().length > 0) {
      const sanitized = sanitizeHttpUrl(videoUrl);
      if (sanitized === null) {
        return jsonResponse(
          { error: 'Tautan video harus berupa URL http:// atau https:// yang valid.' },
          400,
        );
      }
      cleanVideoUrl = sanitized;
    }
    if (subMethod === 'video_url' && !cleanVideoUrl) {
      return jsonResponse({ error: 'Mohon masukkan tautan URL video terlebih dahulu.' }, 400);
    }
    if (subMethod === 'text' && !cleanText) {
      return jsonResponse(
        { error: 'Mohon isi jawaban atau daftar kosakata pada kolom teks.' },
        400,
      );
    }

    const cleanMeta: SubmissionMeta = {};
    if (Boolean(taskRow.require_murojaah_detail)) {
      const mStart = String(submissionMeta?.murojaahStart ?? '').trim().slice(0, 80);
      const mEnd = String(submissionMeta?.murojaahEnd ?? '').trim().slice(0, 80);
      if (!mStart || !mEnd) {
        return jsonResponse(
          {
            error: `Mohon isi bagian awal dan akhir yang dimurojaah (${String(taskRow.target_unit || 'Bagian')}).`,
          },
          400,
        );
      }
      cleanMeta.murojaahStart = mStart;
      cleanMeta.murojaahEnd = mEnd;
    }

    if (Boolean(taskRow.require_quran_log)) {
      const startSurahNum = Number(submissionMeta?.quranStartSurah || 0);
      const endSurahNum = Number(submissionMeta?.quranEndSurah || 0);
      const startAyahNum = Math.floor(Number(submissionMeta?.quranStartAyah || 0));
      const endAyahNum = Math.floor(Number(submissionMeta?.quranEndAyah || 0));

      const startSurah = getQuranSurah(startSurahNum);
      const endSurah = getQuranSurah(endSurahNum);
      if (!startSurah || !endSurah) {
        return jsonResponse(
          { error: "Mohon pilih nama surat awal dan surat akhir murojaah Al-Qur'an." },
          400,
        );
      }
      if (
        !Number.isFinite(startAyahNum) ||
        startAyahNum < 1 ||
        startAyahNum > startSurah.totalAyahs
      ) {
        return jsonResponse(
          {
            error: `Ayat awal harus antara 1 s.d. ${startSurah.totalAyahs} untuk surat ${startSurah.name}.`,
          },
          400,
        );
      }
      if (
        !Number.isFinite(endAyahNum) ||
        endAyahNum < 1 ||
        endAyahNum > endSurah.totalAyahs
      ) {
        return jsonResponse(
          {
            error: `Ayat akhir harus antara 1 s.d. ${endSurah.totalAyahs} untuk surat ${endSurah.name}.`,
          },
          400,
        );
      }
      if (
        endSurah.number < startSurah.number ||
        (endSurah.number === startSurah.number && endAyahNum < startAyahNum)
      ) {
        return jsonResponse(
          { error: 'Surat dan ayat akhir murojaah tidak boleh lebih awal dari surat dan ayat awal.' },
          400,
        );
      }

      cleanMeta.quranStartSurah = startSurah.number;
      cleanMeta.quranStartSurahName = startSurah.name;
      cleanMeta.quranStartAyah = startAyahNum;
      cleanMeta.quranEndSurah = endSurah.number;
      cleanMeta.quranEndSurahName = endSurah.name;
      cleanMeta.quranEndAyah = endAyahNum;
    }

    const submissionMetaJson =
      Object.keys(cleanMeta).length > 0 ? JSON.stringify(cleanMeta) : '';

    let cleanEvidenceKey = '';
    let cleanEvidenceMime = '';
    if (typeof evidenceKey === 'string' && evidenceKey.trim().length > 0) {
      const key = evidenceKey.trim();
      const ev = await db.get<{
        file_key: string;
        owner_student_id: string | null;
        mime_type: string;
      }>('SELECT file_key, owner_student_id, mime_type FROM evidence_files WHERE file_key = ?', key);
      if (!ev || ev.owner_student_id !== session.studentId) {
        return jsonResponse({ error: 'Bukti berkas tidak valid atau bukan milik akun ini.' }, 403);
      }
      cleanEvidenceKey = ev.file_key;
      cleanEvidenceMime = typeof evidenceMime === 'string' ? evidenceMime : ev.mime_type;
    }

    const existing = await db.get<Record<string, unknown>>(
      'SELECT * FROM task_submissions WHERE task_id = ? AND student_id = ?',
      taskId,
      session.studentId,
    );

    if (
      existing &&
      settings.deadlinePolicy === 'allow_edit_before_verify' &&
      String(existing.verification_status) === 'approved'
    ) {
      return jsonResponse(
        { error: 'Pengumpulan sudah diverifikasi admin dan tidak dapat diubah lagi.' },
        403,
      );
    }

    const now = new Date().toISOString();
    const verificationStatus = Boolean(taskRow.requires_verification) ? 'pending' : 'auto_approved';
    const subId = existing ? String(existing.id) : newId('sub');

    if (existing) {
      await db.run(
        `UPDATE task_submissions
         SET target_value = ?, realization_value = ?, text_response = ?, video_url = ?,
             evidence_key = ?, evidence_mime = ?, submission_meta_json = ?, verification_status = ?, updated_at = ?
         WHERE id = ?`,
        Number(taskRow.min_target),
        realNum,
        cleanText,
        cleanVideoUrl,
        cleanEvidenceKey || String(existing.evidence_key || ''),
        cleanEvidenceMime || String(existing.evidence_mime || ''),
        submissionMetaJson,
        verificationStatus,
        now,
        subId,
      );

      await db.run(
        `INSERT INTO submission_history (id, submission_id, student_id, task_id, action, previous_realization, new_realization, note, created_at)
         VALUES (?, ?, ?, ?, 'updated', ?, ?, 'Orang tua memperbarui pengumpulan', ?)`,
        newId('hist'),
        subId,
        session.studentId,
        taskId,
        Number(existing.realization_value),
        realNum,
        now,
      );
    } else {
      await db.run(
        `INSERT INTO task_submissions (
          id, period_id, task_id, student_id, class_id, target_value, realization_value,
          text_response, video_url, evidence_key, evidence_mime, submission_meta_json, base_score, bonus_score, total_score,
          verification_status, admin_note, submitted_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, '', ?, ?)`,
        subId,
        String(taskRow.period_id),
        taskId,
        session.studentId,
        session.classId,
        Number(taskRow.min_target),
        realNum,
        cleanText,
        cleanVideoUrl,
        cleanEvidenceKey,
        cleanEvidenceMime,
        submissionMetaJson,
        verificationStatus,
        now,
        now,
      );

      await db.run(
        `INSERT INTO submission_history (id, submission_id, student_id, task_id, action, previous_realization, new_realization, note, created_at)
         VALUES (?, ?, ?, ?, 'created', NULL, ?, 'Pengumpulan baru dikirim', ?)`,
        newId('hist'),
        subId,
        session.studentId,
        taskId,
        realNum,
        now,
      );
    }

    await recalculateStudentProgress(db, session.studentId, String(taskRow.period_id));
    const updatedSub = (await db.get<Record<string, unknown>>(
      'SELECT * FROM task_submissions WHERE id = ?',
      subId,
    ))!;
    return jsonResponse({ submission: mapSubmission(updatedSub) });
  }

  const delSubMatch = pathname.match(/^\/api\/parent\/submissions\/([^/]+)$/);
  if (method === 'DELETE' && delSubMatch) {
    const authRes = await requireParent();
    if (authRes instanceof Response) return authRes;
    const session = authRes;

    const taskId = decodeURIComponent(delSubMatch[1]);
    const existing = await db.get<Record<string, unknown>>(
      'SELECT * FROM task_submissions WHERE task_id = ? AND student_id = ?',
      taskId,
      session.studentId,
    );
    if (!existing) {
      return jsonResponse({ error: 'Pengumpulan tidak ditemukan.' }, 404);
    }

    const settings = await getSettingsRow(db);
    const task = await db.get<{ deadline: string; period_id: string }>(
      'SELECT deadline, period_id FROM holiday_tasks WHERE id = ?',
      taskId,
    );
    if (task && settings.deadlinePolicy === 'lock_after_deadline') {
      const deadlineMs = Date.parse(task.deadline);
      if (!Number.isNaN(deadlineMs) && Date.now() > deadlineMs) {
        return jsonResponse(
          { error: 'Pengumpulan tidak dapat dihapus setelah melewati deadline.' },
          403,
        );
      }
    }
    if (
      settings.deadlinePolicy === 'allow_edit_before_verify' &&
      String(existing.verification_status) === 'approved'
    ) {
      return jsonResponse(
        { error: 'Pengumpulan yang sudah diverifikasi admin tidak dapat dihapus.' },
        403,
      );
    }

    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO submission_history (id, submission_id, student_id, task_id, action, previous_realization, new_realization, note, created_at)
       VALUES (?, ?, ?, ?, 'deleted', ?, 0, 'Orang tua menghapus pengumpulan', ?)`,
      newId('hist'),
      String(existing.id),
      session.studentId,
      taskId,
      Number(existing.realization_value),
      now,
    );
    await db.run('DELETE FROM task_submissions WHERE id = ?', String(existing.id));
    await recalculateStudentProgress(db, session.studentId, String(existing.period_id));
    return jsonResponse({ ok: true });
  }

  // ---------------------------------------------------------------------------
  // EVIDENCE UPLOAD & PROTECTED MEDIA ACCESS
  // ---------------------------------------------------------------------------
  if (method === 'POST' && pathname === '/api/evidence/upload') {
    const token = getBearerToken(req);
    if (!token) {
      return jsonResponse({ error: 'Akses bukti pengumpulan memerlukan sesi aktif.' }, 401);
    }
    let session: ParentSessionPayload | AdminSessionPayload | null = null;
    const parentPayload = await verifySessionToken(token, sessionSecret);
    if (parentPayload && parentPayload.role === 'parent') {
      session = parentPayload;
    } else {
      session = await verifyAdminCredential(db, token, sessionSecret, projectId);
    }
    if (!session) {
      return jsonResponse({ error: 'Anda tidak berwenang mengunggah berkas bukti ini.' }, 403);
    }

    const { dataBase64, mimeType, isPublicAsset } = await readJsonBody<{
      dataBase64?: string;
      mimeType?: string;
      isPublicAsset?: boolean;
    }>(req);

    if (!dataBase64 || typeof dataBase64 !== 'string' || !mimeType || typeof mimeType !== 'string') {
      return jsonResponse({ error: 'Data berkas atau tipe MIME tidak valid.' }, 400);
    }

    const allowedMimes: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
      'audio/webm': 'webm',
      'audio/mp4': 'm4a',
      'audio/ogg': 'ogg',
      'audio/mpeg': 'mp3',
      'audio/wav': 'wav',
    };

    const baseMime = mimeType.split(';')[0].trim().toLowerCase();
    const ext = allowedMimes[baseMime];
    if (!ext) {
      return jsonResponse(
        { error: 'Format file tidak didukung. Gunakan foto (JPG/PNG/WebP) atau audio rekaman.' },
        400,
      );
    }

    let bytes: Uint8Array;
    try {
      bytes = base64ToUint8(dataBase64);
    } catch {
      return jsonResponse({ error: 'Format data base64 tidak valid.' }, 400);
    }

    const settings = await getSettingsRow(db);
    const isImage = baseMime.startsWith('image/');
    const maxBytes = isImage ? Math.max(settings.maxPhotoSizeKb, 50) * 1024 : 6 * 1024 * 1024;

    if (bytes.length === 0 || bytes.length > maxBytes) {
      return jsonResponse(
        {
          error: isImage
            ? `Ukuran foto melebihi batas maksimal ${settings.maxPhotoSizeKb} KB.`
            : 'Ukuran rekaman suara melebihi batas maksimal 6 MB.',
        },
        413,
      );
    }

    const fileKey = `ev_${randomHex(10)}.${ext}`;
    const ownerStudentId = session.role === 'parent' ? session.studentId : null;
    const publicFlag = session.role === 'admin' && Boolean(isPublicAsset) ? 1 : 0;

    await db.run(
      `INSERT INTO evidence_files (file_key, owner_student_id, mime_type, size_bytes, is_public_asset, data_base64, created_at)
       VALUES (?, ?, ?, ?, ?, '', ?)`,
      fileKey,
      ownerStudentId,
      baseMime,
      bytes.length,
      publicFlag,
      new Date().toISOString(),
    );

    await evidence.put(fileKey, bytes, baseMime);

    return jsonResponse({
      fileKey,
      mimeType: baseMime,
      sizeBytes: bytes.length,
      url: `/api/evidence/${fileKey}`,
    });
  }

  const evidenceGetMatch = pathname.match(/^\/api\/evidence\/([^/]+)$/);
  if (method === 'GET' && evidenceGetMatch) {
    const rawKey = decodeURIComponent(evidenceGetMatch[1]);
    if (!/^[a-zA-Z0-9_\-\.]+$/.test(rawKey)) {
      return jsonResponse({ error: 'Nama berkas tidak valid.' }, 400);
    }

    const meta = await db.get<{
      file_key: string;
      owner_student_id: string | null;
      mime_type: string;
      is_public_asset: number;
    }>(
      'SELECT file_key, owner_student_id, mime_type, is_public_asset FROM evidence_files WHERE file_key = ?',
      rawKey,
    );
    if (!meta) {
      return jsonResponse({ error: 'Berkas bukti tidak ditemukan.' }, 404);
    }

    if (!meta.is_public_asset) {
      const token = getBearerToken(req);
      if (!token) {
        return jsonResponse({ error: 'Diperlukan otorisasi untuk membuka bukti ini.' }, 401);
      }
      const parent = await verifySessionToken(token, sessionSecret);
      if (parent && parent.role === 'parent') {
        if (meta.owner_student_id !== parent.studentId) {
          return jsonResponse({ error: 'Anda tidak berwenang melihat bukti santri lain.' }, 403);
        }
      } else {
        const admin = await verifyAdminCredential(db, token, sessionSecret, projectId);
        if (!admin) {
          return jsonResponse({ error: 'Akses bukti ditolak.' }, 403);
        }
      }
    }

    const stored = await evidence.get(rawKey);
    if (!stored) {
      return jsonResponse({ error: 'Berkas fisik tidak ditemukan.' }, 404);
    }

    const bodyCopy = new Uint8Array(stored.bytes.byteLength);
    bodyCopy.set(stored.bytes);

    return new Response(bodyCopy, {
      status: 200,
      headers: {
        'Content-Type': meta.mime_type || stored.mimeType,
        'Cache-Control': 'private, max-age=3600',
      },
    });
  }

  // ---------------------------------------------------------------------------
  // ADMIN AUTHENTICATION
  // ---------------------------------------------------------------------------
  if (method === 'POST' && pathname === '/api/admin/claim-passcode') {
    const status = await getAdminAuthStatus(db, ctx.adminPasscode);
    if (status.envConfigured || status.claimed) {
      return jsonResponse({ error: 'Passcode admin sudah dikonfigurasi.' }, 409);
    }
    const { passcode } = await readJsonBody<{ passcode?: string }>(req);
    if (!passcode || typeof passcode !== 'string' || passcode.trim().length < 6) {
      return jsonResponse({ error: 'Passcode minimal harus 6 karakter.' }, 400);
    }
    const { hash, salt } = await hashPasscode(passcode.trim());
    await db.run(
      'INSERT INTO admin_auth_config (id, passcode_hash, passcode_salt, updated_at) VALUES (?, ?, ?, ?)',
      'default',
      hash,
      salt,
      new Date().toISOString(),
    );

    const token = await signSessionToken(
      {
        role: 'admin',
        email: 'mahad.annama2627@gmail.com',
        displayName: "Admin Ma'had An-Nama'",
        uid: 'admin_local_claimed',
        exp: Date.now() + 1000 * 60 * 60 * 12,
      },
      sessionSecret,
    );

    return jsonResponse({
      token,
      displayName: "Admin Ma'had An-Nama'",
      email: 'mahad.annama2627@gmail.com',
    });
  }

  if (method === 'POST' && pathname === '/api/admin/login-passcode') {
    const { passcode } = await readJsonBody<{ passcode?: string }>(req);
    if (!passcode || typeof passcode !== 'string') {
      return jsonResponse({ error: 'Mohon masukkan passcode admin.' }, 400);
    }

    const envPass = ctx.adminPasscode?.trim();
    if (envPass) {
      if (!timingSafeEqualStr(passcode, envPass)) {
        return jsonResponse({ error: 'Passcode admin salah.' }, 401);
      }
    } else {
      const row = await db.get<{ passcode_hash: string; passcode_salt: string }>(
        'SELECT passcode_hash, passcode_salt FROM admin_auth_config WHERE id = ?',
        'default',
      );
      if (!row || !(await verifyPasscode(passcode, row.passcode_hash, row.passcode_salt))) {
        return jsonResponse({ error: 'Passcode admin salah atau belum diatur.' }, 401);
      }
    }

    const token = await signSessionToken(
      {
        role: 'admin',
        email: 'mahad.annama2627@gmail.com',
        displayName: "Admin Ma'had An-Nama'",
        uid: 'admin_passcode_session',
        exp: Date.now() + 1000 * 60 * 60 * 12,
      },
      sessionSecret,
    );

    return jsonResponse({
      token,
      displayName: "Admin Ma'had An-Nama'",
      email: 'mahad.annama2627@gmail.com',
    });
  }

  if (method === 'POST' && pathname === '/api/admin/login-firebase') {
    const { idToken } = await readJsonBody<{ idToken?: string }>(req);
    if (!idToken || typeof idToken !== 'string') {
      return jsonResponse({ error: 'Token Firebase diperlukan.' }, 400);
    }
    const admin = await verifyAdminCredential(db, idToken, sessionSecret, projectId);
    if (!admin) {
      return jsonResponse(
        { error: 'Email Google Anda belum terdaftar sebagai Admin aktif di Ma’had An-Nama’.' },
        403,
      );
    }
    return jsonResponse({ email: admin.email, displayName: admin.displayName, uid: admin.uid });
  }

  // ---------------------------------------------------------------------------
  // ADMIN DASHBOARD
  // ---------------------------------------------------------------------------
  if (method === 'GET' && pathname === '/api/admin/dashboard') {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;

    const activePeriod = await getActivePeriod(db);
    const periodId = url.searchParams.get('periodId') || activePeriod?.id;
    const classId = url.searchParams.get('classId') || '';

    const totalStudentsRow = (await (classId
      ? db.get<{ cnt: number }>(
          'SELECT COUNT(*) AS cnt FROM students WHERE is_active = 1 AND class_id = ?',
          classId,
        )
      : db.get<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM students WHERE is_active = 1')))!;

    const totalClassesRow = (await db.get<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM classes WHERE is_active = 1',
    ))!;
    const totalPeriodsRow = (await db.get<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM holiday_periods',
    ))!;

    let totalTasks = 0;
    let completedSubmissions = 0;
    let totalPossible = 0;
    let avgProgress = 0;
    let startedStudentsCount = 0;
    let topStudent: { fullName: string; className: string; achievementScore: number } | null = null;
    let dailyChart: Array<{
      label: string;
      taskDate: string;
      avgProgress: number;
      completedCount: number;
    }> = [];
    let classChart: Array<{
      classId: string;
      className: string;
      studentCount: number;
      avgProgress: number;
      avgScore: number;
    }> = [];

    if (periodId) {
      if (classId) {
        await recalculateAllForPeriod(db, periodId);
      }

      const taskCntRow = (await (classId
        ? db.get<{ cnt: number }>(
            `SELECT COUNT(DISTINCT ht.id) AS cnt
             FROM holiday_tasks ht
             JOIN task_class_assignments tca ON tca.task_id = ht.id
             WHERE ht.period_id = ? AND ht.is_active = 1 AND tca.class_id = ?`,
            periodId,
            classId,
          )
        : db.get<{ cnt: number }>(
            'SELECT COUNT(*) AS cnt FROM holiday_tasks WHERE period_id = ? AND is_active = 1',
            periodId,
          )))!;
      totalTasks = Number(taskCntRow.cnt);

      const ppQuery = classId
        ? `SELECT pp.*, s.full_name, c.name AS class_name
           FROM period_progress pp
           JOIN students s ON s.id = pp.student_id
           JOIN classes c ON c.id = pp.class_id
           WHERE pp.period_id = ? AND pp.class_id = ? AND s.is_active = 1`
        : `SELECT pp.*, s.full_name, c.name AS class_name
           FROM period_progress pp
           JOIN students s ON s.id = pp.student_id
           JOIN classes c ON c.id = pp.class_id
           WHERE pp.period_id = ? AND s.is_active = 1`;

      const ppRows = classId
        ? await db.all<Record<string, unknown>>(ppQuery, periodId, classId)
        : await db.all<Record<string, unknown>>(ppQuery, periodId);

      for (const r of ppRows) {
        totalPossible += Number(r.total_assigned_tasks);
        completedSubmissions += Number(r.completed_tasks);
        if (Number(r.completed_tasks) > 0) startedStudentsCount += 1;
      }

      if (ppRows.length > 0) {
        avgProgress =
          Math.round(
            (ppRows.reduce((sum, r) => sum + Number(r.completion_percent), 0) / ppRows.length) *
              100,
          ) / 100;

        const sorted = [...ppRows].sort(
          (a, b) => Number(b.achievement_score) - Number(a.achievement_score),
        );
        if (Number(sorted[0].achievement_score) > 0) {
          topStudent = {
            fullName: String(sorted[0].full_name),
            className: String(sorted[0].class_name),
            achievementScore: Number(sorted[0].achievement_score),
          };
        }
      }

      const dailyRows = classId
        ? await db.all<Record<string, unknown>>(
            `SELECT dp.day_number, dp.task_date,
                    AVG(dp.completion_percent) AS avg_progress,
                    SUM(dp.completed_tasks) AS completed_cnt
             FROM daily_progress dp
             JOIN students s ON s.id = dp.student_id
             WHERE dp.period_id = ? AND s.class_id = ? AND s.is_active = 1
             GROUP BY dp.task_date, dp.day_number
             ORDER BY dp.day_number ASC`,
            periodId,
            classId,
          )
        : await db.all<Record<string, unknown>>(
            `SELECT dp.day_number, dp.task_date,
                    AVG(dp.completion_percent) AS avg_progress,
                    SUM(dp.completed_tasks) AS completed_cnt
             FROM daily_progress dp
             JOIN students s ON s.id = dp.student_id
             WHERE dp.period_id = ? AND s.is_active = 1
             GROUP BY dp.task_date, dp.day_number
             ORDER BY dp.day_number ASC`,
            periodId,
          );

      dailyChart = dailyRows.map((d) => ({
        label: `Hari ${Number(d.day_number)}`,
        taskDate: String(d.task_date),
        avgProgress: Math.round(Number(d.avg_progress || 0) * 10) / 10,
        completedCount: Number(d.completed_cnt || 0),
      }));

      const classRows = await db.all<Record<string, unknown>>(
        `SELECT c.id AS class_id, c.name AS class_name,
                COUNT(DISTINCT s.id) AS student_count,
                COALESCE(AVG(pp.completion_percent), 0) AS avg_progress,
                COALESCE(AVG(pp.achievement_score), 0) AS avg_score
         FROM classes c
         LEFT JOIN students s ON s.class_id = c.id AND s.is_active = 1
         LEFT JOIN period_progress pp ON pp.student_id = s.id AND pp.period_id = ?
         WHERE c.is_active = 1
         GROUP BY c.id, c.name
         ORDER BY c.sort_order ASC`,
        periodId,
      );

      classChart = classRows.map((c) => ({
        classId: String(c.class_id),
        className: String(c.class_name),
        studentCount: Number(c.student_count || 0),
        avgProgress: Math.round(Number(c.avg_progress || 0) * 10) / 10,
        avgScore: Math.round(Number(c.avg_score || 0) * 10) / 10,
      }));
    }

    const periodChartRows = await db.all<Record<string, unknown>>(
      `SELECT hp.id AS period_id, hp.name AS period_name,
              COALESCE(AVG(pp.completion_percent), 0) AS avg_progress,
              COALESCE(AVG(pp.achievement_score), 0) AS avg_score,
              SUM(CASE WHEN pp.completed_tasks > 0 THEN 1 ELSE 0 END) AS started_students
       FROM holiday_periods hp
       LEFT JOIN period_progress pp ON pp.period_id = hp.id
       GROUP BY hp.id, hp.name
       ORDER BY hp.start_date ASC`,
    );

    const periodRow = periodId
      ? await db.get<{ name: string }>('SELECT name FROM holiday_periods WHERE id = ?', periodId)
      : undefined;

    return jsonResponse({
      summary: {
        totalStudents: Number(totalStudentsRow.cnt),
        totalClasses: Number(totalClassesRow.cnt),
        totalPeriods: Number(totalPeriodsRow.cnt),
        activePeriodName: periodRow?.name ?? activePeriod?.name ?? 'Belum ada periode',
        totalTasks,
        completedSubmissions,
        incompleteTasks: Math.max(0, totalPossible - completedSubmissions),
        averageProgress: avgProgress,
        startedStudentsCount,
        topStudent,
      },
      dailyChart,
      classChart,
      periodChart: periodChartRows.map((p) => ({
        periodId: String(p.period_id),
        periodName: String(p.period_name),
        avgProgress: Math.round(Number(p.avg_progress || 0) * 10) / 10,
        avgScore: Math.round(Number(p.avg_score || 0) * 10) / 10,
        startedStudents: Number(p.started_students || 0),
      })),
    });
  }

  // ---------------------------------------------------------------------------
  // ADMIN PERIODS CRUD
  // ---------------------------------------------------------------------------
  if (method === 'GET' && pathname === '/api/admin/periods') {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const rows = await db.all<Record<string, unknown>>(
      `SELECT hp.*, (SELECT COUNT(*) FROM holiday_tasks ht WHERE ht.period_id = hp.id) AS task_count
       FROM holiday_periods hp
       ORDER BY hp.start_date DESC`,
    );
    return jsonResponse({ periods: rows.map(mapPeriod) });
  }

  if (method === 'POST' && pathname === '/api/admin/periods') {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const { name, academicYear, startDate, endDate, description, bannerUrl, status } =
      await readJsonBody<Record<string, string>>(req);
    if (!name?.trim() || !academicYear?.trim() || !startDate || !endDate) {
      return jsonResponse(
        { error: 'Nama periode, tahun ajaran, tanggal mulai, dan tanggal selesai wajib diisi.' },
        400,
      );
    }
    if (endDate < startDate) {
      return jsonResponse(
        { error: 'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.' },
        400,
      );
    }
    const id = newId('per');
    const now = new Date().toISOString();
    const safeStatus = ['draft', 'active', 'completed', 'archived'].includes(status) ? status : 'draft';

    await db.run(
      `INSERT INTO holiday_periods (id, name, academic_year, start_date, end_date, description, banner_url, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      name.trim(),
      academicYear.trim(),
      startDate,
      endDate,
      (description || '').trim(),
      (bannerUrl || '/src/assets/images/period_banner_ramadhan_1797348313601.jpg').trim(),
      safeStatus,
      now,
    );

    if (safeStatus === 'active') {
      await db.run(
        'UPDATE app_settings SET active_period_id = ?, updated_at = ? WHERE id = ?',
        id,
        now,
        'global',
      );
    }

    const row = (await db.get<Record<string, unknown>>(
      'SELECT * FROM holiday_periods WHERE id = ?',
      id,
    ))!;
    return jsonResponse({ period: mapPeriod(row) }, 201);
  }

  const periodIdMatch = pathname.match(/^\/api\/admin\/periods\/([^/]+)$/);
  if (method === 'PUT' && periodIdMatch) {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const id = decodeURIComponent(periodIdMatch[1]);
    const { name, academicYear, startDate, endDate, description, bannerUrl, status } =
      await readJsonBody<Record<string, string>>(req);
    if (!name?.trim() || !academicYear?.trim() || !startDate || !endDate) {
      return jsonResponse({ error: 'Data periode belum lengkap.' }, 400);
    }
    if (endDate < startDate) {
      return jsonResponse(
        { error: 'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.' },
        400,
      );
    }
    const safeStatus = ['draft', 'active', 'completed', 'archived'].includes(status) ? status : 'draft';
    await db.run(
      `UPDATE holiday_periods
       SET name = ?, academic_year = ?, start_date = ?, end_date = ?, description = ?, banner_url = ?, status = ?
       WHERE id = ?`,
      name.trim(),
      academicYear.trim(),
      startDate,
      endDate,
      (description || '').trim(),
      (bannerUrl || '').trim(),
      safeStatus,
      id,
    );
    if (safeStatus === 'active') {
      await db.run(
        'UPDATE app_settings SET active_period_id = ?, updated_at = ? WHERE id = ?',
        id,
        new Date().toISOString(),
        'global',
      );
    }
    const row = (await db.get<Record<string, unknown>>(
      'SELECT * FROM holiday_periods WHERE id = ?',
      id,
    ))!;
    return jsonResponse({ period: mapPeriod(row) });
  }

  const periodStatusMatch = pathname.match(/^\/api\/admin\/periods\/([^/]+)\/status$/);
  if (method === 'PATCH' && periodStatusMatch) {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const id = decodeURIComponent(periodStatusMatch[1]);
    const { status } = await readJsonBody<{ status?: string }>(req);
    if (!status || !['draft', 'active', 'completed', 'archived'].includes(status)) {
      return jsonResponse({ error: 'Status periode tidak valid.' }, 400);
    }
    await db.run('UPDATE holiday_periods SET status = ? WHERE id = ?', status, id);
    if (status === 'active') {
      await db.run(
        'UPDATE app_settings SET active_period_id = ?, updated_at = ? WHERE id = ?',
        id,
        new Date().toISOString(),
        'global',
      );
    }
    await recalculateAllForPeriod(db, id);
    const row = (await db.get<Record<string, unknown>>(
      'SELECT * FROM holiday_periods WHERE id = ?',
      id,
    ))!;
    return jsonResponse({ period: mapPeriod(row) });
  }

  if (method === 'DELETE' && periodIdMatch) {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const id = decodeURIComponent(periodIdMatch[1]);
    await db.run('DELETE FROM holiday_periods WHERE id = ?', id);
    const settings = await getSettingsRow(db);
    if (settings.activePeriodId === id) {
      await db.run('UPDATE app_settings SET active_period_id = NULL WHERE id = ?', 'global');
    }
    return jsonResponse({ ok: true });
  }

  // ---------------------------------------------------------------------------
  // ADMIN CLASSES CRUD
  // ---------------------------------------------------------------------------
  if (method === 'GET' && pathname === '/api/admin/classes') {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const rows = await db.all<Record<string, unknown>>(
      `SELECT c.*, (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id AND s.is_active = 1) AS student_count
       FROM classes c
       ORDER BY c.sort_order ASC, c.name ASC`,
    );
    return jsonResponse({
      classes: rows.map((c) => ({
        id: String(c.id),
        name: String(c.name),
        sortOrder: Number(c.sort_order),
        isActive: Boolean(c.is_active),
        createdAt: String(c.created_at),
        studentCount: Number(c.student_count || 0),
      })),
    });
  }

  if (method === 'POST' && pathname === '/api/admin/classes') {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const { name, sortOrder, isActive } = await readJsonBody<{
      name?: string;
      sortOrder?: number;
      isActive?: boolean;
    }>(req);
    if (!name || !name.trim()) {
      return jsonResponse({ error: 'Nama kelas wajib diisi.' }, 400);
    }
    const duplicate = await db.get('SELECT id FROM classes WHERE LOWER(name) = LOWER(?)', name.trim());
    if (duplicate) {
      return jsonResponse({ error: 'Nama kelas sudah terdaftar.' }, 409);
    }
    const id = newId('cls');
    const now = new Date().toISOString();
    await db.run(
      'INSERT INTO classes (id, name, sort_order, is_active, created_at) VALUES (?, ?, ?, ?, ?)',
      id,
      name.trim(),
      Number(sortOrder ?? 1),
      isActive === false ? 0 : 1,
      now,
    );
    return jsonResponse(
      {
        classItem: {
          id,
          name: name.trim(),
          sortOrder: Number(sortOrder ?? 1),
          isActive: isActive !== false,
          createdAt: now,
          studentCount: 0,
        },
      },
      201,
    );
  }

  const classIdMatch = pathname.match(/^\/api\/admin\/classes\/([^/]+)$/);
  if (method === 'PUT' && classIdMatch) {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const id = decodeURIComponent(classIdMatch[1]);
    const { name, sortOrder, isActive } = await readJsonBody<{
      name?: string;
      sortOrder?: number;
      isActive?: boolean;
    }>(req);
    if (!name || !name.trim()) {
      return jsonResponse({ error: 'Nama kelas wajib diisi.' }, 400);
    }
    const duplicate = await db.get(
      'SELECT id FROM classes WHERE LOWER(name) = LOWER(?) AND id != ?',
      name.trim(),
      id,
    );
    if (duplicate) {
      return jsonResponse({ error: 'Nama kelas lain sudah menggunakan nama tersebut.' }, 409);
    }
    await db.run(
      'UPDATE classes SET name = ?, sort_order = ?, is_active = ? WHERE id = ?',
      name.trim(),
      Number(sortOrder ?? 1),
      isActive === false ? 0 : 1,
      id,
    );
    return jsonResponse({ ok: true });
  }

  if (method === 'POST' && pathname === '/api/admin/classes/bulk-status') {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const { classIds, isActive } = await readJsonBody<{
      classIds?: string[];
      isActive?: boolean;
    }>(req);
    const uniqueIds = Array.from(
      new Set(
        (Array.isArray(classIds) ? classIds : [])
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
          .map((id) => id.trim()),
      ),
    );
    if (uniqueIds.length === 0) {
      return jsonResponse({ error: 'Pilih minimal satu kelas terlebih dahulu.' }, 400);
    }
    const nextActive = isActive === false ? 0 : 1;
    await db.batch(
      uniqueIds.map((cid) => ({
        sql: 'UPDATE classes SET is_active = ? WHERE id = ?',
        params: [nextActive, cid],
      })),
    );
    return jsonResponse({ ok: true, updatedCount: uniqueIds.length, isActive: Boolean(nextActive) });
  }

  if (method === 'POST' && pathname === '/api/admin/classes/bulk-delete') {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const { classIds } = await readJsonBody<{ classIds?: string[] }>(req);
    const uniqueIds = Array.from(
      new Set(
        (Array.isArray(classIds) ? classIds : [])
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
          .map((id) => id.trim()),
      ),
    );
    if (uniqueIds.length === 0) {
      return jsonResponse({ error: 'Pilih minimal satu kelas terlebih dahulu.' }, 400);
    }

    const placeholders = uniqueIds.map(() => '?').join(', ');
    const usageRows = await db.all<{ id: string; name: string; stu_count: number }>(
      `SELECT c.id, c.name, COUNT(s.id) AS stu_count
       FROM classes c
       LEFT JOIN students s ON s.class_id = c.id
       WHERE c.id IN (${placeholders})
       GROUP BY c.id, c.name`,
      ...uniqueIds,
    );

    const blocked = usageRows.filter((r) => Number(r.stu_count) > 0);
    if (blocked.length > 0) {
      const names = blocked.map((b) => `${b.name} (${b.stu_count} santri)`).join(', ');
      return jsonResponse(
        {
          error: `Kelas berikut masih memiliki santri sehingga tidak dapat dihapus: ${names}. Pindahkan/hapus santri terlebih dahulu atau nonaktifkan kelas.`,
        },
        409,
      );
    }

    const subUsageRows = await db.all<{ id: string; name: string; sub_count: number }>(
      `SELECT c.id, c.name, COUNT(ts.id) AS sub_count
       FROM classes c
       LEFT JOIN task_submissions ts ON ts.class_id = c.id
       WHERE c.id IN (${placeholders})
       GROUP BY c.id, c.name`,
      ...uniqueIds,
    );
    const subBlocked = subUsageRows.filter((r) => Number(r.sub_count) > 0);
    if (subBlocked.length > 0) {
      const names = subBlocked.map((b) => b.name).join(', ');
      return jsonResponse(
        {
          error: `Kelas ${names} masih tercatat dalam riwayat pengumpulan tugas sehingga sebaiknya dinonaktifkan saja.`,
        },
        409,
      );
    }

    const stmts: BatchStatement[] = [];
    for (const cid of uniqueIds) {
      stmts.push({ sql: 'DELETE FROM task_class_assignments WHERE class_id = ?', params: [cid] });
      stmts.push({ sql: 'DELETE FROM classes WHERE id = ?', params: [cid] });
    }
    await db.batch(stmts);

    const active = await getActivePeriod(db);
    if (active) await recalculateAllForPeriod(db, active.id);

    return jsonResponse({ ok: true, deletedCount: uniqueIds.length });
  }

  if (method === 'DELETE' && classIdMatch) {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const id = decodeURIComponent(classIdMatch[1]);
    const stuCount = (await db.get<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM students WHERE class_id = ?',
      id,
    ))!;
    if (Number(stuCount.cnt) > 0) {
      return jsonResponse(
        {
          error: `Kelas tidak dapat dihapus karena masih memiliki ${stuCount.cnt} santri. Pindahkan santri terlebih dahulu atau nonaktifkan kelas.`,
        },
        409,
      );
    }
    await db.run('DELETE FROM classes WHERE id = ?', id);
    return jsonResponse({ ok: true });
  }

  // ---------------------------------------------------------------------------
  // ADMIN STUDENTS CRUD & CSV IMPORT / EXPORT
  // ---------------------------------------------------------------------------
  if (method === 'GET' && pathname === '/api/admin/students') {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const classId = url.searchParams.get('classId') || '';
    const search = (url.searchParams.get('search') || '').trim().toLowerCase();

    let sql = `
      SELECT s.*, c.name AS class_name
      FROM students s
      JOIN classes c ON c.id = s.class_id
      WHERE 1=1
    `;
    const params: string[] = [];
    if (classId) {
      sql += ' AND s.class_id = ?';
      params.push(classId);
    }
    sql += ' ORDER BY c.sort_order ASC, s.full_name ASC';

    const rows = await db.all<Record<string, unknown>>(sql, ...params);
    const filtered = rows
      .filter((r) => {
        if (!search) return true;
        return (
          String(r.full_name || '').toLowerCase().includes(search) ||
          String(r.parent_name || '').toLowerCase().includes(search) ||
          String(r.parent_phone1 || '').toLowerCase().includes(search) ||
          String(r.parent_phone2 || '').toLowerCase().includes(search) ||
          String(r.student_code || '').toLowerCase().includes(search) ||
          String(r.halaqah || '').toLowerCase().includes(search)
        );
      })
      .map((s) => ({
        id: String(s.id),
        fullName: String(s.full_name),
        classId: String(s.class_id),
        className: String(s.class_name),
        studentCode: String(s.student_code || ''),
        parentName: String(s.parent_name || ''),
        parentPhone1: String(s.parent_phone1 || ''),
        parentPhone2: String(s.parent_phone2 || ''),
        halaqah: String(s.halaqah || ''),
        hasPhoneRegistered: Boolean(
          String(s.parent_phone1 || '').trim() || String(s.parent_phone2 || '').trim(),
        ),
        isManualEntry: Boolean(s.is_manual_entry),
        isActive: Boolean(s.is_active),
        createdAt: String(s.created_at),
      }));

    return jsonResponse({ students: filtered });
  }

  if (method === 'POST' && pathname === '/api/admin/students') {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const {
      fullName,
      classId,
      studentCode,
      parentName,
      parentPhone1,
      parentPhone2,
      halaqah,
    } = await readJsonBody<{
      fullName?: string;
      classId?: string;
      studentCode?: string;
      parentName?: string;
      parentPhone1?: string;
      parentPhone2?: string;
      halaqah?: string;
    }>(req);

    if (!fullName?.trim() || !classId) {
      return jsonResponse({ error: 'Nama lengkap dan kelas wajib diisi.' }, 400);
    }

    const cleanPhone1 = parentPhone1?.trim() ? normalizePhoneNumber(parentPhone1) : '';
    const cleanPhone2 = parentPhone2?.trim() ? normalizePhoneNumber(parentPhone2) : '';
    if (cleanPhone1 && (cleanPhone1.length < 8 || cleanPhone1.length > 15)) {
      return jsonResponse({ error: 'Format Nomor HP 1 tidak valid (minimal 8 digit).' }, 400);
    }
    if (cleanPhone2 && (cleanPhone2.length < 8 || cleanPhone2.length > 15)) {
      return jsonResponse({ error: 'Format Nomor HP 2 tidak valid (minimal 8 digit).' }, 400);
    }

    const cls = await db.get<{ id: string; name: string }>(
      'SELECT id, name FROM classes WHERE id = ?',
      classId,
    );
    if (!cls) {
      return jsonResponse({ error: 'Kelas tidak ditemukan.' }, 404);
    }
    const duplicate = await db.get(
      'SELECT id FROM students WHERE LOWER(full_name) = LOWER(?) AND class_id = ?',
      fullName.trim(),
      classId,
    );
    if (duplicate) {
      return jsonResponse({ error: 'Santri dengan nama dan kelas tersebut sudah ada.' }, 409);
    }
    const id = newId('stu');
    const now = new Date().toISOString();
    const cleanCode = (studentCode || '').trim();
    const cleanParentName = (parentName || '').trim();
    const cleanHalaqah = (halaqah || '').trim();

    await db.run(
      `INSERT INTO students (
        id, full_name, class_id, student_code, parent_name, parent_phone1, parent_phone2, halaqah,
        is_manual_entry, is_active, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?)`,
      id,
      fullName.trim(),
      classId,
      cleanCode,
      cleanParentName,
      cleanPhone1,
      cleanPhone2,
      cleanHalaqah,
      now,
    );

    const active = await getActivePeriod(db);
    if (active) await recalculateStudentProgress(db, id, active.id);

    return jsonResponse(
      {
        student: {
          id,
          fullName: fullName.trim(),
          classId,
          className: cls.name,
          studentCode: cleanCode,
          parentName: cleanParentName,
          parentPhone1: cleanPhone1,
          parentPhone2: cleanPhone2,
          halaqah: cleanHalaqah,
          hasPhoneRegistered: Boolean(cleanPhone1 || cleanPhone2),
          isManualEntry: false,
          isActive: true,
          createdAt: now,
        },
      },
      201,
    );
  }

  if (method === 'GET' && pathname === '/api/admin/students/template-csv') {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const sampleRows = [
      ['nama_lengkap', 'kelas', 'no_hp1', 'no_hp2', 'nama_orang_tua', 'halaqah', 'kode_santri'],
      ['Abdullah Al Fattah', 'Kelas 7', '08113645589', '082245524506', 'Pak Aries', 'Halaqah Ust Rido', 'SNT-024'],
      ['Ahmad Nicholas Arkana Widyanto', 'Kelas 8', '082331482010', '', 'Pak Dani', 'Halaqah Ust Abdullah', 'SNT-009'],
      ['Akhdan Naufal Nayif Daeng', 'Kelas 9', '082339414262', '', 'Pak Usman', 'Halaqah Ust Rido', 'SNT-001'],
    ];
    const csv = '\uFEFF' + sampleRows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
    return csvResponse(csv, 'template_santri_mahad_annama.csv');
  }

  if (method === 'GET' && pathname === '/api/admin/students/export-csv') {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const rows = await db.all<{
      full_name: string;
      class_name: string;
      parent_phone1: string;
      parent_phone2: string;
      parent_name: string;
      halaqah: string;
      student_code: string;
    }>(
      `SELECT s.full_name, c.name AS class_name, s.parent_phone1, s.parent_phone2, s.parent_name, s.halaqah, s.student_code
       FROM students s
       JOIN classes c ON c.id = s.class_id
       WHERE s.is_active = 1
       ORDER BY c.sort_order ASC, s.full_name ASC`,
    );
    const csv =
      '\uFEFF' +
      [
        ['nama_lengkap', 'kelas', 'no_hp1', 'no_hp2', 'nama_orang_tua', 'halaqah', 'kode_santri'],
        ...rows.map((r) => [
          r.full_name,
          r.class_name,
          r.parent_phone1 || '',
          r.parent_phone2 || '',
          r.parent_name || '',
          r.halaqah || '',
          r.student_code || '',
        ]),
      ]
        .map((r) => r.map(escapeCsvCell).join(','))
        .join('\r\n');
    return csvResponse(csv, 'data_santri_mahad_annama.csv');
  }

  if (method === 'POST' && pathname === '/api/admin/students/import-csv') {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const { csvText, mode, duplicateStrategy } = await readJsonBody<{
      csvText?: string;
      mode?: 'preview' | 'commit';
      duplicateStrategy?: 'skip' | 'update';
    }>(req);

    if (!csvText || typeof csvText !== 'string') {
      return jsonResponse({ error: 'Konten CSV kosong.' }, 400);
    }

    const parsed = parseCsvLines(csvText);
    if (parsed.length < 2) {
      return jsonResponse(
        { error: 'File CSV minimal berisi baris header dan 1 baris data santri.' },
        400,
      );
    }

    const headers = parsed[0].map((h) => h.toLowerCase().replace(/\s+/g, '_'));
    const findHeader = (...keys: string[]) => {
      for (const k of keys) {
        const idx = headers.indexOf(k);
        if (idx !== -1) return idx;
      }
      return -1;
    };
    const nameIdx = findHeader('nama_lengkap', 'nama');
    const classIdx = findHeader('kelas');
    const phone1Idx = findHeader('no_hp1', 'no_hp', 'hp1', 'telepon');
    const phone2Idx = findHeader('no_hp2', 'hp2');
    const parentNameIdx = findHeader('nama_orang_tua', 'orang_tua', 'wali');
    const halaqahIdx = findHeader('halaqah');
    const codeIdx = findHeader('kode_santri', 'id');
    const roleIdx = findHeader('role');

    if (nameIdx === -1 || classIdx === -1) {
      return jsonResponse(
        {
          error:
            'Header CSV tidak sesuai. Pastikan terdapat kolom "nama_lengkap" (atau "nama") dan "kelas".',
        },
        400,
      );
    }

    const classes = await db.all<{ id: string; name: string }>('SELECT id, name FROM classes');
    const classByName = new Map(classes.map((c) => [c.name.trim().toLowerCase(), c]));
    const existingStudents = await db.all<{
      id: string;
      full_name: string;
      class_id: string;
      student_code: string;
    }>('SELECT id, full_name, class_id, student_code FROM students');

    const previewRows: Array<{
      rowNumber: number;
      fullName: string;
      className: string;
      parentPhone1: string;
      parentPhone2: string;
      parentName: string;
      halaqah: string;
      studentCode: string;
      status: 'valid' | 'duplicate' | 'error';
      message: string;
      classId?: string;
      existingId?: string;
    }> = [];

    const seenInFile = new Set<string>();

    for (let i = 1; i < parsed.length; i++) {
      const cols = parsed[i];
      if (roleIdx !== -1) {
        const rowRole = (cols[roleIdx] || '').trim().toLowerCase();
        if (rowRole && rowRole !== 'siswa' && rowRole !== 'santri') {
          continue;
        }
      }

      const fullName = (cols[nameIdx] || '').trim();
      const className = (cols[classIdx] || '').trim();
      const rawPhone1 = phone1Idx !== -1 ? (cols[phone1Idx] || '').trim() : '';
      const rawPhone2 = phone2Idx !== -1 ? (cols[phone2Idx] || '').trim() : '';
      const parentPhone1 = rawPhone1 ? normalizePhoneNumber(rawPhone1) : '';
      const parentPhone2 = rawPhone2 ? normalizePhoneNumber(rawPhone2) : '';
      const parentName = parentNameIdx !== -1 ? (cols[parentNameIdx] || '').trim() : '';
      const halaqah = halaqahIdx !== -1 ? (cols[halaqahIdx] || '').trim() : '';
      const studentCode = codeIdx !== -1 ? (cols[codeIdx] || '').trim() : '';
      const rowNumber = i + 1;

      if (!fullName || fullName.length < 2) {
        previewRows.push({
          rowNumber,
          fullName,
          className,
          parentPhone1,
          parentPhone2,
          parentName,
          halaqah,
          studentCode,
          status: 'error',
          message: 'Nama lengkap kosong atau kurang dari 2 karakter.',
        });
        continue;
      }
      if (!className) {
        previewRows.push({
          rowNumber,
          fullName,
          className,
          parentPhone1,
          parentPhone2,
          parentName,
          halaqah,
          studentCode,
          status: 'error',
          message: 'Kolom kelas tidak boleh kosong.',
        });
        continue;
      }

      const cls = classByName.get(className.toLowerCase());
      if (!cls) {
        previewRows.push({
          rowNumber,
          fullName,
          className,
          parentPhone1,
          parentPhone2,
          parentName,
          halaqah,
          studentCode,
          status: 'error',
          message: `Kelas "${className}" belum terdaftar di Data Kelas.`,
        });
        continue;
      }

      const fileKey = `${fullName.toLowerCase()}::${cls.id}`;
      if (seenInFile.has(fileKey)) {
        previewRows.push({
          rowNumber,
          fullName,
          className: cls.name,
          parentPhone1,
          parentPhone2,
          parentName,
          halaqah,
          studentCode,
          status: 'duplicate',
          message: 'Duplikat di dalam file CSV yang sama.',
          classId: cls.id,
        });
        continue;
      }
      seenInFile.add(fileKey);

      const dupExisting = existingStudents.find(
        (s) =>
          (studentCode && s.student_code && s.student_code.toLowerCase() === studentCode.toLowerCase()) ||
          s.full_name.toLowerCase() === fullName.toLowerCase(),
      );

      if (dupExisting) {
        previewRows.push({
          rowNumber,
          fullName,
          className: cls.name,
          parentPhone1,
          parentPhone2,
          parentName,
          halaqah,
          studentCode,
          status: 'duplicate',
          message: 'Santri sudah terdaftar di database.',
          classId: cls.id,
          existingId: dupExisting.id,
        });
      } else {
        previewRows.push({
          rowNumber,
          fullName,
          className: cls.name,
          parentPhone1,
          parentPhone2,
          parentName,
          halaqah,
          studentCode,
          status: 'valid',
          message: 'Siap diimpor.',
          classId: cls.id,
        });
      }
    }

    if (mode !== 'commit') {
      return jsonResponse({
        summary: {
          total: previewRows.length,
          validCount: previewRows.filter((r) => r.status === 'valid').length,
          duplicateCount: previewRows.filter((r) => r.status === 'duplicate').length,
          errorCount: previewRows.filter((r) => r.status === 'error').length,
        },
        rows: previewRows,
      });
    }

    const strategy = duplicateStrategy === 'update' ? 'update' : 'skip';
    const now = new Date().toISOString();
    let importedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const failedRows: Array<{
      rowNumber: number;
      fullName: string;
      className: string;
      reason: string;
    }> = [];

    for (const row of previewRows) {
      if (row.status === 'error') {
        failedRows.push({
          rowNumber: row.rowNumber,
          fullName: row.fullName,
          className: row.className,
          reason: row.message,
        });
        continue;
      }
      if (row.status === 'duplicate') {
        if (strategy === 'update' && row.existingId && row.classId) {
          await db.run(
            `UPDATE students
             SET full_name = ?, class_id = ?,
                 student_code = CASE WHEN ? != '' THEN ? ELSE student_code END,
                 parent_name = CASE WHEN ? != '' THEN ? ELSE parent_name END,
                 parent_phone1 = CASE WHEN ? != '' THEN ? ELSE parent_phone1 END,
                 parent_phone2 = CASE WHEN ? != '' THEN ? ELSE parent_phone2 END,
                 halaqah = CASE WHEN ? != '' THEN ? ELSE halaqah END,
                 is_active = 1
             WHERE id = ?`,
            row.fullName,
            row.classId,
            row.studentCode,
            row.studentCode,
            row.parentName,
            row.parentName,
            row.parentPhone1,
            row.parentPhone1,
            row.parentPhone2,
            row.parentPhone2,
            row.halaqah,
            row.halaqah,
            row.existingId,
          );
          updatedCount += 1;
        } else {
          skippedCount += 1;
        }
        continue;
      }
      if (row.status === 'valid' && row.classId) {
        await db.run(
          `INSERT INTO students (
            id, full_name, class_id, student_code, parent_name, parent_phone1, parent_phone2, halaqah,
            is_manual_entry, is_active, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?)`,
          newId('stu'),
          row.fullName,
          row.classId,
          row.studentCode,
          row.parentName,
          row.parentPhone1,
          row.parentPhone2,
          row.halaqah,
          now,
        );
        importedCount += 1;
      }
    }

    const active = await getActivePeriod(db);
    if (active) await recalculateAllForPeriod(db, active.id);

    return jsonResponse({
      result: {
        importedCount,
        updatedCount,
        skippedCount,
        failedCount: failedRows.length,
        failedRows,
      },
    });
  }

  if (method === 'POST' && pathname === '/api/admin/students/bulk-delete') {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const { studentIds } = await readJsonBody<{ studentIds?: string[] }>(req);
    const uniqueIds = Array.from(
      new Set(
        (Array.isArray(studentIds) ? studentIds : [])
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
          .map((id) => id.trim()),
      ),
    );
    if (uniqueIds.length === 0) {
      return jsonResponse({ error: 'Pilih minimal satu santri terlebih dahulu.' }, 400);
    }

    const stmts: BatchStatement[] = [];
    for (const sid of uniqueIds) {
      stmts.push({ sql: 'DELETE FROM daily_progress WHERE student_id = ?', params: [sid] });
      stmts.push({ sql: 'DELETE FROM period_progress WHERE student_id = ?', params: [sid] });
      stmts.push({ sql: 'DELETE FROM students WHERE id = ?', params: [sid] });
    }
    await db.batch(stmts);
    return jsonResponse({ ok: true, deletedCount: uniqueIds.length });
  }

  if (method === 'POST' && pathname === '/api/admin/students/bulk-update-class') {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const { studentIds, classId } = await readJsonBody<{
      studentIds?: string[];
      classId?: string;
    }>(req);

    const uniqueIds = Array.from(
      new Set(
        (Array.isArray(studentIds) ? studentIds : [])
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
          .map((id) => id.trim()),
      ),
    );
    if (uniqueIds.length === 0) {
      return jsonResponse({ error: 'Pilih minimal satu santri terlebih dahulu.' }, 400);
    }
    if (!classId || typeof classId !== 'string' || !classId.trim()) {
      return jsonResponse({ error: 'Pilih kelas tujuan terlebih dahulu.' }, 400);
    }

    const targetClassId = classId.trim();
    const cls = await db.get<{ id: string; name: string }>(
      'SELECT id, name FROM classes WHERE id = ?',
      targetClassId,
    );
    if (!cls) {
      return jsonResponse({ error: 'Kelas tujuan tidak ditemukan.' }, 404);
    }

    const allStudents = await db.all<{ id: string; full_name: string; class_id: string }>(
      'SELECT id, full_name, class_id FROM students',
    );
    const selectedSet = new Set(uniqueIds);
    const seenTargetNames = new Map<string, string>();

    for (const s of allStudents) {
      if (!selectedSet.has(s.id) && s.class_id === targetClassId) {
        seenTargetNames.set(s.full_name.trim().toLowerCase(), s.id);
      }
    }

    for (const s of allStudents) {
      if (!selectedSet.has(s.id)) continue;
      const key = s.full_name.trim().toLowerCase();
      const existingOwner = seenTargetNames.get(key);
      if (existingOwner && existingOwner !== s.id) {
        return jsonResponse(
          {
            error: `Nama santri "${s.full_name}" sudah terdaftar di kelas ${cls.name}. Pisahkan atau ganti nama duplikat terlebih dahulu.`,
          },
          409,
        );
      }
      seenTargetNames.set(key, s.id);
    }

    const stmts: BatchStatement[] = uniqueIds.map((sid) => ({
      sql: 'UPDATE students SET class_id = ? WHERE id = ?',
      params: [targetClassId, sid],
    }));
    await db.batch(stmts);

    const active = await getActivePeriod(db);
    if (active) await recalculateAllForPeriod(db, active.id);

    return jsonResponse({
      ok: true,
      updatedCount: uniqueIds.length,
      classId: targetClassId,
      className: cls.name,
    });
  }

  const studentIdMatch = pathname.match(/^\/api\/admin\/students\/([^/]+)$/);
  if (method === 'PUT' && studentIdMatch) {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const id = decodeURIComponent(studentIdMatch[1]);
    const existing = await db.get<Record<string, unknown>>(
      'SELECT * FROM students WHERE id = ?',
      id,
    );
    if (!existing) {
      return jsonResponse({ error: 'Data santri tidak ditemukan.' }, 404);
    }

    const {
      fullName,
      classId,
      isActive,
      studentCode,
      parentName,
      parentPhone1,
      parentPhone2,
      halaqah,
    } = await readJsonBody<{
      fullName?: string;
      classId?: string;
      isActive?: boolean;
      studentCode?: string;
      parentName?: string;
      parentPhone1?: string;
      parentPhone2?: string;
      halaqah?: string;
    }>(req);

    if (!fullName?.trim() || !classId) {
      return jsonResponse({ error: 'Nama lengkap dan kelas wajib diisi.' }, 400);
    }

    const nextPhone1 =
      parentPhone1 !== undefined
        ? parentPhone1.trim()
          ? normalizePhoneNumber(parentPhone1)
          : ''
        : String(existing.parent_phone1 || '');
    const nextPhone2 =
      parentPhone2 !== undefined
        ? parentPhone2.trim()
          ? normalizePhoneNumber(parentPhone2)
          : ''
        : String(existing.parent_phone2 || '');

    if (nextPhone1 && (nextPhone1.length < 8 || nextPhone1.length > 15)) {
      return jsonResponse({ error: 'Format Nomor HP 1 tidak valid (minimal 8 digit).' }, 400);
    }
    if (nextPhone2 && (nextPhone2.length < 8 || nextPhone2.length > 15)) {
      return jsonResponse({ error: 'Format Nomor HP 2 tidak valid (minimal 8 digit).' }, 400);
    }

    const nextCode =
      studentCode !== undefined ? studentCode.trim() : String(existing.student_code || '');
    const nextParentName =
      parentName !== undefined ? parentName.trim() : String(existing.parent_name || '');
    const nextHalaqah =
      halaqah !== undefined ? halaqah.trim() : String(existing.halaqah || '');

    await db.run(
      `UPDATE students
       SET full_name = ?, class_id = ?, student_code = ?, parent_name = ?, parent_phone1 = ?, parent_phone2 = ?, halaqah = ?, is_active = ?
       WHERE id = ?`,
      fullName.trim(),
      classId,
      nextCode,
      nextParentName,
      nextPhone1,
      nextPhone2,
      nextHalaqah,
      isActive === false ? 0 : 1,
      id,
    );
    const active = await getActivePeriod(db);
    if (active) await recalculateStudentProgress(db, id, active.id);
    return jsonResponse({ ok: true });
  }

  if (method === 'DELETE' && studentIdMatch) {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const id = decodeURIComponent(studentIdMatch[1]);
    await db.run('DELETE FROM students WHERE id = ?', id);
    return jsonResponse({ ok: true });
  }

  // ---------------------------------------------------------------------------
  // ADMIN TASKS CRUD & CLASS ASSIGNMENT
  // ---------------------------------------------------------------------------
  if (method === 'GET' && pathname === '/api/admin/tasks') {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;

    const periodIds = Array.from(
      new Set(
        [
          ...(url.searchParams.get('periodIds') || '').split(','),
          url.searchParams.get('periodId') || '',
        ]
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    );
    const classIds = Array.from(
      new Set(
        [
          ...(url.searchParams.get('classIds') || '').split(','),
          url.searchParams.get('classId') || '',
        ]
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    );

    let sql = 'SELECT DISTINCT ht.* FROM holiday_tasks ht';
    const params: string[] = [];
    if (classIds.length > 0) {
      sql += ' JOIN task_class_assignments tca ON tca.task_id = ht.id';
    }
    sql += ' WHERE 1=1';
    if (periodIds.length > 0) {
      sql += ` AND ht.period_id IN (${periodIds.map(() => '?').join(',')})`;
      params.push(...periodIds);
    }
    if (classIds.length > 0) {
      sql += ` AND tca.class_id IN (${classIds.map(() => '?').join(',')})`;
      params.push(...classIds);
    }
    sql += ' ORDER BY ht.task_date ASC, ht.day_number ASC, ht.sort_order ASC';

    const rows = await db.all<Record<string, unknown>>(sql, ...params);
    const tasks = [];
    for (const r of rows) {
      tasks.push(await mapTask(db, r));
    }
    return jsonResponse({ tasks });
  }

  const normalizeTaskSchedule = (
    scheduleDates: Array<{ dayNumber?: number; taskDate?: string }> | undefined,
    fallbackDayNumber: number | undefined,
    fallbackTaskDate: string | undefined,
  ): Array<{ dayNumber: number; taskDate: string }> => {
    const deduped = new Map<string, number>();
    if (Array.isArray(scheduleDates)) {
      for (const item of scheduleDates) {
        const d = String(item?.taskDate || '').trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(d) && !deduped.has(d)) {
          deduped.set(d, Math.max(1, Number(item?.dayNumber || 1)));
        }
      }
    }
    if (deduped.size === 0 && fallbackTaskDate && /^\d{4}-\d{2}-\d{2}$/.test(fallbackTaskDate.trim())) {
      deduped.set(fallbackTaskDate.trim(), Math.max(1, Number(fallbackDayNumber || 1)));
    }
    return Array.from(deduped.entries())
      .map(([taskDate, dayNumber]) => ({ dayNumber, taskDate }))
      .sort((a, b) => a.dayNumber - b.dayNumber || a.taskDate.localeCompare(b.taskDate));
  };

  const addDaysIso = (baseIsoDate: string, offsetDays: number): string => {
    const date = new Date(`${baseIsoDate}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) return baseIsoDate;
    date.setUTCDate(date.getUTCDate() + Math.max(0, Math.floor(offsetDays)));
    return date.toISOString().slice(0, 10);
  };

  const resolveTaskDeadline = (
    entryDate: string,
    rawDeadline: string | undefined,
    fallbackDate: string | undefined,
    entryCount: number,
    deadlineOffsetDays?: number,
    deadlineTime?: string,
  ): string => {
    const cleanTimeInput = String(deadlineTime || '').trim();
    const explicitTimeMatch = cleanTimeInput.match(/^(\d{2}:\d{2})(?::(\d{2}))?$/);
    const trimmed = String(rawDeadline || '').trim();
    const rawTimeMatch = trimmed.match(/(?:T|^)(\d{2}:\d{2})(?::(\d{2}))?/);
    const timePart = explicitTimeMatch
      ? `${explicitTimeMatch[1]}:${explicitTimeMatch[2] || '00'}`
      : rawTimeMatch
        ? `${rawTimeMatch[1]}:${rawTimeMatch[2] || '00'}`
        : '21:00:00';

    if (typeof deadlineOffsetDays === 'number' && Number.isFinite(deadlineOffsetDays)) {
      const safeOffset = Math.max(0, Math.min(90, Math.floor(deadlineOffsetDays)));
      return `${addDaysIso(entryDate, safeOffset)}T${timePart}`;
    }

    if (entryCount === 1 && trimmed.includes('T') && entryDate === fallbackDate) {
      return trimmed.length === 16 ? `${trimmed}:00` : trimmed;
    }
    return `${entryDate}T${timePart}`;
  };

  if (method === 'POST' && pathname === '/api/admin/tasks') {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const {
      periodId,
      title,
      instructions,
      dayNumber,
      taskDate,
      scheduleDates,
      minTarget,
      targetUnit,
      submissionMethod,
      deadline,
      deadlineOffsetDays,
      deadlineTime,
      requiresVerification,
      requireMurojaahDetail,
      requireQuranLog,
      isActive,
      sortOrder,
      assignedClassIds,
      hadithDetails,
      vocabularyList,
    } = await readJsonBody<{
      periodId?: string;
      title?: string;
      instructions?: string;
      dayNumber?: number;
      taskDate?: string;
      scheduleDates?: Array<{ dayNumber?: number; taskDate?: string }>;
      minTarget?: number;
      targetUnit?: string;
      submissionMethod?: string;
      deadline?: string;
      deadlineOffsetDays?: number;
      deadlineTime?: string;
      requiresVerification?: boolean;
      requireMurojaahDetail?: boolean;
      requireQuranLog?: boolean;
      isActive?: boolean;
      sortOrder?: number;
      assignedClassIds?: string[];
      hadithDetails?: Array<{ hadithNumber: number; hadithTitle: string; isSelected: boolean }>;
      vocabularyList?: string[];
    }>(req);

    const scheduleEntries = normalizeTaskSchedule(scheduleDates, dayNumber, taskDate);

    if (!periodId || !title?.trim() || scheduleEntries.length === 0 || !targetUnit?.trim()) {
      return jsonResponse(
        { error: 'Periode, nama tugas, jadwal pelaksanaan, dan satuan target wajib diisi.' },
        400,
      );
    }

    const now = new Date().toISOString();
    const subMethod = ['checklist', 'photo', 'voice_note', 'video_url', 'text'].includes(
      String(submissionMethod),
    )
      ? String(submissionMethod)
      : 'checklist';
    const cleanTitle = title.trim();
    const cleanInstructions = (instructions || '').trim();
    const cleanMinTarget = Math.max(1, Number(minTarget || 1));
    const cleanTargetUnit = targetUnit.trim();
    const cleanRequiresVerification = requiresVerification ? 1 : 0;
    const cleanRequireMurojaahDetail = requireMurojaahDetail ? 1 : 0;
    const cleanRequireQuranLog = requireQuranLog ? 1 : 0;
    const cleanIsActive = isActive === false ? 0 : 1;
    const cleanSortOrder = Number(sortOrder ?? 1);
    const vocabJson = JSON.stringify(Array.isArray(vocabularyList) ? vocabularyList : []);
    const classIds = Array.isArray(assignedClassIds)
      ? Array.from(new Set(assignedClassIds.filter((c) => typeof c === 'string' && c.trim())))
      : [];
    const validHadiths = Array.isArray(hadithDetails)
      ? hadithDetails.filter((h) => h.hadithTitle?.trim())
      : [];

    const stmts: BatchStatement[] = [];
    const createdIds: string[] = [];

    for (const entry of scheduleEntries) {
      const id = newId('tsk');
      createdIds.push(id);
      const entryDeadline = resolveTaskDeadline(
        entry.taskDate,
        deadline,
        taskDate,
        scheduleEntries.length,
        deadlineOffsetDays,
        deadlineTime,
      );

      stmts.push({
        sql: `INSERT INTO holiday_tasks (
          id, period_id, title, instructions, day_number, task_date,
          min_target, target_unit, submission_method, deadline,
          requires_verification, require_murojaah_detail, require_quran_log,
          is_active, sort_order, vocabulary_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          id,
          periodId,
          cleanTitle,
          cleanInstructions,
          entry.dayNumber,
          entry.taskDate,
          cleanMinTarget,
          cleanTargetUnit,
          subMethod,
          entryDeadline,
          cleanRequiresVerification,
          cleanRequireMurojaahDetail,
          cleanRequireQuranLog,
          cleanIsActive,
          cleanSortOrder,
          vocabJson,
          now,
        ],
      });

      for (const cid of classIds) {
        stmts.push({
          sql: 'INSERT OR IGNORE INTO task_class_assignments (id, task_id, class_id, created_at) VALUES (?, ?, ?, ?)',
          params: [newId('tca'), id, cid, now],
        });
      }

      for (const h of validHadiths) {
        stmts.push({
          sql: 'INSERT INTO task_hadith_details (id, task_id, hadith_number, hadith_title, is_selected, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          params: [
            newId('thd'),
            id,
            Number(h.hadithNumber || 1),
            h.hadithTitle.trim(),
            h.isSelected ? 1 : 0,
            now,
          ],
        });
      }
    }

    await db.batch(stmts);
    await recalculateAllForPeriod(db, periodId);

    const created = (await db.get<Record<string, unknown>>(
      'SELECT * FROM holiday_tasks WHERE id = ?',
      createdIds[0],
    ))!;
    return jsonResponse(
      {
        task: await mapTask(db, created),
        createdCount: createdIds.length,
      },
      201,
    );
  }

  const taskClassesMatch = pathname.match(/^\/api\/admin\/tasks\/([^/]+)\/classes$/);
  if (method === 'PUT' && taskClassesMatch) {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const id = decodeURIComponent(taskClassesMatch[1]);
    const { classIds } = await readJsonBody<{ classIds?: string[] }>(req);
    const existing = await db.get<{ period_id: string }>(
      'SELECT period_id FROM holiday_tasks WHERE id = ?',
      id,
    );
    if (!existing) {
      return jsonResponse({ error: 'Tugas tidak ditemukan.' }, 404);
    }
    const now = new Date().toISOString();
    await db.run('DELETE FROM task_class_assignments WHERE task_id = ?', id);
    for (const cid of classIds || []) {
      await db.run(
        'INSERT OR IGNORE INTO task_class_assignments (id, task_id, class_id, created_at) VALUES (?, ?, ?, ?)',
        newId('tca'),
        id,
        cid,
        now,
      );
    }
    await recalculateAllForPeriod(db, existing.period_id);
    const updated = (await db.get<Record<string, unknown>>(
      'SELECT * FROM holiday_tasks WHERE id = ?',
      id,
    ))!;
    return jsonResponse({ task: await mapTask(db, updated) });
  }

  const taskDupMatch = pathname.match(/^\/api\/admin\/tasks\/([^/]+)\/duplicate$/);
  if (method === 'POST' && taskDupMatch) {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const sourceId = decodeURIComponent(taskDupMatch[1]);
    const src = await db.get<Record<string, unknown>>(
      'SELECT * FROM holiday_tasks WHERE id = ?',
      sourceId,
    );
    if (!src) {
      return jsonResponse({ error: 'Tugas asal tidak ditemukan.' }, 404);
    }
    const mapped = await mapTask(db, src);
    const newTaskId = newId('tsk');
    const now = new Date().toISOString();

    await db.run(
      `INSERT INTO holiday_tasks (
        id, period_id, title, instructions, day_number, task_date,
        min_target, target_unit, submission_method, deadline,
        requires_verification, require_murojaah_detail, require_quran_log,
        is_active, sort_order, vocabulary_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      newTaskId,
      mapped.periodId,
      `${mapped.title} (Salinan)`,
      mapped.instructions,
      mapped.dayNumber,
      mapped.taskDate,
      mapped.minTarget,
      mapped.targetUnit,
      mapped.submissionMethod,
      mapped.deadline,
      mapped.requiresVerification ? 1 : 0,
      mapped.requireMurojaahDetail ? 1 : 0,
      mapped.requireQuranLog ? 1 : 0,
      mapped.isActive ? 1 : 0,
      mapped.sortOrder + 1,
      JSON.stringify(mapped.vocabularyList || []),
      now,
    );

    for (const cid of mapped.assignedClassIds) {
      await db.run(
        'INSERT OR IGNORE INTO task_class_assignments (id, task_id, class_id, created_at) VALUES (?, ?, ?, ?)',
        newId('tca'),
        newTaskId,
        cid,
        now,
      );
    }
    for (const h of mapped.hadithDetails) {
      await db.run(
        'INSERT INTO task_hadith_details (id, task_id, hadith_number, hadith_title, is_selected, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        newId('thd'),
        newTaskId,
        h.hadithNumber,
        h.hadithTitle,
        h.isSelected ? 1 : 0,
        now,
      );
    }

    await recalculateAllForPeriod(db, mapped.periodId);
    const created = (await db.get<Record<string, unknown>>(
      'SELECT * FROM holiday_tasks WHERE id = ?',
      newTaskId,
    ))!;
    return jsonResponse({ task: await mapTask(db, created) }, 201);
  }

  const taskToggleMatch = pathname.match(/^\/api\/admin\/tasks\/([^/]+)\/toggle$/);
  if (method === 'PATCH' && taskToggleMatch) {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const id = decodeURIComponent(taskToggleMatch[1]);
    const row = await db.get<{ period_id: string; is_active: number }>(
      'SELECT period_id, is_active FROM holiday_tasks WHERE id = ?',
      id,
    );
    if (!row) {
      return jsonResponse({ error: 'Tugas tidak ditemukan.' }, 404);
    }
    const nextActive = row.is_active ? 0 : 1;
    await db.run('UPDATE holiday_tasks SET is_active = ? WHERE id = ?', nextActive, id);
    await recalculateAllForPeriod(db, row.period_id);
    const updated = (await db.get<Record<string, unknown>>(
      'SELECT * FROM holiday_tasks WHERE id = ?',
      id,
    ))!;
    return jsonResponse({ task: await mapTask(db, updated) });
  }

  const taskIdMatch = pathname.match(/^\/api\/admin\/tasks\/([^/]+)$/);
  if (method === 'PUT' && taskIdMatch) {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const id = decodeURIComponent(taskIdMatch[1]);
    const existing = await db.get<{ period_id: string; title: string; task_date: string }>(
      'SELECT period_id, title, task_date FROM holiday_tasks WHERE id = ?',
      id,
    );
    if (!existing) {
      return jsonResponse({ error: 'Tugas tidak ditemukan.' }, 404);
    }

    const {
      title,
      instructions,
      dayNumber,
      taskDate,
      scheduleDates,
      syncExistingSameTitle,
      minTarget,
      targetUnit,
      submissionMethod,
      deadline,
      deadlineOffsetDays,
      deadlineTime,
      requiresVerification,
      requireMurojaahDetail,
      requireQuranLog,
      isActive,
      sortOrder,
      assignedClassIds,
      hadithDetails,
      vocabularyList,
    } = await readJsonBody<{
      title?: string;
      instructions?: string;
      dayNumber?: number;
      taskDate?: string;
      scheduleDates?: Array<{ dayNumber?: number; taskDate?: string }>;
      syncExistingSameTitle?: boolean;
      minTarget?: number;
      targetUnit?: string;
      submissionMethod?: string;
      deadline?: string;
      deadlineOffsetDays?: number;
      deadlineTime?: string;
      requiresVerification?: boolean;
      requireMurojaahDetail?: boolean;
      requireQuranLog?: boolean;
      isActive?: boolean;
      sortOrder?: number;
      assignedClassIds?: string[];
      hadithDetails?: Array<{ hadithNumber: number; hadithTitle: string; isSelected: boolean }>;
      vocabularyList?: string[];
    }>(req);

    const subMethod = ['checklist', 'photo', 'voice_note', 'video_url', 'text'].includes(
      String(submissionMethod),
    )
      ? String(submissionMethod)
      : 'checklist';
    const safeDate = taskDate || existing.task_date || new Date().toISOString().slice(0, 10);
    const scheduleEntries = normalizeTaskSchedule(scheduleDates, dayNumber, safeDate);
    if (scheduleEntries.length === 0) {
      return jsonResponse({ error: 'Minimal satu jadwal hari/tanggal pelaksanaan harus dipilih.' }, 400);
    }

    const cleanTitle = (title || '').trim();
    const cleanInstructions = (instructions || '').trim();
    const cleanMinTarget = Math.max(1, Number(minTarget || 1));
    const cleanTargetUnit = (targetUnit || 'Kali').trim();
    const cleanRequiresVerification = requiresVerification ? 1 : 0;
    const cleanRequireMurojaahDetail = requireMurojaahDetail ? 1 : 0;
    const cleanRequireQuranLog = requireQuranLog ? 1 : 0;
    const cleanIsActive = isActive === false ? 0 : 1;
    const cleanSortOrder = Number(sortOrder ?? 1);
    const vocabJson = JSON.stringify(Array.isArray(vocabularyList) ? vocabularyList : []);
    const now = new Date().toISOString();

    const classIdsProvided = Array.isArray(assignedClassIds);
    const classIds = classIdsProvided
      ? Array.from(new Set(assignedClassIds.filter((c) => typeof c === 'string' && c.trim())))
      : [];
    const hadithProvided = Array.isArray(hadithDetails);
    const validHadiths = hadithProvided
      ? hadithDetails.filter((h) => h.hadithTitle?.trim())
      : [];

    // Primary entry: prefer the original task's date if included in scheduleEntries, else first selected date
    const primaryEntry =
      scheduleEntries.find((entry) => entry.taskDate === existing.task_date) ?? scheduleEntries[0];

    const stmts: BatchStatement[] = [];
    const appendTaskUpdate = (
      targetTaskId: string,
      entry: { dayNumber: number; taskDate: string },
    ) => {
      stmts.push({
        sql: `UPDATE holiday_tasks
              SET title = ?, instructions = ?, day_number = ?, task_date = ?, min_target = ?,
                  target_unit = ?, submission_method = ?, deadline = ?, requires_verification = ?,
                  require_murojaah_detail = ?, require_quran_log = ?,
                  is_active = ?, sort_order = ?, vocabulary_json = ?
              WHERE id = ?`,
        params: [
          cleanTitle,
          cleanInstructions,
          entry.dayNumber,
          entry.taskDate,
          cleanMinTarget,
          cleanTargetUnit,
          subMethod,
          resolveTaskDeadline(
            entry.taskDate,
            deadline,
            safeDate,
            scheduleEntries.length,
            deadlineOffsetDays,
            deadlineTime,
          ),
          cleanRequiresVerification,
          cleanRequireMurojaahDetail,
          cleanRequireQuranLog,
          cleanIsActive,
          cleanSortOrder,
          vocabJson,
          targetTaskId,
        ],
      });

      if (classIdsProvided) {
        stmts.push({
          sql: 'DELETE FROM task_class_assignments WHERE task_id = ?',
          params: [targetTaskId],
        });
        for (const cid of classIds) {
          stmts.push({
            sql: 'INSERT OR IGNORE INTO task_class_assignments (id, task_id, class_id, created_at) VALUES (?, ?, ?, ?)',
            params: [newId('tca'), targetTaskId, cid, now],
          });
        }
      }

      if (hadithProvided) {
        stmts.push({
          sql: 'DELETE FROM task_hadith_details WHERE task_id = ?',
          params: [targetTaskId],
        });
        for (const h of validHadiths) {
          stmts.push({
            sql: 'INSERT INTO task_hadith_details (id, task_id, hadith_number, hadith_title, is_selected, created_at) VALUES (?, ?, ?, ?, ?, ?)',
            params: [
              newId('thd'),
              targetTaskId,
              Number(h.hadithNumber || 1),
              h.hadithTitle.trim(),
              h.isSelected ? 1 : 0,
              now,
            ],
          });
        }
      }
    };

    appendTaskUpdate(id, primaryEntry);
    let updatedCount = 1;
    let createdCount = 0;

    if (scheduleEntries.length > 1) {
      const periodTasks = await db.all<{ id: string; title: string; task_date: string }>(
        'SELECT id, title, task_date FROM holiday_tasks WHERE period_id = ?',
        existing.period_id,
      );
      const originalTitleLower = existing.title.trim().toLowerCase();
      const newTitleLower = cleanTitle.toLowerCase();
      const shouldSyncExisting = syncExistingSameTitle !== false;

      for (const entry of scheduleEntries) {
        if (entry.taskDate === primaryEntry.taskDate) continue;

        const matchingOther = periodTasks.find(
          (pt) =>
            pt.id !== id &&
            pt.task_date === entry.taskDate &&
            (pt.title.trim().toLowerCase() === originalTitleLower ||
              pt.title.trim().toLowerCase() === newTitleLower),
        );

        if (matchingOther) {
          if (shouldSyncExisting) {
            appendTaskUpdate(matchingOther.id, entry);
            updatedCount += 1;
          }
          continue;
        }

        const newTaskId = newId('tsk');
        createdCount += 1;
        stmts.push({
          sql: `INSERT INTO holiday_tasks (
            id, period_id, title, instructions, day_number, task_date,
            min_target, target_unit, submission_method, deadline,
            requires_verification, require_murojaah_detail, require_quran_log,
            is_active, sort_order, vocabulary_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          params: [
            newTaskId,
            existing.period_id,
            cleanTitle,
            cleanInstructions,
            entry.dayNumber,
            entry.taskDate,
            cleanMinTarget,
            cleanTargetUnit,
            subMethod,
            resolveTaskDeadline(
              entry.taskDate,
              deadline,
              safeDate,
              scheduleEntries.length,
              deadlineOffsetDays,
              deadlineTime,
            ),
            cleanRequiresVerification,
            cleanRequireMurojaahDetail,
            cleanRequireQuranLog,
            cleanIsActive,
            cleanSortOrder,
            vocabJson,
            now,
          ],
        });

        for (const cid of classIds) {
          stmts.push({
            sql: 'INSERT OR IGNORE INTO task_class_assignments (id, task_id, class_id, created_at) VALUES (?, ?, ?, ?)',
            params: [newId('tca'), newTaskId, cid, now],
          });
        }

        for (const h of validHadiths) {
          stmts.push({
            sql: 'INSERT INTO task_hadith_details (id, task_id, hadith_number, hadith_title, is_selected, created_at) VALUES (?, ?, ?, ?, ?, ?)',
            params: [
              newId('thd'),
              newTaskId,
              Number(h.hadithNumber || 1),
              h.hadithTitle.trim(),
              h.isSelected ? 1 : 0,
              now,
            ],
          });
        }
      }
    }

    await db.batch(stmts);
    await recalculateAllForPeriod(db, existing.period_id);
    const updated = (await db.get<Record<string, unknown>>(
      'SELECT * FROM holiday_tasks WHERE id = ?',
      id,
    ))!;
    return jsonResponse({
      task: await mapTask(db, updated),
      updatedCount,
      createdCount,
    });
  }

  if (method === 'DELETE' && taskIdMatch) {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const id = decodeURIComponent(taskIdMatch[1]);
    const row = await db.get<{ period_id: string }>(
      'SELECT period_id FROM holiday_tasks WHERE id = ?',
      id,
    );
    if (!row) {
      return jsonResponse({ error: 'Tugas tidak ditemukan.' }, 404);
    }
    await db.run('DELETE FROM holiday_tasks WHERE id = ?', id);
    await recalculateAllForPeriod(db, row.period_id);
    return jsonResponse({ ok: true });
  }

  if (method === 'POST' && pathname === '/api/admin/tasks/bulk-delete') {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const { taskIds } = await readJsonBody<{ taskIds?: string[] }>(req);
    const uniqueIds = Array.from(
      new Set(
        (Array.isArray(taskIds) ? taskIds : [])
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
          .map((id) => id.trim()),
      ),
    );
    if (uniqueIds.length === 0) {
      return jsonResponse({ error: 'Pilih minimal satu tugas terlebih dahulu.' }, 400);
    }

    const placeholders = uniqueIds.map(() => '?').join(',');
    const existingRows = await db.all<{ id: string; period_id: string }>(
      `SELECT id, period_id FROM holiday_tasks WHERE id IN (${placeholders})`,
      ...uniqueIds,
    );
    if (existingRows.length === 0) {
      return jsonResponse({ error: 'Tugas yang dipilih tidak ditemukan.' }, 404);
    }

    await db.batch(
      existingRows.map((r) => ({
        sql: 'DELETE FROM holiday_tasks WHERE id = ?',
        params: [r.id],
      })),
    );

    const affectedPeriods = Array.from(new Set(existingRows.map((r) => r.period_id)));
    for (const pid of affectedPeriods) {
      await recalculateAllForPeriod(db, pid);
    }

    return jsonResponse({ ok: true, deletedCount: existingRows.length });
  }

  if (method === 'POST' && pathname === '/api/admin/tasks/bulk-update') {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const { taskIds, updates } = await readJsonBody<{
      taskIds?: string[];
      updates?: {
        minTarget?: number;
        targetUnit?: string;
        submissionMethod?: string;
        deadlineOffsetDays?: number;
        deadlineTime?: string;
        assignedClassIds?: string[];
        isActive?: boolean;
        requiresVerification?: boolean;
        requireMurojaahDetail?: boolean;
        requireQuranLog?: boolean;
      };
    }>(req);

    const uniqueIds = Array.from(
      new Set(
        (Array.isArray(taskIds) ? taskIds : [])
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
          .map((id) => id.trim()),
      ),
    );
    if (uniqueIds.length === 0) {
      return jsonResponse({ error: 'Pilih minimal satu tugas terlebih dahulu.' }, 400);
    }
    if (!updates || typeof updates !== 'object') {
      return jsonResponse({ error: 'Tidak ada perubahan yang dikirim.' }, 400);
    }

    const placeholders = uniqueIds.map(() => '?').join(',');
    const existingRows = await db.all<{
      id: string;
      period_id: string;
      task_date: string;
      deadline: string;
    }>(
      `SELECT id, period_id, task_date, deadline FROM holiday_tasks WHERE id IN (${placeholders})`,
      ...uniqueIds,
    );
    if (existingRows.length === 0) {
      return jsonResponse({ error: 'Tugas yang dipilih tidak ditemukan.' }, 404);
    }

    const hasMinTarget =
      typeof updates.minTarget === 'number' && Number.isFinite(updates.minTarget);
    const cleanMinTarget = hasMinTarget ? Math.max(1, Number(updates.minTarget)) : 1;
    const hasTargetUnit =
      typeof updates.targetUnit === 'string' && updates.targetUnit.trim().length > 0;
    const cleanTargetUnit = hasTargetUnit ? updates.targetUnit!.trim() : '';
    const hasMethod =
      typeof updates.submissionMethod === 'string' &&
      ['checklist', 'photo', 'voice_note', 'video_url', 'text'].includes(
        updates.submissionMethod,
      );
    const hasDeadlineChange =
      (typeof updates.deadlineOffsetDays === 'number' &&
        Number.isFinite(updates.deadlineOffsetDays)) ||
      (typeof updates.deadlineTime === 'string' && updates.deadlineTime.trim().length > 0);
    const hasIsActive = typeof updates.isActive === 'boolean';
    const hasRequiresVerification = typeof updates.requiresVerification === 'boolean';
    const hasRequireMurojaahDetail = typeof updates.requireMurojaahDetail === 'boolean';
    const hasRequireQuranLog = typeof updates.requireQuranLog === 'boolean';
    const hasClasses = Array.isArray(updates.assignedClassIds);

    if (
      !hasMinTarget &&
      !hasTargetUnit &&
      !hasMethod &&
      !hasDeadlineChange &&
      !hasIsActive &&
      !hasRequiresVerification &&
      !hasRequireMurojaahDetail &&
      !hasRequireQuranLog &&
      !hasClasses
    ) {
      return jsonResponse({ error: 'Pilih minimal satu bagian yang ingin diubah.' }, 400);
    }

    const classIds = hasClasses
      ? Array.from(
          new Set(
            updates.assignedClassIds!.filter(
              (cid): cid is string => typeof cid === 'string' && cid.trim().length > 0,
            ),
          ),
        )
      : [];

    const now = new Date().toISOString();
    const stmts: BatchStatement[] = [];

    for (const row of existingRows) {
      const setClauses: string[] = [];
      const params: unknown[] = [];

      if (hasMinTarget) {
        setClauses.push('min_target = ?');
        params.push(cleanMinTarget);
      }
      if (hasTargetUnit) {
        setClauses.push('target_unit = ?');
        params.push(cleanTargetUnit);
      }
      if (hasMethod) {
        setClauses.push('submission_method = ?');
        params.push(updates.submissionMethod);
      }
      if (hasDeadlineChange) {
        const taskMs = Date.parse(`${row.task_date}T00:00:00Z`);
        const dlMs = Date.parse(`${String(row.deadline).slice(0, 10)}T00:00:00Z`);
        const currentOffset =
          !Number.isNaN(taskMs) && !Number.isNaN(dlMs)
            ? Math.max(0, Math.round((dlMs - taskMs) / 86400000))
            : 0;
        const nextOffset =
          typeof updates.deadlineOffsetDays === 'number' &&
          Number.isFinite(updates.deadlineOffsetDays)
            ? Math.max(0, Math.min(90, Math.floor(updates.deadlineOffsetDays)))
            : currentOffset;
        const existingTime = String(row.deadline).includes('T')
          ? String(row.deadline).split('T')[1]?.slice(0, 5) || '21:00'
          : '21:00';
        const nextTime =
          typeof updates.deadlineTime === 'string' && updates.deadlineTime.trim()
            ? updates.deadlineTime.trim()
            : existingTime;
        setClauses.push('deadline = ?');
        params.push(
          resolveTaskDeadline(row.task_date, undefined, row.task_date, 1, nextOffset, nextTime),
        );
      }
      if (hasIsActive) {
        setClauses.push('is_active = ?');
        params.push(updates.isActive ? 1 : 0);
      }
      if (hasRequiresVerification) {
        setClauses.push('requires_verification = ?');
        params.push(updates.requiresVerification ? 1 : 0);
      }
      if (hasRequireMurojaahDetail) {
        setClauses.push('require_murojaah_detail = ?');
        params.push(updates.requireMurojaahDetail ? 1 : 0);
      }
      if (hasRequireQuranLog) {
        setClauses.push('require_quran_log = ?');
        params.push(updates.requireQuranLog ? 1 : 0);
      }

      if (setClauses.length > 0) {
        stmts.push({
          sql: `UPDATE holiday_tasks SET ${setClauses.join(', ')} WHERE id = ?`,
          params: [...params, row.id],
        });
      }

      if (hasClasses) {
        stmts.push({
          sql: 'DELETE FROM task_class_assignments WHERE task_id = ?',
          params: [row.id],
        });
        for (const cid of classIds) {
          stmts.push({
            sql: 'INSERT OR IGNORE INTO task_class_assignments (id, task_id, class_id, created_at) VALUES (?, ?, ?, ?)',
            params: [newId('tca'), row.id, cid, now],
          });
        }
      }
    }

    if (stmts.length > 0) {
      await db.batch(stmts);
    }

    const affectedPeriods = Array.from(new Set(existingRows.map((r) => r.period_id)));
    for (const pid of affectedPeriods) {
      await recalculateAllForPeriod(db, pid);
    }

    return jsonResponse({ ok: true, updatedCount: existingRows.length });
  }

  // ---------------------------------------------------------------------------
  // ADMIN MONITORING, VERIFICATION & EXPORT
  // ---------------------------------------------------------------------------
  if (method === 'GET' && pathname === '/api/admin/monitoring') {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const active = await getActivePeriod(db);
    const periodId = url.searchParams.get('periodId') || active?.id || '';
    const classId = url.searchParams.get('classId') || '';
    const dateFilter = url.searchParams.get('date') || '';
    const search = (url.searchParams.get('search') || '').trim().toLowerCase();

    if (!periodId) {
      return jsonResponse({ rows: [] });
    }
    return jsonResponse({
      rows: await buildMonitoringRows(db, periodId, classId, dateFilter, search),
    });
  }

  const monStudentMatch = pathname.match(/^\/api\/admin\/monitoring\/student\/([^/]+)$/);
  if (method === 'GET' && monStudentMatch) {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const studentId = decodeURIComponent(monStudentMatch[1]);
    const active = await getActivePeriod(db);
    const periodId = url.searchParams.get('periodId') || active?.id || '';

    const studentRow = await db.get<Record<string, unknown>>(
      `SELECT s.*, c.name AS class_name
       FROM students s
       JOIN classes c ON c.id = s.class_id
       WHERE s.id = ?`,
      studentId,
    );

    if (!studentRow) {
      return jsonResponse({ error: 'Santri tidak ditemukan.' }, 404);
    }

    if (periodId) {
      await recalculateStudentProgress(db, studentId, periodId);
    }

    const tasks = periodId
      ? await db.all<Record<string, unknown>>(
          `SELECT ht.*
           FROM holiday_tasks ht
           JOIN task_class_assignments tca ON tca.task_id = ht.id
           WHERE ht.period_id = ? AND ht.is_active = 1 AND tca.class_id = ?
           ORDER BY ht.day_number ASC, ht.sort_order ASC`,
          periodId,
          String(studentRow.class_id),
        )
      : [];

    const subs = periodId
      ? await db.all<Record<string, unknown>>(
          'SELECT * FROM task_submissions WHERE student_id = ? AND period_id = ?',
          studentId,
          periodId,
        )
      : [];
    const subMap = new Map(subs.map((s) => [String(s.task_id), mapSubmission(s)]));

    const historyRows = await db.all<Record<string, unknown>>(
      `SELECT sh.*, ht.title AS task_title
       FROM submission_history sh
       JOIN holiday_tasks ht ON ht.id = sh.task_id
       WHERE sh.student_id = ?
       ORDER BY sh.created_at DESC
       LIMIT 100`,
      studentId,
    );

    const pp = periodId
      ? await db.get<Record<string, unknown>>(
          'SELECT * FROM period_progress WHERE student_id = ? AND period_id = ?',
          studentId,
          periodId,
        )
      : undefined;

    const items = [];
    for (const t of tasks) {
      items.push({
        task: await mapTask(db, t),
        submission: subMap.get(String(t.id)) ?? null,
      });
    }

    return jsonResponse({
      student: {
        id: String(studentRow.id),
        fullName: String(studentRow.full_name),
        classId: String(studentRow.class_id),
        className: String(studentRow.class_name),
      },
      summary: {
        completionPercent: pp ? Number(pp.completion_percent) : 0,
        totalBonus: pp ? Number(pp.total_bonus) : 0,
        achievementScore: pp ? Number(pp.achievement_score) : 0,
        completedTasks: pp ? Number(pp.completed_tasks) : 0,
        totalAssignedTasks: pp ? Number(pp.total_assigned_tasks) : 0,
      },
      items,
      history: historyRows.map((h) => ({
        id: String(h.id),
        submissionId: String(h.submission_id),
        studentId: String(h.student_id),
        taskId: String(h.task_id),
        taskTitle: String(h.task_title || ''),
        action: String(h.action),
        previousRealization: h.previous_realization !== null ? Number(h.previous_realization) : null,
        newRealization: h.new_realization !== null ? Number(h.new_realization) : null,
        note: String(h.note || ''),
        createdAt: String(h.created_at),
      })),
    });
  }

  const verifyMatch = pathname.match(/^\/api\/admin\/submissions\/([^/]+)\/verify$/);
  if (method === 'PATCH' && verifyMatch) {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const id = decodeURIComponent(verifyMatch[1]);
    const { status, adminNote } = await readJsonBody<{
      status?: 'approved' | 'rejected';
      adminNote?: string;
    }>(req);
    if (status !== 'approved' && status !== 'rejected') {
      return jsonResponse({ error: 'Status verifikasi harus approved atau rejected.' }, 400);
    }

    const sub = await db.get<Record<string, unknown>>(
      'SELECT * FROM task_submissions WHERE id = ?',
      id,
    );
    if (!sub) {
      return jsonResponse({ error: 'Pengumpulan tidak ditemukan.' }, 404);
    }

    const now = new Date().toISOString();
    await db.run(
      'UPDATE task_submissions SET verification_status = ?, admin_note = ?, updated_at = ? WHERE id = ?',
      status,
      (adminNote || '').trim(),
      now,
      id,
    );

    await db.run(
      `INSERT INTO submission_history (id, submission_id, student_id, task_id, action, previous_realization, new_realization, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      newId('hist'),
      id,
      String(sub.student_id),
      String(sub.task_id),
      status === 'approved' ? 'verified' : 'rejected',
      Number(sub.realization_value),
      Number(sub.realization_value),
      adminNote?.trim() || (status === 'approved' ? 'Disetujui oleh admin' : 'Perlu perbaikan'),
      now,
    );

    await recalculateStudentProgress(db, String(sub.student_id), String(sub.period_id));
    const updated = (await db.get<Record<string, unknown>>(
      'SELECT * FROM task_submissions WHERE id = ?',
      id,
    ))!;
    return jsonResponse({ submission: mapSubmission(updated) });
  }

  if (method === 'GET' && pathname === '/api/admin/monitoring/export') {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const format = url.searchParams.get('format') || 'csv';
    const active = await getActivePeriod(db);
    const periodId = url.searchParams.get('periodId') || active?.id || '';
    const classId = url.searchParams.get('classId') || '';
    const dateFilter = url.searchParams.get('date') || '';
    const search = (url.searchParams.get('search') || '').trim().toLowerCase();

    const rows = periodId
      ? await buildMonitoringRows(db, periodId, classId, dateFilter, search)
      : [];

    if (format === 'xlsx') {
      const xlsxBytes = buildXlsxBuffer(
        'Monitoring Jurnal',
        [
          'No',
          'Nama Santri',
          'Kelas',
          'Tugas Selesai',
          'Progres Hari Ini (%)',
          'Progres Periode (%)',
          'Total Bonus',
          'Skor Prestasi',
          'Status',
        ],
        rows.map((r, idx) => [
          idx + 1,
          r.fullName,
          r.className,
          `${r.completedTasks}/${r.totalAssignedTasks}`,
          r.todayProgress,
          r.periodProgress,
          r.totalBonus,
          r.achievementScore,
          r.statusLabel,
        ]),
      );

      const copy = new Uint8Array(xlsxBytes.byteLength);
      copy.set(xlsxBytes);

      return new Response(copy, {
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': 'attachment; filename="laporan_monitoring_mahad_annama.xlsx"',
        },
      });
    }

    const csvRows = [
      [
        'No',
        'Nama Santri',
        'Kelas',
        'Tugas Selesai',
        'Progres Hari Ini (%)',
        'Progres Periode (%)',
        'Bonus',
        'Skor Prestasi',
        'Status',
      ],
      ...rows.map((r, i) => [
        i + 1,
        r.fullName,
        r.className,
        `${r.completedTasks}/${r.totalAssignedTasks}`,
        r.todayProgress,
        r.periodProgress,
        r.totalBonus,
        r.achievementScore,
        r.statusLabel,
      ]),
    ];

    const csv = '\uFEFF' + csvRows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
    return csvResponse(csv, 'laporan_monitoring_mahad_annama.csv');
  }

  // ---------------------------------------------------------------------------
  // ADMIN SETTINGS & ADMIN PROFILES
  // ---------------------------------------------------------------------------
  if (method === 'GET' && pathname === '/api/admin/settings') {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const admins = await db.all<Record<string, unknown>>(
      'SELECT * FROM admin_profiles ORDER BY created_at ASC',
    );
    return jsonResponse({
      settings: await getSettingsRow(db),
      admins: admins.map((a) => ({
        id: String(a.id),
        email: String(a.email),
        displayName: String(a.display_name),
        role: String(a.role),
        isActive: Boolean(a.is_active),
        createdAt: String(a.created_at),
      })),
    });
  }

  if (method === 'PUT' && pathname === '/api/admin/settings') {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const {
      appName,
      institutionName,
      logoUrl,
      allowManualName,
      defaultBonusPoints,
      deadlinePolicy,
      maxPhotoSizeKb,
      photoCompressionQuality,
      leaderboardEnabled,
      leaderboardNameFormat,
      activePeriodId,
      allowedMethods,
    } = await readJsonBody<Partial<Awaited<ReturnType<typeof getSettingsRow>>>>(req);

    const current = await getSettingsRow(db);
    const now = new Date().toISOString();

    const nextBonus =
      defaultBonusPoints !== undefined
        ? Math.max(0, Math.min(100, Number(defaultBonusPoints)))
        : current.defaultBonusPoints;
    const nextPolicy = ['lock_after_deadline', 'allow_edit_before_verify', 'flexible'].includes(
      String(deadlinePolicy),
    )
      ? String(deadlinePolicy)
      : current.deadlinePolicy;
    const nextPhotoKb =
      maxPhotoSizeKb !== undefined
        ? Math.max(50, Math.min(10240, Number(maxPhotoSizeKb)))
        : current.maxPhotoSizeKb;
    const nextQuality =
      photoCompressionQuality !== undefined
        ? Math.max(0.1, Math.min(1, Number(photoCompressionQuality)))
        : current.photoCompressionQuality;

    await db.run(
      `UPDATE app_settings
       SET app_name = ?, institution_name = ?, logo_url = ?, allow_manual_name = ?,
           default_bonus_points = ?, deadline_policy = ?, max_photo_size_kb = ?,
           photo_compression_quality = ?, leaderboard_enabled = ?, leaderboard_name_format = ?,
           active_period_id = ?, allowed_methods_json = ?, updated_at = ?
       WHERE id = ?`,
      (appName ?? current.appName).trim() || current.appName,
      (institutionName ?? current.institutionName).trim() || current.institutionName,
      logoUrl !== undefined ? logoUrl.trim() : current.logoUrl,
      allowManualName !== undefined
        ? allowManualName
          ? 1
          : 0
        : current.allowManualName
          ? 1
          : 0,
      nextBonus,
      nextPolicy,
      nextPhotoKb,
      nextQuality,
      leaderboardEnabled !== undefined
        ? leaderboardEnabled
          ? 1
          : 0
        : current.leaderboardEnabled
          ? 1
          : 0,
      leaderboardNameFormat === 'abbreviated' ? 'abbreviated' : 'full',
      activePeriodId !== undefined ? activePeriodId : current.activePeriodId,
      JSON.stringify(
        Array.isArray(allowedMethods) && allowedMethods.length > 0
          ? allowedMethods
          : current.allowedMethods,
      ),
      now,
      'global',
    );

    await recalculateAllPeriods(db);
    return jsonResponse({ settings: await getSettingsRow(db) });
  }

  if (method === 'POST' && pathname === '/api/admin/admins') {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const { email, displayName, role } = await readJsonBody<{
      email?: string;
      displayName?: string;
      role?: 'super_admin' | 'admin';
    }>(req);
    if (!email?.trim() || !displayName?.trim()) {
      return jsonResponse({ error: 'Email dan nama admin wajib diisi.' }, 400);
    }
    const cleanEmail = email.trim().toLowerCase();
    const exists = await db.get(
      'SELECT id FROM admin_profiles WHERE LOWER(email) = ?',
      cleanEmail,
    );
    if (exists) {
      return jsonResponse({ error: 'Email admin sudah terdaftar.' }, 409);
    }
    const id = newId('adm');
    const now = new Date().toISOString();
    await db.run(
      'INSERT INTO admin_profiles (id, email, display_name, role, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)',
      id,
      cleanEmail,
      displayName.trim(),
      role === 'super_admin' ? 'super_admin' : 'admin',
      now,
    );
    return jsonResponse(
      {
        admin: {
          id,
          email: cleanEmail,
          displayName: displayName.trim(),
          role: role === 'super_admin' ? 'super_admin' : 'admin',
          isActive: true,
          createdAt: now,
        },
      },
      201,
    );
  }

  const adminToggleMatch = pathname.match(/^\/api\/admin\/admins\/([^/]+)$/);
  if (method === 'PATCH' && adminToggleMatch) {
    const authRes = await requireAdmin();
    if (authRes instanceof Response) return authRes;
    const id = decodeURIComponent(adminToggleMatch[1]);
    const { isActive } = await readJsonBody<{ isActive?: boolean }>(req);
    await db.run('UPDATE admin_profiles SET is_active = ? WHERE id = ?', isActive ? 1 : 0, id);
    return jsonResponse({ ok: true });
  }

  return jsonResponse({ error: 'Endpoint API tidak ditemukan.' }, 404);
}
