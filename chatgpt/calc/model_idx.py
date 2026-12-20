"""指数点位路径模型：过滤历史模拟（FHS）+ 历史同态样本，含滚动外样本校验
v2（2026-10-23 晚）：
  · 历史同态是「超跌」条件样本，只在当天满足同态条件时才混入（以前不分状态固定混入，导致方向长期偏「单边上涨」）
  · 同态事件两个指数合并后按日期去重，再计独立事件数
  · 区间按回测得到的缩放系数校准；触及概率改用同一套校准后的路径
  · 「明日 MA / MACD 确认价」的触及概率改为在每条路径上逐日重算均线和 MACD（以前按固定价位，低估 11–20 个百分点）
  · 回测新增：最可能形态的命中率 vs 基准、固定价位触及概率的可靠性（Brier）
"""
import numpy as np, json, os, math
from decode import load

LAM = 0.94
RNG = np.random.default_rng(20261022)
ZTHR = -1.5
A12, A26, A9 = 2 / 13, 2 / 27, 2 / 10

def ewma_sigma(r):
    """sig[t] = 用 r[:t] 估计的第 t 天波动（不含当天）"""
    s2 = np.empty(len(r) + 1); s2[0] = np.var(r[:20])
    for t in range(len(r)):
        s2[t + 1] = LAM * s2[t] + (1 - LAM) * r[t] ** 2
    return np.sqrt(s2)  # 长度 len(r)+1，最后一个是对下一天的预测

def simulate(r, H, n=20000, block=5, rng=RNG):
    sig = ewma_sigma(r)
    z = r / sig[:-1]; z = z - z.mean()
    N = len(z); nb = int(np.ceil(H / block))
    starts = rng.integers(0, N - block, size=(n, nb))
    Z = np.concatenate([z[starts + k][:, :, None] for k in range(block)], axis=2).reshape(n, nb * block)[:, :H]
    s2 = np.full(n, sig[-1] ** 2); paths = np.empty((n, H))
    cum = np.zeros(n)
    for h in range(H):
        rr = Z[:, h] * np.sqrt(s2); cum += rr; paths[:, h] = cum
        s2 = LAM * s2 + (1 - LAM) * rr ** 2
    return paths, sig[-1]  # 累计对数收益

SHAPES = ['单边上涨', '先跌后涨', '区间震荡', '先涨后跌', '单边下跌']

def classify(paths, theta):
    """paths: (n,H) 累计对数收益；theta: 阈值（对数）"""
    e = paths[:, -1]; U = np.maximum(paths.max(1), 0); D = np.minimum(paths.min(1), 0)
    imax = paths.argmax(1); imin = paths.argmin(1)
    lab = np.full(len(e), 2)
    up1 = (e >= theta) & (D > -theta)
    dn1 = (e <= -theta) & (U < theta)
    vdn = (D <= -theta) & (e > D + theta) & (imin < imax) & ~up1          # 先跌后涨：跌够 θ 后至少反弹 θ
    vup = (U >= theta) & (e < U - theta) & (imax < imin) & ~dn1           # 先涨后跌
    lab[vup] = 3; lab[vdn] = 1; lab[up1] = 0; lab[dn1] = 4
    return lab

def three(paths, theta):
    e = paths[:, -1]
    return np.array([(e > theta).mean(), ((e >= -theta) & (e <= theta)).mean(), (e < -theta).mean()])

def in_state(c, t):
    """第 t 天是否处于同态：收盘 < MA20 < MA60，且 20 日涨幅 < −1.5 个标准差。c 为不含缺失的收盘序列"""
    if t < 60: return False, None
    r = np.diff(np.log(c[:t + 1]))
    ma20 = c[t - 19:t + 1].mean(); ma60 = c[t - 59:t + 1].mean(); sd = r[-20:].std()
    z20 = math.log(c[t] / c[t - 20]) / (sd * math.sqrt(20))
    return bool(c[t] < ma20 < ma60 and z20 < ZTHR), float(z20)

def analogs(series_list, H, zthr=ZTHR):
    """历史同态：收盘 < MA20 < MA60 且 20 日涨幅 < zthr σ。两个指数合并后按日期去重计独立事件"""
    out = []
    for c in series_list:
        off = int(np.argmax(~np.isnan(c)))
        c = c[~np.isnan(c)]; r = np.diff(np.log(c))
        for t in range(60, len(c) - H):
            ma20 = c[t - 19:t + 1].mean(); ma60 = c[t - 59:t + 1].mean()
            sd = r[t - 20:t].std()
            z20 = np.log(c[t] / c[t - 20]) / (sd * np.sqrt(20))
            if c[t] < ma20 < ma60 and z20 < zthr:
                out.append(dict(t=t, g=t + off, path=np.log(c[t + 1:t + H + 1] / c[t]), sd=sd))
    out.sort(key=lambda e: e['g']); last = -999
    for e in out:                     # 跨指数：与上一个事件（不论哪个指数）相隔超过 H 日才算新的独立事件
        e['new'] = (e['g'] - last) > H; last = e['g']
    return out

