<script setup lang="ts">
import { computed, reactive, ref } from 'vue'

import { ApiError } from '@/api/client'
import type { CatalogRoom, DormBlock } from '@/api/types'
import { formatNumber } from '@/app/i18n'
import { useAuthStore } from '@/modules/auth/stores/auth'
import { residentApi } from '@/modules/dashboard/residentApi'

const emit = defineEmits<{
  (e: 'submitted'): void
}>()

const auth = useAuthStore()
const loading = ref(true)
const error = ref('')
const blocks = ref<DormBlock[]>([])
const rooms = ref<CatalogRoom[]>([])

const blockFilter = ref('all')
const genderFilter = ref('all')
const maxFee = ref<string>('')
const onlyAvailable = ref(false)

const modalOpen = ref(false)
const submitting = ref(false)
const modalError = ref('')

const form = reactive({
  preferred_block_id: '',
  national_code: '',
  university_or_org: '',
  phone: auth.user?.phone ?? '',
  desired_months: 4,
  note: '',
})

const filteredRooms = computed(() => {
  const max = Number(maxFee.value)
  return rooms.value.filter((room) => {
    if (blockFilter.value !== 'all' && room.block_id !== blockFilter.value) return false
    if (genderFilter.value !== 'all' && room.gender_policy !== genderFilter.value) return false
    if (Number.isFinite(max) && max > 0 && room.monthly_fee_toman > max) return false
    if (onlyAvailable.value && room.available_count <= 0) return false
    return true
  })
})

const selectedBlockInfo = computed(
  () => blocks.value.find((b) => b.id === form.preferred_block_id) ?? null,
)

async function loadCatalog(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const res = await residentApi.catalog()
    blocks.value = res.blocks
    rooms.value = res.rooms
    if (!form.preferred_block_id && res.blocks[0]) {
      form.preferred_block_id = res.blocks[0].id
    }
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'دریافت کاتالوگ خوابگاه‌ها با خطا مواجه شد.'
  } finally {
    loading.value = false
  }
}

function openRequestModal(blockId?: string): void {
  modalError.value = ''
  if (blockId) {
    form.preferred_block_id = blockId
  } else if (!form.preferred_block_id && blocks.value[0]) {
    form.preferred_block_id = blocks.value[0].id
  }
  if (!form.phone && auth.user?.phone) {
    form.phone = auth.user.phone
  }
  modalOpen.value = true
}

async function submitForm(mode: 'draft' | 'submit'): Promise<void> {
  modalError.value = ''
  submitting.value = true
  try {
    await residentApi.createRequest({
      preferred_block_id: form.preferred_block_id,
      national_code: form.national_code.trim(),
      university_or_org: form.university_or_org.trim(),
      phone: form.phone.trim(),
      desired_months: Number(form.desired_months) || 4,
      note: form.note.trim(),
      mode,
    })
    modalOpen.value = false
    form.note = ''
    emit('submitted')
  } catch (err) {
    modalError.value = err instanceof ApiError ? err.message : 'ثبت درخواست اسکان انجام نشد.'
  } finally {
    submitting.value = false
  }
}

void loadCatalog()
</script>

