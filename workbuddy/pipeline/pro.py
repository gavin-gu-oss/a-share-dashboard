"""2026-12-18a 补短板（对标评估后的五项）。全部只读公开源，只作信息，不进仓位规则
（12-17 回测：量能、RSI、BOLL、情绪等外加维度做硬过滤都没有显著改善夏普，所以这里只展示、不改仓位）。
任何一块失败只影响该块，页面对应位置显示「未取到」。

- 资金与情绪：上交所 ETF 份额（宽基 / 科创50 / 科创芯片 / 红利，1 / 5 / 20 日份额变化 × 最新价 = 估算净申赎）、
  两融（东方财富 RPTA_RZRQ_LSHJ：余额、融资买入占全 A 成交额、融资余额占流通市值）、股指期货年化基差（新浪行情 nf_）、
  全 A 成交额与分位（中证全指 000985，中证官网）、行业成交集中度（新浪行业）
- 盈利：指数与主题的隐含盈利 = 收盘 ÷ 中证 PE（peg 口径），同比与 3 个月变化；业绩预告（东方财富 RPT_PUBLIC_OP_NEWPREDICT）
- 政策与事件日历：官方实时（FOMC）+ 规则（LPR、期指交割、定期报告截止、指数调样）+ 惯例推算（统计局数据、政治局会议等，日期可能差 1–3 天）
- 汇率：离岸人民币日线（新浪外汇）
- 周报：本周涨跌、立场与右侧变化、主线、资金、下周事件"""
import json, os, re, datetime as dt, bisect, calendar as _cal
import numpy as np

ROOT = os.path.dirname(os.path.abspath(__file__))
D = dt.date.fromisoformat

# ---------------- 取数 ----------------
ETF_GROUPS = [   # 上交所 ETF（深交所接口在本环境连接被拒，深市未接入）
    ('宽基（300 / 50 / 500 / 1000 / A500）', ['510300', '510310', '510330', '515330', '510360', '510050', '510500', '512500', '510580', '512100', '560010',
                                         '563360', '512050', '563800', '563220', '560610', '560530', '560510']),
    ('科创50', ['588000', '588080', '588050', '588090']),
    ('科创芯片 / 半导体', ['588200', '588170', '588290']),
    ('红利', ['512890', '515450', '515180', '563020', '515080', '510880']),
]
SSE_ETF = 'https://query.sse.com.cn/commonQuery.do?sqlId=COMMON_SSE_ZQPZ_ETFZL_XXPL_ETFGM_SEARCH_L&STAT_DATE={d}&SEC_CODE='


def _pct_le(a, v):
    a = np.asarray([x for x in a if x is not None], float)
    return round(float((a <= v).mean() * 100), 1) if len(a) else None


def etf_flows(W, DS, dates):
    def q(d=''):
        j = W.get_json(SSE_ETF.format(d=d), 'https://www.sse.com.cn/')
        r = j.get('result') or []
        if not r: raise RuntimeError(f'上交所 ETF 份额 {d or "最新"} 为空')
        return max(x['STAT_DATE'] for x in r), {x['SEC_CODE']: float(x['TOT_VOL']) * 1e4 for x in r}
    asof, now = q()
    i = bisect.bisect_right(dates, asof) - 1
    prev = {}
    for n in (1, 5, 20):
        if i - n >= 0:
            try: prev[n] = q(dates[i - n])
            except Exception: prev[n] = None
    codes = sorted({c for _, cs in ETF_GROUPS for c in cs})
    px = {}
    for k, v in DS.hq(['sh' + c for c in codes]).items():
        try:
            p = float(v[3]) or float(v[2]); px[k[2:]] = p
        except Exception: pass
    # 份额拆分 / 折算护栏：窗口内份额变化超过 30% 的，查东财 F10 分红送配页的拆分记录，拆分日之前的份额按比例折算
    splits = {}
    p20 = prev.get(20) or prev.get(5)
    for c in codes:
        if p20 and c in now and p20[1].get(c) and abs(now[c] / p20[1][c] - 1) > 0.3:
            try:
                t = DS.get(f'https://fundf10.eastmoney.com/fhsp_{c}.html', referer='https://fundf10.eastmoney.com/')
                j = t.find('拆分折算日'); seg = re.sub(r'<[^>]+>', ' ', t[j:j + 3000]) if j >= 0 else ''
                splits[c] = [(d, float(r)) for d, r in re.findall(r'(\d{4}-\d{2}-\d{2})\s+\S+\s+1:([\d.]+)', seg)]
            except Exception: splits[c] = None
    def adj(c, d_prev, v):
        for d, r in splits.get(c) or []:
            if d_prev < d <= asof: v *= r
        return v
    unchecked = [c for c, v in splits.items() if v is None]
    groups = []
    for nm, cs in ETF_GROUPS:
        g = dict(name=nm, codes=[c for c in cs if c in now], shares=sum(now.get(c, 0) for c in cs), value=sum(now.get(c, 0) * px.get(c, 0) for c in cs))
        for n in (1, 5, 20):
            p = prev.get(n)
            if not p or p[0] != dates[i - n]:
                g[f'd{n}'] = None; continue
            g[f'd{n}'] = round(sum((now.get(c, 0) - adj(c, p[0], p[1].get(c, now.get(c, 0)))) * px.get(c, 0) for c in cs if c not in unchecked))   # 份额变化 × 最新价（估算）
        groups.append(g)
    hit = {c: v for c, v in splits.items() if v and any(prev.get(20) and prev[20][0] < d <= asof for d, _ in v)}
    return dict(asof=asof, groups=groups, src='上交所 ETF 规模（份额）× 新浪最新价', checked=sorted(splits), split_adj=hit, unchecked=unchecked,
                note='净申赎 = 份额变化 × 最新价，为估算；份额 20 日变化超过 30% 的已查拆分记录（东财 F10），有拆分的按比例折算；深市 ETF 未接入')


