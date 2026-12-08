// Discovery report generation: turns findings into the branded, A4-paged report HTML and wires up
// the PDF download. The layout follows the Alluvium report design ("Instance Discovery Report —
// Alluvium.html"): Cover · Executive summary · Recommended next steps · Jira in numbers · Custom
// fields · Duplicate fields · Workflows, apps and content · Decisions & contact.
//
// Extracted out of discovery.html's inline script (Phase 6) so this logic is unit-testable —
// every other page in this app keeps its script inline; this is the first shared frontend
// module. discovery.html loads this via a small <script type="module"> bootstrap that assigns
// `render`/`downloadPDF` onto `window`, because the rest of that page's script is a classic
// (non-module) script whose inline onclick="..." handlers (goToStep, downloadPDF, etc.) can
// only find functions on the global object — a module's own top-level bindings aren't global.
//
// The same buildReportHtml() output is also written to a standalone HTML file by the offline DC
// Runner (dc-runner/cli.js), so the report carries its own stylesheet and embedded assets
// (reportAssets.js) and needs nothing from the page around it.
//
// Pages are a fixed A4 size (794 x 1122 CSS px) and clip overflow, so every variable-length list
// below is capped. Everything that can hold customer-defined text (site, field/app/project/
// workflow names, error messages) goes through esc().

import { LOGO_ON_DARK, LOGO_ON_LIGHT, FONT_CSS } from './reportAssets.js';

export const SEVERITY_RANK = { critical: 3, warning: 2, unavailable: 1, info: 0 };

export const SEVERITY_LABEL = { critical: 'Critical', warning: 'Warning', info: 'For awareness', unavailable: 'Not assessed' };

// Page layout. The "Service desk health" page only exists when the instance has JSM, so page
// numbers (footers and "see page N" references) come from pageLayout(), never from constants.
export const TOTAL_PAGES = 9; // without JSM
// `recPages` is how many pages "What We Recommend" needs (it continues onto extra pages rather
// than cutting text). Continuation pages ('nextSteps2', …) share their section's rail number.
export function pageLayout(hasJsm, recPages = 1, hasUbp = false, decisionPages = 1) {
  const more = Array.from({ length: Math.max(0, recPages - 1) }, (_, i) => `nextSteps${i + 2}`);
  const moreDecisions = Array.from({ length: Math.max(0, decisionPages - 1) }, (_, i) => `decisions${i + 2}`);
  const order = ['cover', 'summary', 'nextSteps', ...more, 'jira', 'fields', 'duplicates', 'other', 'twg', ...(hasJsm ? ['jsm'] : []), ...(hasUbp ? ['ubp'] : []), 'decisions', ...moreDecisions];
  const pg = Object.fromEntries(order.map((k, i) => [k, i + 1]));
  const secByPage = [null];
  let sec = 0;
  order.forEach((k, i) => { if (i > 0 && !/^(nextSteps|decisions)\d/.test(k)) sec++; secByPage.push(sec); });
  return { pg, total: order.length, secByPage };
}
const PAGE = pageLayout(false).pg; // default numbering, for callers outside a report build

const MAX_TYPE_ROWS = 10;
const MAX_DECISIONS = 8; // more flow onto a "continued" sign-off page rather than being cut

export function escapeHtml(v) {
  return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
const esc = escapeHtml;
// Escaped text with <wbr> break points after . - _ / @, so long space-free values (domains,
// emails) wrap in the PDF too: html2canvas ignores overflow-wrap:anywhere but honours <wbr>.
const breakable = (text) => esc(text).replace(/([./_@-])/g, '$1<wbr>');

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString('en-US') : v == null || v === '' ? '—' : String(v));
const pct = (n, total, digits = 1) => (total ? `${((n / total) * 100).toFixed(digits)}%` : '0%');
const plural = (n, one, many = `${one}s`) => (n === 1 ? one : many);
const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const countWord = (n) => WORDS[n] ?? String(n);
// Shortens over-long text (customer names, error messages, chart labels) at a word boundary —
// a space or hyphen — never mid-word, ending with "…". Report prose is never shortened.
export function trimWords(s, max) {
  const t = String(s ?? '');
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const at = Math.max(cut.lastIndexOf(' '), cut.lastIndexOf('-'));
  const head = at >= max * 0.4 ? cut.slice(0, at) : cut; // a single very long word has no boundary to use
  return `${head.replace(/[\s,;:.·–—-]+$/, '')}…`;
}
const truncate = trimWords;

function formatDate(iso, month = 'long') {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month, year: 'numeric' });
}

