import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { PincodePlaceFields, type PincodePlace } from '../components/PincodePlaceFields'
import { matchRank, type Place } from '../lib/pincodes'

const madhapur: Place = { name: 'Madhapur', district: 'Hyderabad', state: 'Telangana', pincode: '500081' }
const cyberabad: Place = { name: 'Cyberabad', district: 'Hyderabad', state: 'Telangana', pincode: '500081' }
const otherMadhapur: Place = { name: 'Madhapur', district: 'Nayagarh', state: 'Odisha', pincode: '752078' }
const uppal: Place = { name: 'Uppal (K.V.Rangareddy)', district: 'K.V.Rangareddy', state: 'Telangana', pincode: '500039' }

function Harness({ lookup, search, start }: { lookup: (pin: string) => Promise<Place[]>; search: (q: string) => Promise<Place[]>; start?: Partial<PincodePlace> }) {
  const [value, setValue] = useState<PincodePlace>({ area: '', pincode: '', state: '', city: '', ...start })
  return <>
    <PincodePlaceFields value={value} onChange={patch => setValue(current => ({ ...current, ...patch }))} lookupPincode={lookup} searchPlaces={search}/>
    <output data-testid="value">{JSON.stringify(value)}</output>
  </>
}

const current = () => JSON.parse(screen.getByTestId('value').textContent ?? '{}') as PincodePlace
const typePincode = async (pin: string) => { await act(async () => { fireEvent.change(screen.getByPlaceholderText('6 digits'), { target: { value: pin } }) }) }

describe('customer address ↔ pincode', () => {
  it('fills the state, city and locality from a pincode and offers its other localities', async () => {
    const lookup = vi.fn(async () => [madhapur, cyberabad])
    render(<Harness lookup={lookup} search={async () => []}/>)
    await typePincode('500081')
    expect(lookup).toHaveBeenCalledWith('500081')
    expect(current()).toEqual({ area: 'Madhapur', pincode: '500081', state: 'Telangana', city: 'Hyderabad' })
    expect(screen.getByRole('combobox', { name: /City/ })).toHaveValue('Hyderabad')
    fireEvent.click(screen.getByRole('button', { name: 'Cyberabad' }))
    expect(current().area).toBe('Cyberabad')
  })

  it('replaces a locality the last pincode filled in, but keeps one that was typed', async () => {
    const lookup = vi.fn(async (pin: string) => (pin === '500081' ? [madhapur] : [uppal]))
    const { unmount } = render(<Harness lookup={lookup} search={async () => []}/>)
    await typePincode('500081')
    await typePincode('500039')
    expect(current()).toEqual({ area: 'Uppal', pincode: '500039', state: 'Telangana', city: 'K.V.Rangareddy' })
    unmount()
    render(<Harness lookup={lookup} search={async () => []} start={{ area: 'Plot 12, Road 3' }}/>)
    await typePincode('500081')
    expect(current()).toEqual({ area: 'Plot 12, Road 3', pincode: '500081', state: 'Telangana', city: 'Hyderabad' })
  })

  it('offers places for a typed locality, the chosen state first, and fills the pincode', async () => {
    vi.useFakeTimers()
    const search = vi.fn(async () => [otherMadhapur, madhapur])
    render(<Harness lookup={async () => []} search={search} start={{ state: 'Telangana' }}/>)
    fireEvent.change(screen.getByPlaceholderText(/Madhapur/), { target: { value: 'Madhapur' } })
    await act(async () => { await vi.advanceTimersByTimeAsync(500) })
    vi.useRealTimers()
    const options = screen.getAllByRole('option', { name: /·/ })
    expect(options[0]).toHaveTextContent('Madhapur · Hyderabad, Telangana · 500081')
    fireEvent.click(options[0])
    expect(current()).toEqual({ area: 'Madhapur', pincode: '500081', state: 'Telangana', city: 'Hyderabad' })
  })

  it('says when a pincode is unknown or the look-up is down, and keeps what was typed', async () => {
    const { unmount } = render(<Harness lookup={async () => []} search={async () => []}/>)
    await typePincode('123456')
    expect(screen.getByText('No post office found for 123456; check the pincode.')).toBeInTheDocument()
    unmount()
    render(<Harness lookup={async () => { throw new Error('down') }} search={async () => []} start={{ area: 'Plot 12', state: 'Punjab', city: 'Mohali' }}/>)
    await typePincode('160062')
    expect(screen.getByText("Pincode look-up isn't available right now; type the details instead.")).toBeInTheDocument()
    expect(current()).toEqual({ area: 'Plot 12', pincode: '160062', state: 'Punjab', city: 'Mohali' })
  })
})

describe('place ranking', () => {
  it('puts the typed name before places that only contain it', () => {
    const names = ['Boduppal', 'Chinnauppal', 'Uppalapadu', 'Uppal (K.V.Rangareddy)', 'Old Uppal Road', 'Uppal']
    const ranked = [...names].sort((a, b) => matchRank(a, 'uppal') - matchRank(b, 'uppal'))
    expect(ranked).toEqual(['Uppal (K.V.Rangareddy)', 'Uppal', 'Uppalapadu', 'Old Uppal Road', 'Boduppal', 'Chinnauppal'])
  })
})
