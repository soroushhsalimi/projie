import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { and, desc, eq, gt, isNull, ne, or, sql } from 'drizzle-orm'
import express, { type NextFunction, type Request, type Response } from 'express'

import { db } from './src/db/index.ts'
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
} from './src/db/schema.ts'
import { ensureSeeded, hashPassword } from './src/db/seed.ts'
import { adminAuth } from './src/lib/firebase-admin.ts'
import {
  authenticateRequest,
  canAccessBlock,
  clearRefreshCookie,
  createRateLimiter,
  DUMMY_HASH,
  findCurrentRefreshRecord,
  hashToken,
  issueSession,
  isValidEmail,
  MAX_PASSWORD_LENGTH,
  normalizeEmail,
  parseCookies,
  REFRESH_COOKIE_NAME,
  requireAdmin,
  requireStaff,
  revokeFamily,
  sendProblem,
  toUserRead,
  upsertFirebaseUser,
  validatePasswordPolicy,
  verifyPassword,
  type FieldError,
} from './src/server/auth.ts'
import {
  addAudit,
  buildAdminOverview,
  enrichRequestRows,
  expireStaleReservationsNow,
  pushNotification,
  sanitizeCsvCell,
} from './src/server/helpers.ts'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

function readCliFlag(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag)
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1]
  }
  const prefixed = process.argv.find((arg) => arg.startsWith(`${flag}=`))
  return prefixed ? prefixed.slice(flag.length + 1) : undefined
}

const PORT = Number(process.env.PORT || readCliFlag('--port') || 3000)
const HOST = readCliFlag('--host') || '0.0.0.0'
const APP_VERSION = '0.2.0'

export interface CreateApiAppOptions {
  includeFrontend?: boolean
  enableRateLimit?: boolean
}

