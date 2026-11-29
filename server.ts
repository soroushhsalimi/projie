import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import express, { type NextFunction, type Request, type Response } from 'express'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const PORT = Number(process.env.PORT || 3000)
const HOST = '0.0.0.0'
const APP_VERSION = '0.1.0'
const SECRET_KEY =
  process.env.SARA_SECRET_KEY || 'sara-dev-only-secret-change-me-0123456789abcdef'
const JWT_ISSUER = 'sara'
const ACCESS_TOKEN_MINUTES = clampInt(process.env.SARA_ACCESS_TOKEN_MINUTES, 15, 1, 60)
const REFRESH_TOKEN_DAYS = clampInt(process.env.SARA_REFRESH_TOKEN_DAYS, 30, 1, 90)
const REFRESH_COOKIE_NAME = process.env.SARA_REFRESH_COOKIE_NAME || 'sara_refresh'
const REFRESH_COOKIE_PATH = '/api/v1/auth'
const PROBLEM_BASE = 'https://sara.local/errors'

type Role = 'admin' | 'manager' | 'user'
type UserStatus = 'active' | 'pending_verification' | 'suspended' | 'deactivated'

interface UserRecord {
  id: string
  email: string
  passwordHash: string
  fullName: string
  phone: string | null
  role: Role
  status: UserStatus
  createdAt: string
  lastLoginAt: string | null
}

interface RefreshTokenRecord {
  id: string
  userId: string
  tokenHash: string
  familyId: string
  issuedAt: number
  expiresAt: number
  revokedAt: number | null
  replacedBy: string | null
}

interface FieldError {
  field: string
  message: string
  type: string
}

const MIN_PASSWORD_LENGTH = 10
const MAX_PASSWORD_LENGTH = 128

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

function clampInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const n = Number(raw)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(n)))
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex')
  const derived = crypto.scryptSync(password, salt, 64).toString('hex')
  return `scrypt:${salt}:${derived}`
}

function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':')
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false
  const [, salt, hex] = parts
  if (!salt || !hex) return false
  const expected = Buffer.from(hex, 'hex')
  const actual = crypto.scryptSync(password, salt, 64)
  if (expected.length !== actual.length) return false
  return crypto.timingSafeEqual(expected, actual)
}

const DUMMY_HASH = hashPassword('sara-timing-equalizer-not-a-real-password')

