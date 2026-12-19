"""技术结构层：只在这里算一次，页面只渲染。
输入：work/raw.json（新浪全历史日线 + 60 分钟线）、work/snap.json、events.json、monitor 指标（口径核对用）
输出：tech_out.json
  · 读数：日线与 60 分钟的 MA / MACD / RSI / KDJ / BOLL（东财口径：RSI、KDJ 用 SMA(N,1)，BOLL 用样本标准差）
  · 结构：波段高低点（ZigZag，阈值 = 3 × ATR%）、当前波段与斐波那契回撤、汇聚价位（多个依据落在同一价位附近）
  · 量价事件：抛售高潮、放量破位、放量突破、底 / 顶背离、MACD 交叉
  · 阶段：下跌 / 超跌 / 止跌待确认 / 右侧确认 / 上升 / 震荡，和三选二确认清单（含明日需要的收盘价）
  · 信号回测：事件出现后 5 / 20 日的涨跌分布 vs 全样本基准（上证与科创50 合并、按波动标准化）
  · 结构修正层：模型概率 × (1−w) + 信号样本 × w，w = 独立事件数 ÷（独立事件数 + 20）
  · 规则回测：阶段 + 确认清单驱动的分批仓位 vs 同均值恒定仓位
"""
import json, os, math, datetime as dt
import numpy as np
from model_idx import classify, three

ROOT = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.join(ROOT, 'work')
STAGES = ['下跌', '超跌', '止跌待确认', '右侧确认', '上升', '震荡']
# K 线附带的指标列（日线与 60 分钟同一顺序）：页面只画，不再自己算
BAR_KEYS = ('ma5', 'ma20', 'ma60', 'dif', 'dea', 'hist', 'bu', 'bl', 'ma10', 'ma250', 'rsi6', 'rsi12', 'rsi24')
A12, A26, A9 = 2 / 13, 2 / 27, 2 / 10


# ---------------- 指标（东财口径） ----------------
def ema(x, n):
    k = 2 / (n + 1); y = np.empty(len(x)); y[0] = x[0]
    for i in range(1, len(x)): y[i] = x[i] * k + y[i - 1] * (1 - k)
    return y

def sma_cn(x, n, m=1, init=None):
    y = np.empty(len(x)); y[0] = x[0] if init is None else init
    for i in range(1, len(x)): y[i] = (m * x[i] + (n - m) * y[i - 1]) / n
    return y

def roll(x, n, f):
    out = np.full(len(x), np.nan)
    for i in range(n - 1, len(x)): out[i] = f(x[i - n + 1:i + 1])
    return out

def indicators(o, h, l, c, v):
    N = len(c)
    I = dict(o=o, h=h, l=l, c=c, v=v)
    for n in (5, 10, 20, 60, 250): I[f'ma{n}'] = roll(c, n, np.mean)
    for n in (5, 10, 20): I[f'vma{n}'] = roll(v, n, np.mean)
    e12, e26 = ema(c, 12), ema(c, 26)
    I['e12'], I['e26'] = e12, e26
    I['dif'] = e12 - e26; I['dea'] = ema(I['dif'], 9); I['hist'] = 2 * (I['dif'] - I['dea'])
    d = np.diff(c, prepend=c[0]); up = np.maximum(d, 0); dn = np.abs(d)
    for n in (6, 12, 24):
        a, b = sma_cn(up, n), sma_cn(dn, n)
        I[f'rsi{n}'] = 100 * a / np.where(b == 0, np.nan, b)
    llv = roll(l, 9, np.min); hhv = roll(h, 9, np.max)
    llv[:8] = [l[:i + 1].min() for i in range(8)]; hhv[:8] = [h[:i + 1].max() for i in range(8)]
    rsv = (c - llv) / np.where(hhv - llv == 0, 1, hhv - llv) * 100
    I['k'] = sma_cn(rsv, 3, init=50); I['d'] = sma_cn(I['k'], 3, init=50); I['j'] = 3 * I['k'] - 2 * I['d']
    sd = roll(c, 20, lambda a: a.std(ddof=1))
    I['bu'] = I['ma20'] + 2 * sd; I['bl'] = I['ma20'] - 2 * sd
    I['bpos'] = (c - I['bl']) / (I['bu'] - I['bl'])
    pc = np.concatenate([[c[0]], c[:-1]])
    tr = np.maximum(h - l, np.maximum(np.abs(h - pc), np.abs(l - pc)))
    I['atr'] = roll(tr, 14, np.mean); I['atrp'] = I['atr'] / c
    lr = np.diff(np.log(c), prepend=np.log(c[0]))
    I['sd20'] = roll(lr, 20, lambda a: a.std(ddof=1))
    I['z20'] = np.full(N, np.nan)
    for t in range(21, N): I['z20'][t] = math.log(c[t] / c[t - 20]) / (I['sd20'][t] * math.sqrt(20))
    I['cpos'] = (c - l) / np.where(h - l == 0, 1, h - l)
    return I


# ---------------- 结构 ----------------
def zigzag(h, l, thr):
    """thr: 每根 K 线的反转阈值（比例）。返回已确认的转折点和最后一个未确认的极值"""
    piv = []; mode = 0; ext_i = 0; ext_p = h[0]; lo_i, lo_p, hi_i, hi_p = 0, l[0], 0, h[0]
    for i in range(1, len(h)):
        if mode == 0:
            if h[i] > hi_p: hi_i, hi_p = i, h[i]
            if l[i] < lo_p: lo_i, lo_p = i, l[i]
            if hi_p / lo_p - 1 >= thr[i]:
                if hi_i > lo_i: piv.append((lo_i, lo_p, 'L')); mode = 1; ext_i, ext_p = hi_i, hi_p
                else: piv.append((hi_i, hi_p, 'H')); mode = -1; ext_i, ext_p = lo_i, lo_p
        elif mode == 1:
            if h[i] >= ext_p: ext_i, ext_p = i, h[i]
            elif l[i] <= ext_p * (1 - thr[i]): piv.append((ext_i, ext_p, 'H')); mode = -1; ext_i, ext_p = i, l[i]
        else:
            if l[i] <= ext_p: ext_i, ext_p = i, l[i]
            elif h[i] >= ext_p * (1 + thr[i]): piv.append((ext_i, ext_p, 'L')); mode = 1; ext_i, ext_p = i, h[i]
    last = (ext_i, ext_p, 'H' if mode == 1 else 'L') if mode != 0 else None
    return piv, last


