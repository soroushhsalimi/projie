import crypto from 'node:crypto'

import { and, desc, eq, lt } from 'drizzle-orm'

import { db } from '../db/index.ts'
import {
  auditLogs,
  beds,
  blocks,
  maintenanceTickets,
  notifications,
  payments,
  requests,
  rooms,
} from '../db/schema.ts'
import { canAccessBlock, type UserRow } from './auth.ts'

export type RequestRow = typeof requests.$inferSelect
export type BedRow = typeof beds.$inferSelect
export type RoomRow = typeof rooms.$inferSelect
export type BlockRow = typeof blocks.$inferSelect

export async function addAudit(
  actor: Pick<UserRow, 'id' | 'fullName' | 'role'>,
  action: string,
  targetType: 'request' | 'room' | 'bed' | 'user' | 'block' | 'payment' | 'maintenance',
  targetId: string,
  summary: string,
): Promise<void> {
  await db.insert(auditLogs).values({
    id: crypto.randomUUID(),
    timestamp: new Date(),
    actorId: actor.id,
    actorName: actor.fullName,
    actorRole: actor.role,
    action,
    targetType,
    targetId,
    summary,
  })
}

export async function pushNotification(
  userId: string | null | undefined,
  title: string,
  body: string,
  type: 'info' | 'success' | 'warning' | 'error' = 'info',
): Promise<void> {
  if (!userId) return
  await db.insert(notifications).values({
    id: crypto.randomUUID(),
    userId,
    title,
    body,
    type,
    isRead: false,
    createdAt: new Date(),
  })

  const webhookUrl = process.env.SARA_NOTIFICATION_WEBHOOK_URL?.trim()
  if (webhookUrl) {
    void fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, title, body, type, sentAt: new Date().toISOString() }),
    }).catch(() => {
      // Non-blocking notification port dispatch
    })
  }
}

export async function expireStaleReservationsNow(
  actor?: Pick<UserRow, 'id' | 'fullName' | 'role' | 'managedBlockIds'>,
): Promise<number> {
  const now = new Date()
  const stale = await db
    .select()
    .from(requests)
    .where(and(eq(requests.status, 'allocated'), lt(requests.reservationExpiresAt, now)))

  const scoped = actor
    ? stale.filter((r) => canAccessBlock(actor as UserRow, r.preferredBlockId))
    : stale

  let expiredCount = 0
  for (const item of scoped) {
    await db.transaction(async (tx) => {
      if (item.assignedBedId) {
        await tx
          .update(beds)
          .set({ status: 'available', occupantUserId: null, occupantName: null, requestId: null })
          .where(eq(beds.id, item.assignedBedId))
      }
      await tx
        .update(requests)
        .set({
          status: 'cancelled',
          reservationExpiresAt: null,
          managerNote: 'لغو خودکار به دلیل اتمام مهلت ۷۲ ساعته تحویل کلید.',
          updatedAt: now,
        })
        .where(eq(requests.id, item.id))
    })
    if (actor) {
      await addAudit(
        actor,
        'request.reservation_expired',
        'request',
        item.id,
        `انقضای مهلت رزرو و آزادسازی تخت برای درخواست ${item.trackingCode}`,
      )
    }
    await pushNotification(
      item.applicantUserId,
      'انقضای مهلت رزرو تخت',
      `مهلت تحویل کلید برای درخواست ${item.trackingCode} به پایان رسید و رزرو لغو شد.`,
      'warning',
    )
    expiredCount += 1
  }
  return expiredCount
}

export function enrichRequestRows(
  reqList: RequestRow[],
  bedList: BedRow[],
  roomList: RoomRow[],
  blockList: BlockRow[],
) {
  const bedMap = new Map(bedList.map((b) => [b.id, b]))
  const roomMap = new Map(roomList.map((r) => [r.id, r]))
  const blockMap = new Map(blockList.map((b) => [b.id, b]))

  return reqList.map((r) => {
    const bed = r.assignedBedId ? bedMap.get(r.assignedBedId) ?? null : null
    const room = bed ? roomMap.get(bed.roomId) ?? null : null
    const block = room
      ? blockMap.get(room.blockId) ?? null
      : r.preferredBlockId
        ? blockMap.get(r.preferredBlockId) ?? null
        : null

    return {
      id: r.id,
      tracking_code: r.trackingCode,
      applicant_user_id: r.applicantUserId,
      applicant_name: r.applicantName,
      applicant_email: r.applicantEmail,
      applicant_phone: r.applicantPhone,
      national_code: r.nationalCode,
      university_or_org: r.universityOrOrg,
      preferred_block_id: r.preferredBlockId,
      preferred_block_name: r.preferredBlockId ? blockMap.get(r.preferredBlockId)?.name ?? null : null,
      status: r.status,
      assigned_bed_id: r.assignedBedId,
      assigned_bed_label: bed && room && block ? `${block.code}-${room.roomNumber} · ${bed.label}` : null,
      manager_note: r.managerNote,
      rejection_reason: r.rejectionReason,
      desired_months: r.desiredMonths,
      is_waitlisted: r.isWaitlisted,
      reservation_expires_at: r.reservationExpiresAt?.toISOString() ?? null,
      created_at: r.createdAt.toISOString(),
      updated_at: r.updatedAt.toISOString(),
      checked_in_at: r.checkedInAt?.toISOString() ?? null,
      checked_out_at: r.checkedOutAt?.toISOString() ?? null,
    }
  })
}

