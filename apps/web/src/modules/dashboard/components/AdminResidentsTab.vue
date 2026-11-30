<script setup lang="ts">
import { computed, ref } from 'vue'

import { ApiError } from '@/api/client'
import { formatDate } from '@/app/i18n'
import type { AdminUserRow, DormBlock, Role } from '@/api/types'
import { adminApi } from '@/modules/dashboard/api'
import { useAuthStore } from '@/modules/auth/stores/auth'

const emit = defineEmits<{
  (e: 'changed'): void
}>()

const auth = useAuthStore()
const loading = ref(true)
const error = ref('')
const users = ref<AdminUserRow[]>([])
const blocks = ref<DormBlock[]>([])
const roleFilter = ref<string>('all')
const searchQuery = ref('')
const busyUserId = ref<string | null>(null)

const scopeModalUser = ref<AdminUserRow | null>(null)
const selectedBlockIds = ref<string[]>([])
const savingScope = ref(false)

const isAdmin = computed(() => auth.user?.role === 'admin')

const ROLE_TABS = [
  { key: 'all', label: 'همه حساب‌ها' },
  { key: 'user', label: 'ساکنان' },
  { key: 'manager', label: 'مدیران خوابگاه' },
  { key: 'admin', label: 'مدیران سامانه' },
]

const ROLE_LABELS: Record<Role, string> = {
  admin: 'مدیر سامانه',
  manager: 'مدیر خوابگاه',
  user: 'ساکن',
}

const blockNameById = computed(() => {
  const map = new Map<string, string>()
  for (const b of blocks.value) {
    map.set(b.id, b.name)
  }
  return map
})

const filteredUsers = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  return users.value.filter((u) => {
    if (roleFilter.value !== 'all' && u.role !== roleFilter.value) return false
    if (!q) return true
    return (
      u.full_name.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      (u.phone && u.phone.includes(q)) ||
      (u.allocation_label && u.allocation_label.toLowerCase().includes(q))
    )
  })
})

async function loadUsers(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const [usersRes, roomsRes] = await Promise.all([adminApi.users(), adminApi.rooms()])
    users.value = usersRes.items
    blocks.value = roomsRes.blocks
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'دریافت فهرست کاربران با خطا مواجه شد.'
  } finally {
    loading.value = false
  }
}

async function changeRole(user: AdminUserRow, nextRole: Role): Promise<void> {
  if (user.role === nextRole) return
  busyUserId.value = user.id
  error.value = ''
  try {
    await adminApi.updateUser(user.id, { role: nextRole })
    await loadUsers()
    emit('changed')
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'تغییر نقش انجام نشد.'
  } finally {
    busyUserId.value = null
  }
}

async function toggleStatus(user: AdminUserRow): Promise<void> {
  const nextStatus = user.status === 'active' ? 'suspended' : 'active'
  busyUserId.value = user.id
  error.value = ''
  try {
    await adminApi.updateUser(user.id, { status: nextStatus })
    await loadUsers()
    emit('changed')
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'تغییر وضعیت حساب انجام نشد.'
  } finally {
    busyUserId.value = null
  }
}

function openScopeModal(user: AdminUserRow): void {
  scopeModalUser.value = user
  selectedBlockIds.value = [...(user.managed_block_ids ?? [])]
}

function toggleBlockSelection(blockId: string): void {
  if (selectedBlockIds.value.includes(blockId)) {
    selectedBlockIds.value = selectedBlockIds.value.filter((id) => id !== blockId)
  } else {
    selectedBlockIds.value = [...selectedBlockIds.value, blockId]
  }
}

async function saveScope(): Promise<void> {
  if (!scopeModalUser.value) return
  savingScope.value = true
  error.value = ''
  try {
    await adminApi.updateUser(scopeModalUser.value.id, {
      managed_block_ids: selectedBlockIds.value,
    })
    scopeModalUser.value = null
    await loadUsers()
    emit('changed')
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'ذخیره محدوده بلوک‌ها انجام نشد.'
  } finally {
    savingScope.value = false
  }
}

