<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'

import { ApiError } from '@/api/client'
import { formatDate, formatNumber } from '@/app/i18n'
import type {
  AccommodationRequest,
  DormBlock,
  DormRoom,
  RequestAction,
  RequestStatus,
} from '@/api/types'
import { adminApi } from '@/modules/dashboard/api'
import { rankAvailableBeds } from '@/modules/dashboard/bedSuggestion'
import AdmissionSlipModal, {
  type AdmissionSlipData,
} from '@/modules/dashboard/components/AdmissionSlipModal.vue'

const props = defineProps<{
  initialFilter?: string
  preselectedRequest?: AccommodationRequest | null
}>()

const emit = defineEmits<{
  (e: 'changed'): void
  (e: 'clear-preselected'): void
}>()

const loading = ref(true)
const error = ref('')
const requests = ref<AccommodationRequest[]>([])
const rooms = ref<DormRoom[]>([])
const blocks = ref<DormBlock[]>([])

const statusFilter = ref<string>(props.initialFilter || 'all')
const searchQuery = ref('')
const fromDate = ref('')
const toDate = ref('')
const page = ref(1)
const pageSize = 15
const total = ref(0)
const totalPages = ref(1)
const printSlip = ref<AdmissionSlipData | null>(null)

// Action drawer/modal state
const activeRequest = ref<AccommodationRequest | null>(null)
const actionBusy = ref(false)
const actionError = ref('')
const actionNote = ref('')
const selectedBedId = ref('')
const transferBedId = ref('')
const extendMonths = ref(2)
const expireBusy = ref(false)
const expireNotice = ref('')

// New manual request modal state
const showCreateModal = ref(false)
const createBusy = ref(false)
const createError = ref('')
const createForm = reactive({
  applicant_name: '',
  applicant_email: '',
  applicant_phone: '',
  national_code: '',
  university_or_org: '',
  preferred_block_id: '',
  manager_note: '',
})

const STATUS_TABS: Array<{ key: string; label: string }> = [
  { key: 'all', label: 'همه' },
  { key: 'submitted', label: 'ثبت‌شده' },
  { key: 'under_review', label: 'در حال بررسی' },
  { key: 'info_requested', label: 'نقص مدرک' },
  { key: 'waitlisted', label: 'لیست انتظار' },
  { key: 'approved', label: 'تأییدشده' },
  { key: 'allocated', label: 'تخت رزروشده' },
  { key: 'checked_in', label: 'ساکن مقیم' },
  { key: 'rejected', label: 'ردشده' },
]

const STATUS_STYLE: Record<RequestStatus, { label: string; cls: string }> = {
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

const availableBedOptions = computed(() =>
  rankAvailableBeds(rooms.value, activeRequest.value?.preferred_block_id),
)

async function loadData(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const [reqRes, roomRes] = await Promise.all([
      adminApi.requests({
        status: statusFilter.value,
        q: searchQuery.value,
        from: fromDate.value,
        to: toDate.value,
        page: page.value,
        page_size: pageSize,
      }),
      adminApi.rooms(),
    ])
    requests.value = reqRes.items
    total.value = reqRes.total
    page.value = reqRes.page
    totalPages.value = reqRes.total_pages
    rooms.value = roomRes.rooms
    blocks.value = roomRes.blocks
    if (activeRequest.value) {
      const updated = reqRes.items.find((r) => r.id === activeRequest.value?.id)
      if (updated) activeRequest.value = updated
    }
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'دریافت فهرست درخواست‌ها با خطا مواجه شد.'
  } finally {
    loading.value = false
  }
}

function resetFiltersAndLoad(): void {
  page.value = 1
  void loadData()
}

function goToPage(nextPage: number): void {
  if (nextPage < 1 || nextPage > totalPages.value || nextPage === page.value) return
  page.value = nextPage
  void loadData()
}

