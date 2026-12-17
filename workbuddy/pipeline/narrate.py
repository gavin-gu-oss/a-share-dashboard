"""2026-12-18a 把 AI 写的盘面解读注入页面（只在 Claude 版的定时任务里用）。
用法：python3 narrate.py work/narrative.json
narrative.json：{"date": "YYYY-MM-DD", "by": "Claude", "points": [{"k": "矛盾", "t": "…"}, {"k": "传导", "t": "…"}, {"k": "证伪", "t": "…"}]}
规则：date 必须等于页面数据日期；k 只能是 矛盾 / 传导 / 证伪，每类一条；每条不超过 120 个字。只改 out/hk-dashboard.html 里的 NARR，
不改 summary、台账、history 与存档；不满足格式就报错退出，页面保持原样。"""
import json, os, sys
ROOT = os.path.dirname(os.path.abspath(__file__))
PAGE = os.path.join(ROOT, 'out', 'hk-dashboard.html')


def main(path):
    n = json.load(open(path, encoding='utf-8'))
    rp = os.path.join(ROOT, 'out', 'run_report.json')
    if not os.path.exists(rp) or not os.path.exists(PAGE): raise SystemExit('先运行 pipeline.py，生成 out/run_report.json 与页面')
    rr = json.load(open(rp, encoding='utf-8'))
    if n.get('date') != rr['date']: raise SystemExit(f"日期不符：解读 {n.get('date')}，页面 {rr['date']}")
    pts = n.get('points') or []
    ks = [p.get('k') for p in pts]
    if sorted(ks) != sorted(['矛盾', '传导', '证伪']): raise SystemExit(f'points 必须恰好是 矛盾 / 传导 / 证伪 各一条，现在是 {ks}')
    for p in pts:
        if not isinstance(p.get('t'), str) or not p['t'].strip() or len(p['t']) > 120: raise SystemExit(f"「{p.get('k')}」为空或超过 120 字")
    order = {'矛盾': 0, '传导': 1, '证伪': 2}
    obj = dict(date=n['date'], by=str(n.get('by') or 'Claude')[:40], points=sorted([dict(k=p['k'], t=p['t'].strip()) for p in pts], key=lambda p: order[p['k']]))
    t = open(PAGE, encoding='utf-8').read()
    mark = 'const NARR = null;'
    if mark not in t:
        import re
        t, k = re.subn(r'const NARR = \{.*?\};(?=</script>)', mark, t, flags=re.S)
        if not k: raise SystemExit('页面里找不到 NARR 占位')
    t = t.replace(mark, 'const NARR = ' + json.dumps(obj, ensure_ascii=False).replace('</', '<\\/') + ';', 1)
    open(PAGE, 'w', encoding='utf-8').write(t)
    print('已注入盘面解读：', ' | '.join(p['k'] for p in obj['points']))


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'work', 'narrative.json'))
