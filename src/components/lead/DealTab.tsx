import { BadgeIndianRupee, CheckCircle2, FileText, Handshake, MessageCircle, Sparkles, Upload } from 'lucide-react'
import { useState } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { useData } from '../../contexts/DataContext'
import { flowStage, hasReached, PACKAGES, packageLine, plotSizeLabel } from '../../lib/rules'
import { formatDate, formatINR, fromLocalInput } from '../../lib/utils'
import { salesService } from '../../services/salesService'
import type { PackageType, SalesLead } from '../../types'
import { PricingCard } from './PricingCard'
import { ChoiceGroup, Fact } from '../sales'
import { Badge, Button, Card, Field } from '../ui'

export const ARCHITECTS = ['Ar. Nikhil Bose', 'Ar. Shreya Kulkarni', 'Ar. Farhan Siddiqui']

/** The WhatsApp message for sharing the quotation; opened with wa.me so it goes from the executive's phone. */
export function quotationWhatsAppLink(lead: SalesLead) {
  const quote = lead.architecture?.quotation
  const digits = lead.customer.mobile.replace(/\D/g, '').slice(-10)
  const text = quote
    ? `Hello ${lead.customer.name}, here is your KENNIX quotation ${quote.number} for ${formatINR(quote.amount)} (${quote.fileName}). The actual price may vary by ±20% from this quotation. — ${lead.architecture?.architect}, KENNIX`
    : ''
  return `https://wa.me/91${digits}?text=${encodeURIComponent(text)}`
}

/**
 * Whiteboard and voice notes: Interested → the client's details go to the Architecture team; the architect
 * takes the requirements on a call with the customer and Sales and uploads a quotation (actual price may vary
 * ±20%) → Sales shares it with the client on WhatsApp → Under Negotiation → the customer pays the token amount
 * and it closes → Sales hands over to the Architecture team with a call (client, architect, Sales).
 */
