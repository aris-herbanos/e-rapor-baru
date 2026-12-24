
'use client';

import { subjectRule } from '@/lib/report-policy';
import { useEffect, useState, useMemo, useRef } from 'react';
import {
  getAssessmentSubject,
  getExamComponentScore,
  normalizeAssessmentType,
  type AssessmentSubjectRelations,
} from '@/lib/assessment-subject';

type ClassRoom = { id: number; name: string; level: string; grade: number };
type Subject = { id: number; name: string; level: string };
type TP = { id: number; code: string; description: string };

type CP = {
  id: number;
  code: string;
  description: string;
  subjectId: number;
  grade: number;
  semester: number;
  tps: TP[];
};

type Student = {
  id: number;
  fullname: string;
  class_name: string;
};

type Assessment = AssessmentSubjectRelations & {
  id: number;
  studentId: number;
  tpId?: number | null;
  subjectId?: number | null;
  score: number;
};

export default function AssessmentPage() {
  const [classes, setClasses] = useState<ClassRoom[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [cps, setCps] = useState<CP[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [assessments, setAssessments] = useState<Assessment[]>([]);

  const [selectedClass, setSelectedClass] = useState('');
  const [selectedSubjectId, setSelectedSubjectId] = useState('');

  const [activeTarget, setActiveTarget] = useState<{
    targetType: 'TP' | 'STS' | 'SAS';
    data?: TP;
    title: string;
  } | null>(null);

  const [scoresMap, setScoresMap] = useState<Record<string, string>>({});
  const savedScores = useRef<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [dataReady, setDataReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');

  // =========================================================
  // LOAD DATA
  // =========================================================

  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function loadData() {
      try {
        const data = await Promise.all([
          ['/api/classes', 'kelas'],
          ['/api/subjects', 'mata pelajaran'],
          ['/api/curriculum', 'kurikulum'],
          ['/api/students', 'santri'],
          ['/api/assessment', 'nilai asesmen'],
        ].map(async ([url, label]) => {
          const response = await fetch(url, { cache: 'no-store', signal: controller.signal });
          const payload = await response.json();
          const rows = Array.isArray(payload) ? payload : payload?.data;
          if (!response.ok || !Array.isArray(rows)) throw new Error(`Gagal memuat data ${label}.`);
          return rows;
        }));
        const [classData, subjectData, currData, studentData, assessData] = data;
        setClasses(classData);
        setSubjects(subjectData);
        setCps(currData);
        setStudents(studentData);
        setAssessments(assessData);
        setDataReady(true);
      } catch (err) {
        if (controller.signal.aborted) return;
        setLoadError(err instanceof Error ? err.message : 'Gagal memuat data asesmen.');
      }
    }
    void loadData();
    return () => controller.abort();
  }, [attempt]);

  // =========================================================
  // FILTER SUBJECT
  // =========================================================

  const classroom = classes.find((item) => item.name === selectedClass);
  const classLevel = classroom?.level.trim().toUpperCase();
  const classGrade = classroom?.grade;

  const classSubjects = useMemo(
    () => subjects.filter((subject) => subject.level.trim().toUpperCase() === classLevel &&
      subjectRule(subject.name, classGrade) !== 'exclude'),
    [subjects, classLevel, classGrade]
  );

  const writtenOnly = subjectRule(classSubjects.find(s => s.id === Number(selectedSubjectId))?.name ?? '', classGrade) === 'written';

  const filteredCPs = useMemo(
    () => cps.filter((cp) => cp.subjectId === Number(selectedSubjectId) && cp.grade === classGrade),
    [cps, selectedSubjectId, classGrade]
  );

  // =========================================================
  // FILTER STUDENTS
  // =========================================================

  const filteredStudents = useMemo(() => {
    if (!selectedClass) return [];

    return students.filter(
      (s) => s.class_name === selectedClass
    );
  }, [students, selectedClass]);

  const examsByStudent = useMemo(() => {
    const exams = new Map<number, Map<string, Assessment>>();
    if (!selectedSubjectId) return exams;
    for (const assessment of assessments) {
      if (getAssessmentSubject(assessment)?.id !== Number(selectedSubjectId)) continue;
      const type = normalizeAssessmentType(assessment.type);
      if (!/^(STS|SAS)(_(ORAL|WRITTEN))?$/.test(type)) continue;

      const studentExams = exams.get(assessment.studentId) ?? new Map<string, Assessment>();
      const previous = studentExams.get(type);
      if (!previous || previous.id < assessment.id) studentExams.set(type, assessment);
      exams.set(assessment.studentId, studentExams);
    }
    return exams;
  }, [assessments, selectedSubjectId]);

  // =========================================================
  // GRADING PERCENTAGE
  // =========================================================

  const otherGradeTPs = useMemo(() => {
    if (!classGrade || !selectedSubjectId) return [];
    const ids = new Set(filteredStudents.map(s => s.id));
    const counts = new Map<number, number>();
    for (const item of assessments) {
      if (item.tpId && ids.has(item.studentId)) {
        counts.set(item.tpId, (counts.get(item.tpId) ?? 0) + 1);
      }
    }
    return cps.filter(cp => cp.grade !== classGrade && cp.subjectId === Number(selectedSubjectId))
      .flatMap(cp => cp.tps.filter(tp => counts.has(tp.id)).map(tp => ({
        ...tp, grade: cp.grade, semester: cp.semester, count: counts.get(tp.id) ?? 0,
      })));
  }, [assessments, classGrade, cps, filteredStudents, selectedSubjectId]);

  const tpProgress = (tpId: number) => {
    const graded = filteredStudents.filter(student => assessments.some(a =>
      a.studentId === student.id && a.tpId === tpId &&
      ['ORAL', 'WRITTEN'].includes(normalizeAssessmentType(a.type))));
    return filteredStudents.length ? Math.round(100 * graded.length / filteredStudents.length) : 0;
  };

  const openModal = (
    targetType: 'TP' | 'STS' | 'SAS',
    title: string,
    tpData?: TP
  ) => {
    if (!dataReady) return;
    setMessage('');
    setActiveTarget({
      targetType,
      data: tpData,
      title,
    });

    const initialMap: Record<string, string> = {};

    filteredStudents.forEach((student) => {
      let foundOral;
      let foundWritten;

      if (targetType === 'TP') {
        foundOral = assessments.find(
          (a) =>
            a.studentId === student.id &&
            a.tpId === tpData?.id &&
            normalizeAssessmentType(a.type) === 'ORAL'
        );

        foundWritten = assessments.find(
          (a) =>
            a.studentId === student.id &&
            a.tpId === tpData?.id &&
            normalizeAssessmentType(a.type) === 'WRITTEN'
        );
      } else {
        const exams = examsByStudent.get(student.id);
        if (exams) {
          foundOral = getExamComponentScore(exams, targetType, 'ORAL');
          foundWritten = getExamComponentScore(exams, targetType, 'WRITTEN');
        }
      }

      if (foundOral) {
        initialMap[`${student.id}-ORAL`] =
          String(foundOral.score);
      }

      if (foundWritten) {
        initialMap[`${student.id}-WRITTEN`] =
          String(foundWritten.score);
      }
    });

    savedScores.current = initialMap;
    setScoresMap(initialMap);
  };

  // =========================================================
  // SCORE CHANGE
  // =========================================================

  const handleScoreChange = (
    studentId: number,
    type: 'ORAL' | 'WRITTEN',
    val: string
  ) => {
    if (
      val === '' ||
      (
        Number.isInteger(Number(val)) &&
        Number(val) >= 0 &&
        Number(val) <= 100
      )
    ) {
      setScoresMap((prev) => ({
        ...prev,
        [`${studentId}-${type}`]: val,
      }));
    }
  };

  // =========================================================
  // SAVE SCORES
  // =========================================================

  const handleSaveAllScores = async () => {
    if (!activeTarget || !dataReady || loading || !selectedSubjectId) return;

    const changes = filteredStudents.flatMap(student =>
      (['ORAL', 'WRITTEN'] as const).flatMap(component => {
        const key = `${student.id}-${component}`;
        const previous = savedScores.current[key] ?? '';
        const value = scoresMap[key] ?? '';
        return value === previous ? [] : [{ student, component, key, value }];
      }),
    );
    if (changes.some(change => change.value === '')) {
      setMessage('error:Untuk menghapus nilai yang sudah tersimpan, gunakan menu Daftar Nilai.');
      return;
    }
    if (!changes.length) {
      setMessage('success:Tidak ada perubahan nilai.');
      return;
    }

    setLoading(true);
    setMessage('');
    let savedCount = 0;
    try {
      for (const { student, component, key, value } of changes) {
        const payload = {
          studentId: student.id,
          className: selectedClass,
          subjectId: Number(selectedSubjectId),
          score: Number(value),
          type: activeTarget.targetType === 'TP'
            ? component
            : `${activeTarget.targetType}_${component}`,
          tpId: activeTarget.targetType === 'TP' ? activeTarget.data?.id : null,
        };
        const response = await fetch('/api/assessment', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || result?.success !== true || !result.assessment) {
          throw new Error(result?.message || `Gagal menyimpan nilai untuk ${student.fullname}.`);
        }

        const assessment: Assessment = result.assessment;
        setAssessments(previous => [assessment, ...previous.filter(item => item.id !== assessment.id)]);
        savedScores.current[key] = value;
        savedCount++;
      }

      setMessage(`success:${savedCount} nilai berhasil disimpan.`);
      setActiveTarget(null);
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Gagal menyimpan nilai.';
      setMessage(`error:${savedCount} dari ${changes.length} perubahan tersimpan. ${detail}`);
    } finally {
      setLoading(false);
    }
  };

  const isSuccess = message.startsWith('success:');
  const displayMessage = message.replace(/^(success|error):/, '');

  // =========================================================
  // RENDER
  // =========================================================

  return (
    <div className="space-y-5">

      {/* =====================================================
          PAGE TITLE
      ====================================================== */}

      <div>
        <h1 className="text-[23px] font-normal text-[#1d2327]">
          Input Nilai Asesmen
        </h1>

        <p className="mt-1 text-[13px] text-[#646970]">
          Pilih kelas dan mata pelajaran, lalu input nilai lisan
          dan tertulis.
        </p>
      </div>

      {/* =====================================================
          NOTIFICATION
      ====================================================== */}

      {!dataReady && (
        <div role={loadError ? 'alert' : 'status'} className="text-[13px]">
          {loadError || 'Memuat data asesmen…'}
          {loadError && (
            <button type="button" onClick={() => { setLoadError(''); setAttempt(n => n + 1); }} className="ml-2 underline">Muat ulang</button>
          )}
        </div>
      )}

      {message && !activeTarget && (
        <div
          className={`rounded-[3px] border-l-4 px-4 py-3 text-[13px] ${
            isSuccess
              ? 'border-[#00a32a] bg-white text-[#1d2327]'
              : 'border-[#d63638] bg-white text-[#1d2327]'
          }`}
        >
          {displayMessage}
        </div>
      )}

      {/* =====================================================
          FILTER WIDGET
      ====================================================== */}

      <div className="overflow-hidden rounded-[4px] border border-[#c3c4c7] bg-white">

        {/* HEADER */}

        <div className="border-b border-[#c3c4c7] bg-[#f6f7f7] px-4 py-3">
          <h2 className="text-[14px] font-medium text-[#1d2327]">
            Filter Penilaian
          </h2>
        </div>

        {/* FORM */}

        <div className="grid gap-4 p-4 sm:grid-cols-2">

          {/* CLASS */}

          <div>
            <label className="mb-1.5 block text-[13px] font-medium text-[#1d2327]">
              Kelas
            </label>

            <select
              value={selectedClass}
              disabled={!dataReady || Boolean(activeTarget)}
              onChange={(e) => {
                setSelectedClass(e.target.value);
                setSelectedSubjectId('');
              }}
              className="w-full rounded-[3px] border border-[#8c8f94] bg-white px-3 py-2 text-[13px] text-[#1d2327] focus:border-[#2271b1] focus:outline-none focus:ring-1 focus:ring-[#2271b1]"
            >
              <option value="">— Pilih Kelas —</option>

              {classes.map((cls) => (
                <option key={cls.id} value={cls.name}>
                  Kelas {cls.name}
                </option>
              ))}
            </select>
          </div>

          {/* SUBJECT */}

          <div>
            <label className="mb-1.5 block text-[13px] font-medium text-[#1d2327]">
              Mata Pelajaran
            </label>

            <select
              value={selectedSubjectId}
              disabled={!dataReady || !classroom || Boolean(activeTarget)}
              onChange={(e) => {
                setSelectedSubjectId(e.target.value);
              }}
              className="w-full rounded-[3px] border border-[#8c8f94] bg-white px-3 py-2 text-[13px] text-[#1d2327] focus:border-[#2271b1] focus:outline-none focus:ring-1 focus:ring-[#2271b1]"
            >
              <option value="">— Pilih Mata Pelajaran —</option>

              {classSubjects.map((subj) => (
                <option key={subj.id} value={subj.id}>
                  {subj.name}
                </option>
              ))}
            </select>
          </div>

        </div>

        {/* FILTER FOOTER */}

        <div className="border-t border-[#e2e4e7] bg-[#f6f7f7] px-4 py-2.5 text-[12px] text-[#646970]">
          Pilih kelas dan mata pelajaran untuk menampilkan
          komponen penilaian.
        </div>

      </div>

      {/* =====================================================
          ASSESSMENT CONTENT
      ====================================================== */}

      {dataReady && selectedClass && selectedSubjectId ? (
        <div className="space-y-5">

          {otherGradeTPs.length > 0 && (
            <details className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
              <summary className="cursor-pointer font-medium">{otherGradeTPs.reduce((n,t) => n + t.count, 0)} nilai TP dari tingkat lain · Kelas {selectedClass}</summary>
              <p className="my-2">Nilai ini tersimpan terpisah dari TP kelas aktif. Cocokkan dengan catatan guru sebelum menggunakan nilai tersebut.</p>
              {otherGradeTPs.map(tp => (
                <div key={tp.id} className="border-t border-amber-200 py-2">
                  <strong>TP #{tp.id} · Kelas {tp.grade} · Semester {tp.semester} · {tp.count} nilai</strong>
                  <p>{tp.description}</p>
                </div>
              ))}
            </details>
          )}

          {/* =================================================
              STS & SAS
          ================================================== */}

          <div className="grid gap-4 sm:grid-cols-2">

            {(['STS', 'SAS'] as const).map((type) => {
              const count = (component: 'WRITTEN' | 'ORAL') => filteredStudents.filter(student => {
                const exams = examsByStudent.get(student.id);
                return exams && getExamComponentScore(exams, type, component) !== undefined;
              }).length;
              const written = count('WRITTEN');
              const oral = count('ORAL');
              const total = filteredStudents.length;
              const pct = total ? Math.round(100 * written / total) : 0;

              const title =
                type === 'STS'
                  ? 'Sumatif Tengah Semester (STS)'
                  : 'Sumatif Akhir Semester (SAS)';

              return (
                <div
                  key={type}
                  className="overflow-hidden rounded-[4px] border border-[#c3c4c7] bg-white"
                >

                  {/* CARD HEADER */}

                  <div className="border-b border-[#e2e4e7] bg-[#f6f7f7] px-4 py-3">
                    <h3 className="text-[14px] font-medium text-[#1d2327]">
                      {title}
                    </h3>
                  </div>

                  {/* CARD CONTENT */}

                  <div className="flex items-center justify-between gap-3 p-4">

                    <div>

                      <div className="flex flex-wrap items-center gap-2">

                        <span className="rounded-[3px] border border-[#c3c4c7] bg-[#f6f7f7] px-2 py-1 text-[11px] font-medium text-[#50575e]">
                          {type === 'STS' ? 'UTS' : 'UAS'}
                        </span>

                        <span
                          className={`rounded-[3px] px-2 py-1 text-[11px] font-medium ${
                            pct === 100
                              ? 'bg-[#edfaef] text-[#008a20]'
                              : pct > 0
                                ? 'bg-[#fcf0e8] text-[#9a6700]'
                                : 'bg-[#f0f0f1] text-[#646970]'
                          }`}
                        >
                          {pct}% tertulis
                        </span>

                      </div>

                      <p className="mt-2 text-[12px] text-[#646970]">
                        Tertulis {written} / {total}
                        {!writtenOnly && <span className="block">Lisan {oral} / {total}</span>}
                      </p>

                      {/* PROGRESS */}

                      <div className="mt-2 h-1.5 w-40 max-w-full overflow-hidden rounded-full bg-[#f0f0f1]">
                        <div
                          className={`h-full ${
                            pct === 100
                              ? 'bg-[#00a32a]'
                              : 'bg-[#2271b1]'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>

                    </div>

                    <button
                      onClick={() => openModal(type, title)}
                      className="shrink-0 rounded-[3px] border border-[#2271b1] bg-[#2271b1] px-3 py-2 text-[13px] text-white hover:bg-[#135e96]"
                    >
                      Input Nilai
                    </button>

                  </div>

                </div>
              );
            })}

          </div>

          {/* =================================================
              CP & TP
          ================================================== */}

          <div>

            <div className="mb-3">
              <h2 className="text-[18px] font-normal text-[#1d2327]">
                Capaian & Tujuan Pembelajaran
              </h2>

              <p className="mt-1 text-[13px] text-[#646970]">
                Daftar capaian pembelajaran dan tujuan
                pembelajaran untuk mata pelajaran yang dipilih.
              </p>
            </div>

            {/* EMPTY CP */}

            {filteredCPs.length === 0 ? (
              <div className="rounded-[4px] border border-[#c3c4c7] bg-white px-5 py-12 text-center">

                <div className="text-[14px] text-[#1d2327]">
                  Belum ada struktur kurikulum
                </div>

                <p className="mt-2 text-[13px] text-[#646970]">
                  Belum ada struktur kurikulum untuk kelas dan
                  mata pelajaran ini.
                </p>

              </div>
            ) : (

              filteredCPs.map((cp, cpIdx) => (
                <div
                  key={cp.id}
                  className="mb-4 overflow-hidden rounded-[4px] border border-[#c3c4c7] bg-white"
                >

                  {/* CP HEADER */}

                  <div className="border-b border-[#c3c4c7] bg-[#f6f7f7] px-4 py-3">

                    <div className="flex flex-wrap items-center gap-2">

                      <span className="rounded-[3px] bg-[#2271b1] px-2 py-1 text-[11px] font-medium text-white">
                        CP {cpIdx + 1}
                      </span>

                      <span className="text-[12px] text-[#646970]">
                        Capaian Pembelajaran · Semester {cp.semester}
                      </span>

                    </div>

                    <p className="mt-2 text-[13px] font-medium leading-relaxed text-[#1d2327]">
                      {cp.description}
                    </p>

                  </div>

                  {/* TP LIST */}

                  <div className="p-4">

                    {cp.tps?.length ? (
                      <div className="space-y-3">

                        {cp.tps.map((tp, tpIdx) => {
                          const pct = tpProgress(tp.id);

                          return (
                            <div
                              key={tp.id}
                              className="overflow-hidden rounded-[3px] border border-[#c3c4c7]"
                            >

                              {/* TP CONTENT */}

                              <div className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between">

                                <div className="min-w-0 flex-1">

                                  <div className="flex flex-wrap items-center gap-2">

                                    <span className="text-[12px] font-medium text-[#1d2327]">
                                      TP {tpIdx + 1}
                                    </span>

                                    <span
                                      className={`rounded-[3px] px-2 py-1 text-[11px] ${
                                        pct === 100
                                          ? 'bg-[#edfaef] text-[#008a20]'
                                          : pct > 0
                                            ? 'bg-[#fcf0e8] text-[#9a6700]'
                                            : 'bg-[#f0f0f1] text-[#646970]'
                                      }`}
                                    >
                                      {pct}% Dinilai
                                    </span>

                                  </div>

                                  <p className="mt-1.5 text-[13px] leading-relaxed text-[#1d2327]">
                                    {tp.description}
                                  </p>

                                  {/* PROGRESS BAR */}

                                  <div className="mt-2 h-1 w-full max-w-[220px] overflow-hidden rounded-full bg-[#f0f0f1]">
                                    <div
                                      className={`h-full ${
                                        pct === 100
                                          ? 'bg-[#00a32a]'
                                          : 'bg-[#2271b1]'
                                      }`}
                                      style={{
                                        width: `${pct}%`,
                                      }}
                                    />
                                  </div>

                                </div>

                                {/* INPUT BUTTON */}

                                <button
                                  onClick={() =>
                                    openModal(
                                      'TP',
                                      `CP ${cpIdx + 1} — TP ${tpIdx + 1}: ${tp.description}`,
                                      tp
                                    )
                                  }
                                  className="shrink-0 self-start rounded-[3px] border border-[#2271b1] bg-[#2271b1] px-3 py-1.5 text-[12px] text-white hover:bg-[#135e96] sm:self-center"
                                >
                                  Input Nilai
                                </button>

                              </div>

                            </div>
                          );
                        })}

                      </div>
                    ) : (
                      <div className="py-5 text-center text-[13px] text-[#646970]">
                        Belum ada Tujuan Pembelajaran pada CP ini.
                      </div>
                    )}

                  </div>

                </div>
              ))

            )}

          </div>

        </div>
      ) : (

        /* ===================================================
            EMPTY FILTER STATE
        ==================================================== */

        <div className="rounded-[4px] border border-[#c3c4c7] bg-white px-5 py-14 text-center">

          <div className="text-[15px] font-medium text-[#1d2327]">
            Belum ada data penilaian
          </div>

          <p className="mt-2 text-[13px] text-[#646970]">
            Silakan pilih <strong>Kelas</strong> dan{' '}
            <strong>Mata Pelajaran</strong> untuk menampilkan asesmen.
          </p>

        </div>

      )}

      {/* =====================================================
          INPUT MODAL
      ====================================================== */}

      {activeTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-5">

          <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-[4px] border border-[#c3c4c7] bg-white shadow-xl">

            {/* MODAL HEADER */}

            <div className="flex items-center justify-between border-b border-[#c3c4c7] bg-[#1d2327] px-4 py-3 text-white sm:px-5">

              <div className="min-w-0">

                <div className="text-[11px] uppercase tracking-wide text-[#c3c4c7]">
                  Input Nilai
                </div>

                <h3 className="mt-1 truncate text-[14px] font-medium">
                  {activeTarget.title}
                </h3>

              </div>

              <button
                onClick={() => setActiveTarget(null)}
                disabled={loading}
                className="ml-3 rounded-[3px] px-3 py-1.5 text-[12px] hover:bg-white/10 disabled:opacity-50"
              >
                Tutup
              </button>

            </div>

            {/* MODAL INFO */}

            <div className="border-b border-[#e2e4e7] bg-[#f6f7f7] px-4 py-3 text-[12px] text-[#646970] sm:px-5">

              <div className="flex flex-wrap gap-x-5 gap-y-1">

                <span>
                  Kelas:{' '}
                  <strong className="text-[#1d2327]">
                    {selectedClass}
                  </strong>
                </span>

                <span>
                  Mata Pelajaran:{' '}
                  <strong className="text-[#1d2327]">
                    {
                      subjects.find(
                        (s) =>
                          String(s.id) ===
                          String(selectedSubjectId)
                      )?.name
                    }
                  </strong>
                </span>

                <span>
                  Jumlah Santri:{' '}
                  <strong className="text-[#1d2327]">
                    {filteredStudents.length}
                  </strong>
                </span>

              </div>

            </div>

            {/* MODAL CONTENT */}

            <div className="flex-1 overflow-auto p-3 sm:p-5">

              {filteredStudents.length === 0 ? (
                <div className="py-10 text-center text-[13px] text-[#646970]">
                  Tidak ada santri di kelas ini.
                </div>
              ) : (

                <div className="overflow-x-auto rounded-[3px] border border-[#c3c4c7]">

                  <table className="w-full min-w-[600px] border-collapse text-[13px]">

                    {/* TABLE HEADER */}

                    <thead>
                      <tr className="border-b border-[#c3c4c7] bg-[#f0f0f1] text-left text-[#1d2327]">

                        <th className="w-12 border-r border-[#c3c4c7] px-3 py-3 font-medium">
                          No.
                        </th>

                        <th className="border-r border-[#c3c4c7] px-3 py-3 font-medium">
                          Nama Santri
                        </th>

                        <th className="w-36 border-r border-[#c3c4c7] px-3 py-3 text-center font-medium">
                          Lisan / Praktik
                        </th>

                        <th className="w-36 px-3 py-3 text-center font-medium">
                          Tertulis
                        </th>

                      </tr>
                    </thead>

                    {/* TABLE BODY */}

                    <tbody>

                      {filteredStudents.map((s, idx) => (
                        <tr
                          key={s.id}
                          className="border-b border-[#e2e4e7] last:border-b-0 hover:bg-[#f6f7f7]"
                        >

                          {/* NUMBER */}

                          <td className="border-r border-[#e2e4e7] px-3 py-3 text-[#646970]">
                            {idx + 1}
                          </td>

                          {/* STUDENT */}

                          <td className="border-r border-[#e2e4e7] px-3 py-3 font-medium text-[#1d2327]">
                            {s.fullname}
                          </td>

                          {/* ORAL */}

                          <td className="border-r border-[#e2e4e7] px-3 py-3 text-center">

                            <input
                              type="number"
                              disabled={loading || writtenOnly}
                              min="0"
                              max="100"
                              value={
                                scoresMap[`${s.id}-ORAL`] ?? ''
                              }
                              onChange={(e) =>
                                handleScoreChange(
                                  s.id,
                                  'ORAL',
                                  e.target.value
                                )
                              }
                              className="w-20 rounded-[3px] border border-[#8c8f94] bg-white px-2 py-1.5 text-center text-[13px] focus:border-[#2271b1] focus:outline-none focus:ring-1 focus:ring-[#2271b1]"
                              placeholder={writtenOnly ? '—' : '0–100'}
                            />

                          </td>

                          {/* WRITTEN */}

                          <td className="px-3 py-3 text-center">

                            <input
                              type="number"
                              disabled={loading}
                              min="0"
                              max="100"
                              value={
                                scoresMap[`${s.id}-WRITTEN`] ?? ''
                              }
                              onChange={(e) =>
                                handleScoreChange(
                                  s.id,
                                  'WRITTEN',
                                  e.target.value
                                )
                              }
                              className="w-20 rounded-[3px] border border-[#8c8f94] bg-white px-2 py-1.5 text-center text-[13px] focus:border-[#2271b1] focus:outline-none focus:ring-1 focus:ring-[#2271b1]"
                              placeholder="0–100"
                            />

                          </td>

                        </tr>
                      ))}

                    </tbody>

                  </table>

                </div>

              )}

            </div>

            {message && (
              <p role={isSuccess ? 'status' : 'alert'} className="px-5 py-2 text-[13px]">
                {displayMessage}
              </p>
            )}

            {/* MODAL FOOTER */}

            <div className="flex flex-col-reverse gap-2 border-t border-[#c3c4c7] bg-[#f6f7f7] px-4 py-3 sm:flex-row sm:justify-between sm:px-5">

              <div className="flex items-center text-[12px] text-[#646970]">
                Nilai harus berupa bilangan bulat 0–100.
              </div>

              <div className="flex justify-end gap-2">

                {/* CANCEL */}

                <button
                  onClick={() => setActiveTarget(null)}
                  disabled={loading}
                  className="rounded-[3px] border border-[#8c8f94] bg-white px-4 py-2 text-[13px] text-[#1d2327] hover:bg-[#f0f0f1] disabled:opacity-50"
                >
                  Batal
                </button>

                {/* SAVE */}

                <button
                  onClick={handleSaveAllScores}
                  disabled={loading}
                  className="rounded-[3px] border border-[#2271b1] bg-[#2271b1] px-5 py-2 text-[13px] font-medium text-white hover:bg-[#135e96] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {loading ? 'Menyimpan...' : 'Simpan Nilai'}
                </button>

              </div>

            </div>

          </div>

        </div>
      )}

    </div>
  );
}
