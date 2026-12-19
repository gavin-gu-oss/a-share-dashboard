"""数据层：全部来自云端可访问的公开接口（新浪财经、腾讯行情、美国财政部、中证指数官网、东方财富数据中心、中国货币网、上交所），
2026-11-05 起不再依赖 A 股指数监测站。
输出与页面约定的 compact 快照同构：gen/date/status/order/idx/k/breadth/sectors/gm/macro/events/dq"""
import json, os, subprocess, time, datetime as dt, re
import numpy as np

UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'
CST = dt.timezone(dt.timedelta(hours=8))
ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = []   # 数据源状态

def get(url, enc='utf-8', tries=3, referer='https://finance.sina.com.cn'):
    last = ''
    for i in range(tries):
        p = subprocess.run(['curl', '-sS', '-m', '40', '-A', UA, '-H', f'Referer: {referer}', url], capture_output=True)
        if p.returncode == 0 and p.stdout.strip():
            return p.stdout.decode(enc, errors='replace')
        last = p.stderr.decode(errors='replace').strip(); time.sleep(1.5 * (i + 1))
    raise RuntimeError(f'取数失败 {url[:100]} … {last}')

# ---------- 日线 ----------
def kline(sym, n=2000):
    d = json.loads(get(f'https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol={sym}&scale=240&ma=no&datalen={n}'))
    return [(r['day'], float(r['open']), float(r['close']), float(r['high']), float(r['low']), float(r['volume'])) for r in d]   # 日期 开 收 高 低 量（股）

# ---------- 实时行情 ----------
def hq(codes):
    out = {}
    for i in range(0, len(codes), 60):
        txt = get('https://hq.sinajs.cn/list=' + ','.join(codes[i:i + 60]), enc='gbk')
        for m in re.finditer(r'var hq_str_(\S+?)="(.*?)";', txt):
            out[m.group(1)] = m.group(2).split(',')
    return out

def node_all(node):
    rows, page = [], 1
    while True:
        d = json.loads(get(f'https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeData?page={page}&num=100&sort=symbol&asc=1&node={node}') or '[]')
        if not d: break
        rows += d; page += 1
        if len(d) < 100 or page > 80: break
        time.sleep(0.25)
    return rows

def breadth_of(rows):
    ch = [float(r.get('changepercent') or 0) for r in rows if float(r.get('trade') or 0) > 0]   # 去掉停牌（成交价 0）
    adv = sum(c > 0 for c in ch); dec = sum(c < 0 for c in ch); unch = sum(c == 0 for c in ch)
    return dict(advancers=adv, decliners=dec, unchanged=unch, breadth_total=adv + dec + unch)

