-- =============================================================================
-- JURNAL LIBURAN MA'HAD AN-NAMA' — Supabase PostgreSQL Initial Migration
-- Covers all 12 core relational tables, constraints, RLS, and server scoring
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. admin_profiles
CREATE TABLE IF NOT EXISTS public.admin_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID UNIQUE,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('super_admin', 'admin')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. app_settings
CREATE TABLE IF NOT EXISTS public.app_settings (
  id TEXT PRIMARY KEY DEFAULT 'global',
  app_name TEXT NOT NULL DEFAULT 'JURNAL LIBURAN MA''HAD AN-NAMA''',
  institution_name TEXT NOT NULL DEFAULT 'Ma''had An-Nama''',
  logo_url TEXT DEFAULT '',
  allow_manual_name BOOLEAN NOT NULL DEFAULT TRUE,
  default_bonus_points NUMERIC(6,2) NOT NULL DEFAULT 10,
  deadline_policy TEXT NOT NULL DEFAULT 'allow_edit_before_verify'
    CHECK (deadline_policy IN ('lock_after_deadline', 'allow_edit_before_verify', 'flexible')),
  max_photo_size_kb INTEGER NOT NULL DEFAULT 512,
  photo_compression_quality NUMERIC(3,2) NOT NULL DEFAULT 0.75,
  leaderboard_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  leaderboard_name_format TEXT NOT NULL DEFAULT 'full' CHECK (leaderboard_name_format IN ('full', 'abbreviated')),
  active_period_id UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. classes
CREATE TABLE IF NOT EXISTS public.classes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 1,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. students
CREATE TABLE IF NOT EXISTS public.students (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE RESTRICT,
  is_manual_entry BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (full_name, class_id)
);

-- 5. holiday_periods
CREATE TABLE IF NOT EXISTS public.holiday_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  academic_year TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  description TEXT DEFAULT '',
  banner_url TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'completed', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_date >= start_date)
);

-- 6. holiday_tasks
CREATE TABLE IF NOT EXISTS public.holiday_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period_id UUID NOT NULL REFERENCES public.holiday_periods(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  instructions TEXT DEFAULT '',
  day_number INTEGER NOT NULL CHECK (day_number >= 1),
  task_date DATE NOT NULL,
  min_target NUMERIC(10,2) NOT NULL DEFAULT 1 CHECK (min_target >= 1),
  target_unit TEXT NOT NULL DEFAULT 'Kali',
  submission_method TEXT NOT NULL DEFAULT 'checklist'
    CHECK (submission_method IN ('checklist', 'photo', 'voice_note', 'video_url', 'text')),
  deadline TIMESTAMPTZ NOT NULL,
  requires_verification BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. task_class_assignments
CREATE TABLE IF NOT EXISTS public.task_class_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES public.holiday_tasks(id) ON DELETE CASCADE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (task_id, class_id)
);

