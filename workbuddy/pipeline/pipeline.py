"""A 股决策台-Gavin Gu · 每日数据任务
用法：python3 pipeline.py [--offline] [--force]
  拉取 → 自检 → 指标与模型 → 台账结算 → 生成单文件页面 out/hk-dashboard.html 与 out/ledger.json
退出码：0 成功；3 今天不是交易日或数据尚未收盘（不发布）；1 失败（不发布）
"""
import json, os, subprocess, sys, datetime as dt, math
import numpy as np
from universe import ETFS, ETFS_V1
import themes as TH
UNIV = TH.UNIV   # v3：主线排名用中证主题指数；v2 / v1 是旧的 ETF 清单，只用于结算旧台账

def legacy_etfs():
    """旧台账（v2 = 37 只 ETF，v1 = 39 只 ETF）里还有未结算的主线预测时，继续抓取对应 ETF 用来结算；不进入主线模型。全部结算后自动停止"""
    try: L = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'work', 'ledger_prev.json'), encoding='utf-8'))
    except Exception: L = {}
    pend = {e.get('univ', 'v1') for e in L.get('theme', []) if e.get('status') == '待结算'}
    out = list(ETFS) if 'v2' in pend else []
    if 'v1' in pend: out += [x for x in ETFS_V1 if x[0] not in {s for s, n, g in out}]
    return out

ROOT = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.join(ROOT, 'work'); OUT = os.path.join(ROOT, 'out'); WEB = os.path.join(ROOT, 'web')
os.makedirs(WORK, exist_ok=True); os.makedirs(OUT, exist_ok=True)
TX = 'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param={sym},day,{beg},{end},{n},qfq'
CST = dt.timezone(dt.timedelta(hours=8))
LOG = []
# 版本区分（2026-11-02c 起；2026-11-02d 改称 Claude 版）：同一套代码跑两处——Claude 定时任务发布到 artifact = Claude 版（默认）；
# WorkBuddy 本地运行并发布到 WorkBuddy 站 = Workbuddy 版（运行时设环境变量 HK_EDITION=workbuddy）。只影响标题与标注，不影响任何计算。
EDITION = 'Workbuddy 版' if os.environ.get('HK_EDITION', '').strip().lower() == 'workbuddy' else 'Claude 版'
APP_NAME = 'A 股决策台-Gavin Gu'
def log(*a):
    s = ' '.join(str(x) for x in a); LOG.append(s); print(s, flush=True)

def get(url, tries=3):
    last = None
    for i in range(tries):
        p = subprocess.run(['curl', '-sS', '-m', '40', '-A', 'Mozilla/5.0', url], capture_output=True, text=True)
        if p.returncode == 0 and p.stdout.strip(): return p.stdout
        last = p.stderr.strip()
    raise RuntimeError(f'取数失败 {url[:90]} … {last}')

def tencent(sym, beg, end, n=640):
    j = json.loads(get(TX.format(sym=sym, beg=beg, end=end, n=n)))
    d = j['data'][sym]; rows = d.get('qfqday') or d.get('day') or []
    return [(r[0], float(r[1]), float(r[2]), float(r[3]), float(r[4]), float(r[5])) for r in rows]   # 日期 开 收 高 低 量

def tencent_range(sym, beg, today):
    out = {}; b = dt.date.fromisoformat(beg)
    while b <= today:
        e = min(today, b + dt.timedelta(days=800))
        for r in tencent(sym, b.isoformat(), e.isoformat()): out[r[0]] = r
        b = e + dt.timedelta(days=1)
    return [out[k] for k in sorted(out)]

# ---------------- 1. 取数 ----------------
def fetch(today):
    import datasource as DS
    raw = DS.fetch_all(today)
    raw['etf'] = {}; raw['etf_src'] = {}; raw['etf_amt'] = {}
    raw['legacy'] = legacy_etfs()
    if raw['legacy']: log(f"  结算旧主线预测（ETF 版台账）：另取 ETF {len(raw['legacy'])} 只，不进模型")
    # 主线指数池：中证主题指数名单（本地配置 theme_list.json）与中证官网全历史日线
    import websrc as W
    tl = ((raw.get('val') or {}).get('theme_list')) or W.theme_list()
    P = TH.pool(tl); rows, fail, full = TH.fetch(W, P)
    if raw.get('val') and raw['val'].get('valuation') is not None:     # 主题指数 PE 分位（本地按中证 peg 全历史计算）
        raw['val']['valuation']['themes'] = {c: st for c, b in full.items() if (st := W.pe_stats(b))}
    raw['theme_pool'], raw['theme'], raw['theme_fail'] = P, rows, fail
    log(f"  主题指数：{len(rows)}/{len(P)} 个取到全历史" + (f"；失败：{'、'.join(fail)}" if fail else ''))
    if len(rows) < len(P) - 4: raise RuntimeError(f'主题指数取数失败过多（{len(fail)} 个：{"、".join(fail[:8])}）')
    # 2026-12-18a 补短板：资金与情绪、盈利、汇率（只作信息，不进仓位规则；任何一块失败只影响该块）
    import pro as PRO
    try:
        PP = PRO.fetch(raw, full, log); bad = PP.get('err') or {}
        lab = dict(etf='上交所 ETF 份额', basis='股指期货基差', turnover='中证全指成交额', cnh='离岸人民币', margin='两融明细', fcst='业绩预告')
        DS.SRC.append(dict(source='上交所 · 新浪 · 中证 · 东方财富（补短板模块）', used_for='ETF 份额估算净申赎、期指年化基差、全 A 成交额分位、两融与融资买入占比、业绩预告、离岸人民币、隐含盈利',
                           status='ok' if not bad else '部分（未取到：' + '、'.join(lab.get(k, k) for k in bad) + '）'))
    except Exception as e:
        raw['pro'] = None; log('  补短板模块取数失败（不影响其余模块）：', e)
    # 执行 ETF 当日涨跌（新浪实时行情，不复权），用于和指数当日涨跌核对
    raw['etf_hq'] = {}
    ecodes = sorted({p['etf']['code'] for p in P if p.get('etf')})
    if ecodes:
        try:
            for k, v in DS.hq(ecodes).items():
                if len(v) > 3 and float(v[2] or 0) > 0 and float(v[3] or 0) > 0: raw['etf_hq'][k] = round((float(v[3]) / float(v[2]) - 1) * 100, 3)
        except Exception as e: log('  执行 ETF 行情不可用：', e)
    for sym, name, grp in raw['legacy']:
        q = s = None
        try: q = tencent_range(sym, '2022-06-01', today)
        except Exception as e: log('  腾讯前复权取数失败', sym, name, e)
        try: s = [r for r in DS.kline(sym, 1300) if r[0] >= '2022-06-01']
        except Exception as e: log('  新浪日线取数失败', sym, name, e)
        # 前复权以最新价为锚，最新收盘应与不复权一致；一致才采用。不一致时（多为接口偶发延迟）重取一次
        same = lambda q: q and s and q[-1][0] == s[-1][0] and abs(q[-1][2] / s[-1][2] - 1) < 0.002
        if s and not same(q):
            try: __import__('time').sleep(2); q = tencent_range(sym, '2022-06-01', today)
            except Exception as e: log('  腾讯前复权重取失败', sym, name, e)
        # 腾讯偶尔缺最新一天：若两源在腾讯最后一天的收盘一致，用新浪补齐其后的日子（其间没有除权）
        if q and s and q[-1][0] < s[-1][0]:
            sd = {x[0]: x for x in s}
            if q[-1][0] in sd and abs(q[-1][2] / sd[q[-1][0]][2] - 1) < 0.002: q = q + [x for x in s if x[0] > q[-1][0]]
        if s: raw['etf_amt'][sym] = [[x[0], round(x[2] * x[5])] for x in s if x[5]]   # 成交额 ≈ 不复权收盘 × 成交量（股）；份额拆分不影响
        if same(q):
            raw['etf'][sym], raw['etf_src'][sym] = q, '腾讯前复权'
        elif q and not s:
            raw['etf'][sym], raw['etf_src'][sym] = q, '腾讯前复权（未核对）'
        else:
            raw['etf'][sym], raw['etf_src'][sym] = (s or []), '新浪不复权 + 拆分折算'
    # 第二来源：腾讯实时行情，用于核对两个核心指数收盘
    try:
        txt = DS.get('https://qt.gtimg.cn/q=sh000001,sh000688', enc='gbk')
        raw['tx_close'] = {m[0]: float(m[1]) for m in __import__('re').findall(r'v_(sh\d{6})="[^~]*~[^~]*~[^~]*~([\d.]+)~', txt)}
    except Exception as e:
        log('  腾讯行情核对源不可用：', e); raw['tx_close'] = {}
    json.dump(raw, open(os.path.join(WORK, 'raw.json'), 'w'), ensure_ascii=False)
    return raw

