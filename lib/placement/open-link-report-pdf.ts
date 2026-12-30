import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatScorePercentLabel } from '@/lib/format-score';
import type { PlacementScorecard } from '@/lib/placement/types';

function lastY(doc: jsPDF, fallback: number): number {
  return (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? fallback;
}

export function buildOpenLinkReportPdfDoc(scorecard: PlacementScorecard): jsPDF {
  const doc = new jsPDF();
  doc.setFontSize(16);
  doc.text('Open-link examination report', 14, 18);
  doc.setFontSize(10);
  doc.text(scorecard.candidate.examName?.trim() || 'Open link examination', 14, 26);
  doc.text(
    `${scorecard.candidate.fullName} · ${scorecard.candidate.hallTicket}${scorecard.candidate.email ? ` · ${scorecard.candidate.email}` : ''}`,
    14,
    32,
  );
  doc.text(
    `${[scorecard.candidate.branch, scorecard.candidate.year].filter(Boolean).join(' · ') || 'Student details'}`,
    14,
    38,
  );
  doc.text(
    `Marks ${scorecard.earnedMarks} / ${scorecard.totalMarks} · ${formatScorePercentLabel(scorecard.percentage)}`,
    14,
    44,
  );

  autoTable(doc, {
    startY: 50,
    head: [['#', 'Question', 'Student answer', 'Correct answer', 'Marks']],
    body: (scorecard.mcqReviews ?? []).map((row) => [
      String(row.position),
      row.question,
      row.studentAnswer ? `${row.studentAnswer}${row.studentAnswerText ? ` · ${row.studentAnswerText}` : ''}` : 'Not answered',
      `${row.correctAnswer}${row.correctAnswerText ? ` · ${row.correctAnswerText}` : ''}`,
      `${row.earned} / ${row.marks}`,
    ]),
    styles: { fontSize: 7, cellWidth: 'wrap' },
    columnStyles: { 1: { cellWidth: 70 } },
  });

  let y = lastY(doc, 60) + 10;
  for (const problem of scorecard.problemResults ?? []) {
    if (y > 250) {
      doc.addPage();
      y = 20;
    }
    doc.setFontSize(11);
    doc.text(`P${problem.position}. ${problem.title}`, 14, y);
    y += 6;
    doc.setFontSize(9);
    doc.text(
      `${problem.language || 'No language'} · Tests ${problem.passedTests}/${problem.totalTests || '—'} · ${problem.earned} / ${problem.marks} marks`,
      14,
      y,
    );
    y += 4;
    autoTable(doc, {
      startY: y,
      head: [['Parameter', 'Earned', 'Max']],
      body: (problem.rubric?.parameters ?? []).map((param) => [param.label, String(param.earned), String(param.maxPoints)]),
      styles: { fontSize: 8 },
    });
    y = lastY(doc, y) + 6;
    const source = problem.sourceCode?.trim() || 'No program submitted.';
    const lines = doc.splitTextToSize(source, 180);
    if (y + lines.length * 4 > 280) {
      doc.addPage();
      y = 20;
    }
    doc.setFontSize(8);
    doc.text(lines, 14, y);
    y += lines.length * 4 + 8;
  }

  return doc;
}

export function buildOpenLinkReportPdfBlob(scorecard: PlacementScorecard): Blob {
  return buildOpenLinkReportPdfDoc(scorecard).output('blob');
}

export function downloadOpenLinkReportPdf(scorecard: PlacementScorecard, fileName?: string): void {
  const hall = scorecard.candidate.hallTicket;
  const safeName = (scorecard.candidate.fullName || hall).replace(/[^a-zA-Z0-9_-]+/g, '_');
  buildOpenLinkReportPdfDoc(scorecard).save(fileName ?? `open-link-report-${safeName}-${hall}.pdf`);
}
