<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'

import { ApiError } from '@/api/client'
import { formatNumber } from '@/app/i18n'
import type { BedStatus, DormBed, DormBlock, DormRoom } from '@/api/types'
import { useAuthStore } from '@/modules/auth/stores/auth'
import { adminApi } from '@/modules/dashboard/api'

const props = defineProps<{
  initialBlockId?: string
}>()

const emit = defineEmits<{
  (e: 'changed'): void
}>()

const auth = useAuthStore()
const isAdmin = computed(() => auth.user?.role === 'admin')

const loading = ref(true)
const error = ref('')
const blocks = ref<DormBlock[]>([])
const allBlocksAdmin = ref<Array<DormBlock & { total_rooms: number; total_beds: number; active_beds: number }>>([])
const rooms = ref<DormRoom[]>([])
const selectedBlock = ref<string>(props.initialBlockId || 'all')
const busyBedId = ref<string | null>(null)

// Block management modal
const showBlocksModal = ref(false)
const blockBusy = ref(false)
const blockError = ref('')
const editingBlockId = ref<string | null>(null)
const blockForm = reactive({
  name: '',
  code: '',
  gender_policy: 'male' as 'male' | 'female',
  supervisor_name: '',
  floors: 3,
  rules: '',
})

// Room edit modal
const editingRoom = ref<DormRoom | null>(null)
const roomEditBusy = ref(false)
const roomEditForm = reactive({
  monthly_fee_toman: 0,
  notes: '',
  out_of_service: false,
})

// Create room modal
const showAddRoom = ref(false)
const addBusy = ref(false)
const addError = ref('')
const roomForm = reactive({
  block_id: '',
  room_number: '',
  floor: 1,
  capacity: 4,
  monthly_fee_toman: 3500000,
  notes: '',
})