// ---------------------------------------------------------------------------------------------
// Stylesheet — the v2 Alluvium report design ("Instance Discovery Report — Alluvium (1).html"),
// translated from the mockup's inline styles into scoped classes. Embedded in the report output
// itself (one source of truth for the web page, the PDF and the DC Runner file).
// ---------------------------------------------------------------------------------------------
export const REPORT_CSS = `${FONT_CSS}
/* Colour tokens sit on .adr-page too: the PDF export clones each page out of #report-content. */
#report-content, .adr-page { --navy:#132230; --navy2:#1B3854; --slate:#303840; --muted:#4A5965; --muted2:#5E6E7C; --line:#DCE3E9; --line2:#EDF1F4; --soft:#F6F8FA; --tint:#E9F6FA; --sky:#A9DEEA; --teal:#007387; --cyan:#009DC2; --ice:#88D0E0; --amber:#D87808;
  --sev-critical:#B3352C; --sev-warning:#8A5A00; --sev-info:#007387; --sev-unavailable:#5E6E7C; }
/* Pages are centred with auto margins, never align-items:center: a centred item wider than its scroll
   container overflows to the left, out of reach. Auto margins collapse to 0 instead, so a narrow
   window scrolls sideways from the page's left edge. */
#report-content { background:#E3E8ED; padding:24px; display:flex; flex-direction:column; align-items:flex-start; gap:24px; overflow-x:auto; }
#report-content.adr-exporting { background:none; padding:0; gap:0; display:block; }
/* Reset at class specificity (0,1,0): beats the host page's element rules (e.g. discovery.html's
   "* { font-family: Inter }" and "h1/h2 { margin-bottom }"), while every .adr-* rule below, being
   declared later at equal or higher specificity, still wins over it. */
#report-content { box-sizing:border-box; }
.adr-page, .adr-page * { box-sizing:border-box; margin:0; padding:0; font-family:inherit; letter-spacing:normal; }
.adr-page { width:794px; height:1122px; flex-shrink:0; background:#FFFFFF; font-family:'ADR Montserrat', Montserrat, system-ui, -apple-system, 'Segoe UI', sans-serif; color:var(--navy); display:flex; overflow:hidden; position:relative; box-shadow:0 1px 4px rgba(19,34,48,0.15); text-align:left; line-height:1.4; }
#report-content > .adr-page { margin:0 auto; }
#report-content.adr-exporting .adr-page { box-shadow:none; }
.adr-page strong { font-weight:700; }
.adr-serif { font-family:Georgia, Gelasio, 'Times New Roman', serif; }
.adr-mono { font-family:'ADR JetBrains Mono', 'JetBrains Mono', ui-monospace, Menlo, monospace; }

/* Left rail (every inner page) */
.adr-rail { width:168px; flex-shrink:0; background:var(--soft); border-right:1px solid var(--line); padding:40px 22px 32px; display:flex; flex-direction:column; gap:18px; }
.adr-rail img { width:112px; height:auto; }
.adr-rail .sec { margin-top:36px; display:flex; flex-direction:column; gap:8px; }
.adr-rail .num { font-family:Georgia, Gelasio, 'Times New Roman', serif; font-size:64px; font-weight:600; line-height:0.9; color:var(--cyan); }
.adr-rail .name { font-size:12px; font-weight:700; letter-spacing:0.1em; text-transform:uppercase; line-height:1.4; }
.adr-rail .rule { width:32px; height:3px; background:var(--navy); }
.adr-rail .tk { display:flex; flex-direction:column; gap:8px; }
.adr-rail .tk-l { font-size:12px; font-weight:700; letter-spacing:0.12em; text-transform:uppercase; color:var(--muted2); }
.adr-rail .tk-t { font-family:Georgia, Gelasio, 'Times New Roman', serif; font-style:italic; font-size:16px; line-height:1.45; overflow-wrap:anywhere; }
.adr-rail .meta { margin-top:auto; display:flex; flex-direction:column; gap:4px; font-size:12px; color:var(--muted2); overflow-wrap:break-word; }
.adr-rail .meta b { color:var(--navy); font-weight:700; }
.adr-main { flex:1; min-width:0; padding:48px 44px 40px 40px; display:flex; flex-direction:column; gap:22px; overflow:hidden; }
.adr-main.tight { gap:18px; }

.adr-intro { display:flex; flex-direction:column; gap:12px; }
.adr-h1 { font-family:Georgia, Gelasio, 'Times New Roman', serif; font-weight:600; font-size:36px; line-height:1.1; letter-spacing:-0.01em; }
.adr-h1 em, .adr-cover h1 em { font-style:italic; }
.adr-h1 em { color:var(--teal); }
.adr-lede { font-size:15px; line-height:1.6; color:var(--muted); }
.adr-lede strong { color:var(--navy); }
.adr-h2 { font-size:15px; font-weight:700; line-height:1.3; }
.adr-label { font-size:12px; font-weight:700; letter-spacing:0.12em; text-transform:uppercase; color:var(--muted2); }
.adr-small { font-size:13px; line-height:1.55; color:var(--muted); }
.adr-note { font-size:12px; line-height:1.5; color:var(--muted); }
.adr-note strong { color:var(--navy); }
.adr-hr { height:1px; background:var(--line); flex-shrink:0; }
.adr-empty { padding:20px 22px; border:1px dashed var(--line); border-radius:10px; font-size:14px; line-height:1.55; color:var(--muted); }
.adr-error { font-size:12px; line-height:1.45; color:var(--sev-critical); overflow-wrap:anywhere; }

/* Severity marker: three segments + label */
.adr-sev { display:inline-flex; align-items:center; gap:8px; white-space:nowrap; }
.adr-sev .bars { display:inline-flex; gap:3px; }
.adr-sev .bars i { display:inline-block; width:14px; height:8px; border-radius:2px; background:var(--line); }
.adr-sev .lbl { font-size:12px; font-weight:700; letter-spacing:0.08em; text-transform:uppercase; }
.adr-sev.critical .lbl { color:var(--sev-critical); } .adr-sev.critical .bars i { background:var(--sev-critical); }
.adr-sev.warning .lbl { color:var(--sev-warning); } .adr-sev.warning .bars i:nth-child(-n+2) { background:var(--sev-warning); }
.adr-sev.info .lbl { color:var(--sev-info); } .adr-sev.info .bars i:first-child { background:var(--sev-info); }
.adr-sev.unavailable .lbl { color:var(--sev-unavailable); }
.c-critical { color:var(--sev-critical); } .c-warning { color:var(--sev-warning); } .c-info { color:var(--navy); } .c-unavailable { color:var(--muted2); }

/* Cover */
.adr-cover-l { width:470px; flex-shrink:0; background:var(--navy); color:#FFFFFF; padding:48px 44px; display:flex; flex-direction:column; position:relative; overflow:hidden; }
.adr-cover-l .ring { position:absolute; border-radius:50%; }
.adr-cover-l .ring.r1 { left:-120px; bottom:-120px; width:360px; height:360px; border:2px solid rgba(136,208,224,0.3); }
.adr-cover-l .ring.r2 { left:-60px; bottom:-60px; width:240px; height:240px; border:2px solid rgba(136,208,224,0.2); }
.adr-cover-l img { height:28px; width:auto; align-self:flex-start; position:relative; }
.adr-cover-l .hero { margin-top:140px; display:flex; flex-direction:column; gap:22px; position:relative; }
.adr-cover-l .eyebrow { font-size:12px; font-weight:700; letter-spacing:0.12em; text-transform:uppercase; color:var(--ice); }
.adr-cover h1 { font-family:Georgia, Gelasio, 'Times New Roman', serif; font-weight:600; font-size:54px; line-height:1.04; letter-spacing:-0.01em; }
.adr-cover h1 em { color:var(--ice); }
.adr-cover-l .bar { width:48px; height:3px; background:var(--cyan); }
.adr-cover-l .lede { font-size:16px; line-height:1.6; color:#DCE6EE; }
.adr-cover-l .meta { margin-top:auto; display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:16px 24px; position:relative; }
.adr-cover-l .meta div { display:flex; flex-direction:column; gap:4px; min-width:0; }
.adr-cover-l .meta .k { font-size:12px; font-weight:700; letter-spacing:0.12em; text-transform:uppercase; color:var(--ice); }
.adr-cover-l .meta .v { font-size:15px; font-weight:600; overflow-wrap:anywhere; max-height:42px; overflow:hidden; }
.adr-cover-r { flex:1; min-width:0; background:var(--sky); padding:48px 32px 40px; display:flex; flex-direction:column; gap:10px; }
.adr-cover-r .k { font-size:12px; font-weight:700; letter-spacing:0.12em; text-transform:uppercase; }
.adr-cover-r .head { font-family:Georgia, Gelasio, 'Times New Roman', serif; font-size:24px; font-weight:600; line-height:1.2; margin-bottom:8px; }
.adr-score { display:flex; flex-direction:column; gap:6px; padding:12px 0; border-top:1px solid rgba(19,34,48,0.18); }
.adr-score .t { font-size:14px; font-weight:700; line-height:1.35; }
.adr-score .m { font-family:'ADR JetBrains Mono', 'JetBrains Mono', ui-monospace, Menlo, monospace; font-size:13px; font-weight:600; color:var(--navy2); overflow-wrap:anywhere; }
.adr-score-more { padding:12px 0; border-top:1px solid rgba(19,34,48,0.18); font-size:13px; font-weight:600; }
.adr-legend { margin-top:auto; padding-top:16px; border-top:1px solid rgba(19,34,48,0.18); display:flex; flex-direction:column; gap:6px; }
.adr-legend .row { display:flex; align-items:center; gap:8px; font-size:13px; }

/* Bottom Line rows */
.adr-rows { display:flex; flex-direction:column; }
.adr-row { display:grid; grid-template-columns:92px minmax(0, 1fr); gap:16px; padding:14px 0; border-top:1px solid var(--line); }
.adr-row .big { font-family:Georgia, Gelasio, 'Times New Roman', serif; font-size:34px; font-weight:600; line-height:1; }
.adr-row .cap { font-size:12px; line-height:1.35; color:var(--muted); margin-top:4px; overflow-wrap:anywhere; }
.adr-row .body { display:flex; flex-direction:column; gap:6px; min-width:0; }
.adr-row .t { font-size:15px; font-weight:700; line-height:1.35; }
.adr-row .a { font-size:14px; line-height:1.5; color:var(--muted); overflow-wrap:anywhere; }
.adr-arrow { color:var(--teal); font-weight:700; }

/* What We Recommend (SOW workstreams) */
.adr-steps { list-style:none; display:flex; flex-direction:column; }
.adr-step { display:grid; grid-template-columns:40px minmax(0, 1fr); gap:14px; padding:14px 0; border-top:1px solid var(--line); }
.adr-step .n { font-family:Georgia, Gelasio, 'Times New Roman', serif; font-size:30px; font-weight:600; line-height:1; color:var(--cyan); }
.adr-step .body { display:flex; flex-direction:column; gap:4px; min-width:0; }
.adr-step .t { font-size:15px; font-weight:700; margin-bottom:2px; }
.adr-step .r { font-size:13px; line-height:1.5; color:var(--muted); }
.adr-step .r strong { color:var(--navy); }
.adr-callout { padding:16px 20px; background:var(--tint); border-radius:10px; font-size:13.5px; line-height:1.5; }

/* Jira tiles */
.adr-group { display:flex; flex-direction:column; gap:8px; }
.adr-group-h { display:flex; align-items:baseline; justify-content:space-between; gap:12px; }
.adr-group-h p { font-size:12px; color:var(--muted); text-align:right; }
.adr-tiles { display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:8px; }
.adr-tile { display:flex; flex-direction:column; justify-content:space-between; gap:10px; padding:14px 16px; border:1px solid var(--line); border-radius:10px; background:#FFFFFF; min-height:84px; }
.adr-tile.wide { grid-column:span 2; }
.adr-tile .l { font-size:12px; font-weight:600; line-height:1.35; color:var(--muted); }
.adr-tile .v { font-family:Georgia, Gelasio, 'Times New Roman', serif; font-size:28px; font-weight:600; line-height:1; }
.adr-tile.dark { background:var(--navy); border-color:var(--navy); }
.adr-tile.dark .l { color:var(--sky); }
.adr-tile.dark .v { color:#FFFFFF; font-size:40px; }

/* Custom fields */
.adr-funnel { display:flex; flex-direction:column; gap:12px; }
.adr-frow { display:grid; grid-template-columns:70px minmax(0, 1fr); gap:14px; align-items:center; }
.adr-frow .v { font-family:Georgia, Gelasio, 'Times New Roman', serif; font-size:28px; font-weight:600; line-height:1; text-align:right; }
.adr-frow .track { height:12px; background:var(--line2); border-radius:3px; }
.adr-frow .fill { height:12px; min-width:6px; border-radius:3px; }
.adr-frow .l { font-size:13px; color:var(--muted); margin-top:5px; }
.adr-hyg { display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:10px; }
.adr-hyg > div { display:flex; flex-direction:column; gap:4px; padding:14px 16px; background:var(--soft); border-radius:10px; }
.adr-hyg .v { font-family:Georgia, Gelasio, 'Times New Roman', serif; font-size:28px; font-weight:600; line-height:1; }
.adr-hyg .t { font-size:13px; font-weight:700; }
.adr-hyg .s { font-size:12px; color:var(--muted); }
.adr-hyg .wide { grid-column:1 / -1; }
.adr-chart { display:flex; gap:6px; align-items:flex-end; }
.adr-chart .col { display:flex; flex-direction:column; align-items:center; gap:6px; flex:1; min-width:0; }
.adr-chart .c { font-family:'ADR JetBrains Mono', 'JetBrains Mono', ui-monospace, Menlo, monospace; font-size:12px; font-weight:600; }
.adr-chart .area { width:100%; height:150px; display:flex; align-items:flex-end; }
.adr-chart .barv { width:100%; min-height:2px; background:var(--cyan); border-radius:3px 3px 0 0; }
.adr-chart .barv.other { background:var(--muted2); }
/* Rotated labels via transform (html2canvas, used for the PDF, doesn't support writing-mode). */
.adr-chart .lab { position:relative; width:100%; height:112px; }
.adr-chart .lab span { position:absolute; top:0; left:50%; white-space:nowrap; transform-origin:0 0; transform:rotate(-90deg) translate(-100%, -50%); font-family:'ADR JetBrains Mono', 'JetBrains Mono', ui-monospace, Menlo, monospace; font-size:11px; line-height:1; }

/* Duplicates table */
.adr-dups { width:100%; border-collapse:collapse; table-layout:fixed; border:1px solid var(--line); }
.adr-dups th { padding:8px; font-size:12px; font-weight:700; letter-spacing:0.08em; text-transform:uppercase; color:#FFFFFF; background:var(--navy); text-align:left; }
.adr-dups th.r, .adr-dups td.r { text-align:right; }
.adr-dups td { padding:4px 8px; font-size:13px; line-height:1.3; vertical-align:middle; }
.adr-dups tr:nth-child(even) td { background:var(--soft); }
.adr-dups td.name { font-weight:600; overflow-wrap:anywhere; }
.adr-dups td.cnt { font-family:'ADR JetBrains Mono', 'JetBrains Mono', ui-monospace, Menlo, monospace; }
.adr-dups td.types { font-family:'ADR JetBrains Mono', 'JetBrains Mono', ui-monospace, Menlo, monospace; font-size:12px; color:var(--muted); overflow-wrap:anywhere; }
.adr-pill { display:inline-block; padding:3px 8px; border-radius:999px; font-size:12px; font-weight:700; white-space:nowrap; }
.adr-pill.decide { background:#FBF0DC; color:var(--sev-warning); }
.adr-pill.merge { background:var(--tint); color:var(--teal); }
.adr-pill.check { background:var(--line2); color:var(--muted2); }

/* Beyond the Fields cards */
.adr-cards { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:14px; align-items:start; }
.adr-card { display:flex; flex-direction:column; gap:10px; padding:18px; border-top:3px solid var(--navy); background:var(--soft); min-width:0; }
.adr-card .stat { display:flex; align-items:baseline; gap:8px; }
.adr-card .stat .v { font-family:Georgia, Gelasio, 'Times New Roman', serif; font-size:34px; font-weight:600; line-height:1; }
.adr-card .stat .l { font-size:12px; color:var(--muted); }
.adr-split { display:flex; flex-direction:column; gap:5px; }
.adr-split .bar { display:flex; height:12px; border-radius:3px; overflow:hidden; }
.adr-split .a { background:var(--cyan); } .adr-split .a.warn { background:var(--amber); }
.adr-split .b { flex:1; background:var(--muted2); } .adr-split .b.light { background:var(--line); }
.adr-split .legend { display:flex; justify-content:space-between; gap:8px; font-size:12px; color:var(--muted); }
.adr-split .legend strong { color:var(--navy); }
.adr-dots { list-style:none; display:flex; flex-direction:column; gap:5px; }
.adr-dots li { display:flex; gap:8px; font-size:13px; font-weight:600; line-height:1.4; min-width:0; overflow-wrap:anywhere; }
.adr-dots li::before { content:''; flex-shrink:0; width:5px; height:5px; margin-top:7px; border-radius:50%; background:var(--navy); }
.adr-card.wide { grid-column:1 / -1; }
.adr-apps { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:4px 28px; }
.adr-apps h3 { font-size:11px; font-weight:700; letter-spacing:0.1em; text-transform:uppercase; color:var(--muted); margin-bottom:6px; }
.adr-dots .tag { flex-shrink:0; font-size:11px; font-weight:700; color:var(--sev-warning); background:#FBF0DC; border-radius:999px; padding:1px 8px; height:18px; }

/* Service desk (JSM) rows */
.adr-jsm .adr-row { padding:12px 0; }
.adr-jsm .adr-row .big { font-size:30px; }
.adr-jsm .sub { font-size:12px; color:var(--muted); font-weight:500; }
.adr-jsm .ex { font-size:12px; line-height:1.45; color:var(--navy); overflow-wrap:anywhere; }
.adr-jsm .ex span { color:var(--muted); }

/* Their Bill Today: compact cards so three meters fit one sheet */
.adr-ubp { display:flex; flex-direction:column; gap:10px; }
.adr-ubp .adr-card { padding:14px 16px; gap:7px; }
.adr-ubp .adr-small { line-height:1.5; }
.adr-ubp .adr-dots li { font-size:12.5px; }

/* Decisions and sign-off */
.adr-sign { width:100%; border-collapse:collapse; table-layout:fixed; }
.adr-sign th { padding:0 0 8px; font-size:12px; font-weight:700; letter-spacing:0.1em; text-transform:uppercase; color:var(--muted2); text-align:left; border-bottom:1px solid var(--line); }
.adr-sign th.c, .adr-sign td.c { text-align:center; }
.adr-sign td { padding:10px 0; border-bottom:1px solid var(--line); vertical-align:top; }
.adr-sign .n { font-family:'ADR JetBrains Mono', 'JetBrains Mono', ui-monospace, Menlo, monospace; font-size:13px; font-weight:600; color:var(--teal); padding-top:12px; }
.adr-sign .d { font-size:14px; font-weight:600; line-height:1.4; padding-right:16px; }
.adr-sign .d .area { display:block; margin-top:3px; font-size:12px; font-weight:500; color:var(--muted); }
.adr-sign .owner { display:block; height:22px; border-bottom:1px solid #C2CDD6; margin-right:20px; }
.adr-sign .box { display:inline-block; width:18px; height:18px; border:1.5px solid var(--navy); border-radius:3px; }
.adr-path { display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:16px; }
.adr-path .s { display:flex; flex-direction:column; gap:6px; position:relative; }
.adr-path .dot { width:30px; height:30px; border-radius:50%; border:2px solid var(--cyan); background:#FFFFFF; color:var(--navy); font-size:13px; font-weight:700; display:flex; align-items:center; justify-content:center; position:relative; z-index:1; }
.adr-path .s:first-child .dot { background:var(--cyan); color:#FFFFFF; }
.adr-path .s:not(:last-child)::after { content:''; position:absolute; top:15px; left:38px; right:-8px; height:2px; background:var(--sky); }
.adr-path .h { font-size:14px; font-weight:700; margin-top:4px; }
.adr-path .p { font-size:13px; line-height:1.45; color:var(--muted); }
.adr-cta { margin-top:auto; display:flex; align-items:center; justify-content:space-between; gap:20px; padding:20px 22px; background:var(--sky); border-radius:12px; flex-shrink:0; }
.adr-cta .h { font-family:Georgia, Gelasio, 'Times New Roman', serif; font-size:20px; font-weight:600; white-space:nowrap; }
.adr-cta .p { font-size:13px; margin-top:4px; overflow-wrap:anywhere; }
.adr-cta a { display:inline-block; padding:12px 18px; background:var(--amber); color:#FFFFFF; border-radius:8px; font-size:13px; font-weight:700; letter-spacing:0.08em; text-transform:uppercase; text-decoration:none; white-space:nowrap; }
`;

// ---------------------------------------------------------------------------------------------
// Shared page pieces
// ---------------------------------------------------------------------------------------------
// Severity marker: 3 segments filled per level (critical 3, warning 2, info 1, not assessed 0).
const sevMark = (severity, label) => `<span class="adr-sev ${esc(severity)}"><span class="bars"><i></i><i></i><i></i></span><span class="lbl">${esc(label || SEVERITY_LABEL[severity] || severity)}</span></span>`;

// Inner page: left rail (logo, section number + name, key takeaway, report/site/page) + main.
function page(ctx, n, { section, takeaway }, inner, mainClass = '') {
  return `<section class="adr-page" data-page="${n}">
  <aside class="adr-rail">
    <img src="${LOGO_ON_LIGHT}" alt="Alluvium">
    <div class="sec"><p class="num">${String(ctx.secByPage?.[n] ?? n - 1).padStart(2, '0')}</p><p class="name">${esc(section)}</p></div>
    <div class="rule"></div>
    <div class="tk"><p class="tk-l">Key takeaway</p><p class="tk-t">${esc(takeaway)}</p></div>
    <div class="meta"><p>Instance Discovery Report</p><p>Site: ${breakable(ctx.site)}</p><p><b>${n} / ${ctx.total}</b></p></div>
  </aside>
  <main class="adr-main ${mainClass}">${inner}</main>
</section>`;
}

