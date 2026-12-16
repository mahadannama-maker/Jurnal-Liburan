import { useCallback, useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Clock,
  FileBarChart2,
  History,
  Home,
  LogOut,
  Trophy,
} from 'lucide-react';
import { DailyProgressBarChart } from '../components/Charts.tsx';
import { EvidenceCapture } from '../components/EvidenceCapture.tsx';
import { LeaderboardView } from '../components/LeaderboardView.tsx';
import { ProtectedMedia } from '../components/ProtectedMedia.tsx';
import { useToast } from '../components/Toast.tsx';
import { formatMurojaahSummary, formatQuranLogSummary } from '../data/quranSurahs.ts';
import { apiFetch, setParentToken } from '../lib/api.ts';
import type {
  ClassItem,
  ParentJournalData,
  ParentSessionInfo,
} from '../types/domain.ts';

type ParentTab = 'dashboard' | 'journal' | 'report' | 'leaderboard' | 'history';

interface ParentPortalPageProps {
  session: ParentSessionInfo;
  classes: ClassItem[];
  onSwitchStudent: () => void;
}

const METHOD_LABELS: Record<string, string> = {
  checklist: 'Checklist',
  photo: 'Foto',
  voice_note: 'Voice Note',
  video_url: 'URL Video',
  text: 'Input Teks',
};

