<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { signInWithPopup } from 'firebase/auth'

import { ApiError } from '@/api/client'
import { auth as firebaseAuth, googleAuthProvider } from '@/lib/firebase'
import AlertBanner from '@/modules/auth/components/AlertBanner.vue'
import AuthShell from '@/modules/auth/components/AuthShell.vue'
import FormField from '@/modules/auth/components/FormField.vue'
import PasswordField from '@/modules/auth/components/PasswordField.vue'
import { useAuthStore } from '@/modules/auth/stores/auth'
import { fieldErrors, loginSchema } from '@/modules/auth/validation'

const { t } = useI18n()
const auth = useAuthStore()
const router = useRouter()
const route = useRoute()

const form = reactive({ email: '', password: '' })
const errors = ref<Record<string, string>>({})
const formError = ref('')
const isDev = import.meta.env.DEV

const redirectTarget = computed(() => {  const value = route.query.redirect
  if (typeof value === 'string' && value.startsWith('/') && !value.startsWith('//')) return value
  return '/dashboard'
})

function focusFirstError(): void {
  const first = Object.keys(errors.value)[0]
  if (first) document.getElementById(first)?.focus()
}

function translateFieldErrors(raw: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(raw).map(([field, message]) => [field, t(message)]),
  )
}

function handleApiError(error: unknown): void {
  if (error instanceof ApiError) {
    if (error.code === 'invalid_credentials') {
      formError.value = t('auth.errors.invalid_credentials')
      return
    }
    if (error.code === 'rate_limited') {
      formError.value = error.message
      return
    }
    if (error.code === 'validation_error') {
      const fields: Record<string, string> = {}
      for (const field of Object.keys(error.fields)) {
        fields[field] = t('validation.server')
      }
      errors.value = fields
      formError.value = t('auth.errors.validation_error')
      focusFirstError()
      return
    }
    formError.value = error.message || t('auth.errors.unknown')
    return
  }
  formError.value = t('auth.errors.network')
}

async function submit(): Promise<void> {
  formError.value = ''
  const parsed = loginSchema.safeParse(form)
  if (!parsed.success) {
    errors.value = translateFieldErrors(fieldErrors(parsed.error))
    focusFirstError()
    return
  }
  errors.value = {}

  try {
    await auth.login({ email: form.email.trim(), password: form.password })
    await router.push(redirectTarget.value)
  } catch (error) {
    handleApiError(error)
  }
}

async function loginWithGoogle(): Promise<void> {
  formError.value = ''
  try {
    const credential = await signInWithPopup(firebaseAuth, googleAuthProvider)
    const idToken = await credential.user.getIdToken()
    await auth.loginWithFirebase(idToken)
    await router.push(redirectTarget.value)
  } catch (error) {
    if (error instanceof ApiError) {
      handleApiError(error)
      return
    }
    formError.value = 'ورود با حساب گوگل انجام نشد یا پنجره ورود بسته شد.'
  }
}
</script>

