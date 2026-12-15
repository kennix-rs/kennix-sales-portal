/**
 * ApiSalesService: the same methods as LocalSalesService, backed by the KENNIX backend
 * (kennix-rs/kennix-backend, `/api/v1/sales/`). The backend answers in the portal's own
 * `SalesState` shape and labels and enforces the same rules with the same messages, so the
 * screens don't change. Check-ins capture the location here and send it; the backend works out
 * the travel claim.
 */
import { captureStamp } from '../lib/geo'
import type { Place } from '../lib/pincodes'
import type { CustomerDetails, Discount, MeetingProfile, PackageType, SalesLead, SalesState, SiteVisitReport, User, VisitKind } from '../types'
import { SalesError } from './errors'
import type { CallInput, ClosingInput } from './salesService'

const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') || 'http://localhost:8000/api/v1'
export const TOKEN_KEY = 'kennix.sales.tokens.v1'
const AUTH_KEY = 'kennix.sales.auth.v1'

interface Tokens { access: string; refresh: string }
interface ApiMembership { department: { code: string }; role: { code: string }; title: string; manager: { userId: string } | null }
interface ApiSession { user: { id: string; email: string; name: string; initials: string }; memberships: ApiMembership[] }

const PORTAL_ROLE: Record<string, User['role']> = { executive: 'executive', senior_executive: 'executive', team_lead: 'team_lead', manager: 'manager', admin: 'manager' }

function readTokens(): Tokens | null {
  try { return JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null') as Tokens | null } catch { return null }
}
function writeTokens(tokens: Tokens | null) {
  if (tokens) localStorage.setItem(TOKEN_KEY, JSON.stringify(tokens))
  else localStorage.removeItem(TOKEN_KEY)
}

function endSession() {
  writeTokens(null)
  localStorage.removeItem(AUTH_KEY)
  if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) window.location.assign('/login')
}

async function refreshTokens(): Promise<boolean> {
  const tokens = readTokens()
  if (!tokens) return false
  const response = await fetch(`${API_URL}/auth/token/refresh/`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh: tokens.refresh }),
  })
  if (!response.ok) return false
  const body = await response.json() as { access: string; refresh?: string }
  writeTokens({ access: body.access, refresh: body.refresh ?? tokens.refresh })
  return true
}

