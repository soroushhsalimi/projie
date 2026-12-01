<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'

import { ApiError } from '@/api/client'
import type { AccommodationRequest, AdminOverviewResponse } from '@/api/types'
import { formatNumber, setLocale } from '@/app/i18n'
import { useAuthStore } from '@/modules/auth/stores/auth'
import { adminApi } from '@/modules/dashboard/api'
import { notificationsApi } from '@/modules/dashboard/notificationsApi'
import AdminAuditTab from '@/modules/dashboard/components/AdminAuditTab.vue'
import AdminOverviewTab from '@/modules/dashboard/components/AdminOverviewTab.vue'
import AdminPaymentsTab from '@/modules/dashboard/components/AdminPaymentsTab.vue'
import AdminReportsTab from '@/modules/dashboard/components/AdminReportsTab.vue'
import AdminRequestsTab from '@/modules/dashboard/components/AdminRequestsTab.vue'
import AdminResidentsTab from '@/modules/dashboard/components/AdminResidentsTab.vue'
import AdminRoomsTab from '@/modules/dashboard/components/AdminRoomsTab.vue'
import MaintenanceTicketsTab from '@/modules/dashboard/components/MaintenanceTicketsTab.vue'
import NotificationsTab from '@/modules/dashboard/components/NotificationsTab.vue'
import ProfileSettingsTab from '@/modules/dashboard/components/ProfileSettingsTab.vue'
import ResidentCatalogTab from '@/modules/dashboard/components/ResidentCatalogTab.vue'
import ResidentRequestsTab from '@/modules/dashboard/components/ResidentRequestsTab.vue'
import BrandMark from '@/shared/components/BrandMark.vue'

type StaffTab =
  | 'overview'
  | 'requests'
  | 'rooms'
  | 'residents'
  | 'payments'
  | 'maintenance'
  | 'reports'
  | 'audit'
  | 'notifications'
  | 'profile'
type ResidentTab = 'catalog' | 'my-requests' | 'maintenance' | 'notifications' | 'profile'
type ActiveTab = StaffTab | ResidentTab

const { t, locale } = useI18n()
const auth = useAuthStore()
const router = useRouter()

const isStaff = computed(() => auth.user?.role === 'admin' || auth.user?.role === 'manager')
const isAdmin = computed(() => auth.user?.role === 'admin')

const activeTab = ref<ActiveTab>('overview')
const mobileSidebarOpen = ref(false)
const signingOut = ref(false)

const overviewData = ref<AdminOverviewResponse | null>(null)
const overviewLoading = ref(false)
const overviewError = ref('')
const unreadNotifications = ref(0)

const requestsInitialFilter = ref<string>('all')
const roomsInitialBlock = ref<string>('all')
const preselectedRequest = ref<AccommodationRequest | null>(null)

const roleLabel = computed(() => (auth.user ? t(`dashboard.roles.${auth.user.role}`) : ''))

const NAV_ITEMS = computed<Array<{ key: ActiveTab; label: string }>>(() => {
  if (!isStaff.value) {
    return [
      { key: 'catalog', label: t('dashboard.nav.catalog') },
      { key: 'my-requests', label: t('dashboard.nav.myRequests') },
      { key: 'maintenance', label: t('dashboard.nav.residentMaintenance') },
      { key: 'notifications', label: t('dashboard.nav.notifications') },
      { key: 'profile', label: t('dashboard.nav.profile') },
    ]
  }
  const base: Array<{ key: ActiveTab; label: string }> = [
    { key: 'overview', label: t('dashboard.nav.overview') },
    { key: 'requests', label: t('dashboard.nav.requests') },
    { key: 'rooms', label: t('dashboard.nav.rooms') },
    { key: 'residents', label: t('dashboard.nav.residents') },
    { key: 'payments', label: t('dashboard.nav.payments') },
    { key: 'maintenance', label: t('dashboard.nav.staffMaintenance') },
    { key: 'reports', label: t('dashboard.nav.reports') },
  ]
  if (isAdmin.value) {
    base.push({ key: 'audit', label: t('dashboard.nav.audit') })
  }
  base.push({ key: 'notifications', label: t('dashboard.nav.notifications') })
  base.push({ key: 'profile', label: t('dashboard.nav.profile') })
  return base
})

function toggleLanguage(): void {
  const next = locale.value === 'fa-IR' ? 'en-US' : 'fa-IR'
  setLocale(next)
}

const currentSectionLabel = computed(
  () => NAV_ITEMS.value.find((item) => item.key === activeTab.value)?.label ?? '',
)

