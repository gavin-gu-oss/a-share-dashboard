"""主线 v2：上涨概率（逻辑回归）× 预期涨幅（岭回归），滚动外样本校验，并与两种基准对比"""
import numpy as np, json, warnings
warnings.filterwarnings('ignore')
from decode import load
from model_theme import rank_pct, logit_fit, logit_pred, auc

def zs(X):  # 截面无关的稳健缩放
    return np.clip(X, -6, 6)

def build2(cal, S):
    codes = [k for k, v in S.items() if v['kind'] == 'ETF']
    C = np.array([S[k]['c'] for k in codes]).T
    sh = S['000001']['c']
    t0 = int(np.argmax(~np.isnan(C).all(1)))
    C = C[t0:]; sh = sh[t0:]; dates = cal[t0:]
    L = np.log(C); Lsh = np.log(sh); T, K = C.shape
    def ret(L, n):
        R = np.full(L.shape, np.nan); R[n:] = L[n:] - L[:-n]; return R
    D1 = ret(L, 1)
    VOL = np.full((T, K), np.nan)
    for t in range(20, T): VOL[t] = np.nanstd(D1[t - 19:t + 1], 0)
    MA20 = np.full((T, K), np.nan)
    for t in range(19, T): MA20[t] = np.nanmean(C[t - 19:t + 1], 0)
    R5, R20, R60, R120 = ret(L, 5), ret(L, 20), ret(L, 60), ret(L, 120)
    DEV = np.log(C / MA20)
    shD = np.diff(Lsh, prepend=np.nan); shV = np.array([np.nanstd(shD[max(0, t - 19):t + 1]) for t in range(T)])
    shR20 = np.full(T, np.nan); shR20[20:] = Lsh[20:] - Lsh[:-20]
    shMA = np.array([np.nanmean(np.exp(Lsh[max(0, t - 19):t + 1])) for t in range(T)]); shDEV = Lsh - np.log(shMA)
    above = np.nanmean((DEV > 0).astype(float) + np.where(np.isnan(DEV), np.nan, 0), 1)   # 站上 MA20 的题材占比
    v = VOL
    feats = {
        'R5z': zs(R5 / (v * np.sqrt(5))), 'R20z': zs(R20 / (v * np.sqrt(20))), 'R60z': zs(R60 / (v * np.sqrt(60))),
        'R120z': zs(R120 / (v * np.sqrt(120))), 'DEVz': zs(DEV / (v * np.sqrt(20))), 'VOL': np.log(v) + 4,
        'rR5': rank_pct(R5) - .5, 'rR20': rank_pct(R20) - .5, 'rR60': rank_pct(R60) - .5, 'rDEV': rank_pct(DEV) - .5,
        'mR20z': np.repeat(zs(shR20 / (shV * np.sqrt(20)))[:, None], K, 1), 'mDEVz': np.repeat(zs(shDEV / (shV * np.sqrt(20)))[:, None], K, 1),
        'mAbove': np.repeat((above - .5)[:, None], K, 1),
    }
    names = list(feats)
    F = np.stack([feats[n] for n in names], 2)
    F = np.concatenate([F, F[:, :, 6:10] ** 2], 2)          # 截面排名两端的平方项
    BW = None
    if any(S[k].get('bf') for k in codes):   # 主题指数：发布日之前的回溯样本权重 0.5
        BW = np.array([[0.5 if x else 1.0 for x in (S[k].get('bf') or [False] * len(cal))[t0:]] for k in codes]).T
    return dict(BW=BW, codes=codes, names=[S[k]['name'] for k in codes], grps=[S[k]['grp'] for k in codes], C=C, L=L, Lsh=Lsh,
                dates=dates, F=F, fnames=names + ['rR5²', 'rR20²', 'rR60²', 'rDEV²'], R5=R5, R20=R20, R60=R60, T=T, K=K, D1=D1)

def fwd(B, H):
    L = B['L']; FW = np.full(L.shape, np.nan); FW[:-H] = L[H:] - L[:-H]; return FW

def stack(B, Y, ts):
    X, y, tt, kk = [], [], [], []
    for t in ts:
        m = ~np.isnan(B['F'][t]).any(1) & ~np.isnan(Y[t])
        X.append(B['F'][t][m]); y.append(Y[t][m]); tt.append(np.full(m.sum(), t)); kk.append(np.where(m)[0])
    return np.vstack(X), np.concatenate(y), np.concatenate(tt), np.concatenate(kk)

def ridge_fit(X, y, l2=50.0):
    X1 = np.c_[np.ones(len(X)), X]; R = np.eye(X1.shape[1]) * l2; R[0, 0] = 0
    return np.linalg.solve(X1.T @ X1 + R, X1.T @ y)

def ridge_pred(w, X): return np.c_[np.ones(len(X)), X] @ w

def spearman(a, b):
    ra = a.argsort().argsort(); rb = b.argsort().argsort(); return np.corrcoef(ra, rb)[0, 1]

