/* اسکنر RSI و MACD برای «شاخص»: ۴۰۰ ارز برتر مارکت‌کپ. منطق از ابزار Edrisi Scanner (مخزن RSI) برداشته شده و ظاهر با شاخص یکی است.
   همه چیز داخل یک تابع است تا با کد داشبورد تداخلی نداشته باشد. */
(function () {
"use strict";
var root = document.getElementById("r");
if (!root) return;
function $(s) { return root.querySelector(s); }

/* ================= indicators ================= */
function rsi(closes, period) {
  period = period || 14;
  if (!closes || closes.length < period + 1) return null;
  var gain = 0, loss = 0, i, d;
  for (i = 1; i <= period; i++) { d = closes[i] - closes[i - 1]; if (d >= 0) gain += d; else loss -= d; }
  var ag = gain / period, al = loss / period;
  for (i = period + 1; i < closes.length; i++) {
    d = closes[i] - closes[i - 1];
    ag = (ag * (period - 1) + (d > 0 ? d : 0)) / period;
    al = (al * (period - 1) + (d < 0 ? -d : 0)) / period;
  }
  if (al === 0) return ag === 0 ? 50 : 100;
  return 100 - 100 / (1 + ag / al);
}
function ema(v, p, start) {
  var out = new Array(v.length), i;
  for (i = 0; i < v.length; i++) out[i] = null;
  if (v.length - start < p) return out;
  var k = 2 / (p + 1), s = 0;
  for (i = start; i < start + p; i++) s += v[i];
  var e = s / p;
  out[start + p - 1] = e;
  for (i = start + p; i < v.length; i++) { e = v[i] * k + e * (1 - k); out[i] = e; }
  return out;
}
function macdSeries(closes) {
  var e12 = ema(closes, 12, 0), e26 = ema(closes, 26, 0);
  var m = closes.map(function (_, i) { return e26[i] !== null ? e12[i] - e26[i] : null; });
  return { m: m, s: ema(m, 9, 25) };
}
/* تقاطع صعودی MACD و سیگنال وقتی هر دو زیر صفرند. خروجی: چند کندل پیش (۰ = کندل آخر)، -1 = ندارد، null = داده کم */
function macdCross(closes, look) {
  look = look || 3;
  var o = macdSeries(closes), n = closes.length;
  if (n < 2 || o.s[n - 1] === null) return null;
  if (!(o.m[n - 1] > o.s[n - 1])) return -1;
  for (var a = 0; a < look; a++) {
    var k = n - 1 - a;
    if (k < 1 || o.s[k] === null || o.s[k - 1] === null) break;
    if (o.m[k] > o.s[k] && o.m[k - 1] <= o.s[k - 1] && o.m[k] < 0 && o.s[k] < 0) return a;
  }
  return -1;
}
/* جریان پول تخمینی از کندل‌ها (CMF، تغییر حجم خرید/فروش، سهم خرید تهاجمی، جهش حجم). f از -100 تا +100 */
function flowOf(cs) {
  if (!cs || cs.length < 22) return null;
  var w = cs.slice(-20), i, k, vol, rg, mfv = 0, vs = 0;
  for (i = 0; i < w.length; i++) {
    k = w[i]; vol = k.v;
    if (!(vol >= 0) || !isFinite(vol)) continue;
    vs += vol; rg = k.h - k.l;
    if (rg > 0 && isFinite(rg)) mfv += ((k.c - k.l) - (k.h - k.c)) / rg * vol;
  }
  if (!(vs > 0)) return null;
  var cmf = mfv / vs, t = cs.slice(-11), obv = 0, sv = 0, d;
  for (i = 1; i < t.length; i++) {
    vol = t[i].v; if (!(vol >= 0) || !isFinite(vol)) continue;
    d = t[i].c - t[i - 1].c; sv += vol;
    if (d > 0) obv += vol; else if (d < 0) obv -= vol;
  }
  var obvN = sv > 0 ? obv / sv : 0, tbS = 0, tbV = 0, q = cs.slice(-5);
  for (i = 0; i < q.length; i++) { if (q[i].tb >= 0 && isFinite(q[i].tb) && q[i].v > 0) { tbS += q[i].tb; tbV += q[i].v; } }
  var tb = tbV > 0 ? tbS / tbV : null, prev = cs.slice(-23, -3), pv = 0;
  for (i = 0; i < prev.length; i++) pv += prev[i].v >= 0 ? prev[i].v : 0;
  var avgPrev = prev.length ? pv / prev.length : 0, rv = 0, rc = 0;
  cs.slice(-3).forEach(function (z) { if (z.v >= 0) { rv += z.v; rc++; } });
  var spike = avgPrev > 0 && rc ? (rv / rc) / avgPrev : null;
  var parts = [[clamp(cmf / 0.25, -1, 1), 0.4], [clamp(obvN / 0.4, -1, 1), 0.3]];
  if (tb !== null) parts.push([clamp((tb - 0.5) / 0.1, -1, 1), 0.3]);
  var sw = 0, sx = 0;
  parts.forEach(function (p) { sw += p[1]; sx += p[0] * p[1]; });
  return { f: Math.round(100 * sx / sw), cmf: Math.round(cmf * 100) / 100, tb: tb === null ? null : Math.round(tb * 1000) / 1000, vs: spike === null ? null : Math.round(spike * 10) / 10 };
}
function analyze(closes, minN, candles) {
  var r = closes.length >= minN ? rsi(closes, 14) : null;
  var rp = (r !== null && closes.length - 1 >= minN) ? rsi(closes.slice(0, -1), 14) : null;
  var x = closes.length >= 36 ? macdCross(closes, 3) : null;
  var fl = candles ? flowOf(candles) : null;
  return { r: r, rp: rp, x: x, f: fl ? fl.f : null, cm: fl ? fl.cmf : null, tb: fl ? fl.tb : null, vs: fl ? fl.vs : null };
}

/* ================= constants ================= */
var TOP_N = 400;
var TFS = {
  "4h": { label: "۴ ساعته", ms: 4 * 3600000, min: 40, bin: "4h", byb: "240", okx: "4H", kuc: "4hour", gate: "4h" },
  "1d": { label: "روزانه", ms: 86400000, min: 40, bin: "1d", byb: "D", okx: "1Dutc", kuc: "1day", gate: "1d" },
  "1w": { label: "هفتگی", ms: 7 * 86400000, min: 20, bin: "1w", byb: "W", okx: "1Wutc", kuc: "1week", gate: "7d" }
};
var TVX = { Binance: "BINANCE", Bybit: "BYBIT", OKX: "OKX", KuCoin: "KUCOIN", Gate: "GATEIO" };
var LIMIT = 200;
var PREF_KEY = "rsi-scanner-prefs-v2", CACHE_PREFIX = "rsi-scanner-v3-", DETAIL_KEY = "rsi-detail-v3", GH_TOKEN_KEY = "edrisi-gh-token";
var SHARED_TTL = 10 * 60000, DETAIL_TTL = 12 * 3600000;
var STABLE = new Set(("usdt usdc dai fdusd tusd usde usds usdd pyusd busd usdp gusd frax lusd susd eurc eurt usdy usdtb usd0 usdx rlusd bfusd usdf usdg usdt0 xaut paxg wbtc weth steth wsteth weeth cbbtc cbeth reth wbeth wbnb meth ezeth rseth lbtc solvbtc tbtc usdc.e usyc buidl bsc-usd susde sdai syrupusdc").split(" "));

function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
function getJSON(url, ms, headers) {
  var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, ms || 12000), opt = { signal: ctl.signal };
  if (headers) opt.headers = headers;
  return fetch(url, opt).then(function (r) {
    if (!r.ok) { var e = new Error("HTTP " + r.status); e.status = r.status; throw e; }
    return r.json();
  }).finally(function () { clearTimeout(t); });
}

/* ================= exchanges ================= */
var BIN_HOSTS = ["https://data-api.binance.vision", "https://api.binance.com"];
function binGet(path) {
  var i = 0;
  function next() { return getJSON(BIN_HOSTS[i] + path).catch(function (e) { i++; if (i < BIN_HOSTS.length) return next(); throw e; }); }
  return next();
}
var EXCHANGES = [
  { name: "Binance",
    tickers: function () { return binGet("/api/v3/ticker/price").then(function (a) { var m = new Map(); a.forEach(function (x) { if (/USDT$/.test(x.symbol)) m.set(x.symbol.slice(0, -4), parseFloat(x.price)); }); return m; }); },
    candles: function (b, tf) { return binGet("/api/v3/klines?symbol=" + encodeURIComponent(b) + "USDT&interval=" + TFS[tf].bin + "&limit=" + LIMIT).then(function (rows) { return rows.map(function (r) { return { t: Number(r[0]), c: parseFloat(r[4]), h: parseFloat(r[2]), l: parseFloat(r[3]), v: parseFloat(r[5]), tb: parseFloat(r[9]) }; }); }); } },
  { name: "Bybit",
    tickers: function () { return getJSON("https://api.bybit.com/v5/market/tickers?category=spot").then(function (j) { var m = new Map(); ((j.result && j.result.list) || []).forEach(function (x) { if (/USDT$/.test(x.symbol)) m.set(x.symbol.slice(0, -4), parseFloat(x.lastPrice)); }); return m; }); },
    candles: function (b, tf) { return getJSON("https://api.bybit.com/v5/market/kline?category=spot&symbol=" + encodeURIComponent(b) + "USDT&interval=" + TFS[tf].byb + "&limit=" + LIMIT).then(function (j) { var rows = (j.result && j.result.list) || []; return rows.map(function (r) { return { t: Number(r[0]), c: parseFloat(r[4]), h: parseFloat(r[2]), l: parseFloat(r[3]), v: parseFloat(r[5]) }; }).reverse(); }); } },
  { name: "OKX",
    tickers: function () { return getJSON("https://www.okx.com/api/v5/market/tickers?instType=SPOT").then(function (j) { var m = new Map(); (j.data || []).forEach(function (x) { if (/-USDT$/.test(x.instId)) m.set(x.instId.slice(0, -5), parseFloat(x.last)); }); return m; }); },
    candles: function (b, tf) { return getJSON("https://www.okx.com/api/v5/market/candles?instId=" + encodeURIComponent(b) + "-USDT&bar=" + TFS[tf].okx + "&limit=" + LIMIT).then(function (j) { return (j.data || []).map(function (r) { return { t: Number(r[0]), c: parseFloat(r[4]), h: parseFloat(r[2]), l: parseFloat(r[3]), v: parseFloat(r[5]) }; }).reverse(); }); } },
  { name: "KuCoin",
    tickers: function () { return getJSON("https://api.kucoin.com/api/v1/market/allTickers").then(function (j) { var m = new Map(); ((j.data && j.data.ticker) || []).forEach(function (x) { if (/-USDT$/.test(x.symbol)) m.set(x.symbol.slice(0, -5), parseFloat(x.last)); }); return m; }); },
    candles: function (b, tf) { return getJSON("https://api.kucoin.com/api/v1/market/candles?type=" + TFS[tf].kuc + "&symbol=" + encodeURIComponent(b) + "-USDT").then(function (j) { return ((j && j.data) || []).slice(0, LIMIT).map(function (r) { return { t: Number(r[0]) * 1000, c: parseFloat(r[2]), h: parseFloat(r[3]), l: parseFloat(r[4]), v: parseFloat(r[5]) }; }).reverse(); }); } },
  { name: "Gate",
    tickers: function () { return getJSON("https://api.gateio.ws/api/v4/spot/tickers").then(function (a) { var m = new Map(); a.forEach(function (x) { if (/_USDT$/.test(x.currency_pair)) m.set(x.currency_pair.slice(0, -5), parseFloat(x.last)); }); return m; }); },
    candles: function (b, tf) { return getJSON("https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=" + encodeURIComponent(b) + "_USDT&interval=" + TFS[tf].gate + "&limit=" + LIMIT).then(function (rows) { return rows.map(function (r) { return { t: Number(r[0]) * 1000, c: parseFloat(r[2]), h: parseFloat(r[3]), l: parseFloat(r[4]), v: r[5] !== undefined ? parseFloat(r[5]) : parseFloat(r[1]) / parseFloat(r[2]) }; }); }); } }
];

/* ================= state ================= */
var state = { tf: "1d", data: {}, scanning: false, tab: "rsi", q: "", thr: 30, mode: "live", err: "", open: {}, detail: {}, top: null, tick: null, flow: "in", fut: {}, cfg: false, started: false };
function cur() { return state.data[state.tf] || { coins: [], ts: 0, missing: [] }; }
function loadPrefs() {
  try {
    var p = JSON.parse(localStorage.getItem(PREF_KEY) || "{}");
    if (p.thr >= 15 && p.thr <= 40) state.thr = p.thr;
    if (p.mode === "live" || p.mode === "closed") state.mode = p.mode;
    if (["rsi", "macd", "both", "flow"].indexOf(p.tab) > -1) state.tab = p.tab;
    if (p.flow === "in" || p.flow === "out") state.flow = p.flow;
    if (TFS[p.tf]) state.tf = p.tf;
  } catch (e) {}
}
function savePrefs() { try { localStorage.setItem(PREF_KEY, JSON.stringify({ thr: state.thr, mode: state.mode, tab: state.tab, flow: state.flow, tf: state.tf })); } catch (e) {} }
function loadCache(tf) {
  if (state.data[tf]) return true;
  try {
    var c = JSON.parse(localStorage.getItem(CACHE_PREFIX + tf) || "null");
    if (c && c.coins && c.coins.length) { state.data[tf] = { coins: c.coins, ts: c.ts || 0, missing: c.missing || [] }; return true; }
  } catch (e) {}
  return false;
}
function saveCache(tf) { try { localStorage.setItem(CACHE_PREFIX + tf, JSON.stringify(state.data[tf])); } catch (e) {} }

/* ================= scanning ================= */
function setStatus(msg) { state.err = ""; $("#sxStatus").textContent = msg || ""; $("#sxStatus").className = "sx-status"; }
function setProgress(f) { $("#sxBarFill").style.width = Math.round(f * 100) + "%"; }

function fetchTop() {
  if (state.top && Date.now() - state.top.ts < SHARED_TTL) return Promise.resolve(state.top.list);
  var out = [];
  function page(n) {
    var url = "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=200&page=" + n + "&sparkline=false", tries = 0;
    function attempt() {
      return getJSON(url, 20000).catch(function (e) {
        if (e.status === 429 && tries < 2) { tries++; setStatus("CoinGecko موقتاً درخواست‌ها را محدود کرده؛ ۲۰ ثانیه صبر می‌کنم…"); return sleep(20000).then(attempt); }
        throw e;
      });
    }
    return attempt();
  }
  return page(1).then(function (a) { out = out.concat(a); return sleep(1500); })
    .then(function () { return page(2); })
    .then(function (a) { out = out.concat(a).slice(0, TOP_N); state.top = { ts: Date.now(), list: out }; return out; });
}
function fetchTickers() {
  if (state.tick && Date.now() - state.tick.ts < SHARED_TTL) return Promise.resolve(state.tick.maps);
  return Promise.all(EXCHANGES.map(function (ex) {
    return Promise.race([ex.tickers(), sleep(15000).then(function () { throw new Error("timeout"); })])
      .then(function (m) { return { ex: ex, map: m }; }).catch(function () { return { ex: ex, map: null }; });
  })).then(function (maps) {
    var live = maps.filter(function (m) { return m.map && m.map.size; });
    if (live.length) state.tick = { ts: Date.now(), maps: live };
    return live;
  });
}
function isExcluded(c) {
  var s = String(c.symbol || "").toLowerCase();
  if (STABLE.has(s)) return true;
  var p = c.current_price;
  return !!(p && Math.abs(p - 1) < 0.03 && /usd|dollar|tether|stable/i.test(c.name + " " + s));
}
function pool(items, limit, worker) {
  var i = 0;
  function run() { if (i >= items.length) return Promise.resolve(); var item = items[i++]; return worker(item).then(run); }
  var runners = [];
  for (var k = 0; k < Math.min(limit, items.length); k++) runners.push(run());
  return Promise.all(runners);
}
function fetchCandles(coin, options, tf) {
  var T = TFS[tf], idx = 0;
  function next() {
    if (idx >= options.length) return Promise.resolve(null);
    var ex = options[idx++];
    return ex.candles(coin.sym, tf).then(function (rows) {
      rows = (rows || []).filter(function (r) { return isFinite(r.c) && isFinite(r.t); }).sort(function (a, b) { return a.t - b.t; });
      if (rows.length < 16 || rows[rows.length - 1].t < Date.now() - 2 * T.ms) return next();
      return { ex: ex.name, rows: rows };
    }).catch(function () { return next(); });
  }
  return next();
}
function setTfDisabled(d) { ["4h", "1d", "1w"].forEach(function (t) { $("#sxTf" + t).disabled = d; }); }
function scan() {
  if (state.scanning) return Promise.resolve();
  var tf = state.tf, T = TFS[tf];
  state.scanning = true; $("#sxGo").disabled = true; setTfDisabled(true); setProgress(0.02);
  setStatus("در حال دریافت فهرست ۴۰۰ ارز برتر از CoinGecko…");
  render();
  var top;
  return fetchTop().then(function (a) {
    top = a.filter(function (c) { return !isExcluded(c); }).map(function (c) { return { id: c.id, rank: c.market_cap_rank, sym: String(c.symbol).toUpperCase(), name: c.name, img: c.image, price: c.current_price, ch: c.price_change_percentage_24h }; });
    setProgress(0.08); setStatus("در حال گرفتن فهرست جفت‌ارزها از صرافی‌ها…");
    return fetchTickers();
  }).then(function (live) {
    if (!live.length) throw new Error("NOEX");
    var plan = [], results = [], missing = [], done = 0;
    top.forEach(function (coin) {
      var opts = [];
      live.forEach(function (m) { var p = m.map.get(coin.sym); if (p > 0 && (!coin.price || Math.abs(p / coin.price - 1) < 0.25)) opts.push(m.ex); });
      if (opts.length) plan.push({ coin: coin, opts: opts }); else missing.push(coin);
    });
    setStatus("در حال محاسبه RSI و MACD… 0 از " + plan.length);
    return pool(plan, 8, function (job) {
      return fetchCandles(job.coin, job.opts, tf).then(function (res) {
        done++;
        if (done % 5 === 0 || done === plan.length) { setStatus("در حال محاسبه RSI و MACD… " + done + " از " + plan.length); setProgress(0.1 + 0.9 * done / plan.length); }
        if (!res) { missing.push(job.coin); return; }
        var closes = res.rows.map(function (r) { return r.c; });
        var hasLive = res.rows[res.rows.length - 1].t + T.ms > Date.now();
        var closed = hasLive ? closes.slice(0, -1) : closes, closedRows = hasLive ? res.rows.slice(0, -1) : res.rows, c = job.coin;
        results.push({ id: c.id, rank: c.rank, sym: c.sym, name: c.name, img: c.img, price: c.price, ch: c.ch, ex: res.ex, L: analyze(closes, T.min, res.rows), C: analyze(closed, T.min, closedRows) });
      });
    }).then(function () {
      state.data[tf] = { coins: results, missing: missing.sort(function (a, b) { return (a.rank || 9999) - (b.rank || 9999); }).map(function (c) { return c.sym; }), ts: Date.now() };
      saveCache(tf);
    });
  }).then(function () { setProgress(1); setStatus(""); })
  .catch(function (e) {
    setProgress(0);
    var msg = e && e.message === "NOEX" ? "به هیچ‌کدام از صرافی‌ها وصل نشدم. اگه VPN دارید روشنش کنید و دوباره بزنید." : "دریافت فهرست ارزها ناموفق بود (" + ((e && e.message) || "خطا") + "). چند دقیقه بعد یا با VPN دوباره امتحان کنید.";
    state.err = msg; $("#sxStatus").textContent = msg; $("#sxStatus").className = "sx-status err";
  }).then(function () {
    state.scanning = false; $("#sxGo").disabled = false; setTfDisabled(false); render();
    setTimeout(function () { if (!state.scanning) setProgress(0); }, 800);
  });
}

/* ================= fundamentals ================= */
function slim(j) {
  var md = j.market_data || {}, ln = j.links || {};
  var gh = ((ln.repos_url && ln.repos_url.github) || []).filter(function (u) { return /github\.com\/[^\/]+\/[^\/#?]+/.test(u || ""); });
  return { sent: j.sentiment_votes_up_percentage, watch: j.watchlist_portfolio_users, genesis: j.genesis_date, repos: gh, gh: [], ghTried: false,
    mcap: md.market_cap && md.market_cap.usd, vol: md.total_volume && md.total_volume.usd, fdv: md.fully_diluted_valuation && md.fully_diluted_valuation.usd,
    ath: md.ath_change_percentage && md.ath_change_percentage.usd, c30: md.price_change_percentage_30d, c7: md.price_change_percentage_7d,
    circ: md.circulating_supply, tot: md.total_supply, max: md.max_supply };
}
function ghToken() { try { return localStorage.getItem(GH_TOKEN_KEY) || ""; } catch (e) { return ""; } }
function sumLast(a, n) { var t = 0; for (var i = Math.max(0, a.length - n); i < a.length; i++) t += Number(a[i]) || 0; return t; }
function fetchGithub(urls) {
  var tok = ghToken(), hd = tok ? { "Authorization": "Bearer " + tok, "Accept": "application/vnd.github+json" } : undefined, limited = false;
  return Promise.all(urls.slice(0, 2).map(function (u) {
    var m = u.match(/github\.com\/([^\/]+)\/([^\/#?]+)/);
    if (!m) return null;
    var repo = encodeURIComponent(m[1]) + "/" + encodeURIComponent(m[2].replace(/\.git$/, ""));
    return getJSON("https://api.github.com/repos/" + repo, 12000, hd)
      .then(function (r) { return { repo: repo, name: r.full_name, pushed: r.pushed_at, stars: r.stargazers_count || 0, forks: r.forks_count || 0, arch: !!r.archived, issues: r.open_issues_count || 0 }; })
      .catch(function (e) { if (e && (e.status === 403 || e.status === 429)) limited = true; return null; });
  })).then(function (a) {
    a = a.filter(Boolean);
    if (!a.length) return { list: [], limited: limited };
    a.sort(function (x, y) { return new Date(y.pushed) - new Date(x.pushed); });
    var best = a[0];
    return Promise.all([
      getJSON("https://api.github.com/repos/" + best.repo + "/stats/participation", 12000, hd).then(function (p) { var all = (p && p.all) || []; return all.length >= 8 ? { c4: sumLast(all, 4), c26: sumLast(all, 26) } : null; }).catch(function () { return null; }),
      getJSON("https://api.github.com/repos/" + best.repo + "/releases/latest", 12000, hd).then(function (r) { return (r && r.published_at) || null; }).catch(function () { return null; })
    ]).then(function (x) { if (x[0]) { best.c4 = x[0].c4; best.c26 = x[0].c26; } if (x[1]) best.rel = x[1]; return { list: a, limited: limited }; });
  });
}
var chainsCache = null;
function fetchChains() {
  if (chainsCache && Date.now() - chainsCache.ts < 3600000) return Promise.resolve(chainsCache.map);
  return getJSON("https://api.llama.fi/v2/chains", 15000).then(function (a) {
    var m = {}; (a || []).forEach(function (x) { if (x && x.gecko_id && x.tvl > 0) m[x.gecko_id] = x.tvl; });
    chainsCache = { ts: Date.now(), map: m }; return m;
  }).catch(function () { return null; });
}
function readDetailCache() { try { return JSON.parse(localStorage.getItem(DETAIL_KEY) || "{}"); } catch (e) { return {}; } }
function writeDetailCache(id, d) {
  try {
    var all = readDetailCache(); all[id] = { ts: Date.now(), d: d };
    var keys = Object.keys(all);
    if (keys.length > 60) keys.sort(function (a, b) { return all[a].ts - all[b].ts; }).slice(0, keys.length - 60).forEach(function (k) { delete all[k]; });
    localStorage.setItem(DETAIL_KEY, JSON.stringify(all));
  } catch (e) {}
}
function loadDetail(id) {
  var cached = readDetailCache()[id];
  if (cached && Date.now() - cached.ts < (cached.d && cached.d.ghLimited ? 30 * 60000 : DETAIL_TTL)) { state.detail[id] = { s: "ok", d: cached.d }; render(); return Promise.resolve(); }
  state.detail[id] = { s: "loading" }; render();
  var d;
  return getJSON("https://api.coingecko.com/api/v3/coins/" + encodeURIComponent(id) + "?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false&sparkline=false", 20000)
    .then(function (j) { d = slim(j); return Promise.all([d.repos.length ? fetchGithub(d.repos) : Promise.resolve({ list: [], limited: false }), fetchChains()]); })
    .then(function (x) {
      d.gh = x[0].list; d.ghLimited = x[0].limited; d.ghTried = true; d.tvl = x[1] && x[1][id] > 0 ? x[1][id] : null;
      state.detail[id] = { s: "ok", d: d }; writeDetailCache(id, d);
    }).catch(function (e) {
      state.detail[id] = { s: "err", m: e && e.status === 429 ? "CoinGecko موقتاً محدودیت گذاشته؛ یک دقیقه صبر کنید و دوباره باز کنید." : "اطلاعات دریافت نشد (" + ((e && e.message) || "خطا") + "). ردیف را ببندید و دوباره باز کنید." };
    }).then(render);
}
function loadFutures(sym) {
  var c0 = state.fut[sym];
  if (c0 && (c0.s === "loading" || (c0.ts && Date.now() - c0.ts < SHARED_TTL))) return;
  state.fut[sym] = { s: "loading" };
  var q = encodeURIComponent(sym) + "USDT", base = "https://fapi.binance.com";
  function opt(url) { return getJSON(base + url, 12000).catch(function () { return null; }); }
  Promise.all([
    opt("/futures/data/topLongShortPositionRatio?symbol=" + q + "&period=1d&limit=7"),
    opt("/futures/data/globalLongShortAccountRatio?symbol=" + q + "&period=1d&limit=7"),
    opt("/futures/data/openInterestHist?symbol=" + q + "&period=1d&limit=8"),
    opt("/fapi/v1/premiumIndex?symbol=" + q),
    opt("/futures/data/takerlongshortRatio?symbol=" + q + "&period=1d&limit=7")
  ]).then(function (a) {
    var top = Array.isArray(a[0]) && a[0].length ? a[0] : null, glob = Array.isArray(a[1]) && a[1].length ? a[1] : null;
    var oi = Array.isArray(a[2]) && a[2].length > 1 ? a[2] : null, fp = a[3] && a[3].lastFundingRate !== undefined ? a[3] : null, tk = Array.isArray(a[4]) && a[4].length ? a[4] : null;
    if (!top && !glob && !oi && !fp && !tk) { state.fut[sym] = { s: "na", ts: Date.now() }; return; }
    var d = {};
    if (tk) { var tl = tk.slice(-3), ts = 0; tl.forEach(function (z) { ts += parseFloat(z.buySellRatio) || 0; }); d.taker = ts / tl.length; }
    if (top) { d.topNow = parseFloat(top[top.length - 1].longAccount) * 100; d.topOld = parseFloat(top[0].longAccount) * 100; }
    if (glob) d.globNow = parseFloat(glob[glob.length - 1].longAccount) * 100;
    if (oi) { var o0 = parseFloat(oi[0].sumOpenInterestValue), o1 = parseFloat(oi[oi.length - 1].sumOpenInterestValue); if (o0 > 0) d.oiCh = (o1 / o0 - 1) * 100; }
    if (fp) d.fund = parseFloat(fp.lastFundingRate) * 100;
    state.fut[sym] = { s: "ok", ts: Date.now(), d: d };
  }).catch(function () { state.fut[sym] = { s: "na", ts: Date.now() }; }).then(render);
}
function futHtml(c) {
  var fu = state.fut[c.sym], h = '<h3>موقعیت معامله‌گران بزرگ <small class="sx-dm">فیوچرز Binance</small></h3>';
  if (!fu || fu.s === "loading") return h + '<p class="sx-dm">در حال دریافت…</p>';
  if (fu.s !== "ok") return h + '<p class="sx-dm">داده‌ای پیدا نشد (احتمالاً این ارز فیوچرز USDT در Binance ندارد یا Binance وصل نشد).</p>';
  var d = fu.d, f = [];
  function sg(n, k) { return (n >= 0 ? "+" : "") + n.toFixed(k); }
  if (d.topNow !== undefined) f.push(["لانگ معامله‌گران بزرگ", d.topNow.toFixed(0) + "% (۷ روز پیش " + d.topOld.toFixed(0) + "%)"]);
  if (d.globNow !== undefined) f.push(["لانگ کل معامله‌گران", d.globNow.toFixed(0) + "%"]);
  if (d.oiCh !== undefined) f.push(["تغییر Open Interest ۷ روزه", fmtPct(d.oiCh)]);
  if (d.fund !== undefined) f.push(["نرخ فاندینگ", sg(d.fund, 3) + "%"]);
  if (d.taker !== undefined && isFinite(d.taker)) f.push(["خرید به فروش تهاجمی (۳ روز)", d.taker.toFixed(2) + (d.taker > 1.05 ? " (خریدار قوی‌تر)" : d.taker < 0.95 ? " (فروشنده قوی‌تر)" : "")]);
  h += '<div class="sx-facts">' + f.map(function (x) { return "<div>" + x[0] + "<b>" + esc(x[1]) + "</b></div>"; }).join("") + "</div>";
  if (d.topNow !== undefined && d.globNow !== undefined) {
    var diff = d.topNow - d.globNow;
    h += '<p class="sx-sig">' + (diff >= 5 ? "معامله‌گران بزرگ از بقیه‌ی بازار لانگ‌ترند (" + diff.toFixed(0) + " واحد درصد بیشتر)." : diff <= -5 ? "معامله‌گران بزرگ از بقیه‌ی بازار شورت‌ترند (" + Math.abs(diff).toFixed(0) + " واحد درصد کمتر لانگ)." : "موقعیت معامله‌گران بزرگ نزدیک به کل بازار است.") + "</p>";
  }
  return h;
}

/* ================= Hyperliquid (API عمومی): آمار بازار و کیف‌پول‌های برتر ================= */
var HL_URL = "https://api.hyperliquid.xyz/info", HL_LB = "https://stats-data.hyperliquid.xyz/Mainnet/leaderboard";
var HL_LB_KEY = "edrisi-hl-lb-v1", HL_WALLETS_KEY = "edrisi-hl-wallets", HL_PREV_KEY = "edrisi-hl-prev-v1";
var HL_TOP = 40, HL_MIN_ACCT = 300000;
state.hlm = null;
state.wh = { s: "idle", ts: 0, agg: {}, n: 0, err: "", since: 0 };
function hlSym(n) { n = String(n); return /^k[A-Z0-9]/.test(n) ? n.slice(1) : n; }
function hlPost(body, ms) {
  var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, ms || 15000);
  return fetch(HL_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ctl.signal })
    .then(function (r) { if (!r.ok) { var e = new Error("HTTP " + r.status); e.status = r.status; throw e; } return r.json(); })
    .finally(function () { clearTimeout(t); });
}
function loadHlMarket() {
  if (state.hlm && Date.now() - state.hlm.ts < SHARED_TTL) return Promise.resolve();
  return hlPost({ type: "metaAndAssetCtxs" }).then(function (a) {
    var u = a[0].universe, cx = a[1], m = {}, i, c, mk, pv;
    for (i = 0; i < u.length; i++) {
      c = cx[i]; if (!c || u[i].isDelisted) continue;
      mk = parseFloat(c.markPx); pv = parseFloat(c.prevDayPx);
      m[hlSym(u[i].name)] = { fund: parseFloat(c.funding) * 100, oi: parseFloat(c.openInterest) * mk, vol: parseFloat(c.dayNtlVlm), ch: pv > 0 ? (mk / pv - 1) * 100 : null };
    }
    state.hlm = { ts: Date.now(), m: m };
  }).catch(function () { state.hlm = { ts: Date.now(), m: null }; });
}
function readLb() { try { return JSON.parse(localStorage.getItem(HL_LB_KEY) || "null"); } catch (e) { return null; } }
function hlWalletList() {
  var c = readLb();
  if (c && c.list && c.list.length && Date.now() - c.ts < 24 * 3600000) return Promise.resolve(c.list);
  return getJSON(HL_LB, 60000).then(function (j) {
    var rows = (j && j.leaderboardRows) || [];
    var list = rows.map(function (r) {
      var w = {}; (r.windowPerformances || []).forEach(function (p) { w[p[0]] = p[1]; });
      return { a: r.ethAddress, v: parseFloat(r.accountValue), m: w.month ? parseFloat(w.month.pnl) : 0, mr: w.month ? parseFloat(w.month.roi) : 0, at: w.allTime ? parseFloat(w.allTime.pnl) : 0 };
    }).filter(function (x) { return x.v >= HL_MIN_ACCT && x.m > 0 && x.mr > 0 && x.at > 0; }).sort(function (a, b) { return b.m - a.m; }).slice(0, HL_TOP);
    if (list.length) { try { localStorage.setItem(HL_LB_KEY, JSON.stringify({ ts: Date.now(), list: list })); } catch (e) {} }
    return list;
  });
}
function customWallets() { try { return (localStorage.getItem(HL_WALLETS_KEY) || "").split(/[\s,;]+/).filter(function (x) { return /^0x[0-9a-fA-F]{40}$/.test(x); }); } catch (e) { return []; } }
function loadWhales(force) {
  var W = state.wh;
  if (W.s === "loading") return Promise.resolve();
  if (!force && W.s === "ok" && Date.now() - W.ts < 15 * 60000) return Promise.resolve();
  W.s = "loading"; W.err = ""; render();
  var stale = readLb();
  return hlWalletList().catch(function () { return stale && stale.list ? stale.list : []; }).then(function (list) {
    var addrs = list.map(function (x) { return x.a; });
    customWallets().forEach(function (a) { if (addrs.indexOf(a) < 0) addrs.push(a); });
    if (!addrs.length) throw new Error("NOWALLET");
    var agg = {}, ok = 0;
    return pool(addrs, 6, function (a) {
      return hlPost({ type: "clearinghouseState", user: a }, 12000).then(function (s) {
        ok++;
        ((s && s.assetPositions) || []).forEach(function (p) {
          var P = p.position; if (!P) return;
          var sym = hlSym(P.coin), val = Math.abs(parseFloat(P.positionValue));
          if (!(val > 0)) return;
          var g = agg[sym] || (agg[sym] = { l: 0, s: 0, nl: 0, ns: 0 });
          if (parseFloat(P.szi) > 0) { g.l += val; g.nl++; } else { g.s += val; g.ns++; }
        });
      }).catch(function () {});
    }).then(function () {
      if (!ok) throw new Error("HLFAIL");
      var prev = null, net = {}, now = Date.now();
      try { prev = JSON.parse(localStorage.getItem(HL_PREV_KEY) || "null"); } catch (e) {}
      Object.keys(agg).forEach(function (k) { net[k] = agg[k].l - agg[k].s; });
      W.since = 0;
      if (prev && now - prev.ts > 30 * 60000 && now - prev.ts < 3 * 86400000) {
        Object.keys(agg).forEach(function (k) { agg[k].d = net[k] - ((prev.net && prev.net[k]) || 0); });
        W.since = prev.ts;
      }
      if (!prev || now - prev.ts > 60 * 60000) { try { localStorage.setItem(HL_PREV_KEY, JSON.stringify({ ts: now, net: net })); } catch (e) {} }
      W.agg = agg; W.n = ok; W.ts = now; W.s = "ok";
    });
  }).catch(function (e) {
    W.s = "err";
    W.err = e && e.message === "NOWALLET" ? "لیدربورد هایپرلکوید باز نشد و آدرس دلخواهی هم وارد نشده (VPN را امتحان کنید یا آدرس‌ها را در تنظیمات پیشرفته بگذارید)." : "API هایپرلکوید پاسخ نداد؛ کمی بعد دوباره بزنید.";
  }).then(render);
}
function whaleOf(sym) {
  var g = state.wh.s === "ok" && state.wh.agg[sym];
  if (!g) return null;
  var t = g.l + g.s;
  if (t < 200000 || g.nl + g.ns < 2) return null;
  return { net: Math.round((g.l - g.s) / t * 100), p: Math.round(g.l / t * 100), l: g.l, s: g.s, nl: g.nl, ns: g.ns, d: g.d };
}
/* امتیاز ترکیبی پول هوشمند: ۵۵٪ جریان کندلی + ۴۵٪ خالص لانگ/شورت کیف‌پول‌های برتر هایپرلکوید */
function sf(c) {
  var v = vOf(c), f = v && v.f !== null && v.f !== undefined ? v.f : null, w = whaleOf(c.sym);
  if (f === null && !w) return null;
  if (!w) return f;
  if (f === null) return w.net;
  return Math.round(0.55 * f + 0.45 * w.net);
}
function hlHtml(c) {
  var m = state.hlm && state.hlm.m ? state.hlm.m[c.sym] : null, w = whaleOf(c.sym), s = sf(c), f = [];
  var h = '<h3>پول هوشمند و هایپرلکوید <small class="sx-dm">API عمومی و رایگان</small></h3>';
  if (s !== null) f.push(["امتیاز ترکیبی پول هوشمند", (s > 0 ? "+" : "") + s]);
  if (w) {
    f.push(["لانگ نهنگ‌ها", "$" + fmtBig(w.l) + " (" + w.nl + " کیف‌پول)"]);
    f.push(["شورت نهنگ‌ها", "$" + fmtBig(w.s) + " (" + w.ns + " کیف‌پول)"]);
    if (w.d !== undefined) f.push(["تغییر خالص از بروزرسانی قبل", (w.d >= 0 ? "+" : "-") + "$" + fmtBig(Math.abs(w.d))]);
  }
  if (m) { f.push(["فاندینگ ساعتی HL", (m.fund >= 0 ? "+" : "") + m.fund.toFixed(4) + "%"]); f.push(["Open Interest در HL", "$" + fmtBig(m.oi)]); f.push(["حجم ۲۴ساعته HL", "$" + fmtBig(m.vol)]); }
  if (!f.length) return h + '<p class="sx-dm">' + (state.wh.s === "loading" ? "در حال دریافت…" : "این ارز در هایپرلکوید معامله نمی‌شود یا نهنگ‌های ردیابی‌شده موقعیتی در آن ندارند. برای دیدن موقعیت نهنگ‌ها یک بار تب «پول هوشمند» را باز کنید.") + "</p>";
  h += '<div class="sx-facts">' + f.map(function (x) { return "<div>" + x[0] + "<b>" + esc(x[1]) + "</b></div>"; }).join("") + "</div>";
  if (w) h += '<p class="sx-sig">' + (w.p >= 65 ? "بیشتر پول نهنگ‌های برتر هایپرلکوید روی لانگ است (" + w.p + "٪)." : w.p <= 35 ? "بیشتر پول نهنگ‌های برتر هایپرلکوید روی شورت است (" + (100 - w.p) + "٪ شورت)." : "موقعیت نهنگ‌های برتر تقریباً متعادل است.") + " ممکن است بخشی هج باشد؛ این سیگنال تأییدکننده است نه پیش‌بینی.</p>";
  return h;
}
function toggle(id) {
  if (state.open[id]) { delete state.open[id]; render(); return; }
  state.open[id] = true;
  var coin0 = cur().coins.filter(function (x) { return x.id === id; })[0];
  if (coin0) loadFutures(coin0.sym);
  loadHlMarket().then(render);
  var d = state.detail[id];
  if (!d || d.s === "err") loadDetail(id); else render();
}

/* ================= scores ================= */
function lg(x, full) { return x > 0 ? clamp(Math.log10(1 + x) / Math.log10(1 + full) * 10, 0, 10) : 0; }
function avg(a) { a = a.filter(function (x) { return x !== null && x !== undefined && isFinite(x); }); return a.length ? a.reduce(function (s, x) { return s + x; }, 0) / a.length : null; }
function devScore(d) {
  if (!d.gh || !d.gh.length) return null;
  var best = 0;
  d.gh.forEach(function (g) {
    var days = (Date.now() - new Date(g.pushed).getTime()) / 86400000;
    var rec = days <= 7 ? 10 : days <= 30 ? 8 : days <= 90 ? 6 : days <= 180 ? 4 : days <= 365 ? 2 : 0.5;
    var parts = [[rec, 0.35], [lg(g.stars, 10000), 0.15], [lg(g.forks, 3000), 0.10]];
    if (g.c4 !== undefined && g.c4 !== null) parts.push([lg(g.c4, 150), 0.25]);
    if (g.rel) { var rd = (Date.now() - new Date(g.rel).getTime()) / 86400000; parts.push([rd <= 90 ? 10 : rd <= 180 ? 7 : rd <= 365 ? 4 : 1, 0.15]); }
    var sw = 0, sv = 0;
    parts.forEach(function (p) { sw += p[1]; sv += p[0] * p[1]; });
    var s = sv / sw;
    if (g.arch) s = Math.min(s, 2);
    best = Math.max(best, s);
  });
  return best;
}
function techScore(v) {
  if (!v || v.r === null || v.r === undefined) return null;
  var r = v.r, s;
  if (r < 20) s = 10; else if (r < 30) s = 10 - (r - 20) * 0.15; else if (r < 45) s = 8.5 - (r - 30) * 0.3; else if (r < 70) s = 4 - (r - 45) * 0.1; else s = 1;
  if (v.x !== null && v.x !== undefined && v.x >= 0) s += 1.5;
  return clamp(s, 0, 10);
}
/* جدول مقایسه‌ی EnterCrypto (داده‌ی مه ۲۰۲۶): [نام، امتیاز کلی از ۱۰، پتانسیل سفته‌بازی از ۱۰، ریسک] */
var EXT = {"BTC":["Bitcoin",8.5,6.0,"Medium"],"ETH":["Ethereum",8.3,7.0,"Medium"],"XRP":["XRP",6.0,6.0,"High"],"BNB":["BNB",6.2,6.0,"High"],"SOL":["Solana",7.5,8.0,"High"],"TRX":["TRON",4.7,5.0,"Very High"],"FIGR":["Figure Heloc",4.7,2.0,"High"],"DOGE":["Dogecoin",3.5,6.0,"Very High"],"WBT":["WhiteBIT Coin",5.8,6.0,"High"],"HYPE":["Hyperliquid",7.2,8.0,"High"],"LEO":["LEO Token",5.5,4.0,"High"],"ADA":["Cardano",6.0,6.0,"High"],"BCH":["Bitcoin Cash",5.0,5.0,"High"],"XMR":["Monero",6.5,7.0,"Very High"],"LINK":["Chainlink",7.0,7.0,"Medium"],"ZEC":["Zcash",5.5,6.0,"High"],"CC":["Canton",6.8,7.0,"Medium"],"XLM":["Stellar",6.5,7.0,"Medium"],"LTC":["Litecoin",4.5,4.0,"High"],"AVAX":["Avalanche",6.5,7.0,"High"],"TON":["Toncoin",6.5,7.0,"High"],"HBAR":["Hedera",5.8,5.0,"High"],"SUI":["Sui",6.8,7.0,"High"],"SHIB":["Shiba Inu",3.0,5.0,"Very High"],"M":["MemeCore",3.8,6.0,"Very High"],"RAIN":["Rain",5.8,6.0,"High"],"CRO":["Cronos",4.8,5.0,"High"],"TAO":["Bittensor",6.5,7.0,"High"],"DOT":["Polkadot",5.0,5.0,"Very High"],"UNI":["Uniswap",6.5,6.0,"High"],"MNT":["Mantle",5.8,6.0,"High"],"WLFI":["World Liberty Financial",3.2,5.0,"Very High"],"PI":["Pi Network",4.0,5.0,"Very High"],"SKY":["Sky",6.5,6.0,"Medium"],"OKB":["OKB",5.8,5.0,"High"],"HTX":["HTX DAO",3.5,4.0,"Very High"],"ASTER":["Aster",5.5,6.0,"High"],"PEPE":["Pepe",3.0,6.0,"Very High"],"NEAR":["NEAR Protocol",5.2,5.0,"Very High"],"ONDO":["Ondo Finance",6.8,7.0,"High"],"BGB":["Bitget Token",5.8,6.0,"High"],"ICP":["Internet Computer",5.5,6.0,"Very High"],"AAVE":["Aave",7.0,7.0,"High"],"ETC":["Ethereum Classic",5.0,5.0,"High"],"MORPHO":["Morpho",6.5,6.0,"High"],"KCS":["KuCoin Token",5.0,5.0,"High"],"ALGO":["Algorand",4.5,4.0,"Very High"],"POL":["POL",4.8,5.0,"Very High"],"ENA":["Ethena",5.5,6.0,"Very High"],"QNT":["Quant",6.5,6.0,"High"],"RENDER":["Render",6.0,6.0,"High"],"BCAP":["Blockchain Capital",5.5,3.0,"Medium"],"KAS":["Kaspa",5.0,5.0,"High"],"ATOM":["Cosmos Hub",5.0,5.0,"Very High"],"NEXO":["NEXO",5.5,5.0,"Medium"],"GT":["Gate",5.0,5.0,"High"],"WLD":["Worldcoin",3.5,5.0,"Very High"],"APT":["Aptos",5.5,5.0,"Very High"],"SKYAI":["SkyAI",3.5,5.0,"Very High"],"FIL":["Filecoin",5.0,5.0,"Very High"],"ARB":["Arbitrum",5.5,5.0,"Very High"],"JST":["JUST",4.5,4.0,"High"],"PENGU":["Pudgy Penguins",3.5,5.0,"Very High"],"PUMP":["Pump.fun",3.0,5.0,"Very High"],"FLR":["Flare",5.0,5.0,"High"],"VET":["VeChain",5.0,4.0,"Very High"],"JUP":["Jupiter",5.5,5.0,"Very High"],"BDX":["Beldex",4.0,4.0,"High"],"LUNC":["Terra Luna Classic",2.5,3.0,"Extreme"]};
var RISK_FA = { "Low": "کم", "Medium": "متوسط", "High": "زیاد", "Very High": "خیلی زیاد", "Extreme": "بحرانی" };
function extFor(c) {
  if (!c || !c.sym || !EXT.hasOwnProperty(c.sym)) return null;
  var e = EXT[c.sym], a = String(e[0]).toLowerCase().split(/[\s(]/)[0], b = String(c.name || "").toLowerCase().split(/[\s(]/)[0];
  if (!a || !b || (a.indexOf(b) < 0 && b.indexOf(a) < 0)) return null;
  return { o: e[1], u: e[2], r: e[3] };
}
var TRACKWHALE = { BTC: "bitcoin", ETH: "ethereum", XRP: "xrp", TRX: "trx", XLM: "xlm", WLD: "wld", LINK: "link", UNI: "uni", AAVE: "aave", PEPE: "pepe", SHIB: "shib", ONDO: "ondo", ENA: "ena", LDO: "ldo", ETHFI: "ethfi", FET: "fet", SAND: "sand", POL: "pol", STRK: "strk", WLFI: "wlfi", PENDLE: "pendle", ENS: "ens", FLOKI: "floki", SYRUP: "syrup" };
function computeScores(d, coin, v) {
  var ratio = d.mcap > 0 && d.vol >= 0 ? d.vol / d.mcap : null;
  var cap = d.max > 0 ? d.max : (d.tot > 0 ? d.tot : null);
  var supplyS = cap && d.circ > 0 ? clamp(d.circ / cap, 0, 1) * 10 : null;
  var years = d.genesis ? (Date.now() - new Date(d.genesis).getTime()) / (365.25 * 86400000) : null;
  var ageS = years !== null && isFinite(years) ? clamp(years / 6 * 10, 0, 10) : null;
  var rankS = coin.rank ? clamp(10 - 3.2 * Math.log10(coin.rank / 10), 0, 10) : null;
  var items = [
    { k: "tech", l: "تکنیکال", n: "RSI و MACD روی همین تایم‌فریم", v: techScore(v), w: 0.25 },
    { k: "fund", l: "بنیادی", n: "رتبه، سن پروژه، عرضه در گردش" + (d.tvl > 0 ? "، TVL شبکه" : ""), v: avg([rankS, ageS, supplyS, d.tvl > 0 ? lg(d.tvl, 2e10) : null]), w: 0.20 },
    { k: "dev", l: "توسعه", n: d.repos && d.repos.length ? (d.gh && d.gh.length ? "کامیت، آخرین نسخه، ستاره‌ها در GitHub" : (d.ghLimited ? "محدودیت GitHub؛ توکن را در تنظیمات پیشرفته وارد کنید" : "GitHub پاسخ نداد")) : "مخزن GitHub ثبت نشده", v: devScore(d), w: 0.15 },
    { k: "comm", l: "جامعه و محبوبیت", n: "تعداد دنبال‌کنندگان در CoinGecko", v: d.watch > 0 ? lg(d.watch, 2e6) : null, w: 0.15 },
    { k: "liq", l: "نقدشوندگی", n: "حجم ۲۴ساعته نسبت به مارکت‌کپ", v: ratio !== null ? clamp(ratio / 0.08 * 10, 0, 10) : null, w: 0.15 },
    { k: "sent", l: "احساسات کاربران", n: "رأی مثبت کاربران CoinGecko", v: d.sent > 0 ? d.sent / 10 : null, w: 0.10 }
  ];
  var baseCnt = items.filter(function (it) { return it.v !== null && isFinite(it.v); }).length, ext = extFor(coin);
  if (ext) {
    var counted = baseCnt <= 3;
    items.push({ k: "ext", l: "ارزیابی EnterCrypto", n: "داده‌ی مه ۲۰۲۶ · " + (counted ? "چون داده‌ی دیگر کم بود در امتیاز کلی حساب شد" : "فقط نمایشی، در امتیاز کلی حساب نشد"), v: ext.o, w: counted ? 0.15 : 0, info: !counted });
  }
  var sw = 0, sv = 0, cnt = 0, of = 6;
  items.forEach(function (it) { if (it.w > 0 && it.v !== null && isFinite(it.v)) { sw += it.w; sv += it.v * it.w; cnt++; } });
  if (ext && baseCnt <= 3) of = 7;
  var flags = [];
  if (ratio !== null && ratio < 0.01) flags.push("حجم معاملات کمتر از ۱٪ مارکت‌کپ است؛ ورود و خروج سخت می‌شود.");
  if (cap && d.circ > 0 && d.circ / cap < 0.3) flags.push("کمتر از ۳۰٪ عرضه در گردش است؛ آزاد شدن توکن‌های جدید می‌تواند فشار فروش بسازد.");
  if (years !== null && years < 1) flags.push("کمتر از یک سال از شروع این ارز گذشته است.");
  if (coin.rank && coin.rank > 300) flags.push("رتبه‌ی مارکت‌کپ پایین است؛ نوسان و ریسک بیشتر است.");
  if (d.ath !== null && d.ath !== undefined && d.ath < -90) flags.push("قیمت بیش از ۹۰٪ زیر قله‌ی تاریخی است.");
  return { items: items, total: sw ? sv / sw : null, count: cnt, of: of, ext: ext, flags: flags, ratio: ratio, supplyPct: cap && d.circ > 0 ? d.circ / cap * 100 : null, years: years };
}

/* ================= render helpers ================= */
var TVI = '<svg viewBox="0 0 24 24"><path d="M3 17l5-6 4 3 8-9"/><path d="M14 5h6v6"/></svg>';
function tvUrl(c) { return "https://www.tradingview.com/chart/?symbol=" + encodeURIComponent((TVX[c.ex] || "BINANCE") + ":" + c.sym + "USDT"); }
function vOf(c) { return state.mode === "live" ? c.L : c.C; }
function isLow(v) { return v && v.r !== null && v.r !== undefined && v.r < state.thr; }
function hasX(v) { return v && v.x !== null && v.x !== undefined && v.x >= 0; }
function isNew(v) { return isLow(v) && v.rp !== null && v.rp !== undefined && v.rp >= state.thr; }
function inflow(c) { var s = sf(c); return s !== null && s >= 25; }
function outflow(c) { var s = sf(c); return s !== null && s <= -25; }
function fmtPrice(p) {
  if (p == null || !isFinite(p)) return "-";
  if (p >= 1000) return p.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (p >= 1) return p.toFixed(2);
  if (p >= 0.0001) return Number(p.toPrecision(3)).toString();
  return p.toFixed(9).replace(/0+$/, "");
}
function fmtBig(n) {
  if (n == null || !isFinite(n)) return "-";
  var a = Math.abs(n);
  if (a >= 1e12) return (n / 1e12).toFixed(2) + "T";
  if (a >= 1e9) return (n / 1e9).toFixed(2) + "B";
  if (a >= 1e6) return (n / 1e6).toFixed(1) + "M";
  if (a >= 1e3) return (n / 1e3).toFixed(1) + "K";
  return n.toFixed(0);
}
function fmtPct(n) { return n == null || !isFinite(n) ? "-" : (n >= 0 ? "+" : "") + n.toFixed(1) + "%"; }
function ageText(ts) {
  if (!ts) return "";
  var m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return "همین الان";
  if (m < 60) return m + " دقیقه پیش";
  var h = Math.round(m / 60);
  if (h < 48) return h + " ساعت پیش";
  return Math.round(h / 24) + " روز پیش";
}
function tone(v) { return v >= 7 ? "hi" : v >= 5 ? "mid" : "lo"; }
function verdict(v) { return v >= 7 ? "قوی" : v >= 5 ? "متوسط" : "ضعیف"; }

function detailHtml(c, v) {
  var st = state.detail[c.id];
  if (!st || st.s === "loading") return '<div class="sx-detail"><p class="sx-dm">در حال دریافت اطلاعات از CoinGecko و GitHub…</p></div>';
  if (st.s === "err") return '<div class="sx-detail"><p class="sx-dm err">' + esc(st.m) + "</p></div>";
  var d = st.d, S = computeScores(d, c, v), h = '<div class="sx-detail">';
  if (S.total !== null) h += '<div class="sx-total"><span class="sx-big sx-' + tone(S.total) + '">' + S.total.toFixed(1) + '<small class="num">از ۱۰</small></span><div><b>امتیاز کلی: ' + verdict(S.total) + "</b><small>میانگین وزنی " + S.count + " معیار از " + S.of + ". پیش‌بینی قیمت نیست.</small></div></div>";
  h += '<div class="sx-scores">';
  S.items.forEach(function (it) {
    if (it.v === null || !isFinite(it.v)) h += '<div class="sx-sc"><div class="sx-sl">' + it.l + "<small>" + it.n + '</small></div><span class="sx-na">داده‌ی کافی نیست</span></div>';
    else h += '<div class="sx-sc"><div class="sx-sl">' + it.l + "<small>" + it.n + '</small></div><div class="sx-sb"><i class="sx-bg-' + tone(it.v) + '" style="width:' + Math.round(it.v * 10) + '%"></i></div><b class="sx-' + tone(it.v) + '">' + it.v.toFixed(1) + "</b></div>";
  });
  h += "</div>";
  if (S.flags.length) h += '<ul class="sx-flags">' + S.flags.map(function (f) { return "<li>" + esc(f) + "</li>"; }).join("") + "</ul>";
  var facts = [["مارکت‌کپ", d.mcap ? "$" + fmtBig(d.mcap) : "-"], ["حجم ۲۴ساعته", d.vol ? "$" + fmtBig(d.vol) : "-"], ["حجم به مارکت‌کپ", S.ratio !== null ? (S.ratio * 100).toFixed(1) + "%" : "-"], ["فاصله از قله‌ی تاریخی", fmtPct(d.ath)], ["تغییر ۷ روزه", fmtPct(d.c7)], ["تغییر ۳۰ روزه", fmtPct(d.c30)], ["عرضه در گردش", S.supplyPct !== null ? S.supplyPct.toFixed(0) + "% از سقف" : "-"], ["سن پروژه", S.years !== null && isFinite(S.years) ? S.years.toFixed(1) + " سال" : "-"], ["دنبال‌کنندگان", d.watch ? fmtBig(d.watch) : "-"]];
  if (d.tvl > 0) facts.push(["TVL شبکه (DeFiLlama)", "$" + fmtBig(d.tvl)]);
  if (d.gh && d.gh.length) {
    var g = d.gh[0];
    facts.push(["ستاره‌ی GitHub", fmtBig(g.stars)]);
    facts.push(["آخرین فعالیت کد", Math.max(0, Math.round((Date.now() - new Date(g.pushed).getTime()) / 86400000)) + " روز پیش"]);
    if (g.c4 !== undefined && g.c4 !== null) facts.push(["کامیت ۴ هفته‌ی اخیر", String(g.c4)]);
    if (g.rel) facts.push(["آخرین نسخه (release)", Math.max(0, Math.round((Date.now() - new Date(g.rel).getTime()) / 86400000)) + " روز پیش"]);
  }
  h += '<div class="sx-facts">' + facts.map(function (f) { return "<div>" + f[0] + "<b>" + esc(f[1]) + "</b></div>"; }).join("") + "</div>";
  if (v && v.f !== null && v.f !== undefined) {
    var fl = v.f >= 25 ? "ورود پول" : v.f <= -25 ? "خروج پول" : "خنثی";
    h += '<h3>جریان پول (تخمینی) <span class="num ' + (v.f >= 25 ? "sx-hi" : v.f <= -25 ? "sx-lo" : "") + '">' + fl + " · " + (v.f > 0 ? "+" : "") + v.f + "</span></h3>";
    h += '<div class="sx-facts"><div>CMF (۲۰ کندل)<b>' + (v.cm !== null && v.cm !== undefined ? v.cm.toFixed(2) : "-") + "</b></div><div>سهم خرید تهاجمی (Binance)<b>" + (v.tb !== null && v.tb !== undefined ? (v.tb * 100).toFixed(0) + "%" : "-") + "</b></div><div>حجم نسبت به میانگین<b>" + (v.vs !== null && v.vs !== undefined ? v.vs.toFixed(1) + "×" : "-") + "</b></div></div>";
  }
  h += futHtml(c);
  h += hlHtml(c);
  if (S.ext) h += '<div class="sx-facts"><div>سطح ریسک (EnterCrypto)<b>' + esc(RISK_FA[S.ext.r] || S.ext.r) + '</b></div><div>پتانسیل سفته‌بازی (EnterCrypto)<b>' + S.ext.u + ' / 10</b></div></div>';
  h += '<p class="sx-disc">منبع: CoinGecko و GitHub. CoinGecko آمار توییتر و تلگرام را دیگر در API رایگان نمی‌دهد، برای همین امتیاز جامعه بر پایه‌ی تعداد دنبال‌کنندگان و رأی کاربران است. این امتیازها توصیه‌ی خرید نیستند. <a href="https://www.coingecko.com/en/coins/' + encodeURIComponent(c.id) + '" target="_blank" rel="noopener">صفحه‌ی ' + esc(c.name) + ' در CoinGecko</a></p>';
  var tw = TRACKWHALE[c.sym];
  h += '<p class="sx-disc">ردیابی نهنگ‌ها: <a href="' + (tw ? "https://trackwhale.io/" + tw + "-whale-tracker" : "https://trackwhale.io/exchange-flows") + '" target="_blank" rel="noopener">TrackWhale' + (tw ? " (" + esc(c.sym) + ")" : " (جریان صرافی‌ها)") + '</a> · <a href="https://app.nansen.ai/" target="_blank" rel="noopener">Nansen</a> (نیازمند حساب و پولی است). شاخص «جریان پول» تخمینی از حجم و قیمت است و داده‌ی کیف‌پول‌های برچسب‌خورده نیست.</p>';
  h += '<p class="sx-disc">منابع دیگر: <a href="https://www.bithub.ge/en/diligence/' + encodeURIComponent(c.id) + '" target="_blank" rel="noopener">گزارش Bithub</a> (اگر صفحه خالی یا ۴۰۴ بود برای این ارز گزارشی ندارند) · <a href="https://enter-crypto.com/crypto-reviews-comparison" target="_blank" rel="noopener">جدول مقایسه‌ی EnterCrypto</a> (فقط حدود ۹۰ ارز).</p>';
  return h + "</div>";
}
function rowHtml(c) {
  var v = vOf(c), low = isLow(v), open = !!state.open[c.id];
  var ch = c.ch == null ? "" : '<span class="sx-ch ' + (c.ch >= 0 ? "up" : "dn") + ' num">' + (c.ch >= 0 ? "+" : "") + c.ch.toFixed(1) + "%</span>";
  var rsiHtml = v.r === null || v.r === undefined ? '<span class="sx-rv num">-</span>' : '<span class="sx-rv num' + (low ? " low" : "") + '">' + v.r.toFixed(1) + '</span><div class="sx-gg"><i style="left:' + clamp(v.r, 0, 100) + '%"></i></div>';
  var tags = "";
  if (isNew(v)) tags += '<em class="sx-tag new">جدید</em>';
  if (hasX(v)) tags += '<em class="sx-tag mx">MACD ↑ زیر صفر · ' + (v.x === 0 ? "کندل جاری" : v.x + " کندل پیش") + "</em>";
  if (inflow(c)) tags += '<em class="sx-tag in">ورود پول' + (v && v.vs >= 1.8 ? " · حجم بالا" : "") + "</em>";
  else if (outflow(c)) tags += '<em class="sx-tag out">خروج پول</em>';
  var wz = whaleOf(c.sym);
  if (wz) tags += '<em class="sx-tag wh">نهنگ HL: ' + (wz.p >= 50 ? wz.p + "٪ لانگ" : (100 - wz.p) + "٪ شورت") + "</em>";
  return '<li class="sx-item"><div class="sx-row" data-id="' + esc(c.id) + '" role="button" tabindex="0" aria-expanded="' + open + '">' +
    '<span class="sx-rk num">' + (c.rank || "") + "</span>" +
    '<img class="sx-ic" src="' + esc(c.img || "") + '" alt="" loading="lazy" onerror="this.style.visibility=\'hidden\'">' +
    '<div class="sx-nm"><a class="sx-tv" href="' + tvUrl(c) + '" target="_blank" rel="noopener" title="باز کردن نمودار در TradingView">' + TVI + "<b>" + esc(c.sym) + "</b></a><span>" + esc(c.name) + "</span></div>" +
    '<div class="sx-mt"><span class="num">$' + fmtPrice(c.price) + "</span>" + ch + '<span class="sx-ex">' + esc(c.ex) + "</span></div>" +
    '<div class="sx-rs">' + rsiHtml + "</div>" +
    '<div class="sx-bd">' + tags + '<span class="sx-more">' + (open ? "بستن تحلیل ▴" : "تحلیل بنیادی ▾") + "</span></div></div>" +
    (open ? detailHtml(c, v) : "") + "</li>";
}

function render() {
  var D = cur();
  $("#sxThrVal").textContent = state.thr; $("#sxThr").value = state.thr;
  ["4h", "1d", "1w"].forEach(function (t) { $("#sxTf" + t).classList.toggle("on", state.tf === t); });
  $("#sxModeLive").classList.toggle("on", state.mode === "live");
  $("#sxModeClosed").classList.toggle("on", state.mode === "closed");
  $("#sxPanel").hidden = !state.cfg;
  $("#sxCfgBtn").classList.toggle("on", state.cfg);
  $("#sxCfgSum").textContent = TFS[state.tf].label + " · RSI < " + state.thr + " · " + (state.mode === "live" ? "کندل زنده" : "کندل بسته");

  var withR = D.coins.filter(function (c) { var v = vOf(c); return v.r !== null && v.r !== undefined; });
  var rsiList = withR.filter(function (c) { return isLow(vOf(c)); });
  var macdList = D.coins.filter(function (c) { return hasX(vOf(c)); });
  var bothList = rsiList.filter(function (c) { return hasX(vOf(c)); });
  var found = D.coins.filter(function (c) { var v = vOf(c); return isLow(v) || hasX(v); });
  var flowIn = found.filter(inflow), flowOut = found.filter(outflow), flowList = state.flow === "in" ? flowIn : flowOut;
  var nNew = rsiList.filter(function (c) { return isNew(vOf(c)); }).length;
  function tab(id, key, html) { var b = $(id); b.classList.toggle("on", state.tab === key); b.innerHTML = html; }
  tab("#sxTabRsi", "rsi", '<span class="ltr">RSI &lt; ' + state.thr + '</span><i class="sx-n">' + rsiList.length + "</i>" + (nNew ? '<i class="sx-nn">' + nNew + " جدید</i>" : ""));
  tab("#sxTabMacd", "macd", '<span class="ltr">MACD ↑</span><i class="sx-n">' + macdList.length + "</i>");
  tab("#sxTabBoth", "both", '<span>هر دو</span><i class="sx-n">' + bothList.length + "</i>");
  tab("#sxTabFlow", "flow", '<span>پول هوشمند</span><i class="sx-n">' + flowList.length + "</i>");

  var W = state.wh, flowTab = state.tab === "flow";
  $("#sxFlowSeg").hidden = !flowTab; $("#sxWh").hidden = !flowTab;
  $("#sxWhTxt").textContent = W.s === "loading" ? "در حال خواندن موقعیت کیف‌پول‌های برتر هایپرلکوید…" : W.s === "ok" ? "موقعیت " + W.n + " کیف‌پول برتر هایپرلکوید · " + ageText(W.ts) : W.s === "err" ? W.err : "داده‌ی نهنگ‌های هایپرلکوید هنوز گرفته نشده.";
  $("#sxWhGo").disabled = W.s === "loading";
  $("#sxFlowIn").classList.toggle("on", state.flow === "in"); $("#sxFlowOut").classList.toggle("on", state.flow === "out");
  $("#sxFlowIn").textContent = "ورود پول (" + flowIn.length + ")"; $("#sxFlowOut").textContent = "خروج پول (" + flowOut.length + ")";

  var base = state.tab === "rsi" ? rsiList : state.tab === "macd" ? macdList : state.tab === "both" ? bothList : flowList;
  var q = state.q.trim().toLowerCase();
  var shown = base.filter(function (c) { return !q || c.sym.toLowerCase().indexOf(q) > -1 || String(c.name).toLowerCase().indexOf(q) > -1; }).sort(function (a, b) {
    var va = vOf(a), vb = vOf(b);
    if (state.tab === "macd") { var d = va.x - vb.x; if (d) return d; }
    if (state.tab === "flow") { var df = state.flow === "in" ? sf(b) - sf(a) : sf(a) - sf(b); if (df) return df; }
    var ra = va.r === null || va.r === undefined ? 101 : va.r, rb = vb.r === null || vb.r === undefined ? 101 : vb.r;
    return ra - rb;
  });
  var ul = $("#sxList");
  if (!D.coins.length) ul.innerHTML = '<li class="sx-empty">' + (state.scanning ? "در حال بررسی ارزها…" : "برای تایم‌فریم " + TFS[state.tf].label + " هنوز داده‌ای نیست. دکمه‌ی بروزرسانی را بزنید.") + "</li>";
  else if (!shown.length) {
    var why = state.tab === "macd" ? "الان هیچ ارزی تقاطع صعودی MACD زیر صفر ندارد." : state.tab === "both" ? "الان ارزی نیست که هم RSI زیر " + state.thr + " و هم تقاطع MACD داشته باشد." : state.tab === "flow" ? (state.flow === "in" ? "الان ارزی با RSI پایین یا تقاطع MACD نیست که ورود پول هم داشته باشد." : "الان ارزی با RSI پایین یا تقاطع MACD نیست که خروج پول داشته باشد.") : "الان هیچ ارزی زیر " + state.thr + " نیست.";
    ul.innerHTML = '<li class="sx-empty">' + (q ? "ارزی با این نام پیدا نشد." : why) + "</li>";
  } else ul.innerHTML = shown.map(rowHtml).join("");

  if (!state.scanning && !state.err && D.ts) {
    var noRsi = D.coins.length - withR.length;
    $("#sxStatus").className = "sx-status";
    $("#sxStatus").textContent = "آخرین بروزرسانی: " + ageText(D.ts) + " · " + withR.length + " ارز بررسی شد" + (noRsi > 0 ? " · " + noRsi + " ارز سابقه‌ی کافی نداشت" : "");
  }
  var miss = D.missing || [], box = $("#sxMiss");
  box.hidden = !miss.length;
  if (miss.length) { $("#sxMissSum").textContent = miss.length + " ارز از ۴۰۰ ارز برتر بررسی نشد (جفت‌ارز USDT نداشتند)"; $("#sxMissList").textContent = miss.join("، "); }
}

/* ================= build UI ================= */
root.classList.add("sx");
root.innerHTML =
  '<div class="sx-tabs" role="group" aria-label="نوع اسکن">' +
    '<button type="button" class="sx-tab" id="sxTabRsi"></button><button type="button" class="sx-tab" id="sxTabMacd"></button>' +
    '<button type="button" class="sx-tab" id="sxTabBoth"></button><button type="button" class="sx-tab" id="sxTabFlow"></button></div>' +
  '<div class="sx-seg" id="sxFlowSeg" hidden><button type="button" id="sxFlowIn"></button><button type="button" id="sxFlowOut"></button></div>' +
  '<div class="card sx-wh" id="sxWh" hidden><span id="sxWhTxt"></span><button type="button" class="sx-btn" id="sxWhGo">بروزرسانی نهنگ‌ها</button></div>' +
  '<div class="sx-find"><input class="sx-search" id="sxQ" type="search" placeholder="جست‌وجوی نام یا نماد ارز" autocomplete="off">' +
    '<button type="button" class="sx-cfg" id="sxCfgBtn"><svg viewBox="0 0 24 24"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg><span id="sxCfgSum"></span></button></div>' +
  '<div class="card sx-panel" id="sxPanel" hidden>' +
    '<div class="sx-field"><span class="sx-lab">تایم‌فریم</span><div class="sx-seg"><button type="button" id="sxTf4h">۴ ساعته</button><button type="button" id="sxTf1d">روزانه</button><button type="button" id="sxTf1w">هفتگی</button></div></div>' +
    '<div class="sx-field"><label class="sx-lab" for="sxThr"><span>آستانه اشباع فروش (RSI کمتر از)</span><b class="sx-val num" id="sxThrVal">30</b></label><input type="range" class="sx-range" id="sxThr" min="15" max="40" step="1" value="30"></div>' +
    '<div class="sx-field"><span class="sx-lab">کندل مورد استفاده</span><div class="sx-seg"><button type="button" id="sxModeLive">کندل جاری (زنده)</button><button type="button" id="sxModeClosed">آخرین کندل بسته‌شده</button></div></div></div>' +
  '<div class="sx-act"><button type="button" class="sx-go" id="sxGo">بروزرسانی داده‌ها</button><div class="sx-bar"><i id="sxBarFill"></i></div><div class="sx-status" id="sxStatus" role="status" aria-live="polite"></div></div>' +
  '<ul class="sx-list" id="sxList"></ul>' +
  '<div class="sx-foot">' +
    '<details class="card" id="sxMiss" hidden><summary id="sxMissSum"></summary><p id="sxMissList"></p></details>' +
    '<details class="card"><summary>تنظیمات پیشرفته</summary>' +
      '<p><label for="sxGhTok">توکن GitHub (اختیاری)</label></p><p><input class="sx-search" id="sxGhTok" type="password" autocomplete="off" placeholder="github_pat_..." dir="ltr"></p>' +
      '<p>بدون توکن، GitHub فقط حدود ۶۰ درخواست در ساعت می‌دهد و بعد از آن امتیاز توسعه نمایش داده نمی‌شود. توکن فقط روی همین گوشی ذخیره می‌شود و فقط به api.github.com فرستاده می‌شود.</p>' +
      '<p><label for="sxHlW">کیف‌پول‌های دلخواه برای ردیابی در هایپرلکوید (هر آدرس در یک خط)</label></p><p><textarea class="sx-search" id="sxHlW" rows="3" dir="ltr" placeholder="0x..."></textarea></p>' +
      '<p>آدرس‌هایی که در Nansen، Arkham یا هر منبع دیگری پیدا کردید و در هایپرلکوید معامله می‌کنند را اینجا بگذارید تا کنار ۴۰ کیف‌پول برتر لیدربورد بررسی شوند.</p></details>' +
    '<details class="card"><summary>راهنما و توضیح معیارها</summary>' +
      '<p><b>RSI:</b> ۱۴ دوره‌ای به روش Wilder. «جدید» یعنی کندل قبلی RSI بالاتر از آستانه بود و کندل فعلی وارد ناحیه‌ی اشباع فروش شده.</p>' +
      '<p><b>MACD:</b> تقاطع صعودی یعنی خط MACD (۱۲ و ۲۶) خط سیگنال (۹) را از پایین به بالا قطع کرده، در حالی که هر دو زیر صفر هستند. تقاطع تا ۳ کندل اخیر نشان داده می‌شود.</p>' +
      '<p><b>پول هوشمند:</b> تخمینی از جریان پول که از کندل‌ها حساب می‌شود (CMF، تغییر حجم خرید و فروش، سهم خرید تهاجمی و جهش حجم). عدد از ۱۰۰- تا ۱۰۰+ است؛ از ۲۵+ «ورود پول» و از ۲۵- «خروج پول». اگر موقعیت کیف‌پول‌های برتر هایپرلکوید برای آن ارز در دسترس باشد، ۴۵٪ امتیاز از خالص لانگ/شورت آن‌ها می‌آید. لانگ بودن نهنگ‌ها ممکن است هج باشد و تضمین صعود نیست. این داده‌ی کیف‌پول‌های برچسب‌خورده (مثل Nansen) نیست.</p>' +
      '<p><b>تحلیل بنیادی:</b> با لمس هر ردیف باز می‌شود. امتیازها از ۱۰ هستند و جمع‌بندی ساده‌ای از داده‌های CoinGecko و GitHub‌اند، نه پیش‌بینی قیمت.</p>' +
      '<p><b>نمودار:</b> روی نماد هر ارز بزنید تا نمودارش در TradingView و روی همان صرافی‌ای که کندل از آن آمده باز شود.</p></details>' +
    '<p class="sx-note">فهرست ۴۰۰ ارز برتر از CoinGecko و کندل‌ها از Binance، Bybit، OKX، KuCoin و Gate (به همین ترتیب) گرفته می‌شود. ارزی که جفت‌ارز USDT نداشته باشد بررسی نمی‌شود. استیبل‌کوین‌ها و توکن‌های بسته‌بندی‌شده کنار گذاشته شده‌اند.</p>' +
    '<p class="sx-note">کندل‌ها بر اساس UTC هستند: روزانه از ۰۳:۳۰ بامداد تهران، ۴ ساعته از ۰۳:۳۰، ۰۷:۳۰، ۱۱:۳۰ و ... و هفتگی از دوشنبه ۰۳:۳۰. در تایم‌فریم هفتگی ارزهایی که حداقل ۲۰ هفته سابقه دارند بررسی می‌شوند. این ابزار توصیه‌ی خرید یا فروش نیست.</p>' +
  '</div>';

/* ================= wiring ================= */
function setTf(tf) {
  if (state.scanning || state.tf === tf) return;
  state.tf = tf; state.err = ""; savePrefs();
  var has = loadCache(tf); render();
  if (!has) scan();
}
$("#sxGo").addEventListener("click", function () { scan(); });
$("#sxTf4h").addEventListener("click", function () { setTf("4h"); });
$("#sxTf1d").addEventListener("click", function () { setTf("1d"); });
$("#sxTf1w").addEventListener("click", function () { setTf("1w"); });
$("#sxThr").addEventListener("input", function (e) { state.thr = Number(e.target.value); savePrefs(); render(); });
$("#sxModeLive").addEventListener("click", function () { state.mode = "live"; savePrefs(); render(); });
$("#sxModeClosed").addEventListener("click", function () { state.mode = "closed"; savePrefs(); render(); });
$("#sxCfgBtn").addEventListener("click", function () { state.cfg = !state.cfg; render(); });
[["rsi", "Rsi"], ["macd", "Macd"], ["both", "Both"], ["flow", "Flow"]].forEach(function (p) {
  $("#sxTab" + p[1]).addEventListener("click", function () { state.tab = p[0]; savePrefs(); render(); if (p[0] === "flow") { loadHlMarket().then(render); loadWhales(false); } });
});
$("#sxFlowIn").addEventListener("click", function () { state.flow = "in"; savePrefs(); render(); });
$("#sxFlowOut").addEventListener("click", function () { state.flow = "out"; savePrefs(); render(); });
$("#sxQ").addEventListener("input", function (e) { state.q = e.target.value; render(); });
$("#sxWhGo").addEventListener("click", function () { loadWhales(true); });
try { $("#sxHlW").value = localStorage.getItem(HL_WALLETS_KEY) || ""; } catch (err) {}
$("#sxHlW").addEventListener("change", function (e) { try { localStorage.setItem(HL_WALLETS_KEY, e.target.value.trim()); } catch (err) {} });
$("#sxGhTok").value = ghToken();
$("#sxGhTok").addEventListener("change", function (e) { try { localStorage.setItem(GH_TOKEN_KEY, e.target.value.trim()); } catch (err) {} });
$("#sxList").addEventListener("click", function (e) {
  if (e.target.closest("a")) return; /* لینک TradingView و منابع: فقط باز شود */
  var row = e.target.closest("[data-id]");
  if (row) toggle(row.getAttribute("data-id"));
});
$("#sxList").addEventListener("keydown", function (e) {
  if (e.key !== "Enter" && e.key !== " ") return;
  if (e.target.closest("a")) return;
  var row = e.target.closest("[data-id]");
  if (row) { e.preventDefault(); toggle(row.getAttribute("data-id")); }
});

/* اتصال به نوار پایین داشبورد: کنترل‌های سراسری (۴ ساعته/روزانه/بازه) فقط در تب‌های داشبورد دیده می‌شوند، اسکن اولین بار که تب باز شد شروع می‌شود */
loadPrefs();
loadCache(state.tf);
render();
var dock = document.querySelector(".dock");
if (dock) dock.addEventListener("click", function (e) {
  var b = e.target.closest("button");
  if (!b) return;
  var isR = b.getAttribute("data-t") === "r", gc = document.querySelector(".wrapx > .row");
  if (gc) gc.style.display = isR ? "none" : "";
  if (isR && !state.started) { state.started = true; if (!cur().coins.length) scan(); }
});
})();
