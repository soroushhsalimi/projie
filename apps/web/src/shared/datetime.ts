import { i18n } from '@/app/i18n'

/**
 * The single date/time formatting layer (AGENTS.md §10.3).
 *
 * The calendar is explicit so every browser renders Jalali dates: relying on the `fa-IR`
 * default is not portable across engines. Persian digits stay the fa-IR default; other
 * locales use Latin digits so numbers match their surrounding text.
 */
function options(styles: Intl.DateTimeFormatOptions): Intl.DateTimeFormatOptions {
  const locale = i18n.global.locale.value
  return {
    calendar: 'persian',
    numberingSystem: locale.startsWith('fa') ? 'arabext' : 'latn',
    timeZone: 'UTC',
    ...styles,
  }
}

function toDate(value: string | Date): Date {
  return typeof value === 'string' ? new Date(value) : value
}

export function formatDate(value: string | Date): string {
  return new Intl.DateTimeFormat(
    i18n.global.locale.value,
    options({ dateStyle: 'medium' }),
  ).format(toDate(value))
}

export function formatDateTime(value: string | Date): string {
  return new Intl.DateTimeFormat(
    i18n.global.locale.value,
    options({ dateStyle: 'short', timeStyle: 'short' }),
  ).format(toDate(value))
}
