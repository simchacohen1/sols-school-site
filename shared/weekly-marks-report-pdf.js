/* Weekly marks → Nigri: draws the short PDF attached to each boy's weekly mark (parents open it in Nigri).
   What it says comes from WeeklyPracticeMarks.parentReport (shared/weekly-practice-marks-core.js); this file only draws it.
   Needs jsPDF (window.jspdf). The header matches the Quiz Center report (weekly-quiz/report-pdf.js). English text only, so the
   built-in Helvetica is enough; characters it cannot draw are swapped for plain ones. */
(function (window) {
  'use strict';
  const plain = s => String(s == null ? '' : s).replace(/[\u2013\u2014]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')
    .replace(/[^\x20-\x7e\xa0-\xff]/g, '');
  // report: the object parentReport returns. Returns the PDF as base64 (no "data:" prefix), or null.
  function build(report) {
    if (!report || !window.jspdf || !window.jspdf.jsPDF) return null;
    const doc = new window.jspdf.jsPDF({ unit: 'pt', format: 'letter' });
    const pageW = doc.internal.pageSize.getWidth(), pageH = doc.internal.pageSize.getHeight(), margin = 40, width = pageW - margin * 2;
    const colDate = 90, colScore = 150, colItem = width - colDate - colScore;
    let y = 0;
    const header = () => {
      doc.setFillColor(45, 110, 163); doc.rect(0, 0, pageW, 66, 'F');
      doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(16);
      doc.text(plain(report.title), margin, 28);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
      doc.text(plain([report.classTitle, report.week].filter(Boolean).join('  -  ')), margin, 46);
      doc.setTextColor(24, 50, 74); y = 92;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.text(plain(report.student), margin, y);
      doc.setFontSize(12); doc.text(plain('Mark: ' + (report.mark == null ? '-' : report.mark + '%')), pageW - margin, y, { align: 'right' });
      doc.setFont('helvetica', 'normal'); y += 20;
    };
    const para = (text, size, color) => {
      doc.setFontSize(size); doc.setTextColor.apply(doc, color || [24, 50, 74]);
      const lines = doc.splitTextToSize(plain(text), width);
      if (y + lines.length * size * 1.35 > pageH - 46) { doc.addPage(); header(); }
      doc.text(lines, margin, y); y += lines.length * size * 1.35 + 6;
    };
    const tableHead = () => {
      doc.setFillColor(237, 245, 250); doc.rect(margin, y, width, 20, 'F');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(24, 50, 74);
      const c = report.columns || ['Date', 'Item', 'Score'];
      doc.text(plain(c[0]), margin + 4, y + 14); doc.text(plain(c[1]), margin + colDate + 4, y + 14); doc.text(plain(c[2]), margin + colDate + colItem + 4, y + 14);
      doc.setFont('helvetica', 'normal'); y += 24;
    };
    header();
    para(report.about, 10, [90, 105, 120]);
    y += 4; tableHead();
    (report.rows || []).forEach((r, i) => {
      doc.setFontSize(10);
      // The score column wraps too: a redo row can say which recording counts instead.
      const lines = doc.splitTextToSize(plain(r.item), colItem - 8), scoreLines = doc.splitTextToSize(plain(r.score), width - colDate - colItem - 8);
      const h = Math.max(1, lines.length, scoreLines.length) * 13 + 8;
      if (y + h > pageH - 46) { doc.addPage(); header(); tableHead(); }
      // Absent / Excused rows (not counted) are lavender with a bold "Absent" / "Excused".
      if (r.missed) { doc.setFillColor(255, 240, 236); doc.rect(margin, y - 4, width, h, 'F'); }
      else if (r.excused) { doc.setFillColor(243, 239, 250); doc.rect(margin, y - 4, width, h, 'F'); }
      else if (i % 2 === 1) { doc.setFillColor(247, 251, 254); doc.rect(margin, y - 4, width, h, 'F'); }
      doc.setTextColor(24, 50, 74);
      doc.text(plain(r.date), margin + 4, y + 9);
      doc.text(lines, margin + colDate + 4, y + 9);
      if (r.missed) doc.setTextColor(170, 50, 30); else if (r.excused) doc.setTextColor(74, 61, 114); else if (r.info) doc.setTextColor(100, 115, 130);
      doc.setFont('helvetica', r.missed || r.excused ? 'bold' : r.info ? 'italic' : 'normal');
      doc.text(scoreLines, margin + colDate + colItem + 4, y + 9);
      doc.setFont('helvetica', 'normal');
      y += h;
    });
    if (!(report.rows || []).length) { doc.setFontSize(10); doc.text('No results this week.', margin + 4, y + 9); y += 21; }
    y += 10;
    (report.summary || []).forEach(t => para(t, 11));
    const n = doc.internal.getNumberOfPages();
    for (let p = 1; p <= n; p++) {
      doc.setPage(p); doc.setFontSize(8); doc.setTextColor(130, 130, 130);
      doc.text('SOLS weekly marks', margin, pageH - 20); doc.text('Page ' + p + ' of ' + n, pageW - margin, pageH - 20, { align: 'right' });
    }
    return doc.output('datauristring').split(',')[1];
  }
  window.WeeklyMarksReportPDF = Object.freeze({ build, plain });
})(typeof window !== 'undefined' ? window : this);
