"""主线 v4（2026-12-09a）：排序改为动量强度 = 0.2×5 日 + 0.4×20 日 + 0.4×60 日对数涨幅，得分 = 截面排名百分位（0–100）。
原因：同一套滚动外样本里，上一版「历史上涨概率 + 平均涨幅」1 周超额 −0.03%（t −0.23）、1 月 +0.42%（t 0.63），
动量强度 1 周 +0.22%（t 1.28）、1 月 +0.91%（t 1.35），两个周期都更好（均未达显著）。
历史 P(上涨)、平均涨幅仍照算，作为每个题材的历史画像展示，不再参与排序。"""
import numpy as np, json, warnings
warnings.filterwarnings('ignore')
from decode import load
from model_theme2 import build2, fwd
from model_theme import logit_fit, logit_pred
import model_theme as M

SHR = 20  # 收缩强度：独立样本数 20 时，自身与全池各占一半

def stats_upto(FW, lim, H, k0=130, BW=None):
    """用 [k0, lim) 区间内已到期的样本估计每个题材的 P(上涨)、平均涨幅、上涨时均值，并向全池收缩。
    BW：样本权重（发布日之前的回溯样本记 0.5），只用于收缩权重里的独立样本数 n_ind"""
    X = FW[k0:lim]; ok = ~np.isnan(X)
    pool_p = np.nanmean(X > 0, where=ok) if ok.any() else np.nan
    pool_p = (X[ok] > 0).mean(); pool_m = X[ok].mean()
    n = ok.sum(0); nind = (n if BW is None else (ok * BW[k0:lim]).sum(0)) / H
    p = np.array([(X[ok[:, k], k] > 0).mean() if n[k] else np.nan for k in range(X.shape[1])])
    m = np.array([X[ok[:, k], k].mean() if n[k] else np.nan for k in range(X.shape[1])])
    sd = np.array([X[ok[:, k], k].std() if n[k] > 1 else np.nan for k in range(X.shape[1])])
    upm = np.array([X[ok[:, k] & (X[:, k] > 0), k].mean() if n[k] else np.nan for k in range(X.shape[1])])
    w = nind / (nind + SHR)
    ps = w * p + (1 - w) * pool_p; ms = w * m + (1 - w) * pool_m
    return dict(p=ps, m=ms, p_raw=p, m_raw=m, sd=sd, upm=upm, nind=nind, w=w, pool_p=pool_p, pool_m=pool_m)

def rankavg(a, b):
    m = ~np.isnan(a) & ~np.isnan(b); s = np.full(len(a), np.nan)
    s[m] = (a[m].argsort().argsort() + b[m].argsort().argsort()) / (2 * (m.sum() - 1)) * 100
    return s

def backtest(B, H, scorer, first=300, step=1):
    FW = fwd(B, H); T = B['T']; r = []
    for t in range(first, T - H, step):
        sc = scorer(t); y = FW[t]; m = ~np.isnan(sc) & ~np.isnan(y)
        if m.sum() < 15: continue
        top = np.argsort(-sc[m])[:5]; yy = y[m]
        r.append([yy[top].mean() - yy.mean(), (yy[top] > 0).mean(), (yy > 0).mean(), yy[top].mean(), yy.mean()])
    r = np.array(r); n = len(r) * step / H; d = r[:, 0]
    return dict(ex=float(d.mean()), t=float(d.mean() / d.std() * np.sqrt(n)), win=float(r[:, 1].mean()), win_all=float(r[:, 2].mean()),
                ret=float(r[:, 3].mean()), ret_all=float(r[:, 4].mean()), days=len(r), indep=int(n))

def rmean(X, n):
    O = np.full(X.shape, np.nan)
    for t in range(n - 1, len(X)): O[t] = np.nanmean(X[t - n + 1:t + 1], 0)
    return O

def amount_matrix(B, S, cal):
    """题材 ETF 成交额（元），与 build2 的日期对齐；没有成交额数据时返回 None"""
    cols = [S[k].get('a') for k in B['codes']]
    if sum(x is not None for x in cols) < 20: return None
    t0 = len(cal) - B['T']
    A = np.array([(x[t0:] if x is not None else np.full(B['T'], np.nan)) for x in cols]).T
    A[~(A > 0)] = np.nan
    return A

