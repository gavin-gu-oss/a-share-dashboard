"""主线（题材 ETF）预测：截面排名特征 + 逻辑回归，滚动外样本校验"""
import numpy as np, json
from decode import load

def rank_pct(X):
    """按行做截面百分位（0..1），NaN 保留"""
    out = np.full(X.shape, np.nan)
    for i in range(X.shape[0]):
        row = X[i]; m = ~np.isnan(row); k = m.sum()
        if k < 5: continue
        r = row[m].argsort().argsort()
        out[i, m] = r / (k - 1)
    return out

def logit_fit(X, y, l2=5.0, iters=30):
    X1 = np.c_[np.ones(len(X)), X]; w = np.zeros(X1.shape[1])
    R = np.eye(len(w)) * l2; R[0, 0] = 0
    for _ in range(iters):
        p = 1 / (1 + np.exp(-X1 @ w)); W = p * (1 - p)
        H = X1.T @ (X1 * W[:, None]) + R; g = X1.T @ (y - p) - R @ w
        w += np.linalg.solve(H, g)
    return w

def logit_pred(w, X):
    return 1 / (1 + np.exp(-(np.c_[np.ones(len(X)), X] @ w)))

def auc(p, y):
    o = p.argsort(); r = np.empty(len(p)); r[o] = np.arange(1, len(p) + 1)
    n1 = y.sum(); n0 = len(y) - n1
    return (r[y == 1].sum() - n1 * (n1 + 1) / 2) / (n1 * n0)

FEATS = ['5 日涨幅排名', '20 日涨幅排名', '60 日涨幅排名', '偏离 MA20 排名', '20 日波动排名', '5 日相对 20 日加速']

def build(cal, S):
    codes = [k for k, v in S.items() if v['kind'] == 'ETF']
    C = np.array([S[k]['c'] for k in codes]).T            # (T, K)
    sh = S['000001']['c']
    t0 = int(np.argmax(~np.isnan(C).all(1)))
    C = C[t0:]; sh = sh[t0:]; dates = cal[t0:]
    L = np.log(C); Lsh = np.log(sh)
    T, K = C.shape
    def ret(n):
        R = np.full((T, K), np.nan); R[n:] = L[n:] - L[:-n]; return R
    R5, R20, R60 = ret(5), ret(20), ret(60)
    MA20 = np.full((T, K), np.nan)
    for t in range(19, T): MA20[t] = np.nanmean(C[t - 19:t + 1], 0)
    DEV = C / MA20 - 1
    D1 = np.full((T, K), np.nan); D1[1:] = L[1:] - L[:-1]
    VOL = np.full((T, K), np.nan)
    for t in range(20, T): VOL[t] = np.nanstd(D1[t - 19:t + 1], 0)
    ACC = R5 / 5 - R20 / 20
    F = np.stack([rank_pct(R5), rank_pct(R20), rank_pct(R60), rank_pct(DEV), rank_pct(VOL), rank_pct(ACC)], axis=2)
    STR = 0.2 * R5 + 0.4 * R20 + 0.4 * R60
    return dict(codes=codes, names=[S[k]['name'] for k in codes], grps=[S[k]['grp'] for k in codes], C=C, L=L, Lsh=Lsh,
                dates=dates, F=F, R5=R5, R20=R20, R60=R60, STR=STR, T=T, K=K)

def labels(B, H):
    L, Lsh, T, K = B['L'], B['Lsh'], B['T'], B['K']
    FW = np.full((T, K), np.nan); FW[:-H] = L[H:] - L[:-H]
    FSH = np.full(T, np.nan); FSH[:-H] = Lsh[H:] - Lsh[:-H]
    RK = rank_pct(FW)                                       # 1 = 最好
    ntop = 10
    TOP = np.full((T, K), np.nan)
    for t in range(T):
        m = ~np.isnan(FW[t])
        if m.sum() < 15: continue
        thr = np.sort(FW[t, m])[::-1][ntop - 1]
        TOP[t, m] = (FW[t, m] >= thr).astype(float)
    BEAT = np.where(np.isnan(FW), np.nan, (FW > FSH[:, None]).astype(float))
    BOT = np.full((T, K), np.nan)
    for t in range(T):
        m = ~np.isnan(FW[t])
        if m.sum() < 15: continue
        thr = np.sort(FW[t, m])[ntop - 1]
        BOT[t, m] = (FW[t, m] <= thr).astype(float)
    return FW, TOP, BEAT, FSH, BOT

