import { describe, expect, it } from 'vitest'

import {
  gregorianToJalali,
  isoToJalali,
  jalaliDaysInMonth,
  jalaliMonthName,
  jalaliToGregorian,
  jalaliToIso,
  parseIsoDate,
  todayJalali,
} from '@/shared/jalali'

describe('jalali calendar', () => {
  it('converts a gregorian date into the jalali calendar', () => {
    expect(isoToJalali('2027-02-01')).toEqual({ jy: 1405, jm: 11, jd: 12 })
  })

  it('converts a jalali date back into an ISO gregorian date', () => {
    expect(jalaliToIso(1405, 11, 12)).toBe('2027-02-01')
  })

  it('round-trips the leap day of Esfand', () => {
    const leapDay = jalaliToIso(1403, 12, 30)

    expect(isoToJalali(leapDay)).toEqual({ jy: 1403, jm: 12, jd: 30 })
  })

  it('knows the length of every month', () => {
    expect(jalaliDaysInMonth(1405, 1)).toBe(31)
    expect(jalaliDaysInMonth(1405, 6)).toBe(31)
    expect(jalaliDaysInMonth(1405, 7)).toBe(30)
    expect(jalaliDaysInMonth(1405, 11)).toBe(30)
    expect(jalaliDaysInMonth(1403, 12)).toBe(30)
    expect(jalaliDaysInMonth(1404, 12)).toBe(29)
  })

  it('maps the first day of a jalali year onto the expected gregorian day', () => {
    expect(jalaliToGregorian(1405, 1, 1)).toEqual({ gy: 2026, gm: 3, gd: 21 })
    expect(gregorianToJalali(2026, 3, 21)).toEqual({ jy: 1405, jm: 1, jd: 1 })
  })

  it('names the months in the active locale', () => {
    expect(jalaliMonthName(11, 'fa-IR', 1405)).toBe('بهمن')
    expect(jalaliMonthName(11, 'en-US', 1405)).toBe('Bahman')
  })

  it('ignores timestamps but rejects malformed dates', () => {
    expect(parseIsoDate('2027-02-01T10:00:00Z')).toEqual({ gy: 2027, gm: 2, gd: 1 })
    expect(parseIsoDate('01/02/2027')).toBeNull()
    expect(isoToJalali('')).toBeNull()
  })

  it('reports today in the jalali calendar', () => {
    const today = todayJalali()

    expect(today.jm).toBeGreaterThanOrEqual(1)
    expect(today.jm).toBeLessThanOrEqual(12)
    expect(today.jd).toBeLessThanOrEqual(jalaliDaysInMonth(today.jy, today.jm))
  })
})
