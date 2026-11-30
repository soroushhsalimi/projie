import http from 'node:http'
import type { AddressInfo } from 'node:net'

import { mount, type VueWrapper } from '@vue/test-utils'
import { eq, inArray } from 'drizzle-orm'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, type Router } from 'vue-router'

import App from '@/App.vue'
import { setAccessToken } from '@/api/client'
import { i18n, setLocale } from '@/app/i18n'
import { createAppRouter } from '@/app/router'

import { createApiApp, type CreateApiAppOptions } from '../../../server.ts'
import { db } from '../../../src/db/index.ts'
import {
  auditLogs,
  beds,
  blocks,
  maintenanceTickets,
  notifications,
  passwordResetTokens,
  payments,
  refreshTokens,
  requests,
  rooms,
  users,
} from '../../../src/db/schema.ts'
import { ensureSeeded } from '../../../src/db/seed.ts'

export interface E2eServerHandle {
  baseUrl: string
  close: () => Promise<void>
}

export async function startE2eServer(options: CreateApiAppOptions = {}): Promise<E2eServerHandle> {
  await ensureSeeded()
  const app = await createApiApp({
    includeFrontend: false,
    enableRateLimit: options.enableRateLimit ?? false,
  })

  const server = await new Promise<http.Server>((resolve, reject) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv))
    srv.on('error', reject)
  })
  const addr = server.address() as AddressInfo
  const baseUrl = `http://127.0.0.1:${addr.port}`

  return {
    baseUrl,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()))
      }),
  }
}

export interface BrowserSession {
  baseUrl: string
  accessToken: string | null
  cookies: Map<string, string>
  getCookie: (name: string) => string | undefined
  setCookie: (name: string, value: string) => void
  clearCookies: () => void
  rawFetch: (input: string | URL | Request, init?: RequestInit) => Promise<Response>
  api: <T = Record<string, any>>(
    path: string,
    options?: {
      method?: string
      body?: unknown
      headers?: Record<string, string>
      token?: string | null
    },
  ) => Promise<{ status: number; data: T; text: string; rawBytes: Uint8Array; headers: Headers }>
  login: (email: string, password: string) => Promise<{ status: number; data: any }>
  register: (payload: {
    full_name: string
    email: string
    password: string
    phone?: string | null
  }) => Promise<{ status: number; data: any }>
}

function applySetCookieHeaders(jar: Map<string, string>, setCookies: string[]): void {
  for (const raw of setCookies) {
    const parts = raw.split(';').map((p) => p.trim())
    const [nameVal, ...attrs] = parts
    if (!nameVal) continue
    const eqIdx = nameVal.indexOf('=')
    if (eqIdx === -1) continue
    const name = nameVal.slice(0, eqIdx).trim()
    const value = nameVal.slice(eqIdx + 1).trim()
    const isExpired = attrs.some((a) => /^max-age=0$/i.test(a)) || value === ''
    if (isExpired) {
      jar.delete(name)
    } else {
      jar.set(name, value)
    }
  }
}

