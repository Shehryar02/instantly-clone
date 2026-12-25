import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MOTION_DURATIONS, diffNewIds, prefersReducedMotion } from '../lib/motion.js';

const ROOT = process.cwd();

test('Phase 2 motion tokens stay within subtle 150-250ms range', () => {
  for (const [name, ms] of Object.entries(MOTION_DURATIONS)) {
    assert.ok(ms >= 150 && ms <= 250, `Expected ${name} (${ms}ms) to be within 150-250ms`);
  }
});

test('diffNewIds only flags genuinely added items and never replays existing IDs on polling/refetch', () => {
  const seen = new Set(['lead-1', 'lead-2']);

  // Simulated 30s poll returning the exact same records
  assert.deepEqual(
    diffNewIds(seen, [{ id: 'lead-1' }, { id: 'lead-2' }]),
    []
  );

  // Simulated filter subset returning fewer records
  assert.deepEqual(
    diffNewIds(seen, [{ id: 'lead-2' }]),
    []
  );

  // Simulated user adding a new lead
  const added = diffNewIds(seen, [
    { id: 'lead-3' },
    { id: 'lead-1' },
    { id: 'lead-2' },
    { id: null },
    {},
  ]);
  assert.deepEqual(added, ['lead-3']);
});

test('prefersReducedMotion handles SSR and matchMedia states safely', () => {
  const originalWindow = globalThis.window;
  try {
    // SSR (no window)
    delete globalThis.window;
    assert.equal(prefersReducedMotion(), false);

    // Reduced motion ON
    globalThis.window = {
      matchMedia: (query) => ({ matches: query === '(prefers-reduced-motion: reduce)' }),
    };
    assert.equal(prefersReducedMotion(), true);

    // Reduced motion OFF
    globalThis.window = {
      matchMedia: () => ({ matches: false }),
    };
    assert.equal(prefersReducedMotion(), false);
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});

test('globals.css defines shared CSS motion tokens, Phase 2 keyframes, and reduced-motion override without extra libraries', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src/app/globals.css'), 'utf8');
  for (const token of [
    '--of-dur-fast:',
    '--of-dur-base:',
    '--of-dur-overlay:',
    '--of-dur-feedback:',
    '--of-ease-out:',
    '--of-ease-in:',
    '.of-content-reveal',
    '.of-step-forward',
    '.of-step-backward',
    '.of-dropdown-in',
    '.of-dropdown-out',
    '.of-banner-in',
    '.of-feedback-in',
    '.of-row-enter',
    'of-modal-mobile-out',
    '@media (prefers-reduced-motion:reduce)',
  ]) {
    assert.ok(css.includes(token), `Expected globals.css to include ${token}`);
  }

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const allDeps = { ...pkg.dependencies, ...pkg.devDependencies };
  assert.equal(allDeps['framer-motion'], undefined);
  assert.equal(allDeps['motion'], undefined);

  // Dashboard motion remains pure CSS (GSAP is scoped strictly to landing page components)
  const dashboardFiles = [
    'src/app/dashboard/page.jsx',
    'src/components/OverviewView.jsx',
    'src/components/CampaignsView.jsx',
    'src/components/LeadsView.jsx',
    'src/components/InboxesView.jsx',
    'src/components/SuppressionView.jsx',
    'src/components/ActivityView.jsx',
    'src/components/NotificationsView.jsx',
  ];
  for (const rel of dashboardFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(src.includes('gsap'), false, `Dashboard file ${rel} must not import gsap`);
  }
});