// titleHtml is trusted markup (literal text with an <em> accent); lede is trusted markup too.
const intro = (titleHtml, lede) => `<div class="adr-intro"><h1 class="adr-h1">${titleHtml}</h1>${lede ? `<p class="adr-lede">${lede}</p>` : ''}</div>`;

const errorLine = (f) => (f?.error ? `<p class="adr-error">${esc(truncate(f.error, 300))}</p>` : '');

// Customer-facing names for each check (the check titles are written for the tool, not the reader).
const CHECK_NAME = {
  'custom-field-volume': 'Custom field and issue type volume',
  'custom-field-analysis': 'Duplicate custom fields',
  'workflow-custom-fields': 'Workflow references',
  'installed-apps': 'Installed apps',
  'archived-personal-spaces': 'Archived and personal spaces',
  'inactive-projects': 'Inactive projects',
  'anonymous-permissions': 'Anonymous access',
  'jsm-request-types': 'Same request, many doors',
  'jsm-repeat-requests': 'Repeat requests',
  'jsm-unclear-closures': 'Unclear closures',
  'jsm-portal-bypass': 'Skipping the portal',
  'jsm-stale-work': 'Stale work',
  'ubp-automation': 'Automation steps',
  'ubp-rovo': 'Rovo credits and AI',
  'ubp-assets': 'Assets objects',
};
const JSM_IDS = ['jsm-request-types', 'jsm-repeat-requests', 'jsm-unclear-closures', 'jsm-portal-bypass', 'jsm-stale-work'];
const isJsm = (f) => JSM_IDS.includes(f.id);
// A JSM finding from an instance with no JSM projects: dropped from the report entirely.
const isNoJsm = (f) => isJsm(f) && f.value?.jsmProjects === 0;
const UBP_IDS = ['ubp-automation', 'ubp-rovo', 'ubp-assets'];
const isUbp = (f) => UBP_IDS.includes(f.id);
// A usage-pricing check with nothing to report (no export uploaded, no Assets on the site).
const isNoUbp = (f) => isUbp(f) && f.value?.provided === false;
// The spaces check on an instance without Confluence (Cloud 404, or a Jira-only DC database):
// not applicable, so it's left out like the above rather than reported as "Not assessed".
const isNoConfluence = (f) => f.value?.confluence === false;
const usd = (n) => `$${(Math.round(n * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pctInt = (share) => `${Math.round((share || 0) * 100)}%`;
const nameOf = (f) => CHECK_NAME[f.id] || f.title || f.id;

// ---------------------------------------------------------------------------------------------
// Recommended next steps (SOW workstreams)
// ---------------------------------------------------------------------------------------------
const flagged = (f) => !!f && (f.severity === 'warning' || f.severity === 'critical');

function listSome(items, max = 5) {
  if (items.length <= max) return items.join(', ');
  return `${items.slice(0, max).join(', ')} and ${items.length - max} more`;
}

function pctOf(n, total) {
  if (!total) return '0%';
  const p = Math.round((n / total) * 100);
  return p === 0 && n > 0 ? '<1%' : `${p}%`; // a non-zero amount never reads as 0%
}
// pctOf for HTML templates ("<1%" must be escaped there; plain-text uses are escaped at render).
const hpct = (n, total) => escapeHtml(pctOf(n, total));

// Pure. Turns findings into an ordered list of customer-facing next steps — each one a workstream
// Alluvium can deliver (the basis for a Statement of Work). Returns plain text (no HTML); the
// renderer escapes it, since evidence can include customer-defined names (apps, project keys).
// Each step: { title, why, actions, outcome }. A step only appears when this run's findings call
// for it; when none do, a single migration-planning step is returned instead.
export function buildNextSteps(findings) {
  const byId = {};
  findings.forEach((f) => { byId[f.id] = f; });
  const steps = [];

  const vol = byId['custom-field-volume'];
  const cfa = byId['custom-field-analysis'];
  const fieldStep = flagged(vol) || flagged(cfa);
  if (fieldStep) {
    const why = [];
    const v = vol?.value;
    if (v?.customFieldCount != null) {
      why.push(`${v.customFieldCount} custom fields`);
    }
    const a = cfa?.value;
    if (a) {
      const groups = a.duplicateGroupCount ?? a.groups?.length ?? 0;
      if (groups) why.push(`${groups} field names used more than once (${a.redundant} redundant copies)`);
      if (a.usageAssessed && a.clutter) why.push(`${a.clutter} fields (${pctOf(a.clutter, a.total)}) look unused or redundant`);
    }
    steps.push({
      title: 'Custom field rationalisation',
      why: `${why.join('; ')}. A large field count can be legitimate for a busy team, so the first job is to confirm which fields are genuinely needed.`,
      actions: 'Run a field-usage review with your Jira admins and team leads; merge same-type duplicates, resolve duplicates that mean different things, and retire fields no longer in use, with a documented decision for every change.',
      outcome: 'A lean, documented field set: fewer fields to migrate, map and test, and simpler screens and reporting afterwards.',
    });
  }

  const apps = byId['installed-apps'];
  const appNames = apps?.value?.apps || [];
  const scripting = apps?.value?.scriptingApps || [];
  const confApps = apps?.value?.confluenceApps || [];
  if (apps && apps.severity !== 'unavailable' && (scripting.length || appNames.length || confApps.length)) {
    const total = appNames.length + confApps.length;
    const why = [appNames.length || !confApps.length ? `${appNames.length} Jira app${appNames.length === 1 ? '' : 's'} (${listSome(appNames, 6)})` : 'No Jira apps'];
    if (confApps.length) why.push(`${confApps.length} Confluence app${confApps.length === 1 ? '' : 's'} (${listSome(confApps, 6)})`);
    if (scripting.length) why.push(`including scripting app${scripting.length === 1 ? '' : 's'} ${scripting.join(', ')}, whose custom scripts can't be read automatically`);
    steps.push({
      title: 'App & plugin audit',
      why: `${total} customer-installed ${plural(total, 'app')} found: ${why.join(', ')}. Every one is a dependency the target platform must support, or a feature to replace.`,
      actions: `${scripting.length ? 'Inventory every script and what it does; check' : 'Check'} each app's availability and data-migration path on the target platform (Cloud, Data Center or server), and recommend keep, replace or retire for each.`,
      outcome: 'No surprises from missing apps or silently broken automation after migration.',
    });
  }

  const wf = byId['workflow-custom-fields'];
  if (fieldStep && wf?.value?.workflowsWithCustomFields > 0) {
    steps.push({
      title: 'Workflow & automation dependency mapping',
      why: `${wf.value.workflowsWithCustomFields} of ${wf.value.totalWorkflows} workflows read or update custom fields, so field changes could break them.`,
      actions: 'Map every field each workflow depends on, and confirm it is kept or remapped before any field is retired, merged or migrated.',
      outcome: 'Field clean-up and migration happen without breaking the processes your teams rely on.',
    });
  }

  const inactive = byId['inactive-projects'];
  const spaces = byId['archived-personal-spaces'];
  if (flagged(inactive) || flagged(spaces)) {
    const why = [];
    if (flagged(inactive)) {
      const { emptyProjects: empty, archivedProjects: archivedP } = inactive.value;
      why.push(`${inactive.value.inactiveProjects} of ${inactive.value.totalProjects} Jira projects have had no activity in ${inactive.value.thresholdDays}+ days${empty ? ` (${empty} have no issues at all)` : ''}${archivedP ? `, and ${archivedP} more ${archivedP === 1 ? 'is' : 'are'} already archived` : ''}`);
    }
    if (spaces?.value && spaces.severity !== 'unavailable') why.push(`${spaces.value.archived} of ${spaces.value.total} Confluence spaces are archived and ${spaces.value.personal} are personal spaces`);
    steps.push({
      title: 'Migration scope review',
      why: `${why.join('; ')}.`,
      actions: 'A scoping workshop with your stakeholders to agree what moves, what is archived, and what is left behind.',
      outcome: 'A smaller, agreed migration scope, which reduces effort, cost and risk.',
    });
  }

  const anon = byId['anonymous-permissions'];
  if (flagged(anon)) {
    steps.push({
      title: 'Anonymous access review',
      why: `${anon.value.anonymousSpaces} of ${anon.value.total} Confluence spaces can be read by anyone without logging in.`,
      actions: 'Go through each open space with its owner and decide whether it stays public, becomes login-only, or is left behind.',
      outcome: 'Nothing becomes public, or stops being public, in the cloud by accident.',
    });
  }

  const ubpFlagged = findings.filter((f) => isUbp(f) && flagged(f));
  if (ubpFlagged.length) {
    const ev = ubpFlagged.map((f) => {
      const v = f.value || {};
      const over = v.over ? `, projected ${pctOf(v.monthly, v.allowance)} of the allowance (about ${usd(v.cost)} a month over)` : '';
      switch (f.id) {
        case 'ubp-automation': return `${pctOf(v.errorSteps + v.noopSteps, v.steps)} of automation steps are charged for runs that failed or did nothing${over}`;
        case 'ubp-rovo': return `Rovo uses about ${v.monthly?.toLocaleString('en-US')} credits a month${over}${v.signals?.length ? `; ${v.signals[0]}` : ''}`;
        case 'ubp-assets': return `${v.objects?.toLocaleString('en-US')} Assets objects${v.allowance ? ` against a ${v.allowance.toLocaleString('en-US')} allowance` : ''}${v.monthsToAllowance != null ? `, reached ${v.monthsToAllowance < 1 ? 'within a month' : `in about ${v.monthsToAllowance} months`}` : ''}`;
        default: return f.summary;
      }
    });
    steps.push({
      title: 'Usage cost optimisation',
      why: `${ev.join('; ')}.`,
      actions: 'Fix or retire failing and no-op automation rules, narrow branches and scheduled scans, tune the busiest Rovo agents and chat habits, remove unused Assets types and imports, and set pay-as-you-go caps that match the plan.',
      outcome: 'A predictable monthly bill, with steps, credits and objects spent on work that matters, before and after the migration.',
    });
  }

  const jsmFlagged = findings.filter((f) => isJsm(f) && flagged(f));
  if (jsmFlagged.length) {
    const ev = jsmFlagged.map((f) => {
      const v = f.value || {};
      switch (f.id) {
        case 'jsm-request-types': return `${v.groupCount} needs offered through more than one request type`;
        case 'jsm-repeat-requests': return `${pctInt(v.share)} of requests repeat an earlier one`;
        case 'jsm-unclear-closures': return `${pctInt(v.share)} of closed requests have no clear outcome`;
        case 'jsm-portal-bypass': return `${pctInt(v.share)} of requests skip the portal`;
        case 'jsm-stale-work': return `${v.stale} open requests untouched for ${v.staleDays}+ days`;
        default: return f.summary;
      }
    });
    steps.push({
      title: 'Service desk optimisation',
      why: `${ev.join('; ')}.`,
      actions: 'Consolidate request types to one per need, require a clear resolution when closing, steer requests back to the portal, and triage the stale backlog, so only a clean, working service desk is migrated.',
      outcome: 'Customers find the right door first time, reporting can be trusted, and the migration carries less dead weight.',
    });
  }

  const incomplete = findings.filter((f) => f.severity === 'unavailable' || f.error);
  if (incomplete.length) {
    steps.push({
      title: 'Complete discovery with full admin access',
      why: `${incomplete.length} check${incomplete.length === 1 ? ' was' : 's were'} incomplete in this run (${incomplete.map((f) => f.title).join(', ')}).`,
      actions: 'Re-run discovery with a site-admin account (or a read-only database user with full schema access) to fill the gaps.',
      outcome: 'Every workstream above can be sized from complete evidence.',
    });
  }

  if (!steps.length) {
    steps.push({
      title: 'Migration planning',
      why: 'No significant clutter, risk or scope concerns were found in this run.',
      actions: 'Move straight to migration planning: target platform, timeline, test runs and cut-over.',
      outcome: 'A clear, low-risk migration plan.',
    });
  }
  return steps;
}

// ---------------------------------------------------------------------------------------------
// "Decisions we need from you" — derived from findings, worded as questions for the customer.
// Trusted markup (numbers + escaped strings only).
// ---------------------------------------------------------------------------------------------
export function buildDecisions(findings, pg = PAGE) {
  return buildDecisionItems(findings, pg).map((d) => d.text);
}