export function DealTab({ lead, readOnly }: { lead: SalesLead; readOnly: boolean }) {
  const { user } = useAuth()
  const { run } = useData()
  const [architect, setArchitect] = useState(ARCHITECTS[0])
  const [callAt, setCallAt] = useState('')
  const [quoteNumber, setQuoteNumber] = useState(`QT-${lead.journeyId.slice(-6)}`)
  const [quoteAmount, setQuoteAmount] = useState('')
  const [quoteFile, setQuoteFile] = useState('')
  const [token, setToken] = useState('')
  const [paymentRef, setPaymentRef] = useState('')
  const [handoverAt, setHandoverAt] = useState('')
  const [pkg, setPkg] = useState<PackageType | ''>(lead.profile.packageType)
  if (!user) return null
  const arch = lead.architecture
  const quote = arch?.quotation
  const amount = (value: string) => Number(value.replace(/[^\d.]/g, ''))
  const share = () => {
    window.open(quotationWhatsAppLink(lead), '_blank', 'noopener')
    void run(() => salesService.shareQuotation(lead.journeyId, user), 'Quotation shared on WhatsApp')
  }

  return <div className="grid gap-5 lg:grid-cols-2">
    <div className="lg:col-span-2"><PricingCard lead={lead} readOnly={readOnly}/></div>
    <Card className="p-5">
      <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900"><Sparkles size={16} className="text-teal-600"/> Architecture and estimate</h2>
      <SalesSummary lead={lead}/>
      {!arch && (readOnly || !['Meeting Done', 'SV Done'].includes(flowStage(lead))
        ? <p className="mt-3 text-xs text-slate-500">Available once the meeting{lead.queue === 'New Leads' ? ' or site visit' : ''} is done and the customer wants to go ahead.</p>
        : <div className="mt-4 space-y-3">
          <p className="text-xs leading-5 text-slate-600">Customer wants to go ahead? Marking them interested shares the client’s details with the Architecture team. Fix a call with the customer, the architect and you to take the requirements.</p>
          {!lead.profile.packageType && <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
            <span className="block text-xs font-semibold text-amber-900">Choose the package first (usually at the site visit), so the architect knows it</span>
            <ChoiceGroup label="Type of package" name="dealPackage" options={PACKAGES} value={pkg} onChange={setPkg}/>
            <Button size="sm" variant="secondary" disabled={!pkg} onClick={() => pkg && run(() => salesService.setPackage(lead.journeyId, pkg, user), `${pkg} package saved`)}>Save package</Button>
          </div>}
          <Field label="Architect" required><select value={architect} onChange={event => setArchitect(event.target.value)}>{ARCHITECTS.map(item => <option key={item}>{item}</option>)}</select></Field>
          <Field label="Call with customer and architect" required><input type="datetime-local" value={callAt} onChange={event => setCallAt(event.target.value)}/></Field>
          <Button onClick={() => run(() => salesService.markInterested(lead.journeyId, architect, fromLocalInput(callAt), user), 'Marked interested; architect call fixed')}><Sparkles size={15}/> Mark interested</Button>
        </div>)}
      {arch && <dl className="mt-4 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">
        <Fact label="Architect" value={arch.architect}/>
        <Fact label="Requirement call" value={formatDate(arch.callAt)}/>
      </dl>}
      {arch && <p className="mt-4 rounded-lg bg-slate-50 p-3 text-[11px] leading-5 text-slate-600">The Architecture team sees the client’s full details and the package from the Interested stage, and uploads the detailed quotation: the actual price may vary ±20%.</p>}
    </Card>

    <Card className="p-5">
      <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900"><FileText size={16} className="text-teal-600"/> Quotation and negotiation</h2>
      {quote && <dl className="mt-4 grid gap-4 sm:grid-cols-2">
        <Fact label="Quotation" value={quote.number}/><Fact label="Amount (actual may vary ±20%)" value={formatINR(quote.amount)}/>
        <Fact label="Attachment" value={<span className="inline-flex items-center gap-1.5"><FileText size={14} className="text-teal-600"/>{quote.fileName}</span>}/><Fact label="Uploaded by" value={`${quote.uploadedBy}, ${formatDate(quote.uploadedAt)}`}/>
        <Fact label="Shared with client" value={arch?.shared ? `On ${arch.shared.via}, ${formatDate(arch.shared.at)}` : 'Not yet'}/>
        <Fact label="Status" value={<Badge tone={hasReached(lead, 'Closed') ? 'green' : arch?.shared ? 'orange' : 'amber'}>{hasReached(lead, 'Closed') ? 'Accepted' : arch?.shared ? 'Under negotiation' : 'Ready to share'}</Badge>}/>
      </dl>}
      {quote && <p className="mt-4 rounded-lg bg-teal-50 p-3 text-[11px] leading-5 text-teal-900">{arch?.shared ? 'The customer can see this quotation and download the attachment in their KENNIX Client Portal.' : 'Once shared, the customer also sees this quotation and its attachment in their KENNIX Client Portal.'}</p>}
      {quote && !arch?.shared && lead.stage === 'Interested' && !readOnly && <Button className="mt-4" onClick={share}><MessageCircle size={15}/> Share on WhatsApp</Button>}
      {!quote && lead.stage === 'Interested' && !readOnly && <div className="mt-4 space-y-3">
        <p className="text-xs leading-5 text-slate-600">The architect uploads the detailed quotation in the Architecture portal once the client requirement is submitted, and it appears here. If the architect sent it to you instead, upload it on their behalf.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Quotation number" required><input value={quoteNumber} onChange={event => setQuoteNumber(event.target.value)}/></Field>
          <Field label="Amount (₹)" required><input inputMode="numeric" value={quoteAmount} onChange={event => setQuoteAmount(event.target.value)} placeholder="e.g. 21500000"/></Field>
        </div>
        <Field label="Detailed quotation (attachment)" required hint={quoteFile || 'PDF from the architect; the preview keeps the file name only.'}><input type="file" accept="application/pdf,image/*" onChange={event => setQuoteFile(event.target.files?.[0]?.name ?? '')}/></Field>
        <Button variant="secondary" onClick={() => run(() => salesService.uploadQuotation(lead.journeyId, { number: quoteNumber, amount: amount(quoteAmount), fileName: quoteFile }, user), 'Quotation uploaded')}><Upload size={15}/> Upload architect’s quotation</Button>
      </div>}
      {!quote && lead.stage !== 'Interested' && <p className="mt-3 text-xs text-slate-500">The architect’s quotation comes after the customer is interested.</p>}
    </Card>

    <Card className="p-5 lg:col-span-2">
      <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900"><Handshake size={16} className="text-teal-600"/> Deal closed and payment</h2>
      {lead.dealClosed && <dl className="mt-4 grid gap-4 sm:grid-cols-4"><Fact label="Deal closed" value={`${formatDate(lead.dealClosed.at)} · ${lead.dealClosed.by}`}/></dl>}
      {lead.closing
        ? <dl className="mt-4 grid gap-4 sm:grid-cols-4"><Fact label="Token amount" value={formatINR(lead.closing.tokenAmount)}/><Fact label="Paid" value={formatDate(lead.closing.paidAt)}/><Fact label="Payment reference" value={lead.closing.paymentReference}/><Fact label="Handover call" value={formatDate(lead.closing.handoverCallAt)}/></dl>
        : ['Under Negotiation', 'Closed'].includes(flowStage(lead)) && !readOnly
          ? <div className="mt-4 space-y-3">
            {flowStage(lead) === 'Under Negotiation' && <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 p-3">
              <p className="flex-1 text-xs leading-5 text-slate-600">Customer accepted the quotation? Mark the deal closed, then collect the token payment.</p>
              <Button variant="secondary" onClick={() => run(() => salesService.closeDeal(lead.journeyId, user), 'Deal closed; collect the token payment')}><CheckCircle2 size={15}/> Deal closed</Button>
            </div>}
            <p className="text-xs leading-5 text-slate-600">When the customer pays the token amount (usually ₹2–3 lakh) record it here: the journey moves to Payment Received and is handed over. Fix a handover call with the customer, {arch?.architect ?? 'the architect'} and Sales.</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Token amount (₹)" required><input inputMode="numeric" value={token} onChange={event => setToken(event.target.value)} placeholder="e.g. 200000"/></Field>
              <Field label="Payment reference" required><input value={paymentRef} onChange={event => setPaymentRef(event.target.value)} placeholder="UTR or receipt number"/></Field>
              <Field label="Handover call" required><input type="datetime-local" value={handoverAt} onChange={event => setHandoverAt(event.target.value)}/></Field>
            </div>
            <Button variant="gold" onClick={() => run(() => salesService.recordPayment(lead.journeyId, { tokenAmount: amount(token), paymentReference: paymentRef, handoverCallAt: fromLocalInput(handoverAt) }, user), 'Payment received; handover call fixed')}><BadgeIndianRupee size={15}/> Payment received</Button>
          </div>
          : <p className="mt-3 text-xs text-slate-500">{lead.stage === 'Dead' ? `Marked dead: ${lead.deadReason}` : lead.stage === 'Sales Rejected' ? 'Sent back to Telesales.' : 'The deal closes after the quotation is shared and negotiated.'}</p>}
      {lead.stage === 'Payment Received' && <p className="mt-4 flex items-center gap-2 text-xs font-semibold text-green-700"><CheckCircle2 size={15}/> Payment received and handed over to the Architecture team. The journey is read-only in Sales.</p>}
    </Card>
  </div>
}

/** The Sales summary the architect needs, with the package on top (Sales CRM feedback: shown above the architect’s name). */
function SalesSummary({ lead }: { lead: SalesLead }) {
  const p = lead.profile
  return <dl className="mt-4 grid gap-4 rounded-lg border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-2">
    <div className="sm:col-span-2"><Fact label="Package" value={p.packageType ? packageLine(p) : 'Not chosen yet'}/></div>
    <Fact label="Property type" value={p.propertyType}/>
    <Fact label="Customer budget" value={p.budget}/>
    <Fact label="Plot size" value={plotSizeLabel(p)}/>
    <Fact label="Approx. built area" value={p.approxBuiltArea}/>
  </dl>
}

