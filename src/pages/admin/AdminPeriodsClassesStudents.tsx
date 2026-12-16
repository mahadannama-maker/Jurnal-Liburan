import React, { useEffect, useState } from 'react';
import {
  Archive,
  ArrowRightLeft,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  Phone,
  Plus,
  Power,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { ConfirmDialog, Modal } from '../../components/Modal.tsx';
import { useToast } from '../../components/Toast.tsx';
import { apiFetch, downloadProtectedFile } from '../../lib/api.ts';
import type { ClassItem, HolidayPeriod, PeriodStatus, Student } from '../../types/domain.ts';

// -----------------------------------------------------------------------------
// 1. PERIODE LIBURAN SECTION
// -----------------------------------------------------------------------------
const STATUS_LABELS: Record<PeriodStatus, string> = {
  draft: 'Draft',
  active: 'Aktif',
  completed: 'Selesai',
  archived: 'Arsip',
};

export function PeriodsSection({
  periods,
  onRefresh,
}: {
  periods: HolidayPeriod[];
  onRefresh: () => void;
}) {
  const { showToast } = useToast();
  const [modalOpen, setModalOpen] = useState(false);
  const [detailPeriod, setDetailPeriod] = useState<HolidayPeriod | null>(null);
  const [editing, setEditing] = useState<HolidayPeriod | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<HolidayPeriod | null>(null);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState('');
  const [academicYear, setAcademicYear] = useState('2026/2027');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [description, setDescription] = useState('');
  const [bannerUrl, setBannerUrl] = useState('/src/assets/images/period_banner_ramadhan_1797348313601.jpg');
  const [status, setStatus] = useState<PeriodStatus>('draft');

  function openAdd() {
    setEditing(null);
    setName('');
    setAcademicYear('2026/2027');
    const today = new Date().toISOString().slice(0, 10);
    setStartDate(today);
    setEndDate(today);
    setDescription('');
    setBannerUrl('/src/assets/images/period_banner_ramadhan_1797348313601.jpg');
    setStatus('draft');
    setModalOpen(true);
  }

  function openEdit(p: HolidayPeriod) {
    setEditing(p);
    setName(p.name);
    setAcademicYear(p.academicYear);
    setStartDate(p.startDate);
    setEndDate(p.endDate);
    setDescription(p.description);
    setBannerUrl(p.bannerUrl);
    setStatus(p.status);
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await apiFetch(`/api/admin/periods/${editing.id}`, {
          method: 'PUT',
          authRole: 'admin',
          body: JSON.stringify({ name, academicYear, startDate, endDate, description, bannerUrl, status }),
        });
        showToast('Periode liburan berhasil diperbarui.');
      } else {
        await apiFetch('/api/admin/periods', {
          method: 'POST',
          authRole: 'admin',
          body: JSON.stringify({ name, academicYear, startDate, endDate, description, bannerUrl, status }),
        });
        showToast('Periode liburan baru berhasil ditambahkan.');
      }
      setModalOpen(false);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan periode.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(p: HolidayPeriod, nextStatus: PeriodStatus) {
    try {
      await apiFetch(`/api/admin/periods/${p.id}/status`, {
        method: 'PATCH',
        authRole: 'admin',
        body: JSON.stringify({ status: nextStatus }),
      });
      showToast(`Status periode "${p.name}" diubah menjadi ${STATUS_LABELS[nextStatus]}.`);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui status.', 'error');
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await apiFetch(`/api/admin/periods/${deleteTarget.id}`, {
        method: 'DELETE',
        authRole: 'admin',
      });
      showToast(`Periode "${deleteTarget.name}" telah dihapus.`, 'info');
      setDeleteTarget(null);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus periode.', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A]">Manajemen Periode Liburan</h2>
          <p className="text-xs sm:text-sm text-[#163B64]/75">
            Kelola periode liburan berulang tanpa menimpa arsip periode sebelumnya
          </p>
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0B1F3A] text-white text-sm font-semibold hover:bg-[#163B64] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Tambah Periode</span>
        </button>
      </div>

      {periods.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#0B1F3A]/10 p-10 text-center">
          <p className="text-sm text-[#163B64]/75">Belum ada periode liburan yang dibuat.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {periods.map((p) => (
            <div
              key={p.id}
              className="bg-white rounded-2xl border border-[#0B1F3A]/10 overflow-hidden shadow-xs flex flex-col"
            >
              <div className="relative h-36 bg-[#163B64]">
                <img
                  src={p.bannerUrl || '/src/assets/images/period_banner_ramadhan_1797348313601.jpg'}
                  alt={p.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover opacity-90"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0B1F3A]/85 via-[#0B1F3A]/30 to-transparent" />
                <div className="absolute bottom-3 left-4 right-4 text-white">
                  <p className="text-xs text-sky-200 font-mono-num">
                    {p.academicYear} · {p.startDate} s.d. {p.endDate} · Status: {STATUS_LABELS[p.status]}
                  </p>
                  <h3 className="text-base font-bold truncate mt-0.5">{p.name}</h3>
                </div>
              </div>

              <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                <p className="text-xs sm:text-sm text-[#163B64]/85 line-clamp-2">
                  {p.description || 'Tidak ada deskripsi tambahan.'}
                </p>

                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#0B1F3A]/8">
                  <button
                    type="button"
                    onClick={() => setDetailPeriod(p)}
                    className="px-3 py-2 rounded-lg text-xs font-semibold text-[#0B1F3A] bg-[#F4F7FB] hover:bg-[#E6EEF7] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Lihat Detail</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(p)}
                    className="px-3 py-2 rounded-lg text-xs font-semibold text-[#0B1F3A] bg-[#F4F7FB] hover:bg-[#E6EEF7] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                  {p.status !== 'active' ? (
                    <button
                      type="button"
                      onClick={() => changeStatus(p, 'active')}
                      className="px-3 py-2 rounded-lg text-xs font-semibold text-white bg-[#2878B9] hover:bg-[#163B64] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Aktifkan</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => changeStatus(p, 'completed')}
                      className="px-3 py-2 rounded-lg text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>Nonaktifkan</span>
                    </button>
                  )}
                  {p.status !== 'archived' && (
                    <button
                      type="button"
                      onClick={() => changeStatus(p, 'archived')}
                      className="px-3 py-2 rounded-lg text-xs font-semibold text-[#163B64] border border-[#0B1F3A]/15 hover:bg-[#F4F7FB] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      <span>Arsipkan</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(p)}
                    className="px-3 py-2 rounded-lg text-xs font-semibold text-red-700 hover:bg-red-50 inline-flex items-center gap-1.5 ml-auto cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus</span>
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add/Edit Period Modal */}
      <Modal
        open={modalOpen}
        title={editing ? 'Edit Periode Liburan' : 'Tambah Periode Liburan'}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Nama Periode</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Misal: Liburan Ramadhan 1448 H"
              className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Tahun Ajaran</label>
              <input
                type="text"
                required
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                placeholder="2026/2027"
                className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as PeriodStatus)}
                className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm bg-white"
              >
                <option value="draft">Draft</option>
                <option value="active">Aktif</option>
                <option value="completed">Selesai</option>
                <option value="archived">Arsip</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Tanggal Mulai</label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Tanggal Selesai</label>
              <input
                type="date"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Banner Periode</label>
            <select
              value={bannerUrl}
              onChange={(e) => setBannerUrl(e.target.value)}
              className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm bg-white mb-2"
            >
              <option value="/src/assets/images/period_banner_ramadhan_1797348313601.jpg">
                Halaman Ma&apos;had (Default)
              </option>
              <option value="/src/assets/images/period_banner_semester_1797348314971.jpg">
                Mushaf & Jurnal Belajar
              </option>
            </select>
            <input
              type="text"
              value={bannerUrl}
              onChange={(e) => setBannerUrl(e.target.value)}
              placeholder="Atau masukkan URL gambar banner"
              className="w-full h-10 rounded-xl border border-[#0B1F3A]/20 px-3 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Deskripsi</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-xl border border-[#0B1F3A]/20 p-3 text-sm"
            />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2.5 rounded-xl border border-[#0B1F3A]/15 text-sm font-medium cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-[#0B1F3A] text-white text-sm font-semibold hover:bg-[#163B64] cursor-pointer"
            >
              {saving ? 'Menyimpan...' : 'Simpan Periode'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Detail Period Modal */}
      <Modal
        open={Boolean(detailPeriod)}
        title={detailPeriod?.name || 'Detail Periode'}
        onClose={() => setDetailPeriod(null)}
      >
        {detailPeriod && (
          <div className="space-y-3 text-sm">
            <p>
              <span className="text-[#163B64]/70">Tahun Ajaran:</span>{' '}
              <strong className="font-mono-num">{detailPeriod.academicYear}</strong>
            </p>
            <p>
              <span className="text-[#163B64]/70">Rentang Tanggal:</span>{' '}
              <strong className="font-mono-num">
                {detailPeriod.startDate} s.d. {detailPeriod.endDate}
              </strong>
            </p>
            <p>
              <span className="text-[#163B64]/70">Status:</span>{' '}
              <strong>{STATUS_LABELS[detailPeriod.status]}</strong>
            </p>
            <p>
              <span className="text-[#163B64]/70">Jumlah Tugas Tersimpan:</span>{' '}
              <strong className="font-mono-num">{detailPeriod.taskCount ?? 0}</strong>
            </p>
            <p className="pt-2 border-t border-[#0B1F3A]/8 text-[#163B64]">
              {detailPeriod.description || 'Tidak ada deskripsi.'}
            </p>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Periode Liburan?"
        message={`Menghapus periode "${deleteTarget?.name}" akan menghapus seluruh tugas dan pengumpulan di dalamnya.`}
        loading={saving}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

// -----------------------------------------------------------------------------
// 2. DATA KELAS SECTION
// -----------------------------------------------------------------------------
export function ClassesSection({
  classes,
  onRefresh,
}: {
  classes: ClassItem[];
  onRefresh: () => void;
}) {
  const { showToast } = useToast();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ClassItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ClassItem | null>(null);
  const [name, setName] = useState('');
  const [sortOrder, setSortOrder] = useState(1);
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  useEffect(() => {
    const valid = new Set(classes.map((c) => c.id));
    setSelectedIds((prev) => prev.filter((id) => valid.has(id)));
  }, [classes]);

  const selectedSet = new Set(selectedIds);
  const allSelected = classes.length > 0 && selectedIds.length === classes.length;
  const someSelected = selectedIds.length > 0 && selectedIds.length < classes.length;

  function toggleSelectAll() {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(classes.map((c) => c.id));
    }
  }

  function toggleSelectRow(classId: string) {
    setSelectedIds((prev) =>
      prev.includes(classId) ? prev.filter((id) => id !== classId) : [...prev, classId],
    );
  }

  function openAdd() {
    setEditing(null);
    setName('');
    setSortOrder(classes.length + 1);
    setIsActive(true);
    setModalOpen(true);
  }

  function openEdit(c: ClassItem) {
    setEditing(c);
    setName(c.name);
    setSortOrder(c.sortOrder);
    setIsActive(c.isActive);
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await apiFetch(`/api/admin/classes/${editing.id}`, {
          method: 'PUT',
          authRole: 'admin',
          body: JSON.stringify({ name, sortOrder, isActive }),
        });
        showToast('Data kelas berhasil diperbarui.');
      } else {
        await apiFetch('/api/admin/classes', {
          method: 'POST',
          authRole: 'admin',
          body: JSON.stringify({ name, sortOrder, isActive }),
        });
        showToast('Kelas baru berhasil ditambahkan.');
      }
      setModalOpen(false);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan kelas.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(c: ClassItem) {
    try {
      await apiFetch(`/api/admin/classes/${c.id}`, {
        method: 'PUT',
        authRole: 'admin',
        body: JSON.stringify({ name: c.name, sortOrder: c.sortOrder, isActive: !c.isActive }),
      });
      showToast(`Kelas ${c.name} ${!c.isActive ? 'diaktifkan' : 'dinonaktifkan'}.`);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengubah status kelas.', 'error');
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await apiFetch(`/api/admin/classes/${deleteTarget.id}`, {
        method: 'DELETE',
        authRole: 'admin',
      });
      showToast(`Kelas ${deleteTarget.name} berhasil dihapus.`, 'info');
      setDeleteTarget(null);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus kelas.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleBulkStatus(nextActive: boolean) {
    if (selectedIds.length === 0) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ updatedCount: number }>('/api/admin/classes/bulk-status', {
        method: 'POST',
        authRole: 'admin',
        body: JSON.stringify({ classIds: selectedIds, isActive: nextActive }),
      });
      showToast(
        `${res.updatedCount} kelas berhasil ${nextActive ? 'diaktifkan' : 'dinonaktifkan'}.`,
      );
      setSelectedIds([]);
      onRefresh();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal mengubah status kelas terpilih.',
        'error',
      );
    } finally {
      setSaving(false);
    }
  }

  async function confirmBulkDelete() {
    if (selectedIds.length === 0) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ deletedCount: number }>('/api/admin/classes/bulk-delete', {
        method: 'POST',
        authRole: 'admin',
        body: JSON.stringify({ classIds: selectedIds }),
      });
      showToast(`${res.deletedCount} kelas terpilih berhasil dihapus.`, 'info');
      setBulkDeleteOpen(false);
      setSelectedIds([]);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus kelas terpilih.', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A]">Pengaturan Data Kelas</h2>
          <p className="text-xs sm:text-sm text-[#163B64]/75">
            Daftar kelas bersifat dinamis dan menentukan pilihan dropdown serta pembagian tugas
          </p>
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0B1F3A] text-white text-sm font-semibold hover:bg-[#163B64] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Tambah Kelas</span>
        </button>
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="bg-[#0B1F3A] text-white rounded-2xl p-3.5 sm:px-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-sm">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-[#2878B9] text-xs font-bold font-mono-num">
              {selectedIds.length} kelas dipilih
            </span>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-xs text-white/80 hover:text-white underline cursor-pointer"
            >
              Batal pilih
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => handleBulkStatus(true)}
              className="h-10 inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-[#2878B9] hover:bg-[#358AD0] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Aktifkan Terpilih</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => handleBulkStatus(false)}
              className="h-10 inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-white/15 hover:bg-white/25 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Power className="w-3.5 h-3.5" />
              <span>Nonaktifkan Terpilih</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => setBulkDeleteOpen(true)}
              className="h-10 inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Hapus Terpilih ({selectedIds.length})</span>
            </button>
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-[#0B1F3A]/10 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F4F7FB] border-b border-[#0B1F3A]/10 text-xs font-semibold text-[#163B64]">
                <th className="py-3 pl-4 pr-2 w-11">
                  <input
                    type="checkbox"
                    aria-label="Pilih semua kelas"
                    checked={allSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = someSelected;
                    }}
                    onChange={toggleSelectAll}
                    disabled={classes.length === 0}
                    className="w-4 h-4 rounded border-[#0B1F3A]/30 text-[#2878B9] cursor-pointer align-middle"
                  />
                </th>
                <th className="py-3 px-4 w-20">Urutan</th>
                <th className="py-3 px-4">Nama Kelas</th>
                <th className="py-3 px-4 text-right">Jumlah Santri</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#0B1F3A]/8 text-sm">
              {classes.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[#163B64]/70">
                    Belum ada data kelas.
                  </td>
                </tr>
              ) : (
                classes.map((c) => {
                  const isSelected = selectedSet.has(c.id);
                  return (
                    <tr
                      key={c.id}
                      className={
                        isSelected
                          ? 'bg-[#2878B9]/8 hover:bg-[#2878B9]/12'
                          : 'hover:bg-[#F4F7FB]/70'
                      }
                    >
                      <td className="py-3 pl-4 pr-2">
                        <input
                          type="checkbox"
                          aria-label={`Pilih ${c.name}`}
                          checked={isSelected}
                          onChange={() => toggleSelectRow(c.id)}
                          className="w-4 h-4 rounded border-[#0B1F3A]/30 text-[#2878B9] cursor-pointer align-middle"
                        />
                      </td>
                      <td className="py-3 px-4 font-mono-num text-[#163B64]">{c.sortOrder}</td>
                      <td
                        onClick={() => toggleSelectRow(c.id)}
                        className="py-3 px-4 font-semibold text-[#0B1F3A] cursor-pointer"
                      >
                        {c.name}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num">{c.studentCount ?? 0}</td>
                      <td className="py-3 px-4 text-xs font-medium">
                        <span className={c.isActive ? 'text-emerald-700' : 'text-slate-500'}>
                          {c.isActive ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => toggleActive(c)}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[#0B1F3A]/15 hover:bg-[#F4F7FB] cursor-pointer"
                          >
                            {c.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(c)}
                            className="p-2 rounded-lg text-[#163B64] hover:bg-[#F4F7FB] cursor-pointer"
                            aria-label={`Edit ${c.name}`}
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(c)}
                            className="p-2 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                            aria-label={`Hapus ${c.name}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={modalOpen}
        title={editing ? 'Edit Kelas' : 'Tambah Kelas Baru'}
        onClose={() => setModalOpen(false)}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Nama Kelas</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Misal: Kelas 4 SD"
              className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Urutan Dropdown</label>
            <input
              type="number"
              min={1}
              value={sortOrder}
              onChange={(e) => setSortOrder(Number(e.target.value))}
              className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm font-mono-num"
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-[#0B1F3A] cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="w-4 h-4 rounded"
            />
            <span>Tampilkan kelas di pilihan aktif</span>
          </label>
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2.5 rounded-xl border border-[#0B1F3A]/15 text-sm font-medium cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-[#0B1F3A] text-white text-sm font-semibold cursor-pointer"
            >
              {saving ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Kelas?"
        message={`Anda yakin ingin menghapus kelas "${deleteTarget?.name}"?`}
        loading={saving}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmDialog
        open={bulkDeleteOpen}
        title={`Hapus ${selectedIds.length} Kelas Terpilih?`}
        message={`Sebanyak ${selectedIds.length} kelas yang dipilih akan dihapus. Kelas yang masih memiliki santri atau riwayat tugas tidak dapat dihapus dan perlu dipindahkan atau dinonaktifkan terlebih dahulu.`}
        confirmLabel={`Hapus ${selectedIds.length} Kelas`}
        loading={saving}
        onConfirm={confirmBulkDelete}
        onCancel={() => setBulkDeleteOpen(false)}
      />
    </div>
  );
}

// -----------------------------------------------------------------------------
// 3. DATA SANTRI + CSV IMPORT/EXPORT SECTION
// -----------------------------------------------------------------------------
export function StudentsSection({
  students,
  classes,
  onRefresh,
}: {
  students: Student[];
  classes: ClassItem[];
  onRefresh: () => void;
}) {
  const { showToast } = useToast();
  const [search, setSearch] = useState('');
  const [filterClassId, setFilterClassId] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [editing, setEditing] = useState<Student | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Student | null>(null);
  const [fullName, setFullName] = useState('');
  const [classId, setClassId] = useState('');
  const [studentCode, setStudentCode] = useState('');
  const [parentName, setParentName] = useState('');
  const [parentPhone1, setParentPhone1] = useState('');
  const [parentPhone2, setParentPhone2] = useState('');
  const [halaqah, setHalaqah] = useState('');
  const [studentActive, setStudentActive] = useState(true);
  const [saving, setSaving] = useState(false);

  // Bulk selection & actions state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkClassId, setBulkClassId] = useState('');
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkMoveOpen, setBulkMoveOpen] = useState(false);

  // CSV Import State
  const [csvText, setCsvText] = useState('');
  const [duplicateStrategy, setDuplicateStrategy] = useState<'skip' | 'update'>('skip');
  const [previewData, setPreviewData] = useState<{
    summary: { total: number; validCount: number; duplicateCount: number; errorCount: number };
    rows: Array<{
      rowNumber: number;
      fullName: string;
      className: string;
      parentPhone1?: string;
      parentPhone2?: string;
      parentName?: string;
      status: 'valid' | 'duplicate' | 'error';
      message: string;
    }>;
  } | null>(null);
  const [importResult, setImportResult] = useState<{
    importedCount: number;
    updatedCount: number;
    skippedCount: number;
    failedCount: number;
    failedRows: Array<{ rowNumber: number; fullName: string; className: string; reason: string }>;
  } | null>(null);

  useEffect(() => {
    const validIds = new Set(students.map((s) => s.id));
    setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
  }, [students]);

  const filtered = students.filter((s) => {
    const matchClass = !filterClassId || s.classId === filterClassId;
    const q = search.trim().toLowerCase();
    const matchSearch =
      !q ||
      s.fullName.toLowerCase().includes(q) ||
      (s.parentName || '').toLowerCase().includes(q) ||
      (s.parentPhone1 || '').toLowerCase().includes(q) ||
      (s.parentPhone2 || '').toLowerCase().includes(q) ||
      (s.studentCode || '').toLowerCase().includes(q) ||
      (s.halaqah || '').toLowerCase().includes(q);
    return matchClass && matchSearch;
  });

  const selectedSet = new Set(selectedIds);
  const filteredSelectedCount = filtered.filter((s) => selectedSet.has(s.id)).length;
  const allFilteredSelected = filtered.length > 0 && filteredSelectedCount === filtered.length;
  const someFilteredSelected = filteredSelectedCount > 0 && filteredSelectedCount < filtered.length;
  const targetBulkClass = classes.find((c) => c.id === bulkClassId);

  function toggleSelectAllFiltered() {
    if (allFilteredSelected) {
      const filteredIdSet = new Set(filtered.map((s) => s.id));
      setSelectedIds((prev) => prev.filter((id) => !filteredIdSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...filtered.map((s) => s.id)])));
    }
  }

  function toggleSelectRow(studentId: string) {
    setSelectedIds((prev) =>
      prev.includes(studentId) ? prev.filter((id) => id !== studentId) : [...prev, studentId],
    );
  }

  function openAdd() {
    setEditing(null);
    setFullName('');
    setClassId(classes[0]?.id || '');
    setStudentCode('');
    setParentName('');
    setParentPhone1('');
    setParentPhone2('');
    setHalaqah('');
    setStudentActive(true);
    setModalOpen(true);
  }

  function openEdit(s: Student) {
    setEditing(s);
    setFullName(s.fullName);
    setClassId(s.classId);
    setStudentCode(s.studentCode || '');
    setParentName(s.parentName || '');
    setParentPhone1(s.parentPhone1 || '');
    setParentPhone2(s.parentPhone2 || '');
    setHalaqah(s.halaqah || '');
    setStudentActive(s.isActive);
    setModalOpen(true);
  }

  async function handleSaveStudent(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await apiFetch(`/api/admin/students/${editing.id}`, {
          method: 'PUT',
          authRole: 'admin',
          body: JSON.stringify({
            fullName,
            classId,
            studentCode,
            parentName,
            parentPhone1,
            parentPhone2,
            halaqah,
            isActive: studentActive,
          }),
        });
        showToast('Data santri & nomor HP diperbarui.');
      } else {
        await apiFetch('/api/admin/students', {
          method: 'POST',
          authRole: 'admin',
          body: JSON.stringify({
            fullName,
            classId,
            studentCode,
            parentName,
            parentPhone1,
            parentPhone2,
            halaqah,
          }),
        });
        showToast('Santri baru ditambahkan.');
      }
      setModalOpen(false);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan data santri.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await apiFetch(`/api/admin/students/${deleteTarget.id}`, {
        method: 'DELETE',
        authRole: 'admin',
      });
      showToast(`Santri ${deleteTarget.fullName} dihapus.`, 'info');
      setDeleteTarget(null);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus santri.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function confirmBulkDelete() {
    if (selectedIds.length === 0) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ deletedCount: number }>('/api/admin/students/bulk-delete', {
        method: 'POST',
        authRole: 'admin',
        body: JSON.stringify({ studentIds: selectedIds }),
      });
      showToast(`${res.deletedCount} santri terpilih berhasil dihapus.`, 'info');
      setBulkDeleteOpen(false);
      setSelectedIds([]);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus santri terpilih.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function confirmBulkUpdateClass() {
    if (selectedIds.length === 0 || !bulkClassId) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ updatedCount: number; className: string }>(
        '/api/admin/students/bulk-update-class',
        {
          method: 'POST',
          authRole: 'admin',
          body: JSON.stringify({ studentIds: selectedIds, classId: bulkClassId }),
        },
      );
      showToast(`${res.updatedCount} santri dipindahkan ke kelas ${res.className}.`);
      setBulkMoveOpen(false);
      setBulkClassId('');
      setSelectedIds([]);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memindahkan kelas santri.', 'error');
    } finally {
      setSaving(false);
    }
  }

  function handleCsvFilePick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(String(reader.result || ''));
      setPreviewData(null);
      setImportResult(null);
    };
    reader.readAsText(file);
  }

  async function handlePreviewCsv() {
    if (!csvText.trim()) {
      showToast('Mohon unggah atau tempel file CSV terlebih dahulu.', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<typeof previewData>('/api/admin/students/import-csv', {
        method: 'POST',
        authRole: 'admin',
        body: JSON.stringify({ csvText, mode: 'preview' }),
      });
      setPreviewData(res);
      setImportResult(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memvalidasi CSV.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleCommitCsv() {
    setSaving(true);
    try {
      const res = await apiFetch<{ result: typeof importResult }>('/api/admin/students/import-csv', {
        method: 'POST',
        authRole: 'admin',
        body: JSON.stringify({ csvText, mode: 'commit', duplicateStrategy }),
      });
      setImportResult(res.result);
      showToast(`Import selesai: ${res.result?.importedCount ?? 0} santri ditambahkan.`);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengimpor data CSV.', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A]">Data Santri</h2>
          <p className="text-xs sm:text-sm text-[#163B64]/75">
            Kelola master santri secara manual atau massal melalui file CSV
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              downloadProtectedFile('/api/admin/students/template-csv', 'template_santri_mahad_annama.csv')
            }
            className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#0B1F3A]/15 bg-white text-xs font-semibold text-[#0B1F3A] hover:bg-[#F4F7FB] cursor-pointer"
          >
            <Download className="w-4 h-4 text-[#2878B9]" />
            <span>DOWNLOAD TEMPLATE CSV</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setCsvModalOpen(true);
              setPreviewData(null);
              setImportResult(null);
            }}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#0B1F3A]/15 bg-white text-xs font-semibold text-[#0B1F3A] hover:bg-[#F4F7FB] cursor-pointer"
          >
            <Upload className="w-4 h-4 text-[#2878B9]" />
            <span>IMPORT CSV</span>
          </button>
          <button
            type="button"
            onClick={() =>
              downloadProtectedFile('/api/admin/students/export-csv', 'data_santri_mahad_annama.csv')
            }
            className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#0B1F3A]/15 bg-white text-xs font-semibold text-[#0B1F3A] hover:bg-[#F4F7FB] cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#2878B9]" />
            <span>EXPORT CSV</span>
          </button>
          <button
            type="button"
            onClick={openAdd}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0B1F3A] text-white text-xs font-semibold hover:bg-[#163B64] cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Santri</span>
          </button>
        </div>
      </div>

      {/* Filter & Search */}
      <div className="bg-white rounded-2xl border border-[#0B1F3A]/10 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 shadow-xs">
        <div className="relative">
          <Search className="w-4 h-4 text-[#163B64]/50 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama santri, orang tua, kode, atau nomor HP..."
            className="w-full h-11 rounded-xl border border-[#0B1F3A]/15 pl-9 pr-3 text-sm"
          />
        </div>
        <select
          value={filterClassId}
          onChange={(e) => setFilterClassId(e.target.value)}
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

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="bg-[#0B1F3A] text-white rounded-2xl p-3.5 sm:px-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-sm">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-[#2878B9] text-xs font-bold font-mono-num">
              {selectedIds.length} santri dipilih
            </span>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-xs text-white/80 hover:text-white underline cursor-pointer"
            >
              Batal pilih
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-2 flex-1 sm:flex-initial">
              <select
                value={bulkClassId}
                onChange={(e) => setBulkClassId(e.target.value)}
                aria-label="Pilih kelas tujuan untuk pindah atau naik kelas massal"
                className="h-10 rounded-xl bg-white text-[#0B1F3A] px-3 text-xs font-medium min-w-[200px]"
              >
                <option value="">-- Pilih Kelas Tujuan (Naik Kelas) --</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={saving || !bulkClassId}
                onClick={() => setBulkMoveOpen(true)}
                className="h-10 inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-[#2878B9] hover:bg-[#358AD0] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                <span>Terapkan Naik Kelas</span>
              </button>
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={() => setBulkDeleteOpen(true)}
              className="h-10 inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Hapus Terpilih ({selectedIds.length})</span>
            </button>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="bg-white rounded-2xl border border-[#0B1F3A]/10 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F4F7FB] border-b border-[#0B1F3A]/10 text-xs font-semibold text-[#163B64]">
                <th className="py-3 pl-4 pr-2 w-11">
                  <input
                    type="checkbox"
                    aria-label="Pilih semua santri yang tampil"
                    checked={allFilteredSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = someFilteredSelected;
                    }}
                    onChange={toggleSelectAllFiltered}
                    disabled={filtered.length === 0}
                    className="w-4 h-4 rounded border-[#0B1F3A]/30 text-[#2878B9] cursor-pointer align-middle"
                  />
                </th>
                <th className="py-3 px-4 w-12">No</th>
                <th className="py-3 px-4">Nama Santri</th>
                <th className="py-3 px-4">Kelas</th>
                <th className="py-3 px-4">Orang Tua &amp; Nomor HP</th>
                <th className="py-3 px-4">Sumber Data</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#0B1F3A]/8 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-[#163B64]/70">
                    Tidak ada data santri yang cocok.
                  </td>
                </tr>
              ) : (
                filtered.map((s, idx) => {
                  const isSelected = selectedSet.has(s.id);
                  return (
                    <tr
                      key={s.id}
                      className={
                        isSelected
                          ? 'bg-[#2878B9]/8 hover:bg-[#2878B9]/12'
                          : 'hover:bg-[#F4F7FB]/70'
                      }
                    >
                      <td className="py-3 pl-4 pr-2">
                        <input
                          type="checkbox"
                          aria-label={`Pilih ${s.fullName}`}
                          checked={isSelected}
                          onChange={() => toggleSelectRow(s.id)}
                          className="w-4 h-4 rounded border-[#0B1F3A]/30 text-[#2878B9] cursor-pointer align-middle"
                        />
                      </td>
                      <td className="py-3 px-4 font-mono-num text-[#163B64]">{idx + 1}</td>
                      <td
                        onClick={() => toggleSelectRow(s.id)}
                        className="py-3 px-4 cursor-pointer"
                      >
                        <div className="font-semibold text-[#0B1F3A] flex flex-wrap items-center gap-2">
                          <span>{s.fullName}</span>
                          {!s.isActive && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-200 text-slate-600">
                              Nonaktif
                            </span>
                          )}
                        </div>
                        {(s.studentCode || s.halaqah) && (
                          <div className="text-[11px] text-[#163B64]/70 mt-0.5 flex flex-wrap gap-2">
                            {s.studentCode && <span className="font-mono-num">{s.studentCode}</span>}
                            {s.studentCode && s.halaqah && <span>·</span>}
                            {s.halaqah && <span>{s.halaqah}</span>}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-[#163B64] whitespace-nowrap">{s.className}</td>
                      <td className="py-3 px-4">
                        <div className="text-xs font-semibold text-[#0B1F3A]">
                          {s.parentName || <span className="text-[#163B64]/50 font-normal">Nama wali belum diisi</span>}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs font-mono-num text-[#163B64]">
                          {s.parentPhone1 ? (
                            <span className="inline-flex items-center gap-1">
                              <Phone className="w-3 h-3 text-[#2878B9]" />
                              <span>{s.parentPhone1}</span>
                            </span>
                          ) : null}
                          {s.parentPhone2 && s.parentPhone2 !== s.parentPhone1 ? (
                            <span className="text-[#163B64]/75">HP 2: {s.parentPhone2}</span>
                          ) : null}
                          {!s.parentPhone1 && !s.parentPhone2 && (
                            <span className="text-[11px] font-sans text-amber-700">
                              Belum ada No. HP
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#163B64]/75">
                        {s.isManualEntry ? 'Input Manual Orang Tua' : 'Master Admin'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEdit(s)}
                            className="p-2 rounded-lg text-[#163B64] hover:bg-[#F4F7FB] cursor-pointer"
                            aria-label={`Edit ${s.fullName}`}
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(s)}
                            className="p-2 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                            aria-label={`Hapus ${s.fullName}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Student Modal */}
      <Modal
        open={modalOpen}
        title={editing ? 'Edit Data & Nomor HP Santri' : 'Tambah Santri Baru'}
        onClose={() => setModalOpen(false)}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSaveStudent} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Nama Lengkap</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Contoh: Abdullah Al Fattah"
              className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">Kelas</label>
              <select
                required
                value={classId}
                onChange={(e) => setClassId(e.target.value)}
                className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm bg-white"
              >
                <option value="">-- Pilih Kelas --</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                Kode / ID Santri (Opsional)
              </label>
              <input
                type="text"
                value={studentCode}
                onChange={(e) => setStudentCode(e.target.value)}
                placeholder="Contoh: SNT-024"
                className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm font-mono-num"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                Nama Orang Tua / Wali
              </label>
              <input
                type="text"
                value={parentName}
                onChange={(e) => setParentName(e.target.value)}
                placeholder="Contoh: Pak Aries"
                className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                Halaqah (Opsional)
              </label>
              <input
                type="text"
                value={halaqah}
                onChange={(e) => setHalaqah(e.target.value)}
                placeholder="Contoh: Halaqah Ust Rido"
                className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                Nomor HP 1 (Utama)
              </label>
              <input
                type="tel"
                inputMode="tel"
                value={parentPhone1}
                onChange={(e) => setParentPhone1(e.target.value)}
                placeholder="Contoh: 08113645589"
                className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                Nomor HP 2 (Cadangan)
              </label>
              <input
                type="tel"
                inputMode="tel"
                value={parentPhone2}
                onChange={(e) => setParentPhone2(e.target.value)}
                placeholder="Opsional: 082245524506"
                className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm font-mono-num"
              />
            </div>
          </div>
          <p className="text-[11px] text-[#163B64]/70">
            Orang tua dapat masuk ke jurnal ananda menggunakan salah satu dari Nomor HP 1 atau Nomor HP 2 di atas.
          </p>

          {editing && (
            <label className="flex items-center gap-2 text-sm text-[#0B1F3A] cursor-pointer">
              <input
                type="checkbox"
                checked={studentActive}
                onChange={(e) => setStudentActive(e.target.checked)}
                className="w-4 h-4 rounded"
              />
              <span>Santri aktif (tampil di daftar login orang tua)</span>
            </label>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2.5 rounded-xl border border-[#0B1F3A]/15 text-sm font-medium cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-[#0B1F3A] text-white text-sm font-semibold cursor-pointer"
            >
              {saving ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Import CSV Modal */}
      <Modal
        open={csvModalOpen}
        title="Import Data Santri (CSV)"
        subtitle="Format: nama_lengkap,kelas,no_hp1,no_hp2,nama_orang_tua,halaqah,kode_santri (mendukung format Super App CSV)"
        onClose={() => setCsvModalOpen(false)}
        maxWidthClass="max-w-3xl"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#163B64] text-white text-xs font-semibold hover:bg-[#0B1F3A] cursor-pointer">
              <Upload className="w-4 h-4" />
              <span>UPLOAD CSV</span>
              <input type="file" accept=".csv,text/csv" className="hidden" onChange={handleCsvFilePick} />
            </label>
            <button
              type="button"
              onClick={() =>
                downloadProtectedFile('/api/admin/students/template-csv', 'template_santri_mahad_annama.csv')
              }
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#0B1F3A]/15 text-xs font-semibold text-[#0B1F3A] hover:bg-[#F4F7FB] cursor-pointer"
            >
              <Download className="w-4 h-4 text-[#2878B9]" />
              <span>DOWNLOAD TEMPLATE CSV</span>
            </button>
          </div>

          <textarea
            rows={5}
            value={csvText}
            onChange={(e) => {
              setCsvText(e.target.value);
              setPreviewData(null);
            }}
            placeholder={`nama_lengkap,kelas,no_hp1,no_hp2,nama_orang_tua\nAbdullah Al Fattah,Kelas 7,08113645589,082245524506,Pak Aries`}
            className="w-full rounded-xl border border-[#0B1F3A]/20 p-3 text-xs font-mono-num"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-xs">
              <span className="font-semibold text-[#0B1F3A]">Jika ada nama duplikat:</span>
              <select
                value={duplicateStrategy}
                onChange={(e) => setDuplicateStrategy(e.target.value as 'skip' | 'update')}
                className="h-9 rounded-lg border border-[#0B1F3A]/20 px-2.5 bg-white"
              >
                <option value="skip">Lewati Data Duplikat</option>
                <option value="update">Perbarui Kelas &amp; No. HP Santri</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={handlePreviewCsv}
                className="px-4 py-2.5 rounded-xl border border-[#0B1F3A]/20 text-xs font-semibold text-[#0B1F3A] hover:bg-[#F4F7FB] cursor-pointer"
              >
                PREVIEW DATA
              </button>
              <button
                type="button"
                disabled={saving || !previewData}
                onClick={handleCommitCsv}
                className="px-4 py-2.5 rounded-xl bg-[#0B1F3A] text-white text-xs font-semibold hover:bg-[#163B64] disabled:opacity-50 cursor-pointer"
              >
                IMPORT DATA
              </button>
            </div>
          </div>

          {previewData && (
            <div className="space-y-3 pt-3 border-t border-[#0B1F3A]/10">
              <p className="text-xs font-semibold text-[#0B1F3A] font-mono-num">
                Total: {previewData.summary.total} · Valid: {previewData.summary.validCount} · Duplikat: {previewData.summary.duplicateCount} · Gagal Validasi: {previewData.summary.errorCount}
              </p>
              <div className="max-h-56 overflow-y-auto border border-[#0B1F3A]/10 rounded-xl">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-[#F4F7FB] sticky top-0">
                    <tr>
                      <th className="py-2 px-3">Baris</th>
                      <th className="py-2 px-3">Nama Lengkap</th>
                      <th className="py-2 px-3">Kelas</th>
                      <th className="py-2 px-3">No. HP 1 / HP 2</th>
                      <th className="py-2 px-3">Status Validasi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#0B1F3A]/8">
                    {previewData.rows.map((r) => (
                      <tr key={r.rowNumber}>
                        <td className="py-2 px-3 font-mono-num">{r.rowNumber}</td>
                        <td className="py-2 px-3">{r.fullName || '-'}</td>
                        <td className="py-2 px-3">{r.className || '-'}</td>
                        <td className="py-2 px-3 font-mono-num">
                          {[r.parentPhone1, r.parentPhone2].filter(Boolean).join(' / ') || '-'}
                        </td>
                        <td
                          className={`py-2 px-3 font-medium ${
                            r.status === 'error'
                              ? 'text-red-700'
                              : r.status === 'duplicate'
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                          }`}
                        >
                          {r.message}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {importResult && (
            <div className="rounded-xl bg-[#F4F7FB] p-4 text-xs space-y-2">
              <p className="font-semibold text-[#0B1F3A] font-mono-num">
                Hasil Import — Berhasil Ditambah: {importResult.importedCount} · Diperbarui: {importResult.updatedCount} · Dilewati: {importResult.skippedCount} · Gagal: {importResult.failedCount}
              </p>
              {importResult.failedRows.length > 0 && (
                <ul className="space-y-1 text-red-700">
                  {importResult.failedRows.map((fr) => (
                    <li key={fr.rowNumber}>
                      Baris {fr.rowNumber} ({fr.fullName || 'Kosong'}): {fr.reason}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Santri?"
        message={`Data santri "${deleteTarget?.fullName}" beserta seluruh riwayat pengumpulannya akan dihapus.`}
        loading={saving}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmDialog
        open={bulkDeleteOpen}
        title={`Hapus ${selectedIds.length} Santri Terpilih?`}
        message={`Sebanyak ${selectedIds.length} data santri yang dipilih beserta seluruh riwayat pengumpulan tugas mereka akan dihapus permanen.`}
        confirmLabel={`Hapus ${selectedIds.length} Santri`}
        loading={saving}
        onConfirm={confirmBulkDelete}
        onCancel={() => setBulkDeleteOpen(false)}
      />

      <Modal
        open={bulkMoveOpen}
        title="Pindah / Naik Kelas Massal"
        subtitle={`Konfirmasi perubahan kelas untuk ${selectedIds.length} santri terpilih`}
        onClose={() => !saving && setBulkMoveOpen(false)}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <div className="rounded-xl bg-[#F4F7FB] border border-[#0B1F3A]/10 p-4 text-sm text-[#163B64]">
            Sebanyak <strong className="text-[#0B1F3A]">{selectedIds.length} santri</strong> yang
            dipilih akan dipindahkan ke kelas{' '}
            <strong className="text-[#2878B9]">{targetBulkClass?.name || '-'}</strong>. Progres
            periode aktif akan otomatis dihitung ulang sesuai tugas kelas tujuan.
          </div>
          <div className="flex items-center justify-end gap-3 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={() => setBulkMoveOpen(false)}
              className="px-4 py-2.5 rounded-xl border border-[#0B1F3A]/15 text-sm font-medium text-[#0B1F3A] hover:bg-[#F4F7FB] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={saving || !bulkClassId}
              onClick={confirmBulkUpdateClass}
              className="px-5 py-2.5 rounded-xl bg-[#0B1F3A] hover:bg-[#163B64] disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
            >
              {saving ? 'Memindahkan...' : 'Ya, Terapkan'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
