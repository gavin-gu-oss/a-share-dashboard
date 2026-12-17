"""直连公开数据源（2026-11-05 起取代 A 股指数监测站）。
- 中证指数官网 www.csindex.com.cn：44 个主题指数全历史日线与 PE（peg）、上证 / 科创50 PE 全历史
- 东方财富数据中心 datacenter-web.eastmoney.com：中国国债收益率、两融余额、PMI、CPI、货币供应
- 中国货币网 www.chinamoney.com.cn：DR007、LPR
- 上交所 query.sse.com.cn：核心 ETF 份额
主题指数名单（大类、分档、全收益替换、执行 ETF）是固定配置，存在 theme_list.json。
输出结构与原监测站接口一致，下游模型和页面不用改。任何一块失败都只影响对应模块。"""
import json, os, subprocess, time, datetime as dt
from concurrent.futures import ThreadPoolExecutor
import numpy as np

UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'
ROOT = os.path.dirname(os.path.abspath(__file__))
PE_START = '2016-01-04'      # PE 分位样本起点（与原监测站一致）
KC_START = '2020-07-23'


def get_json(url, referer, timeout=60, tries=3):
    last = ''
    for i in range(tries):
        p = subprocess.run(['curl', '-sS', '--compressed', '-m', str(timeout), '-A', UA, '-H', f'Referer: {referer}', url], capture_output=True)
        if p.returncode == 0 and p.stdout.strip():
            try: return json.loads(p.stdout.decode('utf-8'))
            except Exception as e: last = f'非 JSON：{p.stdout[:80]!r}'
        else: last = p.stderr.decode(errors='replace').strip()
        time.sleep(2 * (i + 1))
    raise RuntimeError(f'{url[:90]} … {last}')


# ---------------- 中证指数官网 ----------------
def csi_bars(code, start=PE_START, end=None):
    """中证日线：[{date, open, high, low, close, amount_cny, pe}]。起始日不是交易日时，中证会在开头补一行与下一交易日相同的数据，去掉"""
    end = end or dt.date.today().isoformat()
    j = get_json(f'https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode={code}&startDate={start.replace("-", "")}&endDate={end.replace("-", "")}',
                 'https://www.csindex.com.cn/', timeout=90)
    d = j.get('data') or []
    out = []
    for x in d:
        t = x['tradeDate']; date = f'{t[:4]}-{t[4:6]}-{t[6:]}'
        if dt.date.fromisoformat(date).weekday() >= 5: continue
        out.append(dict(date=date, open=x.get('open'), high=x.get('high'), low=x.get('low'), close=x.get('close'),
                        amount_cny=round(x['tradingValue'] * 1e8) if x.get('tradingValue') is not None else None, pe=x.get('peg')))
    if len(out) > 1 and all(out[0][k] == out[1][k] for k in ('open', 'high', 'low', 'close', 'pe')): out = out[1:]
    out.sort(key=lambda r: r['date'])
    return out


def theme_list():
    return json.load(open(os.path.join(ROOT, 'theme_list.json'), encoding='utf-8'))


def theme_fetch(items, workers=6):
    """全部主题指数全历史（PE_START 起），返回 {code: {bars, asof}} 与失败列表。全收益指数按 source_code 取"""
    def one(it):
        for i in range(2):
            try:
                b = csi_bars(it.get('source_code') or it['code'])
                if b:
                    pub = it.get('publish_date') or '0000'
                    for r in b: r['backfill'] = r['date'] < pub
                    return it['code'], b
            except Exception: pass
            time.sleep(3)
        return it['code'], None
    with ThreadPoolExecutor(workers) as ex:
        res = dict(ex.map(one, items))
    return {k: v for k, v in res.items() if v}, [k for k, v in res.items() if not v]


def pct_le(a, v):
    a = np.asarray(a, float); return round(float((a <= v).mean() * 100), 1) if len(a) else None


def years_back(d, n):
    y, m, dd = map(int, d.split('-'))
    try: return dt.date(y - n, m, dd).isoformat()
    except ValueError: return dt.date(y - n, m, dd - 1).isoformat()