# ---------------- 2. 整理 + 自检 ----------------
def compact_snapshot(s):
    order = [c for c in s['index_order'] if c != '000680']  # 科创综指不再展示
    out = dict(gen=s['generated_at'], date=s['trade_date'], status=s['market_status'], order=order, idx={}, k={},
               breadth=s['market_breadth'], sectors=s['sectors'], gm=s['global_markets'], macro=s['macro'], events=s.get('events_policy'), dq=s['data_quality'])
    r2 = lambda x: None if x is None else round(x, 2)
    for c in order:
        i = s['indices'][c]
        out['idx'][c] = dict(name=i['name'], board=i['board'], tier=i['tier'], scope=i['breadth_scope'], q=i['quote'], t=i['technical'])
        if c in ('000001', '000688', '399006', '399001'):
            out['k'][c] = [[b['date'], r2(b['open']), r2(b['high']), r2(b['low']), r2(b['close']), round(b['volume'] / 1e4)] for b in i['kline_1y']]
    return out

SPLITS = []   # 本次整理时折算的拆分 / 合并（旧 ETF）
THEME_QA = {}  # 主题指数：最新日期、日历缺口
EXCLUDE = {}   # 当天不参与排名的主题指数（缺当日数据或与执行 ETF 偏离过大）：代码 → 原因

def build_series(raw):
    sh = raw['sh']; cal = [r[0] for r in sh]; ci = {d: i for i, d in enumerate(cal)}
    def align(rows, start=None):
        c = [None] * len(cal); m = {r[0]: r[2] for r in rows}; last = None
        for i, d in enumerate(cal):
            if start and d < start: continue
            if d in m: last = m[d]
            if last is not None: c[i] = last
        return c
    S = {'000001': dict(kind='IDX', name='上证指数', grp='', c=[r[2] for r in sh]),
         '000688': dict(kind='IDX', name='科创50', grp='', c=align(raw['kc']))}
    shc = S['000001']['c']
    SPLITS.clear(); THEME_QA.clear()
    for p in raw.get('theme_pool') or []:
        rows = (raw.get('theme') or {}).get(p['code'])
        if not rows: continue
        c, a, bf, gaps, extra = TH.series(cal, rows)
        THEME_QA[p['code']] = dict(name=p['name'], last=rows[-1][0], gaps=gaps, extra=len(extra), prev=rows[-2][1] if len(rows) > 1 else None, close=rows[-1][1])
        S[p['code']] = dict(kind='MEMBER' if p['member'] else 'ETF', name=p['name'], grp=p['grp'], c=c, a=a, bf=bf)
    for sym, name, grp in raw.get('legacy', []):
        if not raw['etf'].get(sym): continue
        c = align(raw['etf'][sym], '2022-06-01')
        for i in range(1, len(c)):
            if c[i] is None or c[i - 1] is None: continue
            r = c[i] / c[i - 1] - 1
            if abs(r) > 0.35 and abs(shc[i] / shc[i - 1] - 1) < 0.03:
                f = c[i] / c[i - 1]
                for j in range(i):
                    if c[j] is not None: c[j] = c[j] * f
                SPLITS.append(f'{name} {cal[i]} {r:+.0%}')
        am = raw.get('etf_amt', {}).get(sym)
        if not am and str(raw.get('etf_src', {}).get(sym, '')).startswith('新浪'): am = [[x[0], x[2] * x[5]] for x in raw['etf'][sym]]
        a = None
        if am:
            m = {d: v for d, v in am}; a = [m.get(d) if d >= '2022-06-01' else None for d in cal]
        S[sym] = dict(kind='ETF_OLD', name=name, grp=grp, c=c, a=a)   # 旧 ETF 清单：只用于结算旧台账
    json.dump(dict(cal=cal, S=S), open(os.path.join(WORK, 'series.json'), 'w'), ensure_ascii=False)
    return cal, S

