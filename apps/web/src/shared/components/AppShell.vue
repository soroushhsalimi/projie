<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue'
import { routeLocationKey, routerKey } from 'vue-router'
import { useI18n } from 'vue-i18n'

import { formatDate, formatNumber } from '@/app/i18n'
import { useAuthStore } from '@/modules/auth/stores/auth'
import AppIcon from '@/shared/components/AppIcon.vue'
import type { IconName } from '@/shared/components/AppIcon.vue'
import BrandMark from '@/shared/components/BrandMark.vue'
import type { Role } from '@/api/types'

const props = withDefaults(
  defineProps<{
    title: string
    counts?: Record<string, number>
  }>(),
  { counts: undefined },
)

const { t } = useI18n()
const auth = useAuthStore()
// Injected rather than fetched with useRoute/useRouter so the shell also renders
// when a view is mounted in isolation (unit tests stub the router).
const route = inject(routeLocationKey, null)
const router = inject(routerKey, null)

const drawerOpen = ref(false)
const signingOut = ref(false)

interface NavItem {
  name: string
  label: string
  icon: IconName
  roles: Role[]
}

const NAV: NavItem[] = [
  { name: 'dashboard', label: 'nav.dashboard', icon: 'grid', roles: ['admin', 'manager', 'user'] },
  { name: 'requests', label: 'nav.myRequests', icon: 'doc', roles: ['user'] },
  { name: 'request-review', label: 'nav.requestReview', icon: 'inbox', roles: ['manager', 'admin'] },
  { name: 'tickets', label: 'nav.tickets', icon: 'wrench', roles: ['manager', 'admin'] },
  { name: 'complaints', label: 'nav.complaints', icon: 'flag', roles: ['manager', 'admin'] },
  { name: 'guests', label: 'nav.guests', icon: 'users', roles: ['manager', 'admin'] },
]

const navItems = computed(() =>
  auth.user ? NAV.filter((item) => item.roles.includes(auth.user!.role)) : [],
)

const initials = computed(() => {
  const name = auth.user?.full_name?.trim() ?? ''
  if (!name) return '—'
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join('')
})

const roleLabel = computed(() => (auth.user ? t(`dashboard.roles.${auth.user.role}`) : ''))
const today = computed(() => formatDate(new Date()))
const activeName = computed(() => route?.name ?? null)
const isRtl = computed(() => document.documentElement.dir !== 'ltr')

const drawerClass = computed(() => {
  if (drawerOpen.value) return 'translate-x-0'
  return isRtl.value ? 'translate-x-full' : '-translate-x-full'
})

function badgeFor(name: string): number {
  return props.counts?.[name] ?? 0
}

async function signOut(): Promise<void> {
  signingOut.value = true
  await auth.logout()
  await router?.push('/login')
  signingOut.value = false
}

watch(
  () => route?.fullPath,
  () => {
    drawerOpen.value = false
  },
)
</script>

