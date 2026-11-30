"""Walk-forward backtest of the price-derived part of the index.
Only this part has free long history; derivatives/on-chain history is not available, so it is NOT tested here.
No look-ahead: the score on day t uses only candles up to and including day t."""
import math, datetime as dt
import sources as S
import scoring as sc

H = (7, 14, 30)
COMPS = ("mom", "rsi", "volat", "volume", "relbtc")
ZONES = [("Extreme Fear", 0, 25.5), ("Fear", 25.5, 46.5), ("Neutral", 46.5, 54.5), ("Greed", 54.5, 75.5), ("Extreme Greed", 75.5, 101)]


def _rank(v):
    idx = sorted(range(len(v)), key=lambda i: v[i])
    r = [0.0] * len(v)
    i = 0
    while i < len(idx):
        j = i
        while j + 1 < len(idx) and v[idx[j + 1]] == v[idx[i]]:
            j += 1
        for k in range(i, j + 1):
            r[idx[k]] = (i + j) / 2 + 1
        i = j + 1
    return r


def _corr(a, b):
    n = len(a)
    if n < 30:
        return None
    ma, mb = sum(a) / n, sum(b) / n
    cov = sum((x - ma) * (y - mb) for x, y in zip(a, b))
    va, vb = sum((x - ma) ** 2 for x in a), sum((y - mb) ** 2 for y in b)
    return cov / math.sqrt(va * vb) if va > 0 and vb > 0 else None


def spearman(x, y):
    return _corr(_rank(x), _rank(y)) if len(x) >= 30 else None


def _mean(v):
    v = [a for a in v if a is not None]
    return sum(v) / len(v) if v else None


def r4(x):
    return None if x is None else round(x, 4)


def _score(c):
    price = (c["mom"] + c["rsi"] + c["volat"]) / 3
    return (20 * price + 15 * c["volume"] + 15 * c["relbtc"]) / 50


def _ic(rows, getter, h):
    p = [(getter(r), r["f"][h]) for r in rows if r["f"][h] is not None]
    return spearman([a for a, _ in p], [b for _, b in p])


def _lift(rows, key, cond):
    base = [r for r in rows if r[key] is not None]
    if not base:
        return None
    pos = sum(1 for r in base if r[key])
    b = pos / len(base)
    sel = [r for r in base if cond(r["s"])]
    prec = sum(1 for r in sel if r[key]) / len(sel) if sel else None
    rec = sum(1 for r in sel if r[key]) / pos if pos else None
    return {"n": len(sel), "precision": r4(prec), "recall": r4(rec), "base": r4(b), "lift": r4(prec / b) if prec is not None and b else None}