def third_friday(y, m):
    c = _cal.Calendar().monthdatescalendar(y, m)
    fr = [d for wk in c for d in wk if d.weekday() == 4 and d.month == m]
    return fr[2]


def fut_months(today):
    """中金所股指期货在挂合约：当月、次月、随后两个季月"""
    y, m = today.year, today.month
    if today > third_friday(y, m): m += 1
    if m > 12: y, m = y + 1, 1
    out = [(y, m)]
    ny, nm = (y + 1, 1) if m == 12 else (y, m + 1)
    out.append((ny, nm))
    qy, qm = ny, nm
    while len(out) < 4:
        qm += 1
        if qm > 12: qy, qm = qy + 1, 1
        if qm in (3, 6, 9, 12): out.append((qy, qm))
    return out


FUT = [('IH', '上证50', 'sh000016'), ('IF', '沪深300', 'sh000300'), ('IC', '中证500', 'sh000905'), ('IM', '中证1000', 'sh000852')]


def basis(DS, today):
    ms = fut_months(today)
    syms = [f'nf_{p}{y % 100:02d}{m:02d}' for p, _, _ in FUT for y, m in ms] + [s for _, _, s in FUT]
    q = DS.hq(syms)
    rows = []
    for p, nm, sp in FUT:
        a = q.get(sp)
        if not a or len(a) < 4 or not float(a[3] or 0): continue
        S = float(a[3]); cs = []
        for y, m in ms:
            b = q.get(f'nf_{p}{y % 100:02d}{m:02d}')
            if not b or len(b) < 8 or not float(b[3] or 0): continue
            qd = D(b[36]) if len(b) > 36 and re.fullmatch(r'\d{4}-\d{2}-\d{2}', b[36] or '') else today   # 用行情日期算剩余天数（补跑时不偏）
            ex = third_friday(y, m); days = (ex - qd).days
            F = float(b[3]); bs = F / S - 1
            cs.append(dict(code=f'{p}{y % 100:02d}{m:02d}', expiry=ex.isoformat(), days=days, F=F, basis=round(bs * 100, 3),
                           ann=round(bs * 365 / days * 100, 2) if days >= 10 else None, oi=float(b[6] or 0), date=b[36] if len(b) > 36 else None))
        ref = next((c for c in cs if c['days'] >= 20), None)
        rows.append(dict(p=p, name=nm, spot=S, contracts=cs, ref=ref['code'] if ref else None, ann=ref['ann'] if ref else None))
    if not rows: raise RuntimeError('期货行情为空')
    return dict(asof=today.isoformat(), rows=rows, src='新浪财经 · 中金所股指期货与现货指数行情',
                note='年化基差 = (期货 ÷ 现货 − 1) × 365 ÷ 距到期天数（按行情日期算）；取距到期 ≥ 20 天的最近合约；到期日按每月第三个周五计，未考虑节假日顺延'
                     + ('；4–8 月为分红季，IH / IF 的贴水里含成分股分红，偏负 2–4 个百分点属正常' if today.month in (4, 5, 6, 7, 8) else ''))


def turnover(W, today):
    st = (today - dt.timedelta(days=365 * 3 + 30)).isoformat()
    b = W.csi_bars('000985', st)
    h = [(x['date'], x['amount_cny'], x.get('pe'), x['close']) for x in b if x.get('amount_cny')]
    if len(h) < 250: raise RuntimeError('中证全指样本不足')
    return dict(hist=[[d, a, pe, c] for d, a, pe, c in h], src='中证指数官网 · 中证全指（000985）成交额与 PE')


def cnh(DS):
    txt = DS.get('https://vip.stock.finance.sina.com.cn/forex/api/jsonp.php/var%20_fx_susdcnh=/NewForexService.getDayKLine?symbol=fx_susdcnh&_=1')
    m = re.search(r'\("([^"]+)"\)', txt)
    if not m: raise RuntimeError('离岸人民币日线解析失败')
    h = []
    for seg in m.group(1).split('|'):
        f = seg.split(',')
        if len(f) >= 5 and f[4]:
            try: h.append([f[0], float(f[4])])
            except ValueError: pass
    if len(h) < 250: raise RuntimeError('离岸人民币样本不足')
    return dict(hist=h[-800:], src='新浪财经 · 外汇日线（USDCNH）')


def margin(W):
    r = W.em('RPTA_RZRQ_LSHJ', 'DIM_DATE', 800)
    h = [dict(date=x['DIM_DATE'][:10], bal=x['RZRQYE'], fin=x['RZYE'], buy=x.get('RZMRE'), ratio=x.get('RZYEZB'), ltsz=x.get('LTSZ')) for x in r if x.get('RZRQYE')]
    if len(h) < 250: raise RuntimeError('两融样本不足')
    return dict(hist=h, src='东方财富 RPTA_RZRQ_LSHJ（沪深交易所，T+1 发布）')


GOOD = {'预增', '略增', '扭亏', '续盈', '减亏'}
BAD = {'预减', '略减', '首亏', '续亏', '增亏'}


def periods(today):
    qe = [dt.date(y, m, _cal.monthrange(y, m)[1]) for y in (today.year - 1, today.year, today.year + 1) for m in (3, 6, 9, 12)]
    nxt = next(q for q in qe if q >= today)
    past = [q for q in qe if q < today]
    cur = nxt if (nxt - today).days <= 45 else past[-1]
    prv = [q for q in qe if q < cur][-1]
    return cur.isoformat(), prv.isoformat()