export async function createApiApp(options: CreateApiAppOptions = {}): Promise<express.Express> {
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

  // Health probes (liveness touches no DB; readiness runs trivial SQL query)
  app.get('/health/live', (_req, res) => {
    res.json({ status: 'ok', version: APP_VERSION })
  })

  app.get('/health/ready', async (req, res) => {
    try {
      await db.execute(sql`SELECT 1`)
      res.json({ status: 'ok', database: 'ok', version: APP_VERSION })
    } catch {
      sendProblem(req, res, {
        status: 503,
        code: 'not_ready',
        title: 'Service not ready',
        detail: 'Database is unreachable.',
      })
    }
  })

  // -------------------------------------------------------------------------
  // Auth routes (/api/v1/auth/*)
  // -------------------------------------------------------------------------

  const passThrough: express.RequestHandler = (_req, _res, next) => next()
  const useRateLimit = options.enableRateLimit !== false

  const registerLimiter = useRateLimit
    ? createRateLimiter({
        windowMs: 10 * 60 * 1000,
        max: 8,
        keyPrefix: 'register',
      })
    : passThrough
  const loginLimiter = useRateLimit
    ? createRateLimiter({
        windowMs: 5 * 60 * 1000,
        max: 10,
        keyPrefix: 'login',
        includeEmail: true,
      })
    : passThrough
  const forgotLimiter = useRateLimit
    ? createRateLimiter({
        windowMs: 10 * 60 * 1000,
        max: 5,
        keyPrefix: 'forgot',
        includeEmail: true,
      })
    : passThrough

  app.post('/api/v1/auth/register', registerLimiter, async (req, res) => {
    try {
      await ensureSeeded()
      const body = (req.body ?? {}) as Record<string, unknown>
      const errors: FieldError[] = []

      const rawName =
        typeof body.full_name === 'string' ? body.full_name.replace(/\s+/g, ' ').trim() : ''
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
      const existing = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1)
      if (existing[0]) {
        sendProblem(req, res, {
          status: 409,
          code: 'email_already_registered',
          title: 'Email already registered',
          detail: 'An account with this email already exists.',
        })
        return
      }

      const [user] = await db
        .insert(users)
        .values({
          id: crypto.randomUUID(),
          email: normalizedEmail,
          passwordHash: hashPassword(password),
          fullName: rawName,
          phone: cleanedPhone,
          role: 'user',
          status: 'active',
          managedBlockIds: [],
        })
        .returning()

      const payload = await issueSession(req, res, user!)
      res.status(201).json(payload)
    } catch (err) {
      console.error('Register error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'Unable to complete registration right now.',
      })
    }
  })

  app.post('/api/v1/auth/login', loginLimiter, async (req, res) => {
    try {
      await ensureSeeded()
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

      const found = await db
        .select()
        .from(users)
        .where(eq(users.email, normalizeEmail(rawEmail)))
        .limit(1)
      const user = found[0]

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

      await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id))
      const payload = await issueSession(req, res, user)
      res.status(200).json(payload)
    } catch (err) {
      console.error('Login error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'Unable to sign in right now.',
      })
    }
  })

  app.post('/api/v1/auth/refresh', async (req, res) => {
    try {
      await ensureSeeded()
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

      const found = await db
        .select()
        .from(refreshTokens)
        .where(eq(refreshTokens.tokenHash, hashToken(rawToken)))
        .limit(1)
      const record = found[0]
      const now = new Date()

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
        await revokeFamily(record.familyId, now)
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

      const userRows = await db.select().from(users).where(eq(users.id, record.userId)).limit(1)
      const user = userRows[0]
      if (!user || user.status !== 'active') {
        await revokeFamily(record.familyId, now)
        sendProblem(req, res, {
          status: 401,
          code: 'invalid_session',
          title: 'Invalid or expired session',
          detail: 'Invalid or expired session',
        })
        return
      }

      const newId = crypto.randomUUID()
      await db
        .update(refreshTokens)
        .set({ revokedAt: now, replacedBy: newId })
        .where(eq(refreshTokens.id, record.id))

      const payload = await issueSession(req, res, user, record.familyId, newId)
      res.status(200).json(payload)
    } catch (err) {
      console.error('Refresh error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'Unable to refresh session.',
      })
    }
  })

  app.post('/api/v1/auth/logout', async (req, res) => {
    try {
      const cookies = parseCookies(req.headers.cookie)
      const rawToken = cookies[REFRESH_COOKIE_NAME]
      if (rawToken) {
        const found = await db
          .select()
          .from(refreshTokens)
          .where(eq(refreshTokens.tokenHash, hashToken(rawToken)))
          .limit(1)
        const record = found[0]
        if (record && record.revokedAt === null) {
          await revokeFamily(record.familyId, new Date())
        }
      }
    } catch (err) {
      console.error('Logout error:', err)
    }
    clearRefreshCookie(req, res)
    res.status(204).end()
  })

  app.get('/api/v1/auth/me', async (req, res) => {
    const user = await authenticateRequest(req, res)
    if (!user) return
    res.status(200).json(toUserRead(user))
  })

  app.post('/api/v1/auth/firebase', async (req, res) => {
    try {
      await ensureSeeded()
      const body = (req.body ?? {}) as Record<string, unknown>
      const authHeader = req.header('Authorization') || ''
      const headerMatch = /^Bearer\s+(.+)$/i.exec(authHeader)
      const idToken =
        typeof body.id_token === 'string' && body.id_token.trim()
          ? body.id_token.trim()
          : (headerMatch?.[1]?.trim() ?? '')

      if (!idToken) {
        sendProblem(req, res, {
          status: 422,
          code: 'validation_error',
          title: 'Validation failed',
          detail: 'توکن احراز هویت گوگل الزامی است.',
        })
        return
      }

      const decoded = await adminAuth.verifyIdToken(idToken)
      if (!decoded.email) {
        sendProblem(req, res, {
          status: 422,
          code: 'missing_email',
          title: 'Missing email',
          detail: 'حساب گوگل باید دارای ایمیل معتبر باشد.',
        })
        return
      }

      const user = await upsertFirebaseUser(decoded.uid, decoded.email, decoded.name)
      if (user.status !== 'active') {
        sendProblem(req, res, {
          status: 403,
          code: 'account_suspended',
          title: 'Account suspended',
          detail: 'حساب کاربری شما غیرفعال یا معلق است.',
        })
        return
      }

      const payload = await issueSession(req, res, user)
      res.status(200).json(payload)
    } catch (err) {
      console.error('Firebase auth error:', err)
      sendProblem(req, res, {
        status: 401,
        code: 'invalid_token',
        title: 'Invalid Firebase token',
        detail: 'تأیید ورود با گوگل انجام نشد. لطفاً دوباره تلاش کنید.',
      })
    }
  })

  app.post('/api/v1/auth/forgot-password', forgotLimiter, async (req, res) => {
    try {
      await ensureSeeded()
      const body = (req.body ?? {}) as Record<string, unknown>
      const rawEmail = typeof body.email === 'string' ? body.email.trim() : ''
      if (!isValidEmail(rawEmail)) {
        sendProblem(req, res, {
          status: 422,
          code: 'validation_error',
          title: 'Request validation failed',
          detail: 'لطفاً یک ایمیل معتبر وارد کنید.',
          errors: [{ field: 'email', message: 'Value is not a valid email address.', type: 'value_error' }],
        })
        return
      }

      const normalized = normalizeEmail(rawEmail)
      const found = await db.select().from(users).where(eq(users.email, normalized)).limit(1)
      const user = found[0]
      let devResetToken: string | undefined

      if (user && user.status === 'active') {
        const rawToken = crypto.randomBytes(24).toString('base64url')
        const expiresAt = new Date(Date.now() + 30 * 60 * 1000)
        await db.insert(passwordResetTokens).values({
          id: crypto.randomUUID(),
          userId: user.id,
          tokenHash: hashToken(rawToken),
          expiresAt,
        })
        if (process.env.NODE_ENV !== 'production') {
          devResetToken = rawToken
        }
      }

      res.status(200).json({
        message: 'اگر حساب کاربری با این ایمیل ثبت شده باشد، کد بازیابی رمز عبور صادر شد.',
        ...(devResetToken ? { dev_reset_token: devResetToken } : {}),
      })
    } catch (err) {
      console.error('Forgot password error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'درخواست بازیابی رمز عبور با خطا مواجه شد.',
      })
    }
  })

  app.post('/api/v1/auth/reset-password', async (req, res) => {
    try {
      await ensureSeeded()
      const body = (req.body ?? {}) as Record<string, unknown>
      const rawToken = typeof body.token === 'string' ? body.token.trim() : ''
      const newPassword = typeof body.new_password === 'string' ? body.new_password : ''

      if (!rawToken) {
        sendProblem(req, res, {
          status: 422,
          code: 'validation_error',
          title: 'Validation failed',
          detail: 'کد بازیابی الزامی است.',
        })
        return
      }

      const now = new Date()
      const [tokenRow] = await db
        .select()
        .from(passwordResetTokens)
        .where(
          and(
            eq(passwordResetTokens.tokenHash, hashToken(rawToken)),
            isNull(passwordResetTokens.usedAt),
            gt(passwordResetTokens.expiresAt, now),
          ),
        )
        .limit(1)

      if (!tokenRow) {
        sendProblem(req, res, {
          status: 400,
          code: 'invalid_reset_token',
          title: 'Invalid or expired token',
          detail: 'کد بازیابی معتبر نیست یا منقضی شده است.',
        })
        return
      }

      const [user] = await db.select().from(users).where(eq(users.id, tokenRow.userId)).limit(1)
      if (!user || user.status !== 'active') {
        sendProblem(req, res, {
          status: 400,
          code: 'invalid_reset_token',
          title: 'Invalid or expired token',
          detail: 'حساب کاربری معتبر نیست.',
        })
        return
      }

      const policyError = validatePasswordPolicy(newPassword, user.email)
      if (policyError) {
        sendProblem(req, res, {
          status: 422,
          code: 'validation_error',
          title: 'Validation failed',
          detail: policyError,
          errors: [{ field: 'new_password', message: policyError, type: 'value_error' }],
        })
        return
      }

      await db.transaction(async (tx) => {
        await tx
          .update(users)
          .set({ passwordHash: hashPassword(newPassword) })
          .where(eq(users.id, user.id))
        await tx
          .update(passwordResetTokens)
          .set({ usedAt: now })
          .where(eq(passwordResetTokens.id, tokenRow.id))
        await tx
          .update(refreshTokens)
          .set({ revokedAt: now })
          .where(and(eq(refreshTokens.userId, user.id), isNull(refreshTokens.revokedAt)))
      })

      await addAudit(user, 'user.password_reset', 'user', user.id, `بازنشانی رمز عبور حساب ${user.email}`)
      clearRefreshCookie(req, res)
      res.status(200).json({ message: 'رمز عبور با موفقیت تغییر یافت. اکنون می‌توانید وارد شوید.' })
    } catch (err) {
      console.error('Reset password error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'تغییر رمز عبور انجام نشد.',
      })
    }
  })

  app.get('/api/v1/auth/sessions', async (req, res) => {
    const user = await authenticateRequest(req, res)
    if (!user) return
    try {
      const currentRecord = await findCurrentRefreshRecord(req)
      const now = new Date()
      const rows = await db
        .select()
        .from(refreshTokens)
        .where(
          and(
            eq(refreshTokens.userId, user.id),
            isNull(refreshTokens.revokedAt),
            gt(refreshTokens.expiresAt, now),
          ),
        )
        .orderBy(desc(refreshTokens.issuedAt))

      res.json({
        items: rows.map((r) => ({
          id: r.id,
          user_agent: r.userAgent ?? 'مرورگر نامشخص',
          ip: r.ip ?? '—',
          issued_at: r.issuedAt.toISOString(),
          expires_at: r.expiresAt.toISOString(),
          is_current: currentRecord ? r.familyId === currentRecord.familyId : false,
        })),
      })
    } catch (err) {
      console.error('List sessions error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'دریافت فهرست نشست‌های فعال با خطا مواجه شد.',
      })
    }
  })

  app.post('/api/v1/auth/sessions/revoke-others', async (req, res) => {
    const user = await authenticateRequest(req, res)
    if (!user) return
    try {
      const currentRecord = await findCurrentRefreshRecord(req)
      const now = new Date()
      if (currentRecord) {
        await db
          .update(refreshTokens)
          .set({ revokedAt: now })
          .where(
            and(
              eq(refreshTokens.userId, user.id),
              isNull(refreshTokens.revokedAt),
              ne(refreshTokens.familyId, currentRecord.familyId),
            ),
          )
      } else {
        await db
          .update(refreshTokens)
          .set({ revokedAt: now })
          .where(and(eq(refreshTokens.userId, user.id), isNull(refreshTokens.revokedAt)))
      }
      res.json({ message: 'سایر نشست‌های فعال با موفقیت خاتمه یافتند.' })
    } catch (err) {
      console.error('Revoke other sessions error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'بستن سایر نشست‌ها انجام نشد.',
      })
    }
  })

  app.delete('/api/v1/auth/sessions/:id', async (req, res) => {
    const user = await authenticateRequest(req, res)
    if (!user) return
    try {
      const sessionId = String(req.params.id || '')
      const [row] = await db
        .select()
        .from(refreshTokens)
        .where(and(eq(refreshTokens.id, sessionId), eq(refreshTokens.userId, user.id)))
        .limit(1)
      if (!row) {
        sendProblem(req, res, {
          status: 404,
          code: 'not_found',
          title: 'Session not found',
          detail: 'نشست مورد نظر یافت نشد.',
        })
        return
      }
      await revokeFamily(row.familyId, new Date())
      res.status(204).end()
    } catch (err) {
      console.error('Revoke session error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'لغو نشست انجام نشد.',
      })
    }
  })

  app.patch('/api/v1/auth/profile', async (req, res) => {
    const user = await authenticateRequest(req, res)
    if (!user) return
    try {
      const body = (req.body ?? {}) as Record<string, unknown>
      const errors: FieldError[] = []

      const fullName =
        typeof body.full_name === 'string'
          ? body.full_name.replace(/\s+/g, ' ').trim()
          : user.fullName
      if (fullName.length < 3 || fullName.length > 120) {
        errors.push({
          field: 'full_name',
          message: 'نام کامل باید بین ۳ تا ۱۲۰ کاراکتر باشد.',
          type: 'value_error',
        })
      }

      let phone = user.phone
      if (body.phone !== undefined) {
        if (body.phone === null || body.phone === '') {
          phone = null
        } else if (typeof body.phone === 'string') {
          const trimmed = body.phone.trim()
          const digits = trimmed.replace(/[\s-]/g, '').replace(/^\+/, '')
          if (!/^\d{7,15}$/.test(digits) || trimmed.length > 20) {
            errors.push({
              field: 'phone',
              message: 'شماره تماس باید بین ۷ تا ۱۵ رقم معتبر باشد.',
              type: 'value_error',
            })
          } else {
            phone = trimmed
          }
        }
      }

      if (errors.length > 0) {
        sendProblem(req, res, {
          status: 422,
          code: 'validation_error',
          title: 'Validation failed',
          detail: 'اطلاعات پروفایل معتبر نیست.',
          errors,
        })
        return
      }

      const [updated] = await db
        .update(users)
        .set({ fullName, phone })
        .where(eq(users.id, user.id))
        .returning()

      await addAudit(user, 'user.profile_updated', 'user', user.id, `به‌روزرسانی پروفایل ${fullName}`)
      res.json(toUserRead(updated!))
    } catch (err) {
      console.error('Update profile error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'ذخیره اطلاعات پروفایل انجام نشد.',
      })
    }
  })

  app.post('/api/v1/auth/change-password', async (req, res) => {
    const user = await authenticateRequest(req, res)
    if (!user) return
    try {
      const body = (req.body ?? {}) as Record<string, unknown>
      const currentPassword = typeof body.current_password === 'string' ? body.current_password : ''
      const newPassword = typeof body.new_password === 'string' ? body.new_password : ''

      if (!user.uid && !verifyPassword(currentPassword, user.passwordHash)) {
        sendProblem(req, res, {
          status: 401,
          code: 'invalid_credentials',
          title: 'Current password mismatch',
          detail: 'رمز عبور فعلی درست نیست.',
        })
        return
      }
      if (user.uid && currentPassword && !verifyPassword(currentPassword, user.passwordHash)) {
        sendProblem(req, res, {
          status: 401,
          code: 'invalid_credentials',
          title: 'Current password mismatch',
          detail: 'رمز عبور فعلی درست نیست.',
        })
        return
      }

      const policyError = validatePasswordPolicy(newPassword, user.email)
      if (policyError) {
        sendProblem(req, res, {
          status: 422,
          code: 'validation_error',
          title: 'Validation failed',
          detail: policyError,
          errors: [{ field: 'new_password', message: policyError, type: 'value_error' }],
        })
        return
      }

      const now = new Date()
      const currentRecord = await findCurrentRefreshRecord(req)

      await db.transaction(async (tx) => {
        await tx
          .update(users)
          .set({ passwordHash: hashPassword(newPassword) })
          .where(eq(users.id, user.id))

        if (currentRecord) {
          await tx
            .update(refreshTokens)
            .set({ revokedAt: now })
            .where(
              and(
                eq(refreshTokens.userId, user.id),
                isNull(refreshTokens.revokedAt),
                ne(refreshTokens.familyId, currentRecord.familyId),
              ),
            )
        }
      })

      await addAudit(user, 'user.password_changed', 'user', user.id, `تغییر رمز عبور توسط ${user.email}`)
      res.json({ message: 'رمز عبور با موفقیت تغییر یافت و سایر نشست‌ها بسته شدند.' })
    } catch (err) {
      console.error('Change password error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'تغییر رمز عبور انجام نشد.',
      })
    }
  })

  // -------------------------------------------------------------------------
  // Resident Catalog & Request Portal (/api/v1/catalog/*, /api/v1/resident/*)
  // -------------------------------------------------------------------------

  app.get('/api/v1/catalog/rooms', async (req, res) => {
    const user = await authenticateRequest(req, res)
    if (!user) return
    try {
      const blockId = typeof req.query.block_id === 'string' ? req.query.block_id.trim() : 'all'
      const genderPolicy =
        typeof req.query.gender_policy === 'string' ? req.query.gender_policy.trim() : 'all'
      const maxFeeRaw = typeof req.query.max_fee === 'string' ? Number(req.query.max_fee) : NaN
      const onlyAvailable = req.query.only_available === 'true'

      const [allBlocks, allRooms, allBeds] = await Promise.all([
        db.select().from(blocks).where(eq(blocks.archived, false)),
        db.select().from(rooms).where(eq(rooms.outOfService, false)),
        db.select().from(beds),
      ])

      const activeBlockMap = new Map(allBlocks.map((b) => [b.id, b]))
      const catalogRooms = allRooms
        .filter((room) => {
          const block = activeBlockMap.get(room.blockId)
          if (!block) return false
          if (blockId !== 'all' && room.blockId !== blockId) return false
          if (genderPolicy !== 'all' && block.genderPolicy !== genderPolicy) return false
          if (Number.isFinite(maxFeeRaw) && maxFeeRaw > 0 && room.monthlyFeeToman > maxFeeRaw) {
            return false
          }
          return true
        })
        .map((room) => {
          const block = activeBlockMap.get(room.blockId)!
          const rBeds = allBeds.filter((b) => b.roomId === room.id)
          const availableCount = rBeds.filter((b) => b.status === 'available').length
          return {
            id: room.id,
            block_id: room.blockId,
            block_name: block.name,
            block_code: block.code,
            gender_policy: block.genderPolicy,
            room_number: room.roomNumber,
            floor: room.floor,
            monthly_fee_toman: room.monthlyFeeToman,
            notes: room.notes,
            capacity: rBeds.length,
            available_count: availableCount,
          }
        })
        .filter((room) => (!onlyAvailable ? true : room.available_count > 0))

      res.json({
        blocks: allBlocks.map((b) => ({
          id: b.id,
          name: b.name,
          code: b.code,
          gender_policy: b.genderPolicy,
          supervisor_name: b.supervisorName,
          floors: b.floors,
          rules: b.rules,
        })),
        rooms: catalogRooms,
      })
    } catch (err) {
      console.error('Catalog error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'دریافت کاتالوگ خوابگاه‌ها با خطا مواجه شد.',
      })
    }
  })

  app.get('/api/v1/resident/requests', async (req, res) => {
    const user = await authenticateRequest(req, res)
    if (!user) return
    try {
      const [myRequests, allBeds, allRooms, allBlocks] = await Promise.all([
        db
          .select()
          .from(requests)
          .where(or(eq(requests.applicantUserId, user.id), eq(requests.applicantEmail, user.email)))
          .orderBy(desc(requests.updatedAt)),
        db.select().from(beds),
        db.select().from(rooms),
        db.select().from(blocks),
      ])

      const activeBed = allBeds.find(
        (b) => b.occupantUserId === user.id && (b.status === 'occupied' || b.status === 'reserved'),
      )
      const activeRoom = activeBed ? allRooms.find((r) => r.id === activeBed.roomId) : undefined
      const activeBlock = activeRoom ? allBlocks.find((bl) => bl.id === activeRoom.blockId) : undefined

      res.json({
        items: enrichRequestRows(myRequests, allBeds, allRooms, allBlocks),
        active_allocation:
          activeBed && activeRoom && activeBlock
            ? {
                bed_id: activeBed.id,
                bed_label: activeBed.label,
                bed_status: activeBed.status,
                room_number: activeRoom.roomNumber,
                floor: activeRoom.floor,
                monthly_fee_toman: activeRoom.monthlyFeeToman,
                block_id: activeBlock.id,
                block_name: activeBlock.name,
                block_code: activeBlock.code,
                request_id: activeBed.requestId,
              }
            : null,
      })
    } catch (err) {
      console.error('Resident requests error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'دریافت درخواست‌های شما با خطا مواجه شد.',
      })
    }
  })

  app.post('/api/v1/resident/requests', async (req, res) => {
    const user = await authenticateRequest(req, res)
    if (!user) return
    try {
      const body = (req.body ?? {}) as Record<string, unknown>
      const errors: FieldError[] = []

      const blockId = typeof body.preferred_block_id === 'string' ? body.preferred_block_id.trim() : ''
      const nationalCode = typeof body.national_code === 'string' ? body.national_code.trim() : ''
      const universityOrOrg =
        typeof body.university_or_org === 'string' ? body.university_or_org.trim() : ''
      const phone =
        typeof body.phone === 'string' && body.phone.trim() ? body.phone.trim() : (user.phone ?? '')
      const note = typeof body.note === 'string' ? body.note.trim() : ''
      const desiredMonths = Number(body.desired_months ?? 4)
      const mode = body.mode === 'draft' ? 'draft' : 'submit'

      const [blockRow] = await db
        .select()
        .from(blocks)
        .where(and(eq(blocks.id, blockId), eq(blocks.archived, false)))
        .limit(1)
      if (!blockRow) {
        errors.push({
          field: 'preferred_block_id',
          message: 'لطفاً یک بلوک فعال انتخاب کنید.',
          type: 'value_error',
        })
      }
      if (nationalCode.length < 6 || nationalCode.length > 20) {
        errors.push({
          field: 'national_code',
          message: 'کد ملی / شماره شناسایی معتبر وارد کنید.',
          type: 'value_error',
        })
      }
      if (universityOrOrg.length < 2 || universityOrOrg.length > 120) {
        errors.push({
          field: 'university_or_org',
          message: 'نام دانشگاه یا محل کار را وارد کنید.',
          type: 'value_error',
        })
      }
      if (!/^\+?[\d\s-]{7,18}$/.test(phone)) {
        errors.push({
          field: 'phone',
          message: 'شماره تماس معتبر وارد کنید.',
          type: 'value_error',
        })
      }
      if (!Number.isInteger(desiredMonths) || desiredMonths < 1 || desiredMonths > 24) {
        errors.push({
          field: 'desired_months',
          message: 'مدت اسکان باید بین ۱ تا ۲۴ ماه باشد.',
          type: 'value_error',
        })
      }

      if (errors.length > 0) {
        sendProblem(req, res, {
          status: 422,
          code: 'validation_error',
          title: 'Request validation failed',
          detail: 'اطلاعات فرم درخواست معتبر نیست.',
          errors,
        })
        return
      }

      const activeStatuses = new Set([
        'draft',
        'submitted',
        'under_review',
        'info_requested',
        'approved',
        'allocated',
        'checked_in',
        'waitlisted',
      ])
      const existing = await db
        .select()
        .from(requests)
        .where(
          and(
            or(eq(requests.applicantUserId, user.id), eq(requests.applicantEmail, user.email)),
            eq(requests.preferredBlockId, blockRow!.id),
          ),
        )
      if (existing.some((item) => activeStatuses.has(item.status))) {
        sendProblem(req, res, {
          status: 409,
          code: 'duplicate_active_request',
          title: 'Active request already exists',
          detail: 'شما هم‌اکنون یک درخواست فعال یا پیش‌نویس در این بلوک دارید.',
        })
        return
      }

      const seq = Math.floor(2000 + Math.random() * 7999)
      const id = `req-${crypto.randomUUID().slice(0, 8)}`
      const trackingCode = `SR-${seq}`
      const status = mode === 'draft' ? 'draft' : 'submitted'

      const [inserted] = await db
        .insert(requests)
        .values({
          id,
          trackingCode,
          applicantUserId: user.id,
          applicantName: user.fullName,
          applicantEmail: user.email,
          applicantPhone: phone,
          nationalCode,
          universityOrOrg,
          preferredBlockId: blockRow!.id,
          status,
          desiredMonths,
          managerNote: note,
        })
        .returning()

      if (status === 'submitted') {
        await addAudit(
          user,
          'request.submitted',
          'request',
          id,
          `ثبت درخواست آنلاین اسکان توسط ${user.fullName} برای ${blockRow!.name} (${trackingCode})`,
        )
        await pushNotification(
          user.id,
          'ثبت درخواست اسکان',
          `درخواست شما با کد رهگیری ${trackingCode} برای ${blockRow!.name} ثبت شد.`,
          'success',
        )
      }

      const [allBeds, allRooms, allBlocks] = await Promise.all([
        db.select().from(beds),
        db.select().from(rooms),
        db.select().from(blocks),
      ])
      res.status(201).json(enrichRequestRows([inserted!], allBeds, allRooms, allBlocks)[0])
    } catch (err) {
      console.error('Resident create request error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'ثبت درخواست انجام نشد.',
      })
    }
  })

  app.post('/api/v1/resident/requests/:id/submit', async (req, res) => {
    const user = await authenticateRequest(req, res)
    if (!user) return
    try {
      const reqId = String(req.params.id || '')
      const [record] = await db.select().from(requests).where(eq(requests.id, reqId)).limit(1)
      if (!record || (record.applicantUserId !== user.id && record.applicantEmail !== user.email)) {
        sendProblem(req, res, {
          status: 404,
          code: 'not_found',
          title: 'Request not found',
          detail: 'درخواست مورد نظر یافت نشد.',
        })
        return
      }
      if (record.status !== 'draft') {
        sendProblem(req, res, {
          status: 409,
          code: 'invalid_transition',
          title: 'Invalid state transition',
          detail: 'فقط درخواست‌های پیش‌نویس قابل ارسال نهایی هستند.',
        })
        return
      }
      const [updated] = await db
        .update(requests)
        .set({ status: 'submitted', updatedAt: new Date() })
        .where(eq(requests.id, record.id))
        .returning()

      await addAudit(
        user,
        'request.submitted',
        'request',
        record.id,
        `ارسال نهایی پیش‌نویس درخواست ${record.trackingCode} توسط ${user.fullName}`,
      )
      await pushNotification(
        user.id,
        'ارسال نهایی درخواست',
        `درخواست ${record.trackingCode} به صف بررسی سرپرست خوابگاه ارسال شد.`,
        'success',
      )

      const [allBeds, allRooms, allBlocks] = await Promise.all([
        db.select().from(beds),
        db.select().from(rooms),
        db.select().from(blocks),
      ])
      res.json(enrichRequestRows([updated!], allBeds, allRooms, allBlocks)[0])
    } catch (err) {
      console.error('Submit draft error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'ارسال درخواست انجام نشد.',
      })
    }
  })

  app.post('/api/v1/resident/requests/:id/resubmit', async (req, res) => {
    const user = await authenticateRequest(req, res)
    if (!user) return
    try {
      const reqId = String(req.params.id || '')
      const [record] = await db.select().from(requests).where(eq(requests.id, reqId)).limit(1)
      if (!record || (record.applicantUserId !== user.id && record.applicantEmail !== user.email)) {
        sendProblem(req, res, {
          status: 404,
          code: 'not_found',
          title: 'Request not found',
          detail: 'درخواست مورد نظر یافت نشد.',
        })
        return
      }
      if (record.status !== 'info_requested') {
        sendProblem(req, res, {
          status: 409,
          code: 'invalid_transition',
          title: 'Invalid state transition',
          detail: 'فقط درخواست‌هایی که نیاز به تکمیل مدارک دارند قابل ارسال مجدد هستند.',
        })
        return
      }

      const body = (req.body ?? {}) as Record<string, unknown>
      const note = typeof body.note === 'string' ? body.note.trim() : ''
      const nationalCode =
        typeof body.national_code === 'string' && body.national_code.trim()
          ? body.national_code.trim()
          : record.nationalCode
      const org =
        typeof body.university_or_org === 'string' && body.university_or_org.trim()
          ? body.university_or_org.trim()
          : record.universityOrOrg

      if (!note) {
        sendProblem(req, res, {
          status: 422,
          code: 'validation_error',
          title: 'Validation failed',
          detail: 'لطفاً توضیح یا اطلاعات تکمیلی درخواستی را بنویسید.',
        })
        return
      }

      const [updated] = await db
        .update(requests)
        .set({
          status: 'submitted',
          nationalCode,
          universityOrOrg: org,
          managerNote: `پاسخ متقاضی: ${note}`,
          updatedAt: new Date(),
        })
        .where(eq(requests.id, record.id))
        .returning()

      await addAudit(
        user,
        'request.resubmitted',
        'request',
        record.id,
        `تکمیل مدارک و ارسال مجدد درخواست ${record.trackingCode} توسط ${user.fullName}`,
      )

      const [allBeds, allRooms, allBlocks] = await Promise.all([
        db.select().from(beds),
        db.select().from(rooms),
        db.select().from(blocks),
      ])
      res.json(enrichRequestRows([updated!], allBeds, allRooms, allBlocks)[0])
    } catch (err) {
      console.error('Resubmit error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'ارسال مجدد درخواست انجام نشد.',
      })
    }
  })

  app.post('/api/v1/resident/requests/:id/withdraw', async (req, res) => {
    const user = await authenticateRequest(req, res)
    if (!user) return
    try {
      const reqId = String(req.params.id || '')
      const [record] = await db.select().from(requests).where(eq(requests.id, reqId)).limit(1)
      if (!record || (record.applicantUserId !== user.id && record.applicantEmail !== user.email)) {
        sendProblem(req, res, {
          status: 404,
          code: 'not_found',
          title: 'Request not found',
          detail: 'درخواست مورد نظر یافت نشد.',
        })
        return
      }
      if (!['draft', 'submitted', 'info_requested', 'waitlisted'].includes(record.status)) {
        sendProblem(req, res, {
          status: 409,
          code: 'invalid_transition',
          title: 'Invalid state transition',
          detail: 'این درخواست در مرحله‌ای است که امکان انصراف مستقیم ندارد.',
        })
        return
      }

      const [updated] = await db
        .update(requests)
        .set({ status: 'withdrawn', isWaitlisted: false, updatedAt: new Date() })
        .where(eq(requests.id, record.id))
        .returning()

      await addAudit(
        user,
        'request.withdrawn',
        'request',
        record.id,
        `انصراف متقاضی از درخواست ${record.trackingCode}`,
      )

      const [allBeds, allRooms, allBlocks] = await Promise.all([
        db.select().from(beds),
        db.select().from(rooms),
        db.select().from(blocks),
      ])
      res.json(enrichRequestRows([updated!], allBeds, allRooms, allBlocks)[0])
    } catch (err) {
      console.error('Withdraw error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'انصراف از درخواست انجام نشد.',
      })
    }
  })

  // -------------------------------------------------------------------------
  // Admin & Dormitory Operations API (/api/v1/admin/*)
  // -------------------------------------------------------------------------

  app.get('/api/v1/admin/overview', async (req, res) => {
    const actor = await requireStaff(req, res)
    if (!actor) return
    try {
      res.json(await buildAdminOverview(actor))
    } catch (err) {
      console.error('Overview error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'خطا در دریافت اطلاعات داشبورد.',
      })
    }
  })

  app.get('/api/v1/admin/requests', async (req, res) => {
    const actor = await requireStaff(req, res)
    if (!actor) return
    try {
      const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : 'all'
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : ''
      const fromRaw = typeof req.query.from === 'string' ? req.query.from.trim() : ''
      const toRaw = typeof req.query.to === 'string' ? req.query.to.trim() : ''
      const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1)
      const pageSize = Math.min(
        100,
        Math.max(1, Number.parseInt(String(req.query.page_size ?? '25'), 10) || 25),
      )

      const fromDate = fromRaw ? new Date(fromRaw) : null
      const toDate = toRaw
        ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(toRaw) ? `${toRaw}T23:59:59.999Z` : toRaw)
        : null

      const [allRequests, allBeds, allRooms, allBlocks] = await Promise.all([
        db.select().from(requests).orderBy(desc(requests.updatedAt)),
        db.select().from(beds),
        db.select().from(rooms),
        db.select().from(blocks),
      ])

      const filtered = allRequests.filter((item) => {
        if (item.status === 'draft') return false
        if (!canAccessBlock(actor, item.preferredBlockId)) return false
        if (statusFilter && statusFilter !== 'all' && item.status !== statusFilter) return false
        if (fromDate && !Number.isNaN(fromDate.getTime()) && item.createdAt < fromDate) return false
        if (toDate && !Number.isNaN(toDate.getTime()) && item.createdAt > toDate) return false
        if (!q) return true
        return (
          item.applicantName.toLowerCase().includes(q) ||
          item.trackingCode.toLowerCase().includes(q) ||
          item.applicantEmail.toLowerCase().includes(q) ||
          item.applicantPhone.includes(q) ||
          item.universityOrOrg.toLowerCase().includes(q)
        )
      })

      const total = filtered.length
      const totalPages = Math.max(1, Math.ceil(total / pageSize))
      const safePage = Math.min(page, totalPages)
      const offset = (safePage - 1) * pageSize
      const paged = filtered.slice(offset, offset + pageSize)

      res.json({
        items: enrichRequestRows(paged, allBeds, allRooms, allBlocks),
        total,
        page: safePage,
        page_size: pageSize,
        total_pages: totalPages,
      })
    } catch (err) {
      console.error('Admin requests error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'خطا در دریافت درخواست‌ها.',
      })
    }
  })

  app.post('/api/v1/admin/requests', async (req, res) => {
    const actor = await requireStaff(req, res)
    if (!actor) return
    try {
      const body = (req.body ?? {}) as Record<string, unknown>
      const errors: FieldError[] = []

      const name = typeof body.applicant_name === 'string' ? body.applicant_name.trim() : ''
      const email = typeof body.applicant_email === 'string' ? body.applicant_email.trim() : ''
      const phone = typeof body.applicant_phone === 'string' ? body.applicant_phone.trim() : ''
      const nationalCode = typeof body.national_code === 'string' ? body.national_code.trim() : ''
      const org = typeof body.university_or_org === 'string' ? body.university_or_org.trim() : ''
      const blockId = typeof body.preferred_block_id === 'string' ? body.preferred_block_id.trim() : ''
      const note = typeof body.manager_note === 'string' ? body.manager_note.trim() : ''

      if (name.length < 3 || name.length > 120) {
        errors.push({ field: 'applicant_name', message: 'نام متقاضی باید حداقل ۳ کاراکتر باشد.', type: 'value_error' })
      }
      if (!isValidEmail(email)) {
        errors.push({ field: 'applicant_email', message: 'ایمیل معتبر نیست.', type: 'value_error' })
      }
      if (!/^\+?[\d\s-]{7,18}$/.test(phone)) {
        errors.push({ field: 'applicant_phone', message: 'شماره تماس معتبر نیست.', type: 'value_error' })
      }
      if (blockId) {
        const b = await db.select().from(blocks).where(eq(blocks.id, blockId)).limit(1)
        if (!b[0] || !canAccessBlock(actor, blockId)) {
          errors.push({ field: 'preferred_block_id', message: 'بلوک انتخابی معتبر یا در دسترس نیست.', type: 'value_error' })
        }
      }

      if (errors.length > 0) {
        sendProblem(req, res, {
          status: 422,
          code: 'validation_error',
          title: 'Request validation failed',
          detail: 'اطلاعات درخواست معتبر نیست.',
          errors,
        })
        return
      }

      const seq = Math.floor(2000 + Math.random() * 7999)
      const id = `req-${crypto.randomUUID().slice(0, 8)}`
      const trackingCode = `SR-${seq}`
      const linked = await db
        .select()
        .from(users)
        .where(eq(users.email, normalizeEmail(email)))
        .limit(1)

      const [inserted] = await db
        .insert(requests)
        .values({
          id,
          trackingCode,
          applicantUserId: linked[0]?.id ?? null,
          applicantName: name,
          applicantEmail: normalizeEmail(email),
          applicantPhone: phone,
          nationalCode: nationalCode || '—',
          universityOrOrg: org || 'ثبت حضوری در دفتر خوابگاه',
          preferredBlockId: blockId || null,
          status: 'submitted',
          managerNote: note,
        })
        .returning()

      await addAudit(
        actor,
        'request.created',
        'request',
        id,
        `ثبت درخواست اسکان جدید برای ${name} (${trackingCode})`,
      )

      const [allBeds, allRooms, allBlocks] = await Promise.all([
        db.select().from(beds),
        db.select().from(rooms),
        db.select().from(blocks),
      ])
      res.status(201).json(enrichRequestRows([inserted!], allBeds, allRooms, allBlocks)[0])
    } catch (err) {
      console.error('Create request error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'ثبت درخواست انجام نشد.',
      })
    }
  })

  app.post('/api/v1/admin/requests/:id/transition', async (req, res) => {
    const actor = await requireStaff(req, res)
    if (!actor) return
    try {
      const reqId = String(req.params.id || '')
      const foundReq = await db.select().from(requests).where(eq(requests.id, reqId)).limit(1)
      const record = foundReq[0]
      if (!record) {
        sendProblem(req, res, {
          status: 404,
          code: 'not_found',
          title: 'Resource not found',
          detail: 'درخواست مورد نظر یافت نشد.',
        })
        return
      }

      if (!canAccessBlock(actor, record.preferredBlockId)) {
        sendProblem(req, res, {
          status: 403,
          code: 'forbidden',
          title: 'Scope denied',
          detail: 'شما مجوز مدیریت درخواست‌های این بلوک را ندارید.',
        })
        return
      }

      const body = (req.body ?? {}) as Record<string, unknown>
      const action = typeof body.action === 'string' ? body.action : ''
      const note = typeof body.note === 'string' ? body.note.trim() : ''
      const bedId = typeof body.bed_id === 'string' ? body.bed_id.trim() : ''
      const now = new Date()

      const updated = await db.transaction(async (tx) => {
        if (action === 'claim') {
          if (record.status !== 'submitted' && record.status !== 'info_requested') {
            return { err: { status: 409, code: 'invalid_transition', detail: 'این درخواست در وضعیت قابل بررسی نیست.' } }
          }
          const [u] = await tx
            .update(requests)
            .set({ status: 'under_review', managerNote: note || record.managerNote, updatedAt: now })
            .where(eq(requests.id, record.id))
            .returning()
          await addAudit(actor, 'request.claimed', 'request', record.id, `شروع بررسی درخواست ${record.applicantName} (${record.trackingCode})`)
          return { data: u! }
        }

        if (action === 'request_info') {
          if (record.status !== 'submitted' && record.status !== 'under_review') {
            return { err: { status: 409, code: 'invalid_transition', detail: 'ارسال درخواست تکمیل مدارک فقط برای درخواست‌های در جریان مجاز است.' } }
          }
          const finalNote = note || 'لطفاً مدارک هویتی و گواهی اشتغال را تکمیل کنید.'
          const [u] = await tx
            .update(requests)
            .set({ status: 'info_requested', managerNote: finalNote, updatedAt: now })
            .where(eq(requests.id, record.id))
            .returning()
          await addAudit(actor, 'request.info_requested', 'request', record.id, `درخواست تکمیل مدارک برای ${record.applicantName} (${record.trackingCode})`)
          await pushNotification(record.applicantUserId, 'نیاز به تکمیل مدارک', finalNote, 'warning')
          return { data: u! }
        }

        if (action === 'approve') {
          if (!['submitted', 'under_review', 'info_requested', 'waitlisted'].includes(record.status)) {
            return { err: { status: 409, code: 'invalid_transition', detail: 'فقط درخواست‌های در حال بررسی قابل تأیید هستند.' } }
          }
          const [u] = await tx
            .update(requests)
            .set({ status: 'approved', isWaitlisted: false, managerNote: note || record.managerNote, updatedAt: now })
            .where(eq(requests.id, record.id))
            .returning()
          await addAudit(actor, 'request.approved', 'request', record.id, `تأیید نهایی درخواست ${record.applicantName} (${record.trackingCode})`)
          await pushNotification(record.applicantUserId, 'تأیید درخواست اسکان', `درخواست ${record.trackingCode} تأیید شد و در صف تخصیص تخت قرار گرفت.`, 'success')
          return { data: u! }
        }

        if (action === 'reject') {
          if (!['submitted', 'under_review', 'info_requested', 'approved', 'waitlisted'].includes(record.status)) {
            return { err: { status: 409, code: 'invalid_transition', detail: 'این درخواست قابل رد کردن نیست.' } }
          }
          const reason = note || 'ظرفیت بلوک درخواستی تکمیل است.'
          const [u] = await tx
            .update(requests)
            .set({ status: 'rejected', managerNote: reason, rejectionReason: reason, updatedAt: now })
            .where(eq(requests.id, record.id))
            .returning()
          await addAudit(actor, 'request.rejected', 'request', record.id, `رد درخواست ${record.applicantName} (${record.trackingCode})`)
          await pushNotification(record.applicantUserId, 'نتیجه بررسی درخواست اسکان', `درخواست ${record.trackingCode} رد شد: ${reason}`, 'error')
          return { data: u! }
        }

        if (action === 'allocate') {
          if (!['approved', 'under_review', 'submitted', 'waitlisted'].includes(record.status)) {
            return { err: { status: 409, code: 'invalid_transition', detail: 'تخصیص تخت برای این وضعیت مجاز نیست.' } }
          }
          if (!bedId) {
            return { err: { status: 422, code: 'validation_error', detail: 'لطفاً یک تخت معتبر انتخاب کنید.' } }
          }

          // Atomic conditional UPDATE to guarantee zero double allocation under concurrency
          const claimedBeds = await tx
            .update(beds)
            .set({
              status: 'reserved',
              occupantUserId: record.applicantUserId,
              occupantName: record.applicantName,
              requestId: record.id,
            })
            .where(and(eq(beds.id, bedId), eq(beds.status, 'available')))
            .returning()

          const claimedBed = claimedBeds[0]
          if (!claimedBed) {
            return { err: { status: 409, code: 'bed_unavailable', detail: 'این تخت در حال حاضر آزاد نیست و امکان تخصیص همزمان وجود ندارد.' } }
          }

          const [roomRow] = await tx.select().from(rooms).where(eq(rooms.id, claimedBed.roomId)).limit(1)
          if (!roomRow || !canAccessBlock(actor, roomRow.blockId)) {
            throw new Error('SCOPE_VIOLATION')
          }
          const [blockRow] = await tx.select().from(blocks).where(eq(blocks.id, roomRow.blockId)).limit(1)

          const expiresAt = new Date(now.getTime() + 72 * 60 * 60 * 1000)
          const [u] = await tx
            .update(requests)
            .set({
              status: 'allocated',
              assignedBedId: claimedBed.id,
              isWaitlisted: false,
              reservationExpiresAt: expiresAt,
              managerNote: note || record.managerNote,
              updatedAt: now,
            })
            .where(eq(requests.id, record.id))
            .returning()

          await addAudit(
            actor,
            'request.allocated',
            'request',
            record.id,
            `تخصیص ${claimedBed.label} اتاق ${roomRow.roomNumber} (${blockRow?.code ?? ''}) به ${record.applicantName}`,
          )
          await pushNotification(
            record.applicantUserId,
            'تخت شما تخصیص داده شد',
            `${claimedBed.label} اتاق ${roomRow.roomNumber} در ${blockRow?.name ?? ''} برای شما رزرو شد.`,
            'success',
          )
          return { data: u! }
        }

        if (action === 'check_in') {
          if (record.status !== 'allocated' || !record.assignedBedId) {
            return { err: { status: 409, code: 'invalid_transition', detail: 'تحویل تخت فقط پس از تخصیص تخت امکان‌پذیر است.' } }
          }
          await tx
            .update(beds)
            .set({ status: 'occupied' })
            .where(eq(beds.id, record.assignedBedId))

          const [u] = await tx
            .update(requests)
            .set({
              status: 'checked_in',
              checkedInAt: now,
              reservationExpiresAt: null,
              managerNote: note || record.managerNote,
              updatedAt: now,
            })
            .where(eq(requests.id, record.id))
            .returning()

          await addAudit(actor, 'request.checked_in', 'request', record.id, `ثبت ورود و تحویل کلید به ${record.applicantName} (${record.trackingCode})`)
          await pushNotification(record.applicantUserId, 'ثبت ورود و تحویل کلید', `سکونت شما برای درخواست ${record.trackingCode} فعال شد.`, 'success')
          return { data: u! }
        }

        if (action === 'check_out' || action === 'cancel') {
          if (action === 'check_out' && record.status !== 'checked_in') {
            return { err: { status: 409, code: 'invalid_transition', detail: 'تسویه فقط برای ساکنان مقیم مجاز است.' } }
          }
          if (action === 'cancel' && record.status !== 'allocated') {
            return { err: { status: 409, code: 'invalid_transition', detail: 'لغو رزرو فقط در وضعیت تخصیص‌یافته مجاز است.' } }
          }
          if (record.assignedBedId) {
            await tx
              .update(beds)
              .set({ status: 'available', occupantUserId: null, occupantName: null, requestId: null })
              .where(eq(beds.id, record.assignedBedId))
          }
          const nextStatus = action === 'check_out' ? 'completed' : 'cancelled'
          const [u] = await tx
            .update(requests)
            .set({
              status: nextStatus,
              checkedOutAt: action === 'check_out' ? now : null,
              reservationExpiresAt: null,
              managerNote: note || record.managerNote,
              updatedAt: now,
            })
            .where(eq(requests.id, record.id))
            .returning()

          await addAudit(
            actor,
            action === 'check_out' ? 'request.checked_out' : 'request.cancelled',
            'request',
            record.id,
            action === 'check_out'
              ? `تخلیه و تسویه اتاق ${record.applicantName} (${record.trackingCode})`
              : `لغو رزرو تخت ${record.applicantName} (${record.trackingCode})`,
          )
          return { data: u! }
        }

        if (action === 'waitlist') {
          if (!['submitted', 'under_review', 'info_requested', 'approved'].includes(record.status)) {
            return { err: { status: 409, code: 'invalid_transition', detail: 'انتقال به فهرست انتظار در این وضعیت مجاز نیست.' } }
          }
          const finalNote = note || 'درخواست در لیست انتظار تکمیل ظرفیت قرار گرفت.'
          const [u] = await tx
            .update(requests)
            .set({ status: 'waitlisted', isWaitlisted: true, managerNote: finalNote, updatedAt: now })
            .where(eq(requests.id, record.id))
            .returning()
          await addAudit(actor, 'request.waitlisted', 'request', record.id, `انتقال درخواست ${record.applicantName} (${record.trackingCode}) به لیست انتظار`)
          await pushNotification(record.applicantUserId, 'قرارگیری در لیست انتظار', `درخواست ${record.trackingCode} تا آزاد شدن تخت در لیست انتظار قرار گرفت.`, 'info')
          return { data: u! }
        }

        return { err: { status: 422, code: 'validation_error', detail: 'عملیات درخواستی معتبر نیست.' } }
      })

      if ('err' in updated && updated.err) {
        sendProblem(req, res, {
          status: updated.err.status,
          code: updated.err.code,
          title: 'Operation failed',
          detail: updated.err.detail,
        })
        return
      }

      const [allBeds, allRooms, allBlocks] = await Promise.all([
        db.select().from(beds),
        db.select().from(rooms),
        db.select().from(blocks),
      ])
      res.json(enrichRequestRows([updated.data!], allBeds, allRooms, allBlocks)[0])
    } catch (err) {
      if (err instanceof Error && err.message === 'SCOPE_VIOLATION') {
        sendProblem(req, res, {
          status: 403,
          code: 'forbidden',
          title: 'Scope denied',
          detail: 'تخت انتخاب‌شده در محدوده بلوک‌های تحت مدیریت شما نیست.',
        })
        return
      }
      console.error('Transition error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'اجرای عملیات با خطا مواجه شد.',
      })
    }
  })

  app.post('/api/v1/admin/requests/:id/transfer', async (req, res) => {
    const actor = await requireStaff(req, res)
    if (!actor) return
    try {
      const reqId = String(req.params.id || '')
      const [record] = await db.select().from(requests).where(eq(requests.id, reqId)).limit(1)
      if (!record) {
        sendProblem(req, res, {
          status: 404,
          code: 'not_found',
          title: 'Request not found',
          detail: 'درخواست مورد نظر یافت نشد.',
        })
        return
      }
      if (!canAccessBlock(actor, record.preferredBlockId)) {
        sendProblem(req, res, {
          status: 403,
          code: 'forbidden',
          title: 'Scope denied',
          detail: 'دسترسی به این درخواست مجاز نیست.',
        })
        return
      }
      if (record.status !== 'checked_in' || !record.assignedBedId) {
        sendProblem(req, res, {
          status: 409,
          code: 'invalid_transition',
          title: 'Transfer unavailable',
          detail: 'انتقال تخت فقط برای ساکنان مقیم با تخت فعال مجاز است.',
        })
        return
      }

      const body = (req.body ?? {}) as Record<string, unknown>
      const newBedId = typeof body.new_bed_id === 'string' ? body.new_bed_id.trim() : ''
      const note = typeof body.note === 'string' ? body.note.trim() : ''

      if (!newBedId || newBedId === record.assignedBedId) {
        sendProblem(req, res, {
          status: 422,
          code: 'validation_error',
          title: 'Validation failed',
          detail: 'لطفاً یک تخت آزاد جدید انتخاب کنید.',
        })
        return
      }

      const now = new Date()
      const result = await db.transaction(async (tx) => {
        const [targetBed] = await tx.select().from(beds).where(eq(beds.id, newBedId)).limit(1)
        if (!targetBed || targetBed.status !== 'available') {
          return { err: { status: 409, code: 'bed_unavailable', detail: 'تخت مقصد آزاد نیست.' } }
        }

        const [newRoom] = await tx.select().from(rooms).where(eq(rooms.id, targetBed.roomId)).limit(1)
        if (!newRoom || !canAccessBlock(actor, newRoom.blockId)) {
          throw new Error('SCOPE_VIOLATION')
        }
        const [newBlock] = await tx.select().from(blocks).where(eq(blocks.id, newRoom.blockId)).limit(1)

        // Release old bed first so beds_active_request_uniq allows assigning record.id to newBedId
        await tx
          .update(beds)
          .set({ status: 'available', occupantUserId: null, occupantName: null, requestId: null })
          .where(eq(beds.id, record.assignedBedId!))

        const claimedBeds = await tx
          .update(beds)
          .set({
            status: 'occupied',
            occupantUserId: record.applicantUserId,
            occupantName: record.applicantName,
            requestId: record.id,
          })
          .where(and(eq(beds.id, newBedId), eq(beds.status, 'available')))
          .returning()

        const claimedBed = claimedBeds[0]
        if (!claimedBed) {
          throw new Error('BED_UNAVAILABLE')
        }

        const [u] = await tx
          .update(requests)
          .set({
            assignedBedId: claimedBed.id,
            preferredBlockId: newRoom.blockId,
            managerNote: note || record.managerNote,
            updatedAt: now,
          })
          .where(eq(requests.id, record.id))
          .returning()

        await addAudit(
          actor,
          'request.transferred',
          'request',
          record.id,
          `انتقال ${record.applicantName} به ${claimedBed.label} اتاق ${newRoom.roomNumber} (${newBlock?.code ?? ''})`,
        )
        await pushNotification(
          record.applicantUserId,
          'جابجایی اتاق و تخت',
          `محل اسکان شما به ${claimedBed.label} اتاق ${newRoom.roomNumber} (${newBlock?.name ?? ''}) منتقل شد.`,
          'info',
        )
        return { data: u! }
      })

      if ('err' in result && result.err) {
        sendProblem(req, res, {
          status: result.err.status,
          code: result.err.code,
          title: 'Transfer failed',
          detail: result.err.detail,
        })
        return
      }

      const [allBeds, allRooms, allBlocks] = await Promise.all([
        db.select().from(beds),
        db.select().from(rooms),
        db.select().from(blocks),
      ])
      res.json(enrichRequestRows([result.data!], allBeds, allRooms, allBlocks)[0])
    } catch (err) {
      if (err instanceof Error && err.message === 'SCOPE_VIOLATION') {
        sendProblem(req, res, {
          status: 403,
          code: 'forbidden',
          title: 'Scope denied',
          detail: 'تخت مقصد در محدوده بلوک‌های تحت مدیریت شما نیست.',
        })
        return
      }
      if (err instanceof Error && err.message === 'BED_UNAVAILABLE') {
        sendProblem(req, res, {
          status: 409,
          code: 'bed_unavailable',
          title: 'Transfer failed',
          detail: 'تخت مقصد آزاد نیست.',
        })
        return
      }
      console.error('Transfer error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'انتقال اتاق انجام نشد.',
      })
    }
  })

  app.post('/api/v1/admin/requests/:id/extend', async (req, res) => {
    const actor = await requireStaff(req, res)
    if (!actor) return
    try {
      const reqId = String(req.params.id || '')
      const [record] = await db.select().from(requests).where(eq(requests.id, reqId)).limit(1)
      if (!record) {
        sendProblem(req, res, {
          status: 404,
          code: 'not_found',
          title: 'Request not found',
          detail: 'درخواست مورد نظر یافت نشد.',
        })
        return
      }
      if (!canAccessBlock(actor, record.preferredBlockId)) {
        sendProblem(req, res, {
          status: 403,
          code: 'forbidden',
          title: 'Scope denied',
          detail: 'دسترسی به این درخواست مجاز نیست.',
        })
        return
      }
      if (record.status !== 'checked_in' && record.status !== 'allocated') {
        sendProblem(req, res, {
          status: 409,
          code: 'invalid_transition',
          title: 'Extension unavailable',
          detail: 'تمدید اقامت فقط برای رزرو فعال یا ساکن مقیم مجاز است.',
        })
        return
      }

      const body = (req.body ?? {}) as Record<string, unknown>
      const extraMonths = Number(body.extra_months)
      const note = typeof body.note === 'string' ? body.note.trim() : ''
      if (!Number.isInteger(extraMonths) || extraMonths < 1 || extraMonths > 12) {
        sendProblem(req, res, {
          status: 422,
          code: 'validation_error',
          title: 'Validation failed',
          detail: 'تعداد ماه تمدید باید عدد صحیح بین ۱ تا ۱۲ باشد.',
        })
        return
      }

      const nextMonths = Math.min(36, (record.desiredMonths || 4) + extraMonths)
      const [updated] = await db
        .update(requests)
        .set({
          desiredMonths: nextMonths,
          managerNote: note || record.managerNote,
          updatedAt: new Date(),
        })
        .where(eq(requests.id, record.id))
        .returning()

      await addAudit(
        actor,
        'request.extended',
        'request',
        record.id,
        `تمدید اقامت ${record.applicantName} به مدت ${extraMonths} ماه (جمع: ${nextMonths} ماه)`,
      )
      await pushNotification(
        record.applicantUserId,
        'تمدید مدت اقامت',
        `مدت اقامت شما برای درخواست ${record.trackingCode} به ${nextMonths} ماه تمدید شد.`,
        'success',
      )

      const [allBeds, allRooms, allBlocks] = await Promise.all([
        db.select().from(beds),
        db.select().from(rooms),
        db.select().from(blocks),
      ])
      res.json(enrichRequestRows([updated!], allBeds, allRooms, allBlocks)[0])
    } catch (err) {
      console.error('Extend residency error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'تمدید اقامت انجام نشد.',
      })
    }
  })

  app.post('/api/v1/admin/requests/expire-stale', async (req, res) => {
    const actor = await requireStaff(req, res)
    if (!actor) return
    try {
      const expiredCount = await expireStaleReservationsNow(actor)
      res.json({ expired_count: expiredCount })
    } catch (err) {
      console.error('Expire stale error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'بررسی رزروهای منقضی انجام نشد.',
      })
    }
  })

  app.get('/api/v1/admin/blocks', async (req, res) => {
    const actor = await requireStaff(req, res)
    if (!actor) return
    try {
      const includeArchived = req.query.include_archived === 'true' && actor.role === 'admin'
      const [allBlocks, allRooms, allBeds] = await Promise.all([
        db.select().from(blocks),
        db.select().from(rooms),
        db.select().from(beds),
      ])

      const visible = allBlocks.filter(
        (b) => (includeArchived || !b.archived) && canAccessBlock(actor, b.id),
      )
      res.json({
        items: visible.map((b) => {
          const bRooms = allRooms.filter((r) => r.blockId === b.id)
          const bRoomIds = new Set(bRooms.map((r) => r.id))
          const bBeds = allBeds.filter((bed) => bRoomIds.has(bed.roomId))
          return {
            id: b.id,
            name: b.name,
            code: b.code,
            gender_policy: b.genderPolicy,
            supervisor_name: b.supervisorName,
            floors: b.floors,
            rules: b.rules,
            archived: b.archived,
            total_rooms: bRooms.length,
            total_beds: bBeds.length,
            active_beds: bBeds.filter((bed) => bed.status === 'occupied' || bed.status === 'reserved').length,
          }
        }),
      })
    } catch (err) {
      console.error('List blocks error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'دریافت فهرست بلوک‌ها با خطا مواجه شد.',
      })
    }
  })

  app.post('/api/v1/admin/blocks', async (req, res) => {
    const actor = await requireAdmin(req, res)
    if (!actor) return
    try {
      const body = (req.body ?? {}) as Record<string, unknown>
      const name = typeof body.name === 'string' ? body.name.trim() : ''
      const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : ''
      const genderPolicy = body.gender_policy === 'female' ? 'female' : body.gender_policy === 'male' ? 'male' : null
      const supervisorName = typeof body.supervisor_name === 'string' ? body.supervisor_name.trim() : ''
      const floors = Number(body.floors ?? 3)
      const rules = typeof body.rules === 'string' ? body.rules.trim() : ''

      const errors: FieldError[] = []
      if (name.length < 2) errors.push({ field: 'name', message: 'نام بلوک الزامی است.', type: 'value_error' })
      if (!/^[A-Z0-9-]{2,10}$/.test(code)) {
        errors.push({ field: 'code', message: 'کد بلوک باید ۲ تا ۱۰ کاراکتر انگلیسی/عدد باشد.', type: 'value_error' })
      }
      if (!genderPolicy) {
        errors.push({ field: 'gender_policy', message: 'جنسیت بلوک را انتخاب کنید.', type: 'value_error' })
      }
      if (supervisorName.length < 2) {
        errors.push({ field: 'supervisor_name', message: 'نام سرپرست الزامی است.', type: 'value_error' })
      }
      if (!Number.isInteger(floors) || floors < 1 || floors > 20) {
        errors.push({ field: 'floors', message: 'تعداد طبقات معتبر نیست.', type: 'value_error' })
      }

      const dup = await db.select().from(blocks).where(eq(blocks.code, code)).limit(1)
      if (dup[0]) {
        errors.push({ field: 'code', message: 'این کد بلوک قبلاً ثبت شده است.', type: 'value_error' })
      }

      if (errors.length > 0) {
        sendProblem(req, res, {
          status: 422,
          code: 'validation_error',
          title: 'Validation failed',
          detail: 'اطلاعات بلوک معتبر نیست.',
          errors,
        })
        return
      }

      const id = `block-${code.toLowerCase()}-${crypto.randomUUID().slice(0, 4)}`
      const [created] = await db
        .insert(blocks)
        .values({
          id,
          name,
          code,
          genderPolicy: genderPolicy!,
          supervisorName,
          floors,
          rules: rules || 'رعایت ساعت سکوت پس از ۲۳:۰۰ و حفظ نظافت فضاهای مشترک.',
          archived: false,
        })
        .returning()

      await addAudit(actor, 'block.created', 'block', id, `ایجاد بلوک جدید ${name} (${code})`)
      res.status(201).json({
        id: created!.id,
        name: created!.name,
        code: created!.code,
        gender_policy: created!.genderPolicy,
        supervisor_name: created!.supervisorName,
        floors: created!.floors,
        rules: created!.rules,
        archived: created!.archived,
      })
    } catch (err) {
      console.error('Create block error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'ایجاد بلوک انجام نشد.',
      })
    }
  })

  app.patch('/api/v1/admin/blocks/:id', async (req, res) => {
    const actor = await requireAdmin(req, res)
    if (!actor) return
    try {
      const blockId = String(req.params.id || '')
      const [existing] = await db.select().from(blocks).where(eq(blocks.id, blockId)).limit(1)
      if (!existing) {
        sendProblem(req, res, {
          status: 404,
          code: 'not_found',
          title: 'Block not found',
          detail: 'بلوک مورد نظر یافت نشد.',
        })
        return
      }

      const body = (req.body ?? {}) as Record<string, unknown>
      const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : existing.name
      const supervisorName =
        typeof body.supervisor_name === 'string' && body.supervisor_name.trim()
          ? body.supervisor_name.trim()
          : existing.supervisorName
      const rules = typeof body.rules === 'string' ? body.rules.trim() : existing.rules
      const floors = body.floors !== undefined ? Number(body.floors) : existing.floors
      const archived = body.archived !== undefined ? Boolean(body.archived) : existing.archived

      if (archived && !existing.archived) {
        const blockRooms = await db.select().from(rooms).where(eq(rooms.blockId, existing.id))
        const roomIds = new Set(blockRooms.map((r) => r.id))
        const allBeds = await db.select().from(beds)
        const hasActive = allBeds.some(
          (b) => roomIds.has(b.roomId) && (b.status === 'occupied' || b.status === 'reserved'),
        )
        if (hasActive) {
          sendProblem(req, res, {
            status: 409,
            code: 'block_has_active_residents',
            title: 'Block has active allocations',
            detail: 'بلوک دارای ساکن یا رزرو فعال را نمی‌توان بایگانی کرد.',
          })
          return
        }
      }

      const [updated] = await db
        .update(blocks)
        .set({
          name,
          supervisorName,
          rules,
          floors: Number.isInteger(floors) && floors >= 1 ? floors : existing.floors,
          archived,
        })
        .where(eq(blocks.id, existing.id))
        .returning()

      await addAudit(
        actor,
        archived !== existing.archived ? 'block.archived' : 'block.updated',
        'block',
        existing.id,
        `${archived ? 'بایگانی' : 'ویرایش'} بلوک ${updated!.name}`,
      )

      res.json({
        id: updated!.id,
        name: updated!.name,
        code: updated!.code,
        gender_policy: updated!.genderPolicy,
        supervisor_name: updated!.supervisorName,
        floors: updated!.floors,
        rules: updated!.rules,
        archived: updated!.archived,
      })
    } catch (err) {
      console.error('Update block error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'ویرایش بلوک انجام نشد.',
      })
    }
  })

  app.patch('/api/v1/admin/rooms/:id', async (req, res) => {
    const actor = await requireStaff(req, res)
    if (!actor) return
    try {
      const roomId = String(req.params.id || '')
      const [room] = await db.select().from(rooms).where(eq(rooms.id, roomId)).limit(1)
      if (!room) {
        sendProblem(req, res, {
          status: 404,
          code: 'not_found',
          title: 'Room not found',
          detail: 'اتاق یافت نشد.',
        })
        return
      }
      if (!canAccessBlock(actor, room.blockId)) {
        sendProblem(req, res, {
          status: 403,
          code: 'forbidden',
          title: 'Scope denied',
          detail: 'دسترسی به این اتاق برای شما مجاز نیست.',
        })
        return
      }

      const body = (req.body ?? {}) as Record<string, unknown>
      const monthlyFeeToman =
        body.monthly_fee_toman !== undefined ? Number(body.monthly_fee_toman) : room.monthlyFeeToman
      const notes = typeof body.notes === 'string' ? body.notes.trim() : room.notes
      const outOfService =
        body.out_of_service !== undefined ? Boolean(body.out_of_service) : room.outOfService

      if (!Number.isFinite(monthlyFeeToman) || monthlyFeeToman < 0) {
        sendProblem(req, res, {
          status: 422,
          code: 'validation_error',
          title: 'Validation failed',
          detail: 'شهریه ماهانه معتبر نیست.',
        })
        return
      }

      const [updated] = await db
        .update(rooms)
        .set({
          monthlyFeeToman: Math.round(monthlyFeeToman),
          notes,
          outOfService,
        })
        .where(eq(rooms.id, room.id))
        .returning()

      await addAudit(
        actor,
        'room.updated',
        'room',
        room.id,
        `به‌روزرسانی اتاق ${room.roomNumber} (شهریه: ${updated!.monthlyFeeToman} تومان)`,
      )
      res.json({
        id: updated!.id,
        monthly_fee_toman: updated!.monthlyFeeToman,
        notes: updated!.notes,
        out_of_service: updated!.outOfService,
      })
    } catch (err) {
      console.error('Update room error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'ویرایش اتاق انجام نشد.',
      })
    }
  })

  app.get('/api/v1/admin/rooms', async (req, res) => {
    const actor = await requireStaff(req, res)
    if (!actor) return
    try {
      const blockFilter = typeof req.query.block_id === 'string' ? req.query.block_id.trim() : 'all'
      const [allBlocks, allRooms, allBeds] = await Promise.all([
        db.select().from(blocks).where(eq(blocks.archived, false)),
        db.select().from(rooms),
        db.select().from(beds),
      ])

      const scopedBlocks = allBlocks.filter((b) => canAccessBlock(actor, b.id))
      const blockMap = new Map(scopedBlocks.map((b) => [b.id, b]))

      const roomList = allRooms
        .filter((r) => blockMap.has(r.blockId) && (blockFilter === 'all' || r.blockId === blockFilter))
        .map((room) => {
          const block = blockMap.get(room.blockId)!
          const rBeds = allBeds
            .filter((b) => b.roomId === room.id)
            .map((b) => ({
              id: b.id,
              room_id: b.roomId,
              label: b.label,
              status: b.status,
              occupant_user_id: b.occupantUserId,
              occupant_name: b.occupantName,
              request_id: b.requestId,
            }))
          return {
            id: room.id,
            block_id: room.blockId,
            block_name: block.name,
            block_code: block.code,
            room_number: room.roomNumber,
            floor: room.floor,
            monthly_fee_toman: room.monthlyFeeToman,
            notes: room.notes,
            out_of_service: room.outOfService,
            capacity: rBeds.length,
            occupied_count: rBeds.filter((b) => b.status === 'occupied').length,
            reserved_count: rBeds.filter((b) => b.status === 'reserved').length,
            available_count: rBeds.filter((b) => b.status === 'available').length,
            beds: rBeds,
          }
        })

      res.json({
        blocks: scopedBlocks.map((b) => ({
          id: b.id,
          name: b.name,
          code: b.code,
          gender_policy: b.genderPolicy,
          supervisor_name: b.supervisorName,
          floors: b.floors,
          rules: b.rules,
          archived: b.archived,
        })),
        rooms: roomList,
      })
    } catch (err) {
      console.error('Admin rooms error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'خطا در دریافت اطلاعات اتاق‌ها.',
      })
    }
  })

  app.post('/api/v1/admin/rooms', async (req, res) => {
    const actor = await requireStaff(req, res)
    if (!actor) return
    try {
      const body = (req.body ?? {}) as Record<string, unknown>
      const errors: FieldError[] = []

      const blockId = typeof body.block_id === 'string' ? body.block_id.trim() : ''
      const roomNumber = typeof body.room_number === 'string' ? body.room_number.trim() : ''
      const floor = Number(body.floor)
      const capacity = Number(body.capacity)
      const monthlyFeeToman = Number(body.monthly_fee_toman)
      const notes = typeof body.notes === 'string' ? body.notes.trim() : ''

      const [block] = await db.select().from(blocks).where(eq(blocks.id, blockId)).limit(1)
      if (!block || !canAccessBlock(actor, blockId)) {
        errors.push({ field: 'block_id', message: 'بلوک معتبر و در دسترس انتخاب کنید.', type: 'value_error' })
      }
      if (!roomNumber || roomNumber.length > 16) {
        errors.push({ field: 'room_number', message: 'شماره اتاق الزامی است.', type: 'value_error' })
      }
      if (!Number.isInteger(floor) || floor < 0 || floor > 15) {
        errors.push({ field: 'floor', message: 'طبقه باید عدد صحیح معتبر باشد.', type: 'value_error' })
      }
      if (!Number.isInteger(capacity) || capacity < 1 || capacity > 8) {
        errors.push({ field: 'capacity', message: 'ظرفیت اتاق باید بین ۱ تا ۸ تخت باشد.', type: 'value_error' })
      }
      if (!Number.isFinite(monthlyFeeToman) || monthlyFeeToman < 0) {
        errors.push({ field: 'monthly_fee_toman', message: 'شهریه ماهانه معتبر نیست.', type: 'value_error' })
      }

      const existingRoom = await db
        .select()
        .from(rooms)
        .where(and(eq(rooms.blockId, blockId), eq(rooms.roomNumber, roomNumber)))
        .limit(1)
      if (existingRoom[0]) {
        errors.push({ field: 'room_number', message: 'این شماره اتاق در بلوک انتخاب‌شده وجود دارد.', type: 'value_error' })
      }

      if (errors.length > 0) {
        sendProblem(req, res, {
          status: 422,
          code: 'validation_error',
          title: 'Validation failed',
          detail: 'اطلاعات اتاق معتبر نیست.',
          errors,
        })
        return
      }

      const roomId = `room-${crypto.randomUUID().slice(0, 8)}`
      const [room] = await db
        .insert(rooms)
        .values({
          id: roomId,
          blockId,
          roomNumber,
          floor,
          monthlyFeeToman: Math.round(monthlyFeeToman),
          notes: notes || `${capacity} تخته`,
          outOfService: false,
        })
        .returning()

      const newBeds = Array.from({ length: capacity }, (_, i) => ({
        id: `${roomId}-bed-${i + 1}`,
        roomId,
        label: `تخت ${i + 1}`,
        status: 'available' as const,
      }))
      const insertedBeds = await db.insert(beds).values(newBeds).returning()

      await addAudit(
        actor,
        'room.created',
        'room',
        roomId,
        `ایجاد اتاق ${roomNumber} با ظرفیت ${capacity} تخت در ${block!.name}`,
      )

      res.status(201).json({
        id: room!.id,
        block_id: room!.blockId,
        block_name: block!.name,
        block_code: block!.code,
        room_number: room!.roomNumber,
        floor: room!.floor,
        monthly_fee_toman: room!.monthlyFeeToman,
        notes: room!.notes,
        out_of_service: room!.outOfService,
        capacity: insertedBeds.length,
        occupied_count: 0,
        reserved_count: 0,
        available_count: insertedBeds.length,
        beds: insertedBeds.map((b) => ({
          id: b.id,
          room_id: b.roomId,
          label: b.label,
          status: b.status,
          occupant_user_id: b.occupantUserId,
          occupant_name: b.occupantName,
          request_id: b.requestId,
        })),
      })
    } catch (err) {
      console.error('Create room error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'ایجاد اتاق جدید انجام نشد.',
      })
    }
  })

  app.patch('/api/v1/admin/beds/:id', async (req, res) => {
    const actor = await requireStaff(req, res)
    if (!actor) return
    try {
      const bedId = String(req.params.id || '')
      const [bed] = await db.select().from(beds).where(eq(beds.id, bedId)).limit(1)
      if (!bed) {
        sendProblem(req, res, {
          status: 404,
          code: 'not_found',
          title: 'Bed not found',
          detail: 'تخت مورد نظر یافت نشد.',
        })
        return
      }

      const [room] = await db.select().from(rooms).where(eq(rooms.id, bed.roomId)).limit(1)
      if (!room || !canAccessBlock(actor, room.blockId)) {
        sendProblem(req, res, {
          status: 403,
          code: 'forbidden',
          title: 'Scope denied',
          detail: 'دسترسی به این بلوک برای شما مجاز نیست.',
        })
        return
      }

      const body = (req.body ?? {}) as Record<string, unknown>
      const nextStatus = body.status

      if (nextStatus !== 'available' && nextStatus !== 'maintenance') {
        sendProblem(req, res, {
          status: 422,
          code: 'validation_error',
          title: 'Invalid status',
          detail: 'وضعیت تخت فقط به «آزاد» یا «در حال تعمیر» قابل تغییر است.',
        })
        return
      }

      if (bed.status === 'occupied' || bed.status === 'reserved') {
        sendProblem(req, res, {
          status: 409,
          code: 'bed_in_use',
          title: 'Bed in use',
          detail: 'تخت دارای ساکن یا رزرو فعال را نمی‌توان به حالت تعمیر برد.',
        })
        return
      }

      const [updated] = await db
        .update(beds)
        .set({ status: nextStatus })
        .where(eq(beds.id, bed.id))
        .returning()

      const [block] = await db.select().from(blocks).where(eq(blocks.id, room.blockId)).limit(1)
      await addAudit(
        actor,
        nextStatus === 'maintenance' ? 'bed.maintenance' : 'bed.reopened',
        'bed',
        bed.id,
        `تغییر وضعیت ${bed.label} اتاق ${room.roomNumber} (${block?.code ?? ''}) به ${nextStatus === 'maintenance' ? 'در حال تعمیر' : 'آزاد'}`,
      )

      res.json({
        id: updated!.id,
        room_id: updated!.roomId,
        label: updated!.label,
        status: updated!.status,
        occupant_user_id: updated!.occupantUserId,
        occupant_name: updated!.occupantName,
        request_id: updated!.requestId,
      })
    } catch (err) {
      console.error('Update bed error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'تغییر وضعیت تخت انجام نشد.',
      })
    }
  })

  app.get('/api/v1/admin/users', async (req, res) => {
    const actor = await requireStaff(req, res)
    if (!actor) return
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : ''
      const roleFilter = typeof req.query.role === 'string' ? req.query.role.trim() : 'all'

      const [allUsers, allBeds, allRooms, allBlocks] = await Promise.all([
        db.select().from(users).orderBy(desc(users.createdAt)),
        db.select().from(beds),
        db.select().from(rooms),
        db.select().from(blocks),
      ])

      const roomMap = new Map(allRooms.map((r) => [r.id, r]))
      const blockMap = new Map(allBlocks.map((b) => [b.id, b]))
      const bedsByUserId = new Map<string, { label: string; status: string; requestId: string | null }>()

      for (const bed of allBeds) {
        if (bed.occupantUserId && (bed.status === 'occupied' || bed.status === 'reserved')) {
          const room = roomMap.get(bed.roomId)
          const block = room ? blockMap.get(room.blockId) : undefined
          if (room && block) {
            bedsByUserId.set(bed.occupantUserId, {
              label: `${block.code}-${room.roomNumber} · ${bed.label}`,
              status: bed.status,
              requestId: bed.requestId,
            })
          }
        }
      }

      const items = allUsers
        .filter((u) => {
          if (roleFilter !== 'all' && u.role !== roleFilter) return false
          if (!q) return true
          const alloc = bedsByUserId.get(u.id)
          return (
            u.fullName.toLowerCase().includes(q) ||
            u.email.toLowerCase().includes(q) ||
            (u.phone && u.phone.includes(q)) ||
            (alloc && alloc.label.toLowerCase().includes(q))
          )
        })
        .map((u) => {
          const alloc = bedsByUserId.get(u.id)
          return {
            ...toUserRead(u),
            allocation_label: alloc?.label ?? null,
            allocation_status: alloc?.status ?? null,
            request_id: alloc?.requestId ?? null,
          }
        })

      res.json({ items })
    } catch (err) {
      console.error('Admin users error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'خطا در دریافت فهرست کاربران.',
      })
    }
  })

  app.patch('/api/v1/admin/users/:id', async (req, res) => {
    const actor = await requireAdmin(req, res)
    if (!actor) return
    try {
      const userId = String(req.params.id || '')
      const [target] = await db.select().from(users).where(eq(users.id, userId)).limit(1)
      if (!target) {
        sendProblem(req, res, {
          status: 404,
          code: 'not_found',
          title: 'User not found',
          detail: 'کاربر یافت نشد.',
        })
        return
      }

      const body = (req.body ?? {}) as Record<string, unknown>
      let nextRole = target.role
      let nextStatus = target.status
      let nextManagedBlocks = target.managedBlockIds

      if (body.role !== undefined) {
        if (body.role !== 'admin' && body.role !== 'manager' && body.role !== 'user') {
          sendProblem(req, res, {
            status: 422,
            code: 'validation_error',
            title: 'Invalid role',
            detail: 'نقش انتخاب‌شده معتبر نیست.',
          })
          return
        }
        if (target.id === actor.id && body.role !== 'admin') {
          sendProblem(req, res, {
            status: 409,
            code: 'self_demotion_forbidden',
            title: 'Action not allowed',
            detail: 'امکان تنزل نقش حساب کاربری خودتان وجود ندارد.',
          })
          return
        }
        nextRole = body.role
      }

      if (body.status !== undefined) {
        if (body.status !== 'active' && body.status !== 'suspended') {
          sendProblem(req, res, {
            status: 422,
            code: 'validation_error',
            title: 'Invalid status',
            detail: 'وضعیت حساب معتبر نیست.',
          })
          return
        }
        if (target.id === actor.id && body.status !== 'active') {
          sendProblem(req, res, {
            status: 409,
            code: 'self_suspension_forbidden',
            title: 'Action not allowed',
            detail: 'امکان تعلیق حساب کاربری خودتان وجود ندارد.',
          })
          return
        }
        nextStatus = body.status
      }

      if (Array.isArray(body.managed_block_ids)) {
        const requestedIds = Array.from(
          new Set(body.managed_block_ids.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)),
        )
        const existingBlocks = await db.select().from(blocks)
        const validIds = new Set(existingBlocks.map((b) => b.id))
        const invalid = requestedIds.filter((id) => !validIds.has(id))
        if (invalid.length > 0) {
          sendProblem(req, res, {
            status: 422,
            code: 'validation_error',
            title: 'Invalid block scope',
            detail: 'یک یا چند بلوک انتخاب‌شده معتبر نیستند.',
          })
          return
        }
        nextManagedBlocks = requestedIds
      }

      const [updated] = await db
        .update(users)
        .set({ role: nextRole, status: nextStatus, managedBlockIds: nextManagedBlocks })
        .where(eq(users.id, target.id))
        .returning()

      if (body.role !== undefined) {
        await addAudit(actor, 'user.role_updated', 'user', target.id, `تغییر نقش ${target.fullName} به ${nextRole}`)
      }
      if (body.status !== undefined) {
        await addAudit(
          actor,
          nextStatus === 'suspended' ? 'user.suspended' : 'user.activated',
          'user',
          target.id,
          `تغییر وضعیت حساب ${target.fullName} به ${nextStatus === 'active' ? 'فعال' : 'معلق'}`,
        )
      }
      if (Array.isArray(body.managed_block_ids)) {
        await addAudit(
          actor,
          'user.blocks_updated',
          'user',
          target.id,
          `تنظیم محدوده بلوک‌های ${target.fullName} (${nextManagedBlocks.length} بلوک)`,
        )
      }

      res.json(toUserRead(updated!))
    } catch (err) {
      console.error('Update user error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'به‌روزرسانی کاربر انجام نشد.',
      })
    }
  })

  app.get('/api/v1/admin/audit', async (req, res) => {
    const actor = await requireAdmin(req, res)
    if (!actor) return
    try {
      const typeFilter = typeof req.query.type === 'string' ? req.query.type.trim() : 'all'
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : ''
      const fromRaw = typeof req.query.from === 'string' ? req.query.from.trim() : ''
      const toRaw = typeof req.query.to === 'string' ? req.query.to.trim() : ''
      const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1)
      const pageSize = Math.min(
        100,
        Math.max(1, Number.parseInt(String(req.query.page_size ?? '25'), 10) || 25),
      )

      const fromDate = fromRaw ? new Date(fromRaw) : null
      const toDate = toRaw
        ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(toRaw) ? `${toRaw}T23:59:59.999Z` : toRaw)
        : null

      const allItems = await db.select().from(auditLogs).orderBy(desc(auditLogs.timestamp))
      const filtered = allItems.filter((a) => {
        if (typeFilter && typeFilter !== 'all' && a.targetType !== typeFilter) return false
        if (fromDate && !Number.isNaN(fromDate.getTime()) && a.timestamp < fromDate) return false
        if (toDate && !Number.isNaN(toDate.getTime()) && a.timestamp > toDate) return false
        if (!q) return true
        return (
          a.summary.toLowerCase().includes(q) ||
          a.actorName.toLowerCase().includes(q) ||
          a.action.toLowerCase().includes(q)
        )
      })

      const total = filtered.length
      const totalPages = Math.max(1, Math.ceil(total / pageSize))
      const safePage = Math.min(page, totalPages)
      const offset = (safePage - 1) * pageSize
      const paged = filtered.slice(offset, offset + pageSize)

      res.json({
        items: paged.map((a) => ({
          id: a.id,
          timestamp: a.timestamp.toISOString(),
          actorId: a.actorId,
          actorName: a.actorName,
          actorRole: a.actorRole,
          action: a.action,
          targetType: a.targetType,
          targetId: a.targetId,
          summary: a.summary,
        })),
        total,
        page: safePage,
        page_size: pageSize,
        total_pages: totalPages,
      })
    } catch (err) {
      console.error('Audit error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'خطا در دریافت گزارش فعالیت‌ها.',
      })
    }
  })

  // -------------------------------------------------------------------------
  // Tuition / Rent Payments API (/api/v1/admin/payments, /api/v1/resident/payments)
  // -------------------------------------------------------------------------

  app.get('/api/v1/admin/payments', async (req, res) => {
    const actor = await requireStaff(req, res)
    if (!actor) return
    try {
      const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : 'all'
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : ''

      const [allPayments, allBlocks, allRequests] = await Promise.all([
        db.select().from(payments).orderBy(desc(payments.createdAt)),
        db.select().from(blocks),
        db.select().from(requests),
      ])

      const blockMap = new Map(allBlocks.map((b) => [b.id, b]))
      const reqMap = new Map(allRequests.map((r) => [r.id, r]))

      const scoped = allPayments.filter((p) => !p.blockId || canAccessBlock(actor, p.blockId))

      const totalPaidToman = scoped
        .filter((p) => p.status === 'paid')
        .reduce((sum, p) => sum + p.amountToman, 0)
      const totalPendingToman = scoped
        .filter((p) => p.status === 'pending')
        .reduce((sum, p) => sum + p.amountToman, 0)
      const totalOverdueToman = scoped
        .filter((p) => p.status === 'overdue')
        .reduce((sum, p) => sum + p.amountToman, 0)
      const countOverdue = scoped.filter((p) => p.status === 'overdue').length

      const filtered = scoped.filter((p) => {
        if (statusFilter && statusFilter !== 'all' && p.status !== statusFilter) return false
        if (!q) return true
        const linkedReq = reqMap.get(p.requestId)
        return (
          p.residentName.toLowerCase().includes(q) ||
          p.periodLabel.toLowerCase().includes(q) ||
          p.referenceCode.toLowerCase().includes(q) ||
          (linkedReq?.trackingCode.toLowerCase().includes(q) ?? false)
        )
      })

      res.json({
        summary: {
          total_paid_toman: totalPaidToman,
          total_pending_toman: totalPendingToman,
          total_overdue_toman: totalOverdueToman,
          count_overdue: countOverdue,
        },
        items: filtered.map((p) => {
          const blk = p.blockId ? blockMap.get(p.blockId) : undefined
          const linkedReq = reqMap.get(p.requestId)
          return {
            id: p.id,
            request_id: p.requestId,
            tracking_code: linkedReq?.trackingCode ?? '—',
            user_id: p.userId,
            resident_name: p.residentName,
            block_id: p.blockId,
            block_name: blk?.name ?? '—',
            amount_toman: p.amountToman,
            period_label: p.periodLabel,
            payment_method: p.paymentMethod,
            status: p.status,
            reference_code: p.referenceCode,
            notes: p.notes,
            recorded_by: p.recordedBy,
            paid_at: p.paidAt?.toISOString() ?? null,
            due_date: p.dueDate.toISOString(),
            created_at: p.createdAt.toISOString(),
          }
        }),
      })
    } catch (err) {
      console.error('List admin payments error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'دریافت فهرست پرداخت‌ها با خطا مواجه شد.',
      })
    }
  })

  app.post('/api/v1/admin/payments', async (req, res) => {
    const actor = await requireStaff(req, res)
    if (!actor) return
    try {
      const body = (req.body ?? {}) as Record<string, unknown>
      const requestId = typeof body.request_id === 'string' ? body.request_id.trim() : ''
      const amountToman = Number(body.amount_toman)
      const periodLabel = typeof body.period_label === 'string' ? body.period_label.trim() : ''
      const paymentMethod =
        body.payment_method === 'card' || body.payment_method === 'cash' || body.payment_method === 'transfer'
          ? body.payment_method
          : 'transfer'
      const status =
        body.status === 'paid' || body.status === 'overdue' || body.status === 'pending'
          ? body.status
          : 'pending'
      const referenceCode = typeof body.reference_code === 'string' ? body.reference_code.trim() : ''
      const notes = typeof body.notes === 'string' ? body.notes.trim() : ''
      const dueRaw = typeof body.due_date === 'string' ? body.due_date.trim() : ''
      const dueDate = dueRaw ? new Date(dueRaw) : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)

      const errors: FieldError[] = []
      const [reqRow] = await db.select().from(requests).where(eq(requests.id, requestId)).limit(1)
      if (!reqRow) {
        errors.push({ field: 'request_id', message: 'پرونده اسکان معتبر انتخاب کنید.', type: 'value_error' })
      }
      if (!Number.isFinite(amountToman) || amountToman <= 0) {
        errors.push({ field: 'amount_toman', message: 'مبلغ باید بزرگ‌تر از صفر باشد.', type: 'value_error' })
      }
      if (periodLabel.length < 2 || periodLabel.length > 80) {
        errors.push({ field: 'period_label', message: 'عنوان دوره مالی الزامی است.', type: 'value_error' })
      }
      if (Number.isNaN(dueDate.getTime())) {
        errors.push({ field: 'due_date', message: 'تاریخ سررسید معتبر نیست.', type: 'value_error' })
      }

      if (errors.length > 0) {
        sendProblem(req, res, {
          status: 422,
          code: 'validation_error',
          title: 'Validation failed',
          detail: 'اطلاعات پرداخت معتبر نیست.',
          errors,
        })
        return
      }

      let resolvedBlockId = reqRow!.preferredBlockId
      if (reqRow!.assignedBedId) {
        const [bedRow] = await db.select().from(beds).where(eq(beds.id, reqRow!.assignedBedId)).limit(1)
        if (bedRow) {
          const [roomRow] = await db.select().from(rooms).where(eq(rooms.id, bedRow.roomId)).limit(1)
          if (roomRow) resolvedBlockId = roomRow.blockId
        }
      }

      if (!canAccessBlock(actor, resolvedBlockId)) {
        sendProblem(req, res, {
          status: 403,
          code: 'forbidden',
          title: 'Scope denied',
          detail: 'دسترسی مالی به این پرونده در محدوده بلوک‌های شما نیست.',
        })
        return
      }

      const now = new Date()
      const id = `pay-${crypto.randomUUID().slice(0, 8)}`
      const [created] = await db
        .insert(payments)
        .values({
          id,
          requestId: reqRow!.id,
          userId: reqRow!.applicantUserId,
          residentName: reqRow!.applicantName,
          blockId: resolvedBlockId,
          amountToman: Math.round(amountToman),
          periodLabel,
          paymentMethod,
          status,
          referenceCode,
          notes,
          recordedBy: actor.fullName,
          paidAt: status === 'paid' ? now : null,
          dueDate,
        })
        .returning()

      await addAudit(
        actor,
        'payment.created',
        'payment',
        id,
        `ثبت صورت‌حساب ${periodLabel} برای ${reqRow!.applicantName} (${Math.round(amountToman).toLocaleString()} تومان)`,
      )
      await pushNotification(
        reqRow!.applicantUserId,
        status === 'paid' ? 'تأیید ثبت پرداخت شهریه' : 'صدور صورت‌حساب جدید شهریه',
        `صورت‌حساب ${periodLabel} به مبلغ ${Math.round(amountToman).toLocaleString()} تومان با وضعیت ${status === 'paid' ? 'پرداخت‌شده' : 'در انتظار پرداخت'} ثبت شد.`,
        status === 'paid' ? 'success' : 'info',
      )

      const blk = resolvedBlockId
        ? (await db.select().from(blocks).where(eq(blocks.id, resolvedBlockId)).limit(1))[0]
        : undefined

      res.status(201).json({
        id: created!.id,
        request_id: created!.requestId,
        tracking_code: reqRow!.trackingCode,
        user_id: created!.userId,
        resident_name: created!.residentName,
        block_id: created!.blockId,
        block_name: blk?.name ?? '—',
        amount_toman: created!.amountToman,
        period_label: created!.periodLabel,
        payment_method: created!.paymentMethod,
        status: created!.status,
        reference_code: created!.referenceCode,
        notes: created!.notes,
        recorded_by: created!.recordedBy,
        paid_at: created!.paidAt?.toISOString() ?? null,
        due_date: created!.dueDate.toISOString(),
        created_at: created!.createdAt.toISOString(),
      })
    } catch (err) {
      console.error('Create payment error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'ثبت صورت‌حساب انجام نشد.',
      })
    }
  })

  app.patch('/api/v1/admin/payments/:id', async (req, res) => {
    const actor = await requireStaff(req, res)
    if (!actor) return
    try {
      const payId = String(req.params.id || '')
      const [existing] = await db.select().from(payments).where(eq(payments.id, payId)).limit(1)
      if (!existing) {
        sendProblem(req, res, {
          status: 404,
          code: 'not_found',
          title: 'Payment not found',
          detail: 'رکورد پرداخت مورد نظر یافت نشد.',
        })
        return
      }
      if (!canAccessBlock(actor, existing.blockId)) {
        sendProblem(req, res, {
          status: 403,
          code: 'forbidden',
          title: 'Scope denied',
          detail: 'دسترسی به این رکورد پرداخت مجاز نیست.',
        })
        return
      }

      const body = (req.body ?? {}) as Record<string, unknown>
      const nextStatus =
        body.status === 'paid' || body.status === 'pending' || body.status === 'overdue'
          ? body.status
          : existing.status
      const nextMethod =
        body.payment_method === 'card' || body.payment_method === 'cash' || body.payment_method === 'transfer'
          ? body.payment_method
          : existing.paymentMethod
      const nextRef =
        typeof body.reference_code === 'string' ? body.reference_code.trim() : existing.referenceCode
      const nextNotes = typeof body.notes === 'string' ? body.notes.trim() : existing.notes
      const nextPaidAt =
        nextStatus === 'paid' ? (existing.paidAt ?? new Date()) : null

      const [updated] = await db
        .update(payments)
        .set({
          status: nextStatus,
          paymentMethod: nextMethod,
          referenceCode: nextRef,
          notes: nextNotes,
          paidAt: nextPaidAt,
          recordedBy: actor.fullName,
        })
        .where(eq(payments.id, existing.id))
        .returning()

      await addAudit(
        actor,
        'payment.updated',
        'payment',
        existing.id,
        `تغییر وضعیت پرداخت ${existing.periodLabel} (${existing.residentName}) به ${nextStatus}`,
      )

      if (nextStatus !== existing.status) {
        await pushNotification(
          existing.userId,
          nextStatus === 'paid' ? 'تأیید تسویه شهریه' : nextStatus === 'overdue' ? 'هشدار سررسید شهریه' : 'به‌روزرسانی وضعیت صورت‌حساب',
          `وضعیت صورت‌حساب ${existing.periodLabel} به «${nextStatus === 'paid' ? 'پرداخت‌شده' : nextStatus === 'overdue' ? 'معوق' : 'در انتظار'}» تغییر یافت.`,
          nextStatus === 'paid' ? 'success' : nextStatus === 'overdue' ? 'warning' : 'info',
        )
      }

      const [linkedReq] = await db
        .select()
        .from(requests)
        .where(eq(requests.id, updated!.requestId))
        .limit(1)
      const [blk] = updated!.blockId
        ? await db.select().from(blocks).where(eq(blocks.id, updated!.blockId)).limit(1)
        : [undefined]

      res.json({
        id: updated!.id,
        request_id: updated!.requestId,
        tracking_code: linkedReq?.trackingCode ?? '—',
        user_id: updated!.userId,
        resident_name: updated!.residentName,
        block_id: updated!.blockId,
        block_name: blk?.name ?? '—',
        amount_toman: updated!.amountToman,
        period_label: updated!.periodLabel,
        payment_method: updated!.paymentMethod,
        status: updated!.status,
        reference_code: updated!.referenceCode,
        notes: updated!.notes,
        recorded_by: updated!.recordedBy,
        paid_at: updated!.paidAt?.toISOString() ?? null,
        due_date: updated!.dueDate.toISOString(),
        created_at: updated!.createdAt.toISOString(),
      })
    } catch (err) {
      console.error('Update payment error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'به‌روزرسانی پرداخت انجام نشد.',
      })
    }
  })

  app.get('/api/v1/resident/payments', async (req, res) => {
    const user = await authenticateRequest(req, res)
    if (!user) return
    try {
      const [myRequests, allPayments, allBlocks] = await Promise.all([
        db
          .select()
          .from(requests)
          .where(or(eq(requests.applicantUserId, user.id), eq(requests.applicantEmail, user.email))),
        db.select().from(payments).orderBy(desc(payments.dueDate)),
        db.select().from(blocks),
      ])

      const myReqIds = new Set(myRequests.map((r) => r.id))
      const blockMap = new Map(allBlocks.map((b) => [b.id, b]))
      const reqMap = new Map(myRequests.map((r) => [r.id, r]))

      const mine = allPayments.filter((p) => p.userId === user.id || myReqIds.has(p.requestId))
      res.json({
        summary: {
          total_paid_toman: mine
            .filter((p) => p.status === 'paid')
            .reduce((sum, p) => sum + p.amountToman, 0),
          total_pending_toman: mine
            .filter((p) => p.status === 'pending')
            .reduce((sum, p) => sum + p.amountToman, 0),
          total_overdue_toman: mine
            .filter((p) => p.status === 'overdue')
            .reduce((sum, p) => sum + p.amountToman, 0),
        },
        items: mine.map((p) => {
          const blk = p.blockId ? blockMap.get(p.blockId) : undefined
          const linkedReq = reqMap.get(p.requestId)
          return {
            id: p.id,
            request_id: p.requestId,
            tracking_code: linkedReq?.trackingCode ?? '—',
            user_id: p.userId,
            resident_name: p.residentName,
            block_id: p.blockId,
            block_name: blk?.name ?? '—',
            amount_toman: p.amountToman,
            period_label: p.periodLabel,
            payment_method: p.paymentMethod,
            status: p.status,
            reference_code: p.referenceCode,
            notes: p.notes,
            recorded_by: p.recordedBy,
            paid_at: p.paidAt?.toISOString() ?? null,
            due_date: p.dueDate.toISOString(),
            created_at: p.createdAt.toISOString(),
          }
        }),
      })
    } catch (err) {
      console.error('Resident payments error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'دریافت صورت‌حساب‌های شما با خطا مواجه شد.',
      })
    }
  })

  // -------------------------------------------------------------------------
  // Maintenance Tickets API (/api/v1/admin/maintenance, /api/v1/resident/maintenance)
  // -------------------------------------------------------------------------

  app.get('/api/v1/admin/maintenance', async (req, res) => {
    const actor = await requireStaff(req, res)
    if (!actor) return
    try {
      const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : 'all'
      const priorityFilter = typeof req.query.priority === 'string' ? req.query.priority.trim() : 'all'
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : ''

      const [allTickets, allBlocks, allRooms, allBeds] = await Promise.all([
        db.select().from(maintenanceTickets).orderBy(desc(maintenanceTickets.createdAt)),
        db.select().from(blocks),
        db.select().from(rooms),
        db.select().from(beds),
      ])

      const blockMap = new Map(allBlocks.map((b) => [b.id, b]))
      const roomMap = new Map(allRooms.map((r) => [r.id, r]))
      const bedMap = new Map(allBeds.map((b) => [b.id, b]))

      const filtered = allTickets.filter((t) => {
        if (!canAccessBlock(actor, t.blockId)) return false
        if (statusFilter && statusFilter !== 'all' && t.status !== statusFilter) return false
        if (priorityFilter && priorityFilter !== 'all' && t.priority !== priorityFilter) return false
        if (!q) return true
        const room = roomMap.get(t.roomId)
        return (
          t.title.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          t.reportedByName.toLowerCase().includes(q) ||
          (room?.roomNumber.toLowerCase().includes(q) ?? false)
        )
      })

      res.json({
        items: filtered.map((t) => {
          const blk = blockMap.get(t.blockId)
          const rm = roomMap.get(t.roomId)
          const bd = t.bedId ? bedMap.get(t.bedId) : undefined
          return {
            id: t.id,
            block_id: t.blockId,
            block_name: blk?.name ?? '—',
            block_code: blk?.code ?? '',
            room_id: t.roomId,
            room_number: rm?.roomNumber ?? '—',
            bed_id: t.bedId,
            bed_label: bd?.label ?? null,
            reported_by_user_id: t.reportedByUserId,
            reported_by_name: t.reportedByName,
            title: t.title,
            description: t.description,
            priority: t.priority,
            status: t.status,
            resolved_at: t.resolvedAt?.toISOString() ?? null,
            created_at: t.createdAt.toISOString(),
            updated_at: t.updatedAt.toISOString(),
          }
        }),
      })
    } catch (err) {
      console.error('List admin maintenance error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'دریافت تیکت‌های تعمیرات با خطا مواجه شد.',
      })
    }
  })

  app.post('/api/v1/admin/maintenance', async (req, res) => {
    const actor = await requireStaff(req, res)
    if (!actor) return
    try {
      const body = (req.body ?? {}) as Record<string, unknown>
      const roomId = typeof body.room_id === 'string' ? body.room_id.trim() : ''
      const bedId = typeof body.bed_id === 'string' && body.bed_id.trim() ? body.bed_id.trim() : null
      const title = typeof body.title === 'string' ? body.title.trim() : ''
      const description = typeof body.description === 'string' ? body.description.trim() : ''
      const priority =
        body.priority === 'low' || body.priority === 'high' || body.priority === 'medium'
          ? body.priority
          : 'medium'
      const lockBed = Boolean(body.lock_bed)

      const errors: FieldError[] = []
      const [roomRow] = await db.select().from(rooms).where(eq(rooms.id, roomId)).limit(1)
      if (!roomRow) {
        errors.push({ field: 'room_id', message: 'اتاق معتبر انتخاب کنید.', type: 'value_error' })
      }
      if (title.length < 3 || title.length > 140) {
        errors.push({ field: 'title', message: 'عنوان خرابی باید بین ۳ تا ۱۴۰ کاراکتر باشد.', type: 'value_error' })
      }
      if (errors.length > 0) {
        sendProblem(req, res, {
          status: 422,
          code: 'validation_error',
          title: 'Validation failed',
          detail: 'اطلاعات تیکت تعمیرات معتبر نیست.',
          errors,
        })
        return
      }

      if (!canAccessBlock(actor, roomRow!.blockId)) {
        sendProblem(req, res, {
          status: 403,
          code: 'forbidden',
          title: 'Scope denied',
          detail: 'دسترسی به این بلوک مجاز نیست.',
        })
        return
      }

      let validBed: typeof beds.$inferSelect | undefined
      if (bedId) {
        const [foundBed] = await db.select().from(beds).where(eq(beds.id, bedId)).limit(1)
        if (!foundBed || foundBed.roomId !== roomRow!.id) {
          sendProblem(req, res, {
            status: 422,
            code: 'validation_error',
            title: 'Invalid bed',
            detail: 'تخت انتخاب‌شده متعلق به این اتاق نیست.',
          })
          return
        }
        validBed = foundBed
      }

      const id = `mnt-${crypto.randomUUID().slice(0, 8)}`
      const created = await db.transaction(async (tx) => {
        if (lockBed && validBed && validBed.status === 'available') {
          await tx.update(beds).set({ status: 'maintenance' }).where(eq(beds.id, validBed.id))
        }
        const [ticket] = await tx
          .insert(maintenanceTickets)
          .values({
            id,
            blockId: roomRow!.blockId,
            roomId: roomRow!.id,
            bedId: validBed?.id ?? null,
            reportedByUserId: actor.id,
            reportedByName: actor.fullName,
            title,
            description,
            priority,
            status: 'open',
          })
          .returning()
        return ticket!
      })

      const [blk] = await db.select().from(blocks).where(eq(blocks.id, roomRow!.blockId)).limit(1)
      await addAudit(
        actor,
        'maintenance.created',
        'maintenance',
        created.id,
        `ثبت تیکت تعمیرات «${title}» در اتاق ${roomRow!.roomNumber} (${blk?.code ?? ''})`,
      )

      res.status(201).json({
        id: created.id,
        block_id: created.blockId,
        block_name: blk?.name ?? '—',
        block_code: blk?.code ?? '',
        room_id: created.roomId,
        room_number: roomRow!.roomNumber,
        bed_id: created.bedId,
        bed_label: validBed?.label ?? null,
        reported_by_user_id: created.reportedByUserId,
        reported_by_name: created.reportedByName,
        title: created.title,
        description: created.description,
        priority: created.priority,
        status: created.status,
        resolved_at: null,
        created_at: created.createdAt.toISOString(),
        updated_at: created.updatedAt.toISOString(),
      })
    } catch (err) {
      console.error('Create maintenance error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'ثبت تیکت تعمیرات انجام نشد.',
      })
    }
  })

  app.patch('/api/v1/admin/maintenance/:id', async (req, res) => {
    const actor = await requireStaff(req, res)
    if (!actor) return
    try {
      const ticketId = String(req.params.id || '')
      const [existing] = await db
        .select()
        .from(maintenanceTickets)
        .where(eq(maintenanceTickets.id, ticketId))
        .limit(1)
      if (!existing) {
        sendProblem(req, res, {
          status: 404,
          code: 'not_found',
          title: 'Ticket not found',
          detail: 'تیکت تعمیرات یافت نشد.',
        })
        return
      }
      if (!canAccessBlock(actor, existing.blockId)) {
        sendProblem(req, res, {
          status: 403,
          code: 'forbidden',
          title: 'Scope denied',
          detail: 'دسترسی به این تیکت مجاز نیست.',
        })
        return
      }

      const body = (req.body ?? {}) as Record<string, unknown>
      const nextStatus =
        body.status === 'open' || body.status === 'in_progress' || body.status === 'resolved'
          ? body.status
          : existing.status
      const nextPriority =
        body.priority === 'low' || body.priority === 'medium' || body.priority === 'high'
          ? body.priority
          : existing.priority
      const nextDescription =
        typeof body.description === 'string' ? body.description.trim() : existing.description
      const reopenBed = body.reopen_bed !== false
      const now = new Date()

      const updated = await db.transaction(async (tx) => {
        if (nextStatus === 'resolved' && reopenBed && existing.bedId) {
          const [bd] = await tx.select().from(beds).where(eq(beds.id, existing.bedId)).limit(1)
          if (bd && bd.status === 'maintenance') {
            await tx.update(beds).set({ status: 'available' }).where(eq(beds.id, bd.id))
          }
        }
        const [u] = await tx
          .update(maintenanceTickets)
          .set({
            status: nextStatus,
            priority: nextPriority,
            description: nextDescription,
            resolvedAt: nextStatus === 'resolved' ? (existing.resolvedAt ?? now) : null,
            updatedAt: now,
          })
          .where(eq(maintenanceTickets.id, existing.id))
          .returning()
        return u!
      })

      await addAudit(
        actor,
        'maintenance.updated',
        'maintenance',
        existing.id,
        `تغییر وضعیت تیکت «${existing.title}» به ${nextStatus}`,
      )

      if (existing.reportedByUserId && nextStatus !== existing.status) {
        await pushNotification(
          existing.reportedByUserId,
          'به‌روزرسانی وضعیت تعمیرات',
          `گزارش خرابی «${existing.title}» به وضعیت «${nextStatus === 'resolved' ? 'رفع‌شده' : nextStatus === 'in_progress' ? 'در دست اقدام' : 'باز'}» تغییر یافت.`,
          nextStatus === 'resolved' ? 'success' : 'info',
        )
      }

      const [[blk], [rm], bdArr] = await Promise.all([
        db.select().from(blocks).where(eq(blocks.id, updated.blockId)).limit(1),
        db.select().from(rooms).where(eq(rooms.id, updated.roomId)).limit(1),
        updated.bedId
          ? db.select().from(beds).where(eq(beds.id, updated.bedId)).limit(1)
          : Promise.resolve([]),
      ])

      res.json({
        id: updated.id,
        block_id: updated.blockId,
        block_name: blk?.name ?? '—',
        block_code: blk?.code ?? '',
        room_id: updated.roomId,
        room_number: rm?.roomNumber ?? '—',
        bed_id: updated.bedId,
        bed_label: bdArr[0]?.label ?? null,
        reported_by_user_id: updated.reportedByUserId,
        reported_by_name: updated.reportedByName,
        title: updated.title,
        description: updated.description,
        priority: updated.priority,
        status: updated.status,
        resolved_at: updated.resolvedAt?.toISOString() ?? null,
        created_at: updated.createdAt.toISOString(),
        updated_at: updated.updatedAt.toISOString(),
      })
    } catch (err) {
      console.error('Update maintenance error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'به‌روزرسانی تیکت تعمیرات انجام نشد.',
      })
    }
  })

  app.get('/api/v1/resident/maintenance', async (req, res) => {
    const user = await authenticateRequest(req, res)
    if (!user) return
    try {
      const [myTickets, allBlocks, allRooms, allBeds] = await Promise.all([
        db
          .select()
          .from(maintenanceTickets)
          .where(eq(maintenanceTickets.reportedByUserId, user.id))
          .orderBy(desc(maintenanceTickets.createdAt)),
        db.select().from(blocks),
        db.select().from(rooms),
        db.select().from(beds),
      ])

      const blockMap = new Map(allBlocks.map((b) => [b.id, b]))
      const roomMap = new Map(allRooms.map((r) => [r.id, r]))
      const bedMap = new Map(allBeds.map((b) => [b.id, b]))

      const activeBed = allBeds.find(
        (b) => b.occupantUserId === user.id && (b.status === 'occupied' || b.status === 'reserved'),
      )

      res.json({
        can_submit: Boolean(activeBed),
        items: myTickets.map((t) => {
          const blk = blockMap.get(t.blockId)
          const rm = roomMap.get(t.roomId)
          const bd = t.bedId ? bedMap.get(t.bedId) : undefined
          return {
            id: t.id,
            block_id: t.blockId,
            block_name: blk?.name ?? '—',
            block_code: blk?.code ?? '',
            room_id: t.roomId,
            room_number: rm?.roomNumber ?? '—',
            bed_id: t.bedId,
            bed_label: bd?.label ?? null,
            reported_by_user_id: t.reportedByUserId,
            reported_by_name: t.reportedByName,
            title: t.title,
            description: t.description,
            priority: t.priority,
            status: t.status,
            resolved_at: t.resolvedAt?.toISOString() ?? null,
            created_at: t.createdAt.toISOString(),
            updated_at: t.updatedAt.toISOString(),
          }
        }),
      })
    } catch (err) {
      console.error('Resident maintenance list error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'دریافت تیکت‌های تعمیرات با خطا مواجه شد.',
      })
    }
  })

  app.post('/api/v1/resident/maintenance', async (req, res) => {
    const user = await authenticateRequest(req, res)
    if (!user) return
    try {
      const allBeds = await db.select().from(beds)
      const activeBed = allBeds.find(
        (b) => b.occupantUserId === user.id && (b.status === 'occupied' || b.status === 'reserved'),
      )
      if (!activeBed) {
        sendProblem(req, res, {
          status: 403,
          code: 'no_active_residency',
          title: 'No active residency',
          detail: 'فقط ساکنان دارای تخت یا رزرو فعال می‌توانند گزارش خرابی ثبت کنند.',
        })
        return
      }

      const [roomRow] = await db.select().from(rooms).where(eq(rooms.id, activeBed.roomId)).limit(1)
      if (!roomRow) {
        sendProblem(req, res, {
          status: 404,
          code: 'not_found',
          title: 'Room not found',
          detail: 'اتاق شما یافت نشد.',
        })
        return
      }

      const body = (req.body ?? {}) as Record<string, unknown>
      const title = typeof body.title === 'string' ? body.title.trim() : ''
      const description = typeof body.description === 'string' ? body.description.trim() : ''
      const priority =
        body.priority === 'low' || body.priority === 'high' || body.priority === 'medium'
          ? body.priority
          : 'medium'

      if (title.length < 3 || title.length > 140) {
        sendProblem(req, res, {
          status: 422,
          code: 'validation_error',
          title: 'Validation failed',
          detail: 'عنوان مشکل باید بین ۳ تا ۱۴۰ کاراکتر باشد.',
        })
        return
      }

      const id = `mnt-${crypto.randomUUID().slice(0, 8)}`
      const [created] = await db
        .insert(maintenanceTickets)
        .values({
          id,
          blockId: roomRow.blockId,
          roomId: roomRow.id,
          bedId: activeBed.id,
          reportedByUserId: user.id,
          reportedByName: user.fullName,
          title,
          description,
          priority,
          status: 'open',
        })
        .returning()

      const [blk] = await db.select().from(blocks).where(eq(blocks.id, roomRow.blockId)).limit(1)
      await addAudit(
        user,
        'maintenance.reported',
        'maintenance',
        created!.id,
        `گزارش خرابی «${title}» توسط ${user.fullName} در اتاق ${roomRow.roomNumber}`,
      )

      res.status(201).json({
        id: created!.id,
        block_id: created!.blockId,
        block_name: blk?.name ?? '—',
        block_code: blk?.code ?? '',
        room_id: created!.roomId,
        room_number: roomRow.roomNumber,
        bed_id: created!.bedId,
        bed_label: activeBed.label,
        reported_by_user_id: created!.reportedByUserId,
        reported_by_name: created!.reportedByName,
        title: created!.title,
        description: created!.description,
        priority: created!.priority,
        status: created!.status,
        resolved_at: null,
        created_at: created!.createdAt.toISOString(),
        updated_at: created!.updatedAt.toISOString(),
      })
    } catch (err) {
      console.error('Resident maintenance create error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'ثبت گزارش خرابی انجام نشد.',
      })
    }
  })

  // -------------------------------------------------------------------------
  // T-11: In-app Notifications API (/api/v1/notifications/*)
  // -------------------------------------------------------------------------

  app.get('/api/v1/notifications', async (req, res) => {
    const user = await authenticateRequest(req, res)
    if (!user) return
    try {
      const items = await db
        .select()
        .from(notifications)
        .where(eq(notifications.userId, user.id))
        .orderBy(desc(notifications.createdAt))
        .limit(50)

      const unreadCount = items.filter((n) => !n.isRead).length
      res.json({
        items: items.map((n) => ({
          id: n.id,
          title: n.title,
          body: n.body,
          type: n.type,
          is_read: n.isRead,
          created_at: n.createdAt.toISOString(),
        })),
        unread_count: unreadCount,
      })
    } catch (err) {
      console.error('List notifications error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'خطا در دریافت اعلان‌ها.',
      })
    }
  })

  app.post('/api/v1/notifications/read-all', async (req, res) => {
    const user = await authenticateRequest(req, res)
    if (!user) return
    try {
      await db
        .update(notifications)
        .set({ isRead: true })
        .where(and(eq(notifications.userId, user.id), eq(notifications.isRead, false)))
      res.json({ ok: true })
    } catch (err) {
      console.error('Mark all notifications read error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'به‌روزرسانی اعلان‌ها انجام نشد.',
      })
    }
  })

  app.post('/api/v1/notifications/:id/read', async (req, res) => {
    const user = await authenticateRequest(req, res)
    if (!user) return
    try {
      const notifId = String(req.params.id || '')
      const [updated] = await db
        .update(notifications)
        .set({ isRead: true })
        .where(and(eq(notifications.id, notifId), eq(notifications.userId, user.id)))
        .returning()

      if (!updated) {
        sendProblem(req, res, {
          status: 404,
          code: 'not_found',
          title: 'Notification not found',
          detail: 'اعلان مورد نظر یافت نشد.',
        })
        return
      }

      res.json({
        id: updated.id,
        title: updated.title,
        body: updated.body,
        type: updated.type,
        is_read: updated.isRead,
        created_at: updated.createdAt.toISOString(),
      })
    } catch (err) {
      console.error('Mark notification read error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'به‌روزرسانی اعلان انجام نشد.',
      })
    }
  })

  // -------------------------------------------------------------------------
  // T-12: Management Reports & Safe CSV Export (/api/v1/admin/reports*)
  // -------------------------------------------------------------------------

  app.get('/api/v1/admin/reports', async (req, res) => {
    const actor = await requireStaff(req, res)
    if (!actor) return
    try {
      const [allBlocks, allRooms, allBeds, allRequests, allPayments] = await Promise.all([
        db.select().from(blocks).where(eq(blocks.archived, false)),
        db.select().from(rooms),
        db.select().from(beds),
        db.select().from(requests).orderBy(desc(requests.createdAt)),
        db.select().from(payments),
      ])

      const scopedBlocks = allBlocks.filter((b) => canAccessBlock(actor, b.id))
      const scopedBlockIds = new Set(scopedBlocks.map((b) => b.id))
      const scopedRooms = allRooms.filter((r) => scopedBlockIds.has(r.blockId))
      const roomMap = new Map(scopedRooms.map((r) => [r.id, r]))
      const scopedBeds = allBeds.filter((b) => roomMap.has(b.roomId))
      const scopedRequests = allRequests.filter(
        (r) => r.status !== 'draft' && (!r.preferredBlockId || scopedBlockIds.has(r.preferredBlockId)),
      )
      const scopedPayments = allPayments.filter(
        (p) => !p.blockId || scopedBlockIds.has(p.blockId),
      )

      const collectedPaymentsToman = scopedPayments
        .filter((p) => p.status === 'paid')
        .reduce((sum, p) => sum + p.amountToman, 0)
      const pendingPaymentsToman = scopedPayments
        .filter((p) => p.status === 'pending' || p.status === 'overdue')
        .reduce((sum, p) => sum + p.amountToman, 0)

      const funnelStatuses = [
        'submitted',
        'under_review',
        'info_requested',
        'approved',
        'waitlisted',
        'allocated',
        'checked_in',
        'completed',
        'rejected',
        'cancelled',
        'withdrawn',
      ] as const

      const funnel = funnelStatuses.map((status) => ({
        status,
        count: scopedRequests.filter((r) => r.status === status).length,
      }))

      const approvedOrProgressed = scopedRequests.filter((r) =>
        ['approved', 'allocated', 'checked_in', 'completed'].includes(r.status),
      ).length
      const rejectedCount = scopedRequests.filter((r) => r.status === 'rejected').length
      const decidedTotal = approvedOrProgressed + rejectedCount
      const approvalRate = decidedTotal > 0 ? Math.round((approvedOrProgressed / decidedTotal) * 100) : 0

      let totalProjectedRevenue = 0
      const blockUtilization = scopedBlocks.map((block) => {
        const bRooms = scopedRooms.filter((r) => r.blockId === block.id)
        const bRoomMap = new Map(bRooms.map((r) => [r.id, r]))
        const bBeds = scopedBeds.filter((b) => bRoomMap.has(b.roomId))
        const occ = bBeds.filter((b) => b.status === 'occupied').length
        const resv = bBeds.filter((b) => b.status === 'reserved').length
        const avail = bBeds.filter((b) => b.status === 'available').length
        const maint = bBeds.filter((b) => b.status === 'maintenance').length
        const revenue = bBeds
          .filter((b) => b.status === 'occupied' || b.status === 'reserved')
          .reduce((sum, bed) => sum + (bRoomMap.get(bed.roomId)?.monthlyFeeToman ?? 0), 0)
        totalProjectedRevenue += revenue
        return {
          id: block.id,
          name: block.name,
          code: block.code,
          total_rooms: bRooms.length,
          total_beds: bBeds.length,
          occupied_beds: occ,
          reserved_beds: resv,
          available_beds: avail,
          maintenance_beds: maint,
          occupancy_rate: bBeds.length > 0 ? Math.round(((occ + resv) / bBeds.length) * 100) : 0,
          projected_monthly_revenue_toman: revenue,
        }
      })

      const totalBeds = scopedBeds.length
      const usedBeds = scopedBeds.filter((b) => b.status === 'occupied' || b.status === 'reserved').length
      const occupiedBeds = scopedBeds.filter((b) => b.status === 'occupied').length

      const reasonCounts = new Map<string, number>()
      for (const item of scopedRequests) {
        if (item.status === 'rejected') {
          const reason = (item.rejectionReason || item.managerNote || 'سایر موارد').trim() || 'سایر موارد'
          reasonCounts.set(reason, (reasonCounts.get(reason) ?? 0) + 1)
        }
      }
      const rejectionReasons = Array.from(reasonCounts.entries())
        .map(([reason, count]) => ({ reason, count }))
        .sort((a, b) => b.count - a.count)

      res.json({
        summary: {
          total_requests: scopedRequests.length,
          active_residents: occupiedBeds,
          approval_rate: approvalRate,
          occupancy_rate: totalBeds > 0 ? Math.round((usedBeds / totalBeds) * 100) : 0,
          projected_monthly_revenue_toman: totalProjectedRevenue,
          collected_payments_toman: collectedPaymentsToman,
          pending_payments_toman: pendingPaymentsToman,
        },
        funnel,
        block_utilization: blockUtilization,
        rejection_reasons: rejectionReasons,
      })
    } catch (err) {
      console.error('Admin reports error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'تهیه گزارش مدیریتی با خطا مواجه شد.',
      })
    }
  })

  app.get('/api/v1/admin/reports/export.csv', async (req, res) => {
    const actor = await requireStaff(req, res)
    if (!actor) return
    try {
      const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : 'all'
      const [allRequests, allBeds, allRooms, allBlocks] = await Promise.all([
        db.select().from(requests).orderBy(desc(requests.createdAt)),
        db.select().from(beds),
        db.select().from(rooms),
        db.select().from(blocks),
      ])

      const filtered = allRequests.filter((r) => {
        if (r.status === 'draft') return false
        if (!canAccessBlock(actor, r.preferredBlockId)) return false
        if (statusFilter && statusFilter !== 'all' && r.status !== statusFilter) return false
        return true
      })

      const enriched = enrichRequestRows(filtered, allBeds, allRooms, allBlocks)
      const headers = [
        'کد پیگیری',
        'نام متقاضی',
        'ایمیل',
        'شماره تماس',
        'دانشگاه یا سازمان',
        'بلوک درخواستی',
        'وضعیت',
        'تخت تخصیص‌یافته',
        'مدت اقامت (ماه)',
        'تاریخ ثبت',
      ]

      const rows = enriched.map((item) =>
        [
          sanitizeCsvCell(item.tracking_code),
          sanitizeCsvCell(item.applicant_name),
          sanitizeCsvCell(item.applicant_email),
          sanitizeCsvCell(item.applicant_phone),
          sanitizeCsvCell(item.university_or_org),
          sanitizeCsvCell(item.preferred_block_name || 'بدون اولویت'),
          sanitizeCsvCell(item.status),
          sanitizeCsvCell(item.assigned_bed_label || '—'),
          sanitizeCsvCell(item.desired_months ?? 4),
          sanitizeCsvCell(item.created_at),
        ].join(','),
      )

      const csvBody = '\uFEFF' + [headers.map((h) => sanitizeCsvCell(h)).join(','), ...rows].join('\r\n')

      await addAudit(
        actor,
        'report.exported_csv',
        'request',
        'export',
        `دریافت خروجی CSV درخواست‌ها (${enriched.length} ردیف)`,
      )

      res.setHeader('Content-Type', 'text/csv; charset=utf-8')
      res.setHeader('Content-Disposition', 'attachment; filename="sara-requests-report.csv"')
      res.send(csvBody)
    } catch (err) {
      console.error('Export CSV error:', err)
      sendProblem(req, res, {
        status: 500,
        code: 'internal_error',
        title: 'Internal server error',
        detail: 'تولید خروجی CSV با خطا مواجه شد.',
      })
    }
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

  // Frontend serving
  if (options.includeFrontend !== false) {
    const webRoot = path.resolve(__dirname, 'apps/web')
    const distDir = path.resolve(webRoot, 'dist')

    if (process.env.NODE_ENV === 'production' && fs.existsSync(distDir)) {
      app.use(express.static(distDir))
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'))
      })
    } else {
      const viteReady = import('vite').then(({ createServer: createViteServer }) =>
        createViteServer({
          root: webRoot,
          configFile: path.resolve(webRoot, 'vite.config.ts'),
          server: {
            middlewareMode: true,
            hmr: false,
            ws: false,
          },
          appType: 'spa',
        }),
      )
      app.use(async (req, res, next) => {
        try {
          const vite = await viteReady
          vite.middlewares(req, res, next)
        } catch (err) {
          next(err)
        }
      })
    }
  }

  return app
}

async function startServer(): Promise<void> {
  const app = await createApiApp({ includeFrontend: true, enableRateLimit: true })

  const slaTimer = setInterval(() => {
    expireStaleReservationsNow().catch((err) => {
      console.error('Background SLA expiry sweep failed:', err)
    })
  }, 15 * 60 * 1000)
  slaTimer.unref()

  const server = app.listen(PORT, HOST, () => {
    console.log(`SARA server listening on http://${HOST}:${PORT}`)
  })
  server.on('error', (err) => {
    console.error('SARA server error:', err)
    process.exit(1)
  })
}

const isMainModule =
  typeof process.argv[1] === 'string' && path.resolve(process.argv[1]) === __filename
if (isMainModule) {
  startServer().catch((err) => {
    console.error('Failed to start SARA server:', err)
    process.exit(1)
  })
}
