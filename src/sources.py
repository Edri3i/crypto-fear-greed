"""Data sources. Every call returns None on failure (= Missing Data, never zero/fake)."""
import os, time, datetime as dt
import requests
from concurrent.futures import ThreadPoolExecutor

S = requests.Session()
S.headers["User-Agent"] = "fg-platform/0.1"
STATUS = {}
CG = "https://api.coingecko.com/api/v3"
HL = "https://api.hyperliquid.xyz/info"
EXCLUDE = set("usdt usdc dai usde fdusd usds pyusd tusd usdd usd1 susds usdtb usdg rlusd usdf gusd busd frax lusd susde usdt0 wbtc weth steth wsteth weeth cbbtc reth cbeth wbeth ezeth rseth meth lbtc tbtc solvbtc ethx bsc-usd".split())


def mark(name, ok):
    STATUS[name] = {"ok": bool(ok), "fetched_at": dt.datetime.utcnow().isoformat() + "Z"}


def _req(method, url, **kw):
    for i in range(3):
        try:
            r = S.request(method, url, timeout=60, **kw)
            if r.status_code == 429:
                time.sleep(15 * (i + 1))
                continue
            r.raise_for_status()
            return r.json()
        except Exception:
            time.sleep(2 * (i + 1))
    return None


def top_coins(n):
    out = []
    for p in (1, 2):
        d = _req("GET", CG + "/coins/markets", params={"vs_currency": "usd", "order": "market_cap_desc", "per_page": 250, "page": p})
        if not d:
            break
        out += d
        time.sleep(4)
    mark("coingecko_markets", out)
    out = [c for c in out if c["symbol"].lower() not in EXCLUDE]
    return out[:n] or None


def btc_dominance():
    d = _req("GET", CG + "/global")
    try:
        v = d["data"]["market_cap_percentage"]["btc"]
    except Exception:
        v = None
    mark("coingecko_global", v is not None)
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
    return {"accounts": used, "positions": pos} if used else None


def fng_alt():
    d = _req("GET", "https://api.alternative.me/fng/", params={"limit": 1})
    try:
        v = int(d["data"][0]["value"])
    except Exception:
        v = None
    mark("alternative_me_fng", v is not None)
    return v


def fng_cmc():
    key = os.environ.get("CMC_API_KEY")
    if not key:
        mark("cmc_fng", False)
        return None
    d = _req("GET", "https://pro-api.coinmarketcap.com/v3/fear-and-greed/latest", headers={"X-CMC_PRO_API_KEY": key})
    try:
        v = float(d["data"]["value"])
    except Exception:
        v = None
    mark("cmc_fng", v is not None)
    return v
