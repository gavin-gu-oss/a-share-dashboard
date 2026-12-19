#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
A 股决策台-Gavin Gu · Workbuddy 版 · 服务型运行壳（app.py）

目的：每日任务在 WorkBuddy 平台上自己跑，不依赖Gavin Gu的电脑。只负责"调度 + 保存 + 展示"，不改任何计算：
pipeline/ 是代码包原样还原（与 Claude 版同一份），运行时设 HK_EDITION=workbuddy。

对应 WorkBuddy《需求-服务型改造-v1》：
  - 单端口：读环境变量 PORT，绑定 0.0.0.0；启动秒级返回，启动时不跑 pipeline；
  - 冻结快照：每次成功写 data/snapshots/YYYY-MM-DD.json（元数据+摘要+校验值）与同名 .html.gz（当天页面），
    页面只读最新快照（data/current.html），不现算；
  - 惰性重建 + 后台复查：每次打开页面、以及后台每 10 分钟，检查当天（工作日 18:00 后）是否已有快照，没有就后台重建；
  - 单飞锁：同一时间只跑一个；失败或超时保留旧快照，status=stale，原因写进 lastError；
  - 无新收盘数据（退出码 3）不算错误：status 保持 ready，21:00 后仍无数据就认定当天休市，不再重试；
  - 台账原子写入、条数单调不减（不满足就当失败处理，不覆盖）；
  - 端点：/  /api/version  /api/health  /api/rebuild(POST, token)  /api/ledger/export(token)
          /api/state/export(token，整个 data/ 打包，发布前迁移用)  /api/diag(token，平台三项实测)
          /api/refresh(POST，页面"检查更新"按钮用，只做惰性检查，不强制)
          /api/wake(GET，外部定时唤醒用，效果同打开页面)  /api/ingest(POST, token，外部算好后推送，备用)
  - 鉴权：X-Token 头或 ?token=。WorkBuddy 平台网关会拦掉 Authorization 头（实测），Bearer 方式只在本地可用
