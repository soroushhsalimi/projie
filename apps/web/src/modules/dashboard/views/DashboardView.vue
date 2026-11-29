<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { formatDate, formatNumber } from '@/app/i18n'
import { useAuthStore } from '@/modules/auth/stores/auth'
import { complaintsApi } from '@/modules/complaints/api'
import { guestsApi } from '@/modules/guests/api'
import { requestsApi } from '@/modules/requests/api'
import {
  isActiveRequest,
  requestStatusClass,
  requestStatusKey,
  roomTypeKey,
} from '@/modules/requests/format'
import { ticketsApi } from '@/modules/tickets/api'
import AppIcon from '@/shared/components/AppIcon.vue'
import type { IconName } from '@/shared/components/AppIcon.vue'
import AppShell from '@/shared/components/AppShell.vue'

interface MetricCard {
  key: string
  label: string
  value: string
  hint: string
  icon: IconName
}

interface RecentItem {
  id: string
  title: string
  meta: string
  status: string
  statusClass: string
}

interface Shortcut {
  name: string
  label: string
  body: string
  icon: IconName
}

const { t } = useI18n()
const auth = useAuthStore()

const loading = ref(true)
const failed = ref(false)
const cards = ref<MetricCard[]>([])
const recent = ref<RecentItem[]>([])
const counts = ref<Record<string, number>>({})

const isStaff = computed(() => auth.user?.role !== 'user')
const firstName = computed(() => auth.user?.full_name?.trim().split(/\s+/)[0] ?? '')
const roleLabel = computed(() => (auth.user ? t(`dashboard.roles.${auth.user.role}`) : ''))
const greetingSubtitle = computed(() =>
  isStaff.value ? t('dashboard.staffSubtitle') : t('dashboard.subtitle'),
)
const recentTitle = computed(() =>
  isStaff.value ? t('dashboard.recentTitle') : t('dashboard.recentTitleResident'),
)
const recentLink = computed(() => (isStaff.value ? '/requests/review' : '/requests'))

const shortcuts = computed<Shortcut[]>(() => {
  if (!isStaff.value) {
    return [
      {
        name: 'requests',
        label: t('dashboard.shortcuts.requests'),
        body: t('dashboard.shortcuts.requestsBody'),
        icon: 'doc',
      },
    ]
  }
  return [
    {
      name: 'request-review',
      label: t('dashboard.shortcuts.review'),
      body: t('dashboard.shortcuts.reviewBody'),
      icon: 'inbox',
    },
    {
      name: 'tickets',
      label: t('dashboard.shortcuts.tickets'),
      body: t('dashboard.shortcuts.ticketsBody'),
      icon: 'wrench',
    },
    {
      name: 'complaints',
      label: t('dashboard.shortcuts.complaints'),
      body: t('dashboard.shortcuts.complaintsBody'),
      icon: 'flag',
    },
    {
      name: 'guests',
      label: t('dashboard.shortcuts.guests'),
      body: t('dashboard.shortcuts.guestsBody'),
      icon: 'users',
    },
  ]
})

function number(value: number): string {
  return formatNumber(value)
}

async function loadStaff(): Promise<void> {
  const [queue, tickets, complaints, guests] = await Promise.all([
    requestsApi.listQueue({ status: 'submitted', per_page: 5 }),
    ticketsApi.list({ status: 'open', per_page: 1 }),
    complaintsApi.list({ status: 'submitted', per_page: 1 }),
    guestsApi.list({ status: 'checked_in', per_page: 1 }),
  ])

  cards.value = [
    {
      key: 'queue',
      label: t('dashboard.stats.queue'),
      value: number(queue.meta.total),
      hint: t('dashboard.stats.queueHint'),
      icon: 'inbox',
    },
    {
      key: 'tickets',
      label: t('dashboard.stats.tickets'),
      value: number(tickets.meta.total),
      hint: t('dashboard.stats.ticketsHint'),
      icon: 'wrench',
    },
    {
      key: 'complaints',
      label: t('dashboard.stats.complaints'),
      value: number(complaints.meta.total),
      hint: t('dashboard.stats.complaintsHint'),
      icon: 'flag',
    },
    {
      key: 'guests',
      label: t('dashboard.stats.guests'),
      value: number(guests.meta.total),
      hint: t('dashboard.stats.guestsHint'),
      icon: 'users',
    },
  ]

  counts.value = {
    'request-review': queue.meta.total,
    tickets: tickets.meta.total,
    complaints: complaints.meta.total,
    guests: guests.meta.total,
  }

  recent.value = queue.items.map((item) => ({
    id: item.id,
    title: `${item.applicant_name} · ${item.dormitory_name}`,
    meta: `${t(roomTypeKey(item.room_type))} · ${formatDate(item.desired_move_in)}`,
    status: t(requestStatusKey(item.status)),
    statusClass: requestStatusClass(item.status),
  }))
}

