'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  BookOpen,
  ChevronDown,
  Loader2,
  Printer,
  UserRound,
  RefreshCw,
} from 'lucide-react';
import Link from 'next/link';
import type { ReportRow, reportReview } from '@/lib/report-policy';

/* ============================================================
   TYPES
============================================================ */

type Student = {
  id: number;
  nisn: string;
  fullname: string;
  gender: string;
  class_name: string;
};

type PersonalityRecord = {
  arabic: string;
  name: string;
  value: string | null;
};

type Attendance = {
  sakit: number;
  izin: number;
  alpa: number;
};

type ReportSettings = {
  schoolName?: string;
  academicYear?: string;
  semester?: string;
  principalName?: string;
};

type ReportData = Student & {
  classLevel?: string | null;
  schoolName?: string;
  academicYear?: string;
  semester?: string;
  principalName?: string;
  settings?: ReportSettings;
  writtenCoverage?: { name: string; filled: number }[];
  otherGradeTP?: number;
  review?: ReturnType<typeof reportReview>;
  scoreRecords?: ReportRow[];
  personality?: PersonalityRecord[];
  homeroomNote?: string | null;
  homeroomTeacherName?: string | null;
  attendance?: Attendance | null;
  attendancePeriod?: { start: string; end: string } | null;
  averageScore?: number | null;
  unlinkedAssessmentCount?: number;
  totalStudents?: number | null;
  rank?: number | null;
};

const SUBJECT_ARABIC = new Map([
  ['Tajwid', 'تجويد'],
  ['Tahfidz / Tahsin', 'تحفيظ القرآن / تحسين'],
  ["Muroja'ah", 'المراجعة'],
  ['Fiqih', 'الفقه'],
  ['Bahasa Arab', 'اللغة العربية'],
  ['Pidato', 'الخطابة'],
  ['Hadis', 'الحديث'],
  ['Pendidikan Agama Islam', 'التربية الدينية الإسلامية'],
  ['Tsaqofah Islamiyah', 'الثقافة الإسلامية'],
  ['Nahwu / Sorof', 'النحو و الصرف'],
  ['Mahfudzot', 'المحفوظات'],
  ['Siroh Nabawiyah', 'السيرة النبوية'],
  ['Imla dan Khot', 'الإملاء والخط'],
  ['Muroja’ah Lanjutan', 'المراجعة المتقدمة'],
  ['Fiqih Muqoron', 'الفقه المقارن'],
  ['Muhadatsah', 'محادثة'],
  ['Pidato & Debat', 'الخطابة والمناظرة'],
  ['Ulumul Quran', 'علوم القرآن'],
  ['Mustholah Hadis', 'مصطلح الحديث'],
  ['Ushul Fiqih', 'أصول الفقه'],
  ['Tarikh Islam', 'التاريخ الإسلامي'],
  ['Balaghoh & Adab', 'البلاغة والأدب'],
  ['Nahwu & Sorof Lanjutan', 'النحو والصرف المتقدم'],
  ['Tauhid & Aqidah', 'التوحيد والعقيدة'],
]);

const PERSONALITY_ASPECTS = [
  { arabic: 'السلوك', name: 'Kelakuan / Perilaku' },
  { arabic: 'المواظبة', name: 'Kerajinan / Kehadiran' },
  { arabic: 'النظافة', name: 'Kebersihan' },
  { arabic: 'الانضباط', name: 'Disiplin' },
];

/* ============================================================
   HELPERS
============================================================ */

function normalizeText(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[ًٌٍَُِّْ]/g, '')
    .replace(/[_-]/g, ' ')
    .replace(/\s+/g, ' ');
}

function isSMALevel(className: string): boolean {
  const name = normalizeText(className);
  return /(?:^|\W)(10|11|12|x|xi|xii)(?:\W|$)/.test(name) ||
    name.includes('sma') || name.includes('ulya');
}

function getPersonalityValue(
  personality: PersonalityRecord[] | undefined,
  aspectName: string,
  aspectArabic: string
): string {
  if (!personality?.length) return '-';

  const targetName = normalizeText(aspectName);
  const targetArabic = normalizeText(aspectArabic);

  const found = personality.find((item) => {
    const itemName = normalizeText(item.name);
    const itemArabic = normalizeText(item.arabic);

    return (
      itemName === targetName ||
      itemArabic === targetArabic ||
      itemName.includes(targetName) ||
      targetName.includes(itemName)
    );
  });

  if (!found?.value || !String(found.value).trim()) return '-';

  return String(found.value).trim();
}