async function loadOverview(): Promise<void> {
  if (!isStaff.value) return
  overviewLoading.value = true
  overviewError.value = ''
  try {
    overviewData.value = await adminApi.overview()
  } catch (err) {
    overviewError.value =
      err instanceof ApiError ? err.message : t('dashboard.overviewFetchError')
  } finally {
    overviewLoading.value = false
  }
}

function selectTab(tab: ActiveTab, filter?: string): void {
  if (tab === 'requests') {
    requestsInitialFilter.value = filter || 'all'
  }
  if (tab === 'rooms') {
    roomsInitialBlock.value = filter || 'all'
  }
  activeTab.value = tab
  mobileSidebarOpen.value = false
}

function handleInspectRequest(req: AccommodationRequest): void {
  preselectedRequest.value = req
  activeTab.value = 'requests'
}

async function signOut(): Promise<void> {
  signingOut.value = true
  await auth.logout()
  await router.push('/login')
  signingOut.value = false
}

async function loadUnreadCount(): Promise<void> {
  if (!auth.user) return
  try {
    const res = await notificationsApi.list()
    unreadNotifications.value = res.unread_count
  } catch {
    // Non-blocking badge refresh
  }
}

watch(
  () => auth.user?.id,
  (userId) => {
    if (!userId) return
    void loadUnreadCount()
    if (isStaff.value) {
      if (activeTab.value === 'catalog' || activeTab.value === 'my-requests') {
        activeTab.value = 'overview'
      }
      void loadOverview()
    } else {
      activeTab.value = 'catalog'
    }
  },
  { immediate: true },
)
</script>