<template>
  <AuthShell mode="login">
    <div class="auth-card">
      <header class="mb-7">
        <p class="text-[0.65rem] font-bold uppercase tracking-[0.28em] text-teal-700">SARA</p>
        <h1 class="mt-2 text-[1.75rem] font-extrabold tracking-tight text-ink-950">
          {{ t('auth.loginTitle') }}
        </h1>
        <p class="mt-2 text-sm leading-6 text-ink-500">{{ t('auth.loginSubtitle') }}</p>
      </header>

      <AlertBanner v-if="formError" class="mb-5" :message="formError" />

      <form class="space-y-5" novalidate @submit.prevent="submit">
        <FormField
          id="email"
          v-model="form.email"
          :label="t('auth.email')"
          :placeholder="t('auth.emailPlaceholder')"
          :error="errors.email"
          type="email"
          autocomplete="email"
          inputmode="email"
          ltr
          required
        >
          <template #leading>
            <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7">
              <rect x="3" y="5" width="18" height="14" rx="3" />
              <path d="m4 7 8 6 8-6" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </template>
        </FormField>

        <PasswordField
          id="password"
          v-model="form.password"
          :label="t('auth.password')"
          :placeholder="t('auth.passwordPlaceholder')"
          :error="errors.password"
          autocomplete="current-password"
        />

        <div class="flex items-center justify-between gap-3">
          <p class="flex items-center gap-1.5 text-[0.7rem] text-ink-400">
            <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
              <rect x="4" y="10" width="16" height="10" rx="2.5" />
              <path d="M8 10V7a4 4 0 0 1 8 0v3" stroke-linecap="round" />
            </svg>
            {{ t('auth.secureNote') }}
          </p>
          <RouterLink
            to="/forgot-password"
            class="text-[0.7rem] font-medium text-teal-700 transition hover:text-teal-800"
          >
            {{ t('auth.forgot') }}
          </RouterLink>
        </div>

        <button type="submit" class="btn-primary" :disabled="auth.submitting">
          <svg
            v-if="auth.submitting"
            class="h-4 w-4 animate-spin"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-opacity="0.25" stroke-width="3" />
            <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" stroke-width="3" stroke-linecap="round" />
          </svg>
          <span>{{ auth.submitting ? t('auth.loggingIn') : t('auth.login') }}</span>
          <svg
            v-if="!auth.submitting"
            class="h-4 w-4"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            aria-hidden="true"
          >
            <path d="M19 12H5M11 18l-6-6 6-6" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>

        <div class="relative flex items-center py-1">
          <div class="flex-grow border-t border-ink-200" />
          <span class="mx-3 shrink-0 text-[0.7rem] text-ink-400">یا</span>
          <div class="flex-grow border-t border-ink-200" />
        </div>

        <button
          type="button"
          class="flex w-full items-center justify-center gap-2 rounded-xl border border-ink-200 bg-white px-4 py-2.5 text-sm font-semibold text-ink-800 transition hover:border-ink-300 hover:bg-ink-50 disabled:opacity-60"
          :disabled="auth.submitting"
          @click="loginWithGoogle"
        >
          <svg class="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.09.73-2.48 1.16-4.22 1.16-3.24 0-5.99-2.19-6.97-5.13H1.03v3.14C3.04 21.15 7.21 24 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.03 14.02A7.18 7.18 0 0 1 4.65 12c0-.7.13-1.39.38-2.02V6.84H1.03A12 12 0 0 0 0 12c0 1.94.46 3.77 1.03 5.16l4-3.14Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.85c1.8 0 3.41.62 4.68 1.83l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.04 2.85 1.03 6.84l4 3.14C6.01 7.04 8.76 4.85 12 4.85Z"
            />
          </svg>
          <span>ورود با حساب گوگل</span>
        </button>
      </form>

      <p class="mt-6 text-center text-sm text-ink-500">
        {{ t('auth.noAccount') }}
        <RouterLink to="/register" class="link">{{ t('auth.registerLink') }}</RouterLink>
      </p>

      <div
        v-if="isDev"
        class="mt-6 rounded-xl border border-ink-200 bg-sand-50/70 p-3.5"
      >
        <p class="text-xs font-semibold text-ink-700">{{ t('auth.demo.title') }}</p>
        <div class="mt-2.5 space-y-1.5">
          <button
            type="button"
            class="flex w-full items-center justify-between rounded-lg border border-teal-200 bg-white px-3 py-2 text-start text-xs transition hover:border-teal-400 hover:bg-teal-50/50"
            @click="form.email = 'admin@sara.ir'; form.password = 'Admin12345!'"
          >
            <span class="font-semibold text-teal-800">{{ t('dashboard.roles.admin') }}</span>
            <span class="font-mono text-[0.7rem] text-ink-500" dir="ltr">admin@sara.ir / Admin12345!</span>
          </button>
          <button
            type="button"
            class="flex w-full items-center justify-between rounded-lg border border-ink-200 bg-white px-3 py-2 text-start text-xs transition hover:border-teal-300"
            @click="form.email = 'manager@sara.ir'; form.password = 'Manager12345!'"
          >
            <span class="font-medium text-ink-700">{{ t('dashboard.roles.manager') }}</span>
            <span class="font-mono text-[0.7rem] text-ink-500" dir="ltr">manager@sara.ir / Manager12345!</span>
          </button>
          <button
            type="button"
            class="flex w-full items-center justify-between rounded-lg border border-ink-200 bg-white px-3 py-2 text-start text-xs transition hover:border-teal-300"
            @click="form.email = 'resident@sara.ir'; form.password = 'Resident12345!'"
          >
            <span class="font-medium text-ink-700">{{ t('dashboard.roles.user') }}</span>
            <span class="font-mono text-[0.7rem] text-ink-500" dir="ltr">resident@sara.ir / Resident12345!</span>
          </button>
        </div>
      </div>
    </div>
  </AuthShell>
</template>