def run(syms, cfg):
    series = {}
    for s in syms:
        k = S.klines(s, "1d", 1000)
        if k and len(k) >= 400:
            series[s] = k
    btc = series.get("BTC")
    if not btc:
        return None
    L, R = cfg["lookback"]["1d"], cfg["mom_range"]["1d"]
    bclose = {x[0]: x[1] for x in btc}
    rows = []
    for sym, k in series.items():
        c = [x[1] for x in k]
        n = len(k)
        for i in range(120, n - 1):
            f = sc.features(k[max(0, i - 199):i + 1], "1d", cfg)
            b1, b0 = bclose.get(k[i][0]), bclose.get(k[i - L][0])
            if not f or not b1 or not b0:
                continue
            comps = {"mom": f["mom"], "rsi": f["rsi"], "volat": f["volat"], "volume": f["volume"], "relbtc": sc.lin(f["ret"] - (b1 / b0 - 1), -R, R)}
            win = c[max(0, i - 30):i + 31]
            full = i + 30 < n
            rows.append({"sym": sym, "ts": k[i][0], "c": comps, "s": _score(comps),
                         "f": {h: (c[i + h] / c[i] - 1 if i + h < n else None) for h in H},
                         "dd": min(c[i + 1:i + 31]) / c[i] - 1 if full else None,
                         "bot": (c[i] <= min(win) * 1.03) if full else None,
                         "top": (c[i] >= max(win) * 0.97) if full else None})
    if len(rows) < 500:
        return None
    rows.sort(key=lambda r: r["ts"])
    day = lambda ms: dt.datetime.utcfromtimestamp(ms / 1000).strftime("%Y-%m-%d")
    out = {"updated": dt.datetime.utcnow().isoformat() + "Z", "coins": len(series), "rows": len(rows), "from": day(rows[0]["ts"]), "to": day(rows[-1]["ts"]),
           "horizons": list(H), "scope": "price-derived part only (momentum, RSI, volatility, volume, relative strength vs BTC), daily timeframe"}
    out["ic"] = {"all": {str(h): r4(_ic(rows, lambda r: r["s"], h)) for h in H},
                 "btc": {str(h): r4(_ic([r for r in rows if r["sym"] == "BTC"], lambda r: r["s"], h)) for h in H}}
    zs = []
    for name, lo, hi in ZONES:
        z = [r for r in rows if lo <= r["s"] < hi]
        zs.append({"zone": name, "n": len(z), **{"f%d" % h: r4(_mean([r["f"][h] for r in z])) for h in H},
                   "pos14": r4(_mean([1.0 if r["f"][14] > 0 else 0.0 for r in z if r["f"][14] is not None])), "dd30": r4(_mean([r["dd"] for r in z]))})
    out["zones"] = zs
    out["extremes"] = {"bottom": {"le25": _lift(rows, "bot", lambda s: s <= 25.5), "le46": _lift(rows, "bot", lambda s: s <= 46.5)},
                       "top": {"ge76": _lift(rows, "top", lambda s: s >= 75.5), "ge55": _lift(rows, "top", lambda s: s >= 54.5)}}
    out["components"] = [{"k": k, "ic14": r4(_ic(rows, lambda r, k=k: r["c"][k], 14))} for k in COMPS]
    # weight search: train on the first 60% of time, test on the last 40%
    cut = rows[int(len(rows) * 0.6)]["ts"]
    tr = [r for r in rows if r["ts"] < cut and r["f"][14] is not None]
    te = [r for r in rows if r["ts"] >= cut and r["f"][14] is not None]
    ry_tr, ry_te = _rank([r["f"][14] for r in tr]), _rank([r["f"][14] for r in te])
    wic = lambda rs, ry, w: _corr(_rank([sum(a * r["c"][k] for a, k in zip(w, COMPS)) / 4 for r in rs]), ry)
    best, bic = None, 0
    for a in range(5):
        for b in range(5 - a):
            for c_ in range(5 - a - b):
                for d in range(5 - a - b - c_):
                    w = (a, b, c_, d, 4 - a - b - c_ - d)
                    v = wic(tr, ry_tr, w)
                    if v is not None and abs(v) > abs(bic):
                        best, bic = w, v
    live_tr = _corr(_rank([r["s"] for r in tr]), ry_tr)
    live_te = _corr(_rank([r["s"] for r in te]), ry_te)
    bt = wic(te, ry_te, best) if best else None
    out["weights"] = {"split_date": day(cut), "live": {"train": r4(live_tr), "test": r4(live_te)},
                      "best": {"w": {k: round(a / 4, 2) for a, k in zip(best, COMPS)} if best else None, "train": r4(bic), "test": r4(bt),
                               "stable": bool(bt is not None and bic * bt > 0 and abs(bt) >= 0.5 * abs(bic))}}
    # comparison with other published Fear & Greed indices (BTC only, same days), each on its own overlap
    out["vs_alt"] = {}
    btc_rows = [r for r in rows if r["sym"] == "BTC"]
    for key, hist in (("alt", S.fng_history()), ("cmc", S.fng_cmc_history())):
        if not hist:
            continue
        br = [r for r in btc_rows if day(r["ts"]) in hist]
        if len(br) > 100:
            out["vs_alt"][key] = {"n": len(br), "ours": {str(h): r4(_ic(br, lambda r: r["s"], h)) for h in H},
                                  "idx": {str(h): r4(_ic(br, lambda r: hist[day(r["ts"])], h)) for h in H}}
    out["missing"] = ["coingecko_fng_history (paid plan only)", "derivatives_history", "onchain_history"]
    return out
