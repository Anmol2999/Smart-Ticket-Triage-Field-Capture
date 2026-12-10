# Smart Ticket Triage & Field Capture

Issue and incident triage project based on `Smart_Ticket_Triage_Assessment.pdf`. The backend is implemented first, as requested. It provides the API, relational data model, role enforcement, image storage, AI tool workflow, and audit trail that the web dashboard and field app will use.

## Assessment requirements covered by the backend

- Node.js REST API using Express and SQLite (relational SQL, accessed with prepared statements).
- Ticket fields: id, title, description, optional image URL, priority (`LOW`, `MEDIUM`, `HIGH`), status (`OPEN`, `TRIAGED`, `RESOLVED`), agent summary, creator, duplicate flag, and timestamps.
- Agent logs: id, ticket id, tool name, JSON input/output, timestamp.
- JWT authentication and role middleware for `REPORTER` and `MANAGER`.
- Reporter can submit tickets and see their own ticket statuses. Manager can see all tickets and execution traces.
- Image attachment upload (JPEG, PNG, WebP, GIF; maximum 10 MB).
- Manager-only AI triage via Google's `@google/genai` Node.js SDK and a multi-step function-tool loop. The agent tools search similar tickets, check a stored SLA policy, and stage a proposed decision.
- Each tool invocation and result is persisted. Triage only sets `TRIAGED`; a manager must explicitly approve, change priority, or resolve.
- `GET /health` for a simple service health check.

## Backend quick start

