-- Job applications submitted from the website careers form. The resume is
-- emailed to HR as an attachment and is not stored; only its name and size are.
CREATE TABLE "job_applications" (
    "id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "experience" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "notice" TEXT NOT NULL,
    "link" TEXT,
    "source" TEXT,
    "resumeFileName" TEXT NOT NULL,
    "resumeSize" INTEGER NOT NULL,
    "emailSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "job_applications_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "job_applications_createdAt_idx" ON "job_applications"("createdAt");
