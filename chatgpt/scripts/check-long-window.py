#!/usr/bin/env python3
"""Offline reproducible checker for long-window strategy & fail-closed publish guards.

Reads real public K-line JSON files from a local directory (no network calls, no
private seeds required), evaluates `strategy.assess` and rolling-window technical
alignment for `--asof`, and verifies that missing/stale/corrupted long-window inputs
raise ValueError and block publishing (no silent fallback to short-window mode).
"""
import argparse
import bisect
import copy
import json
import sys
import tempfile
from pathlib import Path

import numpy as np

CALC_DIR = Path(__file__).resolve().parent.parent / "calc"
sys.path.insert(0, str(CALC_DIR))

import stance as SG  # noqa: E402
import strategy  # noqa: E402
import technical as te  # noqa: E402


def _extract_rows(payload, asof):
    if isinstance(payload, dict) and "data" in payload and isinstance(payload["data"], list):
        payload = payload["data"]
    if not isinstance(payload, list) or not payload:
        raise ValueError("empty or unsupported JSON K-line payload")
    first = payload[0]
    if isinstance(first, dict) and "day" in first:
        if asof is None:
            return [[r["day"]] + [float(r[k]) for k in ("open", "close", "high", "low", "volume")] for r in payload]
        return strategy.canonical_rows(payload, asof)
    if isinstance(first, list) and len(first) == 6:
        rows = [[str(r[0]), float(r[1]), float(r[2]), float(r[3]), float(r[4]), float(r[5])] for r in payload]
        return [r for r in rows if asof is None or r[0] <= asof]
    raise ValueError("unsupported K-line row format")


def _find_index_file(data_dir: Path, code: str) -> Path:
    candidates = [
        f"sh{code}.json",
        f"{code}.json",
        f"sh{code}_kline.json",
        f"{code}_kline.json",
        f"sh{code}-daily.json",
        f"{code}-daily.json",
    ]
    for name in candidates:
        p = data_dir / name
        if p.is_file():
            return p
    matches = sorted(p for p in data_dir.glob("*.json") if code in p.stem)
    if matches:
        return matches[0]
    raise FileNotFoundError(f"no public K-line JSON found for {code} in {data_dir}")


def load_public_series(data_dir: Path, asof: str | None):
    if not data_dir.is_dir():
        raise FileNotFoundError(f"data directory not found: {data_dir}")
    if asof:
        bundle = data_dir / f"strategy-history-{asof}.json"
        if bundle.is_file():
            obj = json.loads(bundle.read_text(encoding="utf-8"))
            if isinstance(obj.get("series"), dict) and all(c in obj["series"] for c in strategy.CORE):
                return {c: _extract_rows(obj["series"][c], asof) for c in strategy.CORE}, {
                    c: str(bundle) for c in strategy.CORE
                }
    raw_series = {}
    sources = {}
    for code in strategy.CORE:
        fp = _find_index_file(data_dir, code)
        payload = json.loads(fp.read_text(encoding="utf-8"))
        if isinstance(payload, dict) and isinstance(payload.get("series"), dict) and code in payload["series"]:
            raw_series[code] = _extract_rows(payload["series"][code], asof)
        else:
            raw_series[code] = _extract_rows(payload, asof)
        sources[code] = str(fp)
    return raw_series, sources


def _expect_fail(name, fn):
    try:
        fn()
    except ValueError as exc:
        return {"check": name, "blocked": True, "error": str(exc)}
    raise AssertionError(f"fail-closed guard did NOT block: {name}")


