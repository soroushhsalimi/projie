<script setup lang="ts">
import { computed, reactive, ref } from 'vue'

import { ApiError } from '@/api/client'
import { formatDate } from '@/app/i18n'
import type {
  DormRoom,
  MaintenancePriority,
  MaintenanceStatus,
  MaintenanceTicket,
} from '@/api/types'
import { adminApi } from '@/modules/dashboard/api'
import { residentApi } from '@/modules/dashboard/residentApi'

const props = defineProps<{
  mode: 'staff' | 'resident'
}>()

const emit = defineEmits<{
  (e: 'changed'): void
}>()

const loading = ref(true)
const error = ref('')
const tickets = ref<MaintenanceTicket[]>([])
const rooms = ref<DormRoom[]>([])
const canResidentSubmit = ref(false)
const statusFilter = ref<'all' | MaintenanceStatus>('all')
const priorityFilter = ref<'all' | MaintenancePriority>('all')
const busyId = ref<string | null>(null)

const showModal = ref(false)
const createBusy = ref(false)
const createError = ref('')
const form = reactive<{
  room_id: string
  bed_id: string
  title: string
  description: string
  priority: MaintenancePriority
  lock_bed: boolean
}>({
  room_id: '',
  bed_id: '',
  title: '',
  description: '',
  priority: 'medium',
  lock_bed: false,
})

