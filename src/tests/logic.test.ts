import { beforeEach, describe, expect, it } from 'vitest'
import { createInitialState, previewUsers, TELESALES_SENT_JOURNEYS } from '../data/fixtures'
import { alertsFor, allowanceFor, indicativeCost, indicativeCostLabel, isNewLead, meetingFormMissing, plotSizeLabel, recentInProcessAttempts, siteVisitMissing, STAGES, visibleLeads } from '../lib/rules'
import { canDecideDiscount, priceOf } from '../lib/pricing'
import { formatINR } from '../lib/utils'
import { LocalSalesService, SalesError } from '../services/salesService'
import type { MeetingProfile, SalesLead, SiteVisitReport } from '../types'

const [ishaan, tanvi, manish, rakesh] = previewUsers
const service = new LocalSalesService()
const lead = async (journeyId: string) => (await service.getState()).leads.find(item => item.journeyId === journeyId)!
const inFuture = (days: number, hour = 11) => new Date(Date.UTC(2026, 10, 16 + days, hour - 5, 30)).toISOString()

const fullProfile: MeetingProfile = {
  customerType: 'Individual', groupKind: '', landStatus: 'Own Land', propertyType: 'Duplex Villa', plotRegistered: 'Yes',
  registrationStatus: '', govtApproval: 'Yes', budget: '₹4.2 Cr', paymentPlan: 'Self', nextAction: 'Site Visit',
  plotSize: '3600', plotSizeUnit: 'Sqft', dimensions: '60 ft × 60 ft', approxBuiltArea: '5,000 sq ft', decisionMaker: 'Self', packageType: 'Ultra Luxury',
}
const fullReport: SiteVisitReport = {
  actualSiteVisited: 'Yes', roadAccess: 'Yes', roadFacingWidth: '60 ft', roadWidth: '40 ft',
  photos: ['plot.jpg', 'road.jpg'], propertyDocuments: [], soilTest: 'OK', borewell: 'Yes',
}

beforeEach(() => localStorage.clear())

