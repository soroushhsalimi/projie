import crypto from 'node:crypto'

import { and, eq, gt, isNull } from 'drizzle-orm'
import type { NextFunction, Request, Response } from 'express'

import { db } from '../db/index.ts'
import { ensureSeeded, hashPassword } from '../db/seed.ts'
import { refreshTokens, users } from '../db/schema.ts'
import { adminAuth } from '../lib/firebase-admin.ts'

export type Role = 'admin' | 'manager' | 'user'
export type UserRow = typeof users.$inferSelect

const RUNTIME_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex')
const SECRET_KEY = process.env.SARA_SECRET_KEY || RUNTIME_FALLBACK_SECRET
const JWT_ISSUER = 'sara'
export const ACCESS_TOKEN_MINUTES = clampInt(process.env.SARA_ACCESS_TOKEN_MINUTES, 15, 1, 60)
export const REFRESH_TOKEN_DAYS = clampInt(process.env.SARA_REFRESH_TOKEN_DAYS, 30, 1, 90)
export const REFRESH_COOKIE_NAME = process.env.SARA_REFRESH_COOKIE_NAME || 'sara_refresh'
export const REFRESH_COOKIE_PATH = '/api/v1/auth'
const PROBLEM_BASE = 'https://sara.local/errors'

export const MIN_PASSWORD_LENGTH = 10
export const MAX_PASSWORD_LENGTH = 128

const COMMON_PASSWORDS = new Set([
  '1234567890',
  'password',
  'password1',
  'password123',
  'qwertyuiop',
  '1111111111',
  '12345678910',
  'iloveyou',
  'admin12345',
  'letmein123',
  'welcome123',
  'changeme123',
  'dormitory',
  'khanevade',
])

export interface FieldError {
  field: string
  message: string
  type: string
}

export function clampInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  const n = Number(raw)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(n)))
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':')
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false
  const [, salt, hex] = parts
  if (!salt || !hex) return false
  const expected = Buffer.from(hex, 'hex')
  const actual = crypto.scryptSync(password, salt, 64)
  if (expected.length !== actual.length) return false
  return crypto.timingSafeEqual(expected, actual)
}

export const DUMMY_HASH = hashPassword('sara-timing-equalizer-not-a-real-password')

export function validatePasswordPolicy(password: string, email: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return `Password must be at most ${MAX_PASSWORD_LENGTH} characters long.`
  }
  if (password.trim() === '') {
    return 'Password must not be blank.'
  }
  if (COMMON_PASSWORDS.has(password.toLowerCase())) {
    return 'This password is too common. Choose a longer passphrase.'
  }
  if (new Set(password).size === 1) {
    return 'Password must not repeat a single character.'
  }
  const localPart = normalizeEmail(email).split('@')[0] ?? ''
  if (localPart.length >= 3 && password.toLowerCase().includes(localPart)) {
    return 'Password must not contain your email address.'
  }
  return null
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input
  return buf.toString('base64url')
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8')
}

export function issueAccessToken(user: UserRow): { token: string; expiresIn: number } {
  const nowSec = Math.floor(Date.now() / 1000)
  const ttlSeconds = ACCESS_TOKEN_MINUTES * 60
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: user.id,
      role: user.role,
      typ: 'access',
      iss: JWT_ISSUER,
      iat: nowSec,
      exp: nowSec + ttlSeconds,
      jti: crypto.randomUUID().replace(/-/g, ''),
    }),
  )
  const signingInput = `${header}.${payload}`
  const sig = base64UrlEncode(
    crypto.createHmac('sha256', SECRET_KEY).update(signingInput).digest(),
  )
  return { token: `${signingInput}.${sig}`, expiresIn: ttlSeconds }
}

export function decodeAccessToken(token: string): { sub: string; role: string } | null {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [header, payload, sig] = parts
  if (!header || !payload || !sig) return null

  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', SECRET_KEY).update(`${header}.${payload}`).digest(),
  )
  const sigBuf = Buffer.from(sig)
  const expBuf = Buffer.from(expectedSig)
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null
  }

  try {
    const claims = JSON.parse(base64UrlDecode(payload)) as Record<string, unknown>
    const nowSec = Math.floor(Date.now() / 1000)
    if (
      claims.typ !== 'access' ||
      claims.iss !== JWT_ISSUER ||
      typeof claims.sub !== 'string' ||
      typeof claims.exp !== 'number' ||
      claims.exp + 60 < nowSec
    ) {
      return null
    }
    return {
      sub: claims.sub,
      role: typeof claims.role === 'string' ? claims.role : 'user',
    }
  } catch {
    return null
  }
}

export function newRefreshToken(): string {
  return crypto.randomBytes(48).toString('base64url')
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex')
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {}
  if (!header) return cookies
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx <= 0) continue
    const key = part.slice(0, idx).trim()
    const val = part.slice(idx + 1).trim()
    try {
      cookies[key] = decodeURIComponent(val)
    } catch {
      cookies[key] = val
    }
  }
  return cookies
}