async function loadResident(): Promise<void> {
  const page = await requestsApi.list()
  const active = page.items.filter((item) => isActiveRequest(item.status))

  cards.value = [
    {
      key: 'myRequests',
      label: t('dashboard.stats.myRequests'),
      value: number(page.meta.total),
      hint: t('dashboard.stats.myRequestsHint'),
      icon: 'doc',
    },
    {
      key: 'activeRequest',
      label: t('dashboard.stats.activeRequest'),
      value: active.length ? t(requestStatusKey(active[0]!.status)) : '—',
      hint: t('dashboard.stats.activeRequestHint'),
      icon: 'clock',
    },
    {
      key: 'accountStatus',
      label: t('dashboard.stats.accountStatus'),
      value: auth.user ? t(`dashboard.statuses.${auth.user.status}`) : '—',
      hint: t('dashboard.stats.accountStatusHint'),
      icon: 'shield',
    },
    {
      key: 'memberSince',
      label: t('dashboard.memberSince'),
      value: auth.user ? formatDate(auth.user.created_at) : '—',
      hint: t('dashboard.stats.memberSinceHint'),
      icon: 'spark',
    },
  ]

  counts.value = { requests: page.meta.total }
  recent.value = page.items.slice(0, 5).map((item) => ({
    id: item.id,
    title: item.dormitory_name,
    meta: `${t(roomTypeKey(item.room_type))} · ${formatDate(item.desired_move_in)}`,
    status: t(requestStatusKey(item.status)),
    statusClass: requestStatusClass(item.status),
  }))
}