<template>
  <div class="min-h-screen bg-[#F8FAFC] text-ink-900 flex">
    <!-- Mobile backdrop -->
    <div
      v-if="mobileSidebarOpen"
      class="fixed inset-0 z-40 bg-ink-950/35 lg:hidden"
      @click="mobileSidebarOpen = false"
    />

    <!-- Sidebar Navigation (260px on desktop, slide-over on mobile) -->
    <aside
      class="no-print fixed inset-y-0 start-0 z-50 flex w-[260px] flex-col border-e border-ink-200/80 bg-white transition-transform duration-200 lg:static"
      :class="
        mobileSidebarOpen
          ? 'translate-x-0'
          : 'max-lg:rtl:translate-x-full max-lg:ltr:-translate-x-full'
      "
      :aria-label="t('dashboard.sidebarLabel')"
    >
      <div class="flex h-16 items-center justify-between border-b border-ink-200/80 px-5">
        <button
          type="button"
          class="flex items-center gap-2.5 text-start whitespace-nowrap shrink-0"
          @click="selectTab(isStaff ? 'overview' : 'catalog')"
        >
          <BrandMark :size="30" decorative />
          <span class="text-base font-extrabold tracking-tight text-ink-950">{{ t('app.name') }}</span>
        </button>

        <button
          type="button"
          class="rounded-lg p-1.5 text-xs text-ink-500 hover:bg-ink-100 lg:hidden"
          @click="mobileSidebarOpen = false"
        >
          {{ t('common.close') }}
        </button>
      </div>

      <nav class="flex-1 space-y-1 p-3 overflow-y-auto">
        <button
          v-for="item in NAV_ITEMS"
          :key="item.key"
          type="button"
          class="flex w-full items-center justify-between rounded-lg px-3.5 py-2.5 text-sm transition-colors whitespace-nowrap"
          :class="
            activeTab === item.key
              ? 'bg-teal-50 text-teal-800 font-semibold'
              : 'text-ink-600 hover:bg-ink-50 hover:text-ink-950 font-medium'
          "
          @click="selectTab(item.key)"
        >
          <span>{{ item.label }}</span>
          <span
            v-if="item.key === 'requests' && overviewData && overviewData.metrics.pending_requests > 0"
            class="font-mono text-xs tabular-nums"
            :class="activeTab === 'requests' ? 'text-teal-700' : 'text-ink-400'"
          >
            {{ formatNumber(overviewData.metrics.pending_requests) }}
          </span>
          <span
            v-else-if="item.key === 'notifications' && unreadNotifications > 0"
            class="rounded-full bg-teal-600 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-white tabular-nums"
          >
            {{ formatNumber(unreadNotifications) }}
          </span>
        </button>
      </nav>

      <div class="border-t border-ink-200/80 p-4 space-y-3">
        <div class="min-w-0">
          <p class="truncate text-sm font-semibold text-ink-900">{{ auth.displayName }}</p>
          <p class="mt-0.5 text-xs text-ink-500">{{ roleLabel }}</p>
        </div>

        <button
          type="button"
          class="flex w-full items-center justify-center gap-2 rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs font-semibold text-ink-700 transition hover:border-red-300 hover:text-red-700"
          :disabled="signingOut"
          @click="signOut"
        >
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
            <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          <span>{{ signingOut ? t('dashboard.signingOut') : t('dashboard.signOut') }}</span>
        </button>
      </div>
    </aside>

    <!-- Main Viewport -->
    <div class="flex min-w-0 flex-1 flex-col">
      <!-- Top Bar (Clean 3-zone contract) -->
      <header class="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-8 border-b border-ink-200/80 bg-white px-4 sm:px-6">
        <div class="flex items-center gap-3 min-w-0">
          <button
            type="button"
            class="rounded-lg border border-ink-200 bg-white p-2 text-ink-700 hover:bg-ink-50 lg:hidden"
            :aria-label="t('dashboard.openMenu')"
            @click="mobileSidebarOpen = true"
          >
            <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M4 6h16M4 12h16M4 18h16" stroke-linecap="round" />
            </svg>
          </button>

          <nav :aria-label="t('dashboard.breadcrumbLabel')" class="flex items-center gap-2 text-sm whitespace-nowrap truncate">
            <span class="text-ink-500">
              {{ isStaff ? t('dashboard.staffWorkspace') : t('dashboard.residentWorkspace') }}
            </span>
            <span class="text-ink-300" aria-hidden="true">/</span>
            <span class="font-semibold text-ink-950">{{ currentSectionLabel }}</span>
          </nav>
        </div>

        <div class="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            data-testid="dashboard-lang-toggle"
            class="rounded-lg border border-ink-200 bg-white px-2.5 py-2 font-mono text-xs font-semibold text-ink-700 transition hover:bg-ink-50 whitespace-nowrap"
            :aria-label="locale === 'fa-IR' ? 'Switch to English' : 'تغییر زبان به فارسی'"
            @click="toggleLanguage"
          >
            {{ locale === 'fa-IR' ? 'EN' : 'FA' }}
          </button>

          <button
            type="button"
            class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-teal-800 whitespace-nowrap shrink-0"
            @click="selectTab(isStaff ? 'requests' : 'my-requests')"
          >
            {{ isStaff ? t('dashboard.reviewRequestsCta') : t('dashboard.myRequestsCta') }}
          </button>
        </div>
      </header>

      <main id="main-content" class="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
        <template v-if="isStaff">
          <AdminOverviewTab
            v-if="activeTab === 'overview'"
            :data="overviewData"
            :loading="overviewLoading"
            :error="overviewError"
            @refresh="loadOverview"
            @navigate="selectTab"
            @inspect-request="handleInspectRequest"
          />

          <AdminRequestsTab
            v-else-if="activeTab === 'requests'"
            :initial-filter="requestsInitialFilter"
            :preselected-request="preselectedRequest"
            @changed="loadOverview"
            @clear-preselected="preselectedRequest = null"
          />

          <AdminRoomsTab
            v-else-if="activeTab === 'rooms'"
            :initial-block-id="roomsInitialBlock"
            @changed="loadOverview"
          />

          <AdminResidentsTab
            v-else-if="activeTab === 'residents'"
            @changed="loadOverview"
          />

          <AdminPaymentsTab
            v-else-if="activeTab === 'payments'"
            @changed="loadOverview"
          />

          <MaintenanceTicketsTab
            v-else-if="activeTab === 'maintenance'"
            mode="staff"
            @changed="loadOverview"
          />

          <AdminAuditTab
            v-else-if="activeTab === 'audit' && isAdmin"
          />

          <AdminReportsTab
            v-else-if="activeTab === 'reports'"
          />

          <NotificationsTab
            v-else-if="activeTab === 'notifications'"
            @updated="unreadNotifications = $event"
          />

          <ProfileSettingsTab
            v-else-if="activeTab === 'profile'"
          />
        </template>

        <template v-else>
          <ResidentCatalogTab
            v-if="activeTab === 'catalog'"
            @submitted="selectTab('my-requests')"
          />

          <ResidentRequestsTab
            v-else-if="activeTab === 'my-requests'"
            @browse="selectTab('catalog')"
          />

          <MaintenanceTicketsTab
            v-else-if="activeTab === 'maintenance'"
            mode="resident"
          />

          <NotificationsTab
            v-else-if="activeTab === 'notifications'"
            @updated="unreadNotifications = $event"
          />

          <ProfileSettingsTab
            v-else
          />
        </template>
      </main>
    </div>
  </div>
</template>
