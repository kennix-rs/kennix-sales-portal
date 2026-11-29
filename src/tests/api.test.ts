import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiSalesService, TOKEN_KEY } from '../services/apiSalesService'
import { SalesError } from '../services/errors'
import type { User } from '../types'

const actor: User = { id: 'u-1', name: 'Ishaan Bhatia', email: 'ishaan.bhatia@kennix.in', role: 'executive', title: 'Sales Executive', initials: 'IB' }

type Call = { url: string; method: string; body: Record<string, unknown> | null; auth: string | null }
let calls: Call[] = []
let replies: Record<string, { status: number; body?: unknown }> = {}

const signIn = () => localStorage.setItem(TOKEN_KEY, JSON.stringify({ access: 'access-1', refresh: 'refresh-1' }))

beforeEach(() => {
  calls = []
  localStorage.clear()
  replies = {
    'GET /sales/state/': { status: 200, body: { leads: [{ journeyId: 'KX-2026-000270', customer: { city: 'Mohali' } }], tasks: [], claims: [], alerts: [], users: [] } },
    'GET /sales/members/': { status: 200, body: [actor] },
  }
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.split('/api/v1')[1]
    const method = init.method ?? 'GET'
    const headers = (init.headers ?? {}) as Record<string, string>
    calls.push({ url: path, method, body: init.body ? JSON.parse(String(init.body)) as Record<string, unknown> : null, auth: headers.Authorization ?? null })
    const answer = replies[`${method} ${path}`] ?? { status: 200, body: {} }
    return new Response(answer.status === 204 ? null : JSON.stringify(answer.body ?? {}), { status: answer.status, headers: { 'Content-Type': 'application/json' } })
  }))
})
afterEach(() => vi.unstubAllGlobals())

describe('Sales on the backend', () => {
  it('signs in Sales members only and maps their role', async () => {
    const service = new ApiSalesService()
    replies['POST /auth/token/'] = { status: 200, body: {
      access: 'a', refresh: 'r', user: { id: 'u-9', email: 'manish.kohli@kennix.in', name: 'Manish Kohli', initials: 'MK' },
      memberships: [{ department: { code: 'sales' }, role: { code: 'team_lead' }, title: 'Sales Team Lead', manager: { userId: 'u-10' } }],
    } }
    expect(await service.login('manish.kohli@kennix.in', 'pw')).toMatchObject({ id: 'u-9', role: 'team_lead', managerId: 'u-10' })
    replies['POST /auth/token/'] = { status: 200, body: { access: 'a', refresh: 'r', user: { id: 'u-1', email: 'p', name: 'Priya', initials: 'PS' }, memberships: [{ department: { code: 'telesales' }, role: { code: 'executive' }, title: '', manager: null }] } }
    expect(await service.login('priya.singh@kennix.in', 'pw')).toBeNull()
  })

  it('loads the state with the access token', async () => {
    signIn()
    const state = await new ApiSalesService().getState()
    expect(state.leads[0].journeyId).toBe('KX-2026-000270')
    expect(calls[0]).toMatchObject({ method: 'GET', url: '/sales/state/', auth: 'Bearer access-1' })
  })

  it('sends each action to its endpoint with the portal’s values', async () => {
    signIn()
    const service = new ApiSalesService()
    await service.logCall('KX-2026-000270', { outcome: 'SV Scheduled', notes: 'Customer wants the site first', visitAt: '2026-12-02T05:00:00.000Z', place: 'Plot 12' }, actor)
    await service.saveSiteVisitReport('KX-2026-000270', { actualSiteVisited: 'Yes', roadAccess: 'No', roadFacingWidth: '', roadWidth: '', photos: ['a.jpg', 'b.jpg'], propertyDocuments: [], soilTest: 'OK', borewell: 'Yes' }, actor, 'Luxury')
    await service.recordPayment('KX-2026-000201', { tokenAmount: 250000, paymentReference: 'UTR1', handoverCallAt: '' }, actor)
    await service.reassign('KX-2026-000270', 'u-2', 'On leave', actor)
    expect(calls.map(call => `${call.method} ${call.url}`)).toEqual([
      'POST /sales/leads/KX-2026-000270/calls/',
      'PUT /sales/leads/KX-2026-000270/site-visit/',
      'POST /sales/leads/KX-2026-000201/payment/',
      'POST /sales/leads/KX-2026-000270/reassign/',
    ])
    expect(calls[0].body).toMatchObject({ outcome: 'SV Scheduled', place: 'Plot 12' })
    expect(calls[1].body).toMatchObject({ packageType: 'Luxury', report: { soilTest: 'OK' } })
    expect(calls[2].body).toMatchObject({ tokenAmount: 250000, handoverCallAt: null })
    expect(calls[3].body).toEqual({ ownerId: 'u-2', reason: 'On leave' })
  })

  it('stamps the check-in location here and lets the backend work out the claim', async () => {
    signIn()
    const service = new ApiSalesService()
    await service.getState()
    await service.checkIn('KX-2026-000270', 'visit-1', 'arrive', actor)
    const sent = calls.at(-1)!
    expect(sent.url).toBe('/sales/leads/KX-2026-000270/visits/visit-1/check-in/')
    expect(sent.body).toMatchObject({ point: 'arrive', simulated: true })
    expect(Math.abs((sent.body!.lat as number) - 30.7046)).toBeLessThan(0.05) // near Mohali
  })

  it('shows the backend’s message and what is missing', async () => {
    signIn()
    replies['POST /sales/leads/KX-2026-000270/calls/'] = { status: 400, body: { code: 'meeting_incomplete', message: 'Fill the meeting details in the Meeting tab first', missing: ['Property type'] } }
    const failure = await new ApiSalesService().logCall('KX-2026-000270', { outcome: 'Meeting Done', notes: 'Met the customer' }, actor).catch(error => error)
    expect(failure).toBeInstanceOf(SalesError)
    expect(failure).toMatchObject({ message: 'Fill the meeting details in the Meeting tab first', missing: ['Property type'] })
  })

  it('refreshes an expired access token once, then signs out', async () => {
    signIn()
    let first = true
    replies['POST /auth/token/refresh/'] = { status: 200, body: { access: 'access-2' } }
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
      const path = url.split('/api/v1')[1]
      calls.push({ url: path, method: init.method ?? 'GET', body: null, auth: ((init.headers ?? {}) as Record<string, string>).Authorization ?? null })
      if (path === '/sales/state/' && first) { first = false; return new Response('{}', { status: 401 }) }
      const answer = replies[`${init.method ?? 'GET'} ${path}`] ?? { status: 200, body: { leads: [], tasks: [], claims: [], alerts: [] } }
      return new Response(JSON.stringify(answer.body ?? {}), { status: answer.status })
    }))
    await new ApiSalesService().getState()
    expect(calls.map(call => call.url)).toEqual(['/sales/state/', '/auth/token/refresh/', '/sales/state/'])
    expect(calls[2].auth).toBe('Bearer access-2')
  })
})
