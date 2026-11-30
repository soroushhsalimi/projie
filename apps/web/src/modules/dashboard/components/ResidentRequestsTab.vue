<script setup lang="ts">
import { ref } from 'vue'

import { ApiError } from '@/api/client'
import type {
  AccommodationRequest,
  PaymentStatus,
  RequestStatus,
  ResidentActiveAllocation,
  ResidentPaymentsResponse,
} from '@/api/types'
import { formatDate, formatNumber } from '@/app/i18n'
import { useAuthStore } from '@/modules/auth/stores/auth'
import AdmissionSlipModal, {
  type AdmissionSlipData,
} from '@/modules/dashboard/components/AdmissionSlipModal.vue'
import { residentApi } from '@/modules/dashboard/residentApi'

const emit = defineEmits<{
  (e: 'browse'): void
}>()

const auth = useAuthStore()
const loading = ref(true)
const error = ref('')
const requests = ref<AccommodationRequest[]>([])
const activeAllocation = ref<ResidentActiveAllocation | null>(null)
const paymentData = ref<ResidentPaymentsResponse | null>(null)
const busyId = ref<string | null>(null)
const printSlip = ref<AdmissionSlipData | null>(null)

const resubmitModalReq = ref<AccommodationRequest | null>(null)
const resubmitNote = ref('')
const resubmitOrg = ref('')
const resubmitNationalCode = ref('')
const resubmitSubmitting = ref(false)

const PAYMENT_STATUS_META: Record<PaymentStatus, { label: string; cls: string }> = {
  paid: { label: 'پرداخت‌شده', cls: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  pending: { label: 'در انتظار پرداخت', cls: 'border-amber-200 bg-amber-50 text-amber-800' },
  overdue: { label: 'معوق', cls: 'border-red-200 bg-red-50 text-red-700' },
}

const STATUS_LABELS: Record<RequestStatus, string> = {
  draft: 'پیش‌نویس',
  submitted: 'ثبت‌شده',
  under_review: 'در حال بررسی',
  info_requested: 'نیاز به تکمیل مدارک',
  approved: 'تأیید شده (در صف تخت)',
  allocated: 'تخصیص تخت (رزرو)',
  checked_in: 'مقیم فعال',
  completed: 'تسویه و پایان‌یافته',
  rejected: 'رد شده',
  cancelled: 'رزرو لغو شده',
  withdrawn: 'انصراف متقاضی',
  waitlisted: 'لیست انتظار',
}

const STATUS_CLASSES: Record<RequestStatus, string> = {
  draft: 'border-ink-200 bg-ink-50 text-ink-700',
  submitted: 'border-sky-200 bg-sky-50 text-sky-800',
  under_review: 'border-amber-200 bg-amber-50 text-amber-800',
  info_requested: 'border-orange-200 bg-orange-50 text-orange-800',
  approved: 'border-teal-200 bg-teal-50 text-teal-800',
  allocated: 'border-indigo-200 bg-indigo-50 text-indigo-800',
  checked_in: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  completed: 'border-ink-200 bg-ink-50 text-ink-600',
  rejected: 'border-red-200 bg-red-50 text-red-700',
  cancelled: 'border-ink-200 bg-ink-50 text-ink-600',
  withdrawn: 'border-ink-200 bg-ink-50 text-ink-600',
  waitlisted: 'border-amber-200 bg-amber-50 text-amber-800',
}

async function loadData(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const [res, payRes] = await Promise.all([residentApi.myRequests(), residentApi.payments()])
    requests.value = res.items
    activeAllocation.value = res.active_allocation
    paymentData.value = payRes
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'دریافت درخواست‌های شما با خطا مواجه شد.'
  } finally {
    loading.value = false
  }
}

