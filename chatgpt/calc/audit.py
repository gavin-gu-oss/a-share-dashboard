"""Expanding-window diagnostics only. No changes to trades, forecasts or mode."""
import numpy as np


def walk_forward(close, signals, start, cutoff=-0.1, cost=0.001, training=488, step=61):
    # For realized return at day t we may only use the position signalled at t-2.
    c = np.asarray(close, float)
    p = np.asarray(signals, float)
    if len(c) != len(p) or not np.all(np.isfinite(c)) or np.any(c <= 0):
        raise ValueError('价格序列无效')
    origin = max(start, 60)
    if len(c) - origin < training + 3:
        return None
    r = c[origin+2:] / c[origin+1:-1] - 1
    x = p[origin:-2]
    def sharp(a):
        return float(a.mean() / a.std() * np.sqrt(244)) if len(a) and a.std() > 1e-12 else 0.0
    def net(z, fee):
        return z * r - fee * np.abs(np.diff(z, prepend=0.0))
    right = net(x, cost)
    held = np.zeros(len(r))
    ref = np.zeros(len(r))
    folds = 0
    for i in range(training, len(r), step):
        # The first test signal is issued at origin+i; only use realized returns through that close.
        stop = i - 1
        avg = x[:stop].mean()
        gap = sharp(right[:stop]) - sharp(r[:stop] * avg)
        fixed = gap <= cutoff
        held[i:i+step] = 1.0 if fixed else x[i:i+step]
        ref[i:i+step] = 1.0 if fixed else avg
        folds += 1
    def stats(ret):
        a = ret[training:]
        curve = np.r_[1.0, np.cumprod(1 + a)]
        return dict(annual=float(curve[-1] ** (244 / len(a)) - 1),
                    dd=float((curve / np.maximum.accumulate(curve) - 1).min()),
                    sharpe=sharp(a))
    base = net(held, cost)
    comp = net(ref, cost)
    trend = c[origin:-2] / c[origin-60:-62] - 1
    regimes = {}
    for name, mask in [('上涨', trend > .10), ('震荡', abs(trend) <= .10), ('下跌', trend < -.10)]:
        picks = mask & (np.arange(len(r)) >= training)
        regimes[name] = dict(n=int(picks.sum()), excess_bp=float((base[picks] - comp[picks]).mean()*10000)
                             if picks.sum() >= 60 else None)
    return dict(folds=folds, n=len(r)-training, test=stats(base), benchmark=stats(comp),
                stress=stats(net(held, cost*2)), regimes=regimes)
