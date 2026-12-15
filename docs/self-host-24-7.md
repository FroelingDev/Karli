# Running Karli 24/7 (VPS or Always-On Mac mini)

By default, Karli runs its daemon locally on your MacBook and catches up on missed schedules whenever you wake your laptop. If you want Karli running **24/7 even when your MacBook lid is closed**, deploy `@karli/daemon` on an always-on **Linux VPS** or **Mac mini**, then point Karli Desktop to it in **Settings → General → 24/7 Always-On Server**.

---

## Option 1: Always-on Mac mini (keeps native macOS Notes / Mail / Calendar / Messages)

Best option if you want 24/7 uptime **plus** native Apple Notes, Reminders, Calendar, Mail, Messages, and Apple `container` / Docker Linux VMs:

1. On your Mac mini, install Node 22 + pnpm, clone Karli, and build:
   ```bash
   pnpm install && pnpm build
   ```
2. Generate a strong Bearer token and store it in `~/.karli/.env`:
   ```bash
   mkdir -p ~/.karli
   cat <<EOF > ~/.karli/.env
   KARLI_HOST=0.0.0.0
   KARLI_PORT=4821
   KARLI_DAEMON_TOKEN=$(openssl rand -hex 32)
   EOF
   ```
3. Keep the Mac mini awake (`pmset -a sleep 0`) and enable **Start daemon at login (macOS LaunchAgent)** inside Karli Desktop on the Mac mini (or run `pnpm daemon`).
4. Connect your MacBook over [Tailscale](https://tailscale.com) (recommended — encrypted WireGuard mesh, zero open firewall ports!):
   - Open **Karli Desktop → Settings → General → 24/7 Always-On Server**
   - Select **Remote 24/7 Server**
   - URL: `http://<your-mac-mini-tailscale-host>:4821`
   - Bearer token: paste `KARLI_DAEMON_TOKEN`
   - Click **Test connection**, then **Save & Connect**.

---

## Option 2: Linux VPS with Docker Compose (5-minute setup)

Works on any $5–$10/mo VPS (Hetzner, DigitalOcean, Fly, AWS, etc.):

1. Clone Karli on your VPS and create a `.env` file with a strong Bearer token:
   ```bash
   git clone https://github.com/FroelingDev/Karli.git
   cd Karli
   echo "KARLI_DAEMON_TOKEN=$(openssl rand -hex 32)" > infra/daemon/.env
   ```
2. Boot Karli 24/7:
   ```bash
   docker compose -f infra/daemon/docker-compose.yml up -d --build
   ```
3. Verify health:
   ```bash
   curl -s http://127.0.0.1:4821/health
   ```
4. Expose safely over **Tailscale** (`KARLI_BIND_ADDR=<tailscale-ip>`) or put **Caddy / Nginx** in front with automatic HTTPS (`https://karli.yourdomain.com` → `127.0.0.1:4821`, preserving WebSocket `Upgrade` headers for `/ws`).
5. On your MacBook, open **Settings → General → 24/7 Always-On Server**, enter your server URL + `KARLI_DAEMON_TOKEN`, and click **Save & Connect**.

---

## Option 3: Linux VPS with `systemd` (bare metal, ideal for local CLIs)

If you run `claude`, `codex`, `gemini`, or `opencode` directly on the VPS:

1. Copy [`infra/daemon/karli-daemon.service`](../infra/daemon/karli-daemon.service) to `/etc/systemd/system/karli-daemon.service`.
2. Put `KARLI_DAEMON_TOKEN=<secret>` in `/etc/karli/daemon.env` (`chmod 600`).
3. Enable and start:
   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable --now karli-daemon
   ```

---

## Security Notes

- Always set `KARLI_DAEMON_TOKEN` whenever `KARLI_HOST` is not `127.0.0.1`.
- All `/api/*` endpoints and `/ws` WebSocket upgrades enforce constant-time Bearer token verification when `KARLI_DAEMON_TOKEN` is set.
- Prefer **Tailscale** or **HTTPS** (`https://` / `wss://`) so your Bearer token and chat traffic are always encrypted in transit.
