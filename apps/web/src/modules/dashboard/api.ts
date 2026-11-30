import { apiRequest, getAccessToken, refreshSession } from '@/api/client'
import type {
  AccommodationRequest,
  AdminOverviewResponse,
  AdminPaymentsResponse,
  AdminReportResponse,
  AdminUserRow,
  AuditEntry,
  BedStatus,
  CreateRequestPayload,
  CreateRoomPayload,
  DormBed,
  DormBlock,
  DormRoom,
  MaintenancePriority,
  MaintenanceStatus,
  MaintenanceTicket,
  PaginatedResponse,
  PaymentMethod,
  PaymentRecord,
  PaymentStatus,
  RequestAction,
  Role,
  User,
} from '@/api/types'

export const adminApi = {
  overview(): Promise<AdminOverviewResponse> {
    return apiRequest<AdminOverviewResponse>('/admin/overview')
  },

  requests(params: {
    status?: string
    q?: string
    from?: string
    to?: string
    page?: number
    page_size?: number
  } = {}): Promise<PaginatedResponse<AccommodationRequest>> {
    const query = new URLSearchParams()
    if (params.status && params.status !== 'all') query.set('status', params.status)
    if (params.q?.trim()) query.set('q', params.q.trim())
    if (params.from?.trim()) query.set('from', params.from.trim())
    if (params.to?.trim()) query.set('to', params.to.trim())
    if (params.page && params.page > 0) query.set('page', String(params.page))
    if (params.page_size && params.page_size > 0) query.set('page_size', String(params.page_size))
    const suffix = query.toString() ? `?${query.toString()}` : ''
    return apiRequest<PaginatedResponse<AccommodationRequest>>(`/admin/requests${suffix}`)
  },

  createRequest(payload: CreateRequestPayload): Promise<AccommodationRequest> {
    return apiRequest<AccommodationRequest>('/admin/requests', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  transitionRequest(
    id: string,
    payload: { action: RequestAction; bed_id?: string; note?: string },
  ): Promise<AccommodationRequest> {
    return apiRequest<AccommodationRequest>(`/admin/requests/${encodeURIComponent(id)}/transition`, {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  transferRequest(
    id: string,
    payload: { new_bed_id: string; note?: string },
  ): Promise<AccommodationRequest> {
    return apiRequest<AccommodationRequest>(`/admin/requests/${encodeURIComponent(id)}/transfer`, {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  extendRequest(
    id: string,
    payload: { extra_months: number; note?: string },
  ): Promise<AccommodationRequest> {
    return apiRequest<AccommodationRequest>(`/admin/requests/${encodeURIComponent(id)}/extend`, {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  expireStaleReservations(): Promise<{ expired_count: number }> {
    return apiRequest<{ expired_count: number }>('/admin/requests/expire-stale', {
      method: 'POST',
    })
  },

  blocks(includeArchived = false): Promise<{
    items: Array<
      DormBlock & { total_rooms: number; total_beds: number; active_beds: number }
    >
  }> {
    const suffix = includeArchived ? '?include_archived=true' : ''
    return apiRequest(`/admin/blocks${suffix}`)
  },

  createBlock(payload: {
    name: string
    code: string
    gender_policy: 'male' | 'female'
    supervisor_name: string
    floors: number
    rules?: string
  }): Promise<DormBlock> {
    return apiRequest<DormBlock>('/admin/blocks', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  updateBlock(
    id: string,
    payload: {
      name?: string
      supervisor_name?: string
      floors?: number
      rules?: string
      archived?: boolean
    },
  ): Promise<DormBlock> {
    return apiRequest<DormBlock>(`/admin/blocks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    })
  },

  rooms(blockId = 'all'): Promise<{ blocks: DormBlock[]; rooms: DormRoom[] }> {
    const suffix = blockId && blockId !== 'all' ? `?block_id=${encodeURIComponent(blockId)}` : ''
    return apiRequest<{ blocks: DormBlock[]; rooms: DormRoom[] }>(`/admin/rooms${suffix}`)
  },

  createRoom(payload: CreateRoomPayload): Promise<DormRoom> {
    return apiRequest<DormRoom>('/admin/rooms', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  updateRoom(
    id: string,
    payload: { monthly_fee_toman?: number; notes?: string; out_of_service?: boolean },
  ): Promise<{ id: string; monthly_fee_toman: number; notes: string; out_of_service: boolean }> {
    return apiRequest(`/admin/rooms/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    })
  },

  updateBedStatus(bedId: string, status: Extract<BedStatus, 'available' | 'maintenance'>): Promise<DormBed> {
    return apiRequest<DormBed>(`/admin/beds/${encodeURIComponent(bedId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    })
  },

  users(params: { role?: string; q?: string } = {}): Promise<{ items: AdminUserRow[] }> {
    const query = new URLSearchParams()
    if (params.role && params.role !== 'all') query.set('role', params.role)
    if (params.q?.trim()) query.set('q', params.q.trim())
    const suffix = query.toString() ? `?${query.toString()}` : ''
    return apiRequest<{ items: AdminUserRow[] }>(`/admin/users${suffix}`)
  },

  updateUser(
    id: string,
    payload: { role?: Role; status?: 'active' | 'suspended'; managed_block_ids?: string[] },
  ): Promise<User> {
    return apiRequest<User>(`/admin/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    })
  },

  audit(params: {
    type?: string
    q?: string
    from?: string
    to?: string
    page?: number
    page_size?: number
  } = {}): Promise<PaginatedResponse<AuditEntry>> {
    const query = new URLSearchParams()
    if (params.type && params.type !== 'all') query.set('type', params.type)
    if (params.q?.trim()) query.set('q', params.q.trim())
    if (params.from?.trim()) query.set('from', params.from.trim())
    if (params.to?.trim()) query.set('to', params.to.trim())
    if (params.page && params.page > 0) query.set('page', String(params.page))
    if (params.page_size && params.page_size > 0) query.set('page_size', String(params.page_size))
    const suffix = query.toString() ? `?${query.toString()}` : ''
    return apiRequest<PaginatedResponse<AuditEntry>>(`/admin/audit${suffix}`)
  },

  payments(params: { status?: string; q?: string } = {}): Promise<AdminPaymentsResponse> {
    const query = new URLSearchParams()
    if (params.status && params.status !== 'all') query.set('status', params.status)
    if (params.q?.trim()) query.set('q', params.q.trim())
    const suffix = query.toString() ? `?${query.toString()}` : ''
    return apiRequest<AdminPaymentsResponse>(`/admin/payments${suffix}`)
  },

  createPayment(payload: {
    request_id: string
    amount_toman: number
    period_label: string
    payment_method: PaymentMethod
    status: PaymentStatus
    reference_code?: string
    notes?: string
    due_date?: string
  }): Promise<PaymentRecord> {
    return apiRequest<PaymentRecord>('/admin/payments', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  updatePayment(
    id: string,
    payload: {
      status?: PaymentStatus
      payment_method?: PaymentMethod
      reference_code?: string
      notes?: string
    },
  ): Promise<PaymentRecord> {
    return apiRequest<PaymentRecord>(`/admin/payments/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    })
  },

  maintenance(params: { status?: string; priority?: string; q?: string } = {}): Promise<{ items: MaintenanceTicket[] }> {
    const query = new URLSearchParams()
    if (params.status && params.status !== 'all') query.set('status', params.status)
    if (params.priority && params.priority !== 'all') query.set('priority', params.priority)
    if (params.q?.trim()) query.set('q', params.q.trim())
    const suffix = query.toString() ? `?${query.toString()}` : ''
    return apiRequest<{ items: MaintenanceTicket[] }>(`/admin/maintenance${suffix}`)
  },

  createMaintenance(payload: {
    room_id: string
    bed_id?: string
    title: string
    description?: string
    priority?: MaintenancePriority
    lock_bed?: boolean
  }): Promise<MaintenanceTicket> {
    return apiRequest<MaintenanceTicket>('/admin/maintenance', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  updateMaintenance(
    id: string,
    payload: {
      status?: MaintenanceStatus
      priority?: MaintenancePriority
      description?: string
      reopen_bed?: boolean
    },
  ): Promise<MaintenanceTicket> {
    return apiRequest<MaintenanceTicket>(`/admin/maintenance/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    })
  },

  reports(): Promise<AdminReportResponse> {
    return apiRequest<AdminReportResponse>('/admin/reports')
  },

  async downloadReportCsv(status = 'all'): Promise<void> {
    const suffix = status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : ''
    const url = `/api/v1/admin/reports/export.csv${suffix}`

    const attempt = async (): Promise<Response> => {
      const token = getAccessToken()
      return fetch(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include',
      })
    }

    let response = await attempt()
    if (response.status === 401) {
      const refreshed = await refreshSession()
      if (refreshed) {
        response = await attempt()
      }
    }

    if (!response.ok) {
      throw new Error('دانلود گزارش CSV با خطا مواجه شد.')
    }

    const blob = await response.blob()
    const objectUrl = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = objectUrl
    link.download = 'sara-requests-report.csv'
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(objectUrl)
  },
}
