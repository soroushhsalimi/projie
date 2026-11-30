import { apiRequest } from '@/api/client'
import type { NotificationItem, NotificationsResponse } from '@/api/types'

export const notificationsApi = {
  list(): Promise<NotificationsResponse> {
    return apiRequest<NotificationsResponse>('/notifications')
  },

  markRead(id: string): Promise<NotificationItem> {
    return apiRequest<NotificationItem>(`/notifications/${encodeURIComponent(id)}/read`, {
      method: 'POST',
    })
  },

  markAllRead(): Promise<{ ok: boolean }> {
    return apiRequest<{ ok: boolean }>('/notifications/read-all', {
      method: 'POST',
    })
  },
}
