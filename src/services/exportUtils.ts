// Shared Export & CSV / Excel-Compatible Utility (UTF-8 BOM for Marathi Unicode)
export function exportToCsv(
  filename: string,
  headers: string[],
  rows: (string | number | boolean | null | undefined)[][]
) {
  const escape = (v: string | number | boolean | null | undefined) => {
    const str = v === null || v === undefined ? '' : String(v);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))];
  const bom = '\uFEFF'; // Ensures Excel renders Marathi Devanagari cleanly
  const blob = new Blob([bom + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportToExcel(
  filename: string,
  sheetTitle: string,
  headers: string[],
  rows: (string | number | boolean | null | undefined)[][],
  footerRow?: (string | number | boolean | null | undefined)[]
) {
  const escHtml = (v: string | number | boolean | null | undefined) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  const headHtml = `<tr>${headers
    .map(
      (h) =>
        `<th style="background:#0f2942;color:#ffffff;font-weight:bold;padding:6px 10px;border:1px solid #cbd5e1;text-align:left;">${escHtml(h)}</th>`
    )
    .join('')}</tr>`;

  const bodyHtml = rows
    .map(
      (r) =>
        `<tr>${r
          .map(
            (cell) =>
              `<td style="padding:5px 10px;border:1px solid #cbd5e1;vertical-align:middle;">${escHtml(cell)}</td>`
          )
          .join('')}</tr>`
    )
    .join('');

  const footHtml = footerRow
    ? `<tr>${footerRow
        .map(
          (cell) =>
            `<td style="background:#e2e8f0;font-weight:bold;padding:6px 10px;border:1px solid #94a3b8;">${escHtml(cell)}</td>`
        )
        .join('')}</tr>`
    : '';

  const html = `\uFEFF<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="UTF-8" /><title>${escHtml(sheetTitle)}</title></head>
<body>
  <h3 style="font-family:Arial,Noto Sans Devanagari,sans-serif;color:#0f2942;">${escHtml(sheetTitle)}</h3>
  <table style="border-collapse:collapse;font-family:Arial,Noto Sans Devanagari,sans-serif;font-size:12px;">
    <thead>${headHtml}</thead>
    <tbody>${bodyHtml}${footHtml}</tbody>
  </table>
</body>
</html>`;

  const blob = new Blob([html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.xls') ? filename : `${filename.replace(/\.csv$/i, '')}.xls`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
