import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  cleanupE2eArtifacts,
  createBrowserSession,
  mountRealSpa,
  startE2eServer,
  type E2eServerHandle,
} from './helpers/e2eHarness.ts'

describe('E2E UJ-07: System Admin Governance, RBAC Delegation, Audit Pagination & Formula-Safe CSV Reports', () => {
  let server: E2eServerHandle
  const runId = Date.now().toString(36)
  const tempUserEmail = `e2e.delegate.${runId}@sara.ir`
  const createdBlockIds: string[] = []
  const createdRequestIds: string[] = []
  const auditTargets: string[] = []

  beforeAll(async () => {
    server = await startE2eServer({ enableRateLimit: false })
  })

  afterAll(async () => {
    await cleanupE2eArtifacts({
      emails: [tempUserEmail],
      requestIds: createdRequestIds,
      blockIds: createdBlockIds,
      auditTargetIds: auditTargets,
    })
    await server.close()
  })

  it('UJ-07: creates & archives blocks with active-resident guard, delegates manager scope, suspends/reactivates users, paginates audit log, and exports formula-safe BOM CSV', async () => {
    const admin = createBrowserSession(server.baseUrl)
    expect((await admin.login('admin@sara.ir', 'Admin12345!')).status).toBe(200)

    // 1. Block governance: cannot archive block-bahar because active residents exist
    const archiveOccupied = await admin.api('/admin/blocks/block-bahar', {
      method: 'PATCH',
      body: { archived: true },
    })
    expect(archiveOccupied.status).toBe(409)
    expect(archiveOccupied.data.code).toBe('block_has_active_residents')

    // Create a new empty block and then archive it cleanly
    const code = `Z${runId.slice(-3).toUpperCase()}`
    const blockCreate = await admin.api<any>('/admin/blocks', {
      method: 'POST',
      body: {
        name: `بلوک آزمایشی ${runId}`,
        code,
        gender_policy: 'female',
        supervisor_name: 'خانم آزمایشی',
        floors: 2,
      },
    })
    expect(blockCreate.status).toBe(201)
    createdBlockIds.push(blockCreate.data.id)
    auditTargets.push(blockCreate.data.id)

    const blockArchive = await admin.api<any>(`/admin/blocks/${blockCreate.data.id}`, {
      method: 'PATCH',
      body: { archived: true },
    })
    expect(blockArchive.status).toBe(200)
    expect(blockArchive.data.archived).toBe(true)

    // 2. User & role delegation + suspension guard + self-demotion guard
    const delegateBrowser = createBrowserSession(server.baseUrl)
    const reg = await delegateBrowser.register({
      full_name: `سرپرست موقت ${runId}`,
      email: tempUserEmail,
      password: 'DelegatePass2026!',
    })
    expect(reg.status).toBe(201)
    const targetUserId = reg.data.user.id as string
    auditTargets.push(targetUserId)

    // Admin self-demotion is blocked (409)
    const meRes = await admin.api<{ id: string }>('/auth/me')
    const selfDemote = await admin.api(`/admin/users/${meRes.data.id}`, {
      method: 'PATCH',
      body: { role: 'user' },
    })
    expect(selfDemote.status).toBe(409)

    // Promote user to manager scoped to block-sepidar
    const promoteRes = await admin.api(`/admin/users/${targetUserId}`, {
      method: 'PATCH',
      body: { role: 'manager', managed_block_ids: ['block-sepidar'] },
    })
    expect(promoteRes.status).toBe(200)
    expect(promoteRes.data.role).toBe('manager')

    // Promoted manager can access block-sepidar rooms
    const reLoginDelegate = await delegateBrowser.login(tempUserEmail, 'DelegatePass2026!')
    expect(reLoginDelegate.status).toBe(200)
    const sepidarRooms = await delegateBrowser.api<{ blocks: Array<{ id: string }> }>('/admin/rooms')
    expect(sepidarRooms.status).toBe(200)
    expect(sepidarRooms.data.blocks.map((b) => b.id)).toEqual(['block-sepidar'])

    // Suspend user -> login returns 401 -> reactivate -> login returns 200
    expect((await admin.api(`/admin/users/${targetUserId}`, { method: 'PATCH', body: { status: 'suspended' } })).status).toBe(200)
    expect((await delegateBrowser.login(tempUserEmail, 'DelegatePass2026!')).status).toBe(401)
    expect((await admin.api(`/admin/users/${targetUserId}`, { method: 'PATCH', body: { status: 'active' } })).status).toBe(200)
    expect((await delegateBrowser.login(tempUserEmail, 'DelegatePass2026!')).status).toBe(200)

    // 3. Create request with CSV injection payload and verify CSV escaping + UTF-8 BOM
    const evilReq = await admin.api<any>('/admin/requests', {
      method: 'POST',
      body: {
        applicant_name: '=CMD("calc")',
        applicant_email: `e2e.csv.${runId}@example.com`,
        applicant_phone: '09123334455',
        university_or_org: '+SUM(A1:A2)',
        preferred_block_id: 'block-sepidar',
      },
    })
    expect(evilReq.status).toBe(201)
    createdRequestIds.push(evilReq.data.id)
    auditTargets.push(evilReq.data.id)

    const csvRes = await admin.api<string>('/admin/reports/export.csv')
    expect(csvRes.status).toBe(200)
    expect(Array.from(csvRes.rawBytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf])
    expect(csvRes.text.startsWith('\uFEFF')).toBe(true)
    expect(csvRes.text).toContain("'=CMD(\"\"calc\"\")")
    expect(csvRes.text).toContain("'+SUM(A1:A2)")

    // 4. Reports summary includes financial collections
    const reportRes = await admin.api<any>('/admin/reports')
    expect(reportRes.status).toBe(200)
    expect(typeof reportRes.data.summary.collected_payments_toman).toBe('number')
    expect(typeof reportRes.data.summary.pending_payments_toman).toBe('number')
    expect(Array.isArray(reportRes.data.funnel)).toBe(true)

    // 5. Paginated Audit API + SPA AdminAuditTab rendering
    const auditPage = await admin.api<any>('/admin/audit?page=1&page_size=3')
    expect(auditPage.status).toBe(200)
    expect(auditPage.data.page).toBe(1)
    expect(auditPage.data.page_size).toBe(3)
    expect(auditPage.data.total).toBeGreaterThanOrEqual(3)

    const adminBrowser = createBrowserSession(server.baseUrl)
    const spa = await mountRealSpa(adminBrowser, '/login')
    try {
      await spa.setInput('#email', 'admin@sara.ir')
      await spa.setInput('#password', 'Admin12345!')
      await spa.wrapper.find('form').trigger('submit')

      await spa.waitFor(() => spa.router.currentRoute.value.name === 'dashboard')
      await spa.clickButton('گزارش فعالیت‌ها')
      await spa.waitForText('همه رویدادها')
      await spa.waitForText('صفحه ۱ از')
    } finally {
      spa.unmount()
    }
  })
})
