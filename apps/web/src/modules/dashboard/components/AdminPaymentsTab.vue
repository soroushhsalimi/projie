<script setup lang="ts">
import { computed, reactive, ref } from 'vue'

import { ApiError } from '@/api/client'
import { formatDate, formatNumber } from '@/app/i18n'
import type {
  AccommodationRequest,
  AdminPaymentsResponse,
  PaymentMethod,
  PaymentRecord,
  PaymentStatus,
} from '@/api/types'
import { adminApi } from '@/modules/dashboard/api'

const emit = defineEmits<{
  (e: 'changed'): void
}>()

const loading = ref(true)
const error = ref('')
const data = ref<AdminPaymentsResponse | null>(null)
const eligibleRequests = ref<AccommodationRequest[]>([])
const statusFilter = ref<'all' | PaymentStatus>('all')
const searchQuery = ref('')
const busyId = ref<string | null>(null)

const showModal = ref(false)
const createBusy = ref(false)
const createError = ref('')
const form = reactive<{
  request_id: string
  amount_toman: number
  period_label: string
  payment_method: PaymentMethod
  status: PaymentStatus
  reference_code: string
  due_date: string
  notes: string
}>({
  request_id: '',
  amount_toman: 4200000,
  period_label: 'آذر ۱۴۰۵',
  payment_method: 'transfer',
  status: 'pending',
  reference_code: '',
  due_date: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
  notes: '',
})