def spearman(a, b):
    m = ~np.isnan(a) & ~np.isnan(b); a, b = a[m], b[m]
    return float(np.corrcoef(a.argsort().argsort(), b.argsort().argsort())[0, 1])

def market_tests(B, S, A):
    """题材宽度 / 分化度 / 成交热度 与上证、科创50 未来 5 / 20 日涨跌和最大回撤的关系（非重叠样本 Spearman，各起点取平均）"""
    T = B['T']; C = B['C']; M20 = rmean(C, 20)
    above = np.nanmean(np.where(np.isnan(M20) | np.isnan(C), np.nan, (C > M20).astype(float)), 1)
    disp = np.nanstd(B['R20'], 1)
    tot = np.nansum(A, 1) if A is not None else None
    heat = None
    if tot is not None:
        t5 = np.array([tot[max(0, t - 4):t + 1].mean() for t in range(T)]); t60 = np.array([tot[max(0, t - 59):t + 1].mean() for t in range(T)])
        heat = np.log(t5 / t60); heat[:60] = np.nan
    ind = [('宽度', above), ('分化度', disp)] + ([('成交热度', heat)] if heat is not None else [])
    tests = []
    for code in ('000001', '000688'):
        lc = np.log(np.asarray(S[code]['c'], float)[-T:])
        for H in (5, 20):
            fr = np.full(T, np.nan); fr[:-H] = lc[H:] - lc[:-H]; fdd = np.full(T, np.nan)
            for t in range(T - H): fdd[t] = min(0.0, float((lc[t + 1:t + H + 1] - lc[t]).min()))
            n = len(np.arange(80, T - H, H)); thr = 1.96 / np.sqrt(n - 3)
            for nm, x in ind:
                rr = np.array([[spearman(x[ix], fr[ix]), spearman(x[ix], fdd[ix])] for ix in (np.arange(80 + o, T - H, H) for o in range(H))])
                tests.append(dict(code=code, H=H, k=nm, rho_ret=float(rr[:, 0].mean()), rho_dd=float(rr[:, 1].mean()), n=int(n), thr=float(thr),
                                  sig=bool(abs(rr[:, 0].mean()) > thr or abs(rr[:, 1].mean()) > thr)))
    pct = lambda x: float((x[~np.isnan(x)] <= x[-1]).mean()) if x is not None and x[-1] == x[-1] else None
    now = dict(above=float(above[-1]), n_above=int(np.nansum(C[-1] > M20[-1])), n_valid=int((~np.isnan(M20[-1])).sum()), above_pct=pct(above),
               disp=float(disp[-1]), disp_pct=pct(disp), heat=None if heat is None else float(np.exp(heat[-1])), heat_pct=pct(heat))
    return dict(now=now, tests=tests, start=B['dates'][80])

