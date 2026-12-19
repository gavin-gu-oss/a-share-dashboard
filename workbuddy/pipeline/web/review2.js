// ===== 复盘页新增可视化 =====
const RV = (() => {
  const R = Engine(SNAP);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const sgn = x => (x > 0 ? 'up' : x < 0 ? 'down' : '');
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const cols = [['上证指数', R.SH], ['科创50', R.KC], ['创业板指', R.ind('399006')]];
  const J = {};   // 各模块的判断，供页首「今日复盘结论」汇总
  const sv = v => (v >= 0 ? '+' : '') + v.toFixed(2);

  // 技术信号矩阵
  function matrix() {
    const trend = [
      ['均线排列', x => x.arrangement === 'bullish_alignment' ? [1, '多头'] : x.arrangement === 'bearish_alignment' ? [-1, '空头'] : [0, '交织']],
      ['价格 vs MA20', x => { const d = x.close / x.ma[20] - 1; return [clamp(d / .06, -1, 1), fmt.pct(d)]; }],
      ['MACD', x => { const a = x.macd.dif > x.macd.dea, z = x.macd.dif > 0; return [a ? (z ? 1 : .45) : (z ? -.45 : -1), `${a ? '金叉' : '死叉'} · 轴${z ? '上' : '下'}`]; }],
      ['20 日动量', x => [clamp(x.ret20z / 2.5, -1, 1), `${fmt.pct(x.ret20)}`]],
      ['涨跌宽度', x => { if (x.decShare == null) return [0, '缺数据']; const b = (x.adv - x.dec) / (x.adv + x.dec); return [b, `${Math.round(x.decShare * 100)}% 下跌`]; }],
      ['量价', x => { const u = x.q.change > 0, hv = x.vr >= 1; return [u ? (hv ? .8 : .3) : (hv ? -.8 : -.35), `${hv ? '放量' : '缩量'}${u ? '上涨' : '下跌'}`]; }],
    ];
    const rev = [
      ['RSI6', x => [clamp((50 - x.rsi6) / 30, -1, 1), `${x.rsi6.toFixed(1)}${x.rsi6 < 20 ? ' 超卖' : x.rsi6 > 80 ? ' 超买' : ''}`]],
      ['KDJ · J 值', x => [clamp((50 - x.kdj.j) / 50, -1, 1), x.kdj.j.toFixed(1)]],
      ['布林位置', x => [clamp((0.5 - x.bollPos) * 2, -1, 1), `${Math.round(x.bollPos * 100)}%`]],
    ];
    const row = ([k, f]) => `<tr><th scope="row">${k}</th>${cols.map(([, x]) => { const [v, t] = f(x); return `<td style="background:${V.div(v)};color:${V.divInk(v)}" title="${k}：${t}">${t}</td>`; }).join('')}</tr>`;
    const sum = list => cols.map(([, x]) => list.reduce((s, [, f]) => s + f(x)[0], 0) / list.length);
    const tS = sum(trend), rS = sum(rev);
    const allN = a => a.every(v => v < 0), allP = a => a.every(v => v > 0);
    const [tone, head] = allN(tS) && allP(rS) ? ['warn', '超跌有反弹条件，但趋势没转：不抢跑'] : allP(tS) && allN(rS) ? ['warn', '趋势偏多但短线过热：不追高']
      : allP(tS) ? ['up', '趋势整体偏多'] : allN(tS) ? ['down', '趋势整体偏空'] : ['neutral', '方向分化，以趋势类为准'];
    const tl = V.jd(J.matrix = { tone, head, why: `趋势类合计 ${cols.map(([n], j) => `${n} ${sv(tS[j])}`).join('、')}；反转类合计 ${cols.map(([n], j) => `${n} ${sv(rS[j])}`).join('、')}。趋势类决定方向，反转类只说明有没有反弹的条件，${allN(tS) ? '趋势类至少一项翻绿之前，反弹按反抽对待' : '两类同向时信号更可靠'}。` });
    return `<section class="panel" data-nav="信号矩阵"><div class="ph"><h2>信号矩阵</h2><span class="sub">绿 = 偏多 / 有反弹条件，红 = 偏空，颜色越深越强</span></div>${tl}
      <div class="scroll-x"><table class="mtx"><thead><tr><th></th>${cols.map(([n]) => `<th>${n}</th>`).join('')}</tr></thead>
      <tbody><tr class="grp"><td colspan="4">趋势类</td></tr>${trend.map(row).join('')}
      <tr class="sumr"><th scope="row">趋势合计</th>${tS.map(v => `<td><span class="sbar2"><i style="${v >= 0 ? `left:50%;width:${v * 50}%;background:var(--up)` : `right:50%;width:${-v * 50}%;background:var(--down)`}"></i></span>${v >= 0 ? '+' : ''}${v.toFixed(2)}</td>`).join('')}</tr>
      <tr class="grp"><td colspan="4">反转类（超卖记为绿）</td></tr>${rev.map(row).join('')}
      <tr class="sumr"><th scope="row">反转合计</th>${rS.map(v => `<td><span class="sbar2"><i style="${v >= 0 ? `left:50%;width:${v * 50}%;background:var(--up)` : `right:50%;width:${-v * 50}%;background:var(--down)`}"></i></span>${v >= 0 ? '+' : ''}${v.toFixed(2)}</td>`).join('')}</tr></tbody></table></div>
      <p class="note">趋势类看方向，反转类看反弹条件；两者同向时信号更可靠。</p></section>`;
  }

  // 相对强弱：科创50 ÷ 上证，起点 = 100；按容器宽度绘制，悬停看当日比值
  const RSD = (() => {
    const a = R.KC.c, b = R.SH.c, n = Math.min(a.length, b.length), d = R.SH.d.slice(-n);
    const r = a.slice(-n).map((v, i) => v / b.slice(-n)[i]); const base = r[0]; const y = r.map(v => v / base * 100);
    return { n, d, y, iMax: y.indexOf(Math.max(...y)), r20: y[n - 1] / y[n - 21] - 1 };
  })();
  function rs() {
    const { n, d, y, iMax, r20 } = RSD;
    const r60 = n > 60 ? y[n - 1] / y[n - 61] - 1 : null;
    return `<section class="panel" data-nav="相对强弱"><div class="ph"><h2>科创50 相对上证</h2><span class="sub">比值，${d[0]} = 100；向上 = 科创50 跑赢</span></div>
      ${V.jd(J.rs = { ...(r20 <= -0.05 ? { tone: 'down', head: '科创50 相对弱势：弹性仓位不超配' } : r20 >= 0.05 ? { tone: 'up', head: '科创50 相对强势：弹性占优' } : { tone: 'neutral', head: '两者强弱相当' }),
        why: `近 20 日科创50 相对上证 ${fmt.pct(r20)}${r60 == null ? '' : `，近 60 日 ${fmt.pct(r60)}`}，比值距 ${d[iMax].slice(5).replace('-', '/')} 的高点 ${fmt.pct(y[n - 1] / y[iMax] - 1)}。仓位按波动倒数分配，科创50 占权益 ${Math.round(R.position.kcW * 100)}%（相对强弱倾斜 ${R.position.tilt >= 0 ? '+' : ''}${Math.round(R.position.tilt * 100)} 个百分点）。` })}
      <div class="chart" id="rsbox"></div>
      <div class="facts f3"><div><span>近 20 日相对</span><b class="num ${sgn(r20)}">${fmt.pct(r20)}</b></div><div><span>距相对高点</span><b class="num down">${fmt.pct(y[n - 1] / y[iMax] - 1)}</b></div><div><span>当前比值</span><b class="num">${y[n - 1].toFixed(1)}</b></div></div></section>`;
  }
  function drawRS() {
    const box = document.querySelector('#rsbox'); if (!box) return;
    const { n, d, y, iMax } = RSD;
    const W = V.width(box, 560), H = 220, pl = 6, pr = 40, top = 22, bot = 24;
    let mn = Math.min(...y, 100), mx = Math.max(...y, 100); const pad = (mx - mn) * .08; mn -= pad; mx += pad;
    const X = i => pl + i * (W - pl - pr) / (n - 1), Y = v => top + (mx - v) / (mx - mn) * (H - top - bot);
    let g = '';
    for (let t = Math.ceil(mn / 10) * 10; t <= mx; t += 10) g += `<line x1="${pl}" x2="${W - pr}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--line)"/><text x="${W - pr + 6}" y="${Y(t) + 4}" font-size="11" fill="var(--muted)" font-family="var(--f-num)">${t}</text>`;
    g += `<line x1="${pl}" x2="${W - pr}" y1="${Y(100)}" y2="${Y(100)}" stroke="var(--muted)" stroke-width="1"/>`;
    const pts = y.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
    g += `<polygon points="${X(0)},${Y(100)} ${pts} ${X(n - 1)},${Y(100)}" fill="var(--accent)" opacity=".1"/><polyline fill="none" stroke="var(--accent)" stroke-width="2" points="${pts}"/>`;
    const ax = Math.min(W - pr - 60, Math.max(pl + 60, X(iMax)));
    g += `<circle cx="${X(iMax)}" cy="${Y(y[iMax])}" r="4" fill="var(--accent)"/><text x="${ax}" y="${Y(y[iMax]) - 9}" text-anchor="middle" font-size="11" fill="var(--ink)">${d[iMax].slice(5)} 高点 ${y[iMax].toFixed(0)}</text>`;
    g += `<circle cx="${X(n - 1)}" cy="${Y(y[n - 1])}" r="4.5" fill="var(--accent)" stroke="var(--surface)" stroke-width="2"/><text x="${X(n - 1) - 6}" y="${Y(y[n - 1]) + 17}" text-anchor="end" font-size="12" font-weight="700" fill="var(--ink)">今 ${y[n - 1].toFixed(1)}</text>`;
    [0, Math.floor(n / 2), n - 1].forEach(i => g += `<text x="${X(i)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}" font-size="11" fill="var(--muted)" font-family="var(--f-num)">${d[i].slice(2)}</text>`);
    g += `<line class="xh" x1="0" x2="0" y1="${top}" y2="${H - bot}" stroke="var(--muted)" stroke-dasharray="2 3" visibility="hidden"/><rect class="hit" x="${pl}" y="${top}" width="${W - pl - pr}" height="${H - top - bot}" fill="transparent"/>`;
    box.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="科创50 相对上证强弱">${g}</svg><div class="tip" hidden></div>`;
    const svg = box.querySelector('svg'), hit = svg.querySelector('.hit'), cross = svg.querySelector('.xh'), tip = box.querySelector('.tip');
    const showTip = ev => {
      const rc = svg.getBoundingClientRect(), sx = (ev.clientX - rc.left) / rc.width * W, i = Math.max(0, Math.min(n - 1, Math.round((sx - pl) / ((W - pl - pr) / (n - 1)))));
      cross.setAttribute('x1', X(i)); cross.setAttribute('x2', X(i)); cross.setAttribute('visibility', 'visible');
      tip.innerHTML = `<b class="num">${d[i]}</b><div class="g"><span class="mut">相对比值</span><span>${y[i].toFixed(1)}</span></div>`; tip.hidden = false;
      const px = ev.clientX - rc.left; tip.style.left = Math.max(0, Math.min(W - tip.offsetWidth, px > W / 2 ? px - tip.offsetWidth - 12 : px + 12)) + 'px'; tip.style.top = '6px';
    };
    hit.addEventListener('pointermove', showTip); hit.addEventListener('pointerdown', showTip);
    hit.addEventListener('pointerleave', () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); });
  }

  // 科技概念：主力净额条形
  function concepts() {
    const rows = SNAP.sectors.concept_watch.slice().sort((a, b) => a.main_net_inflow_cny - b.main_net_inflow_cny);
    const mx = Math.max(...rows.map(r => Math.abs(r.main_net_inflow_cny)));
    const mxc = Math.max(...rows.map(r => Math.abs(r.change_pct)));
    const cOut = rows.filter(r => r.main_net_inflow_cny < 0), cTot = fmt.yi(rows.reduce((a, r) => a + r.main_net_inflow_cny, 0)), cUp = rows.filter(r => r.change_pct > 0).length;
    const nIn = rows.length - cOut.length, fIn = nIn / rows.length, fUp = cUp / rows.length;
    const [ct, ch] = fIn >= 2 / 3 && fUp >= 2 / 3 ? ['up', '科技资金回流，且价格同步上涨：资金与价格同向'] : fIn >= 2 / 3 ? ['warn', '科技资金流入，但价格没跟上：留意承接'] : fIn <= 1 / 3 && fUp <= 1 / 3 ? ['down', '科技资金撤出，价格同步走弱'] : fIn <= 1 / 3 ? ['warn', '科技资金流出，价格暂时抗跌'] : ['neutral', '科技概念资金分化，没有合力'];
    const ctl = V.jd(J.concepts = { tone: ct, head: ch, why: `${cOut.length ? `${nIn} / ${rows.length} 个概念净流入，合计 ${cTot}；流出最多：${cOut.slice(0, 3).map(r => esc(r.name)).join('、')}` : `${rows.length} 个概念全部净流入，合计 ${cTot}；流入最多：${rows.slice(-3).reverse().map(r => esc(r.name)).join('、')}`}；${cUp} 个上涨、${rows.length - cUp} 个下跌。` });
    return `<section class="panel" data-nav="科技概念"><div class="ph"><h2>科技概念资金</h2><span class="sub">与科创50 成分高度重叠的 ${rows.length} 个概念 · 左：主力净额，右：涨跌幅</span></div>${ctl}
      <div class="cbars">${rows.map(r => { const w = Math.abs(r.main_net_inflow_cny) / mx * 100, wc = Math.abs(r.change_pct) / mxc * 100;
        return `<div class="cb"><span class="cn">${esc(r.name)}</span>
          <span class="cbar"><i style="width:${w}%;background:${r.main_net_inflow_cny >= 0 ? 'var(--up)' : 'var(--down)'}"></i></span><b class="${sgn(r.main_net_inflow_cny)}">${fmt.yi(r.main_net_inflow_cny)}</b>
          <span class="cbar sm"><i style="width:${wc}%;background:${r.change_pct >= 0 ? 'var(--up)' : 'var(--down)'};opacity:.55"></i></span><b class="${sgn(r.change_pct)}">${fmt.pct(r.change_pct / 100)}</b></div>`; }).join('')}</div>
      </section>`;
  }

  // 外围：涨跌热力格
  function globe() {
    const g = marketView(SNAP.gm), m = SNAP.macro || {}, y = m.treasury_yields, f = m.us_economy || {};
    const num = n => Number.isFinite(n) ? n : '—';
    const c = (y && y.curve_pct) || {};
    const candidate = SNAP.ust || (c['10Y'] ? { asof: y.asof, y10: c['10Y'], y30: c['30Y'], d10: y.change_10y_bp, d30: null, hist: null } : null);
    const u = candidate && candidate.asof && Number.isFinite(candidate.y10) && Number.isFinite(candidate.y30) ? candidate : null;
    const bp = d => d == null ? '<small class="faint">日变动 —</small>' : `<small class="${d > 0 ? 'neg' : d < 0 ? 'pos' : ''}">${d > 0 ? '+' : ''}${d}bp</small>`;
    const tile = (n, v, p, unit = '', inv = false) => `<div class="gt" style="background:${V.div(clamp((inv ? -p : p) / 3, -1, 1))};color:${V.divInk(clamp(p / 3, -1, 1))}" title="${esc(n)} ${v} ${fmt.pct(p / 100)}"><span>${esc(n)}</span><b>${fmt.pct(p / 100)}</b><small>${v}${unit}</small></div>`;
    const grp = (t, items) => `<div class="gg"><h3>${t}</h3><div class="gtiles">${items.join('')}</div></div>`;
    const usN = g.groups.US.filter(a => a.change_pct > 0).length, pc = a => fmt.pct(a.change_pct / 100);
    const h = u && u.hist, d20 = h && h.length > 20 ? (h[h.length - 1][1] - h[h.length - 21][1]) * 100 : null;
    const yTxt = !u ? '' : `；美债 10 年 ${u.y10.toFixed(2)}%、30 年 ${u.y30.toFixed(2)}%${d20 == null ? '' : `，10 年近 1 月${d20 >= 15 ? '上行' : d20 <= -15 ? '下行' : '横盘'}（${d20 > 0 ? '+' : ''}${Math.round(d20)}bp）`}`;
    // 外围打分：费城半导体、恒生科技、美股三大指数、VIX、美债 10 年近 1 月趋势，各记 +1 / 0 / −1
    const sc = [], add = (v, txt) => sc.push([v, txt]);
    if (g.sox) add(g.sox.change_pct > 1 ? 1 : g.sox.change_pct < -1 ? -1 : 0, `费城半导体 ${pc(g.sox)}`);
    if (g.hstech) add(g.hstech.change_pct > 1 ? 1 : g.hstech.change_pct < -1 ? -1 : 0, `恒生科技 ${pc(g.hstech)}`);
    if (g.groups.US.length === 3) add(usN >= 2 ? 1 : usN === 0 ? -1 : 0, `美股三大指数 ${usN} 涨 ${g.groups.US.length - usN} 跌`);
    if (g.vix) add(g.vix.last >= 25 || g.vix.change_pct >= 10 ? -1 : g.vix.last < 16 ? 1 : 0, `VIX ${g.vix.last.toFixed(1)}（${pc(g.vix)}）`);
    if (d20 != null) add(d20 <= -15 ? 1 : d20 >= 15 ? -1 : 0, `美债 10 年近 1 月 ${d20 > 0 ? '+' : ''}${Math.round(d20)}bp`);
    const gs = sc.reduce((a, [v]) => a + v, 0), pos = sc.filter(([v]) => v > 0).map(([, t]) => t), neg = sc.filter(([v]) => v < 0).map(([, t]) => t);
    const [gt, gh] = sc.length < 5 ? ['neutral', '外围信息不全，仅列出已取得的分项'] : gs >= 2 ? ['up', '外围偏暖，对科技情绪有支撑'] : gs <= -2 ? ['down', '外围偏弱，留意隔夜传导'] : pos.length && neg.length ? ['neutral', '外围分化，影响有限'] : ['neutral', '外围平稳，影响有限'];
    const gtl = V.jd(J.globe = { tone: gt, head: gh, why: `${pos.length ? `偏暖：${pos.join('、')}` : ''}${pos.length && neg.length ? '；' : ''}${neg.length ? `偏弱：${neg.join('、')}` : ''}${!pos.length && !neg.length ? sc.map(([, t]) => t).join('、') : ''}。外围对 A 股次日的影响尚未检验，只作背景。` });
    return `<section class="panel" data-nav="外围"><div class="ph"><h2>外围环境</h2><span class="sub">颜色 = 当日涨跌（±3% 封顶），绿涨红跌；VIX 反向，上升记红</span></div>${gtl}
      ${grp('股指', [...g.groups.US, ...g.groups.APAC.flatMap(a => /恒生指数/.test(a.name) && g.hstech ? [a, g.hstech] : [a]), ...g.groups.EU].map(a => tile(a.name.replace('恒生科技指数', '恒生科技').replace('指数', '').replace('综合', ''), fmt.pt(a.last), a.change_pct)))}
      ${grp('美股科技', [...(g.sox ? [tile('费城半导体', fmt.pt(g.sox.last), g.sox.change_pct)] : []), ...g.us_megacap.map(a => tile(a.name, a.last.toFixed(2), a.change_pct))])}
      ${grp('商品 · 汇率 · 波动', [...g.commodities.map(a => tile(a.name.replace('(XAU)', '').replace('(XAG)', ''), fmt.pt(a.last), a.change_pct)), ...g.fx.slice(0, 3).map(a => tile(a.name, a.last.toFixed(4), a.change_pct)), ...g.groups.FX.slice(0, 1).map(a => tile('美元指数', a.last.toFixed(2), a.change_pct)), g.vix ? tile('VIX', g.vix.last.toFixed(2), g.vix.change_pct, '', true) : '<div class="gt"><span>VIX</span><b>—</b><small>数据缺失</small></div>'])}
      <div class="rates2">
        ${u ? `<div class="gg" style="margin:0"><h3>美债收益率 · 10 年 / 30 年 <span class="faint" style="font-weight:500;letter-spacing:0">截至 ${u.asof.slice(5).replace('-', '/')} · ${esc(u.src || '')}</span></h3>
          <div class="ustg"><div style="min-width:0">${ustTable(u)}</div><div style="min-width:0">${u.hist ? ustChart(u.hist) : ''}</div></div>
          <p class="note">趋势按近 20 个交易日的变动划分：收益率 ≥ +15bp 为上行、≤ −15bp 为下行，其余为横盘；利差 ≥ +10bp 为走陡、≤ −10bp 为走平。分位 = 最新值在近 ${u.hist ? u.hist.length : '—'} 个交易日里的位置。只作描述，没有做过对 A 股的预测检验。</p></div>` : ''}
        <div class="rkv r4"><div><span>联储目标区间</span><b>${f.fed_funds?.target_lower_pct?.toFixed(2) ?? '—'}–${f.fed_funds?.target_upper_pct?.toFixed(2) ?? '—'}%</b></div><div><span>下次决议</span><b>${(f.fomc_calendar?.next || '—').slice(5) || '—'}</b></div>
          <div><span>CPI / 核心</span><b>${num(f.cpi_yoy_pct)}% / ${num(f.core_cpi_yoy_pct)}%</b></div><div><span>失业率 · 非农</span><b>${num(f.unemployment_rate_pct)}% · ${num(f.nonfarm_payrolls_chg_k)}k</b></div></div>
      </div></section>`;
  }
  function ustTable(u) {
    const h = u.hist, n = h ? h.length : 0;
    const bpc = (d, strong) => d == null ? '<span class="faint">—</span>' : `<span class="${d > 0 ? 'neg' : d < 0 ? 'pos' : ''}"${strong ? ' style="font-weight:700"' : ''}>${d > 0 ? '+' : ''}${Math.round(d)}</span>`;
    const ch = (k, col) => n > k ? (h[n - 1][col] - h[n - 1 - k][col]) * 100 : null;
    const sp = r => (r[2] - r[1]) * 100, chs = k => n > k ? sp(h[n - 1]) - sp(h[n - 1 - k]) : null;
    const trend = (d, th, w) => d == null ? '<span class="faint">—</span>' : d >= th ? `<span class="chip crit">${w[0]}</span>` : d <= -th ? `<span class="chip ok">${w[1]}</span>` : `<span class="chip neutral">${w[2]}</span>`;
    const rng = col => { if (!n) return '—'; const v = h.map(r => col === 's' ? sp(r) : r[col]), last = v[n - 1], lo = Math.min(...v), hi = Math.max(...v), pc = v.filter(x => x <= last).length / n;
      return col === 's' ? `${Math.round(lo)}–${Math.round(hi)}bp<br><span class="faint">${Math.round(pc * 100)}% 分位</span>` : `${lo.toFixed(2)}–${hi.toFixed(2)}%<br><span class="faint">${Math.round(pc * 100)}% 分位</span>`; };
    const row = (nm, last, d1, col) => `<tr><td><b>${nm}</b></td><td class="n num"><b>${last}</b></td>${[1, 5, 20, 60].map(k => `<td class="n num">${k === 1 && d1 != null ? bpc(d1, true) : bpc(col === 's' ? chs(k) : ch(k, col), k === 1)}</td>`).join('')}<td class="n num">${rng(col)}</td><td>${col === 's' ? trend(chs(20), 10, ['走陡', '走平', '稳定']) : trend(ch(20, col), 15, ['上行', '下行', '横盘'])}</td></tr>`;
    return `<div class="scroll-x"><table class="ustt" style="min-width:560px"><thead><tr><th>期限</th><th class="n">最新</th><th class="n">1 日</th><th class="n">1 周</th><th class="n">1 月</th><th class="n">3 月</th><th class="n">${n} 日区间</th><th>近 1 月</th></tr></thead><tbody>
      ${row('10 年', u.y10.toFixed(2) + '%', u.d10, 1)}${row('30 年', u.y30.toFixed(2) + '%', u.d30, 2)}${n ? row('30 年 − 10 年', Math.round(sp(h[n - 1])) + 'bp', null, 's') : ''}</tbody></table></div>
      <div class="faint" style="font-size:11.5px;margin-top:4px">变动单位：基点（bp），红 = 上升（对股市偏紧），绿 = 下降</div>`;
  }
  function ustChart(h) {
    const W = 420, H = 170, pl = 34, pr = 52, top = 12, bot = 22, n = h.length;
    const all = h.flatMap(r => [r[1], r[2]]), mn = Math.min(...all) - .05, mx = Math.max(...all) + .05;
    const X = i => pl + i * (W - pl - pr) / (n - 1), Y = v => top + (mx - v) / (mx - mn) * (H - top - bot);
    const line = (k, col) => `<polyline fill="none" stroke="${col}" stroke-width="2" points="${h.map((r, i) => `${X(i).toFixed(1)},${Y(r[k]).toFixed(1)}`).join(' ')}"/>`;
    let g = '';
    const st = (mx - mn) > .6 ? .2 : .1;
    for (let t = Math.ceil(mn / st) * st; t <= mx; t += st) g += `<line x1="${pl}" x2="${W - pr}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--line)"/><text x="${pl - 4}" y="${Y(t) + 3.5}" text-anchor="end" font-size="10" fill="var(--faint)">${t.toFixed(1)}</text>`;
    g += line(2, 'var(--c-kc)') + line(1, 'var(--accent)');
    const L = h[n - 1];
    g += `<text x="${W - pr + 4}" y="${Y(L[2]) + 4}" font-size="10.5" font-weight="700" fill="var(--c-kc)">30Y ${L[2].toFixed(2)}</text><text x="${W - pr + 4}" y="${Y(L[1]) + 4}" font-size="10.5" font-weight="700" fill="var(--accent)">10Y ${L[1].toFixed(2)}</text>`;
    g += `<text x="${pl}" y="${H - 5}" font-size="10" fill="var(--faint)">${h[0][0].slice(5).replace('-', '/')}</text><text x="${W - pr}" y="${H - 5}" text-anchor="end" font-size="10" fill="var(--faint)">${L[0].slice(5).replace('-', '/')}</text>`;
    const cw = (W - pl - pr) / (n - 1);
    h.forEach((r, i) => { g += `<rect x="${(X(i) - cw / 2).toFixed(1)}" y="${top}" width="${cw.toFixed(1)}" height="${H - top - bot}" fill="transparent"><title>${r[0]}  10 年 ${r[1].toFixed(2)}%  ·  30 年 ${r[2].toFixed(2)}%</title></rect>`; });
    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" role="img" aria-label="美债 10 年与 30 年收益率，近 ${n} 个交易日">${g}</svg>
      <div class="legend" style="margin-top:2px"><span><i style="background:var(--accent)"></i>10 年</span><span><i style="background:var(--c-kc)"></i>30 年</span><span class="faint">近 ${n} 个交易日，悬停看每日数值</span></div>`;
  }
  function spark(code) {
    const k = SNAP.k[code]; if (!k) return '';
    const c = k.slice(-60).map(b => b[4]), mn = Math.min(...c), mx = Math.max(...c);
    const pts = c.map((v, i) => `${(i / (c.length - 1) * 120).toFixed(1)},${(3 + (mx - v) / (mx - mn) * 30).toFixed(1)}`).join(' ');
    const col = c[c.length - 1] >= c[0] ? 'var(--up)' : 'var(--down)';
    return `<svg viewBox="0 0 120 36" class="tspark" aria-hidden="true"><polygon points="0,36 ${pts} 120,36" fill="${col}" opacity=".1"/><polyline fill="none" stroke="${col}" stroke-width="1.5" points="${pts}"/></svg>`;
  }

  return { matrix, rs, drawRS, concepts, globe, spark, J };
})();
