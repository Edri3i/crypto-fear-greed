# Crypto Fear & Greed Intelligence

Runs entirely on GitHub: **Actions** (every 4h) fetches real data, computes the indices and commits JSON to `docs/data/`; **Pages** serves the dashboard from `docs/`.

## Setup (one time)
1. Add `.github/workflows/update.yml` (see the workflow in the project instructions)
2. Settings -> Pages -> Source: **GitHub Actions**
3. Settings -> Actions -> General -> Workflow permissions: **Read and write**
4. (Optional) Settings -> Secrets -> Actions -> `CMC_API_KEY` for the CoinMarketCap Fear & Greed comparison
5. Actions -> **update** -> Run workflow

## Data
| Source | Used for | Key |
|---|---|---|
| CoinGecko | top-300 list, market cap, BTC dominance | no |
| Binance public market data | 4H/1D candles: momentum, RSI, volatility, volume | no |
| Hyperliquid public API | funding, open interest, whale positions | no |
| Alternative.me | Fear & Greed (sentiment group + comparison) | no |
| CoinMarketCap | Fear & Greed comparison | optional |

Missing data is shown as Missing, excluded from the score and its weight is redistributed; coverage and confidence are always shown. Nothing is faked or zero-filled.

## Current limits (MVP)
- On-chain group (20%) and per-coin social sentiment are Missing: no reliable free source wired yet.
- CoinGecko Fear & Greed comparison is Missing (no free public endpoint used).
- History starts at the first run (no backfill). 4H and 1D are computed from their own candles; indices use closed candles only.
- Normalisation uses fixed ranges in `config.json`, not yet optimised. Backtesting is the next phase and is not implemented.
- Whales = largest accounts on Hyperliquid's public leaderboard (anonymous addresses).

## Layout
`src/sources.py` (APIs) · `src/scoring.py` (normalisation/weights) · `src/run.py` (pipeline, alerts, storage) · `docs/` (dashboard + data)