export async function buildAdminOverview(actor: UserRow) {
  const [allBlocks, allRooms, allBeds, allRequests, recentAudit, allTickets, allPayments] =
    await Promise.all([
      db.select().from(blocks).where(eq(blocks.archived, false)),
      db.select().from(rooms),
      db.select().from(beds),
      db.select().from(requests).orderBy(desc(requests.updatedAt)),
      db.select().from(auditLogs).orderBy(desc(auditLogs.timestamp)).limit(8),
      db.select().from(maintenanceTickets),
      db.select().from(payments),
    ])

  const scopedBlocks = allBlocks.filter((b) => canAccessBlock(actor, b.id))
  const scopedBlockIds = new Set(scopedBlocks.map((b) => b.id))
  const scopedRooms = allRooms.filter((r) => scopedBlockIds.has(r.blockId))
  const scopedRoomIds = new Set(scopedRooms.map((r) => r.id))
  const scopedBeds = allBeds.filter((b) => scopedRoomIds.has(b.roomId))
  const scopedRequests = allRequests.filter(
    (r) => r.status !== 'draft' && (!r.preferredBlockId || scopedBlockIds.has(r.preferredBlockId)),
  )
  const scopedTickets = allTickets.filter((t) => scopedBlockIds.has(t.blockId))
  const scopedPayments = allPayments.filter(
    (p) => !p.blockId || scopedBlockIds.has(p.blockId),
  )

  const totalBeds = scopedBeds.length
  const occupiedBeds = scopedBeds.filter((b) => b.status === 'occupied').length
  const reservedBeds = scopedBeds.filter((b) => b.status === 'reserved').length
  const availableBeds = scopedBeds.filter((b) => b.status === 'available').length
  const maintenanceBeds = scopedBeds.filter((b) => b.status === 'maintenance').length

  const pendingRequestsCount = scopedRequests.filter((r) =>
    ['submitted', 'under_review', 'info_requested', 'approved', 'waitlisted'].includes(r.status),
  ).length

  const nowMs = Date.now()
  const expiredReservations = scopedRequests.filter(
    (r) =>
      r.status === 'allocated' &&
      r.reservationExpiresAt &&
      r.reservationExpiresAt.getTime() < nowMs,
  ).length
  const expiringSoonReservations = scopedRequests.filter(
    (r) =>
      r.status === 'allocated' &&
      r.reservationExpiresAt &&
      r.reservationExpiresAt.getTime() >= nowMs &&
      r.reservationExpiresAt.getTime() - nowMs <= 24 * 60 * 60 * 1000,
  ).length
  const stalePendingRequests = scopedRequests.filter(
    (r) =>
      ['submitted', 'under_review'].includes(r.status) &&
      nowMs - r.createdAt.getTime() > 48 * 60 * 60 * 1000,
  ).length
  const openMaintenanceTickets = scopedTickets.filter((t) => t.status !== 'resolved').length
  const overduePayments = scopedPayments.filter((p) => p.status === 'overdue').length

  const blockSummaries = scopedBlocks.map((block) => {
    const bRooms = scopedRooms.filter((rm) => rm.blockId === block.id)
    const bRoomIds = new Set(bRooms.map((rm) => rm.id))
    const bBeds = scopedBeds.filter((b) => bRoomIds.has(b.roomId))
    const occ = bBeds.filter((b) => b.status === 'occupied').length
    const resv = bBeds.filter((b) => b.status === 'reserved').length
    const avail = bBeds.filter((b) => b.status === 'available').length
    const maint = bBeds.filter((b) => b.status === 'maintenance').length
    return {
      id: block.id,
      name: block.name,
      code: block.code,
      gender_policy: block.genderPolicy,
      supervisor_name: block.supervisorName,
      total_rooms: bRooms.length,
      total_beds: bBeds.length,
      occupied_beds: occ,
      reserved_beds: resv,
      available_beds: avail,
      maintenance_beds: maint,
      occupancy_rate: bBeds.length > 0 ? Math.round(((occ + resv) / bBeds.length) * 100) : 0,
    }
  })

  const urgentRaw = scopedRequests
    .filter((r) => ['submitted', 'under_review', 'approved', 'allocated', 'waitlisted'].includes(r.status))
    .slice(0, 6)

  return {
    metrics: {
      total_beds: totalBeds,
      occupied_beds: occupiedBeds,
      reserved_beds: reservedBeds,
      available_beds: availableBeds,
      maintenance_beds: maintenanceBeds,
      occupancy_rate: totalBeds > 0 ? Math.round(((occupiedBeds + reservedBeds) / totalBeds) * 100) : 0,
      pending_requests: pendingRequestsCount,
      total_rooms: scopedRooms.length,
      active_residents: occupiedBeds,
    },
    sla_alerts: {
      expired_reservations: expiredReservations,
      expiring_soon_reservations: expiringSoonReservations,
      stale_pending_requests: stalePendingRequests,
      open_maintenance_tickets: openMaintenanceTickets,
      overdue_payments: overduePayments,
    },
    blocks: blockSummaries,
    urgent_requests: enrichRequestRows(urgentRaw, allBeds, allRooms, allBlocks),
    recent_audit: recentAudit.map((a) => ({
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
  }
}

export { sanitizeCsvCell } from './csv.ts'
