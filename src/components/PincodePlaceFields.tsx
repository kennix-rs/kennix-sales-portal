import { useEffect, useRef, useState } from 'react'
import { citiesOf, STATES } from '../lib/indiaPlaces'
import { matchRank, type Place } from '../lib/pincodes'
import { StateCityFields } from './StateCityFields'

export interface PincodePlace { area: string; pincode: string; state: string; city: string }

// India Post writes "Jammu & Kashmir"; our list says "Jammu and Kashmir".
export function stateName(name: string) {
  const plain = name.replace(/\s*&\s*/g, ' and ').trim()
  return STATES.find(state => state.toLowerCase() === plain.toLowerCase()) ?? plain
}

/** "Uppal (K.V.Rangareddy)" → "Uppal": India Post adds the district to tell same-named offices apart. */
export function placeName(name: string) {
  return name.replace(/\s*\([^)]*\)\s*$/, '').trim() || name
}

/** The city for a looked-up place: the listed city when the district is one, else the district. */
export function cityFor(place: Place, state: string) {
  return citiesOf(state).find(city => city.toLowerCase() === place.district.toLowerCase()) ?? place.district
}

/**
 * State → City, area or locality, and pincode, filling each other from India Post's directory
 * (as in the Land Sourcing portal): a 6-digit pincode fills the state, city and locality, and
 * offers its other localities; a locality of 3+ letters offers matching places with their
 * pincodes. Everything stays editable, and a failed look-up leaves what was typed. Renders four
 * `.field` labels, so it sits in any form grid. The same component is in the Telesales and Sales
 * portals (keep the copies alike); the agent registration form does the same in AgentFormStep.
 */
export function PincodePlaceFields({ value, onChange, lookupPincode, searchPlaces, areaLabel = 'Area / locality', areaPlaceholder = 'e.g. Madhapur', areaRequired = false, disabled = false }: {
  value: PincodePlace
  onChange: (patch: Partial<PincodePlace>) => void
  lookupPincode: (pincode: string) => Promise<Place[]>
  searchPlaces: (query: string) => Promise<Place[]>
  areaLabel?: string
  areaPlaceholder?: string
  areaRequired?: boolean
  disabled?: boolean
}) {
  const [localities, setLocalities] = useState<Place[]>([])
  const [suggestions, setSuggestions] = useState<Place[]>([])
  const [note, setNote] = useState('')
  const [typed, setTyped] = useState('')
  // The locality the last pincode filled in: a new pincode may replace it, never one the person typed.
  const filledArea = useRef<string | null>(null)
  const pincodeTicket = useRef(0)
  const searchTicket = useRef(0)

  const placePatch = (place: Place): Partial<PincodePlace> => {
    const state = stateName(place.state)
    return { pincode: place.pincode, state, city: cityFor(place, state) }
  }

  const changePincode = (raw: string) => {
    const pincode = raw.replace(/\D/g, '').slice(0, 6)
    onChange({ pincode })
    setLocalities([])
    setNote('')
    if (pincode.length !== 6) return
    const ticket = ++pincodeTicket.current
    setNote('Looking up the pincode…')
    lookupPincode(pincode).then(places => {
      if (ticket !== pincodeTicket.current) return
      if (!places.length) { setNote(`No post office found for ${pincode}; check the pincode.`); return }
      const keepArea = value.area.trim() !== '' && value.area !== filledArea.current
      const area = placeName(places[0].name)
      if (!keepArea) filledArea.current = area
      onChange({ ...placePatch(places[0]), ...(keepArea ? {} : { area }) })
      setLocalities(places)
      setNote('')
    }).catch(() => { if (ticket === pincodeTicket.current) setNote("Pincode look-up isn't available right now; type the details instead.") })
  }

  // Search places a moment after the locality stops changing (only what the person typed).
  useEffect(() => {
    const query = typed.trim()
    if (query.length < 3) { setSuggestions([]); return undefined }
    const ticket = ++searchTicket.current
    const timer = window.setTimeout(() => {
      searchPlaces(query).then(places => {
        if (ticket !== searchTicket.current) return
        // Best name match first; among equal matches, places in the chosen state first.
        const outside = (place: Place) => (stateName(place.state) === value.state ? 0 : 1)
        const ranked = [...places].sort((a, b) => matchRank(a.name, query) - matchRank(b.name, query) || outside(a) - outside(b))
        setSuggestions(ranked.slice(0, 8))
      }).catch(() => { if (ticket === searchTicket.current) setSuggestions([]) })
    }, 450)
    return () => window.clearTimeout(timer)
  }, [typed, searchPlaces, value.state])

  const choose = (place: Place) => {
    const area = placeName(place.name)
    filledArea.current = area
    onChange({ ...placePatch(place), area })
    setSuggestions([])
    setTyped('')
    setLocalities([])
    setNote('')
  }

  return <>
    <StateCityFields state={value.state} city={value.city} required disabled={disabled} onChange={next => onChange(next)}/>
    <label className="field">
      <span>{areaLabel}{areaRequired && <b> *</b>}</span>
      {/* The list hangs from the input, not the label, which a taller neighbour in the grid can stretch. */}
      <span className="relative block">
      <input
        value={value.area}
        disabled={disabled}
        onChange={event => { filledArea.current = null; onChange({ area: event.target.value }); setTyped(event.target.value) }}
        onBlur={() => window.setTimeout(() => setSuggestions([]), 200)}
        placeholder={areaPlaceholder}
        autoComplete="off"
        aria-autocomplete="list"
      />
      {suggestions.length > 0 && <div role="listbox" aria-label="Matching places" className="absolute left-0 right-0 top-full z-20 mt-1 max-h-64 overflow-auto rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
        {suggestions.map(place => <button type="button" role="option" aria-selected={false} key={`${place.name}-${place.pincode}`} onMouseDown={event => event.preventDefault()} onClick={() => choose(place)} className="block w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-slate-50"><strong className="text-slate-900">{place.name}</strong> <span className="text-slate-500">· {place.district}, {stateName(place.state)} · {place.pincode}</span></button>)}
      </div>}
      </span>
    </label>
    <label className="field">
      <span>Pincode <b>*</b></span>
      <input inputMode="numeric" maxLength={6} value={value.pincode} disabled={disabled} onChange={event => changePincode(event.target.value)} placeholder="6 digits"/>
      {note && <small aria-live="polite">{note}</small>}
      {localities.length > 1 && <span className="mt-1 flex flex-wrap gap-1.5" aria-label="Localities with this pincode">{localities.map(place => {
        const name = placeName(place.name)
        return <button type="button" key={`${place.name}-${place.pincode}`} onClick={() => { filledArea.current = name; onChange({ area: name }) }} className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${value.area === name ? 'border-teal-500 bg-teal-50 text-teal-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>{name}</button>
      })}</span>}
    </label>
  </>
}
