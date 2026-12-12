BEGIN;

CREATE FUNCTION sync_student_current_class_records()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    UPDATE "HomeroomNote"
    SET "className" = NEW.class_name
    WHERE "studentId" = NEW.id AND "className" IS DISTINCT FROM NEW.class_name;

    UPDATE "Personality"
    SET "className" = NEW.class_name
    WHERE "studentId" = NEW.id AND "className" IS DISTINCT FROM NEW.class_name;

    RETURN NEW;
END
$$;

CREATE TRIGGER sync_student_current_class_records
AFTER UPDATE OF class_name ON "Student"
FOR EACH ROW
WHEN (OLD.class_name IS DISTINCT FROM NEW.class_name)
EXECUTE FUNCTION sync_student_current_class_records();

UPDATE "HomeroomNote" AS note
SET "className" = student.class_name
FROM "Student" AS student
WHERE note."studentId" = student.id AND note."className" IS DISTINCT FROM student.class_name;

UPDATE "Personality" AS personality
SET "className" = student.class_name
FROM "Student" AS student
WHERE personality."studentId" = student.id AND personality."className" IS DISTINCT FROM student.class_name;

COMMIT;