void loadUsers()
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div class="flex flex-wrap items-center gap-1 rounded-xl border border-ink-200/80 bg-ink-100/70 p-1">
        <button
          v-for="tab in ROLE_TABS"
          :key="tab.key"
          type="button"
          class="rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          :class="roleFilter === tab.key ? 'bg-white text-ink-950 shadow-sm' : 'text-ink-600 hover:text-ink-900'"
          @click="roleFilter = tab.key"
        >
          {{ tab.label }}
        </button>
      </div>

      <input
        v-model="searchQuery"
        type="search"
        placeholder="جستجوی نام، ایمیل، تلفن یا اتاق…"
        class="w-full sm:w-64 rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-900 placeholder:text-ink-400 focus:border-teal-500 focus:outline-none"
      />
    </div>

    <div
      v-if="error"
      role="alert"
      class="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
    >
      {{ error }}
    </div>

    <section class="rounded-xl border border-ink-200/80 bg-white overflow-hidden">
      <div v-if="loading && users.length === 0" class="p-5 space-y-3">
        <div v-for="n in 6" :key="n" class="skeleton h-11 w-full" />
      </div>

      <div v-else-if="filteredUsers.length === 0" class="px-6 py-12 text-center">
        <p class="text-sm font-semibold text-ink-800">کاربری مطابق جستجو یافت نشد</p>
      </div>

      <div v-else class="overflow-x-auto">
        <table class="w-full text-start text-sm">
          <thead>
            <tr class="border-b border-ink-200/80 bg-ink-50/70 text-xs font-medium text-ink-500">
              <th class="px-4 py-3 text-start font-medium">نام و ایمیل</th>
              <th class="px-4 py-3 text-start font-medium">تلفن</th>
              <th class="px-4 py-3 text-start font-medium">محل اسکان</th>
              <th class="px-4 py-3 text-start font-medium">نقش و محدوده</th>
              <th class="px-4 py-3 text-start font-medium">وضعیت حساب</th>
              <th class="px-4 py-3 text-start font-medium">عضویت</th>
              <th v-if="isAdmin" class="px-4 py-3 text-end font-medium">تنظیمات دسترسی</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-ink-100">
            <tr
              v-for="user in filteredUsers"
              :key="user.id"
              class="transition-colors hover:bg-ink-50/60"
            >
              <td class="px-4 py-3">
                <p class="font-semibold text-ink-900">{{ user.full_name }}</p>
                <p class="mt-0.5 font-mono text-xs text-ink-500" dir="ltr">{{ user.email }}</p>
              </td>
              <td class="px-4 py-3 text-xs text-ink-600 tabular-nums" dir="ltr">
                {{ user.phone || '—' }}
              </td>
              <td class="px-4 py-3 text-xs">
                <span v-if="user.allocation_label" class="font-semibold text-teal-800 tabular-nums">
                  {{ user.allocation_label }}
                </span>
                <span v-else class="text-ink-400">بدون تخت فعال</span>
              </td>
              <td class="px-4 py-3 text-xs font-medium text-ink-700">
                <p>{{ ROLE_LABELS[user.role] }}</p>
                <p
                  v-if="user.role === 'manager'"
                  class="mt-0.5 text-[0.7rem] text-ink-500"
                >
                  {{
                    user.managed_block_ids && user.managed_block_ids.length > 0
                      ? user.managed_block_ids.map((id) => blockNameById.get(id) ?? id).join('، ')
                      : 'هیچ بلوکی اختصاص نیافته'
                  }}
                </p>
                <p v-else-if="user.role === 'admin'" class="mt-0.5 text-[0.7rem] text-teal-700">
                  دسترسی سراسری
                </p>
              </td>
              <td class="px-4 py-3 whitespace-nowrap">
                <span
                  class="inline-block rounded-md border px-2 py-0.5 text-xs font-medium"
                  :class="
                    user.status === 'active'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-red-200 bg-red-50 text-red-700'
                  "
                >
                  {{ user.status === 'active' ? 'فعال' : 'معلق' }}
                </span>
              </td>
              <td class="px-4 py-3 text-xs text-ink-500 tabular-nums whitespace-nowrap">
                {{ formatDate(user.created_at) }}
              </td>
              <td v-if="isAdmin" class="px-4 py-3 text-end whitespace-nowrap">
                <div v-if="user.id !== auth.user?.id" class="inline-flex items-center gap-2">
                  <select
                    :value="user.role"
                    :disabled="busyUserId === user.id"
                    aria-label="تغییر نقش کاربر"
                    class="rounded-lg border border-ink-200 bg-white px-2.5 py-1 text-xs text-ink-800"
                    @change="changeRole(user, ($event.target as HTMLSelectElement).value as Role)"
                  >
                    <option value="user">ساکن</option>
                    <option value="manager">مدیر خوابگاه</option>
                    <option value="admin">مدیر سامانه</option>
                  </select>
                  <button
                    v-if="user.role === 'manager'"
                    type="button"
                    class="rounded-lg border border-teal-200 bg-teal-50/70 px-2.5 py-1 text-xs font-medium text-teal-800 hover:bg-teal-100"
                    :disabled="busyUserId === user.id"
                    @click="openScopeModal(user)"
                  >
                    محدوده بلوک‌ها
                  </button>
                  <button
                    type="button"
                    class="rounded-lg border border-ink-200 bg-white px-2.5 py-1 text-xs font-medium text-ink-700 hover:border-red-300 hover:text-red-700"
                    :disabled="busyUserId === user.id"
                    @click="toggleStatus(user)"
                  >
                    {{ user.status === 'active' ? 'تعلیق' : 'فعالسازی' }}
                  </button>
                </div>
                <span v-else class="text-xs text-ink-400">حساب جاری</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- Manager block scope modal -->
    <div
      v-if="scopeModalUser"
      class="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/40 p-4 backdrop-blur-sm"
      @click.self="scopeModalUser = null"
    >
      <div class="w-full max-w-md rounded-xl border border-ink-200 bg-white p-6 space-y-4">
        <div class="flex items-center justify-between border-b border-ink-100 pb-3">
          <div>
            <h2 class="text-base font-bold text-ink-950">تعیین محدوده بلوک‌های مدیر</h2>
            <p class="mt-0.5 text-xs text-ink-500">{{ scopeModalUser.full_name }}</p>
          </div>
          <button
            type="button"
            class="rounded-lg px-2 py-1 text-xs text-ink-500 hover:bg-ink-100"
            @click="scopeModalUser = null"
          >
            بستن
          </button>
        </div>

        <p class="text-xs leading-6 text-ink-600">
          مدیر خوابگاه فقط به درخواست‌ها و اتاق‌های بلوک‌های انتخاب‌شده دسترسی خواهد داشت.
        </p>

        <div class="space-y-2">
          <label
            v-for="block in blocks"
            :key="block.id"
            class="flex items-center justify-between rounded-lg border border-ink-200 px-3 py-2.5 text-sm cursor-pointer hover:bg-ink-50"
          >
            <div class="flex items-center gap-2.5">
              <input
                type="checkbox"
                class="h-4 w-4 accent-teal-700"
                :checked="selectedBlockIds.includes(block.id)"
                @change="toggleBlockSelection(block.id)"
              />
              <span class="font-medium text-ink-900">{{ block.name }}</span>
            </div>
            <span class="font-mono text-xs text-ink-500" dir="ltr">{{ block.code }}</span>
          </label>
        </div>

        <div class="flex items-center justify-end gap-2 pt-2 border-t border-ink-100">
          <button
            type="button"
            class="rounded-lg border border-ink-200 bg-white px-4 py-2 text-xs font-semibold text-ink-700 hover:bg-ink-50"
            @click="scopeModalUser = null"
          >
            انصراف
          </button>
          <button
            type="button"
            class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            :disabled="savingScope"
            @click="saveScope"
          >
            {{ savingScope ? 'در حال ذخیره…' : 'ذخیره محدوده' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
