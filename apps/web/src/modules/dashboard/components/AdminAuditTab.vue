<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { ApiError } from '@/api/client'
import { formatDate, formatNumber } from '@/app/i18n'
import type { AuditEntry } from '@/api/types'
import { adminApi } from '@/modules/dashboard/api'

const { t, locale } = useI18n()

const loading = ref(true)
const error = ref('')
const entries = ref<AuditEntry[]>([])
const typeFilter = ref<string>('all')
const searchQuery = ref('')
const fromDate = ref('')
const toDate = ref('')
const page = ref(1)
const pageSize = 20
const total = ref(0)
const totalPages = ref(1)

const TYPE_TABS = computed(() => [
  { key: 'all', label: t('audit.types.all') },
  { key: 'request', label: t('audit.types.request') },
  { key: 'room', label: t('audit.types.room') },
  { key: 'bed', label: t('audit.types.bed') },
  { key: 'block', label: t('audit.types.block') },
  { key: 'payment', label: t('audit.types.payment') },
  { key: 'maintenance', label: t('audit.types.maintenance') },
  { key: 'user', label: t('audit.types.user') },
])

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat(locale.value, {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso))
}

async function loadAudit(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const res = await adminApi.audit({
      type: typeFilter.value,
      q: searchQuery.value,
      from: fromDate.value,
      to: toDate.value,
      page: page.value,
      page_size: pageSize,
    })
    entries.value = res.items
    total.value = res.total
    page.value = res.page
    totalPages.value = res.total_pages
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : t('audit.fetchError')
  } finally {
    loading.value = false
  }
}

function applyFilters(): void {
  page.value = 1
  void loadAudit()
}

function goToPage(nextPage: number): void {
  if (nextPage < 1 || nextPage > totalPages.value || nextPage === page.value) return
  page.value = nextPage
  void loadAudit()
}

void loadAudit()
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-col gap-3">
      <div class="flex flex-wrap items-center gap-1 rounded-xl border border-ink-200/80 bg-ink-100/70 p-1">
        <button
          v-for="tab in TYPE_TABS"
          :key="tab.key"
          type="button"
          class="rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          :class="typeFilter === tab.key ? 'bg-white text-ink-950 shadow-sm' : 'text-ink-600 hover:text-ink-900'"
          @click="typeFilter = tab.key; applyFilters()"
        >
          {{ tab.label }}
        </button>
      </div>

      <div class="flex flex-wrap items-center gap-2.5">
        <input
          v-model="searchQuery"
          type="search"
          :placeholder="t('audit.searchPlaceholder')"
          class="w-full sm:w-64 rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-900 placeholder:text-ink-400 focus:border-teal-500 focus:outline-none"
          @keyup.enter="applyFilters"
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
          @click="applyFilters"
        >
          {{ t('common.applyFilter') }}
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

    <section class="rounded-xl border border-ink-200/80 bg-white overflow-hidden">
      <div v-if="loading && entries.length === 0" class="p-5 space-y-3">
        <div v-for="n in 6" :key="n" class="skeleton h-10 w-full" />
      </div>

      <div v-else-if="entries.length === 0" class="px-6 py-12 text-center">
        <p class="text-sm font-semibold text-ink-800">{{ t('audit.empty') }}</p>
      </div>

      <div v-else class="overflow-x-auto">
        <table class="w-full text-start text-sm">
          <thead>
            <tr class="border-b border-ink-200/80 bg-ink-50/70 text-xs font-medium text-ink-500">
              <th class="px-4 py-3 text-start font-medium">{{ t('audit.colTime') }}</th>
              <th class="px-4 py-3 text-start font-medium">{{ t('audit.colActor') }}</th>
              <th class="px-4 py-3 text-start font-medium">{{ t('audit.colEvent') }}</th>
              <th class="px-4 py-3 text-start font-medium">{{ t('audit.colSummary') }}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-ink-100">
            <tr v-for="entry in entries" :key="entry.id" class="hover:bg-ink-50/60">
              <td class="px-4 py-3 text-xs text-ink-500 tabular-nums whitespace-nowrap">
                {{ formatDate(entry.timestamp) }} · {{ formatTime(entry.timestamp) }}
              </td>
              <td class="px-4 py-3 text-xs font-semibold text-ink-800 whitespace-nowrap">
                {{ entry.actorName }}
              </td>
              <td class="px-4 py-3 font-mono text-[0.72rem] text-ink-500 whitespace-nowrap" dir="ltr">
                {{ entry.action }}
              </td>
              <td class="px-4 py-3 text-sm text-ink-800">
                {{ entry.summary }}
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
            t('audit.pagination', {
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
</template>