function openActiveSlip(): void {
  if (!activeAllocation.value) return
  const linked = requests.value.find((r) => r.id === activeAllocation.value?.request_id)
  printSlip.value = {
    trackingCode: linked?.tracking_code || activeAllocation.value.request_id || 'SR-ACTIVE',
    residentName: linked?.applicant_name || auth.displayName,
    nationalCode: linked?.national_code || '—',
    email: linked?.applicant_email || auth.user?.email || '—',
    phone: linked?.applicant_phone || auth.user?.phone || '—',
    organization: linked?.university_or_org || 'ساکن خوابگاه سرا',
    blockName: activeAllocation.value.block_name,
    roomAndBed: `${activeAllocation.value.block_code}-${activeAllocation.value.room_number} · ${activeAllocation.value.bed_label}`,
    desiredMonths: linked?.desired_months ?? 4,
    statusLabel: activeAllocation.value.bed_status === 'occupied' ? 'مقیم فعال' : 'رزرو تخت',
    issuedAt: linked?.checked_in_at || linked?.updated_at || new Date().toISOString(),
  }
}

async function submitDraft(req: AccommodationRequest): Promise<void> {
  busyId.value = req.id
  error.value = ''
  try {
    await residentApi.submitDraft(req.id)
    await loadData()
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'ارسال درخواست انجام نشد.'
  } finally {
    busyId.value = null
  }
}

async function withdraw(req: AccommodationRequest): Promise<void> {
  busyId.value = req.id
  error.value = ''
  try {
    await residentApi.withdrawRequest(req.id)
    await loadData()
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'انصراف از درخواست انجام نشد.'
  } finally {
    busyId.value = null
  }
}

function openResubmit(req: AccommodationRequest): void {
  resubmitModalReq.value = req
  resubmitNote.value = ''
  resubmitOrg.value = req.university_or_org
  resubmitNationalCode.value = req.national_code
}

async function sendResubmit(): Promise<void> {
  if (!resubmitModalReq.value) return
  if (!resubmitNote.value.trim()) {
    error.value = 'لطفاً توضیح یا اطلاعات تکمیلی را بنویسید.'
    return
  }
  resubmitSubmitting.value = true
  error.value = ''
  try {
    await residentApi.resubmitRequest(resubmitModalReq.value.id, {
      note: resubmitNote.value.trim(),
      national_code: resubmitNationalCode.value.trim(),
      university_or_org: resubmitOrg.value.trim(),
    })
    resubmitModalReq.value = null
    await loadData()
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'ارسال مجدد انجام نشد.'
  } finally {
    resubmitSubmitting.value = false
  }
}

void loadData()
</script>