def fx(X):
    return np.c_[X, (X - .5) ** 2]                          # 线性 + 偏离中位的平方项（刻画两端）

def stack(B, Y, ts):
    X, y, tt = [], [], []
    for t in ts:
        m = ~np.isnan(B['F'][t]).any(1) & ~np.isnan(Y[t])
        X.append(fx(B['F'][t][m])); y.append(Y[t][m]); tt.append(np.full(m.sum(), t))
    return np.vstack(X), np.concatenate(y), np.concatenate(tt)

def walk_forward(B, Y, H, first=300, block=40):
    T = B['T']; P, YY, TT = [], [], []
    for s in range(first, T - H, block):
        tr = range(60, s - H)                               # 禁止偷看：训练标签必须在 s 之前到期
        te = range(s, min(s + block, T - H))
        Xtr, ytr, _ = stack(B, Y, tr); Xte, yte, tte = stack(B, Y, te)
        w = logit_fit(Xtr, ytr); P.append(logit_pred(w, Xte)); YY.append(yte); TT.append(tte)
    p = np.concatenate(P); y = np.concatenate(YY); tt = np.concatenate(TT)
    base = y.mean()
    brier = np.mean((p - y) ** 2); brier0 = np.mean((base - y) ** 2)
    # 分档可靠性
    bins = np.quantile(p, [0, .2, .4, .6, .8, 1.0]); rel = []
    for i in range(5):
        m = (p >= bins[i]) & (p <= bins[i + 1])
        rel.append(dict(lo=float(bins[i]), hi=float(bins[i + 1]), pred=float(p[m].mean()), real=float(y[m].mean()), n=int(m.sum())))
    # 每天取预测前 5，实际命中率
    hits = []
    for t in np.unique(tt):
        m = tt == t
        if m.sum() < 10: continue
        idx = np.argsort(-p[m])[:5]; hits.append(y[m][idx].mean())
    return dict(auc=float(auc(p, y)), brier=float(brier), brier0=float(brier0), bss=float(1 - brier / brier0), base=float(base),
                top5_hit=float(np.mean(hits)), n=int(len(y)), days=int(len(np.unique(tt))), indep_days=int(len(np.unique(tt)) / H), rel=rel)

if __name__ == '__main__':
    cal, S = load()
    B = build(cal, S)
    T = B['T']; tnow = T - 1
    out = dict(date=B['dates'][-1], names=B['names'], grps=B['grps'], horizons={})
    for H in (5, 20):
        FW, TOP, BEAT, FSH, BOT = labels(B, H)
        res = {}
        for key, Y in (('top', TOP), ('bot', BOT), ('beat', BEAT)):
            wf = walk_forward(B, Y, H)
            X, y, _ = stack(B, Y, range(60, T - H))
            w = logit_fit(X, y)
            m = ~np.isnan(B['F'][tnow]).any(1)
            p = np.full(B['K'], np.nan); p[m] = logit_pred(w, fx(B['F'][tnow][m]))
            res[key] = dict(wf=wf, coef=w.tolist(), p=p.tolist(), base=float(np.nanmean(y)))
            print(H, key, {k: (round(v, 3) if isinstance(v, float) else v) for k, v in wf.items() if k != 'rel'})
            print('   coef', np.round(w, 2))
        out['horizons'][H] = res
    # 当前截面信息
    out['now'] = dict(R5=B['R5'][tnow].tolist(), R20=B['R20'][tnow].tolist(), R60=B['R60'][tnow].tolist(), STR=B['STR'][tnow].tolist(),
                      F=B['F'][tnow].tolist(), spark=[(B['C'][-60:, k] / B['C'][-60, k]).round(4).tolist() for k in range(B['K'])])
    strank = (-np.nan_to_num(B['STR'][tnow], nan=-9)).argsort().argsort() + 1
    out['now']['strank'] = strank.tolist()
    for H in (5, 20):
        pt = np.array(out['horizons'][H]['top']['p']); pb = np.array(out['horizons'][H]['bot']['p'])
        order = np.argsort(-np.nan_to_num(pt, nan=-1))
        print(f'--- H={H} top by P(top10)')
        for k in order[:12]:
            print(f"{B['names'][k]:6s} Ptop {pt[k]:.2f} Pbot {pb[k]:.2f} str#{strank[k]} R5 {B['R5'][tnow,k]*100:.1f} R20 {B['R20'][tnow,k]*100:.1f}")
    json.dump(out, open('theme_out.json', 'w'), ensure_ascii=False, default=float)
