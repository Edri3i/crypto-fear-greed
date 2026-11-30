"""Data sources. Every call returns None on failure (= Missing Data, never zero/fake).
Each source also records a compact raw copy (RAW) with fetch time; run.py stores it."""
import os, time, datetime as dt
import requests
from concurrent.futures import ThreadPoolExecutor

S = requests.Session()
S.headers["User-Agent"] = "fg-platform/0.4"
STATUS, RAW = {}, {}
CG_FNG = None  # CoinGecko's own Fear & Greed value (current value only; history is a paid endpoint)
CG = "https://api.coingecko.com/api/v3"
CMC_PUB = "https://pro-api.coinmarketcap.com/public-api"  # keyless CoinMarketCap route
HL = "https://api.hyperliquid.xyz/info"
OKX = "https://www.okx.com/api/v5"
DER = "https://www.deribit.com/api/v2/public"
EXCLUDE = set("usdt usdc dai usde fdusd usds pyusd tusd usdd usd1 susds usdtb usdg rlusd usdf gusd busd frax lusd susde usdt0 wbtc weth steth wsteth weeth cbbtc reth cbeth wbeth ezeth rseth meth lbtc tbtc solvbtc ethx bsc-usd".split())


def _now():
    return dt.datetime.utcnow().isoformat() + "Z"


def mark(name, ok):
    STATUS[name] = {"ok": bool(ok), "fetched_at": _now()}


def keep(name, data):
    RAW[name] = {"fetched_at": _now(), "ok": bool(data), "data": data}


def _req(method, url, retries=3, **kw):
    for i in range(retries):
        try:
            r = S.request(method, url, timeout=60, **kw)
            if r.status_code == 429:
                time.sleep(15 * (i + 1))
                continue
            r.raise_for_status()
            return r.json()
        except Exception:
            if i < retries - 1:
                time.sleep(2 * (i + 1))
    return None


def cg_headers():
    """Optional free CoinGecko Demo key (env CG_API_KEY) raises the rate limit; works without it too."""
    k = os.environ.get("CG_API_KEY")
    return {"x-cg-demo-api-key": k} if k else {}


def top_coins(n):
    out = []
    for p in (1, 2):
        d = _req("GET", CG + "/coins/markets", headers=cg_headers(), params={"vs_currency": "usd", "order": "market_cap_desc", "per_page": 250, "page": p})
        if not d:
            break
        out += d
        time.sleep(4)
    mark("coingecko_markets", out)
    out = [c for c in out if c["symbol"].lower() not in EXCLUDE][:n]
    keep("coingecko_markets", [[c["id"], c["symbol"], c["current_price"], c["market_cap"], c.get("total_volume"), c.get("price_change_percentage_24h")] for c in out])
    return out or None


def btc_dominance():
    """/global gives BTC dominance and (since late 2026) CoinGecko's Fear & Greed value on all plans."""
    global CG_FNG
    d = _req("GET", CG + "/global", headers=cg_headers())
    try:
        v = d["data"]["market_cap_percentage"]["btc"]
    except Exception:
        v = None
    try:
        CG_FNG = float(d["data"]["fear_and_greed_index"]["value"])
    except Exception:
        CG_FNG = None
    mark("coingecko_global", v is not None)
    keep("coingecko_global", {"btc_dominance": v, "fear_and_greed": CG_FNG} if v is not None else None)
    return v


def klines(sym, tf, limit=200):
    """Closed candles only: (open_ts_ms, close, quote_volume). Binance public market-data mirror."""
    d = _req("GET", "https://data-api.binance.vision/api/v3/klines", params={"symbol": sym + "USDT", "interval": tf, "limit": limit})
    if not d:
        return None
    now = int(time.time() * 1000)
    return [(r[0], float(r[4]), float(r[7])) for r in d if r[6] < now]


def _hl_name(n):
    return (n[1:] if n.startswith("k") and n[1:].isupper() else n).upper()


