import { CalendarPlus, CheckCircle2, Pencil, Save, X } from 'lucide-react'
import { stateOfCity } from '../../lib/indiaPlaces'
import { PincodePlaceFields } from '../PincodePlaceFields'
import { useState } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { useData } from '../../contexts/DataContext'
import { hasReached, meetingFormMissing, PLOT_SIZE_UNITS, plotSizeLabel } from '../../lib/rules'
import { fromLocalInput } from '../../lib/utils'
import { isMeetingVisit, salesService } from '../../services/salesService'
import type {
  CustomerDetails, DecisionMaker, GroupKind, LandStatus, MeetingProfile, NextAction, PaymentPlan, PlotSizeUnit, RegistrationStatus, SalesLead,
  SalesPropertyType, YesNo,
} from '../../types'
import { ChoiceGroup, Fact, Missing, Question } from '../sales'
import { Button, Card, Field } from '../ui'
import { VisitTracker } from './VisitTracker'

const lookupPincode = (pincode: string) => salesService.lookupPincode(pincode)
const searchPlaces = (query: string) => salesService.searchPlaces(query)

const YES_NO = ['Yes', 'No'] as const


/** Whiteboard "Meeting fixed lead flow": confirm the customer box, capture the requirement, pick the next action. */
export function MeetingTab({ lead, readOnly }: { lead: SalesLead; readOnly: boolean }) {
  const { user } = useAuth()
  const { run } = useData()
  const [customer, setCustomer] = useState<CustomerDetails>(lead.customer)
  const [profile, setProfile] = useState<MeetingProfile>(lead.profile)
  const [nextStep, setNextStep] = useState<'SV Schedule' | 'Meeting Re-schedule'>('SV Schedule')
  const [nextAt, setNextAt] = useState('')
  const [nextPlace, setNextPlace] = useState('')
  // Sales CRM feedback: once the meeting is done the details show as a frozen summary with an Edit option.
  const meetingDone = hasReached(lead, 'Meeting Done')
  const [editing, setEditing] = useState(!meetingDone)
  if (!user) return null
  const meetings = lead.visits.filter(isMeetingVisit).sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt))
  const missing = meetingFormMissing({ customer, profile })
  const editable = !readOnly && editing
  const set = <K extends keyof MeetingProfile>(key: K, value: MeetingProfile[K]) => setProfile(current => ({ ...current, [key]: value }))
  const setC = (key: keyof CustomerDetails, value: string) => setCustomer(current => ({ ...current, [key]: value }))
  const save = async () => {
    if (await run(() => salesService.saveMeetingForm(lead.journeyId, customer, profile, user), 'Meeting details saved') && meetingDone) setEditing(false)
  }
  const complete = () => run(async () => {
    await salesService.saveMeetingForm(lead.journeyId, customer, profile, user)
    await salesService.completeMeeting(lead.journeyId, user)
  }, 'Meeting marked done')
  const cancelEdit = () => { setCustomer(lead.customer); setProfile(lead.profile); setEditing(false) }
  const ownLand = profile.landStatus === 'Own Land'
  const waitingForLand = lead.queue === 'New Lead for Land Sourcing' && lead.landSourcing?.status !== 'Land Identified'
  const defaultPlace = nextStep === 'SV Schedule'
    ? (lead.landSourcing?.selectedOption ? `Identified land: ${lead.landSourcing.selectedOption.location}` : `Customer plot, ${lead.customer.location}, ${lead.customer.city}`)
    : `${lead.customer.location}, ${lead.customer.city}`
  const scheduleNext = async () => {
    if (await run(() => salesService.scheduleVisit(lead.journeyId, nextStep === 'SV Schedule' ? 'Site Visit' : 'Follow-up Meeting', fromLocalInput(nextAt), nextPlace || defaultPlace, user), nextStep === 'SV Schedule' ? 'Site visit scheduled' : 'Meeting re-scheduled')) {
      setNextAt(''); setNextPlace('')
    }
  }

  return <div className="grid gap-5 xl:grid-cols-[.9fr_1.1fr]">
    <div className="space-y-4">
      <Card className="p-4">
        <h2 className="text-sm font-bold text-slate-900">Meetings</h2>
        <p className="mt-1 text-xs text-slate-500">Reconfirm by logging a call. On the day tap Start meeting, Arrived at client location and Meeting completed; each step saves your location for the travel allowance.</p>
        <div className="mt-4 space-y-3">{meetings.map(visit => <VisitTracker key={visit.id} lead={lead} visit={visit} readOnly={readOnly}/>)}</div>
      </Card>
      {!readOnly && meetingDone && !hasReached(lead, 'Interested') && !lead.visits.some(visit => visit.status === 'Scheduled') && <Card className="p-4">
        <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900"><CalendarPlus size={16}/> Next step</h2>
        <p className="mt-1 text-xs text-slate-500">A site visit moves the journey to SV Scheduled; a re-scheduled meeting keeps it at {lead.stage === 'In Process' ? lead.resumeStage : lead.stage}.</p>
        <div className="mt-3"><ChoiceGroup label="Next step" name="nextStep" options={['SV Schedule', 'Meeting Re-schedule'] as const} value={nextStep} onChange={value => { setNextStep(value); setNextPlace('') }}/></div>
        {nextStep === 'SV Schedule' && waitingForLand
          ? <p className="mt-3 rounded-lg bg-violet-50 p-3 text-xs text-violet-900">Land Sourcing hasn’t identified land yet ({lead.landSourcing?.reference}), so the site visit can’t be fixed.</p>
          : <>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="Date and time" required><input type="datetime-local" value={nextAt} onChange={event => setNextAt(event.target.value)}/></Field>
              <Field label={nextStep === 'SV Schedule' ? 'Site' : 'Place'} required><input value={nextPlace || defaultPlace} onChange={event => setNextPlace(event.target.value)}/></Field>
            </div>
            <Button className="mt-3" variant={nextStep === 'SV Schedule' ? 'primary' : 'secondary'} onClick={scheduleNext}>{nextStep === 'SV Schedule' ? 'Schedule site visit' : 'Re-schedule meeting'}</Button>
          </>}
      </Card>}
    </div>

    {meetingDone && !editing ? <MeetingSummary lead={lead} onEdit={readOnly ? undefined : () => setEditing(true)}/> : <Card>
      <div className="section-title"><div><h2>Meeting details</h2><p>{meetingDone ? 'Editing the meeting summary' : 'Fields marked * are needed to mark the meeting done'}</p></div></div>
      <fieldset disabled={!editable} className="space-y-5 p-4">
        <div>
          <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-500">Customer</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Customer name" required><input value={customer.name} onChange={event => setC('name', event.target.value)}/></Field>
            <Field label="Mobile number" required><input value={customer.mobile} onChange={event => setC('mobile', event.target.value)} inputMode="tel"/></Field>
            <Field label="Alternate number"><input value={customer.alternateMobile} onChange={event => setC('alternateMobile', event.target.value)} inputMode="tel"/></Field>
            <Field label="Email"><input value={customer.email} onChange={event => setC('email', event.target.value)} type="email"/></Field>
            <PincodePlaceFields
              value={{ area: customer.location, pincode: customer.pincode, state: customer.state || stateOfCity(customer.city), city: customer.city }}
              onChange={({ area, ...place }) => setCustomer(current => ({ ...current, ...place, ...(area === undefined ? {} : { location: area }) }))}
              lookupPincode={lookupPincode}
              searchPlaces={searchPlaces}
              areaLabel="Location"
              areaPlaceholder="Area or locality, e.g. Madhapur"
              areaRequired
            />
          </div>
        </div>
        <div className="space-y-4">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Requirement</h3>
          <Question label="Who is building" required>
            <ChoiceGroup label="Who is building" name="customerType" options={['Individual', 'Group of People'] as const} value={profile.customerType} onChange={value => set('customerType', value)}/>
            {profile.customerType === 'Group of People' && <select className="input max-w-xs" aria-label="Group type" value={profile.groupKind} onChange={event => set('groupKind', event.target.value as GroupKind)}><option value="">Choose group type…</option><option>Family</option><option>Friends</option><option>Community</option></select>}
          </Question>
          <Question label="Land" required><ChoiceGroup label="Land" name="landStatus" options={['Own Land', 'Need to Source Land'] as const} value={profile.landStatus} onChange={value => set('landStatus', value as LandStatus)}/></Question>
          <Question label="Property type" required hint={lead.telesales.propertyType === 'Individual House (1 Floor / Villa)' ? 'Telesales recorded “Individual House (1 Floor / Villa)”: confirm independent house or duplex villa.' : undefined}>
            <ChoiceGroup label="Property type" name="propertyType" options={['Independent House', 'Duplex Villa', 'Standalone Apartment', 'Commercial'] as const} value={profile.propertyType} onChange={value => set('propertyType', value as SalesPropertyType)}/>
          </Question>
          {ownLand && <>
            <Question label="Is the plot registered in the customer’s name?" required>
              <ChoiceGroup label="Plot registered" name="plotRegistered" options={YES_NO} value={profile.plotRegistered} onChange={value => set('plotRegistered', value as YesNo)}/>
              {profile.plotRegistered === 'No' && <select className="input max-w-xs" aria-label="Registration status" value={profile.registrationStatus} onChange={event => set('registrationStatus', event.target.value as RegistrationStatus)}><option value="">Choose status…</option><option>Registration to be done</option><option>In process of sourcing</option></select>}
            </Question>
            <Question label="Government approval done?" required><ChoiceGroup label="Government approval" name="govtApproval" options={YES_NO} value={profile.govtApproval} onChange={value => set('govtApproval', value as YesNo)}/></Question>
          </>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Customer budget" required hint={`Telesales band: ${lead.telesales.budget}`}><input value={profile.budget} onChange={event => set('budget', event.target.value)} placeholder="e.g. ₹2.5 Cr"/></Field>
            <Field label="Plot size" required>
              <span className="flex gap-2">
                <input className="w-28!" inputMode="numeric" maxLength={6} value={profile.plotSize} onChange={event => set('plotSize', event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="e.g. 400" aria-label="Plot size"/>
                <select className="w-28!" aria-label="Plot size unit" value={profile.plotSizeUnit} onChange={event => set('plotSizeUnit', event.target.value as PlotSizeUnit)}>
                  <option value="">Unit…</option>{PLOT_SIZE_UNITS.map(unit => <option key={unit}>{unit}</option>)}
                </select>
              </span>
            </Field>
            <Field label="Dimensions (measured in ft)" required={ownLand}><input value={profile.dimensions} onChange={event => set('dimensions', event.target.value)} placeholder="e.g. 40 ft × 60 ft"/></Field>
            <Field label="Approx. built area" required><input value={profile.approxBuiltArea} onChange={event => set('approxBuiltArea', event.target.value)} placeholder="e.g. 3,200 sq ft"/></Field>
          </div>
          <Question label="Payment plan" required><ChoiceGroup label="Payment plan" name="paymentPlan" options={['Self', 'Loan', '50:50'] as const} value={profile.paymentPlan} onChange={value => set('paymentPlan', value as PaymentPlan)}/></Question>
          <Question label="Decision maker" required><ChoiceGroup label="Decision maker" name="decisionMaker" options={['Self', 'Dependent'] as const} value={profile.decisionMaker} onChange={value => set('decisionMaker', value as DecisionMaker)}/></Question>
          <Question label="Next action" required><ChoiceGroup label="Next action" name="nextAction" options={['Site Visit', 'Follow-up Meeting', 'Follow-up Call', 'Quotation'] as const} value={profile.nextAction} onChange={value => set('nextAction', value as NextAction)}/></Question>
        </div>
        {(lead.stage === 'Meeting Scheduled' || meetingDone) && <Missing items={missing}/>}
        {editable && <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
          <Button variant="secondary" onClick={save}><Save size={15}/> {meetingDone ? 'Save changes' : 'Save details'}</Button>
          {lead.stage === 'Meeting Scheduled' && <Button onClick={complete}><CheckCircle2 size={15}/> Save and mark meeting done</Button>}
          {meetingDone && <Button variant="ghost" onClick={cancelEdit}><X size={15}/> Cancel</Button>}
        </div>}
      </fieldset>
    </Card>}
  </div>
}

/** The meeting's details, frozen once it's done (Sales CRM feedback), with an Edit option. */
function MeetingSummary({ lead, onEdit }: { lead: SalesLead; onEdit?: () => void }) {
  const p = lead.profile
  const c = lead.customer
  const ownLand = p.landStatus === 'Own Land'
  return <Card>
    <div className="section-title">
      <div><h2>Meeting summary</h2><p>Recorded when the meeting was done</p></div>
      {onEdit && <Button variant="secondary" size="sm" onClick={onEdit}><Pencil size={14}/> Edit</Button>}
    </div>
    <div className="space-y-5 p-4">
      <dl className="grid gap-4 sm:grid-cols-2">
        <Fact label="Customer" value={c.name}/><Fact label="Mobile" value={[c.mobile, c.alternateMobile].filter(Boolean).join(' · ')}/>
        <Fact label="Email" value={c.email}/><Fact label="Address" value={`${c.location}, ${c.city}, ${c.state} ${c.pincode}`}/>
      </dl>
      <dl className="grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">
        <Fact label="Who is building" value={p.customerType === 'Group of People' ? `Group of people (${p.groupKind})` : p.customerType}/>
        <Fact label="Land" value={p.landStatus}/>
        <Fact label="Property type" value={p.propertyType}/>
        {ownLand && <Fact label="Plot registered in customer’s name" value={p.plotRegistered === 'No' ? `No · ${p.registrationStatus}` : p.plotRegistered}/>}
        {ownLand && <Fact label="Government approval" value={p.govtApproval}/>}
        <Fact label="Customer budget" value={p.budget}/>
        <Fact label="Plot size" value={plotSizeLabel(p)}/>
        <Fact label="Dimensions (ft)" value={p.dimensions}/>
        <Fact label="Approx. built area" value={p.approxBuiltArea}/>
        <Fact label="Payment plan" value={p.paymentPlan}/>
        <Fact label="Decision maker" value={p.decisionMaker}/>
        <Fact label="Next action" value={p.nextAction}/>
      </dl>
    </div>
  </Card>
}
