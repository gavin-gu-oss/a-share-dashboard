"""Long-window strategy mode, shared by both execution platforms.
The UI and predictive paths may keep their one-year views. Do not silently fall
back to short-window mode selection when the long history is unavailable.
"""
import bisect
import datetime as dt
import hashlib
import json
import math
import subprocess
from pathlib import Path

VERSION = "long-window-v1"
START = {"000001": "2019-01-02", "000688": "2020-11-02"}
CORE = tuple(START)
URL = "https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData"
BASE = Path(__file__).resolve().parent

def series_hash(rows):
    return hashlib.sha256(json.dumps(rows, separators=(",", ":")).encode("utf-8")).hexdigest()

def canonical_rows(payload, day):
    # Official source of existing project, not an interpolated/synthetic price.
    if not isinstance(payload, list) or not payload:
        raise ValueError("empty or malformed K-line payload")
    rows = [[r["day"]] + [float(r[k]) for k in ("open", "close", "high", "low", "volume")]
            for r in payload if r["day"] <= day]
    return rows

def verify(code, rows, day, close):
    if code not in START or not rows or rows[-1][0] != day:
        raise ValueError(f"{code}: long series not current")
    dates = [r[0] for r in rows]
    if any(dt.date.fromisoformat(x).isoformat() != x for x in dates):
        raise ValueError(f"{code}: malformed date")
    if any(a >= b for a, b in zip(dates, dates[1:])):
        raise ValueError(f"{code}: duplicate or unsorted dates")
    if bisect.bisect_left(dates, START[code]) < 80:
        raise ValueError(f"{code}: missing 80-session warm-up before fixed evaluation start")
    if len(dates) - bisect.bisect_left(dates, START[code]) < 250:
        raise ValueError(f"{code}: insufficient long evaluation window")
    if any(len(r) != 6 or not all(math.isfinite(v) and v > 0 for v in r[1:])
           or r[3] < max(r[1], r[2]) or r[4] > min(r[1], r[2]) for r in rows):
        raise ValueError(f"{code}: invalid OHLCV")
    if abs(rows[-1][2] - float(close)) > 0.011:
        raise ValueError(f"{code}: close disagrees with verified daily snapshot")
    return dates

def prepare(day, snap, cache_dir=None):
    """Fetch precisely the two public index histories; private cache is per as-of.
    Use an existing frozen per-day input on replay; never overwrite it implicitly.
    """
    cache = Path(cache_dir or BASE/"work") / f"strategy-history-{day}.json"
    if cache.exists():
        obj = json.loads(cache.read_text())
        if obj.get("asof") != day or obj.get("version") != VERSION:
            raise ValueError("long history cache version or date mismatch")
        series = obj.get("series")
        if not isinstance(series, dict) or not all(code in series for code in CORE):
            raise ValueError("long history cache missing required index series")
        stored_hashes = obj.get("sha256")
        if not isinstance(stored_hashes, dict) or any(stored_hashes.get(code) != series_hash(series[code]) for code in CORE):
            raise ValueError("long history cache missing or mismatched sha256")
    else:
        series = {}
        for code in CORE:
            url = f"{URL}?symbol=sh{code}&scale=240&ma=no&datalen=3000"
            call = subprocess.run(["curl","-fsS","--max-time","30","--retry","2","-e","https://finance.sina.com.cn/",url],
                                  check=True, capture_output=True, timeout=100)
            series[code] = canonical_rows(json.loads(call.stdout), day)
    for code in CORE:
        verify(code, series[code], day, snap["idx"][code]["q"]["last"])
    if not cache.exists():
        cache.parent.mkdir(parents=True, exist_ok=True)
        hashes = {code: series_hash(series[code]) for code in CORE}
        tmp = cache.with_suffix(".tmp")
        tmp.write_text(json.dumps({"version":VERSION,"asof":day,"sha256":hashes,"series":series}, separators=(",",":")))
        tmp.replace(cache)
    return series

def assess(te, code, rows, day, close):
    dates = verify(code, rows, day, close)
    _, *a = te.load_rows(rows)
    I = te.indicators(*a)
    st, kk, low = te.stage_series(I, te.events_series(I))
    rs = te.rside_series(I, st)
    start = bisect.bisect_left(dates, START[code])
    te.DATES_CUR = dates
    rb = te.rule_backtest(I, st, kk, start, rs)
    rb["mode"] = "hold" if rb["sharpe_diff"] <= te.HOLD_SHARPE_GAP else "timing"
    rb["strategy_version"] = VERSION
    rb["long_sample"] = {"source":URL, "first":dates[0], "last":dates[-1],
                         "evaluation_start":dates[start], "bars":len(rows),
                         "warmup_bars":start, "eval_bars":len(rows)-start,
                         "sha256":series_hash(rows)}
    return rb, dates, rs
