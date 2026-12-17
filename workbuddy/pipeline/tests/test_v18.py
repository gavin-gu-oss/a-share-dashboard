import datetime as dt, json, os, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import idxutil as IU, stance as SG, datasource as DS, pro


def _days(a, b):
    d, out = dt.date.fromisoformat(a), []
    while d <= dt.date.fromisoformat(b):
        if d.weekday() < 5: out.append(d.isoformat())
        d += dt.timedelta(days=1)
    return out


def test_pe_break_on_rebalance_only():
    ds = _days('2026-11-02', '2026-12-17'); c = [100.0] * len(ds)
    pe = [60.0 if d < '2026-12-14' else 33.0 for d in ds]
    b = IU.pe_breaks(ds, c, pe)
    assert len(b) == 1 and b[0]['date'] == '2026-12-14' and b[0]['jump'] > 0.8
    pe2 = [60.0 if d < '2026-12-02' else 33.0 for d in ds]      # 非调样日的跳变不算断点（多为财报更新）
    assert IU.pe_breaks(ds, c, pe2) == []
    e = IU.chain_earn(ds, c, pe)
    assert abs(e[-1] / e[0] - 1) < 1e-12


def test_review5():
    e = dict(posture='进攻', ref={'000688': dict(close=100.0, atrp=0.02)})
    assert SG.review5(e, {'000688': [101, 102, 104, 103, 103]})['v5'] == '对'      # +4% = 2 ATR
    assert SG.review5(e, {'000688': [99, 96, 98, 99, 100]})['v5'] == '错'          # −4%
    e['posture'] = '观望'
    assert SG.review5(e, {'000688': [101, 103, 103.5, 103, 103]})['v5'] == '中性'   # +1.75 ATR < 2


def test_micro_limits():
    rows = [dict(symbol='sh600000', name='甲', trade='11.00', settlement='10.00', amount=1e8),
            dict(symbol='sh688001', name='乙', trade='12.00', settlement='10.00', amount=5e8),
            dict(symbol='sz300001', name='丙', trade='11.00', settlement='10.00', amount=1e7),
            dict(symbol='sh600001', name='*ST丁', trade='9.50', settlement='10.00', amount=1e6),
            dict(symbol='sh600002', name='N新股', trade='20.00', settlement='10.00', amount=1e9)]
    m = DS.micro(rows)
    assert m['limit_up'] == 2 and m['limit_down'] == 1 and m['n'] == 5   # 主板 10%、科创 20% 涨停；ST 5% 跌停；创业板 +10% 不算；N 新股不计


def test_quadrant():
    cm = dict(money_supply=dict(history=[dict(month=f'2026-0{i}', m1_yoy=1.0 + i, m2_yoy=8.0) for i in range(1, 6)]),
              cgb_yield=dict(history=[dict(date=f'd{i:03d}', y10=2.0 - i * 0.001) for i in range(80)]))
    q = pro.quadrant(cm)
    assert q['credit'] == '信用改善' and q['money'] == '货币宽松'


def test_narrate_rejects_bad_input(tmp_path=None):
    import narrate, pytest
    d = tempfile.mkdtemp(); p = os.path.join(d, 'n.json')
    json.dump(dict(date='1900-01-01', points=[]), open(p, 'w'))
    with pytest.raises(SystemExit): narrate.main(p)
