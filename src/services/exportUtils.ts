// Shared Export & CSV / Excel-Compatible Utility (UTF-8 BOM for Marathi Unicode)
import { maskAccountNumber } from '../domain/money';

export { maskAccountNumber };

type ExportCell = string | number | boolean | null | undefined;

/**
 * Safety net for every export: any column whose header looks like a bank
 * account number is masked to the last 4 digits, even if a caller passed
 * the full number. Only long digit strings are masked, so account-head
 * names/codes in an "Account" column are left untouched.
 */
function maskAccountColumns(headers: string[], rows: ExportCell[][]): ExportCell[][] {
  const accountCols = new Set(
    headers
      .map((h, i) => (/account\s*(no|number|#)?\b|a\/c/i.test(h) ? i : -1))
      .filter((i) => i >= 0)
  );
  if (accountCols.size === 0) return rows;
  return rows.map((row) =>
    row.map((cell, i) => {
      if (!accountCols.has(i) || cell === null || cell === undefined) return cell;
      const digits = String(cell).replace(/[\s-]/g, '');
      return /^\d{9,}$/.test(digits) ? maskAccountNumber(digits) : cell;
    })
  );
}

/** Neutralise spreadsheet formula injection in text cells (=, +, @, -text). */
function guardFormula(str: string): string {
  return /^[=+@]/.test(str) || /^-[^\d.]/.test(str) ? `'${str}` : str;
}

export function exportToCsv(
  filename: string,
  headers: string[],
  rows: ExportCell[][],
  footerRow?: ExportCell[]
) {
  const escape = (v: ExportCell) => {
    const str = guardFormula(v === null || v === undefined ? '' : String(v));
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const safeRows = maskAccountColumns(headers, rows);
  // Totals/footer row the caller shows on screen must reach the CSV
  // too (previously only Excel exports carried it).
  const safeFooter = footerRow ? maskAccountColumns(headers, [footerRow])[0] : undefined;
  const lines = [
    headers.map(escape).join(','),
    ...safeRows.map((r) => r.map(escape).join(',')),
    ...(safeFooter ? [safeFooter.map(escape).join(',')] : []),
  ];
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
  rows: ExportCell[][],
  footerRow?: ExportCell[]
) {
  const escHtml = (v: ExportCell) =>
    guardFormula(String(v ?? ''))
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  const headHtml = `<tr>${headers
    .map(
      (h) =>
        `<th style="background:#0f2942;color:#ffffff;font-weight:bold;padding:6px 10px;border:1px solid #cbd5e1;text-align:left;">${escHtml(h)}</th>`
    )
    .join('')}</tr>`;

  const bodyHtml = maskAccountColumns(headers, rows)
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
