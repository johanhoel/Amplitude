// CSV by RFC 4180 (PLAN 3.1 and 9.6 `api.csv`). Parsing keeps quoted commas, quotes and line breaks inside cells.
// Writing guards cells that a spreadsheet would run as a formula.

export interface CsvParseOptions {
  /** One character; default ','. */
  delimiter?: string;
  /** Stop with an error past this many rows; default no limit. */
  maxRows?: number;
}

/** Thrown by parseCsv for an unterminated quote or a file past maxRows. `code` is stable for callers. */
export class CsvError extends Error {
  readonly code: 'unterminated_quote' | 'too_many_rows';
  constructor(code: CsvError['code'], message: string) {
    super(message);
    this.name = 'CsvError';
    this.code = code;
  }
}

/**
 * Parses CSV text into rows of cells. Accepts CRLF, LF and CR line ends, strips a leading byte order mark and
 * drops one trailing empty line. Quoted cells may hold the delimiter, `""` for a quote, and line breaks.
 */
export function parseCsv(text: string, opts: CsvParseOptions = {}): string[][] {
  const delim = opts.delimiter ?? ',';
  if (delim.length !== 1 || delim === '"' || delim === '\n' || delim === '\r') {
    throw new Error('parseCsv: the delimiter must be one character other than a quote or a line break');
  }
  const maxRows = opts.maxRows ?? Number.POSITIVE_INFINITY;
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let i = 0;
  let quoted = false;
  let cellStarted = false;

  const endRow = (): void => {
    row.push(cell);
    rows.push(row);
    if (rows.length > maxRows) throw new CsvError('too_many_rows', `CSV has more than ${maxRows} rows`);
    row = [];
    cell = '';
    cellStarted = false;
  };

  while (i < src.length) {
    const ch = src.charAt(i);
    if (quoted) {
      if (ch === '"') {
        if (src.charAt(i + 1) === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i += 1;
        continue;
      }
      cell += ch;
      i += 1;
      continue;
    }
    if (ch === '"' && !cellStarted) {
      quoted = true;
      cellStarted = true;
      i += 1;
      continue;
    }
    if (ch === delim) {
      row.push(cell);
      cell = '';
      cellStarted = false;
      i += 1;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      endRow();
      i += ch === '\r' && src.charAt(i + 1) === '\n' ? 2 : 1;
      continue;
    }
    cell += ch;
    cellStarted = true;
    i += 1;
  }
  if (quoted) throw new CsvError('unterminated_quote', 'CSV has a quote that is never closed');
  if (cellStarted || cell !== '' || row.length > 0) endRow();
  return rows;
}

// Characters that make Excel, LibreOffice and Google Sheets read a cell as a formula (OWASP CSV injection).
const FORMULA_START = /^[=+\-@\t\r]/;

/** Turns one value into a cell: null and undefined give '', strings starting with = + - @ get a leading quote. */
export function csvCell(value: unknown, delimiter = ','): string {
  let s: string;
  if (value === null || value === undefined) s = '';
  else if (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean') s = String(value);
  else if (value instanceof Date) s = value.toISOString();
  else if (typeof value === 'string') s = FORMULA_START.test(value) ? `'${value}` : value;
  else {
    const json = JSON.stringify(value) ?? '';
    s = FORMULA_START.test(json) ? `'${json}` : json;
  }
  if (s.includes('"') || s.includes(delimiter) || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/** Writes rows as CSV with CRLF line ends and the formula guard of csvCell. */
export function stringifyCsv(rows: readonly (readonly unknown[])[], delimiter = ','): string {
  return rows.map((r) => r.map((v) => csvCell(v, delimiter)).join(delimiter)).join('\r\n') + (rows.length ? '\r\n' : '');
}

/** The shape of `api.csv` (PLAN 9.6). */
export const csv = {
  parse: (text: string): string[][] => parseCsv(text),
  stringify: (rows: unknown[][]): string => stringifyCsv(rows),
};
