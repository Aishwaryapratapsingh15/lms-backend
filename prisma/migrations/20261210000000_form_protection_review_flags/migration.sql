-- Spam screening results for website forms. Borderline submissions are stored
-- with needsReview = true and are not sent to the normal sales/HR inbox.
ALTER TABLE "website_enquiries"
  ADD COLUMN "needsReview" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "spamScore" INTEGER,
  ADD COLUMN "spamReasons" TEXT[] DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "job_applications"
  ADD COLUMN "needsReview" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "spamScore" INTEGER,
  ADD COLUMN "spamReasons" TEXT[] DEFAULT ARRAY[]::TEXT[];

CREATE INDEX "website_enquiries_needsReview_createdAt_idx" ON "website_enquiries"("needsReview", "createdAt");
CREATE INDEX "job_applications_needsReview_createdAt_idx" ON "job_applications"("needsReview", "createdAt");
