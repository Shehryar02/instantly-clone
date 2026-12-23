-- CreateTable
CREATE TABLE "leads" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "business" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL,
    "verification" TEXT NOT NULL DEFAULT 'Unverified',
    "source" TEXT NOT NULL DEFAULT 'Manual',
    "synced_at" TEXT NOT NULL DEFAULT '',
    "first_name" TEXT NOT NULL DEFAULT '',
    "last_name" TEXT NOT NULL DEFAULT '',
    "list_name" TEXT NOT NULL DEFAULT '',
    "timezone" TEXT NOT NULL DEFAULT '',
    "custom_fields_json" JSONB NOT NULL DEFAULT '{}',
    "created_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaigns" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "scheduled_at" TEXT NOT NULL DEFAULT '',
    "lead_filter_json" JSONB NOT NULL DEFAULT '{}',
    "inbox_ids_json" JSONB NOT NULL DEFAULT '[]',
    "per_inbox_daily_cap" INTEGER NOT NULL DEFAULT 30,
    "rotation_rule" TEXT NOT NULL DEFAULT 'round_robin',
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "timezone_mode" TEXT NOT NULL DEFAULT 'fixed',
    "sending_days_json" JSONB NOT NULL DEFAULT '["Mon","Tue","Wed","Thu","Fri"]',
    "window_start" TEXT NOT NULL DEFAULT '09:00',
    "window_end" TEXT NOT NULL DEFAULT '17:00',
    "daily_limit" INTEGER NOT NULL DEFAULT 50,
    "min_delay_sec" INTEGER NOT NULL DEFAULT 120,
    "max_delay_sec" INTEGER NOT NULL DEFAULT 540,
    "stop_on_reply" BOOLEAN NOT NULL DEFAULT true,
    "stop_on_bounce" BOOLEAN NOT NULL DEFAULT true,
    "stop_on_unsubscribe" BOOLEAN NOT NULL DEFAULT true,
    "bounce_threshold_pct" DOUBLE PRECISION NOT NULL DEFAULT 4,
    "physical_address" TEXT NOT NULL DEFAULT '',
    "unsubscribe_text" TEXT NOT NULL DEFAULT 'Unsubscribe',
    "include_unsubscribe_footer" BOOLEAN NOT NULL DEFAULT true,
    "rr_cursor" INTEGER NOT NULL DEFAULT 0,
    "pause_reason" TEXT NOT NULL DEFAULT '',
    "created_at" TEXT NOT NULL DEFAULT '',
    "updated_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaign_steps" (
    "id" TEXT NOT NULL,
    "campaign_id" TEXT NOT NULL,
    "step_number" INTEGER NOT NULL DEFAULT 1,
    "delay_days_min" INTEGER NOT NULL DEFAULT 0,
    "delay_days_max" INTEGER NOT NULL DEFAULT 0,
    "delay_hours_min" INTEGER NOT NULL DEFAULT 0,
    "delay_hours_max" INTEGER NOT NULL DEFAULT 0,
    "subject" TEXT NOT NULL DEFAULT '',
    "body" TEXT NOT NULL DEFAULT '',
    "variants_json" JSONB NOT NULL DEFAULT '[]',
    "created_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "campaign_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaign_leads" (
    "id" TEXT NOT NULL,
    "campaign_id" TEXT NOT NULL,
    "lead_id" TEXT NOT NULL,
    "assigned_inbox_id" TEXT NOT NULL DEFAULT '',
    "current_step" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "skip_reason" TEXT NOT NULL DEFAULT '',
    "next_send_at" TEXT NOT NULL DEFAULT '',
    "last_sent_at" TEXT NOT NULL DEFAULT '',
    "thread_id" TEXT NOT NULL DEFAULT '',
    "message_id" TEXT NOT NULL DEFAULT '',
    "step1_subject" TEXT NOT NULL DEFAULT '',
    "variant_id" TEXT NOT NULL DEFAULT '',
    "error_count" INTEGER NOT NULL DEFAULT 0,
    "soft_bounce_count" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT NOT NULL DEFAULT '',
    "updated_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "campaign_leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inboxes" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "display_name" TEXT NOT NULL DEFAULT '',
    "provider" TEXT NOT NULL DEFAULT 'smtp_imap',
    "credentials_json" JSONB NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'active',
    "daily_cap" INTEGER NOT NULL DEFAULT 30,
    "hourly_cap" INTEGER NOT NULL DEFAULT 10,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "warmup_enabled" BOOLEAN NOT NULL DEFAULT false,
    "warmup_start_date" TEXT NOT NULL DEFAULT '',
    "warmup_start_cap" INTEGER NOT NULL DEFAULT 5,
    "warmup_increment_per_day" INTEGER NOT NULL DEFAULT 3,
    "sent_today" INTEGER NOT NULL DEFAULT 0,
    "sent_today_date" TEXT NOT NULL DEFAULT '',
    "sent_this_hour" INTEGER NOT NULL DEFAULT 0,
    "sent_hour_key" TEXT NOT NULL DEFAULT '',
    "consecutive_errors" INTEGER NOT NULL DEFAULT 0,
    "last_polled_at" TEXT NOT NULL DEFAULT '',
    "pause_reason" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "inboxes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "suppression_list" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "source_campaign_id" TEXT NOT NULL DEFAULT '',
    "details" TEXT NOT NULL DEFAULT '',
    "created_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "suppression_list_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "worker_state" (
    "id" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL DEFAULT '',
    "payload_json" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "worker_state_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "send_log" (
    "id" TEXT NOT NULL,
    "campaign_id" TEXT NOT NULL,
    "campaign_lead_id" TEXT NOT NULL DEFAULT '',
    "lead_id" TEXT NOT NULL DEFAULT '',
    "inbox_id" TEXT NOT NULL DEFAULT '',
    "step_number" INTEGER NOT NULL DEFAULT 1,
    "variant_id" TEXT NOT NULL DEFAULT '',
    "event_type" TEXT NOT NULL,
    "message_id" TEXT NOT NULL DEFAULT '',
    "thread_id" TEXT NOT NULL DEFAULT '',
    "error_message" TEXT NOT NULL DEFAULT '',
    "created_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "send_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_journals" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "campaign_lead_id" TEXT,
    "step_number" INTEGER,
    "inbox_id" TEXT NOT NULL DEFAULT '',
    "kind" TEXT NOT NULL DEFAULT 'campaign',
    "state" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "retryable" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT NOT NULL DEFAULT '',
    "evidence" TEXT NOT NULL DEFAULT '',
    "reconciled_by" TEXT NOT NULL DEFAULT '',
    "message_id" TEXT NOT NULL,
    "log_write_started" BOOLEAN NOT NULL DEFAULT false,
    "enrollment_write_started" BOOLEAN NOT NULL DEFAULT false,
    "inbox_write_started" BOOLEAN NOT NULL DEFAULT false,
    "prior_attempts_json" JSONB NOT NULL DEFAULT '[]',
    "snapshot_json" JSONB,
    "created_at" TEXT NOT NULL DEFAULT '',
    "updated_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "delivery_journals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "append_journals" (
    "id" TEXT NOT NULL,
    "table_name" TEXT NOT NULL,
    "record_id" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'write_started',
    "evidence" TEXT NOT NULL DEFAULT '',
    "created_at" TEXT NOT NULL DEFAULT '',
    "reconciled_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "append_journals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "leads_email_key" ON "leads"("email");

-- CreateIndex
CREATE INDEX "leads_list_name_idx" ON "leads"("list_name");

-- CreateIndex
CREATE INDEX "leads_verification_idx" ON "leads"("verification");

-- CreateIndex
CREATE INDEX "campaigns_status_idx" ON "campaigns"("status");

-- CreateIndex
CREATE INDEX "campaign_steps_campaign_id_step_number_idx" ON "campaign_steps"("campaign_id", "step_number");

-- CreateIndex
CREATE INDEX "campaign_leads_status_next_send_at_idx" ON "campaign_leads"("status", "next_send_at");

-- CreateIndex
CREATE INDEX "campaign_leads_lead_id_idx" ON "campaign_leads"("lead_id");

-- CreateIndex
CREATE INDEX "campaign_leads_assigned_inbox_id_idx" ON "campaign_leads"("assigned_inbox_id");

-- CreateIndex
CREATE INDEX "campaign_leads_message_id_idx" ON "campaign_leads"("message_id");

-- CreateIndex
CREATE INDEX "campaign_leads_thread_id_idx" ON "campaign_leads"("thread_id");

-- CreateIndex
CREATE UNIQUE INDEX "campaign_leads_campaign_id_lead_id_key" ON "campaign_leads"("campaign_id", "lead_id");

-- CreateIndex
CREATE UNIQUE INDEX "inboxes_email_key" ON "inboxes"("email");

-- CreateIndex
CREATE INDEX "inboxes_status_idx" ON "inboxes"("status");

-- CreateIndex
CREATE UNIQUE INDEX "suppression_list_email_key" ON "suppression_list"("email");

-- CreateIndex
CREATE INDEX "send_log_campaign_id_created_at_idx" ON "send_log"("campaign_id", "created_at");

-- CreateIndex
CREATE INDEX "send_log_inbox_id_event_type_created_at_idx" ON "send_log"("inbox_id", "event_type", "created_at");

-- CreateIndex
CREATE INDEX "send_log_message_id_idx" ON "send_log"("message_id");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_journals_key_key" ON "delivery_journals"("key");

-- CreateIndex
CREATE INDEX "delivery_journals_state_idx" ON "delivery_journals"("state");

-- CreateIndex
CREATE INDEX "delivery_journals_inbox_id_state_idx" ON "delivery_journals"("inbox_id", "state");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_journals_campaign_lead_id_step_number_key" ON "delivery_journals"("campaign_lead_id", "step_number");

-- CreateIndex
CREATE UNIQUE INDEX "append_journals_table_name_record_id_key" ON "append_journals"("table_name", "record_id");

-- AddForeignKey
ALTER TABLE "campaign_steps" ADD CONSTRAINT "campaign_steps_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_leads" ADD CONSTRAINT "campaign_leads_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_leads" ADD CONSTRAINT "campaign_leads_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "send_log" ADD CONSTRAINT "send_log_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;