def run_negative_guards(series, asof):
    code = "000001"
    rows = series[code]
    close = rows[-1][2]
    dates = [r[0] for r in rows]
    start_idx = bisect.bisect_left(dates, strategy.START[code])

    checks = []
    checks.append(_expect_fail("missing_series", lambda: strategy.assess(te, code, [], asof, close)))
    checks.append(_expect_fail("stale_date", lambda: strategy.assess(te, code, rows[:-1], asof, close)))
    checks.append(
        _expect_fail(
            "insufficient_warmup",
            lambda: strategy.assess(te, code, rows[max(0, start_idx - 79) :], asof, close),
        )
    )
    checks.append(
        _expect_fail(
            "insufficient_eval_window",
            lambda: strategy.assess(te, code, rows[: start_idx + 249], rows[start_idx + 248][0], rows[start_idx + 248][2]),
        )
    )
    checks.append(_expect_fail("close_mismatch", lambda: strategy.assess(te, code, rows, asof, close + 0.05)))

    dup_rows = copy.deepcopy(rows)
    dup_rows.append(copy.deepcopy(rows[-1]))
    checks.append(_expect_fail("duplicate_date", lambda: strategy.assess(te, code, dup_rows, asof, close)))

    bad_ohlcv = copy.deepcopy(rows)
    bad_ohlcv[-1][3] = bad_ohlcv[-1][2] - 1.0  # high < close
    checks.append(_expect_fail("invalid_ohlcv", lambda: strategy.assess(te, code, bad_ohlcv, asof, close)))

    # Frozen per-day cache verification & tamper rejection (no network, no overwrite)
    snap = {"idx": {c: {"q": {"last": series[c][-1][2]}} for c in strategy.CORE}}
    hashes = {c: strategy.series_hash(series[c]) for c in strategy.CORE}
    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        cache = tmp_dir / f"strategy-history-{asof}.json"
        good_obj = {"version": strategy.VERSION, "asof": asof, "sha256": hashes, "series": series}
        cache.write_text(json.dumps(good_obj, separators=(",", ":")), encoding="utf-8")
        loaded = strategy.prepare(asof, snap, cache_dir=tmp_dir)
        assert loaded["000001"][-1][0] == asof and loaded["000688"][-1][0] == asof

        bad_ver = dict(good_obj, version="short-window-legacy")
        cache.write_text(json.dumps(bad_ver, separators=(",", ":")), encoding="utf-8")
        checks.append(_expect_fail("cache_version_mismatch", lambda: strategy.prepare(asof, snap, cache_dir=tmp_dir)))

        bad_date = dict(good_obj, asof="2020-01-01")
        cache.write_text(json.dumps(bad_date, separators=(",", ":")), encoding="utf-8")
        checks.append(_expect_fail("cache_date_mismatch", lambda: strategy.prepare(asof, snap, cache_dir=tmp_dir)))

        no_hash = {k: v for k, v in good_obj.items() if k != "sha256"}
        raw_no_hash = json.dumps(no_hash, separators=(",", ":"))
        cache.write_text(raw_no_hash, encoding="utf-8")
        checks.append(_expect_fail("cache_missing_hash", lambda: strategy.prepare(asof, snap, cache_dir=tmp_dir)))
        assert cache.read_text(encoding="utf-8") == raw_no_hash

        partial_hash = dict(good_obj, sha256={"000001": hashes["000001"]})
        raw_partial_hash = json.dumps(partial_hash, separators=(",", ":"))
        cache.write_text(raw_partial_hash, encoding="utf-8")
        checks.append(_expect_fail("cache_partial_hash", lambda: strategy.prepare(asof, snap, cache_dir=tmp_dir)))
        assert cache.read_text(encoding="utf-8") == raw_partial_hash

        bad_hash = dict(good_obj, sha256=dict(hashes, **{"000001": "0" * 64}))
        raw_bad_hash = json.dumps(bad_hash, separators=(",", ":"))
        cache.write_text(raw_bad_hash, encoding="utf-8")
        checks.append(_expect_fail("cache_hash_mismatch", lambda: strategy.prepare(asof, snap, cache_dir=tmp_dir)))
        # Ensure prepare never silently overwrote the frozen cache file
        assert cache.read_text(encoding="utf-8") == raw_bad_hash

    return checks