"""

import base64, gzip, hashlib, io, json, os, shutil, signal, subprocess, sys, tarfile, threading, time, traceback
import datetime as dt
import urllib.request, urllib.error
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

import release
SRV_VER = 'srv-1.3'
# srv-1.2（2026-12-16）：只更新 /api/diag 的数据源连通性清单（代码包 2026-11-05a 起不再用监测站，2026-12-16a 新增纽约联储 / BLS / ECB / 美联储），其余不变。
# srv-1.1（2026-11-01）：① 影子副本 data/.state/：发布会用上传包里的同名文件覆盖云端 data/（实测），
#   启动时若发现上传的比影子旧，自动从影子恢复，发布不再需要先迁移；新版不允许种子 override 绕过对账。
#   ② diag 的"撑过重新发布"改用部署标记（app.py 的 inode+ctime）判断。③ /api/wake：外部定时唤醒用。
#   ④ KEEPALIVE_URL：重建期间每 45 秒自访问一次公网地址，防止平台在重建中途把服务休眠。⑤ /api/ingest：外部算好后推送进来（备用）。
ROOT = os.path.dirname(os.path.abspath(__file__))
CODE = os.path.join(ROOT, 'pipeline')                                  # 代码包还原后的源码（只读使用）
DATA = os.path.abspath(os.environ.get('DATA_DIR') or os.path.join(ROOT, 'data'))
SNAP = os.path.join(DATA, 'snapshots')
SHADOW = os.path.join(DATA, '.state')                                # 影子副本：上传包里没有这个目录，发布覆盖不到
KEEPALIVE_URL = os.environ.get('KEEPALIVE_URL', '').strip()           # 例：https://…workbuddy.host/api/health?sharecode=…
KEEPALIVE_SEC = int(os.environ.get('KEEPALIVE_SEC', '45'))            # 实测平台空闲不到 3 分钟就会停掉服务
BOOT = {}
CST = dt.timezone(dt.timedelta(hours=8))

READY_AT = os.environ.get('HK_READY_AT', '19:15')        # 工作日几点后开始尝试当天更新（北京时间）
NODATA_AT = os.environ.get('HK_NODATA_AT', '21:00')      # 这个时间后仍"无新收盘数据" → 认定当天休市
RETRY_MIN = int(os.environ.get('HK_RETRY_MIN', '30'))    # 自动重试间隔（分钟）
MAX_TRIES = int(os.environ.get('HK_MAX_TRIES', '6'))     # 每天自动尝试上限
TTL_MIN = int(os.environ.get('HK_TTL_MIN', '10'))        # 后台复查间隔（分钟）
RUN_TIMEOUT = int(os.environ.get('HK_RUN_TIMEOUT', '900'))   # 单次重建硬超时（秒）；实测 2 核约 410 秒，留余量；超时按失败处理
REFRESH_COOLDOWN = int(os.environ.get('HK_REFRESH_COOLDOWN', '600'))
KEEP_HTML = int(os.environ.get('HK_KEEP_HTML_DAYS', '250'))  # 页面 .html.gz 保留份数（元数据 .json 永久保留）
PIPELINE = os.environ.get('HK_PIPELINE_SCRIPT', 'pipeline.py')  # 仅测试时替换
TOKEN = os.environ.get('REBUILD_TOKEN', '').strip()
GH_TOKEN = os.environ.get('STATE_GH_TOKEN', '').strip()           # 可选：GitHub 持久化
GH_REPO = os.environ.get('STATE_GH_REPO', '').strip()
GH_BRANCH = os.environ.get('STATE_GH_BRANCH', '').strip()
GH_PATH = os.environ.get('STATE_GH_PATH', 'workbuddy-state/a-share-desk').strip('/')
DATA_HOSTS = ['https://hq.sinajs.cn', 'https://money.finance.sina.com.cn', 'https://vip.stock.finance.sina.com.cn',
              'https://qt.gtimg.cn', 'https://web.ifzq.gtimg.cn', 'https://home.treasury.gov',
              'https://www.csindex.com.cn', 'https://datacenter-web.eastmoney.com', 'https://www.chinamoney.com.cn',
              'https://query.sse.com.cn', 'https://markets.newyorkfed.org', 'https://api.bls.gov',
              'https://data-api.ecb.europa.eu', 'https://www.federalreserve.gov']   # srv-1.2：与代码包 2026-12-16a 的取数来源一致

T0 = time.time()
STARTED = dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z')
LOCK = threading.Lock()                     # 单飞锁
FILE_LOCK = threading.Lock()                # sched.json / runs.json 读改写
RUN = {'running': False, 'reason': None, 'since': None, 'step': None}
LOGBUF = []
LAST_REFRESH = [0.0]


# ---------------- 工具 ----------------
def now_cst():
    return dt.datetime.now(CST)


def iso(t=None):
    return (t or now_cst()).isoformat(timespec='seconds')


def log(msg):
    line = f'{now_cst():%m-%d %H:%M:%S} {msg}'
    print(line, flush=True)
    LOGBUF.append(line); del LOGBUF[:-300]
    try:
        with open(os.path.join(DATA, 'server.log'), 'a', encoding='utf-8') as f:
            f.write(line + '\n')
        p = os.path.join(DATA, 'server.log')
        if os.path.getsize(p) > 2_000_000:          # 日志只留最近约 1MB
            tail = open(p, 'rb').read()[-1_000_000:]
            atomic_write(p, tail)
    except Exception:
        pass


def atomic_write(path, data):
    """临时文件 + rename，读的人永远拿到完整文件"""
    if isinstance(data, str):
        data = data.encode('utf-8')
    tmp = f'{path}.tmp{os.getpid()}{threading.get_ident()}'
    with open(tmp, 'wb') as f:
        f.write(data); f.flush(); os.fsync(f.fileno())
    os.replace(tmp, path)


def wjson(path, obj):
    atomic_write(path, json.dumps(obj, ensure_ascii=False, indent=1))


def rjson(path, default=None):
    try:
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return default


def sha(b):
    return hashlib.sha256(b).hexdigest()


def code_version():
    try:
        return open(os.path.join(CODE, 'VERSION'), encoding='utf-8').read().strip()
    except Exception:
        return 'unknown'


def counts(ledger, history):
    L = ledger if isinstance(ledger, dict) else {}
    c = {k: len(L.get(k) or []) for k in release.BOOKS}
    c['history'] = len(history) if isinstance(history, list) else 0
    return c


def state_date(ledger, history):
    ds = [h.get('date', '') for h in (history or []) if isinstance(h, dict)]
    ds += [e.get('date', '') for e in ((ledger or {}).get('stance') or []) if isinstance(e, dict)]
    ds = [d for d in ds if d]
    return max(ds) if ds else ''


def authed(handler):
    if not TOKEN:            # 未配置 token：只靠平台的 sharecode 链接口令把关（HANDOFF 里有说明）
        return True
    h = handler.headers.get('Authorization', '')
    q = handler.path.split('?', 1)[1] if '?' in handler.path else ''
    qs = dict(kv.split('=', 1) for kv in q.split('&') if '=' in kv)
    return h == f'Bearer {TOKEN}' or handler.headers.get('X-Token', '') == TOKEN or qs.get('token') == TOKEN


# ---------------- 状态 ----------------
def version_info():
    v = rjson(os.path.join(DATA, 'version.json'), {}) or {}
    cv, dd = v.get('codeVersion') or code_version(), v.get('dataDate') or ''
    runs = rjson(os.path.join(DATA, 'runs.json'), []) or []
    last = runs[-1] if runs else {}
    last_ok = next((r for r in reversed(runs) if r.get('exit') in (0, 3)), None)
    failed = bool(last) and last.get('exit') not in (0, 3) and (not last_ok or last_ok['at'] < last['at'])
    status = 'building' if RUN['running'] else ('stale' if failed else 'ready')
    o = {'modelVersion': f'{cv}@{dd}', 'codeVersion': cv, 'dataDate': dd, 'generatedAt': v.get('generatedAt'),
         'status': status,
         'progress': ({'reason': RUN['reason'], 'elapsedSec': int(time.time() - RUN['since']), 'step': RUN['step']}
                      if RUN['running'] else None),
         'name': 'A 股决策台-Gavin Gu · Workbuddy 版', 'edition': 'Workbuddy 版', 'kind': 'python-service',
         'server': SRV_VER, 'startedAt': STARTED,
         'serverTime': dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z'),
         'persistence': 'data/ + github' if gh_on() else 'data/', 'schedule': f'工作日 {READY_AT} 起（北京时间）'}
    o['uiVersion'] = code_version()
    o['pageCheck'] = 'structure-only'
    o['warnings'] = (rjson(os.path.join(SNAP, f'{dd}.json'), {}) or {}).get('warnings') or []
    try:
        with open(os.path.join(DATA, 'current.html'), encoding='utf-8') as stream:
            obj = release.payloads(stream.read())
        if obj['SNAP']['date'] != dd:
            raise ValueError('快照日期不一致')
        o['warnings'] = list(dict.fromkeys(o['warnings'] + release.warnings(obj['SNAP'])))
    except Exception:
        o['pageCheck'] = 'invalid'
        if status != 'building':
            o.update(status='stale', lastError='页面快照未生成或不可读')
    if failed:
        o['lastError'] = last.get('error') or f"退出码 {last.get('exit')}"
    return o


def health_info():
    runs = rjson(os.path.join(DATA, 'runs.json'), []) or []
    last = runs[-1] if runs else {}
    res = {0: 'ok', 3: 'no_new_data'}.get(last.get('exit'), 'failed' if last else None)
    return {'ok': True, 'uptimeSec': int(time.time() - T0), 'lastBuildAt': last.get('at'), 'lastBuildResult': res}


# ---------------- GitHub 持久化（可选） ----------------
def gh_on():
    return bool(GH_TOKEN and GH_REPO)


def gh_req(method, name, body=None):
    url = f'https://api.github.com/repos/{GH_REPO}/contents/{GH_PATH}/{name}'
    if method == 'GET' and GH_BRANCH:
        url += f'?ref={GH_BRANCH}'
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None, method=method,
                                 headers={'Authorization': f'Bearer {GH_TOKEN}', 'Accept': 'application/vnd.github+json',
                                          'User-Agent': 'a-share-desk', 'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode())


def gh_get(name):
    try:
        j = gh_req('GET', name)
        return base64.b64decode(j['content']), j['sha']
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None, None
        raise


def gh_push(files, msg):
    if not gh_on():
        return
    try:
        for name, raw in files.items():
            _, s = gh_get(name)
            body = {'message': msg, 'content': base64.b64encode(raw).decode()}
            if s: body['sha'] = s
            if GH_BRANCH: body['branch'] = GH_BRANCH
            gh_req('PUT', name, body)
        log(f'GitHub 持久化：已推送 {len(files)} 个文件')
    except Exception as e:
        log(f'GitHub 持久化失败（不影响页面）：{e}')


def gh_reconcile():
    """启动后（后台）：GitHub 上的台账比 data/ 新，就采用 GitHub 的（只会前进，不会后退）"""
    if not gh_on():
        return
    try:
        gl, _ = gh_get('ledger.json'); gh, _ = gh_get('history.json')
        if not gl or not gh:
            return
        GL, GH = json.loads(gl), json.loads(gh)
        LL, LH = rjson(os.path.join(DATA, 'ledger.json')), rjson(os.path.join(DATA, 'history.json'))
        if state_date(GL, GH) > state_date(LL, LH) and all(counts(GL, GH)[k] >= counts(LL, LH)[k] for k in counts(LL, LH)):
            with LOCK:
                atomic_write(os.path.join(DATA, 'ledger.json'), gl)
                atomic_write(os.path.join(DATA, 'history.json'), gh)
            log(f'启动对账：GitHub 台账（{state_date(GL, GH)}）比本地（{state_date(LL, LH)}）新，已采用')
    except Exception as e:
        log(f'启动对账跳过：{e}')


# ---------------- 重建 ----------------
def append_run(rec):
    with FILE_LOCK:
        runs = rjson(os.path.join(DATA, 'runs.json'), []) or []
        runs.append(rec)
        wjson(os.path.join(DATA, 'runs.json'), runs[-200:])


def ensure_curl_shim():
    """沙箱没有 curl 时，pipeline 的 curl 调用改走 Python 垫片（不改 pipeline 代码）"""
    if shutil.which('curl'):
        return None
    b = os.path.join(DATA, 'bin'); os.makedirs(b, exist_ok=True)
    p = os.path.join(b, 'curl')
    shutil.copyfile(os.path.join(ROOT, 'tools', 'curl_shim.py'), p)
    os.chmod(p, 0o755)
    return b


def build(reason, force=False):
    """调用前必须已持有 LOCK。成功才覆盖；任何异常都保留旧快照"""
    RUN.update(running=True, reason=reason, since=time.time(), step='准备')
    run_dir = os.path.join(DATA, 'run')
    rec = {'at': iso(), 'reason': reason, 'force': force, 'exit': None, 'date': None}
    out_tail = []
    try:
        shutil.rmtree(run_dir, ignore_errors=True)
        shutil.copytree(CODE, run_dir)
        os.makedirs(os.path.join(run_dir, 'work'), exist_ok=True)
        shutil.copyfile(os.path.join(DATA, 'ledger.json'), os.path.join(run_dir, 'work', 'ledger_prev.json'))
        shutil.copyfile(os.path.join(DATA, 'history.json'), os.path.join(run_dir, 'work', 'history_prev.json'))
        env = dict(os.environ, HK_EDITION='workbuddy', PYTHONIOENCODING='utf-8', PYTHONUNBUFFERED='1')
        shim = ensure_curl_shim()
        if shim:
            env['PATH'] = shim + os.pathsep + env.get('PATH', '')
        cmd = [sys.executable, '-u', PIPELINE] + (['--force'] if force else [])
        log(f'开始重建（{reason}）{"，强制" if force else ""}')
        p = subprocess.Popen(cmd, cwd=run_dir, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                             text=True, encoding='utf-8', errors='replace', start_new_session=True)

        def reader():
            for line in p.stdout:
                line = line.rstrip()
                if line:
                    out_tail.append(line); del out_tail[:-80]
                    RUN['step'] = line[:120]
        th = threading.Thread(target=reader, daemon=True); th.start()
        try:
            p.wait(timeout=RUN_TIMEOUT)
        except subprocess.TimeoutExpired:
            try: os.killpg(p.pid, signal.SIGKILL)
            except Exception: p.kill()
            p.wait()
            raise TimeoutError(f'重建超过 {RUN_TIMEOUT} 秒，已终止')
        th.join(5)
        rec['exit'] = p.returncode
        report = rjson(os.path.join(run_dir, 'out', 'run_report.json'), {}) or {}
        rec['date'] = report.get('date')
        rec['bad'] = [x for x in (report.get('log') or []) if '✗' in x][:12]
        if p.returncode == 3:
            log('无新收盘数据（退出码 3），快照不变')
        elif p.returncode != 0:
            rec['error'] = next((x for x in reversed(out_tail) if '✗' in x), out_tail[-1] if out_tail else f'退出码 {p.returncode}')[:300]
            log(f'✗ 重建失败：{rec["error"]}')
        else:
            commit(run_dir, report, reason, rec)
    except Exception as e:
        rec['exit'] = rec['exit'] if rec['exit'] not in (None, 0) else -1
        rec['error'] = str(e)[:300]
        log(f'✗ 重建失败：{e}' + ('' if isinstance(e, (TimeoutError, ValueError)) else f'\n{traceback.format_exc()[-500:]}'))
    finally:
        if rec.get('exit') not in (0, 3):
            rec['tail'] = out_tail[-25:]
        append_run(rec)
        RUN.update(running=False, reason=None, since=None, step=None)
    return rec


def commit(run_dir, report, reason, rec):
    """校验 → 写快照 → 原子替换当前页面与台账。校验不过就抛异常（外层记失败、保留旧快照）"""
    out = os.path.join(run_dir, 'out')
    html = open(os.path.join(out, 'hk-dashboard.html'), 'rb').read()
    lraw = open(os.path.join(out, 'ledger.json'), 'rb').read()
    hraw = open(os.path.join(out, 'history.json'), 'rb').read()
    L, Hs = json.loads(lraw), json.loads(hraw)
    if len(html) < 50_000 or b'Workbuddy' not in html:
        raise ValueError(f'生成的页面异常（{len(html)} 字节或缺少 Workbuddy 版标注）')
    old = counts(rjson(os.path.join(DATA, 'ledger.json')), rjson(os.path.join(DATA, 'history.json')))
    new = counts(L, Hs)
    shrink = [f'{k} {old[k]}→{new[k]}' for k in old if new[k] < old[k]]
    if shrink:
        raise ValueError('台账条数减少，拒绝覆盖：' + '，'.join(shrink))
    date = report.get('date') or state_date(L, Hs)
    os.makedirs(SNAP, exist_ok=True)
    extra = release.validate(html.decode('utf-8'), date, code_version(),
                             rjson(os.path.join(DATA,'ledger.json')), rjson(os.path.join(DATA,'history.json')), L, Hs)
    rec['bad'] = list(dict.fromkeys(extra + (rec.get('bad') or [])))
    release.backup(DATA)
    meta_p = os.path.join(SNAP, f'{date}.json')
    prev = rjson(meta_p, {}) or {}
    meta = {'date': date, 'rev': int(prev.get('rev', 0)) + 1, 'codeVersion': code_version(), 'edition': 'Workbuddy 版',
            'generatedAt': iso(), 'reason': reason, 'force': rec.get('force', False),
            'summary': report.get('summary') or [], 'warnings': rec.get('bad') or [],
            'counts': new, 'sha256': {'html': sha(html), 'ledger': sha(lraw), 'history': sha(hraw)},
            'page': f'{date}.html.gz'}
    atomic_write(os.path.join(SNAP, f'{date}.html.gz'), gzip.compress(html, 9))
    wjson(meta_p, meta)
    atomic_write(os.path.join(DATA, 'ledger.json'), lraw)
    atomic_write(os.path.join(DATA, 'history.json'), hraw)
    atomic_write(os.path.join(DATA, 'current.html'), html)
    wjson(os.path.join(DATA, 'version.json'), {'codeVersion': code_version(), 'dataDate': date,
                                                'generatedAt': meta['generatedAt'], 'source': reason})
    rec['date'] = date
    log(f'✓ 重建成功：数据 {date}（第 {meta["rev"]} 版快照），台账 {new}')
    write_shadow(date)
    release.backup(DATA)
    prune()
    gh_push({'ledger.json': lraw, 'history.json': hraw, f'snapshots/{date}.json': json.dumps(meta, ensure_ascii=False, indent=1).encode()},
            f'A股决策台 Workbuddy 版 · 数据 {date}')


def prune():
    pages = sorted(f for f in os.listdir(SNAP) if f.endswith('.html.gz'))
    for f in pages[:-KEEP_HTML] if len(pages) > KEEP_HTML else []:
        try: os.remove(os.path.join(SNAP, f))
        except Exception: pass


CORE = ('ledger.json', 'history.json', 'version.json', 'current.html')


def write_shadow(date=None, applied_override=None):
    """把当前状态复制到 data/.state/（影子副本）。date 给定时只同步那一天的快照，否则同步全部快照"""
    os.makedirs(os.path.join(SHADOW, 'snapshots'), exist_ok=True)
    for n in CORE:
        p = os.path.join(DATA, n)
        if os.path.exists(p):
            atomic_write(os.path.join(SHADOW, n), open(p, 'rb').read())
    names = [f'{date}.json', f'{date}.html.gz'] if date else (os.listdir(SNAP) if os.path.isdir(SNAP) else [])
    for f in names:
        p = os.path.join(SNAP, f)
        if os.path.isfile(p):
            atomic_write(os.path.join(SHADOW, 'snapshots', f), open(p, 'rb').read())
    if applied_override is not None:
        sv = rjson(os.path.join(SHADOW, 'version.json'), {}) or {}
        sv['appliedOverride'] = applied_override
        wjson(os.path.join(SHADOW, 'version.json'), sv)


def reconcile_upload():
    """启动时：上传包是否用旧文件覆盖了云端较新的 data/？是就从影子副本恢复。只做本地文件比较，毫秒级"""
    lv = rjson(os.path.join(DATA, 'version.json'), {}) or {}
    sv = rjson(os.path.join(SHADOW, 'version.json'))
    if sv is None:
        write_shadow(applied_override=lv.get('override'))
        return '首次启动，已建立影子副本'
    lc = counts(rjson(os.path.join(DATA, 'ledger.json')), rjson(os.path.join(DATA, 'history.json')))
    sc = counts(rjson(os.path.join(SHADOW, 'ledger.json')), rjson(os.path.join(SHADOW, 'history.json')))
    key = lambda v: (v.get('dataDate') or '', v.get('generatedAt') or '')
    # 种子包的 override 不能绕过日期和台账完整性校验。
    shadow_has_more = any(sc[k] > lc[k] for k in lc)
    local_has_more = any(lc[k] > sc[k] for k in lc)
    if (shadow_has_more and (local_has_more or key(lv)[0] > key(sv)[0])) or (local_has_more and key(sv)[0] > key(lv)[0]):
        raise ValueError('上传与影子数据存在交叉缺失，暂停启动，先从独立备份核实')
    if shadow_has_more or (not local_has_more and key(sv) > key(lv)):
        for n in CORE:
            p = os.path.join(SHADOW, n)
            if os.path.exists(p):
                atomic_write(os.path.join(DATA, n), open(p, 'rb').read())
        restored = 0
        sd = os.path.join(SHADOW, 'snapshots')
        for f in (os.listdir(sd) if os.path.isdir(sd) else []):
            src, dst = os.path.join(sd, f), os.path.join(SNAP, f)
            if not os.path.exists(dst) or open(dst, 'rb').read() != open(src, 'rb').read():
                atomic_write(dst, open(src, 'rb').read()); restored += 1
        return (f'发布用旧文件覆盖了 data/（上传 {key(lv)[0]} / {lc}，影子 {key(sv)[0]} / {sc}），'
                f'已从影子副本恢复核心文件和 {restored} 个快照文件')
    if key(lv) > key(sv) or any(lc[k] > sc[k] for k in lc):
        write_shadow()
        return '上传的 data/ 比影子新（多半是发布前做了迁移），已更新影子副本'
    return '上传的 data/ 与影子一致，无需处理'


def keepalive_loop():
    """重建期间每 KEEPALIVE_SEC 秒经公网地址访问自己一次，避免平台按"无入站流量"把正在重建的服务停掉"""
    while True:
        time.sleep(KEEPALIVE_SEC)
        if KEEPALIVE_URL and RUN['running']:
            try:
                urllib.request.urlopen(urllib.request.Request(KEEPALIVE_URL, headers={'User-Agent': 'a-share-desk-keepalive'}), timeout=20).read()
            except Exception:
                pass


def ingest(body):
    """外部（如 GitHub Actions）算好后推送：{"html","ledger","history","report"}，与自己跑出来的结果走同一套校验和写入"""
    j = json.loads(body.decode('utf-8'))
    if not LOCK.acquire(blocking=False):
        return 409, {'ok': False, 'message': '正在重建，稍后再推送'}
    rec = {'at': iso(), 'reason': '外部推送', 'force': False, 'exit': None, 'date': None}
    tmp = os.path.join(DATA, 'ingest')
    try:
        shutil.rmtree(tmp, ignore_errors=True); os.makedirs(os.path.join(tmp, 'out'))
        open(os.path.join(tmp, 'out', 'hk-dashboard.html'), 'w', encoding='utf-8').write(j['html'])
        for n in ('ledger', 'history'):
            open(os.path.join(tmp, 'out', f'{n}.json'), 'w', encoding='utf-8').write(json.dumps(j[n], ensure_ascii=False))
        report = j.get('report') or {}
        rec['bad'] = [x for x in (report.get('log') or []) if '✗' in x][:12]
        commit(tmp, report, '外部推送', rec)
        rec['exit'] = 0
        return 200, {'ok': True, 'date': rec['date']}
    except Exception as e:
        rec['exit'], rec['error'] = -1, f'推送被拒：{e}'[:300]
        log(f'✗ {rec["error"]}')
        return 422, {'ok': False, 'message': rec['error']}
    finally:
        append_run(rec)
        shutil.rmtree(tmp, ignore_errors=True)
        LOCK.release()


def start(reason, force=False):
    if not LOCK.acquire(blocking=False):
        return False

    def work():
        try:
            build(reason, force)
        finally:
            LOCK.release()
    threading.Thread(target=work, daemon=True).start()
    return True


# ---------------- 惰性检查（页面请求 + 后台 TTL 共用） ----------------
def due_check(manual=False):
    """返回 (是否应该现在重建, 原因)。只针对"今天"：pipeline 只能生成当天收盘后的数据，错过的日子无法事后补算"""
    t = now_cst(); today = t.date().isoformat(); hm = t.strftime('%H:%M')
    if RUN['running']:
        return False, '已在重建'
    v = rjson(os.path.join(DATA, 'version.json'), {}) or {}
    if v.get('dataDate') == today:
        return False, '今天已更新'
    if not manual and (t.weekday() >= 5 or hm < READY_AT):
        return False, '不在更新时段'
    s = (rjson(os.path.join(DATA, 'sched.json'), {}) or {}).get(today, {})
    if s.get('nodata'):
        return False, '今天已确认无新收盘数据'
    if manual:
        return True, '手动检查'
    tries = s.get('tries', [])
    if len(tries) >= MAX_TRIES:
        return False, '今天自动尝试次数已用完'
    if tries and (t - dt.datetime.fromisoformat(tries[-1]['at'])).total_seconds() < RETRY_MIN * 60:
        return False, '等待重试间隔'
    return True, '定时（惰性）'


def kick(origin, manual=False):
    ok, why = due_check(manual)
    if not ok:
        return False, why
    if not LOCK.acquire(blocking=False):
        return False, '已在重建'
    t = now_cst(); today = t.date().isoformat()

    def work():
        try:
            rec = build(f'{why} · {origin}')
            with FILE_LOCK:
                sched = rjson(os.path.join(DATA, 'sched.json'), {}) or {}
                d = sched.setdefault(today, {'tries': []})
                d['tries'].append({'at': rec['at'], 'exit': rec['exit']})
                if rec['exit'] == 3 and now_cst().strftime('%H:%M') >= NODATA_AT and now_cst().date().isoformat() == today:
                    d['nodata'] = True
                keep = (t.date() - dt.timedelta(days=30)).isoformat()
                wjson(os.path.join(DATA, 'sched.json'), {k: x for k, x in sched.items() if k >= keep})
        finally:
            LOCK.release()
    threading.Thread(target=work, daemon=True).start()
    return True, why


def ttl_loop():
    gh_reconcile()
    while True:
        try:
            kick('后台复查')
        except Exception as e:
            log(f'后台复查异常：{e}')
        time.sleep(TTL_MIN * 60)


# ---------------- 诊断（平台三项实测） ----------------
def diag():
    o = {'python': sys.version.split()[0], 'curl': shutil.which('curl') or '无（使用垫片）', 'cpu': os.cpu_count()}
    try:
        import numpy; o['numpy'] = numpy.__version__
    except Exception as e:
        o['numpy'] = f'不可用：{e}'
    try:
        mem = {l.split(':')[0]: l.split(':')[1].strip() for l in open('/proc/meminfo') if ':' in l}
        o['memTotal'], o['memAvailable'] = mem.get('MemTotal'), mem.get('MemAvailable')
    except Exception:
        o['memTotal'] = '未知'
    try:
        import resource; o['maxRssMB'] = round(resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss / 1024, 1)
    except Exception:
        pass
    boots = rjson(os.path.join(DATA, '.boots.json'), []) or []
    o['boots'] = boots[-10:]
    o['dataSurvivedRestart'] = len(boots) > 1
    o['dataSurvivedRepublish'] = len({b.get('deploy') for b in boots if b.get('deploy')}) > 1
    o['thisBoot'] = BOOT
    o['note'] = ('deploy = app.py 的 inode+ctime，每次发布（哪怕代码没改）都会变。boots 里有多个不同 deploy = 重新发布后 data/ 里的运行期文件还在；'
                 'thisBoot.reconcile 说明这次启动时上传包有没有覆盖较新的数据、是否已从影子副本恢复')
    net = {}
    for u in DATA_HOSTS:
        t = time.time()
        try:
            req = urllib.request.Request(u + '/', headers={'User-Agent': 'Mozilla/5.0'})
            with urllib.request.urlopen(req, timeout=8) as r:
                net[u] = f'HTTP {r.status}，{(time.time() - t) * 1000:.0f} ms'
        except urllib.error.HTTPError as e:
            net[u] = f'HTTP {e.code}（可达），{(time.time() - t) * 1000:.0f} ms'
        except Exception as e:
            net[u] = f'不可达：{type(e).__name__} {str(e)[:80]}'
    o['network'] = net
    runs = rjson(os.path.join(DATA, 'runs.json'), []) or []
    o['recentRuns'] = [{k: r.get(k) for k in ('at', 'reason', 'exit', 'date', 'error')} for r in runs[-8:]]
    o['log'] = LOGBUF[-30:]
    return o


def state_tar():
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode='w:gz') as tar:
        for name in ('ledger.json', 'history.json', 'current.html', 'version.json', 'runs.json', 'sched.json', 'snapshots', 'checkpoints'):
            p = os.path.join(DATA, name)
            if os.path.exists(p):
                tar.add(p, arcname=f'data/{name}')
    return buf.getvalue()


# ---------------- 页面 ----------------
WIDGET = r'''
<div id="wb-bar" style="position:fixed;left:50%;transform:translateX(-50%);top:calc(8px + env(safe-area-inset-top,0px));z-index:9999;display:none;font:12px -apple-system,'PingFang SC',sans-serif;background:#1b2f55;color:#fff;border-radius:999px;padding:6px 14px;box-shadow:0 2px 12px rgba(0,0,0,.18)"></div>
<div style="position:fixed;right:14px;bottom:calc(14px + env(safe-area-inset-bottom,0px));z-index:9999;font:12px -apple-system,'PingFang SC',sans-serif;text-align:right">
  <div id="wb-msg" style="display:none;margin-bottom:6px;max-width:260px;background:rgba(255,255,255,.96);color:#333;border-radius:10px;padding:8px 10px;box-shadow:0 2px 10px rgba(0,0,0,.12);line-height:1.5;text-align:left"></div>
  <a href="snapshot.html" id="wb-save" download="A-share-dashboard.html" style="display:inline-block;background:var(--surface,#fff);color:var(--ink,#18345e);margin-right:6px;padding:7px 10px;border-radius:999px;border:1px solid #8994a9;text-decoration:none">保存网页</a>
  <button id="wb-btn" style="border:1px solid rgba(127,127,127,.35);background:rgba(255,255,255,.92);color:#1b2f55;border-radius:999px;padding:7px 12px;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.08)">检查更新</button>
</div>
<script>(function(){
  var q = location.search || '', bar = document.getElementById('wb-bar'), btn = document.getElementById('wb-btn'), msg = document.getElementById('wb-msg');
  var shown = __DATE__, timer = null;
  document.getElementById('wb-save').href = 'snapshot.html' + q;
  function note(t){ msg.style.display = t ? 'block' : 'none'; msg.textContent = t || ''; }
  function poll(){
    fetch('api/version' + q, {cache:'no-store'}).then(function(r){ return r.json(); }).then(function(v){
      if (v.status === 'building') {
        var p = v.progress || {}; bar.style.display = 'block';
        bar.textContent = '正在更新数据…已运行 ' + (p.elapsedSec || 0) + ' 秒（通常 2–5 分钟），当前显示的是 ' + shown + ' 的快照';
        btn.disabled = true; btn.textContent = '更新中…'; if (!timer) timer = setInterval(poll, 5000); return;
      }
      bar.style.display = 'none'; btn.disabled = false; btn.textContent = '检查更新';
      if (timer) { clearInterval(timer); timer = null; }
      if (v.dataDate && v.dataDate !== shown) { note('已更新到 ' + v.dataDate + '，正在刷新…'); setTimeout(function(){ location.reload(); }, 800); return; }
      if (v.status === 'stale') { bar.style.display = 'block'; bar.style.background = '#a15c00'; bar.textContent = '最近一次更新失败，当前为 ' + shown + ' 的快照'; }
    }).catch(function(){});
  }
  btn.onclick = function(){
    btn.disabled = true;
    fetch('api/refresh' + q, {method:'POST'}).then(function(r){ return r.json(); }).then(function(j){
      note(j.message); if (j.started) { if (!timer) timer = setInterval(poll, 5000); } else btn.disabled = false; poll();
    }).catch(function(){ btn.disabled = false; note('请求失败，请稍后再试'); });
  };
  poll();
})();</script>
'''

PLACEHOLDER = '''<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>A 股决策台-Gavin Gu · Workbuddy 版</title></head><body style="font:15px -apple-system,'PingFang SC',sans-serif;padding:40px;color:#333">
<h2>A 股决策台-Gavin Gu · Workbuddy 版</h2><p>还没有可展示的快照，数据正在准备中。请稍后刷新。</p></body></html>'''


def page():
    p = os.path.join(DATA, 'current.html')
    html = open(p, encoding='utf-8').read() if os.path.exists(p) else PLACEHOLDER
    d = (rjson(os.path.join(DATA, 'version.json'), {}) or {}).get('dataDate') or ''
    if html != PLACEHOLDER:
        try:
            html = release.refresh_view(html)
        except Exception as exc:
            log('页面兼容处理失败 ' + type(exc).__name__)
            html = PLACEHOLDER.replace('还没有可展示的快照，数据正在准备中。请稍后刷新。','当前快照无法解析，请检查版本与备份。')
    w = WIDGET.replace('__DATE__', json.dumps(d))
    i = html.rfind('</body>')
    return (html[:i] + w + html[i:] if i >= 0 else html + w).encode('utf-8')


class H(BaseHTTPRequestHandler):
    server_version = 'a-share-desk/' + SRV_VER
    protocol_version = 'HTTP/1.1'

    def log_message(self, *a):
        pass

    def send(self, code, body, ctype='application/json; charset=utf-8', extra=None):
        if isinstance(body, (dict, list)):
            body = json.dumps(body, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def route(self):
        return self.path.split('?', 1)[0].rstrip('/') or '/'

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        r = self.route()
        try:
            if r in ('/', '/index.html'):
                try: kick('页面访问')
                except Exception: pass
                return self.send(200, page(), 'text/html; charset=utf-8')
            if r == '/snapshot.html':
                path = os.path.join(DATA, 'current.html')
                if not os.path.isfile(path):
                    return self.send(404, {'error':'no_snapshot'})
                with open(path, encoding='utf-8') as stream:
                    content = release.refresh_view(stream.read())
                content = content.replace('每个交易日收盘后自动更新。','此文件为收盘快照，数据日期见页首。')
                return self.send(200, content.encode('utf-8'), 'text/html; charset=utf-8',
                                 {'Content-Disposition': 'attachment; filename="A-share-dashboard.html"'})
            if r == '/api/version':
                return self.send(200, version_info())
            if r == '/api/health':
                return self.send(200, health_info())
            if r == '/api/wake':        # 外部定时唤醒：顺带做一次惰性检查（与打开页面效果相同），返回当前状态
                ok, why = kick('外部唤醒')
                v = version_info()
                return self.send(200, {'started': ok, 'why': why, 'status': v['status'], 'dataDate': v['dataDate'],
                                       'progress': v['progress'], 'uptimeSec': int(time.time() - T0)})
            if r in ('/api/ledger/export', '/api/state/export', '/api/diag'):
                if not authed(self):
                    return self.send(401, {'error': 'unauthorized'})
                if r == '/api/ledger/export':
                    return self.send(200, open(os.path.join(DATA, 'ledger.json'), 'rb').read(),
                                     extra={'Content-Disposition': 'attachment; filename="ledger.json"'})
                if r == '/api/state/export':
                    return self.send(200, state_tar(), 'application/gzip',
                                     extra={'Content-Disposition': f'attachment; filename="a-share-desk-data-{now_cst():%Y%m%d_%H%M}.tgz"'})
                return self.send(200, diag())
            if r in ('/data/ledger.json', '/data/history.json'):
                return self.send(200, open(os.path.join(DATA, r.rsplit('/', 1)[1]), 'rb').read())
            if r.startswith('/api/snapshots'):
                part = r[len('/api/snapshots'):].strip('/')
                if not part:
                    return self.send(200, sorted(f[:-5] for f in os.listdir(SNAP) if f.endswith('.json')) if os.path.isdir(SNAP) else [])
                if len(part) == 10 and part[4] == '-' and part[7] == '-':
                    m = rjson(os.path.join(SNAP, f'{part}.json'))
                    return self.send(200, m) if m else self.send(404, {'error': 'not_found'})
                if part.endswith('.html') and len(part) == 15:
                    gz = os.path.join(SNAP, f'{part[:10]}.html.gz')
                    if os.path.exists(gz):
                        return self.send(200, gzip.decompress(open(gz, 'rb').read()), 'text/html; charset=utf-8')
                return self.send(404, {'error': 'not_found'})
            return self.send(404, {'error': 'not_found', 'path': r})
        except Exception as e:
            log(f'请求 {r} 出错：{e}')
            return self.send(500 if r.startswith('/api') else 200, {'error': str(e)[:200]} if r.startswith('/api') else PLACEHOLDER.encode(),
                             'application/json; charset=utf-8' if r.startswith('/api') else 'text/html; charset=utf-8')

    def do_POST(self):
        r = self.route()
        n = int(self.headers.get('Content-Length') or 0)
        if n > 8_000_000:
            return self.send(413, {'error': 'too_large'})
        body = self.rfile.read(n) if n else b''
        if r == '/api/ingest':
            if not authed(self) or not TOKEN:
                return self.send(401, {'error': 'unauthorized', 'message': '外部推送必须配置 REBUILD_TOKEN 并用 X-Token 传入'})
            try:
                code, res = ingest(body)
            except Exception as e:
                code, res = 400, {'ok': False, 'message': f'请求体无法解析：{e}'[:200]}
            return self.send(code, res)
        if r == '/api/rebuild':
            if not authed(self):
                return self.send(401, {'error': 'unauthorized'})
            force = 'force=1' in (self.path.split('?', 1)[1] if '?' in self.path else '').split('&')
            if not start('手动重建（API）' + ('·强制' if force else ''), force):
                return self.send(409, {'started': False, 'status': version_info()['status'], 'message': '已有重建在进行'})
            return self.send(202, {'started': True, 'force': force, 'message': '已开始重建，约 2–5 分钟；用 /api/version 查看进度'})
        if r == '/api/refresh':
            if time.time() - LAST_REFRESH[0] < REFRESH_COOLDOWN and not RUN['running']:
                w = int(REFRESH_COOLDOWN - (time.time() - LAST_REFRESH[0]))
                return self.send(200, {'started': False, 'message': f'刚检查过，{w // 60 + 1} 分钟后可再试'})
            ok, why = kick('页面按钮', manual=True)
            if ok:
                LAST_REFRESH[0] = time.time()
                return self.send(200, {'started': True, 'message': '已开始检查并更新，约 2–5 分钟；没有新收盘数据时页面不变'})
            return self.send(200, {'started': False, 'message': {'今天已更新': '今天的数据已经是最新', '已在重建': '正在更新中，请稍候',
                                                                '今天已确认无新收盘数据': '今天休市或数据源未更新，无需更新'}.get(why, why)})
        return self.send(404, {'error': 'not_found', 'path': r})


def main():
    os.makedirs(SNAP, exist_ok=True)
    fp = sha((open(__file__, 'rb').read() + code_version().encode()))[:12]
    st = os.stat(__file__)
    boots = rjson(os.path.join(DATA, '.boots.json'), []) or []
    BOOT.update(at=iso(), fp=fp, deploy=f'{st.st_ino}-{st.st_ctime_ns}', prevBoots=len(boots))
    if not os.path.exists(os.path.join(DATA, 'ledger.json')):
        log('✗ data/ledger.json 不存在：请确认发布时带上了 交付/data/')
    try:
        BOOT['reconcile'] = reconcile_upload()
    except Exception as e:
        log('✗ 对账失败，保留原文件并停止启动 ' + str(e)[:180])
        raise
    log('启动对账：' + BOOT['reconcile'])
    try:
        release.backup(DATA)
    except Exception as exc:
        log('✗ 启动备份失败 ' + str(exc)[:150])
    boots.append({k: BOOT[k] for k in ('at', 'fp', 'deploy')}); wjson(os.path.join(DATA, '.boots.json'), boots[-50:])
    threading.Thread(target=ttl_loop, daemon=True).start()     # 启动不跑；后台复查与 GitHub 对账都在线程里
    threading.Thread(target=keepalive_loop, daemon=True).start()
    port = int(os.environ.get('PORT', '3000'))
    log(f'A 股决策台 · Workbuddy 版 {SRV_VER} 启动：0.0.0.0:{port}；代码 {code_version()}；'
        f'工作日 {READY_AT} 起自动更新（北京时间）；token {"已配置" if TOKEN else "未配置（仅靠 sharecode 把关）"}；'
        f'持久化 {"data/ + GitHub" if gh_on() else "data/"}')
    ThreadingHTTPServer(('0.0.0.0', port), H).serve_forever()


if __name__ == '__main__':
    main()