def run(code, c, cal, H, extra_series):
    cc = c[~np.isnan(c)]; r = np.diff(np.log(cc)); now = cc[-1]
    paths, s1 = simulate(r, H)
    sd20 = r[-20:].std()
    theta = 0.5 * sd20 * np.sqrt(H)
    lab = classify(paths, theta)
    p_shape_fhs = np.bincount(lab, minlength=5) / len(lab)
    p3_fhs = three(paths, theta)
    match, z20 = in_state(cc, len(cc) - 1)
    ev = analogs(extra_series, H)
    P = np.array([e['path'] / (e['sd'] * np.sqrt(H)) * (sd20 * np.sqrt(H)) for e in ev])
    if len(P):
        p_shape_an = np.bincount(classify(P, theta), minlength=5) / len(P); p3_an = three(P, theta)
    else:
        p_shape_an,p3_an=p_shape_fhs,p3_fhs
    n_ev = len(ev); n_ind = sum(e['new'] for e in ev)
    w = n_ind / (n_ind + 20) if match else 0.0          # 只有今天处于同态才混入
    p_shape = (1 - w) * p_shape_fhs + w * p_shape_an
    p3 = (1 - w) * p3_fhs + w * p3_an
    drift = w * np.median(P[:, -1]) if w else 0.0
    adj = paths + drift * (np.arange(1, H + 1) / H)
    q = np.percentile(adj, [10, 25, 50, 75, 90], axis=0)
    best = int(np.argmax(p_shape))
    lab_adj = classify(adj, theta)
    rep = np.median(adj[lab_adj == best], axis=0) if (lab_adj == best).sum() > 50 else q[2]
    return dict(H=H, now=now, theta=theta, sd20=sd20, sig_ewma=s1, match=match, z20=z20,
                p_shape_fhs=p_shape_fhs.tolist(), p_shape_an=p_shape_an.tolist(), p_shape=p_shape.tolist(),
                p3_fhs=p3_fhs.tolist(), p3_an=p3_an.tolist(), p3=p3.tolist(), w=w, n_ev=n_ev, n_ind=n_ind,
                drift=drift, q=(now * np.exp(q)).tolist(), best=best, rep=(now * np.exp(rep)).tolist(), paths=adj)

def touch(adj, now, levels):
    out = []
    for name, L in levels:
        x = np.log(L / now)
        p = (adj.max(1) >= x).mean() if x > 0 else (adj.min(1) <= x).mean()
        out.append(dict(name=name, level=L, dist=L / now - 1, p=float(p), dyn=False))
    return out

def touch_ma(adj, hist, n):
    """任一天收盘高于当天的 n 日均线（均线含路径上的收盘，逐日重算）"""
    now = hist[-1]; Pp = now * np.exp(adj); m, H = Pp.shape
    F = np.concatenate([np.tile(hist[-(n - 1):], (m, 1)), Pp], axis=1)
    cs = np.concatenate([np.zeros((m, 1)), np.cumsum(F, axis=1)], axis=1)
    hit = np.zeros(m, bool)
    for k in range(H):
        ma = (cs[:, n + k] - cs[:, k]) / n; hit |= Pp[:, k] > ma
    return float(hit.mean())

def ema_last(x, n):
    k = 2 / (n + 1); y = x[0]
    for v in x[1:]: y = v * k + y * (1 - k)
    return y

def touch_macd(adj, cc):
    """任一天日线 DIF > DEA（EMA 从首根 K 线起算，与东财一致）"""
    k12, k26 = A12, A26; e12 = e26 = cc[0]; dea = 0.0
    for v in cc[1:]:
        e12 = v * k12 + e12 * (1 - k12); e26 = v * k26 + e26 * (1 - k26); dea = (e12 - e26) * A9 + dea * (1 - A9)
    Pp = cc[-1] * np.exp(adj); m, H = Pp.shape
    E12 = np.full(m, e12); E26 = np.full(m, e26); D = np.full(m, dea); hit = np.zeros(m, bool)
    for k in range(H):
        E12 = Pp[:, k] * k12 + E12 * (1 - k12); E26 = Pp[:, k] * k26 + E26 * (1 - k26); dif = E12 - E26
        D = dif * A9 + D * (1 - A9); hit |= dif > D
    return float(hit.mean())