def forecasts(W, DS, today):
    kc = set(DS.kc50_codes())
    out = []
    for pdate in periods(today):
        rows = []
        for pg in range(1, 12):
            j = W.get_json(f"{W.EM.replace('pageNumber=1', f'pageNumber={pg}')}&reportName=RPT_PUBLIC_OP_NEWPREDICT&sortColumns=NOTICE_DATE&pageSize=500&filter=(REPORT_DATE%3D%27{pdate}%27)",
                           'https://data.eastmoney.com/')
            d = ((j.get('result') or {}).get('data')) or []
            rows += d
            if len(d) < 500: break
        co, lo = {}, (D(pdate) - dt.timedelta(days=92)).isoformat()   # 公告日早于报告期前一个季度末的，多为上一年度的误挂，去掉
        for x in rows:
            c = x.get('SECURITY_CODE')
            if (x.get('NOTICE_DATE') or '')[:10] < lo: continue
            if not c or (c in co and co[c]['NOTICE_DATE'] >= x['NOTICE_DATE']): continue
            co[c] = x
        cnt = {}
        for x in co.values(): cnt[x.get('PREDICT_TYPE') or '其他'] = cnt.get(x.get('PREDICT_TYPE') or '其他', 0) + 1
        good = sum(v for k, v in cnt.items() if k in GOOD); bad = sum(v for k, v in cnt.items() if k in BAD)
        kcl = sorted([dict(code=c, name=x.get('SECURITY_NAME_ABBR'), type=x.get('PREDICT_TYPE'), date=x['NOTICE_DATE'][:10],
                           lo=x.get('ADD_AMP_LOWER'), hi=x.get('ADD_AMP_UPPER')) for c, x in co.items() if c in kc], key=lambda r: r['date'], reverse=True)
        last = max((x['NOTICE_DATE'][:10] for x in co.values()), default=None)
        out.append(dict(period=pdate, n=len(co), good=good, bad=bad, other=len(co) - good - bad, types=cnt, kc50=kcl, last=last))
    return dict(periods=out, src='东方财富数据中心 RPT_PUBLIC_OP_NEWPREDICT（业绩预告，按公司取最新一条）',
                note='预喜 = 预增、略增、扭亏、续盈、减亏；预忧 = 预减、略减、首亏、续亏、增亏')


def earn_of(bars, keep_hist=False):
    """隐含盈利 = 收盘 ÷ PE（指数点位口径）。只用 PE > 0 的日子；调样生效日按链接处理（idxutil，与估值模块的涨跌拆解同口径）"""
    import idxutil as IU
    r = [(b['date'], float(b['close']), float(b['pe'])) for b in bars if b.get('pe') and float(b['pe']) > 0 and b.get('close')]
    if len(r) < 300: return None
    ds = [x[0] for x in r]
    es = IU.chain_earn(ds, [x[1] for x in r], [x[2] for x in r])
    def back(days):
        tgt = (D(ds[-1]) - dt.timedelta(days=days)).isoformat(); i = bisect.bisect_right(ds, tgt) - 1
        return es[i] if i >= 0 else None
    y1, m3 = back(365), back(91)
    o = dict(asof=ds[-1], yoy=round((es[-1] / y1 - 1) * 100, 1) if y1 else None, m3=round((es[-1] / m3 - 1) * 100, 1) if m3 else None)
    if keep_hist:
        st = (D(ds[-1]) - dt.timedelta(days=365 * 3)).isoformat(); k = bisect.bisect_left(ds, st)
        e0 = es[k]; sub = list(range(k, len(ds), 5))
        if sub[-1] != len(ds) - 1: sub.append(len(ds) - 1)
        o['hist'] = [[ds[i], round(es[i] / e0 * 100, 2)] for i in sub]
    return o


def consensus(W, DS):
    """2026-12-18a 一致预期存档：科创50、上证50 成分股的机构一致预期 EPS（东方财富 RPT_WEB_RESPREDICT，当天快照）。
    每天存进 history.json，攒满 30 天后算「上调 / 下调家数比」"""
    def comp(idx):
        t = DS.get(f'https://vip.stock.finance.sina.com.cn/corp/go.php/vII_NewestComponent/indexid/{idx}.phtml', enc='gbk')
        return sorted(set(re.findall(r'\b((?:60|68)\d{4})\b', t)))
    out = {}
    for g, idx in (('kc50', '000688'), ('sz50', '000016')):
        cs = comp(idx)
        if len(cs) < 30: raise RuntimeError(f'{idx} 成分股不足')
        flt = '(SECURITY_CODE in (' + ','.join(f'"{c}"' for c in cs) + '))'
        j = W.get_json(f"{W.EM}&reportName=RPT_WEB_RESPREDICT&sortColumns=SECURITY_CODE&pageSize=200&filter={__import__('urllib.parse').parse.quote(flt)}", 'https://data.eastmoney.com/')
        rows = ((j.get('result') or {}).get('data')) or []
        out[g] = {x['SECURITY_CODE']: [x.get('YEAR2'), x.get('EPS2'), x.get('YEAR3'), x.get('EPS3'), x.get('RATING_ORG_NUM')] for x in rows if x.get('EPS3') is not None}
        if len(out[g]) < 20: raise RuntimeError(f'{idx} 一致预期不足 20 家')
    return dict(groups=out, src='东方财富数据中心 RPT_WEB_RESPREDICT（机构一致预期 EPS）')


