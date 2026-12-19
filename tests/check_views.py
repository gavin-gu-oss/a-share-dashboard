"""Offline browser smoke check. Optional argument: locally exported current.html."""
import copy
import json
from pathlib import Path
import re
import sys
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/'workbuddy'))
import release

original = Path(sys.argv[1]).read_text(encoding='utf-8') if len(sys.argv)>1 else (root/'index.html').read_text(encoding='utf-8')
source = release.payloads(original)
html = release.refresh_view(original)
cases = ['standalone','regular','no-vix','bad-vix','apac','no-market','partial']
if len(sys.argv)>1:
    cases.remove('standalone')  # current.html may still contain the old scripts
with sync_playwright() as pw:
    browser = pw.chromium.launch()
    for width in (390, 1440):
        page = browser.new_page(viewport={'width':width,'height':900})
        page.on('pageerror',lambda error: errors.append(str(error)))
        page.on('console',lambda msg: errors.append(msg.text) if msg.type=='error' else None)
        for case in cases:
            errors = []
            s = copy.deepcopy(source['SNAP'])
            g = s.get('gm') or {}
            s['gm'] = g
            if case == 'no-vix': g['vix'] = None
            if case == 'bad-vix': g['vix'] = {'name':'VIX','last':None,'change_pct':0}
            if case == 'apac': g.setdefault('groups',{})['APAC'] = []
            if case == 'no-market': s['gm'] = None
            if case == 'partial':
                g.update(us_megacap=[None], commodities=[], fx=[], groups={})
                s.update(macro=None,ust=None)
            txt = json.dumps(s,ensure_ascii=False).replace('</','<\\/')
            variant = re.sub(r'<script>const SNAP = .*?;</script>', lambda m:'<script>const SNAP = '+txt+';</script>',html, count=1, flags=re.S)
            if case == 'standalone': variant = original
            page.goto('about:blank')
            page.set_content(variant)
            for view in release.VIEWS:
                page.locator('#tab-'+view).click(timeout=4000)
                panel = page.locator('#view-'+view)
                assert panel.is_visible() and panel.get_attribute('data-render')=='ok', (width,case,view,errors)
                content = panel.inner_text()
                assert len(content)>80 and not re.search(r'NaN|undefined%|Infinity%|null%',content), (width,case,view)
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+2"), (width,case,view,'overflow')
                if view == 'forecast':
                    page.locator('details[data-nav="结构回测"] summary').first.click(timeout=3000)
                    page.locator('[data-sigtab="rule"]').click(timeout=3000)
                    assert '滚动验证与成本敏感性' in panel.inner_text()
                if view == 'scorecard':
                    page.locator('#view-scorecard [data-k="all"]').click(timeout=3000)
                    assert '不重叠窗口' in panel.inner_text()
            if case not in ('regular','standalone'):
                assert page.locator('#view-decision [role="status"]').count()
            assert not errors,(case,errors)
            print('OK',width,case)
        page.close()
    browser.close()