def backtest(c, H, ev_all, offset, step=5, start=300, n=3000):
    """滚动外样本：每个锚点只用锚点及之前的数据；同态样本只取锚点前已到期的事件，且只在锚点处于同态时混入。
    检查 80% 区间、三情景、最可能形态的命中率，以及固定价位触及概率的可靠性"""
    cc = c[~np.isnan(c)]; lr = np.log(cc)
    res = []; tp, to = [], []
    rng = np.random.default_rng(7)
    for T in range(start, len(cc) - H, step):
        r = np.diff(lr[:T + 1]); paths, _ = simulate(r, H, n=n, rng=rng)
        sd20 = r[-20:].std(); theta = 0.5 * sd20 * np.sqrt(H)
        e = lr[T + H] - lr[T]
        gT = T + offset  # 全日历下标
        match, _ = in_state(cc, T)
        past = [x for x in ev_all if x['g'] + H <= gT] if match else []
        nind = sum(x['new'] for x in past)
        w = nind / (nind + 20) if past else 0.0
        p3 = three(paths, theta); ps = np.bincount(classify(paths, theta), minlength=5) / n
        if past:
            P = np.array([x['path'] / (x['sd'] * np.sqrt(H)) * (sd20 * np.sqrt(H)) for x in past])
            p3 = (1 - w) * p3 + w * three(P, theta)
            ps = (1 - w) * ps + w * np.bincount(classify(P, theta), minlength=5) / len(P)
            paths = paths + w * np.median(P[:, -1]) * (np.arange(1, H + 1) / H)
        q10, q90 = np.percentile(paths[:, -1], [10, 90])
        y = 0 if e > theta else (2 if e < -theta else 1)
        realized = (lr[T + 1:T + H + 1] - lr[T])[None, :]
        q50 = np.percentile(paths[:, -1], 50)
        res.append(dict(T=T, hit=bool(q10 <= e <= q90), p3=p3, y=y, shape=int(classify(realized, theta)[0]), best=int(np.argmax(ps)), pbest=float(ps.max()),
                        zr=float((e - q50) / ((q90 - q10) / 2)), match=match,
                        zlo=float((q50 - e) / max(1e-9, q50 - q10)), zhi=float((e - q50) / max(1e-9, q90 - q50))))
        if H == 5:
            for d in (0.01, 0.02, 0.03, 0.045, 0.06):
                for sg in (1, -1):
                    x = math.log(1 + sg * d)
                    tp.append((paths.max(1) >= x).mean() if sg > 0 else (paths.min(1) <= x).mean())
                    to.append(float(realized.max() >= x) if sg > 0 else float(realized.min() <= x))
    hit = np.mean([x['hit'] for x in res])
    P = np.array([x['p3'] for x in res]); Y = np.eye(3)[[x['y'] for x in res]]
    brier = np.mean(((P - Y) ** 2).sum(1))
    clim = Y.mean(0); brier_c = np.mean(((clim - Y) ** 2).sum(1))
    zr = np.abs([x['zr'] for x in res]); kfac = float(np.clip(np.quantile(zr, 0.8), 0.85, 1.35))
    # 两侧漏出率（全样本）与走步检验（每个锚点只用此前已到期锚点估计系数）的两侧漏出率。
    # 2026-12-09 试过分侧校准：走步检验里不比对称校准好（上证 1 周下沿漏出 13.4% vs 12.7%），未采用
    zlo = np.array([x['zlo'] for x in res]); zhi = np.array([x['zhi'] for x in res])
    miss_lo = float(np.mean(zlo > 1)); miss_hi = float(np.mean(zhi > 1))
    Ts_ = np.array([x['T'] for x in res]); zabs = np.abs([x['zr'] for x in res]); wl, wh = [], []
    for i, T in enumerate(Ts_):
        m = Ts_ + H <= T
        if m.sum() < 40: continue
        ks = float(np.clip(np.quantile(zabs[m], 0.8), 0.85, 1.35)); wl.append(zlo[i] > ks); wh.append(zhi[i] > ks)
    wf_n, wf_lo, wf_hi = len(wl), (float(np.mean(wl)) if wl else None), (float(np.mean(wh)) if wh else None)
    # 最可能形态命中率；基准 = 猜「锚点前已到期结果里最常见的形态」
    shp = np.array([x['shape'] for x in res]); best = np.array([x['best'] for x in res]); Ts = np.array([x['T'] for x in res])
    base = [np.bincount(shp[Ts + H <= T], minlength=5).argmax() if (Ts + H <= T).any() else 2 for T in Ts]
    out = dict(n=len(res), indep=round(len(res) * step / H), hit80=hit, kfac=kfac, miss_lo=miss_lo, miss_hi=miss_hi, wf_n=wf_n, wf_lo=wf_lo, wf_hi=wf_hi,
               brier=brier, brier_clim=brier_c,
               bss=1 - brier / brier_c if brier_c else None, freq3=clim.tolist(),
               shape_freq=(np.bincount(shp, minlength=5) / len(res)).tolist(),
               shape_hit=float((best == shp).mean()), shape_base=float((np.array(base) == shp).mean()), shape_claim=float(np.mean([x['pbest'] for x in res])),
               best_share=(np.bincount(best, minlength=5) / len(res)).tolist(), match_share=float(np.mean([x['match'] for x in res])))
    if tp:
        tp, to = np.array(tp), np.array(to)
        bins = [0, .05, .15, .3, .5, .7, 1.01]
        out.update(touch_n=len(tp), touch_brier=float(np.mean((tp - to) ** 2)), touch_brier0=float(np.mean((to.mean() - to) ** 2)),
                   touch_rel=[[float(tp[(tp >= a) & (tp < b)].mean()), float(to[(tp >= a) & (tp < b)].mean()), int(((tp >= a) & (tp < b)).sum())]
                              for a, b in zip(bins[:-1], bins[1:]) if ((tp >= a) & (tp < b)).sum() >= 20])
    return out

