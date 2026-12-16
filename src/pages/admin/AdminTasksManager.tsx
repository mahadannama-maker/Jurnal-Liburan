import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Calendar,
  CheckSquare,
  ChevronDown,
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

type ScheduleMode = 'specific' | 'range' | 'daily';

interface PeriodDayOption {
  dayNumber: number;
  taskDate: string;
  shortDate: string;
}

const MONTH_SHORT_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

function formatShortDateId(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const day = Number(parts[2]);
  const monthIdx = Number(parts[1]) - 1;
  const monthName = MONTH_SHORT_ID[monthIdx] || parts[1];
  return `${day} ${monthName}`;
}

function addDaysIso(baseIsoDate: string, offsetDays: number): string {
  const date = new Date(`${baseIsoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return baseIsoDate;
  date.setUTCDate(date.getUTCDate() + Math.max(0, Math.floor(offsetDays)));
  return date.toISOString().slice(0, 10);
}

function buildPeriodDayOptions(period?: HolidayPeriod): PeriodDayOption[] {
  if (!period?.startDate || !period?.endDate) return [];
  const start = new Date(`${period.startDate}T00:00:00Z`);
  const end = new Date(`${period.endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return [];

  const options: PeriodDayOption[] = [];
  const cursor = new Date(start);
  let idx = 1;
  while (cursor <= end && idx <= 90) {
    const taskDate = cursor.toISOString().slice(0, 10);
    options.push({
      dayNumber: idx,
      taskDate,
      shortDate: formatShortDateId(taskDate),
    });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    idx += 1;
  }
  return options;
}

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
  const defaultPeriodId = activePeriodId || periods[0]?.id || '';
  const [filterPeriodIds, setFilterPeriodIds] = useState<string[]>(() =>
    defaultPeriodId ? [defaultPeriodId] : [],
  );
  const [filterClassIds, setFilterClassIds] = useState<string[]>([]);
  const [filterDayNumbers, setFilterDayNumbers] = useState<number[]>([]);
  const [openFilterDropdown, setOpenFilterDropdown] = useState<'period' | 'class' | 'day' | null>(
    null,
  );
  const filterContainerRef = useRef<HTMLDivElement | null>(null);
  const [tasks, setTasks] = useState<HolidayTask[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  const [bulkEditModalOpen, setBulkEditModalOpen] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  // Bulk edit form states
  const [bulkApplyClasses, setBulkApplyClasses] = useState(false);
  const [bulkClassIds, setBulkClassIds] = useState<string[]>([]);
  const [bulkApplyTarget, setBulkApplyTarget] = useState(false);
  const [bulkMinTarget, setBulkMinTarget] = useState(1);
  const [bulkTargetUnit, setBulkTargetUnit] = useState('Halaman');
  const [bulkApplyMethod, setBulkApplyMethod] = useState(false);
  const [bulkMethod, setBulkMethod] = useState<SubmissionMethod>('checklist');
  const [bulkApplyDeadline, setBulkApplyDeadline] = useState(false);
  const [bulkDeadlineOffset, setBulkDeadlineOffset] = useState(0);
  const [bulkDeadlineTime, setBulkDeadlineTime] = useState('21:00');
  const [bulkActiveChoice, setBulkActiveChoice] = useState<'unchanged' | 'active' | 'inactive'>(
    'unchanged',
  );
  const [bulkVerifyChoice, setBulkVerifyChoice] = useState<'unchanged' | 'required' | 'auto'>(
    'unchanged',
  );
  const [bulkMurojaahChoice, setBulkMurojaahChoice] = useState<
    'unchanged' | 'enable' | 'disable'
  >('unchanged');
  const [bulkQuranChoice, setBulkQuranChoice] = useState<'unchanged' | 'enable' | 'disable'>(
    'unchanged',
  );

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<HolidayTask | null>(null);
  const [classModalTask, setClassModalTask] = useState<HolidayTask | null>(null);
  const [previewTask, setPreviewTask] = useState<HolidayTask | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<HolidayTask | null>(null);
  const [saving, setSaving] = useState(false);

  // Task form states
  const [modalPeriodId, setModalPeriodId] = useState(defaultPeriodId);
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [dayNumber, setDayNumber] = useState(1);
  const [taskDate, setTaskDate] = useState('');
  const [scheduleMode, setScheduleMode] = useState<ScheduleMode>('specific');
  const [selectedScheduleDates, setSelectedScheduleDates] = useState<string[]>([]);
  const [rangeStartDay, setRangeStartDay] = useState(1);
  const [rangeEndDay, setRangeEndDay] = useState(1);
  const [syncExistingSameTitle, setSyncExistingSameTitle] = useState(true);
  const [minTarget, setMinTarget] = useState(1);
  const [targetUnit, setTargetUnit] = useState('Halaman');
  const [submissionMethod, setSubmissionMethod] = useState<SubmissionMethod>('checklist');
  const [deadlineOffsetDays, setDeadlineOffsetDays] = useState(0);
  const [deadlineTime, setDeadlineTime] = useState('21:00');
  const [requiresVerification, setRequiresVerification] = useState(false);
  const [requireMurojaahDetail, setRequireMurojaahDetail] = useState(false);
  const [requireQuranLog, setRequireQuranLog] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [sortOrder, setSortOrder] = useState(1);
  const [assignedClassIds, setAssignedClassIds] = useState<string[]>([]);
  const [hadithDetails, setHadithDetails] = useState<
    Array<{ hadithNumber: number; hadithTitle: string; isSelected: boolean }>
  >([]);
  const [vocabInput, setVocabInput] = useState('');

  // Quick class-assignment modal state
  const [modalClassIds, setModalClassIds] = useState<string[]>([]);

  const selectedModalPeriod = useMemo(
    () => periods.find((p) => p.id === modalPeriodId) || periods[0],
    [periods, modalPeriodId],
  );
  const periodDays = useMemo(
    () => buildPeriodDayOptions(selectedModalPeriod),
    [selectedModalPeriod],
  );

  // Build union of days across filtered periods + loaded tasks for the Day checklist filter
  const filterDayOptions = useMemo(() => {
    const targetPeriods =
      filterPeriodIds.length > 0
        ? periods.filter((p) => filterPeriodIds.includes(p.id))
        : periods;

    const map = new Map<number, { dayNumber: number; sampleDates: string[]; taskCount: number }>();

    for (const p of targetPeriods) {
      for (const d of buildPeriodDayOptions(p)) {
        const entry = map.get(d.dayNumber) || {
          dayNumber: d.dayNumber,
          sampleDates: [],
          taskCount: 0,
        };
        if (!entry.sampleDates.includes(d.shortDate)) {
          entry.sampleDates.push(d.shortDate);
        }
        map.set(d.dayNumber, entry);
      }
    }

    for (const t of tasks) {
      const entry = map.get(t.dayNumber) || {
        dayNumber: t.dayNumber,
        sampleDates: [],
        taskCount: 0,
      };
      const short = formatShortDateId(t.taskDate);
      if (!entry.sampleDates.includes(short)) {
        entry.sampleDates.push(short);
      }
      entry.taskCount += 1;
      map.set(t.dayNumber, entry);
    }

    return Array.from(map.values()).sort((a, b) => a.dayNumber - b.dayNumber);
  }, [periods, filterPeriodIds, tasks]);

  const effectiveScheduleEntries = useMemo(() => {
    if (periodDays.length === 0) {
      return taskDate ? [{ dayNumber: Math.max(1, dayNumber), taskDate }] : [];
    }
    if (scheduleMode === 'daily') {
      return periodDays.map((d) => ({ dayNumber: d.dayNumber, taskDate: d.taskDate }));
    }
    if (scheduleMode === 'range') {
      const minD = Math.min(rangeStartDay, rangeEndDay);
      const maxD = Math.max(rangeStartDay, rangeEndDay);
      return periodDays
        .filter((d) => d.dayNumber >= minD && d.dayNumber <= maxD)
        .map((d) => ({ dayNumber: d.dayNumber, taskDate: d.taskDate }));
    }
    const dayByDate = new Map(periodDays.map((d) => [d.taskDate, d.dayNumber]));
    const customFallback =
      taskDate && !dayByDate.has(taskDate) && selectedScheduleDates.includes(taskDate)
        ? [{ dayNumber: Math.max(1, dayNumber), taskDate }]
        : [];
    const fromPeriod = periodDays
      .filter((d) => selectedScheduleDates.includes(d.taskDate))
      .map((d) => ({ dayNumber: d.dayNumber, taskDate: d.taskDate }));
    return [...fromPeriod, ...customFallback].sort(
      (a, b) => a.dayNumber - b.dayNumber || a.taskDate.localeCompare(b.taskDate),
    );
  }, [periodDays, scheduleMode, rangeStartDay, rangeEndDay, selectedScheduleDates, dayNumber, taskDate]);

  const existingSameTitleDates = useMemo(() => {
    const cleanTitle = title.trim().toLowerCase();
    if (!cleanTitle) return new Set<string>();
    return new Set(
      tasks
        .filter(
          (t) =>
            t.periodId === modalPeriodId &&
            t.id !== editingTask?.id &&
            t.title.trim().toLowerCase() === cleanTitle,
        )
        .map((t) => t.taskDate),
    );
  }, [tasks, title, editingTask, modalPeriodId]);

  const filterPeriodKey = filterPeriodIds.join(',');
  const filterClassKey = filterClassIds.join(',');

  async function loadTasks() {
    if (periods.length === 0) {
      setTasks([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (filterPeriodIds.length > 0) {
        qs.set('periodIds', filterPeriodIds.join(','));
      }
      if (filterClassIds.length > 0) {
        qs.set('classIds', filterClassIds.join(','));
      }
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
    if (filterPeriodIds.length === 0 && (activePeriodId || periods[0]?.id)) {
      const fallback = activePeriodId || periods[0]?.id;
      if (fallback) setFilterPeriodIds([fallback]);
    }
  }, [activePeriodId, periods]);

  useEffect(() => {
    loadTasks();
  }, [filterPeriodKey, filterClassKey, periods.length]);

  useEffect(() => {
    setSelectedTaskIds((prev) => prev.filter((id) => tasks.some((t) => t.id === id)));
  }, [tasks]);

  useEffect(() => {
    if (!openFilterDropdown) return;
    function handleOutside(ev: MouseEvent) {
      if (
        filterContainerRef.current &&
        !filterContainerRef.current.contains(ev.target as Node)
      ) {
        setOpenFilterDropdown(null);
      }
    }
    function handleKey(ev: KeyboardEvent) {
      if (ev.key === 'Escape') setOpenFilterDropdown(null);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [openFilterDropdown]);

  function handleModalPeriodChange(nextPeriodId: string) {
    setModalPeriodId(nextPeriodId);
    const nextPeriod = periods.find((p) => p.id === nextPeriodId);
    const nextDays = buildPeriodDayOptions(nextPeriod);
    if (nextDays.length > 0) {
      const initialDay = nextDays[0];
      setSelectedScheduleDates([initialDay.taskDate]);
      setDayNumber(initialDay.dayNumber);
      setTaskDate(initialDay.taskDate);
      setRangeStartDay(initialDay.dayNumber);
      setRangeEndDay(nextDays[nextDays.length - 1].dayNumber);
    } else {
      setSelectedScheduleDates([]);
      setTaskDate(nextPeriod?.startDate || new Date().toISOString().slice(0, 10));
      setDayNumber(1);
    }
  }

  function openAddModal() {
    const initialPeriodId = activePeriodId || periods[0]?.id || '';
    const initialPeriod = periods.find((p) => p.id === initialPeriodId);
    const initialPeriodDays = buildPeriodDayOptions(initialPeriod);
    const firstDay = initialPeriodDays[0];
    const baseDate =
      firstDay?.taskDate ||
      initialPeriod?.startDate ||
      new Date().toISOString().slice(0, 10);
    const lastDayNum =
      initialPeriodDays[initialPeriodDays.length - 1]?.dayNumber || 1;

    setEditingTask(null);
    setModalPeriodId(initialPeriodId);
    setTitle('');
    setInstructions('');
    setDayNumber(firstDay?.dayNumber || 1);
    setTaskDate(baseDate);
    setScheduleMode('specific');
    setSelectedScheduleDates([baseDate]);
    setRangeStartDay(1);
    setRangeEndDay(lastDayNum);
    setSyncExistingSameTitle(true);
    setMinTarget(1);
    setTargetUnit('Halaman');
    setSubmissionMethod('checklist');
    setDeadlineOffsetDays(0);
    setDeadlineTime('21:00');
    setRequiresVerification(false);
    setRequireMurojaahDetail(false);
    setRequireQuranLog(false);
    setIsActive(true);
    setSortOrder(tasks.length + 1);
    setAssignedClassIds(classes.map((c) => c.id));
    setHadithDetails([]);
    setVocabInput('');
    setEditModalOpen(true);
  }

  function openEditModal(t: HolidayTask) {
    const targetPeriod = periods.find((p) => p.id === t.periodId);
    const targetDays = buildPeriodDayOptions(targetPeriod);
    const lastDayNum = targetDays[targetDays.length - 1]?.dayNumber || t.dayNumber;
    const dlSlice = t.deadline.slice(0, 16);
    const timePart = dlSlice.includes('T') ? dlSlice.split('T')[1]?.slice(0, 5) || '21:00' : '21:00';
    const taskMs = Date.parse(`${t.taskDate}T00:00:00Z`);
    const dlMs = Date.parse(`${t.deadline.slice(0, 10)}T00:00:00Z`);
    const computedOffset =
      !Number.isNaN(taskMs) && !Number.isNaN(dlMs)
        ? Math.max(0, Math.round((dlMs - taskMs) / 86400000))
        : 0;
    setEditingTask(t);
    setModalPeriodId(t.periodId);
    setTitle(t.title);
    setInstructions(t.instructions);
    setDayNumber(t.dayNumber);
    setTaskDate(t.taskDate);
    setScheduleMode('specific');
    setSelectedScheduleDates([t.taskDate]);
    setRangeStartDay(t.dayNumber);
    setRangeEndDay(Math.max(t.dayNumber, lastDayNum));
    setSyncExistingSameTitle(true);
    setMinTarget(t.minTarget);
    setTargetUnit(t.targetUnit);
    setSubmissionMethod(t.submissionMethod);
    setDeadlineOffsetDays(computedOffset);
    setDeadlineTime(timePart);
    setRequiresVerification(t.requiresVerification);
    setRequireMurojaahDetail(Boolean(t.requireMurojaahDetail));
    setRequireQuranLog(Boolean(t.requireQuranLog));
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

  function toggleSpecificDate(d: PeriodDayOption) {
    setSelectedScheduleDates((prev) => {
      const next = prev.includes(d.taskDate)
        ? prev.filter((item) => item !== d.taskDate)
        : [...prev, d.taskDate];
      if (next.length === 1) {
        const matched = periodDays.find((opt) => opt.taskDate === next[0]);
        if (matched) {
          setDayNumber(matched.dayNumber);
          setTaskDate(matched.taskDate);
        }
      }
      return next;
    });
  }

  function toggleFilterPeriod(id: string) {
    setFilterPeriodIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  function toggleFilterClass(id: string) {
    setFilterClassIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  function toggleFilterDay(dNum: number) {
    setFilterDayNumbers((prev) =>
      prev.includes(dNum) ? prev.filter((item) => item !== dNum) : [...prev, dNum],
    );
  }

  async function handleSaveTask(e: React.FormEvent) {
    e.preventDefault();
    if (!modalPeriodId) {
      showToast('Pilih periode liburan terlebih dahulu.', 'error');
      return;
    }
    if (effectiveScheduleEntries.length === 0) {
      showToast('Pilih minimal satu hari atau tanggal pelaksanaan tugas.', 'error');
      return;
    }
    setSaving(true);
    try {
      const vocabList = vocabInput
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const primaryEntry = effectiveScheduleEntries[0];
      const safeOffset = Math.max(0, Math.min(60, Math.floor(Number(deadlineOffsetDays || 0))));
      const safeTime = deadlineTime || '21:00';
      const computedDeadline = `${addDaysIso(primaryEntry.taskDate, safeOffset)}T${safeTime}`;

      const payload = {
        periodId: modalPeriodId,
        title,
        instructions,
        dayNumber: primaryEntry.dayNumber,
        taskDate: primaryEntry.taskDate,
        scheduleDates: effectiveScheduleEntries,
        syncExistingSameTitle,
        minTarget,
        targetUnit,
        submissionMethod,
        deadline: computedDeadline,
        deadlineOffsetDays: safeOffset,
        deadlineTime: safeTime,
        requiresVerification,
        requireMurojaahDetail,
        requireQuranLog,
        isActive,
        sortOrder,
        assignedClassIds,
        hadithDetails,
        vocabularyList: vocabList,
      };
      if (editingTask) {
        const res = await apiFetch<{ updatedCount?: number; createdCount?: number }>(
          `/api/admin/tasks/${editingTask.id}`,
          {
            method: 'PUT',
            authRole: 'admin',
            body: JSON.stringify(payload),
          },
        );
        const upd = res.updatedCount ?? 1;
        const crt = res.createdCount ?? 0;
        if (upd > 1 || crt > 0) {
          showToast(
            `Perubahan disimpan: ${upd} tugas diperbarui${crt > 0 ? ` & ${crt} hari baru ditambahkan` : ''}.`,
          );
        } else {
          showToast('Perubahan tugas berhasil disimpan.');
        }
      } else {
        const res = await apiFetch<{ createdCount?: number }>('/api/admin/tasks', {
          method: 'POST',
          authRole: 'admin',
          body: JSON.stringify(payload),
        });
        const cnt = res.createdCount ?? effectiveScheduleEntries.length;
        showToast(
          cnt > 1
            ? `Tugas harian berhasil dijadwalkan untuk ${cnt} hari.`
            : 'Tugas harian baru berhasil ditambahkan.',
        );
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

  async function confirmBulkDelete() {
    if (selectedVisibleIds.length === 0) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ deletedCount: number }>('/api/admin/tasks/bulk-delete', {
        method: 'POST',
        authRole: 'admin',
        body: JSON.stringify({ taskIds: selectedVisibleIds }),
      });
      showToast(`${res.deletedCount} tugas terpilih berhasil dihapus.`, 'info');
      setSelectedTaskIds([]);
      setBulkDeleteOpen(false);
      loadTasks();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus tugas terpilih.', 'error');
    } finally {
      setSaving(false);
    }
  }

  function openBulkEditModal() {
    const firstSelected = displayedTasks.find((t) => selectedVisibleSet.has(t.id));
    setBulkApplyClasses(false);
    setBulkClassIds(
      firstSelected ? [...firstSelected.assignedClassIds] : classes.map((c) => c.id),
    );
    setBulkApplyTarget(false);
    setBulkMinTarget(firstSelected?.minTarget || 1);
    setBulkTargetUnit(firstSelected?.targetUnit || 'Halaman');
    setBulkApplyMethod(false);
    setBulkMethod(firstSelected?.submissionMethod || 'checklist');
    setBulkApplyDeadline(false);
    setBulkDeadlineOffset(0);
    setBulkDeadlineTime('21:00');
    setBulkActiveChoice('unchanged');
    setBulkVerifyChoice('unchanged');
    setBulkMurojaahChoice('unchanged');
    setBulkQuranChoice('unchanged');
    setBulkEditModalOpen(true);
  }

  async function handleSaveBulkEdit(e: React.FormEvent) {
    e.preventDefault();
    if (selectedVisibleIds.length === 0) return;

    const updates: Record<string, unknown> = {};
    if (bulkApplyClasses) updates.assignedClassIds = bulkClassIds;
    if (bulkApplyTarget) {
      if (!bulkTargetUnit.trim()) {
        showToast('Satuan target tidak boleh kosong.', 'error');
        return;
      }
      updates.minTarget = Math.max(1, Number(bulkMinTarget || 1));
      updates.targetUnit = bulkTargetUnit.trim();
    }
    if (bulkApplyMethod) updates.submissionMethod = bulkMethod;
    if (bulkApplyDeadline) {
      updates.deadlineOffsetDays = Math.max(0, Math.min(90, Math.floor(bulkDeadlineOffset)));
      updates.deadlineTime = bulkDeadlineTime || '21:00';
    }
    if (bulkActiveChoice !== 'unchanged') updates.isActive = bulkActiveChoice === 'active';
    if (bulkVerifyChoice !== 'unchanged')
      updates.requiresVerification = bulkVerifyChoice === 'required';
    if (bulkMurojaahChoice !== 'unchanged')
      updates.requireMurojaahDetail = bulkMurojaahChoice === 'enable';
    if (bulkQuranChoice !== 'unchanged') updates.requireQuranLog = bulkQuranChoice === 'enable';

    if (Object.keys(updates).length === 0) {
      showToast('Pilih minimal satu perubahan yang ingin diterapkan.', 'error');
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch<{ updatedCount: number }>('/api/admin/tasks/bulk-update', {
        method: 'POST',
        authRole: 'admin',
        body: JSON.stringify({
          taskIds: selectedVisibleIds,
          updates,
        }),
      });
      showToast(`${res.updatedCount} tugas berhasil diperbarui sekaligus.`);
      setBulkEditModalOpen(false);
      setSelectedTaskIds([]);
      loadTasks();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menerapkan edit masal.', 'error');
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
  const periodMap = new Map(periods.map((p) => [p.id, p]));

  const displayedTasks = useMemo(() => {
    if (filterDayNumbers.length === 0) return tasks;
    const allowedDays = new Set(filterDayNumbers);
    return tasks.filter((t) => allowedDays.has(t.dayNumber));
  }, [tasks, filterDayNumbers]);

  const displayedIdSet = useMemo(
    () => new Set(displayedTasks.map((t) => t.id)),
    [displayedTasks],
  );
  const selectedVisibleIds = useMemo(
    () => selectedTaskIds.filter((id) => displayedIdSet.has(id)),
    [selectedTaskIds, displayedIdSet],
  );
  const selectedVisibleSet = useMemo(
    () => new Set(selectedVisibleIds),
    [selectedVisibleIds],
  );
  const allVisibleSelected =
    displayedTasks.length > 0 && selectedVisibleIds.length === displayedTasks.length;

  function toggleSelectAllVisible() {
    if (allVisibleSelected) {
      setSelectedTaskIds((prev) => prev.filter((id) => !displayedIdSet.has(id)));
    } else {
      setSelectedTaskIds((prev) => Array.from(new Set([...prev, ...displayedTasks.map((t) => t.id)])));
    }
  }

  function toggleSelectTask(taskId: string) {
    setSelectedTaskIds((prev) =>
      prev.includes(taskId) ? prev.filter((id) => id !== taskId) : [...prev, taskId],
    );
  }

  const periodFilterLabel =
    filterPeriodIds.length === 0
      ? 'Semua Periode'
      : filterPeriodIds.length === 1
        ? periodMap.get(filterPeriodIds[0])?.name || '1 periode dipilih'
        : `${filterPeriodIds.length} periode dipilih`;

  const classFilterLabel =
    filterClassIds.length === 0
      ? 'Semua Kelas'
      : filterClassIds.length <= 2
        ? filterClassIds
            .map((cid) => classMap.get(cid))
            .filter(Boolean)
            .join(', ')
        : `${filterClassIds.length} kelas dipilih`;

  const sortedSelectedDays = [...filterDayNumbers].sort((a, b) => a - b);
  const dayFilterLabel =
    sortedSelectedDays.length === 0
      ? `Semua Hari (${tasks.length} tugas)`
      : sortedSelectedDays.length <= 3
        ? sortedSelectedDays.map((d) => `Hari ${d}`).join(', ')
        : `${sortedSelectedDays.length} hari dipilih`;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A]">Manajemen Tugas Harian</h2>
          <p className="text-xs sm:text-sm text-[#163B64]/75">
            Atur tugas harian, jadwal fleksibel, target minimal, pencatatan murojaah/Al-Qur&apos;an, serta pembagian per kelas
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

      {/* Compact Dropdown-Checklist Filters */}
      <div
        ref={filterContainerRef}
        className="bg-white rounded-2xl border border-[#0B1F3A]/10 p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 shadow-xs"
      >
        {/* 1. Dropdown Checklist: Periode Liburan */}
        <div className="relative">
          <label className="block text-xs font-medium text-[#163B64] mb-1">Periode Liburan</label>
          <button
            type="button"
            onClick={() =>
              setOpenFilterDropdown((prev) => (prev === 'period' ? null : 'period'))
            }
            className="w-full h-11 rounded-xl border border-[#0B1F3A]/15 px-3 text-sm bg-white flex items-center justify-between gap-2 text-left text-[#0B1F3A] hover:border-[#2878B9] cursor-pointer"
          >
            <span className="truncate">{periodFilterLabel}</span>
            <ChevronDown
              className={`w-4 h-4 text-[#163B64]/70 shrink-0 transition-transform ${
                openFilterDropdown === 'period' ? 'rotate-180' : ''
              }`}
            />
          </button>

          {openFilterDropdown === 'period' && (
            <div className="absolute left-0 right-0 top-full mt-1.5 z-30 bg-white rounded-xl border border-[#0B1F3A]/15 shadow-xl p-2.5 space-y-2">
              <div className="flex items-center justify-between text-[11px] px-1">
                <span className="font-semibold text-[#163B64]">Pilih Periode</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFilterPeriodIds(periods.map((p) => p.id))}
                    className="text-[#2878B9] font-semibold hover:underline cursor-pointer"
                  >
                    Semua
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => setFilterPeriodIds(defaultPeriodId ? [defaultPeriodId] : [])}
                    className="text-[#163B64] font-semibold hover:underline cursor-pointer"
                  >
                    Aktif
                  </button>
                </div>
              </div>
              <div className="max-h-56 overflow-y-auto space-y-1 pr-0.5">
                {periods.map((p) => {
                  const checked = filterPeriodIds.includes(p.id);
                  return (
                    <label
                      key={p.id}
                      className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'bg-[#F4F7FB] text-[#0B1F3A] font-semibold'
                          : 'text-[#163B64] hover:bg-[#F4F7FB]/60'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleFilterPeriod(p.id)}
                        className="cursor-pointer shrink-0"
                      />
                      <span className="truncate flex-1">{p.name}</span>
                      {p.status === 'active' && (
                        <span className="text-[10px] font-semibold text-emerald-700 shrink-0">
                          Aktif
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* 2. Dropdown Checklist: Filter Kelas Penerima */}
        <div className="relative">
          <label className="block text-xs font-medium text-[#163B64] mb-1">
            Filter Kelas Penerima
          </label>
          <button
            type="button"
            onClick={() => setOpenFilterDropdown((prev) => (prev === 'class' ? null : 'class'))}
            className="w-full h-11 rounded-xl border border-[#0B1F3A]/15 px-3 text-sm bg-white flex items-center justify-between gap-2 text-left text-[#0B1F3A] hover:border-[#2878B9] cursor-pointer"
          >
            <span className="truncate">{classFilterLabel}</span>
            <ChevronDown
              className={`w-4 h-4 text-[#163B64]/70 shrink-0 transition-transform ${
                openFilterDropdown === 'class' ? 'rotate-180' : ''
              }`}
            />
          </button>

          {openFilterDropdown === 'class' && (
            <div className="absolute left-0 right-0 top-full mt-1.5 z-30 bg-white rounded-xl border border-[#0B1F3A]/15 shadow-xl p-2.5 space-y-2">
              <div className="flex items-center justify-between text-[11px] px-1">
                <span className="font-semibold text-[#163B64]">Pilih Kelas (bisa ganda)</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFilterClassIds(classes.map((c) => c.id))}
                    className="text-[#2878B9] font-semibold hover:underline cursor-pointer"
                  >
                    Semua
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => setFilterClassIds([])}
                    className="text-red-700 font-semibold hover:underline cursor-pointer"
                  >
                    Reset
                  </button>
                </div>
              </div>
              <div className="max-h-56 overflow-y-auto space-y-1 pr-0.5">
                {classes.map((c) => {
                  const checked = filterClassIds.includes(c.id);
                  return (
                    <label
                      key={c.id}
                      className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'bg-[#F4F7FB] text-[#0B1F3A] font-semibold'
                          : 'text-[#163B64] hover:bg-[#F4F7FB]/60'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleFilterClass(c.id)}
                        className="cursor-pointer shrink-0"
                      />
                      <span className="truncate flex-1">{c.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* 3. Dropdown Checklist: Filter Hari Pelaksanaan */}
        <div className="relative">
          <label className="block text-xs font-medium text-[#163B64] mb-1">
            Filter Hari Pelaksanaan
          </label>
          <button
            type="button"
            onClick={() => setOpenFilterDropdown((prev) => (prev === 'day' ? null : 'day'))}
            className="w-full h-11 rounded-xl border border-[#0B1F3A]/15 px-3 text-sm bg-white flex items-center justify-between gap-2 text-left text-[#0B1F3A] hover:border-[#2878B9] cursor-pointer"
          >
            <span className="truncate">{dayFilterLabel}</span>
            <ChevronDown
              className={`w-4 h-4 text-[#163B64]/70 shrink-0 transition-transform ${
                openFilterDropdown === 'day' ? 'rotate-180' : ''
              }`}
            />
          </button>

          {openFilterDropdown === 'day' && (
            <div className="absolute left-0 right-0 top-full mt-1.5 z-30 bg-white rounded-xl border border-[#0B1F3A]/15 shadow-xl p-2.5 space-y-2">
              <div className="flex items-center justify-between text-[11px] px-1">
                <span className="font-semibold text-[#163B64]">Pilih Hari (bisa ganda)</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFilterDayNumbers(filterDayOptions.map((d) => d.dayNumber))}
                    className="text-[#2878B9] font-semibold hover:underline cursor-pointer"
                  >
                    Semua
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => setFilterDayNumbers([])}
                    className="text-red-700 font-semibold hover:underline cursor-pointer"
                  >
                    Reset
                  </button>
                </div>
              </div>
              <div className="max-h-56 overflow-y-auto space-y-1 pr-0.5">
                {filterDayOptions.length === 0 ? (
                  <p className="text-[11px] text-[#163B64]/70 py-2 px-1">
                    Belum ada jadwal hari pada periode ini.
                  </p>
                ) : (
                  filterDayOptions.map((opt) => {
                    const checked = filterDayNumbers.includes(opt.dayNumber);
                    return (
                      <label
                        key={opt.dayNumber}
                        className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs cursor-pointer transition-colors ${
                          checked
                            ? 'bg-[#F4F7FB] text-[#0B1F3A] font-semibold'
                            : 'text-[#163B64] hover:bg-[#F4F7FB]/60'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleFilterDay(opt.dayNumber)}
                          className="cursor-pointer shrink-0"
                        />
                        <span className="font-mono-num flex-1 truncate">
                          Hari ke-{opt.dayNumber}{' '}
                          {opt.sampleDates[0] ? `(${opt.sampleDates[0]})` : ''}
                        </span>
                        {opt.taskCount > 0 && (
                          <span className="text-[10px] font-mono-num text-[#2878B9] shrink-0">
                            {opt.taskCount} tugas
                          </span>
                        )}
                      </label>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bulk Selection & Action Bar */}
      {!loading && displayedTasks.length > 0 && (
        <div className="bg-[#F4F7FB] rounded-2xl border border-[#0B1F3A]/12 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2.5 text-xs sm:text-sm font-semibold text-[#0B1F3A] cursor-pointer">
            <input
              type="checkbox"
              checked={allVisibleSelected}
              onChange={toggleSelectAllVisible}
              className="w-4 h-4 cursor-pointer"
            />
            <span>
              Pilih Semua ({displayedTasks.length} tugas tampil)
              {selectedVisibleIds.length > 0 && (
                <span className="ml-2 text-[#2878B9] font-mono-num">
                  · {selectedVisibleIds.length} dipilih
                </span>
              )}
            </span>
          </label>

          {selectedVisibleIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={openBulkEditModal}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#163B64] text-white text-xs font-semibold hover:bg-[#0B1F3A] cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Edit Masal ({selectedVisibleIds.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setBulkDeleteOpen(true)}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Hapus Terpilih ({selectedVisibleIds.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedTaskIds([])}
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#0B1F3A]/15 bg-white text-xs font-medium text-[#163B64] hover:bg-white/80 cursor-pointer"
              >
                Batal Pilih
              </button>
            </div>
          )}
        </div>
      )}

      {/* Task List */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-32 rounded-2xl bg-white border border-[#0B1F3A]/8 animate-pulse" />
          ))}
        </div>
      ) : displayedTasks.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#0B1F3A]/10 p-10 text-center">
          <p className="text-sm text-[#163B64]/75">Belum ada tugas pada filter ini.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {displayedTasks.map((t) => {
            const classNames = t.assignedClassIds.map((cid) => classMap.get(cid)).filter(Boolean);
            const taskPeriodName = periodMap.get(t.periodId)?.name;
            const isSelected = selectedVisibleSet.has(t.id);
            return (
              <div
                key={t.id}
                className={`bg-white rounded-2xl border p-5 shadow-xs space-y-3 transition-colors ${
                  isSelected
                    ? 'border-[#2878B9] ring-1 ring-[#2878B9]/20'
                    : 'border-[#0B1F3A]/10'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      aria-label={`Pilih tugas ${t.title}`}
                      checked={isSelected}
                      onChange={() => toggleSelectTask(t.id)}
                      className="mt-1 w-4 h-4 cursor-pointer shrink-0"
                    />
                    <div>
                      <p className="text-xs font-mono-num text-[#163B64]/75">
                        {taskPeriodName ? `${taskPeriodName} · ` : ''}Hari ke-{t.dayNumber} · {t.taskDate} · Batas {t.deadline.replace('T', ' ').slice(0, 16)} · Target{' '}
                        {t.minTarget} {t.targetUnit} · {METHOD_NAMES[t.submissionMethod]} ·{' '}
                        {t.isActive ? 'Aktif' : 'Nonaktif'}
                      </p>
                      <h3 className="text-base sm:text-lg font-bold text-[#0B1F3A] mt-0.5">{t.title}</h3>
                      <p className="text-xs sm:text-sm text-[#163B64]/80 mt-1">{t.instructions}</p>
                      {(t.requireMurojaahDetail || t.requireQuranLog) && (
                        <p className="text-xs text-emerald-700 font-medium mt-1.5">
                          Fitur Input Santri:{' '}
                          {[
                            t.requireMurojaahDetail ? `Bagian Murojaah (${t.targetUnit})` : null,
                            t.requireQuranLog ? "Pencatatan Al-Qur'an (Surat & Ayat)" : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                      <p className="text-xs text-[#2878B9] font-medium mt-1.5">
                        Kelas penerima: {classNames.length > 0 ? classNames.join(', ') : 'Belum dibagikan ke kelas mana pun'}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0 pl-7 lg:pl-0">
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
        subtitle="Pilih periode liburan, jadwal pelaksanaan, target minimal, dan pengaturan input santri"
        onClose={() => setEditModalOpen(false)}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSaveTask} className="space-y-4">
          {/* 1. Periode Liburan Selector */}
          <div className="p-3.5 rounded-xl bg-[#F4F7FB] border border-[#0B1F3A]/10">
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
              1. Periode Liburan
            </label>
            <select
              value={modalPeriodId}
              disabled={Boolean(editingTask)}
              onChange={(e) => handleModalPeriodChange(e.target.value)}
              className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm bg-white disabled:bg-slate-100 disabled:text-[#163B64]"
            >
              {periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.startDate} s.d. {p.endDate})
                </option>
              ))}
            </select>
            {editingTask && (
              <p className="text-[11px] text-[#163B64]/75 mt-1">
                Periode mengikuti tugas yang sedang diedit.
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">2. Nama Tugas</label>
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
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">3. Deskripsi / Instruksi</label>
            <textarea
              rows={2}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              className="w-full rounded-xl border border-[#0B1F3A]/20 p-3 text-sm"
            />
          </div>

          {/* 4. Jadwal Pemberian Tugas */}
          <div className="p-4 rounded-xl bg-[#F4F7FB] border border-[#0B1F3A]/10 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#2878B9]" />
                <span className="text-xs font-semibold text-[#0B1F3A]">
                  4. Jadwal Pemberian Tugas
                </span>
              </div>
              <span className="text-xs font-mono-num font-semibold text-[#2878B9]">
                {effectiveScheduleEntries.length} hari terpilih
              </span>
            </div>

            {periodDays.length > 0 ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setScheduleMode('daily')}
                    className={`px-3 py-2 rounded-xl border text-xs font-semibold text-left transition-colors cursor-pointer ${
                      scheduleMode === 'daily'
                        ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                        : 'bg-white text-[#0B1F3A] border-[#0B1F3A]/15 hover:bg-white/80'
                    }`}
                  >
                    Setiap Hari Selama Periode ({periodDays.length} hari)
                  </button>
                  <button
                    type="button"
                    onClick={() => setScheduleMode('range')}
                    className={`px-3 py-2 rounded-xl border text-xs font-semibold text-left transition-colors cursor-pointer ${
                      scheduleMode === 'range'
                        ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                        : 'bg-white text-[#0B1F3A] border-[#0B1F3A]/15 hover:bg-white/80'
                    }`}
                  >
                    Rentang Hari Tertentu
                  </button>
                  <button
                    type="button"
                    onClick={() => setScheduleMode('specific')}
                    className={`px-3 py-2 rounded-xl border text-xs font-semibold text-left transition-colors cursor-pointer ${
                      scheduleMode === 'specific'
                        ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                        : 'bg-white text-[#0B1F3A] border-[#0B1F3A]/15 hover:bg-white/80'
                    }`}
                  >
                    Pilih Tanggal Tertentu (Checklist)
                  </button>
                </div>

                {scheduleMode === 'daily' && (
                  <div className="rounded-xl bg-white border border-[#2878B9]/25 p-3 text-xs text-[#163B64]">
                    Tugas ini akan dijadwalkan setiap hari selama periode{' '}
                    <strong className="text-[#0B1F3A]">{selectedModalPeriod?.name}</strong> (Hari ke-1
                    s.d. Hari ke-{periodDays[periodDays.length - 1]?.dayNumber}:{' '}
                    <span className="font-mono-num">
                      {periodDays[0]?.taskDate} s.d.{' '}
                      {periodDays[periodDays.length - 1]?.taskDate}
                    </span>
                    ).
                  </div>
                )}

                {scheduleMode === 'range' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white rounded-xl p-3 border border-[#0B1F3A]/10">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#163B64] mb-1">
                        Dari Hari Ke-
                      </label>
                      <select
                        value={rangeStartDay}
                        onChange={(e) => setRangeStartDay(Number(e.target.value))}
                        className="w-full h-10 rounded-lg border border-[#0B1F3A]/20 px-2.5 text-xs bg-white font-mono-num"
                      >
                        {periodDays.map((d) => (
                          <option key={d.dayNumber} value={d.dayNumber}>
                            Hari ke-{d.dayNumber} ({d.shortDate} · {d.taskDate})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#163B64] mb-1">
                        Sampai Hari Ke-
                      </label>
                      <select
                        value={rangeEndDay}
                        onChange={(e) => setRangeEndDay(Number(e.target.value))}
                        className="w-full h-10 rounded-lg border border-[#0B1F3A]/20 px-2.5 text-xs bg-white font-mono-num"
                      >
                        {periodDays.map((d) => (
                          <option key={d.dayNumber} value={d.dayNumber}>
                            Hari ke-{d.dayNumber} ({d.shortDate} · {d.taskDate})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {scheduleMode === 'specific' && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-[#163B64]/80">
                        Centang tanggal/hari pelaksanaan yang diinginkan:
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedScheduleDates(periodDays.map((d) => d.taskDate))
                          }
                          className="text-[#2878B9] font-semibold hover:underline cursor-pointer"
                        >
                          Pilih Semua
                        </button>
                        <span aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedScheduleDates(
                              editingTask
                                ? [editingTask.taskDate]
                                : periodDays[0]
                                  ? [periodDays[0].taskDate]
                                  : [],
                            )
                          }
                          className="text-red-700 font-semibold hover:underline cursor-pointer"
                        >
                          Reset 1 Hari
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-48 overflow-y-auto pr-1">
                      {periodDays.map((d) => {
                        const checked = selectedScheduleDates.includes(d.taskDate);
                        const alreadyExists = existingSameTitleDates.has(d.taskDate);
                        return (
                          <label
                            key={d.taskDate}
                            className={`flex items-start gap-2 rounded-lg px-2.5 py-2 border text-xs cursor-pointer transition-colors ${
                              checked
                                ? 'bg-white border-[#2878B9] text-[#0B1F3A] shadow-2xs'
                                : 'bg-white/70 border-[#0B1F3A]/10 text-[#163B64] hover:bg-white'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleSpecificDate(d)}
                              className="mt-0.5 cursor-pointer"
                            />
                            <div className="min-w-0 leading-tight">
                              <div className="font-semibold font-mono-num">
                                Hari {d.dayNumber}
                              </div>
                              <div className="text-[11px] text-[#163B64]/75">
                                {d.shortDate}
                              </div>
                              {alreadyExists && (
                                <div className="text-[10px] text-[#2878B9] font-medium">
                                  Sudah ada
                                </div>
                              )}
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                {editingTask && effectiveScheduleEntries.length > 1 && (
                  <label className="flex items-start gap-2 pt-1 text-xs text-[#0B1F3A] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={syncExistingSameTitle}
                      onChange={(e) => setSyncExistingSameTitle(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      Perbarui juga tugas berjudul sama jika sudah ada di hari terpilih lainnya
                      (riwayat pengumpulan santri tetap aman; hari yang belum ada akan dibuatkan baru).
                    </span>
                  </label>
                )}
              </>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Hari Keberapa
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={dayNumber}
                    onChange={(e) => setDayNumber(Number(e.target.value))}
                    className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm font-mono-num bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                    Tanggal Pelaksanaan
                  </label>
                  <input
                    type="date"
                    required
                    value={taskDate}
                    onChange={(e) => setTaskDate(e.target.value)}
                    className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm bg-white"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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

          {/* 7. Pencatatan Tambahan Santri: Murojaah Manual & Hafalan Al-Qur'an */}
          <div className="p-4 rounded-xl bg-[#F4F7FB] border border-[#0B1F3A]/10 space-y-3">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#2878B9]" />
              <span className="text-xs font-semibold text-[#0B1F3A]">
                7. Pengaturan Pencatatan Tambahan Santri (Portal Orang Tua)
              </span>
            </div>

            <label className="flex items-start gap-2.5 bg-white rounded-xl p-3 border border-[#0B1F3A]/10 cursor-pointer">
              <input
                type="checkbox"
                checked={requireMurojaahDetail}
                onChange={(e) => setRequireMurojaahDetail(e.target.checked)}
                className="mt-0.5 cursor-pointer shrink-0"
              />
              <span className="text-xs text-[#0B1F3A]">
                <strong className="block">
                  Aktifkan input bagian yang dimurojaah santri (manual)
                </strong>
                <span className="text-[11px] text-[#163B64]/80 block mt-0.5">
                  Santri mengisi rentang{' '}
                  <strong className="text-[#0B1F3A]">
                    Dari {targetUnit.trim() || 'Bagian'} berapa s.d. {targetUnit.trim() || 'Bagian'} berapa
                  </strong>{' '}
                  mengikuti satuan target di atas (misal Halaman 1–5 atau Bait 1–20).
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 bg-white rounded-xl p-3 border border-[#0B1F3A]/10 cursor-pointer">
              <input
                type="checkbox"
                checked={requireQuranLog}
                onChange={(e) => setRequireQuranLog(e.target.checked)}
                className="mt-0.5 cursor-pointer shrink-0"
              />
              <span className="text-xs text-[#0B1F3A]">
                <strong className="block">
                  Aktifkan pencatatan hafalan Al-Qur&apos;an (Surat &amp; Ayat)
                </strong>
                <span className="text-[11px] text-[#163B64]/80 block mt-0.5">
                  Santri memilih <strong className="text-[#0B1F3A]">Nama Surat &amp; Ayat Awal</strong>{' '}
                  hingga <strong className="text-[#0B1F3A]">Nama Surat &amp; Ayat Akhir</strong> murojaah.
                </span>
              </span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">8. Metode Pengumpulan</label>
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
              <label className="block text-xs font-semibold text-[#0B1F3A] mb-1">9. Urutan Tugas</label>
              <input
                type="number"
                min={1}
                value={sortOrder}
                onChange={(e) => setSortOrder(Number(e.target.value))}
                className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm font-mono-num"
              />
            </div>
          </div>

          {/* 10. Kelonggaran Batas Hari & Jam Pengumpulan */}
          <div className="p-4 rounded-xl bg-[#F4F7FB] border border-[#0B1F3A]/10 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#0B1F3A]">
                10. Batas Pengumpulan & Kelonggaran Hari
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {[0, 1, 2, 3, 7].map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setDeadlineOffsetDays(opt)}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                      deadlineOffsetDays === opt
                        ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                        : 'bg-white text-[#163B64] border-[#0B1F3A]/15 hover:bg-white/80'
                    }`}
                  >
                    {opt === 0 ? 'Hari H (0 hari)' : `+${opt} Hari`}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#163B64] mb-1">
                  Kelonggaran Batas Pengumpulan (Hari setelah tanggal tugas)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    max={60}
                    required
                    value={deadlineOffsetDays}
                    onChange={(e) => setDeadlineOffsetDays(Math.max(0, Number(e.target.value || 0)))}
                    className="w-24 h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm font-mono-num bg-white"
                  />
                  <span className="text-xs text-[#163B64]">
                    hari setelah hari pelaksanaan
                  </span>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#163B64] mb-1">
                  Pada Jam Berapa
                </label>
                <input
                  type="time"
                  required
                  value={deadlineTime}
                  onChange={(e) => setDeadlineTime(e.target.value)}
                  className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 px-3 text-sm font-mono-num bg-white"
                />
              </div>
            </div>

            {effectiveScheduleEntries.length > 0 && (
              <p className="text-[11px] text-[#163B64]/85 bg-white rounded-lg px-3 py-2 border border-[#0B1F3A]/10">
                Contoh batas pengumpulan:{' '}
                <strong className="text-[#0B1F3A] font-mono-num">
                  Tugas {formatShortDateId(effectiveScheduleEntries[0].taskDate)} → maksimal{' '}
                  {formatShortDateId(
                    addDaysIso(effectiveScheduleEntries[0].taskDate, deadlineOffsetDays),
                  )}{' '}
                  pukul {deadlineTime || '21:00'}
                </strong>
                {effectiveScheduleEntries.length > 1 && (
                  <span className="font-mono-num">
                    {' '}
                    · Tugas {formatShortDateId(effectiveScheduleEntries[1].taskDate)} → maksimal{' '}
                    {formatShortDateId(
                      addDaysIso(effectiveScheduleEntries[1].taskDate, deadlineOffsetDays),
                    )}{' '}
                    pukul {deadlineTime || '21:00'}
                  </span>
                )}
              </p>
            )}
          </div>

          {/* 11. Kelas Penerima */}
          <div className="p-4 rounded-xl bg-[#F4F7FB] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#0B1F3A]">11. Dibagikan Untuk Kelas</span>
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
            {previewTask.requireMurojaahDetail && (
              <div className="bg-[#F4F7FB] rounded-xl p-3 space-y-1.5">
                <strong className="text-xs block text-[#0B1F3A]">
                  Input Bagian yang Dimurojaah Santri:
                </strong>
                <p className="text-xs text-[#163B64]">
                  Dari {previewTask.targetUnit} ... sampai {previewTask.targetUnit} ... (wajib diisi santri)
                </p>
              </div>
            )}
            {previewTask.requireQuranLog && (
              <div className="bg-[#F4F7FB] rounded-xl p-3 space-y-1.5">
                <strong className="text-xs block text-[#0B1F3A]">
                  Pencatatan Hafalan Al-Qur&apos;an:
                </strong>
                <p className="text-xs text-[#163B64]">
                  Surat Awal + Ayat Awal s.d. Surat Akhir + Ayat Akhir (wajib dipilih santri)
                </p>
              </div>
            )}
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

      {/* Modal Edit Masal Tugas */}
      <Modal
        open={bulkEditModalOpen}
        title={`Edit Masal (${selectedVisibleIds.length} Tugas Terpilih)`}
        subtitle="Centang bagian yang ingin diperbarui sekaligus; bagian yang tidak dicentang akan tetap mempertahankan nilai masing-masing tugas."
        onClose={() => setBulkEditModalOpen(false)}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSaveBulkEdit} className="space-y-4">
          {/* 1. Target & Satuan */}
          <div className="p-3.5 rounded-xl bg-[#F4F7FB] border border-[#0B1F3A]/10 space-y-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-[#0B1F3A] cursor-pointer">
              <input
                type="checkbox"
                checked={bulkApplyTarget}
                onChange={(e) => setBulkApplyTarget(e.target.checked)}
              />
              <span>Ubah Target Minimal &amp; Satuan Target</span>
            </label>
            {bulkApplyTarget && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[#163B64] mb-1">
                    Target Minimal
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={bulkMinTarget}
                    onChange={(e) => setBulkMinTarget(Math.max(1, Number(e.target.value || 1)))}
                    className="w-full h-10 rounded-lg border border-[#0B1F3A]/20 px-3 text-sm font-mono-num bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#163B64] mb-1">
                    Satuan Target
                  </label>
                  <input
                    type="text"
                    required
                    value={bulkTargetUnit}
                    onChange={(e) => setBulkTargetUnit(e.target.value)}
                    placeholder="Halaman / Hadits / Bait"
                    className="w-full h-10 rounded-lg border border-[#0B1F3A]/20 px-3 text-sm bg-white"
                  />
                </div>
              </div>
            )}
          </div>

          {/* 2. Metode Pengumpulan */}
          <div className="p-3.5 rounded-xl bg-[#F4F7FB] border border-[#0B1F3A]/10 space-y-2.5">
            <label className="flex items-center gap-2 text-xs font-semibold text-[#0B1F3A] cursor-pointer">
              <input
                type="checkbox"
                checked={bulkApplyMethod}
                onChange={(e) => setBulkApplyMethod(e.target.checked)}
              />
              <span>Ubah Metode Pengumpulan</span>
            </label>
            {bulkApplyMethod && (
              <select
                value={bulkMethod}
                onChange={(e) => setBulkMethod(e.target.value as SubmissionMethod)}
                className="w-full h-10 rounded-lg border border-[#0B1F3A]/20 px-3 text-sm bg-white"
              >
                <option value="checklist">Checklist</option>
                <option value="photo">Foto</option>
                <option value="voice_note">Voice Note</option>
                <option value="video_url">URL Video</option>
                <option value="text">Input Teks</option>
              </select>
            )}
          </div>

          {/* 3. Batas Pengumpulan & Kelonggaran Hari */}
          <div className="p-3.5 rounded-xl bg-[#F4F7FB] border border-[#0B1F3A]/10 space-y-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-[#0B1F3A] cursor-pointer">
              <input
                type="checkbox"
                checked={bulkApplyDeadline}
                onChange={(e) => setBulkApplyDeadline(e.target.checked)}
              />
              <span>Ubah Kelonggaran Batas Pengumpulan (Hari &amp; Jam)</span>
            </label>
            {bulkApplyDeadline && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[#163B64] mb-1">
                    Kelonggaran Hari (setelah tanggal tugas)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={bulkDeadlineOffset}
                    onChange={(e) =>
                      setBulkDeadlineOffset(Math.max(0, Number(e.target.value || 0)))
                    }
                    className="w-full h-10 rounded-lg border border-[#0B1F3A]/20 px-3 text-sm font-mono-num bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#163B64] mb-1">
                    Pada Jam
                  </label>
                  <input
                    type="time"
                    value={bulkDeadlineTime}
                    onChange={(e) => setBulkDeadlineTime(e.target.value)}
                    className="w-full h-10 rounded-lg border border-[#0B1F3A]/20 px-3 text-sm font-mono-num bg-white"
                  />
                </div>
              </div>
            )}
          </div>

          {/* 4. Kelas Penerima */}
          <div className="p-3.5 rounded-xl bg-[#F4F7FB] border border-[#0B1F3A]/10 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs font-semibold text-[#0B1F3A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={bulkApplyClasses}
                  onChange={(e) => setBulkApplyClasses(e.target.checked)}
                />
                <span>Ubah Kelas Penerima</span>
              </label>
              {bulkApplyClasses && (
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setBulkClassIds(classes.map((c) => c.id))}
                    className="text-[#2878B9] font-semibold hover:underline cursor-pointer"
                  >
                    Pilih Semua
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => setBulkClassIds([])}
                    className="text-red-700 font-semibold hover:underline cursor-pointer"
                  >
                    Kosongkan
                  </button>
                </div>
              )}
            </div>
            {bulkApplyClasses && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {classes.map((c) => {
                  const checked = bulkClassIds.includes(c.id);
                  return (
                    <label
                      key={c.id}
                      className="flex items-center gap-2 bg-white rounded-lg px-2.5 py-2 border border-[#0B1F3A]/10 text-xs font-medium cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setBulkClassIds((prev) =>
                            e.target.checked
                              ? [...prev, c.id]
                              : prev.filter((id) => id !== c.id),
                          )
                        }
                      />
                      <span className="truncate">{c.name}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* 5. Status & Pengaturan Fitur Santri */}
          <div className="p-3.5 rounded-xl bg-[#F4F7FB] border border-[#0B1F3A]/10 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#0B1F3A] mb-1">
                Status Tugas
              </label>
              <select
                value={bulkActiveChoice}
                onChange={(e) =>
                  setBulkActiveChoice(e.target.value as 'unchanged' | 'active' | 'inactive')
                }
                className="w-full h-10 rounded-lg border border-[#0B1F3A]/15 px-2.5 text-xs bg-white"
              >
                <option value="unchanged">Tidak diubah</option>
                <option value="active">Aktifkan Semua</option>
                <option value="inactive">Nonaktifkan Semua</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#0B1F3A] mb-1">
                Verifikasi Admin
              </label>
              <select
                value={bulkVerifyChoice}
                onChange={(e) =>
                  setBulkVerifyChoice(e.target.value as 'unchanged' | 'required' | 'auto')
                }
                className="w-full h-10 rounded-lg border border-[#0B1F3A]/15 px-2.5 text-xs bg-white"
              >
                <option value="unchanged">Tidak diubah</option>
                <option value="required">Wajib Verifikasi Admin</option>
                <option value="auto">Otomatis Disetujui</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#0B1F3A] mb-1">
                Input Bagian Murojaah (Manual)
              </label>
              <select
                value={bulkMurojaahChoice}
                onChange={(e) =>
                  setBulkMurojaahChoice(e.target.value as 'unchanged' | 'enable' | 'disable')
                }
                className="w-full h-10 rounded-lg border border-[#0B1F3A]/15 px-2.5 text-xs bg-white"
              >
                <option value="unchanged">Tidak diubah</option>
                <option value="enable">Aktifkan</option>
                <option value="disable">Nonaktifkan</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#0B1F3A] mb-1">
                Pencatatan Hafalan Al-Qur&apos;an
              </label>
              <select
                value={bulkQuranChoice}
                onChange={(e) =>
                  setBulkQuranChoice(e.target.value as 'unchanged' | 'enable' | 'disable')
                }
                className="w-full h-10 rounded-lg border border-[#0B1F3A]/15 px-2.5 text-xs bg-white"
              >
                <option value="unchanged">Tidak diubah</option>
                <option value="enable">Aktifkan</option>
                <option value="disable">Nonaktifkan</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-2 border-t border-[#0B1F3A]/10">
            <button
              type="button"
              onClick={() => setBulkEditModalOpen(false)}
              className="px-4 py-2.5 rounded-xl border border-[#0B1F3A]/15 text-sm font-medium cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-[#0B1F3A] text-white text-sm font-semibold hover:bg-[#163B64] cursor-pointer"
            >
              {saving ? 'Menerapkan...' : `Terapkan ke ${selectedVisibleIds.length} Tugas`}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={bulkDeleteOpen}
        title={`Hapus ${selectedVisibleIds.length} Tugas Terpilih?`}
        message="Semua tugas yang dicentang beserta riwayat pengumpulannya pada tugas tersebut akan dihapus, dan progres santri pada periode terkait akan dihitung ulang."
        confirmLabel="Ya, Hapus Terpilih"
        loading={saving}
        onConfirm={confirmBulkDelete}
        onCancel={() => setBulkDeleteOpen(false)}
      />
    </div>
  );
}
