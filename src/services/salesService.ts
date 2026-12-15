/**
 * LocalSalesService keeps the Sales preview's data in localStorage and enforces the Sales rules.
 * Screens only talk to this class, so an API-backed version can replace it later (as
 * ApiCrmService did for Telesales).
 */
import { createInitialState, PASSWORD, previewUsers } from '../data/fixtures'
import { captureStamp } from '../lib/geo'
import { lookupPincodeDirect, searchPlacesDirect, type Place } from '../lib/pincodes'
import {
  ALERT_STAGES, allowanceFor, flowStage, hasReached, isAhead, isInProcessOutcome, isReadOnly, isStageOutcome, meetingFormMissing, recentInProcessAttempts, RETURN_RULE,
  siteVisitMissing, visibleOwnerIds, visitHappened,
} from '../lib/rules'
import { canDecideDiscount, describeDiscount, discountError } from '../lib/pricing'
import { makeId, now } from '../lib/utils'
import { ApiSalesService } from './apiSalesService'
import { SalesError } from './errors'
import type {
  CallOutcome, CustomerDetails, Discount, MeetingProfile, PackageType, SalesLead, SalesStage, SalesState, SiteVisitReport, StageOutcome, Task,
  TaskType, User, Visit, VisitKind,
} from '../types'

/** v3: Sales CRM feedback (call-log stages, Payment Received, plot size unit, package at the site visit). */
export const STORAGE_KEY = 'kennix.sales.state.v3'

export { SalesError }

const MEETINGS: VisitKind[] = ['Sales Meeting', 'Follow-up Meeting']

export interface CallInput {
  outcome: CallOutcome
  notes: string
  /** Required for the In Process outcomes: RNR, Plan Postponed, Call Back Later and Switch Off. */
  nextCallAt?: string
  /** Meeting Scheduled and SV Scheduled: when and where. */
  visitAt?: string
  place?: string
  /** Interested: the architect and the requirement call with the customer. */
  architect?: string
  architectCallAt?: string
  /** Payment Done: the token payment and the handover call. */
  tokenAmount?: number
  paymentReference?: string
  handoverCallAt?: string
}

export interface ClosingInput {
  tokenAmount: number
  paymentReference: string
  handoverCallAt: string
}

