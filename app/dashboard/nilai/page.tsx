
'use client';

import { useEffect, useState, useMemo } from 'react';
import {
  RefreshCw,
  ClipboardList,
  Users,
  BookOpen,
} from 'lucide-react';
import { getAssessmentSubject, normalizeAssessmentType, type AssessmentSubjectRelations } from '@/lib/assessment-subject';

type AssessmentItem = AssessmentSubjectRelations & {
  id: number;
  studentId: number;
  tpId: number | null;
  score: number;
  student?: {
    id: number;
    fullname: string;
    class_name?: string;
  };
};

type ClassRoom = {
  grade: number;
  id: number;
  name: string;
  level: string;
};

type Subject = {
  id: number;
  name: string;
  level: string;
};

const ASSESSMENT_LABELS = new Map([
  ['ORAL', 'TP Lisan'],
  ['WRITTEN', 'TP Tertulis'],
  ['STS_ORAL', 'STS Lisan'],
  ['STS_WRITTEN', 'STS Tertulis'],
  ['SAS_ORAL', 'SAS Lisan'],
  ['SAS_WRITTEN', 'SAS Tertulis'],
  ['STS', 'STS Umum'],
  ['SAS', 'SAS Umum'],
  ['FORMATIVE', 'Formatif'],
  ['SUMMATIVE', 'Sumatif'],
]);

async function readList(path: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(path, { cache: 'no-store' });
      if (response.ok || response.status < 500 || attempt === 1) return response;
    } catch (error) {
      if (attempt === 1) throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 900));
  }
}

