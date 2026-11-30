<script setup lang="ts">
import { reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { ApiError } from '@/api/client'
import type { AuthSessionInfo } from '@/api/types'
import { formatDateTime } from '@/app/i18n'
import { authApi } from '@/modules/auth/api'
import { useAuthStore } from '@/modules/auth/stores/auth'

const { t } = useI18n()
const auth = useAuthStore()

const profileForm = reactive({
  full_name: auth.user?.full_name ?? '',
  phone: auth.user?.phone ?? '',
})
const profileSaving = ref(false)
const profileMessage = ref('')
const profileError = ref('')

const passwordForm = reactive({
  current_password: '',
  new_password: '',
  confirm_password: '',
})
const passwordSaving = ref(false)
const passwordMessage = ref('')
const passwordError = ref('')

const sessions = ref<AuthSessionInfo[]>([])
const sessionsLoading = ref(true)
const sessionMessage = ref('')
const sessionError = ref('')
const busySessionId = ref<string | null>(null)

async function loadSessions(): Promise<void> {
  sessionsLoading.value = true
  sessionError.value = ''
  try {
    const res = await authApi.sessions()
    sessions.value = res.items
  } catch (err) {
    sessionError.value = err instanceof ApiError ? err.message : t('profile.sessionsFetchError')
  } finally {
    sessionsLoading.value = false
  }
}

async function saveProfile(): Promise<void> {
  profileMessage.value = ''
  profileError.value = ''
  profileSaving.value = true
  try {
    const updated = await authApi.updateProfile({
      full_name: profileForm.full_name.trim(),
      phone: profileForm.phone.trim() || null,
    })
    auth.user = updated
    profileMessage.value = t('profile.profileSaved')
  } catch (err) {
    profileError.value = err instanceof ApiError ? err.message : t('profile.profileError')
  } finally {
    profileSaving.value = false
  }
}

async function submitPasswordChange(): Promise<void> {
  passwordMessage.value = ''
  passwordError.value = ''
  if (passwordForm.new_password.length < 10) {
    passwordError.value = t('profile.passwordLengthError')
    return
  }
  if (passwordForm.new_password !== passwordForm.confirm_password) {
    passwordError.value = t('profile.passwordMismatchError')
    return
  }
  passwordSaving.value = true
  try {
    const res = await authApi.changePassword(
      passwordForm.current_password,
      passwordForm.new_password,
    )
    passwordMessage.value = res.message
    passwordForm.current_password = ''
    passwordForm.new_password = ''
    passwordForm.confirm_password = ''
    await loadSessions()
  } catch (err) {
    passwordError.value = err instanceof ApiError ? err.message : t('profile.passwordError')
  } finally {
    passwordSaving.value = false
  }
}

async function revokeOthers(): Promise<void> {
  sessionMessage.value = ''
  sessionError.value = ''
  try {
    const res = await authApi.revokeOtherSessions()
    sessionMessage.value = res.message
    await loadSessions()
  } catch (err) {
    sessionError.value = err instanceof ApiError ? err.message : t('profile.revokeOthersError')
  }
}

async function revokeOne(id: string): Promise<void> {
  busySessionId.value = id
  sessionMessage.value = ''
  sessionError.value = ''
  try {
    await authApi.revokeSession(id)
    await loadSessions()
  } catch (err) {
    sessionError.value = err instanceof ApiError ? err.message : t('profile.revokeOneError')
  } finally {
    busySessionId.value = null
  }
}

void loadSessions()
</script>

<template>
  <div class="space-y-6 max-w-4xl">
    <div class="grid gap-6 lg:grid-cols-2">
      <!-- Profile Form -->
      <section class="rounded-xl border border-ink-200/80 bg-white p-6 space-y-4">
        <div class="border-b border-ink-100 pb-3">
          <h2 class="text-sm font-bold text-ink-950">{{ t('profile.infoTitle') }}</h2>
          <p class="mt-0.5 text-xs text-ink-500">
            {{ t('profile.infoSubtitle') }}
          </p>
        </div>

        <div
          v-if="profileError"
          role="alert"
          class="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
        >
          {{ profileError }}
        </div>
        <div
          v-if="profileMessage"
          role="status"
          class="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
        >
          {{ profileMessage }}
        </div>

        <form class="space-y-3" @submit.prevent="saveProfile">
          <div>
            <label class="block text-xs font-medium text-ink-700 mb-1">{{ t('profile.emailReadonly') }}</label>
            <input
              :value="auth.user?.email"
              disabled
              dir="ltr"
              class="w-full rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-xs text-ink-500"
            />
          </div>
          <div>
            <label class="block text-xs font-medium text-ink-700 mb-1">{{ t('profile.fullName') }}</label>
            <input
              v-model="profileForm.full_name"
              required
              class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-900"
            />
          </div>
          <div>
            <label class="block text-xs font-medium text-ink-700 mb-1">{{ t('profile.phone') }}</label>
            <input
              v-model="profileForm.phone"
              dir="ltr"
              placeholder="09121234567"
              class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-900 tabular-nums"
            />
          </div>
          <div class="pt-2">
            <button
              type="submit"
              class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
              :disabled="profileSaving"
            >
              {{ profileSaving ? t('profile.savingProfile') : t('profile.saveProfile') }}
            </button>
          </div>
        </form>
      </section>

      <!-- Change Password Form -->
      <section class="rounded-xl border border-ink-200/80 bg-white p-6 space-y-4">
        <div class="border-b border-ink-100 pb-3">
          <h2 class="text-sm font-bold text-ink-950">{{ t('profile.passwordTitle') }}</h2>
          <p class="mt-0.5 text-xs text-ink-500">
            {{ t('profile.passwordSubtitle') }}
          </p>
        </div>

        <div
          v-if="passwordError"
          role="alert"
          class="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
        >
          {{ passwordError }}
        </div>
        <div
          v-if="passwordMessage"
          role="status"
          class="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
        >
          {{ passwordMessage }}
        </div>

        <form class="space-y-3" @submit.prevent="submitPasswordChange">
          <div>
            <label class="block text-xs font-medium text-ink-700 mb-1">{{ t('profile.currentPassword') }}</label>
            <input
              v-model="passwordForm.current_password"
              type="password"
              dir="ltr"
              autocomplete="current-password"
              class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-900"
            />
          </div>
          <div>
            <label class="block text-xs font-medium text-ink-700 mb-1">{{ t('profile.newPassword') }}</label>
            <input
              v-model="passwordForm.new_password"
              type="password"
              dir="ltr"
              autocomplete="new-password"
              required
              class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-900"
            />
          </div>
          <div>
            <label class="block text-xs font-medium text-ink-700 mb-1">{{ t('profile.confirmPassword') }}</label>
            <input
              v-model="passwordForm.confirm_password"
              type="password"
              dir="ltr"
              autocomplete="new-password"
              required
              class="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-900"
            />
          </div>
          <div class="pt-2">
            <button
              type="submit"
              class="rounded-lg border border-ink-300 bg-white px-4 py-2 text-xs font-semibold text-ink-900 hover:bg-ink-50 disabled:opacity-60"
              :disabled="passwordSaving"
            >
              {{ passwordSaving ? t('profile.updatingPassword') : t('profile.updatePassword') }}
            </button>
          </div>
        </form>
      </section>
    </div>

    <!-- Active Sessions List -->
    <section class="rounded-xl border border-ink-200/80 bg-white overflow-hidden">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-ink-200/80 px-5 py-4">
        <div>
          <h2 class="text-sm font-bold text-ink-950">{{ t('profile.sessionsTitle') }}</h2>
          <p class="mt-0.5 text-xs text-ink-500">
            {{ t('profile.sessionsSubtitle') }}
          </p>
        </div>
        <button
          type="button"
          class="rounded-lg border border-red-200 bg-red-50/70 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
          @click="revokeOthers"
        >
          {{ t('profile.revokeOthers') }}
        </button>
      </div>

      <div v-if="sessionError" class="px-5 py-3 text-xs text-red-700 bg-red-50">
        {{ sessionError }}
      </div>
      <div v-if="sessionMessage" class="px-5 py-3 text-xs text-emerald-800 bg-emerald-50">
        {{ sessionMessage }}
      </div>

      <div v-if="sessionsLoading" class="p-5 space-y-2">
        <div v-for="n in 3" :key="n" class="skeleton h-10 w-full" />
      </div>

      <div v-else-if="sessions.length === 0" class="px-5 py-8 text-center text-xs text-ink-500">
        {{ t('profile.noSessions') }}
      </div>

      <div v-else class="divide-y divide-ink-100">
        <div
          v-for="session in sessions"
          :key="session.id"
          class="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between text-xs"
        >
          <div class="min-w-0 space-y-0.5">
            <div class="flex items-center gap-2">
              <span class="font-semibold text-ink-900 truncate max-w-md" dir="ltr">
                {{ session.user_agent }}
              </span>
              <span
                v-if="session.is_current"
                class="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[0.65rem] font-semibold text-emerald-800"
              >
                {{ t('profile.currentSession') }}
              </span>
            </div>
            <p class="text-ink-500 tabular-nums">
              {{ t('profile.ipAndStarted', { ip: session.ip, time: formatDateTime(session.issued_at) }) }}
            </p>
          </div>
          <button
            v-if="!session.is_current"
            type="button"
            class="self-start sm:self-center rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-xs font-medium text-ink-700 hover:border-red-300 hover:text-red-700"
            :disabled="busySessionId === session.id"
            @click="revokeOne(session.id)"
          >
            {{ t('profile.revokeSession') }}
          </button>
        </div>
      </div>
    </section>
  </div>
</template>
