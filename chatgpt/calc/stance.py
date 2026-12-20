"""今日立场：阶段定底色，当天变化定标题；并给出下一交易日对昨日立场的复盘口径。
规则按顺序取第一条满足的（ATR 用前一日的 ATR%，量比 = 当日量 / 前一日的 5 日均量）：
  1 破位/转弱  任一指数收盘跌破昨天的失效位，或阶段降级到 超跌/下跌，或跌幅 ≥ 1 倍 ATR 且收在全天下部
  2 确认推进  任一指数确认项比昨天多，或进入 右侧确认/上升
  2b 抛售高潮  任一指数由 下跌/超跌 进入止跌待确认（只说明可能见底，不是买点）
  3 放量反弹  有指数涨幅 ≥ 0.5 倍 ATR 且量 ≥ 5 日均量，没有指数跌幅 ≥ 0.5 倍 ATR
  4 缩量反弹  同上但量 < 5 日均量
  5 回落      任一指数跌幅 ≥ 0.5 倍 ATR 且收在全天下半部
  6 横盘      以上都不满足
右侧三层（2026-12-17b，择时模式的指数）：三选二触发先上半仓 → 质量分 ≥ 2/4 加满 → 连续 2 日收盘跌破 MA20 全部离场。
  当天发生的仓位变化优先作为标题：离场（防守）> 失效位 / 阶段降级 > 触发半仓 / 加满（进攻）> 确认推进但仓位不变。
执行模式（2026-12-09a）：择时回测明显跑输恒定仓位的指数为「固定持有」（modes[code] == 'hold'），
  它的失效位、阶段降级、确认推进、抛售高潮不再触发 1 / 2 / 2b 条（不分批、不减仓），只在副标题里如实描述；
  3–6 条按涨跌描述行情，两个指数都参与。
复盘（下一交易日按收盘机械判定，ATR 用立场当天的 ATR%）：
  防守（破位 / 回落 / 抛售高潮）：任一指数跌幅 ≥ 0.5 倍 ATR → 对；否则任一涨幅 ≥ 0.5 倍 ATR → 错（错过反弹）；否则 中性
  观望（放量 / 缩量反弹、横盘）：任一跌幅 ≥ 0.5 倍 ATR → 对；任一涨幅 ≥ 1 倍 ATR → 错（错过反弹）；否则 中性
  进攻（确认推进）：两个指数都没跌且至少一个涨幅 ≥ 0.5 倍 ATR → 对；任一跌幅 ≥ 0.5 倍 ATR → 错；否则 中性
"""
STAGES = ['下跌', '超跌', '止跌待确认', '右侧确认', '上升', '震荡']
NAMES = {'000001': '上证', '000688': '科创50'}
POSTURE = {'break': '防守', 'pullback': '防守', 'climax': '防守', 'confirm': '进攻', 'bounce_vol': '观望', 'bounce_thin': '观望', 'flat': '观望'}

def pt(v): return f'{v:,.2f}'
def pct(x): return f'{x * 100:+.2f}%'

def need_ma10(c, t): return float(c[t - 8:t + 1].sum() / 9)

def facts_at(I, st, kk, lowref, t, inv_prev=None, inv_now=None, rs=None):
    """单个指数在第 t 天的当日事实；inv_prev = 昨天公布的失效位（没有则按昨天的 60 日低点回算，仅限止跌待确认 / 右侧确认）"""
    c, v = I['c'], I['v']
    s, sp = int(st[t]), int(st[t - 1])
    if inv_prev is None and sp in (2, 3): inv_prev = float(lowref[t - 1])
    if inv_now is None and s in (2, 3): inv_now = float(lowref[t])
    atr = float(I['atrp'][t - 1]); chg = float(c[t] / c[t - 1] - 1)
    nm = need_ma10(c, t)
    return dict(close=round(float(c[t]), 2), chg=round(chg, 5), atrp=round(atr, 5), atrp_now=round(float(I['atrp'][t]), 5), ratr=round(chg / atr, 3),
                vr=round(float(v[t] / I['vma5'][t - 1]), 3), cpos=round(float(I['cpos'][t]), 3),
                s=s, sp=sp, k=int(kk[t]), kp=int(kk[t - 1]), inv_prev=None if inv_prev is None else round(inv_prev, 2),
                inv=None if inv_now is None else round(inv_now, 2), broke=bool(inv_prev is not None and c[t] < inv_prev),
                ma10=round(nm, 2), ma10gap=round(nm / float(c[t]) - 1, 4),
                pos=None if rs is None else float(rs['pos'][t]), pos_prev=None if rs is None else float(rs['pos'][t - 1]),
                q=None if rs is None else int(rs['q'][t]), below=None if rs is None else int(rs['below'][t]), ma20=round(float(I['ma20'][t]), 2))