// The same decisions with the area each belongs to (shown under each row of the sign-off table).
export function buildDecisionItems(findings, pg = PAGE) {
  const byId = {};
  findings.forEach((f) => { byId[f.id] = f; });
  const ok = (f) => f && f.severity !== 'unavailable' && f.value;
  const out = [];
  const add = (area, text) => out.push({ area, text });

  const inactive = byId['inactive-projects'];
  if (ok(inactive) && inactive.value.inactiveProjects > 0) {
    add('Projects', `Which of the <strong>${num(inactive.value.inactiveProjects)} inactive ${plural(inactive.value.inactiveProjects, 'project')}</strong> still need to migrate`);
  }
  const cfa = byId['custom-field-analysis'];
  if (ok(cfa)) {
    const groups = cfa.value.groups || [];
    if (groups.some((g) => g.typeMatch === 'mixed')) add('Fields', `Which meaning to keep for each <strong>mixed-type duplicate field</strong> (page ${pg.duplicates})`);
    if (groups.some((g) => g.typeMatch === 'same')) add('Fields', 'Approval to merge the <strong>same-type duplicate fields</strong>');
    if (cfa.value.usageAssessed && cfa.value.likelyUnused > 0) {
      add('Fields', `Which of the <strong>${num(cfa.value.likelyUnused)} likely-unused ${plural(cfa.value.likelyUnused, 'field')}</strong> can be retired`);
    }
  }
  const apps = byId['installed-apps'];
  if (ok(apps)) {
    const n = (apps.value.totalApps ?? apps.value.apps?.length ?? 0) + (apps.value.confluenceApps?.length || 0);
    if (apps.value.scriptingApps?.length) add('Apps', `Who owns the <strong>scripts</strong> in ${esc(apps.value.scriptingApps.join(', '))}, so we can inventory them`);
    if (n > 0) add('Apps', `Whether the <strong>${num(n)} installed ${plural(n, 'app')}</strong> ${n === 1 ? 'is' : 'are'} still needed, or should be replaced`);
  }
  const anonD = byId['anonymous-permissions'];
  if (ok(anonD) && anonD.value.anonymousSpaces > 0) {
    add('Content', `Which of the <strong>${num(anonD.value.anonymousSpaces)} ${plural(anonD.value.anonymousSpaces, 'space')} open to anonymous visitors</strong> stay public`);
  }
  const spaces = byId['archived-personal-spaces'];
  if (ok(spaces) && (spaces.value.archived > 0 || spaces.value.personal > 0)) {
    add('Content', 'Whether <strong>archived and personal Confluence spaces</strong> are in scope');
  }
  // Generic, not scan-based: always asked (see twgPage).
  add('Connectors', `Which <strong>Teamwork Graph connectors</strong> are in use, and who owns each (page ${pg.twg ?? PAGE.twg})`);
  const rt = byId['jsm-request-types'];
  if (ok(rt) && flagged(rt)) add('Service desk', `Which of the <strong>overlapping request types</strong> to merge (page ${pg.jsm ?? PAGE.decisions})`);
  const stale = byId['jsm-stale-work'];
  if (ok(stale) && flagged(stale)) add('Service desk', `Who will triage the <strong>${num(stale.value.stale)} stale ${plural(stale.value.stale, 'request')}</strong> before the move`);
  const auto = byId['ubp-automation'];
  if (ok(auto) && auto.value.provided && (auto.value.errorSteps + auto.value.noopSteps) > 0 && flagged(auto)) {
    add('Usage', 'Which <strong>failing and no-op automation rules</strong> to fix or switch off');
  }
  if (UBP_IDS.some((id) => ok(byId[id]) && byId[id].value.over > 0)) {
    add('Usage', 'Whether to <strong>cap pay-as-you-go spend</strong> or buy a usage pack');
  }
  return out.slice(0, MAX_DECISIONS);
}

// ---------------------------------------------------------------------------------------------
// Brief lines per finding, for the cover scorecard and the Bottom Line rows:
//   big (headline number), cap (its caption), metric (mono one-liner), action ("→" line).
// Trusted markup: only numbers and escaped strings.
// ---------------------------------------------------------------------------------------------
const BRIEF = {
  'custom-field-volume': (v) => ({ big: num(v.customFieldCount), cap: 'custom fields', metric: `${num(v.customFieldCount)} fields` }),
  'custom-field-analysis': (v) => (v.usageAssessed && v.clutter
    ? { big: num(v.clutter), cap: `fields (${pct(v.clutter, v.total)}) look unused or redundant`, metric: `${num(v.clutter)} unused or redundant` }
    : { big: num(v.redundant), cap: `redundant fields (${pct(v.redundant, v.total)})`, metric: `${num(v.redundant)} redundant` }),
  'workflow-custom-fields': (v) => ({ big: num(v.workflowsWithCustomFields), cap: `of ${num(v.totalWorkflows)} workflows`, metric: `${num(v.workflowsWithCustomFields)} of ${num(v.totalWorkflows)}` }),
  'installed-apps': (v) => {
    const n = v.totalApps ?? v.apps?.length ?? 0;
    const c = v.confluenceApps?.length || 0;
    const sc = v.scriptingApps?.length || 0;
    const all = n + c;
    const cap = c ? `apps across Jira and Confluence${sc ? `, ${sc} with scripts` : ''}` : (sc ? `apps, ${sc} with scripts` : 'customer-installed apps');
    const metric = c
      ? [`${num(n)} Jira`, `${num(c)} Confluence`, ...(sc ? [`${num(sc)} with scripts`] : [])].join(' · ')
      : [`${num(n)} ${plural(n, 'app')}`, ...(sc ? [`${num(sc)} with scripts`] : [])].join(' · ');
    return { big: num(all), cap, metric };
  },
  'archived-personal-spaces': (v) => ({ big: num((v.archived || 0) + (v.personal || 0)), cap: `of ${num(v.total)} Confluence spaces`, metric: `${num(v.archived)} + ${num(v.personal)}` }),
  'anonymous-permissions': (v) => ({ big: num(v.anonymousSpaces), cap: `of ${num(v.total)} Confluence spaces open to anyone`, metric: `${num(v.anonymousSpaces)} anonymous` }),
  'inactive-projects': (v) => ({ big: num(v.inactiveProjects), cap: `of ${num(v.totalProjects)} idle ${num(v.thresholdDays)}+ days`, metric: `${num(v.inactiveProjects)} of ${num(v.totalProjects)}` }),
  'jsm-request-types': (v) => ({ big: num(v.groupCount), cap: 'needs with 2+ request types', metric: `${num(v.groupCount)} overlapping` }),
  'jsm-repeat-requests': (v) => ({ big: pctInt(v.share), cap: 'of requests are repeats', metric: `${pctInt(v.share)} repeats` }),
  'jsm-unclear-closures': (v) => ({ big: pctInt(v.share), cap: 'of closures have no clear outcome', metric: `${pctInt(v.share)} unclear` }),
  'jsm-portal-bypass': (v) => ({ big: pctInt(v.share), cap: `of requests skip the portal${v.approximate ? ' (approx.)' : ''}`, metric: `${pctInt(v.share)} off-portal` }),
  'jsm-stale-work': (v) => ({ big: num(v.stale), cap: `open requests idle ${num(v.staleDays)}+ days`, metric: `${num(v.stale)} stale` }),
  'ubp-automation': (v) => ({ big: num(v.monthly), cap: `automation steps a month${v.allowance ? ` (${hpct(v.monthly, v.allowance)} of allowance)` : ''}`, metric: `${num(v.monthly)} steps/mo` }),
  'ubp-rovo': (v) => ({ big: num(v.monthly), cap: `Rovo credits a month${v.allowance ? ` (${hpct(v.monthly, v.allowance)} of allowance)` : ''}`, metric: `${num(v.monthly)} credits/mo` }),
  'ubp-assets': (v) => ({ big: num(v.objects), cap: `Assets objects${v.allowance ? ` of ${num(v.allowance)} allowed` : ''}`, metric: `${num(v.objects)} objects` }),
};

const ACTION = {
  'custom-field-volume': (f) => (flagged(f) ? 'Confirm which fields are actively needed before consolidating.' : 'Context only; judged by the duplicate and unused-field analysis.'),
  'custom-field-analysis': (f) => ((f.value?.duplicateGroupCount ?? f.value?.groups?.length) ? 'Merge same-type duplicates; decide mixed-type ones.' : 'No duplicate names found.'),
  'workflow-custom-fields': () => 'Treat as a starting point; app rules may be missed.',
  'installed-apps': (f) => (f.value?.scriptingApps?.length ? 'Inventory the scripts; confirm each app is still needed.' : 'Confirm each is needed, or plan a replacement.'),
  'archived-personal-spaces': () => 'Decide whether they are in scope.',
  'inactive-projects': (f) => (f.value?.inactiveProjects ? 'Confirm which still need to move.' : 'Every project is active.'),
  'anonymous-permissions': (f) => (f.value?.anonymousSpaces ? 'Decide which spaces stay open to anyone.' : 'No space is open to anonymous visitors.'),
  'jsm-request-types': () => 'Consolidate to one request type per need.',
  'jsm-repeat-requests': () => 'Review the most-repeated requests.',
  'jsm-unclear-closures': () => 'Require a resolution on every closing transition.',
  'jsm-portal-bypass': () => 'Steer the main channels back to the portal.',
  'jsm-stale-work': () => 'Triage the stale backlog before the move.',
  'ubp-automation': (f) => (f.value?.errorSteps + f.value?.noopSteps
    ? `${hpct(f.value.errorSteps + f.value.noopSteps, f.value.steps)} of steps are charged for failing or no-op runs; fix or retire those rules.`
    : 'Keep an eye on the busiest rules as usage grows.'),
  'ubp-rovo': (f) => (f.value?.signals?.length ? `Tune spend: ${f.value.signals[0]}.` : 'Set a pay-as-you-go cap to keep the bill predictable.'),
  'ubp-assets': (f) => (f.value?.emptyTypes ? `Remove the ${f.value.emptyTypes} unused object types; limit imports to what's used.` : 'Keep imports and Discovery scoped to what’s used.'),
};

export function brief(f) {
  if (f.severity === 'unavailable' || !f.value) {
    return { big: '—', cap: 'not assessed', metric: 'not assessed', action: f.error ? esc(truncate(f.error, 160)) : 'Couldn’t be checked in this scan.' };
  }
  const b = BRIEF[f.id]?.(f.value) || { big: '—', cap: '', metric: esc(truncate(f.summary, 60)) };
  return { ...b, action: ACTION[f.id] ? ACTION[f.id](f) : esc(f.recommendation || '') };
}

// Findings in report order: critical, warning, not assessed, for awareness (stable within a level).
const bySeverity = (findings) => findings
  .map((f, i) => ({ f, i }))
  .sort((a, b) => (SEVERITY_RANK[b.f.severity] ?? 0) - (SEVERITY_RANK[a.f.severity] ?? 0) || a.i - b.i)
  .map((x) => x.f);

const cap1 = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// "Six findings, one critical." / "Four findings, two to review." / "Six findings, nothing urgent."
export function scorecardHeadline(findings) {
  const n = findings.length;
  const crit = findings.filter((f) => f.severity === 'critical').length;
  const warn = findings.filter((f) => f.severity === 'warning').length;
  const tail = crit ? `${countWord(crit).toLowerCase()} critical` : warn ? `${countWord(warn).toLowerCase()} to review` : 'nothing urgent';
  return `${countWord(n)} ${plural(n, 'finding')}, ${tail}.`;
}

// The Bottom Line's opening paragraph. Assembled from the findings; deliberately makes no claim a
// scan can't support (e.g. "your instance is migratable").
export function verdict(findings) {
  const concerns = findings.filter(flagged);
  if (!concerns.length) return 'Nothing in this scan needs action before we plan the move. The findings below are context for planning.';
  const crit = concerns.filter((f) => f.severity === 'critical').length;
  const n = concerns.length;
  return `${countWord(n)} ${plural(n, 'finding needs', 'findings need')} attention before we plan the move${crit ? `, ${crit === n ? (n === 1 ? 'and it is' : 'all') : countWord(crit).toLowerCase()} critical` : ''}. Addressing ${n === 1 ? 'it' : 'them'} first will make the move faster, cheaper and cleaner.`;
}

// Key takeaway for the summary page: the areas that need attention, as one instruction.
function summaryTakeaway(findings) {
  const areas = [];
  const has = (...ids) => findings.some((f) => ids.includes(f.id) && flagged(f));
  if (has('custom-field-volume', 'custom-field-analysis')) areas.push('clean up fields');
  if (has('inactive-projects', 'archived-personal-spaces')) areas.push('agree scope');
  if (has('anonymous-permissions')) areas.push('decide on anonymous access');
  if (has('installed-apps')) areas.push('review apps and scripts');
  if (findings.some((f) => isJsm(f) && flagged(f))) areas.push('tidy the service desk');
  if (!areas.length) return 'Nothing needs action before planning; the rest is context.';
  const list = areas.length === 1 ? areas[0] : `${areas.slice(0, -1).join(', ')} and ${areas.at(-1)}`;
  return `${cap1(list)} before we plan the move.`;
}

// ---------------------------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------------------------
const MAX_SCORE_ROWS = 7;
const MAX_BOTTOM_ROWS = 7;

// Splits findings (already in report order) into the rows shown and the rest, keeping the installed
// apps finding among the shown rows whatever its severity: it is usually "info", which would
// otherwise sort it into the overflow on a busy report. The last shown row makes way for it.
export function pinApps(ordered, max) {
  const shown = ordered.slice(0, max);
  const rest = ordered.slice(max);
  const i = rest.findIndex((f) => f.id === 'installed-apps' && f.severity !== 'unavailable');
  if (i === -1) return { shown, rest };
  const [pinned] = rest.splice(i, 1);
  const bumped = shown.pop();
  shown.push(pinned);
  if (bumped) rest.unshift(bumped);
  return { shown, rest };
}

