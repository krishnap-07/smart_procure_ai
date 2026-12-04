import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadCSV(filename: string, rows: Record<string, any>[]): void {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const escapeCell = (val: unknown) => {
    const str = val === null || val === undefined ? '' : String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvLines = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => headers.map((h) => escapeCell(r[h])).join(',')),
  ];
  const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`);
}

export function downloadExcel(
  filename: string,
  sheets: { name: string; rows: Record<string, any>[] }[],
): void {
  const wb = XLSX.utils.book_new();
  for (const sheet of sheets) {
    const dataRows = sheet.rows.length ? sheet.rows : [{ Info: 'No records for selected period' }];
    const ws = XLSX.utils.json_to_sheet(dataRows);

    // Auto-size columns cleanly so headers and values never truncate
    const keys = Object.keys(dataRows[0]);
    ws['!cols'] = keys.map((k) => {
      const maxValLen = Math.max(
        k.length,
        ...dataRows.slice(0, 100).map((r) => String(r[k] ?? '').length),
      );
      return { wch: Math.min(42, Math.max(12, maxValLen + 3)) };
    });

    XLSX.utils.book_append_sheet(wb, ws, sheet.name.slice(0, 31));
  }
  const wbOut = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([wbOut], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerDownload(blob, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export async function downloadReportPDF(
  filename: string,
  title: string,
  summaryLines: string[],
  sectionTitle: string,
  rows: string[][],
  headers: string[],
  captureElement?: HTMLElement | null,
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = 42;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(20);
  doc.text(title, 40, y);
  y += 18;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(100);
  doc.text(`Generated: ${new Date().toLocaleString()}`, 40, y);
  y += 18;

  // KPI Summary Box
  doc.setDrawColor(220);
  doc.setFillColor(248, 249, 250);
  const boxHeight = Math.max(28, summaryLines.length * 15 + 14);
  doc.roundedRect(40, y, pageWidth - 80, boxHeight, 6, 6, 'FD');
  y += 18;

  doc.setTextColor(30);
  doc.setFontSize(10);
  for (const line of summaryLines) {
    doc.text(`• ${line}`, 50, y);
    y += 15;
  }
  y += 12;

  // Capture live Dashboard KPIs & Graphs as high-res image if provided
  if (captureElement) {
    try {
      const canvas = await html2canvas(captureElement, {
        scale: 2,
        backgroundColor: '#FFFFFF',
        useCORS: true,
      });
      const imgData = canvas.toDataURL('image/png');
      const availWidth = pageWidth - 80;
      const imgHeight = (canvas.height * availWidth) / canvas.width;

      if (y + imgHeight > 790) {
        doc.addPage();
        y = 42;
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text('Dashboard & Visual Graphs', 40, y);
      y += 10;

      const maxImgHeight = 460;
      const finalHeight = Math.min(imgHeight, maxImgHeight);
      const finalWidth = (canvas.width * finalHeight) / canvas.height;
      doc.addImage(imgData, 'PNG', 40, y, Math.min(availWidth, finalWidth), finalHeight);
      y += finalHeight + 18;
    } catch {
      // Fallback cleanly to table-only if canvas capture fails
    }
  }

  if (y > 700) {
    doc.addPage();
    y = 42;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(20);
  doc.text(sectionTitle, 40, y);
  y += 16;

  doc.setFontSize(8.5);
  const colWidth = Math.floor((pageWidth - 80) / Math.max(1, headers.length));
  doc.setFillColor(240, 242, 245);
  doc.rect(40, y - 10, pageWidth - 80, 16, 'F');
  headers.forEach((h, idx) => {
    doc.text(String(h).slice(0, 18), 44 + idx * colWidth, y);
  });
  y += 15;

  doc.setFont('helvetica', 'normal');
  for (const row of rows.slice(0, 45)) {
    if (y > 785) {
      doc.addPage();
      y = 42;
    }
    row.forEach((cell, idx) => {
      doc.text(String(cell ?? '').slice(0, 20), 44 + idx * colWidth, y);
    });
    y += 14;
  }

  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}
