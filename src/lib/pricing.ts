import type { Discount, SalesLead, User } from '../types'
import { builtAreaNumbers, PACKAGE_RATES, visibleOwnerIds } from './rules'

/** KENNIX's commission on the package cost (CRM corrections 2, item 16). */
export const COMMISSION_PERCENT = 9.2

export interface Price {
  package: string
  rate: number
  area: number
  base: number
  packageDiscount: number
  packageCost: number
  commission: number
  commissionDiscount: number
  commissionNet: number
  total: number
}

const approved = (discounts: Discount[], kind: Discount['kind']) => discounts.filter(item => item.kind === kind && item.status === 'Approved').at(-1)

/**
 * Package rate × built-up sq ft (the lower end of a band), less the approved package discount; KENNIX's
 * commission is 9.2% of that, less the approved commission discount. The backend works it out the same way.
 */
export function priceOf(lead: Pick<SalesLead, 'profile' | 'pricing'>): Price | null {
  const { packageType, approxBuiltArea } = lead.profile
  const [area] = builtAreaNumbers(approxBuiltArea)
  if (!packageType || !area) return null
  const rate = PACKAGE_RATES[packageType]
  const base = rate * Math.floor(area)
  const discounts = lead.pricing?.discounts ?? []
  const pd = approved(discounts, 'package')
  const packageOff = pd ? (pd.type === 'percent' ? (base * pd.value) / 100 : pd.value) : 0
  const packageCost = base - packageOff
  const commission = (packageCost * COMMISSION_PERCENT) / 100
  const cd = approved(discounts, 'commission')
  const commissionOff = cd ? (commission * cd.value) / 100 : 0
  const round = (value: number) => Math.round(value)
  return {
    package: packageType, rate, area: Math.floor(area), base: round(base),
    packageDiscount: round(packageOff), packageCost: round(packageCost),
    commission: round(commission), commissionDiscount: round(commissionOff), commissionNet: round(commission - commissionOff),
    total: round(packageCost) + round(commission - commissionOff),
  }
}

/** "5% on the package", "₹1,50,000 on the package", "10% on KENNIX's commission". */
export function describeDiscount(discount: Pick<Discount, 'kind' | 'type' | 'value'>) {
  const amount = discount.type === 'percent' ? `${discount.value}%` : `₹${discount.value.toLocaleString('en-IN')}`
  return `${amount} ${discount.kind === 'package' ? 'on the package' : 'on KENNIX’s commission'}`
}

export const pendingDiscounts = (lead: Pick<SalesLead, 'pricing'>) => (lead.pricing?.discounts ?? []).filter(item => item.status === 'Pending')

const RANK = { executive: 1, team_lead: 2, manager: 3 } as const

/**
 * A Sales discount is decided by someone senior to the requester who they report to (a Manager for all of
 * Sales), never the requester; the Super Admin can too, in the admin portal. The architect's requests go
 * to Architecture's Team Lead or Head.
 */
export function canDecideDiscount(user: User, discount: Discount, users: User[]) {
  if (discount.team !== 'Sales' || discount.status !== 'Pending' || discount.requestedById === user.id) return false
  const requester = users.find(item => item.id === discount.requestedById)
  if (!requester || RANK[user.role] <= RANK[requester.role]) return false
  return user.role === 'manager' || visibleOwnerIds(user, users).has(requester.id)
}

/** What a discount request still needs, in the backend's words. */
export function discountError(lead: Pick<SalesLead, 'profile' | 'pricing'>, input: { kind: Discount['kind']; type: Discount['type']; value: number; reason: string }) {
  const price = priceOf(lead)
  if (!price) return 'Choose the package and the built-up area first'
  if (input.kind === 'commission' && input.type !== 'percent') return 'The commission discount is a percentage'
  if (!(input.value > 0)) return 'The discount must be more than 0'
  if (input.type === 'percent' && input.value >= 100) return 'A percentage discount must be under 100%'
  if (input.type === 'amount' && input.value >= price.base) return 'The discount must be less than the package cost'
  if (input.reason.trim().length < 5) return 'Say why the customer should get the discount'
  if (pendingDiscounts(lead).some(item => item.kind === input.kind)) return `A ${input.kind === 'package' ? 'package' : 'commission'} discount is already waiting for approval`
  return null
}

