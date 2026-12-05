import { useState } from 'react'
import { STATES, citiesOf } from '../lib/indiaPlaces'

const OTHER = '__other__'

/**
 * State → City picker (CRM corrections, item 6): pick the state, then a listed Tier 1, 2 or 3 city,
 * or "Other" to type a city that isn't listed. Renders two `.field` labels, so it sits in any form
 * grid. The same component is in every portal; keep the copies identical.
 */
export function StateCityFields({ state, city, onChange, required = false, stateLabel = 'State', cityLabel = 'City', disabled = false }: {
  state: string
  city: string
  onChange: (value: { state: string; city: string }) => void
  required?: boolean
  stateLabel?: string
  cityLabel?: string
  disabled?: boolean
}) {
  const listed = citiesOf(state)
  const unlisted = city.trim() !== '' && !listed.includes(city)
  const [typing, setTyping] = useState(unlisted)
  const showInput = typing || unlisted
  return <>
    <label className="field">
      <span>{stateLabel}{required && <b> *</b>}</span>
      <select value={state} disabled={disabled} onChange={event => { setTyping(false); onChange({ state: event.target.value, city: '' }) }}>
        <option value="">Select state</option>
        {STATES.map(item => <option key={item} value={item}>{item}</option>)}
      </select>
    </label>
    <label className="field">
      <span>{cityLabel}{required && <b> *</b>}</span>
      <select
        value={showInput ? OTHER : city}
        disabled={disabled || !state}
        onChange={event => {
          if (event.target.value === OTHER) { setTyping(true); onChange({ state, city: '' }) }
          else { setTyping(false); onChange({ state, city: event.target.value }) }
        }}
      >
        <option value="">{state ? 'Select city' : 'Select the state first'}</option>
        {listed.map(item => <option key={item} value={item}>{item}</option>)}
        <option value={OTHER}>Other (type the city)</option>
      </select>
      {showInput && <input aria-label={`${cityLabel}, typed`} value={city} disabled={disabled} onChange={event => onChange({ state, city: event.target.value })} placeholder="Type the city"/>}
    </label>
  </>
}