<template>
  <div class="space-y-6">
    <div class="space-y-6 no-print">
      <!-- Active allocation card -->
      <section
        v-if="activeAllocation"
        class="rounded-xl border border-emerald-200 bg-emerald-50/50 p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div class="space-y-1">
          <p class="text-xs font-semibold text-emerald-800">
            {{ activeAllocation.bed_status === 'occupied' ? 'اسکان فعال شما' : 'تخت رزروشده برای شما' }}
          </p>
          <h2 class="text-base font-bold text-ink-950">
            {{ activeAllocation.block_name }} — اتاق {{ activeAllocation.room_number }} ·
            {{ activeAllocation.bed_label }}
          </h2>
          <p class="text-xs text-ink-600 tabular-nums">
            طبقه {{ formatNumber(activeAllocation.floor) }} · شهریه ماهانه:
            {{ formatNumber(activeAllocation.monthly_fee_toman) }} تومان
          </p>
        </div>
        <div class="flex items-center gap-3 shrink-0">
          <span class="font-mono text-xs font-semibold text-emerald-800 tabular-nums" dir="ltr">
            {{ activeAllocation.block_code }}-{{ activeAllocation.room_number }}
          </span>
          <button
            type="button"
            class="rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
            @click="openActiveSlip"
          >
            چاپ برگه اسکان
          </button>
        </div>
      </section>

    <div
      v-if="error"
      role="alert"
      class="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
    >
      {{ error }}
    </div>

    <section class="rounded-xl border border-ink-200/80 bg-white overflow-hidden">
      <div class="flex items-center justify-between border-b border-ink-200/80 px-5 py-4">
        <div>
          <h2 class="text-sm font-bold text-ink-950">درخواست‌های اسکان من</h2>
          <p class="mt-0.5 text-xs text-ink-500">
            پیگیری وضعیت بررسی سرپرست، ارسال مجدد مدارک یا انصراف
          </p>
        </div>
        <button
          type="button"
          class="rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
          @click="emit('browse')"
        >
          مشاهده کاتالوگ و ثبت درخواست
        </button>
      </div>

      <div v-if="loading" class="p-5 space-y-3">
        <div v-for="n in 4" :key="n" class="skeleton h-14 w-full" />
      </div>

      <div v-else-if="requests.length === 0" class="px-6 py-12 text-center space-y-3">
        <p class="text-sm font-semibold text-ink-800">هنوز درخواستی ثبت نکرده‌اید</p>
        <p class="text-xs text-ink-500">
          از بخش کاتالوگ خوابگاه‌ها، بلوک و اتاق مناسب خود را انتخاب و درخواست اسکان ثبت کنید.
        </p>
      </div>

      <div v-else class="divide-y divide-ink-100">
        <div
          v-for="req in requests"
          :key="req.id"
          class="p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div class="space-y-1.5 min-w-0">
            <div class="flex flex-wrap items-center gap-2.5">
              <span class="font-mono text-xs font-bold text-ink-900 tabular-nums" dir="ltr">
                {{ req.tracking_code }}
              </span>
              <span
                class="inline-block rounded-md border px-2 py-0.5 text-xs font-medium"
                :class="STATUS_CLASSES[req.status]"
              >
                {{ STATUS_LABELS[req.status] }}
              </span>
              <span class="text-xs font-medium text-ink-700">
                {{ req.preferred_block_name || 'بدون ترجیح بلوک' }}
              </span>
              <span v-if="req.desired_months" class="text-xs text-ink-500 tabular-nums">
                ({{ formatNumber(req.desired_months) }} ماه)
              </span>
            </div>

            <p v-if="req.assigned_bed_label" class="text-xs font-semibold text-teal-800 tabular-nums">
              تخت تخصیص‌یافته: {{ req.assigned_bed_label }}
            </p>
            <p v-if="req.manager_note" class="text-xs leading-6 text-ink-600">
              یادداشت: {{ req.manager_note }}
            </p>
            <p class="text-[0.7rem] text-ink-400 tabular-nums">
              ثبت: {{ formatDate(req.created_at) }} · آخرین تغییر: {{ formatDate(req.updated_at) }}
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-2 shrink-0">
            <button
              v-if="req.status === 'draft'"
              type="button"
              class="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
              :disabled="busyId === req.id"
              @click="submitDraft(req)"
            >
              ارسال نهایی
            </button>
            <button
              v-if="req.status === 'info_requested'"
              type="button"
              class="rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-700"
              :disabled="busyId === req.id"
              @click="openResubmit(req)"
            >
              تکمیل مدارک و ارسال مجدد
            </button>
            <button
              v-if="['draft', 'submitted', 'info_requested', 'waitlisted'].includes(req.status)"
              type="button"
              class="rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-xs font-medium text-ink-700 hover:border-red-300 hover:text-red-700"
              :disabled="busyId === req.id"
              @click="withdraw(req)"
            >
              انصراف
            </button>
          </div>
        </div>
      </div>
    </section>

      <!-- Resident Tuition & Payments Section -->
      <section v-if="paymentData" class="rounded-xl border border-ink-200/80 bg-white overflow-hidden">
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-ink-200/80 px-5 py-4">
          <div>
            <h2 class="text-sm font-bold text-ink-950">صورت‌حساب‌های شهریه و اجاره من</h2>
            <p class="mt-0.5 text-xs text-ink-500">سابقه پرداخت‌ها و سررسیدهای آتی اسکان</p>
          </div>
          <div class="flex items-center gap-3 text-xs tabular-nums">
            <span class="font-semibold text-emerald-700">
              پرداخت‌شده: {{ formatNumber(paymentData.summary.total_paid_toman) }} تومان
            </span>
            <span v-if="paymentData.summary.total_overdue_toman > 0" class="font-semibold text-red-700">
              معوق: {{ formatNumber(paymentData.summary.total_overdue_toman) }} تومان
            </span>
          </div>
        </div>

        <div v-if="paymentData.items.length === 0" class="px-5 py-8 text-center text-xs text-ink-500">
          هنوز صورت‌حساب مالی برای پرونده‌های شما صادر نشده است.
        </div>

        <div v-else class="divide-y divide-ink-100">
          <div
            v-for="pay in paymentData.items"
            :key="pay.id"
            class="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs"
          >
            <div>
              <p class="font-bold text-ink-900">{{ pay.period_label }}</p>
              <p class="mt-0.5 text-ink-500 tabular-nums">
                سررسید: {{ formatDate(pay.due_date) }}
                <span v-if="pay.reference_code"> · کد پیگیری بانکی: {{ pay.reference_code }}</span>
              </p>
            </div>
            <div class="flex items-center gap-3 tabular-nums">
              <span class="font-mono font-bold text-ink-950">{{ formatNumber(pay.amount_toman) }} تومان</span>
              <span
                class="inline-block rounded-md border px-2 py-0.5 font-medium"
                :class="PAYMENT_STATUS_META[pay.status].cls"
              >
                {{ PAYMENT_STATUS_META[pay.status].label }}
              </span>
            </div>
          </div>
        </div>
      </section>
    </div>

    <!-- Resubmit Modal -->
    <div
      v-if="resubmitModalReq"
      class="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/40 p-4 backdrop-blur-sm"
      @click.self="resubmitModalReq = null"
    >
      <div class="w-full max-w-md rounded-xl border border-ink-200 bg-white p-6 space-y-4">
        <div class="flex items-center justify-between border-b border-ink-100 pb-3">
          <div>
            <h2 class="text-base font-bold text-ink-950">تکمیل مدارک و ارسال مجدد</h2>
            <p class="mt-0.5 font-mono text-xs text-ink-500" dir="ltr">
              {{ resubmitModalReq.tracking_code }}
            </p>
          </div>
          <button
            type="button"
            class="rounded-lg px-2 py-1 text-xs text-ink-500 hover:bg-ink-100"
            @click="resubmitModalReq = null"
          >
            بستن
          </button>
        </div>

        <p v-if="resubmitModalReq.manager_note" class="rounded-lg bg-orange-50 p-3 text-xs text-orange-900">
          پیام سرپرست: {{ resubmitModalReq.manager_note }}
        </p>

        <div class="space-y-3">
          <div>
            <label class="block text-xs font-medium text-ink-700 mb-1">کد ملی / شناسایی</label>
            <input
              v-model="resubmitNationalCode"
              type="text"
              class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs text-ink-900 tabular-nums"
              dir="ltr"
            />
          </div>
          <div>
            <label class="block text-xs font-medium text-ink-700 mb-1">دانشگاه یا محل اشتغال</label>
            <input
              v-model="resubmitOrg"
              type="text"
              class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs text-ink-900"
            />
          </div>
          <div>
            <label class="block text-xs font-medium text-ink-700 mb-1">توضیح یا شماره مدرک تکمیلی</label>
            <textarea
              v-model="resubmitNote"
              rows="3"
              placeholder="گواهی اشتغال به تحصیل یا توضیحات خواسته‌شده را ثبت کنید…"
              class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs text-ink-900"
            />
          </div>
        </div>

        <div class="flex items-center justify-end gap-2 pt-2 border-t border-ink-100">
          <button
            type="button"
            class="rounded-lg border border-ink-200 bg-white px-4 py-2 text-xs font-semibold text-ink-700 hover:bg-ink-50"
            @click="resubmitModalReq = null"
          >
            انصراف
          </button>
          <button
            type="button"
            class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            :disabled="resubmitSubmitting"
            @click="sendResubmit"
          >
            {{ resubmitSubmitting ? 'در حال ارسال…' : 'ارسال مجدد برای بررسی' }}
          </button>
        </div>
      </div>
    </div>

    <AdmissionSlipModal :slip="printSlip" @close="printSlip = null" />
  </div>
</template>