# ---------------- 量价事件与确认项（全历史逐日） ----------------
def events_series(I):
    c, h, l, v = I['c'], I['h'], I['l'], I['v']; N = len(c)
    sc = np.zeros(N, bool); bd = np.zeros(N, bool); bo = np.zeros(N, bool); bdiv = np.zeros(N, bool); tdiv = np.zeros(N, bool)
    for t in range(61, N):
        v5 = v[t - 5:t].mean()
        if (c[t - 1] < I['ma20'][t - 1] and l[t] <= l[t - 59:t + 1].min() and (c[t] - l[t]) / c[t - 1] >= I['atrp'][t - 1]
                and I['cpos'][t] >= 0.6 and v[t] >= 1.2 * v5):
            sc[t] = True
        if c[t] < c[t - 20:t].min() and I['cpos'][t] <= 0.25 and v[t] >= 1.3 * v5 and c[t] / c[t - 1] - 1 <= -I['atrp'][t - 1]:
            bd[t] = True
        if c[t] > c[t - 20:t].max() and I['cpos'][t] >= 0.75 and v[t] >= 1.3 * v5 and c[t] / c[t - 1] - 1 >= I['atrp'][t - 1]:
            bo[t] = True
    for t in range(121, N):
        if l[t] <= l[t - 4:t + 1].min():
            w0, w1 = t - 120, t - 15; j = w0 + int(np.argmin(l[w0:w1]))
            if l[t] < l[j] and I['dif'][t] > I['dif'][j] and I['dif'][t] < 0 and not bdiv[t - 10:t].any(): bdiv[t] = True
        if h[t] >= h[t - 4:t + 1].max():
            w0, w1 = t - 120, t - 15; j = w0 + int(np.argmax(h[w0:w1]))
            if h[t] > h[j] and I['dif'][t] < I['dif'][j] and I['dif'][t] > 0 and not tdiv[t - 10:t].any(): tdiv[t] = True
    return dict(sc=sc, bd=bd, bo=bo, bdiv=bdiv, tdiv=tdiv)

def confirm_at(I, t):
    """三项确认：① 放量站上 MA10 ② MACD 金叉（DIF > DEA）③ 回踩不破前低且 DIF 抬高。返回 (a, b, c, 细节)"""
    c, l, h, v = I['c'], I['l'], I['h'], I['v']
    a = False
    if c[t] > I['ma10'][t]:
        j = t
        while j > 0 and c[j] > I['ma10'][j]: j -= 1
        j += 1   # 本轮站上 MA10 的第一天
        a = (t - j) <= 4 and v[j] >= I['vma5'][j] or (t - j) > 4
        a = bool(a and v[j] >= 0.9 * I['vma5'][j])
    b = bool(I['dif'][t] > I['dea'][t])
    w0 = max(0, t - 59); Li = w0 + int(np.argmin(l[w0:t + 1])); L = l[Li]
    cc = False; retest = None
    if t - Li >= 5 and Li + 3 <= t - 1:
        R = Li + 3 + int(np.argmin(l[Li + 3:t])); rally = h[Li:R + 1].max() >= L * (1 + 2 * I['atrp'][Li])
        if l[R] > L * 1.002 and I['dif'][R] > I['dif'][Li] and rally and c[t] > l[R] * (1 + 0.5 * I['atrp'][t]):
            cc = True; retest = (R, float(l[R]))
    return a, b, cc, dict(low_i=Li, low=float(L), retest=retest)

# ---------------- 右侧三层（2026-12-17b）：触发 → 质量分定仓位 → MA20 离场 ----------------
RS_ITEMS = ['量能放大', '站上 MA20 且上拐', 'DIF 在零轴上方', 'BOLL 带宽扩张']
def rside_series(I, st, start=80):
    """触发：进入右侧确认（三选二 + 近 40 日有超卖 / 抛售高潮 / 底背离）先上半仓；
    质量分 4 项（5 日均量 > 20 日均量、收盘站上 MA20 且 MA20 高于 5 日前、DIF > 0、布林带宽大于 5 日前）满足 ≥ 2 项加满；
    连续 2 日收盘低于 MA20 全部离场。第 t 天收盘的状态，第 t+1 天收盘执行。"""
    c = I['c']; N = len(c)
    with np.errstate(invalid='ignore'):
        m20up = np.r_[np.zeros(5, bool), I['ma20'][5:] > I['ma20'][:-5]]
        bw = I['bu'] - I['bl']
        items = np.zeros((N, 4), bool)
        items[:, 0] = I['vma5'] > I['vma20']
        items[:, 1] = (c > I['ma20']) & m20up
        items[:, 2] = I['dif'] > 0
        items[5:, 3] = bw[5:] > bw[:-5]
        below_now = c < I['ma20']
    q = items.sum(1)
    below = np.zeros(N, int)
    for t in range(1, N): below[t] = below[t - 1] + 1 if below_now[t] else 0
    pos = np.zeros(N); inn = 0.0
    for t in range(start, N):
        if inn and below[t] >= 2: inn = 0.0
        elif st[t] == 3 or inn:
            if inn == 0 and st[t] == 3: inn = 0.5
            if inn > 0 and q[t] >= 2: inn = 1.0
        pos[t] = inn
    return dict(items=items, q=q, below=below, pos=pos, m20up=m20up)

def rside_now(I, rs, t, need, d):
    """页面与立场用的当日右侧状态"""
    c = I['c']; it = rs['items'][t]; bw = I['bu'] - I['bl']
    notes = [f"5 日均量 {I['vma5'][t]:,.0f} 万手{'高于' if it[0] else '不高于'} 20 日均量 {I['vma20'][t]:,.0f} 万手",
             f"收盘 {c[t]:,.2f} {'高于' if c[t] > I['ma20'][t] else '低于'} MA20 {I['ma20'][t]:,.2f}；MA20 较 5 日前 {(I['ma20'][t] / I['ma20'][t - 5] - 1) * 100:+.2f}%",
             f"DIF {I['dif'][t]:+.2f}",
             f"带宽 {bw[t] / I['ma20'][t] * 100:.1f}%，5 日前 {bw[t - 5] / I['ma20'][t - 5] * 100:.1f}%"]
    pos, pp = float(rs['pos'][t]), float(rs['pos'][t - 1])
    since = t
    while since > 0 and rs['pos'][since - 1] == rs['pos'][t]: since -= 1
    lab = {0.0: '空仓', 0.5: '半仓', 1.0: '满仓'}
    return dict(pos=pos, pos_prev=pp, label=lab.get(pos, f'{pos:.0%}'), since=d[since], days=int(t - since + 1),
                q=int(rs['q'][t]), items=[dict(k=RS_ITEMS[i], ok=bool(it[i]), note=notes[i]) for i in range(4)],
                ma20=round(float(I['ma20'][t]), 2), need_ma20=round(float(need['ma20']), 2), below=int(rs['below'][t]),
                exit_today=bool(pp > 0 and pos == 0), enter_today=bool(pp == 0 and pos > 0), add_today=bool(pp == 0.5 and pos == 1.0))