async function request<T>(method: string, path: string, body?: unknown, retry = true): Promise<T> {
  const tokens = readTokens()
  let response: Response
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(tokens ? { Authorization: `Bearer ${tokens.access}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new SalesError('Could not reach KENNIX. Check your connection and try again.')
  }
  if (response.status === 401) {
    if (retry && tokens && await refreshTokens()) return request<T>(method, path, body, false)
    endSession()
    throw new SalesError('Your session has ended. Sign in again.')
  }
  if (response.status === 204) return undefined as T
  const data = await response.json().catch(() => ({})) as Record<string, unknown>
  if (!response.ok) throw new SalesError(String(data.message ?? 'Something went wrong. Try again.'), data.missing as string[] | undefined)
  return data as T
}

const lead = (journeyId: string, action = '') => `/sales/leads/${encodeURIComponent(journeyId)}/${action}`

export class ApiSalesService {
  private last: SalesState | null = null

  async getState(): Promise<SalesState> {
    const body = await request<Omit<SalesState, 'assignmentCursor'> & { users: User[] }>('GET', '/sales/state/')
    this.last = { leads: body.leads, tasks: body.tasks, claims: body.claims, alerts: body.alerts, assignmentCursor: 0 }
    return structuredClone(this.last)
  }

  async listUsers(): Promise<User[]> {
    // The sign-in page lists the demo accounts before anyone is signed in.
    if (!readTokens()) return []
    return request<User[]>('GET', '/sales/members/')
  }

  async login(email: string, password: string): Promise<User | null> {
    const response = await fetch(`${API_URL}/auth/token/`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.trim(), password }),
    }).catch(() => null)
    if (!response?.ok) return null
    const body = await response.json() as Tokens & ApiSession
    const membership = body.memberships.find(item => item.department.code === 'sales')
    if (!membership) return null
    writeTokens({ access: body.access, refresh: body.refresh })
    return {
      id: body.user.id, name: body.user.name, email: body.user.email, initials: body.user.initials,
      role: PORTAL_ROLE[membership.role.code] ?? 'executive', title: membership.title,
      ...(membership.manager ? { managerId: membership.manager.userId } : {}),
    }
  }

  async logout() {
    const tokens = readTokens()
    if (tokens) await request('POST', '/auth/logout/', { refresh: tokens.refresh }, false).catch(() => undefined)
    writeTokens(null)
    this.last = null
  }

  /** The demo data lives on the backend; nothing to reset in the browser. */
  reset() {}

  // Pincode look-ups through the backend, which asks India Post and caches the answer.
  lookupPincode(pincode: string) { return /^\d{6}$/.test(pincode) ? request<Place[]>('GET', `/masterdata/pincodes/${pincode}/`) : Promise.resolve([]) }
  searchPlaces(query: string) { return query.trim().length < 3 ? Promise.resolve([]) : request<Place[]>('GET', `/masterdata/places/?q=${encodeURIComponent(query.trim())}`) }

  async logCall(journeyId: string, input: CallInput, actor: User) {
    void actor
    await request('POST', lead(journeyId, 'calls/'), input)
  }

  async addFeedback(journeyId: string, text: string, actor: User) {
    void actor
    await request('POST', lead(journeyId, 'feedback/'), { text })
  }

  async scheduleVisit(journeyId: string, kind: Exclude<VisitKind, 'Sales Meeting'>, at: string, place: string, actor: User) {
    void actor
    await request('POST', lead(journeyId, 'visits/'), { kind, at: at || null, place })
  }

  async checkIn(journeyId: string, visitId: string, point: 'start' | 'arrive' | 'complete', actor: User) {
    void actor
    const city = (await this.leadFor(journeyId))?.customer.city ?? ''
    const stamp = await captureStamp(point === 'start' ? 'start' : 'destination', city, `${visitId}-${point}`, new Date().toISOString())
    await request('POST', lead(journeyId, `visits/${visitId}/check-in/`), { point, lat: stamp.lat, lng: stamp.lng, simulated: stamp.simulated })
  }

  async cancelVisit(journeyId: string, visitId: string, reason: string, actor: User) {
    void actor
    await request('POST', lead(journeyId, `visits/${visitId}/cancel/`), { reason })
  }

  async saveMeetingForm(journeyId: string, customer: CustomerDetails, profile: MeetingProfile, actor: User) {
    void actor
    await request('PUT', lead(journeyId, 'meeting/'), { customer, profile })
  }

  async completeMeeting(journeyId: string, actor: User) {
    void actor
    await request('POST', lead(journeyId, 'meeting/complete/'))
  }

  async saveSiteVisitReport(journeyId: string, report: SiteVisitReport, actor: User, packageType?: PackageType | '') {
    void actor
    await request('PUT', lead(journeyId, 'site-visit/'), { report, packageType: packageType ?? null })
  }

  async completeSiteVisit(journeyId: string, actor: User) {
    void actor
    await request('POST', lead(journeyId, 'site-visit/complete/'))
  }

  async markInterested(journeyId: string, architect: string, callAt: string, actor: User) {
    void actor
    await request('POST', lead(journeyId, 'interested/'), { architect, callAt: callAt || null })
  }

  async setPackage(journeyId: string, packageType: PackageType, actor: User) {
    void actor
    await request('POST', lead(journeyId, 'package/'), { packageType })
  }

  async uploadQuotation(journeyId: string, input: { number: string; amount: number; fileName: string }, actor: User) {
    void actor
    await request('POST', lead(journeyId, 'quotation/'), { ...input, amount: input.amount || null })
  }

  async shareQuotation(journeyId: string, actor: User) {
    void actor
    await request('POST', lead(journeyId, 'quotation/share/'))
  }

  async closeDeal(journeyId: string, actor: User) {
    void actor
    await request('POST', lead(journeyId, 'close/'))
  }

  async recordPayment(journeyId: string, input: ClosingInput, actor: User) {
    void actor
    await request('POST', lead(journeyId, 'payment/'), { ...input, tokenAmount: input.tokenAmount || null, handoverCallAt: input.handoverCallAt || null })
  }

  async markDead(journeyId: string, reason: string, actor: User) {
    void actor
    await request('POST', lead(journeyId, 'dead/'), { reason })
  }

  async returnToTelesales(journeyId: string, reason: string, actor: User) {
    void actor
    await request('POST', lead(journeyId, 'return-to-telesales/'), { reason })
  }

  async markAlertsRead(alertIds: string[], actor: User) {
    void actor
    if (alertIds.length) await request('POST', '/sales/alerts/read/', { ids: alertIds })
  }

  async completeTask(taskId: string, actor: User) {
    void actor
    await request('POST', `/sales/tasks/${taskId}/complete/`)
  }

  async reassign(journeyId: string, ownerId: string, reason: string, actor: User) {
    void actor
    await request('POST', lead(journeyId, 'reassign/'), { ownerId, reason })
  }

  async requestDiscount(journeyId: string, input: { kind: Discount['kind']; type: Discount['type']; value: number; reason: string }, actor: User) {
    void actor
    await request('POST', lead(journeyId, 'discounts/'), input)
  }

  async decideDiscount(journeyId: string, discountId: string, approve: boolean, note: string, actor: User) {
    void actor
    await request('POST', lead(journeyId, `discounts/${discountId}/decide/`), { approve, note })
  }

  async decideClaim(claimId: string, approve: boolean, note: string, actor: User) {
    void actor
    await request('POST', `/sales/claims/${claimId}/decide/`, { approve, note })
  }

  private async leadFor(journeyId: string): Promise<SalesLead | undefined> {
    const cached = this.last?.leads.find(item => item.journeyId === journeyId)
    return cached ?? request<SalesLead>('GET', lead(journeyId)).catch(() => undefined)
  }
}