def fetch(raw, full, log):
    """在 pipeline.fetch 里调用：取数并把需要的结果放进 raw['pro']（主题 PE 全历史只在这里可用，所以隐含盈利也在这里算）"""
    import websrc as W, datasource as DS
    today = dt.datetime.now(DS.CST).date()
    dates = [r[0] for r in raw['sh']]
    P, err = {}, {}
    for k, fn in (('etf', lambda: etf_flows(W, DS, dates)), ('basis', lambda: basis(DS, today)), ('turnover', lambda: turnover(W, today)),
                  ('cnh', lambda: cnh(DS)), ('margin', lambda: margin(W)), ('fcst', lambda: forecasts(W, DS, today)), ('cons', lambda: consensus(W, DS))):
        try: P[k] = fn()
        except Exception as e: P[k] = None; err[k] = str(e)[:120]; log(f'  {k} 未取到：{str(e)[:120]}')
    E = {}
    vb = ((raw.get('val') or {}).get('bars')) or {}
    for c in ('000001', '000688'):
        if c in vb:
            try: E[c] = earn_of(vb[c], keep_hist=True)
            except Exception as e: err[f'earn_{c}'] = str(e)[:80]
    for c, b in (full or {}).items():
        try:
            o = earn_of(b)
            if o: E[c] = o
        except Exception: pass
    P['earn'] = E; P['err'] = err
    raw['pro'] = P
    return P


# ---------------- 整理与判断 ----------------
def _chg(h, key, n):
    return h[-1][key] - h[-1 - n][key] if len(h) > n else None


def build_flows(P, snap):
    out, pos, neg, hot = {}, [], [], []
    e = P.get('etf')
    if e:
        out['etf'] = e
        g = {x['name']: x for x in e['groups']}; wide = g[ETF_GROUPS[0][0]]; kc = g['科创50']
        if wide.get('d5') is not None:
            (pos if wide['d5'] > 5e8 else neg if wide['d5'] < -5e8 else []).append(f"宽基 ETF 5 日{'净申购' if wide['d5'] > 0 else '净赎回'} {wide['d5'] / 1e8:+.0f} 亿")
        if kc.get('d5') is not None:
            (pos if kc['d5'] > 2e8 else neg if kc['d5'] < -2e8 else []).append(f"科创50 ETF 5 日 {kc['d5'] / 1e8:+.1f} 亿")
    t = P.get('turnover')
    if t:
        h = t['hist']; a = [x[1] for x in h]; last = a[-1]
        y1 = a[-250:]; y3 = a
        o = dict(asof=h[-1][0], last=last, avg5=float(np.mean(a[-5:])), avg20=float(np.mean(a[-20:])), avg120=float(np.mean(a[-120:])),
                 pct1y=_pct_le(y1, last), pct3y=_pct_le(y3, last), pct1y_20=_pct_le([np.mean(a[i - 20:i]) for i in range(len(a) - 249, len(a) + 1) if i >= 20], np.mean(a[-20:])),
                 pe=h[-1][2], pe_pct3y=_pct_le([x[2] for x in h if x[2]], h[-1][2]) if h[-1][2] else None,
                 hist=[[x[0], x[1]] for x in h[-250:]], src=t['src'])
        out['turnover'] = o
        if o['pct1y_20'] is not None:
            if o['pct1y_20'] >= 90: hot.append(f"20 日均成交额处于近一年 {o['pct1y_20']:.0f}% 分位")
            elif o['pct1y_20'] <= 20: neg.append(f"20 日均成交额处于近一年 {o['pct1y_20']:.0f}% 分位，交投清淡")
            if o['avg5'] > o['avg20'] * 1.1: pos.append('近 5 日成交额比 20 日均值放大 10% 以上')
            elif o['avg5'] < o['avg20'] * 0.9: neg.append('近 5 日成交额比 20 日均值萎缩 10% 以上')
    m = P.get('margin')
    if m:
        h = m['hist']; amt = {x[0]: x[1] for x in (t['hist'] if t else [])}
        share = [(x['date'], x['buy'] / amt[x['date']] * 100) for x in h if x.get('buy') and x['date'] in amt]
        o = dict(asof=h[-1]['date'], bal=h[-1]['bal'], d5=_chg(h, 'bal', 5), d20=_chg(h, 'bal', 20), ratio=h[-1].get('ratio'),
                 ratio_pct1y=_pct_le([x.get('ratio') for x in h[-250:]], h[-1]['ratio']) if h[-1].get('ratio') else None,
                 buy_share=round(share[-1][1], 2) if share else None, buy_share_pct1y=_pct_le([s for _, s in share[-250:]], share[-1][1]) if share else None,
                 buy_share_asof=share[-1][0] if share else None,
                 hist=[[x['date'], round(x['bal'] / 1e8)] for x in h[-250:]], src=m['src'])
        out['margin'] = o
        if o['d5'] is not None: (pos if o['d5'] > 1e10 else neg if o['d5'] < -1e10 else []).append(f"两融余额 5 日 {o['d5'] / 1e8:+.0f} 亿")
        if (o['buy_share_pct1y'] or 0) >= 90: hot.append(f"融资买入占成交额 {o['buy_share']:.1f}%，近一年 {o['buy_share_pct1y']:.0f}% 分位")
    b = P.get('basis')
    if b:
        out['basis'] = b
        im = next((r for r in b['rows'] if r['p'] == 'IM'), None)
        if im and im.get('ann') is not None:
            if im['ann'] <= -12: neg.append(f"IM 年化贴水 {im['ann']:.1f}%，对冲需求偏重")
            elif im['ann'] >= -3: pos.append(f"IM 年化基差 {im['ann']:+.1f}%，贴水很浅")
    mi = (snap.get('breadth') or {}).get('micro')
    if mi:
        out['micro'] = mi
        if mi['median_pct'] >= 1: pos.append(f"全 A 中位数 {mi['median_pct']:+.2f}%，普涨")
        elif mi['median_pct'] <= -1: neg.append(f"全 A 中位数 {mi['median_pct']:+.2f}%，普跌")
        if mi['limit_down'] >= 20 and mi['limit_down'] > mi['limit_up']: neg.append(f"跌停 {mi['limit_down']} 家多于涨停 {mi['limit_up']} 家")
        elif mi['limit_up'] >= 80 and mi['limit_down'] < 10: pos.append(f"涨停 {mi['limit_up']} 家、跌停 {mi['limit_down']} 家，赚钱效应强")
    s = snap.get('sectors') or {}
    if s.get('crowd'): out['crowd'] = s['crowd']
    if s.get('crowd') and s['crowd']['top5_share'] >= 40: hot.append(f"前 5 个行业占行业成交 {s['crowd']['top5_share']:.0f}%，集中度高")
    if hot and len(hot) >= 2: tone, tag, head = 'warn', '过热', '资金面偏热：' + '；'.join(hot[:2])
    elif len(pos) >= len(neg) + 2: tone, tag, head = 'up', '偏暖', '资金面偏暖：' + '；'.join(pos[:2])
    elif len(neg) >= len(pos) + 2: tone, tag, head = 'down', '偏冷', '资金面偏冷：' + '；'.join(neg[:2])
    else: tone, tag, head = 'neutral', '中性', '资金面多空交织'
    why = f"偏暖 {len(pos)} 项{('（' + '；'.join(pos) + '）') if pos else ''}；偏冷 {len(neg)} 项{('（' + '；'.join(neg) + '）') if neg else ''}；过热信号 {len(hot)} 项{('（' + '；'.join(hot) + '）') if hot else ''}。只作信息，不改仓位。"
    out['judge'] = dict(tone=tone, tag=tag, head=head, why=why)
    return out