def walk(B, H, first=300, block=40):
    FW = fwd(B, H); UP = np.where(np.isnan(FW), np.nan, (FW > 0).astype(float)); T = B['T']
    out = []
    for s in range(first, T - H, block):
        tr = range(130, s - H); te = range(s, min(s + block, T - H))
        X, yu, _, _ = stack(B, UP, tr); _, yr, _, _ = stack(B, FW, tr)
        wu = logit_fit(X, yu, l2=10); wr = ridge_fit(X, yr)
        # 基准 A：各题材自身截至当时的历史平均（旧网站口径）；基准 B：动量强度排名
        Xt, yut, tt, kk = stack(B, UP, te); _, yrt, _, _ = stack(B, FW, te)
        hist_mean = np.array([np.nanmean(FW[130:s - H, k]) for k in range(B['K'])])
        hist_up = np.array([np.nanmean(UP[130:s - H, k]) for k in range(B['K'])])
        out.append(dict(pu=logit_pred(wu, Xt), er=ridge_pred(wr, Xt), yu=yut, yr=yrt, t=tt, k=kk,
                        hm=hist_mean[kk], hu=hist_up[kk], mom=(0.2 * B['R5'] + 0.4 * B['R20'] + 0.4 * B['R60'])[tt, kk]))
    cat = {k: np.concatenate([o[k] for o in out]) for k in out[0]}
    return cat

def evaluate(c, H):
    res = {}
    base = c['yu'].mean()
    res['up_auc'] = auc(c['pu'], c['yu']); res['up_brier'] = np.mean((c['pu'] - c['yu']) ** 2); res['up_brier0'] = np.mean((base - c['yu']) ** 2)
    res['up_bss'] = 1 - res['up_brier'] / res['up_brier0']; res['base_up'] = base
    bins = np.quantile(c['pu'], np.linspace(0, 1, 6)); rel = []
    for i in range(5):
        m = (c['pu'] >= bins[i]) & (c['pu'] <= bins[i + 1]); rel.append([float(c['pu'][m].mean()), float(c['yu'][m].mean()), int(m.sum())])
    res['rel'] = rel
    days = np.unique(c['t']); ics = []; rows = {'model': [], 'hist': [], 'mom': [], 'all': []}
    for t in days:
        m = c['t'] == t
        if m.sum() < 15: continue
        y = c['yr'][m]; u = c['yu'][m]
        ics.append(spearman(c['er'][m], y))
        score = c['pu'][m].argsort().argsort() + c['er'][m].argsort().argsort()
        for key, sc in (('model', score), ('hist', c['hm'][m]), ('mom', c['mom'][m])):
            top = np.argsort(-sc)[:5]; rows[key].append([y[top].mean(), u[top].mean()])
        rows['all'].append([y.mean(), u.mean()])
    ics = np.array(ics); n_ind = len(ics) / H
    res['ic'] = ics.mean(); res['ic_t'] = ics.mean() / ics.std() * np.sqrt(n_ind)
    for k, v in rows.items():
        v = np.array(v); res[f'{k}_ret'] = v[:, 0].mean(); res[f'{k}_up'] = v[:, 1].mean()
    res['days'] = len(ics); res['indep'] = int(n_ind)
    return {k: (float(v) if not isinstance(v, list) else v) for k, v in res.items()}

if __name__ == '__main__':
    cal, S = load(); B = build2(cal, S); T = B['T']; tn = T - 1
    out = dict(date=B['dates'][-1], names=B['names'], grps=B['grps'], h={})
    for H in (5, 20):
        c = walk(B, H); ev = evaluate(c, H)
        print(H, {k: (round(v, 4) if isinstance(v, float) else v) for k, v in ev.items() if k != 'rel'})
        print('   rel', [[round(a, 3), round(b, 3), n] for a, b, n in ev['rel']])
        FW = fwd(B, H); UP = np.where(np.isnan(FW), np.nan, (FW > 0).astype(float))
        X, yu, _, _ = stack(B, UP, range(130, T - H)); _, yr, _, _ = stack(B, FW, range(130, T - H))
        wu = logit_fit(X, yu, l2=10); wr = ridge_fit(X, yr)
        m = ~np.isnan(B['F'][tn]).any(1)
        pu = np.full(B['K'], np.nan); er = np.full(B['K'], np.nan)
        pu[m] = logit_pred(wu, B['F'][tn][m]); er[m] = ridge_pred(wr, B['F'][tn][m])
        # 历史同条件下的涨幅分布：按预测预期收益分 5 档，给出每档实际收益的 25/50/75 分位，用于展示「幅度」区间
        q = np.quantile(c['er'], np.linspace(0, 1, 6)); band = []
        for i in range(5):
            mm = (c['er'] >= q[i]) & (c['er'] <= q[i + 1]); band.append([float(q[i]), float(q[i + 1])] + np.percentile(c['yr'][mm], [25, 50, 75]).tolist())
        hist_mean = np.nanmean(FW[130:T - H], 0); hist_up = np.nanmean(UP[130:T - H], 0)
        sc = np.full(B['K'], np.nan); sc[m] = (pu[m].argsort().argsort() + er[m].argsort().argsort()) / (2 * (m.sum() - 1)) * 100
        out['h'][H] = dict(pu=pu.tolist(), er=er.tolist(), score=sc.tolist(), ev=ev, band=band, coef_up=wu.tolist(), coef_ret=wr.tolist(),
                           hist_mean=hist_mean.tolist(), hist_up=hist_up.tolist())
        order = np.argsort(-np.nan_to_num(sc, nan=-1))
        print(f'  --- H={H} 主线得分前 10')
        for k in order[:10]:
            print(f"   {B['names'][k]:6s} 得分 {sc[k]:5.1f}  P上涨 {pu[k]:.2f}  预期 {er[k]*100:+.2f}%  | 历史均 {hist_mean[k]*100:+.2f}% 历史胜率 {hist_up[k]:.2f}")
    out['fnames'] = B['fnames']
    json.dump(out, open('theme2_out.json', 'w'), ensure_ascii=False, default=float)