-- 8. task_hadith_details
CREATE TABLE IF NOT EXISTS public.task_hadith_details (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES public.holiday_tasks(id) ON DELETE CASCADE,
  hadith_number INTEGER NOT NULL CHECK (hadith_number >= 1),
  hadith_title TEXT NOT NULL,
  is_selected BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. task_submissions (one active submission per task per student)
CREATE TABLE IF NOT EXISTS public.task_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period_id UUID NOT NULL REFERENCES public.holiday_periods(id) ON DELETE CASCADE,
  task_id UUID NOT NULL REFERENCES public.holiday_tasks(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE RESTRICT,
  target_value NUMERIC(10,2) NOT NULL,
  realization_value NUMERIC(10,2) NOT NULL DEFAULT 0,
  text_response TEXT DEFAULT '',
  video_url TEXT DEFAULT '',
  evidence_storage_path TEXT DEFAULT '',
  base_score NUMERIC(6,2) NOT NULL DEFAULT 0,
  bonus_score NUMERIC(6,2) NOT NULL DEFAULT 0,
  total_score NUMERIC(6,2) NOT NULL DEFAULT 0,
  verification_status TEXT NOT NULL DEFAULT 'auto_approved'
    CHECK (verification_status IN ('auto_approved', 'pending', 'approved', 'rejected')),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (task_id, student_id)
);

-- 10. submission_history
CREATE TABLE IF NOT EXISTS public.submission_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  task_id UUID NOT NULL REFERENCES public.holiday_tasks(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('created', 'updated', 'verified', 'rejected', 'deleted')),
  previous_realization NUMERIC(10,2),
  new_realization NUMERIC(10,2),
  note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. daily_progress
CREATE TABLE IF NOT EXISTS public.daily_progress (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period_id UUID NOT NULL REFERENCES public.holiday_periods(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  task_date DATE NOT NULL,
  day_number INTEGER NOT NULL,
  total_tasks INTEGER NOT NULL DEFAULT 0,
  completed_tasks INTEGER NOT NULL DEFAULT 0,
  completion_percent NUMERIC(6,2) NOT NULL DEFAULT 0 CHECK (completion_percent >= 0 AND completion_percent <= 100),
  bonus_points NUMERIC(8,2) NOT NULL DEFAULT 0,
  achievement_score NUMERIC(8,2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (period_id, student_id, task_date)
);

-- 12. period_progress
CREATE TABLE IF NOT EXISTS public.period_progress (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period_id UUID NOT NULL REFERENCES public.holiday_periods(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE RESTRICT,
  total_assigned_tasks INTEGER NOT NULL DEFAULT 0,
  completed_tasks INTEGER NOT NULL DEFAULT 0,
  completion_percent NUMERIC(6,2) NOT NULL DEFAULT 0 CHECK (completion_percent >= 0 AND completion_percent <= 100),
  total_bonus NUMERIC(8,2) NOT NULL DEFAULT 0,
  achievement_score NUMERIC(8,2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (period_id, student_id)
);

-- Helper: Trusted Admin Check
CREATE OR REPLACE FUNCTION public.is_mahad_admin()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.admin_profiles
    WHERE auth_user_id = auth.uid()
      AND is_active = TRUE
  );
$$;

-- Server-Authoritative Score Recalculation Function
-- Formula:
--   Nilai dasar setiap tugas = 100 / jumlah tugas kelas pada hari tersebut
--   Realisasi < target -> base = 0, bonus = 0
--   Realisasi = target -> base = nilai dasar, bonus = 0
--   Realisasi > target -> base = nilai dasar, bonus = default_bonus_points (sekali per tugas)
--   Jika requires_verification = TRUE dan status != 'approved' -> base = 0, bonus = 0
CREATE OR REPLACE FUNCTION public.recalculate_student_progress(p_student_id UUID, p_period_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_class_id UUID;
  v_bonus_default NUMERIC(6,2);
  v_day RECORD;
  v_task RECORD;
  v_daily_count INTEGER;
  v_base_weight NUMERIC(10,4);
  v_completed INTEGER;
  v_daily_bonus NUMERIC(8,2);
  v_daily_score NUMERIC(8,2);
  v_total_tasks INTEGER := 0;
  v_total_completed INTEGER := 0;
  v_total_bonus NUMERIC(8,2) := 0;
  v_total_score NUMERIC(8,2) := 0;
BEGIN
  SELECT class_id INTO v_class_id FROM public.students WHERE id = p_student_id;
  SELECT COALESCE(default_bonus_points, 10) INTO v_bonus_default FROM public.app_settings WHERE id = 'global';

  FOR v_day IN
    SELECT DISTINCT ht.task_date, ht.day_number
    FROM public.holiday_tasks ht
    JOIN public.task_class_assignments tca ON tca.task_id = ht.id
    WHERE ht.period_id = p_period_id
      AND ht.is_active = TRUE
      AND tca.class_id = v_class_id
  LOOP
    SELECT COUNT(*) INTO v_daily_count
    FROM public.holiday_tasks ht
    JOIN public.task_class_assignments tca ON tca.task_id = ht.id
    WHERE ht.period_id = p_period_id
      AND ht.is_active = TRUE
      AND ht.task_date = v_day.task_date
      AND tca.class_id = v_class_id;

    v_base_weight := CASE WHEN v_daily_count > 0 THEN 100.0 / v_daily_count ELSE 0 END;
    v_completed := 0;
    v_daily_bonus := 0;
    v_daily_score := 0;

    FOR v_task IN
      SELECT ht.id, ht.min_target, ht.requires_verification,
             ts.id AS sub_id, ts.realization_value, ts.verification_status
      FROM public.holiday_tasks ht
      JOIN public.task_class_assignments tca ON tca.task_id = ht.id
      LEFT JOIN public.task_submissions ts ON ts.task_id = ht.id AND ts.student_id = p_student_id
      WHERE ht.period_id = p_period_id
        AND ht.is_active = TRUE
        AND ht.task_date = v_day.task_date
        AND tca.class_id = v_class_id
    LOOP
      IF v_task.sub_id IS NOT NULL THEN
        DECLARE
          v_approved BOOLEAN := (NOT v_task.requires_verification) OR (v_task.verification_status = 'approved');
          v_b NUMERIC(6,2) := 0;
          v_bon NUMERIC(6,2) := 0;
        BEGIN
          IF v_approved AND v_task.realization_value >= v_task.min_target THEN
            v_b := ROUND(v_base_weight, 2);
            IF v_task.realization_value > v_task.min_target THEN
              v_bon := v_bonus_default;
            END IF;
            v_completed := v_completed + 1;
          END IF;

          UPDATE public.task_submissions
          SET base_score = v_b,
              bonus_score = v_bon,
              total_score = v_b + v_bon,
              updated_at = NOW()
          WHERE id = v_task.sub_id;

          v_daily_bonus := v_daily_bonus + v_bon;
          v_daily_score := v_daily_score + v_b + v_bon;
        END;
      END IF;
    END LOOP;

    INSERT INTO public.daily_progress (period_id, student_id, task_date, day_number, total_tasks, completed_tasks, completion_percent, bonus_points, achievement_score, updated_at)
    VALUES (
      p_period_id,
      p_student_id,
      v_day.task_date,
      v_day.day_number,
      v_daily_count,
      v_completed,
      CASE WHEN v_daily_count > 0 THEN LEAST(100, ROUND((v_completed::NUMERIC / v_daily_count) * 100, 2)) ELSE 0 END,
      v_daily_bonus,
      v_daily_score,
      NOW()
    )
    ON CONFLICT (period_id, student_id, task_date)
    DO UPDATE SET
      total_tasks = EXCLUDED.total_tasks,
      completed_tasks = EXCLUDED.completed_tasks,
      completion_percent = EXCLUDED.completion_percent,
      bonus_points = EXCLUDED.bonus_points,
      achievement_score = EXCLUDED.achievement_score,
      updated_at = NOW();

    v_total_tasks := v_total_tasks + v_daily_count;
    v_total_completed := v_total_completed + v_completed;
    v_total_bonus := v_total_bonus + v_daily_bonus;
    v_total_score := v_total_score + v_daily_score;
  END LOOP;

  INSERT INTO public.period_progress (period_id, student_id, class_id, total_assigned_tasks, completed_tasks, completion_percent, total_bonus, achievement_score, updated_at)
  VALUES (
    p_period_id,
    p_student_id,
    v_class_id,
    v_total_tasks,
    v_total_completed,
    CASE WHEN v_total_tasks > 0 THEN LEAST(100, ROUND((v_total_completed::NUMERIC / v_total_tasks) * 100, 2)) ELSE 0 END,
    v_total_bonus,
    v_total_score,
    NOW()
  )
  ON CONFLICT (period_id, student_id)
  DO UPDATE SET
    class_id = EXCLUDED.class_id,
    total_assigned_tasks = EXCLUDED.total_assigned_tasks,
    completed_tasks = EXCLUDED.completed_tasks,
    completion_percent = EXCLUDED.completion_percent,
    total_bonus = EXCLUDED.total_bonus,
    achievement_score = EXCLUDED.achievement_score,
    updated_at = NOW();
END;
$$;

-- Enable Row Level Security across all tables
ALTER TABLE public.admin_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.holiday_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.holiday_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_class_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_hadith_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submission_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.period_progress ENABLE ROW LEVEL SECURITY;

-- Admin Full Access Policies
CREATE POLICY "admin_all_admin_profiles" ON public.admin_profiles FOR ALL USING (public.is_mahad_admin()) WITH CHECK (public.is_mahad_admin());
CREATE POLICY "admin_all_app_settings" ON public.app_settings FOR ALL USING (public.is_mahad_admin()) WITH CHECK (public.is_mahad_admin());
CREATE POLICY "admin_all_classes" ON public.classes FOR ALL USING (public.is_mahad_admin()) WITH CHECK (public.is_mahad_admin());
CREATE POLICY "admin_all_students" ON public.students FOR ALL USING (public.is_mahad_admin()) WITH CHECK (public.is_mahad_admin());
CREATE POLICY "admin_all_holiday_periods" ON public.holiday_periods FOR ALL USING (public.is_mahad_admin()) WITH CHECK (public.is_mahad_admin());
CREATE POLICY "admin_all_holiday_tasks" ON public.holiday_tasks FOR ALL USING (public.is_mahad_admin()) WITH CHECK (public.is_mahad_admin());
CREATE POLICY "admin_all_task_class_assignments" ON public.task_class_assignments FOR ALL USING (public.is_mahad_admin()) WITH CHECK (public.is_mahad_admin());
CREATE POLICY "admin_all_task_hadith_details" ON public.task_hadith_details FOR ALL USING (public.is_mahad_admin()) WITH CHECK (public.is_mahad_admin());
CREATE POLICY "admin_all_task_submissions" ON public.task_submissions FOR ALL USING (public.is_mahad_admin()) WITH CHECK (public.is_mahad_admin());
CREATE POLICY "admin_all_submission_history" ON public.submission_history FOR ALL USING (public.is_mahad_admin()) WITH CHECK (public.is_mahad_admin());
CREATE POLICY "admin_all_daily_progress" ON public.daily_progress FOR ALL USING (public.is_mahad_admin()) WITH CHECK (public.is_mahad_admin());
CREATE POLICY "admin_all_period_progress" ON public.period_progress FOR ALL USING (public.is_mahad_admin()) WITH CHECK (public.is_mahad_admin());

-- Note: Parent operations are routed through trusted Edge Functions / Backend API using scoped HMAC session tokens
-- so that task_submissions and evidence storage are never exposed via open anonymous SELECT/INSERT policies.
