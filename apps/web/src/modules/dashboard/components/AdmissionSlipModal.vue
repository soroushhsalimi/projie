<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { formatDate, formatNumber } from '@/app/i18n'
import BrandMark from '@/shared/components/BrandMark.vue'

const { t } = useI18n()

export interface AdmissionSlipData {
  trackingCode: string
  residentName: string
  nationalCode: string
  email: string
  phone: string
  organization: string
  blockName: string
  roomAndBed: string
  desiredMonths: number
  statusLabel: string
  issuedAt: string
  rules?: string
}

defineProps<{
  slip: AdmissionSlipData | null
}>()

const emit = defineEmits<{
  (e: 'close'): void
}>()

function triggerPrint(): void {
  if (typeof window !== 'undefined' && typeof window.print === 'function') {
    window.print()
  }
}
</script>

<template>
  <div
    v-if="slip"
    class="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/45 p-4 backdrop-blur-sm print-sheet"
    role="dialog"
    aria-modal="true"
    aria-labelledby="admission-slip-title"
    @click.self="emit('close')"
  >
    <div class="w-full max-w-2xl rounded-xl border border-ink-200 bg-white shadow-xl overflow-hidden print-sheet">
      <div class="no-print flex items-center justify-between border-b border-ink-200 bg-ink-50/70 px-5 py-3.5">
        <span class="text-xs font-bold text-ink-800">{{ t('admissionSlip.previewTitle') }}</span>
        <div class="flex items-center gap-2">
          <button
            type="button"
            class="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
            @click="triggerPrint"
          >
            {{ t('admissionSlip.print') }}
          </button>
          <button
            type="button"
            class="rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-xs font-medium text-ink-700 hover:bg-ink-100"
            @click="emit('close')"
          >
            {{ t('common.close') }}
          </button>
        </div>
      </div>

      <div class="p-6 sm:p-8 space-y-6 text-ink-900">
        <div class="flex items-start justify-between border-b-2 border-ink-900 pb-4">
          <div class="flex items-center gap-3">
            <BrandMark :size="36" decorative />
            <div>
              <h2 id="admission-slip-title" class="text-lg font-extrabold text-ink-950">
                {{ t('admissionSlip.headerTitle') }}
              </h2>
              <p class="mt-0.5 text-xs text-ink-500">
                {{ t('admissionSlip.headerSubtitle') }}
              </p>
            </div>
          </div>

          <div class="text-end text-xs space-y-1 tabular-nums">
            <p>
              <span class="text-ink-500">{{ t('admissionSlip.trackingCode') }}</span>
              <span class="ms-1 font-mono font-bold text-ink-950" dir="ltr">{{ slip.trackingCode }}</span>
            </p>
            <p>
              <span class="text-ink-500">{{ t('admissionSlip.issuedAt') }}</span>
              <span class="ms-1 font-semibold text-ink-900">{{ formatDate(slip.issuedAt) }}</span>
            </p>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-4 rounded-lg border border-ink-200 bg-ink-50/40 p-4 text-xs">
          <div>
            <span class="text-ink-500">{{ t('admissionSlip.residentName') }}</span>
            <p class="mt-1 text-sm font-bold text-ink-950">{{ slip.residentName }}</p>
          </div>
          <div>
            <span class="text-ink-500">{{ t('admissionSlip.nationalCode') }}</span>
            <p class="mt-1 font-mono text-sm font-semibold text-ink-900 tabular-nums" dir="ltr">
              {{ slip.nationalCode }}
            </p>
          </div>
          <div>
            <span class="text-ink-500">{{ t('admissionSlip.phone') }}</span>
            <p class="mt-1 font-mono font-medium text-ink-900 tabular-nums" dir="ltr">{{ slip.phone }}</p>
          </div>
          <div>
            <span class="text-ink-500">{{ t('admissionSlip.email') }}</span>
            <p class="mt-1 font-mono font-medium text-ink-900" dir="ltr">{{ slip.email }}</p>
          </div>
          <div class="col-span-2">
            <span class="text-ink-500">{{ t('admissionSlip.organization') }}</span>
            <p class="mt-1 font-medium text-ink-900">{{ slip.organization }}</p>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-lg border border-teal-200 bg-teal-50/40 p-4 text-xs">
          <div>
            <span class="text-ink-500">{{ t('admissionSlip.block') }}</span>
            <p class="mt-1 font-bold text-ink-950">{{ slip.blockName }}</p>
          </div>
          <div>
            <span class="text-ink-500">{{ t('admissionSlip.roomAndBed') }}</span>
            <p class="mt-1 font-bold text-teal-900 tabular-nums">{{ slip.roomAndBed }}</p>
          </div>
          <div>
            <span class="text-ink-500">{{ t('admissionSlip.durationAndStatus') }}</span>
            <p class="mt-1 font-semibold text-ink-900 tabular-nums">
              {{
                t('admissionSlip.durationText', {
                  months: formatNumber(slip.desiredMonths),
                  status: slip.statusLabel,
                })
              }}
            </p>
          </div>
        </div>

        <div class="rounded-lg border border-ink-200 p-4 text-xs leading-6 text-ink-700 space-y-1">
          <p class="font-bold text-ink-900">{{ t('admissionSlip.rulesHeading') }}</p>
          <p>{{ slip.rules || t('admissionSlip.defaultRules') }}</p>
        </div>

        <div class="grid grid-cols-2 gap-8 pt-6 text-xs text-ink-700">
          <div class="border-t border-ink-300 pt-3 text-center">
            {{ t('admissionSlip.residentSignature') }}
          </div>
          <div class="border-t border-ink-300 pt-3 text-center">
            {{ t('admissionSlip.managerSignature') }}
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
