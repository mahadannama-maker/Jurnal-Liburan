import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  CalendarRange,
  ClipboardList,
  FileBarChart2,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import {
  ClassComparisonChart,
  DailyProgressBarChart,
  MultiPeriodTrendChart,
  TaskCompletionBreakdown,
} from '../components/Charts.tsx';
import { LeaderboardView } from '../components/LeaderboardView.tsx';
import { useToast } from '../components/Toast.tsx';
import { apiFetch, setAdminToken } from '../lib/api.ts';
import { signOutAdmin } from '../lib/firebase.ts';
import type {
  AdminDashboardData,
  AppSettings,
  ClassItem,
  HolidayPeriod,
  Student,
} from '../types/domain.ts';
import { MonitoringSection, SettingsSection } from './admin/AdminMonitoringReportsSettings.tsx';
import { ClassesSection, PeriodsSection, StudentsSection } from './admin/AdminPeriodsClassesStudents.tsx';
import { TasksSection } from './admin/AdminTasksManager.tsx';

type AdminMenu =
  | 'dashboard'
  | 'periods'
  | 'students'
  | 'classes'
  | 'tasks'
  | 'monitoring'
  | 'reports'
  | 'leaderboard'
  | 'settings';

interface AdminPortalPageProps {
  settings: AppSettings;
  adminUser: { email: string; displayName: string; mode: 'firebase' | 'passcode' };
  onExitAdmin: () => void;
  onSettingsUpdated: () => void;
}

