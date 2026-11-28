"""Fetch -> score -> store. Run by GitHub Actions every 4h. Exits 1 (no overwrite) if the core source fails."""
import json, os, sys, time, datetime as dt
from concurrent.futures import ThreadPoolExecutor
import sources as S
import scoring as sc

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "docs", "data")
cfg = json.load(open(os.path.join(ROOT, "config.json")))
W = cfg["weights"]
TFS = ("4h", "1d")


def jload(p, d):
    try:
        return json.load(open(p))
    except Exception:
        return d


def jdump(p, o):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    json.dump(o, open(p, "w"), separators=(",", ":"))


def push_hist(p, tf, row):
    d = jload(p, {})
    a = d.setdefault(tf, [])
    if a and a[-1][0] == row[0]:
        prev = a[-2][1] if len(a) > 1 else None
        a[-1] = row
    else:
        prev = a[-1][1] if a else None
        a.append(row)
    d[tf] = a[-cfg["hist_max"][tf]:]
    jdump(p, d)
    return prev


def whale_score(w):
    if not w:
        return None
    t = w["long"] + w["short"]
    return None if t < cfg["whale_min_usd"] else 50 + 50 * (w["long"] - w["short"]) / t


def wmean(pairs):
    pairs = [(m, v) for m, v in pairs if v is not None]
    t = sum(m for m, _ in pairs)
    return sum(m * v for m, v in pairs) / t if t else None


def pack(x):
    return None if x is None else x["score"]


