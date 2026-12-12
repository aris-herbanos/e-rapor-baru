BEGIN;

-- The 40 confirmed 7A exam records belong to Bahasa Arab SMP.
-- Keep the assessment IDs, exam types, students, and scores intact.
DO $$
DECLARE
    source_subject_id CONSTANT integer := 27;
    target_subject_id CONSTANT integer := 46;
    subject_name CONSTANT text := 'Bahasa Arab (اللغة العربية)';
    assessment_ids integer[];
    affected_students integer;
    moved_count integer;
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM "Assessment" AS a
        JOIN "Student" AS s ON s.id = a."studentId"
        WHERE s.class_name = '7A' AND a."subjectId" = source_subject_id
    ) THEN
        RETURN;
    END IF;

    -- Freeze assessment writes for the duration of the correction.
    LOCK TABLE "Assessment" IN SHARE ROW EXCLUSIVE MODE;

    IF NOT EXISTS (
        SELECT 1 FROM "Subject"
        WHERE id = source_subject_id AND name = subject_name AND level = 'SMA'
    ) OR NOT EXISTS (
        SELECT 1 FROM "Subject"
        WHERE id = target_subject_id AND name = subject_name AND level = 'SMP'
    ) OR NOT EXISTS (
        SELECT 1 FROM "ClassRoom" WHERE name = '7A' AND level = 'SMP' AND grade = 7
    ) THEN
        RAISE EXCEPTION 'The confirmed 7A class or Bahasa Arab subjects no longer match';
    END IF;

    SELECT array_agg(a.id), count(DISTINCT a."studentId")
    INTO assessment_ids, affected_students
    FROM "Assessment" AS a
    JOIN "Student" AS s ON s.id = a."studentId"
    WHERE s.class_name = '7A' AND a."subjectId" = source_subject_id;

    IF coalesce(cardinality(assessment_ids), 0) <> 40 OR affected_students <> 20 THEN
        RAISE EXCEPTION 'Expected 40 source records for 20 students in 7A';
    END IF;

    IF EXISTS (
        SELECT 1 FROM "Assessment" AS a
        WHERE a.id = ANY (assessment_ids)
          AND (a."tpId" IS NOT NULL OR a.type NOT IN
              ('STS', 'SAS', 'STS_ORAL', 'STS_WRITTEN', 'SAS_ORAL', 'SAS_WRITTEN'))
    ) OR EXISTS (
        SELECT 1
        FROM "Assessment" AS a
        JOIN "Assessment" AS other
          ON other."studentId" = a."studentId"
         AND other."tpId" IS NULL
         AND other.type = a.type
         AND (
            other."subjectId" = target_subject_id
            OR (other.id = ANY (assessment_ids) AND other.id <> a.id)
         )
        WHERE a.id = ANY (assessment_ids)
    ) THEN
        RAISE EXCEPTION 'Unexpected assessment type or duplicate exam in the confirmed records';
    END IF;

    UPDATE "Assessment"
    SET "subjectId" = target_subject_id
    WHERE id = ANY (assessment_ids);

    GET DIAGNOSTICS moved_count = ROW_COUNT;
    IF moved_count <> 40 THEN
        RAISE EXCEPTION 'Expected exactly 40 updated assessment records';
    END IF;
END
$$;

COMMIT;
