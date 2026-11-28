import { useState } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { useData } from '../../contexts/DataContext'
import {
  CALL_OUTCOME_GROUPS, isInProcessOutcome, meetingFormMissing, nextScheduledVisit, recentInProcessAttempts, RETURN_RULE, siteVisitMissing, visitHappened,
} from '../../lib/rules'
import { formatDate, fromLocalInput, toLocalInput } from '../../lib/utils'
import { isMeetingVisit, salesService } from '../../services/salesService'
import type { CallOutcome, SalesLead } from '../../types'
import { Missing } from '../sales'
import { Button, Field, Modal } from '../ui'
import { ARCHITECTS } from './DealTab'

const HELP = new Map(CALL_OUTCOME_GROUPS.flatMap(group => group.options.map(option => [option.value, option.help] as const)))

/**
 * Every Sales call ends with an outcome and a comment that joins the feedback thread (DOMAIN.md §8).
 * Sales CRM feedback (2026-11-28): the outcome is a dropdown, and picking a stage moves the journey
 * there, so a customer who asks for a site visit straight away can go to SV Scheduled.
 */
export function LogCallDialog({ lead, open, onOpenChange }: { lead: SalesLead; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { user } = useAuth()
  const { run } = useData()
  const scheduled = nextScheduledVisit(lead)
  const scheduledMeeting = scheduled && isMeetingVisit(scheduled) ? scheduled : undefined
  const scheduledSiteVisit = scheduled?.kind === 'Site Visit' ? scheduled : undefined
  const [outcome, setOutcome] = useState<CallOutcome>(scheduledMeeting && !scheduledMeeting.confirmedAt ? 'Meeting Scheduled' : 'Spoke to Customer')
  const [notes, setNotes] = useState('')
  const [nextCallAt, setNextCallAt] = useState('')
  const [meetingAt, setMeetingAt] = useState(toLocalInput(scheduledMeeting?.scheduledAt))
  const [meetingPlace, setMeetingPlace] = useState(scheduledMeeting?.place ?? `${lead.customer.location}, ${lead.customer.city}`)
  const [siteAt, setSiteAt] = useState(toLocalInput(scheduledSiteVisit?.scheduledAt))
  const [site, setSite] = useState(scheduledSiteVisit?.place ?? (lead.landSourcing?.selectedOption ? `Identified land: ${lead.landSourcing.selectedOption.location}` : `Customer plot, ${lead.customer.location}, ${lead.customer.city}`))
  const [architect, setArchitect] = useState(lead.architecture?.architect ?? ARCHITECTS[0])
  const [architectCallAt, setArchitectCallAt] = useState('')
  const [token, setToken] = useState('')
  const [paymentRef, setPaymentRef] = useState('')
  const [handoverAt, setHandoverAt] = useState('')
  if (!user) return null

  const attempts = recentInProcessAttempts(lead)
  const returnsToTelesales = isInProcessOutcome(outcome) && attempts + 1 >= RETURN_RULE.attempts
  const needsNextCall = isInProcessOutcome(outcome) && !returnsToTelesales
  const waitingForLand = lead.queue === 'New Lead for Land Sourcing' && lead.landSourcing?.status !== 'Land Identified'
  const help = outcome === 'Not Interested'
    ? (visitHappened(lead) ? 'Marks the journey dead' : 'No meeting or site visit has happened yet, so it goes back to Telesales as Sales rejected')
    : HELP.get(outcome)
  const amount = (value: string) => Number(value.replace(/[^\d.]/g, ''))

  const save = async () => {
    const ok = await run(() => salesService.logCall(lead.journeyId, {
      outcome, notes,
      nextCallAt: needsNextCall ? fromLocalInput(nextCallAt) : undefined,
      ...(outcome === 'Meeting Scheduled' ? { visitAt: fromLocalInput(meetingAt), place: meetingPlace } : {}),
      ...(outcome === 'SV Scheduled' ? { visitAt: fromLocalInput(siteAt), place: site } : {}),
      ...(outcome === 'Interested' ? { architect, architectCallAt: fromLocalInput(architectCallAt) } : {}),
      ...(outcome === 'Payment Done' ? { tokenAmount: amount(token), paymentReference: paymentRef, handoverCallAt: fromLocalInput(handoverAt) } : {}),
    }, user), outcome === 'Not Interested'
      ? (visitHappened(lead) ? 'Call logged; journey marked dead' : 'Call logged; sent back to Telesales')
      : returnsToTelesales ? 'Call logged; sent back to Telesales after 5 attempts'
        : outcome === 'Payment Done' ? 'Call logged; payment received' : `Call logged${CALL_OUTCOME_GROUPS[1].options.some(option => option.value === outcome) ? `; moved to ${outcome}` : ''}`)
    if (ok) onOpenChange(false)
  }

  return <Modal open={open} onOpenChange={onOpenChange} wide title={`Log call with ${lead.customer.name}`}
    description={scheduled ? `Next: ${scheduled.kind} on ${formatDate(scheduled.scheduledAt)}${scheduled.confirmedAt ? ' (confirmed)' : ' (not yet reconfirmed)'}` : 'No meeting or site visit is scheduled.'}
    footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button variant={outcome === 'Not Interested' || returnsToTelesales ? 'danger' : 'primary'} onClick={save}>Save call</Button></>}>
    <div className="grid gap-4">
      <Field label="Outcome" required hint={help || undefined}>
        <select value={outcome} onChange={event => setOutcome(event.target.value as CallOutcome)}>
          {CALL_OUTCOME_GROUPS.map(group => <optgroup key={group.label} label={group.label}>
            {group.options.map(option => <option key={option.value} value={option.value}>{option.value}</option>)}
          </optgroup>)}
        </select>
      </Field>

      {isInProcessOutcome(outcome) && <p className={`rounded-lg p-3 text-xs ${returnsToTelesales ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900'}`}>
        {returnsToTelesales
          ? `This is attempt ${attempts + 1} of ${RETURN_RULE.attempts} in ${RETURN_RULE.withinHours / 24} days without reaching the customer, so the journey goes back to Telesales as Sales rejected. Your comment goes with it.`
          : `Moves to In Process. Attempt ${attempts + 1} of ${RETURN_RULE.attempts} in ${RETURN_RULE.withinHours / 24} days; after ${RETURN_RULE.attempts} attempts the journey goes back to Telesales.`}
      </p>}
      {needsNextCall && <Field label="Next call date and time" required><input type="datetime-local" value={nextCallAt} onChange={event => setNextCallAt(event.target.value)}/></Field>}

      {outcome === 'Meeting Scheduled' && <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Meeting date and time" required hint={scheduledMeeting ? 'Change it if the customer asked for another time; otherwise this reconfirms it.' : undefined}><input type="datetime-local" value={meetingAt} onChange={event => setMeetingAt(event.target.value)}/></Field>
        <Field label="Place" required><input value={meetingPlace} onChange={event => setMeetingPlace(event.target.value)}/></Field>
      </div>}

      {outcome === 'SV Scheduled' && (waitingForLand
        ? <p className="rounded-lg bg-violet-50 p-3 text-xs text-violet-900">Land Sourcing hasn’t identified land yet ({lead.landSourcing?.reference}, {lead.landSourcing?.status}), so there is no site to visit.</p>
        : <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Site visit date and time" required hint={scheduledMeeting ? 'The scheduled meeting is cancelled: the customer asked for the site visit instead.' : undefined}><input type="datetime-local" value={siteAt} onChange={event => setSiteAt(event.target.value)}/></Field>
          <Field label="Site" required><input value={site} onChange={event => setSite(event.target.value)}/></Field>
        </div>)}

      {outcome === 'Meeting Done' && <Missing items={meetingFormMissing(lead).map(item => `${item} (Meeting tab)`)}/>}
      {outcome === 'SV Done' && <Missing items={siteVisitMissing(lead.siteVisit, lead.profile.packageType).map(item => `${item} (Site visit tab)`)}/>}

      {outcome === 'Interested' && <>
        {!lead.profile.packageType && <Missing items={['Type of package (Site visit tab)']}/>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Architect" required><select value={architect} onChange={event => setArchitect(event.target.value)}>{ARCHITECTS.map(item => <option key={item}>{item}</option>)}</select></Field>
          <Field label="Call with customer and architect" required><input type="datetime-local" value={architectCallAt} onChange={event => setArchitectCallAt(event.target.value)}/></Field>
        </div>
      </>}

      {(outcome === 'Closed' || outcome === 'Payment Done') && !lead.architecture?.quotation && <Missing items={['The architect’s quotation (Architecture & estimate tab)']}/>}
      {outcome === 'Payment Done' && <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Token amount (₹)" required><input inputMode="numeric" value={token} onChange={event => setToken(event.target.value)} placeholder="e.g. 200000"/></Field>
        <Field label="Payment reference" required><input value={paymentRef} onChange={event => setPaymentRef(event.target.value)} placeholder="UTR or receipt number"/></Field>
        <Field label="Handover call" required><input type="datetime-local" value={handoverAt} onChange={event => setHandoverAt(event.target.value)}/></Field>
      </div>}

      <Field label="Call comment" required hint="Added to the journey's feedback thread, which Telesales started."><textarea value={notes} onChange={event => setNotes(event.target.value)} placeholder="What did the customer say?"/></Field>
    </div>
  </Modal>
}
