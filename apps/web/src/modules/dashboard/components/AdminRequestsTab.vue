<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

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

const { t } = useI18n()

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

const STATUS_TABS = computed<Array<{ key: string; label: string }>>(() => [
  { key: 'all', label: t('common.all') },
  { key: 'submitted', label: t('dashboard.requestStatus.submitted') },
  { key: 'under_review', label: t('dashboard.requestStatus.under_review') },
  { key: 'info_requested', label: t('dashboard.requestStatus.info_requested') },
  { key: 'waitlisted', label: t('dashboard.requestStatus.waitlisted') },
  { key: 'approved', label: t('dashboard.requestStatus.approved') },
  { key: 'allocated', label: t('dashboard.requestStatus.allocated') },
  { key: 'checked_in', label: t('dashboard.requestStatus.checked_in') },
  { key: 'rejected', label: t('dashboard.requestStatus.rejected') },
])

const STATUS_CLS: Record<RequestStatus, string> = {
  draft: 'bg-ink-100 text-ink-600 border-ink-200',
  submitted: 'bg-amber-50 text-amber-800 border-amber-200',
  under_review: 'bg-sky-50 text-sky-800 border-sky-200',
  info_requested: 'bg-orange-50 text-orange-800 border-orange-200',
  approved: 'bg-teal-50 text-teal-800 border-teal-200',
  allocated: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  checked_in: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  completed: 'bg-ink-100 text-ink-700 border-ink-200',
  rejected: 'bg-red-50 text-red-700 border-red-200',
  cancelled: 'bg-ink-100 text-ink-600 border-ink-200',
  withdrawn: 'bg-ink-100 text-ink-600 border-ink-200',
  waitlisted: 'bg-amber-50 text-amber-800 border-amber-200',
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
    error.value = err instanceof ApiError ? err.message : t('adminRequests.fetchError')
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
    blockName: req.preferred_block_name || prefBlock?.name || t('app.name'),
    roomAndBed: req.assigned_bed_label || '—',
    desiredMonths: req.desired_months ?? 4,
    statusLabel: t(`dashboard.requestStatus.${req.status}`),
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
    actionError.value = t('adminRequests.selectBedRequired')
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
    actionError.value = err instanceof ApiError ? err.message : t('adminRequests.actionError')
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
    actionError.value = err instanceof ApiError ? err.message : t('adminRequests.transferError')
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
    actionError.value = err instanceof ApiError ? err.message : t('adminRequests.extendError')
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
        ? t('adminRequests.expireSuccess', { count: formatNumber(res.expired_count) })
        : t('adminRequests.expireEmpty')
    await loadData()
    emit('changed')
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : t('adminRequests.expireError')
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
    createError.value = err instanceof ApiError ? err.message : t('adminRequests.createError')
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
              {{ expireBusy ? t('adminRequests.expireStaleChecking') : t('adminRequests.expireStale') }}
            </button>
            <button
              type="button"
              class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-teal-800 whitespace-nowrap shrink-0"
              @click="showCreateModal = true"
            >
              {{ t('adminRequests.createNew') }}
            </button>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2.5">
          <input
            v-model="searchQuery"
            type="search"
            :placeholder="t('adminRequests.searchPlaceholder')"
            class="w-full sm:w-64 rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-900 placeholder:text-ink-400 focus:border-teal-500 focus:outline-none"
            @keyup.enter="resetFiltersAndLoad"
          />
          <label class="flex items-center gap-1.5 text-xs text-ink-600">
            <span>{{ t('common.from') }}</span>
            <input
              v-model="fromDate"
              type="date"
              dir="ltr"
              class="rounded-lg border border-ink-200 bg-white px-2.5 py-1.5 text-xs text-ink-900 tabular-nums"
            />
          </label>
          <label class="flex items-center gap-1.5 text-xs text-ink-600">
            <span>{{ t('common.to') }}</span>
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
            {{ t('common.applyFilter') }}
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
          {{ t('common.retry') }}
        </button>
      </div>

      <!-- Table Container -->
      <section class="rounded-xl border border-ink-200/80 bg-white overflow-hidden">
        <div v-if="loading && requests.length === 0" class="p-5 space-y-3">
          <div v-for="n in 6" :key="n" class="skeleton h-11 w-full" />
        </div>

        <div v-else-if="requests.length === 0" class="px-6 py-12 text-center">
          <p class="text-sm font-semibold text-ink-800">{{ t('adminRequests.emptyTitle') }}</p>
          <p class="mt-1 text-xs text-ink-500">{{ t('adminRequests.emptySubtitle') }}</p>
          <button
            type="button"
            class="mt-4 rounded-lg border border-ink-200 bg-white px-4 py-2 text-xs font-semibold text-ink-800 hover:border-teal-500"
            @click="statusFilter = 'all'; searchQuery = ''; fromDate = ''; toDate = ''; resetFiltersAndLoad()"
          >
            {{ t('adminRequests.showAll') }}
          </button>
        </div>

        <div v-else class="overflow-x-auto">
          <table class="w-full text-start text-sm">
            <thead>
              <tr class="border-b border-ink-200/80 bg-ink-50/70 text-xs font-medium text-ink-500">
                <th class="px-4 py-3 text-start font-medium">{{ t('adminRequests.colTracking') }}</th>
                <th class="px-4 py-3 text-start font-medium">{{ t('adminRequests.colApplicant') }}</th>
                <th class="px-4 py-3 text-start font-medium">{{ t('adminRequests.colPhone') }}</th>
                <th class="px-4 py-3 text-start font-medium">{{ t('adminRequests.colBed') }}</th>
                <th class="px-4 py-3 text-start font-medium">{{ t('adminRequests.colStatus') }}</th>
                <th class="px-4 py-3 text-start font-medium">{{ t('adminRequests.colCreated') }}</th>
                <th class="px-4 py-3 text-end font-medium">{{ t('adminRequests.colActions') }}</th>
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
                    {{ req.preferred_block_name || t('adminRequests.unknownBlock') }}
                  </span>
                </td>
                <td class="px-4 py-3 whitespace-nowrap">
                  <span
                    class="inline-block rounded-md border px-2 py-0.5 text-xs font-medium"
                    :class="STATUS_CLS[req.status]"
                  >
                    {{ t(`dashboard.requestStatus.${req.status}`) }}
                  </span>
                </td>
                <td class="px-4 py-3 text-xs text-ink-500 tabular-nums whitespace-nowrap">
                  {{ formatDate(req.created_at) }}
                </td>
                <td class="px-4 py-3 text-end whitespace-nowrap space-x-1.5 rtl:space-x-reverse">
                  <button
                    v-if="req.status === 'allocated' || req.status === 'checked_in'"
                    type="button"
                    class="rounded-lg border border-ink-200 bg-white px-2.5 py-1.5 text-xs font-medium text-ink-700 transition hover:bg-ink-50"
                    @click="openSlip(req)"
                  >
                    {{ t('adminRequests.printSlip') }}
                  </button>
                  <button
                    type="button"
                    class="rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-xs font-semibold text-ink-800 transition hover:border-teal-500 hover:text-teal-700"
                    @click="openInspect(req)"
                  >
                    {{ t('adminRequests.inspect') }}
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
            {{
              t('adminRequests.pagination', {
                page: formatNumber(page),
                totalPages: formatNumber(totalPages),
                total: formatNumber(total),
              })
            }}
          </span>
          <div class="flex items-center gap-2">
            <button
              type="button"
              class="rounded-lg border border-ink-200 bg-white px-3 py-1 font-medium text-ink-700 disabled:opacity-40"
              :disabled="page <= 1"
              @click="goToPage(page - 1)"
            >
              {{ t('common.previous') }}
            </button>
            <button
              type="button"
              class="rounded-lg border border-ink-200 bg-white px-3 py-1 font-medium text-ink-700 disabled:opacity-40"
              :disabled="page >= totalPages"
              @click="goToPage(page + 1)"
            >
              {{ t('common.next') }}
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
              {{ t('adminRequests.modalTitle', { name: activeRequest.applicant_name }) }}
            </h3>
            <p class="mt-0.5 text-xs text-ink-500 tabular-nums">
              {{
                t('adminRequests.modalSubtitle', {
                  code: activeRequest.tracking_code,
                  status: t(`dashboard.requestStatus.${activeRequest.status}`),
                })
              }}
            </p>
          </div>
          <button
            type="button"
            class="rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-500 hover:bg-ink-100"
            @click="closeInspect"
          >
            {{ t('common.close') }}
          </button>
        </div>

        <div class="space-y-4 px-5 py-4 text-sm">
          <div class="grid grid-cols-2 gap-3 border-b border-ink-100 pb-4 text-xs">
            <div>
              <span class="text-ink-500">{{ t('adminRequests.emailLabel') }}</span>
              <p class="mt-0.5 font-medium text-ink-900" dir="ltr">{{ activeRequest.applicant_email }}</p>
            </div>
            <div>
              <span class="text-ink-500">{{ t('adminRequests.phoneLabel') }}</span>
              <p class="mt-0.5 font-medium text-ink-900 tabular-nums" dir="ltr">{{ activeRequest.applicant_phone }}</p>
            </div>
            <div>
              <span class="text-ink-500">{{ t('adminRequests.nationalCodeLabel') }}</span>
              <p class="mt-0.5 font-medium text-ink-900 tabular-nums" dir="ltr">{{ activeRequest.national_code }}</p>
            </div>
            <div>
              <span class="text-ink-500">{{ t('adminRequests.orgLabel') }}</span>
              <p class="mt-0.5 font-medium text-ink-900">{{ activeRequest.university_or_org }}</p>
            </div>
            <div v-if="activeRequest.assigned_bed_label" class="col-span-2">
              <span class="text-ink-500">{{ t('adminRequests.assignedBedLabel') }}</span>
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
              {{ t('adminRequests.selectBedLabel') }}
            </label>
            <select
              id="bed-select"
              v-model="selectedBedId"
              class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-900 focus:border-teal-500 focus:outline-none"
            >
              <option value="" disabled>{{ t('adminRequests.selectBedPlaceholder') }}</option>
              <option
                v-for="opt in availableBedOptions"
                :key="opt.bed.id"
                :value="opt.bed.id"
              >
                {{ opt.recommended ? t('adminRequests.smartSuggestion') : '' }}{{ opt.room.block_name }} · {{ t('common.room') }} {{ opt.room.room_number }} · {{ opt.bed.label }} ({{ formatNumber(opt.room.monthly_fee_toman) }} {{ t('common.toman') }})
              </option>
            </select>
            <p v-if="availableBedOptions.length === 0" class="text-xs text-red-600">
              {{ t('adminRequests.noAvailableBeds') }}
            </p>
          </div>

          <!-- Residency Transfer (for checked_in) -->
          <div v-if="activeRequest.status === 'checked_in'" class="rounded-lg border border-ink-200/80 bg-ink-50/60 p-3 space-y-2">
            <p class="text-xs font-semibold text-ink-800">{{ t('adminRequests.transferHeading') }}</p>
            <div class="flex flex-col sm:flex-row gap-2">
              <select
                v-model="transferBedId"
                class="flex-1 rounded-lg border border-ink-200 bg-white px-2.5 py-1.5 text-xs text-ink-900"
              >
                <option value="" disabled>{{ t('adminRequests.transferPlaceholder') }}</option>
                <option
                  v-for="opt in availableBedOptions"
                  :key="opt.bed.id"
                  :value="opt.bed.id"
                >
                  {{ opt.room.block_name }} · {{ t('common.room') }} {{ opt.room.room_number }} · {{ opt.bed.label }}
                </option>
              </select>
              <button
                type="button"
                class="rounded-lg border border-teal-300 bg-white px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-50"
                :disabled="actionBusy || !transferBedId"
                @click="runTransfer"
              >
                {{ t('adminRequests.transferBtn') }}
              </button>
            </div>
          </div>

          <!-- Extend Residency (for checked_in or allocated) -->
          <div
            v-if="activeRequest.status === 'checked_in' || activeRequest.status === 'allocated'"
            class="rounded-lg border border-ink-200/80 bg-ink-50/60 p-3 flex flex-wrap items-center justify-between gap-2"
          >
            <div class="text-xs text-ink-700 tabular-nums">
              {{ t('adminRequests.currentDuration') }}
              <span class="font-semibold">{{ formatNumber(activeRequest.desired_months ?? 4) }} {{ t('common.months') }}</span>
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
                {{ t('adminRequests.extendBtn') }}
              </button>
            </div>
          </div>

          <div class="space-y-1.5">
            <label for="manager-note" class="block text-xs font-semibold text-ink-700">
              {{ t('adminRequests.managerNoteLabel') }}
            </label>
            <textarea
              id="manager-note"
              v-model="actionNote"
              rows="2"
              :placeholder="t('adminRequests.managerNotePlaceholder')"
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
            {{ t('adminRequests.btnClaim') }}
          </button>

          <button
            v-if="['submitted', 'under_review'].includes(activeRequest.status)"
            type="button"
            class="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs font-semibold text-orange-800 hover:bg-orange-100"
            :disabled="actionBusy"
            @click="runTransition('request_info')"
          >
            {{ t('adminRequests.btnRequestInfo') }}
          </button>

          <button
            v-if="['submitted', 'under_review', 'info_requested', 'approved'].includes(activeRequest.status)"
            type="button"
            class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100"
            :disabled="actionBusy"
            @click="runTransition('waitlist')"
          >
            {{ t('adminRequests.btnWaitlist') }}
          </button>

          <button
            v-if="['submitted', 'under_review', 'info_requested', 'waitlisted'].includes(activeRequest.status)"
            type="button"
            class="rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100"
            :disabled="actionBusy"
            @click="runTransition('approve')"
          >
            {{ t('adminRequests.btnApprove') }}
          </button>

          <button
            v-if="['submitted', 'under_review', 'approved', 'waitlisted'].includes(activeRequest.status)"
            type="button"
            class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            :disabled="actionBusy || !selectedBedId"
            @click="runTransition('allocate')"
          >
            {{ t('adminRequests.btnAllocate') }}
          </button>

          <button
            v-if="activeRequest.status === 'allocated'"
            type="button"
            class="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
            :disabled="actionBusy"
            @click="runTransition('check_in')"
          >
            {{ t('adminRequests.btnCheckIn') }}
          </button>

          <button
            v-if="activeRequest.status === 'allocated'"
            type="button"
            class="rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
            :disabled="actionBusy"
            @click="runTransition('cancel')"
          >
            {{ t('adminRequests.btnCancelReservation') }}
          </button>

          <button
            v-if="activeRequest.status === 'checked_in'"
            type="button"
            class="rounded-lg border border-ink-300 bg-white px-4 py-2 text-xs font-semibold text-ink-900 hover:bg-ink-100"
            :disabled="actionBusy"
            @click="runTransition('check_out')"
          >
            {{ t('adminRequests.btnCheckOut') }}
          </button>

          <button
            v-if="activeRequest.status === 'allocated' || activeRequest.status === 'checked_in'"
            type="button"
            class="rounded-lg border border-ink-300 bg-white px-3 py-2 text-xs font-semibold text-ink-800 hover:bg-ink-100"
            @click="openSlip(activeRequest)"
          >
            {{ t('adminRequests.btnPrintAdmission') }}
          </button>
          <button
            v-if="['submitted', 'under_review', 'info_requested', 'approved', 'waitlisted'].includes(activeRequest.status)"
            type="button"
            class="rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
            :disabled="actionBusy"
            @click="runTransition('reject')"
          >
            {{ t('adminRequests.btnReject') }}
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
          <h3 id="create-req-title" class="text-base font-bold text-ink-950">{{ t('adminRequests.createModalTitle') }}</h3>
          <button
            type="button"
            class="rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-500 hover:bg-ink-100"
            @click="showCreateModal = false"
          >
            {{ t('common.close') }}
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
              <label class="block text-xs font-medium text-ink-700 mb-1">{{ t('adminRequests.createName') }}</label>
              <input
                v-model="createForm.applicant_name"
                required
                class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs"
                :placeholder="t('auth.fullNamePlaceholder')"
              />
            </div>
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">{{ t('adminRequests.createPhone') }}</label>
              <input
                v-model="createForm.applicant_phone"
                required
                dir="ltr"
                class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs"
                placeholder="09121234567"
              />
            </div>
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">{{ t('adminRequests.createEmail') }}</label>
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
              <label class="block text-xs font-medium text-ink-700 mb-1">{{ t('adminRequests.createNationalCode') }}</label>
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
              <label class="block text-xs font-medium text-ink-700 mb-1">{{ t('adminRequests.createOrg') }}</label>
              <input
                v-model="createForm.university_or_org"
                class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs"
                :placeholder="t('catalog.universityOrgPlaceholder')"
              />
            </div>
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">{{ t('adminRequests.createPrefBlock') }}</label>
              <select
                v-model="createForm.preferred_block_id"
                class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs"
              >
                <option value="">{{ t('adminRequests.createNoPref') }}</option>
                <option v-for="b in blocks" :key="b.id" :value="b.id">{{ b.name }}</option>
              </select>
            </div>
          </div>

          <div>
            <label class="block text-xs font-medium text-ink-700 mb-1">{{ t('adminRequests.createNotes') }}</label>
            <textarea
              v-model="createForm.manager_note"
              rows="2"
              class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs"
              :placeholder="t('adminRequests.createNotesPlaceholder')"
            />
          </div>

          <div class="flex justify-end gap-2 border-t border-ink-100 pt-3">
            <button
              type="button"
              class="rounded-lg border border-ink-200 bg-white px-4 py-2 text-xs font-semibold text-ink-700"
              @click="showCreateModal = false"
            >
              {{ t('common.cancel') }}
            </button>
            <button
              type="submit"
              class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              :disabled="createBusy"
            >
              {{ createBusy ? t('adminRequests.creating') : t('adminRequests.createSubmit') }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>
