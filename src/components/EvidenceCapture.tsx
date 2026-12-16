import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, Camera, CheckCircle2, ExternalLink, Image as ImageIcon, Loader2, Mic, Pause, Play, RotateCcw, Send, Square, Trash2, Upload } from 'lucide-react';
import { getQuranSurah, QURAN_SURAHS } from '../data/quranSurahs.ts';
import { apiFetch } from '../lib/api.ts';
import type { AppSettings, HolidayTask, SubmissionMeta, TaskSubmission } from '../types/domain.ts';
import { ConfirmDialog } from './Modal.tsx';
import { ProtectedMedia } from './ProtectedMedia.tsx';
import { useToast } from './Toast.tsx';

interface EvidenceCaptureProps {
  task: HolidayTask;
  submission: TaskSubmission | null;
  settings: AppSettings;
  canEdit: boolean;
  lockReason: string | null;
  onSaved: () => void;
}

async function compressImageFile(
  file: File,
  maxSizeKb: number,
  quality: number,
): Promise<{ dataBase64: string; mimeType: string; sizeBytes: number }> {
  const bitmap = await createImageBitmap(file);
  const maxDimension = 1400;
  let width = bitmap.width;
  let height = bitmap.height;
  if (width > maxDimension || height > maxDimension) {
    const ratio = Math.min(maxDimension / width, maxDimension / height);
    width = Math.round(width * ratio);
    height = Math.round(height * ratio);
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Gagal memproses kompresi gambar.');
  ctx.drawImage(bitmap, 0, 0, width, height);

  let currentQuality = Math.min(0.95, Math.max(0.25, quality));
  let blob: Blob | null = null;

  for (let attempt = 0; attempt < 5; attempt++) {
    blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', currentQuality),
    );
    if (blob && blob.size <= maxSizeKb * 1024) break;
    currentQuality = Math.max(0.2, currentQuality - 0.15);
  }

  if (!blob) throw new Error('Kompresi foto gagal.');

  const dataBase64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Gagal membaca hasil kompresi.'));
    reader.readAsDataURL(blob!);
  });

  return { dataBase64, mimeType: 'image/jpeg', sizeBytes: blob.size };
}

