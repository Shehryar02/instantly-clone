import { NextResponse } from 'next/server.js';
import { z } from 'zod';
import { apiError, apiFailure, readJson } from '../../../../lib/api/http.js';
import { getSharedRepository } from '../../../../lib/db/repository.js';
import { testInboxConnection } from '../../../../lib/email/transport.js';
import { checkDomainDeliverability } from '../../../../lib/email/dns-check.js';

const testSchema = z.object({
  id: z.string().min(1).optional(),
  email: z.string().trim().email().optional(),
  provider: z.enum(['smtp_imap', 'gmail_oauth']).optional(),
  credentials: z.object({}).passthrough().optional(),
  dkim_selector: z.string().optional(),
});

export async function handleTestInbox(
  req,
  {
    repo = getSharedRepository(),
    tester = testInboxConnection,
    dnsChecker = checkDomainDeliverability,
  } = {}
) {
  try {
    const body = testSchema.parse(await readJson(req));
    let inbox;
    if (body.id) {
      const inboxes = await repo.getAll('inboxes');
      inbox = inboxes.find((item) => item.id === body.id);
      if (!inbox) return apiError('not_found', 'Inbox not found', 404);
    } else {
      if (!body.email) return apiError('validation', 'Inbox id or email is required', 400);
      inbox = {
        email: body.email.trim().toLowerCase(),
        provider: body.provider || 'smtp_imap',
        credentials_json: body.credentials || {},
      };
    }

    const result = await tester(inbox);
    // ENG-21: Advisory DNS deliverability check (never blocks or fails a passing mailbox test)
    const dns = dnsChecker
      ? await dnsChecker(inbox.email, { dkimSelector: body.dkim_selector }).catch(() => null)
      : null;
    return NextResponse.json({ ok: true, ...result, ...(dns ? { dns } : {}) });
  } catch (error) {
    if (error?.name === 'ZodError') return apiFailure(error);
    const message = error instanceof Error ? error.message : 'Connection test failed';
    return apiError('connection_failed', message, 400);
  }
}

export async function POST(req) {
  return handleTestInbox(req);
}