describe('Sales demo data', () => {
  const state = createInitialState()

  it('continues exactly the 13 journeys the Telesales demo sends to Sales', () => {
    expect(TELESALES_SENT_JOURNEYS).toEqual([
      'KX-2026-000244', 'KX-2026-000245', 'KX-2026-000248', 'KX-2026-000250', 'KX-2026-000251', 'KX-2026-000256', 'KX-2026-000257',
      'KX-2026-000260', 'KX-2026-000264', 'KX-2026-000266', 'KX-2026-000270', 'KX-2026-000272', 'KX-2026-000278',
    ])
    const landSourcing = state.leads.filter(item => item.queue === 'New Lead for Land Sourcing').map(item => item.journeyId).sort()
    // The same 10 journeys the Land Sourcing demo works on.
    expect(landSourcing).toEqual(['KX-2026-000244', 'KX-2026-000248', 'KX-2026-000250', 'KX-2026-000256', 'KX-2026-000257', 'KX-2026-000260', 'KX-2026-000264', 'KX-2026-000266', 'KX-2026-000272', 'KX-2026-000278'])
    const identified = state.leads.filter(item => item.landSourcing?.status === 'Land Identified').map(item => item.journeyId).sort()
    expect(identified).toEqual(['KX-2026-000257', 'KX-2026-000260', 'KX-2026-000266'])
  })

  it('uses the shared reference formats and keeps references valid', () => {
    const journeys = new Set(state.leads.map(item => item.journeyId))
    const owners = new Set(previewUsers.map(user => user.id))
    for (const item of state.leads) {
      expect(item.journeyId).toMatch(/^KX-2026-\d{6}$/)
      expect(item.reference).toBe(item.journeyId.replace('KX-', 'KX-SH-'))
      if (item.landSourcing) expect(item.landSourcing.reference).toBe(item.journeyId.replace('KX-', 'KX-LS-'))
      expect(item.queue === 'New Leads').toBe(item.telesales.landStatus === 'Own Land')
      expect(owners.has(item.ownerId)).toBe(true)
      expect(item.visits.some(visit => visit.kind === 'Sales Meeting')).toBe(true)
      expect(item.feedback[0].team).toBe('Telesales')
    }
    expect(state.tasks.every(task => journeys.has(task.journeyId))).toBe(true)
    expect(state.claims.every(claim => journeys.has(claim.journeyId))).toBe(true)
  })

  it('shows every pipeline stage plus a journey sent back to Telesales, and done stages have their data', () => {
    expect(new Set(state.leads.map(item => item.stage))).toEqual(new Set([...STAGES, 'Sales Rejected']))
    expect(state.leads.find(entry => entry.journeyId === 'KX-2026-000233')).toMatchObject({ stage: 'Sales Rejected', returnedToTelesales: { attempts: 0 } })
    for (const item of state.leads.filter(entry => ['Meeting Done', 'SV Scheduled', 'SV Done', 'Interested', 'Under Negotiation', 'Closed', 'Payment Received'].includes(entry.stage))) {
      expect(meetingFormMissing(item)).toEqual([])
    }
    for (const item of state.leads.filter(entry => ['SV Done', 'Interested', 'Under Negotiation', 'Closed', 'Payment Received'].includes(entry.stage))) {
      expect(siteVisitMissing(item.siteVisit, item.profile.packageType)).toEqual([])
    }
    // Closed = the customer accepted the quotation; Payment Received = the token is in.
    expect(state.leads.filter(entry => entry.stage === 'Closed').every(entry => entry.dealClosed && !entry.closing && entry.architecture?.shared)).toBe(true)
    expect(state.leads.filter(entry => entry.stage === 'Payment Received').every(entry => entry.dealClosed && entry.closing && entry.architecture?.quotation && entry.architecture.shared)).toBe(true)
    // The package is chosen at the site visit stage, so journeys at Meeting Done don't have one yet.
    expect(state.leads.filter(entry => entry.stage === 'Meeting Done').every(entry => !entry.profile.packageType)).toBe(true)
  })

  it('marks every first Sales meeting as fixed by Telesales, and Sales-fixed visits as Sales', () => {
    for (const item of state.leads) {
      for (const visit of item.visits) expect(visit.fixedBy).toBe(visit.kind === 'Sales Meeting' ? 'Telesales' : 'Sales')
    }
  })

  it('raises a travel claim for every completed visit, priced by the allowance policy', () => {
    const completed = state.leads.flatMap(item => item.visits.filter(visit => visit.status === 'Completed'))
    expect(state.claims).toHaveLength(completed.length)
    for (const claim of state.claims) {
      const visit = completed.find(item => item.id === claim.visitId)!
      expect(allowanceFor(visit)).toEqual({ oneWayKm: claim.oneWayKm, claimKm: claim.claimKm, amount: claim.amount })
    }
  })
})