const BED_STATUS_MAP: Record<BedStatus, { label: string; cls: string }> = {
  available: { label: 'آزاد', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  reserved: { label: 'رزروشده', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  occupied: { label: 'اشغال‌شده', cls: 'bg-ink-100 text-ink-800 border-ink-200' },
  maintenance: { label: 'در حال تعمیر', cls: 'bg-red-50 text-red-700 border-red-200' },
}

const filteredRooms = computed(() => {
  if (selectedBlock.value === 'all') return rooms.value
  return rooms.value.filter((r) => r.block_id === selectedBlock.value)
})

async function loadRooms(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const res = await adminApi.rooms('all')
    blocks.value = res.blocks
    rooms.value = res.rooms
    if (!roomForm.block_id && res.blocks[0]) {
      roomForm.block_id = res.blocks[0].id
    }
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'دریافت اطلاعات اتاق‌ها با خطا مواجه شد.'
  } finally {
    loading.value = false
  }
}

async function toggleMaintenance(bed: DormBed): Promise<void> {
  const nextStatus = bed.status === 'maintenance' ? 'available' : 'maintenance'
  busyBedId.value = bed.id
  error.value = ''
  try {
    await adminApi.updateBedStatus(bed.id, nextStatus)
    await loadRooms()
    emit('changed')
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'تغییر وضعیت تخت انجام نشد.'
  } finally {
    busyBedId.value = null
  }
}

async function submitNewRoom(): Promise<void> {
  addBusy.value = true
  addError.value = ''
  try {
    await adminApi.createRoom({
      block_id: roomForm.block_id,
      room_number: roomForm.room_number,
      floor: Number(roomForm.floor),
      capacity: Number(roomForm.capacity),
      monthly_fee_toman: Number(roomForm.monthly_fee_toman),
      notes: roomForm.notes,
    })
    showAddRoom.value = false
    roomForm.room_number = ''
    roomForm.notes = ''
    await loadRooms()
    emit('changed')
  } catch (err) {
    addError.value = err instanceof ApiError ? err.message : 'ایجاد اتاق جدید با خطا مواجه شد.'
  } finally {
    addBusy.value = false
  }
}

async function openBlocksModal(): Promise<void> {
  blockError.value = ''
  editingBlockId.value = null
  blockForm.name = ''
  blockForm.code = ''
  blockForm.gender_policy = 'male'
  blockForm.supervisor_name = ''
  blockForm.floors = 3
  blockForm.rules = ''
  showBlocksModal.value = true
  try {
    const res = await adminApi.blocks(true)
    allBlocksAdmin.value = res.items
  } catch (err) {
    blockError.value = err instanceof ApiError ? err.message : 'دریافت فهرست بلوک‌ها انجام نشد.'
  }
}

function startEditBlock(block: DormBlock): void {
  editingBlockId.value = block.id
  blockForm.name = block.name
  blockForm.code = block.code
  blockForm.gender_policy = block.gender_policy
  blockForm.supervisor_name = block.supervisor_name
  blockForm.floors = block.floors
  blockForm.rules = block.rules ?? ''
}

async function saveBlockForm(): Promise<void> {
  blockBusy.value = true
  blockError.value = ''
  try {
    if (editingBlockId.value) {
      await adminApi.updateBlock(editingBlockId.value, {
        name: blockForm.name,
        supervisor_name: blockForm.supervisor_name,
        floors: Number(blockForm.floors),
        rules: blockForm.rules,
      })
    } else {
      await adminApi.createBlock({
        name: blockForm.name,
        code: blockForm.code,
        gender_policy: blockForm.gender_policy,
        supervisor_name: blockForm.supervisor_name,
        floors: Number(blockForm.floors),
        rules: blockForm.rules,
      })
    }
    editingBlockId.value = null
    blockForm.name = ''
    blockForm.code = ''
    blockForm.supervisor_name = ''
    blockForm.rules = ''
    const res = await adminApi.blocks(true)
    allBlocksAdmin.value = res.items
    await loadRooms()
    emit('changed')
  } catch (err) {
    blockError.value = err instanceof ApiError ? err.message : 'ذخیره اطلاعات بلوک انجام نشد.'
  } finally {
    blockBusy.value = false
  }
}

async function toggleArchiveBlock(block: DormBlock): Promise<void> {
  blockBusy.value = true
  blockError.value = ''
  try {
    await adminApi.updateBlock(block.id, { archived: !block.archived })
    const res = await adminApi.blocks(true)
    allBlocksAdmin.value = res.items
    await loadRooms()
    emit('changed')
  } catch (err) {
    blockError.value = err instanceof ApiError ? err.message : 'تغییر وضعیت بایگانی بلوک انجام نشد.'
  } finally {
    blockBusy.value = false
  }
}

function openRoomEdit(room: DormRoom): void {
  editingRoom.value = room
  roomEditForm.monthly_fee_toman = room.monthly_fee_toman
  roomEditForm.notes = room.notes
  roomEditForm.out_of_service = Boolean(room.out_of_service)
}

async function saveRoomEdit(): Promise<void> {
  if (!editingRoom.value) return
  roomEditBusy.value = true
  error.value = ''
  try {
    await adminApi.updateRoom(editingRoom.value.id, {
      monthly_fee_toman: Number(roomEditForm.monthly_fee_toman),
      notes: roomEditForm.notes,
      out_of_service: roomEditForm.out_of_service,
    })
    editingRoom.value = null
    await loadRooms()
    emit('changed')
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'ویرایش اتاق انجام نشد.'
  } finally {
    roomEditBusy.value = false
  }
}

watch(
  () => props.initialBlockId,
  (val) => {
    if (val) selectedBlock.value = val
  },
)

void loadRooms()
</script>

<template>
  <div class="space-y-5">
    <!-- Block Filter Bar + Create Room CTA -->
    <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div class="flex flex-wrap items-center gap-1 rounded-xl border border-ink-200/80 bg-ink-100/70 p-1">
        <button
          type="button"
          class="rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          :class="selectedBlock === 'all' ? 'bg-white text-ink-950 shadow-sm' : 'text-ink-600 hover:text-ink-900'"
          @click="selectedBlock = 'all'"
        >
          همه بلوک‌ها
        </button>
        <button
          v-for="block in blocks"
          :key="block.id"
          type="button"
          class="rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          :class="selectedBlock === block.id ? 'bg-white text-ink-950 shadow-sm' : 'text-ink-600 hover:text-ink-900'"
          @click="selectedBlock = block.id"
        >
          {{ block.name }}
        </button>
      </div>

      <div class="flex items-center gap-2 shrink-0">
        <button
          v-if="isAdmin"
          type="button"
          class="rounded-lg border border-ink-200 bg-white px-3.5 py-2 text-xs font-semibold text-ink-800 hover:bg-ink-50 whitespace-nowrap"
          @click="openBlocksModal"
        >
          مدیریت بلوک‌ها
        </button>
        <button
          type="button"
          class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-teal-800 whitespace-nowrap"
          @click="showAddRoom = true"
        >
          افزودن اتاق جدید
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

    <!-- Loading Skeleton -->
    <div v-if="loading && rooms.length === 0" class="grid gap-5 md:grid-cols-2">
      <div v-for="n in 4" :key="n" class="rounded-xl border border-ink-200/80 bg-white p-5 space-y-3">
        <div class="skeleton h-5 w-40" />
        <div class="skeleton h-3 w-56" />
        <div class="skeleton h-28 w-full" />
      </div>
    </div>

    <!-- Empty State -->
    <div v-else-if="filteredRooms.length === 0" class="rounded-xl border border-ink-200/80 bg-white px-6 py-12 text-center">
      <p class="text-sm font-semibold text-ink-800">اتاقی در این بلوک ثبت نشده است</p>
      <p class="mt-1 text-xs text-ink-500">برای شروع ظرفیت‌گذاری، اولین اتاق را ثبت کنید.</p>
      <button
        type="button"
        class="mt-4 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
        @click="showAddRoom = true"
      >
        افزودن اتاق جدید
      </button>
    </div>

    <!-- Rooms & Beds Matrix -->
    <div v-else class="grid gap-5 md:grid-cols-2">
      <section
        v-for="room in filteredRooms"
        :key="room.id"
        class="rounded-xl border border-ink-200/80 bg-white overflow-hidden"
      >
        <div class="flex items-start justify-between gap-4 border-b border-ink-200/80 px-5 py-4">
          <div>
            <h3 class="text-sm font-bold text-ink-950 tabular-nums">
              اتاق {{ room.room_number }} · {{ room.block_name }}
            </h3>
            <p class="mt-1 text-xs text-ink-500 tabular-nums">
              طبقه {{ formatNumber(room.floor) }} · ظرفیت {{ formatNumber(room.capacity) }} تخت · شهریه {{ formatNumber(room.monthly_fee_toman) }} تومان
            </p>
            <p v-if="room.notes" class="mt-1 text-xs text-ink-400">{{ room.notes }}</p>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <span class="font-mono text-xs font-bold text-teal-800 tabular-nums whitespace-nowrap">
              {{ formatNumber(room.available_count) }} آزاد
            </span>
            <button
              type="button"
              class="rounded-md border border-ink-200 bg-white px-2 py-1 text-[0.7rem] font-medium text-ink-600 hover:border-teal-500 hover:text-teal-700"
              @click="openRoomEdit(room)"
            >
              ویرایش
            </button>
          </div>
        </div>

        <div class="divide-y divide-ink-100">
          <div
            v-for="bed in room.beds"
            :key="bed.id"
            class="flex items-center justify-between gap-3 px-5 py-3 text-xs"
          >
            <div class="flex items-center gap-3 min-w-0">
              <span class="font-semibold text-ink-800 tabular-nums whitespace-nowrap">{{ bed.label }}</span>
              <span
                class="rounded-md border px-2 py-0.5 font-medium whitespace-nowrap"
                :class="BED_STATUS_MAP[bed.status].cls"
              >
                {{ BED_STATUS_MAP[bed.status].label }}
              </span>
              <span v-if="bed.occupant_name" class="truncate font-medium text-ink-700">
                {{ bed.occupant_name }}
              </span>
            </div>

            <div class="shrink-0">
              <button
                v-if="bed.status === 'available' || bed.status === 'maintenance'"
                type="button"
                class="rounded-lg border border-ink-200 bg-white px-2.5 py-1 text-[0.72rem] font-medium text-ink-700 transition hover:border-teal-500 hover:text-teal-700 disabled:opacity-50"
                :disabled="busyBedId === bed.id"
                @click="toggleMaintenance(bed)"
              >
                {{ bed.status === 'maintenance' ? 'بازگشایی تخت' : 'انتقال به تعمیرات' }}
              </button>
              <span v-else class="text-[0.7rem] text-ink-400">در اختیار ساکن</span>
            </div>
          </div>
        </div>
      </section>
    </div>

    <!-- Add Room Modal -->
    <div
      v-if="showAddRoom"
      class="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/40 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-room-title"
    >
      <div class="w-full max-w-md rounded-xl border border-ink-200 bg-white shadow-xl overflow-hidden">
        <div class="flex items-center justify-between border-b border-ink-200 px-5 py-4">
          <h3 id="add-room-title" class="text-base font-bold text-ink-950">افزودن اتاق جدید</h3>
          <button
            type="button"
            class="rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-500 hover:bg-ink-100"
            @click="showAddRoom = false"
          >
            بستن
          </button>
        </div>

        <form class="space-y-3.5 px-5 py-4" @submit.prevent="submitNewRoom">
          <div
            v-if="addError"
            role="alert"
            class="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
          >
            {{ addError }}
          </div>

          <div>
            <label class="block text-xs font-medium text-ink-700 mb-1">بلوک / ساختمان</label>
            <select
              v-model="roomForm.block_id"
              required
              class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs"
            >
              <option v-for="b in blocks" :key="b.id" :value="b.id">{{ b.name }}</option>
            </select>
          </div>

          <div class="grid grid-cols-3 gap-3">
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">شماره اتاق</label>
              <input
                v-model="roomForm.room_number"
                required
                class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs"
                placeholder="۲۰۳"
              />
            </div>
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">طبقه</label>
              <input
                v-model.number="roomForm.floor"
                type="number"
                min="0"
                max="15"
                required
                class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs tabular-nums"
              />
            </div>
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">تعداد تخت</label>
              <input
                v-model.number="roomForm.capacity"
                type="number"
                min="1"
                max="8"
                required
                class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs tabular-nums"
              />
            </div>
          </div>

          <div>
            <label class="block text-xs font-medium text-ink-700 mb-1">شهریه ماهانه (تومان)</label>
            <input
              v-model.number="roomForm.monthly_fee_toman"
              type="number"
              min="0"
              step="100000"
              required
              class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs tabular-nums"
            />
          </div>

          <div>
            <label class="block text-xs font-medium text-ink-700 mb-1">امکانات و توضیحات</label>
            <input
              v-model="roomForm.notes"
              class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs"
              placeholder="مثلاً چهار تخته · بالکن‌دار"
            />
          </div>

          <div class="flex justify-end gap-2 border-t border-ink-100 pt-3">
            <button
              type="button"
              class="rounded-lg border border-ink-200 bg-white px-4 py-2 text-xs font-semibold text-ink-700"
              @click="showAddRoom = false"
            >
              انصراف
            </button>
            <button
              type="submit"
              class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              :disabled="addBusy"
            >
              {{ addBusy ? 'در حال ایجاد…' : 'ایجاد اتاق' }}
            </button>
          </div>
        </form>
      </div>
    </div>

    <!-- Room Edit Modal -->
    <div
      v-if="editingRoom"
      class="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/40 p-4 backdrop-blur-sm"
      @click.self="editingRoom = null"
    >
      <div class="w-full max-w-md rounded-xl border border-ink-200 bg-white p-6 space-y-4">
        <div class="flex items-center justify-between border-b border-ink-100 pb-3">
          <h3 class="text-base font-bold text-ink-950">
            ویرایش اتاق {{ editingRoom.room_number }} ({{ editingRoom.block_name }})
          </h3>
          <button
            type="button"
            class="rounded-lg px-2 py-1 text-xs text-ink-500 hover:bg-ink-100"
            @click="editingRoom = null"
          >
            بستن
          </button>
        </div>

        <form class="space-y-3" @submit.prevent="saveRoomEdit">
          <div>
            <label class="block text-xs font-medium text-ink-700 mb-1">شهریه ماهانه (تومان)</label>
            <input
              v-model.number="roomEditForm.monthly_fee_toman"
              type="number"
              min="0"
              step="100000"
              required
              class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs tabular-nums"
              dir="ltr"
            />
          </div>
          <div>
            <label class="block text-xs font-medium text-ink-700 mb-1">توضیحات اتاق</label>
            <input
              v-model="roomEditForm.notes"
              class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs"
            />
          </div>
          <label class="flex items-center gap-2 text-xs font-medium text-ink-700 cursor-pointer">
            <input v-model="roomEditForm.out_of_service" type="checkbox" class="h-4 w-4 accent-teal-700" />
            <span>خارج از دسترس در کاتالوگ (تعمیرات اساسی اتاق)</span>
          </label>
          <div class="flex justify-end gap-2 pt-2 border-t border-ink-100">
            <button
              type="button"
              class="rounded-lg border border-ink-200 bg-white px-4 py-2 text-xs font-semibold text-ink-700"
              @click="editingRoom = null"
            >
              انصراف
            </button>
            <button
              type="submit"
              class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              :disabled="roomEditBusy"
            >
              ذخیره تغییرات
            </button>
          </div>
        </form>
      </div>
    </div>

    <!-- Blocks Management Modal (Admin) -->
    <div
      v-if="showBlocksModal"
      class="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/40 p-4 backdrop-blur-sm"
      @click.self="showBlocksModal = false"
    >
      <div class="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl border border-ink-200 bg-white p-6 space-y-5">
        <div class="flex items-center justify-between border-b border-ink-100 pb-3">
          <div>
            <h3 class="text-base font-bold text-ink-950">مدیریت بلوک‌ها و ساختمان‌ها</h3>
            <p class="mt-0.5 text-xs text-ink-500">ایجاد بلوک جدید، ویرایش سرپرست/مقررات یا بایگانی بلوک</p>
          </div>
          <button
            type="button"
            class="rounded-lg px-2 py-1 text-xs text-ink-500 hover:bg-ink-100"
            @click="showBlocksModal = false"
          >
            بستن
          </button>
        </div>

        <div
          v-if="blockError"
          role="alert"
          class="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
        >
          {{ blockError }}
        </div>

        <div class="divide-y divide-ink-100 rounded-lg border border-ink-200">
          <div
            v-for="b in allBlocksAdmin"
            :key="b.id"
            class="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between text-xs"
          >
            <div>
              <p class="font-semibold text-ink-900">
                {{ b.name }}
                <span class="font-mono text-ink-500" dir="ltr">({{ b.code }})</span>
                <span v-if="b.archived" class="text-red-600"> — بایگانی‌شده</span>
              </p>
              <p class="text-ink-500 tabular-nums">
                سرپرست: {{ b.supervisor_name }} · {{ formatNumber(b.total_rooms) }} اتاق ·
                {{ formatNumber(b.active_beds) }} تخت فعال
              </p>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <button
                type="button"
                class="rounded-md border border-ink-200 bg-white px-2.5 py-1 text-xs font-medium text-ink-700 hover:border-teal-500"
                @click="startEditBlock(b)"
              >
                ویرایش
              </button>
              <button
                type="button"
                class="rounded-md border border-ink-200 bg-white px-2.5 py-1 text-xs font-medium text-ink-700 hover:border-red-300"
                :disabled="blockBusy"
                @click="toggleArchiveBlock(b)"
              >
                {{ b.archived ? 'بازگردانی' : 'بایگانی' }}
              </button>
            </div>
          </div>
        </div>

        <form class="space-y-3 rounded-lg border border-ink-200/80 bg-ink-50/50 p-4" @submit.prevent="saveBlockForm">
          <p class="text-xs font-bold text-ink-900">
            {{ editingBlockId ? 'ویرایش بلوک انتخاب‌شده' : 'افزودن بلوک جدید' }}
          </p>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">نام بلوک</label>
              <input v-model="blockForm.name" required class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs" placeholder="بلوک ارغوان" />
            </div>
            <div v-if="!editingBlockId">
              <label class="block text-xs font-medium text-ink-700 mb-1">کد انگلیسی</label>
              <input v-model="blockForm.code" required dir="ltr" class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs" placeholder="D" />
            </div>
            <div v-if="!editingBlockId">
              <label class="block text-xs font-medium text-ink-700 mb-1">نوع خوابگاه</label>
              <select v-model="blockForm.gender_policy" class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs">
                <option value="male">پسرانه</option>
                <option value="female">دخترانه</option>
              </select>
            </div>
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">نام سرپرست</label>
              <input v-model="blockForm.supervisor_name" required class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs" placeholder="مهرداد کریمی" />
            </div>
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">تعداد طبقات</label>
              <input v-model.number="blockForm.floors" type="number" min="1" max="20" required class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs tabular-nums" dir="ltr" />
            </div>
          </div>
          <div>
            <label class="block text-xs font-medium text-ink-700 mb-1">مقررات و توضیحات بلوک</label>
            <textarea v-model="blockForm.rules" rows="2" class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs" placeholder="ساعت سکوت و قوانین تردد…" />
          </div>
          <div class="flex justify-end gap-2">
            <button
              v-if="editingBlockId"
              type="button"
              class="rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-xs font-semibold text-ink-700"
              @click="editingBlockId = null"
            >
              انصراف از ویرایش
            </button>
            <button
              type="submit"
              class="rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
              :disabled="blockBusy"
            >
              {{ editingBlockId ? 'به‌روزرسانی بلوک' : 'ایجاد بلوک' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>
