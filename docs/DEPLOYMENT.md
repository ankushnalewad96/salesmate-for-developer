# Deployment

The app is a single Next.js service plus Postgres. A scheduled call to `/api/cron/sync` keeps marketplace data fresh: every call syncs stores not synced in the last 5 hours (oldest first, within a 4-minute budget), runs auto-apply rules, and removes demo accounts older than a day.

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | yes | Postgres connection string. Migrations in `drizzle/` run automatically at startup (guarded by an advisory lock). |
| `ENCRYPTION_KEY` | yes | 32 random bytes, base64. Encrypts marketplace credentials (AES-256-GCM). Don't change it after sellers connect accounts. |
| `CRON_SECRET` | yes | ≥16 random characters. The scheduler sends `Authorization: Bearer $CRON_SECRET`. |
| `ALLOW_SIGNUPS` | no | `false` = only the first user can sign up. |
| `SINGLE_TENANT` | no | `true` = new workspaces use the marketplace keys from env vars. Only for a private, single-seller server. |

Generate secrets:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # ENCRYPTION_KEY
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"      # CRON_SECRET
```

## Vercel

1. Import the GitHub repository at vercel.com/new (framework: Next.js, no build settings needed).
2. **Storage → Create Database → Neon (Postgres)** and connect it to the project. This sets `DATABASE_URL`.
3. **Settings → Environment Variables**: add `ENCRYPTION_KEY` and `CRON_SECRET` for Production.
4. Redeploy. `vercel.json` registers a schedule that calls `/api/cron/sync` every 30 minutes (Vercel sends the `CRON_SECRET` bearer token).
5. For a public site, keep **Settings → Deployment Protection → Vercel Authentication** off for production.

Health check: `GET /api/health`.

## Docker (any VPS)

```bash
cp .env.example .env      # set POSTGRES_PASSWORD, ENCRYPTION_KEY, CRON_SECRET
docker compose up -d --build
```

This starts Postgres 17, the app on port 3000, and a small scheduler container that calls the sync endpoint every 30 minutes. Put a reverse proxy with HTTPS (Caddy, nginx, a load balancer) in front of port 3000; session cookies are `Secure` in production.

## CI

`.github/workflows/ci.yml` runs type checking, tests, the production build and `drizzle-kit check` on every push and pull request.

## Changing the schema

Edit `src/lib/db/schema.ts`, then `npm run db:generate` and commit the new file in `drizzle/`. It is applied on the next deploy.

## Paid plans (Razorpay)

Billing is off until Razorpay keys are set. Without them every account is unlimited, which suits a self-hosted install.

1. In Razorpay, finish KYC, then go to **Account & Settings → API Keys** and generate a key. Test mode keys work for trying it out.
2. Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` in Vercel → Settings → Environment Variables.
3. In Razorpay, go to **Webhooks → Add new webhook**. Use the URL `https://<your-domain>/api/billing/razorpay`, select every `subscription.*` event, and pick a secret. Set the same secret as `RAZORPAY_WEBHOOK_SECRET`.
4. Redeploy.

How it works:
- New accounts get a 14-day trial of Growth.
- Choosing a plan opens Razorpay's hosted page, where the customer can pay with UPI AutoPay, a card or net banking. During a trial, the first charge is scheduled for the day the trial ends.
- Plans are created in Razorpay automatically on the first checkout. Prices are set in `src/lib/billing/plans.ts`.
- If a payment fails, the account keeps access for 3 days. After that the app shows the Billing page, and data is kept.

## AI assistant (open-source models)

The assistant talks to any OpenAI-compatible chat API, so it runs on open-source models.

1. Default, free: create a key at console.groq.com → API Keys (free tier, no card). Set `AI_API_KEY` on Vercel (Settings → Environment Variables) and redeploy. It uses `llama-3.3-70b-versatile`.
2. To use another provider, also set `AI_BASE_URL` and `AI_MODEL`:
   - OpenRouter: `https://openrouter.ai/api/v1`, e.g. `meta-llama/llama-3.3-70b-instruct:free` or a Qwen / DeepSeek model.
   - Together: `https://api.together.xyz/v1`, e.g. `meta-llama/Llama-3.3-70B-Instruct-Turbo`.
   - Self-hosted Ollama or vLLM: `http://<your-server>:11434/v1` and the model you pulled (no key needed). Vercel must be able to reach that server.

Each question sends a compact JSON snapshot of the workspace's data for the selected period (KPIs, the top 25 campaigns, top search terms, top 30 products, stock risks and the latest SQP week). The question and answer are stored in `ai_messages`, which also counts each plan's monthly allowance: Starter 100, Growth 500, Agency 2,000. Demo visitors get 5 questions. Free tiers have per-minute token limits; when one is hit the assistant asks the user to try again in a minute.

## Roles and the platform admin panel

Set `SUPER_ADMIN_EMAILS` to your own account email (comma-separated for several). Those accounts see "Platform admin" in the sidebar and can open `/admin`; everyone else gets a 404 there.

- **Platform admin** (`/admin`): every customer with plan, status, MRR, usage and last sign-in; signups and churn by month; revenue by plan. Per customer: extend the trial, give a plan for free (not counted in MRR), end access, suspend or restore, and "View as this person" for support (a one-hour session with a red banner; "Back to platform admin" returns you). `/admin/plans` edits each plan's price and limits.
- **Workspace roles** (Team & settings, per workspace, so per client):
  - Owner: everything, including billing, the plan and deleting the workspace.
  - Admin: team, clients, stores and settings.
  - Manager: works on the clients they're added to (uploads, syncs, rules, boards).
  - Analyst: read-only, can export.
  - Client (brand): the brand's own read-only login; sees that workspace's reports only, never Stores, Clients, Team, Billing or Automation.

Every action and API route checks the role on the server. Client workspaces created by an admin are billed to the agency owner, and agency admins are added to each new client automatically.