Requirements: Node.js 20+, npm, and a Gemini API key for live AI triage. The default `gemini-3.5-flash-lite` model is [available on Google's free tier](https://ai.google.dev/gemini-api/docs/pricing), subject to your project's [rate limits](https://ai.google.dev/gemini-api/docs/rate-limits).

```powershell
cd backend
npm install
Copy-Item .env.example .env
```

On Windows, npm may fail to run `better-sqlite3`'s install script when the checkout path contains `&`. If that happens, map the project root to a temporary drive letter and run `npm install` from `T:\backend`, then remove the mapping with `subst T: /D`.

Get a key from [Google AI Studio](https://aistudio.google.com/apikey). Edit `backend/.env`: set a long random `JWT_SECRET`, set `GEMINI_API_KEY` to your key, and keep `GEMINI_MODEL=gemini-3.5-flash-lite` unless you choose another available model. The remaining values work for local development. Initialize the demo accounts and SLA rules, then start the API:

```powershell
npm run db:seed
npm run dev
```

The API listens at `http://localhost:4000`. SQLite is created at `backend/data/tickets.sqlite`; uploads are stored under `backend/uploads/`. Both paths can be changed in `.env`. Attachment access is authenticated: managers can view all ticket images and reporters can view their own. `CLIENT_ORIGIN` restricts browser CORS, and `API_PUBLIC_ORIGIN` configures the API origin permitted by the backend content security policy.

Demo accounts (local development only):

| Role | Email | Password |
|---|---|---|
| Reporter | `reporter@example.com` | `Reporter123!` |
| Manager | `manager@example.com` | `Manager123!` |

Passwords are stored as salted scrypt hashes. Seed is idempotent: it creates the accounts only if they do not already exist.

## REST API walkthrough

All routes except `GET /health` and login require `Authorization: Bearer <token>`. Login returns a JWT and a safe user object. Use multipart form data for ticket submission; the `image` field is optional.

```powershell
$base = 'http://localhost:4000'
$login = Invoke-RestMethod "$base/api/auth/login" -Method Post -ContentType 'application/json' -Body (@{ email = 'reporter@example.com'; password = 'Reporter123!' } | ConvertTo-Json)
$reporterHeaders = @{ Authorization = "Bearer $($login.token)" }
$ticket = Invoke-RestMethod "$base/api/tickets" -Method Post -Headers $reporterHeaders -Form @{ title = 'VPN login fails'; description = 'Authentication fails for every field reporter.' }
# To attach a photo, add: image = Get-Item 'C:\path\to\incident-photo.jpg'
```

Sign in as a manager to review the ticket, run triage and inspect each tool input/output, then approve the proposed priority or resolve it:

```powershell
$manager = Invoke-RestMethod "$base/api/auth/login" -Method Post -ContentType 'application/json' -Body (@{ email = 'manager@example.com'; password = 'Manager123!' } | ConvertTo-Json)
$managerHeaders = @{ Authorization = "Bearer $($manager.token)" }
Invoke-RestMethod "$base/api/tickets" -Headers $managerHeaders
Invoke-RestMethod "$base/api/tickets/$($ticket.ticket.id)/triage" -Method Post -Headers $managerHeaders
Invoke-RestMethod "$base/api/tickets/$($ticket.ticket.id)/approve" -Method Patch -Headers $managerHeaders -ContentType 'application/json' -Body (@{ status = 'TRIAGED' } | ConvertTo-Json)
```

## API contract

| Method and route | Access | Request / result |
|---|---|---|
| `GET /health` | Public | `{ status: "ok", service: ... }` |
| `POST /api/auth/login` | Public, rate limited | JSON `{ email, password }`; returns `{ token, user }` |
| `POST /api/tickets` | Reporter | Multipart `title`, `description`, optional `image`; creates an `OPEN` ticket with `MEDIUM` initial priority |
| `GET /api/tickets` | Reporter or manager | Reporter sees own tickets; manager sees all tickets and full agent logs |
| `POST /api/tickets/:id/triage` | Manager | Runs agent tools and stages a `TRIAGED` recommendation; requires `GEMINI_API_KEY` |
| `PATCH /api/tickets/:id/approve` | Manager | JSON optional `status` (`TRIAGED` or `RESOLVED`) and `priority`; applies the manager's decision to a triaged ticket |

Image attachments are delivered through an authenticated ticket-image route: managers can view all ticket images and reporters can view their own. The API deliberately limits CORS to `CLIENT_ORIGIN`; set it to the web dashboard origin when that client is deployed. `API_PUBLIC_ORIGIN` controls the API origin allowed by the backend's content security policy.

## Web manager console

The React + Vite console at `web/` polls for new reports, shows attachments and current state, runs manager-only AI triage, expands each persisted tool input/output, and offers Approve, Escalate, and Resolve actions.

```powershell
cd web
Copy-Item .env.example .env
npm install
npm run dev
```

The default web URL is `http://localhost:5173`, matching the backend CORS setting. Sign in with the manager demo account above.

## Mobile reporter app

The Expo React Native app at `mobile/` offers a reporter sign-in, title/description form, camera and photo-library attachment, multipart API submission, and a status feed that refreshes every seven seconds (pull to refresh is also available). JWTs are stored in the platform secure store. The project uses Expo SDK 58 and its matching image-picker and secure-store modules, based on Expo's published SDK compatibility table and module installation guidance ([SDK 58](https://expo.dev/sdk), [image picker](https://docs.expo.dev/versions/latest/sdk/imagepicker/), [secure store](https://docs.expo.dev/versions/v58.0.0/sdk/securestore/)).

```powershell
cd mobile
Copy-Item .env.example .env
npm install
npm start
```

Adjust `EXPO_PUBLIC_API_URL` in `mobile/.env` for the target: use `http://localhost:4000` in the iOS simulator, `http://10.0.2.2:4000` in the Android emulator, or the development computer's LAN IP on a physical phone. The phone and development computer must be on the same reachable network.

## End-to-end walkthrough

1. Start the backend, web console, and Expo app in three terminals. Make sure the backend has a valid `GEMINI_API_KEY` in `backend/.env`.
2. Sign in to the mobile app as `reporter@example.com` / `Reporter123!`, submit an incident with a photo, and confirm it appears in the reporter's live feed as `OPEN`.
3. Sign in to the web console as `manager@example.com` / `Manager123!`. The report appears in the field inbox with the attachment.
4. Select **Run AI triage**. The backend calls the similar-ticket and SLA tools through the Gemini SDK, passes their results back to the model, then stages a proposed decision. The UI shows the summary, priority, duplicate hint, and expandable trace for every tool call.
5. Select **Approve**, **Approve & Escalate**, or **Resolve**. The reporter feed reflects the resulting status on its next refresh. The agent cannot take this final human action.

## Submission checklist

- [x] Node.js + Express + SQL backend, ticket and agent-log data models, JWT auth, and two-role access control.
- [x] Required ticket submit, list, triage, and manager approval endpoints.
- [x] Multi-step AI function-tool agent using the official Gemini Node.js SDK, similar-ticket search, SLA policy lookup, staged decision, and persisted tool trace.
- [x] React manager triage console with images, execution trace, and human review controls.
- [x] Expo field reporter app with camera/gallery photo capture, ticket submission, and live status feed.
- [x] Push the backend, web, and mobile source modules to the GitHub repository.
- [x] Prepare a local walkthrough with module setup, environment configuration, and reporter-to-manager demonstration steps.
- [x] Install dependencies in all three modules, verify the native SQLite binding, build the web app, and check Expo package compatibility.
- [ ] Perform the assessment's live device walkthrough: submit a ticket with a photo from the mobile app, run triage and inspect the trace in the web dashboard, then approve it as a manager. The isolated live API check below verifies the backend path but does not replace a demonstration on the phone and dashboard.

## Local environment notes

Dependencies are installed and lockfiles are present for all three modules. The native SQLite binding loaded successfully, the web production build passed, and Expo's local compatibility check passed. Local API verification passed for role restrictions and reporter status updates. A live Gemini SDK check with an isolated temporary database passed: PNG upload and authenticated retrieval, similar-ticket search, SLA lookup, staged `HIGH` recommendation, persisted tool trace, manager approval, and updated reporter status. Do not use the demo credentials or default configuration for production. Configure a private database, a strong secret, restrictive CORS, private or cloud image storage, and real account provisioning before deployment.