function coverPage(ctx) {
  const { findings, preparedFor, hasJsm } = ctx;
  const ordered = bySeverity(findings);
  const { shown: scoreShown, rest: scoreRest } = pinApps(ordered, MAX_SCORE_ROWS);
  const rows = scoreShown.map((f) => `<div class="adr-score">${sevMark(f.severity)}<p class="t">${esc(nameOf(f))}</p><p class="m">${brief(f).metric}</p></div>`).join('');
  const more = scoreRest.length ? `<div class="adr-score-more">+ ${scoreRest.length} more on page ${ctx.pg.summary}</div>` : '';
  const spaces = ctx.byId['archived-personal-spaces'];
  const hasConfluence = !ctx.noConfluence && ((spaces && spaces.severity !== 'unavailable') || (ctx.confluenceStats && !ctx.confluenceStats.error));
  const scope = ['Jira', ...(hasConfluence ? ['Confluence'] : []), ...(hasJsm ? ['JSM'] : []), ...(ctx.hasUbp ? ['Usage'] : [])].join(' · ');
  const meta = [
    ...(preparedFor ? [['Prepared for', preparedFor]] : []),
    ['Site', ctx.site], ['Scan date', ctx.shortDate], ['Scope', scope], ['Prepared by', 'Alluvium'],
  ];
  return `<section class="adr-page adr-cover" data-page="1">
  <div class="adr-cover-l">
    <div class="ring r1"></div><div class="ring r2"></div>
    <img src="${LOGO_ON_DARK}" alt="Alluvium">
    <div class="hero">
      <p class="eyebrow">Atlassian migration · Discovery</p>
      <h1>Instance Discovery <em>Report</em></h1>
      <div class="bar"></div>
      <p class="lede">A plain-language read of your Atlassian instance: what will shape the cost and effort of your migration, and the decisions we need from you.</p>
    </div>
    <div class="meta">${meta.map(([k, v]) => `<div><p class="k">${k}</p><p class="v">${breakable(v)}</p></div>`).join('')}</div>
  </div>
  <div class="adr-cover-r">
    <p class="k">Readiness scorecard</p>
    <p class="head">${esc(scorecardHeadline(findings))}</p>
    <div>${rows}${more}</div>
    <div class="adr-legend">
      <div class="row">${sevMark('critical').replace(/<span class="lbl">[^<]*<\/span>/, '')}Act before planning</div>
      <div class="row">${sevMark('warning').replace(/<span class="lbl">[^<]*<\/span>/, '')}Decide or clean up</div>
      <div class="row">${sevMark('info').replace(/<span class="lbl">[^<]*<\/span>/, '')}Context only</div>
    </div>
  </div>
</section>`;
}

function summaryPage(ctx) {
  const ordered = bySeverity(ctx.findings);
  const { shown, rest } = pinApps(ordered, MAX_BOTTOM_ROWS);
  const rows = shown.map((f) => {
    const b = brief(f);
    return `<div class="adr-row">
      <div><p class="big c-${esc(f.severity)}">${b.big}</p><p class="cap">${b.cap}</p></div>
      <div class="body">${sevMark(f.severity)}<p class="t">${esc(nameOf(f))}</p><p class="a"><span class="adr-arrow">→</span> ${b.action}</p></div>
    </div>`;
  }).join('');
  const also = rest.length
    ? `<p class="adr-note"><strong>Also reviewed:</strong> ${rest.map((f) => `${esc(nameOf(f))} (${esc(SEVERITY_LABEL[f.severity])})`).join(' · ')}. See pages ${ctx.pg.other}–${ctx.pg.decisions - 1}.</p>`
    : '';
  return page(ctx, ctx.pg.summary, { section: 'Summary', takeaway: summaryTakeaway(ctx.findings) },
    `${intro('The <em>Bottom Line</em>', esc(verdict(ctx.findings)))}<div class="adr-rows">${rows}</div>${also}`);
}

// What We Recommend shows every workstream in full (Why, What we'll do, Outcome) and never shortens
// text: workstreams that don't fit continue on further pages. Heights are estimated from word
// wrapping, conservatively, because the PDF export renders text slightly wider than the browser.
const STEP_CHARS_PER_LINE = 62;   // 13px Montserrat in the ~488px step body
const STEP_LINE_PX = 19.5;
const REC_FIRST_PX = 820;         // list height on the first page (title + intro + call-out reserved)
const REC_NEXT_PX = 880;          // on a continuation page (shorter heading)

export function wrapLines(text, perLine) {
  let lines = 1;
  let used = 0;
  for (const w of String(text ?? '').split(/\s+/)) {
    if (!w) continue;
    if (used && used + 1 + w.length > perLine) { lines++; used = 0; }
    if (w.length > perLine) { lines += Math.ceil(w.length / perLine) - 1; used = w.length % perLine || perLine; }
    else used += used ? w.length + 1 : w.length;
  }
  return lines;
}

function stepHeight(s) {
  const rows = [`Why. ${s.why}`, `What we'll do. ${s.actions}`, `Outcome. ${s.outcome}`];
  return 28 /* padding */ + 26 /* title */ + rows.reduce((h, r) => h + wrapLines(r, STEP_CHARS_PER_LINE) * STEP_LINE_PX + 4, 0) + 1;
}

// Splits workstreams into pages; every page gets at least one, so nothing is ever dropped.
export function paginateSteps(steps, firstBudget = REC_FIRST_PX, nextBudget = REC_NEXT_PX) {
  const pages = [[]];
  let used = 0;
  for (const step of steps) {
    const h = stepHeight(step);
    const budget = pages.length === 1 ? firstBudget : nextBudget;
    if (pages.at(-1).length && used + h > budget) { pages.push([]); used = 0; }
    pages.at(-1).push(step);
    used += h;
  }
  return pages;
}

function nextStepsPages(ctx) {
  const chunks = ctx.recChunks;
  const all = chunks.flat();
  const real = all.filter((s) => s.title !== 'Migration planning').length;
  const takeaway = real
    ? `${countWord(real)} ${plural(real, 'piece')} of work make the move faster, cheaper and lower-risk.`
    : 'No clean-up needed first: go straight to planning.';
  let index = 0;
  return chunks.map((chunk, p) => {
    const items = chunk.map((s) => `<li class="adr-step">
      <p class="n">${++index}</p>
      <div class="body">
        <p class="t">${esc(s.title)}</p>
        <p class="r"><strong>Why. </strong>${esc(s.why)}</p>
        <p class="r"><strong>What we’ll do. </strong>${esc(s.actions)}</p>
        <p class="r"><strong>Outcome. </strong>${esc(s.outcome)}</p>
      </div>
    </li>`).join('');
    const first = p === 0;
    const last = p === chunks.length - 1;
    const n = first ? ctx.pg.nextSteps : ctx.pg[`nextSteps${p + 1}`];
    const head = first
      ? intro('What We <em>Recommend</em>', `The work that will make your migration faster, cheaper and lower-risk, in priority order.${chunks.length > 1 ? ' Continued overleaf.' : ''}`)
      : intro('What We <em>Recommend</em>, continued', '');
    return page(ctx, n, { section: 'Recommended next steps', takeaway }, `${head}
    <ol class="adr-steps" start="${index - chunk.length + 1}">${items}</ol>
    ${last ? `<div class="adr-callout"><strong>Alluvium can scope these as a Statement of Work.</strong> Your answers on page ${ctx.pg.decisions} let us size each one accurately.</div>` : ''}`, 'tight');
  });
}

function jiraPage(ctx) {
  const s = ctx.jiraStats;
  const head = intro('Your Jira Setup, <em>by the Numbers</em>', 'Configuration, not issue volume, drives migration effort. Every scheme, screen and workflow below has to be rebuilt or mapped and then tested.');
  if (!s || s.error) {
    return page(ctx, ctx.pg.jira, { section: 'Jira configuration', takeaway: 'Configuration counts weren’t available for this scan.' },
      `${head}<div class="adr-empty">Jira configuration counts weren't available for this scan${s?.error ? `: ${esc(truncate(s.error, 300))}` : '.'}</div>`);
  }
  const ratio = (a, b) => (typeof a === 'number' && typeof b === 'number' && b > 0 ? String(+(a / b).toFixed(1)) : null);
  const wpp = ratio(s.workflowCount, s.projectCount);
  const spp = ratio(s.screenCount, s.projectCount);
  const takeaway = wpp && spp
    ? `${wpp} workflows and ${spp} screens for every project: a lot to rebuild and test.`
    : `${num(s.projectCount)} projects’ worth of configuration to rebuild and test.`;
  const isCloud = s.type === 'Cloud';
  const tile = ([label, v, cls = '']) => `<div class="adr-tile ${cls}"><p class="l">${label}</p><p class="v">${num(v)}</p></div>`;
  const group = (title, hint, tiles) => `<div class="adr-group"><div class="adr-group-h"><h2 class="adr-h2">${title}</h2><p>${hint}</p></div><div class="adr-tiles">${tiles.map(tile).join('')}</div></div>`;
  return page(ctx, ctx.pg.jira, { section: 'Jira configuration', takeaway }, `${head}
    ${group('Projects and work types', 'What exists before data moves', [['Projects', s.projectCount, 'dark wide'], ['Issue types', s.issueTypeCount], ['Issue type schemes', s.issueTypeSchemeCount]])}
    ${group('Workflows and statuses', 'How work moves', [['Workflows', s.workflowCount, 'dark wide'], ['Workflow schemes', s.workflowSchemeCount], ['Statuses', s.statusCount]])}
    ${group('Fields and screens', 'The largest surface to verify', [['Screens', s.screenCount, 'dark wide'], [isCloud ? 'Fields' : 'Custom fields', s.fieldCount], ['Screen schemes', s.screenSchemeCount],
      ['Issue type screen schemes', s.issueTypeScreenSchemeCount, 'wide'], ['Field config schemes', s.fieldConfigurationSchemeCount], ['Priorities', s.priorityCount]])}
    ${group('Access and notifications', 'Who sees what, who gets told', [['Permission schemes', s.permissionSchemeCount, 'wide'], ['Notification schemes', s.notificationSchemeCount], ['Security schemes', s.issueSecuritySchemeCount]])}`);
}

function fieldsPage(ctx) {
  const f = ctx.byId['custom-field-analysis'];
  const head = intro('Where the <em>Custom Fields</em> Go', 'Every custom field is mapped, migrated and checked on each screen and report that uses it. Fewer fields means a faster, cheaper move.');
  if (!f || f.severity === 'unavailable' || !f.value) {
    return page(ctx, ctx.pg.fields, { section: 'Custom fields', takeaway: 'Custom field analysis couldn’t be completed.' },
      `${head}<div class="adr-empty">Custom field analysis couldn't be completed in this scan.${f?.error ? ` ${esc(truncate(f.error, 300))}` : ''}</div>`);
  }
  const a = f.value;
  const u = a.usage;
  const frow = (v, label, color) => `<div class="adr-frow"><p class="v">${num(v)}</p><div><div class="track"><div class="fill" style="width:${a.total ? Math.min(100, (v / a.total) * 100).toFixed(1) : 0}%; background:${color}"></div></div><p class="l">${label}</p></div></div>`;
  const funnel = [
    frow(a.total, 'custom fields today', 'var(--navy)'),
    frow(a.distinctNames, 'distinct names', 'var(--navy2)'),
    frow(a.fieldsInGroups, 'fields share a name with another', 'var(--teal)'),
    frow(a.redundant, 'redundant: removable by merging', 'var(--amber)'),
    ...(a.usageAssessed ? [frow(a.clutter, 'likely unused or redundant, each counted once', 'var(--sev-critical)')] : []),
  ].join('');

  const hyg = u
    ? [[u.notOnAnyScreen, 'on no screen', u.notOnAnyScreen ? 'Nobody can see or edit them' : 'All appear on a screen'],
       [u.noContexts, 'in no context', u.noContexts ? 'Not configured for any project' : 'All are configured somewhere'],
       [u.stale, 'idle 365+ days', `Usage date known for ${num(u.usageKnown)} of ${num(u.total)}`]]
      .map(([v, t, s2]) => `<div><p class="v">${num(v)}</p><p class="t">${t}</p><p class="s">${s2}</p></div>`).join('')
    : '<div class="wide"><p class="t">Usage not available</p><p class="s">Screens, contexts and last-change dates weren’t available for this scan, so a usage review will confirm which fields are still needed.</p></div>';

  const byType = a.byType || [];
  const top = byType.slice(0, MAX_TYPE_ROWS);
  const rest = byType.slice(MAX_TYPE_ROWS);
  const bars = top.map((t) => ({ type: t.type, count: t.count, other: false }));
  if (rest.length) bars.push({ type: `other (${rest.length})`, count: rest.reduce((n, t) => n + t.count, 0), other: true });
  const max = Math.max(1, ...bars.map((b) => b.count));
  const chart = bars.map((b) => `<div class="col"><p class="c">${num(b.count)}</p><div class="area"><div class="barv${b.other ? ' other' : ''}" style="height:${((b.count / max) * 100).toFixed(1)}%"></div></div><div class="lab"><span>${esc(truncate(b.type, 18))}</span></div></div>`).join('');

  const takeaway = a.redundant
    ? `${num(a.redundant)} ${plural(a.redundant, 'field')} can go by merging alone, with no change to how people work.`
    : a.usageAssessed && a.clutter ? `${num(a.clutter)} fields look unused: candidates to retire.` : 'No duplicate field names: a clean starting point.';
  return page(ctx, ctx.pg.fields, { section: 'Custom fields', takeaway }, `${head}
    <div class="adr-group" style="gap:12px"><p class="adr-label">From total to removable</p><div class="adr-funnel">${funnel}</div></div>
    <div class="adr-hr"></div>
    <div class="adr-group" style="gap:10px"><p class="adr-label">Field hygiene</p><div class="adr-hyg">${hyg}</div></div>
    <div class="adr-hr"></div>
    <div class="adr-group" style="gap:10px"><p class="adr-label">Custom fields by type</p><div class="adr-chart">${chart}</div></div>
    ${errorLine(f)}`, 'tight');
}

