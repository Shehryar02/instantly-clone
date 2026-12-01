const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function classifyLeadRows(rows, { existingEmails = new Set() } = {}) {
  const accepted = [];
  const rejected = [];
  const seen = new Set();
  for (const row of rows) {
    const email = String(row.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email)) {
      rejected.push({ ...row, email, reason: 'Invalid email' });
      continue;
    }
    if (seen.has(email) || existingEmails.has(email)) {
      rejected.push({ ...row, email, reason: 'Duplicate email' });
      continue;
    }
    seen.add(email);
    accepted.push({ ...row, email });
  }
  return { accepted, rejected };
}

export function errorReportCsv(rejected) {
  const lines = ['email,reason,name'];
  for (const row of rejected) {
    const cells = [row.email, row.reason, row.name].map((value) => `"${String(value || '').replace(/"/g, '""')}"`);
    lines.push(cells.join(','));
  }
  return lines.join('\n');
}