describe('Sales rules', () => {
  it('asks own-land meetings for the plot questions, and groups for the group type', () => {
    const base = createInitialState().leads.find(item => item.journeyId === 'KX-2026-000270')!
    expect(meetingFormMissing({ customer: base.customer, profile: fullProfile })).toEqual([])
    expect(meetingFormMissing({ customer: base.customer, profile: { ...fullProfile, plotRegistered: 'No' } })).toContain('Registration status')
    expect(meetingFormMissing({ customer: base.customer, profile: { ...fullProfile, customerType: 'Group of People' } })).toContain('Group type (family, friends or community)')
    const sourcing = { ...fullProfile, landStatus: 'Need to Source Land' as const, plotRegistered: '' as const, govtApproval: '' as const, dimensions: '' }
    expect(meetingFormMissing({ customer: base.customer, profile: sourcing })).toEqual([])
  })

  it('asks for the plot size as a number with a unit, and the package at the site visit', () => {
    const base = createInitialState().leads.find(item => item.journeyId === 'KX-2026-000270')!
    expect(meetingFormMissing({ customer: base.customer, profile: { ...fullProfile, packageType: '' } })).toEqual([])
    expect(meetingFormMissing({ customer: base.customer, profile: { ...fullProfile, plotSize: '400 Sqyds' } })).toContain('Plot size (number)')
    expect(meetingFormMissing({ customer: base.customer, profile: { ...fullProfile, plotSizeUnit: '' } })).toContain('Plot size unit (Sqft, Sqyds or Cents)')
    expect(plotSizeLabel({ plotSize: '400', plotSizeUnit: 'Sqyds' })).toBe('400 Sqyds')
    expect(siteVisitMissing(fullReport, '')).toContain('Type of package')
    expect(siteVisitMissing(fullReport, 'Luxury')).toEqual([])
  })

  it('prices the package from the website rates', () => {
    expect(indicativeCost('5,000 sq ft', 'Ultra Luxury')).toBe(1_25_00_000)
    expect(indicativeCost('3,200 sq ft', 'Basic')).toBe(57_60_000)
    expect(indicativeCost('', 'Luxury')).toBeNull()
    // A band of areas prices both ends, not one long number.
    expect(indicativeCost('2,500–3,000 sq ft', 'Standard')).toBe(50_00_000)
    expect(indicativeCostLabel('2,500–3,000 sq ft', 'Standard')).toBe(`${formatINR(50_00_000)} – ${formatINR(60_00_000)}`)
  })

  it('needs road widths only with road access, and always 2 photos', () => {
    expect(siteVisitMissing(fullReport)).toEqual([])
    expect(siteVisitMissing({ ...fullReport, roadAccess: 'No', roadFacingWidth: '', roadWidth: '' })).toEqual([])
    expect(siteVisitMissing({ ...fullReport, roadWidth: '' })).toContain('Road width')
    expect(siteVisitMissing({ ...fullReport, photos: ['one.jpg'] })).toContain('2 images of plot and road facing')
  })

  it('scopes journeys: executives their own, team leads their team, managers everyone', () => {
    const state = createInitialState()
    const owners = (user: typeof ishaan) => new Set(visibleLeads(state, user, previewUsers).map(item => item.ownerId))
    expect(owners(ishaan)).toEqual(new Set(['s-ishaan']))
    expect(owners(manish)).toEqual(new Set(['s-ishaan', 's-tanvi', 's-manish']))
    expect(visibleLeads(state, rakesh, previewUsers)).toHaveLength(state.leads.length)
  })
})

