export const ALERT_TYPES = [
  { type: 'worker_stale', label: 'Worker heartbeat stale or stopped', defaultSeverity: 'critical' },
  { type: 'db_connection_failed', label: 'Database connection failure', defaultSeverity: 'critical' },
  { type: 'inbox_auth_failed', label: 'Mailbox auth failure or token expired', defaultSeverity: 'critical' },
  { type: 'inbox_auto_paused', label: 'Mailbox auto-paused after errors', defaultSeverity: 'warning' },
  { type: 'inbox_daily_cap_reached', label: 'Mailbox daily cap reached', defaultSeverity: 'info' },
  { type: 'send_failures_spiking', label: 'Send failures spiking', defaultSeverity: 'warning' },
  { type: 'uncertain_deliveries', label: 'Uncertain deliveries awaiting review', defaultSeverity: 'critical' },
  { type: 'campaign_auto_paused', label: 'Campaign auto-paused (bounce threshold)', defaultSeverity: 'critical' },
  { type: 'campaign_stuck', label: 'Campaign stuck with overdue leads', defaultSeverity: 'warning' },
  { type: 'bounce_rate_high', label: 'High campaign bounce rate', defaultSeverity: 'warning' },
  { type: 'scheduler_failing', label: 'Scheduler tick failing or slow', defaultSeverity: 'warning' },
  { type: 'inbox_poll_failing', label: 'Reply & bounce polling failing', defaultSeverity: 'warning' },
  { type: 'campaign_finished', label: 'Campaign finished', defaultSeverity: 'info' },
  { type: 'new_reply_received', label: 'New reply received', defaultSeverity: 'info' },
  { type: 'disk_space_low', label: 'Disk space low', defaultSeverity: 'critical' },
  { type: 'test_alert', label: 'Test alert', defaultSeverity: 'info' },
];

export const SEVERITY_RANK = { info: 1, warning: 2, critical: 3 };
