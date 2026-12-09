import { BadgePercent, Check, Clock3, X } from 'lucide-react'
import { useState } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { useData } from '../../contexts/DataContext'
import { canDecideDiscount, COMMISSION_PERCENT, describeDiscount, priceOf } from '../../lib/pricing'
import { formatDate, formatINR } from '../../lib/utils'
import { salesService } from '../../services/salesService'
import type { Discount, SalesLead } from '../../types'
import { Badge, Button, Card, Field } from '../ui'

const STATUS_TONE: Record<Discount['status'], string> = { Pending: 'amber', Approved: 'green', Rejected: 'red' }

function Row({ label, value, minus, strong }: { label: string; value: number; minus?: boolean; strong?: boolean }) {
  return <div className={`flex justify-between gap-3 py-1.5 text-xs ${strong ? 'border-t border-slate-200 pt-2 text-sm font-bold text-slate-950' : 'text-slate-600'}`}>
    <span>{label}</span><span className={`whitespace-nowrap ${minus ? 'text-green-700' : strong ? '' : 'font-semibold text-slate-800'}`}>{minus ? '− ' : ''}₹{value.toLocaleString('en-IN')}</span>
  </div>
}

/** One discount request: what, why, who, and Approve / Reject for the person who decides. */
function DiscountItem({ lead, discount }: { lead: SalesLead; discount: Discount }) {
  const { user } = useAuth()
  const { users, run } = useData()
  const [note, setNote] = useState('')
  if (!user) return null
  const mayDecide = canDecideDiscount(user, discount, users)
  return <li className="rounded-lg border border-slate-200 p-3 text-xs">
    <div className="flex flex-wrap items-center gap-2"><Badge tone={STATUS_TONE[discount.status]}>{discount.status === 'Pending' ? 'Waiting for approval' : discount.status}</Badge><strong className="text-slate-800">{describeDiscount(discount)}</strong></div>
    <p className="mt-1 text-slate-600">{discount.reason}</p>
    <span className="mt-1 block text-[10px] text-slate-500">Asked by {discount.requestedBy} ({discount.team}), {formatDate(discount.requestedAt)}{discount.decidedBy ? ` · ${discount.status} by ${discount.decidedBy}, ${formatDate(discount.decidedAt)}${discount.note ? `: ${discount.note}` : ''}` : ''}</span>
    {discount.status === 'Pending' && !mayDecide && <span className="mt-1 flex items-center gap-1 text-[10px] text-amber-800"><Clock3 size={11}/>{discount.team === 'Architecture' ? 'The architect’s Team Lead or the Head of Architecture decides' : 'Waiting for the Team Lead or Manager (or the Super Admin)'}; the price shows without it until then.</span>}
    {mayDecide && <div className="mt-2 space-y-2">
      <Field label="Note (needed to reject)"><input value={note} onChange={event => setNote(event.target.value)}/></Field>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => run(() => salesService.decideDiscount(lead.journeyId, discount.id, true, note, user), 'Discount approved')}><Check size={14}/> Approve</Button>
        <Button size="sm" variant="secondary" onClick={() => run(() => salesService.decideDiscount(lead.journeyId, discount.id, false, note, user), 'Discount rejected')}><X size={14}/> Reject</Button>
      </div>
    </div>}
  </li>
}

/**
 * The project price (CRM corrections 2, item 16): package rate × built-up sq ft, less the approved package
 * discount, plus KENNIX's 9.2% commission less the approved commission discount. Sales asks for discounts
 * here; the Team Lead or Manager approves them.
 */
export function PricingCard({ lead, readOnly }: { lead: SalesLead; readOnly: boolean }) {
  const { user } = useAuth()
  const { run } = useData()
  const [kind, setKind] = useState<Discount['kind']>('package')
  const [type, setType] = useState<Discount['type']>('percent')
  const [value, setValue] = useState('')
  const [reason, setReason] = useState('')
  const [asking, setAsking] = useState(false)
  if (!user) return null
  const price = priceOf(lead)
  const discounts = lead.pricing?.discounts ?? []
  const number = Number(value.replace(/[^\d.]/g, ''))
  const input = { kind, type: kind === 'commission' ? 'percent' as const : type, value: number, reason }
  const submit = async () => {
    if (await run(() => salesService.requestDiscount(lead.journeyId, input, user), 'Discount sent for approval')) { setValue(''); setReason(''); setAsking(false) }
  }
  return <Card className="p-5">
    <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900"><BadgePercent size={16} className="text-teal-600"/> Project price</h2>
    {!price ? <p className="mt-3 text-xs text-slate-500">Shown once the package (site visit) and the approximate built-up area (meeting) are recorded.</p> : <>
      <p className="mt-1 text-[11px] text-slate-500">{price.package} · ₹{price.rate.toLocaleString('en-IN')}/sq ft × {price.area.toLocaleString('en-IN')} sq ft</p>
      <div className="mt-3">
        <Row label="Package cost" value={price.base}/>
        {price.packageDiscount > 0 && <Row label="Package discount (approved)" value={price.packageDiscount} minus/>}
        <Row label={`KENNIX commission (${COMMISSION_PERCENT}%)`} value={price.commission}/>
        {price.commissionDiscount > 0 && <Row label="Commission discount (approved)" value={price.commissionDiscount} minus/>}
        <Row label="Total project cost" value={price.total} strong/>
      </div>
    </>}
    {discounts.length > 0 && <ul className="mt-4 space-y-2" aria-label="Discounts">{[...discounts].reverse().map(item => <DiscountItem key={item.id} lead={lead} discount={item}/>)}</ul>}
    {price && !readOnly && (asking ? <div className="mt-4 space-y-3 rounded-lg border border-slate-200 p-3">
      <span className="block text-xs font-semibold text-slate-700">Ask for a discount</span>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="On" required><select value={kind} onChange={event => setKind(event.target.value as Discount['kind'])}><option value="package">The package</option><option value="commission">KENNIX’s commission (%)</option></select></Field>
        {kind === 'package' ? <Field label="As" required><select value={type} onChange={event => setType(event.target.value as Discount['type'])}><option value="percent">A percentage</option><option value="amount">An amount (₹)</option></select></Field> : <div/>}
        <Field label={input.type === 'percent' ? 'Discount (%)' : 'Discount (₹)'} required hint={input.type === 'amount' && number ? formatINR(number) : undefined}><input inputMode="decimal" value={value} onChange={event => setValue(event.target.value)}/></Field>
      </div>
      <Field label="Why the customer should get it" required><textarea value={reason} onChange={event => setReason(event.target.value)}/></Field>
      <p className="text-[11px] text-slate-500">Your Team Lead or Manager approves it (or the Super Admin); the price shows without it until then.</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={submit} disabled={!value}>Send for approval</Button>
        <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>Cancel</Button>
      </div>
    </div> : <Button size="sm" variant="secondary" className="mt-4" onClick={() => setAsking(true)}><BadgePercent size={14}/> Ask for a discount</Button>)}
  </Card>
}
