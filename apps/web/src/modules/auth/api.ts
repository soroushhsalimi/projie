import { apiRequest, refreshSession } from '@/api/client'
import type {
  AuthSessionInfo,
  ForgotPasswordResponse,
  LoginPayload,
  RegisterPayload,
  TokenResponse,
  User,
} from '@/api/types'

export const authApi = {
  login(payload: LoginPayload): Promise<TokenResponse> {
    return apiRequest<TokenResponse>(
      '/auth/login',
      { method: 'POST', body: JSON.stringify(payload) },
      { retry: false },
    )
  },

  loginWithFirebase(idToken: string): Promise<TokenResponse> {
    return apiRequest<TokenResponse>(
      '/auth/firebase',
      { method: 'POST', body: JSON.stringify({ id_token: idToken }) },
      { retry: false },
    )
  },

  register(payload: RegisterPayload): Promise<TokenResponse> {
    return apiRequest<TokenResponse>(
      '/auth/register',
      { method: 'POST', body: JSON.stringify(payload) },
      { retry: false },
    )
  },

  forgotPassword(email: string): Promise<ForgotPasswordResponse> {
    return apiRequest<ForgotPasswordResponse>(
      '/auth/forgot-password',
      { method: 'POST', body: JSON.stringify({ email }) },
      { retry: false },
    )
  },

  resetPassword(token: string, newPassword: string): Promise<{ message: string }> {
    return apiRequest<{ message: string }>(
      '/auth/reset-password',
      { method: 'POST', body: JSON.stringify({ token, new_password: newPassword }) },
      { retry: false },
    )
  },

  sessions(): Promise<{ items: AuthSessionInfo[] }> {
    return apiRequest<{ items: AuthSessionInfo[] }>('/auth/sessions')
  },

  revokeOtherSessions(): Promise<{ message: string }> {
    return apiRequest<{ message: string }>('/auth/sessions/revoke-others', { method: 'POST' })
  },

  revokeSession(id: string): Promise<void> {
    return apiRequest<void>(`/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' })
  },

  logout(): Promise<void> {
    return apiRequest<void>('/auth/logout', { method: 'POST' }, { retry: false })
  },

  me(): Promise<User> {
    return apiRequest<User>('/auth/me')
  },

  updateProfile(payload: { full_name: string; phone?: string | null }): Promise<User> {
    return apiRequest<User>('/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    })
  },

  changePassword(currentPassword: string, newPassword: string): Promise<{ message: string }> {
    return apiRequest<{ message: string }>('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
    })
  },

  refresh(): Promise<TokenResponse | null> {
    return refreshSession()
  },
}