def checks(snap, raw, cal, S):
    res = []; ok = True
    d_snap = snap['date']; d_tx = cal[-1]
    res.append(['日期一致', f'快照 {d_snap} / 日线 {d_tx}', d_snap == d_tx])
    for code, key, tx in (('000001', 'sh', 'sh000001'), ('000688', 'kc', 'sh000688')):
        a = snap['idx'][code]['q']['last']; b = raw.get('tx_close', {}).get(tx) or raw[key][-1][2]
        src = '腾讯' if raw.get('tx_close', {}).get(tx) else '新浪日线'
        diff = abs(a / b - 1)
        res.append([f'{snap["idx"][code]["name"]}收盘双源', f'新浪 {a} vs {src} {b}（差 {diff*100:.3f}%）', diff < 0.0005])
    kq = snap['idx']['000688']['q']
    res.append(['科创50 成分涨跌家数', f"涨 {kq.get('advancers')} / 跌 {kq.get('decliners')}（共 {kq.get('breadth_total') or 0} 只）", (kq.get('breadth_total') or 0) >= 40])
    from datasource import market_missing
    missing = market_missing(snap.get('gm'))
    res.append(['外盘数据', '缺失 ' + '、'.join(missing) if missing else '完整', not missing])
    P = raw.get('theme_pool') or []; EXCLUDE.clear()
    for c in raw.get('theme_fail') or []: EXCLUDE[c] = '取数失败'
    miss = [q['name'] for c, q in THEME_QA.items() if q['last'] != d_tx]
    for c, q in THEME_QA.items():
        if q['last'] != d_tx: EXCLUDE[c] = f"缺 {d_tx} 数据（最新 {q['last']}）"
    n_all = len(P)
    res.append(['主题指数当日数据', f'{n_all - len(miss) - len(raw.get("theme_fail") or [])}/{n_all} 个齐全' + (f'；缺：{"、".join(miss[:6])}' if miss else '') + (f'；取数失败：{"、".join(raw["theme_fail"][:6])}' if raw.get('theme_fail') else ''), len(miss) + len(raw.get('theme_fail') or []) <= 4])
    gaps = [f"{q['name']} {len(q['gaps'])} 天" for q in THEME_QA.values() if q['gaps']]
    res.append(['主题指数日历对齐', ('前值填充：' + '、'.join(gaps[:5])) if gaps else '与上证交易日一致' + (f"（剔除非 A 股交易日 {sum(q['extra'] for q in THEME_QA.values())} 行）" if any(q['extra'] for q in THEME_QA.values()) else ''), not gaps])
    jumps = [f"{q['name']} {q['close'] / q['prev'] - 1:+.1%}" for q in THEME_QA.values() if q['prev'] and abs(q['close'] / q['prev'] - 1) > 0.12]
    res.append(['单日跳变（>12%）', '、'.join(jumps) if jumps else '无', not jumps])
    dev, nchk = [], 0
    for p in P:
        q = THEME_QA.get(p['code']); e = p.get('etf')
        if not q or not e or q['last'] != d_tx or not q['prev'] or e['code'] not in raw.get('etf_hq', {}): continue
        nchk += 1; d = (q['close'] / q['prev'] - 1) * 100 - raw['etf_hq'][e['code']]
        if abs(d) > 1.5: dev.append(f"{p['name']} {d:+.1f}pp"); EXCLUDE[p['code']] = f"与执行 ETF {e['code']} 当日涨跌差 {d:+.1f}pp"
    res.append(['执行 ETF 当日校验（差 > 1.5pp 当天不排名）', f'{nchk} 对核对' + (f"；偏离：{'、'.join(dev[:5])}" if dev else '，全部一致'), not dev])
    vb = (raw.get('val') or {}).get('bars') or {}
    cz = {c: vb[c][-1]['close'] for c in ('000001', '000688') if vb.get(c) and vb[c][-1]['date'] == d_snap}
    if cz:
        d = max(abs(cz[c] / snap['idx'][c]['q']['last'] - 1) for c in cz)
        res.append(['中证官网与新浪收盘一致', f'最大差 {d*100:.3f}%', d < 0.0005])
    else:
        res.append(['中证官网指数日线', '当天未取到上证 / 科创50 的中证日线（估值模块可能停在上一交易日）', False])
    for name, cond, passed in res: log(f'  自检 {"✓" if passed else "✗"} {name}：{cond}')
    hard = res[0][2] and res[1][2] and res[2][2]
    return res, hard

# ---------------- 3. 模型 ----------------
def run(script):
    p = subprocess.run([sys.executable, '-W', 'ignore', script], cwd=ROOT, capture_output=True, text=True)
    if p.returncode != 0: raise RuntimeError(f'{script} 失败：{p.stderr[-800:]}')
    return p.stdout

def theme_now(cal, S):
    import model_theme as M
    B = M.build(cal, S); tn = B['T'] - 1
    strank = (-np.nan_to_num(B['STR'][tn], nan=-9)).argsort().argsort() + 1
    r = lambda a: [None if (x is None or x != x) else round(float(x), 4) for x in a]
    return dict(start=B['dates'][0], codes=B['codes'], names=B['names'], grps=B['grps'], R5=r(B['R5'][tn]), R20=r(B['R20'][tn]), R60=r(B['R60'][tn]), strank=strank.tolist(),
                spark=[[round(float(v), 4) for v in (B['C'][-60:, k] / B['C'][-60, k])] for k in range(B['K'])])

def theme_meta(raw, codes):
    """主线表展示用：执行 ETF、是否全收益、同组成员、回溯样本占比、当天是否不参与排名"""
    P = {p['code']: p for p in raw.get('theme_pool') or []}
    out = []
    for c in codes:
        p = P.get(c, {}); rows = (raw.get('theme') or {}).get(c) or []
        bf = sum(1 for r in rows if r[3]) / len(rows) if rows else 0
        out.append(dict(code=c, full=p.get('full'), src_code=p.get('src_code'), tr=p.get('tr'), nodiv=p.get('nodiv'), etf=p.get('etf'), cluster=p.get('cluster'), tier=p.get('tier'),
                        publish=p.get('publish'), bf=round(bf, 3), members=[q['name'] for q in P.values() if q.get('rep') == c], excl=EXCLUDE.get(c)))
    return out

def export(date):
    I = json.load(open(os.path.join(ROOT, 'idx_out.json'))); T3 = json.load(open(os.path.join(ROOT, 'theme3_out.json')))
    r = lambda x, n=4: None if x is None or (isinstance(x, float) and x != x) else round(float(x), n)
    FC = dict(date=date, dates=I['dates20'], idx={}, gen=f'{date} 收盘后')
    for code in ('000001', '000688'):
        FC['idx'][code] = {}
        for H in ('5', '20'):
            R = I[code][H]
            FC['idx'][code][H] = dict(H=int(H), now=r(R['now'], 2), theta=r(R['theta']),
                ps=[r(x, 3) for x in R['p_shape']], psf=[r(x, 3) for x in R['p_shape_fhs']], psa=[r(x, 3) for x in R['p_shape_an']],
                p3=[r(x, 3) for x in R['p3']], p3f=[r(x, 3) for x in R['p3_fhs']], p3a=[r(x, 3) for x in R['p3_an']],
                w=r(R['w'], 3), nev=R['n_ev'], nind=R['n_ind'], drift=r(R['drift']), match=bool(R['match']), z20=r(R['z20'], 2),
                q=[[r(v, 2) for v in row] for row in R['q_cal']], best=R['best'], rep=[r(v, 2) for v in R['rep']],
                touch=[dict(name=t['name'], level=r(t['level'], 2), dist=r(t['dist']), p=r(t['p'], 3), dyn=bool(t.get('dyn')), pv=r(t.get('pv'), 3)) for t in R['touch']],
                bt={k: (r(v) if not isinstance(v, list) else [([r(y, 3) for y in x] if isinstance(x, list) else r(x, 3)) for x in v]) for k, v in R['bt'].items()})
    o = {'h': {}}
    for H in ('5', '20'):
        h = T3['h'][H]
        o['h'][H] = {k: [r(v) for v in h[k]] for k in ('p', 'm', 'p_raw', 'm_raw', 'upm', 'se_p', 'se_m', 'nind', 'w', 'score', 'mom')}
        o['h'][H]['pool_p'] = r(h['pool_p']); o['h'][H]['pool_m'] = r(h['pool_m'])
        o['h'][H]['bt'] = {k: {kk: r(vv) for kk, vv in v.items()} for k, v in h['bt'].items()}
    o['vol'] = T3.get('vol'); o['mkt'] = T3.get('mkt')
    if o['vol']: o['vol']['surge'] = [r(x, 3) for x in o['vol']['surge']]
    FC['themes3'] = o
    return FC

