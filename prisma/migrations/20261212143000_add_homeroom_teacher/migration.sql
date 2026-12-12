ALTER TABLE "ClassRoom" ADD COLUMN "homeroomTeacherId" INTEGER;

CREATE INDEX "ClassRoom_homeroomTeacherId_idx" ON "ClassRoom"("homeroomTeacherId");

ALTER TABLE "ClassRoom" ADD CONSTRAINT "ClassRoom_homeroomTeacherId_fkey"
    FOREIGN KEY ("homeroomTeacherId") REFERENCES "Teacher"("id") ON DELETE SET NULL ON UPDATE CASCADE;
