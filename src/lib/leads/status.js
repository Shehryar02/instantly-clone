const STATUS_RANK = [
  'replied',
  'unsubscribed',
  'bounced',
  'paused',
  'in_progress',
  'pending',
  'completed',
  'stopped',
  'skipped',
];

export function deriveOutreachStatus(enrollments = []) {
  if (!enrollments.length) return 'new';
  for (const status of STATUS_RANK) {
    if (enrollments.some((row) => row.status === status)) return status;
  }
  return enrollments[0].status || 'new';
}