if __name__ == '__main__':
    cal, S = load()
    sh, kc = S['000001']['c'], S['000688']['c']
    out = {}
    tp = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'tech_out.json')
    TALL = json.load(open(tp)) if os.path.exists(tp) else {}; TX = TALL.get('idx', {}); VF = (TALL.get('vol_factor') or {}).get('f')
    snap = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'work', 'snap.json')))
    for code, c in [('000001', sh), ('000688', kc)]:
        out[code] = {}
        cc = c[~np.isnan(c)]
        for H in (5, 20):
            R = run(code, c, cal, H, [sh, kc])
            now = R['now']
            R['bt'] = backtest(c, H, analogs([sh, kc], H), int(np.argmax(~np.isnan(c))))
            k = R['bt']['kfac']; qa = np.array(R['q']); med = qa[2]
            R['q_cal'] = (med + (qa - med) * k).tolist()
            # 触及概率用校准后的路径：围绕每天的中位数按同一系数缩放
            adj = R['paths']; m = np.median(adj, axis=0); adj = m + (adj - m) * k
            # 固定价位：MA60 与布林下轨按今日值（变化慢），其余为结构层的汇聚价位、失效位与整数关口
            lv = [('MA60（今日值）', cc[-60:].mean()), ('−5%', now * 0.95), ('+5%', now * 1.05)]
            boll = snap['idx'][code]['t']['boll']['lower']; lo250 = min(b[3] for b in snap['k'][code])
            b1 = math.floor(now / 100) * 100; rl = [b1, b1 - 100, math.ceil(now / 100) * 100 + 100]
            lv += [('布林下轨（今日值）', boll)] + ([('一年低点', lo250)] if abs(lo250 / boll - 1) > 0.004 else []) + [(f'{x:,.0f}', x) for x in rl]
            tx = TX.get(code)
            if tx:
                lv += [(f'Z{z["mid"]:.2f}', z['mid']) for z in tx['levels']['up'] + tx['levels']['dn']]
                if tx.get('invalid'): lv.append(('失效位', tx['invalid']['v']))
            R['touch'] = touch(adj, now, lv)
            # 移动价位：逐日重算均线和 MACD；价位列给出「明日需要的收盘价」
            if tx:
                for nm, n_ in (('需MA5', 5), ('需MA10', 10), ('需MA20', 20)):
                    L = tx['need'][f'ma{n_}']; p_ = touch_ma(adj, cc, n_)
                    R['touch'].append(dict(name=nm, level=L, dist=L / now - 1, p=p_, dyn=True, pv=(p_ * VF if (VF and n_ == 10 and H == 5 and not tx['confirm'][0]['ok'] and now < tx['d']['ma10']) else None)))
                L = tx['need']['macd']; R['touch'].append(dict(name='需金叉', level=L, dist=L / now - 1, p=touch_macd(adj, cc), dyn=True))
            del R['paths']
            out[code][H] = R
            b = R['bt']
            print(code, H, '同态', 'on' if R['match'] else 'off', f"z20 {R['z20']:.2f}", 'w', round(R['w'], 2), 'shape', np.round(R['p_shape'], 3), 'best', SHAPES[R['best']])
            print('   bt', {kk: (round(v, 3) if isinstance(v, float) else v) for kk, v in b.items() if not isinstance(v, list)})
            print('   touch', [(t['name'], round(t['level']), round(t['p'], 2)) for t in R['touch'] if t['dyn'] or t['name'] == '失效位'])
    def nxt(d0, H):
        import datetime as dt
        d = dt.date.fromisoformat(d0); out = []
        while len(out) < H:
            d += dt.timedelta(days=1)
            if d.weekday() < 5: out.append(d.isoformat())
        return out
    out['dates20'] = nxt(cal[-1], 20)
    json.dump(out, open('idx_out.json', 'w'), ensure_ascii=False, default=float)