<template>
  <div class="space-y-6">
    <!-- Blocks overview strip -->
    <section class="grid grid-cols-1 gap-4 md:grid-cols-3">
      <div
        v-for="block in blocks"
        :key="block.id"
        class="rounded-xl border border-ink-200/80 bg-white p-5 flex flex-col justify-between gap-4"
      >
        <div class="space-y-2">
          <div class="flex items-center justify-between gap-2">
            <h2 class="text-sm font-bold text-ink-950">{{ block.name }}</h2>
            <span class="font-mono text-xs text-ink-500 tabular-nums" dir="ltr">
              {{ block.code }}
            </span>
          </div>
          <p class="text-xs text-ink-600">
            {{ block.gender_policy === 'male' ? 'ویژه آقایان' : 'ویژه بانوان' }}
            · {{ formatNumber(block.floors) }} طبقه · سرپرست: {{ block.supervisor_name }}
          </p>
          <p v-if="block.rules" class="text-xs leading-6 text-ink-500 border-t border-ink-100 pt-2">
            {{ block.rules }}
          </p>
        </div>

        <div class="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            class="text-xs font-semibold text-teal-700 hover:text-teal-800"
            @click="blockFilter = block.id"
          >
            مشاهده اتاق‌ها
          </button>
          <button
            type="button"
            class="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
            @click="openRequestModal(block.id)"
          >
            ثبت درخواست در این بلوک
          </button>
        </div>
      </div>
    </section>

    <!-- Filter bar -->
    <section class="rounded-xl border border-ink-200/80 bg-white p-4">
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
        <div>
          <label class="block text-xs font-medium text-ink-600 mb-1">بلوک خوابگاه</label>
          <select
            v-model="blockFilter"
            class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-800"
          >
            <option value="all">همه بلوک‌ها</option>
            <option v-for="b in blocks" :key="b.id" :value="b.id">{{ b.name }}</option>
          </select>
        </div>

        <div>
          <label class="block text-xs font-medium text-ink-600 mb-1">نوع خوابگاه</label>
          <select
            v-model="genderFilter"
            class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-800"
          >
            <option value="all">همه</option>
            <option value="male">پسرانه</option>
            <option value="female">دخترانه</option>
          </select>
        </div>

        <div>
          <label class="block text-xs font-medium text-ink-600 mb-1">حداکثر شهریه ماهانه (تومان)</label>
          <input
            v-model="maxFee"
            type="number"
            min="0"
            step="500000"
            placeholder="مثلاً 3500000"
            class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-900 tabular-nums"
            dir="ltr"
          />
        </div>

        <div class="flex items-center justify-between gap-3">
          <label class="inline-flex items-center gap-2 text-xs font-medium text-ink-700 cursor-pointer">
            <input v-model="onlyAvailable" type="checkbox" class="h-4 w-4 accent-teal-700" />
            <span>فقط اتاق‌های دارای تخت آزاد</span>
          </label>
          <button
            type="button"
            class="rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
            @click="openRequestModal()"
          >
            درخواست جدید
          </button>
        </div>
      </div>
    </section>

    <div
      v-if="error"
      role="alert"
      class="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
    >
      {{ error }}
    </div>

    <!-- Rooms table -->
    <section class="rounded-xl border border-ink-200/80 bg-white overflow-hidden">
      <div v-if="loading" class="p-5 space-y-3">
        <div v-for="n in 5" :key="n" class="skeleton h-12 w-full" />
      </div>

      <div v-else-if="filteredRooms.length === 0" class="px-6 py-12 text-center">
        <p class="text-sm font-semibold text-ink-800">اتاقی مطابق فیلترهای انتخابی یافت نشد</p>
        <p class="mt-1 text-xs text-ink-500">فیلترها را تغییر دهید یا همه بلوک‌ها را بررسی کنید.</p>
      </div>

      <div v-else class="overflow-x-auto">
        <table class="w-full text-start text-sm">
          <thead>
            <tr class="border-b border-ink-200/80 bg-ink-50/70 text-xs font-medium text-ink-500">
              <th class="px-4 py-3 text-start font-medium">بلوک و شماره اتاق</th>
              <th class="px-4 py-3 text-start font-medium">طبقه</th>
              <th class="px-4 py-3 text-start font-medium">نوع</th>
              <th class="px-4 py-3 text-start font-medium">ظرفیت</th>
              <th class="px-4 py-3 text-start font-medium">تخت آزاد</th>
              <th class="px-4 py-3 text-start font-medium">شهریه ماهانه</th>
              <th class="px-4 py-3 text-end font-medium">اقدام</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-ink-100">
            <tr
              v-for="room in filteredRooms"
              :key="room.id"
              class="transition-colors hover:bg-ink-50/60"
            >
              <td class="px-4 py-3">
                <p class="font-semibold text-ink-900">
                  {{ room.block_name }} — اتاق {{ room.room_number }}
                </p>
                <p class="mt-0.5 text-xs text-ink-500">{{ room.notes || '—' }}</p>
              </td>
              <td class="px-4 py-3 text-xs text-ink-700 tabular-nums">
                طبقه {{ formatNumber(room.floor) }}
              </td>
              <td class="px-4 py-3 text-xs text-ink-600">
                {{ room.gender_policy === 'male' ? 'آقایان' : 'بانوان' }}
              </td>
              <td class="px-4 py-3 text-xs text-ink-700 tabular-nums">
                {{ formatNumber(room.capacity) }} تخت
              </td>
              <td class="px-4 py-3 text-xs font-semibold tabular-nums">
                <span :class="room.available_count > 0 ? 'text-emerald-700' : 'text-ink-400'">
                  {{
                    room.available_count > 0
                      ? `${formatNumber(room.available_count)} تخت آزاد`
                      : 'تکمیل'
                  }}
                </span>
              </td>
              <td class="px-4 py-3 text-xs font-semibold text-ink-900 tabular-nums whitespace-nowrap">
                {{ formatNumber(room.monthly_fee_toman) }} تومان
              </td>
              <td class="px-4 py-3 text-end whitespace-nowrap">
                <button
                  type="button"
                  class="rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                  @click="openRequestModal(room.block_id)"
                >
                  درخواست اسکان
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- Accommodation Request Modal -->
    <div
      v-if="modalOpen"
      class="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/40 p-4 backdrop-blur-sm"
      @click.self="modalOpen = false"
    >
      <div class="w-full max-w-lg rounded-xl border border-ink-200 bg-white p-6 space-y-4">
        <div class="flex items-center justify-between border-b border-ink-100 pb-3">
          <div>
            <h2 class="text-base font-bold text-ink-950">فرم درخواست اسکان</h2>
            <p class="mt-0.5 text-xs text-ink-500">
              اطلاعات درخواست برای بررسی به سرپرست بلوک ارسال می‌شود.
            </p>
          </div>
          <button
            type="button"
            class="rounded-lg px-2 py-1 text-xs text-ink-500 hover:bg-ink-100"
            @click="modalOpen = false"
          >
            بستن
          </button>
        </div>

        <div
          v-if="modalError"
          role="alert"
          class="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
        >
          {{ modalError }}
        </div>

        <div class="space-y-3">
          <div>
            <label class="block text-xs font-medium text-ink-700 mb-1">بلوک مورد تقاضا</label>
            <select
              v-model="form.preferred_block_id"
              class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-900"
            >
              <option v-for="b in blocks" :key="b.id" :value="b.id">
                {{ b.name }} ({{ b.gender_policy === 'male' ? 'آقایان' : 'بانوان' }})
              </option>
            </select>
            <p v-if="selectedBlockInfo?.rules" class="mt-1 text-[0.7rem] text-ink-500">
              مقررات بلوک: {{ selectedBlockInfo.rules }}
            </p>
          </div>

          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">کد ملی / شناسایی</label>
              <input
                v-model="form.national_code"
                type="text"
                placeholder="مثلاً 0019283746"
                class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs text-ink-900 tabular-nums"
                dir="ltr"
              />
            </div>
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">شماره تماس</label>
              <input
                v-model="form.phone"
                type="text"
                placeholder="09121234567"
                class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs text-ink-900 tabular-nums"
                dir="ltr"
              />
            </div>
          </div>

          <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div class="sm:col-span-2">
              <label class="block text-xs font-medium text-ink-700 mb-1">دانشگاه یا محل اشتغال</label>
              <input
                v-model="form.university_or_org"
                type="text"
                placeholder="مثلاً دانشگاه تهران — مهندسی نرم‌افزار"
                class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs text-ink-900"
              />
            </div>
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">مدت اقامت (ماه)</label>
              <input
                v-model.number="form.desired_months"
                type="number"
                min="1"
                max="24"
                class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs text-ink-900 tabular-nums"
                dir="ltr"
              />
            </div>
          </div>

          <div>
            <label class="block text-xs font-medium text-ink-700 mb-1">توضیحات تکمیلی (اختیاری)</label>
            <textarea
              v-model="form.note"
              rows="2"
              placeholder="ترجیح طبقه، ساعت ورود یا توضیحات مدارک…"
              class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs text-ink-900"
            />
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-ink-100">
          <button
            type="button"
            class="rounded-lg border border-ink-200 bg-white px-3.5 py-2 text-xs font-semibold text-ink-700 hover:bg-ink-50"
            :disabled="submitting"
            @click="submitForm('draft')"
          >
            ذخیره پیش‌نویس
          </button>
          <button
            type="button"
            class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            :disabled="submitting"
            @click="submitForm('submit')"
          >
            {{ submitting ? 'در حال ثبت…' : 'ثبت و ارسال نهایی' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