export function toUserRead(user: UserRow) {
  return {
    id: user.id,
    email: user.email,
    full_name: user.fullName,
    phone: user.phone,
    role: user.role,
    status: user.status,
    managed_block_ids: user.managedBlockIds ?? [],
    created_at: user.createdAt.toISOString(),
  }
}

export function sendProblem(
  req: Request,
  res: Response,
  opts: {
    status: number
    code: string
    title: string
    detail: string
    errors?: FieldError[]
    headers?: Record<string, string>
  },
): void {
  if (opts.status === 401) {
    res.setHeader('WWW-Authenticate', 'Bearer')
  }
  res.setHeader('Cache-Control', 'no-store')
  if (opts.headers) {
    for (const [k, v] of Object.entries(opts.headers)) {
      res.setHeader(k, v)
    }
  }
  res.status(opts.status).type('application/problem+json').json({
    type: `${PROBLEM_BASE}/${opts.code.replace(/_/g, '-')}`,
    title: opts.title,
    status: opts.status,
    code: opts.code,
    detail: opts.detail,
    instance: req.originalUrl.split('?')[0] || req.path,
    ...(opts.errors ? { errors: opts.errors } : {}),
  })
}

function isCookieSecure(req: Request): boolean {
  if (process.env.SARA_COOKIE_SECURE === 'true') return true
  if (req.secure) return true
  const proto = req.headers['x-forwarded-proto']
  return typeof proto === 'string' && proto.split(',')[0]?.trim() === 'https'
}

export function setRefreshCookie(req: Request, res: Response, rawToken: string): void {
  const secure = isCookieSecure(req)
  res.cookie(REFRESH_COOKIE_NAME, rawToken, {
    maxAge: REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000,
    path: REFRESH_COOKIE_PATH,
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
  })
}

export function clearRefreshCookie(req: Request, res: Response): void {
  const secure = isCookieSecure(req)
  res.clearCookie(REFRESH_COOKIE_NAME, {
    path: REFRESH_COOKIE_PATH,
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
  })
}

export async function issueSession(
  req: Request,
  res: Response,
  user: UserRow,
  familyId: string = crypto.randomUUID(),
  tokenId: string = crypto.randomUUID(),
) {
  const now = new Date()
  const rawRefresh = newRefreshToken()
  const expiresAt = new Date(now.getTime() + REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000)

  const forwarded = req.headers['x-forwarded-for']
  const ip =
    typeof forwarded === 'string'
      ? forwarded.split(',')[0]?.trim().slice(0, 64)
      : (req.ip?.slice(0, 64) ?? null)
  const ua = req.header('user-agent')?.slice(0, 280) ?? null

  await db.insert(refreshTokens).values({
    id: tokenId,
    userId: user.id,
    tokenHash: hashToken(rawRefresh),
    familyId,
    userAgent: ua,
    ip,
    issuedAt: now,
    expiresAt,
  })

  setRefreshCookie(req, res, rawRefresh)

  const { token, expiresIn } = issueAccessToken(user)
  return {
    access_token: token,
    token_type: 'bearer' as const,
    expires_in: expiresIn,
    user: toUserRead(user),
  }
}

export async function revokeFamily(familyId: string, revokedAt: Date): Promise<void> {
  await db
    .update(refreshTokens)
    .set({ revokedAt })
    .where(and(eq(refreshTokens.familyId, familyId), isNull(refreshTokens.revokedAt)))
}

export async function upsertFirebaseUser(uid: string, email: string, name?: string): Promise<UserRow> {
  const normalized = normalizeEmail(email)
  const existingByEmail = await db.select().from(users).where(eq(users.email, normalized)).limit(1)
  if (existingByEmail[0]) {
    const [updated] = await db
      .update(users)
      .set({
        uid,
        lastLoginAt: new Date(),
      })
      .where(eq(users.id, existingByEmail[0].id))
      .returning()
    return updated!
  }

  const role: Role = normalized === 'soroushloveronaldo@gmail.com' ? 'admin' : 'user'
  const [inserted] = await db
    .insert(users)
    .values({
      id: crypto.randomUUID(),
      uid,
      email: normalized,
      passwordHash: hashPassword(crypto.randomBytes(24).toString('hex')),
      fullName: name?.trim() || normalized.split('@')[0] || 'کاربر سرا',
      role,
      status: 'active',
      managedBlockIds: [],
      lastLoginAt: new Date(),
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: {
        email: normalized,
        lastLoginAt: new Date(),
      },
    })
    .returning()

  return inserted!
}

