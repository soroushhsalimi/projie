<script setup lang="ts">
import { computed, ref } from 'vue'
import { formatDateTime, formatNumber } from '@/app/i18n'
import type { AccommodationRequest, AdminOverviewResponse } from '@/api/types'
import { useAuthStore } from '@/modules/auth/stores/auth'
import { adminApi } from '@/modules/dashboard/api'

const props = defineProps<{
  data: AdminOverviewResponse | null
  loading: boolean
  error: string
}>()

const emit = defineEmits<{
  (e: 'refresh'): void
  (
    e: 'navigate',
    tab: 'requests' | 'rooms' | 'residents' | 'audit' | 'payments' | 'maintenance',
    filter?: string,
  ): void
  (e: 'inspect-request', req: AccommodationRequest): void
}>()

const expiringBusy = ref(false)
const hasSlaAlerts = computed(() => {
  const s = props.data?.sla_alerts
  if (!s) return false
  return (
    s.expired_reservations > 0 ||
    s.expiring_soon_reservations > 0 ||
    s.stale_pending_requests > 0 ||
    s.open_maintenance_tickets > 0 ||
    s.overdue_payments > 0
  )
})

async function sweepExpired(): Promise<void> {
  expiringBusy.value = true
  try {
    await adminApi.expireStaleReservations()
    emit('refresh')
  } finally {
    expiringBusy.value = false
  }
}

const auth = useAuthStore()