describe('Sales journey through the service', () => {
  it('sends a journey back to Telesales on the 5th unanswered attempt within 3 days', async () => {
    // Sameer Khan has 4 In Process attempts in the last 3 days (and an older one outside the window).
    let current = await lead('KX-2026-000236')
    expect(recentInProcessAttempts(current)).toBe(4)
    await service.logCall('KX-2026-000236', { outcome: 'RNR', notes: 'Fifth try, still no answer' }, ishaan)
    current = await lead('KX-2026-000236')
    expect(current.stage).toBe('Sales Rejected')
    expect(current.returnedToTelesales).toMatchObject({ attempts: 5, reason: 'Fifth try, still no answer', by: 'Ishaan Bhatia' })
    await expect(service.logCall('KX-2026-000236', { outcome: 'Spoke to Customer', notes: 'Trying again' }, ishaan)).rejects.toThrow('sent back to Telesales')
  })

  it('puts Plan Postponed under In Process like the other unreachable outcomes', async () => {
    await service.logCall('KX-2026-000270', { outcome: 'Plan Postponed', notes: 'On hold till after Diwali', nextCallAt: inFuture(5) }, ishaan)
    expect(await lead('KX-2026-000270')).toMatchObject({ stage: 'In Process', inProcessReason: 'Plan Postponed' })
  })

  it('moves to In Process on RNR and back once the meeting is confirmed', async () => {
    await expect(service.logCall('KX-2026-000270', { outcome: 'RNR', notes: 'No answer twice' }, ishaan)).rejects.toThrow('Choose the next call date and time')
    await service.logCall('KX-2026-000270', { outcome: 'RNR', notes: 'No answer twice', nextCallAt: inFuture(1) }, ishaan)
    let current = await lead('KX-2026-000270')
    expect(current).toMatchObject({ stage: 'In Process', inProcessReason: 'RNR', resumeStage: 'Meeting Scheduled' })
    expect(current.feedback.at(-1)).toMatchObject({ team: 'Sales', outcome: 'RNR', author: 'Ishaan Bhatia' })
    const meeting = current.visits[0]
    await service.logCall('KX-2026-000270', { outcome: 'Meeting Scheduled', notes: 'Confirmed for Sunday', visitAt: meeting.scheduledAt, place: meeting.place }, ishaan)
    current = await lead('KX-2026-000270')
    expect(current.stage).toBe('Meeting Scheduled')
    expect(current.visits[0].confirmedAt).toBeTruthy()
    expect(isNewLead(current)).toBe(false)
    const tasks = (await service.getState()).tasks.filter(task => task.journeyId === 'KX-2026-000270' && task.status === 'Open')
    expect(tasks).toEqual([])
  })

  it('takes an own-land journey from meeting to token payment', async () => {
    const id = 'KX-2026-000270'
    let current = await lead(id)
    const meeting = current.visits[0].id
    await expect(service.completeMeeting(id, ishaan)).rejects.toThrow(SalesError)
    await expect(service.checkIn(id, meeting, 'arrive', ishaan)).rejects.toThrow('Start the trip first')
    await expect(service.checkIn(id, meeting, 'start', tanvi)).rejects.toThrow('Journey not found')
    for (const point of ['start', 'arrive', 'complete'] as const) await service.checkIn(id, meeting, point, ishaan)
    const claims = (await service.getState()).claims.filter(claim => claim.visitId === meeting)
    expect(claims).toHaveLength(1)
    expect(claims[0]).toMatchObject({ status: 'Pending Approval', ownerId: 's-ishaan' })
    expect(claims[0].amount).toBeGreaterThan(0)

    current = await lead(id)
    await service.saveMeetingForm(id, current.customer, fullProfile, ishaan)
    await service.completeMeeting(id, ishaan)
    expect((await lead(id)).stage).toBe('Meeting Done')

    await service.scheduleVisit(id, 'Site Visit', inFuture(8), 'Customer plot, Sector 65', ishaan)
    current = await lead(id)
    expect(current.stage).toBe('SV Scheduled')
    const sv = current.visits.find(visit => visit.kind === 'Site Visit')!.id
    await service.saveSiteVisitReport(id, { ...fullReport, photos: ['plot.jpg'] }, ishaan)
    await expect(service.completeSiteVisit(id, ishaan)).rejects.toMatchObject({ missing: expect.arrayContaining(['2 images of plot and road facing']) })
    for (const point of ['start', 'arrive', 'complete'] as const) await service.checkIn(id, sv, point, ishaan)
    await service.saveSiteVisitReport(id, fullReport, ishaan, '')
    await expect(service.completeSiteVisit(id, ishaan)).rejects.toMatchObject({ missing: ['Type of package'] })
    await service.saveSiteVisitReport(id, fullReport, ishaan, 'Ultra Luxury')
    await service.completeSiteVisit(id, ishaan)
    expect((await lead(id))).toMatchObject({ stage: 'SV Done', profile: { packageType: 'Ultra Luxury' } })

    await service.markInterested(id, 'Ar. Nikhil Bose', inFuture(10), ishaan)
    await expect(service.shareQuotation(id, ishaan)).rejects.toThrow('not uploaded a quotation')
    await expect(service.uploadQuotation(id, { number: 'QT-000270', amount: 5_10_00_000, fileName: '' }, ishaan)).rejects.toThrow('Attach the quotation file')
    await service.uploadQuotation(id, { number: 'QT-000270', amount: 5_10_00_000, fileName: 'QT-000270.pdf' }, ishaan)
    expect((await lead(id)).architecture?.quotation).toMatchObject({ uploadedBy: 'Ar. Nikhil Bose', fileName: 'QT-000270.pdf' })
    await service.shareQuotation(id, ishaan)
    current = await lead(id)
    expect(current.stage).toBe('Under Negotiation')
    expect(current.architecture?.shared).toMatchObject({ via: 'WhatsApp', by: 'Ishaan Bhatia' })
    await service.closeDeal(id, ishaan)
    current = await lead(id)
    expect(current).toMatchObject({ stage: 'Closed', dealClosed: { by: 'Ishaan Bhatia' } })
    expect(current.closing).toBeUndefined()
    await service.recordPayment(id, { tokenAmount: 2_00_000, paymentReference: 'UTR123', handoverCallAt: inFuture(14) }, ishaan)
    current = await lead(id)
    expect(current.stage).toBe('Payment Received')
    expect(current.closing).toMatchObject({ tokenAmount: 2_00_000, paymentReference: 'UTR123' })
    // Each key stage alerted the Team Lead and Manager.
    const stages = (await service.getState()).alerts.filter(alert => alert.journeyId === id).map(alert => alert.stage)
    expect(stages).toEqual(['Meeting Done', 'SV Done', 'Interested', 'Under Negotiation', 'Closed', 'Payment Received'])
    await expect(service.logCall(id, { outcome: 'Spoke to Customer', notes: 'Checking in' }, ishaan)).rejects.toThrow('read-only')
  })

  it('waits for Land Sourcing before a site visit on a land sourcing journey', async () => {
    // Neha Kapoor's meeting is done but Land Sourcing hasn't identified land yet.
    await expect(service.scheduleVisit('KX-2026-000244', 'Site Visit', inFuture(3), 'Zirakpur', ishaan)).rejects.toThrow('Land Sourcing has not identified land yet')
  })

  it('sends a not-interested customer back to Telesales before any meeting, and marks it dead after one', async () => {
    // Varun Sehgal: no meeting yet.
    await expect(service.markDead('KX-2026-000264', 'Not going ahead', ishaan)).rejects.toThrow('goes back to Telesales')
    await service.logCall('KX-2026-000264', { outcome: 'Not Interested', notes: 'Postponed plans by two years' }, ishaan)
    let current: SalesLead = await lead('KX-2026-000264')
    expect(current.stage).toBe('Sales Rejected')
    expect(current.returnedToTelesales).toMatchObject({ reason: 'Postponed plans by two years', attempts: 0 })
    expect(current.visits.every(visit => visit.status !== 'Scheduled')).toBe(true)
    // Rohan Khanna: the meeting has happened.
    await expect(service.returnToTelesales('KX-2026-000248', 'Customer changed plans', ishaan)).rejects.toThrow('mark the journey dead')
    await service.logCall('KX-2026-000248', { outcome: 'Not Interested', notes: 'Bought a flat instead' }, ishaan)
    current = await lead('KX-2026-000248')
    expect(current).toMatchObject({ stage: 'Dead', deadReason: 'Bought a flat instead' })
  })

  it('shows stage alerts to Team Leads and Managers only, read per person', async () => {
    const state = await service.getState()
    expect(alertsFor(state, ishaan, previewUsers)).toEqual([])
    const forManish = alertsFor(state, manish, previewUsers)
    expect(forManish.length).toBeGreaterThan(0)
    const unread = forManish.filter(alert => !alert.readBy.includes(manish.id))
    expect(unread.length).toBeGreaterThan(0)
    await service.markAlertsRead(unread.map(alert => alert.id), manish)
    const after = await service.getState()
    expect(alertsFor(after, manish, previewUsers).every(alert => alert.readBy.includes(manish.id))).toBe(true)
    expect(alertsFor(after, rakesh, previewUsers).some(alert => !alert.readBy.includes(rakesh.id))).toBe(true)
  })

  it('lets only Team Leads and Managers reassign and approve claims, never their own', async () => {
    await expect(service.reassign('KX-2026-000270', 's-tanvi', 'Workload balance', ishaan)).rejects.toThrow('Only a Team Lead or Manager')
    await service.reassign('KX-2026-000270', 's-tanvi', 'Workload balance', manish)
    expect((await lead('KX-2026-000270')).ownerId).toBe('s-tanvi')
    const state = await service.getState()
    const ishaanClaim = state.claims.find(claim => claim.ownerId === 's-ishaan' && claim.status === 'Pending Approval')!
    await expect(service.decideClaim(ishaanClaim.id, true, '', ishaan)).rejects.toThrow('Only a Team Lead or Manager')
    await service.decideClaim(ishaanClaim.id, true, '', manish)
    expect((await service.getState()).claims.find(claim => claim.id === ishaanClaim.id)).toMatchObject({ status: 'Approved', decidedBy: 'Manish Kohli' })
    const manishClaim = state.claims.find(claim => claim.ownerId === 's-manish' && claim.status === 'Pending Approval')
    if (manishClaim) await expect(service.decideClaim(manishClaim.id, true, '', manish)).rejects.toThrow('your own')
  })
})

