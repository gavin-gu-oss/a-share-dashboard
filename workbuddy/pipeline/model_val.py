"""估值层：上证、科创50 的 PE 分位、估值对应点位、涨跌拆解（估值 vs 盈利）、股债性价比（ERP）、
估值分位与未来收益的历史关系，外加中国流动性卡片和主题指数 PE 分位。
输入：中证指数官网 PE（peg）全历史、东方财富数据中心 / 中国货币网 / 上交所的流动性数据（websrc.py 直连），主题指数名单 theme_list.json。
PE 为中证指数官网 peg 口径；暂无 PB，若以后 valuation 带 pb / pb_pct_5y，会原样透传到页面。"""
import datetime as dt
import numpy as np
import idxutil as IU

NAMES = {'000001': '上证指数', '000688': '科创50'}
ZONES = [(20, '低估', 'up'), (40, '偏低', 'up'), (60, '中性', 'neutral'), (80, '偏高', 'warn'), (101, '高估', 'down')]
BUCKETS = [(0, 30, '低（< 30%）'), (30, 70, '中（30–70%）'), (70, 101, '高（≥ 70%）')]


def pct_le(arr, v):
    """含当前值的百分位：样本里 ≤ v 的占比（与原监测站同口径）"""
    a = np.asarray(arr, float)
    return float((a <= v).mean() * 100) if len(a) else None


def zone(p):
    for hi, k, tone in ZONES:
        if p < hi: return dict(k=k, tone=tone)


def years_back(d, n):
    y, m, dd = map(int, d.split('-'))
    try: return dt.date(y - n, m, dd).isoformat()
    except ValueError: return dt.date(y - n, m, dd - 1).isoformat()


