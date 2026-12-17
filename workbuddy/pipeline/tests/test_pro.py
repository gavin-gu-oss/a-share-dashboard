import datetime as dt, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import pro

D = dt.date


def test_third_friday_and_contracts():
    assert pro.third_friday(2026, 12) == D(2026, 12, 18)
    assert pro.third_friday(2027, 1) == D(2027, 1, 15)
    assert pro.fut_months(D(2026, 12, 17)) == [(2026, 12), (2027, 1), (2027, 3), (2027, 6)]
    assert pro.fut_months(D(2026, 12, 21)) == [(2027, 1), (2027, 2), (2027, 3), (2027, 6)]


def test_periods():
    assert pro.periods(D(2026, 12, 17)) == ('2026-12-31', '2026-09-30')
    assert pro.periods(D(2027, 1, 20)) == ('2026-12-31', '2026-09-30')


def test_earn_chain_links_rebalance_day():
    # 2026-12-14 是调样生效日（12 月第二个周五 12/11 的下一交易日）：这一天的台阶不计入
    bars, d, k = [], D(2025, 6, 2), 0
    while d <= D(2026, 12, 16):
        if d.weekday() < 5:
            pe = 10.0 if d < D(2026, 12, 14) else 5.0      # 调样后 PE 腰斩，价格不变
            bars.append(dict(date=d.isoformat(), close=100.0, pe=pe)); k += 1
        d += dt.timedelta(days=1)
    o = pro.earn_of(bars)
    assert abs(o['yoy']) < 1e-9 and abs(o['m3']) < 1e-9


def test_calendar_sources():
    ev = pro.calendar(D(2026, 12, 17), {'us_economy': {'fomc_calendar': {'all_meetings': [{'decision_date': '2027-01-27'}]}}}, [])
    ks = {(e['d'], e['k']): e['src'] for e in ev}
    assert ks[('2026-12-18', '股指期货 / 期权交割')] == '规则'
    assert ks[('2026-12-21', 'LPR 报价')] == '规则'          # 12/20 是周日，顺延
    assert ks[('2027-01-28', '美联储利率决议')] == '官方'
    assert all(e['src'] in ('官方', '规则', '惯例', '手工') for e in ev)