// ---- Duplicates: one full-width table, filled to a height budget (names and types wrap in full).
export function estimateLines(items, perLine) {
  let lines = 1;
  let used = 0;
  for (const raw of items) {
    const item = String(raw);
    const len = item.length + (used ? 2 : 0); // ", " separator
    if (used && used + len > perLine) { lines++; used = 0; }
    if (item.length > perLine) { lines += Math.ceil(item.length / perLine) - 1; used = item.length % perLine || perLine; }
    else used += used ? len : item.length;
  }
  return lines;
}

const dupTypes = (g) => (g.types && g.types.length ? g.types : ['unknown']);

function dupRowHeight(g, cols) {
  const nameLines = estimateLines(String(g.name).split(/(?<= )/), cols.nameChars);
  const typeLines = estimateLines(dupTypes(g), cols.typeChars);
  return 9 + Math.max(nameLines * 17, typeLines * 15.6, 22);
}

// The leading rows of `groups` that fit in `budget` px, and the height they use.
export function fitDupRows(groups, budget, cols) {
  const rows = [];
  let used = 0;
  for (const g of groups) {
    const h = dupRowHeight(g, cols);
    if (used + h > budget) break;
    rows.push(g);
    used += h;
  }
  return { rows, used };
}

// Column geometry of the full-width table (main column ≈ 542 px): chars per line ≈ usable width /
// average glyph width (13px bold sans ≈ 8.4px, 12px mono ≈ 7.6px), kept conservative because the
// PDF export renders text slightly wider than the browser does.
const DUP_COLS = { nameChars: 19, typeChars: 25 };
const DUP_ROWS_BUDGET_PX = 790;
const ACTION_PILL = { mixed: ['decide', 'Decide'], same: ['merge', 'Merge'], unknown: ['check', 'Check'] };

function duplicatesPage(ctx) {
  const f = ctx.byId['custom-field-analysis'];
  const section = 'Duplicate fields';
  if (!f || f.severity === 'unavailable' || !f.value) {
    return page(ctx, ctx.pg.duplicates, { section, takeaway: 'Duplicate detection couldn’t be completed.' },
      `${intro('<em>Duplicate</em> Field Names', '')}<div class="adr-empty">Duplicate detection couldn't be completed in this scan.</div>`);
  }
  const all = f.value.groups || [];
  const total = f.value.duplicateGroupCount ?? all.length;
  if (!total) {
    return page(ctx, ctx.pg.duplicates, { section, takeaway: 'Every custom field has a unique name.' },
      `${intro('<em>Duplicate</em> Field Names', '')}<div class="adr-empty">No duplicate field names found. Every custom field has a unique name.</div>`);
  }
  const mixed = all.filter((g) => g.typeMatch === 'mixed');
  const unknown = all.filter((g) => g.typeMatch === 'unknown');
  const same = all.filter((g) => g.typeMatch === 'same');
  const { rows } = fitDupRows([...mixed, ...unknown, ...same], DUP_ROWS_BUDGET_PX, DUP_COLS);
  const body = rows.map((g) => {
    const [cls, label] = ACTION_PILL[g.typeMatch] || ACTION_PILL.unknown;
    return `<tr><td class="name">${esc(g.name)}</td><td class="cnt r">${num(g.count)}</td><td class="types">${esc(dupTypes(g).join(', '))}</td><td class="r"><span class="adr-pill ${cls}">${label}</span></td></tr>`;
  }).join('');
  const lede = `Fields sharing a name, ignoring case and spaces. <strong>Decide</strong>: same name, different types, so you choose which meaning to keep. <strong>Merge</strong>: same name and type, usually safe to combine.${unknown.length ? ' <strong>Check</strong>: we couldn’t read every field’s type.' : ''}`;
  const note = rows.length < total
    ? `${num(rows.length)} of ${num(total)} duplicate groups shown. The other ${num(total - rows.length)} are in the full field list, available on request.`
    : `All ${num(total)} duplicate ${plural(total, 'group')} shown.`;
  const takeaway = `${num(mixed.length)} ${plural(mixed.length, 'name needs', 'names need')} your call. ${num(same.length)} ${same.length === 1 ? 'is' : 'are'} ready to merge.`;
  return page(ctx, ctx.pg.duplicates, { section, takeaway }, `${intro('<em>Duplicate</em> Field Names', lede)}
    <table class="adr-dups"><colgroup><col><col style="width:62px"><col style="width:38%"><col style="width:82px"></colgroup>
      <thead><tr><th>Field name</th><th class="r">Copies</th><th>Types</th><th class="r">Action</th></tr></thead>
      <tbody>${body}</tbody></table>
    <p class="adr-note">${note}</p>`);
}

function otherPage(ctx) {
  const { byId, confluenceStats } = ctx;
  const card = (f, title, inner, label, cls = '') => `<div class="adr-card${cls ? ` ${cls}` : ''}">${sevMark(f ? f.severity : 'unavailable', label)}<h2 class="adr-h2">${title}</h2>${inner}</div>`;
  const notRun = (f) => `<p class="adr-small">Couldn't be checked in this scan.</p>${errorLine(f)}`;
  const stat = (v, l) => `<div class="stat"><p class="v">${num(v)}</p><p class="l">${l}</p></div>`;

  const inactive = byId['inactive-projects'];
  let inactiveHtml = notRun(inactive);
  if (inactive && inactive.severity !== 'unavailable' && inactive.value) {
    const { totalProjects = 0, inactiveProjects = 0, thresholdDays = 180 } = inactive.value;
    const w = totalProjects ? (inactiveProjects / totalProjects) * 100 : 0;
    inactiveHtml = `${stat(inactiveProjects, `of ${num(totalProjects)} projects`)}
      <div class="adr-split"><div class="bar"><div class="a warn" style="width:${w.toFixed(1)}%"></div><div class="b light"></div></div>
        <div class="legend"><span><strong>${num(inactiveProjects)}</strong> inactive</span><span><strong>${num(totalProjects - inactiveProjects)}</strong> active</span></div></div>
      <p class="adr-small">No issue activity in ${num(thresholdDays)}+ days. Candidates to archive or leave out once you confirm.${inactive.value.emptyProjects ? ` ${num(inactive.value.emptyProjects)} ${inactive.value.emptyProjects === 1 ? 'has' : 'have'} no issues at all.` : ''}${inactive.value.archivedProjects ? ` ${num(inactive.value.archivedProjects)} more ${inactive.value.archivedProjects === 1 ? 'is' : 'are'} already archived.` : ''}</p>`;
  }

  const spaces = byId['archived-personal-spaces'];
  const anonF = byId['anonymous-permissions'];
  const anonLine = anonF && anonF.severity !== 'unavailable' && anonF.value?.anonymousSpaces
    ? ` <strong>${num(anonF.value.anonymousSpaces)}</strong> ${anonF.value.anonymousSpaces === 1 ? 'space is' : 'spaces are'} open to anonymous visitors.`
    : '';
  let spacesHtml = ctx.noConfluence
    ? '<p class="adr-small">No Confluence on this site, so it isn’t part of this migration.</p>'
    : notRun(spaces);
  if (spaces && spaces.severity !== 'unavailable' && spaces.value) {
    const { total = 0, archived = 0, personal = 0 } = spaces.value;
    const active = Math.max(0, total - archived);
    const global = confluenceStats && !confluenceStats.error ? confluenceStats.global : null;
    spacesHtml = `${stat(total, 'spaces in total')}
      <div class="adr-split"><div class="bar"><div class="a" style="width:${(total ? (active / total) * 100 : 0).toFixed(1)}%"></div><div class="b"></div></div>
        <div class="legend"><span><strong>${num(active)}</strong> active</span><span><strong>${num(archived)}</strong> archived</span></div>
        <div class="legend" style="justify-content:flex-start; gap:16px">${global != null ? `<span><strong>${num(global)}</strong> global</span>` : ''}<span><strong>${num(personal)}</strong> personal</span></div></div>
      <p class="adr-small">Archived spaces are usually safe to leave out or move last. Personal spaces are often kept only by their owner.${anonLine}</p>`;
  }

  const apps = byId['installed-apps'];
  let appsHtml = notRun(apps);
  let appTotal = 0;
  if (apps && apps.severity !== 'unavailable' && apps.value) {
    const jiraList = apps.value.apps || [];
    const confList = apps.value.confluenceApps || [];
    const scripting = new Set(apps.value.scriptingApps || []);
    appTotal = (apps.value.totalApps ?? jiraList.length) + confList.length;
    const item = (x) => `<li><span>${esc(trimWords(x, 26))}</span>${scripting.has(x) ? '<span class="tag">Scripts</span>' : ''}</li>`;
    const column = (title, names, max) => `<div>${title ? `<h3>${title}</h3>` : ''}${names.length
      ? `<ul class="adr-dots">${names.slice(0, max).map(item).join('')}${names.length > max ? `<li><span>and ${num(names.length - max)} more</span></li>` : ''}</ul>`
      : '<p class="adr-small">None found.</p>'}</div>`;
    // Jira and Confluence side by side; with Jira only, the one list is split across two columns.
    const columns = confList.length
      ? column('Jira', jiraList, 6) + column('Confluence', confList, 6)
      : column('', jiraList.slice(0, Math.ceil(Math.min(jiraList.length, 12) / 2)), 6)
        + column('', jiraList.slice(Math.ceil(Math.min(jiraList.length, 12) / 2), 12), 6).replace('</ul></div>', `${jiraList.length > 12 ? `<li><span>and ${num(jiraList.length - 12)} more</span></li>` : ''}</ul></div>`);
    const nScripts = scripting.size;
    appsHtml = `${stat(appTotal, `customer-installed ${plural(appTotal, 'app')}${confList.length ? ` (${num(jiraList.length)} Jira, ${num(confList.length)} Confluence)` : ''}${nScripts ? `, ${num(nScripts)} with scripts` : ''}`)}
      ${appTotal ? `<div class="adr-apps">${columns}</div>` : ''}
      ${ctx.sourceType === 'Data Center' ? '<p class="adr-small">Data Center has no installed-apps list we can read directly, so these are approximate, shown by plugin key.</p>' : ''}${errorLine(apps)}`;
  }

  const wf = byId['workflow-custom-fields'];
  let wfHtml = notRun(wf);
  if (wf && wf.severity !== 'unavailable' && wf.value) {
    const n = wf.value.workflowsWithCustomFields;
    const names = (wf.value.details || []).slice(0, 3).map((d) => `<li><span>${esc(truncate(d.name, 120))}</span></li>`).join('');
    const more = (wf.value.details?.length || 0) > 3 ? `<li><span>and ${num(wf.value.details.length - 3)} more</span></li>` : '';
    wfHtml = `${stat(n, `of ${num(wf.value.totalWorkflows)} workflows`)}${names ? `<ul class="adr-dots">${names}${more}</ul>` : ''}
      <p class="adr-small">${n ? 'These read or update custom fields, so those fields must exist on the target.' : 'None reference a custom field in their rules.'} This is a best-effort scan that can miss app-provided rules, so we treat it as a starting point.</p>`;
  }

  const scopeHeavy = (inactive?.value?.inactiveProjects || 0) > 0 || (spaces?.value?.archived || 0) + (spaces?.value?.personal || 0) > 0;
  const scopeNote = scopeHeavy ? 'Idle projects and spaces are where the easy savings are.' : 'No scope surprises here.';
  const takeaway = appTotal ? `${num(appTotal)} installed ${plural(appTotal, 'app')} to check for a target equivalent. ${scopeNote}` : (scopeHeavy ? 'Scope is where the easy savings are: idle projects and spaces.' : 'Context for planning; no scope surprises here.');
  return page(ctx, ctx.pg.other, { section: 'Workflows, apps and content', takeaway },
    `${intro('<em>Beyond</em> the Fields', 'Your installed apps first, then three more things that will shape scope and planning.')}
    <div class="adr-cards">${card(apps, 'Installed apps and plugins', appsHtml, undefined, 'wide')}${card(inactive, 'Inactive Jira projects', inactiveHtml)}${card(spaces, 'Confluence spaces', spacesHtml, ctx.noConfluence && !spaces ? 'Not applicable' : undefined)}${card(wf, 'Workflow references', wfHtml)}</div>`);
}

