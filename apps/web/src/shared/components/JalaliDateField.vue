<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { formatNumber } from '@/app/i18n'
import {
  isoToJalali,
  jalaliDaysInMonth,
  jalaliMonthName,
  jalaliToIso,
  todayJalali,
} from '@/shared/jalali'

const props = withDefaults(
  defineProps<{
    /** ISO `YYYY-MM-DD` (Gregorian) — the transport format the API expects. */
    modelValue: string
    id?: string
    /** How many Jalali years ahead of the current one the field offers. */
    yearsAhead?: number
    invalid?: boolean
  }>(),
  { id: 'jalali-date', yearsAhead: 3, invalid: false },
)

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const { t, locale } = useI18n()

const currentYear = todayJalali().jy
const year = ref(0)
const month = ref(0)
const day = ref(0)

const years = computed(() =>
  Array.from({ length: props.yearsAhead + 1 }, (_, index) => currentYear + index),
)

const months = computed(() =>
  Array.from({ length: 12 }, (_, index) => ({
    value: index + 1,
    label: jalaliMonthName(index + 1, locale.value, year.value || currentYear),
  })),
)

const lastDay = computed(() =>
  month.value ? jalaliDaysInMonth(year.value || currentYear, month.value) : 31,
)

const days = computed(() => Array.from({ length: lastDay.value }, (_, index) => index + 1))

/** Years are not quantities: format them without a thousands separator («۱۴۰۵», not «۱٬۴۰۵»). */
function yearLabel(value: number): string {
  return new Intl.NumberFormat(locale.value, { useGrouping: false }).format(value)
}

watch(
  () => props.modelValue,
  (value) => {
    const parsed = value ? isoToJalali(value) : null
    year.value = parsed?.jy ?? 0
    month.value = parsed?.jm ?? 0
    day.value = parsed?.jd ?? 0
  },
  { immediate: true },
)

watch(lastDay, (max) => {
  if (day.value > max) day.value = max
})

watch([year, month, day], () => {
  if (!year.value || !month.value || !day.value) return
  const next = jalaliToIso(year.value, month.value, day.value)
  if (next !== props.modelValue) emit('update:modelValue', next)
})
</script>

<template>
  <div
    :id="id"
    class="grid grid-cols-[minmax(0,0.85fr)_minmax(0,1.5fr)_minmax(0,0.85fr)] gap-2"
    role="group"
  >
    <select
      :id="`${id}-day`"
      v-model.number="day"
      class="field-input !px-2.5 !text-[0.82rem]"
      :aria-label="t('common.date.day')"
      :aria-invalid="invalid"
    >
      <option :value="0" disabled>{{ t('common.date.day') }}</option>
      <option v-for="value in days" :key="value" :value="value">{{ formatNumber(value) }}</option>
    </select>
    <select
      :id="`${id}-month`"
      v-model.number="month"
      class="field-input !px-2.5 !text-[0.82rem]"
      :aria-label="t('common.date.month')"
      :aria-invalid="invalid"
    >
      <option :value="0" disabled>{{ t('common.date.month') }}</option>
      <option v-for="entry in months" :key="entry.value" :value="entry.value">
        {{ entry.label }}
      </option>
    </select>
    <select
      :id="`${id}-year`"
      v-model.number="year"
      class="field-input !px-2.5 !text-[0.82rem]"
      :aria-label="t('common.date.year')"
      :aria-invalid="invalid"
    >
      <option :value="0" disabled>{{ t('common.date.year') }}</option>
      <option v-for="value in years" :key="value" :value="value">{{ yearLabel(value) }}</option>
    </select>
  </div>
</template>