def pe_stats(bars):
    """当前 PE、5 年 / 全样本分位（含当前值）"""
    r = [(b['date'], float(b['pe'])) for b in bars if b.get('pe') not in (None, 0) and float(b['pe']) > 0]
    if not r: return None
    last, pe = r[-1]; s5 = years_back(last, 5)
    if len(r) < 750: return dict(asof=last, pe=round(pe, 2), pe_pct_5y=None, pe_pct_all=None, note='样本不足（连续 PE 不足 750 个交易日）')
    import idxutil as IU      # 2026-12-18a：5 年内有调样口径断点的标出来，分位跨口径，只作参考
    rc = [(b['date'], float(b['close']), float(b['pe'])) for b in bars if b.get('pe') not in (None, 0) and float(b['pe']) > 0 and b.get('close')]
    bk = [x for x in IU.pe_breaks([x[0] for x in rc], [x[1] for x in rc], [x[2] for x in rc]) if x['date'] >= s5]
    return dict(asof=last, pe=round(pe, 2), pe_pct_5y=pct_le([x[1] for x in r if x[0] >= s5], pe), pe_pct_all=pct_le([x[1] for x in r], pe),
                pe_hist_start=r[0][0], source='中证指数 peg', brk=bk[-1] if bk else None)


# ---------------- 中国流动性 ----------------
EM = 'https://datacenter-web.eastmoney.com/api/data/v1/get?columns=ALL&pageNumber=1&sortTypes=-1'

def em(report, sort, n):
    j = get_json(f'{EM}&reportName={report}&sortColumns={sort}&pageSize={n}', 'https://data.eastmoney.com/')
    return list(reversed(((j.get('result') or {}).get('data')) or []))


def cn_macro(today):
    out, bad = dict(asof=today), []
    def block(key, src, fn):
        try:
            h = fn()
            if not h: raise RuntimeError('空')
            out[key] = dict(asof=h[-1].get('date') or h[-1].get('month'), source=src, status='ok', latest=h[-1], history=h)
        except Exception as e:
            out[key] = dict(asof=None, source=src, status='failed', latest={}, history=[]); bad.append(f'{key}：{str(e)[:60]}')
    d10 = lambda s: s[:10]; mon = lambda s: s[:7]
    block('cgb_yield', '东方财富 RPTA_WEB_TREASURYYIELD', lambda: [
        dict(date=d10(x['SOLAR_DATE']), y2=x['EMM00588704'], y5=x['EMM00166462'], y10=x['EMM00166466'], y30=x['EMM00166469'],
             spread_10y_2y_bp=round((x['EMM00166466'] - x['EMM00588704']) * 100, 1))
        for x in em('RPTA_WEB_TREASURYYIELD', 'SOLAR_DATE', 560) if x.get('EMM00166466') is not None and x.get('EMM00588704') is not None][-500:])
    def margin():
        r = em('RPTA_RZRQ_LSHJ', 'DIM_DATE', 750); h = []
        for x in r:
            h.append(dict(date=d10(x['DIM_DATE']), total_balance_cny=x['RZRQYE'], financing_balance_cny=x['RZYE'],
                          daily_change_cny=(x['RZRQYE'] - h[-1]['total_balance_cny']) if h else None))
        return h
    block('margin', '东方财富 RPTA_RZRQ_LSHJ（沪深交易所，T+1 发布）', margin)
    block('pmi', '东方财富 RPT_ECONOMY_PMI（国家统计局）', lambda: [dict(month=mon(x['REPORT_DATE']), manufacturing=x['MAKE_INDEX'], non_manufacturing=x['NMAKE_INDEX']) for x in em('RPT_ECONOMY_PMI', 'REPORT_DATE', 60)])
    block('cpi', '东方财富 RPT_ECONOMY_CPI（国家统计局）', lambda: [dict(month=mon(x['REPORT_DATE']), yoy=x['NATIONAL_SAME'], mom=x['NATIONAL_SEQUENTIAL']) for x in em('RPT_ECONOMY_CPI', 'REPORT_DATE', 60)])
    block('money_supply', '东方财富 RPT_ECONOMY_CURRENCY_SUPPLY（央行）', lambda: [dict(month=mon(x['REPORT_DATE']), m0_yoy=x['BASIC_CURRENCY_SAME'], m1_yoy=x['CURRENCY_SAME'], m2_yoy=x['FREE_CASH_SAME'])
                                                                          for x in em('RPT_ECONOMY_CURRENCY_SUPPLY', 'REPORT_DATE', 60)])
    CM = 'https://www.chinamoney.com.cn/ags/ms/cm-u-bk-currency'
    def dr():
        h, end = {}, dt.date.fromisoformat(today)
        for k in range(3):     # 中国货币网单次最多约一年，分三段取
            e = end - dt.timedelta(days=365 * k); s = e - dt.timedelta(days=364)
            try:
                j = get_json(f'{CM}/FrrHis?lang=CN&startDate={s}&endDate={e}', 'https://www.chinamoney.com.cn/')
                for x in j.get('records') or []:
                    m = x.get('frValueMap') or {}
                    if m.get('FDR007'): h[m['date']] = dict(date=m['date'], dr001=float(m['FDR001']), dr007=float(m['FDR007']), dr014=float(m['FDR014']))
            except Exception:
                if k == 0: raise
            time.sleep(1)
        return [h[d] for d in sorted(h)]
    block('dr007', '中国货币网 FrrHis（存款类机构质押式回购）', dr)
    def lpr():
        s = (dt.date.fromisoformat(today) - dt.timedelta(days=364)).isoformat()
        j = get_json(f'{CM}/LprHis?lang=CN&strStartDate={s}&strEndDate={today}', 'https://www.chinamoney.com.cn/')
        return sorted([{'date': x['showDateCN'], '1y': float(x['1Y']), '5y': float(x['5Y'])} for x in j.get('records') or []], key=lambda r: r['date'])
    block('lpr', '中国货币网 LprHis', lpr)
    try:
        j = get_json('https://query.sse.com.cn/commonQuery.do?sqlId=COMMON_SSE_ZQPZ_ETFZL_XXPL_ETFGM_SEARCH_L&STAT_DATE=&SEC_CODE=', 'https://www.sse.com.cn/')
        names = {'510050': '50ETF', '510300': '300ETF', '512480': '半导体', '588000': '科创50'}
        rows = {x['SEC_CODE']: x for x in j.get('result') or [] if x.get('SEC_CODE') in names}
        if not rows: raise RuntimeError('空')
        out['etf_shares'] = dict(asof=max(x['STAT_DATE'] for x in rows.values()), source='上交所 query.sse.com.cn（深市未接入）', status='ok',
                                 latest={c: dict(shares=round(float(x['TOT_VOL']) * 1e4), name=names[c]) for c, x in rows.items()}, history=[],
                                 note='TOT_VOL 单位为万份，已 ×1e4 换算为份')
    except Exception as e:
        out['etf_shares'] = dict(asof=None, source='上交所', status='failed', latest={}, history=[]); bad.append(f'etf_shares：{str(e)[:60]}')
    return out, bad


