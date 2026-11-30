<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { ApiError } from '@/api/client'
import type { NotificationItem } from '@/api/types'
import { formatDateTime, formatNumber } from '@/app/i18n'
import { notificationsApi } from '@/modules/dashboard/notificationsApi'

const { t } = useI18n()

const emit = defineEmits<{
  (e: 'updated', unreadCount: number): void
}>()

const items = ref<NotificationItem[]>([])
const unreadCount = ref(0)
const loading = ref(false)
const busyId = ref<string | null>(null)
const markingAll = ref(false)
const filter = ref<'all' | 'unread'>('all')
const error = ref('')

const filteredItems = computed(() =>
  filter.value === 'unread' ? items.value.filter((item) => !item.is_read) : items.value,
)

const TYPE_STYLE: Record<NotificationItem['type'], { border: string; badge: string }> = {
  success: {
    border: 'border-s-4 border-s-emerald-600',
    badge: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  warning: {
    border: 'border-s-4 border-s-amber-500',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  error: {
    border: 'border-s-4 border-s-red-600',
    badge: 'bg-red-50 text-red-700 border-red-200',
  },
  info: {
    border: 'border-s-4 border-s-teal-600',
    badge: 'bg-teal-50 text-teal-800 border-teal-200',
  },
}

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const res = await notificationsApi.list()
    items.value = res.items
    unreadCount.value = res.unread_count
    emit('updated', res.unread_count)
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : t('notifications.fetchError')
  } finally {
    loading.value = false
  }
}

async function markRead(item: NotificationItem): Promise<void> {
  if (item.is_read) return
  busyId.value = item.id
  error.value = ''
  try {
    const updated = await notificationsApi.markRead(item.id)
    items.value = items.value.map((n) => (n.id === updated.id ? updated : n))
    unreadCount.value = items.value.filter((n) => !n.is_read).length
    emit('updated', unreadCount.value)
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : t('notifications.updateError')
  } finally {
    busyId.value = null
  }
}

async function markAllRead(): Promise<void> {
  if (unreadCount.value === 0) return
  markingAll.value = true
  error.value = ''
  try {
    await notificationsApi.markAllRead()
    items.value = items.value.map((n) => ({ ...n, is_read: true }))
    unreadCount.value = 0
    emit('updated', 0)
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : t('notifications.updateAllError')
  } finally {
    markingAll.value = false
  }
}

onMounted(() => {
  void load()
})
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-ink-200/80 bg-white px-5 py-4">
      <div>
        <h2 class="text-sm font-bold text-ink-950">{{ t('notifications.title') }}</h2>
        <p class="mt-0.5 text-xs text-ink-500 tabular-nums">
          {{
            unreadCount > 0
              ? t('notifications.unreadCount', { count: formatNumber(unreadCount) })
              : t('notifications.allReadSubtitle')
          }}
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <div class="flex items-center rounded-lg border border-ink-200 bg-ink-50 p-0.5 text-xs">
          <button
            type="button"
            class="rounded-md px-3 py-1.5 font-medium transition"
            :class="filter === 'all' ? 'bg-white text-ink-950 shadow-sm' : 'text-ink-600 hover:text-ink-900'"
            @click="filter = 'all'"
          >
            {{ t('notifications.filterAll') }}
          </button>
          <button
            type="button"
            class="rounded-md px-3 py-1.5 font-medium transition"
            :class="filter === 'unread' ? 'bg-white text-ink-950 shadow-sm' : 'text-ink-600 hover:text-ink-900'"
            @click="filter = 'unread'"
          >
            {{ t('notifications.filterUnread') }}
          </button>
        </div>

        <button
          type="button"
          class="rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-ink-50 whitespace-nowrap"
          :disabled="loading"
          @click="load"
        >
          {{ t('common.refresh') }}
        </button>

        <button
          type="button"
          class="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
          :disabled="markingAll || unreadCount === 0"
          @click="markAllRead"
        >
          {{ markingAll ? t('notifications.markingAll') : t('notifications.markAllRead') }}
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

    <div v-if="loading && items.length === 0" class="space-y-3">
      <div v-for="n in 4" :key="n" class="rounded-xl border border-ink-200/80 bg-white p-5 space-y-2">
        <div class="skeleton h-4 w-48" />
        <div class="skeleton h-3 w-80" />
      </div>
    </div>

    <div
      v-else-if="filteredItems.length === 0"
      class="rounded-xl border border-ink-200/80 bg-white px-6 py-12 text-center"
    >
      <p class="text-sm font-semibold text-ink-800">{{ t('notifications.emptyTitle') }}</p>
      <p class="mt-1 text-xs text-ink-500">
        {{ filter === 'unread' ? t('notifications.emptyUnread') : t('notifications.emptyAll') }}
      </p>
    </div>

    <div v-else class="space-y-3">
      <article
        v-for="item in filteredItems"
        :key="item.id"
        class="rounded-xl border border-ink-200/80 bg-white p-4 transition-colors"
        :class="[
          TYPE_STYLE[item.type].border,
          item.is_read ? 'opacity-80' : 'ring-1 ring-teal-500/15',
        ]"
      >
        <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div class="space-y-1.5">
            <div class="flex flex-wrap items-center gap-2">
              <span
                class="inline-block rounded-md border px-2 py-0.5 text-[11px] font-medium"
                :class="TYPE_STYLE[item.type].badge"
              >
                {{ t(`notifications.types.${item.type}`) }}
              </span>
              <h3 class="text-sm font-bold text-ink-950">{{ item.title }}</h3>
              <span
                v-if="!item.is_read"
                class="inline-block h-2 w-2 rounded-full bg-teal-600"
                :title="t('notifications.unreadDotTitle')"
              />
            </div>
            <p class="text-sm leading-6 text-ink-700">{{ item.body }}</p>
            <p class="text-xs text-ink-400 tabular-nums">{{ formatDateTime(item.created_at) }}</p>
          </div>

          <button
            v-if="!item.is_read"
            type="button"
            class="rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 hover:border-teal-500 hover:text-teal-700 whitespace-nowrap shrink-0"
            :disabled="busyId === item.id"
            @click="markRead(item)"
          >
            {{ busyId === item.id ? t('notifications.marking') : t('notifications.markRead') }}
          </button>
        </div>
      </article>
    </div>
  </div>
</template>
