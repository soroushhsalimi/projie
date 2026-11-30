import { format as formatJalali, isValid } from 'date-fns-jalali'
import { faIR as jalaliFaIR } from 'date-fns-jalali/locale'
import { createI18n } from 'vue-i18n'

import enUS from '@/locales/en-US'
import faIR from '@/locales/fa-IR'

export const SUPPORTED_LOCALES = ['fa-IR', 'en-US'] as const
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number]

export const DEFAULT_LOCALE: SupportedLocale = 'fa-IR'
const LOCALE_STORAGE_KEY = 'sara_locale'

function readInitialLocale(): SupportedLocale {
  if (typeof window === 'undefined') return DEFAULT_LOCALE
  try {
    const saved = window.sessionStorage.getItem(LOCALE_STORAGE_KEY)
    if (saved === 'fa-IR' || saved === 'en-US') return saved
  } catch {
    // Ignore storage access restriction
  }
  return DEFAULT_LOCALE
}

export const i18n = createI18n({
  legacy: false,
  locale: readInitialLocale(),
  fallbackLocale: 'en-US',
  messages: {
    'fa-IR': faIR,
    'en-US': enUS,
  },
})

export function applyDocumentLocale(locale: SupportedLocale): void {
  if (typeof document === 'undefined') return
  document.documentElement.lang = locale
  document.documentElement.dir = locale === 'fa-IR' ? 'rtl' : 'ltr'
}

export function setLocale(locale: SupportedLocale): void {
  i18n.global.locale.value = locale
  applyDocumentLocale(locale)
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(LOCALE_STORAGE_KEY, locale)
    } catch {
      // Ignore storage access restriction
    }
  }
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat(i18n.global.locale.value).format(value)
}

export function toPersianDigits(input: string): string {
  const digits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹']
  return input.replace(/\d/g, (d) => digits[Number(d)] ?? d)
}

export function formatDate(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value
  if (!isValid(date)) return '—'
  if (i18n.global.locale.value === 'fa-IR') {
    return toPersianDigits(formatJalali(date, 'yyyy/MM/dd', { locale: jalaliFaIR }))
  }
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(date)
}

export function formatDateTime(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value
  if (!isValid(date)) return '—'
  if (i18n.global.locale.value === 'fa-IR') {
    return toPersianDigits(formatJalali(date, 'yyyy/MM/dd · HH:mm', { locale: jalaliFaIR }))
  }
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(date)
}
