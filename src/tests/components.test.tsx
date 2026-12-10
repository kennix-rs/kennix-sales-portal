import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it } from 'vitest'
import App from '../App'
import { AuthProvider } from '../contexts/AuthContext'
import { DataProvider } from '../contexts/DataContext'
import { ToastProvider } from '../contexts/ToastContext'
import { previewUsers } from '../data/fixtures'

function renderAt(path: string, userId?: string) {
  localStorage.clear()
  if (userId) localStorage.setItem('kennix.sales.auth.v1', JSON.stringify(previewUsers.find(user => user.id === userId)))
  return render(<MemoryRouter initialEntries={[path]}><AuthProvider><ToastProvider><DataProvider><App/></DataProvider></ToastProvider></AuthProvider></MemoryRouter>)
}

beforeEach(() => localStorage.clear())

describe('Sales portal', () => {
  it('shows an empty sign-in form with no preview accounts', () => {
    renderAt('/login')
    expect(screen.getByText('Sign in to your Kennix sales workspace.')).toBeInTheDocument()
    for (const user of previewUsers) expect(screen.queryByText(user.name)).not.toBeInTheDocument()
    expect(screen.queryByText(/Preview accounts|Preview@123/)).not.toBeInTheDocument()
    expect(screen.getByLabelText(/Work email/)).toHaveValue('')
  })

  it('shows the whiteboard tiles on the home page for an executive', async () => {
    renderAt('/home', 's-ishaan')
    const tile = async (label: string) => (await screen.findByText(label)).closest('a')!
    // Ishaan's unconfirmed Telesales meetings: Varun Sehgal, Arnav Chopra and Lakshay Gupta.
    expect(within(await tile('New leads')).getByText('3')).toBeInTheDocument()
    expect(within(await tile('Land sourcing leads')).getByText('5')).toBeInTheDocument()
    expect(await tile('Overdue tasks')).toHaveAttribute('href', '/tasks?view=overdue')
    expect(screen.getByText('Pipeline by stage', { selector: 'h2' })).toBeInTheDocument()
  })

  it('filters the leads list to land sourcing journeys from the tile link', async () => {
    renderAt('/leads?view=land-sourcing', 's-ishaan')
    expect(await screen.findByText('Neha Kapoor')).toBeInTheDocument()
    expect(screen.getByText('Pooja Malhotra')).toBeInTheDocument()
    // Own-land journeys and other executives' journeys are not listed.
    expect(screen.queryByText('Arnav Chopra')).not.toBeInTheDocument()
    expect(screen.queryByText('Deepak Yadav')).not.toBeInTheDocument()
  })

  it('goes back from the leads list to the page it was opened from', async () => {
    renderAt('/home', 's-ishaan')
    fireEvent.click((await screen.findByText('Land sourcing leads')).closest('a')!)
    expect(await screen.findByRole('heading', { name: 'Leads' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(await screen.findByRole('heading', { name: 'Your sales day' })).toBeInTheDocument()
  })

  it('goes Home from a leads list opened directly', async () => {
    renderAt('/leads', 's-ishaan')
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }))
    expect(await screen.findByRole('heading', { name: 'Your sales day' })).toBeInTheDocument()
  })

  it('opens a journey on the meeting form with the identified land in the overview', async () => {
    renderAt('/leads/KX-2026-000257', 's-ishaan')
    expect(await screen.findByRole('heading', { name: 'Pooja Malhotra' })).toBeInTheDocument()
    expect(screen.getByText('Meeting details')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Start meeting/ })).toBeInTheDocument()
    expect(screen.getByText('T · fixed by Telesales')).toBeInTheDocument()
    expect(screen.getByRole('radiogroup', { name: 'Property type' })).toBeInTheDocument()
  })

  it('shows stage alerts under the bell for a Team Lead, not for an executive', async () => {
    renderAt('/home', 's-manish')
    expect(await screen.findByRole('button', { name: /Stage alerts, \d+ unread/ })).toBeInTheDocument()
    cleanup()
    renderAt('/home', 's-ishaan')
    await screen.findByText('Your sales day')
    expect(screen.queryByRole('button', { name: /Stage alerts/ })).not.toBeInTheDocument()
  })

  it('keeps the Team page for Team Leads and Managers', async () => {
    renderAt('/team', 's-tanvi')
    expect(await screen.findByText('This area is restricted')).toBeInTheDocument()
  })

  it('shows a done meeting as a frozen summary with an Edit option', async () => {
    // Prerna Dutta: meeting done.
    renderAt('/leads/KX-2026-000226', 's-tanvi')
    expect(await screen.findByText('Meeting summary')).toBeInTheDocument()
    expect(screen.queryByText('Meeting details')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    expect(screen.getByText('Meeting details')).toBeInTheDocument()
    expect(screen.getByLabelText('Plot size unit')).toBeInTheDocument()
    expect(screen.getByText('Dimensions (measured in ft)')).toBeInTheDocument()
  })

  it('offers SV Schedule or Meeting Re-schedule after the meeting, and a call-log dropdown', async () => {
    renderAt('/leads/KX-2026-000226', 's-tanvi')
    expect(await screen.findByRole('radiogroup', { name: 'Next step' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'SV Schedule' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Meeting Re-schedule' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Log call/ }))
    const outcome = await screen.findByRole('combobox', { name: /Outcome/ })
    expect(within(outcome).getByRole('option', { name: 'SV Scheduled' })).toBeInTheDocument()
    expect(within(outcome).getByRole('option', { name: 'Payment Done' })).toBeInTheDocument()
  })

  it('says when a visit was marked done from a call, without location check-ins', async () => {
    localStorage.clear()
    const { LocalSalesService } = await import('../services/salesService')
    const service = new LocalSalesService()
    const tanvi = previewUsers.find(user => user.id === 's-tanvi')!
    const state = await service.getState()
    const lead = state.leads.find(item => item.journeyId === 'KX-2026-000226')!
    // Prerna Dutta: book a re-scheduled meeting, then mark it done from a call.
    await service.scheduleVisit(lead.journeyId, 'Follow-up Meeting', new Date('2026-11-20T06:00:00Z').toISOString(), 'South City, Ludhiana', tanvi)
    await service.logCall(lead.journeyId, { outcome: 'Meeting Done', notes: 'Met again at our office' }, tanvi)
    const saved = localStorage.getItem('kennix.sales.state.v3')!
    localStorage.setItem('kennix.sales.auth.v1', JSON.stringify(tanvi))
    render(<MemoryRouter initialEntries={['/leads/KX-2026-000226']}><AuthProvider><ToastProvider><DataProvider><App/></DataProvider></ToastProvider></AuthProvider></MemoryRouter>)
    expect(localStorage.getItem('kennix.sales.state.v3')).toBe(saved)
    expect(await screen.findByText(/Marked done from a call, without the location check-in/)).toBeInTheDocument()
  })
})