<template>
  <div class="min-h-screen bg-sand-50">
    <div
      v-if="drawerOpen"
      class="fixed inset-0 z-40 bg-ink-950/50 backdrop-blur-sm lg:hidden"
      aria-hidden="true"
      @click="drawerOpen = false"
    ></div>

    <aside
      class="fixed inset-y-0 start-0 z-50 flex w-[17.5rem] flex-col overflow-hidden bg-ink-950 text-ink-200 shadow-card transition-transform duration-300 lg:translate-x-0"
      :class="drawerClass"
      :aria-label="t('nav.label')"
    >
      <div
        class="pointer-events-none absolute -top-24 -end-16 h-64 w-64 rounded-full bg-teal-500/20 blur-3xl"
        aria-hidden="true"
      />

      <div class="relative flex items-center gap-3 px-5 pb-5 pt-6">
        <BrandMark :size="42" decorative />
        <div class="leading-tight">
          <p class="text-sm font-extrabold tracking-tight text-white">{{ t('app.name') }}</p>
          <p class="mt-1 text-[0.6rem] tracking-[0.3em] text-ink-400">{{ t('app.latin') }}</p>
        </div>
        <button
          type="button"
          class="ms-auto rounded-lg p-1.5 text-ink-400 transition hover:bg-white/5 hover:text-white lg:hidden"
          :aria-label="t('common.close')"
          @click="drawerOpen = false"
        >
          <AppIcon name="close" :size="18" />
        </button>
      </div>

      <div class="mx-5 h-px bg-white/10"></div>

      <div class="no-scrollbar relative flex-1 overflow-y-auto px-3 py-5">
        <p class="px-3 pb-2 text-[0.6rem] font-bold tracking-[0.22em] text-ink-500">
          {{ t('nav.workspace') }}
        </p>
        <nav class="flex flex-col gap-1">
          <RouterLink
            v-for="item in navItems"
            :key="item.name"
            :to="{ name: item.name }"
            class="relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[0.82rem] font-medium text-ink-300 transition duration-200 hover:bg-white/5 hover:text-white"
            :class="
              activeName === item.name
                ? 'bg-white/10 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                : ''
            "
            :aria-current="activeName === item.name ? 'page' : undefined"
          >
            <span
              class="absolute inset-y-2.5 start-0 w-0.5 rounded-full bg-gold-400 transition"
              :class="activeName === item.name ? 'opacity-100' : 'opacity-0'"
              aria-hidden="true"
            ></span>
            <span
              class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-ink-200"
              :class="activeName === item.name ? 'border-gold-400/30 text-gold-300' : ''"
            >
              <AppIcon :name="item.icon" :size="17" />
            </span>
            <span class="flex-1 truncate">{{ t(item.label) }}</span>
            <span
              v-if="badgeFor(item.name)"
              class="rounded-full bg-gold-400/15 px-2 py-0.5 text-[0.6rem] font-bold text-gold-300"
            >
              {{ formatNumber(badgeFor(item.name)) }}
            </span>
          </RouterLink>
        </nav>

        <div class="mx-3 my-5 h-px bg-white/10"></div>

        <p class="px-3 pb-2 text-[0.6rem] font-bold tracking-[0.22em] text-ink-500">
          {{ t('nav.account') }}
        </p>
        <div class="flex items-start gap-3 rounded-xl px-3 py-2.5 text-[0.78rem] leading-6 text-ink-400">
          <span class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5">
            <AppIcon name="shield" :size="16" />
          </span>
          <span>{{ t('dashboard.securityBody') }}</span>
        </div>
      </div>

      <div class="relative border-t border-white/10 p-3">
        <div class="flex items-center gap-3 rounded-2xl bg-white/5 p-3">
          <span
            class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold-400/30 bg-gold-400/10 text-[0.8rem] font-extrabold text-gold-300"
          >
            {{ initials }}
          </span>
          <div class="min-w-0 flex-1 leading-tight">
            <p class="truncate text-[0.8rem] font-bold text-white">{{ auth.displayName }}</p>
            <p class="mt-0.5 truncate text-[0.65rem] text-ink-400">{{ roleLabel }}</p>
          </div>
          <button
            type="button"
            class="rounded-lg p-2 text-ink-300 transition hover:bg-white/10 hover:text-white disabled:opacity-50"
            :aria-label="t('dashboard.signOut')"
            :title="t('dashboard.signOut')"
            :disabled="signingOut"
            @click="signOut"
          >
            <AppIcon name="logout" :size="17" />
          </button>
        </div>
      </div>
    </aside>

    <div class="lg:ps-[17.5rem]">
      <header class="sticky top-0 z-30 border-b border-ink-100/70 bg-white/80 backdrop-blur">
        <div class="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
          <button
            type="button"
            class="rounded-xl border border-ink-200 bg-white p-2 text-ink-600 transition hover:border-ink-300 hover:text-ink-900 lg:hidden"
            :aria-label="t('nav.open')"
            @click="drawerOpen = true"
          >
            <AppIcon name="menu" :size="18" />
          </button>

          <div class="min-w-0">
            <p class="flex items-center gap-1.5 truncate text-[0.65rem] text-ink-400">
              <RouterLink to="/dashboard" class="transition hover:text-ink-600">
                {{ t('app.name') }}
              </RouterLink>
              <span class="text-ink-300" aria-hidden="true">/</span>
              <span class="font-semibold text-ink-600">{{ props.title }}</span>
            </p>
            <p class="truncate text-[0.95rem] font-extrabold tracking-tight text-ink-950">
              {{ props.title }}
            </p>
          </div>

          <div class="ms-auto flex items-center gap-2">
            <span
              class="hidden items-center gap-2 rounded-xl border border-ink-200 bg-white px-3 py-2 text-[0.7rem] font-medium text-ink-600 sm:flex"
            >
              <span class="text-teal-600"><AppIcon name="calendar" :size="15" /></span>
              {{ today }}
            </span>
            <span
              class="rounded-xl border border-teal-200/70 bg-teal-50 px-3 py-2 text-[0.7rem] font-bold text-teal-800"
            >
              {{ roleLabel }}
            </span>
          </div>
        </div>
      </header>

      <main id="main-content" class="mx-auto w-full max-w-[84rem] px-4 py-6 sm:px-6 sm:py-8">
        <slot />
      </main>
    </div>
  </div>
</template>
