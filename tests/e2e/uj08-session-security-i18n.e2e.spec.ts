import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  cleanupE2eArtifacts,
  createBrowserSession,
  mountRealSpa,
  startE2eServer,
  type E2eServerHandle,
} from './helpers/e2eHarness.ts'

describe('E2E UJ-08: Refresh Token Rotation & Reuse Detection, Rate Limiting, FA/EN Switcher & Logout', () => {
  let server: E2eServerHandle
  let rateLimitedServer: E2eServerHandle
  const runId = Date.now().toString(36)
  const secEmail = `e2e.sec.${runId}@sara.ir`

  beforeAll(async () => {
    server = await startE2eServer({ enableRateLimit: false })
    rateLimitedServer = await startE2eServer({ enableRateLimit: true })
  })

  afterAll(async () => {
    await cleanupE2eArtifacts({ emails: [secEmail] })
    await server.close()
    await rateLimitedServer.close()
  })

  it('UJ-08a: rotates refresh token on POST /auth/refresh and revokes entire session family on token reuse', async () => {
    const browser = createBrowserSession(server.baseUrl)
    const reg = await browser.register({
      full_name: 'تست امنیت نشست',
      email: secEmail,
      password: 'SecurityPass2026!',
    })
    expect(reg.status).toBe(201)

    const token1 = browser.getCookie('sara_refresh')
    expect(token1).toBeTruthy()

    // Rotate token1 -> token2
    const refresh1 = await browser.api('/auth/refresh', { method: 'POST', token: null })
    expect(refresh1.status).toBe(200)
    const token2 = browser.getCookie('sara_refresh')
    expect(token2).toBeTruthy()
    expect(token2).not.toBe(token1)

    // Replay revoked token1 -> triggers family-wide revocation (401)
    browser.setCookie('sara_refresh', token1!)
    const replay = await browser.api('/auth/refresh', { method: 'POST', token: null })
    expect(replay.status).toBe(401)
    expect(replay.data.code).toBe('invalid_session')

    // Even the rotated token2 is now invalidated because the family was revoked
    browser.setCookie('sara_refresh', token2!)
    const afterReuse = await browser.api('/auth/refresh', { method: 'POST', token: null })
    expect(afterReuse.status).toBe(401)
  })

  it('UJ-08b: enforces 429 rate limiting with Retry-After header on repeated failed logins', async () => {
    const attacker = createBrowserSession(rateLimitedServer.baseUrl, {
      'X-Forwarded-For': `10.99.0.${Math.floor(Math.random() * 200) + 1}`,
    })

    let lastStatus = 0
    let retryAfter = ''
    for (let i = 0; i < 12; i += 1) {
      const res = await attacker.api('/auth/login', {
        method: 'POST',
        token: null,
        body: { email: `ratelimit.${runId}@sara.ir`, password: 'WrongPassword123!' },
      })
      lastStatus = res.status
      if (lastStatus === 429) {
        retryAfter = res.headers.get('retry-after') ?? ''
        expect(res.data.code).toBe('rate_limited')
        break
      }
    }
    expect(lastStatus).toBe(429)
    expect(Number(retryAfter)).toBeGreaterThan(0)
  })

  it('UJ-08c: toggles FA/EN locale & RTL/LTR direction in AuthShell and DashboardView, translates UI strings, and signs out cleanly', async () => {
    const browser = createBrowserSession(server.baseUrl)
    const spa = await mountRealSpa(browser, '/login')

    try {
      // Initial state on LoginView is fa-IR / rtl
      expect(document.documentElement.lang).toBe('fa-IR')
      expect(document.documentElement.dir).toBe('rtl')
      expect(spa.wrapper.text()).toContain('خوش برگشتی')

      // Toggle language on AuthShell before login -> translates LoginView to English & LTR
      await spa.wrapper.find('[data-testid="auth-lang-toggle"]').trigger('click')
      await spa.flush()
      expect(document.documentElement.lang).toBe('en-US')
      expect(document.documentElement.dir).toBe('ltr')
      expect(spa.wrapper.text()).toContain('Welcome back')

      // Toggle back to FA before submitting login
      await spa.wrapper.find('[data-testid="auth-lang-toggle"]').trigger('click')
      await spa.flush()
      expect(document.documentElement.lang).toBe('fa-IR')
      expect(document.documentElement.dir).toBe('rtl')
      expect(spa.wrapper.text()).toContain('خوش برگشتی')

      await spa.setInput('#email', 'admin@sara.ir')
      await spa.setInput('#password', 'Admin12345!')
      await spa.wrapper.find('form').trigger('submit')

      await spa.waitFor(() => spa.router.currentRoute.value.name === 'dashboard')
      await spa.waitForText('نمای کلی')
      expect(document.documentElement.lang).toBe('fa-IR')
      expect(document.documentElement.dir).toBe('rtl')

      // Click EN toggle in DashboardView header -> translates nav & content to English
      await spa.wrapper.find('[data-testid="dashboard-lang-toggle"]').trigger('click')
      await spa.waitForText('Overview')
      expect(document.documentElement.lang).toBe('en-US')
      expect(document.documentElement.dir).toBe('ltr')
      expect(sessionStorage.getItem('sara_locale')).toBe('en-US')

      // Toggle back to FA
      await spa.wrapper.find('[data-testid="dashboard-lang-toggle"]').trigger('click')
      await spa.waitForText('نمای کلی')
      expect(document.documentElement.lang).toBe('fa-IR')
      expect(document.documentElement.dir).toBe('rtl')

      // Logout clears refresh cookie and redirects back to /login
      await spa.clickButton('خروج از حساب')
      await spa.waitFor(() => spa.router.currentRoute.value.name === 'login')
      expect(browser.getCookie('sara_refresh')).toBeUndefined()
    } finally {
      spa.unmount()
    }
  })
})