def valuation_fetch(date, SRC):
    """估值与流动性：两个指数 PE 全历史、本地分位、中国流动性、主题指数名单（主题 PE 分位在 pipeline 取完主题日线后补上）"""
    rv, bad = dict(bars={}), []
    for code, st in (('000001', PE_START), ('000688', KC_START)):
        try:
            b = csi_bars(code, st)
            lp = max((x['date'] for x in b if x.get('pe')), default=None) if b else None
            # 中证当天 PE 常晚于收盘发布：最近 7 天内有 PE 就保留（估值卡显示截至日期，自检另打 ✗），不再整张卡丢掉
            if lp and (dt.date.fromisoformat(date) - dt.date.fromisoformat(lp)).days <= 7:
                rv['bars'][code] = [dict(date=x['date'], close=x['close'], pe=x['pe']) for x in b]
                if lp != date: bad.append(f'{code} PE 截至 {lp}（中证当日未发布）')
            else: bad.append(f'{code} PE 历史未更新（最新 {lp or "无"}）')
        except Exception as e: bad.append(f'{code} PE 历史不可达')
    rv['valuation'] = dict(asof=date, source='中证指数官网 peg（PE）；无 PB 数据', method='分位 = 当前 PE 在样本内的百分位（含当前值）',
                           indices={c: pe_stats(b) for c, b in rv['bars'].items()}, themes={})
    try:
        rv['cn_macro'], b2 = cn_macro(date); bad += b2
    except Exception as e: rv['cn_macro'] = None; bad.append(f'中国流动性：{e}')
    rv['theme_list'] = theme_list()
    SRC.append(dict(source='中证指数官网 · 东方财富数据中心 · 中国货币网 · 上交所', used_for='上证 / 科创50 PE 全历史与分位（中证 peg 口径）、中国国债 / DR007 / LPR / 两融 / ETF 份额 / PMI / CPI / 货币供应',
                    status='ok' if not bad else '部分（' + '；'.join(bad[:4]) + '）'))
    return rv