if __name__ == '__main__':
    cal, S = load(); B = build2(cal, S); T = B['T']
    MB = M.build(cal, S)
    A = amount_matrix(B, S, cal)
    SURGE = None if A is None else np.log(rmean(A, 5) / rmean(A, 60))       # 近 5 日成交额 ÷ 近 60 日
    out = dict(date=B['dates'][-1], names=B['names'], grps=B['grps'], h={})
    for H in (5, 20):
        FW = fwd(B, H)
        # 1) 当前估计：用全部已到期样本
        st = stats_upto(FW, T - H, H, BW=B.get('BW'))
        MOM = 0.2 * B['R5'] + 0.4 * B['R20'] + 0.4 * B['R60']
        mnow = MOM[T - 1]; ok = ~np.isnan(mnow); score = np.full(len(mnow), np.nan)
        score[ok] = mnow[ok].argsort().argsort() / max(1, ok.sum() - 1) * 100     # 动量排名百分位（0–100）
        # 2) 外样本：同一方法，每个锚点只用锚点前已到期样本
        cache = {}
        def sc_main(t):
            lim = t - H
            if lim not in cache: s = stats_upto(FW, lim, H, BW=B.get('BW')); cache[lim] = rankavg(s['p'], s['m'])
            return cache[lim]
        bt_hist = backtest(B, H, sc_main, step=2)                 # 上一版：历史上涨概率 + 平均涨幅
        bt_main = backtest(B, H, lambda t: MOM[t], step=2)         # 当前采用：动量强度
        # 原「净倾向」模型（进前十 − 进后十）
        FWm, TOP, BEAT, FSH, BOT = M.labels(MB, H); nets = {}
        for s in range(300, T - H, 40):
            Xa, ya, _ = M.stack(MB, TOP, range(60, s - H)); wa = M.logit_fit(Xa, ya)
            Xb, yb, _ = M.stack(MB, BOT, range(60, s - H)); wb = M.logit_fit(Xb, yb)
            for t in range(s, min(s + 40, T - H)):
                mm = ~np.isnan(MB['F'][t]).any(1); v = np.full(MB['K'], np.nan)
                v[mm] = M.logit_pred(wa, M.fx(MB['F'][t][mm])) - M.logit_pred(wb, M.fx(MB['F'][t][mm])); nets[t] = v
        bt_net = backtest(B, H, lambda t: nets.get(t, np.full(B['K'], np.nan)), step=2)
        bts = dict(main=bt_main, hist=bt_hist, net=bt_net)
        if SURGE is not None:
            bts['vol'] = backtest(B, H, lambda t: SURGE[t], step=2)                          # 成交额放大最多的 5 个
            bts['momvol'] = backtest(B, H, lambda t: rankavg(B['R20'][t], SURGE[t]), step=2)  # 20 日动量与放量的排名平均
            print(H, 'vol ', {k: round(v, 4) for k, v in bts['vol'].items()}); print(H, 'mvol', {k: round(v, 4) for k, v in bts['momvol'].items()})
        print(H, 'main', {k: round(v, 4) for k, v in bt_main.items()})
        print(H, 'hist', {k: round(v, 4) for k, v in bt_hist.items()})
        print(H, 'net ', {k: round(v, 4) for k, v in bt_net.items()})
        se_p = np.sqrt(st['p_raw'] * (1 - st['p_raw']) / st['nind']); se_m = st['sd'] / np.sqrt(st['nind'])
        out['h'][H] = dict(p=st['p'].tolist(), m=st['m'].tolist(), p_raw=st['p_raw'].tolist(), m_raw=st['m_raw'].tolist(), upm=st['upm'].tolist(),
                           se_p=se_p.tolist(), se_m=se_m.tolist(), nind=st['nind'].tolist(), w=st['w'].tolist(), pool_p=float(st['pool_p']), pool_m=float(st['pool_m']),
                           score=score.tolist(), mom=[None if x != x else float(x) for x in mnow], bt=bts)
        o = np.argsort(-np.nan_to_num(score, nan=-1))
        print(f'--- H={H} 主线得分（动量）前 12（全池 P {st["pool_p"]:.3f} 均 {st["pool_m"]*100:+.2f}%）')
        for k in o[:12]:
            print(f"  {B['names'][k]:6s} {score[k]:5.1f}  P {st['p'][k]:.3f}(原 {st['p_raw'][k]:.3f}±{se_p[k]:.3f})  均 {st['m'][k]*100:+.2f}%(原 {st['m_raw'][k]*100:+.2f}±{se_m[k]*100:.2f})  上涨时 {st['upm'][k]*100:+.2f}%  独立 {st['nind'][k]:.0f}")
    out['vol'] = None if SURGE is None else dict(surge=[None if x != x else float(np.exp(x)) for x in SURGE[-1]])
    out['mkt'] = market_tests(B, S, A)
    print('题材宽度', out['mkt']['now'], '显著', [(x['code'], x['H'], x['k']) for x in out['mkt']['tests'] if x['sig']])
    json.dump(out, open('theme3_out.json', 'w'), ensure_ascii=False, default=float)
