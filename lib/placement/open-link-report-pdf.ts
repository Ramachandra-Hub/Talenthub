import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatScorePercentLabel } from '@/lib/format-score';
import {
  openLinkMissingCodeLabel,
  openLinkReportNotes,
  openLinkStudentAnswerLabel,
  tidyOpenLinkScorecard,
} from '@/lib/placement/open-link-report';
import type { PlacementScorecard } from '@/lib/placement/types';

function lastY(doc: jsPDF, fallback: number): number {
  return (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? fallback;
}

export function buildOpenLinkReportPdfDoc(stored: PlacementScorecard): jsPDF {
  const scorecard = tidyOpenLinkScorecard(stored);
  const mcqMissing = Boolean(scorecard.openLinkMeta?.mcqAnswersMissing);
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

  let top = 50;
  const notes = openLinkReportNotes(scorecard);
  if (scorecard.gradingPending) notes.push('Programs were still being graded when this PDF was made.');
  doc.setFontSize(8.5);
  for (const note of notes) {
    const lines = doc.splitTextToSize(`Note: ${note}`, 180) as string[];
    doc.text(lines, 14, top);
    top += lines.length * 4 + 1;
  }

  const hasMcqs = Boolean(scorecard.mcqReviews?.length);
  if (hasMcqs) autoTable(doc, {
    startY: top,
    head: [['#', 'Question', 'Student answer', 'Correct answer', 'Marks']],
    body: (scorecard.mcqReviews ?? []).map((row) => [
      String(row.position),
      row.question,
      row.studentAnswer ? `${row.studentAnswer}${row.studentAnswerText ? ` · ${row.studentAnswerText}` : ''}` : openLinkStudentAnswerLabel(scorecard),
      `${row.correctAnswer}${row.correctAnswerText ? ` · ${row.correctAnswerText}` : ''}`,
      `${mcqMissing ? '-' : row.earned} / ${row.marks}`,
    ]),
    styles: { fontSize: 7, cellWidth: 'wrap' },
    columnStyles: { 1: { cellWidth: 70 } },
  });

  let y = hasMcqs ? lastY(doc, 60) + 10 : top + 4;
  const write = (text: string, size: number, gap: number, font = 'helvetica') => {
    doc.setFont(font, 'normal');
    doc.setFontSize(size);
    for (const line of doc.splitTextToSize(text.replace(/\t/g, '  '), 180) as string[]) {
      if (y > 282) {
        doc.addPage();
        y = 20;
      }
      doc.text(line, 14, y);
      y += gap;
    }
    doc.setFont('helvetica', 'normal');
  };
  for (const problem of scorecard.problemResults ?? []) {
    if (y > 250) {
      doc.addPage();
      y = 20;
    }
    write(`P${problem.position}. ${problem.title}`, 11, 5);
    y += 1;
    write(
      `${problem.language || 'No language'} · Tests ${problem.passedTests}/${problem.totalTests || '-'} · ${problem.earned} / ${problem.marks} marks`,
      9,
      4.5,
    );
    if (problem.statement) write(problem.statement, 8, 3.6);
    y += 1;
    const code = problem.sourceCode?.trim();
    if (code && !scorecard.gradingPending && problem.rubric?.parameters?.length) {
      autoTable(doc, {
        startY: y,
        head: [['Parameter', 'Earned', 'Max']],
        body: problem.rubric.parameters.map((param) => [param.label, String(param.earned), String(param.maxPoints)]),
        styles: { fontSize: 8 },
      });
      y = lastY(doc, y) + 6;
    } else {
      y += 2;
    }
    if (code) write(problem.recovered ? "Student's code (recovered from run history):" : "Student's code:", 9, 4.5);
    write(code || openLinkMissingCodeLabel(scorecard), 8, 3.6, code ? 'courier' : 'helvetica');
    y += 8;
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
