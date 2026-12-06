-- AlterTable
ALTER TABLE "job_applications" ADD COLUMN     "currentCtc" DECIMAL(7,2),
ADD COLUMN     "expectedCtc" DECIMAL(7,2);

-- CreateTable
CREATE TABLE "website_enquiries" (
    "id" TEXT NOT NULL,
    "formName" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "company" TEXT,
    "lookingFor" TEXT,
    "service" TEXT,
    "product" TEXT,
    "industry" TEXT,
    "projectType" TEXT,
    "location" TEXT,
    "timeline" TEXT,
    "budget" TEXT,
    "currency" TEXT,
    "message" TEXT,
    "leadId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "website_enquiries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "website_enquiries_createdAt_idx" ON "website_enquiries"("createdAt");