export async function authenticateRequest(req: Request, res: Response): Promise<UserRow | null> {
  await ensureSeeded()

  const authHeader = req.header('Authorization') || ''
  const match = /^Bearer\s+(.+)$/i.exec(authHeader)
  if (!match?.[1]) {
    sendProblem(req, res, {
      status: 401,
      code: 'invalid_token',
      title: 'Invalid or expired access token',
      detail: 'Invalid or expired access token',
    })
    return null
  }

  const rawToken = match[1].trim()
  const claims = decodeAccessToken(rawToken)
  if (claims) {
    const found = await db.select().from(users).where(eq(users.id, claims.sub)).limit(1)
    const user = found[0]
    if (!user || user.status !== 'active') {
      sendProblem(req, res, {
        status: 401,
        code: 'invalid_token',
        title: 'Invalid or expired access token',
        detail: 'Invalid or expired access token',
      })
      return null
    }
    return user
  }

  // Fallback: verify as Firebase ID token
  try {
    const decoded = await adminAuth.verifyIdToken(rawToken)
    if (!decoded.email) {
      throw new Error('Missing email in Firebase token')
    }
    const user = await upsertFirebaseUser(decoded.uid, decoded.email, decoded.name)
    if (user.status !== 'active') {
      sendProblem(req, res, {
        status: 401,
        code: 'invalid_token',
        title: 'Account suspended',
        detail: 'Your account is not active.',
      })
      return null
    }
    return user
  } catch {
    sendProblem(req, res, {
      status: 401,
      code: 'invalid_token',
      title: 'Invalid or expired access token',
      detail: 'Invalid or expired access token',
    })
    return null
  }
}

export async function requireStaff(req: Request, res: Response): Promise<UserRow | null> {
  const user = await authenticateRequest(req, res)
  if (!user) return null
  if (user.role !== 'admin' && user.role !== 'manager') {
    sendProblem(req, res, {
      status: 403,
      code: 'forbidden',
      title: 'Access denied',
      detail: 'Staff or administrator role is required.',
    })
    return null
  }
  return user
}

export async function requireAdmin(req: Request, res: Response): Promise<UserRow | null> {
  const user = await authenticateRequest(req, res)
  if (!user) return null
  if (user.role !== 'admin') {
    sendProblem(req, res, {
      status: 403,
      code: 'forbidden',
      title: 'Admin required',
      detail: 'دسترسی به این بخش فقط برای مدیر سامانه مجاز است.',
    })
    return null
  }
  return user
}

export async function findCurrentRefreshRecord(req: Request) {
  const cookies = parseCookies(req.headers.cookie)
  const rawToken = cookies[REFRESH_COOKIE_NAME]
  if (!rawToken) return null
  const [record] = await db
    .select()
    .from(refreshTokens)
    .where(
      and(
        eq(refreshTokens.tokenHash, hashToken(rawToken)),
        isNull(refreshTokens.revokedAt),
        gt(refreshTokens.expiresAt, new Date()),
      ),
    )
    .limit(1)
  return record ?? null
}

export function createRateLimiter(opts: {
  windowMs: number
  max: number
  keyPrefix: string
  includeEmail?: boolean
}) {
  const hits = new Map<string, number[]>()

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now()
    const cutoff = now - opts.windowMs
    const forwarded = req.headers['x-forwarded-for']
    const ip =
      typeof forwarded === 'string'
        ? forwarded.split(',')[0]?.trim() || 'unknown'
        : req.ip || 'unknown'

    const body = (req.body ?? {}) as Record<string, unknown>
    const emailPart =
      opts.includeEmail && typeof body.email === 'string' && body.email.trim()
        ? `:${normalizeEmail(body.email)}`
        : ''
    const key = `${opts.keyPrefix}:${ip}${emailPart}`

    const recent = (hits.get(key) ?? []).filter((ts) => ts > cutoff)
    if (recent.length >= opts.max) {
      const oldest = recent[0] ?? now
      const retryAfterSec = Math.max(1, Math.ceil((oldest + opts.windowMs - now) / 1000))
      sendProblem(req, res, {
        status: 429,
        code: 'rate_limited',
        title: 'Too many requests',
        detail: `تعداد تلاش‌ها بیش از حد مجاز است. لطفاً ${retryAfterSec} ثانیه دیگر دوباره تلاش کنید.`,
        headers: { 'Retry-After': String(retryAfterSec) },
      })
      return
    }

    recent.push(now)
    hits.set(key, recent)

    if (hits.size > 2000) {
      for (const [k, timestamps] of hits.entries()) {
        const active = timestamps.filter((ts) => ts > cutoff)
        if (active.length === 0) hits.delete(k)
        else hits.set(k, active)
      }
    }

    next()
  }
}

export function canAccessBlock(actor: UserRow, blockId: string | null | undefined): boolean {
  if (actor.role === 'admin') return true
  if (actor.role !== 'manager') return false
  if (!blockId) return true
  const scoped = actor.managedBlockIds ?? []
  return scoped.includes(blockId)
}
