// Wraps buildReportHtml's output fragment (public/js/report.js) into a standalone HTML document.
// The fragment carries its own stylesheet, fonts and logos (REPORT_CSS / reportAssets.js), so this
// file needs no external CSS, fonts or network access to render — it only adds the page shell and
// print rules so "Print → Save as PDF" in any browser produces one A4 sheet per report page.
import fs from 'fs';
import { escapeHtml } from '../public/js/report.js';

const SHELL_CSS = `
        html, body { margin: 0; padding: 0; background: #E3E8ED; }
        @page { size: A4; margin: 0; }
        @media print {
            html, body { background: #FFFFFF; }
            #report-content { background: none !important; padding: 0 !important; gap: 0 !important; display: block !important; }
            .adr-page { box-shadow: none !important; break-after: page; page-break-after: always; }
            .adr-page:last-child { break-after: auto; page-break-after: auto; }
            * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
`;

export function wrapAsStandaloneHtml(bodyHtml, { title }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(title)}</title>
    <style>${SHELL_CSS}    </style>
</head>
<body>
${bodyHtml}
</body>
</html>
`;
}

export function writeReportFile(fullHtml, filePath) {
  fs.writeFileSync(filePath, fullHtml, 'utf8');
}