function ReportSection({
  number,
  title,
  arabic,
  children,
}: {
  number: string;
  title: string;
  arabic: string;
  children: ReactNode;
}) {
  return (
    <section className="report-block mx-[10mm] mb-3">
      <div className="mb-1 flex items-center justify-between border-b-2 border-[#315f50] pb-1">
        <div className="flex items-center gap-2">
          <span className="flex h-4 w-4 items-center justify-center rounded bg-[#315f50] text-[8px] font-bold text-white">
            {number}
          </span>
          <h3 className="text-[11px] font-bold uppercase tracking-wide text-slate-800">
            {title}
          </h3>
        </div>

        <div dir="rtl" className="arabic text-[11px] font-semibold text-slate-600">
          {arabic}
        </div>
      </div>

      {children}
    </section>
  );
}

function ScoreTable({
  records,
  compact = false,
}: {
  records: ReportRow[];
  compact?: boolean;
}) {
  return (
    <table className="report-table w-full border-collapse border border-slate-300 bg-white text-[9px]">
      <thead>
        <tr className="bg-[#f1f6f3] text-center font-bold text-slate-700">
          <th className="w-[6%] border border-slate-300 py-1.5">No</th>
          <th className="w-[27%] border border-slate-300 py-1.5 text-center">
            Mata Pelajaran / المواد
          </th>
          <th className="w-[12%] border border-slate-300 py-1.5">
            Nilai Akhir
          </th>
          <th className="w-[55%] border border-slate-300 px-2.5 py-1.5 text-left">
            Capaian Kompetensi
          </th>
        </tr>
      </thead>

      <tbody>
        {records.length === 0 && (
          <tr>
            <td colSpan={4} className="border border-slate-300 py-2 text-center text-slate-500">
              Belum ada nilai.
            </td>
          </tr>
        )}

        {records.map(({ subjectId, subjectName, competency, score }, index) => {
          const arabic = SUBJECT_ARABIC.get(subjectName);
          return (
            <tr key={subjectId} className="report-row">
              <td className="border border-slate-300 py-1.5 text-center align-top text-slate-500">
                {index + 1}
              </td>

              <td className="border border-slate-300 px-2 py-1.5 text-center align-top">
                <div className="font-medium leading-tight text-slate-800">
                  {subjectName.replace(/\s*\((SMP|SMA)\)$/i, '')}
                </div>

                {arabic && (
                  <div
                    dir="rtl"
                    className={`arabic mt-0.5 font-semibold leading-tight text-slate-500 ${
                      compact ? 'text-[9.5px]' : 'text-[10.5px]'
                    }`}
                  >
                    {arabic}
                  </div>
                )}
              </td>

              <td className="border border-slate-300 py-1.5 text-center align-top font-bold text-[#477b69]">
                {score ?? '—'}
              </td>

              <td className="border border-slate-300 px-2.5 py-1.5 align-top leading-[1.3] text-slate-700">
                <div className="whitespace-pre-line">{competency || '—'}</div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/* ============================================================
   PAGE
============================================================ */

export default function ReportPage() {
  const [reportDate, setReportDate] = useState('');
  const [studentId, setStudentId] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [students, setStudents] = useState<Student[]>([]);
  const [reportData, setReportData] = useState<ReportData | null>(null);

  const [loadingStudents, setLoadingStudents] = useState(false);
  const [loadingReport, setLoadingReport] = useState(false);
  const [error, setError] = useState('');

  const requestIdRef = useRef(0);

  /* ============================================================
     LOAD STUDENTS
  ============================================================ */

  useEffect(() => {
    const controller = new AbortController();

    async function loadStudents() {
      try {
        setLoadingStudents(true);
        setError('');

        const response = await fetch('/api/students', {
          cache: 'no-store',
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error('Gagal mengambil data santri.');
        }

        const data = await response.json();

        const list = Array.isArray(data)
          ? data
          : Array.isArray(data?.students)
            ? data.students
            : Array.isArray(data?.data)
              ? data.data
              : [];

        setStudents(list);
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;

        setStudents([]);
        setError(
          err instanceof Error
            ? err.message
            : 'Gagal mengambil data santri.'
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoadingStudents(false);
        }
      }
    }

    loadStudents();

    return () => controller.abort();
  }, []);

  /* ============================================================
     CLASS FILTER
  ============================================================ */

  const classes = useMemo(() => {
    const unique = Array.from(
      new Set(
        students
          .map((student) => String(student.class_name ?? '').trim())
          .filter(Boolean)
      )
    );

    return unique.sort((a, b) =>
      a.localeCompare(b, undefined, {
        numeric: true,
        sensitivity: 'base',
      })
    );
  }, [students]);

  const filteredStudents = useMemo(() => {
    if (!classFilter) return students;

    return students.filter(
      (student) => String(student.class_name) === String(classFilter)
    );
  }, [students, classFilter]);

  /* ============================================================
     FETCH REPORT
  ============================================================ */

  const fetchReport = async (selectedId?: string) => {
    const id = selectedId !== undefined ? selectedId : studentId;

    if (!id) {
      setError('Silakan pilih santri terlebih dahulu.');
      return;
    }

    const currentRequest = ++requestIdRef.current;

    try {
      setLoadingReport(true);
      setError('');
      setReportData(null);

      const response = await fetch(
        `/api/report?studentId=${encodeURIComponent(id)}&_=${Date.now()}`,
        {
          cache: 'no-store',
          headers: {
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            Pragma: 'no-cache',
          },
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data?.message || 'Gagal memuat data rapor.');
      }

      if (!data?.report) {
        throw new Error('Data rapor santri tidak ditemukan.');
      }

      if (currentRequest !== requestIdRef.current) return;

      const report = data.report;

      const normalizedReport: ReportData = {
        ...report,
        scoreRecords: Array.isArray(report.scoreRecords)
          ? report.scoreRecords
          : [],
        personality: Array.isArray(report.personality)
          ? report.personality
          : [],
      };

      setReportData(normalizedReport);
    } catch (err) {
      if (currentRequest !== requestIdRef.current) return;

      setReportData(null);
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal memuat data rapor.'
      );
    } finally {
      if (currentRequest === requestIdRef.current) {
        setLoadingReport(false);
      }
    }
  };

  /* ============================================================
     HANDLERS
  ============================================================ */

  const handleStudentChange = (value: string) => {
    setStudentId(value);
    setError('');

    if (!value) {
      requestIdRef.current++;
      setReportData(null);
      setLoadingReport(false);
      return;
    }

    fetchReport(value);
  };

  const handleClassChange = (value: string) => {
    requestIdRef.current++;
    setClassFilter(value);
    setStudentId('');
    setReportData(null);
    setLoadingReport(false);
    setError('');
  };

  const handlePrint = () => {
    if (!reportData) return;
    window.print();
  };

  /* ============================================================
     REPORT VARIABLES
  ============================================================ */

  const attendance = reportData?.attendance;

  const personality = reportData?.personality ?? [];

  const isSMA = reportData?.classLevel
    ? reportData.classLevel.trim().toUpperCase() === 'SMA'
    : isSMALevel(reportData?.class_name ?? '');

  const records = reportData?.scoreRecords ?? [];
  const review = reportData?.review;
  const unlinkedAssessmentCount = reportData?.unlinkedAssessmentCount ?? 0;
  const oralRecords = records.filter((record) => record.type === 'ORAL');
  const writtenRecords = records.filter((record) => record.type === 'WRITTEN');

  const schoolName =
    reportData?.schoolName ||
    reportData?.settings?.schoolName ||
    'Pondok Pesantren Terpadu Ulul Albab';

  const academicYear =
    reportData?.academicYear ||
    reportData?.settings?.academicYear ||
    '2026/2027';

  const semester =
    reportData?.semester ||
    reportData?.settings?.semester ||
    'Ganjil';

  const principalName =
    reportData?.principalName ||
    reportData?.settings?.principalName ||
    'Pimpinan Pesantren';

  const normalizedSemester = normalizeText(semester);

  const isEvenSemester =
    normalizedSemester === 'genap' ||
    normalizedSemester === '2' ||
    normalizedSemester.includes('semester 2');

  const semesterLabel = isEvenSemester ? 'Genap' : 'Ganjil';

  const semesterArabic = isEvenSemester
    ? 'الفصل الدراسي الثاني'
    : 'الفصل الدراسي الأول';

  const formattedPrintDate = new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(reportDate ? new Date(reportDate + 'T12:00:00') : new Date());

  /* ============================================================
     RENDER
  ============================================================ */

  return (
    <>
      {/* CONTROL PANEL - WORDPRESS ADMIN STYLE */}
      <section className="control-panel print:hidden border-b border-[#dcdcde] bg-[#f0f0f1] text-[#1d2327]">
        <div className="mx-auto max-w-[1500px] px-3 py-4 sm:px-5 lg:px-8">
          <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-xl font-semibold text-[#1d2327]">
                Rapor Santri
              </h1>
              <p className="mt-1 text-xs text-[#646970]">
                Laporan hasil belajar dan perkembangan santri.
              </p>
            </div>

            <div className="text-xs text-[#646970]">
              Sistem Penilaian Akademik
            </div>
          </div>

          <div className="border border-[#dcdcde] bg-white shadow-sm">
            <div className="border-b border-[#dcdcde] px-4 py-3">
              <h2 className="text-sm font-semibold">
                Pilih Data Rapor
              </h2>
            </div>

            <div className="grid gap-3 p-4 lg:grid-cols-[190px_minmax(0,1fr)_auto_auto]">
              {/* KELAS */}
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1d2327]">
                  Kelas
                </label>

                <div className="relative">
                  <select
                    value={classFilter}
                    onChange={(event) =>
                      handleClassChange(event.target.value)
                    }
                    disabled={loadingStudents}
                    className="h-9 w-full appearance-none rounded-sm border border-[#8c8f94] bg-white px-2.5 pr-8 text-[13px] text-[#1d2327] outline-none focus:border-[#2271b1] focus:ring-1 focus:ring-[#2271b1] disabled:bg-[#f6f7f7]"
                  >
                    <option value="">Semua Kelas</option>

                    {classes.map((className) => (
                      <option key={className} value={className}>
                        {/^\s*kelas\s/i.test(className)
                          ? className
                          : `Kelas ${className}`}
                      </option>
                    ))}
                  </select>

                  <ChevronDown
                    size={14}
                    className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#646970]"
                  />
                </div>
              </div>

              {/* SANTRI */}
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1d2327]">
                  Nama Santri
                </label>

                <div className="relative">
                  <UserRound
                    size={14}
                    className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#646970]"
                  />

                  <select
                    value={studentId}
                    onChange={(event) =>
                      handleStudentChange(event.target.value)
                    }
                    disabled={loadingStudents}
                    className="h-9 w-full appearance-none rounded-sm border border-[#8c8f94] bg-white px-8 pr-8 text-[13px] text-[#1d2327] outline-none focus:border-[#2271b1] focus:ring-1 focus:ring-[#2271b1] disabled:bg-[#f6f7f7]"
                  >
                    <option value="">
                      {loadingStudents
                        ? 'Memuat santri...'
                        : filteredStudents.length === 0
                          ? 'Tidak ada santri'
                          : '-- Pilih Santri --'}
                    </option>

                    {filteredStudents.map((student) => (
                      <option key={student.id} value={student.id}>
                        {student.fullname}
                      </option>
                    ))}
                  </select>

                  <ChevronDown
                    size={14}
                    className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#646970]"
                  />
                </div>
              </div>

              <label className="flex flex-col gap-1 text-sm">
                Tanggal rapor
                <input type="date" value={reportDate} onChange={e => setReportDate(e.target.value)}
                  className="rounded border border-slate-400 bg-white px-2 py-2" />
                <small>Kosongkan untuk tanggal hari ini</small>
              </label>
              {/* RELOAD */}
              <button
                type="button"
                onClick={() => fetchReport()}
                disabled={loadingReport || !studentId}
                className="inline-flex h-9 items-center justify-center gap-2 self-end rounded-sm border border-[#2271b1] bg-white px-3 text-[13px] font-medium text-[#2271b1] transition-colors hover:bg-[#f0f6fc] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {loadingReport ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <RefreshCw size={14} />
                )}
                Muat Ulang
              </button>

              {/* PRINT */}
              <button
                type="button"
                onClick={handlePrint}
                disabled={!reportData}
                className="inline-flex h-9 items-center justify-center gap-2 self-end rounded-sm border border-[#2271b1] bg-[#2271b1] px-3 text-[13px] font-medium text-white transition-colors hover:bg-[#135e96] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Printer size={14} />
                Cetak F4 / PDF
              </button>
            </div>

            {error && (
              <div className="mx-4 mb-4 border-l-4 border-[#d63638] bg-[#fcf0f1] px-3 py-2.5 text-xs text-[#b32d2e]">
                {error}
              </div>
            )}
          </div>

          <div className="mt-2 text-xs text-[#646970]">
            {loadingStudents
              ? 'Sedang mengambil data santri...'
              : `${filteredStudents.length} santri tersedia`}
          </div>
        </div>
      </section>

      {/* EMPTY STATE */}
      {!reportData && !loadingReport && (
        <div className="print:hidden flex min-h-[calc(100vh-190px)] items-center justify-center bg-[#f0f0f1] px-5">
          <div className="max-w-md border border-[#dcdcde] bg-white px-8 py-10 text-center shadow-sm">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#f0f6fc] text-[#2271b1]">
              <BookOpen size={22} strokeWidth={1.6} />
            </div>

            <h2 className="text-sm font-semibold text-[#1d2327]">
              Pilih Santri untuk Melihat Rapor
            </h2>

            <p className="mt-2 text-xs leading-5 text-[#646970]">
              Pilih kelas dan nama santri pada panel di atas untuk
              menampilkan laporan hasil belajar secara lengkap.
            </p>
          </div>
        </div>
      )}

      {/* LOADING */}
      {loadingReport && (
        <div className="print:hidden flex min-h-[calc(100vh-190px)] items-center justify-center bg-[#f0f0f1]">
          <div className="border border-[#dcdcde] bg-white px-10 py-8 text-center shadow-sm">
            <Loader2
              size={25}
              className="mx-auto animate-spin text-[#2271b1]"
            />
            <p className="mt-3 text-xs font-medium text-[#646970]">
              Menyiapkan rapor santri...
            </p>
          </div>
        </div>
      )}

      {reportData && !loadingReport && review && (
        <section className="border-b border-slate-200 bg-white px-4 py-3 text-sm text-slate-700 print:hidden" role="status">
          <h2 className="font-semibold">Pemeriksaan sebelum cetak · {reportData.class_name} · {semester}</h2>
          <p className="mt-1">{review.rankedCount} dari {reportData.totalStudents} santri memiliki nilai untuk peringkat.
            {' '}Nilai kosong tidak dihitung. Nilai nol tetap dihitung.</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-amber-900">
            {unlinkedAssessmentCount > 0 && <li>{unlinkedAssessmentCount} nilai belum tertaut ke mapel dan belum dihitung.</li>}
            {!!reportData.otherGradeTP && <li>{reportData.otherGradeTP} nilai TP terhubung ke tingkat kelas lain. Periksa di Rekap Nilai sebelum menetapkan hasil.</li>}
            {review.differentLevel.length > 0 && <li>Periksa jenjang mapel berikut sebelum mencetak — {review.differentLevel.join(', ')}.</li>}
            {review.missingCP.length > 0 && <li>CP belum ditemukan untuk semester ini — {review.missingCP.join(', ')}.</li>}
            {review.missingWritten.length > 0 && <li>Periksa nilai tertulis berdasarkan kurikulum, penugasan atau nilai teman sekelas — {review.missingWritten.join(', ')}.</li>}
          </ul>
          {!!reportData.writtenCoverage?.length && (
            <details className="mt-2 rounded border border-slate-200 p-2">
              <summary className="cursor-pointer font-medium">Nilai tertulis kelas {reportData.class_name} per mapel</summary>
              <p className="my-2">Jumlah santri dengan setidaknya satu nilai tertulis. Nilai lisan tidak menggantikan nilai tertulis.</p>
              {reportData.writtenCoverage.map(row => (
                <div key={row.name} className="flex justify-between gap-3 border-t py-1">
                  <span>{row.name}</span><strong>{row.filled} / {reportData.totalStudents}</strong>
                </div>
              ))}
              <Link prefetch={false} href="/dashboard/assessment" className="text-blue-800 underline">Buka Input Asesmen</Link>
            </details>
          )}
          <div className="mt-2 flex flex-wrap gap-4 text-blue-800 underline">
            <Link prefetch={false} href="/dashboard/nilai">Periksa rekap nilai</Link>
            <Link prefetch={false} href="/dashboard/curriculum">Lihat kurikulum</Link>
          </div>
        </section>
      )}

      {/* REPORT DOCUMENT */}
      {reportData && !loadingReport && (
        <main className="report-screen bg-[#dfe5e2] px-3 py-6 print:bg-white print:p-0">
          <div className="report-document mx-auto w-[215.9mm] bg-white text-slate-900 shadow-[0_10px_35px_rgba(15,23,42,0.12)] print:w-[215.9mm] print:shadow-none">

            {/* HEADER */}
            <header className="report-header relative border-b border-slate-200 px-[10mm] pb-2.5 pt-[4mm] text-center">
              <div className="absolute left-[10mm] top-[4mm] flex h-[19mm] w-[19mm] items-center justify-center">
                <img
                  src="/logo.png"
                  alt="Logo"
                  className="h-full w-full object-contain"
                />
              </div>

              <div className="mx-auto max-w-[520px] px-[18mm]">
                <div
                  dir="rtl"
                  className="arabic mb-0.5 text-[13px] font-bold text-slate-600"
                >
                  بِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ
                </div>

                <div className="text-[8px] font-bold tracking-[0.15em] text-slate-500">
                  مَعْهَدُ أُولِي الْأَلْبَابِ الإِسْلَامِي
                </div>

                <h2 className="mt-0.5 text-[17px] font-black leading-tight tracking-tight text-[#315f50]">
                  {schoolName}
                </h2>

                <p className="mt-0.5 text-[8px] text-slate-400">
                  Doyo Baru - Waibu - Jayapura
                </p>
              </div>

              <div className="mt-1.5 border-t border-slate-100 pt-1 text-center">
                <h1 className="text-[11px] font-extrabold uppercase tracking-widest text-slate-800">
                  LAPORAN HASIL BELAJAR SANTRI (RAPOR)
                </h1>
                <div
                  dir="rtl"
                  className="arabic mt-0.5 text-[10px] font-semibold text-slate-500"
                >
                  تقرير نتائج تعلم الطلاب
                </div>
              </div>
            </header>

            {/* STUDENT INFO */}
            <section className="mx-[10mm] my-2.5 border border-slate-300 bg-[#f9fafb] p-2 text-[9.5px]">
              <div className="grid grid-cols-2 gap-x-6 gap-y-1">
                <div className="flex">
                  <span className="w-32 font-semibold text-slate-600">
                    Nama Santri / الاسم
                  </span>
                  <span className="font-bold text-slate-900">
                    : {reportData.fullname}
                  </span>
                </div>

                <div className="flex">
                  <span className="w-32 font-semibold text-slate-600">
                    Kelas / الفصل
                  </span>
                  <span className="font-bold text-slate-900">
                    : {reportData.class_name}
                  </span>
                </div>

                <div className="flex">
                  <span className="w-32 font-semibold text-slate-600">
                    NISN / رقم التسجيل
                  </span>
                  <span className="text-slate-800">
                    : {reportData.nisn || '-'}
                  </span>
                </div>

                <div className="flex">
                  <span className="w-32 font-semibold text-slate-600">
                    Tahun Ajaran / السنة الدراسية
                  </span>
                  <span className="text-slate-800">
                    : {academicYear}
                  </span>
                </div>

                <div className="flex">
                  <span className="w-32 font-semibold text-slate-600">
                    Jenjang / المستوى
                  </span>
                  <span className="font-bold text-slate-900">
                    : {isSMA ? 'SMA / العالية' : 'SMP / الثانوية'}
                  </span>
                </div>

                <div className="flex">
                  <span className="w-32 font-semibold text-slate-600">
                    Semester / الفصل الدراسي
                  </span>
                  <span className="text-slate-800">
                    : {semesterLabel} ({semesterArabic})
                  </span>
                </div>
              </div>
            </section>

            {unlinkedAssessmentCount > 0 && (
              <p className="hidden px-[10mm] pb-2 text-[9.5px] print:block">
                {unlinkedAssessmentCount} catatan asesmen belum tertaut ke mapel dan tidak masuk perhitungan rapor.
              </p>
            )}

            {/* SECTION I: UJIAN LISAN */}
            <ReportSection
              number="I"
              title="Penilaian Ujian Lisan"
              arabic="اختبار الشفوي"
            >
              <ScoreTable
                records={oralRecords}
              />
            </ReportSection>

            {/* SECTION II: UJIAN TERTULIS */}
            <ReportSection
              number="II"
              title="Penilaian Ujian Tertulis"
              arabic="اختبار التحريري"
            >
              <ScoreTable
                records={writtenRecords}
                compact={true}
              />
            </ReportSection>

            <div className="my-2 flex justify-between border border-slate-300 px-3 py-2 text-[11px] font-bold">
              <span>Rata-rata nilai: {reportData.averageScore?.toFixed(1).replace('.', ',') ?? '—'}</span>
              <span>Peringkat kelas: {reportData.rank ? `${reportData.rank} dari ${reportData.totalStudents}` : '—'}</span>
            </div>

            {/* SECTION III: KEPRIBADIAN & KEHADIRAN */}
            <ReportSection
              number="III"
              title="Kepribadian & Kehadiran"
              arabic="السلوك والغياب"
            >
              <div className="grid grid-cols-2 gap-3">
                {/* KEPRIBADIAN */}
                <table className="report-table w-full border-collapse border border-slate-300 bg-white text-[9px]">
                  <thead>
                    <tr className="bg-[#f1f6f3] text-center font-bold text-slate-700">
                      <th className="border border-slate-300 py-1.5">
                        Aspek Kepribadian / الجانب الأخلاقي
                      </th>
                      <th className="w-[22%] border border-slate-300 py-1.5">
                        Predikat
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {PERSONALITY_ASPECTS.map((aspect) => {
                      const value = getPersonalityValue(
                        personality,
                        aspect.name,
                        aspect.arabic
                      );

                      return (
                        <tr key={aspect.name}>
                          <td className="border border-slate-300 px-2.5 py-1.5">
                            <div className="font-medium text-slate-800">
                              {aspect.name}
                            </div>
                            <div
                              dir="rtl"
                              className="arabic text-[10px] text-slate-500"
                            >
                              {aspect.arabic}
                            </div>
                          </td>
                          <td className="border border-slate-300 py-1.5 text-center font-bold text-[#477b69]">
                            {value}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                {/* KEHADIRAN */}
                <table className="report-table w-full border-collapse border border-slate-300 bg-white text-[9px]">
                  <thead>
                    <tr className="bg-[#f1f6f3] text-center font-bold text-slate-700">
                      <th className="border border-slate-300 py-1.5">
                        Ketidakhadiran
                      </th>
                      <th className="w-[22%] border border-slate-300 py-1.5">
                        Jumlah
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="border border-slate-300 px-2.5 py-1.5">
                        Sakit / مريض
                      </td>
                      <td className="border border-slate-300 py-1.5 text-center font-bold">
                        {attendance ? `${attendance.sakit} hari` : '—'}
                      </td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 px-2.5 py-1.5">
                        Izin / غائب بإذن
                      </td>
                      <td className="border border-slate-300 py-1.5 text-center font-bold">
                        {attendance ? `${attendance.izin} hari` : '—'}
                      </td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 px-2.5 py-1.5">
                        Alpa / غياب بدون عذر
                      </td>
                      <td className="border border-slate-300 py-1.5 text-center font-bold">
                        {attendance ? `${attendance.alpa} hari` : '—'}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </ReportSection>

            {/* SECTION IV: CATATAN WALI KELAS */}
            <ReportSection
              number="IV"
              title="Catatan Wali Kelas"
              arabic="ملاحظات مربي الفصل"
            >
              <div className="min-h-[42px] border border-slate-300 bg-white p-2.5 text-[9.5px] leading-relaxed text-slate-800">
                {reportData.homeroomNote?.trim() && (
                  <p className="whitespace-pre-wrap">{reportData.homeroomNote}</p>
                )}
              </div>
            </ReportSection>

            {/* SIGNATURE SECTION */}
            <footer className="mx-[10mm] mt-4 pb-4 text-[9.5px]">
              <div className="flex justify-between text-center">
                <div className="w-[180px]">
                  <p>Mengetahui,</p>
                  <p className="font-bold">Orang Tua / Wali Santri</p>
                  <div className="h-12"></div>
                  <p className="border-b border-slate-400 pb-0.5 font-semibold">
                    ( ......................................... )
                  </p>
                </div>

                <div className="w-[180px]">
                  <p>Jayapura, {formattedPrintDate}</p>
                  <p className="font-bold">Wali Kelas</p>
                  <div className="h-12"></div>
                  <p className="min-h-4 border-b border-slate-400 pb-0.5 font-semibold">
                    {reportData.homeroomTeacherName}
                  </p>
                </div>

                <div className="w-[180px]">
                  <p>Mengetahui,</p>
                  <p className="font-bold">Pimpinan Pondok Pesantren</p>
                  <div className="h-12"></div>
                  <p className="font-bold underline">
                    {principalName}
                  </p>
                </div>
              </div>
            </footer>

          </div>
        </main>
      )}
    </>
  );
}