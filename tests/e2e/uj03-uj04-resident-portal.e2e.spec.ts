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

describe('E2E UJ-03 & UJ-04: Resident Catalog, Request Lifecycle, Admission Slip, Payments, Maintenance & Profile', () => {
  let server: E2eServerHandle
  const runId = Date.now().toString(36)
  const applicantEmail = `e2e.resident.${runId}@sara.ir`
  const createdRequestIds: string[] = []
  const createdTicketIds: string[] = []

  beforeAll(async () => {
    server = await startE2eServer({ enableRateLimit: false })
  })

  afterAll(async () => {
    await cleanupE2eArtifacts({
      emails: [applicantEmail],
      requestIds: createdRequestIds,
      ticketIds: createdTicketIds,
    })
    await server.close()
  })

  it('UJ-03: browses catalog in SPA, saves draft, enforces duplicate block guard, submits, resubmits after info_requested, and withdraws', async () => {
    const resident = createBrowserSession(server.baseUrl)
    const reg = await resident.register({
      full_name: 'مینا رادمنش',
      email: applicantEmail,
      password: 'ResidentPass2026!',
      phone: '09127770011',
    })
    expect(reg.status).toBe(201)

    // Mount real SPA at /login with a fresh browser session and sign in via LoginView
    const residentUi = createBrowserSession(server.baseUrl)
    const spa = await mountRealSpa(residentUi, '/login')
    try {
      await spa.setInput('#email', applicantEmail)
      await spa.setInput('#password', 'ResidentPass2026!')
      await spa.wrapper.find('form').trigger('submit')

      await spa.waitFor(() => spa.router.currentRoute.value.name === 'dashboard')
      await spa.waitForText('بلوک بهار')
      await spa.waitForText('بلوک سرو')

      // Filter catalog using real UI select
      const selects = spa.wrapper.findAll('select')
      expect(selects.length).toBeGreaterThanOrEqual(2)
      await selects[0]!.setValue('block-bahar')
      await spa.flush()
      expect(spa.wrapper.text()).toContain('اتاق ۱۰۱')

      // Open request modal and save draft via UI
      await spa.clickButton('ثبت درخواست در این بلوک')
      await spa.waitForText('فرم درخواست اسکان')

      const modalInputs = spa.wrapper.findAll('input[type="text"]')
      await modalInputs[0]!.setValue('0019283746') // national_code
      await modalInputs[1]!.setValue('09127770011') // phone
      await modalInputs[2]!.setValue('دانشگاه تهران — مهندسی کامپیوتر') // university_or_org
      await spa.clickButton('ذخیره پیش‌نویس')

      // Redirects to ResidentRequestsTab and shows saved draft
      await spa.waitForText('درخواست‌های اسکان من')
      await spa.waitForText('پیش‌نویس')

      // Duplicate active request in same block is blocked with 409
      const dupRes = await resident.api('/resident/requests', {
        method: 'POST',
        body: {
          preferred_block_id: 'block-bahar',
          national_code: '0019283746',
          university_or_org: 'دانشگاه تهران',
          phone: '09127770011',
          desired_months: 4,
          mode: 'submit',
        },
      })
      expect(dupRes.status).toBe(409)
      expect(dupRes.data.code).toBe('duplicate_active_request')

      // Submit draft from UI
      await spa.clickButton('ارسال نهایی')
      await spa.waitForText('ثبت‌شده')

      const myListRes = await resident.api<{ items: Array<{ id: string; status: string }> }>('/resident/requests')
      const primaryReq = myListRes.data.items[0]
      expect(primaryReq?.status).toBe('submitted')
      if (primaryReq) createdRequestIds.push(primaryReq.id)

      // Manager requests additional info -> resident resubmits via UI modal
      const manager = createBrowserSession(server.baseUrl)
      expect((await manager.login('manager@sara.ir', 'Manager12345!')).status).toBe(200)
      const infoReqRes = await manager.api(`/admin/requests/${primaryReq!.id}/transition`, {
        method: 'POST',
        body: { action: 'request_info', note: 'کارت دانشجویی ارسال شود.' },
      })
      expect(infoReqRes.status).toBe(200)
      expect(infoReqRes.data.status).toBe('info_requested')

      // Refresh resident tab view to see info_requested and resubmit
      await spa.clickButton('مشاهده کاتالوگ و ثبت درخواست')
      await spa.waitForText('کاتالوگ خوابگاه‌ها')
      await spa.clickButton('درخواست‌های من')
      await spa.waitForText('تکمیل مدارک و ارسال مجدد')

      await spa.clickButton('تکمیل مدارک و ارسال مجدد')
      await spa.waitForText('پیام سرپرست: کارت دانشجویی ارسال شود.')
      const textarea = spa.wrapper.find('textarea')
      await textarea.setValue('تصویر کارت دانشجویی شماره ۴۰۱۱۱۲۳۴ پیوست شد.')
      await spa.clickButton('ارسال مجدد برای بررسی')

      await spa.waitForText('ثبت‌شده')

      // Create second request in another block and withdraw it
      const draft2 = await resident.api<{ id: string; status: string }>('/resident/requests', {
        method: 'POST',
        body: {
          preferred_block_id: 'block-sepidar',
          national_code: '0019283746',
          university_or_org: 'دانشگاه تهران',
          phone: '09127770011',
          desired_months: 6,
          mode: 'draft',
        },
      })
      expect(draft2.status).toBe(201)
      createdRequestIds.push(draft2.data.id)

      const withdrawRes = await resident.api(`/resident/requests/${draft2.data.id}/withdraw`, {
        method: 'POST',
      })
      expect(withdrawRes.status).toBe(200)
      expect(withdrawRes.data.status).toBe('withdrawn')

      // Non-allocated resident cannot submit maintenance ticket (403)
      const forbiddenMaint = await resident.api('/resident/maintenance', {
        method: 'POST',
        body: { title: 'نشت شیر آب', description: 'درخواست غیرمجاز بدون تخت', priority: 'low' },
      })
      expect(forbiddenMaint.status).toBe(403)
      expect(forbiddenMaint.data.code).toBe('no_active_residency')
    } finally {
      spa.unmount()
    }
  })

  it('UJ-04: verifies active resident allocation, printable admission slip modal, payment ledger, maintenance ticket, notifications, and profile/session updates', async () => {
    const activeResident = createBrowserSession(server.baseUrl)
    const spa = await mountRealSpa(activeResident, '/login')

    // Snapshot original resident profile to restore cleanly
    const [origRow] = await db
      .select()
      .from(users)
      .where(eq(users.email, 'resident@sara.ir'))
      .limit(1)

    try {
      await spa.setInput('#email', 'resident@sara.ir')
      await spa.setInput('#password', 'Resident12345!')
      await spa.wrapper.find('form').trigger('submit')

      await spa.waitFor(() => spa.router.currentRoute.value.name === 'dashboard')

      // Switch to My Requests & Allocation tab
      await spa.clickButton('درخواست‌ها و اسکان من')
      await spa.waitForText('اسکان فعال شما')
      await spa.waitForText('صورت‌حساب‌های شهریه و اجاره من')
      await spa.waitForText('آذر ۱۴۰۵')

      // Open printable Admission Slip modal
      await spa.clickButton('چاپ برگه اسکان')
      await spa.waitForText('برگه معرفی‌نامه اسکان و تحویل کلید')
      expect(spa.wrapper.find('.print-sheet').exists()).toBe(true)
      await spa.clickButton('بستن')

      // Navigate to Maintenance reporting tab and submit a real ticket
      await spa.clickButton('گزارش خرابی و تعمیرات')
      await spa.waitForText('ثبت گزارش خرابی جدید')
      await spa.clickButton('ثبت گزارش خرابی جدید')
      await spa.waitForText('ثبت گزارش خرابی و تعمیرات')
      const ticketTitle = `خرابی کلید چراغ مطالعه ${runId}`
      const modal = spa.wrapper.find('[role="dialog"]')
      await modal.find('input').setValue(ticketTitle)
      await modal.find('textarea').setValue('کلید چراغ بالای تخت ۱ لق شده است.')
      await spa.clickButton('ثبت تیکت')
      await spa.waitForText(ticketTitle)

      const maintList = await activeResident.api<{ items: Array<{ id: string; title: string }> }>(
        '/resident/maintenance',
      )
      const createdTicket = maintList.data.items.find((t) => t.title === ticketTitle)
      expect(createdTicket).toBeDefined()
      if (createdTicket) createdTicketIds.push(createdTicket.id)

      // Check notifications tab & mark read
      await spa.clickButton('اعلان‌ها و پیام‌ها')
      await spa.waitForText('صندوق پیام و اعلان‌های سامانه')

      // Check profile tab, update phone/name & view active sessions
      await spa.clickButton('پروفایل و امنیت')
      await spa.waitForText('اطلاعات هویتی و تماس')
      await spa.waitForText('نشست‌های فعال حساب')

      const profileInputs = spa.wrapper.findAll('input')
      await profileInputs[1]!.setValue('سارا محمدی (تست)')
      await spa.clickButton('ذخیره اطلاعات پروفایل')
      await spa.waitForText('اطلاعات پروفایل با موفقیت ذخیره شد.')
    } finally {
      if (origRow) {
        await db
          .update(users)
          .set({ fullName: origRow.fullName, phone: origRow.phone })
          .where(eq(users.id, origRow.id))
      }
      spa.unmount()
    }
  })
})
