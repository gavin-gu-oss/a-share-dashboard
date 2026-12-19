import copy
import gzip
import json
from pathlib import Path
import sys

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / 'workbuddy'), str(ROOT / 'workbuddy/pipeline')]
import release
import datasource
import audit

HTML = (ROOT / 'index.html').read_text(encoding='utf-8')
DATA = release.payloads(HTML)
LEDGER, HISTORY = [json.loads((ROOT / 'data' / (k + '.json')).read_text()) for k in ('ledger','history')]


def test_repair_does_not_change_data():
    upgraded = release.refresh_view(HTML)
    assert release.payloads(upgraded) == DATA
    assert 'function marketView(' in upgraded and 'Workbuddy 版' in upgraded
    assert '/*REVIEW2*/' not in upgraded


@pytest.mark.parametrize('vix', [None, [], ['x'], ['x','','0','2'], ['x','NaN','0','2'], ['x','0','0','0']])
def test_missing_quotes(monkeypatch, vix):
    monkeypatch.setattr(datasource,'hq',lambda *args: {'znb_VIX':vix,'b_HSI':['HSI','20','1','5'],'DINIW':['x','1','0','0']})
    g = datasource.global_markets()
    assert g['vix'] is None and 'VIX' in datasource.market_missing(g)
    assert g['groups']['APAC'][0]['last'] == 20
    assert 'VIX' in release.warnings({'gm':g})[0]


def test_immutable_and_checkpoints(tmp_path):
    for k, obj in [('ledger',LEDGER),('history',HISTORY),('version',dict(dataDate=HISTORY[-1]['date']))]:
        (tmp_path / (k + '.json')).write_text(json.dumps(obj))
    saved = release.backup(tmp_path)
    assert json.loads(gzip.decompress(saved.read_bytes()))['ledger'] == LEDGER
    assert release.backup(tmp_path) == saved
    def verify(new, history=HISTORY):
        release.validate(HTML,DATA['SNAP']['date'],DATA['FC']['code_ver'],LEDGER,HISTORY,new,history)
    verify(LEDGER)
    altered = copy.deepcopy(LEDGER)
    altered['idx'][-1]['q50'] += 1
    with pytest.raises(ValueError): verify(altered)
    with pytest.raises(ValueError): verify(dict(LEDGER, rside=[]))
    with pytest.raises(ValueError): verify(LEDGER, HISTORY[1:])


def test_walk_forward():
    x = np.arange(820)
    close = 100 + np.sin(x*.12) * 4 + x*.03
    pos = (x%23 > 10).astype(float)
    result = audit.walk_forward(close,pos,80)
    assert result['n'] == len(x)-82-488
    assert sum(g['n'] for g in result['regimes'].values()) == result['n']
    assert result['stress']['annual'] <= result['test']['annual'] + 1e-12
    assert audit.walk_forward(close[:90],pos[:90],80) is None
    pos[-2:] = 0.25
    assert audit.walk_forward(close,pos,80) == result

def test_no_overlay_double_counting():
    import review
    rows = review.model_rows(LEDGER, 'v2')
    assert len(rows) == 64 and sum(r['hit80'] for r in rows) == 55
    assert len(review.model_rows({'idx':[rows[0],dict(rows[0],kind='结构修正'),dict(rows[0],ver='v1')]},'v2')) == 1


def test_serve_prior_snapshot(monkeypatch, tmp_path):
    import app
    monkeypatch.setattr(app, 'DATA', str(tmp_path))
    monkeypatch.setattr(app, 'SNAP', str(tmp_path / 'snapshots'))
    day = DATA['SNAP']['date']
    (tmp_path/'version.json').write_text(json.dumps(dict(codeVersion=DATA['FC']['code_ver'],dataDate=day)))
    old = (ROOT / 'index.html').read_text()
    snap = copy.deepcopy(DATA['SNAP'])
    snap['gm']['vix'] = None
    import re
    html = re.sub(r'<script>const SNAP = .*?;</script>',lambda m: '<script>const SNAP = '+json.dumps(snap)+';</script>',old,count=1,flags=re.S)
    (tmp_path/'current.html').write_text(html)
    info = app.version_info()
    assert info['uiVersion']=='2026-12-19a' and info['codeVersion']==DATA['FC']['code_ver']
    assert 'VIX' in info['warnings'][0]
    served = app.page().decode()
    assert '保存网页' in served and 'Workbuddy 版' in served
    assert release.payloads(served)['SNAP'] == snap
    assert (tmp_path/'current.html').read_text() == html

def test_next_day_ledger_preserves_initial_reason(monkeypatch, tmp_path):
    import pipeline
    monkeypatch.setattr(pipeline,'OUT',str(tmp_path))
    original = ROOT / 'workbuddy' / 'data' / 'ledger.json'
    old = json.loads(original.read_text())
    pending = old['stance'][-1]
    assert pending['date']=='2026-12-16' and pending['status']=='待结算'
    fc = copy.deepcopy(DATA['FC'])
    fc['code_ver'] = '2026-12-19a'
    cal = ['2026-12-16','2026-12-17']
    series = {c:{'c':[r[4] for r in DATA['SNAP']['k'][c][-2:]]} for c in ('000001','000688')}
    current = pipeline.ledger_update(fc, cal, series, original, DATA['TECH'])
    prior = next(r for r in current['stance'] if r['date']==cal[0])
    assert prior['why']==pending['why'] and prior['reviewWhy'] and prior['status']=='已结算'
    assert current['stance'][-1]['codeVersion']=='2026-12-19a'
    assert current['stance'][-1]['src']=='当日生成'
    release.validate(HTML,cal[-1],DATA['FC']['code_ver'],old,HISTORY[:-1],current,HISTORY)

def test_seed_cannot_override_newer_shadow(monkeypatch,tmp_path):
    import app
    monkeypatch.setattr(app,'DATA',str(tmp_path))
    monkeypatch.setattr(app,'SNAP',str(tmp_path/'snapshots'))
    monkeypatch.setattr(app,'SHADOW',str(tmp_path/'.state'))
    (tmp_path/'snapshots').mkdir()
    for k, obj in [('ledger',LEDGER),('history',HISTORY),('version',dict(dataDate=HISTORY[-1]['date']))]:
        (tmp_path / (k + '.json')).write_text(json.dumps(obj))
    app.reconcile_upload()
    for key in ('ledger','history','version'):
        (tmp_path / (key+'.json')).write_bytes((ROOT / 'workbuddy/data' / (key+'.json')).read_bytes())
    app.reconcile_upload()
    assert json.loads((tmp_path/'ledger.json').read_text())==LEDGER
    assert json.loads((tmp_path/'history.json').read_text())==HISTORY