def tech_export(FC):
    """结构层：附上触及概率（与模型同一套路径）和结构修正层概率"""
    T = json.load(open(os.path.join(ROOT, 'tech_out.json')))
    r = lambda x, n=3: None if x is None else round(float(x), n)
    T['overlay'] = {}
    for code, x in T['idx'].items():
        f5 = FC['idx'][code]['5']
        tp = {t['name']: t['p'] for t in f5['touch']}
        for side in ('up', 'dn'):
            for z in x['levels'][side]: z['p5'] = tp.get(f'Z{z["mid"]:.2f}')
        x['touch5'] = {k: tp.get(n) for k, n in (('ma5', '需MA5'), ('ma10', '需MA10'), ('ma20', '需MA20'), ('macd', '需金叉'), ('invalid', '失效位'))}
        pv = next((t['pv'] for t in f5['touch'] if t['name'] == '需MA10'), None)   # 计入量能条件（放量站上）：决策页一律用这个
        if pv is not None: x['touch5']['ma10raw'] = x['touch5']['ma10']; x['touch5']['ma10'] = pv
        x['touch5']['ma10vol'] = pv is not None
        T['overlay'][code] = {}
        for H in ('5', '20'):
            f = FC['idx'][code][H]; sig = x.get('active'); s = T['signals'][code][H].get(sig) if sig else None
            if not s: T['overlay'][code][H] = None; continue
            w = s['nind'] / (s['nind'] + 20)
            ps = [(1 - w) * a + w * b for a, b in zip(f['ps'], s['ps'])]; p3 = [(1 - w) * a + w * b for a, b in zip(f['p3'], s['p3'])]
            T['overlay'][code][H] = dict(sig=sig, w=r(w), n=s['n'], nind=s['nind'], z=r(s['z_up'], 2), significant=bool(s['sig']), ps=[r(v) for v in ps], p3=[r(v) for v in p3],
                                         up=r(s['up']), mean=r(s['mean'], 4), base_up=r(T['signals'][code][H]['全部交易日']['up']))
    return T

