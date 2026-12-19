// ===== 预测页：点位路径 + 主线，数据来自离线模型（FC） =====
window.renderForecast = function () {
  const R = Engine(SNAP);
  const $ = s => document.querySelector(s);
  const SH = R.SH, KC = R.KC;
  const SHAPES = ['单边上涨', '先跌后涨', '区间震荡', '先涨后跌', '单边下跌'];
  const SHAPE_TONE = ['var(--up)', 'var(--cau)', 'var(--info)', 'var(--pos2)', 'var(--down)'];
  const P = x => (x * 100).toFixed(0) + '%';
  const P1 = x => (x * 100).toFixed(1) + '%';
  const sgn = x => (x > 0 ? 'up' : x < 0 ? 'down' : '');
  const md = d => d.slice(5).replace('-', '/');
  const IDX = { '000001': { x: SH, name: '上证指数' }, '000688': { x: KC, name: '科创50' } };
  const TK = (typeof TECH !== 'undefined' && TECH) ? TECH : null;
  const OV = (code, H) => TK && TK.overlay && TK.overlay[code] ? TK.overlay[code][H] : null;
  const sigChip = ov => ov.significant ? '<span class="chip ok">信号显著</span>' : `<span class="chip warn">样本 ${ov.nind}，未达显著</span>`;
  // 可信度标签：全部来自外样本回测结果，不是主观判断
  const CRED = {
    band: (code, H) => { if (!code) return '';
      const b = FC.idx[code][H].bt, se = 1.96 * Math.sqrt(0.16 / Math.max(1, b.indep)), ok = Math.abs(b.hit80 - 0.8) <= se;
      const t = `外样本命中 ${P1(b.hit80)}（误差范围 ±${(se * 100).toFixed(1)}），下沿外 ${P1(b.miss_lo)}、上沿外 ${P1(b.miss_hi)}，独立约 ${b.indep} 期`;
      return ok ? `<span class="chip cred ok" title="${t}">已校准</span>` : `<span class="chip cred warn" title="${t}">偏${b.hit80 < 0.8 ? '窄' : '宽'}</span>`; },
    touch: code => { const b = FC.idx[code]['5'].bt; return b.touch_brier != null && b.touch_brier < b.touch_brier0 ? `<span class="chip cred ok" title="外样本 Brier ${b.touch_brier.toFixed(3)}，常数基准 ${b.touch_brier0.toFixed(3)}">已验证</span>` : '<span class="chip cred neutral">未验证</span>'; },
    shape: (code, H) => { const b = FC.idx[code][H].bt, d = b.shape_hit - b.shape_base, t = `外样本命中 ${P1(b.shape_hit)}，基准 ${P1(b.shape_base)}`;
      return d >= 0.05 ? `<span class="chip cred ok" title="${t}">有信息</span>` : d >= 0.02 ? `<span class="chip cred neutral" title="${t}">信息弱</span>` : `<span class="chip cred warn" title="${t}">无优势</span>`; },
    p3: (code, H) => { const b = FC.idx[code][H].bt; return b.bss >= 0.02 ? `<span class="chip cred ok" title="BSS ${b.bss.toFixed(3)}">有优势</span>` : `<span class="chip cred warn" title="BSS ${b.bss.toFixed(3)}">无优势</span>`; },
    ov: () => '<span class="chip cred neutral" title="样本少，未经外样本检验">参考</span>',
    dyn: k => { const v = TK && TK.dyn_val ? TK.dyn_val.all[k] : null; if (!v) return '';
      const t = `外样本 ${v.n} 次：预测均值 ${P(v.pred)}，实际 ${P(v.act)}；Brier ${v.brier.toFixed(3)}，常数基准 ${v.brier0.toFixed(3)}（BSS ${v.bss >= 0 ? '+' : ''}${v.bss.toFixed(3)}）`;
      return v.bss >= 0.05 ? `<span class="chip cred ok" title="${t}">已验证</span>` : v.bss > 0 && Math.abs(v.pred - v.act) <= 0.05 ? `<span class="chip cred neutral" title="${t}">已校准 · 区分度弱</span>` : `<span class="chip cred warn" title="${t}">无优势</span>`; },
    stage: H => { const o = TK && TK.stage_cond ? TK.stage_cond[H].oos.all : null; if (!o) return '';
      const t = `外样本 BSS ${o.bss >= 0 ? '+' : ''}${o.bss.toFixed(3)}，95% 区间 ${o.ci[0].toFixed(3)} ~ ${o.ci[1].toFixed(3)}`;
      return o.ci[0] > 0 ? `<span class="chip cred ok" title="${t}">有优势</span>` : `<span class="chip cred warn" title="${t}">无优势</span>`; },
  };
  const store = { get(k, d) { try { const v = localStorage.getItem('hk-' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('hk-' + k, JSON.stringify(v)); } catch (e) { } } };
  let st = { code: store.get('fcode', '000001'), H: store.get('fH', '5'), tH: store.get('tH', '5') };

  const shapeOK = f => f.bt && (f.bt.shape_hit - f.bt.shape_base) >= 0.02;   // 与 CRED.shape「信息弱」以上同一口径
  function verdict(f) {
    const o = f.ps.map((p, i) => [p, i]).sort((a, b) => b[0] - a[0]);
    const [p1, i1] = o[0], [p2, i2] = o[1];
    const close = p1 - p2 < 0.08;
    return { i: i1, p: p1, i2, p2, close, text: close ? `${SHAPES[i1]}（${P(p1)}），与${SHAPES[i2]}（${P(p2)}）接近，方向不明` : `${SHAPES[i1]}（${P(p1)}）` };
  }
  const endQ = f => f.q.map(row => row[f.H - 1]);

  // ---------- 扇形图 ----------
  function fan(code, H) {
    const f = FC.idx[code][H], x = IDX[code].x, nh = f.H === 5 ? 20 : 40;
    const hist = x.c.slice(-nh), hd = x.d.slice(-nh), fd = FC.dates.slice(0, f.H);
    const q = f.q.map(r => r.slice(0, f.H)), rep = f.rep.slice(0, f.H);
    const lv = [{ k: 'MA20', v: x.ma[20], c: 'var(--ma20)' }, { k: '布林下轨', v: x.boll.lower, c: 'var(--sup)' }];
    if (code === '000001') lv.push({ k: 'MA5', v: x.ma[5], c: 'var(--ma5)' });
    const box = $('#fanbox-' + code), W = V.width(box, 720), narrow = W < 620;
    const Hh = narrow ? 300 : 440, pl = 6, pr = narrow ? 46 : 62, top = 14, bot = 30;
    const n = nh + f.H, step = (W - pl - pr) / (n - 1);
    const all = [...hist, ...q[0], ...q[4], ...lv.map(l => l.v)];
    let mn = Math.min(...all), mx = Math.max(...all); const pad = (mx - mn) * .05; mn -= pad; mx += pad;
    const X = i => pl + i * step, Y = v => top + (mx - v) / (mx - mn) * (Hh - top - bot);
    let g = '';
    const raw = (mx - mn) / 5, mag = 10 ** Math.floor(Math.log10(raw)), tick = [1, 2, 2.5, 5, 10].map(m => m * mag).find(t => t >= raw);
    for (let t = Math.ceil(mn / tick) * tick; t <= mx; t += tick) g += `<line x1="${pl}" x2="${W - pr}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--line)"/><text x="${W - pr + 6}" y="${Y(t) + 4}" font-size="11" fill="var(--muted)" font-family="var(--f-num)">${t.toFixed(0)}</text>`;
    const x0 = X(nh - 1);
    g += `<rect x="${x0}" y="${top}" width="${W - pr - x0}" height="${Hh - top - bot}" fill="var(--sunk)" opacity=".55"/>`;
    g += `<text x="${x0 + 6}" y="${top + 13}" font-size="11" fill="var(--muted)">${narrow ? '预测' : `预测区（${f.H} 个交易日）`}</text>`;
    const band = (lo, hi, op) => { const up = hi.map((v, i) => `${X(nh - 1 + i + 1).toFixed(1)},${Y(v).toFixed(1)}`); const dn = lo.map((v, i) => `${X(nh - 1 + i + 1).toFixed(1)},${Y(v).toFixed(1)}`).reverse();
      return `<polygon points="${X(nh - 1)},${Y(x.close)} ${up.join(' ')} ${dn.join(' ')}" fill="var(--accent)" opacity="${op}"/>`; };
    g += band(q[0], q[4], .14) + band(q[1], q[3], .22);
    lv.forEach((l, j) => { g += `<line x1="${pl}" x2="${W - pr}" y1="${Y(l.v)}" y2="${Y(l.v)}" stroke="${l.c}" stroke-dasharray="5 4"/><text x="${pl + 4}" y="${Y(l.v) - 4}" font-size="11" fill="${l.c}" paint-order="stroke" stroke="var(--surface)" stroke-width="3">${l.k} ${fmt.pt(l.v)}</text>`; });
    g += `<polyline fill="none" stroke="var(--ink)" stroke-width="1.8" points="${hist.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')}"/>`;
    g += `<polyline fill="none" stroke="var(--accent)" stroke-width="1.4" stroke-dasharray="4 3" points="${[x.close, ...q[2]].map((v, i) => `${X(nh - 1 + i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')}"/>`;
    const vd = verdict(f), col = SHAPE_TONE[vd.i];
    g += `<polyline fill="none" stroke="${col}" stroke-width="2.6" points="${[x.close, ...rep].map((v, i) => `${X(nh - 1 + i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')}"/>`;
    g += `<circle cx="${X(n - 1)}" cy="${Y(rep[f.H - 1])}" r="4" fill="${col}"/><text x="${X(n - 1) + 6}" y="${Y(rep[f.H - 1]) + 4}" font-size="11.5" font-weight="600" fill="${col}" font-family="var(--f-num)">${rep[f.H - 1].toFixed(0)}</text>`;
    g += `<circle cx="${X(nh - 1)}" cy="${Y(x.close)}" r="3.5" fill="var(--ink)"/>`;
    const ev = Math.max(1, Math.ceil(n / (narrow ? 4 : 8)));
    for (let i = 0; i < n; i += ev) { const d = i < nh ? hd[i] : fd[i - nh]; g += `<text x="${X(i)}" y="${Hh - 10}" text-anchor="${i === 0 ? 'start' : 'middle'}" font-size="11" fill="var(--muted)" font-family="var(--f-num)">${md(d)}</text>`; }
    g += `<line class="fcross" x1="0" x2="0" y1="${top}" y2="${Hh - bot}" stroke="var(--muted)" stroke-dasharray="2 3" visibility="hidden"/><rect class="fhit" x="${pl}" y="${top}" width="${W - pl - pr}" height="${Hh - top - bot}" fill="transparent"/>`;
    box.innerHTML = `<svg width="${W}" height="${Hh}" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="${IDX[code].name}未来 ${f.H} 个交易日路径扇形图">${g}</svg><div class="tip" hidden></div>`;
    const svg = box.querySelector('svg'), hit = svg.querySelector('.fhit'), cross = svg.querySelector('.fcross'), tip = box.querySelector('.tip');
    const showTip = ev => {
      const rc = svg.getBoundingClientRect(), sx = (ev.clientX - rc.left) / rc.width * W;
      const i = Math.max(0, Math.min(n - 1, Math.round((sx - pl) / step)));
      cross.setAttribute('x1', X(i)); cross.setAttribute('x2', X(i)); cross.setAttribute('visibility', 'visible');
      if (i < nh) tip.innerHTML = `<b class="num">${hd[i]}</b><div class="g"><span class="mut">收盘</span><span>${fmt.pt(hist[i])}</span></div>`;
      else { const k = i - nh; tip.innerHTML = `<b class="num">${fd[k]} · 第 ${k + 1} 日</b><div class="g">
        <span class="mut">90 分位</span><span>${fmt.pt(q[4][k])}</span><span class="mut">75 分位</span><span>${fmt.pt(q[3][k])}</span>
        <span class="mut">中位</span><span>${fmt.pt(q[2][k])} <span class="${sgn(q[2][k] - x.close)}">${fmt.pct(q[2][k] / x.close - 1)}</span></span>
        <span class="mut">25 分位</span><span>${fmt.pt(q[1][k])}</span><span class="mut">10 分位</span><span>${fmt.pt(q[0][k])}</span>
        <span class="mut" style="color:${col}">${SHAPES[vd.i]}</span><span style="color:${col}">${fmt.pt(rep[k])}</span></div>`; }
      tip.hidden = false; const bx = box.getBoundingClientRect(), px = ev.clientX - bx.left;
      tip.style.left = Math.max(0, Math.min(bx.width - tip.offsetWidth, px > bx.width / 2 ? px - tip.offsetWidth - 12 : px + 12)) + 'px'; tip.style.top = '8px';
    };
    hit.addEventListener('pointermove', showTip); hit.addEventListener('pointerdown', showTip);
    hit.addEventListener('pointerleave', () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); });
  }

  function pathSide(code, H) {
    const f = FC.idx[code][H], x = IDX[code].x, vd = verdict(f), e = endQ(f), th = f.theta, b = f.bt;
    const rows = SHAPES.map((s, i) => `<div class="shape ${i === vd.i ? 'best' : ''}">
      <span>${s}</span>
      <span class="sbar"><i style="width:${(f.ps[i] / 0.5 * 100).toFixed(1)}%;background:${SHAPE_TONE[i]}"></i><b style="left:${(f.psf[i] / 0.5 * 100).toFixed(1)}%" title="模拟 ${P1(f.psf[i])}"></b>${f.w ? `<s style="left:${(f.psa[i] / 0.5 * 100).toFixed(1)}%" title="同态 ${P1(f.psa[i])}"></s>` : ''}</span>
      <span class="num">${P(f.ps[i])}</span></div>`).join('');
    return `<div class="fc-head">
        <div class="eyebrow">未来 ${f.H === 5 ? '1 周' : '1 个月'}最可能路径 ${CRED.shape(code, H)}</div>
        ${shapeOK(f) ? `<div class="fc-verdict" style="color:${SHAPE_TONE[vd.i]}">${SHAPES[vd.i]} <span class="num">${P(vd.p)}</span></div>` : `<div class="fc-verdict" style="color:var(--muted)">不判断形态 <span class="num" style="font-size:15px">（模型首选 ${SHAPES[vd.i]} ${P(vd.p)}）</span></div>`}
        <div class="note">${vd.close ? `第二名${SHAPES[vd.i2]} ${P(vd.p2)}，差距不到 8 个百分点，方向不明。` : ''}这一项回测命中 ${P1(b.shape_hit)}，基准 ${P1(b.shape_base)}（猜此前最常见的形态）。</div>
        <div class="fc-nums">
          <div>中枢<b class="num">${fmt.pt(e[2])}</b><span class="${sgn(e[2] - x.close)}">${fmt.pct(e[2] / x.close - 1)}</span></div>
          <div>80% 区间<b class="num">${e[0].toFixed(0)}–${e[4].toFixed(0)}</b><span class="faint">${fmt.pct(e[0] / x.close - 1)} / ${fmt.pct(e[4] / x.close - 1)}</span></div>
          <div>50% 区间<b class="num">${e[1].toFixed(0)}–${e[3].toFixed(0)}</b><span class="faint">四分位</span></div>
        </div>
      </div>
      <div class="shapes">${rows}</div>
      <div class="legend" style="margin-top:4px"><span>色条 = 最终概率</span><span><b class="mk"></b>模拟</span>${f.w ? '<span><s class="mk2"></s>历史同态</span>' : ''}</div>
      <p class="note">${f.match ? `今天处于同态（20 日涨幅 ${f.z20} 个标准差，门槛 −1.5），混入同态样本，权重 ${P(f.w)}，独立事件 ${f.nind} 个。` : `今天不满足同态条件（20 日涨幅 ${f.z20} 个标准差，门槛 −1.5），概率只来自模拟。`}</p>
      <div class="scroll-x"><table class="three"><thead><tr><th>三情景（阈值 ±${(th * 100).toFixed(1)}%，约 ±${(x.close * th).toFixed(0)} 点）${CRED.p3(code, H)}</th><th class="n">上涨</th><th class="n">震荡</th><th class="n">下跌</th></tr></thead><tbody>
        <tr><td>最终</td>${f.p3.map((p, i) => `<td class="n"><b class="${['up', '', 'down'][i]}">${P(p)}</b></td>`).join('')}</tr>
        <tr><td class="mut">${f.w ? '模拟 / 同态' : '模拟（同态未混入）'}</td>${f.p3.map((p, i) => `<td class="n mut">${f.w ? `${P(f.p3f[i])} / ${P(f.p3a[i])}` : P(f.p3f[i])}</td>`).join('')}</tr>
        <tr><td class="mut">历史基准（无条件）</td>${f.bt.freq3.map(p => `<td class="n faint">${P(p)}</td>`).join('')}</tr>
      </tbody></table></div>`;
  }

  function touchName(code, n, level) {
    if (/^Z\d/.test(n)) {
      const t = TK && TK.idx[code], zs = t ? [...t.levels.up, ...t.levels.dn] : [], z = zs.find(z => Math.abs(z.mid - level) < 0.01);
      return z ? `${z.side}区（${z.src.map(s => s.replace(/ \d\d\/\d\d\/\d\d$/, '')).filter((s, i, a) => a.indexOf(s) === i).slice(0, 3).join('、')}）` : '合流价位';
    }
    return { '失效位': '失效位（近 60 日低点）' }[n] || n;
  }
  const DYN = { '需MA5': '收盘站上 MA5', '需MA10': '收盘站上 MA10', '需MA20': '收盘站上 MA20', '需金叉': '日线 MACD 金叉' };
  function touchTable(code) {
    const a = FC.idx[code]['5'].touch, b = FC.idx[code]['20'].touch, x = IDX[code].x;
    const p20 = n => { const t = b.find(t => t.name === n); return t ? t.p : null; };
    const bar = (p, col) => p == null ? '—' : `<span class="pbar"><i style="width:${(p * 100).toFixed(0)}%;background:${col}"></i></span><span class="num">${P(p)}</span>`;
    const vf = TK && TK.vol_factor ? TK.vol_factor.f : null;
    const dyn = a.filter(t => t.dyn).map(t => { const v = t.pv != null;
      return `<tr><td>${v ? '<b>放量</b>站上 MA10' : DYN[t.name] || t.name}${t.name === '需MA10' ? ' ' + CRED.dyn(v ? 'ma10v' : 'ma10') : t.name === '需金叉' ? ' ' + CRED.dyn('macd') : ''}${v ? `<br><span class="faint">不计量能 ${P(t.p)} × 系数 ${vf.toFixed(2)}</span>` : ''}</td><td class="n num">${fmt.pt(t.level)}<br><span class="faint">明日所需</span></td><td class="n num ${sgn(t.dist)}">${fmt.pct(t.dist)}</td><td class="n">${bar(v ? t.pv : t.p, 'var(--ok)')}</td><td class="n">${bar(p20(t.name), 'var(--ok)')}${v ? '<br><span class="faint">未计量能</span>' : ''}</td></tr>`; }).join('');
    const raw = a.filter(t => !t.dyn).map(t => ({ ...t, p20: p20(t.name), name: touchName(code, t.name, t.level) })).sort((u, v) => v.level - u.level);
    const rows = [];
    raw.forEach(t => { const last = rows[rows.length - 1];
      if (last && Math.abs(last.level / t.level - 1) < 0.0005) { if (!last.name.split(' · ').includes(t.name)) last.name += ' · ' + t.name; }
      else rows.push({ ...t }); });
    let html = '', placed = false;
    const piv = (k => k < 0 ? rows.length : k)(rows.findIndex(t => t.level < x.close));
    const keep = (t, k) => (k >= piv - 4 && k < piv + 4) || /失效位/.test(t.name), nHide = rows.filter((t, k) => !keep(t, k)).length;
    rows.forEach((t, k) => {
      if (!placed && t.level < x.close) { html += `<tr class="nowrow"><td>今日收盘</td><td class="n num">${fmt.pt(x.close)}</td><td class="n">—</td><td class="n">—</td><td class="n">—</td></tr>`; placed = true; }
      const col = t.dist > 0 ? 'var(--up)' : 'var(--down)';
      html += `<tr class="${keep(t, k) ? '' : 'xrow'}"><td>${t.dist > 0 ? '站上' : '跌破'} ${t.name}</td><td class="n num">${fmt.pt(t.level)}</td><td class="n num ${sgn(t.dist)}">${fmt.pct(t.dist)}</td><td class="n">${bar(t.p, col)}</td><td class="n">${bar(t.p20, col)}</td></tr>`;
    });
    if (nHide) html += `<tr class="grp"><td colspan="5"><button class="linkbtn" data-trows>${st.allRows ? '只看现价附近 8 档' : `显示全部 ${rows.length} 档（另有 ${nHide} 档离现价较远）`}</button></td></tr>`;
    return `<div class="scroll-x"><table class="ttouch${st.allRows ? '' : ' collapsed'}" style="min-width:560px"><thead><tr><th>条件（按收盘价）</th><th class="n">价位</th><th class="n">距离</th><th class="n">1 周内</th><th class="n">1 月内</th></tr></thead><tbody>
      ${dyn ? `<tr class="grp"><td colspan="5">移动价位：均线与 MACD 每天在变，在每条模拟路径上逐日重算。${vf ? `「放量站上 MA10」= 站上概率 × 量能系数 ${vf.toFixed(2)}（历史上收盘在 MA10 下方时，5 日内站上的样本里有 ${P(vf)} 是放量站上）；MA5 / MA20 未计量能` : '量能条件未计入，是上限'}</td></tr>${dyn}` : ''}
      <tr class="grp"><td colspan="5">固定价位：结构价位、失效位、整数关口</td></tr>${html}</tbody></table></div>`;
  }

  const CODES = ['000001', '000688'];
  function drawTouch() {
    $('#touchbox').innerHTML = CODES.map(c => `<div class="idxblk"><div class="h4row idxh"><span class="idot" style="background:var(${c === '000001' ? '--c-sh' : '--c-kc'})"></span><h3 class="h4">${IDX[c].name}</h3>${CRED.touch(c)}</div>${touchTable(c)}</div>`).join('');
    document.querySelectorAll('#touchbox [data-trows]').forEach(tb => tb.addEventListener('click', () => { st.allRows = !st.allRows; drawTouch(); }));
  }
  function drawPath() {
    document.querySelectorAll('[data-fh]').forEach(b => b.setAttribute('aria-pressed', b.dataset.fh === st.H));
    CODES.forEach(c => { fan(c, st.H); const sd = $('#pathside-' + c); sd.innerHTML = pathSide(c, st.H);
      const tb = sd.querySelector('.scroll-x'), lo = $('#pathlow-' + c); if (tb && lo) { lo.innerHTML = ''; lo.appendChild(tb); } });
    drawTouch();
  }

  // ---------- 主线：动量强度排序（2026-12-09a 起）；历史上涨概率、平均涨幅作为画像 ----------
  function themeItems(H) {
    const T = FC.themes, h = FC.themes3.h[H];
    const VS = FC.themes3.vol ? FC.themes3.vol.surge : [];
    const M = T.meta || [];
    const items = T.names.map((n, k) => ({ k, n, g: T.grps[k], code: (T.codes || [])[k], meta: M[k] || {}, p: h.p[k], m: h.m[k], upm: h.upm[k], sp: h.se_p[k], sm: h.se_m[k], ni: h.nind[k], sc: h.score[k], mom: (h.mom || [])[k], r20: T.R20[k], r60: T.R60[k], r5: T.R5[k], rank: T.strank[k], spk: T.spark[k], vr: VS[k] }))
      .filter(i => i.p != null && i.sc != null).sort((a, b) => b.sc - a.sc);
    // 第二档（日收益相关 0.94–0.975）：同组都参与排名，但候选里只显示得分最高的一个，其余标「同组」
    const cnt = {}; items.forEach(i => { const c = i.meta.cluster; if (c && i.meta.tier >= 1) cnt[c] = (cnt[c] || 0) + 1; });
    const lead = {};
    items.forEach(i => { const c = i.meta.cluster; if (!c || !(cnt[c] > 1)) return; if (lead[c]) i.dup = lead[c]; else lead[c] = i.n; });
    return items;
  }
  function tag(i, h) {
    if (i.sc >= 80 && i.dup) return ['同组', 'neutral'];
    return i.sc >= 80 ? ['主线候选', 'ok'] : i.sc >= 60 ? ['次选', 'pos2'] : i.sc < 20 ? ['弱势', 'warn'] : ['中性', 'neutral'];
  }
  function themeName(i) {
    const m = i.meta, chips = [];
    if (m.bf > 0) chips.push(`<span class="chip warn cred" title="发布日 ${m.publish || '—'} 之前的历史是回溯计算的（事后挑成分股，往往偏好），这部分样本在收缩权重里按 0.5 计">含回溯 ${Math.round(m.bf * 100)}%</span>`);
    if (m.tr) chips.push('<span class="chip info cred" title="全收益指数，含分红再投资">全收益</span>');
    if (m.nodiv) chips.push(`<span class="chip neutral cred" title="${m.nodiv}">不含分红</span>`);
    const ex = m.etf ? `执行：${m.etf.name || ''} ${m.etf.code}${m.etf.te != null ? `（跟踪误差 ${m.etf.te}%）` : ''}` : '无合适 ETF';
    return `<b>${i.n}</b> <span class="faint">${i.g}</span>${chips.length ? ' ' + chips.join(' ') : ''}
      <div class="tsub">${i.code || ''}${m.src_code && m.src_code !== i.code ? ` → ${m.src_code}` : ''} · ${ex}${m.members && m.members.length ? ` · 已合并：${m.members.join('、')}` : ''}${i.dup ? ` · 与${i.dup}同组` : ''}</div>`;
  }
  function themeScatter(H) {
    const h = FC.themes3.h[H], items = themeItems(H);
    const W = V.width($('#themeplot'), 720), narrow = W < 560;
    const Hh = narrow ? 340 : 420, pl = 58, pr = 14, top = 18, bot = 40;
    const pts = items.filter(i => i.r20 != null && i.r60 != null), xs = pts.map(i => i.r20), ys = pts.map(i => i.r60);
    const med = a => { const b = a.slice().sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; }, mx0 = med(xs), my0 = med(ys);
    let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const px = (x1 - x0) * .12, py = (y1 - y0) * .12; x0 -= px; x1 += px; y0 -= py; y1 += py;
    const X = v => pl + (v - x0) / (x1 - x0) * (W - pl - pr), Y = v => top + (y1 - v) / (y1 - y0) * (Hh - top - bot);
    let g = `<rect x="${X(mx0)}" y="${top}" width="${W - pr - X(mx0)}" height="${Y(my0) - top}" fill="var(--up)" opacity=".07"/>`;
    const nice = (lo, hi, n) => { const raw = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 2.5, 5, 10].map(m => m * mag).find(t => t >= raw); const out = []; for (let t = Math.ceil(lo / st) * st; t <= hi + 1e-12; t += st) out.push(t); return out; };
    nice(x0, x1, 5).forEach(t => g += `<line x1="${X(t)}" x2="${X(t)}" y1="${top}" y2="${Hh - bot}" stroke="var(--line)"/><text x="${X(t)}" y="${Hh - bot + 15}" text-anchor="middle" font-size="11" fill="var(--faint)">${(t * 100).toFixed(0)}%</text>`);
    nice(y0, y1, 5).forEach(t => g += `<line x1="${pl}" x2="${W - pr}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--line)"/><text x="${pl - 6}" y="${Y(t) + 4}" text-anchor="end" font-size="11" fill="var(--faint)">${Math.abs(t) < 1e-9 ? '0' : `${t > 0 ? '+' : ''}${(t * 100).toFixed(1)}`}%</text>`);
    g += `<line x1="${X(mx0)}" x2="${X(mx0)}" y1="${top}" y2="${Hh - bot}" stroke="var(--muted)" stroke-dasharray="4 3"/><line x1="${pl}" x2="${W - pr}" y1="${Y(my0)}" y2="${Y(my0)}" stroke="var(--muted)" stroke-dasharray="4 3"/>`;
    g += `<text x="${W - pr - 4}" y="${top + 15}" text-anchor="end" font-size="12" font-weight="800" fill="var(--up)">${narrow ? '中期、短期都强' : '20 日、60 日都强于全池中位'}</text>`;
    g += `<text x="${(pl + W - pr) / 2}" y="${Hh - 6}" text-anchor="middle" font-size="11.5" fill="var(--muted)">近 20 日涨跌 →（虚线 = 全池中位 ${(mx0 * 100).toFixed(1)}%）</text>`;
    g += `<text x="12" y="${(top + Hh - bot) / 2}" font-size="11.5" fill="var(--muted)" transform="rotate(-90 12 ${(top + Hh - bot) / 2})" text-anchor="middle">近 60 日涨跌 →（中位 ${(my0 * 100).toFixed(1)}%）</text>`;
    const show = new Set(pts.slice(0, narrow ? 5 : 7).map(i => i.n).concat(pts.slice(-2).map(i => i.n)));
    const labs = [];
    pts.slice().reverse().forEach(i => { const [lb, tn] = tag(i, h); const c = { ok: 'var(--pos)', pos2: 'var(--pos2)', info: 'var(--info)', warn: 'var(--cau)' }[tn] || 'var(--faint)';
      g += `<g><title>${i.n}（${i.g}）近 20 日 ${fmt.pct(i.r20)} · 近 60 日 ${fmt.pct(i.r60)} · 动量得分 ${i.sc.toFixed(0)}（${lb}）</title><circle cx="${X(i.r20)}" cy="${Y(i.r60)}" r="13" fill="transparent"/><circle cx="${X(i.r20)}" cy="${Y(i.r60)}" r="${show.has(i.n) ? 6.5 : 5}" fill="${c}" stroke="var(--surface)" stroke-width="2"/></g>`;
      if (show.has(i.n)) labs.push({ n: i.n, x: X(i.r20), y: Y(i.r60) }); });
    // 标签避让：先放右侧，与已放标签重叠则依次试左侧、上方、下方
    const placed = [], tw = s => [...s].reduce((w, ch) => w + (/[\u4e00-\u9fff]/.test(ch) ? 12.5 : 7), 0);
    labs.sort((a, b) => a.y - b.y).forEach(l => {
      const w = tw(l.n), cands = [[l.x + 9, l.y + 4, 'start'], [l.x - 9, l.y + 4, 'end'], [l.x, l.y - 10, 'middle'], [l.x, l.y + 18, 'middle']];
      const box = ([x, y, a]) => { const x0 = a === 'start' ? x : a === 'end' ? x - w : x - w / 2; return [x0, y - 11, x0 + w, y + 2]; };
      const hit = b => placed.some(p => !(b[2] < p[0] || b[0] > p[2] || b[3] < p[1] || b[1] > p[3])) || b[0] < pl || b[2] > W - pr + 4;
      const c = cands.find(c => !hit(box(c))) || cands[0]; placed.push(box(c));
      g += `<text x="${c[0]}" y="${c[1]}" text-anchor="${c[2]}" font-size="12" font-weight="700" fill="var(--ink)" paint-order="stroke" stroke="var(--surface)" stroke-width="3.5">${l.n}</text>`; });
    return `<svg width="${W}" height="${Hh}" viewBox="0 0 ${W} ${Hh}" style="display:block" role="img" aria-label="主题指数近 20 日与近 60 日涨跌象限图，颜色为动量排序标签">${g}</svg>`;
  }
  function themeTable(H) {
    const h = FC.themes3.h[H], items = themeItems(H), hasV = !!FC.themes3.vol;
    const spark = s => { const mn = Math.min(...s), mx = Math.max(...s); const pts = s.map((v, i) => `${(i / (s.length - 1) * 80).toFixed(1)},${(2 + (mx - v) / (mx - mn || 1) * 20).toFixed(1)}`).join(' ');
      return `<svg viewBox="0 0 80 24" width="80" height="24" aria-hidden="true"><polyline fill="none" stroke="${s[s.length - 1] >= s[0] ? 'var(--up)' : 'var(--down)'}" stroke-width="1.4" points="${pts}"/></svg>`; };
    const pmax = Math.max(...items.map(i => i.p)), mmax = Math.max(...items.map(i => Math.abs(i.m)));
    const row = (i, j) => { const [lb, tn] = tag(i, h);
      return `<tr><td class="n faint">${j + 1}</td><td style="min-width:220px">${themeName(i)}</td>
        <td style="white-space:nowrap"><span class="scbar"><i style="width:${i.sc}%"></i></span><b class="tnum">${i.sc.toFixed(0)}</b></td>
        <td class="n"><span class="hb"><i style="width:${(i.p / pmax * 100).toFixed(0)}%;background:${i.p > h.pool_p ? 'var(--up)' : 'var(--faint)'}"></i></span><b class="tnum">${P1(i.p)}</b><small class="faint"> ±${(i.sp * 100).toFixed(1)}</small></td>
        <td class="n"><span class="hb"><i style="width:${(Math.abs(i.m) / mmax * 100).toFixed(0)}%;background:${i.m > h.pool_m ? 'var(--up)' : 'var(--faint)'}"></i></span><b class="tnum ${sgn(i.m)}">${fmt.pct(i.m)}</b><small class="faint"> ±${(i.sm * 100).toFixed(2)}</small></td>
        <td class="n num">${fmt.pct(i.upm)}</td>
        <td>${spark(i.spk)}</td><td class="n num ${sgn(i.r20)}">${fmt.pct(i.r20)}</td>${hasV ? `<td class="n num">${i.vr == null ? '—' : `<b class="${i.vr >= 1.3 ? 'up' : i.vr <= 0.75 ? 'down' : ''}">${i.vr.toFixed(2)}×</b>`}</td>` : ''}<td class="n num">${i.rank}${i.rank <= 10 ? ' <span class="chip ok" style="padding:0 6px">在榜</span>' : ''}</td>${VAL.themeCell(i.k)}
        <td><span class="chip ${tn}">${lb}</span></td></tr>`; };
    const head = `<thead><tr><th class="n">#</th><th>主线（中证主题指数）</th><th>动量得分</th><th class="n">历史上涨概率</th><th class="n">历史平均涨幅</th><th class="n">上涨时均涨</th><th>近 60 日</th><th class="n">近 20 日</th>${hasV ? '<th class="n" title="近 5 日成交额 ÷ 近 60 日日均；只作描述，回测里不改善排序">成交额<br>5日/60日</th>' : ''}<th class="n">当下强度</th>${VAL.themeHead()}<th>判断</th></tr></thead>`;
    return `<div class="scroll-x"><table class="ttab" style="min-width:1180px">${head}<tbody>${items.slice(0, 10).map(row).join('')}</tbody></table></div>
      <details class="more"><summary>其余 ${items.length - 10} 个主题指数</summary><div class="scroll-x"><table class="ttab" style="min-width:1180px">${head}<tbody>${items.slice(10).map((i, j) => row(i, j + 10)).join('')}</tbody></table></div></details>`;
  }
  function methodCompare(H) {
    const b = FC.themes3.h[H].bt;
    const rows0 = { main: '动量强度', hist: '历史上涨概率 + 平均涨幅', mom: '动量强度', net: '进前十 − 进后十', vol: '成交额放大', momvol: '动量与放量' };
    const rows = [['main', '动量强度：0.2×5 日 + 0.4×20 日 + 0.4×60 日涨幅（当前采用）'], ['hist', '历史上涨概率 + 平均涨幅（2026-12-08 以前采用）'], ['net', '进前十 − 进后十（更早一版）'], ['vol', '成交额放大（近 5 日 ÷ 近 60 日）'], ['momvol', '20 日动量与成交额放大的排名平均']].filter(([k]) => b[k]).map(([k, n]) => { const x = b[k];
      return `<tr${k === 'main' ? ' class="nowrow"' : ''}><td>${n}</td><td class="n num"><span class="bullet"><i style="width:${(x.win * 100).toFixed(0)}%;background:${x.win > x.win_all ? 'var(--up)' : 'var(--faint)'}"></i><s style="left:${(x.win_all * 100).toFixed(0)}%"></s></span>${P1(x.win)}</td>
        <td class="n num ${sgn(x.ex)}">${fmt.pct(x.ex)}</td><td class="n num">${x.t.toFixed(2)}</td><td>${Math.abs(x.t) >= 2 ? '<span class="chip ok">显著</span>' : '<span class="chip neutral">不显著</span>'}</td></tr>`; }).join('');
    const x = b.main;
    return `<div class="scroll-x"><table style="min-width:560px"><thead><tr><th>排序方法（每天取前 5 名）</th><th class="n">前 5 名上涨比例<br><span class="faint">竖线 = 全池 ${P1(x.win_all)}</span></th><th class="n">相对全池超额</th><th class="n">t 值</th><th>结论</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="note">滚动外样本 ${x.days} 个交易日（独立约 ${x.indep} 期）。当前方法的上涨比例比全池${x.win >= x.win_all ? '高' : '低'} ${Math.abs((x.win - x.win_all) * 100).toFixed(1)} 个百分点，超额 t 值 ${x.t.toFixed(2)}；${(() => { const best = Object.entries(b).sort((p, q) => q[1].t - p[1].t)[0]; return best[0] === 'main' ? '在几种方法里 t 值最高' : `t 值最高的是「${rows0[best[0]] || best[0]}」（${best[1].t.toFixed(2)}）`; })()}。所有方法的 t 值都不到 2，统计上都还不能确认有效，排序只作参考。</p>${switchCmp(H)}`;
  }
  // 切换前后对比：ETF 版（37 只）vs 指数版，同一套滚动外样本、同一区间
  function switchCmp(H) {
    const sw = FC.themes.switch; if (!sw) return '';
    const e = sw.etf[H], i = sw.idx_same[H], a = sw.idx_all[H]; if (!e || !i) return '';
    const r = (n, x) => `<tr><td>${n}</td><td class="n num">${P1(x.win)} <span class="faint">vs ${P1(x.win_all)}</span></td><td class="n num ${sgn(x.ex)}">${fmt.pct(x.ex)}</td><td class="n num">${x.t.toFixed(2)}</td><td class="n num">${x.indep}</td></tr>`;
    return `<h4 class="h4" style="margin-top:14px">指数版与切换前的 ETF 版对比（${H === '5' ? '1 周' : '1 个月'}）</h4>
      <div class="scroll-x"><table style="min-width:560px"><thead><tr><th>版本</th><th class="n">前 5 上涨比例 vs 全池</th><th class="n">超额</th><th class="n">t 值</th><th class="n">独立样本</th></tr></thead><tbody>
      ${r(`ETF 版 · 37 只（${e.from} 起）`, e)}${r(`指数版 · ${i.K} 个（同区间）`, i)}${r(`指数版 · ${a.K} 个（${a.from} 起，全样本）`, a)}</tbody></table></div>
      <p class="note">${sw.note}</p>`;
  }
  function mktStrip() {
    const m = FC.themes3.mkt; if (!m) return '';
    const n = m.now, ts = m.tests, sig = ts.filter(t => t.sig).length, pc = x => x == null ? '—' : P(x);
    const mx = ts.map(t => ({ t, dd: Math.abs(t.rho_dd) > Math.abs(t.rho_ret) })).sort((a, b) => Math.max(Math.abs(b.t.rho_ret), Math.abs(b.t.rho_dd)) - Math.max(Math.abs(a.t.rho_ret), Math.abs(a.t.rho_dd)))[0];
    const mxTxt = mx ? `相关最强的一组是${mx.t.k}与${IDX[mx.t.code].name}未来 ${mx.t.H} 日${mx.dd ? '最大回撤' : '涨跌'}，ρ = ${(mx.dd ? mx.t.rho_dd : mx.t.rho_ret).toFixed(2)}，门槛 ±${mx.t.thr.toFixed(2)}` : '';
    const kpi = (k, v, s) => `<div><span>${k}</span><b>${v}</b><small>${s}</small></div>`;
    return `<div class="h4row" style="margin-top:14px"><h4 class="h4">题材面</h4><span class="sub">${m.start} 以来的历史分位；与大盘未来涨跌的关系见下方说明</span>${sig ? `<span class="chip ok">${sig} 组显著</span>` : '<span class="chip warn">无预测力</span>'}</div>
      <div class="lkpi">${kpi('站上 MA20', `${n.n_above} / ${n.n_valid}`, `历史 ${pc(n.above_pct)} 分位`)}${kpi('分化度', (n.disp * 100).toFixed(1) + '%', `20 日涨幅截面标准差 · ${pc(n.disp_pct)} 分位`)}${n.heat == null ? '' : kpi('成交热度', n.heat.toFixed(2) + '×', `全池近 5 日 ÷ 近 60 日 · ${pc(n.heat_pct)} 分位`)}</div>
      <p class="note">三项与上证、科创50 未来 5 / 20 日涨跌和最大回撤做了 ${ts.length} 组检验（非重叠样本 Spearman 相关），${sig ? `${sig} 组超过显著门槛` : '没有一组超过显著门槛'}（${mxTxt}）。${sig ? '显著的组数接近随机预期时仍不采用。' : ''}所以只作描述，不进风险分。</p>`;
  }
  function drawThemes() {
    document.querySelectorAll('[data-th]').forEach(b => b.setAttribute('aria-pressed', b.dataset.th === st.tH));
    const H = st.tH, items = themeItems(H), h = FC.themes3.h[H];
    const cand = items.filter(i => tag(i, h)[0] === '主线候选');
    $('#themeplot').innerHTML = themeScatter(H);
    $('#themeside').innerHTML = `<b style="color:var(--ink);font-size:14px">${H === '5' ? '未来 1 周' : '未来 1 个月'} · 主线候选 ${cand.length} 个</b>
      <ol class="toplist">${items.filter(i => !i.dup).slice(0, 5).map(i => `<li><b>${i.n}</b><span>20 日 ${fmt.pct(i.r20)} · 60 日 ${fmt.pct(i.r60)}</span></li>`).join('')}</ol>
      <div class="note">动量得分 = 0.2×5 日 + 0.4×20 日 + 0.4×60 日涨幅在全池里的排名百分位（0–100）；≥ 80 为主线候选，60–80 次选，&lt; 20 弱势。高度相关的同组指数只列得分最高的一个。两个周期用同一个排序。表里的历史上涨概率、平均涨幅是赛道画像，不参与排序。</div>`;
    $('#themebox').innerHTML = themeTable(H);
    $('#themecmp').innerHTML = methodCompare(H);
  }

  // ---------- 汇总与校验 ----------
  function summaryCards() {
    return '<div class="fgrid">' + [['000001', '5'], ['000001', '20'], ['000688', '5'], ['000688', '20']].map(([code, H]) => {
      const f = FC.idx[code][H], x = IDX[code].x, e = endQ(f), vd = verdict(f);
      const bars = ['上涨', '震荡', '下跌'].map((k, i) => `<div style="flex:${f.p3[i]};background:${['var(--up)', 'var(--faint)', 'var(--down)'][i]}" title="${k} ${P(f.p3[i])}">${f.p3[i] > .2 ? k + ' ' + P(f.p3[i]) : ''}</div>`).join('');
      return `<article class="fcard"><div class="fc-t"><b>${IDX[code].name}</b><span class="faint">${H === '5' ? '未来 1 周' : '未来 1 个月'} · 至 ${md(FC.dates[f.H - 1])}</span></div>
        ${V.miniFan({ hist: x.c.slice(H === '5' ? -15 : -30), q: f.q.map(r => r.slice(0, f.H)), rep: shapeOK(f) ? f.rep.slice(0, f.H) : f.q[2].slice(0, f.H), color: shapeOK(f) ? SHAPE_TONE[vd.i] : 'var(--info)', now: x.close })}
        <div class="fc-b">${shapeOK(f) ? `<span class="chip" style="background:color-mix(in oklab, ${SHAPE_TONE[vd.i]} 14%, var(--surface));color:${SHAPE_TONE[vd.i]}">${SHAPES[vd.i]} ${P(vd.p)}</span>` : '<span class="chip neutral">不判断形态</span>'}${CRED.shape(code, H)}${vd.close ? '<span class="faint">方向不明</span>' : ''}</div>
        <div class="fc-r"><span>80% 区间 ${CRED.band(code, H)}</span><b class="tnum">${e[0].toFixed(0)}–${e[4].toFixed(0)}</b></div>
        <div class="fc-r"><span>中枢</span><b class="tnum">${fmt.pt(e[2])} <small class="${sgn(e[2] - x.close)}">${fmt.pct(e[2] / x.close - 1)}</small></b></div>
        <div class="fc-r"><span>上涨 / 震荡 / 下跌 ${CRED.p3(code, H)}</span></div>
        <div class="tri">${bars}</div>
        ${(() => { const ov = OV(code, H); if (!ov) return '<div class="fc-r"><span>结构修正</span><b class="faint" style="font-weight:500">无生效信号，同模型</b></div>';
          return `<div class="fc-r"><span>结构修正 · ${ov.sig} ${CRED.ov()}</span><b class="tnum"><span class="up">${P(ov.p3[0])}</span> / ${P(ov.p3[1])} / <span class="down">${P(ov.p3[2])}</span></b></div>`; })()}</article>`;
    }).join('') + '</div>';
  }

  function summaryTable() {
    const rows = [];
    for (const code of ['000001', '000688']) for (const H of ['5', '20']) {
      const f = FC.idx[code][H], e = endQ(f), vd = verdict(f), x = IDX[code].x;
      rows.push(`<tr><td><b>${IDX[code].name}</b></td><td>${H === '5' ? '1 周' : '1 个月'}<br><span class="faint num">至 ${md(FC.dates[f.H - 1])}</span></td>
        <td>${shapeOK(f) ? `<span style="color:${SHAPE_TONE[vd.i]};font-weight:600">${SHAPES[vd.i]}</span> <span class="num">${P(vd.p)}</span>${vd.close ? '<br><span class="faint" style="font-size:11.5px">方向不明</span>' : ''}` : '<span class="faint">无优势，不判断</span>'}</td>
        <td class="n num">${fmt.pt(e[2])}<br><span class="${sgn(e[2] - x.close)}" style="font-size:11.5px">${fmt.pct(e[2] / x.close - 1)}</span></td>
        <td class="n num">${e[0].toFixed(0)} – ${e[4].toFixed(0)}</td>
        <td class="n num"><span class="up">${P(f.p3[0])}</span> / ${P(f.p3[1])} / <span class="down">${P(f.p3[2])}</span></td>
        <td class="n num">${(() => { const ov = OV(code, H); return ov ? `<span class="up">${P(ov.p3[0])}</span> / ${P(ov.p3[1])} / <span class="down">${P(ov.p3[2])}</span><br><span class="faint" style="font-size:11.5px">${ov.sig} · w ${ov.w.toFixed(2)}</span>` : '<span class="faint">同模型</span>'; })()}</td></tr>`);
    }
    return `<div class="scroll-x"><table style="min-width:760px"><thead><tr><th>指数</th><th>周期</th><th>最可能路径</th><th class="n">中枢</th><th class="n">80% 区间</th><th class="n">上涨 / 震荡 / 下跌</th><th class="n">结构修正后</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  }

  function validSummary() {
    const pairs = [['000001', '5'], ['000001', '20'], ['000688', '5'], ['000688', '20']], se = n => 1.96 * Math.sqrt(0.8 * 0.2 / n);
    const nm = (c, H) => `${c === '000001' ? '上证' : '科创50'} ${H === '5' ? '1 周' : '1 月'}`, bt = (c, H) => FC.idx[c][H].bt;
    const grid = items => `<div class="vg">${items.map(([k, v]) => `<span>${k}</span><b>${v}</b>`).join('')}</div>`;
    const chip = (cls, t) => `<span class="chip ${cls}">${t}</span>`;
    const band = pairs.filter(([c, H]) => Math.abs(bt(c, H).hit80 - 0.8) <= se(bt(c, H).indep)).length;
    const shp = pairs.map(([c, H]) => bt(c, H).shape_hit - bt(c, H).shape_base), shpN = shp.filter(d => d >= 0.05).length;
    const p3N = pairs.filter(([c, H]) => bt(c, H).bss >= 0.02).length;
    const touchN = ['000001', '000688'].filter(c => bt(c, '5').touch_brier < bt(c, '5').touch_brier0).length;
    const rows = [
      ['80% 区间', grid(pairs.map(([c, H]) => [nm(c, H), P1(bt(c, H).hit80)])), band === 4 ? chip('ok', '4 / 4 已校准') : chip('warn', `${band} / 4 已校准`), '可以直接用'],
      ['固定价位触及（1 周）', grid(['000001', '000688'].map(c => [IDX[c].name, `Brier ${bt(c, '5').touch_brier.toFixed(3)}（基准 ${bt(c, '5').touch_brier0.toFixed(3)}）`])), touchN === 2 ? chip('ok', '已验证') : chip('warn', `${touchN} / 2 已验证`), '可以直接用'],
    ];
    if (TK && TK.dyn_val) { const d = TK.dyn_val.all;
      rows.push(['移动价位触及（1 周）', grid([['放量站上 MA10', `预测 ${P(d.ma10v.pred)} → 实际 ${P(d.ma10v.act)}`], ['MACD 金叉', `BSS ${d.macd.bss >= 0 ? '+' : ''}${d.macd.bss.toFixed(3)}`]]), `${CRED.dyn('ma10v')} ${CRED.dyn('macd')}`.replace(/chip cred/g, 'chip'), 'MA10 平均概率准、区分度弱；MACD 可用']); }
    rows.push(['最可能形态', grid(pairs.map(([c, H]) => [nm(c, H), `${P1(bt(c, H).shape_hit)}（基准 ${P1(bt(c, H).shape_base)}）`])), shpN ? chip('neutral', `${shpN} / 4 有信息`) : chip('warn', '无优势'), shpN ? `${pairs.filter((p, k) => shp[k] >= 0.05).map(([c, H]) => nm(c, H)).join('、')} 有一点信息，其余只作参考` : '只作参考']);
    rows.push(['三情景方向', grid(pairs.map(([c, H]) => [nm(c, H), `BSS ${bt(c, H).bss >= 0 ? '+' : ''}${bt(c, H).bss.toFixed(3)}`])), p3N ? chip('neutral', `${p3N} / 4 有优势`) : chip('warn', '无优势'), '只作参考']);
    if (TK && TK.stage_cond) { const o = TK.stage_cond;
      rows.push(['阶段条件概率', grid([['1 周', `BSS ${o['5'].oos.all.bss.toFixed(3)}`], ['1 月', `BSS ${o['20'].oos.all.bss.toFixed(3)}`]]), CRED.stage('5').replace('chip cred', 'chip'), '只用来控制节奏']); }
    rows.push(['主线排序（前 5 名）', grid(['5', '20'].map(H => [H === '5' ? '1 周' : '1 月', `超额 ${fmt.pct(FC.themes3.h[H].bt.main.ex)}（t ${FC.themes3.h[H].bt.main.t.toFixed(2)}）`])), ['5', '20'].some(H => Math.abs(FC.themes3.h[H].bt.main.t) >= 2) ? chip('ok', '显著') : chip('neutral', '不显著'), '同等条件下排先后']);
    const L = FC.ledger || { idx: [] }, VER = FC.model_ver || 'v1', nDone = (L.idx || []).filter(e => e.status === '已结算' && (e.ver || 'v1') === VER).length;
    rows.push(['当期台账', grid([['已结算', `${nDone} 条（模型 ${VER}）`]]), chip('neutral', nDone < 20 ? '积累中' : '可比较'), nDone < 20 ? '满 20 条后再比较模型与修正层' : '见下方台账']);
    return `<div class="scroll-x"><table style="min-width:640px"><thead><tr><th>预测项</th><th>外样本结果</th><th>结论</th><th>怎么用</th></tr></thead><tbody>
      ${rows.map(([k, v, c, u]) => `<tr><th scope="row">${k}</th><td>${v}</td><td>${c}</td><td class="note ink">${u}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function validTable() {
    const r = [], se = n => 1.96 * Math.sqrt(0.8 * 0.2 / n), nm = (code, H) => `${IDX[code].name} ${H === '5' ? '1 周' : '1 月'}`;
    const grp = t => r.push(`<tr class="grp"><td colspan="4">${t}</td></tr>`);
    const pairs = [['000001', '5'], ['000001', '20'], ['000688', '5'], ['000688', '20']];
    grp('80% 区间：到期收盘落在区间内');
    pairs.forEach(([code, H]) => { const b = FC.idx[code][H].bt, ok = Math.abs(b.hit80 - 0.8) <= se(b.indep);
      r.push(`<tr><td>${nm(code, H)}</td><td class="n num"><span class="bullet" title="目标 80%"><i style="width:${(b.hit80 * 100).toFixed(1)}%"></i><s></s></span>${P1(b.hit80)}<br><span class="faint">误差范围 ±${(se(b.indep) * 100).toFixed(1)} 个百分点</span></td><td class="n num">${b.n} / ${b.indep}</td><td>${CRED.band(code, H)} <span class="faint">下沿外 ${P1(b.miss_lo)} · 上沿外 ${P1(b.miss_hi)}（各目标 10%）${b.wf_lo != null ? `；走步检验 ${P1(b.wf_lo)} / ${P1(b.wf_hi)}` : ''}；页面区间已按 ×${b.kfac.toFixed(2)} 缩放</span></td></tr>`); });
    grp('固定价位触及概率（1 周，±1% 至 ±6% 十档价位）');
    ['000001', '000688'].forEach(code => { const b = FC.idx[code]['5'].bt; if (b.touch_brier == null) return;
      r.push(`<tr><td>${IDX[code].name}</td><td class="n num">Brier ${b.touch_brier.toFixed(3)}<br><span class="faint">常数基准 ${b.touch_brier0.toFixed(3)}</span></td><td class="n num">${b.touch_n} 个预测</td><td>${CRED.touch(code)} <span class="faint">预测 → 实际：${(b.touch_rel || []).map(([p, o]) => `${P(p)}→${P(o)}`).join('，')}</span></td></tr>`); });
    grp('最可能形态：概率最高的形态是否真的发生');
    pairs.forEach(([code, H]) => { const b = FC.idx[code][H].bt;
      r.push(`<tr><td>${nm(code, H)}</td><td class="n num">命中 ${P1(b.shape_hit)}<br><span class="faint">基准 ${P1(b.shape_base)}</span></td><td class="n num">${b.n} / ${b.indep}</td><td>${CRED.shape(code, H)} <span class="faint">基准 = 猜此前最常见的形态</span></td></tr>`); });
    grp('三情景方向（上涨 / 震荡 / 下跌）');
    pairs.forEach(([code, H]) => { const b = FC.idx[code][H].bt;
      r.push(`<tr><td>${nm(code, H)}</td><td class="n num">BSS ${b.bss >= 0 ? '+' : ''}${b.bss.toFixed(3)}</td><td class="n num">${b.n} / ${b.indep}</td><td>${CRED.p3(code, H)} <span class="faint">BSS = 相对历史频率的改进，0 为没有改进</span></td></tr>`); });
    if (TK && TK.dyn_val) {
      const dv = TK.dyn_val.all, row = (k, nm2, note) => { const v = dv[k];
        return `<tr><td>${nm2}</td><td class="n num">预测 ${P(v.pred)} → 实际 ${P(v.act)}<br><span class="faint">Brier ${v.brier.toFixed(3)} / 基准 ${v.brier0.toFixed(3)}</span></td><td class="n num">${v.n} 次</td><td>${k === 'ma10_raw_vs_vol' ? '<span class="chip crit">偏高</span>' : CRED.dyn(k)} <span class="faint">${note}</span></td></tr>`; };
      grp('移动价位触及（1 周，两个指数合并；只取条件尚未满足的锚点）');
      r.push(row('ma10', '站上 MA10（不计量能）', '收盘在 MA10 下方的锚点'));
      r.push(row('ma10_raw_vs_vol', '同一概率当作「放量站上」', '10/23 版页面的口径，平均高估约 19 个百分点'));
      r.push(row('ma10v', '放量站上 MA10（× 量能系数）', '系数只用锚点前样本估计；现用口径'));
      r.push(row('macd', 'MACD 金叉', 'DIF 在 DEA 下方的锚点'));
    }
    if (TK && TK.stage_cond) {
      grp('阶段条件概率：按当前阶段的历史频率预测三情景');
      ['5', '20'].forEach(H => { const o = TK.stage_cond[H].oos;
        r.push(`<tr><td>阶段 → ${H === '5' ? '1 周' : '1 月'}三情景</td><td class="n num">BSS ${o.all.bss >= 0 ? '+' : ''}${o.all.bss.toFixed(3)}<br><span class="faint">95% 区间 ${o.all.ci[0].toFixed(3)} ~ ${o.all.ci[1].toFixed(3)}</span></td><td class="n num">${o.all.n} 个锚点</td><td>${CRED.stage(H)} <span class="faint">基准 = 不分阶段的历史频率；上证 ${o['000001'].bss.toFixed(3)}，科创50 ${o['000688'].bss.toFixed(3)}</span></td></tr>`); });
    }
    grp('主线：每天取前 5 名');
    ['5', '20'].forEach(H => { const x = FC.themes3.h[H].bt.main;
      r.push(`<tr><td>主线 ${H === '5' ? '1 周' : '1 月'}</td><td class="n num">上涨 ${P1(x.win)} vs ${P1(x.win_all)}<br>超额 ${fmt.pct(x.ex)}（t ${x.t.toFixed(2)}）</td><td class="n num">${x.days} 天 / ${x.indep}</td><td>${Math.abs(x.t) >= 2 ? '<span class="chip ok">显著</span>' : '<span class="chip neutral">不显著</span>'}</td></tr>`); });
    const L = FC.ledger || { idx: [], manual: [] }, VER = FC.model_ver || 'v1';
    const stl = k => (L.idx || []).filter(e => e.kind === k && e.status === '已结算' && (e.ver || 'v1') === VER);
    const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
    grp(`当期台账（模型 ${VER}）`);
    [['结构修正', '结构修正层 · 三情景'], ['模型', '模型 · 三情景']].forEach(([k, nm2]) => { const d = stl(k), b = avg(d.map(e => e.brier));
      r.push(`<tr><td>${nm2}</td><td class="n num">${b == null ? '—' : 'Brier ' + b.toFixed(3)}</td><td class="n num">${d.length} 条已结算</td><td>${d.length < 20 ? '<span class="chip neutral">台账积累中</span>' : '<span class="chip ok">可比较</span>'}</td></tr>`); });
    const md0 = (L.manual || []).filter(m => m.status === '已结算'), mb = avg(md0.map(m => m.brier));
    r.push(`<tr><td>人工研判 · 情景</td><td class="n num">${mb == null ? '—' : 'Brier ' + mb.toFixed(3)}</td><td class="n num">${md0.length} / ${(L.manual || []).length} 条</td><td>${md0.length < 10 ? '<span class="chip neutral">台账积累中</span>' : '<span class="chip ok">可比较</span>'}</td></tr>`);
    return `<div class="scroll-x"><table style="min-width:640px"><thead><tr><th>预测项</th><th class="n">外样本结果</th><th class="n">锚点 / 独立</th><th>结论</th></tr></thead><tbody>${r.join('')}</tbody></table></div>
      <p class="note">误差范围按独立样本数计算（95%）。1 个月的独立样本只有 60–84 个，校准结论的把握比 1 周弱。</p>`;
  }

  // ---------- 结构信号回测 ----------
  let sigCode = store.get('sigcode', '000688'), sigTab = store.get('sigtab', 'sig');
  function signalTable() {
    if (!TK) return '';
    const SH = TK.signals['000001'], KC = TK.signals['000688'], aSH = TK.idx['000001'].active, aKC = TK.idx['000688'].active;
    const verdict = x => !x || x.nind < 15 ? '<span class="chip neutral">样本不足</span>' : x.sig ? (x.z_up > 0 ? '<span class="chip ok">显著偏涨</span>' : '<span class="chip crit">显著偏跌</span>') : '<span class="chip neutral">与基准无显著差异</span>';
    const md = (a, b) => `<span class="${sgn(a.med)}">${fmt.pct(a.med)}</span> / <span class="${sgn(b.med)}">${fmt.pct(b.med)}</span>`;
    const tag = k => [k === aSH ? '上证' : '', k === aKC ? '科创50' : ''].filter(Boolean).map(n => ` <span class="chip warn" style="font-size:11px">${n}今日生效</span>`).join('');
    const row = (k, faint) => { const a = SH['5'][k], b = SH['20'][k], a2 = KC['5'][k], b2 = KC['20'][k];
      return `<tr class="${!faint && (k === aSH || k === aKC) ? 'nowrow' : ''}"><td class="${faint ? 'faint' : ''}">${faint ? '全部交易日（基准）' : k + tag(k)}</td><td class="n num${faint ? ' faint' : ''}">${a.n}${a.nind != null ? ' / ' + a.nind : ''}</td>
        <td class="n num">${P(a.up)}</td><td class="n num">${md(a, a2)}</td><td class="n num">${b ? P(b.up) : '—'}</td><td class="n num">${b && b2 ? md(b, b2) : '—'}</td><td>${faint ? '' : verdict(a)}</td></tr>`; };
    const rows = Object.keys(SH['5']).filter(k => k !== '全部交易日').map(k => row(k)).join('');
    return `<div class="scroll-x"><table style="min-width:760px"><thead><tr><th>信号（上证 + 科创50 合并统计）</th><th class="n">样本 / 独立</th><th class="n">5 日上涨比例</th><th class="n">5 日中位涨跌<br><span class="faint">上证 / 科创50</span></th><th class="n">20 日上涨比例</th><th class="n">20 日中位涨跌<br><span class="faint">上证 / 科创50</span></th><th>5 日结论</th></tr></thead><tbody>
      ${rows}${row('全部交易日', true)}</tbody></table></div>
      <p class="note">事件之后的路径先按当时 20 日波动标准化，再分别按上证、科创50 今天的波动缩放，所以上涨比例两个指数相同、中位涨跌不同。用中位数而不是平均数，避免单个极端事件（如 2024-09-24）主导。独立事件 = 两个指数合并后按日期去重，相隔不超过 N 日算同一事件。显著 = 与基准的上涨比例差超过 1.96 个标准误，且独立事件 ≥ 15。</p>`;
  }
  function ruleTable() {
    if (!TK || !TK.rules) return '';
    const row = (nm, k, code) => { const r = TK.rules[code][k]; return `<td class="n num">${fmt.pct(r.cagr)}</td><td class="n num down">${fmt.pct(r.mdd)}</td><td class="n num">${r.sharpe == null ? '—' : r.sharpe.toFixed(2)}</td>`; };
    const body = [['右侧三层（半仓 / 满仓 / MA20 离场）', 'rule'], ['同均值恒定仓位', 'const'], ['满仓持有', 'full']].map(([nm, k]) => `<tr><td>${nm}</td>${row(nm, k, '000001')}${row(nm, k, '000688')}</tr>`).join('');
    const vchip = v => v === 'better' ? '<span class="chip ok">显著跑赢恒定仓位</span>' : v === 'worse' ? '<span class="chip crit">显著跑输恒定仓位</span>' : '<span class="chip neutral">与恒定仓位差异不显著</span>';
    const f2 = x => (x >= 0 ? '+' : '') + x.toFixed(2);
    const verdict = code => { const r = TK.rules[code]; return `${IDX[code].name} ${vchip(r.verdict)} ${r.mode === 'hold' ? '<span class="chip warn">当前：固定持有</span>' : '<span class="chip neutral">当前：按右侧三层择时</span>'}<span class="faint">（夏普差 ${f2(r.sharpe_diff)}，95% 区间 ${f2(r.ci[0])} ~ ${f2(r.ci[1])}；规则平均仓位 ${P(r.avg)}，${r.trades} 次调仓${r.cost ? `，每次按变动量扣 ${(r.cost * 100).toFixed(1)}% 成本` : ''}，起点 ${r.start}）</span>`; };
    return `<div class="scroll-x"><table style="min-width:620px"><thead><tr><th rowspan="2">仓位方式</th><th class="n" colspan="3">上证指数</th><th class="n" colspan="3">科创50</th></tr><tr><th class="n">年化</th><th class="n">最大回撤</th><th class="n">夏普</th><th class="n">年化</th><th class="n">最大回撤</th><th class="n">夏普</th></tr></thead><tbody>${body}</tbody></table></div>
      <div class="note" style="display:grid;gap:4px;margin-top:8px;color:var(--ink)"><div>${verdict('000001')}</div><div>${verdict('000688')}</div></div>
      <details><summary>滚动验证与成本敏感性</summary>
      <p class="note">每个指数以 488 个收益观察期预热，之后每 61 个交易日仅用当时已结算的记录重选模式。基准使用训练期的平均仓位，固定持有时为满仓。按下一日收盘执行，仓位变动扣 0.1%，压力情景扣 0.2%。按信号日此前 60 日涨跌幅超过 ±10% 区分行情。样本少于 60 天隐藏该组的日均超额。价格指数不含分红、现金收益或 ETF 跟踪误差。这是历史模拟，规则本身仍可能受选样影响。</p>
      ${CODES.map(code => {
        const a = TK.rules[code].audit;
        if (!a) return '<p class="note">' + IDX[code].name + ' 暂无滚动验证结果。</p>';
        const rows = Object.entries(a.regimes).map(([name, v]) => name + ' ' + v.n + ' 天，' + (v.excess_bp == null ? '样本不足' : v.excess_bp.toFixed(2) + ' bp/日')).join(' · ');
        return `<h4>${IDX[code].name} · ${a.folds} 段 / ${a.n} 日</h4><p>模拟年化 ${fmt.pct(a.test.annual)}，基准 ${fmt.pct(a.benchmark.annual)}，双倍成本 ${fmt.pct(a.stress.annual)}，模拟最大回撤 ${fmt.pct(a.test.dd)}。</p><p class="note">相对基准日均超额　${rows}</p>`;
      }).join('')}</details>
      ${(() => { const R = ((FC.ledger || {}).rside || []); if (!R.length) return '';
        const one = code => { const a = R.filter(e => e.code === code), s = a.filter(e => e.status === '已结算'); if (!a.length) return IDX[code].name + ' 暂无记录'; const cum = s.reduce((m, e) => m * (1 + e.ret), 1) - 1;
          return `${IDX[code].name}：自 ${a[0].date} 起记录 ${a.length} 天，已结算 ${s.length} 天，右侧信号毛收益 ${s.length ? fmt.pct(cum) : '待结算'}（${a[a.length - 1].mode === 'hold' ? '固定持有，只作对照' : '择时'}）`; };
        return `<p class="note" style="color:var(--ink)"><b>右侧信号模拟跟踪</b>：${one('000001')}；${one('000688')}。每天收盘记一次右侧仓位，次日收盘成交，按再下一日的涨跌结算。这里未扣费，固定持有部分仅对照；回测另计交易成本。</p>`; })()}
      <p class="note">执行模式：夏普差 ≤ −0.10 的指数改为固定持有，阶段与确认清单只作提示（每天按最新回测重算）。2026-12-09 对上证另试过「只在下跌阶段降仓」「跌破 60 日低点止损、站回 MA20 再加回」「MA60 趋势过滤」，夏普差分别为 −0.06、−0.27、−0.12，都没有跑赢恒定仓位。</p>
      <p class="note">第 t 天收盘出信号、第 t+1 天收盘成交（从 t+2 天起计收益），不计交易成本；仓位 = 右侧三层的当日仓位：三选二触发 50%，质量分 ≥ 2/4 加到 100%，连续 2 日收盘跌破 MA20 归零（2026-12-17b 起；此前回测的是「30% 核心仓 + 三批分批」）。恒定仓位取规则的平均仓位，用来排除「多拿了仓位」的影响。夏普差的区间用 20 日分块自助法抽样 1,000 次得到，区间跨过 0 即差异不显著。</p>`;
  }
  function stageTable() {
    if (!TK || !TK.stage_cond) return '';
    const SC = TK.stage_cond, spS = TK.idx['000001'].stage_pct, spK = TK.idx['000688'].stage_pct, cS = TK.idx['000001'].stage.i, cK = TK.idx['000688'].stage.i, NM = ['下跌', '超跌', '止跌待确认', '右侧确认', '上升', '震荡'];
    const tri = p => `<span class="up">${P(p[0])}</span> / ${P(p[1])} / <span class="down">${P(p[2])}</span>`;
    const q2 = (x, y) => x && y ? `<span class="${sgn(x.q[1])}">${fmt.pct(x.q[1])}</span> / <span class="${sgn(y.q[1])}">${fmt.pct(y.q[1])}</span>` : '—';
    const tag = s => [s === cS ? '上证' : '', s === cK ? '科创50' : ''].filter(Boolean).map(n => ` <span class="chip warn" style="font-size:11px">${n}当前</span>`).join('');
    const rows = NM.map((k, s) => { const a = SC['5'].rows[s], b = SC['20'].rows[s]; if (!a) return '';
      return `<tr class="${s === cS || s === cK ? 'nowrow' : ''}"><td>${k}${tag(s)}</td><td class="n num">${a.n} / ${a.nep}</td><td class="n num">${tri(a.p3)}</td><td class="n num">${q2(spS['5'].rows[s], spK['5'].rows[s])}</td><td class="n num">${b ? tri(b.p3) : '—'}</td><td class="n num">${q2(spS['20'].rows[s], spK['20'].rows[s])}</td></tr>`; }).join('');
    const B5 = SC['5'].base, B20 = SC['20'].base;
    return `<div class="h4row" style="margin-bottom:8px"><h4 class="h4">阶段条件概率</h4><span class="sub">处在某个阶段的交易日，之后 1 周 / 1 月的实际表现（两个指数合并统计，中位涨跌分别按上证、科创50 今天的波动换算）</span>${CRED.stage('5')}</div>
      <div class="scroll-x"><table style="min-width:760px"><thead><tr><th>阶段</th><th class="n">天数 / 段数</th><th class="n">1 周 上涨 / 震荡 / 下跌</th><th class="n">1 周中位<br><span class="faint">上证 / 科创50</span></th><th class="n">1 月 上涨 / 震荡 / 下跌</th><th class="n">1 月中位<br><span class="faint">上证 / 科创50</span></th></tr></thead><tbody>
      ${rows}<tr><td class="faint">全部交易日（基准）</td><td class="n num faint">${B5.n}</td><td class="n num faint">${tri(B5.p3)}</td><td class="n num faint">${q2(spS['5'].base, spK['5'].base)}</td><td class="n num faint">${tri(B20.p3)}</td><td class="n num faint">${q2(spS['20'].base, spK['20'].base)}</td></tr></tbody></table></div>
      <p class="note">上涨 / 下跌 = 到期涨跌超过 ±0.5 个当时的 N 日波动。滚动外样本里，用「当前阶段的历史频率」预测三情景，没有跑赢「不分阶段的历史频率」：1 周 BSS ${SC['5'].oos.all.bss.toFixed(3)}（95% 区间 ${SC['5'].oos.all.ci.map(x => x.toFixed(3)).join(' ~ ')}），1 月 ${SC['20'].oos.all.bss.toFixed(3)}（${SC['20'].oos.all.ci.map(x => x.toFixed(3)).join(' ~ ')}）。「止跌待确认」全样本看起来偏涨，但只有 ${SC['5'].rows[2] ? SC['5'].rows[2].nep : 0} 段、${SC['5'].rows[2] ? SC['5'].rows[2].n : 0} 天，外样本不成立。阶段用来控制节奏，不当作方向信号。</p>`;
  }
  function drawSignals() {
    const b = $('#sigbox'); if (!b) return;
    b.innerHTML = sigTab === 'rule' ? ruleTable() : sigTab === 'stage' ? stageTable() : signalTable();
    document.querySelectorAll('[data-sigtab]').forEach(x => x.setAttribute('aria-pressed', x.dataset.sigtab === sigTab));
  }

  function ledger() {
    const L = FC.ledger || { idx: [], theme: [] }, VER = FC.model_ver || 'v1';
    const kindOf = e => e.kind || '模型', verOf = e => e.ver || 'v1';
    const cur = L.idx.filter(e => verOf(e) === VER), old = L.idx.filter(e => verOf(e) !== VER);
    const done = cur.filter(e => e.status === '已结算' && kindOf(e) === '模型'), td = L.theme.filter(e => e.status === '已结算');
    const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
    const hit = avg(done.map(e => e.hit80 ? 1 : 0)), br = avg(done.map(e => e.brier)), sh = avg(done.map(e => e.shape_real === e.shape ? 1 : 0));
    // 主线台账按排序方法分开统计：method 缺省 = 历史上涨概率 + 平均涨幅（2026-12-08 以前）
    const tdm = td.filter(e => e.method === 'mom'), tdc = tdm.length ? tdm : td;
    const tex = avg(tdc.map(e => e.top_ret - e.all_ret)), tup = avg(tdc.map(e => e.top_up)), aup = avg(tdc.map(e => e.all_up));
    const texOld = avg(td.filter(e => e.method !== 'mom').map(e => e.top_ret - e.all_ret));
    // 区间漏出分两侧；独立期数 = 不重叠的到期窗口个数（同一指数同一周期，相隔不足 H 天的算一期）
    const lo = avg(done.map(e => e.close < e.q10 ? 1 : 0)), hi_ = avg(done.map(e => e.close > e.q90 ? 1 : 0));
    const indep = (() => { let n = 0; ['000001', '000688'].forEach(c => [5, 20].forEach(H => { let last = null; done.filter(e => e.code === c && e.H === H).sort((a, b) => a.date.localeCompare(b.date)).forEach(e => { if (!last || (new Date(e.date) - new Date(last)) / 864e5 * 5 / 7 >= H) { n++; last = e.date; } }); })); return n; })();
    const pend = L.theme.filter(e => e.status === '待结算').length, voided = L.theme.filter(e => e.status === '作废');
    const kpi = (k, v, s) => `<div><span>${k}</span><b>${v}</b><small>${s}</small></div>`;
    const head = `<div class="lkpi">
      ${kpi('已结算 / 全部', `${done.length} / ${cur.filter(e => kindOf(e) === '模型').length}`, `模型 ${VER}，最早 ${cur.length ? cur[0].date : '—'}`)}
      ${kpi('80% 区间命中', hit == null ? '—' : P1(hit), hit == null ? '目标 80%' : `下沿外 ${P1(lo)} · 上沿外 ${P1(hi_)}；独立约 ${indep} 期`)}
      ${kpi('三情景 Brier', br == null ? '—' : br.toFixed(3), '越低越好，全猜 1/3 为 0.667')}
      ${kpi('形态猜中', sh == null ? '—' : P1(sh), '最可能形态 = 实际形态')}
      ${kpi(tdm.length ? '主线前 5 超额（动量）' : '主线前 5 超额（旧排序）', tex == null ? '—' : fmt.pct(tex), tdc.length ? `${tdc.length} 期 · 上涨比例 ${P1(tup)} vs ${P1(aup)}${tdm.length && texOld != null ? ` · 旧排序 ${fmt.pct(texOld)}` : ''}` : `${pend} 期待结算`)}
    </div>`;
    // 同一天、同一指数、同一周期的「模型」和「结构修正」合并成一行；按预测日分组，最近一天展开
    const group = list => { const groups = {};
      list.forEach(e => { const k = `${e.date}|${e.code}|${e.H}`; (groups[k] = groups[k] || { date: e.date, code: e.code, H: e.H })[kindOf(e) === '模型' ? 'm' : 'o'] = e; });
      return Object.values(groups).sort((a, b) => b.date.localeCompare(a.date) || a.code.localeCompare(b.code) || a.H - b.H); };
    const shapeTxt = e => e ? `${SHAPES[e.shape]} <span class="num">${P(e.p_shape)}</span>` : '<span class="faint">—</span>';
    const row = g => { const e = g.m || g.o, o = g.o;
      const res = e.status === '已结算'
        ? `<td class="n num">${fmt.pt(e.close)}<br><span class="${sgn(e.ret)}">${fmt.pct(Math.exp(e.ret) - 1)}</span></td><td>${e.hit80 ? '<span class="chip ok">区间命中</span>' : '<span class="chip crit">区间未中</span>'}<br><span class="faint">实际 ${SHAPES[e.shape_real]}</span></td>`
        : `<td class="n faint">—</td><td><span class="chip neutral">待结算</span></td>`;
      return `<tr><td><b>${IDX[g.code] ? IDX[g.code].name : g.code}</b></td><td>T+${g.H}${e.due ? `<br><span class="faint num">${e.due}</span>` : ''}</td><td class="n num">${e.q10.toFixed(0)} / ${e.q50.toFixed(0)} / ${e.q90.toFixed(0)}</td>
        <td>${shapeTxt(g.m)}</td><td>${o ? `${shapeTxt(o)}<br><span class="faint">${o.signal || ''} · w ${o.w != null ? o.w.toFixed(2) : '—'}</span>` : '<span class="faint">无生效信号</span>'}</td>
        <td class="n num">${g.m ? `<span class="up">${P(g.m.p3[0])}</span>` : '—'}${o ? ` → <span class="up">${P(o.p3[0])}</span>` : ''}</td>${res}</tr>`; };
    const thead = `<thead><tr><th>指数</th><th>周期</th><th class="n">10 / 50 / 90 分位</th><th>模型形态</th><th>结构修正形态</th><th class="n">上涨概率</th><th class="n">实际收盘</th><th>结果</th></tr></thead>`;
    const tbl = (G, ds) => `<div class="scroll-x"><table class="ltab" style="min-width:820px">${thead}<tbody>${ds.map(d => `<tr class="grp"><td colspan="8">${d} 预测</td></tr>${G.filter(g => g.date === d).map(row).join('')}`).join('')}</tbody></table></div>`;
    const G = group(cur), dates = [...new Set(G.map(g => g.date))];
    const GO = group(old), dold = [...new Set(GO.map(g => g.date))];
    const man = (L.manual || []).slice().reverse().map(m => `<tr><td class="num">${m.date}</td><td>${IDX[m.code] ? IDX[m.code].name : m.code}</td><td>T+${m.H}${m.due ? `<br><span class="faint num">${m.due}</span>` : ''}</td>
      <td>${m.scen.map(s => `<div><b>${s.k}</b> <span class="num">${P(s.p)}</span> <span class="faint">${s.desc}</span></div>`).join('')}<div class="note">${m.settle}</div></td>
      <td>${m.status === '已结算' ? `<span class="num">${fmt.pt(m.close)}</span><br><span class="chip ${m.top_hit ? 'ok' : 'crit'}">${m.outcome}</span> <span class="faint num">Brier ${m.brier.toFixed(3)}</span>` : '<span class="chip neutral">待结算</span>'}</td></tr>`).join('');
    const th = L.theme.slice().reverse().slice(0, 8).map(e => `<tr><td class="num">${e.date}</td><td>${e.H === 5 ? '1 周' : '1 月'}</td><td>${e.top5.join('、')}</td>
      <td>${e.status === '作废' ? `<span class="chip crit">作废</span><br><span class="faint">${e.void}</span>` : e.status === '已结算' ? `<span class="num ${sgn(e.top_ret - e.all_ret)}">超额 ${fmt.pct(e.top_ret - e.all_ret)}</span>` : '<span class="chip neutral">待结算</span>'}</td></tr>`).join('');
    return head + (dates.length ? tbl(G, dates.slice(0, 1)) : '<p class="note">当前版本模型还没有记录。</p>') + (dates.length > 1 ? `<details class="more"><summary>更早的预测：${dates.length - 1} 天，${G.filter(g => g.date !== dates[0]).length} 组</summary>${tbl(G, dates.slice(1))}</details>` : '')
      + (old.length ? `<details class="more"><summary>旧版模型的记录：${old.length} 条（10/23 晚修正前），仍按原值结算，不计入上面的统计</summary>${tbl(GO, dold)}</details>` : '') + `
      ${th ? `<div class="h4row" style="margin-top:18px"><h4 class="h4">主线台账</h4><span class="sub">每天的前 5 名，到期按主题指数实际涨跌结算（11/02 之前的记录是 ETF 版，按当时的 ETF 结算）${voided.length ? `；${voided.length} 条因数据错误作废，保留原记录` : ''}</span></div>
      <div class="scroll-x"><table style="min-width:640px"><thead><tr><th>预测日</th><th>周期</th><th>前 5 名</th><th>结果</th></tr></thead><tbody>${th}</tbody></table></div>` : ''}
      ${man ? `<div class="h4row" style="margin-top:18px"><h4 class="h4">人工研判</h4><span class="sub">对话分析里给出的情景概率，原值入账，按事先写好的规则机械结算</span></div>
      <div class="scroll-x"><table style="min-width:700px"><thead><tr><th>研判日</th><th>指数</th><th>周期</th><th>情景、概率与结算规则</th><th>结果</th></tr></thead><tbody>${man}</tbody></table></div>` : ''}
      ${(FC.run_log || []).length ? `<details class="more"><summary>本次任务日志</summary><pre class="runlog">${FC.run_log.map(x => String(x).replace(/[<&]/g, c => c === '<' ? '&lt;' : '&amp;')).join('\n')}</pre></details>` : ''}`;
  }

  function finalCall() {
    const s5 = FC.idx['000001']['5'], s20 = FC.idx['000001']['20'], k5 = FC.idx['000688']['5'], k20 = FC.idx['000688']['20'];
    const e5 = endQ(s5), e20 = endQ(s20), ke = endQ(k5), ke20 = endQ(k20);
    const c1 = themeItems('5').filter(i => tag(i, FC.themes3.h['5'])[0] === '主线候选').slice(0, 5).map(i => i.n);
    const c2 = themeItems('20').filter(i => tag(i, FC.themes3.h['20'])[0] === '主线候选').slice(0, 5).map(i => i.n);
    const v5s = verdict(s5), v5k = verdict(k5), bt = (c, H) => FC.idx[c][H].bt;
    const shapeNote = c => { const b = bt(c, '5'), d = b.shape_hit - b.shape_base; return `回测命中 ${P(b.shape_hit)}，基准 ${P(b.shape_base)}${d >= 0.05 ? '，有一定信息' : '，没有优势'}`; };
    const stg = TK ? ['000001', '000688'].map(c => { const t = TK.idx[c]; const n = [{ k: '站上 MA10', v: t.need.ma10, ok: t.confirm[0].ok }, { k: 'MACD 金叉', v: t.need.macd, ok: t.confirm[1].ok }].filter(o => !o.ok).sort((a, b) => a.v - b.v)[0];
      return `${t.name} <b>${t.stage.k}</b>（确认 ${t.nconf}/3${t.invalid ? `，失效位 <span class="num">${fmt.pt(t.invalid.v)}</span>` : ''}${n ? `；最近的确认价 <span class="num">${fmt.pt(n.v)}</span>（${n.k === '站上 MA10' ? `放量站上 MA10，按逐日均线算${t.touch5.ma10vol ? '并计入量能' : ''}` : 'MACD 金叉，按逐日 MACD 算'} 1 周内达成 ${P(t.touch5[n.k === '站上 MA10' ? 'ma10' : 'macd'])}）` : ''}）`; }).join('；') : '';
    const ovTxt = TK ? ['000688', '000001'].map(c => { const ov = OV(c, '5'), f = FC.idx[c]['5']; return ov ? `${IDX[c].name} 1 周上涨概率由模型的 ${P(f.p3[0])} 修正为 ${P(ov.p3[0])}（${ov.sig}，两个指数合并去重后独立事件 ${ov.nind} 个，${ov.significant ? '信号显著' : '未达显著'}，未经外样本检验，只作参考）` : `${IDX[c].name} 无生效信号`; }).join('；') : '';
    const cols = ['000001', '000688'];
    const rng = (c, H) => { const e = endQ(FC.idx[c][H]); return `<b class="num">${e[0].toFixed(0)}–${e[4].toFixed(0)}</b><small>中枢 ${e[2].toFixed(0)} · 现价 ${fmt.pt(FC.idx[c][H].now)}</small>`; };
    const shp = c => { const v = verdict(FC.idx[c]['5']), b = bt(c, '5'), good = b.shape_hit - b.shape_base >= 0.05;
      if (!shapeOK(FC.idx[c]['5'])) return `<span class="chip neutral">不判断形态</span><small>回测命中 ${P(b.shape_hit)}，基准 ${P(b.shape_base)} · 没有优势</small>`;
      return `<span class="chip" style="background:color-mix(in oklab, ${SHAPE_TONE[v.i]} 14%, var(--surface));color:${SHAPE_TONE[v.i]}">${SHAPES[v.i]} ${P(v.p)}</span>${v.close ? ` <span class="mut">与${SHAPES[v.i2]} ${P(v.p2)} 接近</span>` : ''}<small>回测命中 ${P(b.shape_hit)}，基准 ${P(b.shape_base)} · ${good ? '有一定信息' : '没有优势'}</small>`; };
    const stgC = c => { if (!TK) return '—'; const t = TK.idx[c];
      const n = [{ k: '放量站上 MA10', v: t.need.ma10, p: t.touch5.ma10, ok: t.confirm[0].ok }, { k: 'MACD 金叉', v: t.need.macd, p: t.touch5.macd, ok: t.confirm[1].ok }].filter(o => !o.ok).sort((a, b) => a.v - b.v)[0];
      const tone = { '上升': 'up', '右侧确认': 'up', '震荡': 'neutral', '止跌待确认': 'warn', '超跌': 'down', '下跌': 'down' }[t.stage.k] || 'neutral';
      return `<span class="chip ${tone}">${t.stage.k}</span> <span class="mut">确认 ${t.nconf}/3</span><small>${t.invalid ? `失效位 <span class="num">${fmt.pt(t.invalid.v)}</span>` : '失效位已跌破'}${n ? ` · 最近确认价 <span class="num">${fmt.pt(n.v)}</span>（${n.k}，1 周 ${P(n.p)}）` : ''}</small>`; };
    const ovC = c => { const ov = OV(c, '5'), f = FC.idx[c]['5'];
      return ov ? `<span>1 周上涨概率 <b class="num">${P(f.p3[0])} → ${P(ov.p3[0])}</b></span><small>${ov.sig} · 独立事件 ${ov.nind} 个 · ${ov.significant ? '信号显著' : '未达显著'}，只作参考</small>` : '<span class="mut">无生效信号</span>'; };
    const chips = a => a.length ? a.map(n => `<span class="chip ok">${n}</span>`).join(' ') : '<span class="mut">无</span>';
    const row = (k, f, note) => `<div class="cx-r"><div class="cx-k">${k}</div>${cols.map(c => `<div class="cx-c">${f(c)}</div>`).join('')}${note ? `<div class="cx-n">${note}</div>` : ''}</div>`;
    return `<div class="cmx">
      <div class="cx-h"><span></span><span><i class="idot" style="background:var(--c-sh)"></i>上证指数</span><span><i class="idot" style="background:var(--c-kc)"></i>科创50</span></div>
      ${row('1 周 80% 区间', c => rng(c, '5'), '区间按外样本校准；当期台账的漏出看下方「预测台账」，独立样本少时不改校准')}
      ${row('1 个月 80% 区间', c => rng(c, '20'), '1 个月的校准证据弱于 1 周；科创50 波动大，1 个月 80% 区间本来就宽，做决定时看 50% 区间')}
      ${row('1 周最可能形态', shp, '三情景方向在回测里没有优势，只作参考')}
      ${TK ? row('阶段', stgC, TK.stage_cond ? `阶段对未来 1 周 / 1 月涨跌没有样本外预测力（BSS ${TK.stage_cond['5'].oos.all.bss.toFixed(3)} / ${TK.stage_cond['20'].oos.all.bss.toFixed(3)}），只用来控制节奏` : '') : ''}
      ${TK ? row('结构修正层', ovC, '修正层和模型都写进台账，积累到 20 条以上再比较谁更准') : ''}
      <div class="cx-r"><div class="cx-k">主线</div><div class="cx-span"><div class="cx-l nt"><span class="cx-t">1 周</span><span>${chips(c1)}</span></div><div class="cx-l nt"><span class="cx-t">1 个月</span><span>${chips(c2)}</span></div></div>
        <div class="cx-n">1 周、1 个月用的是同一个动量排序，两行不同只因为候选标签按各自期限的画像判断；同组只列一个；外样本超额 t 值 ${FC.themes3.h['5'].bt.main.t.toFixed(2)} / ${FC.themes3.h['20'].bt.main.t.toFixed(2)}，排序优势不显著，只用于同等条件下排先后</div></div>
    </div>`;
  }

  $('#view-forecast').innerHTML = `
    <section class="panel" data-nav="核心结论">
      <div class="ph"><h2>核心结论</h2><span class="sub">${FC.gen} · 预测原值写入台账，到期由每日任务按实际收盘结算</span></div>
      ${summaryCards()}
      <details class="more" style="margin-top:12px"><summary>数据表</summary><div style="margin-top:8px">${summaryTable()}</div></details>
      <p class="note">区间经过 2019 年以来滚动外样本校准，可以直接使用；上涨 / 震荡 / 下跌三情景在回测里没有跑赢历史基准，只作参考。</p>
    </section>
    <section class="panel" data-nav="最终结论"><div class="ph"><h2>最终结论</h2></div>${finalCall()}</section>
    <div class="sect"><h3>指数预测</h3><span>点位区间、路径形态与关键价位</span></div>
    <section class="panel" data-nav="点位路径">
      <div class="ph"><h2>点位路径</h2><span class="sub">上证指数、科创50 各一张</span>
        <div class="seg right" role="group" aria-label="周期"><button data-fh="5">未来 1 周</button><button data-fh="20">未来 1 个月</button></div>
      </div>
      ${['000001', '000688'].map(c => `<div class="idxblk"><div class="h4row idxh"><span class="idot" style="background:var(${c === '000001' ? '--c-sh' : '--c-kc'})"></span><h3 class="h4">${IDX[c].name}</h3></div>
      <div class="fc-grid">
        <div style="min-width:0"><div class="chart" id="fanbox-${c}"></div><div id="pathlow-${c}" style="margin-top:6px"></div></div>
        <div id="pathside-${c}" style="min-width:0"></div>
      </div></div>`).join('')}
      <div class="legend"><span><i style="background:var(--ink)"></i>历史收盘</span><span><i style="background:var(--accent);opacity:.5;height:8px"></i>80% / 50% 区间</span><span><i style="background:var(--accent)"></i>中位（虚线）</span><span><i style="background:var(--up);height:3px"></i>最可能形态的代表路径</span></div>
    </section>
    <section class="panel" data-nav="触及概率"><div class="ph"><h2>关键点位触及概率</h2><span class="sub">按收盘价判断，与决策页的触发条件同口径；与 80% 区间用同一套校准后的路径</span></div><div id="touchbox"></div></section>
    <div class="sect"><h3>主线</h3><span>题材排序与估值分位</span></div>
    <section class="panel" data-nav="主线">
      <div class="ph"><h2>主线预测</h2><span class="sub">按 5 / 20 / 60 日动量排序；历史上涨概率与平均涨幅只作赛道画像</span>
        <div class="seg right" role="group" aria-label="周期"><button data-th="5">未来 1 周</button><button data-th="20">未来 1 个月</button></div></div>
      <div class="tq"><div id="themeplot"></div><div class="tq-note" id="themeside"></div></div>
      <div id="themebox"></div>
      ${mktStrip()}
      <details class="more" style="margin-top:12px"><summary>这套排序靠不靠谱：各排序方法外样本对比与口径</summary><div id="themecmp" style="margin-top:8px"></div>
      <p class="note">排序口径（2026-12-09 起）：动量强度 = 0.2×5 日 + 0.4×20 日 + 0.4×60 日对数涨幅，取全池排名百分位；1 周、1 个月两个期限用同一个排序，只是分别按 5 日、20 日检验和画像。改用它是因为同一套滚动外样本里，上一版「历史上涨概率 + 平均涨幅」1 周没有超额，动量强度在 1 周、1 月都更好（仍未达显著）。画像口径：上涨概率、平均涨幅 = 该主题指数历史上任意一天买入、持有 ${'5 / 20'} 个交易日的上涨比例与平均收益（${FC.themes3.start || '2018'} 起，中证指数官网日线（直连）；红利低波、银行用全收益指数），按独立样本数向全池平均收缩，发布日之前的回溯样本按 0.5 计；± 为标准误。高度相关的指数已合并（芯片产业、集成电路并入半导体，生物科技并入创新药）。这是赛道自身的胜率与弹性，不含择时：当下强度和近 20 日涨跌单列在表里，二者同时向好才算资金正在打的主线。ETF 只作执行标的：指数与对应 ETF 当日涨跌差超过 1.5 个百分点时，该指数当天不参与排名。</p></details>
    </section>
    <div class="sect"><h3>检验与台账</h3><span>模型靠不靠谱：默认收起，点开查看</span></div>
    ${VAL.forecastPanel()}
    <section class="panel" data-nav="可信度"><div class="ph"><h2>模型可信度</h2><span class="sub">滚动外样本，每个锚点只用当时可见的数据</span></div>${validSummary()}
      <details class="more" style="margin-top:12px"><summary>完整检验表（分指数、分周期）</summary>${validTable()}</details></section>
    ${TK ? `<section class="panel" data-nav="结构回测"><div class="ph"><h2>结构回测</h2><span class="sub">量价信号、阶段和分批规则在历史上的实际表现</span></div>
      <div class="subtabs"><div class="seg" role="group" aria-label="回测内容"><button data-sigtab="sig">信号回测</button><button data-sigtab="stage">阶段条件概率</button><button data-sigtab="rule">分批规则 vs 恒定仓位</button></div></div>
      <div id="sigbox"></div></section>` : ''}
    <section class="panel" data-nav="台账"><div class="ph"><h2>预测台账</h2><span class="sub">每个交易日收盘后由定时任务写入，到期用实际收盘结算，原值不改</span></div>${ledger()}</section>
    <details class="panel fold" data-nav="方法"><summary><h2>方法与口径</h2><span class="sub">点位模拟、历史同态、路径形态、主线、结构修正层、人工研判、数据</span></summary>
      <div class="fold-body prose">
        <div><b>点位模拟（过滤历史模拟）</b>：用上证 2019 年以来、科创50 2020 年 7 月以来的日收益，除以当时的 EWMA 波动（λ=0.94）得到标准化残差并去均值；按 5 日一块随机抽取，乘以今天的波动并让波动随路径更新，每个指数每个周期模拟 20,000 条路径。区间按回测得到的系数缩放校准，触及概率用同一套缩放后的路径。</div>
        <div><b>历史同态</b>：收盘低于 MA20、MA20 低于 MA60、且 20 日跌幅超过 1.5 个标准差的交易日（上证与科创50 合并，按各自波动标准化；两个指数相隔不超过 N 日的事件算同一个）。<b>只有今天也满足这个条件时才混入</b>：最终概率 = 模拟 ×(1−w) + 同态 × w，w = 独立事件数 ÷（独立事件数 + 20）；同态终点中位数按 w 折算成路径漂移。今天不满足时 w = 0。</div>
        <div><b>移动价位的触及</b>：明日 MA5 / MA10 / MA20 确认价和 MACD 金叉价每天都在变。触及概率在每条模拟路径上逐日重算均线和 MACD，统计 N 日内任一天满足条件的比例。模拟路径没有成交量，所以「放量站上 MA10」= 站上概率 × 量能系数；系数 = 历史上收盘在 MA10 下方时，5 日内「放量站上」与「站上」的次数之比（两个指数合并）。滚动外样本检验见「模型可信度」。</div>
        <div><b>阶段条件概率</b>：每个交易日按当天的阶段归类，统计之后 5 / 20 日的涨跌（按当时 20 日波动标准化，两个指数合并）。外样本检验：每 5 个交易日一个锚点，只用锚点前已到期的样本，阶段频率向全样本频率收缩（相当于加 20 个全样本观测），与「不分阶段」比 Brier；区间用 4 个锚点一块的自助法抽样 2,000 次。</div>
        <div><b>路径形态</b>：θ = 0.5 × 20 日日波动 × √N。单边上涨：终点 ≥ θ 且途中回撤不到 θ；先跌后涨：先跌超过 θ，再从低点反弹超过 θ；先涨后跌对称；单边下跌：终点 ≤ −θ 且途中涨幅不到 θ；其余为区间震荡。代表路径 = 最可能形态里所有模拟路径的逐日中位数。</div>
        <div><b>主线</b>：${FC.themes.names.length} 个中证主题指数（排名单元，44 个指数合并高度相关的之后；上证日历起点以来）。排序 = 动量强度（0.2×5 日 + 0.4×20 日 + 0.4×60 日涨幅）的截面排名百分位；历史上涨概率、平均涨幅（任意一天买入、持有 N 日，向全池收缩）只作画像。对比方法：上一版的「历史上涨概率 + 平均涨幅」、更早的「进前十 − 进后十」逻辑回归、成交额放大、动量与放量的排名平均；全部用同一套滚动外样本，每天取前 5 名与全池比。</div>
        <div><b>题材面</b>：站上 MA20 的题材占比、20 日涨幅的截面标准差（分化度）、全池成交额近 5 日 ÷ 近 60 日（热度）。与上证、科创50 未来 5 / 20 日的涨跌和最大回撤做 Spearman 相关，只用不重叠的样本，取各起点的平均；门槛 = 1.96 ÷ √(样本数 − 3)。</div>
        <div><b>结构修正层</b>：今天有生效的量价信号（抛售高潮、进入右侧确认、底背离、放量破位或突破，近 3 日内出现）时，取上证与科创50 全历史里同一信号之后的路径，按波动标准化后套用今天的 θ，得到信号样本的形态与三情景分布；修正后概率 = 模型 × (1 − w) + 信号样本 × w，w = 独立事件数 ÷（独立事件数 + 20），独立事件按两个指数合并后的日期去重。没有生效信号时修正层等于模型。样本少，未做外样本检验，只作参考。</div>
        <div><b>人工研判</b>：对话分析给出的情景概率按原值写入台账，结算规则在入账时一并写定（窗口内先触及哪个价位），之后只结算不修改。</div>
        <div><b>数据</b>：指数日线取自新浪财经（上证 2018 年起、科创50 2020 年 7 月起），收盘用腾讯行情核对；60 分钟线取自新浪；主题指数日线与 PE 直连中证指数官网；题材 ETF 用腾讯前复权价，最新收盘与新浪不复权价核对，另有拆分识别兜底（大盘平稳而单日涨跌超过 ±35% 视为份额拆分并折算）。题材成交额 = 新浪不复权收盘 × 成交量（份额拆分不影响成交额）。行业资金流只有当天数据，无法回测；每日任务从 10/24 起把资金流、外盘、美债与联储利率一并存档，积累够了再检验。</div>
        <div><b>台账版本</b>：模型口径变化时升级版本号（当前 ${FC.model_ver || 'v1'}）。旧版本的记录保留原值并照常结算，但不计入当前版本的统计；数据错误导致的记录标注「作废」，保留原文。</div>
      </div></details>`;

  document.querySelectorAll('[data-fh]').forEach(b => b.addEventListener('click', () => { st.H = b.dataset.fh; store.set('fH', st.H); drawPath(); }));
  document.querySelectorAll('[data-th]').forEach(b => b.addEventListener('click', () => { st.tH = b.dataset.th; store.set('tH', st.tH); drawThemes(); }));
  document.querySelectorAll('[data-sigtab]').forEach(b => b.addEventListener('click', () => { sigTab = b.dataset.sigtab; store.set('sigtab', sigTab); drawSignals(); }));
  drawSignals();
  window.HK_DRAW = window.HK_DRAW || {};
  window.HK_DRAW.forecast = [drawPath, drawThemes];
};