def main():
    raw = S.top_coins(cfg["top_n"])
    if not raw:
        print("CoinGecko unavailable: keeping previous data")
        sys.exit(1)
    now = int(time.time())
    upd = dt.datetime.utcnow().isoformat() + "Z"
    coins, seen = [], set()
    for r in raw:
        s = r["symbol"].upper()
        coins.append({"id": r["id"], "sym": s, "name": r["name"], "rank": r["market_cap_rank"], "mcap": r["market_cap"] or 0,
                      "price": r["current_price"], "dup": s in seen})
        seen.add(s)
    jobs = [(c, tf) for c in coins if not c["dup"] for tf in TFS]
    with ThreadPoolExecutor(8) as ex:
        res = list(ex.map(lambda j: S.klines(j[0]["sym"], j[1]), jobs))
    K = {(j[0]["id"], j[1]): r for j, r in zip(jobs, res)}
    S.mark("binance_spot_klines", any(res))

    hl = S.hl_assets()
    wh = S.hl_whales(cfg["whale_top"])
    wpos = wh["positions"] if wh else {}
    alt, cmc, dom = S.fng_alt(), S.fng_cmc(), S.btc_dominance()

    state = jload(os.path.join(OUT, "state.json"), {})
    prev_oi, new_oi, deriv = state.get("oi", {}), {}, {}
    for c in coins:
        h = (hl or {}).get(c["sym"])
        if not h or c["dup"]:
            continue
        p = prev_oi.get(c["sym"])
        chg = h["oi_usd"] / p["oi"] - 1 if p and now - p["ts"] >= 3 * 3600 and p["oi"] > 0 else None
        new_oi[c["sym"]] = {"ts": now, "oi": h["oi_usd"]} if (not p or now - p["ts"] >= 3 * 3600) else p
        apr = h["funding"] * 24 * 365
        deriv[c["id"]] = {"funding_apr": round(apr, 4), "oi_usd": round(h["oi_usd"]), "oi_chg": None if chg is None else round(chg, 4), "fscore": sc.lin(apr, -0.3, 0.5)}

    out = {c["id"]: {k: c[k] for k in ("id", "sym", "name", "rank", "mcap", "price")} | {"tf": {}, "deriv": None, "whale": None} for c in coins}
    for c in coins:
        if c["id"] in deriv:
            out[c["id"]]["deriv"] = {k: v for k, v in deriv[c["id"]].items() if k != "fscore"}
        if not c["dup"] and c["sym"] in wpos:
            out[c["id"]]["whale"] = {k: round(v) if isinstance(v, float) else v for k, v in wpos[c["sym"]].items()}
    glob = {"tf": {}}

    for tf in TFS:
        F = {c["id"]: sc.features(K.get((c["id"], tf)), tf, cfg) for c in coins if not c["dup"]}
        F = {k: v for k, v in F.items() if v}
        btc = F.get("bitcoin")
        if not btc:
            glob["tf"][tf] = None
            continue
        R = cfg["mom_range"][tf]
        G = {}
        for c in coins:
            f = F.get(c["id"])
            if not f:
                continue
            d = deriv.get(c["id"])
            ws = whale_score(wpos.get(c["sym"]))
            g = {"price": sc.mean([f["mom"], f["rsi"], f["volat"]]), "flow": f["volume"], "structure": sc.lin(f["ret"] - btc["ret"], -R, R),
                 "derivatives": sc.mean([d["fscore"] if d else None, ws]), "onchain": None, "sentiment": None}
            G[c["id"]] = g
            tot = sc.combine(g, W)
            sent = sc.combine({k: g[k] for k in ("price", "derivatives", "sentiment")}, W)
            hea = sc.combine({k: g[k] for k in ("structure", "flow", "onchain")}, W)
            prev = push_hist(os.path.join(OUT, "hist", "c", c["id"] + ".json"), tf, [f["ts"], tot["score"], round(f["price"], 8)])
            out[c["id"]]["tf"][tf] = {"score": tot["score"], "label": sc.label(tot["score"]), "sent": pack(sent), "health": pack(hea),
                                      "smart": None if ws is None else round(ws, 1), "coverage": tot["coverage"], "conf": sc.confidence(tot["coverage"]),
                                      "contrib": tot["contrib"], "missing": tot["missing"], "ret": round(f["ret"], 4), "rsi": round(f["rsi_raw"], 1),
                                      "asof": f["ts"], "change": None if prev is None else round(tot["score"] - prev, 1)}
        ids = [c for c in coins if c["id"] in G]
        breadth = 100 * sum(1 for c in ids if F[c["id"]]["ret"] > 0) / len(ids)
        altshare = 100 * sum(1 for c in ids if c["id"] != "bitcoin" and F[c["id"]]["ret"] > btc["ret"]) / max(1, len(ids) - 1)
        tl = sum(v["long"] for v in wpos.values())
        tsh = sum(v["short"] for v in wpos.values())
        gws = whale_score({"long": tl, "short": tsh}) if wh else None
        gg = {"price": wmean([(c["mcap"], G[c["id"]]["price"]) for c in ids]), "flow": wmean([(c["mcap"], G[c["id"]]["flow"]) for c in ids]),
              "structure": sc.mean([sc.lin(breadth, 20, 80), sc.lin(altshare, 20, 80)]),
              "derivatives": sc.mean([wmean([(c["mcap"], deriv[c["id"]]["fscore"]) for c in ids if c["id"] in deriv]), gws]),
              "onchain": None, "sentiment": alt}
        tot = sc.combine(gg, W)
        sent = sc.combine({k: gg[k] for k in ("price", "derivatives", "sentiment")}, W)
        hea = sc.combine({k: gg[k] for k in ("structure", "flow", "onchain")}, W)
        prev = push_hist(os.path.join(OUT, "hist", "global.json"), tf, [btc["ts"], tot["score"], pack(sent), pack(hea), None if gws is None else round(gws, 1), round(btc["price"], 2)])
        glob["tf"][tf] = {"score": tot["score"], "label": sc.label(tot["score"]), "sent": pack(sent), "health": pack(hea),
                          "smart": None if gws is None else round(gws, 1), "coverage": tot["coverage"], "conf": sc.confidence(tot["coverage"]),
                          "contrib": tot["contrib"], "missing": tot["missing"], "asof": btc["ts"], "breadth": round(breadth, 1),
                          "alt_share": round(altshare, 1), "n_coins": len(ids), "change": None if prev is None else round(tot["score"] - prev, 1)}

    # ---- alerts (probabilistic signals, each with reason + contributing components) ----
    alerts, g4 = [], (glob["tf"].get("4h") or {})
    for e in sorted(out.values(), key=lambda x: x["rank"] or 9999):
        t = e["tf"].get("4h")
        if not t:
            continue
        d, found = e["deriv"], []
        if d and d["funding_apr"] > 0.6:
            found.append(("Abnormal funding", f"Annualised funding {d['funding_apr']*100:.0f}%: crowded longs"))
        if d and d["funding_apr"] < -0.3:
            found.append(("Abnormal funding", f"Annualised funding {d['funding_apr']*100:.0f}%: crowded shorts"))
        if d and d["oi_chg"] is not None and abs(d["oi_chg"]) > 0.15 and d["oi_usd"] > 5e6:
            found.append(("Open Interest spike", f"OI changed {d['oi_chg']*100:+.0f}% since last snapshot (${d['oi_usd']/1e6:.0f}M)"))
        if t["ret"] > 0.10 and t["score"] < 40:
            found.append(("Sentiment/price divergence", "Price strongly up while composite index is weak"))
        if t["ret"] < -0.10 and t["score"] > 60:
            found.append(("Sentiment/price divergence", "Price strongly down while composite index is strong"))
        if t["smart"] is not None and t["sent"] is not None and abs(t["smart"] - t["sent"]) > 35:
            found.append(("Smart money vs public", f"Smart money {t['smart']:.0f} vs sentiment {t['sent']:.0f}"))
        if t["change"] is not None and abs(t["change"]) > 15:
            found.append(("Sudden sentiment shift", f"Index moved {t['change']:+.1f} in one 4H step"))
        if t["score"] <= 20 and t["rsi"] < 30:
            found.append(("Possible bottom zone", "Extreme Fear with RSI < 30 (probability, not a prediction)"))
        if t["score"] >= 80 and t["rsi"] > 70:
            found.append(("Possible top zone", "Extreme Greed with RSI > 70 (probability, not a prediction)"))
        if g4 and abs(t["score"] - g4["score"]) > 30:
            found.append(("Coin vs market gap", f"Coin {t['score']:.0f} vs global {g4['score']:.0f}"))
        for typ, why in found:
            alerts.append({"id": e["id"], "coin": e["sym"], "type": typ, "reason": why, "components": t["contrib"]})

    whales = {"updated": upd, "accounts": wh["accounts"] if wh else 0,
              "note": "Largest accounts on Hyperliquid's public leaderboard; anonymous addresses, observable positions only.",
              "coins": sorted([{"sym": k, **{a: round(b) if isinstance(b, float) else b for a, b in v.items()}} for k, v in wpos.items()],
                              key=lambda x: -(x["long"] + x["short"]))[:100]}
    jdump(os.path.join(OUT, "whales.json"), whales)
    jdump(os.path.join(OUT, "alerts.json"), {"updated": upd, "alerts": alerts[:300]})
    jdump(os.path.join(OUT, "coins.json"), {"updated": upd, "coins": list(out.values())})
    jdump(os.path.join(OUT, "global.json"), {"updated": upd, **glob, "btc_dominance": dom, "weights": W,
          "compare": {"alternative_me": alt, "coinmarketcap": cmc, "coingecko": None}, "sources": S.STATUS})
    jdump(os.path.join(OUT, "state.json"), {"oi": new_oi})
    print("ok", len(coins), "coins;", "sources:", {k: v["ok"] for k, v in S.STATUS.items()})


if __name__ == "__main__":
    main()
