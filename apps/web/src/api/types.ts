export type Role = 'admin' | 'manager' | 'user'
export type UserStatus = 'active' | 'pending_verification' | 'suspended' | 'deactivated'
export type BedStatus = 'available' | 'reserved' | 'occupied' | 'maintenance'
export type RequestStatus =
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

export type RequestAction =
  | 'claim'
  | 'request_info'
  | 'approve'
  | 'reject'
  | 'allocate'
  | 'check_in'
  | 'check_out'
  | 'cancel'
  | 'waitlist'

export interface User {
  id: string
  email: string
  full_name: string
  phone: string | null
  role: Role
  status: UserStatus
  managed_block_ids?: string[]
  created_at: string
}

export interface TokenResponse {
  access_token: string
  token_type: 'bearer'
  expires_in: number
  user: User
}

export interface AuthSessionInfo {
  id: string
  user_agent: string
  ip: string
  issued_at: string
  expires_at: string
  is_current: boolean
}

export interface ForgotPasswordResponse {
  message: string
  dev_reset_token?: string
}

export interface LoginPayload {
  email: string
  password: string
}

export interface RegisterPayload {
  full_name: string
  email: string
  password: string
  phone?: string | null
}

export interface FieldProblem {
  field: string
  message: string
  type: string
}

export interface ProblemDetail {
  type: string
  title: string
  status: number
  code: string
  detail: string
  instance: string
  errors?: FieldProblem[]
}

export interface AdminMetrics {
  total_beds: number
  occupied_beds: number
  reserved_beds: number
  available_beds: number
  maintenance_beds: number
  occupancy_rate: number
  pending_requests: number
  total_rooms: number
  active_residents: number
}

export interface BlockSummary {
  id: string
  name: string
  code: string
  gender_policy: 'male' | 'female'
  supervisor_name: string
  total_rooms: number
  total_beds: number
  occupied_beds: number
  reserved_beds: number
  available_beds: number
  maintenance_beds: number
  occupancy_rate: number
}

export interface DormBlock {
  id: string
  name: string
  code: string
  gender_policy: 'male' | 'female'
  supervisor_name: string
  floors: number
  rules?: string
  archived?: boolean
}

export interface DormBed {
  id: string
  room_id: string
  label: string
  status: BedStatus
  occupant_user_id: string | null
  occupant_name: string | null
  request_id: string | null
}

export interface DormRoom {
  id: string
  block_id: string
  block_name: string
  block_code: string
  room_number: string
  floor: number
  monthly_fee_toman: number
  notes: string
  out_of_service?: boolean
  capacity: number
  occupied_count: number
  reserved_count: number
  available_count: number
  beds: DormBed[]
}

export interface AccommodationRequest {
  id: string
  tracking_code: string
  applicant_user_id: string | null
  applicant_name: string
  applicant_email: string
  applicant_phone: string
  national_code: string
  university_or_org: string
  preferred_block_id: string | null
  preferred_block_name: string | null
  status: RequestStatus
  assigned_bed_id: string | null
  assigned_bed_label: string | null
  manager_note: string
  rejection_reason?: string | null
  desired_months?: number
  is_waitlisted?: boolean
  reservation_expires_at?: string | null
  created_at: string
  updated_at: string
  checked_in_at: string | null
  checked_out_at: string | null
}

export interface CatalogRoom {
  id: string
  block_id: string
  block_name: string
  block_code: string
  gender_policy: 'male' | 'female'
  room_number: string
  floor: number
  monthly_fee_toman: number
  notes: string
  capacity: number
  available_count: number
}

export interface CatalogResponse {
  blocks: DormBlock[]
  rooms: CatalogRoom[]
}

export interface ResidentActiveAllocation {
  bed_id: string
  bed_label: string
  bed_status: BedStatus
  room_number: string
  floor: number
  monthly_fee_toman: number
  block_id: string
  block_name: string
  block_code: string
  request_id: string | null
}

