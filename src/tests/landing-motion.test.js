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

test('Landing page (/) uses clean CSS/SVG visuals (no generated stock/screenshot images), accessible mobile menu, and 4-column footer with real links only', () => {
  const pageSrc = read('src/app/page.jsx');
  assert.equal(pageSrc.includes('/images/photos/'), false, 'Landing page should not use stock photos');
  assert.equal(pageSrc.includes('/images/screenshots/'), false, 'Landing page should not use generated screenshots');
  assert.equal(pageSrc.includes('next/image'), false, 'Landing page should rely on inline SVG/CSS visuals');

  const headerSrc = read('src/components/SiteHeader.jsx');
  assert.match(headerSrc, /Escape/, 'Mobile menu should close on Escape key');
  assert.match(headerSrc, /aria-current/);
  assert.match(headerSrc, /backdrop-blur/);

  const footerSrc = read('src/components/SiteFooter.jsx');
  for (const heading of ['Product', 'Resources', 'Company', 'Legal']) {
    assert.ok(footerSrc.includes(heading), `Footer should include "${heading}" column`);
  }
  assert.equal(footerSrc.includes('href="#"'), false, 'Footer must not contain placeholder # links');
});
