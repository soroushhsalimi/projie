<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'

import { ApiError } from '@/api/client'
import AlertBanner from '@/modules/auth/components/AlertBanner.vue'
import AuthShell from '@/modules/auth/components/AuthShell.vue'
import FormField from '@/modules/auth/components/FormField.vue'
import PasswordField from '@/modules/auth/components/PasswordField.vue'
import { authApi } from '@/modules/auth/api'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()

const initialToken = typeof route.query.token === 'string' ? route.query.token : ''
const step = ref<'request' | 'reset'>(initialToken ? 'reset' : 'request')
const email = ref('')
const token = ref(initialToken)
const newPassword = ref('')
const devTokenHint = ref('')

const loading = ref(false)
const errorMessage = ref('')
const successMessage = ref('')

async function requestReset(): Promise<void> {
  errorMessage.value = ''
  successMessage.value = ''
  if (!email.value.trim()) {
    errorMessage.value = t('auth.forgotPassword.emailRequired')
    return
  }
  loading.value = true
  try {
    const res = await authApi.forgotPassword(email.value.trim())
    successMessage.value = res.message
    if (res.dev_reset_token) {
      devTokenHint.value = res.dev_reset_token
      token.value = res.dev_reset_token
    }
    step.value = 'reset'
  } catch (err) {
    errorMessage.value = err instanceof ApiError ? err.message : t('auth.forgotPassword.requestFailed')
  } finally {
    loading.value = false
  }
}

async function submitReset(): Promise<void> {
  errorMessage.value = ''
  successMessage.value = ''
  if (!token.value.trim() || newPassword.value.length < 10) {
    errorMessage.value = t('auth.forgotPassword.resetInvalid')
    return
  }
  loading.value = true
  try {
    const res = await authApi.resetPassword(token.value.trim(), newPassword.value)
    successMessage.value = res.message
    setTimeout(() => {
      void router.push('/login')
    }, 1200)
  } catch (err) {
    errorMessage.value = err instanceof ApiError ? err.message : t('auth.forgotPassword.resetFailed')
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <AuthShell mode="login">
    <div class="auth-card">
      <header class="mb-6">
        <p class="text-[0.65rem] font-bold uppercase tracking-[0.28em] text-teal-700">
          {{ t('app.latin') }}
        </p>
        <h1 class="mt-2 text-[1.5rem] font-extrabold tracking-tight text-ink-950">
          {{ t('auth.forgotPassword.title') }}
        </h1>
        <p class="mt-2 text-sm leading-6 text-ink-500">
          {{
            step === 'request'
              ? t('auth.forgotPassword.requestSubtitle')
              : t('auth.forgotPassword.resetSubtitle')
          }}
        </p>
      </header>

      <AlertBanner v-if="errorMessage" class="mb-4" :message="errorMessage" />

      <div
        v-if="successMessage"
        role="status"
        class="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs leading-6 text-emerald-900"
      >
        {{ successMessage }}
      </div>

      <div
        v-if="devTokenHint"
        class="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 space-y-1"
      >
        <p class="font-semibold">{{ t('auth.forgotPassword.devTokenLabel') }}</p>
        <p class="font-mono text-[0.75rem] select-all" dir="ltr">{{ devTokenHint }}</p>
      </div>

      <form v-if="step === 'request'" class="space-y-4" novalidate @submit.prevent="requestReset">
        <FormField
          id="reset-email"
          v-model="email"
          :label="t('auth.forgotPassword.emailLabel')"
          :placeholder="t('auth.emailPlaceholder')"
          type="email"
          autocomplete="email"
          inputmode="email"
          ltr
          required
        />

        <button type="submit" class="btn-primary" :disabled="loading">
          <span>{{ loading ? t('auth.forgotPassword.sending') : t('auth.forgotPassword.sendCode') }}</span>
        </button>

        <button
          type="button"
          class="w-full rounded-lg border border-ink-200 bg-white px-4 py-2 text-xs font-semibold text-ink-700 hover:bg-ink-50"
          @click="step = 'reset'"
        >
          {{ t('auth.forgotPassword.haveCode') }}
        </button>
      </form>

      <form v-else class="space-y-4" novalidate @submit.prevent="submitReset">
        <FormField
          id="reset-token"
          v-model="token"
          :label="t('auth.forgotPassword.tokenLabel')"
          :placeholder="t('auth.forgotPassword.tokenPlaceholder')"
          type="text"
          ltr
          required
        />

        <PasswordField
          id="new-password"
          v-model="newPassword"
          :label="t('auth.forgotPassword.newPasswordLabel')"
          :placeholder="t('auth.passwordPlaceholder')"
          autocomplete="new-password"
        />

        <button type="submit" class="btn-primary" :disabled="loading">
          <span>{{ loading ? t('auth.forgotPassword.submitting') : t('auth.forgotPassword.submitReset') }}</span>
        </button>

        <button
          type="button"
          class="w-full rounded-lg border border-ink-200 bg-white px-4 py-2 text-xs font-semibold text-ink-700 hover:bg-ink-50"
          @click="step = 'request'"
        >
          {{ t('auth.forgotPassword.requestNewCode') }}
        </button>
      </form>

      <p class="mt-6 text-center text-sm text-ink-500">
        <RouterLink to="/login" class="link">{{ t('auth.forgotPassword.backToLogin') }}</RouterLink>
      </p>
    </div>
  </AuthShell>
</template>
