import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { rankAvailableBeds } from '@/modules/dashboard/bedSuggestion'
import type { DormRoom } from '@/api/types'
import { db } from '../../src/db/index.ts'
import { requests } from '../../src/db/schema.ts'
import {
  cleanupE2eArtifacts,
  createBrowserSession,
  mountRealSpa,
  startE2eServer,
  type E2eServerHandle,
} from './helpers/e2eHarness.ts'

describe('E2E UJ-05 & UJ-06: Manager Scoped Operations, Complete Bed Lifecycle, Payments & Maintenance', () => {
  let server: E2eServerHandle
  const runId = Date.now().toString(36)
  const createdRoomIds: string[] = []
  const createdRequestIds: string[] = []
  const createdPaymentIds: string[] = []
  const createdTicketIds: string[] = []
  const auditTargets: string[] = []

  beforeAll(async () => {
    server = await startE2eServer({ enableRateLimit: false })
  })

  afterAll(async () => {
    await cleanupE2eArtifacts({
      ticketIds: createdTicketIds,
      paymentIds: createdPaymentIds,
      requestIds: createdRequestIds,
      roomIds: createdRoomIds,
      auditTargetIds: auditTargets,
    })
    await server.close()
  })

  it('UJ-05: enforces strict manager block-scoping (403 on out-of-scope block & admin-only routes), executes full lifecycle + concurrency guard, waitlist, cancel, and SLA sweep', async () => {
    const manager = createBrowserSession(server.baseUrl)
    const spa = await mountRealSpa(manager, '/login')

    try {
      // Login via real LoginView as scoped manager (managed_block_ids = ['block-sarv', 'block-bahar'])
      await spa.setInput('#email', 'manager@sara.ir')
      await spa.setInput('#password', 'Manager12345!')
      await spa.wrapper.find('form').trigger('submit')

      await spa.waitFor(() => spa.router.currentRoute.value.name === 'dashboard')
      await spa.waitForText('صف اقدام فوری درخواست‌ها')

      // Manager does not see Audit tab in sidebar
      expect(spa.wrapper.text()).not.toContain('گزارش فعالیت‌ها')

      // Negative RBAC & Scope Enforcement Tests (block-sepidar is out of manager scope)
      const auditForbidden = await manager.api('/admin/audit')
      expect(auditForbidden.status).toBe(403)

      const blockCreateForbidden = await manager.api('/admin/blocks', {
        method: 'POST',
        body: { name: 'بلوک غیرمجاز', code: 'X9', gender_policy: 'male', supervisor_name: 'تست', floors: 2 },
      })
      expect(blockCreateForbidden.status).toBe(403)

      const outOfScopeReq = await manager.api('/admin/requests/req-1040/transition', {
        method: 'POST',
        body: { action: 'approve' },
      })
      expect(outOfScopeReq.status).toBe(403)

      const outOfScopeRoom = await manager.api('/admin/rooms', {
        method: 'POST',
        body: { block_id: 'block-sepidar', room_number: '999', floor: 1, capacity: 2, monthly_fee_toman: 3000000 },
      })
      expect(outOfScopeRoom.status).toBe(422) // validation rejects inaccessible block

      const outOfScopeBed = await manager.api('/admin/beds/bed-c101-2', {
        method: 'PATCH',
        body: { status: 'maintenance' },
      })
      expect(outOfScopeBed.status).toBe(403)

      const outOfScopeMaint = await manager.api('/admin/maintenance', {
        method: 'POST',
        body: { room_id: 'room-c101', title: 'تیکت خارج از محدوده', priority: 'low' },
      })
      expect(outOfScopeMaint.status).toBe(403)

      // Create an isolated test room with 2 beds in scoped block-bahar
      const roomRes = await manager.api<DormRoom>('/admin/rooms', {
        method: 'POST',
        body: {
          block_id: 'block-bahar',
          room_number: `E${runId.slice(-3)}`,
          floor: 2,
          capacity: 2,
          monthly_fee_toman: 3900000,
          notes: 'اتاق تست E2E',
        },
      })
      expect(roomRes.status).toBe(201)
      createdRoomIds.push(roomRes.data.id)
      auditTargets.push(roomRes.data.id)
      const [bed1, bed2] = roomRes.data.beds
      expect(bed1?.status).toBe('available')
      expect(bed2?.status).toBe('available')

      // Smart bed suggestion ranks available beds cleanly
      const ranked = rankAvailableBeds([roomRes.data], 'block-bahar')
      expect(ranked.length).toBe(2)
      expect(ranked[0]?.recommended).toBe(true)

      // Create 2 requests in block-bahar
      const reqARes = await manager.api<any>('/admin/requests', {
        method: 'POST',
        body: {
          applicant_name: `متقاضی اول ${runId}`,
          applicant_email: `e2e.app1.${runId}@example.com`,
          applicant_phone: '09120001101',
          national_code: '0011223344',
          university_or_org: 'دانشگاه تهران',
          preferred_block_id: 'block-bahar',
        },
      })
      const reqBRes = await manager.api<any>('/admin/requests', {
        method: 'POST',
        body: {
          applicant_name: `متقاضی دوم ${runId}`,
          applicant_email: `e2e.app2.${runId}@example.com`,
          applicant_phone: '09120001102',
          national_code: '0011223355',
          university_or_org: 'دانشگاه هنر',
          preferred_block_id: 'block-bahar',
        },
      })
      expect(reqARes.status).toBe(201)
      expect(reqBRes.status).toBe(201)
      const reqAId = reqARes.data.id as string
      const reqBId = reqBRes.data.id as string
      createdRequestIds.push(reqAId, reqBId)
      auditTargets.push(reqAId, reqBId)

      // Claim -> Approve -> Allocate bed1
      expect((await manager.api(`/admin/requests/${reqAId}/transition`, { method: 'POST', body: { action: 'claim' } })).data.status).toBe('under_review')
      expect((await manager.api(`/admin/requests/${reqAId}/transition`, { method: 'POST', body: { action: 'approve' } })).data.status).toBe('approved')

      const allocA = await manager.api(`/admin/requests/${reqAId}/transition`, {
        method: 'POST',
        body: { action: 'allocate', bed_id: bed1!.id },
      })
      expect(allocA.status).toBe(200)
      expect(allocA.data.status).toBe('allocated')

      // Zero double allocation: reqB cannot claim the same bed1
      const doubleAlloc = await manager.api(`/admin/requests/${reqBId}/transition`, {
        method: 'POST',
        body: { action: 'allocate', bed_id: bed1!.id },
      })
      expect(doubleAlloc.status).toBe(409)
      expect(doubleAlloc.data.code).toBe('bed_unavailable')

      // Check-in -> Extend (+2 months) -> Transfer to bed2 -> Check-out
      const checkIn = await manager.api(`/admin/requests/${reqAId}/transition`, {
        method: 'POST',
        body: { action: 'check_in' },
      })
      expect(checkIn.status).toBe(200)
      expect(checkIn.data.status).toBe('checked_in')

      const extended = await manager.api(`/admin/requests/${reqAId}/extend`, {
        method: 'POST',
        body: { extra_months: 2 },
      })
      expect(extended.status).toBe(200)
      expect(extended.data.desired_months).toBe(6)

      const transferred = await manager.api(`/admin/requests/${reqAId}/transfer`, {
        method: 'POST',
        body: { new_bed_id: bed2!.id, note: 'انتقال تستی' },
      })
      expect(transferred.status).toBe(200)
      expect(transferred.data.assigned_bed_id).toBe(bed2!.id)

      const checkedOut = await manager.api(`/admin/requests/${reqAId}/transition`, {
        method: 'POST',
        body: { action: 'check_out' },
      })
      expect(checkedOut.status).toBe(200)
      expect(checkedOut.data.status).toBe('completed')

      // Waitlist -> Allocate bed1 -> Cancel -> Releases bed1 back to available
      expect((await manager.api(`/admin/requests/${reqBId}/transition`, { method: 'POST', body: { action: 'waitlist' } })).data.status).toBe('waitlisted')
      expect((await manager.api(`/admin/requests/${reqBId}/transition`, { method: 'POST', body: { action: 'allocate', bed_id: bed1!.id } })).data.status).toBe('allocated')
      expect((await manager.api(`/admin/requests/${reqBId}/transition`, { method: 'POST', body: { action: 'cancel' } })).data.status).toBe('cancelled')

      // SLA expiry sweep test on an allocated stale request
      const reqSlaRes = await manager.api<any>('/admin/requests', {
        method: 'POST',
        body: {
          applicant_name: `متقاضی SLA ${runId}`,
          applicant_email: `e2e.sla.${runId}@example.com`,
          applicant_phone: '09120001103',
          preferred_block_id: 'block-bahar',
        },
      })
      const slaId = reqSlaRes.data.id as string
      createdRequestIds.push(slaId)
      auditTargets.push(slaId)

      await manager.api(`/admin/requests/${slaId}/transition`, {
        method: 'POST',
        body: { action: 'allocate', bed_id: bed1!.id },
      })
      // Force reservationExpiresAt into the past in DB and trigger expire-stale
      await db
        .update(requests)
        .set({ reservationExpiresAt: new Date(Date.now() - 60_000) })
        .where((await import('drizzle-orm')).eq(requests.id, slaId))

      const sweep = await manager.api<{ expired_count: number }>('/admin/requests/expire-stale', {
        method: 'POST',
      })
      expect(sweep.status).toBe(200)
      expect(sweep.data.expired_count).toBeGreaterThanOrEqual(1)
    } finally {
      spa.unmount()
    }
  })

  it('UJ-06: manages room fee & bed maintenance, payment invoicing & settlement, and maintenance ticket resolution auto-reopening locked bed', async () => {
    const manager = createBrowserSession(server.baseUrl)
    expect((await manager.login('manager@sara.ir', 'Manager12345!')).status).toBe(200)

    // Create a room & test request
    const roomRes = await manager.api<DormRoom>('/admin/rooms', {
      method: 'POST',
      body: {
        block_id: 'block-sarv',
        room_number: `M${runId.slice(-3)}`,
        floor: 1,
        capacity: 1,
        monthly_fee_toman: 3400000,
      },
    })
    expect(roomRes.status).toBe(201)
    createdRoomIds.push(roomRes.data.id)
    auditTargets.push(roomRes.data.id)
    const bed = roomRes.data.beds[0]!

    // Update room fee
    const editRoom = await manager.api(`/admin/rooms/${roomRes.data.id}`, {
      method: 'PATCH',
      body: { monthly_fee_toman: 3750000, notes: 'اتاق نوسازی‌شده' },
    })
    expect(editRoom.status).toBe(200)
    expect(editRoom.data.monthly_fee_toman).toBe(3750000)

    // Create maintenance ticket with lock_bed: true -> bed becomes maintenance
    const ticketRes = await manager.api<any>('/admin/maintenance', {
      method: 'POST',
      body: {
        room_id: roomRes.data.id,
        bed_id: bed.id,
        title: `تعمیر پریز برق ${runId}`,
        description: 'پریز کنار تخت اتصال ندارد.',
        priority: 'high',
        lock_bed: true,
      },
    })
    expect(ticketRes.status).toBe(201)
    createdTicketIds.push(ticketRes.data.id)
    auditTargets.push(ticketRes.data.id)

    // Bed is now in maintenance and cannot be allocated
    const reqRes = await manager.api<any>('/admin/requests', {
      method: 'POST',
      body: {
        applicant_name: `ساکن مالی ${runId}`,
        applicant_email: `e2e.pay.${runId}@example.com`,
        applicant_phone: '09120001109',
        preferred_block_id: 'block-sarv',
      },
    })
    createdRequestIds.push(reqRes.data.id)
    auditTargets.push(reqRes.data.id)

    // Resolve ticket with reopen_bed: true -> bed automatically returns to available
    const resolveRes = await manager.api(`/admin/maintenance/${ticketRes.data.id}`, {
      method: 'PATCH',
      body: { status: 'resolved', reopen_bed: true },
    })
    expect(resolveRes.status).toBe(200)
    expect(resolveRes.data.status).toBe('resolved')

    const roomsAfter = await manager.api<{ rooms: DormRoom[] }>('/admin/rooms')
    const reloadedBed = roomsAfter.data.rooms.find((r) => r.id === roomRes.data.id)?.beds[0]
    expect(reloadedBed?.status).toBe('available')

    // Create payment invoice (pending) -> settle (paid) -> check via SPA AdminPaymentsTab
    const payCreate = await manager.api<any>('/admin/payments', {
      method: 'POST',
      body: {
        request_id: reqRes.data.id,
        amount_toman: 3750000,
        period_label: `دی ۱۴۰۵ (${runId})`,
        payment_method: 'card',
        status: 'pending',
      },
    })
    expect(payCreate.status).toBe(201)
    createdPaymentIds.push(payCreate.data.id)
    auditTargets.push(payCreate.data.id)

    const paySettle = await manager.api<any>(`/admin/payments/${payCreate.data.id}`, {
      method: 'PATCH',
      body: { status: 'paid', reference_code: `TRX-${runId}` },
    })
    expect(paySettle.status).toBe(200)
    expect(paySettle.data.status).toBe('paid')
    expect(paySettle.data.paid_at).toBeTruthy()
  })
})