# ---------------- 4. 台账 ----------------
SHAPES = ['单边上涨', '先跌后涨', '区间震荡', '先涨后跌', '单边下跌']
THEME_METHOD = 'mom'   # 2026-12-09a 起主线按动量强度排序；此前的 v3 条目是「历史上涨概率 + 平均涨幅」（method 缺省 = hist）
MODEL_VER = 'v2'   # v2（10/23 晚）：同态样本按条件混入、跨指数去重、触及概率用校准后的路径；题材 ETF 改为前复权
def ledger_update(FC, cal, S, prev_path, T=None):
    from model_idx import classify
    L = json.load(open(prev_path)) if os.path.exists(prev_path) else {'idx': [], 'theme': []}
    prior = {id(e) for rows in L.values() if isinstance(rows, list) for e in rows}
    L.setdefault('manual', [])
    for e in L['idx']: e.setdefault('kind', '模型'); e.setdefault('ver', 'v1')
    date = FC['date']; ci = {d: i for i, d in enumerate(cal)}; made = dt.datetime.now(CST).strftime('%Y-%m-%d %H:%M')
    # 作废清单：只标注、不删除、不改原值（例如数据错误），作废的记录不参与结算与统计
    vp = os.path.join(ROOT, 'ledger_void.json')
    for v in (json.load(open(vp)) if os.path.exists(vp) else []):
        for e in L.get(v['book'], []):
            if v.get('legacy_only') and 'made' in e: continue      # 只作废当时那条，不影响重新入账的
            if e['date'] == v['date'] and e['H'] == v['H'] and e.get('ver', 'v1') == v.get('ver', e.get('ver', 'v1')) and e['status'] != '作废':
                e.update(status='作废', void=v['reason'])
    keys = {(e['date'], e['code'], e['H'], e['kind'], e['ver']) for e in L['idx']}
    for code in ('000001', '000688'):
        for H in ('5', '20'):
            f = FC['idx'][code][H]
            e = [row[f['H'] - 1] for row in f['q']]
            if (date, code, int(H), '模型', MODEL_VER) not in keys:
                L['idx'].append(dict(date=date, code=code, H=int(H), kind='模型', ver=MODEL_VER, made=made, close0=f['now'], q10=e[0], q50=e[2], q90=e[4], theta=f['theta'],
                                     shape=int(np.argmax(f['ps'])), p_shape=max(f['ps']), p3=f['p3'], status='待结算'))
            ov = (T or {}).get('overlay', {}).get(code, {}).get(H)
            if ov and (date, code, int(H), '结构修正', MODEL_VER) not in keys:
                L['idx'].append(dict(date=date, code=code, H=int(H), kind='结构修正', ver=MODEL_VER, made=made, signal=ov['sig'], w=ov['w'], close0=f['now'], q10=e[0], q50=e[2], q90=e[4], theta=f['theta'],
                                     shape=int(np.argmax(ov['ps'])), p_shape=max(ov['ps']), p3=ov['p3'], status='待结算'))
    # 人工研判：原值写入一次，之后只结算不修改
    mk = {(m['date'], m['code'], m['H']) for m in L['manual']}
    for m in (T or {}).get('manual_seed', []):
        if (m['date'], m['code'], m['H']) not in mk: L['manual'].append(dict(m, status='待结算'))
    for m in L['manual']:
        if m['status'] != '待结算' or m['date'] not in ci: continue
        i = ci[m['date']]; c = S[m['code']]['c']
        # 条件一触发即提前结算（以先发生者为准）；都没触发则到期结算为中间情景
        y = None; jd = None
        for j in range(i + 1, min(i + m['H'], len(cal) - 1) + 1):
            hit = [k for k, s in enumerate(m['scen']) if (s['rule'] == 'up' and c[j] >= s['level']) or (s['rule'] == 'dn' and c[j] < s['level'])]
            if hit: y = hit[0]; jd = j; break
        if y is None:
            if i + m['H'] >= len(cal): continue
            y = next(k for k, s in enumerate(m['scen']) if s['rule'] == 'mid'); jd = i + m['H']
        ps = [s['p'] for s in m['scen']]
        m.update(status='已结算', due=cal[jd], early=jd < i + m['H'], close=round(float(c[jd]), 2), outcome=m['scen'][y]['k'], top_hit=int(np.argmax(ps)) == y,
                 brier=round(sum((p - (1 if k == y else 0)) ** 2 for k, p in enumerate(ps)), 4))
    # 立场台账：每天一条，下一交易日按收盘复盘；缺失的日子用同一规则回算补入并标注
    import stance as SG
    L.setdefault('stance', [])
    have = {e['date'] for e in L['stance']}
    ST = (T or {}).get('stance') or {}
    for h in ST.get('hist', []):
        if h['date'] not in have:
            L['stance'].append(dict({k: h[k] for k in ('date', 'kind', 'tone', 'title', 'why', 'sub', 'posture', 'ref')}, src='按新规则回算', made=made, status='待结算')); have.add(h['date'])
    if ST.get('today') and date not in have:
        h = ST['today']; L['stance'].append(dict({k: h[k] for k in ('date', 'kind', 'tone', 'title', 'why', 'sub', 'posture', 'ref')}, src='当日生成', made=made, status='待结算'))
    L['stance'].sort(key=lambda e: e['date'])
    for e in L['stance']:
        if e['status'] != '待结算' or e['date'] not in ci: continue
        i = ci[e['date']]
        if i + 1 >= len(cal): continue
        rv = SG.review(e, {c: float(S[c]['c'][i + 1]) for c in e['ref']})
        # 原始立场的 why 永久保留；次日判断单独存储。
        rv['reviewWhy'] = rv.pop('why')
        e.update(status='已结算', due=cal[i + 1], **rv)
    for e in L['stance']:      # 2026-12-18a：另按 5 个交易日的路径检验一次（v5），补算历史条目
        if e.get('v5') or e['date'] not in ci or not e.get('ref'): continue
        i = ci[e['date']]
        if i + 5 >= len(cal): continue
        r5 = SG.review5(e, {c: [float(x) for x in S[c]['c'][i + 1:i + 6]] for c in e['ref']})
        if r5: e.update(due5=cal[i + 5], **r5)
    # 右侧三层实盘跟踪（2026-12-17b 起）：每天记当日收盘的右侧仓位，第 t+1 天收盘成交，结算 t+1 → t+2 的收益（与回测同一口径）
    L.setdefault('rside', [])
    rk = {(e['date'], e['code']) for e in L['rside']}
    for code in ('000001', '000688'):
        rs = ((T or {}).get('idx', {}).get(code) or {}).get('rside')
        if rs and (date, code) not in rk and date in ci:
            L['rside'].append(dict(date=date, code=code, pos=rs['pos'], q=rs['q'], below=rs['below'], ma20=rs['ma20'], close0=round(float(S[code]['c'][ci[date]]), 2),
                                   mode=((T or {}).get('rules', {}).get(code) or {}).get('mode', 'timing'), made=made, status='待结算'))
    for e in L['rside']:
        if e['status'] != '待结算' or e['date'] not in ci: continue
        i = ci[e['date']]; c = S[e['code']]['c']
        if i + 2 >= len(cal): continue
        e.update(status='已结算', due=cal[i + 2], ret=round(float(e['pos'] * (c[i + 2] / c[i + 1] - 1)), 6))
    tk = {(e['date'], e['H']) for e in L['theme'] if e['status'] != '作废'}
    names = FC['themes']['names']
    for H in ('5', '20'):
        if (date, int(H)) in tk: continue
        sc = FC['themes3']['h'][H]['score']
        if not any(x is not None for x in sc): continue   # 当天没有任何主题指数参与排名（中证尚未发布）：不入账，避免空池条目永远无法结算
        o = sorted((k for k, score in enumerate(sc) if score is not None), key=lambda k: -sc[k])[:5]
        if len(o) < 5:
            log('  ✗ 主题指数有效候选不足 5 个，跳过主线预测入账')
            continue
        codes = FC['themes']['codes']
        L['theme'].append(dict(date=date, H=int(H), top5=[names[k] for k in o], codes=[codes[k] for k in o], pool=[c for k, c in enumerate(codes) if sc[k] is not None],
                               made=made, univ=UNIV, method=THEME_METHOD, status='待结算'))
    # 结算
    for e in L['idx']:
        if e['status'] != '待结算' or e['date'] not in ci: continue
        i = ci[e['date']]; c = S[e['code']]['c']
        if i + e['H'] >= len(cal): continue
        path = np.log(np.array(c[i + 1:i + e['H'] + 1], float) / c[i])
        close = float(c[i + e['H']]); ret = float(path[-1])
        y = 0 if ret > e['theta'] else (2 if ret < -e['theta'] else 1)
        e.update(status='已结算', due=cal[i + e['H']], close=round(close, 2), ret=round(ret, 5), hit80=bool(e['q10'] <= close <= e['q90']),
                 y3=y, brier=round(sum((e['p3'][k] - (1 if k == y else 0)) ** 2 for k in range(3)), 4),
                 shape_real=int(classify(path[None, :], e['theta'])[0]))
    for e in L['theme']:
        if e['status'] != '待结算' or e['date'] not in ci: continue
        i = ci[e['date']]
        if i + e['H'] >= len(cal): continue
        rets = {}
        if e.get('univ') == 'v3':   # 指数版：按入账时的代码和当时参与排名的全池结算
            lst = list(zip(e.get('pool') or [], e.get('pool') or []))
        else:                        # ETF 版：按入账时的清单、按代码取价（「电力」「基建」新旧代码不同）
            lst = [(s, n) for s, n, g in (ETFS if e.get('univ') == 'v2' else ETFS_V1)]
        def px(s, j):
            v = S[s]['c'][j] if s in S else None
            return v if v is not None and v == v else None
        for s, n in lst:
            a, b = px(s, i), px(s, i + e['H'])
            if a and b: rets[n] = math.log(b / a)
        if not rets: continue
        keys = e.get('codes') if e.get('univ') == 'v3' else e['top5']
        top = [rets[n] for n in keys if n in rets]; allr = list(rets.values())
        if not top or len(top) != len(keys) or len(rets) != len(lst):
            log(f"  ✗ 主题指数结算缺价 {e['date']} H={e['H']}，保留待结算")
            continue
        e.update(status='已结算', due=cal[i + e['H']], top_ret=round(float(np.mean(top)), 5), all_ret=round(float(np.mean(allr)), 5),
                 top_up=round(float(np.mean([x > 0 for x in top])), 3), all_up=round(float(np.mean([x > 0 for x in allr])), 3))
    for book in ('idx', 'theme', 'stance', 'manual', 'rside'):
        for entry in L.get(book, []):
            if id(entry) not in prior:
                entry['codeVersion'] = FC.get('code_ver')
    json.dump(L, open(os.path.join(OUT, 'ledger.json'), 'w'), ensure_ascii=False, indent=0)
    return L

def ledger_for_page(L):
    """页面内嵌的台账：去掉页面不用、且随天数线性增长的字段（主线的全池代码、较早立场的副标题与参照值）。完整台账仍在 out/ledger.json"""
    P = dict(L); P['theme'] = [{k: v for k, v in e.items() if k != 'pool'} for e in L.get('theme', [])]
    st = L.get('stance', []); keep = 3
    P['stance'] = [e if i >= len(st) - keep else {k: v for k, v in e.items() if k not in ('sub', 'ref', 'lines')} for i, e in enumerate(st)]
    return P

def gm_slim(g):
    """外盘存档：只留收盘与涨跌幅，供以后检验「外盘 / VIX → A 股次日」"""
    f = lambda r, k='name': dict(name=r.get(k), last=r.get('last'), chg=r.get('change_pct'))
    v = g.get('vix') or {}
    return dict(indices=[dict(f(r), region=r.get('region')) for r in g.get('indices', [])], megacap=[f(r, 'ticker') for r in g.get('us_megacap', [])],
                commod=[f(r) for r in g.get('commodities', [])], fx=[f(r, 'pair') for r in g.get('fx', [])],
                vix=dict(last=v.get('last'), chg=v.get('change_pct'), asof=v.get('asof')) if v else None,
                sox=dict(last=g['sox'].get('last'), chg=g['sox'].get('change_pct'), asof=g['sox'].get('asof')) if g.get('sox') else None,
                hstech=dict(last=g['hstech'].get('last'), chg=g['hstech'].get('change_pct')) if g.get('hstech') else None)