export default function NilaiPage() {
  const [assessments, setAssessments] = useState<AssessmentItem[]>([]);
  const [classes, setClasses] = useState<ClassRoom[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [selectedClass, setSelectedClass] = useState('');
  const [selectedSubject, setSelectedSubject] = useState('');
  const [canLinkAssessment, setCanLinkAssessment] = useState(false);
  const [linkingId, setLinkingId] = useState<number | null>(null);
  const [destinationSubject, setDestinationSubject] = useState('');
  const [savingLink, setSavingLink] = useState(false);
  const [linkError, setLinkError] = useState('');

  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState('');

  // =========================================================
  // AMBIL DATA
  // =========================================================

  useEffect(() => {
    let active = true;
    async function fetchData() {
      try {
        const [classRes, subjectRes, assessRes] = await Promise.all([
          readList('/api/classes'),
          readList('/api/subjects'),
          readList('/api/assessment'),
        ]);

        const [classData, subjectData, assessData] = await Promise.all([
          classRes.json(),
          subjectRes.json(),
          assessRes.json(),
        ]);

        if (!classRes.ok || !subjectRes.ok || !assessRes.ok) {
          throw new Error('Gagal mengambil data dari server.');
        }

        if (!active) return;
        setCanLinkAssessment(assessRes.headers.get('X-Can-Link-Assessment') === 'true');
        setClasses(
          Array.isArray(classData)
            ? classData
            : classData?.data || []
        );

        setSubjects(
          Array.isArray(subjectData)
            ? subjectData
            : subjectData?.data || subjectData?.subjects || []
        );

        setAssessments(
          Array.isArray(assessData)
            ? assessData
            : assessData?.data || []
        );
      } catch (err) {
        if (!active) return;
        console.error('Gagal memuat rekap nilai:', err);
        setMessage('Gagal memuat rekapitulasi nilai asesmen. Silakan coba kembali.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void fetchData();
    return () => { active = false; };
  }, [attempt]);

  const linkAssessment = async () => {
    if (linkingId === null || !destinationSubject) return;

    setSavingLink(true);
    setLinkError('');
    try {
      const response = await fetch('/api/assessment', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: linkingId, subjectId: Number(destinationSubject) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Gagal menautkan mapel.');

      setAssessments(items => items.map(item => item.id === linkingId ? data.assessment : item));
      setLinkingId(null);
      setDestinationSubject('');
    } catch (error) {
      setLinkError(error instanceof Error ? error.message : 'Gagal menautkan mapel.');
    } finally {
      setSavingLink(false);
    }
  };

  // =========================================================
  // FILTER DATA
  // =========================================================

  const classLevels = useMemo(
    () => new Map(classes.map(({ name, level }) => [name, level.trim().toUpperCase()])),
    [classes]
  );

  const filteredAssessments = useMemo(() => {
    const query = search.trim().toLowerCase();
    return assessments.filter((item) => {
      if (query && !item.student?.fullname?.toLowerCase().includes(query)) return false;
      const matchClass =
        !selectedClass ||
        item.student?.class_name === selectedClass;

      if (!matchClass) return false;
      if (!selectedSubject) return true;
      const subject = getAssessmentSubject(item);
      const classLevel = classLevels.get(item.student?.class_name ?? '');

      if (selectedSubject === 'other-grade') {
        const grade = classes.find(c => c.name === item.student?.class_name)?.grade;
        return grade && item.tp?.cp.grade && grade !== item.tp.cp.grade;
      }
      if (selectedSubject === 'unlinked') return !subject;
      if (selectedSubject === 'wrong-level') {
        return subject && classLevel && subject.level.trim().toUpperCase() !== classLevel;
      }
      return String(subject?.id) === selectedSubject;

    });
  }, [assessments, classes, classLevels, selectedClass, selectedSubject, search]);

  const pageSize = 50;
  const pages = Math.max(1, Math.ceil(filteredAssessments.length / pageSize));
  const currentPage = Math.min(page, pages);
  const offset = (currentPage - 1) * pageSize;
  const visibleRows = filteredAssessments.slice(offset, offset + pageSize);

  // =========================================================
  // STATISTIK
  // =========================================================

  const totalStudents = useMemo(() => {
    return new Set(
      filteredAssessments.map((item) => item.studentId)
    ).size;
  }, [filteredAssessments]);

  const averageScore = useMemo(() => {
    if (filteredAssessments.length === 0) return 0;

    const total = filteredAssessments.reduce(
      (sum, item) => sum + Number(item.score || 0),
      0
    );

    return total / filteredAssessments.length;
  }, [filteredAssessments]);

  // =========================================================
  // PREDIKAT
  // =========================================================

  const getPredicate = (score: number) => {
    if (score >= 90) return 'Sangat Baik (Mumtaz)';
    if (score >= 80) return 'Baik (Jeid Jiddan)';
    if (score >= 70) return 'Cukup Baik (Jeid)';
    if (score >= 60) return 'Cukup (Maqbul)';
    return 'Perlu Bimbingan';
  };

  const getPredicateColor = (score: number) => {
    if (score >= 90) return 'bg-green-100 text-green-800';
    if (score >= 80) return 'bg-blue-100 text-blue-800';
    if (score >= 70) return 'bg-yellow-100 text-yellow-800';
    if (score >= 60) return 'bg-orange-100 text-orange-800';
    return 'bg-red-100 text-red-800';
  };

  // =========================================================
  // TAMPILAN
  // =========================================================

  return (
    <main className="min-h-screen bg-[#f0f0f1] p-4 sm:p-5">

      {/* HEADER */}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[23px] font-normal leading-tight text-[#1d2327]">
            Rekapitulasi Nilai Asesmen
          </h1>
          <p className="mt-1 text-[13px] text-[#646970]">
            Rekap nilai santri berdasarkan hasil input asesmen guru.
          </p>
        </div>

        <button
          type="button"
          onClick={() => { setMessage(''); setLoading(true); setAttempt(n => n + 1); }}
          disabled={loading}
          className="inline-flex h-9 items-center justify-center gap-2 self-start rounded-sm border border-[#2271b1] bg-[#2271b1] px-3 text-[13px] font-medium text-white hover:bg-[#135e96] disabled:cursor-not-allowed disabled:opacity-60 sm:self-auto"
        >
          <RefreshCw
            size={14}
            className={loading ? 'animate-spin' : ''}
          />
          {loading ? 'Memuat...' : 'Perbarui Data'}
        </button>
      </div>

      {/* NOTIFIKASI */}
      {message && (
        <div className="mb-4 border-l-4 border-red-500 bg-white px-4 py-3 text-[13px] text-[#1d2327] shadow-sm">
          {message}
        </div>
      )}

      {/* RINGKASAN */}
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">

        <div className="flex items-center gap-3 border border-[#dcdcde] bg-white px-4 py-3">
          <div className="flex h-10 w-10 items-center justify-center bg-blue-50 text-[#2271b1]">
            <ClipboardList size={20} />
          </div>
          <div>
            <p className="text-[12px] text-[#646970]">
              Total Catatan Asesmen
            </p>
            <p className="text-[21px] font-semibold leading-tight text-[#1d2327]">
              {filteredAssessments.length}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 border border-[#dcdcde] bg-white px-4 py-3">
          <div className="flex h-10 w-10 items-center justify-center bg-green-50 text-green-700">
            <Users size={20} />
          </div>
          <div>
            <p className="text-[12px] text-[#646970]">
              Jumlah Santri
            </p>
            <p className="text-[21px] font-semibold leading-tight text-[#1d2327]">
              {totalStudents}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 border border-[#dcdcde] bg-white px-4 py-3">
          <div className="flex h-10 w-10 items-center justify-center bg-purple-50 text-purple-700">
            <BookOpen size={20} />
          </div>
          <div>
            <p className="text-[12px] text-[#646970]">
              Rata-rata Nilai
            </p>
            <p className="text-[21px] font-semibold leading-tight text-[#1d2327]">
              {averageScore.toFixed(1)}
            </p>
          </div>
        </div>

      </div>

      {/* FILTER */}
      <div className="mb-4 border border-[#dcdcde] bg-white shadow-sm">

        <div className="border-b border-[#dcdcde] px-4 py-3">
          <h2 className="text-[14px] font-semibold text-[#1d2327]">
            Filter Data
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2">

          <div>
            <label
              htmlFor="filter-class"
              className="mb-1.5 block text-[13px] font-medium text-[#1d2327]"
            >
              Kelas
            </label>

            <select
              id="filter-class"
              value={selectedClass}
              onChange={(e) => { setPage(1); setSelectedClass(e.target.value); }}
              className="h-9 w-full rounded-sm border border-[#8c8f94] bg-white px-2.5 text-[13px] text-[#1d2327] outline-none focus:border-[#2271b1] focus:ring-1 focus:ring-[#2271b1]"
            >
              <option value="">Semua Kelas</option>
              {classes.map((cls) => (
                <option key={cls.id} value={cls.name}>
                  Kelas {cls.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="filter-subject"
              className="mb-1.5 block text-[13px] font-medium text-[#1d2327]"
            >
              Mata Pelajaran
            </label>

            <select
              id="filter-subject"
              value={selectedSubject}
              onChange={(e) => { setPage(1); setSelectedSubject(e.target.value); }}
              className="h-9 w-full rounded-sm border border-[#8c8f94] bg-white px-2.5 text-[13px] text-[#1d2327] outline-none focus:border-[#2271b1] focus:ring-1 focus:ring-[#2271b1]"
            >
              <option value="">Semua Mata Pelajaran</option>
              <option value="unlinked">Mapel belum tertaut</option>
              <option value="other-grade">TP berbeda tingkat kelas</option>
              <option value="wrong-level">Jenjang mapel berbeda dari kelas</option>
              {subjects.map((subj) => (
                <option key={subj.id} value={String(subj.id)}>
                  {subj.name} ({subj.level})
                </option>
              ))}
            </select>
          </div>

        </div>
      </div>

      <label className="mb-3 block text-sm font-medium">
        Cari nama santri
        <input type="search" value={search} onChange={e => { setPage(1); setSearch(e.target.value); }}
          className="mt-1 block w-full rounded border border-slate-400 bg-white px-3 py-2 sm:max-w-md" />
      </label>
      {/* TABEL */}
      <div className="border border-[#dcdcde] bg-white shadow-sm">

        <div className="flex flex-col gap-1 border-b border-[#dcdcde] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-[14px] font-semibold text-[#1d2327]">
            Daftar Nilai Berdasarkan Asesmen
          </h2>

          <span className="text-[12px] text-[#646970]">
            Menampilkan {visibleRows.length ? offset + 1 : 0}–{offset + visibleRows.length} dari {filteredAssessments.length} catatan
          </span>
        </div>

        {loading ? (
          <div className="px-4 py-12 text-center text-[13px] text-[#646970]">
            Memuat rekapitulasi nilai...
          </div>
        ) : filteredAssessments.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <ClipboardList
              size={32}
              className="mx-auto mb-2 text-[#a7aaad]"
            />
            <p className="text-[13px] font-medium text-[#1d2327]">
              Belum ada data asesmen
            </p>
            <p className="mt-1 text-[12px] text-[#646970]">
              Belum ada nilai yang sesuai dengan filter yang dipilih.
              Silakan periksa kembali filter atau input melalui menu Input Asesmen.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px]">

              <thead>
                <tr className="border-b border-[#c3c4c7] bg-[#f6f7f7] text-[12px] font-semibold text-[#2c3338]">
                  <th className="whitespace-nowrap px-3 py-3 text-center">No.</th>
                  <th className="whitespace-nowrap px-3 py-3">Nama Santri</th>
                  <th className="whitespace-nowrap px-3 py-3">Kelas</th>
                  <th className="whitespace-nowrap px-3 py-3">Mata Pelajaran</th>
                  <th className="whitespace-nowrap px-3 py-3">ID TP</th>
                  <th className="whitespace-nowrap px-3 py-3">Jenis Asesmen</th>
                  <th className="whitespace-nowrap px-3 py-3 text-center">Nilai</th>
                  <th className="whitespace-nowrap px-3 py-3">Predikat / Keterangan</th>
                </tr>
              </thead>

              <tbody>
                {visibleRows.map((item, index) => {
                  const score = Number(item.score) || 0;
                  const subject = getAssessmentSubject(item);
                  const level = classLevels.get(item.student?.class_name ?? '');
                  const wrongLevel = subject && level && subject.level.trim().toUpperCase() !== level;
                  const type = normalizeAssessmentType(item.type);
                  const canRepair = canLinkAssessment && !subject && item.tpId === null &&
                    level && /^(STS|SAS)(_(ORAL|WRITTEN))?$/.test(type);

                  return (
                    <tr
                      key={item.id}
                      className="border-b border-[#f0f0f1] hover:bg-[#f6f7f7]"
                    >
                      <td className="whitespace-nowrap px-3 py-3 text-center text-[#646970]">
                        {offset + index + 1}
                      </td>

                      <td className="min-w-[180px] px-3 py-3 font-medium text-[#2271b1]">
                        {item.student?.fullname || `Santri ID: ${item.studentId}`}
                      </td>

                      <td className="whitespace-nowrap px-3 py-3 text-[#50575e]">
                        {item.student?.class_name || '-'}
                      </td>

                      <td className="whitespace-nowrap px-3 py-3 text-[#50575e]">
                        {subject ? `${subject.name} (${subject.level})` : 'Mapel belum tertaut'}
                        {wrongLevel && <div className="text-xs text-amber-800">Jenjang berbeda dari kelas</div>}
                        {canRepair && (linkingId === item.id ? (
                          <form
                            className="mt-2 flex flex-wrap items-center gap-2"
                            onSubmit={event => {
                              event.preventDefault();
                              void linkAssessment();
                            }}
                          >
                            <label htmlFor={`subject-for-${item.id}`} className="sr-only">
                              Pilih mapel untuk nilai {item.student?.fullname}
                            </label>
                            <select
                              id={`subject-for-${item.id}`}
                              value={destinationSubject}
                              onChange={event => setDestinationSubject(event.target.value)}
                              disabled={savingLink}
                              required
                              className="max-w-[220px] rounded border border-[#8c8f94] px-2 py-1"
                            >
                              <option value="">Pilih mata pelajaran</option>
                              {subjects.filter(item => item.level.trim().toUpperCase() === level).map(subject => (
                                <option key={subject.id} value={subject.id}>{subject.name}</option>
                              ))}
                            </select>
                            <button type="submit" disabled={savingLink || !destinationSubject} className="rounded bg-[#2271b1] px-2 py-1 text-white disabled:opacity-50">
                              {savingLink ? 'Menyimpan…' : 'Simpan tautan'}
                            </button>
                            <button type="button" disabled={savingLink} onClick={() => setLinkingId(null)} className="text-[#50575e]">
                              Batal
                            </button>
                            {linkError && <p className="basis-full text-xs text-red-700" role="alert">{linkError}</p>}
                          </form>
                        ) : (
                          <button
                            type="button"
                            disabled={savingLink}
                            onClick={() => {
                              setLinkingId(item.id);
                              setDestinationSubject('');
                              setLinkError('');
                            }}
                            className="mt-1 block font-medium text-[#2271b1] hover:underline"
                          >
                            Tautkan mapel
                          </button>
                        ))}
                      </td>

                      <td className="whitespace-nowrap px-3 py-3 text-[#50575e]">
                        {item.tpId === null ? '-' : `#${item.tpId}`}
                        {item.tp?.cp.grade && <div className="text-xs">Kelas {item.tp.cp.grade} · Semester {item.tp.cp.semester}</div>}
                      </td>

                      <td className="whitespace-nowrap px-3 py-3">
                        <span
                          className={`inline-block rounded-sm px-2 py-1 text-[11px] font-medium ${
                            type === 'ORAL' || type === 'WRITTEN' || type === 'FORMATIVE'
                              ? 'bg-[#e5f5fa] text-[#0073aa]'
                              : 'bg-[#fcf0d5] text-[#8a6116]'
                          }`}
                        >
                          {ASSESSMENT_LABELS.get(type) ?? (type || 'Jenis belum diketahui')}
                        </span>
                      </td>

                      <td className="whitespace-nowrap px-3 py-3 text-center font-semibold text-[#1d2327]">
                        {score}
                      </td>

                      <td className="min-w-[170px] px-3 py-3">
                        <span
                          className={`inline-block rounded-sm px-2 py-1 text-[11px] font-medium ${getPredicateColor(score)}`}
                        >
                          {getPredicate(score)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>

            </table>
          </div>
        )}

        {pages > 1 && !loading && (
          <div className="flex flex-wrap items-center justify-center gap-3 border-t p-3 text-sm">
            <button type="button" disabled={currentPage === 1 || savingLink}
              onClick={() => setPage(currentPage - 1)} className="rounded border px-3 py-2 disabled:opacity-40">Sebelumnya</button>
            <span>Halaman {currentPage} dari {pages}</span>
            <button type="button" disabled={currentPage === pages || savingLink}
              onClick={() => setPage(currentPage + 1)} className="rounded border px-3 py-2 disabled:opacity-40">Berikutnya</button>
          </div>
        )}
        {/* FOOTER TABEL */}
        {!loading && filteredAssessments.length > 0 && (
          <div className="border-t border-[#dcdcde] bg-[#f6f7f7] px-4 py-2.5 text-[12px] text-[#646970]">
            Total: <strong className="text-[#1d2327]">{filteredAssessments.length}</strong> catatan asesmen
          </div>
        )}

      </div>
    </main>
  );
}
