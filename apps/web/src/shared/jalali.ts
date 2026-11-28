/**
 * Jalali (Persian) calendar helpers.
 *
 * The API transports dates as ISO-8601 `YYYY-MM-DD` (Gregorian, UTC); the UI displays and collects
 * them in the Jalali calendar. Conversion uses Borkowski's algorithm (the one jalaali-js ships) so
 * the web app keeps a single, deterministic implementation without a new dependency.
 */

const BREAKS = [
  -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324,
  2394, 2456, 3178,
]

export interface JalaliDate {
  jy: number
  jm: number
  jd: number
}

export interface GregorianDate {
  gy: number
  gm: number
  gd: number
}

function div(a: number, b: number): number {
  return Math.trunc(a / b)
}

function mod(a: number, b: number): number {
  return a - Math.trunc(a / b) * b
}

interface JalCal {
  leap: number
  gy: number
  march: number
}

function jalCal(jy: number): JalCal {
  const bl = BREAKS.length
  const gy = jy + 621
  let leapJ = -14
  let jp = BREAKS[0]!
  let jump = 0

  for (let i = 1; i < bl; i += 1) {
    const jm = BREAKS[i]!
    jump = jm - jp
    if (jy < jm) break
    leapJ += div(jump, 33) * 8 + div(mod(jump, 33), 4)
    jp = jm
  }

  let n = jy - jp
  leapJ += div(n, 33) * 8 + div(mod(n, 33) + 3, 4)
  if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1

  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150
  const march = 20 + leapJ - leapG

  if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33
  let leap = mod(mod(n + 1, 33) - 1, 4)
  if (leap === -1) leap = 4

  return { leap, gy, march }
}

function g2d(gy: number, gm: number, gd: number): number {
  let d =
    div((gy + div(gm - 8, 6) + 100100) * 1461, 4) + div(153 * mod(gm + 9, 12) + 2, 5) + gd - 34840408
  d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752
  return d
}

function d2g(jdn: number): GregorianDate {
  let j = 4 * jdn + 139361631
  j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908
  const i = div(mod(j, 1461), 4) * 5 + 308
  const gd = div(mod(i, 153), 5) + 1
  const gm = mod(div(i, 153), 12) + 1
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6)
  return { gy, gm, gd }
}

export function jalaliToGregorian(jy: number, jm: number, jd: number): GregorianDate {
  const r = jalCal(jy)
  return d2g(g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1)
}

export function gregorianToJalali(gy: number, gm: number, gd: number): JalaliDate {
  const jdn = g2d(gy, gm, gd)
  let jy = d2g(jdn).gy - 621
  const r = jalCal(jy)
  const jdn1f = g2d(r.gy, 3, r.march)
  let k = jdn - jdn1f

  if (k >= 0) {
    if (k <= 185) return { jy, jm: 1 + div(k, 31), jd: mod(k, 31) + 1 }
    k -= 186
  } else {
    jy -= 1
    k += 179
    if (r.leap === 1) k += 1
  }

  return { jy, jm: 7 + div(k, 30), jd: mod(k, 30) + 1 }
}

/** Length of a Jalali month: 31 for the first six, 30 for the next five, 29/30 for Esfand. */
export function jalaliDaysInMonth(jy: number, jm: number): number {
  if (jm <= 6) return 31
  if (jm <= 11) return 30
  return jalCal(jy).leap === 0 ? 30 : 29
}

/** Parses the `YYYY-MM-DD` prefix the API sends; rejects anything else. */
export function parseIsoDate(value: string): GregorianDate | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (!match) return null
  const gy = Number(match[1])
  const gm = Number(match[2])
  const gd = Number(match[3])
  if (gm < 1 || gm > 12 || gd < 1 || gd > 31) return null
  return { gy, gm, gd }
}

export function isoToJalali(value: string): JalaliDate | null {
  const parsed = parseIsoDate(value)
  if (!parsed) return null
  return gregorianToJalali(parsed.gy, parsed.gm, parsed.gd)
}

export function jalaliToIso(jy: number, jm: number, jd: number): string {
  const { gy, gm, gd } = jalaliToGregorian(jy, jm, jd)
  const pad = (part: number): string => String(part).padStart(2, '0')
  return `${gy}-${pad(gm)}-${pad(gd)}`
}

/** Long month name (e.g. «بهمن») in the active locale, using the Persian calendar. */
export function jalaliMonthName(jm: number, locale: string, jy: number): string {
  const { gy, gm, gd } = jalaliToGregorian(jy, jm, 15)
  return new Intl.DateTimeFormat(`${locale}-u-ca-persian`, {
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(gy, gm - 1, gd)))
}

/** Today in the Jalali calendar, read from the browser clock. */
export function todayJalali(): JalaliDate {
  const now = new Date()
  return gregorianToJalali(now.getFullYear(), now.getMonth() + 1, now.getDate())
}
