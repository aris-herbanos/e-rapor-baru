-- Some databases already received this column via prisma db push.
ALTER TABLE "Assessment" ADD COLUMN IF NOT EXISTS "subjectId" INTEGER;

CREATE INDEX IF NOT EXISTS "Assessment_subjectId_idx" ON "Assessment"("subjectId");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = '"Assessment"'::regclass
          AND conname = 'Assessment_subjectId_fkey'
    ) THEN
        ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_subjectId_fkey"
            FOREIGN KEY ("subjectId") REFERENCES "Subject"("id")
            ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END
$$;
