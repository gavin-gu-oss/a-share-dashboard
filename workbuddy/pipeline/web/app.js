// ===== 视图层：顶栏、每日复盘、路由 =====
(function () {
  const R = Engine(SNAP);
  const { SH, KC, sSH, sKC } = R;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const sgn = x => (x > 0 ? 'up' : x < 0 ? 'down' : '');
  const stateTone = s => ({ '上升': 'up', '右侧确认': 'up', '震荡': 'neutral', '止跌待确认': 'warn', '超跌': 'down', '下跌': 'down' }[s] || 'neutral');
  const r0 = x => Math.round(x);
  const week = d => '周' + '日一二三四五六'[new Date(d + 'T12:00:00Z').getUTCDay()];
  const store = {
    get(k, d) { try { const v = localStorage.getItem('hk-' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('hk-' + k, JSON.stringify(v)); } catch (e) { } },
  };
  const sma = (arr, n) => arr.map((_, i) => i + 1 >= n ? arr.slice(i + 1 - n, i + 1).reduce((s, x) => s + x, 0) / n : null);
  window.HK_DRAW = window.HK_DRAW || {};
  // 每个模块顶部的一句话小结：全部由当天数据按固定规则生成，不加主观判断

  // ---------- 顶栏 ----------
  if (R.ext.note && !SNAP.dq.sources.some(s => /外盘/.test(s.source) && !/^ok/.test(s.status))) {
    SNAP.dq.sources = SNAP.dq.sources.map(s => /外盘/.test(s.source) ? {...s,status:'注意',used_for:R.ext.note} : s);
  }
  const okSrc = SNAP.dq.sources.filter(s => /^ok/.test(s.status)).length;
  $('#stamp').innerHTML = `<span class="st-main"><span class="dot"></span>${esc(SNAP.status.label)} · <span class="num">${SNAP.date.slice(2)}</span> ${week(SNAP.date)}</span>
    <span class="st-x num">数据 ${SNAP.gen.slice(11, 16)}</span><span class="st-x">数据源 ${okSrc}/${SNAP.dq.sources.length} 正常</span>${FC.code_ver ? `<span class="st-x num" title="代码版本：同一版本 + 同一份数据 = 同样的结果">代码 ${esc(FC.code_ver)}</span>` : ''}`;

  // ---------- 每日复盘 ----------
  const TK = (typeof TECH !== 'undefined' && TECH) ? TECH : null;
  let kState = { code: store.get('kcode', '000688'), n: store.get('kn', 120), tf: store.get('ktf', 'day'), st: store.get('kst', 1),
    ind: Object.assign({ ma5: 1, ma10: 1, ma20: 1, ma60: 1, ma250: 1, boll: 0, rsi: 1 }, store.get('kind', {})) };

  // K 线附带的指标：日线与 60 分钟都由 Python 按东财口径算好（含 MA250、布林、RSI），页面只画
  const BAR_KEYS = ['ma5', 'ma20', 'ma60', 'dif', 'dea', 'hist', 'bu', 'bl', 'ma10', 'ma250', 'rsi6', 'rsi12', 'rsi24'];
  const IND = [['ma5', 'MA5', 'var(--ma5)'], ['ma10', 'MA10', 'var(--ma10)'], ['ma20', 'MA20', 'var(--ma20)'], ['ma60', 'MA60', 'var(--ma60)'], ['ma250', 'MA250', 'var(--ma250)'], ['boll', '布林', 'var(--boll)'], ['rsi', 'RSI', 'var(--ma5)']];
  const MAS = IND.slice(0, 5);
  function seriesTK(code, tf) {
    const t = TK && TK.idx[code]; if (!t) return null;
    const b = tf === '60' ? (t.m60 && t.m60.bars) : t.kd; if (!b || !b.length) return null;
    const col = j => b.map(r => r[j] == null ? null : r[j]), pre = {};
    BAR_KEYS.forEach((k, j) => pre[k] = col(6 + j));
    return { name: t.name, code, d: col(0), o: col(1), h: col(2), l: col(3), c: col(4), v: col(5), N: b.length, tf: tf === '60' ? '60' : 'day', pre };
  }
  // 没有结构层数据时的兜底：按同一口径在页面上算（只有 250 根，MA250 只有最后一个点）
  function preJS(x) {
    const c = x.c, ema = (a, p) => { const k = 2 / (p + 1); const o = [a[0]]; for (let i = 1; i < a.length; i++) o.push(a[i] * k + o[i - 1] * (1 - k)); return o; };
    const smaCN = (a, n) => { const o = [a[0]]; for (let i = 1; i < a.length; i++) o.push((a[i] + (n - 1) * o[i - 1]) / n); return o; };
    const rsi = n => { const up = c.map((v, i) => i ? Math.max(v - c[i - 1], 0) : 0), ab = c.map((v, i) => i ? Math.abs(v - c[i - 1]) : 0), a = smaCN(up, n), b = smaCN(ab, n); return a.map((v, i) => b[i] ? 100 * v / b[i] : null); };
    const e12 = ema(c, 12), e26 = ema(c, 26), dif = c.map((_, i) => e12[i] - e26[i]), dea = ema(dif, 9), ma20 = sma(c, 20);
    const sd = c.map((_, i) => { if (i < 19) return null; const s = c.slice(i - 19, i + 1), m = ma20[i]; return Math.sqrt(s.reduce((a, v) => a + (v - m) ** 2, 0) / 19); });
    return { ma5: sma(c, 5), ma10: sma(c, 10), ma20, ma60: sma(c, 60), ma250: sma(c, 250), dif, dea, hist: dif.map((v, i) => 2 * (v - dea[i])),
      bu: ma20.map((m, i) => m == null || sd[i] == null ? null : m + 2 * sd[i]), bl: ma20.map((m, i) => m == null || sd[i] == null ? null : m - 2 * sd[i]), rsi6: rsi(6), rsi12: rsi(12), rsi24: rsi(24) };
  }

  // K 线按容器实际宽度绘制，文字保持真实字号
  function klineSVG(x, n, opt = {}) {
    const W = opt.W || 1000, narrow = W < 640, ind = opt.ind || {};
    const pre = x.pre || preJS(x), { dif, dea, hist } = pre;
    const showRSI = !!ind.rsi && pre.rsi6 && pre.rsi6.some(v => v != null);
    const padL = 4, padR = narrow ? 46 : 62, top = 12, priceH = narrow ? 230 : 300, gap = 22, volH = narrow ? 48 : 70, mH = narrow ? 62 : 80, rH = narrow ? 56 : 68;
    const H = top + priceH + gap + volH + gap + mH + (showRSI ? gap + rH : 0) + 24;
    const N = x.N, s = N - n, tech = opt.struct && TK ? TK.idx[x.code] : null, is60 = x.tf === '60';
    const idx = [...Array(n).keys()].map(k => s + k);
    const lo = Math.min(...idx.map(i => x.l[i])), hi = Math.max(...idx.map(i => x.h[i]));
    // 结构叠加：最近的压力 / 支撑、失效位、当前波段回撤（窄屏只留最近一档）
    const nz = narrow ? 1 : 2;
    const zones = tech ? [...tech.levels.up.slice(0, nz).map(z => ({ ...z, kind: 'up' })), ...tech.levels.dn.slice(0, nz).map(z => ({ ...z, kind: 'dn' }))] : [];
    const fibs = tech && tech.leg && !is60 && !narrow ? tech.leg.fib.filter(([, v]) => v <= hi * 1.12) : [];
    const inv = tech && tech.invalid ? tech.invalid.v : null;
    const lines = MAS.filter(([k]) => ind[k] && pre[k]).map(([k, nm, col]) => ({ k, nm, col, a: pre[k] }));
    const ext = [...zones.flatMap(z => [z.lo, z.hi]), ...fibs.map(f => f[1]), ...(inv ? [inv] : []),
      ...lines.flatMap(L => idx.map(i => L.a[i])), ...(ind.boll ? idx.flatMap(i => [pre.bu[i], pre.bl[i]]) : [])].filter(v => v != null && isFinite(v));
    let mn = Math.min(lo, ...ext), mx = Math.max(hi, ...ext);
    const pad = (mx - mn) * 0.04; mn -= pad; mx += pad;
    const step = (W - padL - padR) / n, cw = Math.max(1.2, step * 0.62);
    const X = k => padL + k * step + step / 2, Y = p => top + (mx - p) / (mx - mn) * priceH;
    const vMax = Math.max(...idx.map(i => x.v[i])), vTop = top + priceH + gap, VY = v => vTop + volH - v / vMax * volH;
    const mTop = vTop + volH + gap, mAbs = Math.max(...idx.map(i => Math.max(Math.abs(hist[i] || 0), Math.abs(dif[i] || 0), Math.abs(dea[i] || 0)))) || 1, MY = v => mTop + mH / 2 - v / mAbs * (mH / 2 - 2);
    const rTop = mTop + mH + gap, RY = v => rTop + (100 - v) / 100 * rH, bottom = showRSI ? rTop + rH : mTop + mH;
    let g = '';
    const rawStep = (mx - mn) / (narrow ? 4 : 5), mag = 10 ** Math.floor(Math.log10(rawStep)), tick = [1, 2, 2.5, 5, 10].map(m => m * mag).find(t => t >= rawStep);
    for (let t = Math.ceil(mn / tick) * tick; t <= mx; t += tick) g += `<line x1="${padL}" x2="${W - padR}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--line)" stroke-width="1"/><text x="${W - padR + 6}" y="${Y(t) + 4}" font-size="11" fill="var(--muted)" font-family="var(--f-num)">${t.toFixed(0)}</text>`;
    const lab = (txt, y, col, anchor = 'end', xx = W - padR - 4) => `<text x="${xx}" y="${y}" font-size="11" text-anchor="${anchor}" fill="${col}" paint-order="stroke" stroke="var(--surface)" stroke-width="3" stroke-linejoin="round">${txt}</text>`;
    const path = (arr, map = Y) => idx.map((i, k) => arr[i] == null ? null : `${X(k).toFixed(1)},${map(arr[i]).toFixed(1)}`).filter(Boolean).join(' ');
    // 布林带：先铺底色，K 线画完再描上下轨
    if (ind.boll) { const ok = idx.map((i, k) => [i, k]).filter(([i]) => pre.bu[i] != null && pre.bl[i] != null);
      if (ok.length > 1) g += `<polygon points="${ok.map(([i, k]) => `${X(k).toFixed(1)},${Y(pre.bu[i]).toFixed(1)}`).join(' ')} ${ok.slice().reverse().map(([i, k]) => `${X(k).toFixed(1)},${Y(pre.bl[i]).toFixed(1)}`).join(' ')}" fill="var(--boll)" opacity=".08"/>`; }
    // 标注先收集，画完 K 线后再按纵向间距错开
    const LL = [];
    zones.forEach(z => {
      const col = z.kind === 'up' ? 'var(--res)' : 'var(--sup)', y1 = Y(z.hi), y2 = Y(z.lo), h = Math.max(3, y2 - y1);
      g += `<rect x="${padL}" y="${y1 - (h === 3 ? 1.5 : 0)}" width="${W - padL - padR}" height="${h}" fill="${col}" opacity="${(0.07 + Math.min(z.w, 6) * 0.02).toFixed(2)}"><title>${z.side} ${fmt.pt(z.lo)}–${fmt.pt(z.hi)}：${z.src.join('、')}</title></rect>`;
      LL.push({ y: Y(z.mid) + 4, t: narrow ? `${z.side} ${z.mid.toFixed(0)}` : `${z.side} ${z.mid.toFixed(0)} · ${z.src.slice(0, 2).join('+')}`, c: col });
    });
    fibs.forEach(([r, v]) => { g += `<line x1="${padL}" x2="${W - padR}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--accent)" stroke-dasharray="2 4" stroke-width="1"/>`; LL.push({ y: Y(v) - 4, t: `回撤 ${r} · ${v.toFixed(0)}`, c: 'var(--accent)' }); });
    if (inv) { g += `<line x1="${padL}" x2="${W - padR}" y1="${Y(inv)}" y2="${Y(inv)}" stroke="var(--crit)" stroke-dasharray="6 3" stroke-width="1.2"/>`; LL.push({ y: Y(inv) + 13, t: `失效位 ${inv.toFixed(0)}`, c: 'var(--crit)' }); }
    const spread = (arr, gp = 14) => { arr.sort((a, b) => a.y - b.y); for (let i = 1; i < arr.length; i++) if (arr[i].y - arr[i - 1].y < gp) arr[i].y = arr[i - 1].y + gp;
      const over = arr.length ? arr[arr.length - 1].y - (top + priceH - 4) : 0; if (over > 0) arr.forEach(a => a.y -= over); return arr; };
    idx.forEach((i, k) => {
      const up = x.c[i] >= x.o[i], col = up ? 'var(--up)' : 'var(--down)';
      const yo = Y(x.o[i]), yc = Y(x.c[i]);
      g += `<line x1="${X(k)}" x2="${X(k)}" y1="${Y(x.h[i])}" y2="${Y(x.l[i])}" stroke="${col}" stroke-width="1"/>`;
      g += `<rect x="${X(k) - cw / 2}" y="${Math.min(yo, yc)}" width="${cw}" height="${Math.max(1, Math.abs(yc - yo))}" fill="${up ? 'var(--surface)' : col}" stroke="${col}" stroke-width="1"/>`;
      g += `<rect x="${X(k) - cw / 2}" y="${VY(x.v[i])}" width="${cw}" height="${vTop + volH - VY(x.v[i])}" fill="${col}" opacity=".55"/>`;
    });
    if (ind.boll) g += `<polyline fill="none" stroke="var(--boll)" stroke-width="1.1" stroke-dasharray="4 3" points="${path(pre.bu)}"/><polyline fill="none" stroke="var(--boll)" stroke-width="1.1" stroke-dasharray="4 3" points="${path(pre.bl)}"/>`;
    lines.forEach(L => { g += `<polyline fill="none" stroke="${L.col}" stroke-width="${L.k === 'ma250' ? 1.8 : 1.4}" points="${path(L.a)}"/>`; });
    spread(LL).forEach(a => { g += lab(a.t, a.y, a.c, 'start', padL + 4); });
    if (tech && !is60) {
      const pos = d => { const i = x.d.indexOf(d); return i >= s ? i - s : -1; };
      const sw = tech.swings.filter(([d]) => pos(d) >= 0);
      (narrow ? sw.slice(-4) : sw).forEach(([d, p, k]) => { const j = pos(d), isH = k[0] === 'H';
        g += `<circle cx="${X(j)}" cy="${Y(p)}" r="3.5" fill="var(--surface)" stroke="var(--ink)" stroke-width="1.5"/>` + lab(`${p.toFixed(0)}${k.endsWith('?') ? '?' : ''}`, isH ? Y(p) - 8 : Y(p) + 17, 'var(--ink)', 'middle', Math.min(W - padR - 14, Math.max(padL + 14, X(j)))); });
      tech.events.filter(e => e.tf === '日线' && !/MACD/.test(e.k) && e.tone !== 'neutral').forEach(e => { const j = pos(e.d); if (j < 0) return;
        const bull = e.tone === 'bull', yy = bull ? Y(x.l[s + j]) + 22 : Y(x.h[s + j]) - 22;
        g += `<path d="M${X(j)},${yy + (bull ? -7 : 7)} l-5,${bull ? 9 : -9} h10 z" fill="${bull ? 'var(--up)' : 'var(--down)'}"><title>${e.d} ${e.k}</title></path>`; });
    }
    const every = Math.ceil(n / (narrow ? 3 : 7));
    idx.forEach((i, k) => { if (k % every === 0 && k < n - every / 2) g += `<text x="${X(k)}" y="${H - 6}" text-anchor="${k === 0 ? 'start' : 'middle'}" font-size="11" fill="var(--muted)" font-family="var(--f-num)">${is60 ? (narrow ? x.d[i].slice(0, 5).replace('-', '/') : `${x.d[i].slice(0, 5).replace('-', '/')} ${x.d[i].slice(6, 11)}`) : narrow ? x.d[i].slice(5).replace('-', '/') : x.d[i].slice(2)}</text>`; });
    g += `<text x="${padL + 2}" y="${vTop - 6}" font-size="11" fill="var(--muted)">成交量（万手）</text>`;
    g += `<line x1="${padL}" x2="${W - padR}" y1="${MY(0)}" y2="${MY(0)}" stroke="var(--line)"/><text x="${padL + 2}" y="${mTop - 6}" font-size="11" fill="var(--muted)">MACD（12,26,9）</text>`;
    idx.forEach((i, k) => { const v = hist[i]; if (v == null) return; g += `<rect x="${X(k) - cw / 2}" y="${Math.min(MY(v), MY(0))}" width="${cw}" height="${Math.max(.8, Math.abs(MY(v) - MY(0)))}" fill="${v >= 0 ? 'var(--up)' : 'var(--down)'}" opacity=".7"/>`; });
    g += `<polyline fill="none" stroke="var(--ink)" stroke-width="1.2" points="${path(dif, MY)}"/>`;
    g += `<polyline fill="none" stroke="var(--ma5)" stroke-width="1.2" points="${path(dea, MY)}"/>`;
    if (showRSI) {
      g += `<text x="${padL + 2}" y="${rTop - 6}" font-size="11" fill="var(--muted)">RSI（6,12,24）</text>`;
      [20, 50, 80].forEach(v => { g += `<line x1="${padL}" x2="${W - padR}" y1="${RY(v)}" y2="${RY(v)}" stroke="var(--line)"${v === 50 ? '' : ' stroke-dasharray="3 3"'}/><text x="${W - padR + 6}" y="${RY(v) + 4}" font-size="10.5" fill="var(--faint)" font-family="var(--f-num)">${v}</text>`; });
      [['rsi24', 'var(--ma60)'], ['rsi12', 'var(--ma20)'], ['rsi6', 'var(--ma5)']].forEach(([k, col]) => { g += `<polyline fill="none" stroke="${col}" stroke-width="1.2" points="${path(pre[k], RY)}"/>`; });
    }
    g += `<line id="kcross" x1="0" x2="0" y1="${top}" y2="${bottom}" stroke="var(--muted)" stroke-dasharray="2 3" visibility="hidden"/>`;
    g += `<rect id="khit" x="${padL}" y="${top}" width="${W - padL - padR}" height="${bottom - top}" fill="transparent"/>`;
    return { svg: `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${x.name}${is60 ? ' 60 分钟' : '日'} K 线，最近 ${n} 根${tech ? '，叠加结构价位' : ''}">${g}</svg>`, X, step, padL, W, s, pre, showRSI };
  }

  function drawK() {
    const box = $('#kchart'); if (!box) return;
    const base = kState.code === '000001' ? SH : KC, want60 = kState.tf === '60';
    const x = seriesTK(kState.code, want60 ? '60' : 'day') || base, s60 = x.tf === '60';
    const W = V.width(box, 960), maxN = Math.floor((W - 66) / 3.4);
    const n = Math.min(s60 ? 64 : kState.n, x.N, maxN);
    const k = klineSVG(x, n, { struct: !!kState.st, W, ind: kState.ind });
    box.innerHTML = k.svg + '<div class="tip" id="ktip" hidden></div>';
    document.querySelectorAll('[data-kcode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.kcode === kState.code));
    document.querySelectorAll('[data-kn]').forEach(b => { b.setAttribute('aria-pressed', +b.dataset.kn === kState.n && !s60); b.disabled = !!s60; });
    document.querySelectorAll('[data-ktf]').forEach(b => b.setAttribute('aria-pressed', b.dataset.ktf === (s60 ? '60' : 'day')));
    document.querySelectorAll('[data-kind]').forEach(b => b.setAttribute('aria-pressed', !!kState.ind[b.dataset.kind]));
    const st = $('#kst'); if (st) st.setAttribute('aria-pressed', !!kState.st);
    const t = TK ? TK.idx[kState.code] : null, evb = $('#kevents');
    if (evb) evb.innerHTML = t ? `<span class="faint">近期量价事件</span>${t.events.slice(0, 6).map(e => `<span class="evc ${e.tone}" title="${e.tf}">${e.d.slice(5).replace('-', '/')} ${e.k}${e.p ? ' · ' + fmt.pt(e.p) : ''}</span>`).join('')}` : '';
    const leg = $('#kleg');
    if (leg) leg.innerHTML = [...MAS.filter(([kk]) => kState.ind[kk]).map(([, nm, col]) => `<span><i style="background:${col}${nm === 'MA250' ? ';height:3px' : ''}"></i>${nm}</span>`),
      ...(kState.ind.boll ? ['<span><i style="background:var(--boll)"></i>布林上 / 下轨（20,2）</span>'] : []),
      '<span><i style="background:var(--ink)"></i>DIF</span><span><i style="background:var(--ma5)"></i>DEA</span>',
      ...(k.showRSI ? ['<span><i style="background:var(--ma5)"></i>RSI6</span><span><i style="background:var(--ma20)"></i>RSI12</span><span><i style="background:var(--ma60)"></i>RSI24</span>'] : []),
      '<span>空心红 = 收阳，实心绿 = 收阴</span>'].join('');
    $('#klegx').hidden = !kState.st;
    $('#kcap').textContent = `${x.name} · ${s60 ? '60 分钟，最近 64 根' : `日线，最近 ${n} 根${n < kState.n ? '（屏幕较窄，已减少根数）' : ''}`}`;
    const kt = $('#ktldr'); if (kt) kt.innerHTML = '<div class="cols kjd2">' + ['000001', '000688'].map(c => { const xb = c === '000001' ? SH : KC, xx = (want60 ? seriesTK(c, '60') : seriesTK(c, 'day')) || xb, j = kJudge(xx, xx.tf === '60');
      return V.jd({ ...j, head: `${c === '000001' ? '上证指数' : '科创50'}${xx.tf === '60' ? ' 60 分钟' : ''}：${j.head}` }); }).join('') + '</div>';
    const svg = box.querySelector('svg'), hit = svg.querySelector('#khit'), cross = svg.querySelector('#kcross'), tip = $('#ktip'), P = k.pre;
    const f2 = v => v == null ? '—' : fmt.pt(v);
    const show = ev => {
      const rc = svg.getBoundingClientRect(), sx = (ev.clientX - rc.left) / rc.width * k.W;
      const j = Math.max(0, Math.min(n - 1, Math.floor((sx - k.padL) / k.step))), i = k.s + j;
      cross.setAttribute('x1', k.X(j)); cross.setAttribute('x2', k.X(j)); cross.setAttribute('visibility', 'visible');
      const chg = i > 0 ? x.c[i] / x.c[i - 1] - 1 : 0;
      const mas = MAS.filter(([kk]) => kState.ind[kk] && P[kk]).map(([kk, nm]) => `<span class="mut">${nm}</span><span>${f2(P[kk][i])}</span>`).join('');
      tip.innerHTML = `<b class="num">${s60 ? x.d[i].replace('-', '/') : x.d[i]}</b><div class="g"><span class="mut">开</span><span>${fmt.pt(x.o[i])}</span><span class="mut">高</span><span>${fmt.pt(x.h[i])}</span><span class="mut">低</span><span>${fmt.pt(x.l[i])}</span><span class="mut">收</span><span class="${sgn(chg)}">${fmt.pt(x.c[i])} ${fmt.pct(chg)}</span>
        <span class="mut">量</span><span>${(+x.v[i]).toLocaleString('zh-CN', { maximumFractionDigits: 1 })} 万手</span>${mas}
        ${kState.ind.boll ? `<span class="mut">布林上 / 下</span><span>${f2(P.bu[i])} / ${f2(P.bl[i])}</span>` : ''}
        <span class="mut">DIF / DEA</span><span>${P.dif[i] == null ? '—' : (+P.dif[i]).toFixed(2)} / ${P.dea[i] == null ? '—' : (+P.dea[i]).toFixed(2)}</span>
        ${k.showRSI ? `<span class="mut">RSI 6/12/24</span><span>${[P.rsi6[i], P.rsi12[i], P.rsi24[i]].map(v => v == null ? '—' : (+v).toFixed(1)).join(' / ')}</span>` : ''}</div>`;
      tip.hidden = false;
      const bx = box.getBoundingClientRect(), px = ev.clientX - bx.left;
      tip.style.left = Math.max(0, Math.min(bx.width - tip.offsetWidth, px > bx.width / 2 ? px - tip.offsetWidth - 12 : px + 12)) + 'px'; tip.style.top = '10px';
    };
    hit.addEventListener('pointermove', show); hit.addEventListener('pointerdown', show);
    hit.addEventListener('pointerleave', () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); });
  }


  // ---------- 各模块的判断：结论在前，依据在后；全部由当天数据按固定规则得出 ----------
  const JA = {};
  const pc0 = p => p == null ? '—' : `${Math.round(p * 100)}%`;
  function kJudge(x, s60) {
    const P = x.pre || preJS(x), i = x.N - 1, c = x.c[i], t = TK && TK.idx[x.code];
    const above = [], below = [];
    MAS.forEach(([k, n]) => { const v = P[k] && P[k][i]; if (v == null) return; (c >= v ? above : below).push(n.slice(2)); });
    const pos = !below.length ? '站在全部均线之上' : !above.length ? '在全部均线下方' : `只站上 MA${above.join(' / ')}，仍在 MA${below.join(' / ')} 下方`;
    const macd = P.dif[i] == null ? '' : `MACD ${P.dif[i] > P.dea[i] ? '金叉' : '死叉'}（零轴${P.dif[i] >= 0 ? '上' : '下'}）`;
    const r6 = P.rsi6 ? P.rsi6[i] : null, rsi = r6 == null ? '' : r6 < 20 ? `RSI6 ${r6.toFixed(0)} 超卖` : r6 > 80 ? `RSI6 ${r6.toFixed(0)} 超买` : `RSI6 ${r6.toFixed(0)}`;
    const facts = `${x.name}${s60 ? ' 60 分钟' : ''}收在 ${fmt.pt(c)}，${[pos, macd, rsi].filter(Boolean).join('，')}`;
    if (s60) {
      const tr = t && t.m60 ? t.m60.trend : null, d = t ? t.mtf.daily : null;
      if (tr === '多') return { tone: 'up', tag: '60 分钟偏多', head: d === '多' ? '60 分钟与日线同向偏多' : '短线反抽进行中，日线还没确认', why: `${facts}。${d !== '多' ? '小周期领先，日线确认前只当反抽看，不当反转。' : ''}` };
      if (tr === '空') return { tone: 'down', tag: '60 分钟偏空', head: '短线仍偏空，反抽乏力', why: `${facts}。` };
      return { tone: 'neutral', head: '60 分钟在转换中，短线方向未定', why: `${facts}。` };
    }
    if (!t) return { tone: 'neutral', head: '结构层数据缺失', why: `${facts}。` };
    const MAP = { '上升': ['up', '趋势向上，持有为主'], '右侧确认': ['up', '右侧确认出现，可以按批跟进'], '止跌待确认': ['warn', '反弹还没获确认，不追高'],
      '超跌': ['down', '超跌但没止跌，不抄底'], '下跌': ['down', '下跌趋势中，回避'], '震荡': ['neutral', '方向不明，按区间对待'] };
    const [tone, head] = MAP[t.stage.k] || ['neutral', t.stage.k];
    const tg = [{ ok: t.confirm[0].ok, v: t.need.ma10, p: t.touch5.ma10, s: v => `放量站上 ${v}` }, { ok: t.confirm[1].ok, v: t.need.macd, p: t.touch5.macd, s: v => `收盘 ≥ ${v} 触发 MACD 金叉` }]
      .filter(o => !o.ok).sort((a, b) => a.v - b.v)[0];
    const watch = tg ? `下一步看${tg.s(fmt.pt(tg.v))}（1 周内达成 ${pc0(tg.p)}）` : '两项确认价都已满足，下一步看能否站上 MA20';
    const inv = !t.invalid ? '' : /超跌|止跌/.test(t.stage.k) ? `；收盘跌破 ${fmt.pt(t.invalid.v)} 则见底判断作废（1 周内概率 ${pc0(t.touch5.invalid)}）` : `；下方最近支撑 ${fmt.pt(t.invalid.v)}（1 周内跌破概率 ${pc0(t.touch5.invalid)}）`;
    return { tone, tag: t.stage.k, head, why: `${facts}；确认清单 ${t.nconf}/3。${watch}${inv}。` };
  }
  function mtfJudge() {
    const xs = ['000001', '000688'].map(c => ({ nm: TK.idx[c].name, d: TK.idx[c].mtf.daily, m: TK.idx[c].mtf.m60 }));
    const lead = xs.filter(z => z.m === '多' && z.d !== '多');
    const j = xs.every(z => z.d === '多' && z.m === '多') ? { tone: 'up', head: '两个指数日线与 60 分钟同向偏多' }
      : xs.every(z => z.d === '空' && z.m === '空') ? { tone: 'down', head: '日线与 60 分钟同向偏空，反弹没有小周期支撑' }
      : lead.length ? { tone: 'warn', head: `${lead.map(z => z.nm).join('、')}小周期先转多、日线未确认：是反抽，还不是反转` }
      : { tone: 'neutral', head: '两个周期方向不一致，等待共振' };
    j.why = xs.map(z => `${z.nm}：日线${z.d}、60 分钟${z.m || '—'}`).join('；') + '。小周期先转向时，日线通常还要一次回踩不破才算确认。';
    return j;
  }
  function breadthJudge() {
    const b = SNAP.breadth, t = b.total, n = t.advancers + t.unchanged + t.decliners, up = t.advancers / n;
    const [tone, head] = up >= .7 ? ['up', '普涨，情绪明显修复'] : up >= .55 ? ['up', '涨多跌少，情绪偏暖'] : up <= .3 ? ['down', '普跌，情绪恶化'] : up <= .45 ? ['down', '跌多涨少，情绪偏弱'] : ['neutral', '涨跌均衡，情绪中性'];
    const r = x => x.advancers / (x.advancers + x.unchanged + x.decliners), dSH = r(b.shanghai), dSZ = r(b.shenzhen);
    const side = Math.abs(dSH - dSZ) >= .1 ? `，${dSZ > dSH ? '深市强于沪市' : '沪市强于深市'}` : '';
    return { tone, head, why: `两市上涨占 ${fmt.pct0(up)}（${t.advancers} 涨 / ${t.decliners} 跌）${side}；上证看沪市：上涨占 ${fmt.pct0(dSH)}（${b.shanghai.advancers} 涨 / ${b.shanghai.decliners} 跌）；${KC.decShare == null ? '科创50 成分股涨跌本次缺数据' : `科创50 成分股 ${KC.adv} 涨 ${KC.dec} 跌`}。单日宽度只反映当天情绪，连续 2–3 天维持才说明修复在延续。` };
  }
  function flowJudge() {
    const s = SNAP.sectors, RE = /半导体|元件|通信|电子|计算机|软件|互联网|传媒|光学|IT服务|游戏/;
    const ti = s.top_inflow.filter(r => RE.test(r.name)), to = s.top_outflow.filter(r => RE.test(r.name));
    const [tone, h1] = ti.length > to.length ? ['up', '主力资金流向科技，利好科创50'] : ti.length < to.length ? ['down', '科技遭主力流出，压制科创50'] : ['neutral', '资金对科技没有明确方向'];
    const h2 = s.inflow_count < s.outflow_count * 0.6 ? '；但多数行业仍在流出，是结构性行情' : s.inflow_count > s.outflow_count * 1.6 ? '；多数行业同步流入' : '';
    const nm = a => a.length ? a.map(r => esc(r.name)).join('、') : '无';
    return { tone, head: h1 + h2, why: `上证看全行业：${s.industry_count} 个行业 ${s.inflow_count} 个流入、${s.outflow_count} 个流出，${s.inflow_count >= s.outflow_count ? '流入的行业占多数' : '流出的行业占多数，权重盘缺少承接'}。科创50 看科技行业：净流入前 5 里科技 ${ti.length} 个（${nm(ti)}），净流出前 5 里科技 ${to.length} 个（${nm(to)}）。` };
  }
  function statsJudge() {
    const yl = [SH, KC].filter(x => x.close < x.ma[250]), hiV = [SH, KC].filter(x => x.rv20Pct >= 0.8);
    const j = yl.length === 2 ? { tone: 'down', head: '中期趋势仍弱：两个指数都在年线下方' } : yl.length ? { tone: 'neutral', head: `中期分化：${yl[0].name}在年线下方` } : { tone: 'up', head: '中期趋势向上：两个指数都在年线上方' };
    if (hiV.length) { j.head += `；${hiV.map(x => x.name).join('、')}波动偏高`; if (j.tone !== 'down') j.tone = 'warn'; }
    j.why = `上证近 20 日 ${fmt.pct(SH.ret20)}、距年线 ${fmt.pct(SH.close / SH.ma[250] - 1)}；科创50 近 20 日 ${fmt.pct(KC.ret20)}、距年线 ${fmt.pct(KC.close / KC.ma[250] - 1)}；20 日波动在年内的百分位：上证 ${r0(SH.rv20Pct * 100)}、科创50 ${r0(KC.rv20Pct * 100)}${hiV.length ? '，仓位宜按波动折算' : '，处在正常范围'}。`;
    return j;
  }
  function scoreJudge() {
    if (R.risk == null) return {tone:'warn', tag:'数据不全', head:'综合风险分暂不可用', why:R.ext.note};
    const P = R.position, top = [...R.rSH.parts.map(p => ({ ...p, who: '上证' })), ...R.rKC.parts.map(p => ({ ...p, who: '科创50' }))].sort((a, b) => b.v - a.v)[0];
    const j = R.risk >= 70 ? { tone: 'crit', tag: '风险高', head: '风险高：只报警，仓位按右侧规则不变' } : R.risk >= 55 ? { tone: 'warn', tag: '风险偏高', head: '风险偏高：只报警，仓位按右侧规则不变' }
      : R.risk >= 40 ? { tone: 'neutral', tag: '风险中', head: '风险中等：仓位由右侧规则决定' } : { tone: 'up', tag: '风险低', head: '风险低：仓位由右侧规则决定' };
    j.why = `综合风险分 ${r0(R.risk)}（上证 ${r0(R.rSH.score)}、科创50 ${r0(R.rKC.score)}、外围 ${r0(R.ext.score)}），最高的分项是${top.who}「${top.k}」${r0(top.v)}；目标权益仓位 ${r0(P.center)}%。风险分权重是经验值，未经检验，所以只报警、不改仓位。`;
    return j;
  }
  function srcJudge() {
    const src = SNAP.dq.sources, bad = src.filter(s => !/^ok/.test(s.status)), val = TK ? TK.validation || [] : [], vb = val.filter(v => !v.ok);
    const ok = !R.ext.note && !bad.length && !vb.length && val.length;
    return { tone: ok ? 'ok' : 'warn', tag: ok ? '可靠' : '注意', head: ok ? '数据可靠，今天的结论可以使用' : '部分数据异常，相关结论降级使用',
      why: `数据源 ${src.length - bad.length}/${src.length} 正常${bad.length ? `（${bad.slice(0, 2).map(s => `${esc(s.source)}：${esc(s.status)}`).join('；')}）` : ''}；${val.length ? `指标核对 ${val.length - vb.length}/${val.length} 一致` : '指标无外部参照，未核对'}。` };
  }
  // 页首：今日复盘结论（汇总各模块判断，结论与决策页立场一致）
  function verdictPanel(items) {
    const toneOf = { ok: 'up', warn: 'warn', crit: 'crit', neutral: 'neutral' }[R.stance.tone] || 'neutral';
    const grp = tn => items.filter(([, , j]) => j.tone === tn).map(([n]) => n);
    const up = grp('up'), dn = [...grp('down'), ...grp('crit')], wn = [...grp('warn'), ...grp('neutral')];
    const why = `偏多 ${up.length} 项${up.length ? `（${up.join('、')}）` : ''}；偏空 ${dn.length} 项${dn.length ? `（${dn.join('、')}）` : ''}；谨慎或中性 ${wn.length} 项${wn.length ? `（${wn.join('、')}）` : ''}。`
      + `${up.length > dn.length && toneOf !== 'up' ? '资金和情绪先回暖，但趋势与结构还没确认，按纪律不追。' : dn.length > up.length ? '偏空的模块占多数，以控制风险为先。' : ''}目标权益仓位 ${r0(R.position.center)}%，具体触发价见「今日决策」。`;
    return `<section class="panel" data-nav="结论"><div class="ph"><h2>今日复盘结论</h2><span class="sub">每个模块按固定规则给出判断，点一行跳到对应模块</span></div>
      ${V.jd({ tone: toneOf, tag: '综合', head: R.stance.t, why }, true)}
      <div class="vgrid">${items.map(([n, nav, j]) => `<button class="vrow" data-goto="${nav}">${V.jtag(j)}<span class="vm">${n}</span><span class="vh">${j.head}</span></button>`).join('')}</div>
      ${JA.src ? `<button class="vdata" data-goto="明细与口径">${V.jtag(JA.src)}<span>数据：${JA.src.head}</span></button>` : ''}</section>`;
  }

  function partsBlock(title, s) {
    const max = 15;
    return `<div><div class="h4row"><h4 class="h4">${title}</h4><span class="chip ${stateTone(s.state)}">${s.state}</span><span class="right num" style="font-weight:700">${r0(s.score)}</span></div>
      <div class="parts">${s.parts.map(p => {
        const w = Math.min(1, Math.abs(p.v) / max) * 50;
        return `<div class="part"><span>${p.k}</span><span class="bar"><i style="${p.v >= 0 ? `left:50%;width:${w}%;background:var(--up)` : `right:50%;width:${w}%;background:var(--down)`}"></i></span><span class="v ${sgn(p.v)}">${p.v > 0 ? '+' : ''}${p.v.toFixed(1)}</span><span class="nt">${p.note}</span></div>`;
      }).join('')}</div></div>`;
  }
  function riskParts(title, r) {
    return `<div><div class="h4row"><h4 class="h4">${title}</h4><span class="right num" style="font-weight:700">${r0(r.score)}</span></div>
      <div class="parts">${r.parts.map(p => `<div class="part"><span>${p.k} <span class="faint">×${p.w}</span></span><span class="bar l0"><i style="left:0;width:${p.v}%;background:${p.v >= 70 ? 'var(--crit)' : p.v >= 40 ? 'var(--warn)' : 'var(--ok)'}"></i></span><span class="v">${r0(p.v)}</span><span class="nt">${p.note}</span></div>`).join('')}</div></div>`;
  }

  // 多周期读数：日线 / 60 分钟，全部来自 Python 结构层（东财口径）
  function mtfTable() {
    if (!TK) return '';
    const cols = [];
    ['000001', '000688'].forEach(c => { const t = TK.idx[c]; cols.push({ nm: `${t.name} 日线`, r: t.d, tr: t.mtf.daily, asof: t.asof }); if (t.m60) cols.push({ nm: `${t.name} 60 分`, r: t.m60.r, tr: t.m60.trend, asof: t.m60.asof.slice(5) }); });
    const n2 = v => v == null ? '—' : (+v).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const arr = r => r.ma5 > r.ma10 && r.ma10 > r.ma20 && r.ma20 > r.ma60 ? '<span class="up">多头排列</span>' : r.ma5 < r.ma10 && r.ma10 < r.ma20 && r.ma20 < r.ma60 ? '<span class="down">空头排列</span>' : '交织';
    const cross = (a, b) => a > b ? '<span class="up">金叉</span>' : '<span class="down">死叉</span>';
    const row = (k, f) => `<tr><th scope="row">${k}</th>${cols.map(c => `<td class="n num">${f(c.r, c)}</td>`).join('')}</tr>`;
    return `<div class="scroll-x"><table class="mtx2" style="min-width:${120 + cols.length * 140}px"><thead><tr><th>读数</th>${cols.map(c => `<th class="n">${c.nm}<br><span class="faint">${c.asof}</span></th>`).join('')}</tr></thead><tbody>
      ${row('趋势判定', (r, c) => `<b class="${c.tr === '多' ? 'up' : c.tr === '空' ? 'down' : ''}">${c.tr}</b>`)}
      ${row('收盘', r => n2(r.c))}
      ${row('MA5 / MA10', r => `${n2(r.ma5)}<br>${n2(r.ma10)}`)}
      ${row('MA20 / MA60', r => `${n2(r.ma20)}<br>${n2(r.ma60)}`)}
      ${row('均线排列', r => arr(r))}
      ${row('收盘偏离 MA20', r => `<span class="${sgn(r.c / r.ma20 - 1)}">${fmt.pct(r.c / r.ma20 - 1)}</span>`)}
      ${row('DIF / DEA', r => `${n2(r.dif)} / ${n2(r.dea)}<br>${cross(r.dif, r.dea)} · ${r.dif >= 0 ? '零轴上' : '零轴下'}`)}
      ${row('MACD 柱', r => `<span class="${sgn(r.hist)}">${n2(r.hist)}</span>`)}
      ${row('RSI 6 / 12 / 24', r => `${(+r.rsi6).toFixed(1)} / ${(+r.rsi12).toFixed(1)} / ${(+r.rsi24).toFixed(1)}`)}
      ${row('KDJ', r => `${(+r.k).toFixed(1)} / ${(+r.d).toFixed(1)} / ${(+r.j).toFixed(1)}<br>${cross(r.k, r.d)}`)}
      ${row('布林 上 / 中 / 下', r => `${n2(r.bu)}<br>${n2(r.ma20)}<br>${n2(r.bl)}`)}
      ${row('布林位置', r => `${(r.bpos * 100).toFixed(0)}%`)}
      ${row('量 ÷ 5 日均量', r => (r.v / r.vma5).toFixed(2))}
    </tbody></table></div>
    <p class="note">口径与东方财富一致：RSI、KDJ 用 SMA(N,1) 平滑，KDJ 参数 9/3/3，布林用 20 日样本标准差 ×2，MACD 柱 = 2 ×（DIF − DEA）。0% 布林位置 = 下轨。</p>`;
  }

  function readingsTable() {
    const row = (k, f, how) => `<tr><th scope="row">${k}</th><td class="n">${f(SH)}</td><td class="n">${f(KC)}</td><td class="note">${how}</td></tr>`;
    const pc = v => `<span class="${sgn(v)}">${fmt.pct(v)}</span>`;
    const mult = Math.abs(SH.ret20) > 1e-4 ? (KC.ret20 / SH.ret20) : null;
    return `<div class="scroll-x"><table style="min-width:640px"><thead><tr><th>读数</th><th class="n">上证指数</th><th class="n">科创50</th><th>怎么读</th></tr></thead><tbody>
      ${row('5 / 20 / 60 日', x => `${pc(x.ret5)} / ${pc(x.ret20)} / ${pc(x.ret60)}`, mult != null && mult > 0 ? `同向，科创50 20 日涨跌幅是上证的 ${mult.toFixed(1)} 倍` : '两者 20 日方向相反')}
      ${row('偏离 MA250', x => pc(x.close / x.ma[250] - 1), `${[SH, KC].filter(x => x.close < x.ma[250]).map(x => x.name).join('、') || '两者均'}${[SH, KC].some(x => x.close < x.ma[250]) ? ' 在年线下方' : '在年线上方'}`)}
      ${row('量比（5 日 ÷ 60 日）', x => x.vr.toFixed(2), '全站统一口径。低于 1 为缩量')}
      ${row('今日量 ÷ 前 5 日均量', x => x.volVs5.toFixed(2), `今日${[SH, KC].map(x => `${x.name}${x.volVs5 >= 1.2 ? '放量' : x.volVs5 <= 0.8 ? '缩量' : '平量'}${x.q.change >= 0 ? '上涨' : '下跌'}`).join('，')}`)}
      ${row('ATR14（占价格）', x => (x.atrPct * 100).toFixed(2) + '%', '日均波幅，用于触发纪律与仓位折算')}
      ${row('20 日年化波动', x => `${fmt.pct0(x.rv20)}<br><span class="faint">第 ${r0(x.rv20Pct * 100)} 百分位</span>`, (SH.rv20Pct < 0.5 && KC.rv20Pct < 0.5) ? '波动百分位不高' : '波动处于年内偏高水平')}
      ${row('距一年高 / 低点', x => `${pc(x.dd)} / ${pc(x.close / x.lo250.v - 1)}`, `上证一年低点在 ${SH.lo250.d}；科创50 一年低点在 ${KC.lo250.d}`)}
    </tbody></table></div>`;
  }

  function breadthPanel() {
    const b = SNAP.breadth;
    const rows = [
      ['沪市全部 A 股', b.shanghai.advancers, b.shanghai.unchanged, b.shanghai.decliners],
      ['深市全部 A 股', b.shenzhen.advancers, b.shenzhen.unchanged, b.shenzhen.decliners],
      ...(KC.decShare == null ? [] : [['科创50 成分股', KC.adv, KC.unch, KC.dec]]),
    ];
    return `<section class="panel" data-nav="宽度"><div class="ph"><h2>市场宽度</h2><span class="sub">两市合计 涨 ${b.total.advancers} · 平 ${b.total.unchanged} · 跌 ${b.total.decliners}</span></div>${V.jd(JA.breadth || breadthJudge())}
      <div class="breadth">${rows.map(([n, a, u, d]) => { const t = a + u + d; return `<div class="br-row"><div class="lbl"><span>${n}</span><span class="num"><span class="up">${a}</span> / <span class="faint">${u}</span> / <span class="down">${d}</span></span></div>
        <div class="br-bar" role="img" aria-label="${n}上涨 ${a} 平盘 ${u} 下跌 ${d}"><div style="width:${a / t * 100}%;background:var(--up)"></div><div style="width:${u / t * 100}%;background:var(--faint)"></div><div style="width:${d / t * 100}%;background:var(--down)"></div></div>
        <div class="note">上涨占 ${fmt.pct0(a / t)} · 下跌占 ${fmt.pct0(d / t)}</div></div>`; }).join('')}${KC.decShare == null ? '<p class="note">科创50 成分股涨跌家数本次没取到，已从宽度与风险分里剔除（按中性计）。</p>' : ''}</div></section>`;
  }

  function flowPanel() {
    const s = SNAP.sectors, list = [...s.top_inflow, ...s.top_outflow];
    const mx = Math.max(...list.map(r => Math.abs(r.main_net_inflow_cny)));
    const fl = r => { const w = Math.abs(r.main_net_inflow_cny) / mx * 50, pos = r.main_net_inflow_cny >= 0;
      return `<div class="flow"><span>${esc(r.name)} <span class="num ${sgn(r.change_pct)}" style="font-size:11px">${fmt.pct(r.change_pct / 100)}</span></span><span class="bar"><i style="${pos ? `left:50%;width:${w}%;background:var(--up)` : `right:50%;width:${w}%;background:var(--down)`}"></i></span><span class="num ${pos ? 'up' : 'down'}" style="text-align:right">${fmt.yi(r.main_net_inflow_cny)}</span></div>`; };
    return `<section class="panel" data-nav="资金"><div class="ph"><h2>行业资金</h2><span class="sub">${s.universe_label || '东方财富行业口径（主力净额）'} · ${s.industry_count} 个行业中 ${s.inflow_count} 个净流入、${s.outflow_count} 个净流出</span></div>${V.jd(JA.flow || flowJudge())}
      ${s.top_inflow.map(fl).join('')}<div style="height:8px"></div>${s.top_outflow.map(fl).join('')}
      ${R.techOut.length ? `<p class="note">净流出前 5 中的科技行业：${R.techOut.map(t => esc(t.name)).join('、')}，合计 ${fmt.yi(R.techOut.reduce((a, t) => a + t.main_net_inflow_cny, 0))}，直接压在科创50 的权重股上。</p>` : ''}</section>`;
  }

  function methodBody() {
    const val = TK ? TK.validation || [] : [];
    const vrow = code => { const v = val.filter(x => x.code === code); if (!v.length) return '<span class="faint">无外部参照，未核对</span>';
      const bad = v.filter(x => !x.ok); return bad.length ? bad.map(x => `<span class="chip warn">${x.k} 差 ${x.diff > 0 ? '+' : ''}${x.diff.toFixed(2)}</span>`).join(' ') : `<span class="chip ok">${v.length} 项全部一致</span>`; };
    return `<div class="cols" style="gap:24px">
        <div class="prose">
          <p><b>阶段</b>（结构层，Python 每日计算）：收盘 &gt; MA20 &gt; MA60 为「上升」；确认清单满足 2 项、且近 40 日出现过超卖或止跌信号为「右侧确认」；近 15 日有抛售高潮、且之后没有再创新低为「止跌待确认」（日线底背离在回测里之后偏弱，不计入）；收盘 &lt; MA20 &lt; MA60 为「下跌」，叠加 RSI6 &lt; 20、布林位置 &lt; 10% 或 20 日跌幅 &lt; −2σ 为「超跌」；其余为「震荡」。</p>
          <p><b>确认清单</b>：① 放量站上 MA10（站上当天量 ≥ 0.9 × 5 日均量）② 日线 DIF &gt; DEA ③ 回踩不破近 60 日低点、回踩时 DIF 高于前低时，且收盘已离开回踩低点。明日所需收盘价：MA 由近 N−1 日收盘反推；MACD 由 EMA 递推反解 DIF 越过 DEA 的价格。</p>
          <p><b>抛售高潮</b>：前一日收盘在 MA20 下方，当日创 60 日新低，收盘较新低收回至少 1 个 ATR，收在全天振幅 60% 以上，量 ≥ 1.2 × 前 5 日均量。<b>放量破位 / 突破</b>：收盘创 20 日新低 / 新高，收在振幅后 25% / 前 25%，量 ≥ 1.3 倍，涨跌幅超过 1 个 ATR。<b>背离</b>：价格创 15–120 日新低（新高），DIF 没有同步。</p>
          <p><b>汇聚价位</b>：日线 MA5/10/20/60、布林上下轨、60 分钟 MA20/60 与布林、当前波段 0.382/0.5/0.618 回撤、近 250 日波段高低点（ZigZag，阈值 3 × ATR%）、一年高低点、今开昨收、百点整数关口；相距 0.3 个 ATR 以内的合并成一档，强度按依据加权求和。</p>
          <p><b>趋势分</b>（原「状态分」，只作参考；阶段和仓位由结构层决定）= 50 + 价格 vs MA20（±8）+ MA20 vs MA60（±7）+ 均线排列（±5）+ 20 日动量（σ × 6，±15）+ 涨跌宽度（±10）+ 量价（±5）。<b>风险分</b> = 0.9 ×（上证 55% + 科创50 45%）+ 0.1 × 外围；各项权重与阈值是经验值，尚未用历史数据检验。</p>
          <p><b>仓位</b>（2026-12-18a 方案 A）= 上证一份 50% + 科创50 一份 50%。固定持有的一份始终满额；择时的一份按右侧三层 0 / 半仓 / 满仓。风险分只报警，不再封顶（权重未经检验）。回测 2020-11 至 2026-12（价格指数，仓位变动扣 0.1%）：平均仓位 67%，年化 +7.8%，最大回撤 −20.6%；固定 75% 为 +1.0% / −34.4%。右侧三层（2026-12-17b，择时模式的指数）：三选二进入右侧确认先上半仓；质量分 4 项（5 日均量 > 20 日均量、站上 MA20 且 MA20 上拐、DIF > 0、布林带宽扩张）满足 ≥ 2 项加满；连续 2 日收盘跌破 MA20 全部离场。择时模式的指数，阶段调整改按右侧仓位：满仓 +20、半仓 +10、空仓按阶段且不为正。固定持有的指数不参与。</p>
          <p><b>量比</b> 全站只用一个口径：5 日均量 ÷ 60 日均量。</p>
        </div>
        <div style="min-width:0"><div class="scroll-x"><table style="table-layout:fixed"><colgroup><col style="width:30%"><col style="width:42%"><col style="width:28%"></colgroup><thead><tr><th>来源</th><th>用途</th><th>状态</th></tr></thead><tbody>
          ${SNAP.dq.sources.map(s => `<tr><td>${esc(s.source)}</td><td class="note">${esc(s.used_for)}</td><td><span class="chip ${/^ok/.test(s.status) ? 'ok' : 'warn'}" style="white-space:normal;max-width:100%;overflow-wrap:anywhere;border-radius:8px">${esc(s.status)}</span></td></tr>`).join('')}
        </tbody></table></div>
        ${TK ? `<div class="h4row" style="margin-top:14px"><h4 class="h4">指标口径核对</h4><span class="sub">本地全历史计算 vs 外部参照，同一交易日</span></div>
          <div class="prose"><p>上证：${vrow('000001')}</p><p>科创50：${vrow('000688')}</p></div>` : ''}
        <p class="note">快照生成于 ${SNAP.gen.replace('T', ' ').slice(0, 19)}。缺失值保持为空，不用 0 填充。</p></div>
      </div>`;
  }

  // 复盘要点：用今天的数据直接写，不做主观判断
  function keyTiles() {
    const all = SNAP.order.map(c => SNAP.idx[c]), upN = all.filter(i => i.q.change > 0).length, dnN = all.filter(i => i.q.change < 0).length;
    const best = all.slice().sort((a, b) => b.q.change_pct - a.q.change_pct)[0], worst = all.slice().sort((a, b) => a.q.change_pct - b.q.change_pct)[0];
    const head = upN === all.length ? `${all.length} 个指数全线上涨` : dnN === all.length ? `${all.length} 个指数全线下跌` : `${upN} 涨 ${dnN} 跌`;
    const lead = upN >= dnN ? `${best.name} ${fmt.pct(best.q.change_pct / 100)} 领涨` : `${worst.name} ${fmt.pct(worst.q.change_pct / 100)} 领跌`;
    const lowNote = SH.lo250.d === SNAP.date ? `；上证盘中触及一年低点 ${fmt.pt(SH.lo250.v)}` : '';
    const b = SNAP.breadth.total, bt = b.advancers + b.unchanged + b.decliners;
    const s = SNAP.sectors, inn = s.top_inflow[0], out = s.top_outflow[0];
    const cw = s.concept_watch || [], cSum = cw.reduce((a, r) => a + r.main_net_inflow_cny, 0);
    const kl = (k, v) => `<span>${k} <b>${v}</b></span>`;
    return { head: `${head}，${lead}${lowNote}`, html: `<div class="keyline">
      ${kl('两市上涨', `<span class="${b.advancers >= b.decliners ? 'up' : 'down'}">${fmt.pct0(b.advancers / bt)}</span>（涨 ${b.advancers} · 跌 ${b.decliners}）`)}
      ${kl('行业资金流入第一', `${esc(inn.name)} <span class="${sgn(inn.main_net_inflow_cny)}">${fmt.yi(inn.main_net_inflow_cny)}</span>`)}
      ${kl('流出第一', `${esc(out.name)} <span class="${sgn(out.main_net_inflow_cny)}">${fmt.yi(out.main_net_inflow_cny)}</span>`)}
      ${kl('科技概念合计', `<span class="${sgn(cSum)}">${fmt.yi(cSum)}</span>`)}
    </div>` };
  }

  function renderReview() {
    const K = keyTiles();
    const tape = SNAP.order.map(c => { const i = SNAP.idx[c], q = i.q, core = c === '000001' || c === '000688';
      const st = TK && TK.idx[c] ? `<span class="chip ${stateTone(TK.idx[c].stage.k)}">${TK.idx[c].stage.k}</span>` : '<span class="faint" style="font-size:12px">扩展指数</span>';
      return `<div class="t ${core ? 'core' : ''}"><div class="nm"><span>${i.name}</span><span class="num faint">${c}</span></div><div class="px num ${sgn(q.change)}">${fmt.pt(q.last)}</div>${RV.spark(c)}<div class="num ${sgn(q.change)} chg">${q.change > 0 ? '+' : ''}${q.change.toFixed(2)}　${fmt.pct(q.change_pct / 100)}</div><div class="foot2"><span class="note">成交 ${(q.amount_cny / 1e8).toFixed(0)} 亿</span>${st}</div></div>`; }).join('');
    const apx = (title, j, body) => `<details><summary><h3>${title}</h3><span class="sub">${V.jtag(j)} <b>${j.head}</b></span></summary><div class="fold-body">${V.jd(j)}${body}</div></details>`;
    const fold = (title, sub, body, open = false) => `<details class="panel fold"${open ? ' open' : ''}><summary><h2>${title}</h2><span class="sub">${sub}</span></summary><div class="fold-body">${body}</div></details>`;
    const val = TK ? TK.validation || [] : [];
    const okSrc2 = SNAP.dq.sources.filter(s => /^ok/.test(s.status)).length;
    // 先生成各模块（同时得到它们的判断），再拼页首结论
    const mtxH = RV.matrix(), rsH = RV.rs(), conH = RV.concepts(), gloH = RV.globe();
    JA.mtf = TK ? mtfJudge() : null; JA.breadth = breadthJudge(); JA.flow = flowJudge(); JA.stats = statsJudge(); JA.score = scoreJudge(); JA.src = srcJudge();
    const kd = c => kJudge(seriesTK(c, 'day') || (c === '000001' ? SH : KC), false);
    const items = [['上证 K 线', 'K 线', kd('000001')], ['科创50 K 线', 'K 线', kd('000688')], ...(JA.mtf ? [['多周期', '多周期', JA.mtf]] : []), ['信号矩阵', '信号矩阵', RV.J.matrix],
      ['相对强弱', '相对强弱', RV.J.rs], ['市场宽度', '宽度', JA.breadth], ['行业资金', '资金', JA.flow], ['科技概念', '科技概念', RV.J.concepts], ['外围', '外围', RV.J.globe],
      ['中期趋势', '明细与口径', JA.stats], ['风险', '明细与口径', JA.score]];
    if (VAL.has) items.splice(items.findIndex(x => x[0] === '外围'), 0, ['估值', '估值', VAL.judge()]);
    if (typeof PRO !== 'undefined' && PRO.has) {   // 2026-12-18a：资金与情绪、盈利、政策与汇率（只作信息）
      if (PRO.J.flows) items.splice(items.findIndex(x => x[0] === '科技概念') + 1, 0, ['资金情绪', '资金与情绪', PRO.J.flows]);
      if (PRO.J.earn) items.splice(items.findIndex(x => x[0] === '外围'), 0, ['盈利', '盈利', PRO.J.earn]);
      if (PRO.J.policy) items.splice(items.findIndex(x => x[0] === '外围') + 1, 0, ['政策与汇率', '政策日历', PRO.J.policy]);
    }
    const PR = typeof PRO !== 'undefined' && PRO.has ? PRO : null;
    $('#view-review').innerHTML = `
      <div class="pagehead"><h2>${SNAP.date} ${week(SNAP.date)} 复盘</h2><span class="sub">${K.head}</span></div>
      ${K.html}
      ${verdictPanel(items)}
      <div class="tape">${tape}</div>
      <section class="panel" data-nav="K 线">
        <div class="ph"><h2>K 线与结构</h2><span class="sub" id="kcap"></span></div>
        <div id="ktldr"></div>
        <div class="ctrls">
          <div class="seg" role="group" aria-label="指数"><button data-kcode="000001">上证指数</button><button data-kcode="000688">科创50</button></div>
          ${TK ? `<div class="seg" role="group" aria-label="周期"><button data-ktf="day">日线</button><button data-ktf="60">60 分钟</button></div>` : ''}
          <div class="seg" role="group" aria-label="区间"><button data-kn="60">60 日</button><button data-kn="120">120 日</button><button data-kn="250">250 日</button></div>
          ${TK ? `<div class="seg right" role="group" aria-label="叠加"><button id="kst">结构叠加</button></div>` : ''}
        </div>
        <div class="ctrls r2"><span class="lbl">指标</span><div class="seg ind" role="group" aria-label="指标显示">${IND.map(([k, nm, col]) => `<button data-kind="${k}" title="显示 / 隐藏 ${nm}"><i style="background:${col}"></i>${nm}</button>`).join('')}</div></div>
        <div class="chart kbox" id="kchart"></div>
        <div class="legend" id="kleg"></div>
        <div class="legend" id="klegx"><span><i style="background:var(--res);opacity:.45;height:8px"></i>压力区</span><span><i style="background:var(--sup);opacity:.45;height:8px"></i>支撑区</span><span><i style="background:var(--accent)"></i>当前波段回撤</span><span><i style="background:var(--crit)"></i>失效位</span><span>○ 波段高低点（? = 未确认）</span><span><b class="up">▲</b> 抛售高潮 / 放量突破 <b class="down">▼</b> 放量破位</span></div>
        <div class="evs" id="kevents"></div>
      </section>
      <div class="sect"><h3>结构信号</h3><span>默认收起，标题行即结论，点开看依据</span></div>
      ${TK ? `<section class="panel" data-nav="多周期"><div class="ph"><h2>多周期读数</h2><span class="sub">日线与 60 分钟并排</span></div>${V.jd(JA.mtf)}${mtfTable()}</section>` : ''}
      ${mtxH}${rsH}
      <div class="sect"><h3>情绪与资金</h3><span>默认收起，标题行即结论，点开看依据</span></div>
      ${breadthPanel()}${flowPanel()}${conH}${PR ? PR.flowPanel() : ''}
      <div class="sect"><h3>估值、盈利与外部环境</h3><span>估值与流动性 · 盈利 · 外围 · 政策日历</span></div>
      ${VAL.reviewPanel()}
      ${PR ? PR.earnPanel() : ''}
      ${gloH}
      ${PR ? PR.policyPanel() : ''}
      <section class="panel" data-nav="明细与口径"><div class="ph"><h2>明细与口径</h2><span class="sub">默认收起，点开查看</span></div><div class="apx">
        ${apx('统计读数', JA.stats, readingsTable())}
        ${apx('评分拆解', JA.score, `<div class="cols" style="gap:28px">${partsBlock('上证 · 趋势分', sSH)}${partsBlock('科创50 · 趋势分', sKC)}${riskParts('上证 · 风险分', R.rSH)}${riskParts('科创50 · 风险分', R.rKC)}</div>
          <p class="note">${R.ext.note || `外围风险 ${r0(R.ext.score)}（VIX ${R.ext.vix.last}，亚太涨跌 ${fmt.pct(R.ext.apacAvg / 100)}）→ 综合风险分 ${r0(R.risk)}。`}</p>`)} 
        ${apx('口径与数据源', JA.src, methodBody())}
      </div></section>`;
    document.querySelectorAll('[data-kcode]').forEach(b => b.addEventListener('click', () => { kState.code = b.dataset.kcode; store.set('kcode', kState.code); drawK(); }));
    document.querySelectorAll('[data-kn]').forEach(b => b.addEventListener('click', () => { kState.n = +b.dataset.kn; store.set('kn', kState.n); drawK(); }));
    document.querySelectorAll('[data-ktf]').forEach(b => b.addEventListener('click', () => { kState.tf = b.dataset.ktf; store.set('ktf', kState.tf); drawK(); }));
    VAL.bindReview(); if (PR) PR.bind(document.getElementById('view-review'));
    const kst = $('#kst'); if (kst) kst.addEventListener('click', () => { kState.st = kState.st ? 0 : 1; store.set('kst', kState.st); drawK(); });
    document.querySelectorAll('[data-kind]').forEach(b => b.addEventListener('click', () => { const k = b.dataset.kind; kState.ind[k] = kState.ind[k] ? 0 : 1; store.set('kind', kState.ind); drawK(); }));
    document.querySelectorAll('[data-goto]').forEach(b => b.addEventListener('click', () => { const t = document.querySelector(`#view-review [data-nav="${b.dataset.goto}"]`); if (!t) return;
      if (t.tagName === 'DETAILS') t.open = true;
      if (b.dataset.goto === 'K 线') { const c = /科创/.test(b.textContent) ? '000688' : '000001'; if (kState.code !== c || kState.tf !== 'day') { kState.code = c; kState.tf = 'day'; store.set('kcode', c); store.set('ktf', 'day'); drawK(); } }
      if (b.dataset.goto === '明细与口径') { const nm = b.querySelector('.vm').textContent, map = { '中期趋势': 0, '风险': 1, '数据': 2 }; const d = t.querySelectorAll('.apx > details')[map[nm]]; if (d) d.open = true; }
      t.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); }));
    window.HK_DRAW.review = [drawK, RV.drawRS, VAL.drawAll];
    window.HK_DRAW.decision = [VAL.drawAll];
  }

  // ---------- 路由：图表在页签可见后按实际宽度绘制，窗口变宽变窄时重画 ----------
  let cur = 'decision', lastW = 0;
  const setTop = () => { const t = document.querySelector('.top'); if (t) document.documentElement.style.setProperty('--toph', t.offsetHeight + 'px'); };
  const NAVS = ['#secnav', '#sidenav'];
  function buildNav(view) {
    const secs = [...document.querySelectorAll(`#view-${view} [data-nav]`)];
    secs.forEach((s, i) => { if (!s.id) s.id = `${view}-sec-${i}`; });
    const items = [...document.querySelectorAll(`#view-${view} [data-nav], #view-${view} .sect`)];
    const link = s => `<a href="#${s.id}" data-sec="${s.id}"${s.tagName === 'DETAILS' ? ' class="nav-fold"' : ''}>${esc(s.dataset.nav)}</a>`;
    const bar = items.map(s => s.classList.contains('sect') ? '<span class="nav-sep" aria-hidden="true"></span>' : link(s)).join('');
    const side = items.map((s, i) => { if (!s.classList.contains('sect')) return link(s);
      const g = (s.querySelector('h3') || s).textContent.trim(), nx = items[i + 1];
      return nx && !nx.classList.contains('sect') && nx.dataset.nav === g ? '<span class="nav-sep" aria-hidden="true"></span>' : `<div class="nav-grp">${esc(g)}</div>`; }).join('');
    NAVS.forEach(q => { const box = $(q); if (box) box.innerHTML = q === '#sidenav' ? side : bar; });
    spy();
  }
  function spy() {
    NAVS.forEach(q => {
      const box = $(q), links = box ? [...box.querySelectorAll('a')] : []; if (!links.length || !box.offsetParent) return;
      const side = q === '#sidenav', lim = side ? 120 : box.parentElement.getBoundingClientRect().bottom + 24;
      let on = links[0];
      links.forEach(a => { const t = document.getElementById(a.dataset.sec); if (t && t.getBoundingClientRect().top <= lim) on = a; });
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) on = links[links.length - 1];
      links.forEach(a => a.setAttribute('aria-current', a === on ? 'true' : 'false'));
      if (!side) { const x = on.offsetLeft - box.clientWidth / 2 + on.offsetWidth / 2; if (Math.abs(box.scrollLeft - x) > 4) box.scrollLeft = Math.max(0, x); }
    });
  }
  NAVS.forEach(q => { const navBox = $(q); if (navBox) navBox.addEventListener('click', e => { const a = e.target.closest('a[data-sec]'); if (!a) return; e.preventDefault();
    const t = document.getElementById(a.dataset.sec); if (!t) return; if (t.tagName === 'DETAILS') t.open = true;
    t.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); }); });
  let spyRaf = 0; window.addEventListener('scroll', () => { if (!spyRaf) spyRaf = requestAnimationFrame(() => { spyRaf = 0; spy(); }); }, { passive: true });
  function show(view) {
    cur = view;
    ['decision', 'review', 'forecast', 'scorecard'].forEach(v => {
      $('#view-' + v).hidden = v !== view;
      $('#tab-' + v).setAttribute('aria-selected', v === view);
    });
    const pt = $('#pgtitle'); if (pt) pt.textContent = { decision: '今日决策', review: '每日复盘', forecast: '未来预测', scorecard: '阶段复盘' }[view];
    (window.HK_DRAW[view] || []).forEach(f => f());
    setTop(); buildNav(view);
    lastW = window.innerWidth;
  }
  document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => {
    show(b.dataset.view);
    try { history.replaceState(null, '', '#' + b.dataset.view); } catch (e) { }
    window.scrollTo({ top: 0 });
  }));
  // 左侧导航收起 / 展开（只在宽屏生效，记在本浏览器）
  const sideMin = v => { document.documentElement.classList.toggle('side-min', v); const b = $('#sidetog'); if (b) { const t = v ? '展开导航' : '收起导航'; b.setAttribute('aria-label', t); b.title = t; b.setAttribute('aria-expanded', !v); } };
  sideMin(!!store.get('sidemin', false));
  { const b = $('#sidetog'); if (b) b.addEventListener('click', () => { const v = !document.documentElement.classList.contains('side-min'); sideMin(v); store.set('sidemin', v); setTimeout(() => show(cur), 220); }); }
  let rt = null;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { setTop(); if (Math.abs(window.innerWidth - lastW) > 8) show(cur); }, 180); });
  for (const [key, render] of Object.entries({decision:window.renderDecision2, review:renderReview, forecast:window.renderForecast, scorecard:window.renderScorecard})) {
    const box = $('#view-' + key);
    try {
      render();
      if (!box.querySelector('section')) throw new Error('没有生成内容');
      box.dataset.render = 'ok';
    } catch (err) {
      console.error('渲染异常', key, err);
      box.dataset.render = 'error';
      box.innerHTML = '<section class="panel" role="alert">本页暂时无法展示，请切换其他标签。数据日期 ' + esc(SNAP.date) + '</section>';
      window.HK_DRAW[key] = [];
    }
    if (R.ext.note && (key === 'decision' || key === 'review')) {
      const notice = document.createElement('div');
      notice.setAttribute('role','status');
      notice.style.cssText = 'padding:10px 14px;margin:8px 0 12px;border:1px solid var(--warn);border-radius:10px;color:var(--text);font-size:14px;line-height:1.6';
      notice.textContent = R.ext.note;
      box.prepend(notice);
    }
  }
  // 次要模块折叠：标题行显示该模块的结论（判断块的标签 + 一句话），点开看完整内容
  const FOLD = { decision: [], review: ['多周期', '信号矩阵', '相对强弱', '宽度', '资金', '科技概念', '资金与情绪', '外围', '盈利', '政策日历'],
    forecast: ['估值检验', '可信度', '结构回测', '台账'] };
  const TITLE = { '触及概率': '关键点位触及概率' };
  // 没有判断块的模块：标题行直接给关键数字
  const SUMLINE = {};
  try {
    const rng = (c, H) => { const f = FC.idx[c][H], e = f.q.map(r => r[f.H - 1]); return `${Math.round(e[0])}–${Math.round(e[4])}`; };
    SUMLINE['区间速览'] = `1 周 80% 区间：上证 ${rng('000001', '5')}，科创50 ${rng('000688', '5')}`;
  } catch (e) { }
  try {
    const st = (FC.ledger.idx || []).filter(e => e.status === '已结算');
    SUMLINE['台账'] = `${(FC.ledger.idx || []).length} 条指数预测，已结算 ${st.length} 条` + (st.length ? `，80% 区间命中 ${Math.round(st.filter(e => e.hit80).length / st.length * 100)}%` : '');
  } catch (e) { }
  Object.entries(FOLD).forEach(([view, names]) => names.forEach(nm => {
    const sec = document.querySelector(`#view-${view} section.panel[data-nav="${nm}"]`); if (!sec) return;
    const d = document.createElement('details'); d.className = 'panel fold fx'; d.dataset.nav = nm; if (sec.id) d.id = sec.id;
    const h2 = sec.querySelector('.ph h2'), jd = sec.querySelector('.jd'), sub = sec.querySelector('.ph .sub');
    const title = TITLE[nm] || (h2 && h2.textContent.trim()) || nm;
    const line = SUMLINE[nm] ? `<b>${SUMLINE[nm]}</b>` : jd ? `${jd.querySelector('.jd-tag').outerHTML}<b>${jd.querySelector('.jd-b b').innerHTML}</b>` : (sub ? esc(sub.textContent) : '');
    d.innerHTML = `<summary><h2>${esc(title)}</h2><span class="sub">${line}</span></summary>`;
    const body = document.createElement('div'); body.className = 'fold-body';
    while (sec.firstChild) body.appendChild(sec.firstChild);
    d.appendChild(body); sec.replaceWith(d);
  }));
  document.addEventListener('toggle', e => { if (e.target.open && e.target.matches && e.target.matches('details.fx')) (window.HK_DRAW[cur] || []).forEach(f => f()); }, true);
  const h = location.hash.slice(1);
  show(['review', 'forecast', 'scorecard'].includes(h) ? h : 'decision');
})();