def stage_series(I, E):
    c = I['c']; N = len(c); st = np.full(N, 5); kk = np.zeros(N, int); lowref = np.full(N, np.nan)
    rsi6 = I['rsi6']
    for t in range(80, N):
        a, b, cc, info = confirm_at(I, t); k = a + b + cc; kk[t] = k
        up = c[t] > I['ma20'][t] > I['ma60'][t]
        dn = c[t] < I['ma20'][t] < I['ma60'][t]
        over = rsi6[t] < 20 or I['bpos'][t] < 0.1 or I['z20'][t] < -2
        def valid_recent(mask, w=15):
            idx = np.where(mask[max(0, t - w + 1):t + 1])[0]
            if not len(idx): return None
            s = max(0, t - w + 1) + idx[-1]
            return s if I['l'][s:t + 1].min() >= I['l'][s] else None   # 事件之后没有再创新低
        s_sc = valid_recent(E['sc']); s_div = valid_recent(E['bdiv'])
        ctx = (np.nanmin(rsi6[t - 40:t + 1]) < 25 or E['sc'][t - 40:t + 1].any() or E['bdiv'][t - 40:t + 1].any())
        if up: s = 4
        elif k >= 2 and ctx: s = 3
        elif s_sc is not None: s = 2            # 日线底背离在回测里偏弱（见信号回测），不作为止跌依据
        elif dn and over: s = 1
        elif dn: s = 0
        else: s = 5
        st[t] = s; lowref[t] = info['low']
    return st, kk, lowref

def nextday_need(I):
    """明天收盘至少多少，才能满足：站上 MA5 / MA10 / MA20、MACD 金叉（或保持金叉）"""
    c = I['c']; t = len(c) - 1
    need = {f'ma{n}': float(c[t - n + 2:t + 1].sum() / (n - 1)) for n in (5, 10, 20)}
    e12, e26, dea = I['e12'][t], I['e26'][t], I['dea'][t]
    need['macd'] = float((dea - (1 - A12) * e12 + (1 - A26) * e26) / (A12 - A26))
    # 价格横在今天收盘不动，几天后金叉
    E12, E26, D = e12, e26, dea; eta = None
    for k in range(1, 21):
        E12 = A12 * c[t] + (1 - A12) * E12; E26 = A26 * c[t] + (1 - A26) * E26; dif = E12 - E26; D = A9 * dif + (1 - A9) * D
        if (dif > D) != (I['dif'][t] > I['dea'][t]): eta = k; break
    need['macd_eta_flat'] = eta
    return need


# ---------------- 汇聚价位 ----------------
WGT = {'一年低点': 2, '一年高点': 2, '前高': 1.5, '前低': 1.5, 'MA20': 1.5, 'MA60': 1.5, '回撤': 1, 'MA10': 1, 'MA5': 1, '布林上轨': 1, '布林下轨': 1,
       '60分': 0.5, '今开': 0.5, '昨收': 0.5, '整数关口': 0.3}
def confluence(I, I60, piv, last, today_open, prev_close, code):
    c = I['c']; t = len(c) - 1; now = c[t]; atr = I['atr'][t]
    cand = []
    add = lambda v, src, w: cand.append((float(v), src, w)) if v and v == v else None
    for n, w in ((5, 1), (10, 1), (20, 1.5), (60, 1.5)): add(I[f'ma{n}'][t], f'MA{n}', w)
    add(I['bu'][t], '布林上轨', 1); add(I['bl'][t], '布林下轨', 1)
    if I60 is not None:
        u = len(I60['c']) - 1
        for n in (20, 60): add(I60[f'ma{n}'][u], f'60分 MA{n}', 0.5)
        add(I60['bu'][u], '60分上轨', 0.5); add(I60['bl'][u], '60分下轨', 0.5)
    leg = None
    if last and piv:
        p0 = piv[-1]; hi, lo = (p0[1], last[1]) if p0[2] == 'H' else (last[1], p0[1])
        if abs(hi / lo - 1) > 0.04:
            leg = dict(dir='down' if p0[2] == 'H' else 'up', start=p0, end=last)
            for r in (0.382, 0.5, 0.618):
                v = lo + r * (hi - lo) if leg['dir'] == 'down' else hi - r * (hi - lo)
                add(v, f'回撤 {r:g}', 1)
    i0 = t - 250
    for (i, p, k) in piv:
        if i >= i0: add(p, f'{"前高" if k == "H" else "前低"} {DATES[code][i][2:].replace("-", "/")}', 1.5)
    y0 = max(0, t - 249)
    add(I['l'][y0:].min(), '一年低点', 2); add(I['h'][y0:].max(), '一年高点', 2)
    add(today_open, '今开', 0.5); add(prev_close, '昨收', 0.5)
    step = 100
    for k in range(-2, 3): add(math.floor(now / step) * step + k * step, '整数关口', 0.3)
    cand = [x for x in cand if abs(x[0] / now - 1) < 0.22]
    cand.sort(); zones = []; tol = 0.3 * atr; maxw = 0.6 * atr
    for v, s, w in cand:
        if zones and v - zones[-1]['hi'] <= tol and v - zones[-1]['lo'] <= maxw: z = zones[-1]; z['hi'] = v; z['src'].append(s); z['w'] += w; z['vals'].append(v)
        else: zones.append(dict(lo=v, hi=v, src=[s], w=w, vals=[v]))
    out = []
    for z in zones:
        if z['w'] < 1: continue
        mid = float(np.average(z['vals']))
        order = sorted(range(len(z['src'])), key=lambda k: -WGT.get(z['src'][k].split(' ')[0], 1))
        z['src'] = [z['src'][k] for k in order]
        side = '压力' if mid > now * 1.0015 else '支撑' if mid < now * 0.9985 else '现价附近'
        out.append(dict(lo=round(z['lo'], 2), hi=round(z['hi'], 2), mid=round(mid, 2), side=side, w=round(z['w'], 1),
                        src=list(dict.fromkeys(z['src'])), dist=round(mid / now - 1, 4)))
    up = sorted([z for z in out if z['side'] == '压力'], key=lambda z: z['mid'])[:5]
    dn = sorted([z for z in out if z['side'] == '支撑'], key=lambda z: -z['mid'])[:5]
    return up, dn, leg


# ---------------- 信号回测 ----------------
def fwd_paths(I, mask, H):
    c = I['c']; lr = np.log(c); out = []; last = -999
    for t in np.where(mask)[0]:
        if t + H >= len(c) or not I['sd20'][t] == I['sd20'][t]: continue
        p = lr[t + 1:t + H + 1] - lr[t]
        out.append(dict(t=int(t), z=p / (I['sd20'][t] * math.sqrt(H)), new=(t - last) > H)); last = t
    return out