def decide(F, modes=None):
    """F: {code: facts}，modes: {code: 'timing' | 'hold'}；返回立场 dict(kind, tone, title, sub, posture)"""
    codes = [c for c in ('000001', '000688') if c in F]
    tcodes = [c for c in codes if (modes or {}).get(c, 'timing') != 'hold']   # 只有择时模式的指数能触发调仓类立场
    nm = lambda c: NAMES[c]
    ks = [F[c]['k'] for c in codes]
    conf = f'均 {ks[0]}/3' if len(set(ks)) == 1 else '、'.join(f'{nm(c)} {F[c]["k"]}/3' for c in codes)
    # 0 右侧离场：连续 2 日收盘跌破 MA20（只看择时模式的指数）
    ex = [c for c in tcodes if F[c].get('pos_prev') and F[c].get('pos') == 0]
    if ex:
        c = ex[0]; return dict(kind='break', tone='crit', title=f'{nm(c)}连续 2 日收破 MA20 {F[c]["ma20"]:,.0f}：右侧仓位全部离场')
    # 1 破位 / 转弱
    br = [c for c in tcodes if F[c]['broke']]
    dg = [c for c in tcodes if F[c]['s'] in (0, 1) and F[c]['sp'] not in (0, 1)]
    sl = [c for c in tcodes if F[c]['ratr'] <= -1 and F[c]['cpos'] <= 0.25]
    if br or dg or sl:
        if br:
            c = br[0]; f = F[c]
            tail = f'，退回{STAGES[f["s"]]}' if f['s'] != f['sp'] else ''
            title = f'{nm(c)}跌破失效位 {f["inv_prev"]:,.0f}{tail}：右侧仓位离场，等下一次触发'
        elif dg:
            c = dg[0]; title = f'{nm(c)}退回{STAGES[F[c]["s"]]}：暂停新增'
        else:
            c = sl[0]; title = f'{nm(c)}急跌 {pct(F[c]["chg"])}，收在低位：暂停新增'
        return dict(kind='break', tone='crit', title=title)
    # 2 右侧触发 / 加满，或确认推进
    en = [c for c in tcodes if F[c].get('pos') is not None and F[c]['pos'] > (F[c].get('pos_prev') or 0)]
    if en:
        c = en[0]; f = F[c]
        if not f['pos_prev']: title = f'{nm(c)}右侧触发（确认 {f["k"]}/3）：先上{"满仓" if f["pos"] == 1 else "半仓"}，质量分 {f["q"]}/4'
        else: title = f'{nm(c)}质量分达到 {f["q"]}/4：右侧加满'
        return dict(kind='confirm', tone='ok', title=title)
    up = [c for c in tcodes if F[c]['k'] > F[c]['kp'] or (F[c]['s'] in (3, 4) and F[c]['sp'] not in (3, 4))]
    if up:
        c = up[0]; f = F[c]
        hold_txt = {0.0: '仍空仓，等进入右侧确认', 0.5: '保持半仓', 1.0: '保持满仓'}.get(f.get('pos'), '')
        if f['s'] == 4 and f['sp'] != 4: title = f'{nm(c)}进入上升' + (f'：{hold_txt}' if hold_txt else '')
        else: title = f'{nm(c)}确认 +1（{f["k"]}/3）' + (f'：{hold_txt}' if hold_txt else '')
        return dict(kind='confirm', tone='ok', title=title)
    cl = [c for c in tcodes if F[c]['s'] == 2 and F[c]['sp'] in (0, 1)]
    if cl:
        return dict(kind='climax', tone='warn', title=f'{nm(cl[0])}出现抛售高潮，进入止跌待确认：等确认，不抢跑')
    dn = [c for c in codes if F[c]['ratr'] <= -0.5]
    ups = [c for c in codes if F[c]['ratr'] >= 0.5]
    # 3 / 4 反弹
    if ups and not dn:
        vol = [c for c in ups if F[c]['vr'] >= 1]
        lead = min(codes, key=lambda c: F[c]['ma10gap'])
        if vol:
            return dict(kind='bounce_vol', tone='warn', title=f'放量反弹：盯{nm(lead)} MA10')
        return dict(kind='bounce_thin', tone='warn', title='缩量反弹：不追')
    # 5 回落
    pb = [c for c in dn if F[c]['cpos'] <= 0.5]
    if pb:
        c = pb[0]
        return dict(kind='pullback', tone='warn', title=f'{nm(c)}回落 {pct(F[c]["chg"])}：暂停新增')
    # 6 横盘
    ss = [F[c]['s'] for c in codes]
    if all(s in (3, 4) for s in ss): title = '横盘，顺势持有'
    elif any(s in (0, 1, 2) for s in ss): title = '横盘等待：不抢跑'
    else: title = '横盘，均衡观望'
    return dict(kind='flat', tone='neutral', title=title)

