BEGIN;

ALTER TABLE "Assessment"
    DROP CONSTRAINT "Assessment_subjectId_fkey",
    DROP CONSTRAINT "Assessment_tpId_fkey",
    ADD CONSTRAINT "Assessment_subjectId_fkey"
        FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "Assessment_tpId_fkey"
        FOREIGN KEY ("tpId") REFERENCES "TP"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
