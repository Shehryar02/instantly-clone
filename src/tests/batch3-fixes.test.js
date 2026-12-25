import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { InMemoryRepository } from '../lib/db/repository.js';
import { getStepCountsByCampaign } from '../lib/campaigns/analytics.js';
import { getEffectiveInboxCap } from '../lib/campaigns/scheduler.js';

test('UX-07: getStepCountsByCampaign uses one grouped Prisma query when available and falls back to InMemoryRepository', async () => {
  let groupByCalls = 0;
  const mockPrismaRepo = {
    prisma: {
      campaignStep: {
        groupBy: async (args) => {
          groupByCalls += 1;
          assert.deepEqual(args, { by: ['campaign_id'], _count: { _all: true } });
          return [
            { campaign_id: 'c-1', _count: { _all: 4 } },
            { campaign_id: 'c-2', _count: { _all: 2 } },
          ];
        },
      },
    },
  };

  const prismaCounts = await getStepCountsByCampaign(mockPrismaRepo);
  assert.equal(groupByCalls, 1);
  assert.equal(prismaCounts.get('c-1'), 4);
  assert.equal(prismaCounts.get('c-2'), 2);

  const memRepo = new InMemoryRepository({
    campaign_steps: [
      { id: 's1', campaign_id: 'c-a', step_number: 1 },
      { id: 's2', campaign_id: 'c-a', step_number: 2 },
      { id: 's3', campaign_id: 'c-a', step_number: 3 },
      { id: 's4', campaign_id: 'c-b', step_number: 1 },
    ],
  });
  const memCounts = await getStepCountsByCampaign(memRepo);
  assert.equal(memCounts.get('c-a'), 3);
  assert.equal(memCounts.get('c-b'), 1);
});

test('UX-11: GET /api/inboxes reuses scheduler getEffectiveInboxCap and OverviewView displays effective_daily_cap', async () => {
  const now = new Date('2026-12-25T12:00:00Z');
  const rampingInbox = {
    daily_cap: 30,
    warmup_enabled: true,
    warmup_start_date: '2026-12-23T12:00:00Z', // 2 days elapsed: 5 + 2*3 = 11
    warmup_start_cap: 5,
    warmup_increment_per_day: 3,
  };
  assert.equal(getEffectiveInboxCap(rampingInbox, null, now), 11);

  const routeSrc = await fs.readFile(path.join(process.cwd(), 'src/app/api/inboxes/route.js'), 'utf8');
  assert.match(routeSrc, /import \{ getEffectiveInboxCap \} from '@\/lib\/campaigns\/scheduler'/);
  assert.match(routeSrc, /effective_daily_cap:\s*getEffectiveInboxCap\(/);

  const overviewSrc = await fs.readFile(path.join(process.cwd(), 'src/components/OverviewView.jsx'), 'utf8');
  assert.match(overviewSrc, /inbox\.effective_daily_cap/);
});

test('UX-08 & UX-14: info/warn toasts do not map to error, NotificationsView invalidates alerts prefix and avoids false empty state', async () => {
  const toastSrc = await fs.readFile(path.join(process.cwd(), 'src/components/ui/Toast.js'), 'utf8');
  assert.match(toastSrc, /if \(type === 'info'\) return 'info'/);
  assert.match(toastSrc, /if \(type === 'warn' \|\| type === 'warning'\) return 'warning'/);
  assert.match(toastSrc, /toast\.info\(/);
  assert.match(toastSrc, /toast\.warning\(/);

  const notifSrc = await fs.readFile(path.join(process.cwd(), 'src/components/NotificationsView.jsx'), 'utf8');
  assert.equal(notifSrc.includes("invalidateQueries({ queryKey: [...queryKeys.all, 'alerts'] })"), true);
  assert.equal(notifSrc.includes('invalidateQueries({ queryKey: queryKeys.alerts() })'), false);
  assert.match(notifSrc, /alertsQuery\.isLoading \?/);
});
