import { NextResponse } from 'next/server.js';
import { z } from 'zod';
import { getSharedRepository } from '../../../lib/db/repository.js';
import { apiFailure, readJson } from '../../../lib/api/http.js';
import { isWorkspaceBusyError } from '../../../lib/engine-errors.js';
import {
  buildDatabaseDownAlert,
  createTestAlert,
  evaluateSystemAlerts,
} from '../../../lib/monitoring/health-monitor.js';

const patchSchema = z.object({
  action: z.enum(['mark_read', 'mark_all_read', 'resolve']).optional(),
  id: z.string().optional(),
  read: z.boolean().optional(),
  status: z.enum(['open', 'resolved']).optional(),
});

function buildAlertsPayload(allAlerts, { severity = '', status = '', busy = false } = {}) {
  const filtered = allAlerts.filter((a) => {
    if (severity && severity !== 'all' && a.severity !== severity) return false;
    if (status && status !== 'all' && a.status !== status) return false;
    return true;
  });

  const openAlerts = allAlerts.filter((a) => a.status === 'open');
  const unreadCount = openAlerts.filter((a) => !a.read).length;
  const criticalOpen = openAlerts.filter((a) => a.severity === 'critical');

  return NextResponse.json({
    alerts: filtered,
    unreadCount,
    criticalOpen,
    totalOpen: openAlerts.length,
    ...(busy ? { busy: true } : {}),
  });
}

export async function handleGetAlerts(
  req,
  { repo = getSharedRepository(), evaluator = evaluateSystemAlerts } = {}
) {
  const url = new URL(req.url);
  const severity = url.searchParams.get('severity') || '';
  const status = url.searchParams.get('status') || '';

  try {
    const allAlerts = await evaluator(repo, {
      readOnlyOnBusy: true,
      bumpOccurrences: false,
    });
    return buildAlertsPayload(allAlerts, { severity, status });
  } catch (error) {
    // A busy workspace lock must never masquerade as a PostgreSQL outage.
    if (isWorkspaceBusyError(error)) {
      try {
        const stored = await repo.getAll('system_alerts');
        const sorted = stored.sort((a, b) =>
          String(b.last_seen || '').localeCompare(String(a.last_seen || ''))
        );
        return buildAlertsPayload(sorted, { severity, status, busy: true });
      } catch {
        // Fall through to DB-down alert if PostgreSQL itself is genuinely unreachable
      }
    }

    // Graceful degradation: surface genuine DB connection failure as an in-app critical alert
    const dbAlert = buildDatabaseDownAlert();
    return NextResponse.json({
      alerts: [dbAlert],
      unreadCount: 1,
      criticalOpen: [dbAlert],
      totalOpen: 1,
      degraded: true,
    });
  }
}

export async function GET(req) {
  return handleGetAlerts(req);
}

export async function POST(req) {
  try {
    const body = await readJson(req);
    if (body.action !== 'create_test_alert') {
      return NextResponse.json(
        { ok: false, error: { code: 'bad_request', message: 'Unsupported action' } },
        { status: 400 }
      );
    }
    const repo = getSharedRepository();
    const alert = await createTestAlert(repo);
    return NextResponse.json({ ok: true, alert }, { status: 201 });
  } catch (error) {
    return apiFailure(error, 'Could not create test alert');
  }
}

export async function PATCH(req) {
  try {
    const body = patchSchema.parse(await readJson(req));
    const repo = getSharedRepository();
    const existing = await repo.getAll('system_alerts');

    if (body.action === 'mark_all_read') {
      const unread = existing.filter((a) => !a.read).map((a) => ({ ...a, read: true }));
      if (unread.length > 0) await repo.upsertRows('system_alerts', unread, 'id');
      return NextResponse.json({ ok: true, updated: unread.length });
    }

    const target = existing.find((a) => a.id === body.id);
    if (!target) {
      return NextResponse.json(
        { ok: false, error: { code: 'not_found', message: 'Alert not found' } },
        { status: 404 }
      );
    }

    const updated = {
      ...target,
      read: body.action === 'mark_read' ? true : (body.read ?? target.read),
      status: body.action === 'resolve' ? 'resolved' : (body.status ?? target.status),
      last_seen: new Date().toISOString(),
    };
    await repo.upsertRows('system_alerts', [updated], 'id');
    return NextResponse.json({ ok: true, alert: updated });
  } catch (error) {
    return apiFailure(error, 'Could not update alert');
  }
}