def revisions(cur, H, today):
    """一致预期修正：与 ≥ 30 个自然日前的存档比，同一预测年份 EPS 上调 / 下调的家数（变动不到 1% 算持平）"""
    old = [h for h in H if (h.get('pro') or {}).get('cons') and today and (D(today) - D(h['date'])).days >= 30]
    days = len([h for h in H if (h.get('pro') or {}).get('cons')]) + 1
    res = dict(days=days, groups={})
    if not old:
        res['status'] = f'积累中：已存 {days} 天，满 30 个自然日后开始比较'; return res
    base = old[-1]; res['base'] = base['date']
    for g, nm in (('kc50', '科创50'), ('sz50', '上证50')):
        a, b = cur.get(g) or {}, ((base['pro']['cons']) or {}).get(g) or {}
        up = dn = flat = 0
        for c, v in a.items():
            w = b.get(c)
            if not w: continue
            for yi, ei in ((0, 1), (2, 3)):    # 同一预测年份才比
                if v[yi] == w[yi] and v[ei] and w[ei]:
                    ch = v[ei] / w[ei] - 1
                    if ch > 0.01: up += 1
                    elif ch < -0.01: dn += 1
                    else: flat += 1
                    break
        res['groups'][g] = dict(name=nm, up=up, down=dn, flat=flat, breadth=round((up - dn) / max(1, up + dn + flat) * 100, 1))
    res['status'] = 'ok'
    return res


def build_earn(P, FC, S):
    E = P.get('earn') or {}
    out = dict(idx={c: E[c] for c in ('000001', '000688') if E.get(c)})
    th = FC.get('themes') or {}; codes = th.get('codes') or []; names = th.get('names') or []
    sc = (((FC.get('themes3') or {}).get('h') or {}).get('5') or {}).get('score') or []
    order = sorted([k for k in range(len(sc)) if sc[k] is not None], key=lambda k: -sc[k]); rank = {k: i + 1 for i, k in enumerate(order)}
    rows = []
    for k, c in enumerate(codes):
        e = E.get(c)
        if not e: continue
        r = rank.get(k); y = e.get('yoy')
        tag = None
        if r and r <= 10 and y is not None: tag = '共振' if y > 0 else '只有动量'
        elif r and r > len(order) - 10 and y is not None and y > 10: tag = '盈利改善但没涨'
        rows.append(dict(code=c, name=names[k] if k < len(names) else c, rank=r, yoy=y, m3=e.get('m3'), asof=e['asof'], tag=tag))
    rows.sort(key=lambda r: -(r['yoy'] if r['yoy'] is not None else -999))
    out['themes'] = rows
    f = P.get('fcst')
    if f: out['fcst'] = f
    cn = P.get('cons')
    if cn:
        try: H = json.load(open(os.path.join(ROOT, 'work', 'history_prev.json')))
        except Exception: H = []
        out['cons'] = revisions(cn['groups'], H, FC.get('date'))
    pos = [r for r in rows if r['yoy'] is not None and r['yoy'] > 0]
    top10 = [r for r in rows if r['rank'] and r['rank'] <= 10]
    res = [r for r in top10 if r['tag'] == '共振']
    sh, kc = out['idx'].get('000001'), out['idx'].get('000688')
    parts = []
    if sh and sh.get('yoy') is not None: parts.append(f"上证隐含盈利同比 {sh['yoy']:+.1f}%")
    if kc and kc.get('yoy') is not None: parts.append(f"科创50 {kc['yoy']:+.1f}%")
    if rows: parts.append(f"{len(pos)}/{len(rows)} 个主题盈利同比为正")
    if top10: parts.append(f"动量前 10 里 {len(res)} 个有盈利支撑")
    fc0 = f['periods'][0] if f and f.get('periods') else None
    if fc0 and fc0['n'] >= 30: parts.append(f"{fc0['period'][:4]} {'年报' if fc0['period'].endswith('12-31') else '季报'}预告预喜 {fc0['good'] / fc0['n']:.0%}（{fc0['n']} 家）")
    up = sum(1 for x in (sh, kc) if x and (x.get('yoy') or 0) > 5); dn = sum(1 for x in (sh, kc) if x and (x.get('yoy') or 0) < -5)
    if up == 2: tone, tag, head = 'up', '盈利向上', '两个指数盈利都在改善：' + '，'.join(parts[:2])
    elif dn == 2: tone, tag, head = 'down', '盈利向下', '两个指数盈利都在下修：' + '，'.join(parts[:2])
    elif up and dn: tone, tag, head = 'neutral', '盈利分化', '盈利分化：' + '，'.join(parts[:2])
    elif up: tone, tag, head = 'up', '盈利偏强', '盈利偏强：' + '，'.join(parts[:2]) + '（另一个持平）'
    elif dn: tone, tag, head = 'warn', '盈利偏弱', '盈利偏弱：' + '，'.join(parts[:2]) + '（另一个持平）'
    else: tone, tag, head = 'neutral', '盈利平稳', '盈利没有明显方向：' + '，'.join(parts[:2])
    if res and len(res) < len(top10) / 2: head += f"；动量前 10 只有 {len(res)} 个有盈利支撑"
    elif top10: head += f"；动量前 10 里 {len(res)} 个有盈利支撑"
    out['judge'] = dict(tone=tone, tag=tag, head=head, why='；'.join(parts) + '。隐含盈利 = 收盘 ÷ 中证 PE，成分调整日会有台阶，只看方向不看小数。')
    return out