# ---------- 技术指标（与原监测站同口径） ----------
def micro(rows):
    """2026-12-18a 全 A 微观情绪（与涨跌家数同一批新浪逐只行情，零额外请求）：中位数涨跌幅、涨停 / 跌停家数、大涨 / 大跌（±5%）家数、
    成交额前 5% 个股占全部成交额之比（头部集中度）。涨跌停按昨收 ×（1 ± 幅度）四舍五入到分判断：科创板 / 创业板 20%，ST 5%，其余 10%；N / C 开头的新股不计"""
    ch, up, dn, amt = [], 0, 0, []
    for r in rows:
        try: px, pc = float(r.get('trade') or 0), float(r.get('settlement') or 0)
        except ValueError: continue
        if px <= 0 or pc <= 0: continue
        ch.append(px / pc - 1); amt.append(float(r.get('amount') or 0))
        nm, sym = r.get('name') or '', r.get('symbol') or ''
        if nm[:1] in ('N', 'C'): continue
        lim = 0.05 if 'ST' in nm else 0.20 if sym.startswith(('sh688', 'sh689', 'sz300', 'sz301')) else 0.10
        if px >= round(pc * (1 + lim) + 1e-9, 2) - 0.001: up += 1
        elif px <= round(pc * (1 - lim) + 1e-9, 2) + 0.001: dn += 1
    if not ch: return None
    a = sorted(amt, reverse=True); k = max(1, len(a) // 20)
    return dict(n=len(ch), median_pct=round(float(np.median(ch)) * 100, 2), limit_up=up, limit_down=dn,
                big_up=sum(x >= 0.05 for x in ch), big_down=sum(x <= -0.05 for x in ch), top5pct_amt_share=round(sum(a[:k]) / sum(a) * 100, 1) if sum(a) else None)


def sma_cn(x, n, m=1):
    y = np.empty(len(x)); y[0] = x[0]
    for i in range(1, len(x)): y[i] = (m * x[i] + (n - m) * y[i - 1]) / n
    return y

def ema(x, n):
    k = 2 / (n + 1); y = np.empty(len(x)); y[0] = x[0]
    for i in range(1, len(x)): y[i] = x[i] * k + y[i - 1] * (1 - k)
    return y

def technical(rows):
    d = [r[0] for r in rows]; c = np.array([r[2] for r in rows]); h = np.array([r[3] for r in rows]); l = np.array([r[4] for r in rows]); v = np.array([r[5] for r in rows]) / 100
    ma = {n: float(c[-n:].mean()) for n in (5, 10, 20, 60)}
    dif = ema(c, 12) - ema(c, 26); dea = ema(dif, 9); hist = 2 * (dif - dea)
    cross = 'golden_cross' if dif[-1] > dea[-1] and dif[-2] <= dea[-2] else 'death_cross' if dif[-1] < dea[-1] and dif[-2] >= dea[-2] else 'none'
    diff = np.diff(c, prepend=c[0]); up = np.maximum(diff, 0); dn = np.abs(diff)
    rsi = {f'rsi{n}': round(float(100 * sma_cn(up, n)[-1] / max(1e-9, sma_cn(dn, n)[-1])), 2) for n in (6, 12, 24)}
    rsi['state'] = 'oversold' if rsi['rsi6'] < 20 else 'overbought' if rsi['rsi6'] > 80 else 'neutral'
    llv = np.array([l[max(0, i - 8):i + 1].min() for i in range(len(c))]); hhv = np.array([h[max(0, i - 8):i + 1].max() for i in range(len(c))])
    rsv = (c - llv) / np.where(hhv - llv == 0, 1, hhv - llv) * 100
    K = sma_cn(rsv, 3); D = sma_cn(K, 3); J = 3 * K - 2 * D
    kcross = 'golden_cross' if K[-1] > D[-1] and K[-2] <= D[-2] else 'death_cross' if K[-1] < D[-1] and K[-2] >= D[-2] else 'none'
    mid = c[-20:].mean(); sd = c[-20:].std(ddof=1); up_, lo_ = mid + 2 * sd, mid - 2 * sd   # 样本标准差，与东财一致
    arr = 'bullish_alignment' if ma[5] > ma[10] > ma[20] > ma[60] else 'bearish_alignment' if ma[5] < ma[10] < ma[20] < ma[60] else 'mixed'
    score = (1 if c[-1] > ma[20] else -1) + (1 if dif[-1] > dea[-1] else -1)
    return dict(asof=d[-1], close=float(c[-1]),
                macd=dict(dif=round(float(dif[-1]), 3), dea=round(float(dea[-1]), 3), hist=round(float(hist[-1]), 3), cross=cross, hist_positive=bool(hist[-1] > 0)),
                rsi=rsi, kdj=dict(k=round(float(K[-1]), 2), d=round(float(D[-1]), 2), j=round(float(J[-1]), 2), cross=kcross),
                boll=dict(upper=round(float(up_), 3), mid=round(float(mid), 3), lower=round(float(lo_), 3),
                          position='above' if c[-1] > up_ else 'below' if c[-1] < lo_ else 'inside', bandwidth_pct=round(float((up_ - lo_) / mid * 100), 2)),
                ma=dict(ma5=round(ma[5], 3), ma10=round(ma[10], 3), ma20=round(ma[20], 3), ma60=round(ma[60], 3), arrangement=arr),
                volume=dict(vol_ma5=float(v[-5:].mean()), vol_ma10=float(v[-10:].mean())),
                bias='bullish' if score >= 2 else 'bearish' if score <= -2 else 'slightly_bearish' if score < 0 else 'slightly_bullish', bias_score=score)

# ---------- 汇总 ----------
IDX = [('000001', 'sh000001', '上证指数', '沪市主板', 'core', '沪市全部 A 股', 'sh_a'),
       ('000688', 'sh000688', '科创50', '科创板', 'core', '科创 50 成分股', None),
       ('399001', 'sz399001', '深证成指', '深市', 'extended', '深市全部 A 股', 'sz_a'),
       ('399006', 'sz399006', '创业板指', '创业板', 'extended', '创业板全部 A 股', 'cyb')]
TECH_WORDS = ['芯片', '半导体', '人工智能', '算力', '光模块', 'CPO', '存储', '机器人', 'AI', '数据中心', '云计算', '5G', '信创', '软件', '消费电子', 'PCB', '封装', '光通信', '液冷', '服务器']

def kc50_codes():
    txt = get('https://vip.stock.finance.sina.com.cn/corp/go.php/vII_NewestComponent/indexid/000688.phtml', enc='gbk')
    return sorted(set(re.findall(r'\b(68[89]\d{3})\b', txt)))

def sector_flows():
    def board(fenlei, num=100):
        d = json.loads(get(f'https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/MoneyFlow.ssl_bkzj_bk?page=1&num={num}&sort=netamount&asc=0&fenlei={fenlei}'))
        return [dict(code=r['category'], name=r['name'], change_pct=round(float(r['avg_changeratio']) * 100, 2), amount_cny=float(r['inamount']) + float(r['outamount']),
                     main_net_inflow_cny=float(r['netamount']), main_net_ratio_pct=round(float(r['ratioamount']) * 100, 2)) for r in d]
    ind = board(0); con = board(1, 300)
    ind.sort(key=lambda r: -r['main_net_inflow_cny'])
    tech = [r for r in con if any(w in r['name'] for w in TECH_WORDS)]
    tech = sorted(tech, key=lambda r: -abs(r['main_net_inflow_cny']))[:12]
    amt = sorted(ind, key=lambda r: -r['amount_cny']); tot = sum(r['amount_cny'] for r in ind)
    crowd = dict(top5_share=round(sum(r['amount_cny'] for r in amt[:5]) / tot * 100, 1), top5=[dict(name=r['name'], share=round(r['amount_cny'] / tot * 100, 1)) for r in amt[:5]],
                 n=len(ind), note='前 5 个行业成交额占新浪全部行业成交额之比') if tot else None
    return dict(universe='sina_industry', universe_label='新浪行业资金流（流入 − 流出）', industry_count=len(ind), crowd=crowd,
                inflow_count=sum(r['main_net_inflow_cny'] > 0 for r in ind), outflow_count=sum(r['main_net_inflow_cny'] < 0 for r in ind),
                regime='mixed', top_inflow=ind[:5], top_outflow=ind[::-1][:5], unit='CNY', note='新浪板块资金：净流入 = 流入 − 流出（非超大单 + 大单口径）', concept_watch=tech)

def market_missing(g):
    g = g or {}
    def valid(a):
        return isinstance(a, dict) and all(isinstance(a.get(k), (float, int)) and np.isfinite(a[k])
                                           for k in ('last', 'change_pct')) and a['last'] > 0
    missing = [] if valid(g.get('vix')) else ['VIX']
    for k, n, label in [('APAC',3,'亚太指数'), ('US',3,'美股指数'), ('EU',3,'欧洲指数'), ('FX',1,'美元指数')]:
        if sum(valid(a) for a in ((g.get('groups') or {}).get(k) or [])) < n:
            missing.append(label)
    for k, label in [('sox','费城半导体'), ('hstech','恒生科技')]:
        if not valid(g.get(k)): missing.append(label)
    return missing


def global_markets():
    q = hq(['rt_hkHSTECH', 'gb_$dji', 'gb_$ixic', 'gb_$inx', 'gb_$sox', 'gb_sox', 'b_NKY', 'b_KOSPI', 'b_HSI', 'b_DAX', 'b_CAC', 'b_FTSE', 'DINIW', 'znb_VIX',
            'hf_CL', 'hf_OIL', 'hf_XAU', 'hf_XAG', 'hf_CAD', 'hf_GC', 'hf_HG', 'fx_susdcny', 'fx_susdcnh', 'fx_susdjpy', 'fx_seurusd', 'fx_sgbpusd',
            'gb_aapl', 'gb_msft', 'gb_nvda', 'gb_googl', 'gb_amzn', 'gb_meta', 'gb_tsla', 'gb_avgo', 'gb_tsm'])
    def f(x):
        try:
            n = float(x)
            return n if np.isfinite(n) else None
        except (ValueError, TypeError):
            return None
    def us(code, name):   # gb_：名称, 现价, 涨跌幅%, 时间, 涨跌额
        a = q.get(code); return None if not a or len(a) < 5 else dict(name=name, region='US', last=f(a[1]), change=f(a[4]), change_pct=f(a[2]))
    def bx(code, name, reg):   # b_：名称, 现价, 涨跌额, 涨跌幅%
        a = q.get(code); return None if not a or len(a) < 4 else dict(name=name, region=reg, last=f(a[1]), change=f(a[2]), change_pct=f(a[3]))
    def hf(code, name, unit):   # hf_：现价, , 买, 卖, 高, 低, 时间, 昨收
        a = q.get(code)
        if not a or len(a) < 8: return None
        last, prev = f(a[0]), f(a[7])
        if last is None or not prev: return None
        return dict(name=name, last=last, prev_close=prev, change=last - prev, change_pct=round((last / prev - 1) * 100, 2), unit=unit, asof=a[12] if len(a) > 12 else None)
    def fx(code, pair, name):   # fx_：时间, 买, 卖, 昨收, 点差, 开, 高, 低, 现价
        a = q.get(code)
        if not a or len(a) < 9: return None
        last, prev = f(a[8]), f(a[3])
        if last is None or not prev: return None
        return dict(pair=pair, name=name, last=last, prev_close=prev, change=last - prev, change_pct=round((last / prev - 1) * 100, 4))
    US = [x for x in (us('gb_$dji', '道琼斯工业指数'), us('gb_$ixic', '纳斯达克综合指数'), us('gb_$inx', '标普500')) if x]
    sox = us('gb_$sox', '费城半导体指数') or us('gb_sox', '费城半导体指数')   # 不进分组，避免改变外围风险分的口径
    if sox: sox.update(symbol='SOX', source='新浪财经')
    AP = [x for x in (bx('b_NKY', '日经225', 'APAC'), bx('b_KOSPI', '韩国KOSPI', 'APAC'), bx('b_HSI', '恒生指数', 'APAC')) if x]
    EU = [x for x in (bx('b_DAX', '德国DAX30', 'EU'), bx('b_CAC', '法国CAC40', 'EU'), bx('b_FTSE', '英国富时100', 'EU')) if x]
    a = q.get('DINIW'); dxy = dict(name='美元指数', region='FX', last=f(a[1]), change=f(a[1]) - f(a[3]), change_pct=round((f(a[1]) / f(a[3]) - 1) * 100, 2)) if a and len(a) > 3 and f(a[1]) and f(a[3]) else None
    a = q.get('znb_VIX'); vix = dict(name='VIX恐慌指数', last=f(a[1]), change=f(a[2]), change_pct=f(a[3]), high=None, low=None, asof=f'{a[6]} {a[7]}' if len(a) > 7 else None) if a and len(a) >= 4 else None
    com = [x for x in (hf('hf_CL', 'WTI原油', 'USD/桶'), hf('hf_OIL', '布伦特原油', 'USD/桶'), hf('hf_XAU', '伦敦金现(XAU)', 'USD/盎司'), hf('hf_XAG', '伦敦银现(XAG)', 'USD/盎司'), hf('hf_CAD', 'LME铜', 'USD/吨')) if x]
    fxl = [x for x in (fx('fx_susdcny', 'USDCNY', '在岸人民币'), fx('fx_susdcnh', 'USDCNH', '离岸人民币'), fx('fx_susdjpy', 'USDJPY', '美元/日元'), fx('fx_seurusd', 'EURUSD', '欧元/美元'), fx('fx_sgbpusd', 'GBPUSD', '英镑/美元')) if x]
    mega = []
    for code, tk, nm in (('gb_aapl', 'AAPL', '苹果'), ('gb_msft', 'MSFT', '微软'), ('gb_nvda', 'NVDA', '英伟达'), ('gb_googl', 'GOOGL', '谷歌'), ('gb_amzn', 'AMZN', '亚马逊'),
                         ('gb_meta', 'META', 'Meta'), ('gb_tsla', 'TSLA', '特斯拉'), ('gb_avgo', 'AVGO', '博通'), ('gb_tsm', 'TSM', '台积电ADR')):
        a = q.get(code)
        if a and len(a) > 4 and a[1]: mega.append(dict(ticker=tk, name=nm, last=f(a[1]), change_pct=f(a[2]), change=f(a[4])))
    gc = hf('hf_GC', 'COMEX黄金', 'USD/盎司'); hg = hf('hf_HG', 'COMEX铜', 'USc/磅')
    groups = dict(US=US, APAC=AP, EU=EU, FX=[dxy] if dxy else [], CMD=[dict(name=x['name'], region='CMD', last=x['last'], change=x['change'], change_pct=x['change_pct']) for x in (gc, hg) if x])
    a = q.get('rt_hkHSTECH')   # rt_hk：代码, 名称, 开, 昨收, 高, 低, 现价, 涨跌额, 涨跌幅%, …, 日期, 时间
    hst = dict(name='恒生科技指数', symbol='HSTECH', region='APAC', last=f(a[6]), change=f(a[7]), change_pct=f(a[8]), asof=f'{a[17]} {a[18]}' if len(a) > 18 else None, source='新浪财经') if a and len(a) > 8 and a[6] else None
    def valid(r):
        return r and (r.get('last') or 0) > 0 and r.get('change_pct') is not None
    for k, rows in groups.items():
        rows[:] = [r for r in rows if valid(r)]
    mega, com, fxl = ([r for r in rows if valid(r)] for rows in (mega, com, fxl))
    vix, sox, hst = (r if valid(r) else None for r in (vix, sox, hst))
    return dict(indices=US + AP + EU + groups['FX'] + groups['CMD'], groups=groups, us_megacap=mega, commodities=com, fx=fxl, vix=vix, sox=sox, hstech=hst)

UST_URL = 'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/{y}/all?type=daily_treasury_yield_curve&field_tdr_date_value={y}&page&_format=csv'

def ust_focus(txts):
    """美债 10 年 / 30 年：最新值、日变动（基点）、近 120 个交易日走势。txts = 财政部年度 CSV 文本（可多年）"""
    rows = {}
    for txt in txts:
        lines = [l for l in txt.strip().splitlines() if l]; hdr = [h.strip('"') for h in lines[0].split(',')]
        for l in lines[1:]:
            r = [x.strip('"') for x in l.split(',')]
            try:
                mo, d_, y = r[0].split('/'); rows[f'{y}-{mo}-{d_}'] = (float(r[hdr.index('10 Yr')]), float(r[hdr.index('30 Yr')]))
            except (ValueError, IndexError): continue
    h = [[d, *rows[d]] for d in sorted(rows)][-121:]
    if len(h) < 2: return None
    a, b = h[-1], h[-2]
    return dict(asof=a[0], y10=a[1], y30=a[2], d10=round((a[1] - b[1]) * 100), d30=round((a[2] - b[2]) * 100), hist=h[-120:], src='美国财政部')

def macro(today):
    base = json.load(open(os.path.join(ROOT, 'macro_base.json')))
    m = base['macro']; ust = None
    try:
        txt = get(UST_URL.format(y=today.year), referer='https://home.treasury.gov/')
        txts = [txt]
        if len([l for l in txt.strip().splitlines() if l]) < 122:     # 年内不足 120 个交易日时补上一年
            try: txts.append(get(UST_URL.format(y=today.year - 1), referer='https://home.treasury.gov/'))
            except Exception: pass
        ust = ust_focus(txts)
        lines = [l for l in txt.strip().splitlines() if l]; hdr = [h.strip('"') for h in lines[0].split(',')]; r1 = lines[1].split(','); r2 = lines[2].split(',')
        g = lambda r, k: float(r[hdr.index(k)])
        mo, d_, y = r1[0].split('/'); asof = f'{y}-{mo}-{d_}'
        curve = {'3M': g(r1, '3 Mo'), '2Y': g(r1, '2 Yr'), '5Y': g(r1, '5 Yr'), '10Y': g(r1, '10 Yr'), '30Y': g(r1, '30 Yr')}
        m['treasury_yields'] = dict(asof=asof, curve_pct=curve, change_10y_bp=round((g(r1, '10 Yr') - g(r2, '10 Yr')) * 100), spread_10y_2y_bp=round((curve['10Y'] - curve['2Y']) * 100),
                                    spread_10y_3m_bp=round((curve['10Y'] - curve['3M']) * 100), inverted_10y_3m=curve['10Y'] < curve['3M'])
        SRC.append(dict(source='美国财政部', used_for='美债收益率曲线、10 年 / 30 年走势', status='ok'))
    except Exception as e:
        SRC.append(dict(source='美国财政部', used_for='美债 10 年 / 30 年收益率', status='未取到')); print('  收益率曲线未更新：', e)
    us_live(m, today)
    cal = m['us_economy']['fomc_calendar']; up = [x for x in cal['all_meetings'] if x['decision_date'] >= today.isoformat()]
    cal['upcoming'] = up[:2]; cal['next'] = up[0]['decision_date'] if up else None
    return m, base.get('events'), ust

# ---------- 美国 / 欧元区宏观（2026-12-16a 起实时取，不再沿用 macro_base 的旧值） ----------
MONTHS = {m: i for i, m in enumerate(['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], 1)}

_BLS = {}
def _bls(series):
    """BLS 公共接口 v1（免注册，每天每 IP 25 次）：4 个序列一次 POST 取回并缓存，返回 {(年, 月): 值}；值为 '-'（当月未发布）的跳过"""
    if series not in _BLS:
        ids = ['CUUR0000SA0', 'CUUR0000SA0L1E', 'LNS14000000', 'CES0000000001']
        p = subprocess.run(['curl', '-sS', '-m', '40', '-A', UA, '-H', 'Content-Type: application/json', '-X', 'POST',
                            '-d', json.dumps({'seriesid': ids}), 'https://api.bls.gov/publicAPI/v1/timeseries/data/'], capture_output=True)
        d = json.loads(p.stdout.decode('utf-8', 'replace') or '{}')
        if d.get('status') != 'REQUEST_SUCCEEDED': raise RuntimeError(f"BLS: {str(d.get('message'))[:100]}")
        for se in d['Results']['series']:
            _BLS[se['seriesID']] = {(int(r['year']), int(r['period'][1:])): float(r['value']) for r in se['data']
                                    if r['period'].startswith('M') and r['period'] != 'M13' and re.fullmatch(r'-?[\d.]+', r['value'] or '')}
    return _BLS[series]

def _yoy(s):
    """按年月精确匹配算同比：最新一个月对去年同月（缺哪个月就不算，不用相邻月份顶替）"""
    for ym in sorted(s, reverse=True):
        base = (ym[0] - 1, ym[1])
        if base in s: return round((s[ym] / s[base] - 1) * 100, 2), f'{ym[0]}-{ym[1]:02d}', f'{base[0]}-{base[1]:02d}', s[ym]
    raise RuntimeError('缺去年同月数据')

def fomc_calendar(years):
    """美联储官网 FOMC 日程：决议日 = 会议最后一天（跨月会议取后一个月）"""
    t = get('https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm', referer='https://www.federalreserve.gov/')
    out = []
    for y in years:
        i = t.find(f'{y} FOMC Meetings')
        if i < 0: continue
        seg = t[i:i + 15000]; j = seg.find('FOMC Meetings', 20); seg = seg[:j] if j > 0 else seg
        for mon, days in re.findall(r'fomc-meeting__month[^>]*>\s*<strong>([A-Za-z/]+)</strong>.*?fomc-meeting__date[^>]*>([^<]+)<', seg, re.S):
            days = days.replace('*', '').strip(); mon_last = mon.split('/')[-1]
            last_day = int(re.findall(r'\d+', days)[-1])
            if mon_last not in MONTHS: continue
            out.append(dict(month=mon, meeting_days=days, decision_date=f'{y}-{MONTHS[mon_last]:02d}-{last_day:02d}'))
    if not out: raise RuntimeError('未解析到 FOMC 日程')
    return out

def us_live(m, today):
    ue = m['us_economy']; pr = m.setdefault('policy_rates', {}); ok = []; miss = []
    def blk(name, fn):
        try: fn(); ok.append(name)
        except Exception as e: miss.append(name); print(f'  {name} 未更新（沿用上期）：', str(e)[:120])
    def ffr():
        r = json.loads(get('https://markets.newyorkfed.org/api/rates/unsecured/effr/last/1.json', referer='https://www.newyorkfed.org/'))['refRates'][0]
        ue['fed_funds'] = dict(effr_pct=r['percentRate'], target_lower_pct=r['targetRateFrom'], target_upper_pct=r['targetRateTo'], effective_date=r['effectiveDate'],
                               volume_usd_bn=r.get('volumeInBillions'), source='Federal Reserve Bank of New York (EFFR)')
        pr.update(fed_target_upper_pct=r['targetRateTo'], fed_target_lower_pct=r['targetRateFrom'], effr_pct=r['percentRate'])
    def cpi():
        v, a, b, idx = _yoy(_bls('CUUR0000SA0')); ue.update(cpi_yoy_pct=v, cpi_asof=a, cpi_base_ym=b, cpi_index=idx)
        v, a, b, _ = _yoy(_bls('CUUR0000SA0L1E')); ue.update(core_cpi_yoy_pct=v, core_cpi_asof=a, core_cpi_base_ym=b)
    def jobs():
        u = _bls('LNS14000000'); k = max(u); ue.update(unemployment_rate_pct=u[k], unemployment_asof=f'{k[0]}-{k[1]:02d}')
        n = _bls('CES0000000001'); k = max(n); pm = (k[0], k[1] - 1) if k[1] > 1 else (k[0] - 1, 12)
        if pm not in n: raise RuntimeError('非农缺上月数据，无法算月增')
        ue.update(nonfarm_payrolls_chg_k=round(n[k] - n[pm]), nonfarm_asof=f'{k[0]}-{k[1]:02d}')
    def ecb():
        rows = [l.split(',') for l in get('https://data-api.ecb.europa.eu/service/data/FM/D.U2.EUR.4F.KR.DFR.LEV?lastNObservations=1&format=csvdata', referer='https://data.ecb.europa.eu/').strip().splitlines()]
        h = rows[0]; r = rows[1]; v = float(r[h.index('OBS_VALUE')])
        ue.update(ecb_deposit_rate_pct=v, ecb_asof=r[h.index('TIME_PERIOD')]); pr['ecb_deposit_pct'] = v
    def cal():
        ue['fomc_calendar'].update(all_meetings=fomc_calendar([today.year, today.year + 1]), year=today.year, source='Federal Reserve FOMC calendar（官网实时解析）')
    for name, fn in (('联邦基金利率', ffr), ('CPI', cpi), ('就业', jobs), ('欧央行利率', ecb), ('FOMC 日程', cal)): blk(name, fn)
    y = m.get('treasury_yields') or {}; two = (y.get('curve_pct') or {}).get('2Y'); up = pr.get('fed_target_upper_pct')
    if two is not None and up is not None:
        m.setdefault('two_year_spread', {}).update(two_year_yield_pct=two, fed_target_upper_pct=up, spread_2y_minus_target_bp=round((two - up) * 100))
    ue['source'] = '纽约联储 EFFR API · BLS 公共接口 v1（同比按年月精确匹配）· ECB 数据 API · 美联储官网 FOMC 日程'
    SRC.append(dict(source='纽约联储 / BLS / ECB / 美联储官网', used_for='政策利率、CPI、就业、欧央行利率、FOMC 日程',
                    status='ok' if not miss else ('部分沿用上期：' + '、'.join(miss))))

def k60_sina(sym, n=1000):
    d = json.loads(get(f'https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol={sym}&scale=60&ma=no&datalen={n}'))
    return [(r['day'], float(r['open']), float(r['close']), float(r['high']), float(r['low']), float(r['volume'])) for r in d]

def fetch_all(today):
    raw = {}
    # 历史日线：指数全历史（新浪最多 2000 根）
    raw['sh'] = kline('sh000001'); raw['kc'] = [r for r in kline('sh000688') if r[0] >= '2020-07-23']; raw['cyb'] = kline('sz399006', 300)
    raw['k_extra'] = {'399001': kline('sz399001', 300)}
    # 60 分钟线：新浪
    raw['k60'], raw['k60_src'] = {}, {}
    for code, sym in (('000001', 'sh000001'), ('000688', 'sh000688')):
        try: raw['k60'][code], raw['k60_src'][code] = k60_sina(sym), '新浪 60 分钟'
        except Exception as e: print('  60 分钟线不可用：', code, e)
    SRC.append(dict(source='60 分钟线', used_for='多周期读数、60 分钟背离', status='ok（' + '、'.join(sorted(set(raw['k60_src'].values()))) + '）' if raw['k60'] else '不可用'))
    SRC.append(dict(source='新浪财经 · 日线', used_for='指数日 K', status='ok'))
    # 实时快照
    q = hq([x[1] for x in IDX])
    snap = dict(order=[x[0] for x in IDX], idx={}, k={})
    hist = {'000001': raw['sh'], '000688': raw['kc'], '399006': raw['cyb'], **raw['k_extra']}
    bre, nodes = {}, {}
    for code, sym, name, board, tier, scope, node in IDX:
        a = q[sym]; last, prev = float(a[3]), float(a[2])
        if node:
            nodes[code] = node_all(node); bre[code] = breadth_of(nodes[code])
        else:
            # 2026-12-18b：科创50 成分涨跌优先用沪市节点里同一批行情（与全 A 宽度同源）；节点没有时才单独取实时行情。
            # 午夜后新浪实时行情的现价会清零，单独取会得到 0 家，所以 0 家时记为缺失（None），不当作真实的 0
            kcs = set(kc50_codes()); rows = [r for r in nodes.get('000001', []) if (r.get('code') or '') in kcs]
            if len(rows) >= 40:
                b = breadth_of(rows)
            else:
                cq = hq(['sh' + c for c in kcs])
                ch = [float(v[3]) / float(v[2]) - 1 for v in cq.values() if len(v) > 3 and float(v[3] or 0) > 0 and float(v[2] or 0) > 0]
                b = dict(advancers=sum(x > 0 for x in ch), decliners=sum(x < 0 for x in ch), unchanged=sum(x == 0 for x in ch), breadth_total=len(ch))
            bre[code] = b if b['breadth_total'] >= 40 else dict(advancers=None, decliners=None, unchanged=None, breadth_total=0)
        quote = dict(last=round(last, 2), prev_close=round(prev, 2), change=round(last - prev, 2), change_pct=round((last / prev - 1) * 100, 2),
                     open=round(float(a[1]), 2), high=round(float(a[4]), 2), low=round(float(a[5]), 2), volume_hand=float(a[8]), amount_cny=float(a[9]), **bre[code])
        rows = hist[code]
        snap['idx'][code] = dict(name=name, board=board, tier=tier, scope=scope, q=quote, t=technical(rows))
        if code in ('000001', '000688', '399006', '399001'):
            snap['k'][code] = [[r[0], round(r[1], 2), round(r[3], 2), round(r[4], 2), round(r[2], 2), round(r[5] / 1e6)] for r in rows[-250:]]
    SRC.append(dict(source='新浪财经 · 实时行情', used_for='指数快照、科创50 成分股、涨跌家数', status='ok'))
    sh_b, sz_b = bre['000001'], bre['399001']
    snap['breadth'] = dict(shanghai=dict(sh_b, scope='沪市全部 A 股'), shenzhen=dict(sz_b, scope='深市全部 A 股'),
                           total=dict(advancers=sh_b['advancers'] + sz_b['advancers'], decliners=sh_b['decliners'] + sz_b['decliners'], unchanged=sh_b['unchanged'] + sz_b['unchanged']),
                           note='涨跌家数按新浪节点逐只统计，剔除停牌；沪市含科创板，深市含创业板')
    try: snap['breadth']['micro'] = micro(nodes.get('000001', []) + nodes.get('399001', []))
    except Exception as e: print('  微观情绪未算出：', e)
    try:
        snap['sectors'] = sector_flows(); SRC.append(dict(source='新浪财经 · 板块资金', used_for='行业与概念资金流', status='ok'))
    except Exception as e:
        raise RuntimeError(f'板块资金取数失败：{e}')
    try:
        snap['gm'] = global_markets()
    except Exception as err:
        snap['gm'] = {}
        print('外盘请求异常', type(err).__name__)
    missing = market_missing(snap['gm'])
    SRC.append(dict(source='新浪财经 · 外盘', used_for='美股 / 亚太 / 欧洲 / 汇率 / 商品 / VIX',
                    status='缺失 ' + '、'.join(missing) if missing else 'ok'))
    snap['macro'], snap['events'], snap['ust'] = macro(today)
    date = raw['sh'][-1][0]; now = dt.datetime.now(CST)
    closed = date < now.date().isoformat() or now.time() >= dt.time(15, 5)
    snap.update(gen=now.isoformat(timespec='seconds'), date=date, status=dict(phase='closed' if closed else 'open', is_trading_day=date == now.date().isoformat(), label='已收盘' if closed else '未收盘'),
                dq=dict(sources=SRC, warnings=[], missing_fields_policy='无法获取的数据为 null，不以 0 或估算值填充'))
    snap['monitor_used'] = False
    import websrc
    try: raw['val'] = websrc.valuation_fetch(date, SRC)
    except Exception as e: raw['val'] = None; SRC.append(dict(source='中证指数官网 · 估值与流动性', used_for='估值', status=f'失败（{e}）'))
    raw['snapshot'] = snap
    return raw
