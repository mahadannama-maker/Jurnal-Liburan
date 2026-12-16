import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Plus,
  Search,
  Upload,
  XCircle,
} from 'lucide-react';
import { Modal } from '../../components/Modal.tsx';
import { ProtectedMedia } from '../../components/ProtectedMedia.tsx';
import { useToast } from '../../components/Toast.tsx';
import { formatMurojaahSummary, formatQuranLogSummary } from '../../data/quranSurahs.ts';
import { apiFetch, downloadProtectedFile } from '../../lib/api.ts';
import { exportMonitoringPdf } from '../../lib/pdfExport.ts';
import type {
  AdminProfile,
  AppSettings,
  ClassItem,
  HolidayPeriod,
  HolidayTask,
  MonitoringRow,
  SubmissionHistoryItem,
  SubmissionMethod,
  TaskSubmission,
} from '../../types/domain.ts';

// -----------------------------------------------------------------------------
// MONITORING JURNAL & LAPORAN SECTION
// -----------------------------------------------------------------------------
export function MonitoringSection({
  periods,
  classes,
  settings,
  title = 'Monitoring Jurnal Santri',
  subtitle = 'Pantau perkembangan seluruh santri, verifikasi bukti tugas, dan ekspor laporan',
}: {
  periods: HolidayPeriod[];
  classes: ClassItem[];
  settings: AppSettings;
  title?: string;
  subtitle?: string;
}) {
  const { showToast } = useToast();
  const [periodId, setPeriodId] = useState(settings.activePeriodId || periods[0]?.id || '');
  const [classId, setClassId] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<MonitoringRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [detailStudentId, setDetailStudentId] = useState<string | null>(null);
  const [detailData, setDetailData] = useState<{
    student: { id: string; fullName: string; className: string };
    summary: {
      completionPercent: number;
      totalBonus: number;
      achievementScore: number;
      completedTasks: number;
      totalAssignedTasks: number;
    };
    items: Array<{ task: HolidayTask; submission: TaskSubmission | null }>;
    history: SubmissionHistoryItem[];
  } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [verifyNotes, setVerifyNotes] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!periodId && (settings.activePeriodId || periods[0]?.id)) {
      setPeriodId(settings.activePeriodId || periods[0]?.id || '');
    }
  }, [settings.activePeriodId, periods, periodId]);

  async function loadMonitoring() {
    if (!periodId) {
      setRows([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const qs = new URLSearchParams({ periodId });
      if (classId) qs.set('classId', classId);
      if (dateFilter) qs.set('date', dateFilter);
      if (search.trim()) qs.set('search', search.trim());

      const res = await apiFetch<{ rows: MonitoringRow[] }>(`/api/admin/monitoring?${qs.toString()}`, {
        authRole: 'admin',
      });
      setRows(res.rows);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat data monitoring.', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadMonitoring();
  }, [periodId, classId, dateFilter, search]);

  async function openStudentDetail(studentId: string) {
    setDetailStudentId(studentId);
    setDetailLoading(true);
    try {
      const qs = periodId ? `?periodId=${encodeURIComponent(periodId)}` : '';
      const res = await apiFetch<NonNullable<typeof detailData>>(
        `/api/admin/monitoring/student/${encodeURIComponent(studentId)}${qs}`,
        { authRole: 'admin' },
      );
      setDetailData(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat detail jurnal santri.', 'error');
      setDetailStudentId(null);
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleVerify(submissionId: string, status: 'approved' | 'rejected') {
    try {
      await apiFetch(`/api/admin/submissions/${encodeURIComponent(submissionId)}/verify`, {
        method: 'PATCH',
        authRole: 'admin',
        body: JSON.stringify({ status, adminNote: verifyNotes[submissionId] || '' }),
      });
      showToast(status === 'approved' ? 'Pengumpulan disetujui dan skor diperbarui.' : 'Pengumpulan ditolak untuk perbaikan.');
      if (detailStudentId) await openStudentDetail(detailStudentId);
      loadMonitoring();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memverifikasi pengumpulan.', 'error');
    }
  }

  function handleExport(format: 'csv' | 'xlsx' | 'pdf') {
    const periodName = periods.find((p) => p.id === periodId)?.name || 'Periode';
    if (format === 'pdf') {
      exportMonitoringPdf(rows, periodName, settings.institutionName);
      return;
    }
    const qs = new URLSearchParams({ format, periodId });
    if (classId) qs.set('classId', classId);
    if (dateFilter) qs.set('date', dateFilter);
    if (search.trim()) qs.set('search', search.trim());
    downloadProtectedFile(
      `/api/admin/monitoring/export?${qs.toString()}`,
      `laporan_monitoring_mahad_annama.${format}`,
    ).catch((err) => showToast(err instanceof Error ? err.message : 'Gagal mengekspor laporan.', 'error'));
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A]">{title}</h2>
          <p className="text-xs sm:text-sm text-[#163B64]/75">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#0B1F3A]/15 bg-white text-xs font-semibold text-[#0B1F3A] hover:bg-[#F4F7FB] cursor-pointer"
          >
            <Download className="w-4 h-4 text-[#2878B9]" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => handleExport('xlsx')}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#0B1F3A]/15 bg-white text-xs font-semibold text-[#0B1F3A] hover:bg-[#F4F7FB] cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
            <span>Export Excel</span>
          </button>
          <button
            type="button"
            onClick={() => handleExport('pdf')}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0B1F3A] text-white text-xs font-semibold hover:bg-[#163B64] cursor-pointer"
          >
            <FileText className="w-4 h-4" />
            <span>Export PDF</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-[#0B1F3A]/10 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 shadow-xs">
        <div>
          <label className="block text-xs font-medium text-[#163B64] mb-1">Periode</label>
          <select
            value={periodId}
            onChange={(e) => setPeriodId(e.target.value)}
            className="w-full h-11 rounded-xl border border-[#0B1F3A]/15 px-3 text-sm bg-white"
          >
            {periods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-[#163B64] mb-1">Tanggal</label>
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="w-full h-11 rounded-xl border border-[#0B1F3A]/15 px-3 text-sm bg-white"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#163B64] mb-1">Kelas</label>
          <select
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
            className="w-full h-11 rounded-xl border border-[#0B1F3A]/15 px-3 text-sm bg-white"
          >
            <option value="">Semua Kelas</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-[#163B64] mb-1">Cari Nama</label>
          <div className="relative">
            <Search className="w-4 h-4 text-[#163B64]/50 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Nama santri..."
              className="w-full h-11 rounded-xl border border-[#0B1F3A]/15 pl-9 pr-3 text-sm"
            />
          </div>
        </div>
      </div>

      {/* Monitoring Table */}
      <div className="bg-white rounded-2xl border border-[#0B1F3A]/10 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F4F7FB] border-b border-[#0B1F3A]/10 text-xs font-semibold text-[#163B64]">
                <th className="py-3 px-4 w-12">No</th>
                <th className="py-3 px-4">Nama Santri</th>
                <th className="py-3 px-4">Kelas</th>
                <th className="py-3 px-4 text-right">Progres Hari Ini</th>
                <th className="py-3 px-4 text-right">Progres Periode</th>
                <th className="py-3 px-4 text-right">Bonus</th>
                <th className="py-3 px-4 text-right">Skor Prestasi</th>
                <th className="py-3 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#0B1F3A]/8 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-[#163B64]/70">
                    Memuat data monitoring...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-[#163B64]/70">
                    Tidak ada data santri pada filter ini.
                  </td>
                </tr>
              ) : (
                rows.map((r, idx) => (
                  <tr key={r.studentId} className="hover:bg-[#F4F7FB]/80">
                    <td className="py-3 px-4 font-mono-num text-[#163B64]">{idx + 1}</td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => openStudentDetail(r.studentId)}
                        className="font-semibold text-[#2878B9] hover:text-[#0B1F3A] hover:underline text-left cursor-pointer"
                      >
                        {r.fullName}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-[#163B64]">{r.className}</td>
                    <td className="py-3 px-4 text-right font-mono-num">{r.todayProgress}%</td>
                    <td className="py-3 px-4 text-right font-mono-num font-semibold text-[#0B1F3A]">
                      {r.periodProgress}%
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-[#2878B9]">+{r.totalBonus}</td>
                    <td className="py-3 px-4 text-right font-mono-num font-bold text-[#0B1F3A]">
                      {r.achievementScore}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium">
                      <span
                        className={
                          r.statusLabel === 'Tuntas'
                            ? 'text-emerald-700'
                            : r.statusLabel === 'Menunggu Verifikasi'
                              ? 'text-amber-700'
                              : r.statusLabel === 'Aktif Berjalan'
                                ? 'text-[#2878B9]'
                                : 'text-slate-500'
                        }
                      >
                        {r.statusLabel}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Student Journal Detail Modal */}
      <Modal
        open={Boolean(detailStudentId)}
        title={detailData?.student.fullName || 'Detail Jurnal Santri'}
        subtitle={
          detailData
            ? `${detailData.student.className} · Progres ${detailData.summary.completionPercent}% · Skor Prestasi ${detailData.summary.achievementScore}`
            : ''
        }
        onClose={() => {
          setDetailStudentId(null);
          setDetailData(null);
        }}
        maxWidthClass="max-w-3xl"
      >
        {detailLoading || !detailData ? (
          <div className="py-8 text-center text-sm text-[#163B64]/75">Memuat rincian jurnal...</div>
        ) : (
          <div className="space-y-6">
            <div className="space-y-3">
              <h4 className="text-sm font-bold text-[#0B1F3A]">Daftar Tugas & Pengumpulan</h4>
              {detailData.items.map(({ task, submission }) => (
                <div
                  key={task.id}
                  className="p-4 rounded-xl border border-[#0B1F3A]/10 bg-[#F4F7FB]/50 space-y-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className="text-xs font-mono-num text-[#163B64]/75">
                        Hari {task.dayNumber} · {task.taskDate} · Target {task.minTarget} {task.targetUnit}
                      </span>
                      <h5 className="text-sm font-bold text-[#0B1F3A]">{task.title}</h5>
                    </div>
                    {submission ? (
                      <span className="text-xs font-mono-num font-semibold text-[#2878B9]">
                        Realisasi: {submission.realizationValue} {task.targetUnit} · Skor: {submission.totalScore}% (Bonus +{submission.bonusScore})
                      </span>
                    ) : (
                      <span className="text-xs text-slate-500">Belum dikumpulkan</span>
                    )}
                  </div>

                  {submission && (
                    <div className="space-y-2.5 pt-2 border-t border-[#0B1F3A]/8">
                      <p className="text-xs text-[#163B64]/75 font-mono-num">
                        Dikirim: {new Date(submission.submittedAt).toLocaleString('id-ID')} · Status:{' '}
                        {submission.verificationStatus}
                      </p>

                      {submission.submissionMeta && (
                        <div className="text-xs text-[#0B1F3A] bg-white rounded-lg p-2.5 border border-[#0B1F3A]/8 space-y-1">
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

                      {submission.textResponse && (
                        <p className="text-xs text-[#0B1F3A] bg-white rounded-lg p-2.5 border border-[#0B1F3A]/8">
                          {submission.textResponse}
                        </p>
                      )}

                      {submission.videoUrl && (
                        <a
                          href={submission.videoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-medium text-[#2878B9] hover:underline block"
                        >
                          Tautan Video: {submission.videoUrl}
                        </a>
                      )}

                      {submission.evidenceKey && (
                        <ProtectedMedia
                          fileKey={submission.evidenceKey}
                          mimeType={submission.evidenceMime}
                          authRole="admin"
                          alt={task.title}
                        />
                      )}

                      {(task.requiresVerification || submission.verificationStatus === 'pending') && (
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-2">
                          <input
                            type="text"
                            value={verifyNotes[submission.id] ?? submission.adminNote ?? ''}
                            onChange={(e) =>
                              setVerifyNotes((prev) => ({ ...prev, [submission.id]: e.target.value }))
                            }
                            placeholder="Catatan verifikasi admin (opsional)"
                            className="flex-1 h-9 rounded-lg border border-[#0B1F3A]/15 px-3 text-xs bg-white"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleVerify(submission.id, 'approved')}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Setujui</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleVerify(submission.id, 'rejected')}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Tolak</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {detailData.history.length > 0 && (
              <div className="space-y-2 pt-3 border-t border-[#0B1F3A]/10">
                <h4 className="text-sm font-bold text-[#0B1F3A]">Histori Perubahan</h4>
                <div className="divide-y divide-[#0B1F3A]/8 text-xs">
                  {detailData.history.map((h) => (
                    <div key={h.id} className="py-2 flex items-center justify-between gap-2">
                      <span>
                        <strong>{h.taskTitle}</strong> — {h.action} ({h.note})
                      </span>
                      <span className="font-mono-num text-[#163B64]/70 shrink-0">
                        {new Date(h.createdAt).toLocaleString('id-ID')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

// -----------------------------------------------------------------------------
// PENGATURAN ADMIN SECTION
// -----------------------------------------------------------------------------
export function SettingsSection({
  periods,
  onSaved,
}: {
  periods: HolidayPeriod[];
  onSaved: () => void;
}) {
  const { showToast } = useToast();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [admins, setAdmins] = useState<AdminProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminName, setNewAdminName] = useState('');

  async function loadSettings() {
    setLoading(true);
    try {
      const res = await apiFetch<{ settings: AppSettings; admins: AdminProfile[] }>('/api/admin/settings', {
        authRole: 'admin',
      });
      setSettings(res.settings);
      setAdmins(res.admins);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat pengaturan.', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadSettings();
  }, []);

  async function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !settings) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await apiFetch<{ url: string }>('/api/evidence/upload', {
          method: 'POST',
          authRole: 'admin',
          body: JSON.stringify({
            dataBase64: String(reader.result),
            mimeType: file.type || 'image/png',
            isPublicAsset: true,
          }),
        });
        setSettings({ ...settings, logoUrl: res.url });
        showToast('Logo berhasil diunggah. Klik Simpan Pengaturan untuk menerapkan.');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal mengunggah logo.', 'error');
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        authRole: 'admin',
        body: JSON.stringify(settings),
      });
      showToast('Seluruh pengaturan aplikasi berhasil disimpan.');
      onSaved();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleAddAdmin(e: React.FormEvent) {
    e.preventDefault();
    if (!newAdminEmail.trim() || !newAdminName.trim()) return;
    try {
      await apiFetch('/api/admin/admins', {
        method: 'POST',
        authRole: 'admin',
        body: JSON.stringify({ email: newAdminEmail.trim(), displayName: newAdminName.trim(), role: 'admin' }),
      });
      setNewAdminEmail('');
      setNewAdminName('');
      showToast('Admin baru berhasil ditambahkan.');
      loadSettings();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menambahkan admin.', 'error');
    }
  }

  async function toggleAdminStatus(a: AdminProfile) {
    try {
      await apiFetch(`/api/admin/admins/${a.id}`, {
        method: 'PATCH',
        authRole: 'admin',
        body: JSON.stringify({ isActive: !a.isActive }),
      });
      loadSettings();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengubah status admin.', 'error');
    }
  }

  if (loading || !settings) {
    return <div className="h-64 rounded-2xl bg-white border border-[#0B1F3A]/8 animate-pulse" />;
  }

  const allMethods: Array<{ key: SubmissionMethod; label: string }> = [
    { key: 'checklist', label: 'Checklist' },
    { key: 'photo', label: 'Foto' },
    { key: 'voice_note', label: 'Voice Note' },
    { key: 'video_url', label: 'URL Video' },
    { key: 'text', label: 'Input Teks' },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-[#0B1F3A]">Pengaturan Aplikasi & Kebijakan</h2>
        <p className="text-xs sm:text-sm text-[#163B64]/75">
          Konfigurasi identitas lembaga, aturan penilaian bonus, batas kompresi foto, leaderboard, dan akses admin
        </p>
      </div>

      <form onSubmit={handleSaveSettings} className="bg-white rounded-2xl border border-[#0B1F3A]/10 p-6 shadow-xs space-y-6">
        {/* Identitas & Logo */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Nama Aplikasi</label>
            <input
              type="text"
              value={settings.appName}
              onChange={(e) => setSettings({ ...settings, appName: e.target.value })}
              className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Nama Lembaga</label>
            <input
              type="text"
              value={settings.institutionName}
              onChange={(e) => setSettings({ ...settings, institutionName: e.target.value })}
              className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 rounded-xl bg-[#F4F7FB]">
          <img
            src={settings.logoUrl || '/src/assets/images/mahad_logo_emblem_1797348313136.jpg'}
            alt="Logo Aplikasi"
            referrerPolicy="no-referrer"
            className="w-16 h-16 rounded-xl object-cover border border-[#0B1F3A]/15 bg-white shrink-0"
          />
          <div className="flex-1 space-y-2">
            <label className="block text-xs font-semibold text-[#0B1F3A]">Logo Aplikasi (URL atau Unggah Baru)</label>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={settings.logoUrl}
                onChange={(e) => setSettings({ ...settings, logoUrl: e.target.value })}
                className="flex-1 min-w-[200px] h-10 rounded-xl border border-[#0B1F3A]/20 px-3 text-xs bg-white"
              />
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#163B64] text-white text-xs font-semibold cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>Unggah Logo</span>
                <input type="file" accept="image/*" className="hidden" onChange={handleLogoUpload} />
              </label>
            </div>
          </div>
        </div>

        {/* Kebijakan Penilaian & Login */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
              Periode Liburan Aktif
            </label>
            <select
              value={settings.activePeriodId || ''}
              onChange={(e) => setSettings({ ...settings, activePeriodId: e.target.value || null })}
              className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm bg-white"
            >
              <option value="">-- Otomatis (Status Aktif) --</option>
              {periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
              Nilai Bonus Default (Poin Persentase)
            </label>
            <input
              type="number"
              min={0}
              max={100}
              value={settings.defaultBonusPoints}
              onChange={(e) => setSettings({ ...settings, defaultBonusPoints: Number(e.target.value) })}
              className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Kebijakan Deadline</label>
            <select
              value={settings.deadlinePolicy}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  deadlinePolicy: e.target.value as AppSettings['deadlinePolicy'],
                })
              }
              className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm bg-white"
            >
              <option value="allow_edit_before_verify">Boleh edit sebelum diverifikasi admin</option>
              <option value="lock_after_deadline">Kunci pengumpulan setelah deadline</option>
              <option value="flexible">Fleksibel (selalu boleh perbaikan)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
              Batas Ukuran Foto (KB)
            </label>
            <input
              type="number"
              min={50}
              max={10240}
              value={settings.maxPhotoSizeKb}
              onChange={(e) => setSettings({ ...settings, maxPhotoSizeKb: Number(e.target.value) })}
              className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
              Kualitas Kompresi Foto (0.1 - 1.0)
            </label>
            <input
              type="number"
              min={0.1}
              max={1.0}
              step={0.05}
              value={settings.photoCompressionQuality}
              onChange={(e) =>
                setSettings({ ...settings, photoCompressionQuality: Number(e.target.value) })
              }
              className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
              Format Nama di Leaderboard
            </label>
            <select
              value={settings.leaderboardNameFormat}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  leaderboardNameFormat: e.target.value as 'full' | 'abbreviated',
                })
              }
              className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm bg-white"
            >
              <option value="full">Nama Lengkap (Ahmad Fauzan)</option>
              <option value="abbreviated">Nama Disingkat (Ahmad F.)</option>
            </select>
          </div>
        </div>

        {/* Toggle Switches */}
        <div className="flex flex-wrap gap-6 pt-2">
          <label className="flex items-center gap-2.5 text-sm font-medium text-[#0B1F3A] cursor-pointer">
            <input
              type="checkbox"
              checked={settings.allowManualName}
              onChange={(e) => setSettings({ ...settings, allowManualName: e.target.checked })}
              className="w-4 h-4"
            />
            <span>Aktifkan Opsi &quot;Nama Lainnya&quot; (Manual) saat Login Orang Tua</span>
          </label>
          <label className="flex items-center gap-2.5 text-sm font-medium text-[#0B1F3A] cursor-pointer">
            <input
              type="checkbox"
              checked={settings.leaderboardEnabled}
              onChange={(e) => setSettings({ ...settings, leaderboardEnabled: e.target.checked })}
              className="w-4 h-4"
            />
            <span>Aktifkan Tampilan Leaderboard untuk Orang Tua</span>
          </label>
        </div>

        {/* Metode Pengumpulan */}
        <div className="space-y-2">
          <span className="block text-xs font-semibold text-[#0B1F3A]">
            Metode Pengumpulan yang Diaktifkan
          </span>
          <div className="flex flex-wrap gap-3">
            {allMethods.map((m) => {
              const checked = settings.allowedMethods.includes(m.key);
              return (
                <label
                  key={m.key}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[#0B1F3A]/15 text-xs font-medium cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        allowedMethods: e.target.checked
                          ? [...settings.allowedMethods, m.key]
                          : settings.allowedMethods.filter((k) => k !== m.key),
                      })
                    }
                  />
                  <span>{m.label}</span>
                </label>
              );
            })}
          </div>
        </div>

        <div className="pt-3 border-t border-[#0B1F3A]/10 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#0B1F3A] text-white text-sm font-semibold hover:bg-[#163B64] cursor-pointer"
          >
            {saving ? 'Menyimpan...' : 'Simpan Semua Pengaturan'}
          </button>
        </div>
      </form>

      {/* Admin Profiles Manager */}
      <div className="bg-white rounded-2xl border border-[#0B1F3A]/10 p-6 shadow-xs space-y-4">
        <div>
          <h3 className="text-base font-bold text-[#0B1F3A]">Daftar Akun Google Admin</h3>
          <p className="text-xs text-[#163B64]/75">
            Email yang terdaftar di sini dapat masuk ke Portal Admin menggunakan Google Sign-In
          </p>
        </div>

        <form onSubmit={handleAddAdmin} className="flex flex-col sm:flex-row gap-3">
          <input
            type="email"
            required
            value={newAdminEmail}
            onChange={(e) => setNewAdminEmail(e.target.value)}
            placeholder="email.ustadz@gmail.com"
            className="flex-1 h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm"
          />
          <input
            type="text"
            required
            value={newAdminName}
            onChange={(e) => setNewAdminName(e.target.value)}
            placeholder="Nama Pengelola"
            className="flex-1 h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm"
          />
          <button
            type="submit"
            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-xl bg-[#163B64] text-white text-sm font-semibold hover:bg-[#0B1F3A] cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Admin</span>
          </button>
        </form>

        <div className="divide-y divide-[#0B1F3A]/8 text-sm">
          {admins.map((a) => (
            <div key={a.id} className="py-3 flex items-center justify-between gap-3">
              <div>
                <p className="font-semibold text-[#0B1F3A]">{a.displayName}</p>
                <p className="text-xs text-[#163B64]/75 font-mono-num">
                  {a.email} · {a.role}
                </p>
              </div>
              <button
                type="button"
                onClick={() => toggleAdminStatus(a)}
                className="px-3 py-1.5 rounded-lg border border-[#0B1F3A]/15 text-xs font-medium hover:bg-[#F4F7FB] cursor-pointer"
              >
                {a.isActive ? 'Nonaktifkan' : 'Aktifkan'}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