export function createBrowserSession(
  baseUrl: string,
  defaultHeaders: Record<string, string> = {},
): BrowserSession {
  const cookies = new Map<string, string>()
  let accessToken: string | null = null

  const session: BrowserSession = {
    baseUrl,
    get accessToken() {
      return accessToken
    },
    set accessToken(val: string | null) {
      accessToken = val
    },
    cookies,
    getCookie(name: string) {
      return cookies.get(name)
    },
    setCookie(name: string, value: string) {
      cookies.set(name, value)
    },
    clearCookies() {
      cookies.clear()
    },
    async rawFetch(input: string | URL | Request, init: RequestInit = {}): Promise<Response> {
      const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const targetUrl = new URL(rawUrl, baseUrl)
      const method = (init.method || 'GET').toUpperCase()

      const headers: Record<string, string> = { ...defaultHeaders }
      if (init.headers) {
        const h = new Headers(init.headers)
        h.forEach((v, k) => {
          headers[k] = v
        })
      }

      if (cookies.size > 0 && !headers.cookie && !headers.Cookie) {
        headers.Cookie = Array.from(cookies.entries())
          .map(([k, v]) => `${k}=${v}`)
          .join('; ')
      }

      let bodyStr: string | undefined
      if (init.body !== undefined && init.body !== null) {
        bodyStr = typeof init.body === 'string' ? init.body : String(init.body)
        if (!headers['content-type'] && !headers['Content-Type']) {
          headers['Content-Type'] = 'application/json'
        }
        headers['Content-Length'] = String(Buffer.byteLength(bodyStr))
      }

      return new Promise<Response>((resolve, reject) => {
        const req = http.request(
          {
            hostname: targetUrl.hostname,
            port: Number(targetUrl.port),
            path: `${targetUrl.pathname}${targetUrl.search}`,
            method,
            headers,
          },
          (res) => {
            const chunks: Buffer[] = []
            res.on('data', (chunk: Buffer) => chunks.push(chunk))
            res.on('end', () => {
              const setCookieRaw = res.headers['set-cookie']
              if (Array.isArray(setCookieRaw)) {
                applySetCookieHeaders(cookies, setCookieRaw)
              }

              const outHeaders = new Headers()
              for (const [k, v] of Object.entries(res.headers)) {
                if (v === undefined) continue
                if (Array.isArray(v)) {
                  for (const item of v) outHeaders.append(k, item)
                } else {
                  outHeaders.set(k, v)
                }
              }

              const buf = Buffer.concat(chunks)
              const status = res.statusCode ?? 500
              if (status === 204 || status === 304) {
                resolve(new Response(null, { status, headers: outHeaders }))
              } else {
                resolve(new Response(buf, { status, headers: outHeaders }))
              }
            })
          },
        )
        req.on('error', reject)
        if (bodyStr !== undefined) {
          req.write(bodyStr)
        }
        req.end()
      })
    },

    async api<T = Record<string, any>>(
      apiPath: string,
      options: {
        method?: string
        body?: unknown
        headers?: Record<string, string>
        token?: string | null
      } = {},
    ) {
      const urlPath = apiPath.startsWith('/api') || apiPath.startsWith('/health') ? apiPath : `/api/v1${apiPath}`
      const headers: Record<string, string> = { ...(options.headers ?? {}) }
      const effectiveToken = options.token !== undefined ? options.token : accessToken
      if (effectiveToken) {
        headers.Authorization = `Bearer ${effectiveToken}`
      }
      const res = await session.rawFetch(urlPath, {
        method: options.method ?? 'GET',
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      })
      const rawBytes = new Uint8Array(await res.arrayBuffer())
      const text = Buffer.from(rawBytes).toString('utf8')
      let data: unknown = null
      if (text) {
        try {
          data = JSON.parse(text)
        } catch {
          data = text
        }
      }
      return { status: res.status, data: data as T, text, rawBytes, headers: res.headers }
    },

    async login(email: string, password: string) {
      const res = await session.api<any>('/auth/login', {
        method: 'POST',
        token: null,
        body: { email, password },
      })
      if (res.status === 200 && res.data?.access_token) {
        accessToken = res.data.access_token
      }
      return res
    },

    async register(payload) {
      const res = await session.api<any>('/auth/register', {
        method: 'POST',
        token: null,
        body: payload,
      })
      if (res.status === 201 && res.data?.access_token) {
        accessToken = res.data.access_token
      }
      return res
    },
  }

  return session
}

export interface MountedSpa {
  wrapper: VueWrapper
  router: Router
  flush: (ms?: number) => Promise<void>
  waitFor: (predicate: () => boolean, timeoutMs?: number) => Promise<void>
  waitForText: (text: string, timeoutMs?: number) => Promise<void>
  setInput: (selector: string, value: string) => Promise<void>
  setSelect: (selector: string, value: string) => Promise<void>
  clickButton: (labelIncludes: string) => Promise<void>
  unmount: () => void
}

export async function mountRealSpa(
  session: BrowserSession,
  initialPath = '/login',
): Promise<MountedSpa> {
  const originalGlobalFetch = globalThis.fetch
  const originalWindowFetch = window.fetch

  const bridgedFetch: typeof fetch = async (input, init) => {
    const res = await session.rawFetch(input, init)
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    if (rawUrl.includes('/api/v1/auth/logout')) {
      session.accessToken = null
    } else if (
      res.ok &&
      (rawUrl.includes('/api/v1/auth/login') ||
        rawUrl.includes('/api/v1/auth/register') ||
        rawUrl.includes('/api/v1/auth/refresh'))
    ) {
      try {
        const cloned = await res.clone().json()
        if (cloned && typeof cloned.access_token === 'string') {
          session.accessToken = cloned.access_token
        }
      } catch {
        // Ignore non-JSON auth responses
      }
    }
    return res
  }
  globalThis.fetch = bridgedFetch
  window.fetch = bridgedFetch

  setAccessToken(null)
  sessionStorage.clear()
  setLocale('fa-IR')

  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createAppRouter(createMemoryHistory())
  await router.push(initialPath)
  await router.isReady()

  const wrapper = mount(App, {
    attachTo: document.body,
    global: {
      plugins: [pinia, i18n, router],
    },
  })

  const flush = async (ms = 25): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, ms))
    await wrapper.vm.$nextTick()
  }

  const waitFor = async (predicate: () => boolean, timeoutMs = 8000): Promise<void> => {
    const start = Date.now()
    while (Date.now() - start < timeoutMs) {
      await flush(30)
      if (predicate()) return
    }
    throw new Error(`Timed out after ${timeoutMs}ms waiting for SPA condition. Text: ${wrapper.text().slice(0, 300)}`)
  }

  const waitForText = async (text: string, timeoutMs = 8000): Promise<void> => {
    await waitFor(() => wrapper.text().includes(text), timeoutMs)
  }

  const setInput = async (selector: string, value: string): Promise<void> => {
    const el = wrapper.find(selector)
    if (!el.exists()) throw new Error(`Input not found: ${selector}`)
    await el.setValue(value)
    await wrapper.vm.$nextTick()
  }

  const setSelect = async (selector: string, value: string): Promise<void> => {
    const el = wrapper.find(selector)
    if (!el.exists()) throw new Error(`Select not found: ${selector}`)
    await el.setValue(value)
    await wrapper.vm.$nextTick()
  }

  const clickButton = async (labelIncludes: string): Promise<void> => {
    const buttons = wrapper.findAll('button')
    const match = buttons.find((b) => b.text().includes(labelIncludes))
    if (!match) {
      const available = buttons.map((b) => b.text().trim()).filter(Boolean)
      throw new Error(`Button containing "${labelIncludes}" not found. Available: ${available.join(' | ')}`)
    }
    await match.trigger('click')
    await flush(30)
  }

  await flush(50)

  return {
    wrapper,
    router,
    flush,
    waitFor,
    waitForText,
    setInput,
    setSelect,
    clickButton,
    unmount() {
      wrapper.unmount()
      globalThis.fetch = originalGlobalFetch
      window.fetch = originalWindowFetch
      setAccessToken(null)
    },
  }
}