# ---------------- 日历 ----------------
def _next_workday(d):
    while d.weekday() >= 5: d += dt.timedelta(days=1)
    return d


def calendar(today, macro, manual, horizon=45):
    end = today + dt.timedelta(days=horizon); ev = []
    def add(d, k, note, src, imp, scope='全部'):
        if today <= d <= end: ev.append(dict(d=d.isoformat(), k=k, note=note, src=src, imp=imp, scope=scope))
    try:
        for m in macro['us_economy']['fomc_calendar']['all_meetings']:
            dd = D(m['decision_date']); add(dd + dt.timedelta(days=1), '美联储利率决议', f"美东 {dd:%m/%d} 公布，北京时间次日凌晨", '官方', 3)
    except Exception: pass
    for k in range(3):
        y, m = (today.year + (today.month - 1 + k) // 12), (today.month - 1 + k) % 12 + 1
        add(_next_workday(dt.date(y, m, 20)), 'LPR 报价', '每月 20 日 9:00（遇节假日顺延）', '规则', 2)
        add(third_friday(y, m), '股指期货 / 期权交割', '每月第三个周五（遇节假日顺延）', '规则', 1)
        add(dt.date(y, m, _cal.monthrange(y, m)[1]), '官方 PMI（统计局）', '惯例为每月最后一天 9:30', '惯例', 2)
        add(dt.date(y, m, 9), 'CPI / PPI（统计局）', '惯例为每月 9–10 日，以统计局发布日程为准', '惯例', 2)
        add(dt.date(y, m, 12), '金融数据（M2 / 社融）', '惯例为每月 10–15 日，无固定日', '惯例', 2)
        add(_next_workday(dt.date(y, m, 15) if m not in (1, 4, 7, 10) else dt.date(y, m, 17)), '月度经济数据' + ('（含上季度 GDP）' if m in (1, 4, 7, 10) else ''),
            '惯例为月中，以统计局发布日程为准', '惯例', 3 if m in (1, 4, 7, 10) else 2)
        fr = [d for wk in _cal.Calendar().monthdatescalendar(y, m) for d in wk if d.weekday() == 4 and d.month == m]
        nf = fr[1] if fr[0].day == 1 and m == 1 else fr[0]
        add(nf, '美国非农就业', '惯例为每月第一个周五（美东 8:30）', '惯例', 2)
        if m in (6, 12): add(_next_workday(fr[1] + dt.timedelta(days=3)), '中证 / 上证指数定期调样生效', '6 月、12 月第二个周五的下一交易日', '规则', 1)
        if m in (4, 7): add(dt.date(y, m, 28), '中央政治局会议（经济议题）', '惯例在 4 月、7 月下旬，日期不固定', '惯例', 3)
        if m == 12:
            add(dt.date(y, 12, 8), '中央政治局会议（部署明年经济工作）', '惯例在 12 月上旬', '惯例', 3)
            add(dt.date(y, 12, 12), '中央经济工作会议', '惯例在 12 月中旬，定明年政策基调', '惯例', 3)
        if m == 3: add(dt.date(y, 3, 5), '全国两会开幕', '惯例为 3 月 5 日，政府工作报告定增长目标', '惯例', 3)
        if m == 1: add(dt.date(y, 1, 31), '年度业绩预告披露截止', '符合条件的公司须在 1 月 31 日前预告', '规则', 2)
        if m == 4: add(dt.date(y, 4, 30), '年报与一季报披露截止', '4 月 30 日', '规则', 2)
        if m == 8: add(dt.date(y, 8, 31), '半年报披露截止', '8 月 31 日', '规则', 2)
        if m == 10: add(dt.date(y, 10, 31), '三季报披露截止', '10 月 31 日', '规则', 2)
        if m == 1: add(dt.date(y, 1, 1), '元旦休市', 'A 股休市', '规则', 1)
    for e in manual or []:
        try: add(D(e['d']), e['k'], e.get('note', ''), '手工', 3, e.get('scope', '全部'))
        except Exception: pass
    ev.sort(key=lambda e: (e['d'], -e['imp']))
    return ev


def quadrant(cm):
    """信用 × 货币象限（只描述当前处在哪一格，不给历史胜率：每格独立样本只有个位数）。
    信用：M1 − M2 剪刀差比 3 个月前收窄（上升）= 信用改善，否则信用收紧。货币：10 年国债收益率 60 个交易日下行 = 货币宽松，否则偏紧"""
    ms = [x for x in ((cm or {}).get('money_supply') or {}).get('history') or [] if x.get('m1_yoy') is not None and x.get('m2_yoy') is not None]
    cg = [x for x in ((cm or {}).get('cgb_yield') or {}).get('history') or [] if x.get('y10') is not None]
    if len(ms) < 4 or len(cg) < 61: return None
    sc0, sc3 = ms[-1]['m1_yoy'] - ms[-1]['m2_yoy'], ms[-4]['m1_yoy'] - ms[-4]['m2_yoy']
    dy = (cg[-1]['y10'] - cg[-61]['y10']) * 100
    credit = '信用改善' if sc0 > sc3 else '信用收紧'; money = '货币宽松' if dy < 0 else '货币偏紧'
    read = {('信用改善', '货币宽松'): '宽信用 + 宽货币：通常认为对权益最友好',
            ('信用改善', '货币偏紧'): '宽信用 + 紧货币：通常对应经济回暖、利率上行',
            ('信用收紧', '货币宽松'): '紧信用 + 宽货币：通常对应流动性充裕但实体融资弱',
            ('信用收紧', '货币偏紧'): '紧信用 + 紧货币：通常认为对权益最不利'}[(credit, money)]
    return dict(k=f'{credit} · {money}', credit=credit, money=money, read=read, m1m2=round(sc0, 2), m1m2_3m=round(sc0 - sc3, 2), m_asof=ms[-1]['month'],
                y10=cg[-1]['y10'], dy10_bp=round(dy), y_asof=cg[-1]['date'],
                note='信用看 M1 − M2 剪刀差与 3 个月前比；货币看 10 年国债收益率 60 个交易日变化。只描述当前所处格子；「通常认为」是市场惯常说法，本页没有做历史检验，每格样本太少，不给胜率')


def build_policy(P, snap, today, cm=None):
    out = {}
    try: out['quad'] = quadrant(cm)
    except Exception: out['quad'] = None
    c = P.get('cnh')
    if c:
        h = c['hist']; v = [x[1] for x in h]; last = v[-1]
        def ago(n): return v[-1 - n] if len(v) > n else None
        o = dict(asof=h[-1][0], last=last, d5=round((last / ago(5) - 1) * 100, 2), d20=round((last / ago(20) - 1) * 100, 2), d60=round((last / ago(60) - 1) * 100, 2),
                 pct1y=_pct_le(v[-250:], last), hist=h[-250:], src=c['src'])
        out['cnh'] = o
    try: manual = json.load(open(os.path.join(ROOT, 'events.json'), encoding='utf-8'))
    except Exception: manual = []
    out['cal'] = calendar(today, snap.get('macro') or {}, manual)
    soon = [e for e in out['cal'] if e['imp'] >= 3 and (D(e['d']) - today).days <= 7]
    parts = []
    tone, tag = 'neutral', '平稳'
    if out.get('cnh'):
        o = out['cnh']; parts.append(f"离岸人民币 {o['last']:.4f}，20 日 {o['d20']:+.2f}%（{'贬值' if o['d20'] > 0 else '升值'}）")
        if o['d20'] >= 1: tone, tag = 'warn', '汇率承压'
        elif o['d20'] <= -1: tone, tag = 'up', '汇率走强'
    if soon:
        parts.append('7 天内重要事件：' + '、'.join(f"{e['d'][5:].replace('-', '/')} {e['k']}" for e in soon[:3]))
        if tone == 'neutral': tone, tag = 'warn', '事件窗口'
    if out.get('quad'): parts.append(f"宏观象限：{out['quad']['k']}")
    head = parts[0] if parts else '近期无重要事件'
    out['judge'] = dict(tone=tone, tag=tag, head=head, why='；'.join(parts) + '。人民币贬值通常对应外资流出压力，对上证权重股影响大于科创50。日历里「惯例」日期可能差 1–3 天。')
    return out


# ---------------- 周报 ----------------
def weekly(date, L, closes, flows, policy, earn, version=None):
    d0 = D(date); mon = d0 - dt.timedelta(days=d0.weekday())
    ws = mon.isoformat()
    W = dict(start=ws, end=date, label=f'{mon:%m/%d}–{d0:%m/%d}', idx={}, lines=[])
    for c, nm in (('000001', '上证指数'), ('000688', '科创50')):
        cl = closes.get(c) or []
        prev = [x for x in cl if x[0] < ws]; cur = [x for x in cl if ws <= x[0] <= date]
        if prev and cur:
            p0 = prev[-1][1]; hi = max(x[1] for x in cur); lo = min(x[1] for x in cur)
            W['idx'][c] = dict(name=nm, close=cur[-1][1], ret=round((cur[-1][1] / p0 - 1) * 100, 2), hi=hi, lo=lo, days=len(cur))
    st = [e for e in L.get('stance', []) if ws <= e['date'] <= date and e.get('src') == '当日生成']
    W['stance'] = [dict(date=e['date'], title=e['title'], posture=e.get('posture'), verdict=e.get('verdict')) for e in st]
    rs = [e for e in L.get('rside', []) if ws <= e['date'] <= date]
    W['rside'] = {}
    for c in ('000001', '000688'):
        x = [e for e in rs if e['code'] == c]
        if x: W['rside'][c] = dict(first=x[0]['pos'], last=x[-1]['pos'], q=x[-1].get('q'), mode=x[-1].get('mode'))
    th = [e for e in L.get('theme', []) if e.get('H') == 5 and ws <= e['date'] <= date]
    if th: W['theme'] = dict(first=th[0]['top5'], last=th[-1]['top5'], new=[n for n in th[-1]['top5'] if n not in th[0]['top5']])
    from review import model_rows
    idx = [e for e in model_rows(L, version) if ws <= (e.get('due') or '') <= date]
    if idx: W['settled'] = dict(n=len(idx), hit80=sum(1 for e in idx if e.get('hit80')))
    W['events'] = [e for e in (policy or {}).get('cal', []) if date < e['d'] <= (d0 + dt.timedelta(days=9)).isoformat() and e['imp'] >= 2][:6]
    # 文字版
    L1 = '；'.join(f"{v['name']} {v['ret']:+.2f}%（收 {v['close']:.2f}）" for v in W['idx'].values())
    W['lines'].append(f"本周（{W['label']}，{max([v['days'] for v in W['idx'].values()] or [0])} 个交易日）：{L1}")
    if W['stance']:
        v = [e['verdict'] for e in W['stance'] if e.get('verdict')]
        W['lines'].append(f"立场：{'、'.join(dict.fromkeys(e['title'] for e in W['stance']))}" + (f"；已检验 {len(v)} 次：对 {v.count('对')} · 错 {v.count('错')} · 中性 {v.count('中性')}" if v else ''))
    if W['rside']:
        lab = {0: '空仓', 0.5: '半仓', 1.0: '满仓'}
        W['lines'].append('右侧：' + '；'.join(f"{'上证' if c == '000001' else '科创50'} {'固定持有' if x['mode'] == 'hold' else lab.get(x['first'], x['first']) + ' → ' + lab.get(x['last'], x['last'])}" for c, x in W['rside'].items()))
    if W.get('theme'): W['lines'].append(f"主线前 5：{'、'.join(W['theme']['last'])}" + (f"（本周新进：{'、'.join(W['theme']['new'])}）" if W['theme']['new'] else '（与周初相同）'))
    fl = []
    if flows.get('etf'):
        for g in flows['etf']['groups'][:2]:
            if g.get('d5') is not None: fl.append(f"{g['name'].split('（')[0]} ETF 5 日 {g['d5'] / 1e8:+.1f} 亿")
    if flows.get('margin') and flows['margin'].get('d5') is not None: fl.append(f"两融 5 日 {flows['margin']['d5'] / 1e8:+.0f} 亿")
    if flows.get('turnover'): t = flows['turnover']; fl.append(f"全 A 5 日均成交 {t['avg5'] / 1e8:,.0f} 亿（20 日均 {t['avg20'] / 1e8:,.0f} 亿）")
    if fl: W['lines'].append('资金：' + '；'.join(fl))
    if earn and earn.get('judge'): W['lines'].append('盈利：' + earn['judge']['head'])
    if W.get('settled'): W['lines'].append(f"本周到期的区间预测 {W['settled']['n']} 条，80% 区间命中 {W['settled']['hit80']} 条")
    if W['events']: W['lines'].append('下周看点：' + '；'.join(f"{e['d'][5:].replace('-', '/')} {e['k']}" + ('（惯例日期）' if e['src'] == '惯例' else '') for e in W['events']))
    return W


def build(raw, snap, FC, L, S, closes):
    P = raw.get('pro') or {}
    today = D(snap['date'])
    out = dict(err=P.get('err') or {})
    for k, fn in (('flows', lambda: build_flows(P, snap)), ('earn', lambda: build_earn(P, FC, S)), ('policy', lambda: build_policy(P, snap, today, (raw.get('val') or {}).get('cn_macro')))):
        try: out[k] = fn()
        except Exception as e: out[k] = None; out['err'][k] = f'整理失败：{str(e)[:100]}'
    if P.get('cons'): out['cons_raw'] = P['cons']['groups']     # 只用于存档（history.json），不进页面
    try: out['weekly'] = weekly(snap['date'], L, closes, out.get('flows') or {}, out.get('policy') or {}, out.get('earn') or {}, FC.get('model_ver'))
    except Exception as e: out['weekly'] = None; out['err']['weekly'] = str(e)[:100]
    return out


def slim(pro):
    """存进 history.json 的每日读数，为以后检验「资金 / 基差 / 汇率 → 次日」积累样本"""
    f = (pro or {}).get('flows') or {}; p = (pro or {}).get('policy') or {}
    o = {}
    if f.get('etf'): o['etf'] = {g['name'].split('（')[0]: dict(d1=g.get('d1'), d5=g.get('d5'), shares=g.get('shares')) for g in f['etf']['groups']}
    if f.get('margin'): o['margin'] = {k: f['margin'].get(k) for k in ('asof', 'bal', 'ratio', 'buy_share')}
    if f.get('turnover'): o['turnover'] = {k: f['turnover'].get(k) for k in ('asof', 'last', 'pct1y')}
    if f.get('basis'): o['basis'] = {r['p']: dict(ref=r['ref'], ann=r['ann']) for r in f['basis']['rows']}
    if f.get('crowd'): o['crowd'] = f['crowd'].get('top5_share')
    if f.get('micro'): o['micro'] = {k: f['micro'].get(k) for k in ('median_pct', 'limit_up', 'limit_down', 'big_up', 'big_down', 'top5pct_amt_share')}
    if p.get('cnh'): o['cnh'] = p['cnh']['last']
    if (pro or {}).get('cons_raw'): o['cons'] = pro['cons_raw']
    if p.get('quad'): o['quad'] = p['quad'].get('k')
    return o
