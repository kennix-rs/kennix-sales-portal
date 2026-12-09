# Kennix Sales CRM

React/TypeScript preview of the KENNIX Sales portal: the stage after Telesales (and Land Sourcing for customers who need land). Built from the Sales CRM whiteboards, flow charts and the 13 voice notes of 2026-11-11. It runs in one of two modes, picked at build time:

- **API mode** (`VITE_DATA_MODE=api`, with `VITE_API_URL` pointing at the backend's `/api/v1`): `ApiSalesService` uses the KENNIX backend (`kennix-rs/kennix-backend`, `/sales/`), which enforces the same rules with the same messages and answers in this portal's own shapes. Sign-in uses real accounts (JWT); check-ins send the location and the backend works out the travel claim; the clock is the real time.
- **Preview** (the default): `LocalSalesService` keeps its own sample data in `localStorage`, on a demo clock that starts Mon 16 Nov 2026, 10:00 IST.

## Preview logins

Password `Preview@123` for all. The sign-in page offers these accounts only in `npm run dev` and in the browser preview mode; a build on the live API (`VITE_DATA_MODE=api`) neither shows them nor contains the password, unless `VITE_PREVIEW_LOGINS=true`. The accounts:

- `ishaan.bhatia@kennix.in`: Sales Executive (reports to Manish)
- `tanvi.arora@kennix.in`: Sales Executive (reports to Manish)
- `manish.kohli@kennix.in`: Sales Team Lead (reports to Rakesh)
- `rakesh.menon@kennix.in`: Sales Manager

Executives see their own journeys, Team Leads their team's, Managers everything. Team Leads and Managers also get stage alerts under the bell.

## Workflow

- **Intake:** journeys arrive from Telesales with the Sales meeting already fixed, in two queues: *New Leads* (own land) and *New Lead for Land Sourcing* (also sent to Land Sourcing, which reports when land is identified). The meeting shows on the calendar straight away.
- **Home:** tiles for New leads (meetings to reconfirm), Overdue tasks, Calendar (today), Interested and Land sourcing leads, plus today's schedule, the pipeline by stage and the count sent back to Telesales.
- **Calendar:** a dot on each day with meetings; click a day to list them below. Meetings fixed by Telesales are marked **T**.
- **Stages:** In Process (RNR, Plan Postponed, Call Back Later, Switch Off) → Meeting Scheduled → Meeting Done → SV Scheduled → SV Done → Interested → Under Negotiation → Closed (deal closed) → Payment Received (token paid), or Dead; or Sales Rejected.
- **Calls:** every call has an outcome, picked from a dropdown, and a comment, which joins the feedback thread Telesales started. Picking a stage (Meeting Scheduled, Meeting Done, SV Scheduled, SV Done, Interested, Closed, Payment Done) moves the journey there, forward only, through the same checks as the tabs; SV Scheduled can be picked before any meeting. The In Process outcomes need a next-call time. **After 5 of them within 3 days** the journey goes back to Telesales as *Sales rejected*.
- **Not interested:** before any meeting or site visit the journey goes back to Telesales (*Sales rejected*, with a comment); after one it is marked Dead.
- **Meetings and site visits:** the executive taps *Start meeting*, *Arrived at client location* and *Meeting completed* (and the same for site visits); each step stamps the location. A completed visit raises a travel claim.
- **Meeting form:** customer details (editable) plus individual or group (family, friends or community), own land or need land, property type, plot registration and government approval (own land), budget, payment plan, plot size (number plus Sqft, Sqyds or Cents), dimensions (measured in ft), approximate built area, decision maker and next action. All of it is required to mark the meeting done; the details then show as a summary with an Edit option. After the meeting the next step is *SV Schedule* or *Meeting Re-schedule* (stays at Meeting Done).
- **Site visit form:** the type of package (Basic, Standard, Luxury or Ultra Luxury, with an indicative cost from the website's per-sq-ft rates; shown in the Sales summary and to the architect), actual site visited, road access (road-facing width and road width when yes), 2 photos, property documents (optional), verbal soil test and borewell provision. A land sourcing journey can have a site visit only once land is identified. Once done, it shows as a summary with an Edit option.
- **Interested → quotation → closing:** marking a customer interested shares their details with the Architecture team and fixes a requirement call. The architect uploads the detailed quotation as an attachment (actual price may vary ±20%); Sales shares it with the client on WhatsApp, which moves it to Under Negotiation, and the customer sees it in the Client Portal. *Deal closed* moves it to Closed; the token amount (about ₹2–3 lakh) moves it to Payment Received, followed by a handover call with the customer, the architect and Sales. Payment Received, Dead and Sales Rejected journeys are read-only.
- **Stage alerts:** Meeting Done, SV Done, Interested, Quotation shared, Closed and Payment Received alert the owner's Team Lead and Manager under the bell.
- **Travel reimbursement:** claims per visit, approved or rejected by a Team Lead or Manager (not their own). Preview policy, to be confirmed: road distance ≈ 1.3 × the straight line from start to arrival, doubled for the return, at ₹9/km.

## Sample data

The first 13 journeys are exactly the ones the Telesales demo sends to Sales: same IDs, customers, meeting times and Land Sourcing status (257, 260 and 266 have land identified). Twelve earlier own-land journeys fill the later stages. Anita Rawat was sent back to Telesales before her meeting; Sameer Khan has 4 unanswered attempts, so the next one sends him back. The preview clock starts at Monday 16 Nov 2026, 10:00 IST. Saved data uses `kennix.sales.state.v3`. Locations are simulated (from the nearest KENNIX office to the customer's city); set `VITE_USE_DEVICE_GPS=true` to use the device GPS.

## Run and check

API mode against a local backend: `VITE_DATA_MODE=api npm run dev -- --port 5176` (the backend's development CORS allows port 5176).


```bash
npm install
npm run dev -- --port 5176
npm run lint && npm run typecheck && npm test && npm run build
```
