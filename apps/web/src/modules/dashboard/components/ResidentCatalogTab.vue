<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { ApiError } from '@/api/client'
import type { CatalogRoom, DormBlock } from '@/api/types'
import { formatNumber } from '@/app/i18n'
import { useAuthStore } from '@/modules/auth/stores/auth'
import { residentApi } from '@/modules/dashboard/residentApi'

const { t } = useI18n()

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
    error.value = err instanceof ApiError ? err.message : t('catalog.fetchError')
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
    modalError.value = err instanceof ApiError ? err.message : t('catalog.submitError')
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
            {{
              t('catalog.floorsAndSupervisor', {
                policy: block.gender_policy === 'male' ? t('catalog.maleOnly') : t('catalog.femaleOnly'),
                floors: formatNumber(block.floors),
                supervisor: block.supervisor_name,
              })
            }}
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
            {{ t('catalog.viewRooms') }}
          </button>
          <button
            type="button"
            class="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
            @click="openRequestModal(block.id)"
          >
            {{ t('catalog.applyInBlock') }}
          </button>
        </div>
      </div>
    </section>

    <!-- Filter bar -->
    <section class="rounded-xl border border-ink-200/80 bg-white p-4">
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
        <div>
          <label class="block text-xs font-medium text-ink-600 mb-1">{{ t('catalog.blockFilterLabel') }}</label>
          <select
            v-model="blockFilter"
            class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-800"
          >
            <option value="all">{{ t('catalog.allBlocks') }}</option>
            <option v-for="b in blocks" :key="b.id" :value="b.id">{{ b.name }}</option>
          </select>
        </div>

        <div>
          <label class="block text-xs font-medium text-ink-600 mb-1">{{ t('catalog.genderFilterLabel') }}</label>
          <select
            v-model="genderFilter"
            class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-800"
          >
            <option value="all">{{ t('common.all') }}</option>
            <option value="male">{{ t('catalog.male') }}</option>
            <option value="female">{{ t('catalog.female') }}</option>
          </select>
        </div>

        <div>
          <label class="block text-xs font-medium text-ink-600 mb-1">{{ t('catalog.maxFeeLabel') }}</label>
          <input
            v-model="maxFee"
            type="number"
            min="0"
            step="500000"
            :placeholder="t('catalog.maxFeePlaceholder')"
            class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-900 tabular-nums"
            dir="ltr"
          />
        </div>

        <div class="flex items-center justify-between gap-3">
          <label class="inline-flex items-center gap-2 text-xs font-medium text-ink-700 cursor-pointer">
            <input v-model="onlyAvailable" type="checkbox" class="h-4 w-4 accent-teal-700" />
            <span>{{ t('catalog.onlyAvailable') }}</span>
          </label>
          <button
            type="button"
            class="rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
            @click="openRequestModal()"
          >
            {{ t('catalog.newRequest') }}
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
        <p class="text-sm font-semibold text-ink-800">{{ t('catalog.emptyTitle') }}</p>
        <p class="mt-1 text-xs text-ink-500">{{ t('catalog.emptySubtitle') }}</p>
      </div>

      <div v-else class="overflow-x-auto">
        <table class="w-full text-start text-sm">
          <thead>
            <tr class="border-b border-ink-200/80 bg-ink-50/70 text-xs font-medium text-ink-500">
              <th class="px-4 py-3 text-start font-medium">{{ t('catalog.colBlockRoom') }}</th>
              <th class="px-4 py-3 text-start font-medium">{{ t('catalog.colFloor') }}</th>
              <th class="px-4 py-3 text-start font-medium">{{ t('catalog.colGender') }}</th>
              <th class="px-4 py-3 text-start font-medium">{{ t('catalog.colCapacity') }}</th>
              <th class="px-4 py-3 text-start font-medium">{{ t('catalog.colAvailable') }}</th>
              <th class="px-4 py-3 text-start font-medium">{{ t('catalog.colFee') }}</th>
              <th class="px-4 py-3 text-end font-medium">{{ t('catalog.colAction') }}</th>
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
                  {{ room.block_name }} — {{ t('common.room') }} {{ room.room_number }}
                </p>
                <p class="mt-0.5 text-xs text-ink-500">{{ room.notes || '—' }}</p>
              </td>
              <td class="px-4 py-3 text-xs text-ink-700 tabular-nums">
                {{ t('common.floor') }} {{ formatNumber(room.floor) }}
              </td>
              <td class="px-4 py-3 text-xs text-ink-600">
                {{ room.gender_policy === 'male' ? t('catalog.men') : t('catalog.women') }}
              </td>
              <td class="px-4 py-3 text-xs text-ink-700 tabular-nums">
                {{ formatNumber(room.capacity) }} {{ t('common.beds') }}
              </td>
              <td class="px-4 py-3 text-xs font-semibold tabular-nums">
                <span :class="room.available_count > 0 ? 'text-emerald-700' : 'text-ink-400'">
                  {{
                    room.available_count > 0
                      ? t('catalog.availableBedsCount', { count: formatNumber(room.available_count) })
                      : t('catalog.full')
                  }}
                </span>
              </td>
              <td class="px-4 py-3 text-xs font-semibold text-ink-900 tabular-nums whitespace-nowrap">
                {{ formatNumber(room.monthly_fee_toman) }} {{ t('common.toman') }}
              </td>
              <td class="px-4 py-3 text-end whitespace-nowrap">
                <button
                  type="button"
                  class="rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                  @click="openRequestModal(room.block_id)"
                >
                  {{ t('catalog.requestBedCta') }}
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
            <h2 class="text-base font-bold text-ink-950">{{ t('catalog.modalTitle') }}</h2>
            <p class="mt-0.5 text-xs text-ink-500">
              {{ t('catalog.modalSubtitle') }}
            </p>
          </div>
          <button
            type="button"
            class="rounded-lg px-2 py-1 text-xs text-ink-500 hover:bg-ink-100"
            @click="modalOpen = false"
          >
            {{ t('common.close') }}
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
            <label class="block text-xs font-medium text-ink-700 mb-1">{{ t('catalog.preferredBlock') }}</label>
            <select
              v-model="form.preferred_block_id"
              class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-900"
            >
              <option v-for="b in blocks" :key="b.id" :value="b.id">
                {{ b.name }} ({{ b.gender_policy === 'male' ? t('catalog.men') : t('catalog.women') }})
              </option>
            </select>
            <p v-if="selectedBlockInfo?.rules" class="mt-1 text-[0.7rem] text-ink-500">
              {{ t('catalog.blockRulesPrefix') }} {{ selectedBlockInfo.rules }}
            </p>
          </div>

          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">{{ t('catalog.nationalCode') }}</label>
              <input
                v-model="form.national_code"
                type="text"
                :placeholder="t('catalog.nationalCodePlaceholder')"
                class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs text-ink-900 tabular-nums"
                dir="ltr"
              />
            </div>
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">{{ t('catalog.contactPhone') }}</label>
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
              <label class="block text-xs font-medium text-ink-700 mb-1">{{ t('catalog.universityOrg') }}</label>
              <input
                v-model="form.university_or_org"
                type="text"
                :placeholder="t('catalog.universityOrgPlaceholder')"
                class="w-full rounded-lg border border-ink-200 px-3 py-2 text-xs text-ink-900"
              />
            </div>
            <div>
              <label class="block text-xs font-medium text-ink-700 mb-1">{{ t('catalog.desiredMonths') }}</label>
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
            <label class="block text-xs font-medium text-ink-700 mb-1">{{ t('catalog.noteOptional') }}</label>
            <textarea
              v-model="form.note"
              rows="2"
              :placeholder="t('catalog.notePlaceholder')"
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
            {{ t('catalog.saveDraft') }}
          </button>
          <button
            type="button"
            class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            :disabled="submitting"
            @click="submitForm('submit')"
          >
            {{ submitting ? t('catalog.submitting') : t('catalog.submitFinal') }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