describe('Call log moves the journey to the stage picked (Sales CRM feedback)', () => {
  it('goes straight to a site visit when the customer asks, cancelling the meeting', async () => {
    // Arnav Chopra: own land, meeting scheduled, no meeting yet.
    await expect(service.logCall('KX-2026-000270', { outcome: 'SV Scheduled', notes: 'Wants us to see the plot first' }, ishaan)).rejects.toThrow('Choose the site visit date and time')
    await service.logCall('KX-2026-000270', { outcome: 'SV Scheduled', notes: 'Wants us to see the plot first', visitAt: inFuture(2), place: 'Customer plot, Sector 65' }, ishaan)
    const current = await lead('KX-2026-000270')
    expect(current.stage).toBe('SV Scheduled')
    expect(current.visits.find(visit => visit.kind === 'Sales Meeting')?.status).toBe('Cancelled')
    expect(current.visits.find(visit => visit.kind === 'Site Visit')).toMatchObject({ status: 'Scheduled', fixedBy: 'Sales' })
    expect(current.calls[0]).toMatchObject({ outcome: 'SV Scheduled' })
  })

  it('still waits for Land Sourcing before a direct site visit', async () => {
    await expect(service.logCall('KX-2026-000264', { outcome: 'SV Scheduled', notes: 'Asked to see land', visitAt: inFuture(2), place: 'Zirakpur' }, ishaan)).rejects.toThrow('Land Sourcing has not identified land yet')
    expect((await lead('KX-2026-000264')).calls).toHaveLength(0)
  })

  it('marks the meeting done from a call only once the meeting details are filled, without a travel claim', async () => {
    const id = 'KX-2026-000270'
    await expect(service.logCall(id, { outcome: 'Meeting Done', notes: 'Met at our office' }, ishaan)).rejects.toMatchObject({ missing: expect.arrayContaining(['Payment plan']) })
    const current = await lead(id)
    await service.saveMeetingForm(id, current.customer, fullProfile, ishaan)
    await service.logCall(id, { outcome: 'Meeting Done', notes: 'Met at our office' }, ishaan)
    const after = await lead(id)
    expect(after.stage).toBe('Meeting Done')
    expect(after.visits[0]).toMatchObject({ status: 'Completed' })
    expect((await service.getState()).claims.some(claim => claim.visitId === after.visits[0].id)).toBe(false)
  })

  it('keeps the journey at Meeting Done when the meeting is re-scheduled', async () => {
    // Prerna Dutta: meeting done, own land.
    await service.scheduleVisit('KX-2026-000226', 'Follow-up Meeting', inFuture(3), 'South City, Ludhiana', tanvi)
    const current = await lead('KX-2026-000226')
    expect(current.stage).toBe('Meeting Done')
    expect(current.visits.find(visit => visit.kind === 'Follow-up Meeting')).toMatchObject({ status: 'Scheduled' })
  })

  it('only moves forward: a meeting fixed on an interested journey keeps it Interested', async () => {
    // Shalini Verma: interested.
    await service.logCall('KX-2026-000212', { outcome: 'Meeting Scheduled', notes: 'Wants to meet the architect', visitAt: inFuture(4), place: 'Sector 36, Chandigarh' }, tanvi)
    expect((await lead('KX-2026-000212')).stage).toBe('Interested')
  })

  it('needs the package before Interested', async () => {
    // Prerna Dutta: meeting done, no site visit, no package yet.
    await expect(service.logCall('KX-2026-000226', { outcome: 'Interested', notes: 'Wants to go ahead', architect: 'Ar. Nikhil Bose', architectCallAt: inFuture(3) }, tanvi)).rejects.toThrow('Choose the package first')
    await service.setPackage('KX-2026-000226', 'Standard', tanvi)
    await service.logCall('KX-2026-000226', { outcome: 'Interested', notes: 'Wants to go ahead', architect: 'Ar. Nikhil Bose', architectCallAt: inFuture(3) }, tanvi)
    expect(await lead('KX-2026-000226')).toMatchObject({ stage: 'Interested', architecture: { architect: 'Ar. Nikhil Bose' } })
  })

  it('closes the deal, then records the payment, from calls', async () => {
    // Ritu Bansal: under negotiation with a shared quotation.
    await service.logCall('KX-2026-000205', { outcome: 'Closed', notes: 'Accepted the quotation' }, ishaan)
    expect(await lead('KX-2026-000205')).toMatchObject({ stage: 'Closed', dealClosed: { by: 'Ishaan Bhatia' } })
    await expect(service.logCall('KX-2026-000205', { outcome: 'Payment Done', notes: 'Token paid', tokenAmount: 2_00_000, paymentReference: '' , handoverCallAt: inFuture(5) }, ishaan)).rejects.toThrow('payment reference')
    await service.logCall('KX-2026-000205', { outcome: 'Payment Done', notes: 'Token paid by NEFT', tokenAmount: 2_00_000, paymentReference: 'UTR777', handoverCallAt: inFuture(5) }, ishaan)
    const current = await lead('KX-2026-000205')
    expect(current).toMatchObject({ stage: 'Payment Received', closing: { tokenAmount: 2_00_000, paymentReference: 'UTR777' } })
    await expect(service.logCall('KX-2026-000205', { outcome: 'Spoke to Customer', notes: 'Checking in' }, ishaan)).rejects.toThrow('read-only')
  })
})

