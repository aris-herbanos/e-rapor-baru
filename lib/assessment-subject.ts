type Subject = { id: number; name: string; level: string };

export type AssessmentSubjectRelations = {
  type: string;
  subject?: Subject | null;
  tp?: { cp: { subject: Subject; grade?: number; semester?: number } } | null;
};

export function normalizeAssessmentType(type: string): string {
  return type.trim().toUpperCase().replace(/^TP_(ORAL|WRITTEN)$/, '$1');
}

export function getAssessmentSubject(assessment: AssessmentSubjectRelations) {
  const type = normalizeAssessmentType(assessment.type);
  const tpSubject = assessment.tp?.cp.subject;

  if (type === 'ORAL' || type === 'WRITTEN') {
    return tpSubject ?? assessment.subject;
  }

  return assessment.subject ?? tpSubject;
}

export function getExamComponentScore<T>(
  exams: ReadonlyMap<string, T>,
  exam: 'STS' | 'SAS',
  component: 'ORAL' | 'WRITTEN',
): T | undefined {
  return exams.get(`${exam}_${component}`) ?? exams.get(exam);
}