function validatePasswordPolicy(password: string, email: string): string | null {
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

function issueAccessToken(user: UserRecord): { token: string; expiresIn: number } {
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

function decodeAccessToken(token: string): { sub: string; role: string } | null {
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

function newRefreshToken(): string {
  return crypto.randomBytes(48).toString('base64url')
}

function hashRefreshToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex')
}

function parseCookies(header: string | undefined): Record<string, string> {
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

// In-memory store (pre-seeded with demo accounts matching apps/api/src/sara_api/db/seed.py)
const usersById = new Map<string, UserRecord>()
const usersByEmail = new Map<string, UserRecord>()
const refreshTokensByHash = new Map<string, RefreshTokenRecord>()

function seedDemoAccounts(): void {
  const demos: Array<[string, string, string, Role]> = [
    ['resident@sara.ir', 'Resident12345!', 'سارا محمدی', 'user'],
    ['manager@sara.ir', 'Manager12345!', 'رضا کریمی', 'manager'],
    ['admin@sara.ir', 'Admin12345!', 'مدیر سامانه', 'admin'],
  ]
  const now = new Date().toISOString()
  for (const [email, password, fullName, role] of demos) {
    const normalized = normalizeEmail(email)
    if (usersByEmail.has(normalized)) continue
    const user: UserRecord = {
      id: crypto.randomUUID(),
      email: normalized,
      passwordHash: hashPassword(password),
      fullName,
      phone: null,
      role,
      status: 'active',
      createdAt: now,
      lastLoginAt: null,
    }
    usersById.set(user.id, user)
    usersByEmail.set(normalized, user)
  }
}

seedDemoAccounts()

function toUserRead(user: UserRecord) {
  return {
    id: user.id,
    email: user.email,
    full_name: user.fullName,
    phone: user.phone,
    role: user.role,
    status: user.status,
    created_at: user.createdAt,
  }
}

function sendProblem(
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

function setRefreshCookie(req: Request, res: Response, rawToken: string): void {
  const secure = isCookieSecure(req)
  res.cookie(REFRESH_COOKIE_NAME, rawToken, {
    maxAge: REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000,
    path: REFRESH_COOKIE_PATH,
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
  })
}

function clearRefreshCookie(req: Request, res: Response): void {
  const secure = isCookieSecure(req)
  res.clearCookie(REFRESH_COOKIE_NAME, {
    path: REFRESH_COOKIE_PATH,
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
  })
}

function issueSession(req: Request, res: Response, user: UserRecord, familyId = crypto.randomUUID()) {
  const now = Date.now()
  const rawRefresh = newRefreshToken()
  const record: RefreshTokenRecord = {
    id: crypto.randomUUID(),
    userId: user.id,
    tokenHash: hashRefreshToken(rawRefresh),
    familyId,
    issuedAt: now,
    expiresAt: now + REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000,
    revokedAt: null,
    replacedBy: null,
  }
  refreshTokensByHash.set(record.tokenHash, record)
  setRefreshCookie(req, res, rawRefresh)

  const { token, expiresIn } = issueAccessToken(user)
  return {
    access_token: token,
    token_type: 'bearer' as const,
    expires_in: expiresIn,
    user: toUserRead(user),
  }
}

function revokeFamily(familyId: string, revokedAt: number): void {
  for (const token of refreshTokensByHash.values()) {
    if (token.familyId === familyId && token.revokedAt === null) {
      token.revokedAt = revokedAt
    }
  }
}

async function startServer(): Promise<void> {
  const app = express()
  app.set('trust proxy', true)
  app.use(express.json())

  app.use((req: Request, res: Response, next: NextFunction) => {
    const requestId = req.header('X-Request-ID') || crypto.randomUUID().replace(/-/g, '')
    res.setHeader('X-Request-ID', requestId)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    next()
  })

  // Health probes
  app.get('/health/live', (_req, res) => {
    res.json({ status: 'ok', version: APP_VERSION })
  })

  app.get('/health/ready', (_req, res) => {
    res.json({ status: 'ok', database: 'ok', version: APP_VERSION })
  })

  // Auth routes (/api/v1/auth/*)
  app.post('/api/v1/auth/register', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>
    const errors: FieldError[] = []

    const rawName = typeof body.full_name === 'string' ? body.full_name.replace(/\s+/g, ' ').trim() : ''
    if (rawName.length < 3 || rawName.length > 120) {
      errors.push({
        field: 'full_name',
        message: 'Full name must be between 3 and 120 characters.',
        type: 'value_error',
      })
    }

    const rawEmail = typeof body.email === 'string' ? body.email.trim() : ''
    if (!isValidEmail(rawEmail)) {
      errors.push({
        field: 'email',
        message: 'Value is not a valid email address.',
        type: 'value_error',
      })
    }

    let cleanedPhone: string | null = null
    if (body.phone !== undefined && body.phone !== null) {
      if (typeof body.phone !== 'string') {
        errors.push({ field: 'phone', message: 'Invalid phone number.', type: 'value_error' })
      } else {
        const trimmed = body.phone.trim()
        if (trimmed.length > 0) {
          const digits = trimmed.replace(/[\s-]/g, '').replace(/^\+/, '')
          if (!/^\d{7,15}$/.test(digits) || trimmed.length > 20) {
            errors.push({
              field: 'phone',
              message: 'Phone must contain 7 to 15 digits.',
              type: 'value_error',
            })
          } else {
            cleanedPhone = trimmed
          }
        }
      }
    }

    const password = typeof body.password === 'string' ? body.password : ''
    const passwordIssue = validatePasswordPolicy(password, rawEmail)
    if (passwordIssue) {
      errors.push({
        field: 'password',
        message: passwordIssue,
        type: 'value_error',
      })
    }

    if (errors.length > 0) {
      sendProblem(req, res, {
        status: 422,
        code: 'validation_error',
        title: 'Request validation failed',
        detail: 'One or more fields are invalid.',
        errors,
      })
      return
    }

    const normalizedEmail = normalizeEmail(rawEmail)
    if (usersByEmail.has(normalizedEmail)) {
      sendProblem(req, res, {
        status: 409,
        code: 'email_already_registered',
        title: 'Email already registered',
        detail: 'An account with this email already exists.',
      })
      return
    }

    const user: UserRecord = {
      id: crypto.randomUUID(),
      email: normalizedEmail,
      passwordHash: hashPassword(password),
      fullName: rawName,
      phone: cleanedPhone,
      role: 'user',
      status: 'active',
      createdAt: new Date().toISOString(),
      lastLoginAt: null,
    }
    usersById.set(user.id, user)
    usersByEmail.set(normalizedEmail, user)

    const payload = issueSession(req, res, user)
    res.status(201).json(payload)
  })

  app.post('/api/v1/auth/login', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>
    const errors: FieldError[] = []

    const rawEmail = typeof body.email === 'string' ? body.email.trim() : ''
    if (!isValidEmail(rawEmail)) {
      errors.push({
        field: 'email',
        message: 'Value is not a valid email address.',
        type: 'value_error',
      })
    }

    const password = typeof body.password === 'string' ? body.password : ''
    if (password.length < 1 || password.length > MAX_PASSWORD_LENGTH) {
      errors.push({
        field: 'password',
        message: 'Password is required.',
        type: 'value_error',
      })
    }

    if (errors.length > 0) {
      sendProblem(req, res, {
        status: 422,
        code: 'validation_error',
        title: 'Request validation failed',
        detail: 'One or more fields are invalid.',
        errors,
      })
      return
    }

    const user = usersByEmail.get(normalizeEmail(rawEmail))
    if (!user) {
      verifyPassword(password, DUMMY_HASH)
      sendProblem(req, res, {
        status: 401,
        code: 'invalid_credentials',
        title: 'Invalid email or password',
        detail: 'Invalid email or password',
      })
      return
    }

    if (!verifyPassword(password, user.passwordHash) || user.status !== 'active') {
      sendProblem(req, res, {
        status: 401,
        code: 'invalid_credentials',
        title: 'Invalid email or password',
        detail: 'Invalid email or password',
      })
      return
    }

    user.lastLoginAt = new Date().toISOString()
    const payload = issueSession(req, res, user)
    res.status(200).json(payload)
  })

  app.post('/api/v1/auth/refresh', (req, res) => {
    const cookies = parseCookies(req.headers.cookie)
    const rawToken = cookies[REFRESH_COOKIE_NAME]
    if (!rawToken) {
      sendProblem(req, res, {
        status: 401,
        code: 'invalid_session',
        title: 'Invalid or expired session',
        detail: 'Invalid or expired session',
      })
      return
    }

    const record = refreshTokensByHash.get(hashRefreshToken(rawToken))
    const now = Date.now()

    if (!record) {
      sendProblem(req, res, {
        status: 401,
        code: 'invalid_session',
        title: 'Invalid or expired session',
        detail: 'Invalid or expired session',
      })
      return
    }

    if (record.revokedAt !== null) {
      revokeFamily(record.familyId, now)
      sendProblem(req, res, {
        status: 401,
        code: 'invalid_session',
        title: 'Invalid or expired session',
        detail: 'Session has been revoked. Please sign in again.',
      })
      return
    }

    if (record.expiresAt <= now) {
      sendProblem(req, res, {
        status: 401,
        code: 'invalid_session',
        title: 'Invalid or expired session',
        detail: 'Session has expired. Please sign in again.',
      })
      return
    }

    const user = usersById.get(record.userId)
    if (!user || user.status !== 'active') {
      revokeFamily(record.familyId, now)
      sendProblem(req, res, {
        status: 401,
        code: 'invalid_session',
        title: 'Invalid or expired session',
        detail: 'Invalid or expired session',
      })
      return
    }

    const newRaw = newRefreshToken()
    const newRecord: RefreshTokenRecord = {
      id: crypto.randomUUID(),
      userId: user.id,
      tokenHash: hashRefreshToken(newRaw),
      familyId: record.familyId,
      issuedAt: now,
      expiresAt: now + REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000,
      revokedAt: null,
      replacedBy: null,
    }
    record.revokedAt = now
    record.replacedBy = newRecord.id
    refreshTokensByHash.set(newRecord.tokenHash, newRecord)
    setRefreshCookie(req, res, newRaw)

    const { token, expiresIn } = issueAccessToken(user)
    res.status(200).json({
      access_token: token,
      token_type: 'bearer',
      expires_in: expiresIn,
      user: toUserRead(user),
    })
  })

  app.post('/api/v1/auth/logout', (req, res) => {
    const cookies = parseCookies(req.headers.cookie)
    const rawToken = cookies[REFRESH_COOKIE_NAME]
    if (rawToken) {
      const record = refreshTokensByHash.get(hashRefreshToken(rawToken))
      if (record && record.revokedAt === null) {
        revokeFamily(record.familyId, Date.now())
      }
    }
    clearRefreshCookie(req, res)
    res.status(204).end()
  })

  app.get('/api/v1/auth/me', (req, res) => {
    const authHeader = req.header('Authorization') || ''
    const match = /^Bearer\s+(.+)$/i.exec(authHeader)
    if (!match?.[1]) {
      sendProblem(req, res, {
        status: 401,
        code: 'invalid_token',
        title: 'Invalid or expired access token',
        detail: 'Invalid or expired access token',
      })
      return
    }
    const claims = decodeAccessToken(match[1].trim())
    if (!claims) {
      sendProblem(req, res, {
        status: 401,
        code: 'invalid_token',
        title: 'Invalid or expired access token',
        detail: 'Invalid or expired access token',
      })
      return
    }
    const user = usersById.get(claims.sub)
    if (!user || user.status !== 'active') {
      sendProblem(req, res, {
        status: 401,
        code: 'invalid_token',
        title: 'Invalid or expired access token',
        detail: 'Invalid or expired access token',
      })
      return
    }
    res.status(200).json(toUserRead(user))
  })

  // Unmatched /api/* routes return RFC 9457 404
  app.use('/api', (req, res) => {
    sendProblem(req, res, {
      status: 404,
      code: 'not_found',
      title: 'Resource not found',
      detail: 'Not found',
    })
  })

  // Frontend serving (Vite dev middleware in dev, static dist in production)
  const webRoot = path.resolve(__dirname, 'apps/web')
  const distDir = path.resolve(webRoot, 'dist')

  if (process.env.NODE_ENV === 'production' && fs.existsSync(distDir)) {
    app.use(express.static(distDir))
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'))
    })
  } else {
    const { createServer: createViteServer } = await import('vite')
    const vite = await createViteServer({
      root: webRoot,
      configFile: path.resolve(webRoot, 'vite.config.ts'),
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    })
    app.use(vite.middlewares)
  }

  app.listen(PORT, HOST, () => {
    console.log(`SARA server listening on http://${HOST}:${PORT}`)
  })
}

startServer().catch((err) => {
  console.error('Failed to start SARA server:', err)
  process.exit(1)
})
