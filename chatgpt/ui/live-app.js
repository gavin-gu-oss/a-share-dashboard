// ===== 视图层：顶栏、每日复盘、路由 =====
(function () {
  const R = Engine(SNAP);
  const { SH, KC, sSH, sKC } = R;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const sgn = x => (x > 0 ? 'up' : x < 0 ? 'down' : '');
  const stateTone = s => ({ '上升': 'up', '右侧确认': 'up', '震荡': 'neutral', '止跌待确认': 'warn', '超跌': 'down', '下跌': 'down' }[s] || 'neutral');
  const r0 = x => Number.isFinite(x)?Math.round(x):'—';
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
  const bar=document.querySelector('.deskbar');
  document.querySelector('.pagetop').append(bar);
  bar.querySelector('small').remove();
  bar.querySelector('#pickday').selectedOptions[0].textContent=SNAP.date+' '+week(SNAP.date);
  $('#stamp').innerHTML='<span class="st-main"><span class="dot"></span>收盘复盘</span><span class="st-x">采集 '+esc(SNAP.gen.slice(5,16))+'</span><span>数据 '+okSrc+'/'+SNAP.dq.sources.length+' 组</span>';
  // ---------- 每日复盘 ----------
  const TK = (typeof TECH !== 'undefined' && TECH) ? TECH : null;
  let kState = { code: store.get('kcode', '000688'), n: store.get('kn', 120), tf: store.get('ktf', 'day'), st: store.get('kst', 1),
    ind: Object.assign({ ma5: 1, ma10: 1, ma20: 1, ma60: 1, boll: 0, rsi: 1 }, store.get('kind', {})) };

  const BAR_KEYS = ['ma5', 'ma20', 'ma60', 'dif', 'dea', 'hist', 'bu', 'bl', 'ma10', 'rsi6', 'rsi12', 'rsi24'];
  const IND = [['ma5', 'MA5', 'var(--ma5)'], ['ma10', 'MA10', 'var(--ma10)'], ['ma20', 'MA20', 'var(--ma20)'], ['ma60', 'MA60', 'var(--ma60)'], ['boll', '布林', 'var(--boll)'], ['rsi', 'RSI', 'var(--ma5)']];
  const MAS = IND.slice(0, 4);
  function seriesTK(code, tf) {
    const t = TK && TK.idx[code]; if (!t) return null;
    const b = tf === '60' ? (t.m60 && t.m60.bars) : t.kd; if (!b || !b.length) return null;
    const col = j => b.map(r => r[j] == null ? null : r[j]), pre = {};
    BAR_KEYS.forEach((k, j) => pre[k] = col(6 + j));
    return { name: t.name, code, d: col(0), o: col(1), h: col(2), l: col(3), c: col(4), v: col(5), N: b.length, tf: tf === '60' ? '60' : 'day', pre };
  }
  function preJS(x) {
    const c = x.c, ema = (a, p) => { const k = 2 / (p + 1); const o = [a[0]]; for (let i = 1; i < a.length; i++) o.push(a[i] * k + o[i - 1] * (1 - k)); return o; };
    const smaCN = (a, n) => { const o = [a[0]]; for (let i = 1; i < a.length; i++) o.push((a[i] + (n - 1) * o[i - 1]) / n); return o; };
    const rsi = n => { const up = c.map((v, i) => i ? Math.max(v - c[i - 1], 0) : 0), ab = c.map((v, i) => i ? Math.abs(v - c[i - 1]) : 0), a = smaCN(up, n), b = smaCN(ab, n); return a.map((v, i) => b[i] ? 100 * v / b[i] : null); };
    const e12 = ema(c, 12), e26 = ema(c, 26), dif = c.map((_, i) => e12[i] - e26[i]), dea = ema(dif, 9), ma20 = sma(c, 20);
    const sd = c.map((_, i) => { if (i < 19) return null; const s = c.slice(i - 19, i + 1), m = ma20[i]; return Math.sqrt(s.reduce((a, v) => a + (v - m) ** 2, 0) / 19); });
    return { ma5: sma(c, 5), ma10: sma(c, 10), ma20, ma60: sma(c, 60), dif, dea, hist: dif.map((v, i) => 2 * (v - dea[i])),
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
    lines.forEach(L => { g += `<polyline fill="none" stroke="${L.col}" stroke-width="1.4" points="${path(L.a)}"/>`; });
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
    const hourButton=document.querySelector('[data-ktf="60"]');
    const available=!!TK?.idx[kState.code]?.m60?.bars?.length;
    if(hourButton){hourButton.disabled=!available;hourButton.textContent=available?'60 分钟':'60 分钟 · 暂缺'}
    if(!available)kState.tf='day';
    const base = kState.code === '000001' ? SH : KC, want60 = kState.tf === '60';
    const x = seriesTK(kState.code, want60 ? '60' : 'day') || base, s60 = x.tf === '60';
    const W = V.width(box, 960), maxN = Math.floor((W - 66) / 3.4);
    const n = Math.min(s60 ? 64 : kState.n, x.N);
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
    if (leg) leg.innerHTML = [...MAS.filter(([kk]) => kState.ind[kk]).map(([, nm, col]) => `<span><i style="background:${col}"></i>${nm}</span>`),
      ...(kState.ind.boll ? ['<span><i style="background:var(--boll)"></i>布林上 / 下轨（20,2）</span>'] : []),
      '<span><i style="background:var(--ink)"></i>DIF</span><span><i style="background:var(--ma5)"></i>DEA</span>',
      ...(k.showRSI ? ['<span><i style="background:var(--ma5)"></i>RSI6</span><span><i style="background:var(--ma20)"></i>RSI12</span><span><i style="background:var(--ma60)"></i>RSI24</span>'] : []),
      '<span>空心红 = 收阳，实心绿 = 收阴</span>'].join('');
    $('#klegx').hidden = !kState.st;
    $('#kcap').textContent = `${x.name} · ${s60 ? '60 分钟，最近 '+n+' 根' : `日线，最近 ${n} 根${n < kState.n ? '（近一年可用交易日）' : ''}`}`;
    const kt = $('#ktldr'); if (kt) kt.innerHTML = '<div class="kjd2">' + [kState.code].map(c => { const xx=x,j=kJudge(xx,s60);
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

  const pc0 = p => p == null ? '—' : `${Math.round(p * 100)}%`;
  function kJudge(x, s60) {
    const P = x.pre || preJS(x), i = x.N - 1, c = x.c[i], t = TK && TK.idx[x.code];
    const above = [], below = [];
    MAS.forEach(([k, n]) => { const v = P[k] && P[k][i]; if (v == null) return; (c >= v ? above : below).push(n.slice(2)); });
    const pos = !below.length ? '站在全部均线之上' : !above.length ? '在全部均线下方' : `只站上 MA${above.join(' / ')}，仍在 MA${below.join(' / ')} 下方`;
    const macd = P.dif[i] == null ? '' : `MACD ${P.dif[i] > P.dea[i] ? 'DIF 高于 DEA' : 'DIF 不高于 DEA'}（零轴${P.dif[i] >= 0 ? '上' : '下'}）`;
    const r6 = P.rsi6 ? P.rsi6[i] : null, rsi = r6 == null ? '' : r6 < 20 ? `RSI6 ${r6.toFixed(0)} 超卖` : r6 > 80 ? `RSI6 ${r6.toFixed(0)} 超买` : `RSI6 ${r6.toFixed(0)}`;
    const facts = `${x.name}${s60 ? ' 60 分钟' : ''}收在 ${fmt.pt(c)}，${[pos, macd, rsi].filter(Boolean).join('，')}`;
    if (s60) {
      const tr = t && t.m60 ? t.m60.trend : null, d = t ? t.mtf.daily : null;
      if (tr === '多') return { tone: 'up', tag: '60 分钟偏多', head: d === '多' ? '60 分钟与日线同向偏多' : '短线反抽进行中，日线还没确认', why: `${facts}。${d !== '多' ? '两个周期暂未同向。' : ''}` };
      if (tr === '空') return { tone: 'down', tag: '60 分钟偏空', head: '短线仍偏空，反抽乏力', why: `${facts}。` };
      return { tone: 'neutral', head: '60 分钟在转换中，短线方向未定', why: `${facts}。` };
    }
    if (!t) return { tone: 'neutral', head: '结构层数据缺失', why: `${facts}。` };
    const MAP = { '上升': ['up', '趋势向上'], '右侧确认': ['up', '确认项已达标'], '止跌待确认': ['warn', '反弹待确认'],
      '超跌': ['down', '超跌，尚未止跌'], '下跌': ['down', '下跌趋势中'], '震荡': ['neutral', '方向不明，按区间对待'] };
    const [tone, head] = MAP[t.stage.k] || ['neutral', t.stage.k];
    const tg = [{ ok: t.confirm[0].ok, v: t.need.ma10, p: t.touch5.ma10, s: v => `收盘站上 ${v}，放量另验` }, { ok: t.confirm[1].ok, v: t.need.macd, p: t.touch5.macd, s: v => `收盘高于 ${v} 使 DIF 高于 DEA` }]
      .filter(o => !o.ok).sort((a, b) => a.v - b.v)[0];
    const watch = tg ? `下一步看${tg.s(fmt.pt(tg.v))}（5 日价格达标 ${pc0(tg.p)}）` : '两项确认价都已满足，下一步看能否站上 MA20';
    const inv = !t.invalid ? '' : /超跌|止跌/.test(t.stage.k) ? `；收盘跌破 ${fmt.pt(t.invalid.v)} 则见底判断作废（5 日触及概率 ${pc0(t.touch5.invalid)}）` : `；反弹失效位 ${fmt.pt(t.invalid.v)}（5 日触及概率 ${pc0(t.touch5.invalid)}）`;
    return { tone, tag: t.stage.k, head, why: `${facts}；确认清单 ${t.nconf}/3。${watch}${inv}。` };
  }
  function mtfTable() {
    if (!TK) return '';
    const cols = [];
    ['000001', '000688'].forEach(c => { const t = TK.idx[c]; cols.push({ nm: `${t.name} 日线`, r: t.d, tr: t.mtf.daily, asof: t.asof }); if (t.m60) cols.push({ nm: `${t.name} 60 分`, r: t.m60.r, tr: t.m60.trend, asof: t.m60.asof.slice(5) }); });
    const n2 = v => v == null ? '—' : (+v).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const arr = r => r.ma5 > r.ma10 && r.ma10 > r.ma20 && r.ma20 > r.ma60 ? '<span class="up">多头排列</span>' : r.ma5 < r.ma10 && r.ma10 < r.ma20 && r.ma20 < r.ma60 ? '<span class="down">空头排列</span>' : '交织';
    const cross = (a, b) => a > b ? '<span class="up">前者较高</span>' : a===b?'相等':'<span class="down">前者较低</span>';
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

  function renderReview() {
    const expected=[['000001','上证指数'],['399001','深证成指'],['399006','创业板指'],['000688','科创50'],['000300','沪深300'],['000016','上证50'],['000905','中证500'],['000852','中证1000'],['899050','北证50']];
    const m=LIVE.meta;
    const vals=[['沪深成交',m.turn],['领涨方向',m.strong],['承压方向',m.weak]];
    const summary=section('收盘概览','<h3 class="brief6">'+esc(m.brief||'收盘摘要待补')+'</h3><div class="review6">'+vals.map(([n,v])=>'<div><span>'+n+'</span><b>'+esc(v||'待核验')+'</b></div>').join('')+'</div>'+indexGrid(expected)+
       '<div class="foot6">'+esc(m.watch||'')+goTo('decision','风险',LIVE.risk.label+' '+scoreText(LIVE.risk.value))+'</div>','境内指数 · 红涨绿跌');
    $('#view-review').innerHTML = `${summary}
    ${breadth6(m)}
    <div class="flowpair6">${supplement(m)}</div>
    <section class="panel" data-nav="K 线">
        <div class="ph"><h2>K 线与结构</h2><span class="sub" id="kcap"></span></div>

        <div class="ctrls">
          <div class="seg" role="group" aria-label="指数"><button data-kcode="000001">上证指数</button><button data-kcode="000688">科创50</button></div>
          ${TK ? `<div class="seg" role="group" aria-label="周期"><button data-ktf="day">日线</button><button data-ktf="60">60 分钟</button></div>` : ''}
          <div class="seg" role="group" aria-label="区间"><button data-kn="60">60 日</button><button data-kn="120">120 日</button><button data-kn="250">近一年</button></div>
          ${TK ? `<div class="seg right" role="group" aria-label="叠加"><button id="kst">结构叠加</button></div>` : ''}
        </div>
        <div class="ctrls r2"><span class="lbl">指标</span><div class="seg ind" role="group" aria-label="指标显示">${IND.map(([k, nm, col]) => `<button data-kind="${k}" title="显示 / 隐藏 ${nm}"><i style="background:${col}"></i>${nm}</button>`).join('')}</div></div>
        <div id="ktldr"></div><div class="chart kbox" id="kchart"></div>
        <div class="legend" id="kleg"></div>
        <div class="legend" id="klegx"><span><i style="background:var(--res);opacity:.45;height:8px"></i>压力区</span><span><i style="background:var(--sup);opacity:.45;height:8px"></i>支撑区</span><span><i style="background:var(--accent)"></i>当前波段回撤</span><span><i style="background:var(--crit)"></i>失效位</span><span>○ 波段高低点（? = 未确认）</span><span><b class="up">▲</b> 抛售高潮 / 放量突破 <b class="down">▼</b> 放量破位</span></div>
        <div class="evs" id="kevents"></div>
      </section>

    <section class="panel" data-nav="多周期"><div class="ph"><h2>多周期读数</h2><span class="sub">日线 · 60 分钟（新浪）</span></div>${mtfTable()}</section>
    ${valuationBlock(m)}
    ${section('外围',abroad(m),'按各市场当地交易日列示')}
    ${section('政策日历',fallback(m.policy,'本期未核实新增政策事件'))}
    ${section('数据与存档',note('采集时间 '+SNAP.gen+' · '+FC.model_ver+' · '+(LIVE.row[3]?'正式发布':'初始化，未纳入成绩'))+
    tabular(['数据组','状态'],SNAP.dq.sources.map(x=>[x.source,x.status==='ok'?'已采集':x.status]))+
    goTo('scorecard','历史记录','查看历史行情和复盘存档'),'顶部可切换已存档交易日或保存整页')}`;

    document.querySelectorAll('[data-kcode]').forEach(b => b.addEventListener('click', () => { kState.code = b.dataset.kcode; store.set('kcode', kState.code); drawK(); }));
    document.querySelectorAll('[data-kn]').forEach(b => b.addEventListener('click', () => { kState.n = +b.dataset.kn; store.set('kn', kState.n); drawK(); }));
    document.querySelectorAll('[data-ktf]').forEach(b => b.addEventListener('click', () => { kState.tf = b.dataset.ktf; store.set('ktf', kState.tf); drawK(); }));

    const kst = $('#kst'); if (kst) kst.addEventListener('click', () => { kState.st = kState.st ? 0 : 1; store.set('kst', kState.st); drawK(); });
    document.querySelectorAll('[data-kind]').forEach(b => b.addEventListener('click', () => { const k = b.dataset.kind; kState.ind[k] = kState.ind[k] ? 0 : 1; store.set('kind', kState.ind); drawK(); }));
    window.HK_DRAW.review=[drawK]; }
  let cur = 'decision', lastW = 0, preferred = '';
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
      links.forEach(a => { const t = document.getElementById(a.dataset.sec); if(t && t.getBoundingClientRect().top<=lim && (t.id===preferred || t.offsetTop!==document.getElementById(on.dataset.sec).offsetTop)) on=a; });
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) on = links[links.length - 1];
      links.forEach(a => a.setAttribute('aria-current', a === on ? 'true' : 'false'));
      if (!side) { const x = on.offsetLeft - box.clientWidth / 2 + on.offsetWidth / 2; if (Math.abs(box.scrollLeft - x) > 4) box.scrollLeft = Math.max(0, x); }
    });
  }
  NAVS.forEach(q => { const navBox = $(q); if (navBox) navBox.addEventListener('click', e => { const a = e.target.closest('a[data-sec]'); if (!a) return; e.preventDefault();
    const t = document.getElementById(a.dataset.sec); if (!t) return; preferred=t.id;spy(); if (t.tagName === 'DETAILS') t.open = true;
    t.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); }); });
  let spyRaf = 0; window.addEventListener('scroll', () => { if (!spyRaf) spyRaf = requestAnimationFrame(() => { spyRaf = 0; spy(); }); }, { passive: true });
  document.addEventListener('click',evt=>{
    const b=evt.target.closest('[data-jump],[data-open]');
    if(b){preferred=document.querySelector('#view-'+cur+' [data-nav="'+(b.dataset.jump||b.dataset.part)+'"]')?.id||''; spy()}
  });
  function show(view) {
    if(cur!==view)preferred='';cur = view;
    ['decision', 'review', 'forecast', 'scorecard'].forEach(v => {
      $('#view-' + v).hidden = v !== view;
      $('#tab-' + v).setAttribute('aria-selected', v === view);
    });
    const pt = $('#pgtitle'); if (pt) pt.textContent = { decision: '今日决策', review: '每日复盘', forecast: '未来预测', scorecard: '阶段复盘' }[view];
    (window.HK_DRAW[view] || []).forEach(f => f());
    setTop(); buildNav(view);
    lastW = $('main').clientWidth;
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
  function checkWidth(){
    clearTimeout(rt);
    rt=setTimeout(()=>{
      setTop();
      if($('main').clientWidth!==lastW)show(cur);
    },75);
  }
  window.addEventListener('resize',checkWidth);
  if(window.ResizeObserver){
    const observe=new ResizeObserver(checkWidth);
    observe.observe($('#desk-frame'));
    observe.observe($('.top'));
  }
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
    if (R.riskNote && (key === 'decision' || key === 'review')) {
      const notice = document.createElement('div');
      notice.setAttribute('role','status');
      notice.style.cssText = 'padding:10px 14px;margin:8px 0 12px;border:1px solid var(--warn);border-radius:10px;color:var(--text);font-size:14px;line-height:1.6';
      notice.textContent = R.riskNote;
      box.prepend(notice);
    }
  }
  // 次要模块折叠：标题行显示该模块的结论（判断块的标签 + 一句话），点开看完整内容
  const FOLD = { decision:['纪律'], review:['多周期','政策日历','数据与存档'], forecast:['计算口径'] };

  Object.entries(FOLD).forEach(([view, names]) => names.forEach(nm => {
    const sec = document.querySelector(`#view-${view} section.panel[data-nav="${nm}"]`); if (!sec) return;
    const d = document.createElement('details'); d.className = 'panel fold fx'; d.dataset.nav = nm; if (sec.id) d.id = sec.id;
    const h2 = sec.querySelector('.ph h2'), sub = sec.querySelector('.ph .sub');
    const title = (h2 && h2.textContent.trim()) || nm;
    const line = sub ? esc(sub.textContent) : '';
    if(sub)sub.remove();
    d.innerHTML = `<summary><h2>${esc(title)}</h2><span class="sub">${line}</span></summary>`;
    const body = document.createElement('div'); body.className = 'fold-body';
    while (sec.firstChild) body.appendChild(sec.firstChild);
    d.appendChild(body); sec.replaceWith(d);
  }));
  document.addEventListener('toggle', e => { if (e.target.open && e.target.matches && e.target.matches('details.fx')) (window.HK_DRAW[cur] || []).forEach(f => f()); }, true);
  window.addEventListener('hashchange',()=>{ const v=location.hash.slice(1); if(['decision','review','forecast','scorecard'].includes(v)){show(v);window.scrollTo(0,0)} });
  const h = location.hash.slice(1);
  show(['review', 'forecast', 'scorecard'].includes(h) ? h : 'decision');
})();
