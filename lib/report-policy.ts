import { buildReportScores, type ReportScore } from './report-scores';
import { getAssessmentSubject, normalizeAssessmentType } from './assessment-subject';

type Subject = { id: number; name: string; level: string };
type Assessment = Parameters<typeof buildReportScores>[0][number] & {
  tp?: { cp: { subject: Subject; grade: number; semester: number } } | null;
};
type Curriculum = Subject & { cps: { description: string }[] };
export type ReportRow = Omit<ReportScore, 'score'> & { score: number | null; competency: string };

function key(name: string) {
  return name.toLowerCase().replace(/\s*\(?(smp|sma)\)?$/i, '').replace(/[^a-z]/g, '')
    .replace(/^fiqh$/, 'fiqih').replace(/^hadist$/, 'hadis');
}

export function subjectRule(name: string, grade?: number) {
  const normalized = key(name);
  if (grade === 7 && /^(nahwu|sh?[oa]r[oa]f|sorof)/.test(normalized)) return 'exclude';
  if (/^mahfu(dz|zh|z|d)[oa]t$/.test(normalized)) {
    if (grade === 9) return 'exclude';
    if (grade === 7) return 'written';
  }
  return 'both';
}

export function reportRows(input: Assessment[], curriculum: Curriculum[], grade: number | undefined,
  level: string | undefined, semester: number): ReportRow[] {
  const subjects = new Map(curriculum.map(s => [s.id, s]));
  const assessments: Assessment[] = [];
  for (const item of input) {
    const source = getAssessmentSubject(item);
    if (!source) continue;
    const cp = item.tp?.cp;
    if (cp && ((grade && cp.grade !== grade) || cp.semester !== semester)) continue;
    const rule = subjectRule(source.name, grade);
    if (rule === 'exclude') continue;
    const matches = curriculum.filter(s => key(s.name) === key(source.name));
    const subject = subjects.get(source.id) ?? (matches.length === 1 ? matches[0] : source);
    const type = normalizeAssessmentType(item.type);
    assessments.push({ ...item, tp: null, subject, type });
  }
  const scores = buildReportScores(assessments);
  const rows: ReportRow[] = [];
  for (const record of scores) {
    if (subjectRule(record.subjectName, grade) === 'written' && record.type === 'ORAL') {
      if (scores.some(s => s.subjectId === record.subjectId && s.type === 'WRITTEN')) continue;
      record.type = 'WRITTEN';
    }
    const subject = subjects.get(record.subjectId);
    const competency = subject?.cps.map(cp => cp.description.trim()).filter(Boolean).join('\n') ?? '';
    rows.push({ ...record, competency });
  }
  if (level === 'SMA') {
    for (const subject of curriculum) {
      if (!rows.some(r => r.subjectId === subject.id && r.type === 'WRITTEN')) {
        rows.push({ subjectId: subject.id, subjectLevel: subject.level, subjectName: subject.name,
          type: 'WRITTEN', score: null, competency: subject.cps.map(cp => cp.description.trim()).filter(Boolean).join('\n') });
      }
    }
  }
  return rows.sort((a,b) => a.subjectName.localeCompare(b.subjectName, 'id'));
}

export function average(rows: ReportRow[]) {
  const values = rows.flatMap(row => row.score === null ? [] : [row.score]);
  return values.length ? Number((values.reduce((sum,n) => sum+n, 0) / values.length).toFixed(1)) : null;
}

export function classRank(value: number | null, others: (number | null)[]) {
  return value === null ? null : 1 + others.filter(n => n !== null && n > value).length;
}

// Compare subjects within the same class without inferring a score or changing a ranking.
export function reportReview(rows: ReportRow[], classmates: ReportRow[][], level?: string) {
  const unique = (items: ReportRow[]) => Array.from(new Set(items.map(r => r.subjectName)));
  const written = new Set(rows.filter(r => r.type === 'WRITTEN' && r.score !== null)
    .map(r => key(r.subjectName)));
  const missingWritten = rows.filter(r => r.type === 'WRITTEN' && r.score === null);
  const peerOnly = level === 'SMA' ? classmates.flat().filter(r =>
    r.type === 'WRITTEN' && r.score !== null && r.subjectLevel === level &&
    !written.has(key(r.subjectName))) : [];
  return {
    missingCP: unique(rows.filter(r => !r.competency.trim())),
    missingWritten: unique([...missingWritten, ...peerOnly]),
    differentLevel: unique(rows.filter(r => level && r.subjectLevel !== level)),
    rankedCount: [rows, ...classmates].filter(group => group.some(r => r.score !== null)).length,
  };
}