const STATUS_META: Record<PaymentStatus, { label: string; cls: string }> = {
  paid: { label: 'پرداخت‌شده', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  pending: { label: 'در انتظار پرداخت', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  overdue: { label: 'معوق / سررسید گذشته', cls: 'bg-red-50 text-red-700 border-red-200' },
}

const METHOD_LABEL: Record<PaymentMethod, string> = {
  transfer: 'کارت‌به‌کارت / واریز',
  card: 'کارت‌خوان دفتر',
  cash: 'نقدی',
}

const filteredItems = computed(() => {
  const items = data.value?.items ?? []
  const q = searchQuery.value.trim().toLowerCase()
  return items.filter((item) => {
    if (statusFilter.value !== 'all' && item.status !== statusFilter.value) return false
    if (!q) return true
    return (
      item.resident_name.toLowerCase().includes(q) ||
      item.period_label.toLowerCase().includes(q) ||
      item.tracking_code.toLowerCase().includes(q) ||
      item.reference_code.toLowerCase().includes(q)
    )
  })
})

async function loadData(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const [payRes, reqRes] = await Promise.all([
      adminApi.payments(),
      adminApi.requests({ page_size: 100 }),
    ])
    data.value = payRes
    eligibleRequests.value = reqRes.items.filter((r) =>
      ['allocated', 'checked_in', 'approved'].includes(r.status),
    )
    if (!form.request_id && eligibleRequests.value[0]) {
      form.request_id = eligibleRequests.value[0].id
    }
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'دریافت اطلاعات مالی با خطا مواجه شد.'
  } finally {
    loading.value = false
  }
}

async function markStatus(item: PaymentRecord, status: PaymentStatus): Promise<void> {
  busyId.value = item.id
  error.value = ''
  try {
    await adminApi.updatePayment(item.id, { status })
    await loadData()
    emit('changed')
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'به‌روزرسانی وضعیت پرداخت انجام نشد.'
  } finally {
    busyId.value = null
  }
}

async function submitPayment(): Promise<void> {
  createBusy.value = true
  createError.value = ''
  try {
    await adminApi.createPayment({
      request_id: form.request_id,
      amount_toman: Number(form.amount_toman),
      period_label: form.period_label,
      payment_method: form.payment_method,
      status: form.status,
      reference_code: form.reference_code.trim() || undefined,
      due_date: form.due_date || undefined,
      notes: form.notes.trim() || undefined,
    })
    showModal.value = false
    form.reference_code = ''
    form.notes = ''
    await loadData()
    emit('changed')
  } catch (err) {
    createError.value = err instanceof ApiError ? err.message : 'ثبت صورت‌حساب انجام نشد.'
  } finally {
    createBusy.value = false
  }
}

void loadData()
</script>

<template>
  <div class="space-y-6">
    <!-- Summary Strip -->
    <section
      v-if="data"
      class="grid grid-cols-1 sm:grid-cols-3 rounded-xl border border-ink-200/80 bg-white divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-ink-200/80"
    >
      <div class="p-5">
        <p class="text-xs font-medium text-ink-500">جمع شهریه وصول‌شده</p>
        <p class="mt-2 text-2xl font-bold text-emerald-700 tabular-nums">
          {{ formatNumber(data.summary.total_paid_toman) }}
        </p>
        <p class="mt-1 text-xs text-ink-500">تومان</p>
      </div>
      <div class="p-5">
        <p class="text-xs font-medium text-ink-500">در انتظار پرداخت</p>
        <p class="mt-2 text-2xl font-bold text-amber-700 tabular-nums">
          {{ formatNumber(data.summary.total_pending_toman) }}
        </p>
        <p class="mt-1 text-xs text-ink-500">تومان</p>
      </div>
      <div class="p-5">
        <p class="text-xs font-medium text-ink-500">مطالبات معوق</p>
        <p class="mt-2 text-2xl font-bold text-red-700 tabular-nums">
          {{ formatNumber(data.summary.total_overdue_toman) }}
        </p>
        <p class="mt-1 text-xs text-ink-500 tabular-nums">
          {{ formatNumber(data.summary.count_overdue) }} صورت‌حساب سررسیدگذشته
        </p>
      </div>
    </section>

    <!-- Toolbar -->
    <div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div class="flex flex-wrap items-center gap-1 rounded-xl border border-ink-200/80 bg-ink-100/70 p-1">
        <button
          v-for="tab in [
            { key: 'all', label: 'همه' },
            { key: 'paid', label: 'پرداخت‌شده' },
            { key: 'pending', label: 'در انتظار' },
            { key: 'overdue', label: 'معوق' },
          ]"
          :key="tab.key"
          type="button"
          class="rounded-lg px-3 py-1.5 text-xs font-medium transition-colors"
          :class="statusFilter === tab.key ? 'bg-white text-ink-950 shadow-sm' : 'text-ink-600 hover:text-ink-900'"
          @click="statusFilter = tab.key as 'all' | PaymentStatus"
        >
          {{ tab.label }}
        </button>
      </div>

      <div class="flex flex-wrap items-center gap-2.5">
        <input
          v-model="searchQuery"
          type="search"
          placeholder="جستجوی نام ساکن، کد پیگیری یا دوره…"
          class="w-full sm:w-64 rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-900 placeholder:text-ink-400 focus:border-teal-500 focus:outline-none"
        />
        <button
          type="button"
          class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
          @click="showModal = true"
        >
          ثبت صورت‌حساب جدید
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

    <!-- Table -->
    <section class="rounded-xl border border-ink-200/80 bg-white overflow-hidden">
      <div v-if="loading && !data" class="p-5 space-y-3">
        <div v-for="n in 5" :key="n" class="skeleton h-10 w-full" />
      </div>

      <div v-else-if="filteredItems.length === 0" class="px-6 py-12 text-center">
        <p class="text-sm font-semibold text-ink-800">صورت‌حسابی با این فیلتر یافت نشد</p>
      </div>

      <div v-else class="overflow-x-auto">
        <table class="w-full text-start text-sm">
          <thead>
            <tr class="border-b border-ink-200/80 bg-ink-50/70 text-xs font-medium text-ink-500">
              <th class="px-4 py-3 text-start font-medium">ساکن و پرونده</th>
              <th class="px-4 py-3 text-start font-medium">دوره مالی</th>
              <th class="px-4 py-3 text-start font-medium">مبلغ (تومان)</th>
              <th class="px-4 py-3 text-start font-medium">روش و ارجاع</th>
              <th class="px-4 py-3 text-start font-medium">سررسید</th>
              <th class="px-4 py-3 text-start font-medium">وضعیت</th>
              <th class="px-4 py-3 text-end font-medium">عملیات</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-ink-100">
            <tr v-for="item in filteredItems" :key="item.id" class="hover:bg-ink-50/60">
              <td class="px-4 py-3">
                <p class="font-semibold text-ink-900">{{ item.resident_name }}</p>
                <p class="mt-0.5 text-xs text-ink-500 tabular-nums">
                  {{ item.block_name }} · <span class="font-mono" dir="ltr">{{ item.tracking_code }}</span>
                </p>
              </td>
              <td class="px-4 py-3 text-xs font-medium text-ink-800">{{ item.period_label }}</td>
              <td class="px-4 py-3 font-mono text-xs font-bold text-ink-950 tabular-nums">
                {{ formatNumber(item.amount_toman) }}
              </td>
              <td class="px-4 py-3 text-xs text-ink-600">
                <p>{{ METHOD_LABEL[item.payment_method] }}</p>
                <p v-if="item.reference_code" class="font-mono text-[11px] text-ink-400" dir="ltr">
                  {{ item.reference_code }}
                </p>
              </td>
              <td class="px-4 py-3 text-xs text-ink-500 tabular-nums whitespace-nowrap">
                {{ formatDate(item.due_date) }}
              </td>
              <td class="px-4 py-3 whitespace-nowrap">
                <span
                  class="inline-block rounded-md border px-2 py-0.5 text-xs font-medium"
                  :class="STATUS_META[item.status].cls"
                >
                  {{ STATUS_META[item.status].label }}
                </span>
              </td>
              <td class="px-4 py-3 text-end whitespace-nowrap space-x-1 space-x-reverse">
                <button
                  v-if="item.status !== 'paid'"
                  type="button"
                  class="rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  :disabled="busyId === item.id"
                  @click="markStatus(item, 'paid')"
                >
                  ثبت پرداخت
                </button>
                <button
                  v-if="item.status === 'pending'"
                  type="button"
                  class="rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                  :disabled="busyId === item.id"
                  @click="markStatus(item, 'overdue')"
                >
                  اعلام معوق
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- Create Payment Modal -->
    <div
      v-if="showModal"
      class="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/40 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-pay-title"
    >
      <div class="w-full max-w-lg rounded-xl border border-ink-200 bg-white shadow-xl overflow-hidden">
        <div class="flex items-center justify-between border-b border-ink-200 px-5 py-4">
          <h3 id="create-pay-title" class="text-base font-bold text-ink-950">ثبت صورت‌حساب شهریه یا اجاره</h3>
          <button
            type="button"
            class="rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-500 hover:bg-ink-100"
            @click="showModal = false"
          >
            بستن
          </button>
        </div>

        <form class="space-y-3.5 px-5 py-4" @submit.prevent="submitPayment">
          <div v-if="createError" class="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {{ createError }}
          </div>

          <div>
            <label class="block text-xs font-medium text-ink-700 mb-1">پرونده ساکن</label>
            <select
              v-model="form.request_id"
              required
              class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs"
            >
              <option v-for="req in eligibleRequests" :key="req.id" :value="req.id">
                {{ req.applicant_name }} ({{ req.tracking_code }}) — {{ req.assigned_bed_label || req.preferred_block_name }}
              </option>
            </select>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">دوره مالی</label>
              <input v-model="form.period_label" required class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs" />
            </div>
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">مبلغ (تومان)</label>
              <input
                v-model.number="form.amount_toman"
                type="number"
                min="1000"
                required
                dir="ltr"
                class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs tabular-nums"
              />
            </div>
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">روش پرداخت</label>
              <select v-model="form.payment_method" class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs">
                <option value="transfer">کارت‌به‌کارت / واریز</option>
                <option value="card">کارت‌خوان دفتر</option>
                <option value="cash">نقدی</option>
              </select>
            </div>
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">وضعیت اولیه</label>
              <select v-model="form.status" class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs">
                <option value="pending">در انتظار پرداخت</option>
                <option value="paid">پرداخت‌شده</option>
                <option value="overdue">معوق</option>
              </select>
            </div>
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">تاریخ سررسید</label>
              <input v-model="form.due_date" type="date" dir="ltr" class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs tabular-nums" />
            </div>
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">شماره پیگیری تراکنش (اختیاری)</label>
              <input v-model="form.reference_code" dir="ltr" class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs" />
            </div>
          </div>

          <div>
            <label class="block text-xs font-medium text-ink-700 mb-1">توضیحات</label>
            <textarea v-model="form.notes" rows="2" class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs" />
          </div>

          <div class="flex justify-end gap-2 border-t border-ink-100 pt-3">
            <button
              type="button"
              class="rounded-lg border border-ink-200 bg-white px-4 py-2 text-xs font-semibold text-ink-700"
              @click="showModal = false"
            >
              انصراف
            </button>
            <button
              type="submit"
              class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              :disabled="createBusy || !form.request_id"
            >
              {{ createBusy ? 'در حال ثبت…' : 'ذخیره صورت‌حساب' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>