def macro_slim(m):
    """宏观存档：政策利率（美债只存 10 年 / 30 年，见 ust）"""
    ue = m.get('us_economy') or {}; ff = ue.get('fed_funds') or {}; pr = m.get('policy_rates') or {}
    return dict(effr=ff.get('effr_pct'), fed_upper=pr.get('fed_target_upper_pct'), ecb=pr.get('ecb_deposit_pct'))

def ust_fallback(snap, hist_path):
    """财政部没取到时：用宏观底稿曲线里的 10 年 / 30 年；30 年日变动用存档里上一期的值推算"""
    ty = (snap.get('macro') or {}).get('treasury_yields') or {}; c = ty.get('curve_pct') or {}
    if '10Y' not in c or '30Y' not in c: return None
    H = json.load(open(hist_path)) if os.path.exists(hist_path) else []
    prev = next((h['ust'] for h in reversed(H) if (h.get('ust') or {}).get('asof') and h['ust']['asof'] < ty.get('asof', '')), None)
    return dict(asof=ty.get('asof'), y10=c['10Y'], y30=c['30Y'], d10=ty.get('change_10y_bp'), d30=round((c['30Y'] - prev['y30']) * 100) if prev else None,
                hist=None, src='宏观底稿（财政部当天未取到）')

def history_update(snap, prev_path, pro=None):
    """每日资金面与宽度存档：为以后回测「资金 → 主线」积累历史"""
    H = json.load(open(prev_path)) if os.path.exists(prev_path) else []
    H = [h for h in H if h['date'] != snap['date']]
    sec = snap['sectors']; slim = lambda r: dict(name=r['name'], chg=r.get('change_pct'), net=r.get('main_net_inflow_cny'), ratio=r.get('main_net_ratio_pct'), amt=r.get('amount_cny'))
    present = {h['date'] for h in H}
    before = [row[0] for row in (snap.get('k') or {}).get('000001', []) if row[0] < snap['date']]
    if present and before and max(present) < max(before):
        log(f'  ✗ 资金面存档不连续，上期 {max(present)}，上一交易日 {max(before)}，未填造历史')
    H.append(dict(date=snap['date'], codeVersion=open(os.path.join(ROOT, 'VERSION')).read().strip(), source=sec.get('universe_label', ''), breadth=snap['breadth'],
                  idx={c: dict(close=v['q']['last'], chg=v['q']['change_pct'], adv=v['q'].get('advancers'), dec=v['q'].get('decliners'), amt=v['q'].get('amount_cny')) for c, v in snap['idx'].items()},
                  inflow_count=sec.get('inflow_count'), outflow_count=sec.get('outflow_count'),
                  top_in=[slim(r) for r in sec.get('top_inflow', [])], top_out=[slim(r) for r in sec.get('top_outflow', [])], concepts=[slim(r) for r in sec.get('concept_watch', [])],
                  sec_meta=dict(n=sec.get('industry_count'), coverage=sec.get('coverage'), regime=sec.get('regime'), asof=sec.get('asof')),
                  gm=gm_slim(snap.get('gm') or {}), macro=macro_slim(snap.get('macro') or {}),
                  ust={k: (snap.get('ust') or {}).get(k) for k in ('asof', 'y10', 'y30', 'd10', 'd30')} if snap.get('ust') else None,
                  events=[dict(key=e.get('key'), status=e.get('status'), impact=e.get('impact')) for e in (snap.get('events') or []) if isinstance(e, dict)], pro=pro or None))
    H.sort(key=lambda h: h['date'])
    json.dump(H, open(os.path.join(OUT, 'history.json'), 'w'), ensure_ascii=False)
    return dict(days=len(H), first=H[0]['date'], last=H[-1]['date'])