export function EvidenceCapture({
  task,
  submission,
  settings,
  canEdit,
  lockReason,
  onSaved,
}: EvidenceCaptureProps) {
  const { showToast } = useToast();

  const [realization, setRealization] = useState<number>(
    submission ? submission.realizationValue : task.minTarget,
  );
  const [textResponse, setTextResponse] = useState<string>(submission?.textResponse || '');
  const [videoUrl, setVideoUrl] = useState<string>(submission?.videoUrl || '');
  const [evidenceKey, setEvidenceKey] = useState<string>(submission?.evidenceKey || '');
  const [evidenceMime, setEvidenceMime] = useState<string>(submission?.evidenceMime || '');

  // Murojaah manual range + Al-Qur'an log states
  const [murojaahStart, setMurojaahStart] = useState<string>(
    submission?.submissionMeta?.murojaahStart || '',
  );
  const [murojaahEnd, setMurojaahEnd] = useState<string>(
    submission?.submissionMeta?.murojaahEnd || '',
  );
  const [quranStartSurah, setQuranStartSurah] = useState<number>(
    submission?.submissionMeta?.quranStartSurah || 0,
  );
  const [quranStartAyah, setQuranStartAyah] = useState<number>(
    submission?.submissionMeta?.quranStartAyah || 1,
  );
  const [quranEndSurah, setQuranEndSurah] = useState<number>(
    submission?.submissionMeta?.quranEndSurah || 0,
  );
  const [quranEndAyah, setQuranEndAyah] = useState<number>(
    submission?.submissionMeta?.quranEndAyah || 1,
  );

  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  // Voice Note recording states
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const [recordingState, setRecordingState] = useState<'idle' | 'recording' | 'paused' | 'recorded'>('idle');
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedPreviewUrl, setRecordedPreviewUrl] = useState<string | null>(null);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setRealization(submission ? submission.realizationValue : task.minTarget);
    setTextResponse(submission?.textResponse || '');
    setVideoUrl(submission?.videoUrl || '');
    setEvidenceKey(submission?.evidenceKey || '');
    setEvidenceMime(submission?.evidenceMime || '');
    setMurojaahStart(submission?.submissionMeta?.murojaahStart || '');
    setMurojaahEnd(submission?.submissionMeta?.murojaahEnd || '');
    setQuranStartSurah(submission?.submissionMeta?.quranStartSurah || 0);
    setQuranStartAyah(submission?.submissionMeta?.quranStartAyah || 1);
    setQuranEndSurah(submission?.submissionMeta?.quranEndSurah || 0);
    setQuranEndAyah(submission?.submissionMeta?.quranEndAyah || 1);
  }, [submission, task.minTarget]);

  useEffect(() => {
    return () => {
      if (recordedPreviewUrl) URL.revokeObjectURL(recordedPreviewUrl);
    };
  }, [recordedPreviewUrl]);

  async function handlePhotoSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploading(true);
    try {
      const compressed = await compressImageFile(
        file,
        settings.maxPhotoSizeKb,
        settings.photoCompressionQuality,
      );
      const uploaded = await apiFetch<{ fileKey: string; mimeType: string; sizeBytes: number }>(
        '/api/evidence/upload',
        {
          method: 'POST',
          authRole: 'parent',
          body: JSON.stringify({
            dataBase64: compressed.dataBase64,
            mimeType: compressed.mimeType,
          }),
        },
      );
      setEvidenceKey(uploaded.fileKey);
      setEvidenceMime(uploaded.mimeType);
      showToast(`Foto berhasil dikompresi (${Math.round(uploaded.sizeBytes / 1024)} KB) dan diunggah.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengunggah foto.', 'error');
    } finally {
      setUploading(false);
    }
  }

  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: mime });
        setRecordedBlob(blob);
        if (recordedPreviewUrl) URL.revokeObjectURL(recordedPreviewUrl);
        setRecordedPreviewUrl(URL.createObjectURL(blob));
        setRecordingState('recorded');
        stream.getTracks().forEach((t) => t.stop());
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingState('recording');
    } catch {
      showToast('Izin mikrofon tidak tersedia atau ditolak oleh browser.', 'error');
    }
  }

  function pauseOrResumeRecording() {
    const rec = mediaRecorderRef.current;
    if (!rec) return;
    if (rec.state === 'recording') {
      rec.pause();
      setRecordingState('paused');
    } else if (rec.state === 'paused') {
      rec.resume();
      setRecordingState('recording');
    }
  }

  function stopRecording() {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    }
  }

  function resetRecording() {
    if (recordedPreviewUrl) URL.revokeObjectURL(recordedPreviewUrl);
    setRecordedBlob(null);
    setRecordedPreviewUrl(null);
    setRecordingState('idle');
  }

  async function uploadRecordedVoiceNote(): Promise<{ key: string; mime: string } | null> {
    if (!recordedBlob) return null;
    setUploading(true);
    try {
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Gagal membaca rekaman suara.'));
        reader.readAsDataURL(recordedBlob);
      });
      const uploaded = await apiFetch<{ fileKey: string; mimeType: string }>('/api/evidence/upload', {
        method: 'POST',
        authRole: 'parent',
        body: JSON.stringify({
          dataBase64,
          mimeType: recordedBlob.type || 'audio/webm',
        }),
      });
      setEvidenceKey(uploaded.fileKey);
      setEvidenceMime(uploaded.mimeType);
      resetRecording();
      showToast('Voice note berhasil diunggah.');
      return { key: uploaded.fileKey, mime: uploaded.mimeType };
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengunggah voice note.', 'error');
      return null;
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit) return;

    let finalKey = evidenceKey;
    let finalMime = evidenceMime;

    if (task.submissionMethod === 'voice_note' && recordedBlob && !finalKey) {
      const uploaded = await uploadRecordedVoiceNote();
      if (!uploaded) return;
      finalKey = uploaded.key;
      finalMime = uploaded.mime;
    }

    if (task.submissionMethod === 'photo' && !finalKey) {
      showToast('Mohon unggah bukti foto terlebih dahulu.', 'error');
      return;
    }
    if (task.submissionMethod === 'voice_note' && !finalKey) {
      showToast('Mohon rekam dan unggah voice note terlebih dahulu.', 'error');
      return;
    }
    if (task.submissionMethod === 'video_url') {
      try {
        const parsed = new URL(videoUrl.trim());
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          throw new Error('Protokol URL harus http atau https.');
        }
      } catch {
        showToast('Masukkan tautan URL video yang valid (https://...).', 'error');
        return;
      }
    }
    if (task.submissionMethod === 'text' && !textResponse.trim()) {
      showToast('Mohon isi catatan atau daftar kosakata terlebih dahulu.', 'error');
      return;
    }

    const submissionMeta: SubmissionMeta = {};
    if (task.requireMurojaahDetail) {
      if (!murojaahStart.trim() || !murojaahEnd.trim()) {
        showToast(
          `Mohon isi bagian awal dan akhir yang dimurojaah (${task.targetUnit}).`,
          'error',
        );
        return;
      }
      submissionMeta.murojaahStart = murojaahStart.trim();
      submissionMeta.murojaahEnd = murojaahEnd.trim();
    }

    if (task.requireQuranLog) {
      const startSurahObj = getQuranSurah(quranStartSurah);
      const endSurahObj = getQuranSurah(quranEndSurah);
      if (!startSurahObj || !endSurahObj) {
        showToast("Mohon pilih nama surat awal dan akhir murojaah Al-Qur'an.", 'error');
        return;
      }
      if (quranStartAyah < 1 || quranStartAyah > startSurahObj.totalAyahs) {
        showToast(
          `Ayat awal surat ${startSurahObj.name} harus antara 1 s.d. ${startSurahObj.totalAyahs}.`,
          'error',
        );
        return;
      }
      if (quranEndAyah < 1 || quranEndAyah > endSurahObj.totalAyahs) {
        showToast(
          `Ayat akhir surat ${endSurahObj.name} harus antara 1 s.d. ${endSurahObj.totalAyahs}.`,
          'error',
        );
        return;
      }
      if (
        endSurahObj.number < startSurahObj.number ||
        (endSurahObj.number === startSurahObj.number && quranEndAyah < quranStartAyah)
      ) {
        showToast(
          'Surat dan ayat akhir murojaah tidak boleh lebih awal dari surat dan ayat awal.',
          'error',
        );
        return;
      }
      submissionMeta.quranStartSurah = startSurahObj.number;
      submissionMeta.quranStartSurahName = startSurahObj.name;
      submissionMeta.quranStartAyah = quranStartAyah;
      submissionMeta.quranEndSurah = endSurahObj.number;
      submissionMeta.quranEndSurahName = endSurahObj.name;
      submissionMeta.quranEndAyah = quranEndAyah;
    }

    setSaving(true);
    try {
      await apiFetch('/api/parent/submissions', {
        method: 'POST',
        authRole: 'parent',
        body: JSON.stringify({
          taskId: task.id,
          realizationValue: realization,
          textResponse,
          videoUrl,
          evidenceKey: finalKey,
          evidenceMime: finalMime,
          submissionMeta: Object.keys(submissionMeta).length > 0 ? submissionMeta : null,
        }),
      });
      showToast('Pengumpulan tugas berhasil disimpan.');
      onSaved();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan pengumpulan.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteSubmission() {
    setSaving(true);
    try {
      await apiFetch(`/api/parent/submissions/${encodeURIComponent(task.id)}`, {
        method: 'DELETE',
        authRole: 'parent',
      });
      setConfirmDeleteOpen(false);
      setEvidenceKey('');
      setEvidenceMime('');
      setTextResponse('');
      setVideoUrl('');
      setMurojaahStart('');
      setMurojaahEnd('');
      setQuranStartSurah(0);
      setQuranStartAyah(1);
      setQuranEndSurah(0);
      setQuranEndAyah(1);
      showToast('Pengumpulan tugas berhasil dihapus.', 'info');
      onSaved();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus pengumpulan.', 'error');
    } finally {
      setSaving(false);
    }
  }

  const startSurahObj = getQuranSurah(quranStartSurah);
  const endSurahObj = getQuranSurah(quranEndSurah);
  const exceedsTarget = realization > task.minTarget;
  const meetsTarget = realization >= task.minTarget;

  return (
    <form onSubmit={handleSubmit} className="space-y-4 pt-3 border-t border-[#0B1F3A]/8">
      {/* Realization Stepper */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#F4F7FB] rounded-xl p-3.5">
        <div>
          <label className="text-xs font-semibold text-[#0B1F3A] block">
            Realisasi Capaian ({task.targetUnit})
          </label>
          <p className="text-xs text-[#163B64]/75 mt-0.5 tabular-nums">
            Target minimal: {task.minTarget} {task.targetUnit}
            {exceedsTarget
              ? ` · Melampaui target (+${settings.defaultBonusPoints} poin bonus)`
              : meetsTarget
                ? ' · Memenuhi target'
                : ' · Belum mencapai target'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!canEdit || realization <= 0}
            onClick={() => setRealization((v) => Math.max(0, v - 1))}
            className="w-11 h-11 rounded-xl bg-white border border-[#0B1F3A]/15 text-[#0B1F3A] font-bold hover:bg-[#E6EEF7] disabled:opacity-40 cursor-pointer"
          >
            -
          </button>
          <input
            type="number"
            min={0}
            step="any"
            disabled={!canEdit}
            value={realization}
            onChange={(e) => setRealization(Math.max(0, Number(e.target.value)))}
            className="w-20 h-11 rounded-xl bg-white border border-[#0B1F3A]/15 text-center font-mono-num font-semibold text-sm text-[#0B1F3A]"
          />
          <button
            type="button"
            disabled={!canEdit}
            onClick={() => setRealization((v) => v + 1)}
            className="w-11 h-11 rounded-xl bg-white border border-[#0B1F3A]/15 text-[#0B1F3A] font-bold hover:bg-[#E6EEF7] disabled:opacity-40 cursor-pointer"
          >
            +
          </button>
        </div>
      </div>

      {/* Optional Manual Murojaah Portion Input (matches targetUnit) */}
      {task.requireMurojaahDetail && (
        <div className="bg-[#F4F7FB] rounded-xl p-3.5 border border-[#0B1F3A]/10 space-y-2.5">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#2878B9]" />
            <span className="text-xs font-semibold text-[#0B1F3A]">
              Bagian yang Dimurojaah ({task.targetUnit})
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-[#163B64] mb-1">
                Dari {task.targetUnit} berapa
              </label>
              <input
                type="text"
                required
                disabled={!canEdit}
                value={murojaahStart}
                onChange={(e) => setMurojaahStart(e.target.value)}
                placeholder={`Misal: ${task.targetUnit} 1`}
                className="w-full h-11 rounded-xl bg-white border border-[#0B1F3A]/15 px-3 text-sm text-[#0B1F3A] focus:outline-none focus:ring-2 focus:ring-[#2878B9] disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#163B64] mb-1">
                Sampai {task.targetUnit} berapa
              </label>
              <input
                type="text"
                required
                disabled={!canEdit}
                value={murojaahEnd}
                onChange={(e) => setMurojaahEnd(e.target.value)}
                placeholder={`Misal: ${task.targetUnit} 5`}
                className="w-full h-11 rounded-xl bg-white border border-[#0B1F3A]/15 px-3 text-sm text-[#0B1F3A] focus:outline-none focus:ring-2 focus:ring-[#2878B9] disabled:bg-slate-100"
              />
            </div>
          </div>
        </div>
      )}

      {/* Optional Al-Qur'an Surah & Ayah Range Log */}
      {task.requireQuranLog && (
        <div className="bg-[#F4F7FB] rounded-xl p-3.5 border border-[#0B1F3A]/10 space-y-3">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#2878B9]" />
            <span className="text-xs font-semibold text-[#0B1F3A]">
              Pencatatan Hafalan / Murojaah Al-Qur&apos;an
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Awal Murojaah */}
            <div className="bg-white rounded-xl p-3 border border-[#0B1F3A]/10 space-y-2">
              <span className="text-[11px] font-semibold text-[#2878B9] block">
                Awal Murojaah
              </span>
              <div>
                <label className="block text-[11px] font-medium text-[#163B64] mb-1">
                  Nama Surat Awal
                </label>
                <select
                  required
                  disabled={!canEdit}
                  value={quranStartSurah}
                  onChange={(e) => {
                    const num = Number(e.target.value);
                    setQuranStartSurah(num);
                    const s = getQuranSurah(num);
                    if (s && quranStartAyah > s.totalAyahs) {
                      setQuranStartAyah(s.totalAyahs);
                    }
                    if (quranEndSurah === 0 && num > 0) {
                      setQuranEndSurah(num);
                    }
                  }}
                  className="w-full h-10 rounded-lg border border-[#0B1F3A]/15 px-2.5 text-xs bg-white text-[#0B1F3A] disabled:bg-slate-100"
                >
                  <option value={0}>-- Pilih Nama Surat --</option>
                  {QURAN_SURAHS.map((s) => (
                    <option key={s.number} value={s.number}>
                      {s.number}. {s.name} ({s.totalAyahs} ayat)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#163B64] mb-1">
                  Ayat Awal {startSurahObj ? `(1 - ${startSurahObj.totalAyahs})` : ''}
                </label>
                <input
                  type="number"
                  min={1}
                  max={startSurahObj?.totalAyahs || 286}
                  required
                  disabled={!canEdit}
                  value={quranStartAyah}
                  onChange={(e) => setQuranStartAyah(Math.max(1, Number(e.target.value || 1)))}
                  className="w-full h-10 rounded-lg border border-[#0B1F3A]/15 px-3 text-sm font-mono-num bg-white text-[#0B1F3A] disabled:bg-slate-100"
                />
              </div>
            </div>

            {/* Akhir Murojaah */}
            <div className="bg-white rounded-xl p-3 border border-[#0B1F3A]/10 space-y-2">
              <span className="text-[11px] font-semibold text-[#2878B9] block">
                Akhir Murojaah
              </span>
              <div>
                <label className="block text-[11px] font-medium text-[#163B64] mb-1">
                  Nama Surat Akhir
                </label>
                <select
                  required
                  disabled={!canEdit}
                  value={quranEndSurah}
                  onChange={(e) => {
                    const num = Number(e.target.value);
                    setQuranEndSurah(num);
                    const s = getQuranSurah(num);
                    if (s && quranEndAyah > s.totalAyahs) {
                      setQuranEndAyah(s.totalAyahs);
                    }
                  }}
                  className="w-full h-10 rounded-lg border border-[#0B1F3A]/15 px-2.5 text-xs bg-white text-[#0B1F3A] disabled:bg-slate-100"
                >
                  <option value={0}>-- Pilih Nama Surat --</option>
                  {QURAN_SURAHS.map((s) => (
                    <option key={s.number} value={s.number}>
                      {s.number}. {s.name} ({s.totalAyahs} ayat)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#163B64] mb-1">
                  Ayat Akhir {endSurahObj ? `(1 - ${endSurahObj.totalAyahs})` : ''}
                </label>
                <input
                  type="number"
                  min={1}
                  max={endSurahObj?.totalAyahs || 286}
                  required
                  disabled={!canEdit}
                  value={quranEndAyah}
                  onChange={(e) => setQuranEndAyah(Math.max(1, Number(e.target.value || 1)))}
                  className="w-full h-10 rounded-lg border border-[#0B1F3A]/15 px-3 text-sm font-mono-num bg-white text-[#0B1F3A] disabled:bg-slate-100"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Method-specific Evidence UI */}
      {task.submissionMethod === 'photo' && (
        <div className="space-y-3">
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={handlePhotoSelected}
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handlePhotoSelected}
          />
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={uploading}
                onClick={() => cameraInputRef.current?.click()}
                className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#163B64] text-white text-sm font-medium hover:bg-[#0B1F3A] disabled:opacity-60 cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                <span>Ambil Foto Langsung</span>
              </button>
              <button
                type="button"
                disabled={uploading}
                onClick={() => galleryInputRef.current?.click()}
                className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#0B1F3A]/15 bg-white text-[#0B1F3A] text-sm font-medium hover:bg-[#F4F7FB] disabled:opacity-60 cursor-pointer"
              >
                <ImageIcon className="w-4 h-4" />
                <span>Pilih dari Galeri</span>
              </button>
              {evidenceKey && (
                <button
                  type="button"
                  onClick={() => {
                    setEvidenceKey('');
                    setEvidenceMime('');
                  }}
                  className="min-h-[44px] inline-flex items-center gap-2 px-3 py-2 rounded-xl text-red-700 hover:bg-red-50 text-sm font-medium cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Ganti / Hapus Foto</span>
                </button>
              )}
            </div>
          )}
          {uploading && (
            <div className="flex items-center gap-2 text-xs text-[#2878B9]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Mengompresi & mengunggah foto...</span>
            </div>
          )}
          {evidenceKey && (
            <ProtectedMedia
              fileKey={evidenceKey}
              mimeType={evidenceMime || 'image/jpeg'}
              authRole="parent"
              alt={`Bukti ${task.title}`}
            />
          )}
        </div>
      )}

      {task.submissionMethod === 'voice_note' && (
        <div className="space-y-3">
          {canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              {recordingState === 'idle' && (
                <button
                  type="button"
                  onClick={startRecording}
                  className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#163B64] text-white text-sm font-medium hover:bg-[#0B1F3A] cursor-pointer"
                >
                  <Mic className="w-4 h-4" />
                  <span>{evidenceKey ? 'Rekam Ulang Voice Note' : 'Rekam Voice Note'}</span>
                </button>
              )}
              {(recordingState === 'recording' || recordingState === 'paused') && (
                <>
                  <button
                    type="button"
                    onClick={pauseOrResumeRecording}
                    className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#0B1F3A]/15 bg-white text-[#0B1F3A] text-sm font-medium hover:bg-[#F4F7FB] cursor-pointer"
                  >
                    {recordingState === 'recording' ? (
                      <>
                        <Pause className="w-4 h-4" />
                        <span>Jeda</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-4 h-4" />
                        <span>Lanjutkan</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-medium hover:bg-red-700 cursor-pointer"
                  >
                    <Square className="w-4 h-4" />
                    <span>Stop Rekaman</span>
                  </button>
                </>
              )}
              {recordingState === 'recorded' && recordedPreviewUrl && (
                <div className="w-full space-y-2.5">
                  <audio controls src={recordedPreviewUrl} className="w-full max-w-sm h-10" />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={uploadRecordedVoiceNote}
                      className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#2878B9] text-white text-sm font-medium hover:bg-[#163B64] cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      <span>{uploading ? 'Mengunggah...' : 'Unggah Rekaman'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={resetRecording}
                      className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#0B1F3A]/15 bg-white text-[#0B1F3A] text-sm font-medium hover:bg-[#F4F7FB] cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>Rekam Ulang</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {evidenceKey && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-[#163B64]">Rekaman tersimpan:</p>
              <ProtectedMedia
                fileKey={evidenceKey}
                mimeType={evidenceMime || 'audio/webm'}
                authRole="parent"
              />
            </div>
          )}
        </div>
      )}

      {task.submissionMethod === 'video_url' && (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-[#163B64]">
            Tautan Video (YouTube / Google Drive)
          </label>
          <input
            type="url"
            disabled={!canEdit}
            value={videoUrl}
            onChange={(e) => setVideoUrl(e.target.value)}
            placeholder="https://youtu.be/... atau https://drive.google.com/..."
            className="w-full h-11 rounded-xl border border-[#0B1F3A]/15 px-3 text-sm text-[#0B1F3A] bg-white focus:outline-none focus:ring-2 focus:ring-[#2878B9]"
          />
          {videoUrl.trim().startsWith('http') && (
            <a
              href={videoUrl.trim()}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2878B9] hover:underline"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Buka Pratinjau Tautan Video</span>
            </a>
          )}
        </div>
      )}

      {(task.submissionMethod === 'text' || task.submissionMethod === 'checklist') && (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-[#163B64]">
            {task.submissionMethod === 'text'
              ? 'Jawaban / Daftar Setoran Kosakata'
              : 'Catatan Tambahan Orang Tua (Opsional)'}
          </label>
          <textarea
            rows={task.submissionMethod === 'text' ? 3 : 2}
            disabled={!canEdit}
            value={textResponse}
            onChange={(e) => setTextResponse(e.target.value)}
            placeholder={
              task.submissionMethod === 'text'
                ? 'Tuliskan kosakata atau jawaban ananda di sini...'
                : 'Misal: Alhamdulillah murojaah lancar bersama Abi/Umi...'
            }
            className="w-full rounded-xl border border-[#0B1F3A]/15 p-3 text-sm text-[#0B1F3A] bg-white focus:outline-none focus:ring-2 focus:ring-[#2878B9]"
          />
        </div>
      )}

      {lockReason ? (
        <p className="text-xs font-medium text-amber-800 bg-amber-50 rounded-xl px-3.5 py-2.5">
          {lockReason}
        </p>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {submission ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => setConfirmDeleteOpen(true)}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-medium text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>Hapus Pengumpulan</span>
            </button>
          ) : (
            <span />
          )}

          <button
            type="submit"
            disabled={saving || uploading}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0B1F3A] text-white text-sm font-semibold hover:bg-[#163B64] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {task.submissionMethod === 'checklist' ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : (
              <Send className="w-4 h-4" />
            )}
            <span>
              {saving
                ? 'Menyimpan...'
                : submission
                  ? 'Perbarui Pengumpulan'
                  : task.submissionMethod === 'checklist'
                    ? 'Tandai Selesai'
                    : 'Kirim Pengumpulan'}
            </span>
          </button>
        </div>
      )}

      <ConfirmDialog
        open={confirmDeleteOpen}
        title="Hapus Pengumpulan Tugas?"
        message={`Pengumpulan untuk tugas "${task.title}" akan dihapus dan nilai akan dihitung ulang secara otomatis.`}
        confirmLabel="Ya, Hapus"
        loading={saving}
        onConfirm={handleDeleteSubmission}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </form>
  );
}