export class LocalSalesService {
  private read(): SalesState {
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (saved) return JSON.parse(saved) as SalesState
    } catch {
      // Unreadable saved data: start again from the demo data.
    }
    const state = createInitialState()
    this.write(state)
    return state
  }

  private write(state: SalesState) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  }

  /** Loads, applies one change and saves, so every action is all-or-nothing. */
  private change<T>(work: (state: SalesState) => T): T {
    const state = this.read()
    const result = work(state)
    this.write(state)
    return result
  }

  private lead(state: SalesState, journeyId: string, actor: User, { editable = true } = {}) {
    const lead = state.leads.find(item => item.journeyId === journeyId)
    if (!lead || !visibleOwnerIds(actor, previewUsers).has(lead.ownerId)) throw new SalesError('Journey not found')
    if (editable && lead.stage === 'Payment Received') throw new SalesError('The payment is received and the journey handed over; it is read-only in Sales')
    if (editable && lead.stage === 'Dead') throw new SalesError('This journey is marked dead and is read-only')
    if (editable && lead.stage === 'Sales Rejected') throw new SalesError('This journey was sent back to Telesales and is read-only in Sales')
    return lead
  }

  private log(lead: SalesLead, actor: User, type: string, description: string) {
    lead.activities.unshift({ id: makeId('ACT'), type, description, actor: actor.name, createdAt: now().toISOString() })
  }

  private addTask(state: SalesState, lead: SalesLead, type: TaskType, title: string, dueAt: string) {
    const task: Task = { id: makeId('TSK'), journeyId: lead.journeyId, type, title, dueAt, status: 'Open', ownerId: lead.ownerId }
    state.tasks.push(task)
    return task
  }

  private closeTasks(state: SalesState, journeyId: string, types?: TaskType[]) {
    state.tasks.forEach(task => {
      if (task.journeyId === journeyId && task.status === 'Open' && (!types || types.includes(task.type))) task.status = 'Done'
    })
  }

  private setStage(lead: SalesLead, stage: SalesStage) {
    lead.stage = stage
    if (stage !== 'In Process') {
      delete lead.inProcessReason
      delete lead.resumeStage
    }
  }

  /** Moves the journey on and, for the key stages, alerts the owner's Team Lead and Manager. */
  private advanceTo(state: SalesState, lead: SalesLead, stage: SalesStage, actor: User) {
    this.setStage(lead, stage)
    if (ALERT_STAGES.includes(stage)) {
      state.alerts.push({ id: makeId('ALR'), journeyId: lead.journeyId, customer: lead.customer.name, stage, actor: actor.name, ownerId: lead.ownerId, at: now().toISOString(), readBy: [] })
    }
  }

  /** "Sales rejected": the journey goes back to Telesales with Sales' comment and is read-only here. */
  private returnToTelesalesIn(state: SalesState, lead: SalesLead, reason: string, attempts: number, actor: User) {
    lead.returnedToTelesales = { at: now().toISOString(), reason, attempts, by: actor.name }
    this.setStage(lead, 'Sales Rejected')
    lead.visits.forEach(visit => { if (visit.status === 'Scheduled') visit.status = 'Cancelled' })
    this.closeTasks(state, lead.journeyId)
    this.log(lead, actor, 'Sent back to Telesales', attempts ? `${attempts} attempts without reaching the customer: ${reason}` : reason)
  }

  private future(value: string | undefined, what: string) {
    if (!value || Number.isNaN(new Date(value).getTime())) throw new SalesError(`Choose the ${what}`)
    if (new Date(value) <= now()) throw new SalesError(`The ${what} must be in the future`)
  }

  // --- Session ------------------------------------------------------------------------------

  async getState(): Promise<SalesState> { return structuredClone(this.read()) }
  async listUsers(): Promise<User[]> { return structuredClone(previewUsers) }

  async login(email: string, password: string): Promise<User | null> {
    const user = previewUsers.find(item => item.email === email.trim().toLowerCase())
    return user && password === PASSWORD ? structuredClone(user) : null
  }

  async logout() {}

  reset() { localStorage.removeItem(STORAGE_KEY) }

  /** The localities, district and state of a pincode (India Post). */
  lookupPincode(pincode: string): Promise<Place[]> { return lookupPincodeDirect(pincode) }
  /** Places matching a location name, with their pincodes. */
  searchPlaces(query: string): Promise<Place[]> { return searchPlacesDirect(query) }

  // --- Calls and the feedback thread --------------------------------------------------------

  /**
   * Every Sales call needs a comment; it's added to the journey's feedback thread. The outcome is
   * picked from the call-log dropdown (Sales CRM feedback, 2026-11-28): In Process reasons, a stage
   * to move to, Spoke to Customer or Not Interested. A stage outcome runs the same gate as the tab
   * that does the same thing, and only ever moves the journey forward.
   */
  async logCall(journeyId: string, input: CallInput, actor: User) {
    this.change(state => {
      const lead = this.lead(state, journeyId, actor)
      const notes = input.notes.trim()
      if (notes.length < 5) throw new SalesError('Add a short comment about the call')
      const at = now().toISOString()

      if (isInProcessOutcome(input.outcome) && recentInProcessAttempts(lead) + 1 < RETURN_RULE.attempts) {
        this.future(input.nextCallAt, 'next call date and time')
      }
      // Stage outcomes first: if a gate refuses, nothing is saved.
      if (isStageOutcome(input.outcome)) this.applyStageOutcome(state, lead, input.outcome, input, actor)

      lead.calls.unshift({ id: makeId('CALL'), at, outcome: input.outcome, notes, employee: actor.name })
      lead.feedback.push({ id: makeId('FB'), text: notes, author: actor.name, team: 'Sales', createdAt: at, outcome: input.outcome })
      this.closeTasks(state, lead.journeyId, ['Reconfirm Meeting', 'Follow-up Call', 'Call'])

      if (isInProcessOutcome(input.outcome)) {
        const attempts = recentInProcessAttempts(lead)
        if (attempts >= RETURN_RULE.attempts) {
          this.returnToTelesalesIn(state, lead, notes, attempts, actor)
          return
        }
        if (lead.stage !== 'In Process') lead.resumeStage = lead.stage
        lead.stage = 'In Process'
        lead.inProcessReason = input.outcome
        this.addTask(state, lead, 'Follow-up Call', `Call back (${input.outcome})`, input.nextCallAt!)
        this.log(lead, actor, 'Call', `${input.outcome} (attempt ${attempts} of ${RETURN_RULE.attempts} in ${RETURN_RULE.withinHours / 24} days): next call ${new Date(input.nextCallAt!).toLocaleString('en-IN')}.`)
        return
      }
      if (input.outcome === 'Not Interested') {
        if (visitHappened(lead)) this.markDeadIn(state, lead, notes, actor)
        else this.returnToTelesalesIn(state, lead, notes, 0, actor)
        return
      }
      if (input.outcome === 'Spoke to Customer') {
        if (lead.stage === 'In Process') this.setStage(lead, lead.resumeStage ?? 'Meeting Scheduled')
        this.log(lead, actor, 'Call', 'Spoke to the customer.')
      }
    })
  }

  private applyStageOutcome(state: SalesState, lead: SalesLead, outcome: StageOutcome, input: CallInput, actor: User) {
    switch (outcome) {
      case 'Meeting Scheduled': return this.scheduleMeetingIn(state, lead, input.visitAt, input.place ?? '', actor)
      case 'Meeting Done': return this.meetingDoneIn(state, lead, actor, { requireCheckIn: false })
      case 'SV Scheduled': return this.scheduleSiteVisitIn(state, lead, input.visitAt, input.place ?? '', actor)
      case 'SV Done': return this.siteVisitDoneIn(state, lead, actor, { requireCheckIn: false })
      case 'Interested': return this.interestedIn(state, lead, input.architect ?? '', input.architectCallAt, actor)
      case 'Closed': return this.dealClosedIn(state, lead, actor)
      case 'Payment Done': return this.paymentIn(state, lead, { tokenAmount: input.tokenAmount ?? 0, paymentReference: input.paymentReference ?? '', handoverCallAt: input.handoverCallAt ?? '' }, actor)
    }
  }

  /** Moves the journey forward to `stage` (never back), alerting for the key stages. */
  private forwardTo(state: SalesState, lead: SalesLead, stage: SalesStage, actor: User) {
    if (isAhead(lead, stage)) this.advanceTo(state, lead, stage, actor)
    else if (lead.stage === 'In Process') this.setStage(lead, flowStage(lead))
  }

  private scheduled(lead: SalesLead, kinds: VisitKind[]) {
    return lead.visits.filter(visit => visit.status === 'Scheduled' && kinds.includes(visit.kind)).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))[0]
  }

  /** Cancels any other scheduled visit, e.g. the meeting when the customer asks for the site visit straight away. */
  private cancelOthers(lead: SalesLead, keep: Visit | undefined, why: string, actor: User) {
    lead.visits.forEach(visit => {
      if (visit.status === 'Scheduled' && visit !== keep) {
        visit.status = 'Cancelled'
        this.log(lead, actor, `${visit.kind} cancelled`, why)
      }
    })
  }

  /**
   * Fixes or reconfirms a meeting. Before any meeting has happened the journey moves to Meeting
   * Scheduled; once one has, a further meeting is a re-scheduled meeting and the stage stays
   * (Sales CRM feedback: "Meeting Re-schedule … should be under Meeting Done stage only").
   */
  private scheduleMeetingIn(state: SalesState, lead: SalesLead, at: string | undefined, place: string, actor: User) {
    this.future(at, 'meeting date and time')
    if (!place.trim()) throw new SalesError('Add where the meeting will happen')
    const meetingHappened = lead.visits.some(visit => MEETINGS.includes(visit.kind) && visit.status === 'Completed')
    let meeting = this.scheduled(lead, MEETINGS)
    if (meeting) {
      const previous = meeting.scheduledAt
      Object.assign(meeting, { scheduledAt: at!, place: place.trim(), confirmedAt: now().toISOString() })
      this.log(lead, actor, previous === at ? 'Meeting confirmed' : 'Meeting rescheduled', `${meeting.kind} on ${new Date(at!).toLocaleString('en-IN')} at ${place.trim()}${previous === at ? ' reconfirmed with the customer' : ''}.`)
    } else {
      const kind: VisitKind = lead.visits.some(visit => visit.kind === 'Sales Meeting' && visit.status !== 'Cancelled') ? 'Follow-up Meeting' : 'Sales Meeting'
      meeting = { id: makeId('VIS'), kind, fixedBy: 'Sales', scheduledAt: at!, place: place.trim(), status: 'Scheduled', ownerId: lead.ownerId, confirmedAt: now().toISOString() }
      lead.visits.push(meeting)
      this.log(lead, actor, `${kind} scheduled`, `${kind} on ${new Date(at!).toLocaleString('en-IN')} at ${place.trim()}.`)
    }
    this.cancelOthers(lead, meeting, 'Replaced by a meeting the customer asked for.', actor)
    if (meetingHappened) this.forwardTo(state, lead, 'Meeting Done', actor)
    else this.setStage(lead, 'Meeting Scheduled')
  }

  /** The site visit can be fixed from any open stage, so a customer can ask for it before a meeting. */
  private scheduleSiteVisitIn(state: SalesState, lead: SalesLead, at: string | undefined, place: string, actor: User) {
    if (lead.queue === 'New Lead for Land Sourcing' && lead.landSourcing?.status !== 'Land Identified') {
      throw new SalesError('Land Sourcing has not identified land yet, so there is no site to visit')
    }
    this.future(at, 'site visit date and time')
    if (!place.trim()) throw new SalesError('Add the site to visit')
    let visit = this.scheduled(lead, ['Site Visit'])
    if (visit) {
      Object.assign(visit, { scheduledAt: at!, place: place.trim(), confirmedAt: now().toISOString() })
      this.log(lead, actor, 'Site visit rescheduled', `Site visit on ${new Date(at!).toLocaleString('en-IN')} at ${place.trim()}.`)
    } else {
      visit = { id: makeId('VIS'), kind: 'Site Visit', fixedBy: 'Sales', scheduledAt: at!, place: place.trim(), status: 'Scheduled', ownerId: lead.ownerId, confirmedAt: now().toISOString() }
      lead.visits.push(visit)
      this.log(lead, actor, 'Site Visit scheduled', `Site visit on ${new Date(at!).toLocaleString('en-IN')} at ${place.trim()}.`)
    }
    this.cancelOthers(lead, visit, 'The customer asked for the site visit instead.', actor)
    if (hasReached(lead, 'SV Scheduled')) this.forwardTo(state, lead, 'SV Scheduled', actor)
    else this.setStage(lead, 'SV Scheduled')
  }

  /** Completes the scheduled visit, or records one that happened without the app (no location, no travel claim). */
  private completeVisitWithoutCheckIn(lead: SalesLead, kinds: VisitKind[], place: string) {
    const open = this.scheduled(lead, kinds)
    if (open) { open.status = 'Completed'; return open }
    const visit: Visit = { id: makeId('VIS'), kind: kinds[0], fixedBy: 'Sales', scheduledAt: now().toISOString(), place, status: 'Completed', ownerId: lead.ownerId }
    lead.visits.push(visit)
    return visit
  }

  private meetingDoneIn(state: SalesState, lead: SalesLead, actor: User, { requireCheckIn }: { requireCheckIn: boolean }) {
    const missing = meetingFormMissing(lead)
    if (requireCheckIn) {
      if (lead.stage !== 'Meeting Scheduled') throw new SalesError('Only a scheduled meeting can be marked done')
      const meeting = [...lead.visits].filter(visit => MEETINGS.includes(visit.kind)).sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt))[0]
      if (meeting?.status !== 'Completed') missing.unshift('Meeting check-in: Start meeting, Arrived at client location, Meeting completed')
    }
    if (missing.length) throw new SalesError(requireCheckIn ? 'Complete these before marking the meeting done' : 'Fill the meeting details in the Meeting tab first', missing)
    if (!requireCheckIn) this.completeVisitWithoutCheckIn(lead, ['Sales Meeting', 'Follow-up Meeting'], `${lead.customer.location}, ${lead.customer.city}`)
    this.forwardTo(state, lead, 'Meeting Done', actor)
    const action = lead.profile.nextAction
    if (action === 'Follow-up Call') this.addTask(state, lead, 'Follow-up Call', 'Follow-up call after the meeting', new Date(now().getTime() + 2 * 86_400_000).toISOString())
    if (action === 'Quotation') this.addTask(state, lead, 'Quotation', 'Prepare the quotation with the architect', new Date(now().getTime() + 3 * 86_400_000).toISOString())
    this.log(lead, actor, 'Meeting done', `Meeting completed${requireCheckIn ? '' : ' (recorded from a call, no location check-in)'}. Next action: ${action}.`)
  }

  private siteVisitDoneIn(state: SalesState, lead: SalesLead, actor: User, { requireCheckIn }: { requireCheckIn: boolean }) {
    const missing = siteVisitMissing(lead.siteVisit, lead.profile.packageType)
    if (requireCheckIn) {
      if (lead.stage !== 'SV Scheduled') throw new SalesError('Only a scheduled site visit can be marked done')
      const visit = [...lead.visits].filter(item => item.kind === 'Site Visit').sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt))[0]
      if (visit?.status !== 'Completed') missing.unshift('Site visit check-in: Start site visit, Arrived at site, Site visit completed')
    }
    if (missing.length) throw new SalesError(requireCheckIn ? 'Complete these before marking the site visit done' : 'Fill the property details and package in the Site visit tab first', missing)
    if (!requireCheckIn) this.completeVisitWithoutCheckIn(lead, ['Site Visit'], lead.landSourcing?.selectedOption?.location ?? `${lead.customer.location}, ${lead.customer.city}`)
    this.forwardTo(state, lead, 'SV Done', actor)
    this.log(lead, actor, 'Site visit done', `Package: ${lead.profile.packageType}. Soil test (verbal): ${lead.siteVisit.soilTest}; borewell: ${lead.siteVisit.borewell}${requireCheckIn ? '' : ' (recorded from a call, no location check-in)'}.`)
  }

  private interestedIn(state: SalesState, lead: SalesLead, architect: string, callAt: string | undefined, actor: User) {
    if (!visitHappened(lead)) throw new SalesError('Mark interested after the meeting or site visit has happened')
    if (!lead.profile.packageType) throw new SalesError('Choose the package first (Site visit tab), so the architect knows it')
    if (!architect.trim()) throw new SalesError('Choose the architect')
    this.future(callAt, 'architect call date and time')
    lead.architecture = { ...lead.architecture, architect: architect.trim(), callAt: callAt! }
    this.forwardTo(state, lead, 'Interested', actor)
    this.addTask(state, lead, 'Architect Call', `Call with ${architect.trim()} and the customer to take requirements`, callAt!)
    this.log(lead, actor, 'Interested', `Customer interested; architect call with ${architect.trim()} fixed. Package: ${lead.profile.packageType}.`)
  }

  private dealClosedIn(state: SalesState, lead: SalesLead, actor: User) {
    if (!lead.architecture?.quotation) throw new SalesError('The deal closes on the architect’s quotation; it hasn’t been uploaded yet')
    if (!hasReached(lead, 'Interested')) throw new SalesError('Close the deal after the customer is interested and has the quotation')
    if (!lead.dealClosed) lead.dealClosed = { at: now().toISOString(), by: actor.name }
    this.forwardTo(state, lead, 'Closed', actor)
    if (!state.tasks.some(task => task.journeyId === lead.journeyId && task.type === 'Collect Payment' && task.status === 'Open')) {
      this.addTask(state, lead, 'Collect Payment', 'Collect the token payment', new Date(now().getTime() + 2 * 86_400_000).toISOString())
    }
    this.log(lead, actor, 'Deal closed', `Customer accepted quotation ${lead.architecture.quotation.number}; token payment to collect.`)
  }

  private paymentIn(state: SalesState, lead: SalesLead, input: ClosingInput, actor: User) {
    if (!lead.architecture?.quotation) throw new SalesError('The payment follows the architect’s quotation; it hasn’t been uploaded yet')
    if (!(input.tokenAmount > 0)) throw new SalesError('Enter the token amount received')
    if (!input.paymentReference.trim()) throw new SalesError('Add the payment reference (UTR or receipt number)')
    this.future(input.handoverCallAt, 'handover call date and time')
    if (!lead.dealClosed) lead.dealClosed = { at: now().toISOString(), by: actor.name }
    lead.closing = { tokenAmount: input.tokenAmount, paymentReference: input.paymentReference.trim(), paidAt: now().toISOString(), handoverCallAt: input.handoverCallAt }
    this.closeTasks(state, lead.journeyId)
    lead.visits.forEach(visit => { if (visit.status === 'Scheduled') visit.status = 'Cancelled' })
    this.advanceTo(state, lead, 'Payment Received', actor)
    this.addTask(state, lead, 'Handover Call', `Handover call: customer, ${lead.architecture.architect} and Sales`, input.handoverCallAt)
    this.log(lead, actor, 'Payment received', `Token ₹${input.tokenAmount.toLocaleString('en-IN')} received (${input.paymentReference.trim()}); handover call fixed.`)
  }

  async addFeedback(journeyId: string, text: string, actor: User) {
    this.change(state => {
      const lead = this.lead(state, journeyId, actor)
      if (text.trim().length < 3) throw new SalesError('Write a comment first')
      lead.feedback.push({ id: makeId('FB'), text: text.trim(), author: actor.name, team: 'Sales', createdAt: now().toISOString() })
    })
  }

  // --- Visits and location tracking ---------------------------------------------------------

  /**
   * From the Meeting and Site visit tabs, after the meeting: the next step is a site visit
   * (moves to SV Scheduled) or a re-scheduled meeting (stays at Meeting Done).
   */
  async scheduleVisit(journeyId: string, kind: Exclude<VisitKind, 'Sales Meeting'>, at: string, place: string, actor: User) {
    this.change(state => {
      const lead = this.lead(state, journeyId, actor)
      if (lead.visits.some(visit => visit.status === 'Scheduled')) throw new SalesError('Finish or cancel the visit already scheduled first')
      if (kind === 'Site Visit') this.scheduleSiteVisitIn(state, lead, at, place, actor)
      else {
        if (!hasReached(lead, 'Meeting Done')) throw new SalesError('A meeting can be re-scheduled after the first meeting')
        this.scheduleMeetingIn(state, lead, at, place, actor)
      }
    })
  }

  /**
   * Stamps the location when the executive starts the trip, arrives and completes the visit
   * (whiteboard: used for travel allowances and for tracking the team). Completing a visit
   * raises the travel claim.
   */
  async checkIn(journeyId: string, visitId: string, point: 'start' | 'arrive' | 'complete', actor: User) {
    const state = this.read()
    const lead = this.lead(state, journeyId, actor)
    const visit = lead.visits.find(item => item.id === visitId)
    if (!visit || visit.status !== 'Scheduled') throw new SalesError('This visit is not open')
    if (visit.ownerId !== actor.id) throw new SalesError('Only the executive going to the visit can check in')
    if (point === 'start' && visit.started) throw new SalesError('The trip has already started')
    if (point === 'arrive' && (!visit.started || visit.arrived)) throw new SalesError(visit.arrived ? 'Arrival is already recorded' : 'Start the trip first')
    if (point === 'complete' && !visit.arrived) throw new SalesError('Record your arrival first')
    const at = now().toISOString()
    const stamp = await captureStamp(point === 'start' ? 'start' : 'destination', lead.customer.city, `${visit.id}-${point}`, at)
    this.change(fresh => {
      const target = this.lead(fresh, journeyId, actor).visits.find(item => item.id === visitId)!
      const freshLead = this.lead(fresh, journeyId, actor)
      if (point === 'start') target.started = stamp
      if (point === 'arrive') target.arrived = stamp
      if (point === 'complete') {
        target.completed = stamp
        target.status = 'Completed'
        const allowance = allowanceFor(target)
        if (allowance) {
          fresh.claims.push({ id: makeId('CLM'), visitId: target.id, journeyId, ownerId: target.ownerId, date: at, ...allowance, status: 'Pending Approval' })
        }
      }
      this.log(freshLead, actor, `${target.kind}: ${point === 'start' ? 'trip started' : point === 'arrive' ? 'arrived' : 'completed'}`,
        `Location recorded (${stamp.lat}, ${stamp.lng})${stamp.simulated ? ' — simulated in preview' : ''}.`)
    })
  }

  async cancelVisit(journeyId: string, visitId: string, reason: string, actor: User) {
    this.change(state => {
      const lead = this.lead(state, journeyId, actor)
      const visit = lead.visits.find(item => item.id === visitId)
      if (!visit || visit.status !== 'Scheduled') throw new SalesError('This visit is not open')
      if (reason.trim().length < 5) throw new SalesError('Say why the visit is cancelled')
      visit.status = 'Cancelled'
      if (lead.stage === 'SV Scheduled') this.setStage(lead, visitHappened(lead) ? 'Meeting Done' : 'Meeting Scheduled')
      this.log(lead, actor, `${visit.kind} cancelled`, reason.trim())
    })
  }

  // --- Meeting ------------------------------------------------------------------------------

  async saveMeetingForm(journeyId: string, customer: CustomerDetails, profile: MeetingProfile, actor: User) {
    this.change(state => {
      const lead = this.lead(state, journeyId, actor)
      lead.customer = { ...customer, pincode: customer.pincode.trim() }
      lead.profile = {
        ...profile,
        // The package is chosen at the site visit stage; the meeting form doesn't change it.
        packageType: lead.profile.packageType,
        plotSize: profile.plotSize.replace(/\D/g, ''),
        groupKind: profile.customerType === 'Group of People' ? profile.groupKind : '',
        registrationStatus: profile.plotRegistered === 'No' ? profile.registrationStatus : '',
      }
      this.log(lead, actor, 'Meeting details saved', 'Customer and requirement details updated.')
    })
  }

  async completeMeeting(journeyId: string, actor: User) {
    this.change(state => this.meetingDoneIn(state, this.lead(state, journeyId, actor), actor, { requireCheckIn: true }))
  }

  // --- Site visit ---------------------------------------------------------------------------

  /** Saves the property details and the package (chosen at the site visit stage). */
  async saveSiteVisitReport(journeyId: string, report: SiteVisitReport, actor: User, packageType?: PackageType | '') {
    this.change(state => {
      const lead = this.lead(state, journeyId, actor)
      lead.siteVisit = {
        ...report,
        roadFacingWidth: report.roadAccess === 'Yes' ? report.roadFacingWidth : '',
        roadWidth: report.roadAccess === 'Yes' ? report.roadWidth : '',
      }
      if (packageType !== undefined) lead.profile = { ...lead.profile, packageType }
      this.log(lead, actor, 'Site visit details saved', `Property details updated${packageType ? `; package ${packageType}` : ''}.`)
    })
  }

  async completeSiteVisit(journeyId: string, actor: User) {
    this.change(state => this.siteVisitDoneIn(state, this.lead(state, journeyId, actor), actor, { requireCheckIn: true }))
  }

  // --- Architecture, quotation and closing --------------------------------------------------

  /** Interested: the client's details go to the architect, who takes the requirements on a call with the customer and Sales. */
  async markInterested(journeyId: string, architect: string, callAt: string, actor: User) {
    this.change(state => {
      const lead = this.lead(state, journeyId, actor)
      if (!['Meeting Done', 'SV Done'].includes(flowStage(lead))) throw new SalesError('Mark interested after the meeting or site visit')
      this.interestedIn(state, lead, architect, callAt, actor)
    })
  }

  /** The package, if it wasn't chosen at a site visit (e.g. straight from the meeting to Interested). */
  async setPackage(journeyId: string, packageType: PackageType, actor: User) {
    this.change(state => {
      const lead = this.lead(state, journeyId, actor)
      lead.profile = { ...lead.profile, packageType }
      this.log(lead, actor, 'Package chosen', `${packageType} package.`)
    })
  }

  /** Ask for a package or commission discount (CRM corrections 2, item 16). */
  async requestDiscount(journeyId: string, input: { kind: Discount['kind']; type: Discount['type']; value: number; reason: string }, actor: User) {
    this.change(state => {
      const lead = this.lead(state, journeyId, actor)
      const error = discountError(lead, input)
      if (error) throw new SalesError(error)
      const discount: Discount = {
        id: makeId('DSC'), kind: input.kind, type: input.type, value: input.value, reason: input.reason.trim(), team: 'Sales',
        requestedById: actor.id, requestedBy: actor.name, requestedAt: now().toISOString(), status: 'Pending',
      }
      lead.pricing = { discounts: [...(lead.pricing?.discounts ?? []), discount] }
      this.log(lead, actor, 'Discount requested', `${discount.kind === 'package' ? 'Package' : 'Commission'} discount: ${describeDiscount(discount)}. ${discount.reason}`)
    })
  }

  /** The requester's Team Lead or Manager approves or rejects it. */
  async decideDiscount(journeyId: string, discountId: string, approve: boolean, note: string, actor: User) {
    this.change(state => {
      const lead = this.lead(state, journeyId, actor, { editable: false })
      const discount = lead.pricing?.discounts.find(item => item.id === discountId)
      if (!discount) throw new SalesError('Discount request not found')
      if (discount.status !== 'Pending') throw new SalesError('This discount has already been decided')
      if (discount.requestedById === actor.id) throw new SalesError('You can’t approve your own discount')
      if (!canDecideDiscount(actor, discount, previewUsers)) throw new SalesError('Only the requester’s Team Lead or Manager, or the Super Admin, can decide')
      if (!approve && note.trim().length < 5) throw new SalesError('Say why the discount is rejected')
      Object.assign(discount, { status: approve ? 'Approved' : 'Rejected', decidedBy: actor.name, decidedAt: now().toISOString(), note: note.trim() })
      this.log(lead, actor, approve ? 'Discount approved' : 'Discount rejected', `${discount.kind === 'package' ? 'Package' : 'Commission'} discount: ${describeDiscount(discount)}${note.trim() ? `. ${note.trim()}` : ''}`)
    })
  }

  /**
   * The architect uploads the detailed quotation in the Architecture portal; Sales can upload it on
   * their behalf (on the backend, only after the client requirement is submitted). The actual
   * price may vary ±20% from it. Once shared, the
   * customer sees it in the KENNIX Client Portal.
   */
  async uploadQuotation(journeyId: string, input: { number: string; amount: number; fileName: string }, actor: User) {
    this.change(state => {
      const lead = this.lead(state, journeyId, actor)
      if (lead.stage !== 'Interested' || !lead.architecture) throw new SalesError('The quotation comes after the customer is interested and the architect is involved')
      if (!input.number.trim()) throw new SalesError('Add the quotation number')
      if (!(input.amount > 0)) throw new SalesError('Add the quotation amount')
      if (!input.fileName.trim()) throw new SalesError('Attach the quotation file')
      lead.architecture = {
        ...lead.architecture,
        quotation: { number: input.number.trim(), amount: input.amount, fileName: input.fileName.trim(), uploadedBy: lead.architecture.architect, uploadedAt: now().toISOString() },
      }
      this.closeTasks(state, lead.journeyId, ['Architect Call', 'Quotation'])
      this.log(lead, actor, 'Quotation uploaded', `${lead.architecture.architect} uploaded quotation ${input.number.trim()} for ₹${input.amount.toLocaleString('en-IN')}.`)
    })
  }

  /** Sales shares the architect's quotation with the client on WhatsApp; the journey moves to Under Negotiation. */
  async shareQuotation(journeyId: string, actor: User) {
    this.change(state => {
      const lead = this.lead(state, journeyId, actor)
      const quotation = lead.architecture?.quotation
      if (lead.stage !== 'Interested' || !quotation) throw new SalesError('The architect has not uploaded a quotation yet')
      lead.architecture = { ...lead.architecture!, shared: { at: now().toISOString(), via: 'WhatsApp', by: actor.name } }
      this.advanceTo(state, lead, 'Under Negotiation', actor)
      this.addTask(state, lead, 'Follow-up Call', 'Follow up on the quotation', new Date(now().getTime() + 2 * 86_400_000).toISOString())
      this.log(lead, actor, 'Quotation shared', `Quotation ${quotation.number} for ₹${quotation.amount.toLocaleString('en-IN')} shared on WhatsApp; now under negotiation.`)
    })
  }

  /** Closed: the customer accepted the quotation. The token payment comes next. */
  async closeDeal(journeyId: string, actor: User) {
    this.change(state => this.dealClosedIn(state, this.lead(state, journeyId, actor), actor))
  }

  /** Payment Received: the customer pays the token amount; Sales fixes a handover call with the architect. */
  async recordPayment(journeyId: string, input: ClosingInput, actor: User) {
    this.change(state => {
      const lead = this.lead(state, journeyId, actor)
      if (!hasReached(lead, 'Under Negotiation')) throw new SalesError('Record the payment once the quotation has been shared')
      this.paymentIn(state, lead, input, actor)
    })
  }

  private markDeadIn(state: SalesState, lead: SalesLead, reason: string, actor: User) {
    lead.deadReason = reason
    this.setStage(lead, 'Dead')
    lead.visits.forEach(visit => { if (visit.status === 'Scheduled') visit.status = 'Cancelled' })
    this.closeTasks(state, lead.journeyId)
    this.log(lead, actor, 'Marked dead', reason)
  }

  /** Only after a meeting or site visit has happened; before that, use returnToTelesales. */
  async markDead(journeyId: string, reason: string, actor: User) {
    this.change(state => {
      const lead = this.lead(state, journeyId, actor)
      if (!visitHappened(lead)) throw new SalesError('No meeting or site visit has happened yet, so the journey goes back to Telesales instead of Dead')
      if (reason.trim().length < 5) throw new SalesError('Say why the journey is dead')
      lead.feedback.push({ id: makeId('FB'), text: reason.trim(), author: actor.name, team: 'Sales', createdAt: now().toISOString() })
      this.markDeadIn(state, lead, reason.trim(), actor)
    })
  }

  /** Before any meeting or site visit: send the journey back to Telesales ("Sales rejected") with a comment. */
  async returnToTelesales(journeyId: string, reason: string, actor: User) {
    this.change(state => {
      const lead = this.lead(state, journeyId, actor)
      if (visitHappened(lead)) throw new SalesError('A meeting or site visit has happened, so mark the journey dead instead')
      if (reason.trim().length < 10) throw new SalesError('Add a proper comment for Telesales (at least 10 characters)')
      lead.feedback.push({ id: makeId('FB'), text: reason.trim(), author: actor.name, team: 'Sales', createdAt: now().toISOString() })
      this.returnToTelesalesIn(state, lead, reason.trim(), 0, actor)
    })
  }

  async markAlertsRead(alertIds: string[], actor: User) {
    this.change(state => {
      state.alerts.forEach(alert => { if (alertIds.includes(alert.id) && !alert.readBy.includes(actor.id)) alert.readBy.push(actor.id) })
    })
  }

  // --- Tasks, ownership and travel claims ---------------------------------------------------

  async completeTask(taskId: string, actor: User) {
    this.change(state => {
      const task = state.tasks.find(item => item.id === taskId)
      if (!task || task.status !== 'Open') throw new SalesError('This task is not open')
      this.lead(state, task.journeyId, actor, { editable: task.type === 'Handover Call' ? false : true })
      task.status = 'Done'
    })
  }

  async reassign(journeyId: string, ownerId: string, reason: string, actor: User) {
    this.change(state => {
      if (actor.role === 'executive') throw new SalesError('Only a Team Lead or Manager can reassign journeys')
      const lead = this.lead(state, journeyId, actor)
      const owner = previewUsers.find(user => user.id === ownerId)
      if (!owner || !visibleOwnerIds(actor, previewUsers).has(owner.id)) throw new SalesError('Choose someone in your team')
      if (owner.id === lead.ownerId) throw new SalesError('The journey already belongs to this person')
      if (reason.trim().length < 5) throw new SalesError('Add a reason for the reassignment')
      const previous = previewUsers.find(user => user.id === lead.ownerId)?.name ?? lead.ownerId
      lead.ownerId = owner.id
      state.tasks.forEach(task => { if (task.journeyId === journeyId && task.status === 'Open') task.ownerId = owner.id })
      lead.visits.forEach(visit => { if (visit.status === 'Scheduled' && !visit.started) visit.ownerId = owner.id })
      this.log(lead, actor, 'Reassigned', `From ${previous} to ${owner.name}: ${reason.trim()}`)
    })
  }

  async decideClaim(claimId: string, approve: boolean, note: string, actor: User) {
    this.change(state => {
      if (actor.role === 'executive') throw new SalesError('Only a Team Lead or Manager can approve travel claims')
      const claim = state.claims.find(item => item.id === claimId)
      if (!claim || !visibleOwnerIds(actor, previewUsers).has(claim.ownerId)) throw new SalesError('Claim not found')
      if (claim.ownerId === actor.id) throw new SalesError('You cannot approve your own travel claim')
      if (claim.status !== 'Pending Approval') throw new SalesError('This claim has already been decided')
      if (!approve && note.trim().length < 5) throw new SalesError('Say why the claim is rejected')
      claim.status = approve ? 'Approved' : 'Rejected'
      claim.decidedBy = actor.name
      claim.decidedAt = now().toISOString()
      if (note.trim()) claim.note = note.trim()
    })
  }
}

/** `VITE_DATA_MODE=api` uses the KENNIX backend; anything else keeps the browser preview. */
export const DATA_MODE: 'local' | 'api' = import.meta.env.VITE_DATA_MODE === 'api' ? 'api' : 'local'

export type SalesService = Pick<LocalSalesService, Exclude<keyof LocalSalesService, never>>

export const salesService: SalesService = DATA_MODE === 'api' ? new ApiSalesService() : new LocalSalesService()

export function isMeetingVisit(visit: Visit) {
  return MEETINGS.includes(visit.kind)
}

export { isReadOnly }
