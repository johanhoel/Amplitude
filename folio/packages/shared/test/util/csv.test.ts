import { describe, expect, it } from 'vitest';
import { CsvError, csv, csvCell, parseCsv, stringifyCsv } from '@folio/shared/util';

describe('parseCsv', () => {
  it('reads quotes, commas and line breaks inside cells', () => {
    const text = 'name,note\r\n"Anna","says ""hi"", twice"\r\n"Bo","two\nlines"\r\n';
    expect(parseCsv(text)).toEqual([
      ['name', 'note'],
      ['Anna', 'says "hi", twice'],
      ['Bo', 'two\nlines'],
    ]);
  });

  it('accepts LF and CR line ends, a BOM and a missing final newline', () => {
    expect(parseCsv('\uFEFFa,b\nc,d')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(parseCsv('a\rb\r')).toEqual([['a'], ['b']]);
  });

  it('keeps empty cells and empty records', () => {
    expect(parseCsv('a,,c\n\nd,')).toEqual([['a', '', 'c'], [''], ['d', '']]);
    expect(parseCsv('')).toEqual([]);
  });

  it('takes another delimiter', () => {
    expect(parseCsv('a;"b;c"', { delimiter: ';' })).toEqual([['a', 'b;c']]);
  });

  it('fails on an unterminated quote and past maxRows', () => {
    expect(() => parseCsv('"open')).toThrow(CsvError);
    try {
      parseCsv('a\nb\nc', { maxRows: 2 });
    } catch (e) {
      expect((e as CsvError).code).toBe('too_many_rows');
    }
    expect(() => parseCsv('a\nb\nc', { maxRows: 2 })).toThrow(CsvError);
  });
});

describe('stringifyCsv', () => {
  it('guards formula starts with a quote', () => {
    expect(csvCell('=cmd|calc')).toBe("'=cmd|calc");
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell('-2')).toBe("'-2");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell('\tx')).toBe("'\tx");
    expect(csvCell(-2)).toBe('-2');
    expect(csvCell('plain')).toBe('plain');
  });

  it('quotes cells with delimiters, quotes and line breaks and round-trips', () => {
    const rows = [
      ['id', 'text'],
      [1, 'a, "b"\nc'],
      [2, null],
      [3, true],
    ];
    const out = stringifyCsv(rows);
    expect(out).toBe('id,text\r\n1,"a, ""b""\nc"\r\n2,\r\n3,true\r\n');
    expect(parseCsv(out)).toEqual([
      ['id', 'text'],
      ['1', 'a, "b"\nc'],
      ['2', ''],
      ['3', 'true'],
    ]);
  });

  it('exposes the api.csv shape', () => {
    expect(csv.parse(csv.stringify([['=x', 'y']]))).toEqual([["'=x", 'y']]);
  });
});
