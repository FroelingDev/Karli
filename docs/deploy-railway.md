# Deploying Karli on Railway

Karli supports **both** open-source self-hosting and a fully hosted **Karli Cloud** SaaS — and both run 100% on **Railway** (no Vercel required).

---

## Option A: Host Karli Cloud (Multi-User SaaS, 100% on Railway)

Users visit your Railway domain (or open the Karli Desktop app), sign in with Supabase Auth, and Karli Cloud automatically spins up a dedicated, isolated `@karli/daemon` service + persistent `/data` volume on Railway for each user.

### Architecture on Railway

- **Control Plane + Web App (`apps/cloud/Dockerfile`)**: One Railway service serving the Karli Web UI (`apps/desktop/dist`) on `/*` and the provisioning API (`/api/cloud/instance`, `/api/cloud/provision`, `/api/cloud/config`) on the same origin.
- **Per-User Daemons (`infra/daemon/Dockerfile`)**: Automatically provisioned on first sign-in via Railway's Public GraphQL API v2 (`https://backboard.railway.com/graphql/v2`). Each user gets:
  - Their own Railway service (`karli-user-<shortId>`)
  - A persistent volume mounted at `/data` (SQLite DB, files, memory, artifacts)
  - A unique 256-bit `KARLI_DAEMON_TOKEN`
  - An automatic HTTPS/WSS `*.up.railway.app` domain
- **Supabase**: Handles user auth (`auth.users`), Row Level Security (`public.cloud_instances`), and encrypted mobile sync.

### Setup Steps

1. **Apply the Supabase migration**
   Run the new cloud instances migration against your Supabase project:
   ```bash
   supabase db push
   ```
   Migration file: `supabase/migrations/20261218000001_cloud_instances.sql`.

2. **Create a Railway project & API token**
   - Create a project on [railway.com](https://railway.com) (e.g. `karli-cloud`).
   - Copy your **Project ID** and **Environment ID** (e.g. `production`) from Project Settings / Command Palette (`⌘K` → Copy Project ID / Environment ID).
   - Create a **Project Token** or **Account/Team Token** in Railway Settings → Tokens (`RAILWAY_API_TOKEN`).

3. **Deploy the Karli Cloud service (`apps/cloud`)**
   - In your Railway project, click **New Service → GitHub Repo** and select this repository.
   - Set **Config as Code / Railway Config File** to `apps/cloud/railway.json` (or set Dockerfile path to `apps/cloud/Dockerfile`).
   - Generate a public domain (e.g. `app.yourdomain.com` or `*.up.railway.app`) in Service → Networking.

4. **Configure Railway service variables**
   Set these environment variables on the `apps/cloud` service:

   | Variable | Required | Description |
   | --- | --- | --- |
   | `SUPABASE_URL` | Yes | Your Supabase project URL (`https://xxx.supabase.co`) |
   | `SUPABASE_ANON_KEY` | Yes | Your Supabase publishable/anon key |
   | `SUPABASE_SERVICE_ROLE_KEY` | Yes | Server-only service role key (never sent to browser) |
   | `RAILWAY_API_TOKEN` | Yes | Railway GraphQL API v2 token |
   | `RAILWAY_PROJECT_ID` | Yes | Target Railway project ID for per-user daemons |
   | `RAILWAY_ENVIRONMENT_ID` | Yes | Target Railway environment ID (e.g. production) |
   | `KARLI_RAILWAY_DAEMON_IMAGE` | One of Image/Repo | Prebuilt Docker image of `infra/daemon/Dockerfile` (fastest boot, ~10–15s) |
   | `KARLI_RAILWAY_DAEMON_REPO` | One of Image/Repo | GitHub repo slug (e.g. `YourOrg/karli`) if building from source |
   | `KARLI_RAILWAY_DAEMON_BRANCH` | No | Branch when using `KARLI_RAILWAY_DAEMON_REPO` (default: `main`) |
   | `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `OPENROUTER_API_KEY` / `GEMINI_API_KEY` | Optional | Managed AI keys forwarded to newly provisioned user daemons |
   | `COMPOSIO_API_KEY` | Optional | Managed Composio key for 250+ app integrations |

   > **Tip:** `apps/cloud` injects `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `cloudEnabled` into `index.html` at request time via `window.__KARLI_RUNTIME_CONFIG__`, so you do not need to rebuild the Docker image when changing environment variables.

5. **Optional: Connect the Electron Desktop App to your Karli Cloud**
   Set `VITE_KARLI_CLOUD_URL=https://app.yourdomain.com` in `apps/desktop/.env.local` before building the Desktop app. Signed-in desktop users will automatically connect to their Railway-hosted daemon (with an option to switch to their local Mac anytime).

---

## Option B: Self-Host a Single-User Karli Daemon on Railway (Open Source)

If you just want to run Karli for yourself on your own Railway account — with zero Supabase account required:

1. Create a new Railway service from this repository.
2. Point **Railway Config File** to `infra/daemon/railway.json` (which builds `infra/daemon/Dockerfile` with `/health` checks).
3. Attach a **Volume** mounted at `/data` (keeps SQLite threads, memory, and artifacts across redeploys).
4. Set environment variables:
   - `KARLI_DAEMON_TOKEN=<generate-a-long-random-secret>`
   - At least one provider key (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY`, or `GEMINI_API_KEY`)
5. Generate a public Railway domain (`https://my-karli.up.railway.app`).
6. Open Karli Desktop → click **Connect my own server** → paste your Railway URL and `KARLI_DAEMON_TOKEN`.
