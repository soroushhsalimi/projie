import { apiRequest } from '@/api/client'
import type {
  AccommodationRequest,
  CatalogResponse,
  MaintenancePriority,
  MaintenanceTicket,
  ResidentCreateRequestPayload,
  ResidentPaymentsResponse,
  ResidentRequestsResponse,
} from '@/api/types'

export const residentApi = {
  catalog(params: {
    block_id?: string
    gender_policy?: string
    max_fee?: number | null
    only_available?: boolean
  } = {}): Promise<CatalogResponse> {
    const query = new URLSearchParams()
    if (params.block_id && params.block_id !== 'all') query.set('block_id', params.block_id)
    if (params.gender_policy && params.gender_policy !== 'all') {
      query.set('gender_policy', params.gender_policy)
    }
    if (params.max_fee && params.max_fee > 0) query.set('max_fee', String(params.max_fee))
    if (params.only_available) query.set('only_available', 'true')
    const suffix = query.toString() ? `?${query.toString()}` : ''
    return apiRequest<CatalogResponse>(`/catalog/rooms${suffix}`)
  },

  myRequests(): Promise<ResidentRequestsResponse> {
    return apiRequest<ResidentRequestsResponse>('/resident/requests')
  },

  createRequest(payload: ResidentCreateRequestPayload): Promise<AccommodationRequest> {
    return apiRequest<AccommodationRequest>('/resident/requests', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  submitDraft(id: string): Promise<AccommodationRequest> {
    return apiRequest<AccommodationRequest>(`/resident/requests/${encodeURIComponent(id)}/submit`, {
      method: 'POST',
    })
  },

  resubmitRequest(
    id: string,
    payload: { note: string; national_code?: string; university_or_org?: string },
  ): Promise<AccommodationRequest> {
    return apiRequest<AccommodationRequest>(`/resident/requests/${encodeURIComponent(id)}/resubmit`, {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  withdrawRequest(id: string): Promise<AccommodationRequest> {
    return apiRequest<AccommodationRequest>(`/resident/requests/${encodeURIComponent(id)}/withdraw`, {
      method: 'POST',
    })
  },

  payments(): Promise<ResidentPaymentsResponse> {
    return apiRequest<ResidentPaymentsResponse>('/resident/payments')
  },

  maintenance(): Promise<{ can_submit: boolean; items: MaintenanceTicket[] }> {
    return apiRequest<{ can_submit: boolean; items: MaintenanceTicket[] }>('/resident/maintenance')
  },

  createMaintenance(payload: {
    title: string
    description?: string
    priority?: MaintenancePriority
  }): Promise<MaintenanceTicket> {
    return apiRequest<MaintenanceTicket>('/resident/maintenance', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
}