const STATUS_META: Record<string, { label: string; cls: string }> = {
  draft: { label: 'پیش‌نویس', cls: 'bg-ink-100 text-ink-600 border-ink-200' },
  submitted: { label: 'ثبت‌شده', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  under_review: { label: 'در حال بررسی', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  info_requested: { label: 'نقص مدرک', cls: 'bg-orange-50 text-orange-800 border-orange-200' },
  approved: { label: 'تأییدشده', cls: 'bg-teal-50 text-teal-800 border-teal-200' },
  allocated: { label: 'تخت رزروشده', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  checked_in: { label: 'ساکن مقیم', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  completed: { label: 'تسویه‌شده', cls: 'bg-ink-100 text-ink-700 border-ink-200' },
  rejected: { label: 'ردشده', cls: 'bg-red-50 text-red-700 border-red-200' },
  cancelled: { label: 'لغوشده', cls: 'bg-ink-100 text-ink-600 border-ink-200' },
  withdrawn: { label: 'انصراف متقاضی', cls: 'bg-ink-100 text-ink-600 border-ink-200' },
  waitlisted: { label: 'لیست انتظار', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
}

function statusMeta(status: string) {
  return STATUS_META[status] ?? { label: status, cls: 'bg-ink-100 text-ink-700 border-ink-200' }
}

function formatTime(iso: string): string {
  return formatDateTime(iso)
}
</script>

<template>
  <div class="space-y-6">
    <div
      v-if="error"
      role="alert"
      class="flex items-center justify-between gap-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
    >
      <span>{{ error }}</span>
      <button
        type="button"
        class="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-50 whitespace-nowrap shrink-0"
        @click="emit('refresh')"
      >
        تلاش دوباره
      </button>
    </div>

    <!-- Loading skeleton -->
    <template v-if="loading && !data">
      <div class="grid grid-cols-2 lg:grid-cols-4 rounded-xl border border-ink-200/80 bg-white divide-x divide-x-reverse divide-ink-200/80">
        <div v-for="n in 4" :key="n" class="p-5 space-y-2.5">
          <div class="skeleton h-3.5 w-24" />
          <div class="skeleton h-8 w-16" />
          <div class="skeleton h-3 w-32" />
        </div>
      </div>
      <div class="grid gap-6 lg:grid-cols-3">
        <div class="lg:col-span-2 rounded-xl border border-ink-200/80 bg-white p-5 space-y-3">
          <div v-for="n in 4" :key="n" class="skeleton h-10 w-full" />
        </div>
        <div class="rounded-xl border border-ink-200/80 bg-white p-5 space-y-3">
          <div v-for="n in 4" :key="n" class="skeleton h-12 w-full" />
        </div>
      </div>
    </template>

    <template v-else-if="data">
      <!-- Single-elevation 4-column KPI strip -->
      <section aria-label="خلاصه وضعیت خوابگاه">
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 rounded-xl border border-ink-200/80 bg-white divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-ink-200/80">
          <div class="p-5">
            <p class="text-xs font-medium text-ink-500">نرخ اشغال ظرفیت</p>
            <p class="mt-2 text-2xl font-bold text-ink-950 tabular-nums">
              {{ formatNumber(data.metrics.occupancy_rate) }}٪
            </p>
            <p class="mt-1 text-xs text-ink-500 tabular-nums">
              {{ formatNumber(data.metrics.occupied_beds + data.metrics.reserved_beds) }} تخت پر یا رزرو از {{ formatNumber(data.metrics.total_beds) }} تخت
            </p>
          </div>

          <div class="p-5">
            <p class="text-xs font-medium text-ink-500">تخت‌های آماده تحویل</p>
            <p class="mt-2 text-2xl font-bold text-emerald-700 tabular-nums">
              {{ formatNumber(data.metrics.available_beds) }}
            </p>
            <p class="mt-1 text-xs text-ink-500 tabular-nums">
              {{ formatNumber(data.metrics.maintenance_beds) }} تخت در تعمیرات
            </p>
          </div>

          <div class="p-5">
            <p class="text-xs font-medium text-ink-500">درخواست‌های منتظر اقدام</p>
            <p class="mt-2 text-2xl font-bold text-amber-700 tabular-nums">
              {{ formatNumber(data.metrics.pending_requests) }}
            </p>
            <p class="mt-1 text-xs text-ink-500">
              <button
                type="button"
                class="font-medium text-teal-700 hover:underline"
                @click="emit('navigate', 'requests', 'submitted')"
              >
                مشاهده صف بررسی
              </button>
            </p>
          </div>

          <div class="p-5">
            <p class="text-xs font-medium text-ink-500">ساکنان مقیم فعلی</p>
            <p class="mt-2 text-2xl font-bold text-ink-950 tabular-nums">
              {{ formatNumber(data.metrics.active_residents) }}
            </p>
            <p class="mt-1 text-xs text-ink-500 tabular-nums">
              در {{ formatNumber(data.metrics.total_rooms) }} اتاق فعال
            </p>
          </div>
        </div>
      </section>

      <!-- SLA & Operational Alert Strip -->
      <section
        v-if="hasSlaAlerts && data.sla_alerts"
        aria-label="هشدارهای عملیاتی و SLA"
        class="rounded-xl border border-amber-200 bg-amber-50/70 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
      >
        <div class="flex flex-wrap items-center gap-3 text-xs text-amber-950 tabular-nums">
          <span class="font-bold">هشدارهای عملیاتی:</span>
          <button
            v-if="data.sla_alerts.expired_reservations > 0"
            type="button"
            class="rounded-lg border border-red-200 bg-white px-2.5 py-1 font-semibold text-red-700 hover:bg-red-50"
            :disabled="expiringBusy"
            @click="sweepExpired"
          >
            {{ expiringBusy ? 'در حال آزادسازی…' : `${formatNumber(data.sla_alerts.expired_reservations)} رزرو منقضی (پاک‌سازی)` }}
          </button>
          <button
            v-if="data.sla_alerts.expiring_soon_reservations > 0"
            type="button"
            class="rounded-lg border border-amber-200 bg-white px-2.5 py-1 font-medium text-amber-900 hover:bg-amber-100"
            @click="emit('navigate', 'requests', 'allocated')"
          >
            {{ formatNumber(data.sla_alerts.expiring_soon_reservations) }} رزرو در آستانه انقضا
          </button>
          <button
            v-if="data.sla_alerts.stale_pending_requests > 0"
            type="button"
            class="rounded-lg border border-amber-200 bg-white px-2.5 py-1 font-medium text-amber-900 hover:bg-amber-100"
            @click="emit('navigate', 'requests', 'submitted')"
          >
            {{ formatNumber(data.sla_alerts.stale_pending_requests) }} درخواست معطل بالای ۴۸ ساعت
          </button>
          <button
            v-if="data.sla_alerts.open_maintenance_tickets > 0"
            type="button"
            class="rounded-lg border border-amber-200 bg-white px-2.5 py-1 font-medium text-amber-900 hover:bg-amber-100"
            @click="emit('navigate', 'maintenance')"
          >
            {{ formatNumber(data.sla_alerts.open_maintenance_tickets) }} تیکت تعمیرات باز
          </button>
          <button
            v-if="data.sla_alerts.overdue_payments > 0"
            type="button"
            class="rounded-lg border border-red-200 bg-white px-2.5 py-1 font-medium text-red-700 hover:bg-red-50"
            @click="emit('navigate', 'payments')"
          >
            {{ formatNumber(data.sla_alerts.overdue_payments) }} صورت‌حساب معوق
          </button>
        </div>
      </section>

      <!-- Main two-column operational workspace -->
      <div class="grid gap-6 lg:grid-cols-12">
        <!-- Urgent Requests Action Queue -->
        <section class="lg:col-span-7 rounded-xl border border-ink-200/80 bg-white overflow-hidden">
          <div class="flex items-center justify-between border-b border-ink-200/80 px-5 py-4">
            <div>
              <h2 class="text-sm font-bold text-ink-950">صف اقدام فوری درخواست‌ها</h2>
              <p class="mt-0.5 text-xs text-ink-500">درخواست‌های در انتظار بررسی، تأیید یا تحویل تخت</p>
            </div>
            <button
              type="button"
              class="text-xs font-semibold text-teal-700 hover:underline whitespace-nowrap shrink-0"
              @click="emit('navigate', 'requests')"
            >
              همه درخواست‌ها
            </button>
          </div>

          <div v-if="data.urgent_requests.length === 0" class="px-5 py-10 text-center">
            <p class="text-sm font-medium text-ink-700">درخواست منتظر اقدامی وجود ندارد</p>
            <p class="mt-1 text-xs text-ink-500">همه درخواست‌های اسکان در حال حاضر تعیین تکلیف شده‌اند.</p>
          </div>

          <div v-else class="overflow-x-auto">
            <table class="w-full text-start text-sm">
              <thead>
                <tr class="border-b border-ink-100 bg-ink-50/60 text-xs font-medium text-ink-500">
                  <th class="px-5 py-2.5 text-start font-medium">کد پیگیری</th>
                  <th class="px-4 py-2.5 text-start font-medium">متقاضی</th>
                  <th class="px-4 py-2.5 text-start font-medium">وضعیت</th>
                  <th class="px-5 py-2.5 text-end font-medium">اقدام</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-ink-100">
                <tr
                  v-for="req in data.urgent_requests"
                  :key="req.id"
                  class="transition-colors hover:bg-ink-50/70"
                >
                  <td class="px-5 py-3 font-mono text-xs font-semibold text-ink-700 tabular-nums whitespace-nowrap" dir="ltr">
                    {{ req.tracking_code }}
                  </td>
                  <td class="px-4 py-3">
                    <p class="font-medium text-ink-900">{{ req.applicant_name }}</p>
                    <p class="mt-0.5 text-xs text-ink-500 truncate max-w-[220px]">
                      {{ req.preferred_block_name || 'بدون اولویت بلوک' }}
                    </p>
                  </td>
                  <td class="px-4 py-3 whitespace-nowrap">
                    <span
                      class="inline-block rounded-md border px-2 py-0.5 text-xs font-medium"
                      :class="statusMeta(req.status).cls"
                    >
                      {{ statusMeta(req.status).label }}
                    </span>
                  </td>
                  <td class="px-5 py-3 text-end whitespace-nowrap">
                    <button
                      type="button"
                      class="rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-xs font-semibold text-ink-800 transition hover:border-teal-500 hover:text-teal-700"
                      @click="emit('inspect-request', req)"
                    >
                      {{ req.status === 'approved' ? 'تخصیص تخت' : req.status === 'allocated' ? 'تحویل کلید' : 'بررسی' }}
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <!-- Block Occupancy Breakdown -->
        <section class="lg:col-span-5 rounded-xl border border-ink-200/80 bg-white overflow-hidden">
          <div class="flex items-center justify-between border-b border-ink-200/80 px-5 py-4">
            <div>
              <h2 class="text-sm font-bold text-ink-950">وضعیت ظرفیت بلوک‌ها</h2>
              <p class="mt-0.5 text-xs text-ink-500">تفکیک اشغال و تخت‌های آزاد به تفکیک ساختمان</p>
            </div>
            <button
              type="button"
              class="text-xs font-semibold text-teal-700 hover:underline whitespace-nowrap shrink-0"
              @click="emit('navigate', 'rooms')"
            >
              مدیریت اتاق‌ها
            </button>
          </div>

          <div class="divide-y divide-ink-100">
            <div
              v-for="block in data.blocks"
              :key="block.id"
              class="px-5 py-4 transition-colors hover:bg-ink-50/50"
            >
              <div class="flex items-center justify-between gap-3">
                <button
                  type="button"
                  class="text-start text-sm font-semibold text-ink-900 hover:text-teal-700"
                  @click="emit('navigate', 'rooms', block.id)"
                >
                  {{ block.name }}
                </button>
                <span class="font-mono text-xs font-semibold text-ink-700 tabular-nums">
                  {{ formatNumber(block.occupancy_rate) }}٪
                </span>
              </div>

              <div class="mt-2 h-2 w-full overflow-hidden rounded-sm bg-ink-100">
                <div
                  class="h-full bg-teal-600 transition-all"
                  :style="{ width: `${block.occupancy_rate}%` }"
                />
              </div>

              <div class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-500 tabular-nums">
                <span>سرپرست: {{ block.supervisor_name }}</span>
                <span aria-hidden="true">·</span>
                <span>{{ formatNumber(block.occupied_beds) }} اشغال</span>
                <span aria-hidden="true">·</span>
                <span>{{ formatNumber(block.reserved_beds) }} رزرو</span>
                <span aria-hidden="true">·</span>
                <span class="font-medium text-emerald-700">{{ formatNumber(block.available_beds) }} آزاد</span>
              </div>
            </div>
          </div>
        </section>
      </div>

      <!-- Recent Activity Log -->
      <section class="rounded-xl border border-ink-200/80 bg-white overflow-hidden">
        <div class="flex items-center justify-between border-b border-ink-200/80 px-5 py-4">
          <div>
            <h2 class="text-sm font-bold text-ink-950">آخرین رویدادهای ثبت‌شده</h2>
            <p class="mt-0.5 text-xs text-ink-500">گزارش لحظه‌ای تخصیص‌ها و تغییرات مدیریتی</p>
          </div>
          <button
            v-if="auth.user?.role === 'admin'"
            type="button"
            class="text-xs font-semibold text-teal-700 hover:underline whitespace-nowrap shrink-0"
            @click="emit('navigate', 'audit')"
          >
            گزارش کامل
          </button>
        </div>

        <div class="divide-y divide-ink-100">
          <div
            v-for="entry in data.recent_audit"
            :key="entry.id"
            class="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <p class="text-sm text-ink-800">{{ entry.summary }}</p>
            <div class="flex items-center gap-2 text-xs text-ink-500 whitespace-nowrap shrink-0 tabular-nums">
              <span>{{ entry.actorName }}</span>
              <span aria-hidden="true">·</span>
              <span>{{ formatTime(entry.timestamp) }}</span>
            </div>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>
