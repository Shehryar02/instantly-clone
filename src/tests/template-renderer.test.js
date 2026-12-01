import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLeadVariables,
  resolveSpintax,
  resolveVariables,
  renderEmailTemplate,
} from '../lib/template/renderer.js';
import { verifyUnsubscribeToken } from '../lib/crypto/tokens.js';

test('buildLeadVariables extracts standard and custom sheet columns', () => {
  const vars = buildLeadVariables({
    name: 'Jane Doe',
    business: 'Apex Solar',
    email: 'jane@apexsolar.com',
    custom_fields_json: { city: 'Austin', 'Annual Revenue': '$2M' },
  });

  assert.equal(vars.get('first_name'), 'Jane');
  assert.equal(vars.get('last_name'), 'Doe');
  assert.equal(vars.get('company'), 'Apex Solar');
  assert.equal(vars.get('city'), 'Austin');
  assert.equal(vars.get('annual_revenue'), '$2M');
});

test('resolveSpintax handles nested spintax without corrupting {{variables}}', () => {
  const input = '{Hi {there|friend}|Hello} {{first_name|pal}}, how is {{company}}?';
  // rng returning 0 picks first branch at every level
  const outFirst = resolveSpintax(input, () => 0);
  assert.equal(outFirst, 'Hi there {{first_name|pal}}, how is {{company}}?');

  // rng returning 0.99 picks last branch
  const outLast = resolveSpintax(input, () => 0.99);
  assert.equal(outLast, 'Hello {{first_name|pal}}, how is {{company}}?');
});

test('resolveVariables applies fallbacks and flags missing required variables', () => {
  const vars = buildLeadVariables({
    name: '',
    first_name: '',
    business: '',
    email: 'lead@example.com',
  });

  const withFallback = resolveVariables('Hey {{first_name|there}} at {{company|your team}}', vars);
  assert.equal(withFallback.text, 'Hey there at your team');
  assert.deepEqual(withFallback.missingVariables, []);

  const missingReq = resolveVariables('Hey {{first_name|there}} at {{company}} {{role}}', vars);
  assert.deepEqual(missingReq.missingVariables, ['company', 'role']);
});

test('renderEmailTemplate enforces required variables, appends compliance footer, and signs unsubscribe URL', () => {
  const campaign = {
    id: 'camp-1',
    physical_address: '123 Market St, San Francisco, CA 94105',
    unsubscribe_text: 'Opt out here',
  };

  // Missing required variable -> ok: false
  const blocked = renderEmailTemplate({
    subjectTemplate: 'Question for {{company}}',
    bodyTemplate: 'Hi {{first_name}}, quick note.',
    lead: { id: 'l1', name: 'Sam', first_name: 'Sam', business: '', email: 'sam@test.com' },
    campaign,
    campaignLeadId: 'cl-1',
  });
  assert.equal(blocked.ok, false);
  assert.deepEqual(blocked.missingVariables, ['company']);

  // Valid render with custom column + compliance footer
  const rendered = renderEmailTemplate({
    subjectTemplate: '{Quick|Short} question for {{company}}',
    bodyTemplate: 'Hi {{first_name|there}},\nSaw {{company}} is hiring in {{city}}.',
    lead: {
      id: 'l2',
      first_name: 'Maya',
      business: 'BrightOps',
      email: 'maya@brightops.io',
      custom_fields_json: { city: 'Denver' },
    },
    campaign,
    campaignLeadId: 'cl-2',
    baseUrl: 'https://app.example.com',
    rng: () => 0,
  });

  assert.equal(rendered.ok, true);
  assert.equal(rendered.subject, 'Quick question for BrightOps');
  assert.match(rendered.text, /Hi Maya,\nSaw BrightOps is hiring in Denver\./);
  assert.match(rendered.text, /123 Market St, San Francisco, CA 94105/);
  assert.match(rendered.text, /Opt out here: https:\/\/app\.example\.com\/api\/unsubscribe\?token=/);
  assert.match(rendered.html, /<a href="https:\/\/app\.example\.com\/api\/unsubscribe\?token=/);

  const tokenParam = new URL(rendered.unsubscribeUrl).searchParams.get('token');
  const decoded = verifyUnsubscribeToken(tokenParam);
  assert.deepEqual(decoded, {
    cid: 'camp-1',
    clid: 'cl-2',
    lid: 'l2',
    email: 'maya@brightops.io',
  });
});

test('renderEmailTemplate formats follow-up subject using Re: <step1Subject>', () => {
  const res = renderEmailTemplate({
    subjectTemplate: '',
    bodyTemplate: 'Following up, {{first_name|there}}.',
    lead: { id: 'l1', first_name: 'Noah', email: 'noah@example.com' },
    campaign: { id: 'c1', physical_address: '456 Elm St' },
    isFollowUp: true,
    step1Subject: 'Quick question for Acme',
  });

  assert.equal(res.ok, true);
  assert.equal(res.subject, 'Re: Quick question for Acme');
});
test('draft preview renders without requiring a production signing secret', () => {
  const previousMode = process.env.NODE_ENV;
  const previousSecret = process.env.UNSUBSCRIBE_SECRET;
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.UNSUBSCRIBE_SECRET;
    const result = renderEmailTemplate({ previewMode: true, subjectTemplate: 'Hi {{first_name|there}}', bodyTemplate: 'Hello', lead: {}, campaign: {} });
    assert.equal(result.ok, true);
    assert.equal(result.subject, 'Hi there');
    assert.match(result.unsubscribeUrl, /preview=1$/);
  } finally {
    if (previousMode === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previousMode;
    if (previousSecret === undefined) delete process.env.UNSUBSCRIBE_SECRET; else process.env.UNSUBSCRIBE_SECRET = previousSecret;
  }
});