function openSlip(req: AccommodationRequest): void {
  const prefBlock = blocks.value.find((b) => b.id === req.preferred_block_id)
  printSlip.value = {
    trackingCode: req.tracking_code,
    residentName: req.applicant_name,
    nationalCode: req.national_code,
    email: req.applicant_email,
    phone: req.applicant_phone,
    organization: req.university_or_org,
    blockName: req.preferred_block_name || prefBlock?.name || 'سرا',
    roomAndBed: req.assigned_bed_label || '—',
    desiredMonths: req.desired_months ?? 4,
    statusLabel: STATUS_STYLE[req.status].label,
    issuedAt: req.checked_in_at || req.updated_at,
    rules: prefBlock?.rules,
  }
}

function openInspect(req: AccommodationRequest): void {
  activeRequest.value = req
  actionError.value = ''
  actionNote.value = req.manager_note || ''
  selectedBedId.value = availableBedOptions.value[0]?.bed.id ?? ''
  transferBedId.value = availableBedOptions.value[0]?.bed.id ?? ''
  extendMonths.value = 2
}

function closeInspect(): void {
  activeRequest.value = null
  actionError.value = ''
  emit('clear-preselected')
}

async function runTransition(action: RequestAction): Promise<void> {
  if (!activeRequest.value) return
  if (action === 'allocate' && !selectedBedId.value) {
    actionError.value = 'لطفاً یک تخت آزاد از فهرست انتخاب کنید.'
    return
  }

  actionBusy.value = true
  actionError.value = ''
  try {
    const updated = await adminApi.transitionRequest(activeRequest.value.id, {
      action,
      bed_id: action === 'allocate' ? selectedBedId.value : undefined,
      note: actionNote.value.trim() || undefined,
    })
    activeRequest.value = updated
    await loadData()
    emit('changed')
  } catch (err) {
    actionError.value = err instanceof ApiError ? err.message : 'اجرای عملیات با خطا مواجه شد.'
  } finally {
    actionBusy.value = false
  }
}

async function runTransfer(): Promise<void> {
  if (!activeRequest.value || !transferBedId.value) return
  actionBusy.value = true
  actionError.value = ''
  try {
    const updated = await adminApi.transferRequest(activeRequest.value.id, {
      new_bed_id: transferBedId.value,
      note: actionNote.value.trim() || undefined,
    })
    activeRequest.value = updated
    await loadData()
    emit('changed')
  } catch (err) {
    actionError.value = err instanceof ApiError ? err.message : 'انتقال تخت انجام نشد.'
  } finally {
    actionBusy.value = false
  }
}

async function runExtend(): Promise<void> {
  if (!activeRequest.value) return
  actionBusy.value = true
  actionError.value = ''
  try {
    const updated = await adminApi.extendRequest(activeRequest.value.id, {
      extra_months: Number(extendMonths.value) || 1,
      note: actionNote.value.trim() || undefined,
    })
    activeRequest.value = updated
    await loadData()
    emit('changed')
  } catch (err) {
    actionError.value = err instanceof ApiError ? err.message : 'تمدید اقامت انجام نشد.'
  } finally {
    actionBusy.value = false
  }
}

async function handleExpireStale(): Promise<void> {
  expireBusy.value = true
  expireNotice.value = ''
  error.value = ''
  try {
    const res = await adminApi.expireStaleReservations()
    expireNotice.value =
      res.expired_count > 0
        ? `${formatNumber(res.expired_count)} رزرو منقضی‌شده لغو و تخت‌ها آزاد شدند.`
        : 'رزرو منقضی‌شده‌ای در محدوده بلوک‌های شما وجود ندارد.'
    await loadData()
    emit('changed')
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'بررسی رزروهای منقضی انجام نشد.'
  } finally {
    expireBusy.value = false
  }
}

async function submitCreateRequest(): Promise<void> {
  createBusy.value = true
  createError.value = ''
  try {
    await adminApi.createRequest({
      applicant_name: createForm.applicant_name,
      applicant_email: createForm.applicant_email,
      applicant_phone: createForm.applicant_phone,
      national_code: createForm.national_code,
      university_or_org: createForm.university_or_org,
      preferred_block_id: createForm.preferred_block_id || undefined,
      manager_note: createForm.manager_note,
    })
    showCreateModal.value = false
    createForm.applicant_name = ''
    createForm.applicant_email = ''
    createForm.applicant_phone = ''
    createForm.national_code = ''
    createForm.university_or_org = ''
    createForm.preferred_block_id = ''
    createForm.manager_note = ''
    await loadData()
    emit('changed')
  } catch (err) {
    createError.value = err instanceof ApiError ? err.message : 'ثبت درخواست با خطا مواجه شد.'
  } finally {
    createBusy.value = false
  }
}