def why_line(F, kind, modes=None):
    """立场的一句话依据：当天最关键的事实 + 确认进度"""
    codes = [c for c in ('000001', '000688') if c in F]
    mv = lambda c: f'{NAMES[c]} {pct(F[c]["chg"])}'
    ks = [F[c]['k'] for c in codes]
    conf = f'确认均 {ks[0]}/3' if len(set(ks)) == 1 else '确认 ' + '、'.join(f'{NAMES[c]} {F[c]["k"]}/3' for c in codes)
    if kind == 'break':
        bits = []
        for c in codes:
            if (modes or {}).get(c, 'timing') == 'hold': continue
            f = F[c]
            if f['broke']: bits.append(f'{NAMES[c]}收盘 {f["close"]:,.2f} 跌破失效位 {f["inv_prev"]:,.2f}')
            elif f['s'] in (0, 1) and f['sp'] not in (0, 1): bits.append(f'{NAMES[c]}由{STAGES[f["sp"]]}退回{STAGES[f["s"]]}')
            elif f['ratr'] <= -1 and f['cpos'] <= 0.25: bits.append(f'{mv(c)}（{f["ratr"]:.1f} 倍 ATR），收在低位')
        head = '；'.join(bits)
    elif kind == 'confirm':
        head = '；'.join(f'{NAMES[c]}确认 {F[c]["kp"]}/3 → {F[c]["k"]}/3' for c in codes if F[c]['k'] != F[c]['kp'] and (modes or {}).get(c, 'timing') != 'hold') or '进入右侧确认'
    elif kind == 'climax':
        head = '新低后放量收回，收在全天高位；只说明可能见底，不是买点'
    elif kind in ('bounce_vol', 'bounce_thin'):
        head = '、'.join(mv(c) for c in codes) + f'，量是 5 日均量的 ' + '、'.join(f'{F[c]["vr"]:.2f}' for c in codes) + ' 倍'
    elif kind == 'pullback':
        c = min(codes, key=lambda c: F[c]['ratr'])
        head = f'{mv(c)}（{F[c]["ratr"]:.1f} 倍 ATR），收在全天下半部'
    else:
        head = '两个指数涨跌都不到半倍 ATR'
    return f'{head}；{conf}。'

def sub_line(F, days, modes=None):
    """副标题：和昨天比，每个指数一句"""
    out = []
    for c in ('000001', '000688'):
        if c not in F: continue
        f = F[c]
        stg = STAGES[f['s']] + (f'（第 {days[c]} 天）' if days.get(c) else '') if f['s'] == f['sp'] else f'{STAGES[f["sp"]]} → {STAGES[f["s"]]}'
        bits = [f'{NAMES[c]} {pct(f["chg"])}（{f["ratr"]:+.1f} 倍 ATR，量 {f["vr"]:.2f} 倍）', stg,
                f'确认 {f["k"]}/3' + (f'（昨 {f["kp"]}/3）' if f['k'] != f['kp'] else '（不变）')]
        if (modes or {}).get(c) == 'hold': bits.append('固定持有，信号只作提示')
        elif f.get('pos') is not None:
            bits.append(f'右侧{ {0.0: "空仓", 0.5: "半仓", 1.0: "满仓"}.get(f["pos"], "")}（质量分 {f["q"]}/4）' + (f'，已连续 {f["below"]} 日收在 MA20 下方' if f.get('below') else ''))
        if f['broke']: bits.append(f'收盘跌破昨日失效位 {f["inv_prev"]:,.2f}')
        elif f.get('inv'): bits.append(f'离失效位 {f["inv"]:,.2f} {pct(f["inv"] / f["close"] - 1)}')
        out.append('，'.join(bits))
    return '；'.join(out) + '。'