// Teamwork Graph: general guidance only. Nothing here comes from the scan (no query is made against
// Teamwork Graph or the customer's connectors), and the page says so first. The text is kept to
// what Atlassian documents (connector types, where the Connectors page is) and carries no dates,
// prices or version numbers, which Atlassian's own pages disagree on. All static text.
function twgPage(ctx) {
  const types = [
    ['Synced, organisation level', 'Yes', 'Who owns the service or admin account it runs on?'],
    ['Synced, user level', 'No', 'Which people connected their own accounts?'],
    ['Direct', 'Yes', 'Which tool is it, and who owns it?'],
    ['Smart Link', 'No', 'Nothing to configure; note it exists.'],
  ];
  const rows = types.map(([t, admin, ask]) => `<tr><td class="name">${t}</td><td>${admin}</td><td>${ask}</td></tr>`).join('');
  const usageRef = ctx.hasUbp ? ` The usage page (page ${ctx.pg.ubp}) shows what your exports say.` : '';
  return page(ctx, ctx.pg.twg, { section: 'Teamwork Graph', takeaway: 'Not scanned: connectors need a manual check.' },
    `${intro('Teamwork <em>Graph</em>', 'General guidance on the layer behind Rovo. It is here because it can affect a migration, not because the scan found anything.')}
    <div class="adr-callout"><strong>Not scanned.</strong> This scan did not query Teamwork Graph or your connectors, so nothing on this page describes your instance.</div>
    <div class="adr-cards">
      <div class="adr-card"><h2 class="adr-h2">What it is</h2>
        <p class="adr-small">Teamwork Graph is the data layer behind Rovo. It links people, work and content across Atlassian products and, through connectors, tools from other vendors.</p>
        <p class="adr-small">Rovo search, chat and agents use it to answer with context from those sources.</p></div>
      <div class="adr-card"><h2 class="adr-h2">Why it matters for a migration</h2>
        <ul class="adr-dots"><li><span>Connections made to your current site may need setting up again on the new one.</span></li>
          <li><span>Connected content has its own access rules, so test access afterwards.</span></li>
          <li><span>Rovo use that draws on the graph uses credits, so it can affect the bill.${usageRef}</span></li></ul></div>
    </div>
    <table class="adr-dups"><colgroup><col style="width:34%"><col style="width:16%"><col></colgroup>
      <thead><tr><th>Connector type</th><th>Admin setup</th><th>Worth asking</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="adr-cards">
      <div class="adr-card"><h2 class="adr-h2">Where to look</h2>
        <p class="adr-small">An organisation admin opens <strong>Connectors</strong> in admin.atlassian.com. The <strong>Added</strong> tab lists connectors your organisation added; <strong>Included by Atlassian</strong> lists the ones Atlassian provides. Each connector has a status icon.</p></div>
      <div class="adr-card"><h2 class="adr-h2">Bring to planning</h2>
        <ul class="adr-dots"><li><span>A screenshot of both Connectors tabs</span></li><li><span>The owner of each organisation-level connector</span></li>
          <li><span>Any connectors built in-house</span></li><li><span>Whether Rovo is used today, and by whom</span></li></ul></div>
    </div>`);
}

// One row per JSM check, in the order of Alluvium's "5 JSM checks". At most 2 examples per row.
const JSM_SUBTITLE = {
  'jsm-request-types': 'One need, several request types',
  'jsm-repeat-requests': 'People asking again for the same thing',
  'jsm-unclear-closures': 'Tickets closed with no clear outcome',
  'jsm-portal-bypass': 'Requests that arrive another way',
  'jsm-stale-work': 'Open tickets nobody is moving',
};

function jsmExtra(f) {
  const v = f.value || {};
  if (f.id === 'jsm-request-types' && v.groups?.length) {
    return v.groups.slice(0, 2).map((g) => `<p class="ex">${esc(truncate(g.names.join(' · '), 140))}${g.portals.length ? ` <span>(${esc(truncate(g.portals.join(', '), 60))})</span>` : ''}</p>`).join('');
  }
  if (f.id === 'jsm-repeat-requests') {
    return (v.examples || []).slice(0, 2).map((e) => `<p class="ex">“${esc(truncate(e.summary, 100))}” <span>repeated ${num(e.count)}×</span></p>`).join('')
      + (v.capped ? `<p class="ex"><span>Based on the latest ${num(v.requests)} requests.</span></p>` : '');
  }
  if (f.id === 'jsm-portal-bypass') {
    if (v.byChannel) {
      const parts = [['Portal', v.portal], ['Email', v.byChannel.email], ['Agents in Jira', v.byChannel.jira], ['API', v.byChannel.api], ['Other', v.byChannel.other]].filter(([, n]) => n > 0);
      return `<p class="ex">${parts.map(([k, n]) => `${k} <strong>${num(n)}</strong>`).join(' · ')}</p>`;
    }
    if (v.approximate) return '<p class="ex"><span>Approximate on Data Center: counts requests created without a request type.</span></p>';
  }
  if (f.id === 'jsm-unclear-closures') {
    return `<p class="ex"><span>${num(v.noResolution)} with no resolution · ${num(v.negative)} closed as ${esc(v.negativeNames?.length ? v.negativeNames.join(' / ') : 'won’t do or similar')}</span></p>`;
  }
  return '';
}

function jsmPage(ctx) {
  const rows = JSM_IDS.map((id) => {
    const f = ctx.byId[id];
    if (!f) return '';
    const b = brief(f);
    const sev = f.severity === 'unavailable' || !f.value ? 'unavailable' : f.severity;
    return `<div class="adr-row">
      <div><p class="big c-${sev}">${b.big}</p><p class="cap">${b.cap}</p></div>
      <div class="body">${sevMark(sev)}<p class="t">${esc(CHECK_NAME[id])} <span class="sub">· ${esc(JSM_SUBTITLE[id])}</span></p>
        <p class="a"><span class="adr-arrow">→</span> ${b.action}</p>${sev === 'unavailable' ? '' : jsmExtra(f)}</div>
    </div>`;
  }).join('');
  const n = Math.max(0, ...JSM_IDS.map((id) => ctx.byId[id]?.value?.jsmProjects || 0));
  const flaggedCount = JSM_IDS.filter((id) => flagged(ctx.byId[id])).length;
  const takeaway = flaggedCount === JSM_IDS.length ? 'All five service-desk checks need attention.'
    : flaggedCount ? `${countWord(flaggedCount)} of the five service-desk checks ${flaggedCount === 1 ? 'needs' : 'need'} attention.` : 'The service desk is in good shape.';
  return page(ctx, ctx.pg.jsm, { section: 'Service desk', takeaway },
    `${intro('Service Desk <em>Health</em>', `How well your service desk works${n ? `, across ${num(n)} Jira Service Management ${plural(n, 'project')}` : ''}. Request activity covers the last 90 days.`)}
    <div class="adr-rows adr-jsm">${rows}</div>`, 'tight');
}

// "Their Bill Today": one card per usage meter with data — used vs allowance, the projected
// monthly overage at the prices entered, and the drivers (rules, features/agents, schemas).
const UBP_SUBTITLE = {
  'ubp-automation': 'Steps per rule, failing and no-op runs, loops and scans',
  'ubp-rovo': 'Chat, agents and AI tools through MCP',
  'ubp-assets': 'Objects by schema, monthly growth, unused types',
};

function usageBar(used, allowance, unit, over = 0, cost = null) {
  if (!allowance) return `<p class="adr-small">No allowance entered: ${num(Math.round(used))} ${unit} at the current rate.</p>`;
  const share = used / allowance;
  const w = Math.min(100, share * 100);
  return `<div class="adr-split"><div class="bar"><div class="a${share > 1 ? ' warn' : ''}" style="width:${w.toFixed(1)}%"></div><div class="b light"></div></div>
    <div class="legend"><span><strong>${num(Math.round(used))}</strong> ${unit} (${Math.round(share * 100)}%)${over > 0 ? ` · <strong>${num(Math.round(over))}</strong> over ≈ <strong>${usd(cost)}</strong>/month` : ''}</span><span>allowance <strong>${num(allowance)}</strong></span></div></div>`;
}

function ubpCard(f) {
  const v = f.value || {};
  const name = CHECK_NAME[f.id];
  if (f.severity === 'unavailable' || !v.provided) {
    return `<div class="adr-card">${sevMark('unavailable')}<h2 class="adr-h2">${esc(name)}</h2><p class="adr-small">Couldn't be checked in this scan.</p>${errorLine(f)}</div>`;
  }
  let body = '';
  if (f.id === 'ubp-automation') {
    const rules = (v.rules || []).slice(0, 3).map((r) => `<li><span>${esc(trimWords(r.name || `Rule ${r.id.slice(0, 8)}`, 70))}${r.owner ? ` <span style="font-weight:500; color:var(--muted)">· ${esc(r.owner)}</span>` : ''} <span style="font-weight:500; color:var(--muted)">· ${num(r.steps)} steps${r.flags.length ? ` · ${esc(r.flags.join(', '))}` : ''}</span></span></li>`).join('');
    const m = v.multiplier || {};
    body = `${usageBar(v.monthly, v.allowance, 'steps a month', v.over, v.cost)}
      <p class="adr-small"><strong style="color:var(--navy)">Charged for nothing:</strong> ${num(v.errorSteps)} steps in runs with errors, ${num(v.noopSteps)} in runs that did nothing (${hpct(v.errorSteps + v.noopSteps, v.steps)} of ${num(v.steps)} in ${num(v.days)} days). <strong style="color:var(--navy)">Multipliers:</strong> branches ${num(m.branch || 0)}, scheduled scans ${num(m.scan || 0)}, clones ${num(m.clone || 0)} steps.</p>
      ${rules ? `<ul class="adr-dots">${rules}</ul>` : ''}`;
  } else if (f.id === 'ubp-rovo') {
    const feats = (v.features || []).map((x) => `${esc(x.feature)}${/teamwork graph/i.test(x.feature) ? ' (MCP, AI tools)' : ''} ${num(x.credits)} (${hpct(x.credits, v.credits)})`).join(' · ');
    const ev = (v.events || []).map((e) => `${esc(e.event)} ${num(e.avg)}`).join(' · ');
    body = `${usageBar(v.monthly, v.allowance, 'credits a month', v.over, v.cost)}
      <p class="adr-small"><strong style="color:var(--navy)">Where credits go (${num(v.credits)} in ${num(v.days)} days):</strong> ${feats}.</p>
      <p class="adr-small"><strong style="color:var(--navy)">Credits per event:</strong> ${ev}. ${num(v.users)} ${plural(v.users, 'person', 'people')}, ${num(v.agentCount)} ${plural(v.agentCount, 'agent')}.</p>
      ${v.signals?.length ? `<p class="adr-small"><strong style="color:var(--navy)">Likely waste:</strong> ${esc(v.signals.join('; '))}.</p>` : ''}`;
  } else {
    const schemas = (v.schemas || []).slice(0, 3).map((x) => `<li><span>${esc(trimWords(x.name, 60))} <span style="font-weight:500; color:var(--muted)">· ${num(x.objects)} objects${x.created90 != null ? ` · +${num(Math.round(x.created90 / 3))}/month` : ''}${x.emptyTypes?.length ? ` · ${x.emptyTypes.length} unused ${plural(x.emptyTypes.length, 'type')}` : ''}</span></span></li>`).join('');
    body = `${usageBar(v.objects, v.allowance, 'objects', v.over, v.cost)}
      ${schemas ? `<ul class="adr-dots">${schemas}</ul>` : ''}
      <p class="adr-small">${v.perMonth != null ? `Growing by about <strong style="color:var(--navy)">${num(v.perMonth)}</strong> objects a month${v.monthsToAllowance != null ? `, reaching the allowance ${v.monthsToAllowance < 1 ? 'within a month' : `in about ${num(v.monthsToAllowance)} ${plural(v.monthsToAllowance, 'month')}`}` : ''}. ` : ''}${(v.schemas || []).length > 3 ? `${num(v.schemaCount - 3)} more ${plural(v.schemaCount - 3, 'schema')} not listed. ` : ''}${num(v.emptyTypes)} object ${plural(v.emptyTypes, 'type has', 'types have')} no objects.</p>`;
  }
  return `<div class="adr-card">${sevMark(f.severity)}<h2 class="adr-h2">${esc(name)} <span class="adr-small" style="font-weight:500">· ${esc(UBP_SUBTITLE[f.id])}</span></h2>${body}${errorLine(f)}</div>`;
}

function ubpPage(ctx) {
  const present = UBP_IDS.map((id) => ctx.byId[id]).filter(Boolean);
  const cards = present.map(ubpCard).join('');
  const over = present.filter((f) => f.value?.over > 0);
  const totalCost = over.reduce((s, f) => s + (f.value.cost || 0), 0);
  const takeaway = over.length
    ? `About ${usd(totalCost)} a month over the allowances at current usage.`
    : present.some((f) => flagged(f)) ? 'Spend is within allowances, but some of it buys nothing.' : 'Usage is within allowances.';
  // The prices each check actually used travel in its finding (value.price).
  const price = (id) => ctx.byId[id]?.value?.price;
  const parts = [
    price('ubp-automation') != null && `$${price('ubp-automation').toFixed(2)} per 1,000 steps`,
    price('ubp-rovo') != null && `$${price('ubp-rovo').toFixed(price('ubp-rovo') < 0.01 ? 3 : 2)} per credit`,
    price('ubp-assets') != null && `$${price('ubp-assets').toFixed(price('ubp-assets') < 0.01 ? 3 : 2)} per object a month`,
  ].filter(Boolean);
  const priceNote = `${parts.length ? `Prices assumed: ${parts.join(', ')}. ` : ''}Allowances as entered from the customer's Usage page.`;
  return page(ctx, ctx.pg.ubp, { section: 'Usage-based pricing', takeaway },
    `${intro('Their Bill <em>Today</em>', 'What usage-based pricing charges for, from Atlassian’s own usage exports and the Assets API: where it goes, what buys nothing, and the bill against the allowance.')}
    <div class="adr-ubp">${cards}</div>
    <p class="adr-note">${esc(priceNote)}</p>`, 'tight');
}