def hl_assets():
    d = _req("POST", HL, json={"type": "metaAndAssetCtxs"})
    out = {}
    try:
        for u, c in zip(d[0]["universe"], d[1]):
            if u.get("isDelisted"):
                continue
            px = float(c["markPx"])
            out[_hl_name(u["name"])] = {"funding": float(c["funding"]), "oi_usd": float(c["openInterest"]) * px, "vol24": float(c["dayNtlVlm"])}
    except Exception:
        out = {}
    mark("hyperliquid_assets", out)
    keep("hyperliquid_assets", {k: [v["funding"], round(v["oi_usd"])] for k, v in out.items()} if out else None)
    return out or None


def hl_whales(n):
    """Aggregate open positions of the n largest accounts on the public Hyperliquid leaderboard.
    Accounts are anonymous addresses; nothing is claimed about who they are."""
    lb = _req("GET", "https://stats-data.hyperliquid.xyz/Mainnet/leaderboard")
    try:
        rows = sorted(lb["leaderboardRows"], key=lambda r: float(r.get("accountValue", 0)), reverse=True)[:n]
        addrs = [r["ethAddress"] for r in rows]
    except Exception:
        mark("hyperliquid_whales", False)
        return None
    with ThreadPoolExecutor(4) as ex:
        res = list(ex.map(lambda a: _req("POST", HL, json={"type": "clearinghouseState", "user": a}), addrs))
    pos, used = {}, 0
    for d in res:
        if not d:
            continue
        used += 1
        for ap in d.get("assetPositions", []):
            try:
                p = ap["position"]
                v, sz = abs(float(p["positionValue"])), float(p["szi"])
                e = pos.setdefault(_hl_name(p["coin"]), {"long": 0.0, "short": 0.0, "n_long": 0, "n_short": 0})
                k = "long" if sz > 0 else "short"
                e[k] += v
                e["n_" + k] += 1
            except Exception:
                pass
    mark("hyperliquid_whales", used)
    keep("hyperliquid_whales", {"accounts": used, "positions": {k: [round(v["long"]), round(v["short"])] for k, v in pos.items()}} if used else None)
    return {"accounts": used, "positions": pos} if used else None


def fng_alt():
    d = _req("GET", "https://api.alternative.me/fng/", params={"limit": 1})
    try:
        v = int(d["data"][0]["value"])
    except Exception:
        v = None
    mark("alternative_me_fng", v is not None)
    keep("alternative_me_fng", {"value": v} if v is not None else None)
    return v


def fng_history():
    """Alternative.me daily history {YYYY-MM-DD: value} (used only for backtest comparison)."""
    d = _req("GET", "https://api.alternative.me/fng/", params={"limit": 0})
    try:
        return {dt.datetime.utcfromtimestamp(int(x["timestamp"])).strftime("%Y-%m-%d"): int(x["value"]) for x in d["data"]}
    except Exception:
        return None


def fng_cmc():
    """CoinMarketCap Fear & Greed. Works keyless (/public-api); a key (env CMC_API_KEY) is optional."""
    key, d = os.environ.get("CMC_API_KEY"), None
    if key:
        d = _req("GET", "https://pro-api.coinmarketcap.com/v3/fear-and-greed/latest", retries=2, headers={"X-CMC_PRO_API_KEY": key})
    if not d:
        d = _req("GET", CMC_PUB + "/v3/fear-and-greed/latest", retries=2)
    try:
        v = float(d["data"]["value"])
    except Exception:
        v = None
    mark("cmc_fng", v is not None)
    keep("cmc_fng", {"value": v} if v is not None else None)
    return v


def fng_cmc_history():
    """CoinMarketCap Fear & Greed daily history {YYYY-MM-DD: value}, keyless (used only for backtest comparison)."""
    out = {}
    for start in (1, 501, 1001):
        d = _req("GET", CMC_PUB + "/v3/fear-and-greed/historical", retries=2, params={"start": start, "limit": 500})
        try:
            rows = d["data"]
        except Exception:
            rows = None
        if not rows:
            break
        for x in rows:
            try:
                ts = x["timestamp"]
                try:
                    day = dt.datetime.utcfromtimestamp(int(ts)).strftime("%Y-%m-%d")
                except Exception:
                    day = str(ts)[:10]
                out[day] = float(x["value"])
            except Exception:
                pass
        if len(rows) < 500:
            break
    return out or None


