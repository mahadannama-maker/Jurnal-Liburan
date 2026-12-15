import type { BatchStatement, DbAdapter } from './dbAdapter.ts';
import { newId } from './webCryptoAuth.ts';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export async function getDefaultBonusPoints(db: DbAdapter): Promise<number> {
  const row = await db.get<{ default_bonus_points: number }>(
    'SELECT default_bonus_points FROM app_settings WHERE id = ?',
    'global',
  );
  return row ? Number(row.default_bonus_points) : 10;
}

function buildStudentProgressStatements(
  studentId: string,
  classId: string,
  periodId: string,
  bonusDefault: number,
  now: string,
  classTasks: Array<{
    id: string;
    day_number: number;
    task_date: string;
    min_target: number;
    requires_verification: number;
  }>,
  studentSubs: Array<{
    id: string;
    task_id: string;
    realization_value: number;
    verification_status: string;
  }>,
): BatchStatement[] {
  const stmts: BatchStatement[] = [
    {
      sql: 'DELETE FROM daily_progress WHERE period_id = ? AND student_id = ?',
      params: [periodId, studentId],
    },
  ];

  const byDate = new Map<string, typeof classTasks>();
  for (const task of classTasks) {
    const arr = byDate.get(task.task_date) ?? [];
    arr.push(task);
    byDate.set(task.task_date, arr);
  }

  const subByTask = new Map(studentSubs.map((s) => [s.task_id, s]));

  let periodTotalTasks = 0;
  let periodCompletedTasks = 0;
  let periodTotalBonus = 0;
  let periodAchievementScore = 0;

  for (const [taskDate, dayTasks] of byDate.entries()) {
    const dailyCount = dayTasks.length;
    const baseWeight = dailyCount > 0 ? 100 / dailyCount : 0;
    const dayNumber = dayTasks[0].day_number;

    let dailyCompleted = 0;
    let dailyBonus = 0;
    let dailyAchievement = 0;

    for (const task of dayTasks) {
      const sub = subByTask.get(task.id);
      if (sub) {
        const needsVerify = Boolean(task.requires_verification);
        const isApproved = needsVerify
          ? sub.verification_status === 'approved'
          : sub.verification_status === 'auto_approved' || sub.verification_status === 'approved';

        let baseScore = 0;
        let bonusScore = 0;

        if (isApproved && Number(sub.realization_value) >= Number(task.min_target)) {
          baseScore = round2(baseWeight);
          if (Number(sub.realization_value) > Number(task.min_target)) {
            bonusScore = round2(bonusDefault);
          }
          dailyCompleted += 1;
        }

        const totalScore = round2(baseScore + bonusScore);
        stmts.push({
          sql: 'UPDATE task_submissions SET target_value = ?, base_score = ?, bonus_score = ?, total_score = ?, updated_at = ? WHERE id = ?',
          params: [task.min_target, baseScore, bonusScore, totalScore, now, sub.id],
        });

        dailyBonus = round2(dailyBonus + bonusScore);
        dailyAchievement = round2(dailyAchievement + totalScore);
      }
    }

    const dailyCompletionPercent =
      dailyCount > 0 ? Math.min(100, round2((dailyCompleted / dailyCount) * 100)) : 0;

    stmts.push({
      sql: `INSERT INTO daily_progress (
        id, period_id, student_id, task_date, day_number,
        total_tasks, completed_tasks, completion_percent, bonus_points, achievement_score, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        newId('dp'),
        periodId,
        studentId,
        taskDate,
        dayNumber,
        dailyCount,
        dailyCompleted,
        dailyCompletionPercent,
        dailyBonus,
        dailyAchievement,
        now,
      ],
    });

    periodTotalTasks += dailyCount;
    periodCompletedTasks += dailyCompleted;
    periodTotalBonus = round2(periodTotalBonus + dailyBonus);
    periodAchievementScore = round2(periodAchievementScore + dailyAchievement);
  }

  const periodCompletionPercent =
    periodTotalTasks > 0 ? Math.min(100, round2((periodCompletedTasks / periodTotalTasks) * 100)) : 0;

  stmts.push({
    sql: `INSERT INTO period_progress (
      id, period_id, student_id, class_id, total_assigned_tasks,
      completed_tasks, completion_percent, total_bonus, achievement_score, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (period_id, student_id) DO UPDATE SET
      class_id = excluded.class_id,
      total_assigned_tasks = excluded.total_assigned_tasks,
      completed_tasks = excluded.completed_tasks,
      completion_percent = excluded.completion_percent,
      total_bonus = excluded.total_bonus,
      achievement_score = excluded.achievement_score,
      updated_at = excluded.updated_at`,
    params: [
      newId('pp'),
      periodId,
      studentId,
      classId,
      periodTotalTasks,
      periodCompletedTasks,
      periodCompletionPercent,
      periodTotalBonus,
      periodAchievementScore,
      now,
    ],
  });

  return stmts;
}

/**
 * Authoritative server-side scoring engine:
 * - Only active tasks explicitly assigned to the student's class are counted.
 * - Daily base value = 100 / number_of_tasks_assigned_to_that_class_on_that_date.
 * - Realization < target => base = 0, bonus = 0.
 * - Realization == target => base = dailyBaseWeight, bonus = 0.
 * - Realization > target => base = dailyBaseWeight, bonus = defaultBonusPoints (once per task).
 * - If task requires verification and verification_status != 'approved' => base = 0, bonus = 0.
 */
export async function recalculateStudentProgress(
  db: DbAdapter,
  studentId: string,
  periodId: string,
): Promise<void> {
  const student = await db.get<{ id: string; class_id: string }>(
    'SELECT id, class_id FROM students WHERE id = ?',
    studentId,
  );
  if (!student) return;

  const bonusDefault = await getDefaultBonusPoints(db);
  const now = new Date().toISOString();

  const tasks = await db.all<{
    id: string;
    day_number: number;
    task_date: string;
    min_target: number;
    requires_verification: number;
  }>(
    `SELECT ht.id, ht.day_number, ht.task_date, ht.min_target, ht.requires_verification
     FROM holiday_tasks ht
     INNER JOIN task_class_assignments tca ON tca.task_id = ht.id
     WHERE ht.period_id = ?
       AND ht.is_active = 1
       AND tca.class_id = ?
     ORDER BY ht.day_number ASC, ht.sort_order ASC`,
    periodId,
    student.class_id,
  );

  const allSubs = await db.all<{
    id: string;
    task_id: string;
    realization_value: number;
    verification_status: string;
  }>(
    'SELECT id, task_id, realization_value, verification_status FROM task_submissions WHERE period_id = ? AND student_id = ?',
    periodId,
    studentId,
  );

  const stmts = buildStudentProgressStatements(
    studentId,
    student.class_id,
    periodId,
    bonusDefault,
    now,
    tasks,
    allSubs,
  );
  await db.batch(stmts);
}

export async function recalculateAllForPeriod(db: DbAdapter, periodId: string): Promise<void> {
  const bonusDefault = await getDefaultBonusPoints(db);
  const now = new Date().toISOString();

  const students = await db.all<{ id: string; class_id: string }>(
    'SELECT id, class_id FROM students WHERE is_active = 1',
  );
  if (students.length === 0) return;

  const taskRows = await db.all<{
    id: string;
    class_id: string;
    day_number: number;
    task_date: string;
    min_target: number;
    requires_verification: number;
  }>(
    `SELECT ht.id, tca.class_id, ht.day_number, ht.task_date, ht.min_target, ht.requires_verification
     FROM holiday_tasks ht
     INNER JOIN task_class_assignments tca ON tca.task_id = ht.id
     WHERE ht.period_id = ? AND ht.is_active = 1
     ORDER BY ht.day_number ASC, ht.sort_order ASC`,
    periodId,
  );

  const subRows = await db.all<{
    id: string;
    student_id: string;
    task_id: string;
    realization_value: number;
    verification_status: string;
  }>(
    'SELECT id, student_id, task_id, realization_value, verification_status FROM task_submissions WHERE period_id = ?',
    periodId,
  );

  const tasksByClass = new Map<string, typeof taskRows>();
  for (const t of taskRows) {
    const arr = tasksByClass.get(t.class_id) ?? [];
    arr.push(t);
    tasksByClass.set(t.class_id, arr);
  }

  const subsByStudent = new Map<string, typeof subRows>();
  for (const s of subRows) {
    const arr = subsByStudent.get(s.student_id) ?? [];
    arr.push(s);
    subsByStudent.set(s.student_id, arr);
  }

  const allStatements: BatchStatement[] = [];
  for (const stu of students) {
    const stmts = buildStudentProgressStatements(
      stu.id,
      stu.class_id,
      periodId,
      bonusDefault,
      now,
      tasksByClass.get(stu.class_id) ?? [],
      subsByStudent.get(stu.id) ?? [],
    );
    allStatements.push(...stmts);
  }

  await db.batch(allStatements);
}

export async function recalculateAllPeriods(db: DbAdapter): Promise<void> {
  const periods = await db.all<{ id: string }>('SELECT id FROM holiday_periods');
  for (const p of periods) {
    await recalculateAllForPeriod(db, p.id);
  }
}
