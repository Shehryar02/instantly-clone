-- CreateTable
CREATE TABLE IF NOT EXISTS "system_alerts" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'warning',
    "title" TEXT NOT NULL,
    "details" TEXT NOT NULL DEFAULT '',
    "campaign_id" TEXT NOT NULL DEFAULT '',
    "inbox_id" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'open',
    "read" BOOLEAN NOT NULL DEFAULT false,
    "first_seen" TEXT NOT NULL DEFAULT '',
    "last_seen" TEXT NOT NULL DEFAULT '',
    "occurrences" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "system_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "system_alerts_status_severity_idx" ON "system_alerts"("status", "severity");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "system_alerts_type_campaign_id_inbox_id_idx" ON "system_alerts"("type", "campaign_id", "inbox_id");