def main():
    parser = argparse.ArgumentParser(description="Verify long-window technical strategy & fail-closed guards from public JSON files.")
    parser.add_argument("data_dir_pos", nargs="?", help="Directory containing public index K-line JSON files (e.g. .local-test)")
    parser.add_argument("--data-dir", dest="data_dir_opt", help="Directory containing public index K-line JSON files")
    parser.add_argument("--asof", default=None, help="Target trading date YYYY-MM-DD (default: latest common date)")
    parser.add_argument("--expect-mode", default=None, help="Optional mode assertion, e.g. 000001=hold,000688=timing")
    parser.add_argument("--json", action="store_true", dest="as_json", help="Print machine-readable JSON summary")
    args = parser.parse_args()

    data_dir_str = args.data_dir_opt or args.data_dir_pos
    if not data_dir_str:
        parser.error("data directory is required (pass positional path or --data-dir)")
    data_dir = Path(data_dir_str)

    series, sources = load_public_series(data_dir, args.asof)
    asof = args.asof
    if asof is None:
        common = sorted(set(r[0] for r in series["000001"]) & set(r[0] for r in series["000688"]))
        if not common:
            raise ValueError("no overlapping trading dates between 000001 and 000688")
        asof = common[-1]
        series = {c: [r for r in rows if r[0] <= asof] for c, rows in series.items()}

    cut = f"{int(asof[:4]) - 1}{asof[4:]}"
    results = {}
    modes = {}
    facts = {}
    days_in_stage = {}

    for code in strategy.CORE:
        rows = series[code]
        if not rows or rows[-1][0] != asof:
            raise ValueError(f"{code}: public series does not end at asof={asof}")
        close = rows[-1][2]

        # 1) Long-window strategy assessment + determinism check
        rule, long_dates, long_rs = strategy.assess(te, code, rows, asof, close)
        rule2, _, long_rs2 = strategy.assess(te, code, rows, asof, close)
        assert rule["strategy_version"] == strategy.VERSION
        assert rule["long_sample"]["last"] == asof
        assert rule["long_sample"]["sha256"] == strategy.series_hash(rows)
        assert rule["mode"] == ("hold" if rule["sharpe_diff"] <= te.HOLD_SHARPE_GAP else "timing")
        assert rule["mode"] == rule2["mode"] and rule["sharpe_diff"] == rule2["sharpe_diff"]
        assert float(long_rs["pos"][-1]) == float(long_rs2["pos"][-1])

        # 2) Rolling 1-year technical layer + alignment check (mirrors technical.py)
        rolling = [r for r in rows if r[0] > cut]
        if len(rolling) < 120:
            raise ValueError(f"{code}: insufficient rolling-year bars ({len(rolling)})")
        d, o, h, l, c, v = te.load_rows(rolling)
        I = te.indicators(o, h, l, c, v)
        E = te.events_series(I)
        st, kk, lowref = te.stage_series(I, E)
        ix = {dt_str: i for i, dt_str in enumerate(long_dates)}
        missing = [dt_str for dt_str in d if dt_str not in ix]
        if missing:
            raise ValueError(f"{code}: long history missing rolling dates {missing[:3]}")
        aligned = np.array([ix[dt_str] for dt_str in d])
        rs_aligned = {k: val[aligned] for k, val in long_rs.items()}

        t = len(c) - 1
        a_ok, b_ok, c_ok, _ = te.confirm_at(I, t)
        need = te.nextday_need(I)
        rside = te.rside_now(I, rs_aligned, t, need, d)
        s_idx = int(st[t])
        sn = t
        while sn > 0 and st[sn - 1] == s_idx:
            sn -= 1
        days_in_stage[code] = int(t - sn + 1)
        modes[code] = rule["mode"]
        facts[code] = SG.facts_at(I, st, kk, lowref, t, None, None, rs_aligned)

        results[code] = {
            "source_file": sources[code],
            "close": round(float(close), 2),
            "mode": rule["mode"],
            "sharpe_diff": round(float(rule["sharpe_diff"]), 5),
            "ci": [round(float(x), 5) for x in rule["ci"]],
            "verdict": rule["verdict"],
            "stage": te.STAGES[s_idx],
            "nconf": int(a_ok + b_ok + c_ok),
            "rside_pos": rside["pos"],
            "rside_label": rside["label"],
            "rside_q": rside["q"],
            "long_sample": rule["long_sample"],
        }

    stance = SG.build(facts, days_in_stage, modes)

    if args.expect_mode:
        for pair in args.expect_mode.split(","):
            k, expected = [x.strip() for x in pair.split("=", 1)]
            if results[k]["mode"] != expected:
                raise AssertionError(f"{k}: expected mode={expected}, got {results[k]['mode']}")

    guards = run_negative_guards(series, asof)
    summary = {
        "asof": asof,
        "strategy_version": strategy.VERSION,
        "stance_title": stance["today"]["title"] if "today" in stance else stance["title"],
        "indices": results,
        "fail_closed_guards": guards,
    }

    if args.as_json:
        print(json.dumps(summary, ensure_ascii=False, indent=2))
    else:
        print(f"OK long-window check asof={asof} strategy={strategy.VERSION} stance={summary['stance_title']}")
        for code in strategy.CORE:
            r = results[code]
            ls = r["long_sample"]
            print(
                f"  {code}: mode={r['mode']} sharpe_diff={r['sharpe_diff']:+.5f} "
                f"stage={r['stage']} nconf={r['nconf']} rside={r['rside_label']}({r['rside_pos']}) "
                f"bars={ls['bars']} ({ls['first']}..{ls['last']}, eval>={ls['evaluation_start']}) "
                f"sha256={ls['sha256'][:12]}..."
            )
        print(f"  fail-closed guards passed: {len(guards)}/{len(guards)} ({', '.join(g['check'] for g in guards)})")


if __name__ == "__main__":
    main()
