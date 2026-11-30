import { describe, expect, it } from 'vitest'

import { formatDate, formatDateTime, setLocale, toPersianDigits } from '@/app/i18n'

describe('i18n and Jalali date helpers', () => {
  it('converts ASCII digits to Persian digits', () => {
    expect(toPersianDigits('1405/09/08 · 15:30')).toBe('۱۴۰۵/۰۹/۰۸ · ۱۵:۳۰')
  })

  it('formats ISO timestamps into Jalali date in fa-IR locale', () => {
    setLocale('fa-IR')
    expect(formatDate('2026-11-29T12:00:00Z')).toMatch(/^۱۴۰۵\/۰۹\/۰[۸۹]$/)
    expect(formatDateTime('2026-11-29T12:00:00Z')).toContain('۱۴۰۵/۰۹/')
  })

  it('formats dates cleanly in en-US fallback locale and persists locale', () => {
    setLocale('en-US')
    expect(formatDate('2026-11-29T12:00:00Z')).toContain('Nov')
    expect(document.documentElement.dir).toBe('ltr')
    expect(window.sessionStorage.getItem('sara_locale')).toBe('en-US')

    setLocale('fa-IR')
    expect(document.documentElement.dir).toBe('rtl')
    expect(window.sessionStorage.getItem('sara_locale')).toBe('fa-IR')
  })

  it('returns an em-dash for invalid dates', () => {
    expect(formatDate('not-a-date')).toBe('—')
    expect(formatDateTime('invalid')).toBe('—')
  })
})
