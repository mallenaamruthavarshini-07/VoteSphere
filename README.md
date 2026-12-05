# VOTESPHERE — runnable development foundation

A multi-organization election management platform with React/Vite + FastAPI + SQLAlchemy.
This package is a functional development MVP, not a certified election system.

## Requirements
- Python 3.11+ (Python 3.14 may work, but if a dependency has no wheel, use Python 3.12)
- Node.js 20+
- VS Code

## 1. Backend setup (PowerShell)
Open a terminal:
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
python -m uvicorn app.main:app --reload --port 8000
```
API: http://127.0.0.1:8000
Swagger: http://127.0.0.1:8000/docs

The development database uses SQLite and is created automatically at `backend/votesphere.db`.
For PostgreSQL, set `DATABASE_URL` in `.env` to:
`postgresql+psycopg://postgres:YOUR_PASSWORD@localhost:5432/votesphere_db`
Then install dependencies again (psycopg is included).

## 2. Frontend setup (new terminal)
```powershell
cd frontend
npm install
npm run dev
```
Open http://localhost:5173

## Public link and phone installation

The frontend is an installable Progressive Web App (PWA). A public install link requires deploying the frontend, API, and database; this project cannot be given a public link until those services are created in a hosting account. Render can host the API and persistent PostgreSQL database, with the frontend as a static site.

1. Push the project to a Git provider. The root `.gitignore` excludes local `.env` files, the development database, uploads, virtual environments, and build output. Never commit secrets or voter data.
2. Create a managed PostgreSQL database and a Python web service using `backend` as its root directory:
   - Build command: `pip install -r requirements.txt`
   - Start command: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
   - Set `APP_ENV=production`, `DATABASE_URL`, a random `JWT_SECRET` of at least 32 characters, a random `PLATFORM_ADMIN_KEY` of at least 32 characters, `CORS_ORIGINS` to the final frontend HTTPS origin, and the SMTP settings below.
   - Attach persistent storage for `backend/uploads`; organization registration uploads duty-card files there.
3. Create a static site using `frontend` as its root directory:
   - Build command: `npm ci && npm run build`
   - Publish directory: `dist`
   - Set `VITE_API_URL` to the API's HTTPS URL ending in `/api`, for example `https://your-api-host.example/api`.
4. Once the frontend URL is assigned, set the API's `CORS_ORIGINS` to that exact origin and redeploy the API.

Set `SMTP_EMAIL` and `SMTP_APP_PASSWORD` in the API host's secret environment settings so OTP login can email users. Do not send these values in chat or commit them. The backend accepts standard PostgreSQL URLs and uses the installed Psycopg driver. Production startup rejects SQLite and the development JWT/platform keys.

After deployment over HTTPS, users can install the same link:
- Android: open it in Chrome and choose **Install app** or **Add to Home screen**.
- iPhone: open it in Safari, tap **Share**, then **Add to Home Screen**.

Hosting providers may charge for persistent databases, storage, or always-on services. This project remains a development demo and is not certified for legally binding elections.

## Demo flow
1. Register an organization from the homepage.
2. For local development, platform approval can be performed in Swagger:
   `POST /api/platform/organizations/{organization_id}/review` with `{"decision":"approve"}`.
   This endpoint requires `X-Platform-Key` matching `PLATFORM_ADMIN_KEY` in backend `.env`.
3. Login as organization admin with email/password. In development, OTP is returned by the API response and printed in backend logs.
4. Create an election, add positions, register eligible voters, create candidates or approve nominations.
5. Register voter and use OTP; cast a ballot; view live candidate vote totals and the graph in Admin Reports.

## Important security boundaries
- OTP is a development delivery stub. It is NOT sending SMS/email. Replace it with a verified SMS/email provider before public release.
- JWT signing key and platform key must be changed before deployment.
- Admin results routes require an authenticated Admin and tenant ownership.
- Voter identity is kept in a participation table separate from anonymous ballot payloads. This starter does not claim cryptographic anonymity: production election systems need a reviewed protocol, unlinkable credential design, careful timestamp/log handling, key management and independent security review.
- SQLite is for local development. Use managed PostgreSQL for deployment.
- Do not use this starter for legally binding public elections without legal review, independent security audit and required certification.