def signal_stats(sets, H, sd_now):
    """sets: [(I, mask, code)]；两个指数合并后按日期去重计独立事件；返回按今天波动缩放后的分布"""
    ev = []
    for I, m, code in sets:
        for e in fwd_paths(I, m, H): e['g'] = GIDX[DATES[code][e['t']]]; ev.append(e)
    if not ev: return None
    ev.sort(key=lambda e: e['g']); last = -999
    for e in ev: e['new'] = (e['g'] - last) > H; last = e['g']
    theta = 0.5 * sd_now * math.sqrt(H)
    P = np.array([e['z'] for e in ev]) * sd_now * math.sqrt(H)
    end = P[:, -1]; lab = classify(P, theta)
    nind = int(sum(e['new'] for e in ev))
    return dict(n=len(ev), nind=nind, up=float((end > 0).mean()), mean=float(np.mean(np.exp(end) - 1)), med=float(np.median(np.exp(end) - 1)),
                q10=float(np.percentile(np.exp(end) - 1, 10)), q90=float(np.percentile(np.exp(end) - 1, 90)),
                p3=three(P, theta).tolist(), ps=(np.bincount(lab, minlength=5) / len(lab)).tolist(),
                mdd=float(np.median(np.minimum(P.min(1), 0))))


# ---------------- 规则回测 ----------------
def rule_backtest(I, st, kk, start, rs=None):
    """2026-12-17b 起回测的是右侧三层规则（rside_series 的仓位：0 / 半仓 / 满仓），对比同均值恒定仓位"""
    c = I['c']; N = len(c); r = np.zeros(N); r[1:] = c[1:] / c[:-1] - 1
    rs = rs or rside_series(I, st)
    pos = np.zeros(N); pos[start:] = rs['pos'][start:]
    trades = int((np.abs(np.diff(pos[start:])) > 0).sum())
    LAG = 2   # 第 t 天收盘出信号，第 t+1 天收盘成交，从 t+2 天的涨跌开始计入
    COST = 0.001   # 2026-12-18a：仓位每变动 1 个单位扣 0.1%（ETF 佣金 + 滑点，单边），恒定仓位不交易不扣
    def series(p):
        g = p[start:N - LAG] * r[start + LAG:N]
        dp = np.abs(np.diff(p[start - 1:N - LAG])) if start > 0 else np.abs(np.diff(np.r_[0, p[:N - LAG]]))
        return g - COST * dp[:len(g)]
    def stat(p):
        ret = series(p); eq = np.cumprod(1 + ret); yrs = len(ret) / 244
        dd = float((eq / np.maximum.accumulate(eq) - 1).min())
        return dict(cagr=float(eq[-1] ** (1 / yrs) - 1), mdd=dd, vol=float(ret.std() * math.sqrt(244)), sharpe=float(ret.mean() / ret.std() * math.sqrt(244)) if ret.std() > 0 else None)
    avg = float(pos[start:N - LAG].mean()); cst = np.full(N, avg)
    a, b = series(pos), series(cst); act = a - b
    sh = lambda x: x.mean() / x.std() * math.sqrt(244)
    rng = np.random.default_rng(1); L = len(a); blk = 20; dif = []
    for _ in range(1000):   # 20 日分块自助法：夏普差的 95% 区间
        idx = np.concatenate([np.arange(s0, s0 + blk) for s0 in rng.integers(0, L - blk, L // blk)])
        dif.append(sh(a[idx]) - sh(b[idx]))
    lo, hi = (float(x) for x in np.percentile(dif, [2.5, 97.5]))
    verdict = 'better' if lo > 0 else 'worse' if hi < 0 else 'ns'
    return dict(start=DATES_CUR[start], cost=COST, rule=stat(pos), const=stat(cst), full=stat(np.ones(N)), avg=avg, trades=int(trades), lag=LAG,
                sharpe_diff=float(sh(a) - sh(b)), ci=[lo, hi], t_active=float(act.mean() / act.std() * math.sqrt(L)), verdict=verdict,
                share={STAGES[s]: float((st[start:] == s).mean()) for s in range(6)})


# ---------------- 阶段条件概率 ----------------
def stage_cond(Is, STs, H, K=20):
    """各阶段之后 H 日的涨跌分布（两指数合并，按当时波动标准化）；
    外样本：每 5 个交易日一个锚点，只用锚点前已到期的样本，阶段频率向全样本收缩（K = 收缩强度），与「不分阶段」比 Brier"""
    obs = []
    for code, I in Is.items():
        st = STs[code][0]; lr = np.log(I['c']); N = len(lr)
        for t in range(80, N - H):
            sd = I['sd20'][t]
            if not sd == sd: continue
            p = lr[t + 1:t + H + 1] - lr[t]; s_ = sd * math.sqrt(H)
            obs.append((GIDX[DATES[code][t]], code, int(st[t]), p[-1] / s_, min(p.min(), 0) / s_))
    g = np.array([o[0] for o in obs]); C = np.array([o[1] for o in obs]); S = np.array([o[2] for o in obs])
    Z = np.array([o[3] for o in obs]); DD = np.array([o[4] for o in obs])
    Y = np.eye(3)[np.where(Z > 0.5, 0, np.where(Z < -0.5, 2, 1))]
    rows = []
    for s in range(6):
        m = S == s
        if not m.any(): rows.append(None); continue
        nep = 0
        for code in Is:   # 阶段段数：连续处于同一阶段算一段
            st = STs[code][0][80:]; nep += int(((st == s) & np.r_[True, st[:-1] != s]).sum())
        rows.append(dict(n=int(m.sum()), nep=nep, p3=Y[m].mean(0).tolist(), up=float((Z[m] > 0).mean()),
                         zq=np.percentile(Z[m], [10, 50, 90]).tolist(), zdd=float(np.median(DD[m]))))
    base = dict(n=len(Z), p3=Y.mean(0).tolist(), up=float((Z > 0).mean()), zq=np.percentile(Z, [10, 50, 90]).tolist(), zdd=float(np.median(DD)))
    res = []
    for code, start in (('000001', '2019-01-02'), ('000688', '2020-11-02')):
        for i in np.where(C == code)[0][::5]:
            gi = g[i]
            if DATES['000001'][gi] < start: continue
            tr = g + H <= gi
            if tr.sum() < 500: continue
            fa = Y[tr].mean(0); ms = tr & (S == S[i]); ns = int(ms.sum())
            pc = (ns * (Y[ms].mean(0) if ns else fa) + K * fa) / (ns + K)
            res.append((code, ((pc - Y[i]) ** 2).sum(), ((fa - Y[i]) ** 2).sum()))
    oos = {}
    for code in ('000001', '000688', 'all'):
        R = [r for r in res if code == 'all' or r[0] == code]
        bc = np.array([r[1] for r in R]); bu = np.array([r[2] for r in R]); L = len(bc)
        rng = np.random.default_rng(1); bs = []
        for _ in range(2000):   # 4 个锚点（20 个交易日）一块的自助法
            ix = np.concatenate([np.arange(s0, s0 + 4) for s0 in rng.integers(0, L - 4, L // 4)])
            bs.append(1 - bc[ix].mean() / bu[ix].mean())
        oos[code] = dict(n=L, bss=float(1 - bc.mean() / bu.mean()), ci=np.percentile(bs, [2.5, 97.5]).tolist())
    return dict(H=H, rows=rows, base=base, oos=oos, K=K)

def confirm_a_series(I):
    return np.array([confirm_at(I, t)[0] if t >= 80 else False for t in range(len(I['c']))])

def vol_factor(Is, As, H=5):
    """收盘在 MA10 下方的日子里：未来 H 日「放量站上 MA10」的比例 ÷「站上 MA10」的比例（两指数合并）"""
    n = ym = ya = 0
    for code, I in Is.items():
        c = I['c']; A = As[code]
        for t in range(80, len(c) - H):
            if c[t] < I['ma10'][t]:
                n += 1; ym += bool((c[t + 1:t + H + 1] > I['ma10'][t + 1:t + H + 1]).any()); ya += bool(A[t + 1:t + H + 1].any())
    return dict(f=ya / ym, n=n, p_ma=ym / n, p_a=ya / n)

def dyn_validation(Is, As, H=5, step=5, start=300, n=2000):
    """移动价位触及概率的滚动外样本检验：每个锚点只用锚点前的日线模拟路径，逐日重算 MA10 / MACD；
    量能系数也只用锚点前已到期的样本估计。路径未按区间校准系数缩放（1 周系数接近 1）"""
    from model_idx import simulate, touch_ma, touch_macd
    rng = np.random.default_rng(7); recs = []
    for code, I in Is.items():
        c = I['c']; lr = np.log(c); N = len(c); A = As[code]
        for T in range(start, N - H, step):
            below = c[T] < I['ma10'][T]; dn = I['dif'][T] <= I['dea'][T]
            if not (below or dn): continue
            paths, _ = simulate(np.diff(lr[:T + 1]), H, n=n, rng=rng)
            recs.append(dict(code=code, g=GIDX[DATES[code][T]], below=bool(below), dn=bool(dn),
                             p_ma=touch_ma(paths, c[:T + 1], 10) if below else None, p_macd=touch_macd(paths, c[:T + 1]) if dn else None,
                             y_ma=bool((c[T + 1:T + H + 1] > I['ma10'][T + 1:T + H + 1]).any()), y_a=bool(A[T + 1:T + H + 1].any()),
                             y_macd=bool((I['dif'][T + 1:T + H + 1] > I['dea'][T + 1:T + H + 1]).any())))
    B = [x for x in recs if x['below']]
    for x in B:
        past = [z for z in B if z['g'] + H <= x['g']]
        x['f'] = (np.mean([z['y_a'] for z in past]) / max(1e-9, np.mean([z['y_ma'] for z in past]))) if len(past) >= 40 else None
    def score(p, y):
        p, y = np.array(p, float), np.array(y, float); b = float(np.mean((p - y) ** 2)); b0 = float(np.mean((y.mean() - y) ** 2))
        bins = [0, .2, .4, .6, .8, 1.01]
        rel = [[float(p[(p >= a) & (p < bb)].mean()), float(y[(p >= a) & (p < bb)].mean()), int(((p >= a) & (p < bb)).sum())] for a, bb in zip(bins[:-1], bins[1:]) if ((p >= a) & (p < bb)).sum() >= 10]
        return dict(n=len(p), pred=float(p.mean()), act=float(y.mean()), brier=b, brier0=b0, bss=1 - b / b0, rel=rel)
    out = {}
    for code in ('000001', '000688', 'all'):
        sel = lambda x: code == 'all' or x['code'] == code
        Bc = [x for x in B if sel(x)]; Bf = [x for x in Bc if x['f'] is not None]; Mc = [x for x in recs if x['dn'] and sel(x)]
        out[code] = dict(ma10=score([x['p_ma'] for x in Bc], [x['y_ma'] for x in Bc]),
                         ma10_raw_vs_vol=score([x['p_ma'] for x in Bc], [x['y_a'] for x in Bc]),
                         ma10v=score([x['p_ma'] * x['f'] for x in Bf], [x['y_a'] for x in Bf]),
                         macd=score([x['p_macd'] for x in Mc], [x['y_macd'] for x in Mc]))
    return out


# ---------------- 主程序 ----------------
DATES = {}; DATES_CUR = None; GIDX = {}
MODES = {}            # 每个指数的执行模式：timing = 按阶段分批；hold = 固定持有（择时回测明显跑输）
HOLD_SHARPE_GAP = -0.1

def load_rows(rows):
    d = [r[0] for r in rows]; a = np.array([[r[1], r[3], r[4], r[2], r[5] / 1e6] for r in rows], float)   # o h l c v(万手)
    return d, a[:, 0], a[:, 1], a[:, 2], a[:, 3], a[:, 4]

def readings(I, t):
    g = lambda k: None if I[k][t] != I[k][t] else round(float(I[k][t]), 3)
    return {k: g(k) for k in ('o', 'h', 'l', 'c', 'v', 'ma5', 'ma10', 'ma20', 'ma60', 'vma5', 'vma10', 'vma20', 'dif', 'dea', 'hist',
                              'rsi6', 'rsi12', 'rsi24', 'k', 'd', 'j', 'bu', 'ma20', 'bl', 'bpos', 'atrp', 'z20', 'cpos')}

def trend_label(I, t):
    c, m20 = I['c'][t], I['ma20'][t]; dif, dea = I['dif'][t], I['dea'][t]
    if c > m20 and dif > dea: return '多'
    if c < m20 and dif < dea: return '空'
    return '转换中'

def main():
    global DATES_CUR
    raw = json.load(open(os.path.join(WORK, 'raw.json')))
    snap = json.load(open(os.path.join(WORK, 'snap.json')))
    ev_file = os.path.join(ROOT, 'events.json'); cal_manual = json.load(open(ev_file)) if os.path.exists(ev_file) else []
    series = {'000001': raw['sh'], '000688': raw['kc']}
    k60 = raw.get('k60') or {}
    out = dict(date=snap['date'], idx={}, calendar=[], validation=[], signals={}, rules={})
    Is, Es, STs, RSs = {}, {}, {}, {}
    for code, rows in series.items():
        d, o, h, l, c, v = load_rows(rows); DATES[code] = d
        I = indicators(o, h, l, c, v); E = events_series(I); Is[code], Es[code] = I, E
        STs[code] = stage_series(I, E)
        RSs[code] = rside_series(I, STs[code][0])
    GIDX.update({x: i for i, x in enumerate(DATES['000001'])})
    for code, rows in series.items():
        I, E = Is[code], Es[code]; st, kk, lowref = STs[code]; d = DATES[code]; DATES_CUR = d
        t = len(I['c']) - 1; c = I['c']
        thr = np.nan_to_num(3 * I['atrp'], nan=0.05); thr = np.clip(thr, 0.025, 0.12)
        piv, last = zigzag(I['h'], I['l'], thr)
        I60 = None; m60 = None
        r60 = k60.get(code)
        if r60 and len(r60) > 80:
            d6, o6, h6, l6, c6, v6 = load_rows(r60); I60 = indicators(o6, h6, l6, c6, v6); E60 = events_series_60(I60)
            u = len(c6) - 1
            m60 = dict(asof=d6[u][:16], src=raw.get('k60_src', {}).get(code, '新浪 60 分钟'), r=readings(I60, u), trend=trend_label(I60, u),
                       bdiv=bool(E60['bdiv'][-12:].any()), tdiv=bool(E60['tdiv'][-12:].any()),
                       cross=('金叉' if I60['dif'][u] > I60['dea'][u] and I60['dif'][u - 1] <= I60['dea'][u - 1] else '死叉' if I60['dif'][u] < I60['dea'][u] and I60['dif'][u - 1] >= I60['dea'][u - 1] else None),
                       bars=[[d6[i][5:16], *[round(float(x[i]), 2) for x in (o6, h6, l6, c6)], round(float(v6[i]), 1),
                              *[None if I60[k][i] != I60[k][i] else round(float(I60[k][i]), 2) for k in BAR_KEYS]] for i in range(max(0, u - 63), u + 1)])
        q = snap['idx'][code]['q']
        up, dn, leg = confluence(I, I60, piv, last, q['open'], q['prev_close'], code)
        a, b, cc, info = confirm_at(I, t)
        need = nextday_need(I)
        s = int(st[t]); since = t
        while since > 0 and st[since - 1] == s: since -= 1
        # 事件列表（近 40 根日线 + 60 分钟背离）
        evl = []
        names = dict(sc=('抛售高潮', 'bull'), bd=('放量破位', 'bear'), bo=('放量突破', 'bull'), bdiv=('日线底背离', 'neutral'), tdiv=('日线顶背离', 'neutral'))
        for k, (nm, tone) in names.items():
            for i in np.where(E[k][t - 39:t + 1])[0]:
                j = t - 39 + i; evl.append(dict(d=d[j], k=nm, tone=tone, tf='日线', p=round(float(I['l'][j] if k in ('sc', 'bdiv') else I['h'][j]), 2)))
        for j in range(t - 39, t + 1):
            if (I['dif'][j] > I['dea'][j]) != (I['dif'][j - 1] > I['dea'][j - 1]):
                evl.append(dict(d=d[j], k='MACD 金叉' if I['dif'][j] > I['dea'][j] else 'MACD 死叉', tone='bull' if I['dif'][j] > I['dea'][j] else 'bear', tf='日线', p=round(float(c[j]), 2)))
        if m60 and m60['bdiv']: evl.append(dict(d=m60['asof'][:10], k='60 分钟底背离', tone='neutral', tf='60分', p=None))
        if m60 and m60['tdiv']: evl.append(dict(d=m60['asof'][:10], k='60 分钟顶背离', tone='neutral', tf='60分', p=None))
        evl.sort(key=lambda e: e['d'], reverse=True)
        # 阶段理由
        why = []
        r = readings(I, t)
        if s == 2:
            if E['sc'][t - 14:t + 1].any(): j = t - 14 + int(np.where(E['sc'][t - 14:t + 1])[0][-1]); why.append(f'{d[j][5:].replace("-", "/")} 抛售高潮：新低后收回 {(c[j] - I["l"][j]) / c[j - 1] * 100:.1f}%，收在全天振幅 {I["cpos"][j] * 100:.0f}% 位置，量是前 5 日均量的 {I["v"][j] / I["v"][j - 5:j].mean():.2f} 倍')
            if E['bdiv'][t - 14:t + 1].any(): why.append('另有日线底背离；这类背离之后 5 日上涨的比例只有约三成，不计入止跌依据')
        if m60:
            why.append(f'60 分钟{"转多" if m60["trend"] == "多" else "仍空" if m60["trend"] == "空" else "转换中"}（收盘{"高于" if m60["r"]["c"] > m60["r"]["ma20"] else "低于"} 60 分 MA20，DIF {"高于" if m60["r"]["dif"] > m60["r"]["dea"] else "低于"} DEA）')
        why.append(f'日线{"多头" if trend_label(I, t) == "多" else "空头" if trend_label(I, t) == "空" else "转换"}：收盘{"高于" if c[t] > I["ma20"][t] else "低于"} MA20，MA20 {"高于" if I["ma20"][t] > I["ma60"][t] else "低于"} MA60')
        invalid = dict(v=round(float(info['low']), 2), why='近 60 日最低点，收盘跌破则见底判断作废') if s in (2, 3) else (dict(v=dn[0]['mid'], why='最近一档支撑') if dn else None)
        conf = [
            dict(k='放量站上 MA10', ok=a, now=r['ma10'], need=round(need['ma10'], 2), note=f'明日收盘 ≥ {need["ma10"]:,.2f} 即站上明日的 MA10，当日量需不低于 5 日均量'),
            dict(k='MACD 金叉', ok=b, now=r['dif'] - r['dea'], need=round(need['macd'], 2),
                 note=(f'已金叉；明日收盘低于 {need["macd"]:,.2f} 会死叉' if b else f'明日收盘 ≥ {need["macd"]:,.2f} 即金叉；价格横盘约 {need["macd_eta_flat"]} 个交易日后金叉' if need['macd_eta_flat'] else f'明日收盘 ≥ {need["macd"]:,.2f} 即金叉')),
            dict(k='回踩不破前低且 DIF 抬高', ok=cc, now=None, need=round(info['low'], 2),
                 note=(f'回踩低点 {info["retest"][1]:,.2f} 高于前低 {info["low"]:,.2f}' if cc else f'等一次回踩：低点守住 {info["low"]:,.2f}，且回踩时 DIF 高于前低时')),
        ]
        hist_stage = [[d[i], int(st[i]), int(kk[i])] for i in range(t - 59, t + 1)]
        out['idx'][code] = dict(
            name=snap['idx'][code]['name'], asof=d[t], d=r, m60=m60,
            mtf=dict(daily=trend_label(I, t), m60=m60['trend'] if m60 else None),
            stage=dict(i=s, k=STAGES[s], since=d[since], days=t - since + 1, why=why), confirm=conf, nconf=int(a + b + cc), need=need,
            invalid=invalid, levels=dict(up=up, dn=dn), leg=None if not leg else dict(dir=leg['dir'], a=[d[leg['start'][0]], round(float(leg['start'][1]), 2)], b=[d[leg['end'][0]], round(float(leg['end'][1]), 2)],
                pct=round(float(leg['end'][1] / leg['start'][1] - 1), 4), fib=[[r_, round(float((leg['end'][1] + r_ * (leg['start'][1] - leg['end'][1]))), 2)] for r_ in (0.382, 0.5, 0.618)]),
            swings=[[d[i], round(float(p), 2), k] for (i, p, k) in piv if i >= t - 249] + ([[d[last[0]], round(float(last[1]), 2), last[2] + '?']] if last else []),
            legs=[[d[piv[j][0]], d[piv[j + 1][0]], round(float(piv[j + 1][1] / piv[j][1] - 1), 4), int(piv[j + 1][0] - piv[j][0])] for j in range(len(piv) - 1) if piv[j][0] >= t - 249]
                 + ([[d[piv[-1][0]], d[last[0]], round(float(last[1] / piv[-1][1] - 1), 4), int(last[0] - piv[-1][0])]] if last and piv else []),
            events=evl[:10], stages=hist_stage, rside=rside_now(I, RSs[code], t, need, d),
            kd=[[d[i], *[round(float(x[i]), 2) for x in (I['o'], I['h'], I['l'], c)], round(float(I['v'][i]), 1),
                 *[None if I[k][i] != I[k][i] else round(float(I[k][i]), 2) for k in BAR_KEYS]] for i in range(max(0, t - 249), t + 1)])
    # 信号回测：上证 + 科创50 合并
    sets = lambda key: [(Is[c_], Es[c_][key]) for c_ in Is]
    def stage_entry(code, sidx):
        st = STs[code][0]; m = np.zeros(len(st), bool); m[1:] = (st[1:] == sidx) & (st[:-1] != sidx); return m
    sig_defs = [('抛售高潮', lambda c_: Es[c_]['sc']), ('日线底背离', lambda c_: Es[c_]['bdiv']), ('放量破位', lambda c_: Es[c_]['bd']),
                ('放量突破', lambda c_: Es[c_]['bo']), ('进入右侧确认', lambda c_: stage_entry(c_, 3)), ('进入止跌待确认', lambda c_: stage_entry(c_, 2)),
                ('全部交易日', lambda c_: np.r_[np.zeros(80, bool), np.ones(len(Is[c_]['c']) - 80, bool)])]
    for code in Is:
        I = Is[code]; t = len(I['c']) - 1; sd_now = float(I['sd20'][t]); out['signals'][code] = {}
        for H in (5, 20):
            res = {}
            for nm, f in sig_defs:
                stt = signal_stats([(Is[c_], f(c_), c_) for c_ in Is], H, sd_now)
                if stt: res[nm] = stt
            base = res['全部交易日']
            for nm, x in res.items():
                se = math.sqrt(max(1e-9, base['up'] * (1 - base['up'])) / max(1, x['nind']))
                x['z_up'] = (x['up'] - base['up']) / se; x['sig'] = abs(x['z_up']) >= 1.96 and x['nind'] >= 15
            out['signals'][code][str(H)] = res
        # 当前生效的信号：用于结构修正层
        st, kk, _ = STs[code]; E = Es[code]; act = None
        if E['sc'][t - 2:t + 1].any(): act = '抛售高潮'
        elif st[t] == 3 and st[t - 3:t].min() != 3: act = '进入右侧确认'
        elif E['bdiv'][t - 2:t + 1].any(): act = '日线底背离'
        elif E['bd'][t - 2:t + 1].any(): act = '放量破位'
        elif E['bo'][t - 2:t + 1].any(): act = '放量突破'
        out['idx'][code]['active'] = act
    # 阶段条件概率（两指数合并）+ 每个指数按今天波动换算成涨跌幅
    out['stage_cond'] = {}
    for H in (5, 20):
        sc = stage_cond(Is, STs, H); out['stage_cond'][str(H)] = sc
    for code in Is:
        I = Is[code]; t = len(I['c']) - 1; sd = float(I['sd20'][t]); out['idx'][code]['stage_pct'] = {}
        for H in (5, 20):
            k = sd * math.sqrt(H); sc = out['stage_cond'][str(H)]
            cv = lambda rw: None if rw is None else dict(q=[float(math.exp(z * k) - 1) for z in rw['zq']], dd=float(math.exp(rw['zdd'] * k) - 1))
            out['idx'][code]['stage_pct'][str(H)] = dict(rows=[cv(rw) for rw in sc['rows']], base=cv(sc['base']))
    # 放量站上 MA10 的量能系数，与移动价位触及概率的外样本检验
    As = {code: confirm_a_series(Is[code]) for code in Is}
    out['vol_factor'] = vol_factor(Is, As)
    out['dyn_val'] = dyn_validation(Is, As)
    # 规则回测
    for code, start_date in (('000001', '2019-01-02'), ('000688', '2020-11-02')):
        d = DATES[code]; DATES_CUR = d; start = next(i for i, x in enumerate(d) if x >= start_date)
        start = max(start, 80); st, kk, _ = STs[code]
        out['rules'][code] = rule_backtest(Is[code], st, kk, start, RSs[code])
        out['rules'][code]['rule_name'] = '右侧三层：三选二触发半仓、质量分 ≥ 2 加满、连续 2 日收破 MA20 离场'
        # 2026-12-09a：择时规则的夏普比率比同均值恒定仓位低 0.1 以上（上证回测 −0.24，95% 区间整段 < 0），该指数改为「固定持有」：
        # 阶段与确认清单只作提示，不分批、不因阶段调仓、不因失效位减仓（同期回测里 60 日低点止损同样跑输持有）
        rb = out['rules'][code]; rb['mode'] = 'hold' if rb['sharpe_diff'] <= HOLD_SHARPE_GAP else 'timing'
        # 只附加诊断结果。历史信号在当日可见范围内计算。
        try:
            from audit import walk_forward
            rb['audit'] = walk_forward(Is[code]['c'], RSs[code]['pos'], start, HOLD_SHARPE_GAP)
        except Exception as err:
            print('✗ 滚动验证未生成', code, type(err).__name__)
    MODES.update({c: out['rules'][c]['mode'] for c in out['rules']})
    # 事件日历：手工维护 + 联储日程
    today = snap['date']
    cal = [e for e in cal_manual if e['d'] >= today]
    try:
        fc = snap['macro']['us_economy']['fomc_calendar']
        for m in fc.get('upcoming', [])[:1] or ([dict(decision_date=fc['next'])] if fc.get('next') else []):
            dd = m['decision_date']
            if dd >= today and not any(e['k'].startswith('美联储') for e in cal):
                nd = (dt.date.fromisoformat(dd) + dt.timedelta(days=1)).isoformat()
                cal.append(dict(d=nd, k='美联储利率决议', note=f'美东 {dd[5:].replace("-", "/")}，北京时间次日凌晨公布', scope='全部'))
    except Exception: pass
    out['calendar'] = sorted(cal, key=lambda e: e['d'])[:8]
    # 口径核对：本地计算 vs 监测站（同一交易日才比）
    mon = snap.get('monitor') or {}
    mt = mon.get('tech') or {}
    for code in Is:
        x = mt.get(code); I = Is[code]; t = len(I['c']) - 1
        if not x or x.get('asof') != DATES[code][t]: continue
        pairs = [('MA5', I['ma5'][t], x['ma']['ma5']), ('MA10', I['ma10'][t], x['ma']['ma10']), ('MA20', I['ma20'][t], x['ma']['ma20']), ('MA60', I['ma60'][t], x['ma']['ma60']),
                 ('DIF', I['dif'][t], x['macd']['dif']), ('DEA', I['dea'][t], x['macd']['dea']), ('RSI6', I['rsi6'][t], x['rsi']['rsi6']), ('RSI24', I['rsi24'][t], x['rsi']['rsi24']),
                 ('K', I['k'][t], x['kdj']['k']), ('D', I['d'][t], x['kdj']['d']), ('布林上轨', I['bu'][t], x['boll']['upper']), ('布林下轨', I['bl'][t], x['boll']['lower'])]
        for k, a_, b_ in pairs:
            out['validation'].append(dict(code=code, k=k, ours=round(float(a_), 2), mon=round(float(b_), 2), diff=round(float(a_ - b_), 2), ok=abs(a_ - b_) <= max(0.06, abs(b_) * 0.0005)))
    # 今日立场（阶段 + 当天变化）与近几日按同一规则回算的立场（台账缺记录时补入，标注回算）
    import stance as SG
    try: Lp = json.load(open(os.path.join(WORK, 'ledger_prev.json')))
    except Exception: Lp = {}
    def stance_for(t, inv_prev_map, inv_now_map):
        F, days = {}, {}
        for code in ('000001', '000688'):
            st, kk, lowref = STs[code]
            tc = len(Is[code]['c']) - 1 - (t0 - t)          # 两个指数按距最新一天的偏移对齐
            assert DATES[code][tc] == DATES['000001'][t]
            F[code] = SG.facts_at(Is[code], st, kk, lowref, tc, inv_prev_map.get(code), inv_now_map.get(code), RSs[code])
            sn = tc
            while sn > 0 and st[sn - 1] == st[tc]: sn -= 1
            days[code] = tc - sn + 1
        s = SG.build(F, days, MODES)
        s['ref'] = {c: dict(close=f['close'], atrp=f['atrp_now'], inv=f['inv'], ma10=f['ma10'], k=f['k'], s=SG.STAGES[f['s']]) for c, f in F.items()}
        return s, F
    t0 = len(Is['000001']['c']) - 1; dd = DATES['000001']
    prev = next((e for e in reversed(Lp.get('stance', [])) if e['date'] == dd[t0 - 1]), None)
    inv_prev = {c: r.get('inv') for c, r in prev['ref'].items()} if prev else {}
    inv_now = {c: (out['idx'][c]['invalid'] or {}).get('v') for c in ('000001', '000688')}
    s_today, F_today = stance_for(t0, inv_prev, inv_now)
    hist = []
    for t in range(t0 - 6, t0):
        s, _ = stance_for(t, {}, {}); s['date'] = dd[t]; hist.append(s)
    out['stance'] = dict(today=dict(s_today, date=dd[t0]), facts=F_today, hist=hist)
    # 人工研判（对话里给出的原值，按规则机械结算）
    out['manual_seed'] = json.load(open(os.path.join(ROOT, 'manual_seed.json'))) if os.path.exists(os.path.join(ROOT, 'manual_seed.json')) else []
    json.dump(out, open(os.path.join(ROOT, 'tech_out.json'), 'w'), ensure_ascii=False, default=float)
    for code in out['idx']:
        x = out['idx'][code]
        print(code, x['stage']['k'], f"确认 {x['nconf']}/3", '信号', x['active'], '压力', [z['mid'] for z in x['levels']['up'][:3]], '支撑', [z['mid'] for z in x['levels']['dn'][:3]])
        print('  阶段', {H: (round(v['oos']['all']['bss'], 3), [round(x, 3) for x in v['oos']['all']['ci']]) for H, v in out['stage_cond'].items()}, '量能系数', round(out['vol_factor']['f'], 3),
              '移动触及 BSS', {k: round(v['bss'], 3) for k, v in out['dyn_val']['all'].items()})
        rb = out['rules'][code]; print('  模式', rb['mode'], '规则', {k: round(v, 3) for k, v in rb['rule'].items() if v is not None}, '恒定', {k: round(v, 3) for k, v in rb['const'].items() if v is not None}, '均仓', round(rb['avg'], 2),
                                       '夏普差', round(rb['sharpe_diff'], 2), [round(x, 2) for x in rb['ci']], rb['verdict'])

def events_series_60(I):
    """60 分钟只看背离"""
    l, h = I['l'], I['h']; N = len(l); bdiv = np.zeros(N, bool); tdiv = np.zeros(N, bool)
    for t in range(100, N):
        if l[t] <= l[t - 3:t + 1].min():
            j = t - 96 + int(np.argmin(l[t - 96:t - 12]))
            if l[t] < l[j] and I['dif'][t] > I['dif'][j] and I['dif'][t] < 0: bdiv[t] = True
        if h[t] >= h[t - 3:t + 1].max():
            j = t - 96 + int(np.argmax(h[t - 96:t - 12]))
            if h[t] > h[j] and I['dif'][t] < I['dif'][j] and I['dif'][t] > 0: tdiv[t] = True
    return dict(bdiv=bdiv, tdiv=tdiv)

if __name__ == '__main__':
    main()
