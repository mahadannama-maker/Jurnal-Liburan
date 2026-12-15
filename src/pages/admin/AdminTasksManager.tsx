import React, { useEffect, useState } from 'react';
import {
  CheckSquare,
  Copy,
  Edit3,
  Eye,
  Plus,
  Power,
  Trash2,
  Users,
} from 'lucide-react';
import { ConfirmDialog, Modal } from '../../components/Modal.tsx';
import { useToast } from '../../components/Toast.tsx';
import { apiFetch } from '../../lib/api.ts';
import type {
  ClassItem,
  HolidayPeriod,
  HolidayTask,
  SubmissionMethod,
} from '../../types/domain.ts';

const METHOD_NAMES: Record<SubmissionMethod, string> = {
  checklist: 'Checklist',
  photo: 'Foto',
  voice_note: 'Voice Note',
  video_url: 'URL Video',
  text: 'Input Teks',
};

export function TasksSection({
  periods,
  classes,
  activePeriodId,
}: {
  periods: HolidayPeriod[];
  classes: ClassItem[];
  activePeriodId: string;
}) {
  const { showToast } = useToast();
  const [periodId, setPeriodId] = useState(activePeriodId || periods[0]?.id || '');
  const [filterClassId, setFilterClassId] = useState('');
  const [tasks, setTasks] = useState<HolidayTask[]>([]);
  const [loading, setLoading] = useState(true);

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<HolidayTask | null>(null);
  const [classModalTask, setClassModalTask] = useState<HolidayTask | null>(null);
  const [previewTask, setPreviewTask] = useState<HolidayTask | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<HolidayTask | null>(null);
  const [saving, setSaving] = useState(false);

  // Task form states
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [dayNumber, setDayNumber] = useState(1);
  const [taskDate, setTaskDate] = useState('');
  const [minTarget, setMinTarget] = useState(1);
  const [targetUnit, setTargetUnit] = useState('Halaman');
  const [submissionMethod, setSubmissionMethod] = useState<SubmissionMethod>('checklist');
  const [deadline, setDeadline] = useState('');
  const [requiresVerification, setRequiresVerification] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [sortOrder, setSortOrder] = useState(1);
  const [assignedClassIds, setAssignedClassIds] = useState<string[]>([]);
  const [hadithDetails, setHadithDetails] = useState<
    Array<{ hadithNumber: number; hadithTitle: string; isSelected: boolean }>
  >([]);
  const [vocabInput, setVocabInput] = useState('');

  // Quick class-assignment modal state
  const [modalClassIds, setModalClassIds] = useState<string[]>([]);

  async function loadTasks() {
    if (!periodId) {
      setTasks([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const qs = new URLSearchParams({ periodId });
      if (filterClassId) qs.set('classId', filterClassId);
      const res = await apiFetch<{ tasks: HolidayTask[] }>(`/api/admin/tasks?${qs.toString()}`, {
        authRole: 'admin',
      });
      setTasks(res.tasks);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat daftar tugas.', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!periodId && (activePeriodId || periods[0]?.id)) {
      setPeriodId(activePeriodId || periods[0]?.id || '');
    }
  }, [activePeriodId, periods, periodId]);

  useEffect(() => {
    loadTasks();
  }, [periodId, filterClassId]);

  function openAddModal() {
    const selectedPeriod = periods.find((p) => p.id === periodId);
    const baseDate = selectedPeriod?.startDate || new Date().toISOString().slice(0, 10);
    setEditingTask(null);
    setTitle('');
    setInstructions('');
    setDayNumber(1);
    setTaskDate(baseDate);
    setMinTarget(1);
    setTargetUnit('Halaman');
    setSubmissionMethod('checklist');
    setDeadline(`${baseDate}T21:00`);
    setRequiresVerification(false);
    setIsActive(true);
    setSortOrder(tasks.length + 1);
    setAssignedClassIds(classes.map((c) => c.id));
    setHadithDetails([]);
    setVocabInput('');
    setEditModalOpen(true);
  }

  function openEditModal(t: HolidayTask) {
    setEditingTask(t);
    setTitle(t.title);
    setInstructions(t.instructions);
    setDayNumber(t.dayNumber);
    setTaskDate(t.taskDate);
    setMinTarget(t.minTarget);
    setTargetUnit(t.targetUnit);
    setSubmissionMethod(t.submissionMethod);
    setDeadline(t.deadline.slice(0, 16));
    setRequiresVerification(t.requiresVerification);
    setIsActive(t.isActive);
    setSortOrder(t.sortOrder);
    setAssignedClassIds(t.assignedClassIds);
    setHadithDetails(
      t.hadithDetails.map((h) => ({
        hadithNumber: h.hadithNumber,
        hadithTitle: h.hadithTitle,
        isSelected: h.isSelected,
      })),
    );
    setVocabInput((t.vocabularyList || []).join('\n'));
    setEditModalOpen(true);
  }

  function openClassAssignmentModal(t: HolidayTask) {
    setClassModalTask(t);
    setModalClassIds([...t.assignedClassIds]);
  }

  async function handleSaveTask(e: React.FormEvent) {
    e.preventDefault();
    if (!periodId) {
      showToast('Pilih periode liburan terlebih dahulu.', 'error');
      return;
    }
    setSaving(true);
    try {
      const vocabList = vocabInput
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const payload = {
        periodId,
        title,
        instructions,
        dayNumber,
        taskDate,
        minTarget,
        targetUnit,
        submissionMethod,
        deadline,
        requiresVerification,
        isActive,
        sortOrder,
        assignedClassIds,
        hadithDetails,
        vocabularyList: vocabList,
      };
      if (editingTask) {
        await apiFetch(`/api/admin/tasks/${editingTask.id}`, {
          method: 'PUT',
          authRole: 'admin',
          body: JSON.stringify(payload),
        });
        showToast('Perubahan tugas berhasil disimpan.');
      } else {
        await apiFetch('/api/admin/tasks', {
          method: 'POST',
          authRole: 'admin',
          body: JSON.stringify(payload),
        });
        showToast('Tugas harian baru berhasil ditambahkan.');
      }
      setEditModalOpen(false);
      loadTasks();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan tugas.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveClassAssignments() {
    if (!classModalTask) return;
    setSaving(true);
    try {
      await apiFetch(`/api/admin/tasks/${classModalTask.id}/classes`, {
        method: 'PUT',
        authRole: 'admin',
        body: JSON.stringify({ classIds: modalClassIds }),
      });
      showToast('Pembagian kelas berhasil disimpan.');
      setClassModalTask(null);
      loadTasks();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan pembagian kelas.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleDuplicate(t: HolidayTask) {
    try {
      await apiFetch(`/api/admin/tasks/${t.id}/duplicate`, {
        method: 'POST',
        authRole: 'admin',
      });
      showToast(`Tugas "${t.title}" berhasil diduplikasi.`);
      loadTasks();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menduplikasi tugas.', 'error');
    }
  }

  async function handleToggle(t: HolidayTask) {
    try {
      await apiFetch(`/api/admin/tasks/${t.id}/toggle`, {
        method: 'PATCH',
        authRole: 'admin',
      });
      showToast(`Tugas "${t.title}" ${t.isActive ? 'dinonaktifkan' : 'diaktifkan'}.`);
      loadTasks();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengubah status tugas.', 'error');
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await apiFetch(`/api/admin/tasks/${deleteTarget.id}`, {
        method: 'DELETE',
        authRole: 'admin',
      });
      showToast(`Tugas "${deleteTarget.title}" berhasil dihapus.`, 'info');
      setDeleteTarget(null);
      loadTasks();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus tugas.', 'error');
    } finally {
      setSaving(false);
    }
  }

  function addHadithRow() {
    setHadithDetails((prev) => [
      ...prev,
      { hadithNumber: prev.length + 1, hadithTitle: '', isSelected: true },
    ]);
  }

  const classMap = new Map(classes.map((c) => [c.id, c.name]));

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A]">Manajemen Tugas Harian</h2>
          <p className="text-xs sm:text-sm text-[#163B64]/75">
            Atur tugas harian, target minimal, hadits/kosakata, serta pembagian tugas per kelas
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0B1F3A] text-white text-sm font-semibold hover:bg-[#163B64] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Tambah Tugas</span>
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-[#0B1F3A]/10 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 shadow-xs">
        <div>
          <label className="block text-xs font-medium text-[#163B64] mb-1">Periode Liburan</label>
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
          <label className="block text-xs font-medium text-[#163B64] mb-1">Filter Kelas Penerima</label>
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
      </div>

      {/* Task List */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-32 rounded-2xl bg-white border border-[#0B1F3A]/8 animate-pulse" />
          ))}
        </div>
      ) : tasks.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#0B1F3A]/10 p-10 text-center">
          <p className="text-sm text-[#163B64]/75">Belum ada tugas pada filter ini.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {tasks.map((t) => {
            const classNames = t.assignedClassIds.map((cid) => classMap.get(cid)).filter(Boolean);
            return (
              <div
                key={t.id}
                className="bg-white rounded-2xl border border-[#0B1F3A]/10 p-5 shadow-xs space-y-3"
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-mono-num text-[#163B64]/75">
                      Hari ke-{t.dayNumber} · {t.taskDate} · Target {t.minTarget} {t.targetUnit} ·{' '}
                      {METHOD_NAMES[t.submissionMethod]} · {t.isActive ? 'Aktif' : 'Nonaktif'}
                    </p>
                    <h3 className="text-base sm:text-lg font-bold text-[#0B1F3A] mt-0.5">{t.title}</h3>
                    <p className="text-xs sm:text-sm text-[#163B64]/80 mt-1">{t.instructions}</p>
                    <p className="text-xs text-[#2878B9] font-medium mt-2">
                      Kelas penerima: {classNames.length > 0 ? classNames.join(', ') : 'Belum dibagikan ke kelas mana pun'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openClassAssignmentModal(t)}
                      className="px-3 py-2 rounded-xl bg-[#163B64] text-white text-xs font-semibold hover:bg-[#0B1F3A] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span>DIBAGIKAN UNTUK KELAS</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewTask(t)}
                      className="px-3 py-2 rounded-xl bg-[#F4F7FB] text-[#0B1F3A] text-xs font-semibold hover:bg-[#E6EEF7] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Preview</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(t)}
                      className="px-3 py-2 rounded-xl bg-[#F4F7FB] text-[#0B1F3A] text-xs font-semibold hover:bg-[#E6EEF7] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicate(t)}
                      className="px-3 py-2 rounded-xl border border-[#0B1F3A]/15 text-[#0B1F3A] text-xs font-semibold hover:bg-[#F4F7FB] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Duplikat</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggle(t)}
                      className="px-3 py-2 rounded-xl border border-[#0B1F3A]/15 text-[#0B1F3A] text-xs font-semibold hover:bg-[#F4F7FB] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{t.isActive ? 'Nonaktifkan' : 'Aktifkan'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(t)}
                      className="px-3 py-2 rounded-xl text-red-700 hover:bg-red-50 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Tambah / Edit Tugas */}
      <Modal
        open={editModalOpen}
        title={editingTask ? 'Edit Tugas Harian' : 'Tambah Tugas Harian'}
        subtitle="Atur target minimal, metode pengumpulan, deadline, dan kelas penerima"
        onClose={() => setEditModalOpen(false)}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSaveTask} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">1. Nama Tugas</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Misal: Murojaah Hafalan Al-Qur'an"
              className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">2. Deskripsi / Instruksi</label>
            <textarea
              rows={2}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              className="w-full rounded-xl border border-[#0B1F3A]/20 p-3 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">3. Hari Keberapa</label>
              <input
                type="number"
                min={1}
                required
                value={dayNumber}
                onChange={(e) => setDayNumber(Number(e.target.value))}
                className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">4. Tanggal Pelaksanaan</label>
              <input
                type="date"
                required
                value={taskDate}
                onChange={(e) => setTaskDate(e.target.value)}
                className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">5. Target Minimal</label>
              <input
                type="number"
                min={1}
                required
                value={minTarget}
                onChange={(e) => setMinTarget(Number(e.target.value))}
                className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">6. Satuan Target</label>
              <input
                type="text"
                required
                value={targetUnit}
                onChange={(e) => setTargetUnit(e.target.value)}
                placeholder="Halaman / Hadits / Bait"
                className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">7. Metode Pengumpulan</label>
              <select
                value={submissionMethod}
                onChange={(e) => setSubmissionMethod(e.target.value as SubmissionMethod)}
                className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm bg-white"
              >
                <option value="checklist">Checklist</option>
                <option value="photo">Foto</option>
                <option value="voice_note">Voice Note</option>
                <option value="video_url">URL Video</option>
                <option value="text">Input Teks</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">8. Deadline</label>
              <input
                type="datetime-local"
                required
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">11. Urutan Tugas</label>
              <input
                type="number"
                min={1}
                value={sortOrder}
                onChange={(e) => setSortOrder(Number(e.target.value))}
                className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm font-mono-num"
              />
            </div>
          </div>

          {/* 9. Kelas Penerima */}
          <div className="p-4 rounded-xl bg-[#F4F7FB] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#0B1F3A]">9. Dibagikan Untuk Kelas</span>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setAssignedClassIds(classes.map((c) => c.id))}
                  className="text-[#2878B9] font-semibold hover:underline cursor-pointer"
                >
                  Pilih Semua
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => setAssignedClassIds([])}
                  className="text-red-700 font-semibold hover:underline cursor-pointer"
                >
                  Batalkan Semua
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {classes.map((c) => {
                const checked = assignedClassIds.includes(c.id);
                return (
                  <label
                    key={c.id}
                    className="flex items-center gap-2 bg-white rounded-lg px-3 py-2 border border-[#0B1F3A]/10 text-xs font-medium cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setAssignedClassIds((prev) =>
                          e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id),
                        )
                      }
                    />
                    <span className="truncate">{c.name}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Hadith Details Editor */}
          <div className="p-4 rounded-xl border border-[#0B1F3A]/10 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#0B1F3A]">
                Detail Hadits (Opsional — untuk tugas Murojaah Hadits)
              </span>
              <button
                type="button"
                onClick={addHadithRow}
                className="text-xs font-semibold text-[#2878B9] hover:underline cursor-pointer"
              >
                + Tambah Hadits
              </button>
            </div>
            {hadithDetails.map((h, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={h.isSelected}
                  onChange={(e) =>
                    setHadithDetails((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, isSelected: e.target.checked } : item)),
                    )
                  }
                />
                <input
                  type="number"
                  min={1}
                  value={h.hadithNumber}
                  onChange={(e) =>
                    setHadithDetails((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, hadithNumber: Number(e.target.value) } : item)),
                    )
                  }
                  className="w-20 h-9 rounded-lg border border-[#0B1F3A]/15 px-2 text-xs font-mono-num"
                  placeholder="No"
                />
                <input
                  type="text"
                  value={h.hadithTitle}
                  onChange={(e) =>
                    setHadithDetails((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, hadithTitle: e.target.value } : item)),
                    )
                  }
                  className="flex-1 h-9 rounded-lg border border-[#0B1F3A]/15 px-2.5 text-xs"
                  placeholder="Judul Hadits (misal: Niat)"
                />
                <button
                  type="button"
                  onClick={() => setHadithDetails((prev) => prev.filter((_, i) => i !== idx))}
                  className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>

          {/* Vocabulary Input */}
          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
              Daftar Kosakata Target (Opsional, 1 baris per kosakata)
            </label>
            <textarea
              rows={2}
              value={vocabInput}
              onChange={(e) => setVocabInput(e.target.value)}
              placeholder={`Kitabun (Buku)\nQolamun (Pena)`}
              className="w-full rounded-xl border border-[#0B1F3A]/20 p-3 text-xs"
            />
          </div>

          <div className="flex flex-wrap gap-5 pt-1">
            <label className="flex items-center gap-2 text-xs font-medium text-[#0B1F3A] cursor-pointer">
              <input
                type="checkbox"
                checked={requiresVerification}
                onChange={(e) => setRequiresVerification(e.target.checked)}
              />
              <span>Memerlukan verifikasi admin sebelum skor & bonus masuk</span>
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-[#0B1F3A] cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
              />
              <span>Status Tugas Aktif</span>
            </label>
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-[#0B1F3A]/10">
            <button
              type="button"
              onClick={() => setEditModalOpen(false)}
              className="px-4 py-2.5 rounded-xl border border-[#0B1F3A]/15 text-sm font-medium cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-[#0B1F3A] text-white text-sm font-semibold hover:bg-[#163B64] cursor-pointer"
            >
              {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal DIBAGIKAN UNTUK KELAS */}
      <Modal
        open={Boolean(classModalTask)}
        title="DIBAGIKAN UNTUK KELAS"
        subtitle={classModalTask?.title}
        onClose={() => setClassModalTask(null)}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={() => setModalClassIds(classes.map((c) => c.id))}
              className="inline-flex items-center gap-1 text-[#2878B9] font-semibold hover:underline cursor-pointer"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              <span>Pilih Semua</span>
            </button>
            <button
              type="button"
              onClick={() => setModalClassIds([])}
              className="text-red-700 font-semibold hover:underline cursor-pointer"
            >
              Batalkan Semua
            </button>
          </div>

          <div className="space-y-2">
            {classes.map((c) => {
              const checked = modalClassIds.includes(c.id);
              return (
                <label
                  key={c.id}
                  className="flex items-center gap-3 p-3 rounded-xl border border-[#0B1F3A]/10 hover:bg-[#F4F7FB] cursor-pointer text-sm font-medium"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setModalClassIds((prev) =>
                        e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id),
                      )
                    }
                  />
                  <span>{c.name}</span>
                </label>
              );
            })}
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setClassModalTask(null)}
              className="px-4 py-2.5 rounded-xl border border-[#0B1F3A]/15 text-sm font-medium cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveClassAssignments}
              className="px-5 py-2.5 rounded-xl bg-[#0B1F3A] text-white text-sm font-semibold cursor-pointer"
            >
              {saving ? 'Menyimpan...' : 'Simpan Pembagian Kelas'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Preview Task Modal */}
      <Modal
        open={Boolean(previewTask)}
        title="Preview Tampilan Tugas Orang Tua"
        onClose={() => setPreviewTask(null)}
      >
        {previewTask && (
          <div className="space-y-3 text-sm">
            <p className="text-xs font-mono-num text-[#163B64]/75">
              Hari ke-{previewTask.dayNumber} · {previewTask.taskDate} · Metode:{' '}
              {METHOD_NAMES[previewTask.submissionMethod]}
            </p>
            <h4 className="text-lg font-bold text-[#0B1F3A]">{previewTask.title}</h4>
            <p className="text-[#163B64]">{previewTask.instructions}</p>
            <p className="font-mono-num font-semibold text-[#2878B9]">
              Target Minimal: {previewTask.minTarget} {previewTask.targetUnit}
            </p>
            {previewTask.hadithDetails.length > 0 && (
              <div className="bg-[#F4F7FB] rounded-xl p-3 space-y-1">
                <strong className="text-xs block">Daftar Hadits:</strong>
                {previewTask.hadithDetails.map((h) => (
                  <p key={h.id} className="text-xs font-mono-num">
                    Hadits {h.hadithNumber}: {h.hadithTitle}
                  </p>
                ))}
              </div>
            )}
            {previewTask.vocabularyList && previewTask.vocabularyList.length > 0 && (
              <div className="bg-[#F4F7FB] rounded-xl p-3">
                <strong className="text-xs block mb-1">Kosakata Target:</strong>
                <p className="text-xs">{previewTask.vocabularyList.join(' · ')}</p>
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Tugas Harian?"
        message={`Menghapus tugas "${deleteTarget?.title}" akan menghitung ulang progres seluruh santri pada periode terkait.`}
        loading={saving}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