watch(
  () => props.initialFilter,
  (val) => {
    if (val) {
      statusFilter.value = val
      resetFiltersAndLoad()
    }
  },
)

watch(
  () => props.preselectedRequest,
  (req) => {
    if (req) openInspect(req)
  },
  { immediate: true },
)

void loadData()
</script>

<template>
  <div class="space-y-5">
    <div class="space-y-5 no-print">
      <!-- Toolbar: Segmented Filter Tabs + Search + Date Range + Create CTA -->
      <div class="flex flex-col gap-3">
        <div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div class="flex flex-wrap items-center gap-1 rounded-xl border border-ink-200/80 bg-ink-100/70 p-1">
            <button
              v-for="tab in STATUS_TABS"
              :key="tab.key"
              type="button"
              class="rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              :class="
                statusFilter === tab.key
                  ? 'bg-white text-ink-950 shadow-sm'
                  : 'text-ink-600 hover:text-ink-900'
              "
              @click="statusFilter = tab.key; resetFiltersAndLoad()"
            >
              {{ tab.label }}
            </button>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              class="rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs font-semibold text-ink-700 hover:bg-ink-50 whitespace-nowrap shrink-0"
              :disabled="expireBusy"
              @click="handleExpireStale"
            >
              {{ expireBusy ? 'در حال بررسی…' : 'لغو رزروهای منقضی' }}
            </button>
            <button
              type="button"
              class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-teal-800 whitespace-nowrap shrink-0"
              @click="showCreateModal = true"
            >
              ثبت درخواست جدید
            </button>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2.5">
          <input
            v-model="searchQuery"
            type="search"
            placeholder="جستجوی نام، کد پیگیری، تلفن یا دانشگاه…"
            class="w-full sm:w-64 rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-900 placeholder:text-ink-400 focus:border-teal-500 focus:outline-none"
            @keyup.enter="resetFiltersAndLoad"
          />
          <label class="flex items-center gap-1.5 text-xs text-ink-600">
            <span>از:</span>
            <input
              v-model="fromDate"
              type="date"
              dir="ltr"
              class="rounded-lg border border-ink-200 bg-white px-2.5 py-1.5 text-xs text-ink-900 tabular-nums"
            />
          </label>
          <label class="flex items-center gap-1.5 text-xs text-ink-600">
            <span>تا:</span>
            <input
              v-model="toDate"
              type="date"
              dir="ltr"
              class="rounded-lg border border-ink-200 bg-white px-2.5 py-1.5 text-xs text-ink-900 tabular-nums"
            />
          </label>
          <button
            type="button"
            class="rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-ink-50"
            @click="resetFiltersAndLoad"
          >
            اعمال فیلتر
          </button>
        </div>
      </div>

      <div
        v-if="expireNotice"
        role="status"
        class="rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-xs font-medium text-teal-900"
      >
        {{ expireNotice }}
      </div>

      <div
        v-if="error"
        role="alert"
        class="flex items-center justify-between gap-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
      >
        <span>{{ error }}</span>
        <button
          type="button"
          class="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700"
          @click="loadData"
        >
          تلاش دوباره
        </button>
      </div>

      <!-- Table Container -->
      <section class="rounded-xl border border-ink-200/80 bg-white overflow-hidden">
        <div v-if="loading && requests.length === 0" class="p-5 space-y-3">
          <div v-for="n in 6" :key="n" class="skeleton h-11 w-full" />
        </div>

        <div v-else-if="requests.length === 0" class="px-6 py-12 text-center">
          <p class="text-sm font-semibold text-ink-800">هیچ درخواستی مطابق فیلتر فعلی یافت نشد</p>
          <p class="mt-1 text-xs text-ink-500">می‌توانید فیلتر وضعیت را تغییر دهید یا یک درخواست جدید ثبت کنید.</p>
          <button
            type="button"
            class="mt-4 rounded-lg border border-ink-200 bg-white px-4 py-2 text-xs font-semibold text-ink-800 hover:border-teal-500"
            @click="statusFilter = 'all'; searchQuery = ''; fromDate = ''; toDate = ''; resetFiltersAndLoad()"
          >
            نمایش همه درخواست‌ها
          </button>
        </div>

        <div v-else class="overflow-x-auto">
          <table class="w-full text-start text-sm">
            <thead>
              <tr class="border-b border-ink-200/80 bg-ink-50/70 text-xs font-medium text-ink-500">
                <th class="px-4 py-3 text-start font-medium">کد پیگیری</th>
                <th class="px-4 py-3 text-start font-medium">متقاضی و مرکز</th>
                <th class="px-4 py-3 text-start font-medium">تماس</th>
                <th class="px-4 py-3 text-start font-medium">بلوک / تخت تخصیصی</th>
                <th class="px-4 py-3 text-start font-medium">وضعیت</th>
                <th class="px-4 py-3 text-start font-medium">تاریخ ثبت</th>
                <th class="px-4 py-3 text-end font-medium">مدیریت</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ink-100">
              <tr
                v-for="req in requests"
                :key="req.id"
                class="transition-colors hover:bg-ink-50/60"
              >
                <td class="px-4 py-3 font-mono text-xs font-semibold text-ink-700 tabular-nums whitespace-nowrap" dir="ltr">
                  {{ req.tracking_code }}
                </td>
                <td class="px-4 py-3">
                  <p class="font-semibold text-ink-900">{{ req.applicant_name }}</p>
                  <p class="mt-0.5 text-xs text-ink-500 truncate max-w-[240px]">{{ req.university_or_org }}</p>
                </td>
                <td class="px-4 py-3 text-xs text-ink-600 tabular-nums" dir="ltr">
                  {{ req.applicant_phone }}
                </td>
                <td class="px-4 py-3 text-xs text-ink-700">
                  <span v-if="req.assigned_bed_label" class="font-semibold text-teal-800 tabular-nums">
                    {{ req.assigned_bed_label }}
                  </span>
                  <span v-else class="text-ink-500">
                    {{ req.preferred_block_name || 'نامشخص' }}
                  </span>
                </td>
                <td class="px-4 py-3 whitespace-nowrap">
                  <span
                    class="inline-block rounded-md border px-2 py-0.5 text-xs font-medium"
                    :class="STATUS_STYLE[req.status].cls"
                  >
                    {{ STATUS_STYLE[req.status].label }}
                  </span>
                </td>
                <td class="px-4 py-3 text-xs text-ink-500 tabular-nums whitespace-nowrap">
                  {{ formatDate(req.created_at) }}
                </td>
                <td class="px-4 py-3 text-end whitespace-nowrap space-x-1.5 space-x-reverse">
                  <button
                    v-if="req.status === 'allocated' || req.status === 'checked_in'"
                    type="button"
                    class="rounded-lg border border-ink-200 bg-white px-2.5 py-1.5 text-xs font-medium text-ink-700 transition hover:bg-ink-50"
                    @click="openSlip(req)"
                  >
                    چاپ برگه
                  </button>
                  <button
                    type="button"
                    class="rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-xs font-semibold text-ink-800 transition hover:border-teal-500 hover:text-teal-700"
                    @click="openInspect(req)"
                  >
                    رسیدگی و عملیات
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div
          v-if="total > 0"
          class="flex items-center justify-between border-t border-ink-100 bg-ink-50/40 px-4 py-3 text-xs text-ink-600 tabular-nums"
        >
          <span>
            صفحه {{ formatNumber(page) }} از {{ formatNumber(totalPages) }} (مجموع {{ formatNumber(total) }} پرونده)
          </span>
          <div class="flex items-center gap-2">
            <button
              type="button"
              class="rounded-lg border border-ink-200 bg-white px-3 py-1 font-medium text-ink-700 disabled:opacity-40"
              :disabled="page <= 1"
              @click="goToPage(page - 1)"
            >
              قبلی
            </button>
            <button
              type="button"
              class="rounded-lg border border-ink-200 bg-white px-3 py-1 font-medium text-ink-700 disabled:opacity-40"
              :disabled="page >= totalPages"
              @click="goToPage(page + 1)"
            >
              بعدی
            </button>
          </div>
        </div>
      </section>
    </div>

    <!-- Request Inspection & Bed Allocation Modal -->
    <div
      v-if="activeRequest"
      class="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/40 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="inspect-modal-title"
    >
      <div class="w-full max-w-xl rounded-xl border border-ink-200 bg-white shadow-xl overflow-hidden">
        <div class="flex items-center justify-between border-b border-ink-200 px-5 py-4">
          <div>
            <h3 id="inspect-modal-title" class="text-base font-bold text-ink-950">
              پرونده درخواست {{ activeRequest.applicant_name }}
            </h3>
            <p class="mt-0.5 text-xs text-ink-500 tabular-nums">
              کد پیگیری: {{ activeRequest.tracking_code }} · وضعیت فعلی: {{ STATUS_STYLE[activeRequest.status].label }}
            </p>
          </div>
          <button
            type="button"
            class="rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-500 hover:bg-ink-100"
            @click="closeInspect"
          >
            بستن
          </button>
        </div>

        <div class="space-y-4 px-5 py-4 text-sm">
          <div class="grid grid-cols-2 gap-3 border-b border-ink-100 pb-4 text-xs">
            <div>
              <span class="text-ink-500">ایمیل:</span>
              <p class="mt-0.5 font-medium text-ink-900" dir="ltr">{{ activeRequest.applicant_email }}</p>
            </div>
            <div>
              <span class="text-ink-500">شماره تماس:</span>
              <p class="mt-0.5 font-medium text-ink-900 tabular-nums" dir="ltr">{{ activeRequest.applicant_phone }}</p>
            </div>
            <div>
              <span class="text-ink-500">کد ملی:</span>
              <p class="mt-0.5 font-medium text-ink-900 tabular-nums" dir="ltr">{{ activeRequest.national_code }}</p>
            </div>
            <div>
              <span class="text-ink-500">مرکز / دانشگاه:</span>
              <p class="mt-0.5 font-medium text-ink-900">{{ activeRequest.university_or_org }}</p>
            </div>
            <div v-if="activeRequest.assigned_bed_label" class="col-span-2">
              <span class="text-ink-500">تخت تخصیص‌یافته:</span>
              <p class="mt-0.5 font-bold text-teal-800 tabular-nums">{{ activeRequest.assigned_bed_label }}</p>
            </div>
          </div>

          <div
            v-if="actionError"
            role="alert"
            class="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
          >
            {{ actionError }}
          </div>

          <!-- Bed Selector when eligible to allocate -->
          <div v-if="['submitted', 'under_review', 'approved', 'waitlisted'].includes(activeRequest.status)" class="space-y-1.5">
            <label for="bed-select" class="block text-xs font-semibold text-ink-700">
              انتخاب تخت برای تخصیص مستقیم
            </label>
            <select
              id="bed-select"
              v-model="selectedBedId"
              class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-900 focus:border-teal-500 focus:outline-none"
            >
              <option value="" disabled>یک تخت آزاد انتخاب کنید…</option>
              <option
                v-for="opt in availableBedOptions"
                :key="opt.bed.id"
                :value="opt.bed.id"
              >
                {{ opt.recommended ? '[پیشنهاد هوشمند] ' : '' }}{{ opt.room.block_name }} · اتاق {{ opt.room.room_number }} · {{ opt.bed.label }} ({{ formatNumber(opt.room.monthly_fee_toman) }} تومان)
              </option>
            </select>
            <p v-if="availableBedOptions.length === 0" class="text-xs text-red-600">
              در حال حاضر تخت آزادی برای تخصیص وجود ندارد.
            </p>
          </div>

          <!-- Residency Transfer (for checked_in) -->
          <div v-if="activeRequest.status === 'checked_in'" class="rounded-lg border border-ink-200/80 bg-ink-50/60 p-3 space-y-2">
            <p class="text-xs font-semibold text-ink-800">جابجایی اتاق یا تخت مقیم</p>
            <div class="flex flex-col sm:flex-row gap-2">
              <select
                v-model="transferBedId"
                class="flex-1 rounded-lg border border-ink-200 bg-white px-2.5 py-1.5 text-xs text-ink-900"
              >
                <option value="" disabled>تخت مقصد را انتخاب کنید…</option>
                <option
                  v-for="opt in availableBedOptions"
                  :key="opt.bed.id"
                  :value="opt.bed.id"
                >
                  {{ opt.room.block_name }} · اتاق {{ opt.room.room_number }} · {{ opt.bed.label }}
                </option>
              </select>
              <button
                type="button"
                class="rounded-lg border border-teal-300 bg-white px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-50"
                :disabled="actionBusy || !transferBedId"
                @click="runTransfer"
              >
                انتقال تخت
              </button>
            </div>
          </div>

          <!-- Extend Residency (for checked_in or allocated) -->
          <div
            v-if="activeRequest.status === 'checked_in' || activeRequest.status === 'allocated'"
            class="rounded-lg border border-ink-200/80 bg-ink-50/60 p-3 flex flex-wrap items-center justify-between gap-2"
          >
            <div class="text-xs text-ink-700 tabular-nums">
              مدت اقامت فعلی: <span class="font-semibold">{{ formatNumber(activeRequest.desired_months ?? 4) }} ماه</span>
            </div>
            <div class="flex items-center gap-2">
              <input
                v-model.number="extendMonths"
                type="number"
                min="1"
                max="12"
                class="w-16 rounded-lg border border-ink-200 bg-white px-2 py-1 text-xs text-ink-900 tabular-nums"
                dir="ltr"
              />
              <button
                type="button"
                class="rounded-lg border border-ink-300 bg-white px-3 py-1.5 text-xs font-semibold text-ink-800 hover:bg-ink-100"
                :disabled="actionBusy"
                @click="runExtend"
              >
                تمدید (ماه)
              </button>
            </div>
          </div>

          <div class="space-y-1.5">
            <label for="manager-note" class="block text-xs font-semibold text-ink-700">
              یادداشت سرپرست / دلیل تصمیم
            </label>
            <textarea
              id="manager-note"
              v-model="actionNote"
              rows="2"
              placeholder="یادداشت برای پرونده یا متقاضی…"
              class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-900 focus:border-teal-500 focus:outline-none"
            />
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-end gap-2 border-t border-ink-200 bg-ink-50/70 px-5 py-3.5">
          <button
            v-if="activeRequest.status === 'submitted'"
            type="button"
            class="rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs font-semibold text-ink-800 hover:border-ink-400"
            :disabled="actionBusy"
            @click="runTransition('claim')"
          >
            شروع بررسی
          </button>

          <button
            v-if="['submitted', 'under_review'].includes(activeRequest.status)"
            type="button"
            class="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs font-semibold text-orange-800 hover:bg-orange-100"
            :disabled="actionBusy"
            @click="runTransition('request_info')"
          >
            درخواست تکمیل مدارک
          </button>

          <button
            v-if="['submitted', 'under_review', 'info_requested', 'approved'].includes(activeRequest.status)"
            type="button"
            class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100"
            :disabled="actionBusy"
            @click="runTransition('waitlist')"
          >
            لیست انتظار
          </button>

          <button
            v-if="['submitted', 'under_review', 'info_requested', 'waitlisted'].includes(activeRequest.status)"
            type="button"
            class="rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100"
            :disabled="actionBusy"
            @click="runTransition('approve')"
          >
            تأیید درخواست
          </button>

          <button
            v-if="['submitted', 'under_review', 'approved', 'waitlisted'].includes(activeRequest.status)"
            type="button"
            class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            :disabled="actionBusy || !selectedBedId"
            @click="runTransition('allocate')"
          >
            تخصیص تخت انتخابی
          </button>

          <button
            v-if="activeRequest.status === 'allocated'"
            type="button"
            class="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
            :disabled="actionBusy"
            @click="runTransition('check_in')"
          >
            ثبت ورود و تحویل کلید
          </button>

          <button
            v-if="activeRequest.status === 'allocated'"
            type="button"
            class="rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
            :disabled="actionBusy"
            @click="runTransition('cancel')"
          >
            لغو رزرو
          </button>

          <button
            v-if="activeRequest.status === 'checked_in'"
            type="button"
            class="rounded-lg border border-ink-300 bg-white px-4 py-2 text-xs font-semibold text-ink-900 hover:bg-ink-100"
            :disabled="actionBusy"
            @click="runTransition('check_out')"
          >
            ثبت تخلیه و تسویه
          </button>

          <button
            v-if="activeRequest.status === 'allocated' || activeRequest.status === 'checked_in'"
            type="button"
            class="rounded-lg border border-ink-300 bg-white px-3 py-2 text-xs font-semibold text-ink-800 hover:bg-ink-100"
            @click="openSlip(activeRequest)"
          >
            چاپ برگه پذیرش
          </button>
          <button
            v-if="['submitted', 'under_review', 'info_requested', 'approved', 'waitlisted'].includes(activeRequest.status)"
            type="button"
            class="rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
            :disabled="actionBusy"
            @click="runTransition('reject')"
          >
            رد درخواست
          </button>
        </div>
      </div>
    </div>

    <AdmissionSlipModal :slip="printSlip" @close="printSlip = null" />

    <!-- Create Request Modal -->
    <div
      v-if="showCreateModal"
      class="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/40 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-req-title"
    >
      <div class="w-full max-w-lg rounded-xl border border-ink-200 bg-white shadow-xl overflow-hidden">
        <div class="flex items-center justify-between border-b border-ink-200 px-5 py-4">
          <h3 id="create-req-title" class="text-base font-bold text-ink-950">ثبت درخواست اسکان جدید</h3>
          <button
            type="button"
            class="rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-500 hover:bg-ink-100"
            @click="showCreateModal = false"
          >
            بستن
          </button>
        </div>

        <form class="space-y-3.5 px-5 py-4" @submit.prevent="submitCreateRequest">
          <div
            v-if="createError"
            role="alert"
            class="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
          >
            {{ createError }}
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">نام و نام خانوادگی</label>
              <input
                v-model="createForm.applicant_name"
                required
                class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs"
                placeholder="مثلاً محمد رضایی"
              />
            </div>
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">شماره موبایل</label>
              <input
                v-model="createForm.applicant_phone"
                required
                dir="ltr"
                class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs"
                placeholder="09121234567"
              />
            </div>
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">ایمیل</label>
              <input
                v-model="createForm.applicant_email"
                type="email"
                required
                dir="ltr"
                class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs"
                placeholder="resident@example.com"
              />
            </div>
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">کد ملی</label>
              <input
                v-model="createForm.national_code"
                dir="ltr"
                class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs"
                placeholder="0012345678"
              />
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">دانشگاه یا محل کار</label>
              <input
                v-model="createForm.university_or_org"
                class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs"
                placeholder="دانشگاه تهران — کارشناسی"
              />
            </div>
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">بلوک پیشنهادی</label>
              <select
                v-model="createForm.preferred_block_id"
                class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs"
              >
                <option value="">بدون اولویت</option>
                <option v-for="b in blocks" :key="b.id" :value="b.id">{{ b.name }}</option>
              </select>
            </div>
          </div>

          <div>
            <label class="block text-xs font-medium text-ink-700 mb-1">توضیحات</label>
            <textarea
              v-model="createForm.manager_note"
              rows="2"
              class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs"
              placeholder="شرایط خاص یا یادداشت پذیرش…"
            />
          </div>

          <div class="flex justify-end gap-2 border-t border-ink-100 pt-3">
            <button
              type="button"
              class="rounded-lg border border-ink-200 bg-white px-4 py-2 text-xs font-semibold text-ink-700"
              @click="showCreateModal = false"
            >
              انصراف
            </button>
            <button
              type="submit"
              class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              :disabled="createBusy"
            >
              {{ createBusy ? 'در حال ثبت…' : 'ثبت درخواست' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>