export function AdminPortalPage({
  settings,
  adminUser,
  onExitAdmin,
  onSettingsUpdated,
}: AdminPortalPageProps) {
  const { showToast } = useToast();
  const [menu, setMenu] = useState<AdminMenu>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [periods, setPeriods] = useState<HolidayPeriod[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [dashPeriodId, setDashPeriodId] = useState(settings.activePeriodId || '');
  const [dashClassId, setDashClassId] = useState('');
  const [dashboard, setDashboard] = useState<AdminDashboardData | null>(null);
  const [loadingDash, setLoadingDash] = useState(true);

  const loadCoreData = useCallback(async () => {
    try {
      const [pRes, cRes, sRes] = await Promise.all([
        apiFetch<{ periods: HolidayPeriod[] }>('/api/admin/periods', { authRole: 'admin' }),
        apiFetch<{ classes: ClassItem[] }>('/api/admin/classes', { authRole: 'admin' }),
        apiFetch<{ students: Student[] }>('/api/admin/students', { authRole: 'admin' }),
      ]);
      setPeriods(pRes.periods);
      setClasses(cRes.classes);
      setStudents(sRes.students);
      if (!dashPeriodId && (settings.activePeriodId || pRes.periods[0]?.id)) {
        setDashPeriodId(settings.activePeriodId || pRes.periods[0]?.id || '');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat data master admin.', 'error');
    }
  }, [dashPeriodId, settings.activePeriodId, showToast]);

  const loadDashboard = useCallback(async () => {
    setLoadingDash(true);
    try {
      const qs = new URLSearchParams();
      if (dashPeriodId) qs.set('periodId', dashPeriodId);
      if (dashClassId) qs.set('classId', dashClassId);
      const res = await apiFetch<AdminDashboardData>(`/api/admin/dashboard?${qs.toString()}`, {
        authRole: 'admin',
      });
      setDashboard(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat statistik dashboard.', 'error');
    } finally {
      setLoadingDash(false);
    }
  }, [dashPeriodId, dashClassId, showToast]);

  useEffect(() => {
    loadCoreData();
  }, [loadCoreData]);

  useEffect(() => {
    if (menu === 'dashboard') {
      loadDashboard();
    }
  }, [menu, loadDashboard]);

  async function handleLogout() {
    setAdminToken(null);
    await signOutAdmin().catch(() => {});
    onExitAdmin();
  }

  const sidebarItems: Array<{ id: AdminMenu; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'periods', label: 'Periode Liburan', icon: CalendarRange },
    { id: 'students', label: 'Data Santri', icon: Users },
    { id: 'classes', label: 'Data Kelas', icon: GraduationCap },
    { id: 'tasks', label: 'Manajemen Tugas', icon: ClipboardList },
    { id: 'monitoring', label: 'Monitoring Jurnal', icon: BarChart3 },
    { id: 'reports', label: 'Laporan', icon: FileBarChart2 },
    { id: 'leaderboard', label: 'Leaderboard', icon: Trophy },
    { id: 'settings', label: 'Pengaturan', icon: Settings },
  ];

  const logoSrc = settings.logoUrl || '/src/assets/images/mahad_logo_emblem_1797348313136.jpg';

  function SidebarContent() {
    return (
      <div className="h-full flex flex-col bg-[#0B1F3A] text-white">
        <div className="px-5 py-5 border-b border-white/10 flex items-center gap-3">
          <img
            src={logoSrc}
            alt="Logo"
            referrerPolicy="no-referrer"
            className="w-9 h-9 rounded-lg object-cover bg-white shrink-0"
          />
          <div className="min-w-0">
            <span className="block text-sm font-bold truncate">{settings.institutionName}</span>
            <span className="block text-[11px] text-sky-200 truncate">Portal Pengelola</span>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {sidebarItems.map((item) => {
            const Icon = item.icon;
            const active = menu === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setMenu(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#2878B9] text-white font-semibold'
                    : 'text-white/80 hover:bg-[#163B64] hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-3">
          <div className="text-xs text-white/75 truncate">
            <strong className="text-white block truncate">{adminUser.displayName}</strong>
            <span className="truncate block">{adminUser.email}</span>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full min-h-[42px] flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Keluar ke Halaman Utama</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F4F7FB] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[260px] shrink-0 sticky top-0 h-screen">
        <SidebarContent />
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="w-64 h-full shadow-2xl">
            <SidebarContent />
          </div>
          <button
            type="button"
            aria-label="Tutup menu"
            onClick={() => setMobileMenuOpen(false)}
            className="flex-1 bg-[#0B1F3A]/50 backdrop-blur-xs"
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 bg-white border-b border-[#0B1F3A]/10 h-16 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Buka navigasi admin"
              className="lg:hidden min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-[#0B1F3A] hover:bg-[#F4F7FB] cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <span className="text-sm sm:text-base font-bold text-[#0B1F3A] truncate">
              {sidebarItems.find((i) => i.id === menu)?.label}
            </span>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#0B1F3A]/15 text-xs font-semibold text-[#0B1F3A] hover:bg-[#F4F7FB] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Halaman Orang Tua
          </button>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {/* 1. DASHBOARD ADMIN */}
          {menu === 'dashboard' && (
            <div className="space-y-6">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                  <h1 className="text-xl sm:text-2xl font-bold text-[#0B1F3A]">
                    Dashboard Admin {settings.institutionName}
                  </h1>
                  <p className="text-xs sm:text-sm text-[#163B64]/75">
                    Ringkasan aktivitas jurnal liburan santri, ketuntasan tugas, dan capaian prestasi
                  </p>
                </div>

                <div className="flex flex-wrap gap-3">
                  <select
                    value={dashPeriodId}
                    onChange={(e) => setDashPeriodId(e.target.value)}
                    className="h-11 rounded-xl border border-[#0B1F3A]/15 px-3 text-sm bg-white min-w-[180px]"
                  >
                    {periods.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={dashClassId}
                    onChange={(e) => setDashClassId(e.target.value)}
                    className="h-11 rounded-xl border border-[#0B1F3A]/15 px-3 text-sm bg-white min-w-[150px]"
                  >
                    <option value="">Semua Kelas</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {loadingDash || !dashboard ? (
                <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <div key={i} className="h-24 rounded-2xl bg-white border border-[#0B1F3A]/8 animate-pulse" />
                  ))}
                </div>
              ) : (
                <>
                  {/* 10 Required KPI Cards */}
                  <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
                    <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-4 shadow-xs">
                      <span className="text-xs text-[#163B64]/70 block">Total Santri</span>
                      <span className="text-2xl font-bold font-mono-num text-[#0B1F3A] mt-1 block">
                        {dashboard.summary.totalStudents}
                      </span>
                    </div>
                    <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-4 shadow-xs">
                      <span className="text-xs text-[#163B64]/70 block">Total Kelas</span>
                      <span className="text-2xl font-bold font-mono-num text-[#0B1F3A] mt-1 block">
                        {dashboard.summary.totalClasses}
                      </span>
                    </div>
                    <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-4 shadow-xs">
                      <span className="text-xs text-[#163B64]/70 block">Total Periode</span>
                      <span className="text-2xl font-bold font-mono-num text-[#0B1F3A] mt-1 block">
                        {dashboard.summary.totalPeriods}
                      </span>
                    </div>
                    <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-4 shadow-xs">
                      <span className="text-xs text-[#163B64]/70 block">Periode Aktif</span>
                      <span className="text-sm font-bold text-[#2878B9] mt-1.5 block truncate">
                        {dashboard.summary.activePeriodName}
                      </span>
                    </div>
                    <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-4 shadow-xs">
                      <span className="text-xs text-[#163B64]/70 block">Total Tugas</span>
                      <span className="text-2xl font-bold font-mono-num text-[#0B1F3A] mt-1 block">
                        {dashboard.summary.totalTasks}
                      </span>
                    </div>
                    <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-4 shadow-xs">
                      <span className="text-xs text-[#163B64]/70 block">Tugas Selesai</span>
                      <span className="text-2xl font-bold font-mono-num text-emerald-700 mt-1 block">
                        {dashboard.summary.completedSubmissions}
                      </span>
                    </div>
                    <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-4 shadow-xs">
                      <span className="text-xs text-[#163B64]/70 block">Tugas Belum Selesai</span>
                      <span className="text-2xl font-bold font-mono-num text-amber-700 mt-1 block">
                        {dashboard.summary.incompleteTasks}
                      </span>
                    </div>
                    <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-4 shadow-xs">
                      <span className="text-xs text-[#163B64]/70 block">Rata-rata Progres</span>
                      <span className="text-2xl font-bold font-mono-num text-[#2878B9] mt-1 block">
                        {dashboard.summary.averageProgress}%
                      </span>
                    </div>
                    <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-4 shadow-xs">
                      <span className="text-xs text-[#163B64]/70 block">Santri Sudah Memulai</span>
                      <span className="text-2xl font-bold font-mono-num text-[#0B1F3A] mt-1 block">
                        {dashboard.summary.startedStudentsCount}
                      </span>
                    </div>
                    <div className="bg-[#0B1F3A] text-white rounded-2xl p-4 shadow-xs">
                      <span className="text-xs text-sky-200 block">Skor Tertinggi</span>
                      {dashboard.summary.topStudent ? (
                        <>
                          <span className="text-sm font-bold mt-1 block truncate">
                            {dashboard.summary.topStudent.fullName}
                          </span>
                          <span className="text-xs text-sky-200 font-mono-num block mt-0.5">
                            {dashboard.summary.topStudent.className} · {dashboard.summary.topStudent.achievementScore} poin
                          </span>
                        </>
                      ) : (
                        <span className="text-sm text-white/70 mt-1 block">Belum ada skor</span>
                      )}
                    </div>
                  </div>

                  {/* 4 Required Charts */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <DailyProgressBarChart data={dashboard.dailyChart} />
                    <ClassComparisonChart data={dashboard.classChart} />
                    <TaskCompletionBreakdown
                      completed={dashboard.summary.completedSubmissions}
                      incomplete={dashboard.summary.incompleteTasks}
                    />
                    <MultiPeriodTrendChart data={dashboard.periodChart} />
                  </div>
                </>
              )}
            </div>
          )}

          {/* 2. PERIODE LIBURAN */}
          {menu === 'periods' && (
            <PeriodsSection
              periods={periods}
              onRefresh={() => {
                loadCoreData();
                onSettingsUpdated();
              }}
            />
          )}

          {/* 3. DATA SANTRI */}
          {menu === 'students' && (
            <StudentsSection
              students={students}
              classes={classes}
              onRefresh={() => {
                loadCoreData();
                onSettingsUpdated();
              }}
            />
          )}

          {/* 4. DATA KELAS */}
          {menu === 'classes' && (
            <ClassesSection
              classes={classes}
              onRefresh={() => {
                loadCoreData();
                onSettingsUpdated();
              }}
            />
          )}

          {/* 5. MANAJEMEN TUGAS */}
          {menu === 'tasks' && (
            <TasksSection
              periods={periods}
              classes={classes}
              activePeriodId={settings.activePeriodId || periods[0]?.id || ''}
            />
          )}

          {/* 6. MONITORING JURNAL */}
          {menu === 'monitoring' && (
            <MonitoringSection periods={periods} classes={classes} settings={settings} />
          )}

          {/* 7. LAPORAN */}
          {menu === 'reports' && (
            <div className="space-y-6">
              <MonitoringSection
                periods={periods}
                classes={classes}
                settings={settings}
                title="Laporan Perkembangan Periode"
                subtitle="Rekapitulasi nilai dasar, bonus, progres penyelesaian, dan ekspor CSV / Excel / PDF"
              />
              {dashboard && <MultiPeriodTrendChart data={dashboard.periodChart} />}
            </div>
          )}

          {/* 8. LEADERBOARD */}
          {menu === 'leaderboard' && (
            <LeaderboardView
              classes={classes}
              defaultPeriodId={settings.activePeriodId || periods[0]?.id || ''}
              authRole="admin"
            />
          )}

          {/* 9. PENGATURAN */}
          {menu === 'settings' && (
            <SettingsSection
              periods={periods}
              onSaved={() => {
                loadCoreData();
                onSettingsUpdated();
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}
