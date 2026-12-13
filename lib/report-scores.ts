import {
  getAssessmentSubject,
  getExamComponentScore,
  normalizeAssessmentType,
  type AssessmentSubjectRelations,
} from './assessment-subject';

type ScoreType = 'ORAL' | 'WRITTEN';

export type ReportScore = {
  subjectId: number;
  subjectName: string;
  subjectLevel: string;
  type: ScoreType;
  score: number;
};

type Assessment = AssessmentSubjectRelations & {
  id: number;
  tpId: number | null;
  score: number;
};

type SubjectScores = {
  subject: NonNullable<ReturnType<typeof getAssessmentSubject>>;
  tp: Record<ScoreType, Map<number, number>>;
  exams: Map<string, number>;
};

export function buildReportScores(assessments: Assessment[]): ReportScore[] {
  const subjects = new Map<number, SubjectScores>();

  // Bila ada catatan ganda, gunakan nilai dari catatan terbaru.
  for (const assessment of [...assessments].sort((a, b) => b.id - a.id)) {
    const subject = getAssessmentSubject(assessment);
    if (!subject) continue;

    const type = normalizeAssessmentType(assessment.type);
    let scores = subjects.get(subject.id);

    if (!scores) {
      scores = {
        subject,
        tp: { ORAL: new Map(), WRITTEN: new Map() },
        exams: new Map(),
      };
      subjects.set(subject.id, scores);
    }

    if (type === 'ORAL' || type === 'WRITTEN') {
      if (assessment.tpId !== null && !scores.tp[type].has(assessment.tpId)) {
        scores.tp[type].set(assessment.tpId, assessment.score);
      }
    } else if (!scores.exams.has(type)) {
      scores.exams.set(type, assessment.score);
    }
  }

  const records: ReportScore[] = [];

  for (const { subject, tp, exams } of subjects.values()) {
    for (const type of ['ORAL', 'WRITTEN'] as const) {
      const tpScores = [...tp[type].values()];
      const sts = getExamComponentScore(exams, 'STS', type);
      const sas = getExamComponentScore(exams, 'SAS', type);

      let finalScore: number;

      if (tpScores.length > 0) {
        const averageTP = tpScores.reduce((total, score) => total + score, 0) / tpScores.length;
        finalScore = (2 * averageTP + (sts ?? averageTP) + (sas ?? averageTP)) / 4;
      } else {
        const examScores = [sts, sas].filter((score): score is number => score !== undefined);
        if (examScores.length === 0) continue;
        finalScore = examScores.reduce((total, score) => total + score, 0) / examScores.length;
      }

      records.push({
        subjectId: subject.id,
        subjectName: subject.name,
        subjectLevel: subject.level,
        type,
        score: Math.round(finalScore),
      });
    }
  }

  return records.sort((a, b) =>
    a.subjectName.localeCompare(b.subjectName, 'id') || a.subjectId - b.subjectId
  );
}
