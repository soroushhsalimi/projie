import { describe, expect, it } from 'vitest'

import { sanitizeCsvCell } from '../../../../src/server/csv'

describe('sanitizeCsvCell', () => {
  it('neutralizes spreadsheet formula prefixes (=, +, -, @, tab)', () => {
    expect(sanitizeCsvCell('=CMD("calc")')).toBe('"\'=CMD(""calc"")"')
    expect(sanitizeCsvCell('+1+2')).toBe('"\'+1+2"')
    expect(sanitizeCsvCell('-10')).toBe('"\'-10"')
    expect(sanitizeCsvCell('@SUM(A1:A2)')).toBe('"\'@SUM(A1:A2)"')
    expect(sanitizeCsvCell('\t123')).toBe('"\'\t123"')
  })

  it('escapes quotes and normalizes newlines safely', () => {
    expect(sanitizeCsvCell('نام "تست"\nخط دوم')).toBe('"نام ""تست"" خط دوم"')
    expect(sanitizeCsvCell(null)).toBe('""')
    expect(sanitizeCsvCell(42)).toBe('"42"')
  })
})
