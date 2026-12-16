export type DeadlinePolicy = 'lock_after_deadline' | 'allow_edit_before_verify' | 'flexible';
export type PeriodStatus = 'draft' | 'active' | 'completed' | 'archived';
export type SubmissionMethod = 'checklist' | 'photo' | 'voice_note' | 'video_url' | 'text';
export type VerificationStatus = 'auto_approved' | 'pending' | 'approved' | 'rejected';

export interface AppSettings {
  id: string;
  appName: string;
  institutionName: string;
  logoUrl: string;
  allowManualName: boolean;
  defaultBonusPoints: number;
  deadlinePolicy: DeadlinePolicy;
  maxPhotoSizeKb: number;
  photoCompressionQuality: number;
  leaderboardEnabled: boolean;
  leaderboardNameFormat: 'full' | 'abbreviated';
  activePeriodId: string | null;
  allowedMethods: SubmissionMethod[];
  updatedAt: string;
}

export interface ClassItem {
  id: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  studentCount?: number;
}

export interface Student {
  id: string;
  fullName: string;
  classId: string;
  className: string;
  studentCode?: string;
  parentName?: string;
  parentPhone1?: string;
  parentPhone2?: string;
  halaqah?: string;
  hasPhoneRegistered?: boolean;
  isManualEntry: boolean;
  isActive: boolean;
  createdAt: string;
}

export interface HolidayPeriod {
  id: string;
  name: string;
  academicYear: string;
  startDate: string;
  endDate: string;
  description: string;
  bannerUrl: string;
  status: PeriodStatus;
  createdAt: string;
  taskCount?: number;
}

export interface TaskHadithDetail {
  id: string;
  taskId: string;
  hadithNumber: number;
  hadithTitle: string;
  isSelected: boolean;
}

export interface HolidayTask {
  id: string;
  periodId: string;
  title: string;
  instructions: string;
  dayNumber: number;
  taskDate: string;
  minTarget: number;
  targetUnit: string;
  submissionMethod: SubmissionMethod;
  deadline: string;
  requiresVerification: boolean;
  requireMurojaahDetail?: boolean;
  requireQuranLog?: boolean;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  assignedClassIds: string[];
  hadithDetails: TaskHadithDetail[];
  vocabularyList?: string[];
}

export interface SubmissionMeta {
  murojaahStart?: string;
  murojaahEnd?: string;
  quranStartSurah?: number;
  quranStartSurahName?: string;
  quranStartAyah?: number;
  quranEndSurah?: number;
  quranEndSurahName?: string;
  quranEndAyah?: number;
}

export interface TaskSubmission {
  id: string;
  periodId: string;
  taskId: string;
  studentId: string;
  classId: string;
  targetValue: number;
  realizationValue: number;
  textResponse: string;
  videoUrl: string;
  evidenceKey: string;
  evidenceMime: string;
  submissionMeta?: SubmissionMeta | null;
  baseScore: number;
  bonusScore: number;
  totalScore: number;
  verificationStatus: VerificationStatus;
  adminNote: string;
  submittedAt: string;
  updatedAt: string;
}

export interface SubmissionHistoryItem {
  id: string;
  submissionId: string;
  studentId: string;
  taskId: string;
  taskTitle?: string;
  action: 'created' | 'updated' | 'verified' | 'rejected' | 'deleted';
  previousRealization: number | null;
  newRealization: number | null;
  note: string;
  createdAt: string;
}

export interface DailyProgress {
  id: string;
  periodId: string;
  studentId: string;
  taskDate: string;
  dayNumber: number;
  totalTasks: number;
  completedTasks: number;
  completionPercent: number;
  bonusPoints: number;
  achievementScore: number;
  updatedAt: string;
}

export interface PeriodProgress {
  id: string;
  periodId: string;
  studentId: string;
  classId: string;
  totalAssignedTasks: number;
  completedTasks: number;
  completionPercent: number;
  totalBonus: number;
  achievementScore: number;
  updatedAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  studentId: string;
  displayName: string;
  classId: string;
  className: string;
  completionPercent: number;
  totalBonus: number;
  achievementScore: number;
  completedTasks: number;
  totalAssignedTasks: number;
}

export interface ParentSessionInfo {
  token: string;
  student: Student;
  activePeriod: HolidayPeriod | null;
}

export interface ParentJournalTaskView {
  task: HolidayTask;
  dailyBaseWeight: number;
  submission: TaskSubmission | null;
  canEdit: boolean;
  lockReason: string | null;
}

export interface ParentJournalData {
  student: Student;
  period: HolidayPeriod | null;
  periods: HolidayPeriod[];
  settings: AppSettings;
  periodSummary: {
    totalDays: number;
    totalAssignedTasks: number;
    completedTasks: number;
    pendingTasks: number;
    completionPercent: number;
    totalBonus: number;
    achievementScore: number;
    averageDailyProgress: number;
  };
  dailyProgressList: DailyProgress[];
  tasksByDay: Array<{
    dayNumber: number;
    taskDate: string;
    totalTasks: number;
    completedTasks: number;
    completionPercent: number;
    bonusPoints: number;
    achievementScore: number;
    items: ParentJournalTaskView[];
  }>;
  history: SubmissionHistoryItem[];
}

export interface AdminDashboardData {
  summary: {
    totalStudents: number;
    totalClasses: number;
    totalPeriods: number;
    activePeriodName: string;
    totalTasks: number;
    completedSubmissions: number;
    incompleteTasks: number;
    averageProgress: number;
    startedStudentsCount: number;
    topStudent: {
      fullName: string;
      className: string;
      achievementScore: number;
    } | null;
  };
  dailyChart: Array<{
    label: string;
    taskDate: string;
    avgProgress: number;
    completedCount: number;
  }>;
  classChart: Array<{
    classId: string;
    className: string;
    studentCount: number;
    avgProgress: number;
    avgScore: number;
  }>;
  periodChart: Array<{
    periodId: string;
    periodName: string;
    avgProgress: number;
    avgScore: number;
    startedStudents: number;
  }>;
}

export interface MonitoringRow {
  studentId: string;
  fullName: string;
  classId: string;
  className: string;
  todayProgress: number;
  periodProgress: number;
  totalBonus: number;
  achievementScore: number;
  completedTasks: number;
  totalAssignedTasks: number;
  pendingVerificationCount: number;
  statusLabel: 'Belum Mulai' | 'Aktif Berjalan' | 'Menunggu Verifikasi' | 'Tuntas';
}

export interface AdminProfile {
  id: string;
  email: string;
  displayName: string;
  role: 'super_admin' | 'admin';
  isActive: boolean;
  createdAt: string;
}