export function ParentPortalPage({ session, classes, onSwitchStudent }: ParentPortalPageProps) {
  const { showToast } = useToast();
  const [tab, setTab] = useState<ParentTab>('dashboard');
  const [periodId, setPeriodId] = useState<string>(session.activePeriod?.id || '');
  const [selectedDay, setSelectedDay] = useState<number>(1);
  const [data, setData] = useState<ParentJournalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadJournal = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = periodId ? `?periodId=${encodeURIComponent(periodId)}` : '';
      const result = await apiFetch<ParentJournalData>(`/api/parent/journal${qs}`, {
        authRole: 'parent',
      });
      setData(result);
      if (result.period && !periodId) {
        setPeriodId(result.period.id);
      }
      if (result.tasksByDay.length > 0) {
        setSelectedDay((prev) =>
          result.tasksByDay.some((d) => d.dayNumber === prev) ? prev : result.tasksByDay[0].dayNumber,
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memuat jurnal.';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  }, [periodId, showToast]);

  useEffect(() => {
    loadJournal();
  }, [loadJournal]);

  function handleLogout() {
    setParentToken(null);
    onSwitchStudent();
  }

  const currentDayGroup = data?.tasksByDay.find((d) => d.dayNumber === selectedDay) ?? data?.tasksByDay[0] ?? null;

  const navItems: Array<{ id: ParentTab; label: string; icon: typeof Home }> = [
    { id: 'dashboard', label: 'Beranda', icon: Home },
    { id: 'journal', label: 'Jurnal', icon: BookOpen },
    { id: 'report', label: 'Laporan', icon: FileBarChart2 },
    { id: 'leaderboard', label: 'Peringkat', icon: Trophy },
    { id: 'history', label: 'Riwayat', icon: History },
  ];

  const logoSrc = data?.settings.logoUrl || '/src/assets/images/mahad_logo_emblem_1797348313136.jpg';

  return (
    <div className="min-h-screen bg-[#F4F7FB] pb-20 md:pb-10">
      {/* Desktop & Mobile Top Header (3-Zone Contract) */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#0B1F3A]/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={logoSrc}
              alt="Logo Ma'had"
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-cover border border-[#0B1F3A]/10 shrink-0"
            />
            <span className="text-sm sm:text-base font-bold text-[#0B1F3A] whitespace-nowrap truncate">
              {data?.settings.appName || "JURNAL LIBURAN MA'HAD AN-NAMA'"}
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#163B64]">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  tab === item.id
                    ? 'text-[#0B1F3A] font-semibold underline decoration-[#2878B9] decoration-2 underline-offset-8'
                    : 'text-[#163B64]/75 hover:text-[#0B1F3A]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <button
            type="button"
            onClick={handleLogout}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#0B1F3A]/15 text-xs sm:text-sm font-semibold text-[#0B1F3A] hover:bg-[#F4F7FB] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-4 h-4 text-[#2878B9]" />
            <span>Ganti Santri</span>
          </button>
        </div>
      </header>

      {/* Main Container */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {loading && !data ? (
          <div className="space-y-4">
            <div className="h-36 rounded-2xl bg-white border border-[#0B1F3A]/8 animate-pulse" />
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-28 rounded-2xl bg-white border border-[#0B1F3A]/8 animate-pulse" />
              ))}
            </div>
          </div>
        ) : error && !data ? (
          <div className="bg-white rounded-2xl border border-red-200 p-6 text-center">
            <p className="text-sm text-red-700 font-medium">{error}</p>
            <button
              type="button"
              onClick={loadJournal}
              className="mt-4 px-4 py-2 rounded-xl bg-[#0B1F3A] text-white text-sm font-medium cursor-pointer"
            >
              Coba Lagi
            </button>
          </div>
        ) : data ? (
          <>
            {/* Student & Period Context Strip */}
            <section className="bg-[#0B1F3A] text-white rounded-2xl p-5 sm:p-6 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <p className="text-xs text-sky-200">
                  {data.student.className} · {data.period ? `${data.period.startDate} s.d. ${data.period.endDate}` : 'Belum ada periode'}
                </p>
                <h1 className="text-xl sm:text-2xl font-bold mt-1">{data.student.fullName}</h1>
                <p className="text-xs sm:text-sm text-white/80 mt-0.5">
                  {data.period?.name || 'Menunggu periode aktif dari Admin'}
                </p>
              </div>

              {data.periods.length > 1 && (
                <div className="w-full lg:w-64">
                  <label className="block text-[11px] text-white/70 mb-1">Pilih Periode Liburan</label>
                  <select
                    value={data.period?.id || ''}
                    onChange={(e) => setPeriodId(e.target.value)}
                    className="w-full h-11 rounded-xl bg-[#163B64] border border-white/20 px-3 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#2878B9]"
                  >
                    {data.periods.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </section>

            {/* TAB 1: DASHBOARD ORANG TUA */}
            {tab === 'dashboard' && (
              <div className="space-y-6">
                {/* 2 Separate Indicators: Progres Keseluruhan (Max 100%) vs Skor Prestasi (>100%) */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-5 shadow-xs space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-xs font-medium text-[#163B64]/75">Indikator A (Maks. 100%)</span>
                        <h2 className="text-base font-bold text-[#0B1F3A]">Progres Penyelesaian</h2>
                      </div>
                      <span className="text-2xl font-bold font-mono-num text-[#2878B9]">
                        {data.periodSummary.completionPercent}%
                      </span>
                    </div>
                    <div className="h-3 w-full rounded-full bg-[#F4F7FB] overflow-hidden border border-[#0B1F3A]/5">
                      <div
                        style={{ width: `${Math.min(100, data.periodSummary.completionPercent)}%` }}
                        className="h-full bg-[#2878B9] rounded-full transition-all duration-300"
                      />
                    </div>
                    <p className="text-xs text-[#163B64]/75 tabular-nums">
                      {data.periodSummary.completedTasks} dari {data.periodSummary.totalAssignedTasks} tugas yang dibagikan untuk {data.student.className} telah mencapai target.
                    </p>
                  </div>

                  <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-5 shadow-xs flex flex-col justify-between">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-xs font-medium text-[#163B64]/75">
                          Indikator B (Nilai Dasar + Bonus)
                        </span>
                        <h2 className="text-base font-bold text-[#0B1F3A]">Skor Prestasi</h2>
                      </div>
                      <span className="text-2xl font-bold font-mono-num text-[#0B1F3A]">
                        {data.periodSummary.achievementScore} poin
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-3 pt-4 mt-3 border-t border-[#0B1F3A]/8 text-sm">
                      <div>
                        <span className="text-xs text-[#163B64]/70 block">Total Bonus Melampaui Target</span>
                        <span className="font-bold font-mono-num text-[#2878B9]">
                          +{data.periodSummary.totalBonus} poin
                        </span>
                      </div>
                      <div>
                        <span className="text-xs text-[#163B64]/70 block">Rata-rata Progres Harian</span>
                        <span className="font-bold font-mono-num text-[#0B1F3A]">
                          {data.periodSummary.averageDailyProgress}%
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* KPI Strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-4 shadow-xs">
                    <span className="text-xs text-[#163B64]/75 block">Total Tugas</span>
                    <span className="text-2xl font-bold font-mono-num text-[#0B1F3A] mt-1 block">
                      {data.periodSummary.totalAssignedTasks}
                    </span>
                  </div>
                  <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-4 shadow-xs">
                    <span className="text-xs text-[#163B64]/75 block">Tugas Selesai</span>
                    <span className="text-2xl font-bold font-mono-num text-emerald-700 mt-1 block">
                      {data.periodSummary.completedTasks}
                    </span>
                  </div>
                  <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-4 shadow-xs">
                    <span className="text-xs text-[#163B64]/75 block">Belum Selesai</span>
                    <span className="text-2xl font-bold font-mono-num text-amber-700 mt-1 block">
                      {data.periodSummary.pendingTasks}
                    </span>
                  </div>
                  <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-4 shadow-xs">
                    <span className="text-xs text-[#163B64]/75 block">Total Bonus</span>
                    <span className="text-2xl font-bold font-mono-num text-[#2878B9] mt-1 block">
                      +{data.periodSummary.totalBonus}
                    </span>
                  </div>
                </div>

                {/* Quick Navigation Action Buttons */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <button
                    type="button"
                    onClick={() => setTab('journal')}
                    className="min-h-[52px] rounded-2xl bg-[#0B1F3A] text-white px-5 py-3.5 text-sm font-semibold flex items-center justify-center gap-2 hover:bg-[#163B64] transition-colors cursor-pointer"
                  >
                    <BookOpen className="w-4 h-4" />
                    <span>Lihat Jurnal Harian</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('report')}
                    className="min-h-[52px] rounded-2xl bg-white border border-[#0B1F3A]/15 text-[#0B1F3A] px-5 py-3.5 text-sm font-semibold flex items-center justify-center gap-2 hover:bg-[#E6EEF7]/50 transition-colors cursor-pointer"
                  >
                    <FileBarChart2 className="w-4 h-4 text-[#2878B9]" />
                    <span>Laporan Perkembangan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('leaderboard')}
                    className="min-h-[52px] rounded-2xl bg-white border border-[#0B1F3A]/15 text-[#0B1F3A] px-5 py-3.5 text-sm font-semibold flex items-center justify-center gap-2 hover:bg-[#E6EEF7]/50 transition-colors cursor-pointer"
                  >
                    <Trophy className="w-4 h-4 text-[#2878B9]" />
                    <span>Leaderboard</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('history')}
                    className="min-h-[52px] rounded-2xl bg-white border border-[#0B1F3A]/15 text-[#0B1F3A] px-5 py-3.5 text-sm font-semibold flex items-center justify-center gap-2 hover:bg-[#E6EEF7]/50 transition-colors cursor-pointer"
                  >
                    <History className="w-4 h-4 text-[#2878B9]" />
                    <span>Riwayat Pengumpulan</span>
                  </button>
                </div>
              </div>
            )}

            {/* TAB 2: JURNAL HARIAN */}
            {tab === 'journal' && (
              <div className="space-y-6">
                {data.tasksByDay.length === 0 ? (
                  <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-8 text-center">
                    <CalendarDays className="w-10 h-10 text-[#163B64]/35 mx-auto mb-2" />
                    <h3 className="text-base font-semibold text-[#0B1F3A]">
                      Belum Ada Tugas untuk {data.student.className}
                    </h3>
                    <p className="text-sm text-[#163B64]/75 mt-1">
                      Admin belum membagikan tugas harian pada periode ini untuk kelas ananda.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Horizontal Day Scroller */}
                    <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-3 shadow-xs overflow-x-auto">
                      <div className="flex items-center gap-2 min-w-max">
                        {data.tasksByDay.map((day) => {
                          const isSelected = currentDayGroup?.dayNumber === day.dayNumber;
                          return (
                            <button
                              key={day.dayNumber}
                              type="button"
                              onClick={() => setSelectedDay(day.dayNumber)}
                              className={`min-h-[44px] px-4 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-[#0B1F3A] text-white'
                                  : 'bg-[#F4F7FB] text-[#0B1F3A] hover:bg-[#E6EEF7]'
                              }`}
                            >
                              <span className="block text-xs font-bold whitespace-nowrap">
                                Hari ke-{day.dayNumber}
                              </span>
                              <span
                                className={`block text-[11px] font-mono-num ${
                                  isSelected ? 'text-sky-200' : 'text-[#163B64]/70'
                                }`}
                              >
                                {day.taskDate} · {day.completedTasks}/{day.totalTasks}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Daily Summary Header */}
                    {currentDayGroup && (
                      <>
                        <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-5 shadow-xs">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                            <div>
                              <h2 className="text-lg font-bold text-[#0B1F3A]">
                                JURNAL HARI KE-{currentDayGroup.dayNumber}
                              </h2>
                              <p className="text-xs text-[#163B64]/75 font-mono-num">
                                Tanggal pelaksanaan: {currentDayGroup.taskDate}
                              </p>
                            </div>
                            <span className="text-xs font-medium text-[#163B64] font-mono-num">
                              Bobot dasar tiap tugas: {currentDayGroup.items[0]?.dailyBaseWeight ?? 0}% (100% / {currentDayGroup.totalTasks} tugas)
                            </span>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 pt-3 border-t border-[#0B1F3A]/8 text-sm">
                            <div>
                              <span className="text-xs text-[#163B64]/70 block">Total Tugas</span>
                              <span className="font-bold font-mono-num text-[#0B1F3A]">
                                {currentDayGroup.totalTasks}
                              </span>
                            </div>
                            <div>
                              <span className="text-xs text-[#163B64]/70 block">Selesai</span>
                              <span className="font-bold font-mono-num text-emerald-700">
                                {currentDayGroup.completedTasks}
                              </span>
                            </div>
                            <div>
                              <span className="text-xs text-[#163B64]/70 block">Belum Selesai</span>
                              <span className="font-bold font-mono-num text-amber-700">
                                {Math.max(0, currentDayGroup.totalTasks - currentDayGroup.completedTasks)}
                              </span>
                            </div>
                            <div>
                              <span className="text-xs text-[#163B64]/70 block">Progres</span>
                              <span className="font-bold font-mono-num text-[#2878B9]">
                                {currentDayGroup.completionPercent}%
                              </span>
                            </div>
                            <div>
                              <span className="text-xs text-[#163B64]/70 block">Bonus</span>
                              <span className="font-bold font-mono-num text-[#2878B9]">
                                +{currentDayGroup.bonusPoints}
                              </span>
                            </div>
                            <div>
                              <span className="text-xs text-[#163B64]/70 block">Skor Prestasi</span>
                              <span className="font-bold font-mono-num text-[#0B1F3A]">
                                {currentDayGroup.achievementScore}%
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Task Cards */}
                        <div className="space-y-4">
                          {currentDayGroup.items.map(({ task, dailyBaseWeight, submission, canEdit, lockReason }) => {
                            const isCompleted =
                              submission &&
                              submission.realizationValue >= task.minTarget &&
                              (!task.requiresVerification || submission.verificationStatus === 'approved');
                            const isPendingVerify =
                              submission && submission.verificationStatus === 'pending';
                            const isRejected =
                              submission && submission.verificationStatus === 'rejected';

                            return (
                              <article
                                key={task.id}
                                className="bg-white rounded-2xl border border-[#0B1F3A]/10 p-5 shadow-xs space-y-3"
                              >
                                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                                  <div className="space-y-1">
                                    <p className="text-xs text-[#163B64]/75 font-mono-num">
                                      {METHOD_LABELS[task.submissionMethod] || task.submissionMethod} · Nilai dasar {dailyBaseWeight}% · Batas {task.deadline.replace('T', ' ').slice(0, 16)}
                                    </p>
                                    <h3 className="text-base sm:text-lg font-bold text-[#0B1F3A]">
                                      {task.title}
                                    </h3>
                                  </div>

                                  <div className="flex items-center gap-2 text-xs font-semibold shrink-0">
                                    {isCompleted ? (
                                      <span className="inline-flex items-center gap-1.5 text-emerald-700">
                                        <CheckCircle2 className="w-4 h-4" />
                                        <span>
                                          Tuntas · Skor {submission.totalScore}%
                                          {submission.bonusScore > 0 ? ` (Bonus +${submission.bonusScore})` : ''}
                                        </span>
                                      </span>
                                    ) : isPendingVerify ? (
                                      <span className="inline-flex items-center gap-1.5 text-amber-700">
                                        <Clock className="w-4 h-4" />
                                        <span>Menunggu Verifikasi Admin</span>
                                      </span>
                                    ) : isRejected ? (
                                      <span className="text-red-700">Perlu Perbaikan</span>
                                    ) : (
                                      <span className="text-[#163B64]/70">Belum Dikumpulkan</span>
                                    )}
                                  </div>
                                </div>

                                {task.instructions && (
                                  <p className="text-sm text-[#163B64]/85 leading-relaxed">
                                    {task.instructions}
                                  </p>
                                )}

                                {/* Hadith List if configured */}
                                {task.hadithDetails.length > 0 && (
                                  <div className="bg-[#F4F7FB] rounded-xl p-3.5 space-y-1.5">
                                    <span className="text-xs font-semibold text-[#0B1F3A] block">
                                      Daftar Hadits yang Dimurojaah:
                                    </span>
                                    <ul className="space-y-1 text-xs sm:text-sm text-[#163B64]">
                                      {task.hadithDetails
                                        .filter((h) => h.isSelected)
                                        .map((h) => (
                                          <li key={h.id} className="font-mono-num">
                                            Hadits {h.hadithNumber}: {h.hadithTitle}
                                          </li>
                                        ))}
                                    </ul>
                                  </div>
                                )}

                                {/* Vocabulary List if configured */}
                                {task.vocabularyList && task.vocabularyList.length > 0 && (
                                  <div className="bg-[#F4F7FB] rounded-xl p-3.5 space-y-1.5">
                                    <span className="text-xs font-semibold text-[#0B1F3A] block">
                                      Daftar Kosakata Target:
                                    </span>
                                    <p className="text-xs sm:text-sm text-[#163B64]">
                                      {task.vocabularyList.join(' · ')}
                                    </p>
                                  </div>
                                )}

                                {submission?.submissionMeta &&
                                  (formatMurojaahSummary(task, submission.submissionMeta) ||
                                    formatQuranLogSummary(submission.submissionMeta)) && (
                                    <div className="text-xs text-[#0B1F3A] bg-[#F4F7FB] rounded-xl px-3.5 py-2.5 space-y-1">
                                      {formatMurojaahSummary(task, submission.submissionMeta) && (
                                        <p>
                                          <strong className="text-[#163B64]">Bagian Dimurojaah:</strong>{' '}
                                          {formatMurojaahSummary(task, submission.submissionMeta)}
                                        </p>
                                      )}
                                      {formatQuranLogSummary(submission.submissionMeta) && (
                                        <p>
                                          <strong className="text-[#163B64]">Catatan Al-Qur&apos;an:</strong>{' '}
                                          {formatQuranLogSummary(submission.submissionMeta)}
                                        </p>
                                      )}
                                    </div>
                                  )}

                                {submission?.adminNote && (
                                  <p className="text-xs text-[#163B64] bg-[#E6EEF7]/60 rounded-xl px-3.5 py-2">
                                    Catatan Admin: {submission.adminNote}
                                  </p>
                                )}

                                <EvidenceCapture
                                  task={task}
                                  submission={submission}
                                  settings={data.settings}
                                  canEdit={canEdit}
                                  lockReason={lockReason}
                                  onSaved={loadJournal}
                                />
                              </article>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </>
                )}
              </div>
            )}

            {/* TAB 3: LAPORAN KESELURUHAN PERIODE & HARIAN */}
            {tab === 'report' && (
              <div className="space-y-6">
                <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-5 sm:p-6 shadow-xs space-y-5">
                  <div>
                    <h2 className="text-lg font-bold text-[#0B1F3A]">
                      Laporan Perkembangan Periode: {data.period?.name || '-'}
                    </h2>
                    <p className="text-xs text-[#163B64]/75 mt-0.5">
                      Dihitung khusus dari tugas yang dibagikan kepada {data.student.className}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                    <div className="p-3.5 rounded-xl bg-[#F4F7FB]">
                      <span className="text-xs text-[#163B64]/70 block">Total Hari Aktif</span>
                      <span className="text-xl font-bold font-mono-num text-[#0B1F3A] mt-0.5 block">
                        {data.periodSummary.totalDays} hari
                      </span>
                    </div>
                    <div className="p-3.5 rounded-xl bg-[#F4F7FB]">
                      <span className="text-xs text-[#163B64]/70 block">Tugas Dibagikan</span>
                      <span className="text-xl font-bold font-mono-num text-[#0B1F3A] mt-0.5 block">
                        {data.periodSummary.totalAssignedTasks}
                      </span>
                    </div>
                    <div className="p-3.5 rounded-xl bg-[#F4F7FB]">
                      <span className="text-xs text-[#163B64]/70 block">Selesai / Belum</span>
                      <span className="text-xl font-bold font-mono-num text-[#0B1F3A] mt-0.5 block">
                        {data.periodSummary.completedTasks} / {data.periodSummary.pendingTasks}
                      </span>
                    </div>
                    <div className="p-3.5 rounded-xl bg-[#F4F7FB]">
                      <span className="text-xs text-[#163B64]/70 block">Rata-rata Harian</span>
                      <span className="text-xl font-bold font-mono-num text-[#2878B9] mt-0.5 block">
                        {data.periodSummary.averageDailyProgress}%
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-[#0B1F3A]/8">
                    <div>
                      <span className="text-xs text-[#163B64]/70 block">Progres Keseluruhan</span>
                      <span className="text-2xl font-bold font-mono-num text-[#2878B9]">
                        {data.periodSummary.completionPercent}%
                      </span>
                    </div>
                    <div>
                      <span className="text-xs text-[#163B64]/70 block">Total Bonus</span>
                      <span className="text-2xl font-bold font-mono-num text-[#2878B9]">
                        +{data.periodSummary.totalBonus} poin
                      </span>
                    </div>
                    <div>
                      <span className="text-xs text-[#163B64]/70 block">Skor Prestasi</span>
                      <span className="text-2xl font-bold font-mono-num text-[#0B1F3A]">
                        {data.periodSummary.achievementScore} poin
                      </span>
                    </div>
                  </div>
                </div>

                {/* Daily Progress Chart */}
                <DailyProgressBarChart
                  data={data.dailyProgressList.map((d) => ({
                    label: `Hari ${d.dayNumber}`,
                    taskDate: d.taskDate,
                    avgProgress: d.completionPercent,
                  }))}
                  title="Grafik Perkembangan Harian Ananda"
                  subtitle="Persentase penyelesaian tugas dari awal hingga akhir periode"
                />

                {/* Activity Calendar / Daily Breakdown Table */}
                <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 overflow-hidden shadow-xs">
                  <div className="px-5 py-4 border-b border-[#0B1F3A]/8 flex items-center gap-2">
                    <Award className="w-4 h-4 text-[#2878B9]" />
                    <h3 className="text-base font-semibold text-[#0B1F3A]">Kalender & Rincian Harian</h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-[#F4F7FB] border-b border-[#0B1F3A]/10 text-xs font-semibold text-[#163B64]">
                          <th className="py-3 px-4">Hari</th>
                          <th className="py-3 px-4">Tanggal</th>
                          <th className="py-3 px-4 text-right">Tugas Selesai</th>
                          <th className="py-3 px-4 text-right">Progres</th>
                          <th className="py-3 px-4 text-right">Bonus</th>
                          <th className="py-3 px-4 text-right">Skor Prestasi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#0B1F3A]/8 text-sm">
                        {data.dailyProgressList.map((d) => (
                          <tr key={d.id} className="hover:bg-[#F4F7FB]/70">
                            <td className="py-3 px-4 font-semibold text-[#0B1F3A]">Hari ke-{d.dayNumber}</td>
                            <td className="py-3 px-4 font-mono-num text-[#163B64]">{d.taskDate}</td>
                            <td className="py-3 px-4 text-right font-mono-num">
                              {d.completedTasks}/{d.totalTasks}
                            </td>
                            <td className="py-3 px-4 text-right font-mono-num text-[#2878B9] font-semibold">
                              {d.completionPercent}%
                            </td>
                            <td className="py-3 px-4 text-right font-mono-num text-[#2878B9]">
                              +{d.bonusPoints}
                            </td>
                            <td className="py-3 px-4 text-right font-mono-num font-bold text-[#0B1F3A]">
                              {d.achievementScore}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: LEADERBOARD */}
            {tab === 'leaderboard' && (
              <LeaderboardView
                classes={classes}
                defaultPeriodId={data.period?.id || ''}
                authRole="parent"
                highlightStudentId={data.student.id}
              />
            )}

            {/* TAB 5: RIWAYAT PENGUMPULAN */}
            {tab === 'history' && (
              <div className="space-y-4">
                <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-5 shadow-xs">
                  <h2 className="text-lg font-bold text-[#0B1F3A]">Riwayat Pengumpulan & Perubahan</h2>
                  <p className="text-xs text-[#163B64]/75 mt-0.5">
                    Catatan lengkap setiap pengiriman, pembaruan, verifikasi, dan penghapusan tugas
                  </p>

                  {data.history.length === 0 ? (
                    <p className="text-sm text-[#163B64]/70 py-8 text-center">
                      Belum ada riwayat pengumpulan pada periode ini.
                    </p>
                  ) : (
                    <div className="mt-4 divide-y divide-[#0B1F3A]/8">
                      {data.history.map((h) => (
                        <div key={h.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <p className="text-sm font-semibold text-[#0B1F3A]">{h.taskTitle || 'Tugas'}</p>
                            <p className="text-xs text-[#163B64]/75 mt-0.5">
                              Aksi: {h.action} · {h.note}
                              {h.newRealization !== null ? ` · Realisasi: ${h.newRealization}` : ''}
                            </p>
                          </div>
                          <span className="text-xs font-mono-num text-[#163B64]/65 shrink-0">
                            {new Date(h.createdAt).toLocaleString('id-ID')}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Active Evidence Gallery for Student */}
                <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-5 shadow-xs space-y-4">
                  <h3 className="text-base font-bold text-[#0B1F3A]">Arsip Bukti Terkirim</h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {data.tasksByDay
                      .flatMap((d) => d.items)
                      .filter((i) => i.submission)
                      .map(({ task, submission }) => (
                        <div key={task.id} className="p-4 rounded-xl bg-[#F4F7FB] space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-[#0B1F3A] truncate">
                              {task.title}
                            </span>
                            <span className="text-xs font-mono-num text-[#2878B9] shrink-0">
                              Skor {submission!.totalScore}%
                            </span>
                          </div>
                          <p className="text-xs text-[#163B64]/80 font-mono-num">
                            Target: {submission!.targetValue} {task.targetUnit} · Realisasi: {submission!.realizationValue} {task.targetUnit}
                          </p>
                          {submission!.textResponse && (
                            <p className="text-xs text-[#0B1F3A] bg-white rounded-lg p-2.5 border border-[#0B1F3A]/8">
                              {submission!.textResponse}
                            </p>
                          )}
                          {submission!.videoUrl && (
                            <a
                              href={submission!.videoUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs text-[#2878B9] font-medium hover:underline block truncate"
                            >
                              {submission!.videoUrl}
                            </a>
                          )}
                          {submission!.evidenceKey && (
                            <ProtectedMedia
                              fileKey={submission!.evidenceKey}
                              mimeType={submission!.evidenceMime}
                              authRole="parent"
                              alt={task.title}
                            />
                          )}
                        </div>
                      ))}
                  </div>
                </div>
              </div>
            )}
          </>
        ) : null}
      </main>

      {/* Mobile Bottom Tab Bar (<= 15% viewport height, >=44px hitboxes) */}
      <nav
        aria-label="Navigasi Orang Tua"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#0B1F3A]/10"
      >
        <div className="grid grid-cols-5 h-16">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                  active ? 'text-[#0B1F3A] font-semibold' : 'text-[#163B64]/65'
                }`}
              >
                <Icon className={`w-5 h-5 ${active ? 'text-[#2878B9]' : ''}`} />
                <span className="text-[10px] leading-tight">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