describe('project price and discounts (CRM corrections 2, item 16)', () => {
  const lead = async (id: string) => (await service.getState()).leads.find(item => item.journeyId === id)!

  it('adds the 9.2% KENNIX commission to package rate × built-up sq ft', async () => {
    // Ritu Bansal (205): Standard (₹2,000/sq ft), "2,000–2,500 sq ft".
    expect(priceOf(await lead('KX-2026-000205'))).toEqual({
      package: 'Standard', rate: 2000, area: 2000, base: 4_000_000, packageDiscount: 0, packageCost: 4_000_000,
      commission: 368_000, commissionDiscount: 0, commissionNet: 368_000, total: 4_368_000,
    })
    expect(priceOf(await lead('KX-2026-000257'))).toBeNull()
  })

  it('applies a discount only once the requester’s Team Lead or Manager approves it', async () => {
    await expect(service.requestDiscount('KX-2026-000205', { kind: 'commission', type: 'amount', value: 100, reason: 'Repeat customer' }, ishaan)).rejects.toThrow('The commission discount is a percentage')
    await service.requestDiscount('KX-2026-000205', { kind: 'package', type: 'percent', value: 5, reason: 'Two villas together' }, ishaan)
    let ritu = await lead('KX-2026-000205')
    const [discount] = ritu.pricing!.discounts
    expect(priceOf(ritu)!.total).toBe(4_368_000)
    await expect(service.requestDiscount('KX-2026-000205', { kind: 'package', type: 'percent', value: 3, reason: 'Two villas together' }, ishaan)).rejects.toThrow('already waiting')
    expect(canDecideDiscount(ishaan, discount, previewUsers)).toBe(false)
    expect(canDecideDiscount(manish, discount, previewUsers)).toBe(true)
    expect(canDecideDiscount(rakesh, discount, previewUsers)).toBe(true)
    await expect(service.decideDiscount('KX-2026-000205', discount.id, true, '', ishaan)).rejects.toThrow('your own discount')
    await expect(service.decideDiscount('KX-2026-000205', discount.id, false, '', manish)).rejects.toThrow('Say why')
    await service.decideDiscount('KX-2026-000205', discount.id, true, 'OK', manish)
    await service.requestDiscount('KX-2026-000205', { kind: 'commission', type: 'percent', value: 10, reason: 'Referral from Gurleen' }, ishaan)
    ritu = await lead('KX-2026-000205')
    await service.decideDiscount('KX-2026-000205', ritu.pricing!.discounts[1].id, true, '', rakesh)
    expect(priceOf(await lead('KX-2026-000205'))).toMatchObject({ packageDiscount: 200_000, packageCost: 3_800_000, commission: 349_600, commissionDiscount: 34_960, total: 4_114_640 })
  })

  it('sends a Manager’s own discount to the Super Admin', async () => {
    await service.requestDiscount('KX-2026-000209', { kind: 'package', type: 'amount', value: 150000, reason: 'Festive offer' }, rakesh)
    const [discount] = (await lead('KX-2026-000209')).pricing!.discounts
    expect(previewUsers.some(user => canDecideDiscount(user, discount, previewUsers))).toBe(false)
  })
})