# ---------- OKX public (no key): contract sizes, long/short account ratio, liquidations ----------
def okx_ctval():
    d = _req("GET", OKX + "/public/instruments", retries=2, params={"instType": "SWAP"})
    out = {}
    try:
        for i in d["data"]:
            if i["instId"].endswith("-USDT-SWAP"):
                out[i["instId"][:-10]] = float(i["ctVal"])
    except Exception:
        out = {}
    mark("okx_instruments", out)
    return out


def okx_ls(sym):
    out = {}
    for per in ("1H", "1D"):
        d = _req("GET", OKX + "/rubik/stat/contracts/long-short-account-ratio", retries=1, params={"ccy": sym, "period": per})
        time.sleep(0.45)
        try:
            v = [float(r[1]) for r in d["data"]]
            out[per] = sum(v[:4]) / len(v[:4]) if per == "1H" else v[0]
        except Exception:
            pass
    return out or None


def okx_liq(sym, ctv):
    cv = ctv.get(sym)
    if not cv:
        return None
    d = _req("GET", OKX + "/public/liquidation-orders", retries=1, params={"instType": "SWAP", "state": "filled", "instFamily": sym + "-USDT"})
    time.sleep(0.3)
    try:
        lo = sh = 0.0
        for e in d["data"]:
            for x in e.get("details", []):
                v = float(x["sz"]) * cv * float(x["bkPx"])
                if x.get("posSide") == "long" or (x.get("posSide") == "net" and x.get("side") == "sell"):
                    lo += v
                else:
                    sh += v
        return {"long": lo, "short": sh}
    except Exception:
        return None


# ---------- Deribit public (no key): put/call ratio and DVOL ----------
def deribit(cur):
    out = {}
    d = _req("GET", DER + "/get_book_summary_by_currency", retries=2, params={"currency": cur, "kind": "option"})
    try:
        po = sum(float(r["open_interest"]) for r in d["result"] if r["instrument_name"].endswith("-P"))
        co = sum(float(r["open_interest"]) for r in d["result"] if r["instrument_name"].endswith("-C"))
        if co > 0:
            out["pc_oi"] = po / co
    except Exception:
        pass
    now = int(time.time() * 1000)
    v = _req("GET", DER + "/get_volatility_index_data", retries=2, params={"currency": cur, "start_timestamp": now - 2 * 86400000, "end_timestamp": now, "resolution": "3600"})
    try:
        out["dvol"] = float(v["result"]["data"][-1][4])
    except Exception:
        pass
    mark("deribit_options", out) if cur == "BTC" else None
    return out or None


# ---------- DefiLlama: total stablecoin supply ----------
def llama_stable():
    d = _req("GET", "https://stablecoins.llama.fi/stablecoincharts/all", retries=2)
    try:
        v = [float(x["totalCirculatingUSD"]["peggedUSD"]) for x in d]
        out = {"chg7": v[-1] / v[-8] - 1, "chg30": v[-1] / v[-31] - 1, "total": v[-1]}
    except Exception:
        out = None
    mark("defillama_stablecoins", out)
    keep("defillama_stablecoins", {k: round(x, 6) for k, x in out.items()} if out else None)
    return out


# ---------- blockchain.info: BTC active addresses ----------
def btc_addr():
    d = _req("GET", "https://api.blockchain.info/charts/n-unique-addresses", retries=2, params={"timespan": "60days", "format": "json"})
    try:
        ys = [float(p["y"]) for p in d["values"]]
        out = {"ratio": (sum(ys[-7:]) / 7) / (sum(ys[-30:]) / 30), "last": ys[-1]}
    except Exception:
        out = None
    mark("blockchain_active_addresses", out)
    keep("blockchain_active_addresses", {k: round(x, 4) for k, x in out.items()} if out else None)
    return out
