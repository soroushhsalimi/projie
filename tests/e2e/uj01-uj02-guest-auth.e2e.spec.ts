import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '../../src/db/index.ts'
import { users } from '../../src/db/schema.ts'
import {
  cleanupE2eArtifacts,
  createBrowserSession,
  mountRealSpa,
  startE2eServer,
  type E2eServerHandle,
} from './helpers/e2eHarness.ts'

describe('E2E UJ-01 & UJ-02: Guest Onboarding, Route Guards & Password Recovery', () => {
  let server: E2eServerHandle
  const runId = Date.now().toString(36)
  const testEmail = `e2e.guest.${runId}@sara.ir`
  const extraEmail = `e2e.reset.${runId}@sara.ir`
  const createdEmails = [testEmail, extraEmail]

  beforeAll(async () => {
    server = await startE2eServer({ enableRateLimit: false })
  })

  afterAll(async () => {
    await cleanupE2eArtifacts({ emails: createdEmails })
    await server.close()
  })

  it('UJ-01: redirects unauthenticated visitor from /dashboard to /login, registers via RegisterView, persists user in PostgreSQL, and guards duplicate email', async () => {
    const browser = createBrowserSession(server.baseUrl)
    const spa = await mountRealSpa(browser, '/dashboard')

    try {
      // 1. Unauthenticated route guard redirects to /login with redirect query
      await spa.waitFor(() => spa.router.currentRoute.value.name === 'login')
      expect(spa.router.currentRoute.value.query.redirect).toBe('/dashboard')

      // 2. Navigate to /register and fill real DOM inputs
      await spa.router.push('/register')
      await spa.waitFor(() => spa.router.currentRoute.value.name === 'register')

      await spa.setInput('#full_name', 'کیانا فرهمند')
      await spa.setInput('#email', testEmail)
      await spa.setInput('#phone', '09129998877')
      await spa.setInput('#password', 'StrongPass2026!')
      await spa.setInput('#confirmPassword', 'StrongPass2026!')
      await spa.wrapper.find('input[type="checkbox"]').setValue(true)

      await spa.wrapper.find('form').trigger('submit')

      // 3. Immediately authenticates, sets HttpOnly refresh cookie, and lands in Resident Portal
      await spa.waitFor(() => spa.router.currentRoute.value.name === 'dashboard')
      await spa.waitForText('کاتالوگ خوابگاه‌ها')

      expect(browser.getCookie('sara_refresh')).toBeTruthy()
      const [dbUser] = await db.select().from(users).where(eq(users.email, testEmail)).limit(1)
      expect(dbUser).toBeDefined()
      expect(dbUser?.role).toBe('user')
      expect(dbUser?.fullName).toBe('کیانا فرهمند')

      // 4. Duplicate registration returns 409 email_already_registered
      const dupBrowser = createBrowserSession(server.baseUrl)
      const dupRes = await dupBrowser.register({
        full_name: 'کیانا فرهمند',
        email: testEmail,
        password: 'StrongPass2026!',
      })
      expect(dupRes.status).toBe(409)
      expect(dupRes.data.code).toBe('email_already_registered')
    } finally {
      spa.unmount()
    }
  })

  it('UJ-02: completes ForgotPasswordView flow, revokes prior sessions, rejects old password & token reuse, and allows login with new password', async () => {
    const initialBrowser = createBrowserSession(server.baseUrl)
    const reg = await initialBrowser.register({
      full_name: 'پویا کریمی‌نیا',
      email: extraEmail,
      password: 'OldPassword2026!',
    })
    expect(reg.status).toBe(201)
    expect(initialBrowser.getCookie('sara_refresh')).toBeTruthy()

    // Non-existent email returns generic 200 without enumeration
    const unknownRes = await initialBrowser.api('/auth/forgot-password', {
      method: 'POST',
      token: null,
      body: { email: `nonexistent.${runId}@sara.ir` },
    })
    expect(unknownRes.status).toBe(200)
    expect(unknownRes.data.dev_reset_token).toBeUndefined()

    // Run real ForgotPasswordView SPA journey
    const resetBrowser = createBrowserSession(server.baseUrl)
    const spa = await mountRealSpa(resetBrowser, '/forgot-password')

    try {
      await spa.waitFor(() => spa.router.currentRoute.value.name === 'forgot-password')
      await spa.setInput('#reset-email', extraEmail)
      await spa.wrapper.find('form').trigger('submit')

      // Transitions to step 2 with dev reset token populated
      await spa.waitFor(() => spa.wrapper.find('#reset-token').exists())
      const issuedToken = (spa.wrapper.find('#reset-token').element as HTMLInputElement).value
      expect(issuedToken.length).toBeGreaterThan(10)

      await spa.setInput('#new-password', 'NewRecoveredPass2026!')
      await spa.wrapper.find('form').trigger('submit')

      await spa.waitForText('رمز عبور با موفقیت تغییر یافت')

      // Prior session refresh token was revoked during password reset
      const priorRefresh = await initialBrowser.api('/auth/refresh', { method: 'POST', token: null })
      expect(priorRefresh.status).toBe(401)

      // Old password fails
      const oldLogin = await resetBrowser.login(extraEmail, 'OldPassword2026!')
      expect(oldLogin.status).toBe(401)

      // New password succeeds
      const newLogin = await resetBrowser.login(extraEmail, 'NewRecoveredPass2026!')
      expect(newLogin.status).toBe(200)
      expect(newLogin.data.user.email).toBe(extraEmail)

      // Token is single-use
      const replayReset = await resetBrowser.api('/auth/reset-password', {
        method: 'POST',
        token: null,
        body: { token: issuedToken, new_password: 'AnotherPass2026!' },
      })
      expect(replayReset.status).toBe(400)
      expect(replayReset.data.code).toBe('invalid_reset_token')
    } finally {
      spa.unmount()
    }
  })
})
