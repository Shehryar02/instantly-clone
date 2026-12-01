const SKIP_LABELS = {
  unverified_or_invalid: 'unverified or invalid',
  suppressed: 'suppressed',
  active_in_other_campaign: 'already active in another campaign',
  already_in_campaign: 'already in this campaign',
};

export function formatEnrollmentResult(result) {
  const added = Number(result?.added || 0);
  const skipped = result?.skipped || {};
  const total = Number(
    result?.skipped_total ??
      Object.values(skipped).reduce((sum, count) => sum + Number(count || 0), 0)
  );
  const samples = Array.isArray(result?.skipped_leads) ? result.skipped_leads : [];
  const reasons = Object.entries(skipped)
    .filter(([, count]) => Number(count) > 0)
    .map(([reason, count]) => `${count} ${SKIP_LABELS[reason] || reason}`);
  const names = samples
    .slice(0, 8)
    .map((lead) => `${lead.name || lead.email || 'lead'} (${SKIP_LABELS[lead.reason] || lead.reason})`);
  return { added, total, reasons, names };
}