def one_index(code, bars, site, cgb):
    rows = [(b['date'], float(b['close']), float(b['pe'])) for b in bars if b.get('pe') not in (None, 0) and float(b['pe']) > 0 and b.get('close')]
    if len(rows) < 250: return None
    D = [r[0] for r in rows]; C = np.array([r[1] for r in rows]); PE = np.array([r[2] for r in rows])
    last = D[-1]; pe = PE[-1]; close = C[-1]; eps = close / pe
    m3, m5 = np.array(D) >= years_back(last, 3), np.array(D) >= years_back(last, 5)
    pct = dict(y3=pct_le(PE[m3], pe), y5=pct_le(PE[m5], pe), all=pct_le(PE, pe))
    w5 = PE[m5]
    q = {k: float(np.percentile(w5, k)) for k in (10, 20, 50, 80, 90)}
    levels = [dict(k=f'5 年 {k}% 分位', pe=round(v, 2), px=round(float(eps * v), 2), dist=round(v / pe - 1, 4)) for k, v in sorted(q.items())]
    levels += [dict(k='5 年最低', pe=round(float(w5.min()), 2), px=round(float(eps * w5.min()), 2), dist=round(float(w5.min()) / pe - 1, 4)),
               dict(k='5 年最高', pe=round(float(w5.max()), 2), px=round(float(eps * w5.max()), 2), dist=round(float(w5.max()) / pe - 1, 4))]
    # 涨跌拆解：ln(价格) = ln(PE) + ln(隐含盈利)。2026-12-18a 起隐含盈利在调样生效日按链接处理（与盈利模块同口径），
    # 估值部分 = 价格涨跌 − 盈利部分，保证两项相加仍等于价格涨跌
    E = np.array(IU.chain_earn(D, list(C), list(PE)))
    dec = {}
    for H in (20, 60, 250):
        if len(C) > H:
            lr, le = float(np.log(C[-1] / C[-1 - H])), float(np.log(E[-1] / E[-1 - H]))
            dec[str(H)] = dict(ret=round(float(C[-1] / C[-1 - H] - 1), 4), pe=round(lr - le, 4), eps=round(le, 4), pe0=round(float(PE[-1 - H]), 2), d0=D[-1 - H])
    brks = [b for b in IU.pe_breaks(D, list(C), list(PE)) if b['date'] >= years_back(last, 5)]
    # 滚动 5 年分位（不足 500 个样本不算），用于走势图和历史检验
    roll = np.full(len(PE), np.nan)
    start5 = [years_back(d, 5) for d in D]
    j = 0
    for i in range(len(PE)):
        while D[j] < start5[i]: j += 1
        if i - j + 1 >= 500: roll[i] = (PE[j:i + 1] <= PE[i]).mean() * 100
    # 估值分位 → 未来收益（重叠样本，独立样本 = 天数 / 持有期）
    fwd = {}
    for H in (60, 250):
        ok = ~np.isnan(roll[:-H]) if len(PE) > H else np.array([], bool)
        if ok.sum() < 60: continue
        r = np.log(C[H:] / C[:-H])[ok]; p = roll[:-H][ok]
        bk = []
        for lo, hi, k in BUCKETS:
            s = r[(p >= lo) & (p < hi)]
            bk.append(dict(k=k, lo=lo, hi=hi, n=int(len(s)), nind=round(len(s) / H, 1),
                           mean=round(float(np.expm1(s.mean())), 4) if len(s) else None, med=round(float(np.expm1(np.median(s))), 4) if len(s) else None,
                           win=round(float((s > 0).mean()), 3) if len(s) else None))
        cur = next((b['k'] for b in bk if b['lo'] <= pct['y5'] < b['hi']), None)
        fwd[str(H)] = dict(buckets=bk, cur=cur, n=int(ok.sum()), start=D[int(np.argmax(ok))], all=dict(mean=round(float(np.expm1(np.log(C[H:] / C[:-H])[ok].mean())), 4),
                           win=round(float((np.log(C[H:] / C[:-H])[ok] > 0).mean()), 3)))
    # 股债性价比：盈利收益率 1/PE − 中国 10 年国债
    erp = None
    if cgb:
        y = {h['date']: h['y10'] for h in cgb if h.get('y10') is not None}
        s = [(d, 100 / p - y[d]) for d, p in zip(D, PE) if d in y]
        if len(s) >= 120:
            v = np.array([x[1] for x in s])
            erp = dict(now=round(float(v[-1]), 2), ey=round(float(100 / pe), 2), y10=round(float(y[s[-1][0]]), 3), asof=s[-1][0], pct=round(pct_le(v, v[-1]), 1),
                       start=s[0][0], n=len(s), lo=round(float(v.min()), 2), hi=round(float(v.max()), 2), med=round(float(np.median(v)), 2),
                       series=[[d, round(x, 2)] for d, x in s][::2] + ([[s[-1][0], round(s[-1][1], 2)]] if len(s) % 2 == 0 else []))
    # 全历史逐日：[日期, 收盘, PE]，页面按 3 年 / 5 年 / 全部 现算分位线
    series = [[D[i], round(float(C[i]), 2), round(float(PE[i]), 2)] for i in range(len(D))]
    out = dict(code=code, name=NAMES[code], asof=last, pe=round(float(pe), 2), eps=round(float(eps), 3), close=round(float(close), 2), pct={k: round(v, 1) for k, v in pct.items()},
               zone=zone(pct['y5']), hist_start=D[0], n=len(D), band={str(k): round(v, 2) for k, v in q.items()}, levels=levels, decomp=dec,
               eps_yoy=dec.get('250', {}).get('eps'), brk=brks[-1] if brks else None, fwd=fwd, erp=erp, series=series, pe_min5=round(float(w5.min()), 2), pe_max5=round(float(w5.max()), 2))
    if site:
        out['site'] = {k: site.get(k) for k in ('pe', 'pe_pct_5y', 'pe_pct_all', 'pb', 'pb_pct_5y', 'pb_pct_all', 'dy', 'pe_static', 'asof') if site.get(k) is not None}
    return out