const VALID_EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

// Decisions and Sign-off never clips: rows flow onto "continued" pages when the table, the path,
// the notes and the contact box don't fit one sheet, and the path, notes and contact box always
// close the last page. Heights are estimated (conservatively, as for What We Recommend).
const SIGN_BUDGET_PX = 1034;          // usable main-column height on a page (1122 − 88 padding)
const SIGN_HEAD_PX = 125;             // title + two-line intro + gap
const SIGN_CONT_HEAD_PX = 105;        // "Decisions and Sign-off, continued" (wraps to two lines)
const SIGN_TABLE_HEAD_PX = 32;
const SIGN_DECISION_CHARS = 38;       // 14px semibold in the ~296px decision column (measured)
const SIGN_TAIL_PX = 380;             // path + thresholds note + contact box + gaps (measured ~376)
const SIGN_NOTE_CHARS = 85;           // 12px note across the main column

const plainText = (html) => String(html).replace(/<[^>]+>/g, '').replace(/&[a-z]+;/g, ' ');
const signRowHeight = (d) => 22 + wrapLines(plainText(d.text), SIGN_DECISION_CHARS) * 19.6 + 21;

// → arrays of decision items, one per page (the first page may be the only one).
export function paginateDecisions(items, noteText = '') {
  const tail = SIGN_TAIL_PX + (noteText ? 20 + wrapLines(noteText, SIGN_NOTE_CHARS) * 18 : 0);
  const pages = [[]];
  let used = SIGN_HEAD_PX + (items.length ? SIGN_TABLE_HEAD_PX : 0);
  for (const d of items) {
    const h = signRowHeight(d);
    if (pages.at(-1).length && used + h > SIGN_BUDGET_PX) { pages.push([]); used = SIGN_CONT_HEAD_PX + SIGN_TABLE_HEAD_PX; }
    pages.at(-1).push(d);
    used += h;
  }
  // The closing blocks must fit under the last rows: if not, carry the last row over with them, so
  // a continuation page never holds the closing blocks alone.
  if (used + tail > SIGN_BUDGET_PX) pages.push(pages.at(-1).length > 1 ? [pages.at(-1).pop()] : []);
  return pages;
}

function incompleteNoteText(ctx) {
  const incomplete = ctx.findings.filter((f) => f.severity === 'unavailable');
  if (!incomplete.length) return '';
  return `Not assessed in this scan: ${incomplete.map((f) => `${nameOf(f)}${f.error ? ` (${truncate(f.error, 120)})` : ''}`).join('; ')}. We’ll complete ${incomplete.length === 1 ? 'it' : 'them'} before sizing the work.`;
}

function decisionsPages(ctx) {
  const chunks = ctx.signChunks;
  const items = chunks.flat();
  const n = items.length;
  const lede = n
    ? `${countWord(n)} ${plural(n, 'answer')} from you let us size the migration accurately. Use this page to record who owns each decision and tick it off when agreed.`
    : 'No open decisions came out of this scan. The next step is to agree the migration plan.';
  const takeaway = n ? `Your ${countWord(n).toLowerCase()} ${plural(n, 'answer unlocks', 'answers unlock')} an accurate plan.` : 'Ready to plan the move.';
  const note = incompleteNoteText(ctx);
  const path = [['Clean up', 'Consolidate unused fields and merge duplicates.'], ['Agree scope', 'Settle projects, spaces and apps from your answers.'], ['Plan the move', 'Build the plan on a leaner, agreed scope.']];
  const contact = ctx.contact || {};
  const email = VALID_EMAIL.test(contact.email || '') ? contact.email : '';
  const who = [contact.name, email].filter(Boolean).map(esc).join(' · ');
  const tail = `<div class="adr-group" style="gap:12px"><p class="adr-label">Then we move to</p>
      <div class="adr-path">${path.map(([h, p], i) => `<div class="s"><div class="dot">${i + 1}</div><p class="h">${h}</p><p class="p">${p}</p></div>`).join('')}</div></div>
    <p class="adr-note">Thresholds in this report, such as 180 days for inactive projects, are provisional and will be confirmed with you during scoping.</p>
    ${note ? `<p class="adr-note"><strong>Not assessed in this scan:</strong> ${esc(note.replace(/^Not assessed in this scan: /, ''))}</p>` : ''}
    <div class="adr-cta"><div><p class="h">Ready to agree scope?</p><p class="p">${who || 'Contact your Alluvium representative to book a scoping session.'}</p></div>
    ${email ? `<a href="mailto:${esc(email)}?subject=${encodeURIComponent(`Discovery report — ${ctx.site}`)}">Book a scoping session</a>` : ''}</div>`;
  let index = 0;
  return chunks.map((chunk, p) => {
    const first = p === 0;
    const last = p === chunks.length - 1;
    const table = chunk.length
      ? `<table class="adr-sign"><colgroup><col style="width:36px"><col><col style="width:130px"><col style="width:64px"></colgroup>
        <thead><tr><th>#</th><th>Decision</th><th>Owner</th><th class="c">Agreed</th></tr></thead>
        <tbody>${chunk.map((d) => `<tr><td class="n">${String(++index).padStart(2, '0')}</td><td class="d">${d.text}<span class="area">${esc(d.area)}</span></td><td><span class="owner"></span></td><td class="c"><span class="box"></span></td></tr>`).join('')}</tbody></table>`
      : '';
    const head = first
      ? intro('Decisions and <em>Sign-off</em>', `${lede}${chunks.length > 1 && n > chunk.length ? ' Continued overleaf.' : ''}`)
      : intro('Decisions and <em>Sign-off</em>, continued', '');
    const pageNo = first ? ctx.pg.decisions : ctx.pg[`decisions${p + 1}`];
    return page(ctx, pageNo, { section: 'Next steps', takeaway }, `${head}${table}${last ? tail : ''}`, 'tight');
  });
}

// ---------------------------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------------------------

// Pure — no DOM reads. `meta` = { site, finishedAt, jiraStats?, confluenceStats?, contact? }
// (contact = { name, email }, both optional). `preparedFor` is a plain string, already trimmed.
export function buildReportHtml(allFindings, meta, preparedFor) {
  // JSM checks on an instance without JSM return "no JSM projects" findings: leave them out of
  // every part of the report, and only add the service-desk page when JSM is present.
  const findings = allFindings.filter((f) => !isNoJsm(f) && !isNoUbp(f) && !isNoConfluence(f));
  const noConfluence = allFindings.some(isNoConfluence);
  const hasJsm = findings.some(isJsm);
  const hasUbp = findings.some(isUbp);
  const recChunks = paginateSteps(buildNextSteps(findings));
  const signChunks = paginateDecisions(buildDecisionItems(findings), incompleteNoteText({ findings }));
  const { pg, total, secByPage } = pageLayout(hasJsm, recChunks.length, hasUbp, signChunks.length);
  const byId = {};
  findings.forEach((f) => { byId[f.id] = f; });
  const ctx = {
    findings,
    byId,
    pg,
    total,
    secByPage,
    recChunks,
    signChunks,
    site: meta.site || '',
    date: formatDate(meta.finishedAt),
    preparedFor: preparedFor || '',
    jiraStats: meta.jiraStats || null,
    confluenceStats: meta.confluenceStats || null,
    contact: meta.contact || null,
    sourceType: meta.jiraStats?.type || meta.confluenceStats?.type || null,
    hasJsm,
    hasUbp,
    noConfluence,
    shortDate: formatDate(meta.finishedAt, 'short'),
  };
  const pages = [
    coverPage(ctx), summaryPage(ctx), ...nextStepsPages(ctx), jiraPage(ctx),
    fieldsPage(ctx), duplicatesPage(ctx), otherPage(ctx), twgPage(ctx), ...(hasJsm ? [jsmPage(ctx)] : []), ...(hasUbp ? [ubpPage(ctx)] : []), ...decisionsPages(ctx),
  ];
  return `<div id="report-content"><style>${REPORT_CSS}</style>${pages.join('')}</div>`;
}

let lastSite = '';

// Renders the report into #findings-area, reading "Prepared For" and the Alluvium contact from the
// DOM and appending the Back/Download actions. Remembers the site name (module-level `lastSite`)
// for downloadPDF's filename.
export function render(findings, meta) {
  const findingsArea = document.getElementById('findings-area');
  lastSite = meta.site || '';

  if (!findings.length) {
    findingsArea.innerHTML = '<p style="color:#999">No findings returned.</p>';
    return;
  }

  const val = (id) => (document.getElementById(id)?.value || '').trim();
  const preparedFor = val('prepared-for');
  const contact = { name: val('contact-name'), email: val('contact-email') };
  const html = buildReportHtml(findings, { ...meta, contact }, preparedFor);

  findingsArea.innerHTML = html + `<div class="report-actions wizard-actions">
        <button class="btn btn-ghost" onclick="goToStep(2)">← Back to Run</button>
        <button class="btn" onclick="downloadPDF()">Download PDF</button>
    </div>`;
  fitReportToWidth(findingsArea, document.getElementById('report-content'));
  watchReportWidth(findingsArea);
}

// On screen, shrink the report to the width available (never enlarge it), so no page is cut off
// or needs sideways scrolling on a smaller window. Uses CSS zoom on #report-content; the PDF
// export clears it for the capture (see downloadPDF), so the PDF stays full-resolution A4.
export const REPORT_SCREEN_WIDTH = 842; // one 794px page + 24px backdrop padding each side
export function fitReportToWidth(area = document.getElementById('findings-area'), report = document.getElementById('report-content')) {
  if (!area || !report?.style) return null;
  const available = area.clientWidth;
  if (!available) return null; // hidden (e.g. render() runs just before the step is shown): retried by the observer
  const scale = Math.min(1, available / REPORT_SCREEN_WIDTH);
  report.style.zoom = scale < 1 ? String(+scale.toFixed(3)) : '';
  return scale;
}

// Refit when the report area changes size, including when its wizard step becomes visible.
let widthWatcher = null;
function watchReportWidth(area) {
  if (widthWatcher) return;
  const refit = () => fitReportToWidth();
  if (typeof ResizeObserver !== 'undefined') {
    widthWatcher = new ResizeObserver(refit);
    widthWatcher.observe(area);
  } else if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('resize', refit);
    widthWatcher = true;
  }
}

// Exports each .adr-page as its own A4 page. Each page is captured separately (html2pdf clones it
// into its own off-screen container) rather than capturing #report-content as one tall canvas:
//  - one canvas per page means no slicing, so no rounding drift and no blank pages. (CSS break-after
//    on a page that ends exactly on the PDF boundary makes html2pdf pad a whole blank page);
//  - html2canvas keeps the browser's real window width. Overriding windowWidth shifts the crop
//    by the capture container's centring offset and cuts the left side off every page.
// The on-screen shadows are switched off during capture (adr-exporting).
// "Full Site Healthcheck - <site url>.<ext>": the site's host (any http(s):// and trailing slashes
// dropped), with characters that aren't allowed in file names replaced by "_".
export function reportFileName(site, ext) {
  const host = String(site ?? '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const safe = host.replace(/[^a-zA-Z0-9.\- ]/g, '_').slice(0, 80).trim();
  return `Full Site Healthcheck${safe ? ` - ${safe}` : ''}.${ext}`;
}

export function downloadPDF() {
  const el = document.getElementById('report-content');
  if (!el) return;
  const pages = Array.from(el.querySelectorAll('.adr-page'));
  if (!pages.length) return;
  // Capture at full size: clear the on-screen fit-to-width zoom while exporting, then restore it.
  const zoom = el.style?.zoom || '';
  if (el.style) el.style.zoom = '';
  el.classList.add('adr-exporting');
  const done = () => { el.classList.remove('adr-exporting'); if (el.style) el.style.zoom = zoom; };

  let job = window.html2pdf().set({
    margin: 0,
    filename: reportFileName(lastSite, 'pdf'),
    image: { type: 'jpeg', quality: 0.98 },
    html2canvas: { scale: 2, useCORS: true, backgroundColor: '#FFFFFF', scrollX: 0, scrollY: 0 },
    jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
    pagebreak: { mode: [] },
  }).from(pages[0]).toPdf();
  for (const pageEl of pages.slice(1)) {
    job = job.get('pdf').then((pdf) => { pdf.addPage(); }).from(pageEl).toContainer().toCanvas().toPdf();
  }
  const saved = job.save();
  if (saved && typeof saved.then === 'function') saved.then(done, done); else done();
  return saved;
}
