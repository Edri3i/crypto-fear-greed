"""Normalisation (fixed, configurable ranges -> 0..100) and weighted combination with weight redistribution."""
import math, statistics as st


def clip(x, lo=0.0, hi=100.0):
    return max(lo, min(hi, x))


def lin(x, lo, hi):
    return clip((x - lo) / (hi - lo) * 100)


def mean(v):
    v = [x for x in v if x is not None]
    return sum(v) / len(v) if v else None


def rsi(c, n=14):
    g = l = 0.0
    for i in range(-n, 0):
        d = c[i] - c[i - 1]
        g += max(d, 0)
        l += max(-d, 0)
    return 100.0 if l == 0 else 100 - 100 / (1 + g / l)


def features(k, tf, cfg):
    if not k or len(k) < 60:
        return None
    c = [x[1] for x in k]
    v = [x[2] for x in k]
    L, R = cfg["lookback"][tf], cfg["mom_range"][tf]
    ret = c[-1] / c[-1 - L] - 1
    r = [math.log(c[i] / c[i - 1]) for i in range(1, len(c)) if c[i] > 0 and c[i - 1] > 0]
    vr = st.pstdev(r[-20:]) / (st.pstdev(r[-100:]) or 1e-9)
    vol_ratio = mean(v[-6:]) / (mean(v[-50:]) or 1e-9)
    s = 1 if ret >= 0 else -1
    rs = rsi(c)
    return {"ret": ret, "price": c[-1], "ts": k[-1][0] // 1000, "rsi_raw": rs,
            "mom": lin(ret, -R, R), "rsi": lin(rs, 25, 75), "volat": 100 - lin(vr, 0.5, 2.0),
            "volume": 50 + s * (lin(vol_ratio, 0.5, 2.0) - 50)}


def combine(groups, weights, comp=None):
    """Weighted mean over available groups only (weights are redistributed among them).
    coverage = weight actually backed by data / total weight, where comp[g] (0..1) is the share of the
    group's expected metrics that exist. A group with 1 of 6 metrics therefore adds only 1/6 of its weight."""
    comp = comp or {}
    avail = {g: v for g, v in groups.items() if v is not None}
    tw = sum(weights[g] for g in avail)
    if not avail or tw == 0:
        return None
    cov = sum(weights[g] * min(1.0, comp.get(g, 1.0)) for g in avail) / sum(weights[g] for g in groups)
    return {"score": round(sum(weights[g] * v for g, v in avail.items()) / tw, 1),
            "contrib": {g: round(weights[g] / tw * v, 2) for g, v in avail.items()},
            "coverage": round(cov, 2),
            "missing": [g for g, v in groups.items() if v is None]}


def label(s):
    r = round(s)
    return "Extreme Fear" if r <= 25 else "Fear" if r <= 46 else "Neutral" if r <= 54 else "Greed" if r <= 75 else "Extreme Greed"


def confidence(cov):
    return "high" if cov >= 0.8 else "medium" if cov >= 0.5 else "low"