export interface ResidentRequestsResponse {
  items: AccommodationRequest[]
  active_allocation: ResidentActiveAllocation | null
}

export interface ResidentCreateRequestPayload {
  preferred_block_id: string
  national_code: string
  university_or_org: string
  phone?: string
  desired_months: number
  note?: string
  mode: 'draft' | 'submit'
}

export interface AuditEntry {
  id: string
  timestamp: string
  actorId: string
  actorName: string
  actorRole: Role
  action: string
  targetType: 'request' | 'room' | 'bed' | 'user' | 'block' | 'payment' | 'maintenance'
  targetId: string
  summary: string
}

export interface SlaAlerts {
  expired_reservations: number
  expiring_soon_reservations: number
  stale_pending_requests: number
  open_maintenance_tickets: number
  overdue_payments: number
}

export interface PaginatedResponse<T> {
  items: T[]
  total: number
  page: number
  page_size: number
  total_pages: number
}

export interface AdminOverviewResponse {
  metrics: AdminMetrics
  sla_alerts?: SlaAlerts
  blocks: BlockSummary[]
  urgent_requests: AccommodationRequest[]
  recent_audit: AuditEntry[]
}

export interface AdminUserRow extends User {
  allocation_label: string | null
  allocation_status: BedStatus | null
  request_id: string | null
}

export interface CreateRequestPayload {
  applicant_name: string
  applicant_email: string
  applicant_phone: string
  national_code?: string
  university_or_org?: string
  preferred_block_id?: string
  manager_note?: string
}

export interface CreateRoomPayload {
  block_id: string
  room_number: string
  floor: number
  capacity: number
  monthly_fee_toman: number
  notes?: string
}

export interface NotificationItem {
  id: string
  title: string
  body: string
  type: 'info' | 'success' | 'warning' | 'error'
  is_read: boolean
  created_at: string
}

export interface NotificationsResponse {
  items: NotificationItem[]
  unread_count: number
}

export interface AdminReportResponse {
  summary: {
    total_requests: number
    active_residents: number
    approval_rate: number
    occupancy_rate: number
    projected_monthly_revenue_toman: number
    collected_payments_toman?: number
    pending_payments_toman?: number
  }
  funnel: Array<{ status: RequestStatus; count: number }>
  block_utilization: Array<BlockSummary & { projected_monthly_revenue_toman: number }>
  rejection_reasons: Array<{ reason: string; count: number }>
}

export type PaymentStatus = 'paid' | 'pending' | 'overdue'
export type PaymentMethod = 'card' | 'transfer' | 'cash'

export interface PaymentRecord {
  id: string
  request_id: string
  tracking_code: string
  user_id: string | null
  resident_name: string
  block_id: string | null
  block_name: string
  amount_toman: number
  period_label: string
  payment_method: PaymentMethod
  status: PaymentStatus
  reference_code: string
  notes: string
  recorded_by: string
  paid_at: string | null
  due_date: string
  created_at: string
}

export interface AdminPaymentsResponse {
  summary: {
    total_paid_toman: number
    total_pending_toman: number
    total_overdue_toman: number
    count_overdue: number
  }
  items: PaymentRecord[]
}

export interface ResidentPaymentsResponse {
  summary: {
    total_paid_toman: number
    total_pending_toman: number
    total_overdue_toman: number
  }
  items: PaymentRecord[]
}

export type MaintenancePriority = 'low' | 'medium' | 'high'
export type MaintenanceStatus = 'open' | 'in_progress' | 'resolved'

export interface MaintenanceTicket {
  id: string
  block_id: string
  block_name: string
  block_code: string
  room_id: string
  room_number: string
  bed_id: string | null
  bed_label: string | null
  reported_by_user_id: string | null
  reported_by_name: string
  title: string
  description: string
  priority: MaintenancePriority
  status: MaintenanceStatus
  resolved_at: string | null
  created_at: string
  updated_at: string
}