async function load(): Promise<void> {
  loading.value = true
  failed.value = false
  try {
    if (isStaff.value) await loadStaff()
    else await loadResident()
  } catch {
    failed.value = true
    cards.value = []
    recent.value = []
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<template>
  <AppShell :title="t('nav.dashboard')" :counts="counts">
    <section
      class="relative overflow-hidden rounded-[1.6rem] border border-ink-100 bg-white p-5 shadow-sm sm:p-7"
    >
      <div
        class="pointer-events-none absolute -top-24 end-[-3rem] h-56 w-56 rounded-full bg-teal-400/10 blur-3xl"
        aria-hidden="true"
      />
      <div class="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <span
            class="inline-flex items-center gap-1.5 rounded-full border border-teal-200/70 bg-teal-50 px-3 py-1 text-[0.65rem] font-bold text-teal-800"
          >
            <span class="h-1.5 w-1.5 rounded-full bg-teal-500" aria-hidden="true"></span>
            {{ roleLabel }}
          </span>
          <h2 class="mt-3 text-2xl font-extrabold tracking-tight text-ink-950 sm:text-[1.75rem]">
            {{ t('dashboard.greeting', { name: firstName }) }}
          </h2>
          <p class="mt-2 max-w-2xl text-sm leading-7 text-ink-500">{{ greetingSubtitle }}</p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <RouterLink
            :to="isStaff ? '/requests/review' : '/requests'"
            class="inline-flex items-center gap-2 rounded-xl bg-ink-950 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-ink-900"
          >
            <AppIcon :name="isStaff ? 'inbox' : 'spark'" :size="16" />
            {{ isStaff ? t('dashboard.ctaQueue') : t('dashboard.ctaRequest') }}
          </RouterLink>
          <button
            type="button"
            class="inline-flex items-center gap-2 rounded-xl border border-ink-200 bg-white px-4 py-2.5 text-xs font-semibold text-ink-600 transition hover:border-ink-300 hover:text-ink-900"
            :disabled="loading"
            @click="load"
          >
            <AppIcon name="clock" :size="16" />
            {{ t('dashboard.updated') }}
          </button>
        </div>
      </div>
    </section>

    <p
      v-if="failed"
      role="alert"
      class="mt-4 rounded-2xl border border-red-200 bg-red-50/70 p-4 text-sm font-semibold text-red-700"
    >
      {{ t('dashboard.loadFailed') }}
    </p>

    <div class="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4" :aria-busy="loading">
      <template v-if="loading">
        <div v-for="index in 4" :key="index" class="skeleton h-[8.5rem] w-full rounded-[1.4rem]"></div>
      </template>
      <template v-else>
        <article
          v-for="(card, index) in cards"
          :key="card.key"
          class="relative flex flex-col overflow-hidden rounded-[1.4rem] border p-5 shadow-sm"
          :class="
            index === 0
              ? 'border-ink-950 bg-ink-950 text-white shadow-card'
              : 'border-ink-100 bg-white'
          "
        >
          <div
            v-if="index === 0"
            class="pointer-events-none absolute -bottom-12 -start-8 h-32 w-32 rounded-full bg-teal-500/25 blur-2xl"
            aria-hidden="true"
          ></div>
          <div class="relative flex items-start justify-between gap-3">
            <p
              class="text-[0.7rem] font-semibold"
              :class="index === 0 ? 'text-ink-300' : 'text-ink-500'"
            >
              {{ card.label }}
            </p>
            <span
              class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border"
              :class="
                index === 0
                  ? 'border-white/15 bg-white/10 text-gold-300'
                  : 'border-ink-100 bg-sand-50 text-teal-700'
              "
            >
              <AppIcon :name="card.icon" :size="17" />
            </span>
          </div>
          <p
            class="relative mt-3 text-3xl font-extrabold tracking-tight"
            :class="index === 0 ? 'text-white' : 'text-ink-950'"
          >
            {{ card.value }}
          </p>
          <span
            class="relative mt-2 w-fit rounded-full px-2.5 py-1 text-[0.62rem] font-bold"
            :class="
              index === 0
                ? 'bg-gold-400/15 text-gold-300'
                : 'bg-teal-50 text-teal-800'
            "
          >
            {{ card.hint }}
          </span>
        </article>
      </template>
    </div>

    <div class="mt-5 grid gap-5 lg:grid-cols-3">
      <section class="rounded-[1.5rem] border border-ink-100 bg-white p-5 shadow-sm lg:col-span-2">
        <div class="flex items-center justify-between gap-3">
          <h3 class="text-sm font-extrabold text-ink-950">{{ recentTitle }}</h3>
          <RouterLink
            :to="recentLink"
            class="inline-flex items-center gap-1 text-[0.7rem] font-bold text-teal-700 transition hover:text-teal-900"
          >
            {{ t('dashboard.viewAll') }}
            <AppIcon name="chevron" :size="14" />
          </RouterLink>
        </div>

        <div v-if="loading" class="mt-4 space-y-2">
          <div v-for="index in 3" :key="index" class="skeleton h-16 w-full rounded-2xl"></div>
        </div>

        <ul v-else-if="recent.length" class="mt-4 divide-y divide-ink-100">
          <li
            v-for="item in recent"
            :key="item.id"
            class="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-0"
          >
            <div class="min-w-0">
              <p class="truncate text-[0.82rem] font-bold text-ink-900">{{ item.title }}</p>
              <p class="mt-1 truncate text-[0.7rem] text-ink-400">{{ item.meta }}</p>
            </div>
            <span
              class="shrink-0 rounded-full border px-2.5 py-1 text-[0.62rem] font-bold"
              :class="item.statusClass"
            >
              {{ item.status }}
            </span>
          </li>
        </ul>

        <div
          v-else
          class="mt-4 flex flex-col items-center justify-center rounded-2xl border border-dashed border-ink-200 bg-sand-50/60 px-6 py-10 text-center"
        >
          <span class="flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-ink-300 shadow-sm">
            <AppIcon name="inbox" :size="20" />
          </span>
          <p class="mt-3 text-sm font-bold text-ink-700">{{ t('dashboard.recentEmpty') }}</p>
          <p class="mt-1 max-w-sm text-xs leading-6 text-ink-400">
            {{ t('dashboard.recentEmptyHint') }}
          </p>
        </div>
      </section>

      <section class="rounded-[1.5rem] border border-ink-100 bg-white p-5 shadow-sm">
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-sm font-extrabold text-ink-950">{{ t('dashboard.shortcutsTitle') }}</h3>
          <span class="text-[0.6rem] font-medium tracking-wide text-ink-400">
            {{ t('dashboard.shortcutsHint') }}
          </span>
        </div>

        <ul class="mt-4 space-y-2">
          <li v-for="shortcut in shortcuts" :key="shortcut.name">
            <RouterLink
              :to="{ name: shortcut.name }"
              class="group flex items-center gap-3 rounded-2xl border border-transparent px-3 py-3 transition hover:border-ink-100 hover:bg-sand-50"
            >
              <span
                class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-ink-50 text-ink-600 transition group-hover:bg-teal-50 group-hover:text-teal-700"
              >
                <AppIcon :name="shortcut.icon" :size="17" />
              </span>
              <span class="min-w-0 flex-1">
                <span class="block truncate text-[0.8rem] font-bold text-ink-900">
                  {{ shortcut.label }}
                </span>
                <span class="mt-0.5 block truncate text-[0.68rem] text-ink-400">
                  {{ shortcut.body }}
                </span>
              </span>
              <span class="text-ink-300 transition group-hover:text-teal-600">
                <AppIcon name="chevron" :size="15" />
              </span>
            </RouterLink>
          </li>
        </ul>
      </section>
    </div>
  </AppShell>
</template>
