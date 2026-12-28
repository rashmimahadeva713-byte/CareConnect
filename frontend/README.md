# CareConnect

CareConnect is a community resource-sharing application built with React, Vite,
Express, and SQLite. The React/Vite application in this folder is the current
database-backed experience. The root-level HTML pages are retained as legacy
prototypes and are labeled accordingly.

## Run locally

Install backend dependencies from the repository root and frontend dependencies
from this folder:

```powershell
npm.cmd install
Push-Location frontend
npm.cmd install
Pop-Location
```

Start the backend and frontend in separate terminals from the repository root:

```powershell
npm.cmd start
```

```powershell
npm.cmd run dev
```

The API uses `http://localhost:3001`; Vite prints its local URL when it starts.
Existing SQLite data is stored in `backend/careconnect.db`. `DATABASE_PATH` can
be set to use a separate database, for example in tests. Do not delete this
database to reset the application.

## Checks

Run from the repository root:

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test
npm.cmd run test:e2e
node --check backend\server.js
```

The browser test uses a temporary SQLite database and uploads directory, then
removes them. Install Playwright Chromium once before running it:

```powershell
Push-Location frontend
npx.cmd playwright install chromium
Pop-Location
```

To bootstrap the first administrator, register a normal account, then run this
operator-only command from the repository root:

```powershell
node backend\scripts\promote-admin.js <existing-user-email>
```

## Current service limitations

- Password reset is a development demonstration: no email is sent, the token is
  returned to the caller, and tokens are held in memory. Production requests
  return a service-unavailable response until email delivery is configured.
- Contact submissions are saved in the `contact_messages` table; automatic
  email notification and an administrative inbox are not configured.
- Express sessions are stored in the SQLite `sessions` table and survive backend
  restarts. Production still requires `SESSION_SECRET`, `CLIENT_ORIGINS`,
  `TRUST_PROXY`, secure cookie settings and a SQLite backup procedure.
- Donation listings are public and omit donor identifiers. Direct donor-to-
  recipient messaging is not currently provided.
