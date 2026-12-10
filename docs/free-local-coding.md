# Coding at $0: free hosted models + local ThinkPad

Goal: use real coding models without paying per-token API costs. There are two
tracks. Neither uses `openrouter/auto-code` or `openrouter/pareto-code` — both
routers require a funded paid account and bill whichever paid model they pick.

## Track A — Free hosted models (OpenRouter `:free`, $0/token)

Pick one of these pinned models in Karli under the **OpenCode** driver
(Settings → Models). Pinning a specific `:free` model is more predictable than
the `openrouter/free` router, which picks a random free model per request.
Never add a paid model to a fallback list behind a `:free` model — fallbacks
are billed.

| Model (Karli picker label) | Model ID | Why |
|---|---|---|
| OpenRouter Free · Nemotron 3.5 Super VL | `openrouter/nvidia/nemotron-3.5-super-vl:free` | 1M context, tool calling, vision; answered 20/20 in an independent Nov 2026 free-model benchmark, ~106 tok/s |
| OpenRouter Free · Flint 1.1 (coding agent) | `openrouter/recursive/flint-v1.1:free` | Built for coding agents (repo investigation, bug fixes, tests); 262K context |
| OpenRouter Free · Nemotron 3 Ultra | `openrouter/nvidia/nemotron-3-ultra-550b-a55b:free` | Largest free model (~550B total), strong reasoning/orchestration |
| OpenRouter Free · Particle-1 (1M ctx) | `openrouter/particle-ai/particle-1:free` | 1M context + tool calling |
| OpenCode Free · Flint 40B | `opencode/flint-40b-free` | Free inside OpenCode only (no OpenRouter key needed) |

Limits that actually bind (OpenRouter free tier, per account, UTC day):

- **50 requests/day** at 20 requests/minute with no purchases.
- **1,000 requests/day** after buying **$10 of credits once** (lifetime
  threshold; the $10 stays spendable on paid models). This is optional — the
  free models themselves always cost $0/token.
- Failed attempts count toward the daily cap, and popular free endpoints can
  return 429s from the upstream provider at peak times. Free models also come
  and go weekly, so if one disappears, pick another `:free` model.
- One coding task typically takes 5–20 model calls, so 50/day is only a few
  agent tasks. Treat free hosted models as a daily allowance, not unlimited.

Privacy: some free endpoints may train on prompts. If that matters, check the
provider's data policy on the model page, or use Track B (fully local).

Other $0 hosted allowances worth stacking (separate quotas, separate keys):
Google AI Studio free tier (Gemini Flash-Lite ~500/day, Flash/Hydrogen ~20/day
per project) and Groq free plan (`gpt-oss-120b`, `qwen3.8-27b`: 1,000
requests/day but only 8K tokens/minute and 200K tokens/day — short tasks only,
long agent prompts blow the token cap immediately).

## Track B — Local model on the ThinkPad (64GB RAM, truly unlimited)

A 64GB ThinkPad running Ollama gives unlimited local coding at $0 marginal
cost, with one honest caveat: unless the machine has a discrete GPU, inference
is CPU-only and RAM-bandwidth-bound. Pick a **mixture-of-experts (MoE)** model
with ~3B active parameters — a dense 27B model generates only ~2–4 tok/s on
CPU, while a 30B-A3B MoE reads ~2GB/token and runs several times faster.

Recommended pull order:

```bash
ollama pull qwen3-coder:30b          # primary: 30B-A3B MoE, ~19GB Q4_K_M, 256K ctx, tool calling
ollama pull devstral-small-2:24b       # alternative agent model, ~15GB, 384K ctx, vision
ollama pull gpt-oss:20b                # fast reasoning/tool use, ~14GB, 128K ctx
```

`qwen3-coder-next` (52GB Q4) also fits in 64GB RAM on paper, but leaves little
headroom for the OS + KV cache; start with the 30B and only try Next once the
30B is proven on your machine. Give agents a usable context window and a
quantized KV cache, or long prompts will not fit:

```bash
# Linux (systemd service)
sudo systemctl edit ollama
#   [Service]
#   Environment="OLLAMA_HOST=0.0.0.0:11434"
#   Environment="OLLAMA_CONTEXT_LENGTH=65536"
#   Environment="OLLAMA_KV_CACHE_TYPE=q8_0"
sudo systemctl restart ollama
```

### Point Karli (on the Mac host) at the ThinkPad

Karli's daemon runs on the host machine and talks to the ThinkPad over your
private network. **Use Tailscale (or another private VPN/LAN) and never expose
Ollama to the public internet** — Ollama has no authentication, so anyone who
can reach port 11434 can run up your machine.

Set these in the daemon's environment (e.g. the shell that launches Karli, or
`apps/desktop/.env.local` plumbing as applicable):

```bash
export KARLI_API_URL="http://<thinkpad-tailscale-hostname>:11434/v1/chat/completions"
export KARLI_API_MODEL="qwen3-coder:30b"   # optional; the picker selection wins
# No KARLI_API_KEY needed for a keyless local endpoint.
```

Then in Karli: driver **Direct API / Local**, model
**Local ThinkPad · Qwen3-Coder 30B (Ollama)** (or Devstral / GPT-OSS 20B).

Caveat: the Direct API driver is a chat/code-generation driver — it does not
run Karli's MCP tool loop (file edits, memory tools). For fully agentic local
coding (the model reading/editing files itself), run an agent **on the
ThinkPad** against localhost Ollama — e.g. OpenCode, Aider, or Cline with
`qwen3-coder:30b` — and use Karli for hosted/free and subscription work.

### Verify it works

```bash
# On the ThinkPad, confirm the model and context actually loaded:
ollama ps        # PROCESSOR / CONTEXT columns; want 100% in RAM, 65536 context

# From the Mac, confirm reachability (Tailscale must be up):
curl -s http://<thinkpad-tailscale-hostname>:11434/v1/chat/completions \
  -H 'Content-Type: application/json' \
  -d '{"model":"qwen3-coder:30b","messages":[{"role":"user","content":"Write a haiku about pointers"}]}'
```

## Suggested daily workflow

1. **Routine coding** (boilerplate, small fixes, tests, docs): local ThinkPad
   model — unlimited, private, no caps.
2. **Bigger/hosted tasks**: a pinned OpenRouter `:free` model in Karli until
   the daily free allowance runs out.
3. **Hard debugging/architecture**: a subscription CLI you already pay for
   (Claude Code / Codex / Gemini CLI via Karli's local drivers) — flat plan
   limits, $0 marginal API cost. That, not Auto Code, is the subscription path.