export interface CleanupTargets {
  userIds?: string[]
  emails?: string[]
  blockIds?: string[]
  roomIds?: string[]
  bedIds?: string[]
  requestIds?: string[]
  paymentIds?: string[]
  ticketIds?: string[]
  auditActorIds?: string[]
  auditTargetIds?: string[]
}

export async function cleanupE2eArtifacts(targets: CleanupTargets): Promise<void> {
  const userIds = new Set(targets.userIds ?? [])
  if (targets.emails && targets.emails.length > 0) {
    const matched = await db
      .select({ id: users.id })
      .from(users)
      .where(inArray(users.email, targets.emails.map((e) => e.toLowerCase())))
    for (const u of matched) userIds.add(u.id)
  }

  const uidList = Array.from(userIds)

  if (targets.ticketIds && targets.ticketIds.length > 0) {
    await db.delete(maintenanceTickets).where(inArray(maintenanceTickets.id, targets.ticketIds))
  }
  if (uidList.length > 0) {
    await db.delete(maintenanceTickets).where(inArray(maintenanceTickets.reportedByUserId, uidList))
  }

  if (targets.paymentIds && targets.paymentIds.length > 0) {
    await db.delete(payments).where(inArray(payments.id, targets.paymentIds))
  }
  if (targets.requestIds && targets.requestIds.length > 0) {
    await db.delete(payments).where(inArray(payments.requestId, targets.requestIds))
  }

  if (targets.bedIds && targets.bedIds.length > 0) {
    await db.delete(beds).where(inArray(beds.id, targets.bedIds))
  }
  if (targets.roomIds && targets.roomIds.length > 0) {
    await db.delete(beds).where(inArray(beds.roomId, targets.roomIds))
  }

  if (targets.requestIds && targets.requestIds.length > 0) {
    await db.delete(requests).where(inArray(requests.id, targets.requestIds))
  }
  if (uidList.length > 0) {
    await db.delete(requests).where(inArray(requests.applicantUserId, uidList))
  }

  if (targets.roomIds && targets.roomIds.length > 0) {
    await db.delete(rooms).where(inArray(rooms.id, targets.roomIds))
  }
  if (targets.blockIds && targets.blockIds.length > 0) {
    const blkRooms = await db
      .select({ id: rooms.id })
      .from(rooms)
      .where(inArray(rooms.blockId, targets.blockIds))
    const blkRoomIds = blkRooms.map((r) => r.id)
    if (blkRoomIds.length > 0) {
      await db.delete(beds).where(inArray(beds.roomId, blkRoomIds))
      await db.delete(rooms).where(inArray(rooms.id, blkRoomIds))
    }
    await db.delete(blocks).where(inArray(blocks.id, targets.blockIds))
  }

  if (uidList.length > 0) {
    await db.delete(notifications).where(inArray(notifications.userId, uidList))
    await db.delete(passwordResetTokens).where(inArray(passwordResetTokens.userId, uidList))
    await db.delete(refreshTokens).where(inArray(refreshTokens.userId, uidList))
    await db.delete(auditLogs).where(inArray(auditLogs.actorId, uidList))
  }
  if (targets.auditActorIds && targets.auditActorIds.length > 0) {
    await db.delete(auditLogs).where(inArray(auditLogs.actorId, targets.auditActorIds))
  }
  if (targets.auditTargetIds && targets.auditTargetIds.length > 0) {
    await db.delete(auditLogs).where(inArray(auditLogs.targetId, targets.auditTargetIds))
  }

  if (uidList.length > 0) {
    await db.delete(users).where(inArray(users.id, uidList))
  }
}

export async function deleteAuditByTarget(targetId: string): Promise<void> {
  await db.delete(auditLogs).where(eq(auditLogs.targetId, targetId))
}