const STATUS_META: Record<MaintenanceStatus, { label: string; cls: string }> = {
  open: { label: 'باز / ثبت‌شده', cls: 'bg-red-50 text-red-700 border-red-200' },
  in_progress: { label: 'در دست تعمیر', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  resolved: { label: 'برطرف‌شده', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
}

const PRIORITY_META: Record<MaintenancePriority, { label: string; cls: string }> = {
  low: { label: 'کم', cls: 'bg-ink-100 text-ink-700' },
  medium: { label: 'متوسط', cls: 'bg-sky-50 text-sky-800' },
  high: { label: 'فوری', cls: 'bg-red-100 text-red-800' },
}

const selectedRoomBeds = computed(() => {
  const rm = rooms.value.find((r) => r.id === form.room_id)
  return rm?.beds ?? []
})

const filteredTickets = computed(() =>
  tickets.value.filter((t) => {
    if (statusFilter.value !== 'all' && t.status !== statusFilter.value) return false
    if (priorityFilter.value !== 'all' && t.priority !== priorityFilter.value) return false
    return true
  }),
)

async function loadData(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    if (props.mode === 'staff') {
      const [ticketRes, roomRes] = await Promise.all([adminApi.maintenance(), adminApi.rooms()])
      tickets.value = ticketRes.items
      rooms.value = roomRes.rooms
      if (!form.room_id && rooms.value[0]) {
        form.room_id = rooms.value[0].id
      }
    } else {
      const res = await residentApi.maintenance()
      tickets.value = res.items
      canResidentSubmit.value = res.can_submit
    }
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'دریافت فهرست تیکت‌های تعمیرات انجام نشد.'
  } finally {
    loading.value = false
  }
}

async function createTicket(): Promise<void> {
  createBusy.value = true
  createError.value = ''
  try {
    if (props.mode === 'staff') {
      await adminApi.createMaintenance({
        room_id: form.room_id,
        bed_id: form.bed_id || undefined,
        title: form.title,
        description: form.description,
        priority: form.priority,
        lock_bed: form.lock_bed,
      })
    } else {
      await residentApi.createMaintenance({
        title: form.title,
        description: form.description,
        priority: form.priority,
      })
    }
    showModal.value = false
    form.title = ''
    form.description = ''
    form.bed_id = ''
    form.lock_bed = false
    await loadData()
    emit('changed')
  } catch (err) {
    createError.value = err instanceof ApiError ? err.message : 'ثبت گزارش خرابی انجام نشد.'
  } finally {
    createBusy.value = false
  }
}

async function updateStatus(ticket: MaintenanceTicket, status: MaintenanceStatus): Promise<void> {
  busyId.value = ticket.id
  error.value = ''
  try {
    await adminApi.updateMaintenance(ticket.id, { status, reopen_bed: status === 'resolved' })
    await loadData()
    emit('changed')
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'تغییر وضعیت تیکت انجام نشد.'
  } finally {
    busyId.value = null
  }
}

void loadData()
</script>

<template>
  <div class="space-y-5">
    <!-- Toolbar -->
    <div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div class="flex flex-wrap items-center gap-2">
        <div class="flex items-center gap-1 rounded-xl border border-ink-200/80 bg-ink-100/70 p-1">
          <button
            v-for="tab in [
              { key: 'all', label: 'همه' },
              { key: 'open', label: 'باز' },
              { key: 'in_progress', label: 'در دست تعمیر' },
              { key: 'resolved', label: 'برطرف‌شده' },
            ]"
            :key="tab.key"
            type="button"
            class="rounded-lg px-3 py-1.5 text-xs font-medium transition-colors"
            :class="statusFilter === tab.key ? 'bg-white text-ink-950 shadow-sm' : 'text-ink-600 hover:text-ink-900'"
            @click="statusFilter = tab.key as 'all' | MaintenanceStatus"
          >
            {{ tab.label }}
          </button>
        </div>

        <select
          v-model="priorityFilter"
          class="rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-800"
        >
          <option value="all">همه اولویت‌ها</option>
          <option value="high">فوری</option>
          <option value="medium">متوسط</option>
          <option value="low">کم</option>
        </select>
      </div>

      <button
        v-if="mode === 'staff' || canResidentSubmit"
        type="button"
        class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap self-start lg:self-auto"
        @click="showModal = true"
      >
        ثبت گزارش خرابی جدید
      </button>
    </div>

    <div
      v-if="mode === 'resident' && !loading && !canResidentSubmit"
      class="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
    >
      ثبت گزارش خرابی فقط پس از تخصیص تخت یا تحویل کلید اتاق فعال می‌شود.
    </div>

    <div
      v-if="error"
      role="alert"
      class="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
    >
      {{ error }}
    </div>

    <!-- Tickets List -->
    <section class="rounded-xl border border-ink-200/80 bg-white overflow-hidden">
      <div v-if="loading" class="p-5 space-y-3">
        <div v-for="n in 4" :key="n" class="skeleton h-14 w-full" />
      </div>

      <div v-else-if="filteredTickets.length === 0" class="px-6 py-12 text-center">
        <p class="text-sm font-semibold text-ink-800">تیکت تعمیراتی یافت نشد</p>
      </div>

      <div v-else class="divide-y divide-ink-100">
        <div
          v-for="t in filteredTickets"
          :key="t.id"
          class="p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div class="space-y-1.5 min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <span
                class="inline-block rounded-md border px-2 py-0.5 text-xs font-medium"
                :class="STATUS_META[t.status].cls"
              >
                {{ STATUS_META[t.status].label }}
              </span>
              <span
                class="inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold"
                :class="PRIORITY_META[t.priority].cls"
              >
                اولویت: {{ PRIORITY_META[t.priority].label }}
              </span>
              <h3 class="text-sm font-bold text-ink-950">{{ t.title }}</h3>
            </div>

            <p v-if="t.description" class="text-xs leading-6 text-ink-600">{{ t.description }}</p>

            <p class="text-xs text-ink-500 tabular-nums">
              {{ t.block_name }} · اتاق {{ t.room_number }}
              <span v-if="t.bed_label"> · {{ t.bed_label }}</span>
              <span aria-hidden="true"> · </span>
              گزارش‌دهنده: {{ t.reported_by_name }}
              <span aria-hidden="true"> · </span>
              {{ formatDate(t.created_at) }}
            </p>
          </div>

          <div v-if="mode === 'staff' && t.status !== 'resolved'" class="flex items-center gap-2 shrink-0">
            <button
              v-if="t.status === 'open'"
              type="button"
              class="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              :disabled="busyId === t.id"
              @click="updateStatus(t, 'in_progress')"
            >
              شروع تعمیر
            </button>
            <button
              type="button"
              class="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
              :disabled="busyId === t.id"
              @click="updateStatus(t, 'resolved')"
            >
              تکمیل و بازگشایی
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- Create Ticket Modal -->
    <div
      v-if="showModal"
      class="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/40 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-mnt-title"
    >
      <div class="w-full max-w-lg rounded-xl border border-ink-200 bg-white shadow-xl overflow-hidden">
        <div class="flex items-center justify-between border-b border-ink-200 px-5 py-4">
          <h3 id="create-mnt-title" class="text-base font-bold text-ink-950">ثبت گزارش خرابی و تعمیرات</h3>
          <button
            type="button"
            class="rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-500 hover:bg-ink-100"
            @click="showModal = false"
          >
            بستن
          </button>
        </div>

        <form class="space-y-3.5 px-5 py-4" @submit.prevent="createTicket">
          <div v-if="createError" class="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {{ createError }}
          </div>

          <div v-if="mode === 'staff'" class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">اتاق</label>
              <select
                v-model="form.room_id"
                required
                class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs"
              >
                <option v-for="rm in rooms" :key="rm.id" :value="rm.id">
                  {{ rm.block_name }} — اتاق {{ rm.room_number }}
                </option>
              </select>
            </div>
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">تخت مرتبط (اختیاری)</label>
              <select v-model="form.bed_id" class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs">
                <option value="">کل اتاق</option>
                <option v-for="bd in selectedRoomBeds" :key="bd.id" :value="bd.id">
                  {{ bd.label }} ({{ bd.status }})
                </option>
              </select>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div class="sm:col-span-2">
              <label class="block text-xs font-medium text-ink-700 mb-1">عنوان خرابی</label>
              <input
                v-model="form.title"
                required
                placeholder="مثلاً نشتی شیر سرویس یا خرابی چراغ مطالعه"
                class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">اولویت</label>
              <select v-model="form.priority" class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs">
                <option value="low">کم</option>
                <option value="medium">متوسط</option>
                <option value="high">فوری</option>
              </select>
            </div>
          </div>

          <div>
            <label class="block text-xs font-medium text-ink-700 mb-1">شرح جزئیات</label>
            <textarea
              v-model="form.description"
              rows="3"
              placeholder="توضیح محل دقیق یا نوع خرابی…"
              class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs"
            />
          </div>

          <label v-if="mode === 'staff' && form.bed_id" class="flex items-center gap-2 text-xs text-ink-700">
            <input v-model="form.lock_bed" type="checkbox" class="rounded border-ink-300" />
            <span>تخت انتخاب‌شده تا زمان تعمیر به وضعیت «در حال تعمیر» تغییر یابد (در صورت آزاد بودن)</span>
          </label>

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
              :disabled="createBusy"
            >
              {{ createBusy ? 'در حال ثبت…' : 'ثبت تیکت' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>