def build(F, days, modes=None):
    s = decide(F, modes); s['posture'] = POSTURE[s['kind']]; s['sub'] = sub_line(F, days, modes); s['why'] = why_line(F, s['kind'], modes)
    return s

def review(e, nxt):
    """e: 台账里的昨日立场（含 ref），nxt: {code: 次日收盘}。返回结算字段"""
    res = {}; lines = []
    for c, r in e['ref'].items():
        if c not in nxt: continue
        chg = nxt[c] / r['close'] - 1; ra = chg / r['atrp']
        res[c] = dict(close=round(nxt[c], 2), chg=round(chg, 5), ratr=round(ra, 3))
        bits = [f'{NAMES[c]} {pct(chg)}（{ra:+.1f} 倍 ATR）']
        if r.get('inv'): bits.append(f'{"跌破" if nxt[c] < r["inv"] else "守住"}失效位 {r["inv"]:,.0f}')
        if r.get('ma10'): bits.append(f'{"站上" if nxt[c] >= r["ma10"] else "未到"} MA10 所需 {r["ma10"]:,.0f}')
        lines.append('，'.join(bits))
    ras = [x['ratr'] for x in res.values()]
    p = e['posture']; dn = any(x <= -0.5 for x in ras)
    if p == '防守':
        v = '对' if dn else ('错' if any(x >= 0.5 for x in ras) else '中性')
        why = {'对': '防守后指数明显下跌，避开了回撤', '错': '防守后指数明显上涨，错过了反弹', '中性': '次日波动不到半倍 ATR，没有明显得失'}[v]
    elif p == '观望':
        v = '对' if dn else ('错' if any(x >= 1 for x in ras) else '中性')
        why = {'对': '不追之后指数明显下跌，等待是对的', '错': '不追之后指数大涨超过 1 倍 ATR，错过了反弹', '中性': '次日没有大涨大跌，等待没有明显得失'}[v]
    else:
        v = '错' if dn else ('对' if ras and all(x >= 0 for x in ras) and any(x >= 0.5 for x in ras) else '中性')
        why = {'对': '跟进后两个指数都没跌，且有明显上涨', '错': '跟进后指数明显下跌', '中性': '跟进后涨跌不明显'}[v]
    return dict(next=res, verdict=v, why=why, lines=lines)


def review5(e, paths):
    """2026-12-18a 波段检验：立场之后 5 个交易日的收盘路径（paths = {code: [5 个收盘]}），按 1.5 倍日 ATR 判断有没有避开回撤 / 抓住上涨。
    防守：期间最低收盘跌超 1.5 ATR 记对；没有、但最高收盘涨超 1.5 ATR 记错。观望：跌超 1.5 ATR 记对，涨超 2 ATR 记错。
    进攻：跌超 1.5 ATR 记错；涨超 1.5 ATR 且没跌超记对。其余中性。任一指数满足即算"""
    up, dn, ex = [], [], {}
    for c, r in e['ref'].items():
        if c not in paths: continue
        a = [x / r['close'] - 1 for x in paths[c]]; at = r['atrp']
        u, d = max(a) / at, min(a) / at; up.append(u); dn.append(d)
        ex[c] = dict(maxu=round(u, 2), maxd=round(d, 2), end=round(a[-1], 5))
    if not up: return None
    hitd, p = min(dn) <= -1.5, e['posture']
    if p == '防守': v = '对' if hitd else ('错' if max(up) >= 1.5 else '中性')
    elif p == '观望': v = '对' if hitd else ('错' if max(up) >= 2 else '中性')
    else: v = '错' if hitd else ('对' if max(up) >= 1.5 else '中性')
    return dict(v5=v, x5=ex)
