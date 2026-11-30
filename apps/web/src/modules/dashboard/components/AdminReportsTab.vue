<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import { ApiError } from '@/api/client'
import type { AdminReportResponse, RequestStatus } from '@/api/types'
import { formatNumber } from '@/app/i18n'
import { adminApi } from '@/modules/dashboard/api'

const data = ref<AdminReportResponse | null>(null)
const loading = ref(false)
const exporting = ref(false)
const exportStatusFilter = ref<'all' | string>('all')
const error = ref('')

const STATUS_LABELS: Record<RequestStatus, string> = {
  draft: 'پیش‌نویس',
  submitted: 'ثبت‌شده',
  under_review: 'در حال بررسی',
  info_requested: 'نقص مدرک',
  approved: 'تأییدشده',
  waitlisted: 'لیست انتظار',
  allocated: 'تخت رزروشده',
  checked_in: 'ساکن مقیم',
  completed: 'تسویه‌شده',
  rejected: 'ردشده',
  cancelled: 'لغوشده',
  withdrawn: 'انصراف متقاضی',
}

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
    error.value = err instanceof ApiError ? err.message : 'دریافت گزارش‌های مدیریتی انجام نشد.'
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
    error.value = err instanceof Error ? err.message : 'دریافت خروجی CSV انجام نشد.'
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
        <h2 class="text-sm font-bold text-ink-950">گزارش‌های تحلیلی و خروجی اکسل</h2>
        <p class="mt-0.5 text-xs text-ink-500">
          آمار قیف پذیرش، نرخ اشغال بلوک‌ها، برآورد درآمد ماهانه و خروجی استاندارد CSV
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2.5">
        <select
          v-model="exportStatusFilter"
          aria-label="فیلتر وضعیت خروجی CSV"
          class="rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-xs text-ink-800 focus:border-teal-600 focus:outline-none"
        >
          <option value="all">همه وضعیت‌های درخواست</option>
          <option value="submitted">ثبت‌شده</option>
          <option value="approved">تأییدشده</option>
          <option value="allocated">تخت رزروشده</option>
          <option value="checked_in">ساکن مقیم</option>
          <option value="completed">تسویه‌شده</option>
          <option value="rejected">ردشده</option>
        </select>

        <button
          type="button"
          class="rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-ink-50 whitespace-nowrap"
          :disabled="loading"
          @click="load"
        >
          بروزرسانی
        </button>

        <button
          type="button"
          class="rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap"
          :disabled="exporting"
          @click="handleExportCsv"
        >
          {{ exporting ? 'در حال آماده‌سازی…' : 'خروجی اکسل (CSV)' }}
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
      <section class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 rounded-xl border border-ink-200/80 bg-white divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-ink-200/80">
        <div class="p-5">
          <p class="text-xs font-medium text-ink-500">کل درخواست‌های ثبت‌شده</p>
          <p class="mt-2 text-2xl font-bold text-ink-950 tabular-nums">
            {{ formatNumber(data.summary.total_requests) }}
          </p>
          <p class="mt-1 text-xs text-ink-500">در محدوده بلوک‌های مجاز شما</p>
        </div>

        <div class="p-5">
          <p class="text-xs font-medium text-ink-500">نرخ اشغال فعلی</p>
          <p class="mt-2 text-2xl font-bold text-teal-700 tabular-nums">
            {{ formatNumber(data.summary.occupancy_rate) }}٪
          </p>
          <p class="mt-1 text-xs text-ink-500 tabular-nums">
            {{ formatNumber(data.summary.active_residents) }} ساکن مقیم فعال
          </p>
        </div>

        <div class="p-5">
          <p class="text-xs font-medium text-ink-500">نرخ تأیید درخواست‌ها</p>
          <p class="mt-2 text-2xl font-bold text-emerald-700 tabular-nums">
            {{ formatNumber(data.summary.approval_rate) }}٪
          </p>
          <p class="mt-1 text-xs text-ink-500">نسبت پرونده‌های تأیید به تصمیم‌گیری‌شده</p>
        </div>

        <div class="p-5">
          <p class="text-xs font-medium text-ink-500">درآمد ماهانه برآوردی</p>
          <p class="mt-2 text-2xl font-bold text-ink-950 tabular-nums">
            {{ formatNumber(data.summary.projected_monthly_revenue_toman) }}
          </p>
          <p class="mt-1 text-xs text-ink-500">تومان (مجموع تخت‌های اشغال و رزرو)</p>
        </div>
      </section>

      <!-- Financial Collection Summary -->
      <section class="grid grid-cols-1 sm:grid-cols-2 rounded-xl border border-ink-200/80 bg-white divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-ink-200/80">
        <div class="p-5">
          <p class="text-xs font-medium text-ink-500">شهریه وصول‌شده (ثبت‌شده در بخش مالی)</p>
          <p class="mt-2 text-2xl font-bold text-emerald-700 tabular-nums">
            {{ formatNumber(data.summary.collected_payments_toman ?? 0) }}
          </p>
          <p class="mt-1 text-xs text-ink-500">تومان</p>
        </div>
        <div class="p-5">
          <p class="text-xs font-medium text-ink-500">مطالبات معوق و در انتظار پرداخت</p>
          <p class="mt-2 text-2xl font-bold text-amber-700 tabular-nums">
            {{ formatNumber(data.summary.pending_payments_toman ?? 0) }}
          </p>
          <p class="mt-1 text-xs text-ink-500">تومان</p>
        </div>
      </section>

      <!-- Funnel & Rejection Reasons -->
      <div class="grid gap-6 lg:grid-cols-12">
        <section class="lg:col-span-7 rounded-xl border border-ink-200/80 bg-white overflow-hidden">
          <div class="border-b border-ink-200/80 px-5 py-4">
            <h3 class="text-sm font-bold text-ink-950">قیف وضعیت درخواست‌های اسکان</h3>
            <p class="mt-0.5 text-xs text-ink-500">توزیع تعداد پرونده‌ها در هر مرحله از چرخه پذیرش</p>
          </div>

          <div class="divide-y divide-ink-100 px-5 py-2">
            <div v-for="row in data.funnel" :key="row.status" class="py-3">
              <div class="flex items-center justify-between text-xs">
                <span class="font-medium text-ink-800">{{ STATUS_LABELS[row.status] || row.status }}</span>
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
            <h3 class="text-sm font-bold text-ink-950">دلایل پرتکرار رد درخواست</h3>
            <p class="mt-0.5 text-xs text-ink-500">بررسی علت عدم پذیرش متقاضیان برای برنامه‌ریزی ظرفیت</p>
          </div>

          <div v-if="data.rejection_reasons.length === 0" class="px-5 py-10 text-center text-xs text-ink-500">
            تاکنون درخواست ردشده‌ای ثبت نشده است.
          </div>

          <ul v-else class="divide-y divide-ink-100">
            <li
              v-for="item in data.rejection_reasons"
              :key="item.reason"
              class="flex items-center justify-between gap-3 px-5 py-3.5 text-sm"
            >
              <span class="text-ink-800">{{ item.reason }}</span>
              <span class="rounded-md bg-red-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-red-700 tabular-nums">
                {{ formatNumber(item.count) }} مورد
              </span>
            </li>
          </ul>
        </section>
      </div>

      <!-- Block Utilization & Revenue Table -->
      <section class="rounded-xl border border-ink-200/80 bg-white overflow-hidden">
        <div class="border-b border-ink-200/80 px-5 py-4">
          <h3 class="text-sm font-bold text-ink-950">بهره‌وری و درآمد به تفکیک بلوک</h3>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full text-start text-sm">
            <thead>
              <tr class="border-b border-ink-100 bg-ink-50/60 text-xs font-medium text-ink-500">
                <th class="px-5 py-3 text-start font-medium">نام بلوک</th>
                <th class="px-4 py-3 text-start font-medium">اتاق</th>
                <th class="px-4 py-3 text-start font-medium">تخت کل</th>
                <th class="px-4 py-3 text-start font-medium">اشغال / رزرو</th>
                <th class="px-4 py-3 text-start font-medium">آزاد</th>
                <th class="px-4 py-3 text-start font-medium">درصد اشغال</th>
                <th class="px-5 py-3 text-end font-medium">درآمد ماهانه برآوردی (تومان)</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ink-100 tabular-nums">
              <tr v-for="b in data.block_utilization" :key="b.id" class="hover:bg-ink-50/50">
                <td class="px-5 py-3 font-semibold text-ink-900">{{ b.name }}</td>
                <td class="px-4 py-3 text-ink-700">{{ formatNumber(b.total_rooms) }}</td>
                <td class="px-4 py-3 text-ink-700">{{ formatNumber(b.total_beds) }}</td>
                <td class="px-4 py-3 text-ink-700">{{ formatNumber(b.occupied_beds + b.reserved_beds) }}</td>
                <td class="px-4 py-3 font-semibold text-emerald-700">{{ formatNumber(b.available_beds) }}</td>
                <td class="px-4 py-3 font-mono text-xs font-semibold text-ink-800">{{ formatNumber(b.occupancy_rate) }}٪</td>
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
