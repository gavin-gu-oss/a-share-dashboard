#!/usr/bin/env python3
# curl 垫片：沙箱没有 curl 时代替 pipeline 里用到的 curl 子集（-sS -m -A -H --compressed URL）。
# 行为与 curl 一致：HTTP 4xx/5xx 仍输出正文、退出码 0；网络错误退出码非 0 并在 stderr 说明。
import gzip, sys, urllib.request, urllib.error, zlib
a = sys.argv[1:]; url = None; timeout = 60; headers = {}; i = 0
while i < len(a):
    x = a[i]
    if x in ('-m', '--max-time'): timeout = float(a[i + 1]); i += 2; continue
    if x in ('-A', '--user-agent'): headers['User-Agent'] = a[i + 1]; i += 2; continue
    if x in ('-H', '--header'):
        k, _, v = a[i + 1].partition(':'); headers[k.strip()] = v.strip(); i += 2; continue
    if x == '--compressed': headers['Accept-Encoding'] = 'gzip, deflate'; i += 1; continue
    if x.startswith('-'): i += 1; continue
    url = x; i += 1
if not url:
    sys.stderr.write('curl: no URL specified\n'); sys.exit(2)
try:
    try:
        r = urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=timeout); body = r.read(); enc = r.headers.get('Content-Encoding', '')
    except urllib.error.HTTPError as e:
        body = e.read(); enc = e.headers.get('Content-Encoding', '') if e.headers else ''
    if 'gzip' in enc: body = gzip.decompress(body)
    elif 'deflate' in enc: body = zlib.decompress(body)
    sys.stdout.buffer.write(body); sys.exit(0)
except Exception as e:
    code = 28 if 'timed out' in str(e).lower() else 7
    sys.stderr.write(f'curl: ({code}) {type(e).__name__}: {e}\n'); sys.exit(code)
