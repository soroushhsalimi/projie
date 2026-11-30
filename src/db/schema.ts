import { relations, sql } from 'drizzle-orm'
import {
  boolean,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core'

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  uid: text('uid').unique(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  fullName: text('full_name').notNull(),
  phone: text('phone'),
  role: text('role').$type<'admin' | 'manager' | 'user'>().notNull().default('user'),
  status: text('status')
    .$type<'active' | 'pending_verification' | 'suspended' | 'deactivated'>()
    .notNull()
    .default('active'),
  managedBlockIds: jsonb('managed_block_ids').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
})

export const refreshTokens = pgTable('refresh_tokens', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  familyId: text('family_id').notNull(),
  userAgent: text('user_agent'),
  ip: text('ip'),
  issuedAt: timestamp('issued_at', { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  replacedBy: text('replaced_by'),
})

export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

export const blocks = pgTable('blocks', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  code: text('code').notNull().unique(),
  genderPolicy: text('gender_policy').$type<'male' | 'female'>().notNull(),
  supervisorName: text('supervisor_name').notNull(),
  floors: integer('floors').notNull().default(3),
  rules: text('rules').notNull().default('رعایت ساعت سکوت پس از ۲۳:۰۰ و حفظ نظافت فضاهای مشترک.'),
  archived: boolean('archived').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

export const rooms = pgTable('rooms', {
  id: text('id').primaryKey(),
  blockId: text('block_id')
    .notNull()
    .references(() => blocks.id, { onDelete: 'cascade' }),
  roomNumber: text('room_number').notNull(),
  floor: integer('floor').notNull().default(1),
  monthlyFeeToman: integer('monthly_fee_toman').notNull(),
  notes: text('notes').notNull().default(''),
  outOfService: boolean('out_of_service').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

export const beds = pgTable(
  'beds',
  {
    id: text('id').primaryKey(),
    roomId: text('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    status: text('status')
      .$type<'available' | 'reserved' | 'occupied' | 'maintenance'>()
      .notNull()
      .default('available'),
    occupantUserId: text('occupant_user_id').references(() => users.id, { onDelete: 'set null' }),
    occupantName: text('occupant_name'),
    requestId: text('request_id'),
  },
  (table) => [
    uniqueIndex('beds_active_request_uniq')
      .on(table.requestId)
      .where(sql`${table.requestId} IS NOT NULL`),
  ],
)

export const requests = pgTable('requests', {
  id: text('id').primaryKey(),
  trackingCode: text('tracking_code').notNull().unique(),
  applicantUserId: text('applicant_user_id').references(() => users.id, { onDelete: 'set null' }),
  applicantName: text('applicant_name').notNull(),
  applicantEmail: text('applicant_email').notNull(),
  applicantPhone: text('applicant_phone').notNull(),
  nationalCode: text('national_code').notNull().default('—'),
  universityOrOrg: text('university_or_org').notNull().default(''),
  preferredBlockId: text('preferred_block_id').references(() => blocks.id, { onDelete: 'set null' }),
  status: text('status')
    .$type<
      | 'draft'
      | 'submitted'
      | 'under_review'
      | 'info_requested'
      | 'approved'
      | 'allocated'
      | 'checked_in'
      | 'completed'
      | 'rejected'
      | 'cancelled'
      | 'withdrawn'
      | 'waitlisted'
    >()
    .notNull()
    .default('submitted'),
  assignedBedId: text('assigned_bed_id').references(() => beds.id, { onDelete: 'set null' }),
  managerNote: text('manager_note').notNull().default(''),
  rejectionReason: text('rejection_reason'),
  desiredMonths: integer('desired_months').notNull().default(4),
  isWaitlisted: boolean('is_waitlisted').notNull().default(false),
  reservationExpiresAt: timestamp('reservation_expires_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  checkedInAt: timestamp('checked_in_at', { withTimezone: true }),
  checkedOutAt: timestamp('checked_out_at', { withTimezone: true }),
})

export const notifications = pgTable('notifications', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  body: text('body').notNull(),
  type: text('type').$type<'info' | 'success' | 'warning' | 'error'>().notNull().default('info'),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

export const auditLogs = pgTable('audit_logs', {
  id: text('id').primaryKey(),
  timestamp: timestamp('timestamp', { withTimezone: true }).defaultNow().notNull(),
  actorId: text('actor_id').notNull(),
  actorName: text('actor_name').notNull(),
  actorRole: text('actor_role').$type<'admin' | 'manager' | 'user'>().notNull(),
  action: text('action').notNull(),
  targetType: text('target_type')
    .$type<'request' | 'room' | 'bed' | 'user' | 'block' | 'payment' | 'maintenance'>()
    .notNull(),
  targetId: text('target_id').notNull(),
  summary: text('summary').notNull(),
})

export const payments = pgTable('payments', {
  id: text('id').primaryKey(),
  requestId: text('request_id')
    .notNull()
    .references(() => requests.id, { onDelete: 'cascade' }),
  userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
  residentName: text('resident_name').notNull(),
  blockId: text('block_id').references(() => blocks.id, { onDelete: 'set null' }),
  amountToman: integer('amount_toman').notNull(),
  periodLabel: text('period_label').notNull(),
  paymentMethod: text('payment_method').$type<'card' | 'transfer' | 'cash'>().notNull().default('transfer'),
  status: text('status').$type<'paid' | 'pending' | 'overdue'>().notNull().default('pending'),
  referenceCode: text('reference_code').notNull().default(''),
  notes: text('notes').notNull().default(''),
  recordedBy: text('recorded_by').notNull().default(''),
  paidAt: timestamp('paid_at', { withTimezone: true }),
  dueDate: timestamp('due_date', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

export const maintenanceTickets = pgTable('maintenance_tickets', {
  id: text('id').primaryKey(),
  blockId: text('block_id')
    .notNull()
    .references(() => blocks.id, { onDelete: 'cascade' }),
  roomId: text('room_id')
    .notNull()
    .references(() => rooms.id, { onDelete: 'cascade' }),
  bedId: text('bed_id').references(() => beds.id, { onDelete: 'set null' }),
  reportedByUserId: text('reported_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  reportedByName: text('reported_by_name').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  priority: text('priority').$type<'low' | 'medium' | 'high'>().notNull().default('medium'),
  status: text('status').$type<'open' | 'in_progress' | 'resolved'>().notNull().default('open'),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

// Relations
export const usersRelations = relations(users, ({ many }) => ({
  refreshTokens: many(refreshTokens),
  notifications: many(notifications),
}))

export const blocksRelations = relations(blocks, ({ many }) => ({
  rooms: many(rooms),
}))

export const roomsRelations = relations(rooms, ({ one, many }) => ({
  block: one(blocks, { fields: [rooms.blockId], references: [blocks.id] }),
  beds: many(beds),
}))

export const bedsRelations = relations(beds, ({ one }) => ({
  room: one(rooms, { fields: [beds.roomId], references: [rooms.id] }),
}))
