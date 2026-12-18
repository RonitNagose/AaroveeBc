export type Member = {
  id: string
  name: string
  ranks: number[]
  sponsorMemberNames: string[]
  manualRank?: number | null
  phone?: string
  isSystemMember?: boolean
}
export type BCGroup = {
  id: string
  name: string
  amount: number
  winningAmount: number
  type: string
  startDate: string
  duration: number
  description: string
  rules: string[]
  groupPassword: string
  status: 'Active' | 'Upcoming' | 'Completed'
  members: Member[]
  currentMonthNumber?: number
  winnerDraft?: { memberId: string; name: string; monthNumber: number } | null
  activeWinnerSpin?: WinnerSpin | null
  winnerScheduleAt?: string | null
  winners?: GroupWinner[]
  currentWinner?: GroupWinner | null
  latestWinner?: (Pick<GroupWinner, 'name' | 'monthNumber' | 'publishedAt'> & Partial<Pick<GroupWinner, 'id' | 'memberId'>>) | null
  winnerCorrections?: WinnerCorrection[]
  excludedMemberIds?: string[]
}

export type GroupWinner = { id: string; memberId: string; name: string; originalMemberId: string; originalName: string; corrected: boolean; monthNumber: number; status: 'published'; publishedAt: string }
export type WinnerCorrection = { id: string; winnerId: string; fromMemberId: string; fromName: string; toMemberId: string; toName: string; reason: string; correctedBy: string; correctedAt: string }
export type WinnerSpin = { id: string; memberId: string; monthNumber: number; startedAt: string; durationMs: number }

export type AdminUser = { id: string; name: string; email: string; role: 'admin' }

export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}



async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...options,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
  })
  const contentType = response.headers.get('content-type') ?? ''
  if (!response.ok) {
    if (contentType.includes('application/json')) {
      const body = await response.json() as { error?: string }
      throw new ApiError(body.error || `The request failed with status ${response.status}`, response.status)
    }
    throw new ApiError(`The API returned HTTP ${response.status}`, response.status)
  }
  if (response.status === 204) return undefined as T
  if (!contentType.includes('application/json')) {
    throw new ApiError(`The API returned an unexpected response (HTTP ${response.status})`, response.status)
  }
  return response.json() as Promise<T>
}

export const api = {
  logout: () => request<void>('/auth/logout', { method: 'POST' }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<void>('/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) }),
  me: () => request<AdminUser>('/auth/me'),
  session: () => request<{ user: AdminUser | null }>('/auth/session'),
  memberLogin: (password: string) =>
    request<{ signedIn: boolean; role: 'admin' | 'member' }>('/member/login', { method: 'POST', body: JSON.stringify({ password }) }),
  memberLogout: () => request<void>('/member/logout', { method: 'POST' }),
  memberGroup: () => request<Omit<BCGroup, 'groupPassword'> & { memberCount: number }>('/member/group'),
  memberSession: () => request<{ group: (Omit<BCGroup, 'groupPassword'> & { memberCount: number }) | null }>('/member/session'),
  groups: () => request<BCGroup[]>('/groups'),
  createGroup: (data: Omit<BCGroup, 'id' | 'status' | 'members'>) =>
    request<BCGroup>('/groups', { method: 'POST', body: JSON.stringify(data) }),
  updateGroup: (id: string, data: Omit<BCGroup, 'id' | 'status' | 'members'>) =>
    request<BCGroup>(`/groups/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  updateGroupRules: (id: string, rules: string[]) =>
    request<BCGroup>(`/groups/${id}/rules`, { method: 'PUT', body: JSON.stringify({ rules }) }),
  deleteGroup: (id: string) => request<void>(`/groups/${id}`, { method: 'DELETE' }),
  createMember: (groupId: string, data: { name: string; phone: string; sponsorMemberId: string; manualRank: number | null }) =>
    request<BCGroup>(`/groups/${groupId}/members`, { method: 'POST', body: JSON.stringify(data) }),
  updateMember: (groupId: string, memberId: string, data: { name: string; phone: string; sponsorMemberId: string; manualRank: number | null }) =>
    request<BCGroup>(`/groups/${groupId}/members/${memberId}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteMember: (groupId: string, memberId: string) =>
    request<BCGroup>(`/groups/${groupId}/members/${memberId}`, { method: 'DELETE' }),
  updateRanks: (groupId: string, memberId: string, ranks: number[]) =>
    request<BCGroup>(`/groups/${groupId}/members/${memberId}/ranks`, { method: 'PUT', body: JSON.stringify({ ranks }) }),
  selectWinner: (groupId: string, memberId: string) =>
    request<BCGroup>(`/groups/${groupId}/winner-draft`, { method: 'PUT', body: JSON.stringify({ memberId }) }),
  scheduleWinner: (groupId: string, scheduledAt: string | null) =>
    request<BCGroup>(`/groups/${groupId}/winner-schedule`, { method: 'PUT', body: JSON.stringify({ scheduledAt }) }),
  startWinnerSpin: (groupId: string) =>
    request<BCGroup>(`/groups/${groupId}/winner-spin`, { method: 'POST' }),
  publishWinner: (groupId: string) =>
    request<BCGroup>(`/groups/${groupId}/winner-publish`, { method: 'POST' }),
  correctWinner: (groupId: string, data: { winnerId: string; replacementMemberId: string; reason: string }) =>
    request<BCGroup>(`/groups/${groupId}/winner-correction`, { method: 'POST', body: JSON.stringify(data) }),
  deleteWinner: (groupId: string, winnerId: string) =>
    request<BCGroup>(`/groups/${groupId}/winners/${winnerId}`, { method: 'DELETE' }),
}
