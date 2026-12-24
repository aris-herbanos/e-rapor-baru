-- One-time repair of the verified December 2026 exam cohort.
-- The journal contains only internal link IDs, never student details or scores.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE "ExamLinkRepair20261224" (
    assessment_id integer PRIMARY KEY,
    old_subject_id integer NOT NULL,
    new_subject_id integer NOT NULL,
    CHECK (old_subject_id <> new_subject_id)
);
ALTER TABLE "ExamLinkRepair20261224" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "ExamLinkRepair20261224" FROM PUBLIC;

DO $repair$
DECLARE
    changed integer;
BEGIN
    LOCK TABLE "ClassRoom", "Student", "Subject" IN SHARE MODE;
    LOCK TABLE "Assessment" IN SHARE ROW EXCLUSIVE MODE;

    CREATE TEMP TABLE exam_before ON COMMIT DROP AS
        SELECT id, "studentId", "tpId", type, score, "subjectId" FROM "Assessment";

    CREATE TEMP TABLE exam_plan ON COMMIT DROP AS
    WITH expected(room, subject_name, n) AS (VALUES
        ('7B', 'Bahasa Arab (اللغة العربية)', 46),
        ('8B', 'Hadis (الحديث)', 27),
        ('9A', 'Hadis (الحديث)', 96),
        ('9B', 'Bahasa Arab (اللغة العربية)', 58),
        ('9A', 'Tsaqofah Islamiyah (الثقافة الإسلامية)', 24),
        ('9B', 'Tsaqofah Islamiyah (الثقافة الإسلامية)', 29),
        ('11A', 'Fiqih (الفقه)', 125),
        ('11B', 'Fiqih (الفقه)', 19),
        ('12A', 'Fiqih (الفقه)', 44),
        ('12B', 'Fiqih (الفقه)', 18),
        ('11A', 'Siroh Nabawiyah (السيرة النبوية)', 38),
        ('12A', 'Siroh Nabawiyah (السيرة النبوية)', 43)
    )
    SELECT a.id, a."studentId", a.type, src.id AS old_id, dst.id AS new_id,
           e.n, count(*) OVER (PARTITION BY e.room, e.subject_name) AS actual
    FROM exam_before a
    JOIN "Student" s ON s.id = a."studentId"
    JOIN "ClassRoom" c ON c.name = s.class_name
    JOIN "Subject" src ON src.id = a."subjectId"
    JOIN expected e ON e.room = c.name AND e.subject_name = src.name
    JOIN "Subject" dst ON dst.level = c.level AND dst.name =
        CASE WHEN src.name = 'Hadis (الحديث)' THEN 'Hadist (الحديث)' ELSE src.name END
    WHERE a."tpId" IS NULL AND a.type IN
        ('STS','SAS','STS_ORAL','STS_WRITTEN','SAS_ORAL','SAS_WRITTEN')
      AND c.grade = left(e.room, length(e.room)-1)::integer
      AND ((c.grade BETWEEN 7 AND 9 AND c.level = 'SMP' AND src.level = 'SMA')
        OR (c.grade BETWEEN 10 AND 12 AND c.level = 'SMA' AND src.level = 'SMP'));

    -- Do nothing on an empty, already repaired or different database.
    IF (SELECT count(*) FROM exam_plan) <> 567
       OR (SELECT count(DISTINCT "studentId") FROM exam_plan) <> 195
       OR EXISTS (SELECT FROM exam_plan WHERE actual <> n)
       OR EXISTS (
          SELECT FROM exam_plan p JOIN exam_before b
          ON b."studentId" = p."studentId" AND b.id <> p.id AND b."tpId" IS NULL
          AND b."subjectId" IN (p.old_id, p.new_id)
          AND (b.type = p.type OR b.type = split_part(p.type,'_',1)
               OR p.type = split_part(b.type,'_',1))
       ) THEN
        RAISE NOTICE 'No changes: cohort differs or exam link conflict detected';
        RETURN;
    END IF;

    INSERT INTO "ExamLinkRepair20261224" (assessment_id, old_subject_id, new_subject_id)
        SELECT id, old_id, new_id FROM exam_plan;
    UPDATE "Assessment" a SET "subjectId" = p.new_id
    FROM exam_plan p WHERE a.id = p.id AND a."subjectId" = p.old_id;
    GET DIAGNOSTICS changed = ROW_COUNT;

    IF changed <> 567 OR EXISTS (
        SELECT FROM exam_before b FULL JOIN "Assessment" a ON a.id = b.id
        LEFT JOIN exam_plan p ON p.id = b.id
        WHERE (a.id, a."studentId", a."tpId", a.type, a.score, a."subjectId")
          IS DISTINCT FROM
              (b.id, b."studentId", b."tpId", b.type, b.score, coalesce(p.new_id,b."subjectId"))
    ) THEN
        RAISE EXCEPTION 'Exam verification failed, rolling back all link changes';
    END IF;
END
$repair$;
COMMIT;
