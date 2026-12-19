"""2026-12-19a. Repair old self-contained views without changing the input vintage."""
import gzip
import hashlib
import json
import math
import os
import re
from pathlib import Path

VIEWS = ('decision', 'review', 'forecast', 'scorecard')
BOOKS = ('idx', 'theme', 'manual', 'stance', 'rside')
WEB = Path(__file__).resolve().parent / 'pipeline' / 'web'
SCRIPTS = ('SNAP','TECH','engine','FC','viz','forecast','decision','review2',
           'valuation','scorecard','NARR','pro','app')


def payloads(html):
    result = {}
    for name in ('SNAP','TECH','FC','NARR'):
        match = re.search(r'<script>const ' + name + r' = (.*?);</script>', html, re.S)
        if not match:
            raise ValueError('页面缺少数据块 ' + name)
        result[name] = json.loads(match[1])
    day = result['SNAP']['date']
    if not day or any(result[k]['date'] != day for k in ('FC', 'TECH')):
        raise ValueError('页面中各模块日期不一致')
    return result


def refresh_view(html):
    """Replace view code only. Never re-download prices or modify saved metadata."""
    data = payloads(html)
    doc = (WEB / 'template.html').read_text(encoding='utf-8')
    title = 'A 股决策台-Gavin Gu'
    doc = doc.replace(title + '</title>', title + ' · Workbuddy 版</title>', 1)
    doc = doc.replace(title + '</div>', title + '<span style="font-size:.78em;margin-left:8px">Workbuddy 版</span></div>', 1)
    def slot(m):
        key = m[1]
        if key in data:
            return 'const ' + key + ' = ' + json.dumps(data[key], ensure_ascii=False, separators=(',', ':'), allow_nan=False).replace('</', '<\\/') + ';'
        return (WEB / (key.lower() + '.js')).read_text(encoding='utf-8')
    doc = re.sub(r'/\*(' + '|'.join(k.upper() for k in SCRIPTS) + r')\*/', slot, doc)
    return '<!doctype html>\n<html lang="zh-CN">\n<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n' + doc


def warnings(snap):
    gm = snap.get('gm') or {}
    def good(row):
        return isinstance(row, dict) and all(isinstance(row.get(k), (float, int)) and math.isfinite(row[k])
                                            for k in ('last','change_pct')) and row['last'] > 0
    missing = [] if good(gm.get('vix')) else ['VIX']
    if sum(good(x) for x in ((gm.get('groups') or {}).get('APAC') or [])) != 3:
        missing.append('亚太指数')
    return ['外盘数据缺失 ' + '、'.join(missing) + '，暂停综合风险分'] if missing else []


def validate(html, day, version, old, history, new, rows):
    obj = payloads(html)
    if obj['SNAP']['date'] != day or obj['FC'].get('code_ver') != version:
        raise ValueError('页面日期或代码版本不匹配')
    if not all('id="view-' + k + '"' in html for k in VIEWS) or 'function marketView(' not in html:
        raise ValueError('页面缺少视图或数据兼容代码')
    if not isinstance(old, dict) or not isinstance(history, list) or not history:
        raise ValueError('原台账或历史不可读')
    if not rows or rows[-1]['date'] != day or day < history[-1]['date']:
        raise ValueError('拒绝日期倒退或日期不一致')
    by_day = {h['date']:h for h in rows}
    if len(by_day) != len(rows) or any(h['date'] not in by_day or (h['date'] != day and h != by_day[h['date']]) for h in history):
        raise ValueError('历史存档日期重复、丢失或被修改')
    # Allow only additive settlement fields and status transitions. Preserve the original forecasts.
    for book in BOOKS:
        def key(e):
            return tuple(e.get(k) for k in ('date','code','H','kind','ver','made','univ','method'))
        current = {key(e):e for e in new.get(book, [])}
        for e in old.get(book, []):
            row = current.get(key(e))
            if not row or any(k not in row or row[k] != v for k,v in e.items() if k != 'status'):
                raise ValueError(book + ' 历史原值丢失或变化 ' + e['date'])
            if row.get('status') != e.get('status') and not (e.get('status') == '待结算' and row.get('status') in ('已结算','作废')):
                raise ValueError(book + ' 结算状态倒退')
    return warnings(obj['SNAP'])


def backup(folder):
    """Private compressed, content-addressed checkpoints, no network writes."""
    root = Path(folder)
    state = {k: json.loads((root / (k + '.json')).read_text(encoding='utf-8')) for k in ('ledger','history','version')}
    day = state['history'][-1]['date']
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', day):
        raise ValueError('备份日期无效')
    data = json.dumps(state, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode()
    archive = root / 'checkpoints'
    archive.mkdir(exist_ok=True)
    dest = archive / (day + '-' + hashlib.sha256(data).hexdigest()[:16] + '.json.gz')
    if not dest.exists():
        tmp = dest.with_suffix('.tmp')
        tmp.write_bytes(gzip.compress(data))
        if gzip.decompress(tmp.read_bytes()) != data:
            raise ValueError('备份校验失败')
        os.replace(tmp, dest)
    elif gzip.decompress(dest.read_bytes()) != data:
        raise ValueError('已有备份校验失败')
    return dest
