# 🫆 Vibz — tokenize your fomo.family profile or feed

**Vibz** turns a [fomo.family](https://fomo.family) **profile or feed** into a token and launches it
on **[Montra](https://montramarkets.xyz)** — the launchpad on **Elysium**, Kinetiq's Hyperliquid L2.
Drop your handle, pick what you're tokenizing (your profile or your feed), we draft the coin (name,
ticker, bio, avatar, launch thread), you tune it, and deploy in one signed transaction.
Non-custodial: every transaction is signed by your own wallet.

> Vibz is a third-party interface to the Montra protocol, not an official Montra, Kinetiq or
> fomo.family product. Not financial advice.

## ✨ What it does

- **Handle → profile coin:** paste your fomo.family handle and we draft a launch-ready package —
  name, ticker, one-line hook, profile lore, vibe tags, an X launch thread, and an avatar.
- **One-transaction launch:** each profile launches in its own **Uniswap v4 pool** with the whole
  supply locked as liquidity from block one. No bonding curve, no migration; graduation is a line
  in the pool (~16.8× the opening price).
- **Fee tiers:** pick a trading fee of 1%, 2%, 3%, 5% or 10%, an optional anti-snipe window, and
  an optional first buy that lands inside the launch transaction.
- **Paired assets:** native HYPE, or any quote Montra has enabled (KNTQ and more) — only pairs with
  an enabled launch row on the factory are offered.
- **Trade:** buy/sell any profile coin from its page through Montra's `LaunchRouter`, with
  router-quoted estimates after every fee.
- **Creator fees:** routed to the fomo.family profile's wallet (or to holders as rewards), claimed
  from the coin's page via the pool's hook.
- **Non-custodial:** `wagmi` + `viem` + RainbowKit; the user's wallet signs every transaction.

## 🧱 Architecture

```
Frontend (Next.js, Vibz UI)
   → ProfileStudio (handle → drafted package → editable launch form)
   → DeployButton → Montra metadata upload → LaunchFactory.launch() → Uniswap v4 pool
   → Wallet (wagmi/viem, Elysium 99901, sends through the Montra RPC)
```

| Path | Contents |
|---|---|
| `src/lib/montra/` | Address book (registry), ABIs, launch adapter, metadata upload, public-API client |
| `src/lib/ai/` | Profile-package generation, avatar image, deterministic SVG fallback, ticker check |
| `src/lib/chain.ts` | Elysium chain definition (id 99901, HYPE) |
| `src/app/api/montra/*` | `launch-options`, `token`, `token/chart`, `prices` |
| `src/app/api/*` | `generate`, `launches`, `upload`, `img`, `fomo`, comments |
| `src/app/`, `src/components/` | Landing, launch studio, explore, profile-coin page, design system |

## 🚀 Running

```bash
cp .env.example .env.local   # set BANKR_API_KEY (or ANTHROPIC_API_KEY) to enable drafting
npm install
npm run dev                  # http://localhost:3000
```

Without a drafting key, drafting is disabled — users fill the launch fields by hand and upload an
avatar; the on-chain launch still works. Image storage (KV/Upstash) powers avatar uploads and the
feed; without it, on-chain reads still work.

## 🔑 Environment

See [`.env.example`](./.env.example): drafting provider keys, image storage (Vercel KV /
Upstash), WalletConnect project id, and chain/explorer/Montra overrides.

## ⚠️ Notes

- Elysium takes transactions through its inbox on HyperEVM. The wallet's RPC is the
  [Montra RPC](https://montramarkets.xyz/docs/rpc), which forwards Montra launches, trades and
  claims; they usually land within 30 seconds. Gas is paid in HYPE.
- Token symbols aren't unique on-chain; the ticker check is a collision **warning**, not a
  reservation.

## 🧱 Stack

Next.js 14 (App Router) · TypeScript · Tailwind · wagmi + viem + RainbowKit · zod.
