-- CreateTable
CREATE TABLE "job_runs" (
    "id" UUID NOT NULL,
    "queue" VARCHAR(50) NOT NULL,
    "job_name" VARCHAR(80) NOT NULL,
    "external_id" VARCHAR(64) NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "attempt" INTEGER NOT NULL,
    "max_attempts" INTEGER NOT NULL,
    "next_retry_at" TIMESTAMPTZ(6),
    "last_error" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMPTZ(6),
    "finished_at" TIMESTAMPTZ(6),

    CONSTRAINT "job_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "job_runs_external_id_key" ON "job_runs"("external_id");