def liquidity(cm):
    """中国流动性：10 年国债、DR007、两融余额、核心 ETF 份额"""
    if not cm: return None
    out = {}
    def ser(key, fld, n=60):
        b = cm.get(key) or {}; h = [x for x in b.get('history') or [] if x.get(fld) is not None]
        if not h: return None
        v = [x[fld] for x in h]
        return dict(v=v[-1], asof=h[-1].get('date'), d5=v[-1] - v[-6] if len(v) > 5 else None, d20=v[-1] - v[-21] if len(v) > 20 else None,
                    pct1y=round(pct_le(v[-250:], v[-1]), 1), spark=[round(x, 4) for x in v[-n:]], status=b.get('status'), source=b.get('source'))
    out['cgb10'] = ser('cgb_yield', 'y10'); out['cgb2'] = ser('cgb_yield', 'y2')
    out['dr007'] = ser('dr007', 'dr007')
    m = ser('margin', 'total_balance_cny')
    if m:
        for k in ('v', 'd5', 'd20'): m[k] = None if m[k] is None else m[k] / 1e8
        m['spark'] = [round(x / 1e8) for x in m['spark']]
        out['margin'] = m
    es = (cm.get('etf_shares') or {}).get('latest') or {}
    out['etf'] = {c: dict(name=v.get('name'), shares=v.get('shares')) for c, v in es.items() if isinstance(v, dict)}
    out['etf_asof'] = (cm.get('etf_shares') or {}).get('asof')
    for k in ('pmi', 'cpi', 'money_supply', 'lpr'):
        b = cm.get(k) or {}
        if b.get('latest'): out[k] = dict(b['latest'], asof=b.get('asof'), status=b.get('status'))
    return out


# 名单里没挂执行 ETF 的题材：人工指定同主题的中证指数，页面标「≈」（ETF 业绩基准不一定就是这只指数）
APPROX = {'sz159732': '931494', 'sz159755': '931719', 'sh515070': '931071', 'sh512400': '930708', 'sh512660': '931066', 'sh561980': '931743'}


def themes(val, tl):
    """主题指数 PE 分位，按执行 ETF 代码挂到决策台的题材 ETF 上"""
    if not val or not tl: return {}
    out = {}
    for it in tl.get('items') or []:
        v = (val.get('themes') or {}).get(it.get('code'))
        etf = (it.get('etf') or {}).get('code')
        if not v or not etf: continue
        out[etf] = dict(index=it['code'], name=it['name'], pe=v.get('pe'), p5=v.get('pe_pct_5y'), pall=v.get('pe_pct_all'), note=v.get('note'))
    names = {it['code']: it['name'] for it in tl.get('items') or []}
    for etf, code in APPROX.items():
        v = (val.get('themes') or {}).get(code)
        if etf not in out and v: out[etf] = dict(index=code, name=names.get(code, code), pe=v.get('pe'), p5=v.get('pe_pct_5y'), pall=v.get('pe_pct_all'), approx=True)
    return out


def build(rv):
    if not rv or not rv.get('bars'): return None
    site = (rv.get('valuation') or {}).get('indices') or {}
    cgb = ((rv.get('cn_macro') or {}).get('cgb_yield') or {}).get('history')
    idx = {c: one_index(c, rv['bars'][c], site.get(c), cgb) for c in ('000001', '000688') if rv['bars'].get(c)}
    idx = {c: v for c, v in idx.items() if v}
    if not idx: return None
    return dict(asof=max(v['asof'] for v in idx.values()), idx=idx, liq=liquidity(rv.get('cn_macro')), themes=themes(rv.get('valuation'), rv.get('theme_list')), themes_idx={c: dict(pe=v.get('pe'), p5=v.get('pe_pct_5y'), pall=v.get('pe_pct_all'), note=v.get('note'), brk=v.get('brk')) for c, v in ((rv.get('valuation') or {}).get('themes') or {}).items()},
                src=(rv.get('valuation') or {}).get('source'), method=(rv.get('valuation') or {}).get('method'))
