import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wrapAsStandaloneHtml } from './reportWriter.js';

// wrapAsStandaloneHtml is pure string-in/string-out — writeReportFile (a 1-line fs wrapper) is
// glue, not worth unit-testing, and is exercised by the manual smoke test instead.

test('wraps the given body fragment verbatim inside a full HTML document with the given title', () => {
  const body = '<div id="report-content"><h2>Test Report</h2></div>';
  const html = wrapAsStandaloneHtml(body, { title: 'Discovery Report — Acme DC' });
  assert.match(html, /^<!DOCTYPE html>/);
  assert.match(html, /<title>Discovery Report — Acme DC<\/title>/);
  assert.ok(html.includes(body), 'the body fragment must appear unmodified');
});

test('a real report is fully self-contained: styles, fonts and logos inline, no external stylesheet, font or image', async () => {
  const { buildReportHtml } = await import('../public/js/report.js');
  const body = buildReportHtml([], { site: 'Acme DC', finishedAt: new Date().toISOString() }, '');
  const html = wrapAsStandaloneHtml(body, { title: 'x' });
  assert.match(html, /\.adr-page\s*\{/, 'the report stylesheet travels inside the fragment');
  assert.match(html, /@font-face[^}]*data:font\/woff2;base64,/, 'fonts are embedded');
  assert.match(html, /<img src="data:image\/png;base64,/, 'logos are embedded');
  assert.doesNotMatch(html, /<link[^>]+rel=["']stylesheet["']/);
  assert.doesNotMatch(html, /(src|href)="https?:/, 'no network fetches — the DC Runner runs offline');
  assert.doesNotMatch(html, /url\(https?:/);
});

test('prints one A4 sheet per report page, and escapes the title', () => {
  const html = wrapAsStandaloneHtml('<div></div>', { title: 'Discovery Report — <Acme>' });
  assert.match(html, /@page\s*\{\s*size:\s*A4;\s*margin:\s*0;/);
  assert.match(html, /\.adr-page\s*\{[^}]*break-after:\s*page/);
  assert.match(html, /<title>Discovery Report — &lt;Acme&gt;<\/title>/);
});
