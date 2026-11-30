<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { ApiError } from '@/api/client'
import type { AdminReportResponse } from '@/api/types'
import { formatNumber } from '@/app/i18n'
import { adminApi } from '@/modules/dashboard/api'

const { t, locale } = useI18n()

const data = ref<AdminReportResponse | null>(null)
const loading = ref(false)
const exporting = ref(false)
const exportStatusFilter = ref<'all' | string>('all')
const error = ref('')

const pctSuffix = computed(() => (locale.value === 'fa-IR' ? '٪' : '%'))

const maxFunnelCount = computed(() => {
  if (!data.value || data.value.funnel.length === 0) return 1
  return Math.max(1, ...data.value.funnel.map((f) => f.count))
})

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    data.value = await adminApi.reports()
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : t('reports.fetchError')
  } finally {
    loading.value = false
  }
}

async function handleExportCsv(): Promise<void> {
  exporting.value = true
  error.value = ''
  try {
    await adminApi.downloadReportCsv(exportStatusFilter.value)
  } catch (err) {
    error.value = err instanceof Error ? err.message : t('reports.exportError')
  } finally {
    exporting.value = false
  }
}

onMounted(() => {
  void load()
})
</script>

<template>
  <div class="space-y-6">
    <!-- Toolbar -->
    <div class="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-ink-200/80 bg-white px-5 py-4">
      <div>
        <h2 class="text-sm font-bold text-ink-950">{{ t('reports.title') }}</h2>
        <p class="mt-0.5 text-xs text-ink-500">
          {{ t('reports.subtitle') }}
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2.5">
        <select
          v-model="exportStatusFilter"
          :aria-label="t('reports.exportFilterAria')"
          class="rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-xs text-ink-800 focus:border-teal-600 focus:outline-none"
        >
          <option value="all">{{ t('reports.allStatuses') }}</option>
          <option value="submitted">{{ t('dashboard.requestStatus.submitted') }}</option>
          <option value="approved">{{ t('dashboard.requestStatus.approved') }}</option>
          <option value="allocated">{{ t('dashboard.requestStatus.allocated') }}</option>
          <option value="checked_in">{{ t('dashboard.requestStatus.checked_in') }}</option>
          <option value="completed">{{ t('dashboard.requestStatus.completed') }}</option>
          <option value="rejected">{{ t('dashboard.requestStatus.rejected') }}</option>
        </select>

        <button
          type="button"
          class="rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-ink-50 whitespace-nowrap"
          :disabled="loading"
          @click="load"
        >
          {{ t('common.refresh') }}
        </button>

        <button
          type="button"
          class="rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap"
          :disabled="exporting"
          @click="handleExportCsv"
        >
          {{ exporting ? t('reports.exporting') : t('reports.exportCsv') }}
        </button>
      </div>
    </div>

    <div
      v-if="error"
      role="alert"
      class="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
    >
      {{ error }}
    </div>

    <div v-if="loading && !data" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      <div v-for="n in 4" :key="n" class="rounded-xl border border-ink-200/80 bg-white p-5 space-y-2">
        <div class="skeleton h-3.5 w-24" />
        <div class="skeleton h-7 w-20" />
      </div>
    </div>

    <template v-else-if="data">
      <!-- 4-column Single-Elevation Summary Strip -->
      <section class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 rounded-xl border border-ink-200/80 bg-white divide-y sm:divide-y-0 sm:divide-x sm:rtl:divide-x-reverse divide-ink-200/80">
        <div class="p-5">
          <p class="text-xs font-medium text-ink-500">{{ t('reports.totalRequests') }}</p>
          <p class="mt-2 text-2xl font-bold text-ink-950 tabular-nums">
            {{ formatNumber(data.summary.total_requests) }}
          </p>
          <p class="mt-1 text-xs text-ink-500">{{ t('reports.scopedNote') }}</p>
        </div>

        <div class="p-5">
          <p class="text-xs font-medium text-ink-500">{{ t('reports.occupancyRate') }}</p>
          <p class="mt-2 text-2xl font-bold text-teal-700 tabular-nums">
            {{ formatNumber(data.summary.occupancy_rate) }}{{ pctSuffix }}
          </p>
          <p class="mt-1 text-xs text-ink-500 tabular-nums">
            {{ t('reports.activeResidents', { count: formatNumber(data.summary.active_residents) }) }}
          </p>
        </div>

        <div class="p-5">
          <p class="text-xs font-medium text-ink-500">{{ t('reports.approvalRate') }}</p>
          <p class="mt-2 text-2xl font-bold text-emerald-700 tabular-nums">
            {{ formatNumber(data.summary.approval_rate) }}{{ pctSuffix }}
          </p>
          <p class="mt-1 text-xs text-ink-500">{{ t('reports.approvalRatioNote') }}</p>
        </div>

        <div class="p-5">
          <p class="text-xs font-medium text-ink-500">{{ t('reports.projectedRevenue') }}</p>
          <p class="mt-2 text-2xl font-bold text-ink-950 tabular-nums">
            {{ formatNumber(data.summary.projected_monthly_revenue_toman) }}
          </p>
          <p class="mt-1 text-xs text-ink-500">{{ t('reports.projectedRevenueNote') }}</p>
        </div>
      </section>

      <!-- Financial Collection Summary -->
      <section class="grid grid-cols-1 sm:grid-cols-2 rounded-xl border border-ink-200/80 bg-white divide-y sm:divide-y-0 sm:divide-x sm:rtl:divide-x-reverse divide-ink-200/80">
        <div class="p-5">
          <p class="text-xs font-medium text-ink-500">{{ t('reports.collectedTuition') }}</p>
          <p class="mt-2 text-2xl font-bold text-emerald-700 tabular-nums">
            {{ formatNumber(data.summary.collected_payments_toman ?? 0) }}
          </p>
          <p class="mt-1 text-xs text-ink-500">{{ t('common.toman') }}</p>
        </div>
        <div class="p-5">
          <p class="text-xs font-medium text-ink-500">{{ t('reports.pendingReceivables') }}</p>
          <p class="mt-2 text-2xl font-bold text-amber-700 tabular-nums">
            {{ formatNumber(data.summary.pending_payments_toman ?? 0) }}
          </p>
          <p class="mt-1 text-xs text-ink-500">{{ t('common.toman') }}</p>
        </div>
      </section>

      <!-- Funnel & Rejection Reasons -->
      <div class="grid gap-6 lg:grid-cols-12">
        <section class="lg:col-span-7 rounded-xl border border-ink-200/80 bg-white overflow-hidden">
          <div class="border-b border-ink-200/80 px-5 py-4">
            <h3 class="text-sm font-bold text-ink-950">{{ t('reports.funnelTitle') }}</h3>
            <p class="mt-0.5 text-xs text-ink-500">{{ t('reports.funnelSubtitle') }}</p>
          </div>

          <div class="divide-y divide-ink-100 px-5 py-2">
            <div v-for="row in data.funnel" :key="row.status" class="py-3">
              <div class="flex items-center justify-between text-xs">
                <span class="font-medium text-ink-800">{{ t(`dashboard.requestStatus.${row.status}`) || row.status }}</span>
                <span class="font-mono font-semibold text-ink-950 tabular-nums">{{ formatNumber(row.count) }}</span>
              </div>
              <div class="mt-1.5 h-2 w-full overflow-hidden rounded-sm bg-ink-100">
                <div
                  class="h-full bg-teal-600 transition-all"
                  :style="{ width: `${Math.round((row.count / maxFunnelCount) * 100)}%` }"
                />
              </div>
            </div>
          </div>
        </section>

        <section class="lg:col-span-5 rounded-xl border border-ink-200/80 bg-white overflow-hidden">
          <div class="border-b border-ink-200/80 px-5 py-4">
            <h3 class="text-sm font-bold text-ink-950">{{ t('reports.rejectionTitle') }}</h3>
            <p class="mt-0.5 text-xs text-ink-500">{{ t('reports.rejectionSubtitle') }}</p>
          </div>

          <div v-if="data.rejection_reasons.length === 0" class="px-5 py-10 text-center text-xs text-ink-500">
            {{ t('reports.noRejections') }}
          </div>

          <ul v-else class="divide-y divide-ink-100">
            <li
              v-for="item in data.rejection_reasons"
              :key="item.reason"
              class="flex items-center justify-between gap-3 px-5 py-3.5 text-sm"
            >
              <span class="text-ink-800">{{ item.reason }}</span>
              <span class="rounded-md bg-red-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-red-700 tabular-nums">
                {{ t('reports.caseCount', { count: formatNumber(item.count) }) }}
              </span>
            </li>
          </ul>
        </section>
      </div>

      <!-- Block Utilization & Revenue Table -->
      <section class="rounded-xl border border-ink-200/80 bg-white overflow-hidden">
        <div class="border-b border-ink-200/80 px-5 py-4">
          <h3 class="text-sm font-bold text-ink-950">{{ t('reports.blockTableTitle') }}</h3>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full text-start text-sm">
            <thead>
              <tr class="border-b border-ink-100 bg-ink-50/60 text-xs font-medium text-ink-500">
                <th class="px-5 py-3 text-start font-medium">{{ t('reports.colBlock') }}</th>
                <th class="px-4 py-3 text-start font-medium">{{ t('reports.colRooms') }}</th>
                <th class="px-4 py-3 text-start font-medium">{{ t('reports.colTotalBeds') }}</th>
                <th class="px-4 py-3 text-start font-medium">{{ t('reports.colUsedBeds') }}</th>
                <th class="px-4 py-3 text-start font-medium">{{ t('reports.colFreeBeds') }}</th>
                <th class="px-4 py-3 text-start font-medium">{{ t('reports.colOccupancy') }}</th>
                <th class="px-5 py-3 text-end font-medium">{{ t('reports.colRevenue') }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ink-100 tabular-nums">
              <tr v-for="b in data.block_utilization" :key="b.id" class="hover:bg-ink-50/50">
                <td class="px-5 py-3 font-semibold text-ink-900">{{ b.name }}</td>
                <td class="px-4 py-3 text-ink-700">{{ formatNumber(b.total_rooms) }}</td>
                <td class="px-4 py-3 text-ink-700">{{ formatNumber(b.total_beds) }}</td>
                <td class="px-4 py-3 text-ink-700">{{ formatNumber(b.occupied_beds + b.reserved_beds) }}</td>
                <td class="px-4 py-3 font-semibold text-emerald-700">{{ formatNumber(b.available_beds) }}</td>
                <td class="px-4 py-3 font-mono text-xs font-semibold text-ink-800">{{ formatNumber(b.occupancy_rate) }}{{ pctSuffix }}</td>
                <td class="px-5 py-3 text-end font-semibold text-ink-950">
                  {{ formatNumber(b.projected_monthly_revenue_toman) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </div>
</template>
