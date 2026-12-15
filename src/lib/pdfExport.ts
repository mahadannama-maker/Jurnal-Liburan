import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { MonitoringRow } from '../types/domain.ts';

export function exportMonitoringPdf(
  rows: MonitoringRow[],
  periodName: string,
  institutionName: string,
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  doc.setFillColor(11, 31, 58);
  doc.rect(0, 0, 297, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.text(`LAPORAN MONITORING JURNAL LIBURAN — ${institutionName.toUpperCase()}`, 14, 11);
  doc.setFontSize(10);
  doc.text(`Periode: ${periodName}  |  Dicetak: ${new Date().toLocaleDateString('id-ID')}`, 14, 18);

  autoTable(doc, {
    startY: 30,
    head: [
      [
        'No',
        'Nama Santri',
        'Kelas',
        'Tugas Selesai',
        'Progres Hari Ini',
        'Progres Periode',
        'Bonus',
        'Skor Prestasi',
        'Status',
      ],
    ],
    body: rows.map((r, idx) => [
      String(idx + 1),
      r.fullName,
      r.className,
      `${r.completedTasks}/${r.totalAssignedTasks}`,
      `${r.todayProgress}%`,
      `${r.periodProgress}%`,
      `+${r.totalBonus}`,
      `${r.achievementScore}`,
      r.statusLabel,
    ]),
    styles: {
      fontSize: 9,
      cellPadding: 3,
    },
    headStyles: {
      fillColor: [22, 59, 100],
      textColor: [255, 255, 255],
    },
    alternateRowStyles: {
      fillColor: [244, 247, 251],
    },
  });

  doc.save('laporan_monitoring_jurnal_mahad_annama.pdf');
}