# ---------------- 5. 页面 ----------------
def build_page(snap, FC, T):
    t = open(os.path.join(WEB, 'template.html')).read()
    if EDITION == 'Workbuddy 版':   # 2026-12-18b：WorkBuddy 服务直接输出这份 HTML（claude.ai 发布时会自动套外壳，WorkBuddy 不会），补 doctype 与手机 viewport，否则手机按 980px 桌面宽度渲染
        t = '<!doctype html>\n<html lang="zh-CN">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n' + t
    t = t.replace(f'<title>{APP_NAME}</title>', f'<title>{APP_NAME} · {EDITION}</title>', 1) \
         .replace(f'</svg></span>{APP_NAME}</div>', f'</svg></span>{APP_NAME}<span style="margin-left:8px;font-size:.78em;font-weight:500;color:var(--muted)">{EDITION}</span></div>', 1)
    js = lambda n: open(os.path.join(WEB, n)).read()
    dump = lambda o: json.dumps(o, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')
    eng = js('engine.js').replace("if (typeof module !== 'undefined') module.exports = { Engine, fmt };", '')
    out = (t.replace('/*FC*/', 'const FC = ' + dump(FC) + ';').replace('/*TECH*/', 'const TECH = ' + dump(T) + ';').replace('/*FORECAST*/', js('forecast.js')).replace('/*VIZ*/', js('viz.js'))
            .replace('/*DECISION*/', js('decision.js')).replace('/*REVIEW2*/', js('review2.js')).replace('/*SNAP*/', 'const SNAP = ' + dump(snap) + ';')
            .replace('/*ENGINE*/', eng).replace('/*VALUATION*/', js('valuation.js')).replace('/*SCORECARD*/', js('scorecard.js')).replace('/*NARR*/', 'const NARR = null;').replace('/*PRO*/', js('pro.js')).replace('/*APP*/', js('app.js')))
    open(os.path.join(OUT, 'hk-dashboard.html'), 'w').write(out)
    return len(out)

def main():
    offline = '--offline' in sys.argv; force = '--force' in sys.argv
    today = dt.datetime.now(CST).date()
    log(f'== {APP_NAME} · {EDITION} 每日任务 {dt.datetime.now(CST):%Y-%m-%d %H:%M} CST ==')
    try:
        raw = json.load(open(os.path.join(WORK, 'raw.json'))) if offline else fetch(today)
    except Exception as e:
        log('✗ 取数失败：', e); return 1
    snap = compact_snapshot(raw['snapshot']) if 'generated_at' in raw['snapshot'] else raw['snapshot']
    snap['order'] = [c for c in snap['order'] if c != '000680']; snap['idx'].pop('000680', None)  # 科创综指不再展示
    if not snap.get('ust'): snap['ust'] = ust_fallback(snap, os.path.join(WORK, 'history_prev.json'))
    build_series(raw)
    from decode import load
    cal, S = load()
    if not offline and (cal[-1] != today.isoformat() or snap['status'].get('phase') != 'closed'):
        log(f'今天 {today} 无新收盘数据（最新日线 {cal[-1]}，快照状态 {snap["status"].get("label")}），不更新。'); return 3
    res, hard = checks(snap, raw, cal, S)
    if not hard: log('✗ 自检未通过，不发布'); return 1
    snap['dq'].setdefault('sources', [])
    snap['dq']['sources'] = [x for x in snap['dq']['sources'] if not str(x.get('source', '')).startswith('每日任务自检')] + \
        [dict(source=f'每日任务自检 · {n}', used_for=c, status='ok' if p else '注意') for n, c, p in res]
    P = raw.get('theme_pool') or []
    snap['dq']['sources'].append(dict(source='中证指数官网 · 主题指数', used_for=f'主线模型（{len(P)} 个指数，第一档合并后 {sum(1 for p in P if not p["member"])} 个排名单元；红利低波、银行为全收益）',
                                      status='ok' if not raw.get('theme_fail') else f'部分（缺 {len(raw["theme_fail"])} 个）'))
    if raw.get('legacy'):
        snap['dq']['sources'].append(dict(source='腾讯 / 新浪 · 旧题材 ETF', used_for=f'只用于结算切换前（ETF 版）的主线台账，{len(raw["legacy"])} 只，不进模型', status='ok'))
    json.dump(snap, open(os.path.join(WORK, 'snap.json'), 'w'), ensure_ascii=False)
    try:
        for sc in ('model_tech.py', 'model_idx.py', 'model_theme3.py'):    # 整行记录，不再按字符截尾（以前会把回测行切成半截）
            for ln in run(sc).strip().splitlines(): log(ln)
    except Exception as e:
        log('✗ 模型失败：', e); return 1
    FC = export(snap['date']); FC['themes'] = theme_now(cal, S); FC['model_ver'] = MODEL_VER; FC['edition'] = EDITION
    FC['themes']['meta'] = theme_meta(raw, FC['themes']['codes'])
    FC['themes']['switch'] = TH.SWITCH; FC['themes3']['start'] = FC['themes'].get('start')
    for k, c in enumerate(FC['themes']['codes']):
        if c in EXCLUDE:
            for H in ('5', '20'): FC['themes3']['h'][H]['score'][k] = None
    if EXCLUDE: log('  当天不参与排名：' + '；'.join(f"{S[c]['name'] if c in S else c}（{r}）" for c, r in EXCLUDE.items()))
    vp = os.path.join(ROOT, 'VERSION'); FC['code_ver'] = open(vp).read().strip() if os.path.exists(vp) else None
    T = tech_export(FC)
    try:
        import model_val
        FC['val'] = model_val.build(raw.get('val'))
        if FC['val']: FC['val']['tv'] = [dict(FC['val']['themes_idx'][c], index=c, name=S[c]['name']) if c in FC['val'].get('themes_idx', {}) else None for c in FC['themes']['codes']]
    except Exception as e:
        FC['val'] = None; log('  估值层失败（不影响其余模块）：', e)
    if FC.get('val'):
        for c, v in FC['val']['idx'].items():
            okp = v['asof'] == snap['date']
            log(f"  自检 {'✓' if okp else '✗'} 估值日期 {v['name']}：中证 PE 截至 {v['asof']}，5 年分位 {v['pct']['y5']:.1f}%")
            if not okp: snap['dq']['sources'].append(dict(source='每日任务自检 · 估值日期', used_for=f"{v['name']} 中证 PE 停在 {v['asof']}", status='注意'))
    val = T.get('validation', [])
    if val:
        bad = [f"{'上证' if v['code'] == '000001' else '科创50'} {v['k']} 差 {v['diff']:+.2f}" for v in val if not v['ok']]
        snap['dq']['sources'].append(dict(source='每日任务自检 · 指标口径核对', used_for='本地计算 vs 参照值：' + ('全部一致' if not bad else '；'.join(bad[:4])), status='ok' if not bad else '注意'))
    L = ledger_update(FC, cal, S, os.path.join(WORK, 'ledger_prev.json'), T)
    FC['ledger'] = ledger_for_page(L); FC['run_log'] = LOG[-12:]
    import review                                   # 2026-12-17a 阶段复盘：只读台账与日线，不影响任何预测
    closes = {'000001': [(r[0], r[2]) for r in raw['sh']], '000688': [(r[0], r[2]) for r in raw['kc']]}
    FC['scorecard'] = review.build(L, snap['date'], closes, MODEL_VER)
    import pro as PRO
    try: FC['pro'] = PRO.build(raw, snap, FC, L, S, closes)
    except Exception as e: FC['pro'] = None; log('  补短板模块整理失败（不影响其余模块）：', e)
    FC['history'] = history_update(snap, os.path.join(WORK, 'history_prev.json'), PRO.slim(FC.get('pro')))
    if FC.get('pro'): FC['pro'].pop('cons_raw', None)
    n = build_page(snap, FC, T)
    st = review.model_rows(L, MODEL_VER)
    log(f'✓ 完成：页面 {n/1024:.0f} KB；台账 {len(L["idx"])} 条指数预测，已结算 {len(st)} 条' + (f'，80% 区间命中 {np.mean([e["hit80"] for e in st]):.0%}' if st else ''))
    summ = [f"{snap['date']} 收盘：上证 {snap['idx']['000001']['q']['last']}（{snap['idx']['000001']['q']['change_pct']:+.2f}%），科创50 {snap['idx']['000688']['q']['last']}（{snap['idx']['000688']['q']['change_pct']:+.2f}%）"]
    for code, nm in (('000001', '上证'), ('000688', '科创50')):
        for H, hn in (('5', '1 周'), ('20', '1 月')):
            f = FC['idx'][code][H]; e = [row[f['H'] - 1] for row in f['q']]; k = int(np.argmax(f['ps'])); b = f['bt']
            # 形态只在外样本命中率比基准高 2 个百分点以上时给出（与预测页「有信息 / 信息弱」标签同一口径）
            shp = f"最可能 {SHAPES[k]} {max(f['ps']):.0%}" if (b.get('shape_hit') or 0) - (b.get('shape_base') or 0) >= 0.02 else '形态判断回测无优势，不给'
            summ.append(f"{nm} {hn}：80% 区间 {e[0]:.0f}–{e[4]:.0f}，50% 区间 {e[1]:.0f}–{e[3]:.0f}，{shp}")
    md_ = T.get('rules', {})
    if md_: summ.append('执行模式：' + '；'.join(f"{T['idx'][c]['name']} {'固定持有（择时回测跑输，信号只作提示）' if md_[c].get('mode') == 'hold' else '按右侧三层择时'}（夏普差 {md_[c]['sharpe_diff']:+.2f}）" for c in ('000001', '000688') if c in md_))
    rsl = []
    for c in ('000001', '000688'):
        rs = T['idx'][c].get('rside')
        if not rs: continue
        miss = '、'.join(i['k'] for i in rs['items'] if not i['ok'])
        rsl.append(f"{T['idx'][c]['name']} {'固定持有（右侧仅提示）' if (md_ or {}).get(c, {}).get('mode') == 'hold' else '右侧' + rs['label']}，质量分 {rs['q']}/4" + (f"（缺 {miss}）" if miss else '') + f"，离场线 MA20 {rs['ma20']:.0f}" + (f"，已连续 {rs['below']} 日收在其下" if rs['below'] else ''))
    if rsl: summ.append('右侧：' + '；'.join(rsl))
    # 2026-12-18a 仓位方案 A（与页面 engine.js 同一口径）：上证一份 50% + 科创50 一份 50%；固定持有 = 满额，择时 = 右侧三层仓位；风险分只报警
    sl = {c: (1.0 if (md_ or {}).get(c, {}).get('mode') == 'hold' else (T['idx'][c].get('rside') or {}).get('pos')) for c in ('000001', '000688')}
    if all(v is not None for v in sl.values()):
        lab = lambda c: '固定持有' if (md_ or {}).get(c, {}).get('mode') == 'hold' else '右侧' + {0: '空仓', 0.5: '半仓', 1.0: '满仓'}.get(sl[c], str(sl[c]))
        summ.append(f"目标权益仓位：{50 * sl['000001'] + 50 * sl['000688']:.0f}%（上证一份 {50 * sl['000001']:.0f}% {lab('000001')}；科创50 一份 {50 * sl['000688']:.0f}% {lab('000688')}；风险分只报警）")
    summ.append('阶段：' + '；'.join(f"{T['idx'][c]['name']} {T['idx'][c]['stage']['k']}（确认 {T['idx'][c]['nconf']}/3" + (f"，失效位 {T['idx'][c]['invalid']['v']:.0f}" if T['idx'][c].get('invalid') else '') + '）' for c in ('000001', '000688')))
    # 2026-12-18a：1 周、1 月用的是同一个动量排序（0.2×5 日 + 0.4×20 日 + 0.4×60 日），合并成一行；台账仍按两个期限分别检验
    sc = FC['themes3']['h']['5']['score']; nm = FC['themes']['names']
    summ.append(f"主线前 5：{'、'.join(nm[k] for k in sorted(range(len(sc)), key=lambda k: -(sc[k] if sc[k] is not None else -1))[:5])}（按动量强度，{sum(x is not None for x in sc)} 个中证主题指数排名；1 周、1 月同一排序，分别检验）")
    if FC.get('val'):
        summ.append('估值：' + '；'.join(f"{v['name']} PE {v['pe']}（5 年 {v['pct']['y5']:.0f}% 分位，{v['zone']['k']}" + (f"；{v['brk']['date'][5:]} 调样 PE {v['brk']['pe0']:.1f}→{v['brk']['pe1']:.1f}，分位跨口径只作参考" if v.get('brk') else '') + '）' for v in FC['val']['idx'].values()))
    else: summ.append('估值：本次未取到（中证官网 PE 不可用），页面估值模块隐藏')
    if st: summ.append(f"台账：模型 {MODEL_VER} 已结算 {len(st)} 条，80% 区间覆盖率 {np.mean([e['hit80'] for e in st]):.0%}（窗口有重叠，方向另计）")
    stl = L.get('stance', [])
    if stl and stl[-1]['date'] == snap['date']: summ.insert(1, f"今日立场：{stl[-1]['title']}")
    rv = [e for e in stl if e['status'] == '已结算']
    live = [e for e in rv if e.get('src') == '当日生成']
    if live: summ.append(f"立场复盘（只计当日生成的 {len(live)} 次）：对 {sum(e['verdict'] == '对' for e in live)} · 错 {sum(e['verdict'] == '错' for e in live)} · 中性 {sum(e['verdict'] == '中性' for e in live)}；回算或来源不明 {len(rv) - len(live)} 次不计入")
    l5 = [e for e in stl if e.get('v5') and e.get('src') == '当日生成']
    if l5: summ.append(f"立场 5 日检验（只计当日生成的 {len(l5)} 次）：对 {sum(e['v5'] == '对' for e in l5)} · 错 {sum(e['v5'] == '错' for e in l5)} · 中性 {sum(e['v5'] == '中性' for e in l5)}（±1.5 倍 ATR）")
    summ.append(review.summary_line(FC['scorecard']))
    pr = FC.get('pro') or {}
    for k, nm in (('flows', '资金与情绪'), ('earn', '盈利'), ('policy', '政策与汇率')):
        j = (pr.get(k) or {}).get('judge')
        summ.append(f"{nm}：{j['tag']} · {j['head']}" if j else f"{nm}：本次未取到")
    if pr.get('weekly'):
        summ.append('周报：' + ' | '.join(pr['weekly']['lines'][:2]))
        open(os.path.join(OUT, 'weekly.md'), 'w').write(f"# 周报 {pr['weekly']['label']}（截至 {snap['date']}）\n\n" + '\n'.join(f'- {x}' for x in pr['weekly']['lines']) + '\n')
    if pr.get('err'): summ.append('补短板模块未取到：' + '；'.join(f'{k}（{v[:40]}）' for k, v in pr['err'].items()))
    if rv: summ.insert(2, f"昨日立场复盘：{rv[-1]['date'][5:]}「{rv[-1]['title']}」→ {rv[-1]['verdict']}（{rv[-1].get('reviewWhy') or rv[-1]['why']}）" + ('，该条为回算' if rv[-1].get('src') == '按新规则回算' else ''))
    summ.append(f"代码版本：{FC.get('code_ver') or '未标注'}（{EDITION}）")
    summ.append(f"资金口径：新浪板块资金（流入 − 流出）；主题指数与 PE：中证指数官网；资金面存档 {FC['history']['days']} 天")
    json.dump(dict(date=snap['date'], summary=summ, log=LOG), open(os.path.join(OUT, 'run_report.json'), 'w'), ensure_ascii=False, indent=1)
    # 2026-12-18a：给 AI 盘面解读用的输入（只在 Claude 版的定时任务里用 narrate.py 注入页面；不进 summary、台账和存档）
    pr = FC.get('pro') or {}; fl = pr.get('flows') or {}; ea = pr.get('earn') or {}
    json.dump(dict(date=snap['date'], summary=summ, judges={k: (pr.get(k) or {}).get('judge') for k in ('flows', 'earn', 'policy')},
                   micro=fl.get('micro'), etf=[{k: g.get(k) for k in ('name', 'd1', 'd5', 'd20')} for g in ((fl.get('etf') or {}).get('groups') or [])],
                   basis={r['p']: r['ann'] for r in ((fl.get('basis') or {}).get('rows') or [])}, crowd=fl.get('crowd'),
                   themes=[{k: r.get(k) for k in ('name', 'rank', 'yoy', 'tag')} for r in (ea.get('themes') or []) if r.get('rank') and r['rank'] <= 10],
                   quad=((pr.get('policy') or {}).get('quad') or {}).get('k'), events=[e for e in ((pr.get('policy') or {}).get('cal') or []) if e['d'] > snap['date']][:5],
                   gm={k: v for k, v in (snap.get('gm') or {}).items() if k in ('vix', 'sox', 'hstech')}),
              open(os.path.join(OUT, 'narrative_input.json'), 'w'), ensure_ascii=False, indent=1)
    for x in summ: print('SUMMARY', x)
    return 0

if __name__ == '__main__':
    sys.exit(main())
