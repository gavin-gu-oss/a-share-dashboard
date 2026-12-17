// ===== 估值层：估值温度、估值对应点位、涨跌拆解、股债性价比、中国流动性、估值分位 → 未来收益 =====
// 数据：FC.val（model_val.py 产出；中证 PE 不可用时为 null，本模块全部返回空串）
const VAL = (() => {
  const D = (typeof FC !== 'undefined' && FC.val) || null;
  const has = !!(D && D.idx && Object.keys(D.idx).length);
  const ORDER = ['000001', '000688'].filter(c => has && D.idx[c]);
  const f2 = x => x == null ? '—' : (+x).toFixed(2);
  const p0 = x => x == null ? '—' : `${Math.round(x)}%`;
  const pc = x => x == null ? '—' : (x >= 0 ? '+' : '') + (x * 100).toFixed(1) + '%';
  const md = d => d ? d.slice(5).replace('-', '/') : '';
  const zoneOf = p => p < 20 ? ['低估', 'up'] : p < 40 ? ['偏低', 'up'] : p < 60 ? ['中性', 'neutral'] : p < 80 ? ['偏高', 'warn'] : ['高估', 'down'];
  const TCOL = { up: 'var(--pos)', neutral: 'var(--neu)', warn: 'var(--cau)', down: 'var(--neg)' };
  const ZSEG = [[0, 20, 'var(--pos)'], [20, 40, 'var(--pos2)'], [40, 60, 'var(--neu)'], [60, 80, 'var(--cau)'], [80, 100, 'var(--neg)']];
  const st = { code: '000001' };
  if (has) Object.entries(D.idx).forEach(([c, v]) => { v.code = c; });

  // 温度计：0–100 分五段，实心点 = 5 年分位，空心点 = 全历史分位
  function thermo(v) {
    const p5 = v.pct.y5, pa = v.pct.all;
    const seg = ZSEG.map(([a, b, c]) => `<i style="left:${a}%;width:${b - a}%;background:${c}"></i>`).join('');
    return `<div class="vth" role="img" aria-label="${v.name} PE 5 年分位 ${p0(p5)}，全历史 ${p0(pa)}">
      <div class="vth-bar">${seg}</div>
      <span class="vth-all" style="left:${pa}%" title="全历史分位 ${p0(pa)}"></span>
      <span class="vth-pin" style="left:${p5}%;--c:${TCOL[v.zone.tone]}"><b class="num">${p0(p5)}</b></span>
      <div class="vth-lab"><span>低估</span><span>偏低</span><span>中性</span><span>偏高</span><span>高估</span></div></div>`;
  }

  // 复盘页结论列表里的「估值」判断
  function judge() {
    if (!has) return null;
    const xs = ORDER.map(c => D.idx[c]), avg = xs.reduce((a, v) => a + v.pct.y5, 0) / xs.length;
    const [k, tone] = zoneOf(avg);
    const head = `估值${k}：${xs.map(v => `${v.name.replace('指数', '')} ${p0(v.pct.y5)}${v.brk ? '*' : ''}`).join('、')} 分位（5 年）${xs.some(v => v.brk) ? '；* 调样口径断点，只作参考' : ''}`;
    const er = xs.map(v => v.erp ? `${v.name}股债利差 ${f2(v.erp.now)}%（近 ${Math.round(v.erp.n / 240 * 10) / 10} 年 ${p0(v.erp.pct)} 分位）` : null).filter(Boolean);
    const why = xs.map(v => `${v.name} PE ${f2(v.pe)}，5 年分位 ${p0(v.pct.y5)}、全历史 ${p0(v.pct.all)}`).join('；') + '。'
      + (er.length ? er.join('；') + '，利差越高股票相对债券越便宜。' : '')
      + xs.filter(v => v.brk).map(v => `${v.name} ${md(v.brk.date)} 调样后 PE 从 ${f2(v.brk.pe0)} 变为 ${f2(v.brk.pe1)}，前后成分不同，分位跨口径。`).join('')
      + '估值只决定中长期的赔率，对 1 周到 1 月的涨跌几乎没有解释力，不进风险分、不改仓位。';
    return { tone, tag: `估值${k}`, head, why };
  }

  // ---------- 决策页：估值温度 ----------
  function card(v) {
    const lv = v.levels.filter(l => /20%|50%|80%/.test(l.k));
    const site = v.site || {};
    const pb = site.pb != null ? `<div><span>PB</span><b class="num">${f2(site.pb)}</b>${site.pb_pct_5y != null ? `<small>5 年 ${p0(site.pb_pct_5y)}</small>` : ''}</div>` : '';
    const dy = site.dy != null ? `<div><span>股息率</span><b class="num">${f2(site.dy)}%</b></div>` : '';
    return `<div class="vcard">
      <div class="h4row"><h3 class="vname">${v.name}</h3><span style="margin-left:0" class="chip ${{ up: 'ok', neutral: 'neutral', warn: 'warn', down: 'crit' }[v.zone.tone]}">${v.zone.k}</span><span class="faint right" style="font-size:12px">中证 PE · ${md(v.asof)}</span></div>
      <div class="vbig"><span class="num">${f2(v.pe)}</span><small>倍 PE</small></div>
      ${v.brk ? `<p class="note" style="margin:4px 0 6px;color:var(--warn)">口径断点：${md(v.brk.date)} 调样后 PE 从 ${f2(v.brk.pe0)} 变为 ${f2(v.brk.pe1)}（价格几乎没动，隐含盈利 ${v.brk.jump > 0 ? '+' : ''}${Math.round(v.brk.jump * 100)}%）。分位是新旧成分混在一起比，「${v.zone.k}」只作参考。</p>` : ''}
      ${thermo(v)}
      ${pewHTML(v.code)}
      <div class="facts f3 vf">
        <div><span>5 年分位</span><b class="num">${p0(v.pct.y5)}</b></div>
        <div><span>3 年分位</span><b class="num">${p0(v.pct.y3)}</b></div>
        <div><span>全历史分位</span><b class="num">${p0(v.pct.all)}</b><small class="faint">自 ${v.hist_start.slice(0, 4)}</small></div>
        ${v.erp ? `<div><span>股债利差</span><b class="num">${f2(v.erp.now)}%</b><small class="faint">${p0(v.erp.pct)} 分位</small></div>` : ''}
        <div><span>隐含盈利 1 年</span><b class="num ${v.eps_yoy > 0 ? 'pos' : v.eps_yoy < 0 ? 'neg' : ''}">${v.eps_yoy == null ? '—' : pc(Math.expm1(v.eps_yoy))}</b></div>
        ${pb}${dy}
      </div>
      <table class="vlv"><thead><tr><th>回到 5 年估值</th><th class="n">PE</th><th class="n">对应点位</th><th class="n">距现价</th></tr></thead><tbody>
        ${lv.map(l => `<tr><td>${l.k.replace('5 年 ', '')}</td><td class="n num">${f2(l.pe)}</td><td class="n num"><b>${fmt.pt(l.px)}</b></td><td class="n num ${l.dist > 0 ? 'pos' : 'neg'}">${pc(l.dist)}</td></tr>`).join('')}
      </tbody></table></div>`;
  }
  function decisionPanel() {
    if (!has) return '';
    const j = judge();
    return `<section class="panel" data-nav="估值"><div class="ph"><h2>估值温度</h2><span class="sub">PE 在历史中的位置；点位 = 当前隐含盈利 × 历史分位 PE，假设盈利不变</span></div>
      ${V.jd(j)}
      <div class="cols">${ORDER.map(c => card(D.idx[c])).join('')}</div>
      <p class="note">温度计：实心点 = 近 5 年分位，空心点 = 全历史分位。走势图的分位线和百分位按所选区间（近 3 年 / 近 5 年 / 全部）计算，悬停或点按查看某一天的市盈率。PE 来自中证指数官网（peg 口径），${ORDER.map(c => `${D.idx[c].name}自 ${D.idx[c].hist_start}`).join('、')}；估值对短期涨跌几乎没有预测力（见「未来预测 › 估值检验」），只用来判断中长期赔率。</p></section>`;
  }

  // ---------- 市盈率走势图（30 / 50 / 70 分位线，悬停读数） ----------
  const WINS = [['3', '近 3 年'], ['5', '近 5 年'], ['all', '全部']];
  try { const w = localStorage.getItem('hk_pewin'); if (w && WINS.some(x => x[0] === w)) st.win = w; } catch (e) { }
  st.win = st.win || '5';
  const qtl = (a, q) => { const b = a.slice().sort((x, y) => x - y), h = (b.length - 1) * q, l = Math.floor(h); return b[l] + (b[Math.min(l + 1, b.length - 1)] - b[l]) * (h - l); };
  const backY = (d, n) => `${+d.slice(0, 4) - n}${d.slice(4)}`;
  function winSeries(v) {
    const S = v.series, last = S[S.length - 1][0];
    return st.win === 'all' ? S : S.filter(r => r[0] >= backY(last, +st.win));
  }
  function pewHTML(code) {
    const v = D.idx[code], site = v.site || {};
    return `<div class="pew" data-pew="${code}">
      <div class="pew-top"><div class="pew-tabs"><span class="pew-title">市盈率</span></div>
        <div class="seg pew-win" role="group" aria-label="区间">${WINS.map(([k, t]) => `<button data-pewin="${k}" aria-pressed="${st.win === k}">${t}</button>`).join('')}</div></div>
      <div class="pew-now"><span>当前值(TTM)：<b class="num" data-f="now"></b></span><span>百分位：<b class="num" data-f="pct"></b></span></div>
      <div class="pew-leg"><span><i></i>市盈率</span><span class="q30" data-f="q30"></span><span class="q50" data-f="q50"></span><span class="q70" data-f="q70"></span></div>
      <div class="pew-box"><span class="num" data-f="d"></span><span>${v.name}：<b class="num" data-f="v"></b></span></div>
      <div class="pew-chart" data-f="chart"></div></div>`;
  }
  function drawOne(el) {
    const v = D.idx[el.dataset.pew], S = winSeries(v), n = S.length, box = el.querySelector('[data-f="chart"]');
    const W = Math.max(280, box.clientWidth || el.clientWidth || 520), H = W < 420 ? 220 : 250, pl = 46, pr = 12, pt = 10, pb = 26;
    const pes = S.map(r => r[2]), q = { 30: qtl(pes, .3), 50: qtl(pes, .5), 70: qtl(pes, .7) };
    const cur = pes[n - 1], pct = pes.filter(x => x <= cur).length / n * 100;
    const set = (k, h) => { const e = el.querySelector(`[data-f="${k}"]`); if (e) e.innerHTML = h; };
    set('now', cur.toFixed(2)); set('pct', pct.toFixed(1) + '%');
    set('q30', `30分位值:${q[30].toFixed(2)}`); set('q50', `50分位值:${q[50].toFixed(2)}`); set('q70', `70分位值:${q[70].toFixed(2)}`);
    el.querySelector('[data-f="pct"]').className = 'num ' + (pct >= 70 ? 'neg' : pct <= 30 ? 'pos' : '');
    const mn = Math.min(...pes), mx = Math.max(...pes), span = mx - mn || 1;
    const step = [0.5, 1, 2, 2.5, 5, 10, 20, 25, 50].find(s => span / s <= 5) || 100;
    const lo = Math.floor((mn - span * .04) / step) * step, hi = Math.ceil((mx + span * .04) / step) * step;
    const X = i => pl + i / (n - 1) * (W - pl - pr), Y = p => pt + (hi - p) / (hi - lo) * (H - pt - pb);
    let g = '';
    for (let t = lo; t <= hi + 1e-9; t += step) g += `<line x1="${pl}" x2="${W - pr}" y1="${Y(t).toFixed(1)}" y2="${Y(t).toFixed(1)}" stroke="var(--line)" stroke-width="1"/><text x="${pl - 8}" y="${(Y(t) + 4).toFixed(1)}" text-anchor="end" font-size="11.5" fill="var(--muted)" font-family="var(--f-num)">${t.toFixed(2)}</text>`;
    [[70, 'var(--neg)'], [50, 'var(--neu)'], [30, 'var(--pos)']].forEach(([k, c]) => { g += `<line x1="${pl}" x2="${W - pr}" y1="${Y(q[k]).toFixed(1)}" y2="${Y(q[k]).toFixed(1)}" stroke="${c}" stroke-dasharray="5 4" stroke-width="1.3"/>`; });
    g += `<polyline fill="none" stroke="var(--info)" stroke-width="1.6" stroke-linejoin="round" points="${S.map((r, i) => `${X(i).toFixed(1)},${Y(r[2]).toFixed(1)}`).join(' ')}"/>`;
    const dl = d => d.replace(/-0?(\d+)-0?(\d+)$/, '-$1-$2');
    g += `<text x="${pl}" y="${H - 6}" font-size="11.5" fill="var(--muted)" font-family="var(--f-num)">${dl(S[0][0])}</text><text x="${W - pr}" y="${H - 6}" text-anchor="end" font-size="11.5" fill="var(--muted)" font-family="var(--f-num)">${dl(S[n - 1][0])}</text>`;
    g += `<line class="pew-x" y1="${pt}" y2="${H - pb}" stroke="var(--faint)" stroke-width="1" opacity="0"/><circle class="pew-dot" r="4" fill="var(--info)" stroke="var(--surface)" stroke-width="2" opacity="0"/>`;
    box.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${v.name}市盈率走势，${dl(S[0][0])} 至 ${dl(S[n - 1][0])}，当前 ${cur.toFixed(2)}，百分位 ${pct.toFixed(1)}%">${g}</svg>`;
    const svg = box.querySelector('svg'), xl = svg.querySelector('.pew-x'), dot = svg.querySelector('.pew-dot');
    const pick = i => { const r = S[i]; set('d', dl(r[0])); set('v', r[2].toFixed(2)); };
    pick(n - 1);
    const move = e => { const rc = svg.getBoundingClientRect(), x = e.clientX - rc.left, i = Math.max(0, Math.min(n - 1, Math.round((x - pl) / (W - pl - pr) * (n - 1))));
      xl.setAttribute('x1', X(i)); xl.setAttribute('x2', X(i)); xl.setAttribute('opacity', 1); dot.setAttribute('cx', X(i)); dot.setAttribute('cy', Y(S[i][2])); dot.setAttribute('opacity', 1); pick(i); };
    svg.addEventListener('pointermove', move); svg.addEventListener('pointerdown', move);
    svg.addEventListener('pointerleave', () => { xl.setAttribute('opacity', 0); dot.setAttribute('opacity', 0); pick(n - 1); });
  }
  function drawAll() {
    if (!has) return;
    document.querySelectorAll('.pew').forEach(el => { if (el.offsetParent !== null) drawOne(el); });
  }
  if (has) document.addEventListener('click', e => {
    const b = e.target.closest('[data-pewin]'); if (!b) return;
    st.win = b.dataset.pewin; try { localStorage.setItem('hk_pewin', st.win); } catch (er) { }
    document.querySelectorAll('[data-pewin]').forEach(x => x.setAttribute('aria-pressed', x.dataset.pewin === st.win)); drawAll();
  });

  // ---------- 复盘页：估值走势 + 涨跌拆解 + 流动性 ----------
  function decomp(v) {
    const rows = [['20', '近 1 月'], ['60', '近 3 月'], ['250', '近 1 年']].filter(([k]) => v.decomp[k]);
    const mx = Math.max(.05, ...rows.flatMap(([k]) => [Math.abs(v.decomp[k].pe), Math.abs(v.decomp[k].eps)]));
    const bar = (x, c) => `<span class="bar"><i style="${x >= 0 ? `left:50%;width:${(x / mx * 50).toFixed(1)}%` : `right:50%;width:${(-x / mx * 50).toFixed(1)}%`};background:${c}"></i></span>`;
    return `<div class="vdec"><div class="vdec-h"><span></span><span>估值变化（PE）</span><span>盈利变化（隐含 EPS）</span><span class="n">涨跌</span></div>
      ${rows.map(([k, t]) => { const d = v.decomp[k]; return `<div class="vdec-r"><span>${t}<small class="faint"> PE ${f2(d.pe0)}→${f2(v.pe)}</small></span>
        <span>${bar(d.pe, d.pe >= 0 ? 'var(--pos)' : 'var(--neg)')}<b class="num ${d.pe >= 0 ? 'pos' : 'neg'}">${pc(Math.expm1(d.pe))}</b></span>
        <span>${bar(d.eps, d.eps >= 0 ? 'var(--pos)' : 'var(--neg)')}<b class="num ${d.eps >= 0 ? 'pos' : 'neg'}">${pc(Math.expm1(d.eps))}</b></span>
        <b class="num n ${d.ret >= 0 ? 'pos' : 'neg'}">${pc(d.ret)}</b></div>`; }).join('')}</div>`;
  }
  function decompLine(v) {
    const d = v.decomp['60'] || v.decomp['20']; if (!d) return '';
    const sp = Math.abs(d.pe) >= Math.abs(d.eps);
    return `${v.name}近 ${d === v.decomp['60'] ? '3 个月' : '1 个月'} ${pc(d.ret)}，${sp ? `主要来自估值${d.pe < 0 ? '收缩' : '扩张'}（${pc(Math.expm1(d.pe))}），盈利${Math.abs(d.eps) < .01 ? '基本不变' : pc(Math.expm1(d.eps))}` : `主要来自盈利${d.eps < 0 ? '下修' : '上修'}（${pc(Math.expm1(d.eps))}），估值 ${pc(Math.expm1(d.pe))}`}`;
  }
  function spark(s, col, w = 120, h = 30) {
    if (!s || s.length < 2) return '';
    const mn = Math.min(...s), mx = Math.max(...s), pts = s.map((v, i) => `${(i / (s.length - 1) * w).toFixed(1)},${(3 + (mx - v) / (mx - mn || 1) * (h - 6)).toFixed(1)}`).join(' ');
    return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true" class="vsp" preserveAspectRatio="none"><polyline fill="none" stroke="${col}" stroke-width="1.5" points="${pts}"/></svg>`;
  }
  function erpCard(v) {
    const e = v.erp; if (!e) return '';
    const s = e.series.map(r => r[1]);
    const tone = e.pct >= 70 ? 'pos' : e.pct <= 30 ? 'neg' : '';
    return `<div class="vliq-i"><span class="tk">${v.name} 股债利差</span><b class="num ${tone}">${f2(e.now)}%</b>
      <small>盈利收益率 ${f2(e.ey)}% − 10 年国债 ${f2(e.y10)}%</small>${spark(s, 'var(--info)')}
      <small>${e.start.slice(0, 7)} 起 ${p0(e.pct)} 分位（区间 ${f2(e.lo)}–${f2(e.hi)}%，越高股票越便宜）</small></div>`;
  }
  function liqPanel() {
    const L = D.liq; if (!L) return '';
    const bp = x => x == null ? '—' : `${x > 0 ? '+' : ''}${Math.round(x * 100)}bp`;
    const it = (t, o, val, d, dn, col, note) => !o ? '' : `<div class="vliq-i"><span class="tk">${t}</span><b class="num">${val}</b><small>20 日 <span class="${dn}">${d}</span>${note ? ` · ${note}` : ''}</small>${spark(o.spark, col)}<small class="faint">${md(o.asof)} · 近 1 年 ${p0(o.pct1y)} 分位</small></div>`;
    const c10 = L.cgb10, dr = L.dr007, mg = L.margin;
    const m = L.money_supply, pmi = L.pmi, cpi = L.cpi, lpr = L.lpr;
    const etf = L.etf && L.etf['588000'];
    return `<div class="vliq">
      ${it('中国 10 年国债', c10, c10 && `${f2(c10.v)}%`, c10 && bp(c10.d20), c10 && (c10.d20 > 0 ? 'neg' : 'pos'), 'var(--info)', '下行利好股债利差')}
      ${it('DR007', dr, dr && `${f2(dr.v)}%`, dr && bp(dr.d20), dr && (dr.d20 > 0 ? 'neg' : 'pos'), 'var(--info)', '银行间资金价格')}
      ${it('两融余额', mg, mg && `${(mg.v / 1e4).toFixed(2)} 万亿`, mg && `${mg.d20 > 0 ? '+' : ''}${mg.d20.toFixed(0)} 亿`, mg && (mg.d20 >= 0 ? 'pos' : 'neg'), mg && mg.d20 >= 0 ? 'var(--pos)' : 'var(--neg)', '杠杆资金')}
      ${ORDER.map(c => erpCard(D.idx[c])).join('')}
    </div>
    <div class="keyline" style="margin-top:10px;padding:0">${[pmi && `<span>制造业 PMI <b class="${pmi.manufacturing >= 50 ? 'pos' : 'neg'}">${pmi.manufacturing}</b>（${pmi.month}）</span>`, cpi && `<span>CPI 同比 <b>${cpi.yoy}%</b>（${cpi.month}）</span>`,
      m && `<span>M2 / M1 同比 <b>${m.m2_yoy}% / ${m.m1_yoy}%</b>（${m.month}）</span>`, lpr && `<span>LPR 1 年 / 5 年 <b>${lpr['1y']}% / ${lpr['5y']}%</b></span>`,
      etf && `<span>科创50ETF（588000）份额 <b>${(etf.shares / 1e8).toFixed(1)} 亿份</b>（${md(L.etf_asof)}，历史从现在开始累积）</span>`].filter(Boolean).join('')}</div>`;
  }
  function reviewPanel() {
    if (!has) return '';
    const j = judge();
    return `<section class="panel" data-nav="估值" id="valpanel"><div class="ph"><h2>估值与流动性</h2><span class="sub">涨跌拆成估值和盈利两部分；市盈率走势图见「今日决策 › 估值」</span></div>
      ${V.jd(j)}
      <h4 class="h4">涨跌拆解</h4><p class="note" style="margin:2px 0 10px">价格 = PE × 隐含盈利（收盘 ÷ PE），两列对数相加等于涨跌</p>
      <div class="cols">${ORDER.map(c => `<div class="vdec-box"><div class="h4row"><b>${D.idx[c].name}</b><span class="sub">${decompLine(D.idx[c]).replace(D.idx[c].name, '')}</span></div>${decomp(D.idx[c])}</div>`).join('')}</div>
      <h4 class="h4" style="margin-top:18px">股债性价比与中国流动性</h4>
      ${liqPanel()}
      <p class="note">股债利差 = 1 / PE − 中国 10 年国债收益率；国债历史只有 ${D.idx[ORDER[0]].erp ? D.idx[ORDER[0]].erp.start : '—'} 起，分位样本偏短，只作描述。数据直连中证指数官网、东方财富数据中心、中国货币网与上交所。</p></section>`;
  }
  function bindReview() { drawAll(); }

  // ---------- 预测页：估值分位 → 未来收益 ----------
  function forecastPanel() {
    if (!has) return '';
    const rows = [];
    ORDER.forEach(c => { const v = D.idx[c];
      [['60', '未来 3 个月'], ['250', '未来 1 年']].forEach(([H, hn]) => { const f = v.fwd[H]; if (!f) return;
        rows.push(`<tr class="grp"><td colspan="5">${v.name} · ${hn}（${f.start} 起，${f.n} 个交易日；无条件均值 ${pc(f.all.mean)}，上涨占比 ${p0(f.all.win * 100)}）</td></tr>`);
        f.buckets.forEach(b => { const cur = b.k === f.cur, thin = b.nind < 3;
          rows.push(`<tr class="${cur ? 'nowrow' : ''}"><td>${b.k}${cur ? ' <span class="chip warn" style="font-size:11px">当前</span>' : ''}</td><td class="n num">${b.n} / ${b.nind}</td>
            <td class="n num ${b.mean > 0 ? 'pos' : 'neg'}">${pc(b.mean)}</td><td class="n num">${b.win == null ? '—' : p0(b.win * 100)}</td><td>${thin ? '<span class="chip neutral">样本不足</span>' : b.mean > f.all.mean + .02 ? '<span class="chip ok">高于平均</span>' : b.mean < f.all.mean - .02 ? '<span class="chip crit">低于平均</span>' : '<span class="chip neutral">接近平均</span>'}</td></tr>`); }); }); });
    const th = (D.tv || []).filter(Boolean).length;
    return `<section class="panel" data-nav="估值检验"><div class="ph"><h2>估值分位与未来收益</h2><span class="sub">按当日「滚动 5 年 PE 分位」分组，看之后的实际涨跌</span></div>
      <div class="scroll-x"><table style="min-width:560px"><thead><tr><th>当时的 5 年分位</th><th class="n">天数 / 独立样本</th><th class="n">平均涨跌</th><th class="n">上涨占比</th><th>与无条件比</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>
      <p class="note">样本重叠，独立样本 = 天数 ÷ 持有期；独立样本少于 3 的组不下结论。分位用当时之前的 5 年窗口计算（不足 500 个交易日不算），没有用到未来数据。上证从 2016 年起只有约 2 轮完整周期，科创50 更短：这张表说明的是「估值高低和之后涨跌在历史上的大致关系」，不是预测。${th ? `主线表的「估值分位」列就是各主题指数自身的 PE 分位；PE 连续数据不满 3 年的显示「—」。` : ''}</p></section>`;
  }

  // 主线表：ETF 对应主题指数的 PE 5 年分位
  function themeCell(k) {
    const t = has && D.tv && D.tv[k];
    if (!t || t.p5 == null) return '<td class="n faint">—</td>';
    const [z, tone] = zoneOf(t.p5);
    return `<td class="n" title="${t.approx ? '近似：用同主题的' : ''}${t.name}（${t.index}）PE ${f2(t.pe)}，5 年分位 ${p0(t.p5)}，全历史 ${p0(t.pall)}${t.brk ? `；${t.brk.date} 调样口径断点（PE ${f2(t.brk.pe0)} → ${f2(t.brk.pe1)}），分位只作参考` : ''}"><span class="chip ${{ up: 'ok', neutral: 'neutral', warn: 'warn', down: 'crit' }[tone]}" style="padding:0 7px">${t.approx ? '≈' : ''}${p0(t.p5)}${t.brk ? '*' : ''}</span></td>`;
  }
  const themeHead = () => has && D.tv ? '<th class="n" title="对应中证主题指数的 PE 近 5 年分位：绿 = 便宜，红 = 贵">估值分位</th>' : '';

  return { has, drawAll, judge, decisionPanel, reviewPanel, bindReview, forecastPanel, themeCell, themeHead, thermo };
})();
