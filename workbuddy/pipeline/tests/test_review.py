import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import review

ASOF = '2026-12-16'
CLOSES = {'000001': [('2026-10-20', 3600.0), ('2026-12-09', 3700.0), ('2026-12-16', 3622.14)],
          '000688': [('2026-10-20', 1300.0), ('2026-12-09', 1381.0), ('2026-12-16', 1343.79)]}

def st(date, verdict, src='当日生成'):
    e = dict(date=date, due=date, status='已结算', verdict=verdict, posture='观望', title='x')
    if src: e['src'] = src
    return e

def ix(due, hit, q50, c0=100.0, close=101.0, H=5):
    return dict(date=due, due=due, H=H, kind='模型', status='已结算', hit80=hit, q50=q50, close0=c0, close=close)

def test_periods_and_min_sample():
    L = dict(stance=[st('2026-12-10', '对'), st('2026-12-11', '对'), st('2026-12-12', '错'), st('2026-12-14', '对'),
                     st('2026-12-15', '错'), st('2026-12-15', '对', '按新规则回算'), dict(date='2026-12-16', status='待结算')],
             idx=[ix('2026-12-15', True, 102), ix('2026-12-16', False, 99), ix('2026-12-16', True, 103)], theme=[], manual=[])
    sc = review.build(L, ASOF, CLOSES)
    assert [p['key'] for p in sc['periods']] == ['1w', '1m', '3m', '6m', '1y', 'all']
    m = next(p for p in sc['periods'] if p['key'] == '1m')
    assert (m['stance']['ok'], m['stance']['bad'], m['stance']['neu'], m['stance']['recalc']) == (3, 2, 0, 1)
    assert abs(m['stance']['rate'] - 0.6) < 1e-9
    assert m['idx']['5']['n'] == 3 and m['idx']['5']['hit80'] is None and m['idx']['5']['dir'] is None
    w = sc['periods'][0]
    assert w['start'] == '2026-12-09' and w['stance']['n'] == 5   # 当日生成的 5 条都在 1 周窗口内，回算 1 条不计
    assert abs(w['market']['000001']['ret'] - (3622.14 / 3700.0 - 1)) < 1e-9 and w['market']['000001']['from'] == '2026-12-09'
    assert abs(m['market']['000001']['ret'] - (3622.14 / 3600.0 - 1)) < 1e-9   # 起点取 start 当天或之前最近的收盘
    assert sc['periods'][-1]['start'] == '2026-12-10' and sc['periods'][-1]['market']['000001']['from'] == '2026-12-09'

def test_empty_ledger():
    sc = review.build(dict(stance=[], idx=[], theme=[], manual=[]), ASOF, CLOSES)
    a = sc['periods'][-1]
    assert a['stance']['n'] == 0 and a['stance']['rate'] is None
    assert a['theme']['5']['n'] == 0 and a['theme']['5']['beat'] is None
    assert a['manual']['n'] == 0
    assert '样本不足' in review.summary_line(sc)

def test_no_direction_and_hit_rate():
    L = dict(stance=[], theme=[], manual=[],
             idx=[ix('2026-12-1%d' % d, d % 2 == 0, 100.0 if d == 0 else 102.0, close=101.0) for d in range(6)])
    m = next(p for p in review.build(L, ASOF, CLOSES)['periods'] if p['key'] == '1m')
    assert m['idx']['5']['n'] == 6 and abs(m['idx']['5']['hit80'] - 0.5) < 1e-9
    assert abs(m['idx']['5']['dir'] - 1.0) < 1e-9     # q50 == close0 的那条不计方向，其余 5 条方向都对

def test_theme_beat_and_summary():
    th = [dict(date='2026-12-0%d' % d, due='2026-12-1%d' % d, H=5, status='已结算', top_ret=0.01 * (d - 1), all_ret=0.0) for d in range(1, 7)]
    L = dict(stance=[], idx=[], manual=[], theme=th)
    sc = review.build(L, ASOF, CLOSES); m = next(p for p in sc['periods'] if p['key'] == '1m')
    assert m['theme']['5']['n'] == 6 and abs(m['theme']['5']['beat'] - 5 / 6) < 1e-9
    assert review.summary_line(sc).startswith('复盘（近 1 月）：')
