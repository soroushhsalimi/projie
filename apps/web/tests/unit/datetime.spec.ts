import { afterEach, describe, expect, it } from 'vitest'

import { i18n } from '@/app/i18n'
import { formatDate, formatDateTime } from '@/shared/datetime'

const INSTANT = '2026-11-26T09:52:00Z'

afterEach(() => {
  i18n.global.locale.value = 'fa-IR'
})

describe('datetime helpers', () => {
  it('renders dates in the Jalali calendar', () => {
    const text = formatDate(INSTANT)

    expect(text).toContain('آذر')
    expect(text).toContain('۱۴۰۵')
    expect(text).not.toContain('2026')
  })

  it('renders the recorded entry and exit times in Jalali', () => {
    const text = formatDateTime(INSTANT)

    expect(text).toContain('۱۴۰۵/۹/۵')
    expect(text).toContain('۹:۵۲')
  })

  it('keeps the Jalali calendar in every locale', () => {
    i18n.global.locale.value = 'en-US'

    const text = formatDate(INSTANT)

    expect(text).toContain('1405')
    expect(text).toContain('Azar')
  })
})
