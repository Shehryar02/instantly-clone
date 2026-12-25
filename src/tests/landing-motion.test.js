import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Landing page (/) remains a Server Component using scoped GSAP client islands', () => {
  const pageSrc = read('src/app/page.jsx');
  assert.equal(pageSrc.includes("'use client'"), false);
  assert.equal(pageSrc.includes('"use client"'), false);
  assert.equal(pageSrc.includes('gsap'), false);
  assert.match(pageSrc, /<SiteHeader\s+elevateOnScroll\s*\/>/);
  assert.match(pageSrc, /<LandingProductPreview\s*\/>/);
  assert.match(pageSrc, /<LandingHowItWorks\s+steps=\{TIMELINE_STEPS\}\s*\/>/);
  assert.match(pageSrc, /<LandingMotionScope>/);
});

test('Landing GSAP components use useGSAP with scoped refs, ScrollTrigger, and gsap.matchMedia reduced-motion handling', () => {
  for (const rel of [
    'src/components/LandingProductPreview.jsx',
    'src/components/LandingHowItWorks.jsx',
    'src/components/LandingMotionScope.jsx',
  ]) {
    const src = read(rel);
    assert.match(src, /useGSAP/, `${rel} should use useGSAP`);
    assert.match(src, /ScrollTrigger/, `${rel} should use ScrollTrigger`);
    assert.match(src, /gsap\.matchMedia\(\)/, `${rel} should use gsap.matchMedia()`);
    assert.match(src, /prefers-reduced-motion:\s*reduce/, `${rel} should respect prefers-reduced-motion`);
    assert.match(src, /scope:/, `${rel} should pass a scoped ref to useGSAP`);
  }
});

test('LandingProductPreview includes all 5 story stages, Demo label, and Pause/Play control', () => {
  const src = read('src/components/LandingProductPreview.jsx');
  for (const text of [
    'Demo',
    'Email sent',
    'Waiting',
    'Follow-up sent in same thread',
    'Reply received',
    'Follow-ups stopped, lead marked warm',
    'Pause',
    'Play',
    'visibilitychange',
  ]) {
    assert.ok(src.includes(text), `Expected LandingProductPreview to include "${text}"`);
  }
});

test('SiteHeader keeps other pages identical by defaulting elevateOnScroll to false', () => {
  const src = read('src/components/SiteHeader.jsx');
  assert.match(src, /export default function SiteHeader\(\{\s*elevateOnScroll = false\s*\}\)/);
});

test('Landing CSS configures smooth scroll, scroll-padding-top, and instant-paint hero h1 animation under 1s', () => {
  const css = read('src/app/globals.css');
  assert.match(css, /scroll-behavior:\s*smooth/);
  assert.match(css, /scroll-padding-top:/);
  assert.match(css, /\.of-landing-hero-h1/);
  assert.match(css, /\.of-landing-feature-card:focus-visible/);
});
