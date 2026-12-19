// ===== 2026-12-18a 补短板：今日三句话、资金与情绪、盈利、政策日历与汇率、本周周报（只作信息，不进仓位规则） =====
const PRO = (() => {
  const X = (typeof FC !== 'undefined' && FC.pro) || null;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const sgn = x => (x > 0 ? 'up' : x < 0 ? 'down' : '');
  const md = d => d ? d.slice(5).replace('-', '/') : '—';
  const wk = d => '周' + '日一二三四五六'[new Date(d + 'T12:00:00Z').getUTCDay()];
  const yi = (x, d = 0) => x == null ? '<span class="faint">—</span>' : `<span class="num ${sgn(x)}">${x > 0 ? '+' : ''}${(x / 1e8).toFixed(d)} 亿</span>`;
  const pc = (x, d = 1) => x == null ? '<span class="faint">—</span>' : `<span class="num ${sgn(x)}">${x > 0 ? '+' : ''}${(+x).toFixed(d)}%</span>`;
  const pctile = x => x == null ? '—' : `${Math.round(x)}% 分位`;
  const J = { flows: X && X.flows && X.flows.judge, earn: X && X.earn && X.earn.judge, policy: X && X.policy && X.policy.judge };
  const miss = nm => `<p class="note">${nm}本次未取到（公开接口暂不可用），其余模块不受影响。</p>`;

  // ---------- 小图：折线（可加参考线）、柱状 ----------
  function line(h, { color = 'var(--accent)', unit = '', dec = 0, label = '', ref = null, refLabel = '' } = {}) {
    if (!h || h.length < 2) return '';
    const W = 420, H = 150, pl = 40, pr = 56, top = 10, bot = 20, n = h.length, v = h.map(r => r[1]);
    let mn = Math.min(...v), mx = Math.max(...v); if (ref != null) { mn = Math.min(mn, ref); mx = Math.max(mx, ref); }
    const pad = (mx - mn) * .08 || 1; mn -= pad; mx += pad;
    const Xp = i => pl + i * (W - pl - pr) / (n - 1), Y = y => top + (mx - y) / (mx - mn) * (H - top - bot);
    const f = y => (+y).toLocaleString('zh-CN', { maximumFractionDigits: dec, minimumFractionDigits: dec });
    let g = '';
    [mn + pad, (mn + mx) / 2, mx - pad].forEach(t => { g += `<line x1="${pl}" x2="${W - pr}" y1="${Y(t).toFixed(1)}" y2="${Y(t).toFixed(1)}" stroke="var(--line)"/><text x="${pl - 4}" y="${(Y(t) + 3.5).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--faint)">${f(t)}</text>`; });
    if (ref != null) g += `<line x1="${pl}" x2="${W - pr}" y1="${Y(ref).toFixed(1)}" y2="${Y(ref).toFixed(1)}" stroke="var(--muted)" stroke-dasharray="4 3"/><text x="${W - pr + 4}" y="${(Y(ref) + 12).toFixed(1)}" font-size="10" fill="var(--muted)">${refLabel}</text>`;
    const pts = h.map((r, i) => `${Xp(i).toFixed(1)},${Y(r[1]).toFixed(1)}`).join(' ');
    g += `<polygon points="${pl},${H - bot} ${pts} ${W - pr},${H - bot}" fill="${color}" opacity=".08"/><polyline fill="none" stroke="${color}" stroke-width="2" points="${pts}"/>`;
    const L = h[n - 1];
    g += `<circle cx="${Xp(n - 1).toFixed(1)}" cy="${Y(L[1]).toFixed(1)}" r="3" fill="${color}"/><text x="${W - pr + 4}" y="${(Y(L[1]) + 4).toFixed(1)}" font-size="10.5" font-weight="700" fill="${color}">${f(L[1])}${unit}</text>`;
    g += `<text x="${pl}" y="${H - 5}" font-size="10" fill="var(--faint)">${h[0][0].slice(2, 7).replace('-', '/')}</text><text x="${W - pr}" y="${H - 5}" text-anchor="end" font-size="10" fill="var(--faint)">${md(L[0])}</text>`;
    const cw = (W - pl - pr) / (n - 1), step = Math.max(1, Math.floor(n / 120));
    for (let i = 0; i < n; i += step) g += `<rect x="${(Xp(i) - cw * step / 2).toFixed(1)}" y="${top}" width="${(cw * step).toFixed(1)}" height="${H - top - bot}" fill="transparent"><title>${h[i][0]}  ${f(h[i][1])}${unit}</title></rect>`;
    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" role="img" aria-label="${esc(label)}">${g}</svg>`;
  }
  function bars(h, { label = '', hi = null } = {}) {
    if (!h || h.length < 2) return '';
    const W = 420, H = 150, pl = 40, pr = 8, top = 10, bot = 20, n = h.length, v = h.map(r => r[1]), mx = Math.max(...v) * 1.05;
    const bw = (W - pl - pr) / n, Y = y => top + (1 - y / mx) * (H - top - bot);
    let g = '';
    [mx / 1.05, mx / 2.1].forEach(t => { g += `<line x1="${pl}" x2="${W - pr}" y1="${Y(t).toFixed(1)}" y2="${Y(t).toFixed(1)}" stroke="var(--line)"/><text x="${pl - 4}" y="${(Y(t) + 3.5).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--faint)">${(t / 1e12).toFixed(1)}万亿</text>`; });
    const q = hi != null ? [...v].sort((a, b) => a - b)[Math.floor(v.length * hi)] : null;
    h.forEach((r, i) => { const y = Y(r[1]); g += `<rect x="${(pl + i * bw).toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(.6, bw - .4).toFixed(1)}" height="${(H - bot - y).toFixed(1)}" fill="${i === n - 1 ? 'var(--accent)' : q != null && r[1] >= q ? 'var(--warn)' : 'var(--faint)'}" opacity="${i === n - 1 ? 1 : .55}"><title>${r[0]}  ${(r[1] / 1e8).toFixed(0)} 亿</title></rect>`; });
    g += `<text x="${pl}" y="${H - 5}" font-size="10" fill="var(--faint)">${h[0][0].slice(2, 7).replace('-', '/')}</text><text x="${W - pr}" y="${H - 5}" text-anchor="end" font-size="10" fill="var(--faint)">${md(h[n - 1][0])}</text>`;
    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" role="img" aria-label="${esc(label)}">${g}</svg>`;
  }
  // 发散条：正值向右（流入），负值向左
  const dbar = (v, mx) => { if (v == null || !mx) return '<span class="bar"></span>'; const w = Math.min(1, Math.abs(v) / mx) * 50;
    return `<span class="bar"><i style="${v >= 0 ? `left:50%;width:${w}%;background:var(--up)` : `right:50%;width:${w}%;background:var(--down)`}"></i></span>`; };
  const kv = (k, v, s = '') => `<div><span>${k}</span><b>${v}</b>${s ? `<small class="faint" style="display:block;font-size:11px">${s}</small>` : ''}</div>`;

  // ---------- 今日三句话（决策页） ----------
  function brief(R, T) {
    const S = R.stance, P = R.position, rows = [];
    const nm = c => c === '000001' ? '上证' : '科创50';
    const hold = c => T && T.rules && T.rules[c] && T.rules[c].mode === 'hold';
    const rs = c => { const x = T && T.idx[c]; if (!x) return '—'; return hold(c) ? '固定持有' : `右侧${x.rside ? x.rside.label : '—'}${x.rside ? `（质量分 ${x.rside.q}/4）` : ''}`; };
    rows.push(['结论', `${esc(S.posture || '立场')}：<b>${esc(S.t)}</b>。目标权益仓位 ${Math.round(P.center)}%（上证 ${Math.round(P.sh)}% + 科创50 ${Math.round(P.kc)}%）；上证${rs('000001')}，科创50 ${rs('000688')}。`]);
    const why = [];
    if (T) why.push(`阶段 上证「${T.idx['000001'].stage.k}」、科创50「${T.idx['000688'].stage.k}」`);
    if (J.flows) why.push(`资金${J.flows.tag}`);
    if (J.earn) why.push(J.earn.tag);
    if (J.policy) why.push(J.policy.tag === '平稳' ? '外部平稳' : J.policy.tag);
    why.push(`风险分 ${Math.round(R.risk)}${P.riskAlert ? '（报警，不改仓位）' : ''}`);
    rows.push(['依据', why.join('；') + '。资金、盈利、汇率只作参考，不改仓位（回测里加进规则没有改善）。']);
    const watch = [];
    if (T) ['000688', '000001'].forEach(c => { const x = T.idx[c], close = SNAP.idx[c].q.last;
      if (!hold(c) && x.rside) watch.push(`${nm(c)}离场线 MA20 <b class="num">${Math.round(x.rside.ma20)}</b>（距 ${((x.rside.ma20 / close - 1) * 100).toFixed(1)}%，连续 2 日收在其下离场${x.rside.below ? `，已 ${x.rside.below} 日` : ''}）`);
      else if (x.invalid) watch.push(`${nm(c)}失效位 <b class="num">${Math.round(x.invalid.v)}</b>（距 ${((x.invalid.v / close - 1) * 100).toFixed(1)}%）`); });
    const ev = X && X.policy ? X.policy.cal.filter(e => e.d > SNAP.date && e.imp >= 2).slice(0, 2) : [];
    if (ev.length) watch.push('事件 ' + ev.map(e => `${md(e.d)} ${esc(e.k)}${e.src === '惯例' ? '（约）' : ''}`).join('、'));
    rows.push(['盯什么', watch.join('；') + '。']);
    return `<section class="panel" data-nav="三句话"><div class="ph"><h2>今日三句话</h2><span class="sub">结论 · 依据 · 盯什么，全部来自本页的规则与数据</span></div>
      <div class="brief">${rows.map(([k, v]) => `<div class="br3"><span class="chip neutral">${k}</span><p>${v}</p></div>`).join('')}</div></section>`;
  }

  // ---------- AI 盘面解读（只在 Claude 版由定时任务注入；不进规则、summary 与存档） ----------
  function narr() {
    const N = typeof NARR !== 'undefined' ? NARR : null;
    if (!N || N.date !== SNAP.date || !Array.isArray(N.points) || !N.points.length) return '';
    return `<section class="panel" data-nav="盘面解读"><div class="ph"><h2>盘面解读</h2><span class="sub">AI 根据本页数据撰写，只作参考；不改任何数字、仓位与规则，不进存档</span></div>
      <ul class="narr">${N.points.map(p => `<li><span class="chip neutral">${esc(p.k)}</span> ${esc(p.t)}</li>`).join('')}</ul>
      ${N.by ? `<p class="note">撰写：${esc(N.by)}</p>` : ''}</section>`;
  }

  // ---------- 资金与情绪（复盘页） ----------
  function flowPanel() {
    const f = X && X.flows; if (!f) return `<section class="panel" data-nav="资金与情绪"><div class="ph"><h2>资金与情绪</h2></div>${miss('资金与情绪')}</section>`;
    let h = V.jd(f.judge);
    if (f.micro) { const m = f.micro;
      h += `<h4 class="h4" style="margin-top:6px">情绪温度 <span class="faint" style="font-weight:500">全 A ${m.n} 只，与涨跌家数同一批行情</span></h4>
        <div class="rkv r4">${kv('中位数涨跌', pc(m.median_pct, 2), '一半股票好于这个数')}${kv('涨停 / 跌停', `<span class="up">${m.limit_up}</span> / <span class="down">${m.limit_down}</span>`, 'N / C 新股不计')}${kv('大涨 / 大跌（±5%）', `<span class="up">${m.big_up}</span> / <span class="down">${m.big_down}</span>`)}${kv('成交前 5% 个股占比', m.top5pct_amt_share != null ? m.top5pct_amt_share + '%' : '—', '越高越抱团')}</div>`; }
    if (f.etf) {
      const g = f.etf.groups, mx = Math.max(...g.map(x => Math.abs(x.d5 || 0)));
      h += `<h4 class="h4" style="margin-top:6px">ETF 估算净申赎 <span class="faint" style="font-weight:500">截至 ${md(f.etf.asof)} · 上交所份额 × 最新价</span></h4>
        <div class="scroll-x"><table class="ptab" style="min-width:560px"><thead><tr><th>类别</th><th class="n">规模</th><th class="n">1 日</th><th class="n">5 日</th><th style="width:26%">5 日方向</th><th class="n">20 日</th></tr></thead><tbody>
        ${g.map(x => `<tr><td>${esc(x.name)}<br><span class="faint" style="font-size:11px">${x.codes.length} 只</span></td><td class="n num">${(x.value / 1e8).toFixed(0)} 亿</td><td class="n">${yi(x.d1, 1)}</td><td class="n">${yi(x.d5, 1)}</td><td>${dbar(x.d5, mx)}</td><td class="n">${yi(x.d20)}</td></tr>`).join('')}
        </tbody></table></div><p class="note">${esc(f.etf.note)}${Object.keys(f.etf.split_adj || {}).length ? `；已按拆分折算：${Object.keys(f.etf.split_adj).join('、')}` : ''}${(f.etf.unchecked || []).length ? `；拆分记录未查到、不计入：${f.etf.unchecked.join('、')}` : ''}。</p>`;
    }
    const cells = [];
    if (f.turnover) { const t = f.turnover; cells.push(`<div class="pcell"><h4 class="h4">全 A 成交额 <span class="faint" style="font-weight:500">中证全指 · 截至 ${md(t.asof)}</span></h4>
      <div class="rkv r3">${kv('当日', `${(t.last / 1e8).toFixed(0)} 亿`, pctile(t.pct1y) + '（1 年）')}${kv('5 / 20 日均', `${(t.avg5 / 1e8).toFixed(0)} / ${(t.avg20 / 1e8).toFixed(0)} 亿`, `20 日均 ${pctile(t.pct1y_20)}`)}${kv('全 A PE', t.pe ? t.pe.toFixed(2) : '—', t.pe_pct3y != null ? `3 年 ${pctile(t.pe_pct3y)}` : '')}</div>
      ${bars(t.hist, { label: '全 A 近一年成交额', hi: .9 })}<div class="legend"><span><i style="background:var(--warn)"></i>近一年前 10% 的天量</span><span><i style="background:var(--accent)"></i>最新</span></div></div>`); }
    if (f.margin) { const m = f.margin; cells.push(`<div class="pcell"><h4 class="h4">两融 <span class="faint" style="font-weight:500">沪深交易所 · 截至 ${md(m.asof)}（T+1）</span></h4>
      <div class="rkv r3">${kv('两融余额', `${(m.bal / 1e12).toFixed(2)} 万亿`, `5 日 ${(m.d5 / 1e8).toFixed(0)} 亿 · 20 日 ${(m.d20 / 1e8).toFixed(0)} 亿`)}${kv('融资买入占成交', m.buy_share != null ? m.buy_share.toFixed(1) + '%' : '—', pctile(m.buy_share_pct1y) + '（1 年）')}${kv('融资余额 / 流通市值', m.ratio != null ? m.ratio.toFixed(2) + '%' : '—', pctile(m.ratio_pct1y) + '（1 年）')}</div>
      ${line(m.hist, { color: 'var(--c-kc)', unit: ' 亿', label: '两融余额近一年' })}</div>`); }
    if (cells.length) h += `<div class="cols" style="gap:24px;margin-top:10px">${cells.join('')}</div>`;
    if (f.basis) {
      const rows = f.basis.rows;
      h += `<h4 class="h4" style="margin-top:14px">股指期货年化基差 <span class="faint" style="font-weight:500">负 = 贴水；贴水越深，对冲或看空的需求越重</span></h4>
        <div class="scroll-x"><table class="ptab" style="min-width:560px"><thead><tr><th>品种</th><th class="n">现货</th><th>参考合约</th><th class="n">年化</th>${rows[0].contracts.map((_, i) => `<th class="n">${['当月', '次月', '季月 1', '季月 2'][i] || ''}</th>`).join('')}</tr></thead><tbody>
        ${rows.map(r => `<tr><td><b>${r.p}</b> ${esc(r.name)}</td><td class="n num">${r.spot.toFixed(1)}</td><td class="num">${r.ref || '—'}</td><td class="n"><b>${pc(r.ann, 1)}</b></td>${r.contracts.map(c => `<td class="n num" title="${c.code} 到期 ${c.expiry}，${c.days} 天">${c.ann != null ? pc(c.ann, 1) : `<span class="faint">${pc(c.basis, 2)}</span>`}<br><span class="faint" style="font-size:11px">${c.code} · ${c.days}天</span></td>`).join('')}</tr>`).join('')}
        </tbody></table></div><p class="note">${esc(f.basis.note)}。距到期不足 10 天的合约只显示未年化的基差（灰色）。基差每天存档，攒够样本后再检验它对次日涨跌有没有信息。</p>`;
    }
    if (f.crowd) h += `<h4 class="h4" style="margin-top:14px">成交集中度 <span class="faint" style="font-weight:500">${esc(f.crowd.note)}</span></h4>
      <div class="stackbar">${f.crowd.top5.map((x, i) => `<i style="width:${x.share}%;opacity:${1 - i * .14}" title="${esc(x.name)} ${x.share}%"></i>`).join('')}</div>
      <div class="legend">${f.crowd.top5.map(x => `<span>${esc(x.name)} ${x.share}%</span>`).join('')}<span class="faint">前 5 合计 ${f.crowd.top5_share}%（${f.crowd.n} 个行业）</span></div>`;
    return `<section class="panel" data-nav="资金与情绪"><div class="ph"><h2>资金与情绪</h2><span class="sub">情绪温度 · ETF 申赎 · 两融 · 期指基差 · 成交额 · 集中度</span></div>${h}</section>`;
  }

  // ---------- 盈利（复盘页 · 估值段） ----------
  function earnPanel() {
    const e = X && X.earn; if (!e) return `<section class="panel" data-nav="盈利"><div class="ph"><h2>盈利</h2></div>${miss('盈利模块')}</section>`;
    let h = V.jd(e.judge);
    const ix = [['000001', '上证指数', 'var(--c-sh)'], ['000688', '科创50', 'var(--c-kc)']].filter(([c]) => e.idx[c]);
    if (ix.length) h += `<div class="cols" style="gap:24px">${ix.map(([c, nm, col]) => { const x = e.idx[c];
      return `<div class="pcell"><h4 class="h4">${nm} 隐含盈利 <span class="faint" style="font-weight:500">3 年前 = 100 · 截至 ${md(x.asof)}</span></h4>
        <div class="rkv r3">${kv('同比', pc(x.yoy))}${kv('3 个月', pc(x.m3))}${kv('最新', x.hist ? x.hist[x.hist.length - 1][1].toFixed(1) : '—')}</div>${line(x.hist, { color: col, dec: 0, ref: 100, refLabel: '3 年前', label: nm + '隐含盈利' })}</div>`; }).join('')}</div>`;
    const t = e.themes || [];
    if (t.length) {
      const mx = Math.max(...t.map(r => Math.abs(r.yoy || 0)), 1);
      const tg = r => r.tag === '共振' ? '<span class="chip ok">共振</span>' : r.tag === '只有动量' ? '<span class="chip warn">只有动量</span>' : r.tag ? `<span class="chip neutral">${r.tag}</span>` : '';
      h += `<h4 class="h4" style="margin-top:14px">主题指数：盈利同比 × 动量排名 <span class="faint" style="font-weight:500">${t.length} 个，按盈利同比排序</span></h4>
        <div class="scroll-x"><table class="ptab collapsed" id="pro-earn" style="min-width:560px"><thead><tr><th>主题</th><th class="n">动量排名</th><th class="n">盈利同比</th><th style="width:28%"></th><th class="n">3 个月</th><th>读法</th></tr></thead><tbody>
        ${t.map((r, i) => `<tr class="${i >= 12 ? 'xrow' : ''}"><td>${esc(r.name)}</td><td class="n num">${r.rank || '—'}</td><td class="n">${pc(r.yoy)}</td><td>${dbar(r.yoy, mx)}</td><td class="n">${pc(r.m3)}</td><td>${tg(r)}</td></tr>`).join('')}
        </tbody></table></div>${t.length > 12 ? `<button class="pill" type="button" data-expand="pro-earn">展开全部 ${t.length} 个</button>` : ''}
        <p class="note">动量排名 = 主线 1 周期限的排名（1 = 最强）。共振 = 动量前 10 且盈利同比为正；只有动量 = 动量前 10 但盈利同比为负，涨势缺少业绩支撑；盈利改善但没涨 = 动量后 10 但盈利同比 &gt; 10%。全收益指数（红利低波、银行）的隐含盈利含分红再投资，会偏高几个百分点。</p>`;
    }
    if (e.cons) { const c = e.cons;
      h += `<h4 class="h4" style="margin-top:14px">一致预期修正 <span class="faint" style="font-weight:500">科创50、上证50 成分股的机构一致预期 EPS，与 30 天前的存档比</span></h4>`
        + (c.status === 'ok' ? `<div class="rkv r3">${Object.values(c.groups).map(g => kv(g.name, `<span class="up">${g.up}</span> 上调 / <span class="down">${g.down}</span> 下调`, `修正广度 ${g.breadth > 0 ? '+' : ''}${g.breadth}%（对比 ${md(c.base)}）`)).join('')}</div>`
          : `<p class="note">${esc(c.status)}。来源：东方财富 RPT_WEB_RESPREDICT。</p>`); }
    const f = e.fcst;
    if (f && f.periods) {
      h += `<h4 class="h4" style="margin-top:14px">业绩预告 <span class="faint" style="font-weight:500">全市场，按公司取最新一条</span></h4>
        <div class="cols" style="gap:24px">${f.periods.map(p => { const n = p.n || 1;
          return `<div class="pcell"><div class="kvline"><b>${p.period.slice(0, 4)} ${p.period.endsWith('12-31') ? '年报' : p.period.endsWith('06-30') ? '半年报' : p.period.endsWith('09-30') ? '三季报' : '一季报'}</b><span class="faint">${p.n} 家${p.last ? `，最新公告 ${md(p.last)}` : ''}</span></div>
            <div class="stackbar"><i style="width:${p.good / n * 100}%;background:var(--up)"></i><i style="width:${p.other / n * 100}%;background:var(--faint)"></i><i style="width:${p.bad / n * 100}%;background:var(--down)"></i></div>
            <div class="legend"><span><i style="background:var(--up)"></i>预喜 ${p.good}（${Math.round(p.good / n * 100)}%）</span><span><i style="background:var(--down)"></i>预忧 ${p.bad}</span><span class="faint">其他 ${p.other}</span></div>
            ${p.kc50.length ? `<div class="note" style="margin-top:4px">科创50 成分：${p.kc50.slice(0, 8).map(r => `${esc(r.name)}「${esc(r.type)}」${r.lo != null ? ` ${r.lo.toFixed(0)}~${(r.hi ?? r.lo).toFixed(0)}%` : ''}`).join('；')}${p.kc50.length > 8 ? ` 等 ${p.kc50.length} 家` : ''}</div>` : '<div class="note" style="margin-top:4px">科创50 成分暂无预告</div>'}</div>`; }).join('')}</div>
        <p class="note">${esc(f.note)}。年报预告集中在 1 月，12 月披露的家数少，比例参考价值有限。来源：${esc(f.src)}。</p>`;
    }
    return `<section class="panel" data-nav="盈利"><div class="ph"><h2>盈利</h2><span class="sub">隐含盈利 = 收盘 ÷ 中证 PE；调样日按链接处理</span></div>${h}</section>`;
  }

  // ---------- 政策与事件日历 + 汇率（复盘页 · 外部环境段） ----------
  function policyPanel() {
    const p = X && X.policy; if (!p) return `<section class="panel" data-nav="政策日历"><div class="ph"><h2>政策日历与汇率</h2></div>${miss('政策日历')}</section>`;
    let h = V.jd(p.judge);
    const cal = p.cal.filter(e => e.d > SNAP.date), sure = cal.filter(e => e.src !== '惯例'), est = cal.filter(e => e.src === '惯例');
    const star = n => '●'.repeat(n) + '<span class="faint">' + '●'.repeat(3 - n) + '</span>';
    const tb = (list, t) => list.length ? `<h4 class="h4" style="margin-top:6px">${t}</h4><div class="scroll-x"><table class="ptab" style="min-width:520px"><thead><tr><th>日期</th><th>事件</th><th>重要度</th><th>说明</th><th>来源</th></tr></thead><tbody>
      ${list.map(e => `<tr><td class="num">${md(e.d)} <span class="faint">${wk(e.d)}</span></td><td><b>${esc(e.k)}</b></td><td style="font-size:10px;letter-spacing:1px;color:var(--accent)">${star(e.imp)}</td><td class="note" style="margin:0">${esc(e.note)}</td><td><span class="chip ${e.src === '官方' ? 'ok' : e.src === '规则' ? 'neutral' : 'warn'}">${e.src}</span></td></tr>`).join('')}</tbody></table></div>` : '';
    if (p.quad) { const q = p.quad;
      h += `<h4 class="h4" style="margin-top:6px">宏观象限 <span class="faint" style="font-weight:500">${esc(q.note)}</span></h4>
        <div class="quad">${[['信用改善', '货币宽松'], ['信用改善', '货币偏紧'], ['信用收紧', '货币宽松'], ['信用收紧', '货币偏紧']].map(([c, m]) => `<div class="${c === q.credit && m === q.money ? 'on' : ''}"><b>${c} · ${m}</b></div>`).join('')}</div>
        <p class="note" style="margin-top:6px"><b>${esc(q.k)}</b>：${esc(q.read)}。M1 − M2 剪刀差 ${q.m1m2}（${q.m_asof}，3 个月 ${q.m1m2_3m > 0 ? '+' : ''}${q.m1m2_3m}）；10 年国债 ${q.y10}%（60 日 ${q.dy10_bp > 0 ? '+' : ''}${q.dy10_bp}bp，截至 ${md(q.y_asof)}）。</p>`; }
    h += tb(sure, '确定日期（官方 / 规则）') + tb(est, '惯例推算（日期可能差 1–3 天，以官方发布日程为准）');
    if (p.cnh) { const c = p.cnh;
      h += `<h4 class="h4" style="margin-top:14px">离岸人民币 USDCNH <span class="faint" style="font-weight:500">截至 ${md(c.asof)} · 数值上升 = 人民币贬值</span></h4>
        <div class="cols" style="gap:24px"><div class="rkv r4">${kv('最新', c.last.toFixed(4))}${kv('5 日', pc(c.d5, 2))}${kv('20 日', pc(c.d20, 2))}${kv('60 日', pc(c.d60, 2))}</div>
        <div>${line(c.hist, { color: 'var(--accent)', dec: 3, label: '离岸人民币近一年' })}<div class="legend"><span class="faint">近一年 ${pctile(c.pct1y)}；${esc(c.src)}</span></div></div></div>`; }
    return `<section class="panel" data-nav="政策日历"><div class="ph"><h2>政策日历与汇率</h2><span class="sub">宏观象限 · 未来 45 天事件（官方 / 规则 / 惯例分开列）· 离岸人民币</span></div>${h}</section>`;
  }

  // ---------- 本周周报（阶段复盘页） ----------
  function weeklyPanel() {
    const saved = X && X.weekly; if (!saved) return '';
    const w = {...saved, stance:(FC.ledger?.stance || []).filter(r=>r.date>=saved.start && r.date<=saved.end && r.src==='当日生成')};
    const done = w.stance.filter(x=>x.verdict);
    const rows = modelRows(saved.start,saved.end);
    w.lines = saved.lines.map(l=>l.startsWith('立场：') ? `当日生成立场 ${w.stance.length} 次，已检验 ${done.length} 次（对 ${done.filter(s=>s.verdict==='对').length} · 错 ${done.filter(s=>s.verdict==='错').length} · 中性 ${done.filter(s=>s.verdict==='中性').length}），回算不计。` :
      l.startsWith('本周到期的区间预测') ? `本周到期的模型区间预测 ${rows.length} 条，80% 区间覆盖 ${rows.filter(r=>r.hit80).length} 条。` : l);
    const ix = Object.values(w.idx || {});
    const lab = { 0: '空仓', 0.5: '半仓', 1: '满仓' };
    return `<section class="panel" data-nav="周报"><div class="ph"><h2>本周周报</h2><span class="sub">${esc(w.label)}，截至 ${md(w.end)}；每个交易日更新，周五为完整一周</span></div>
      <div class="tiles t4">${ix.map(x => `<div class="tile"><div class="tk">${x.name}</div><div class="tv num ${sgn(x.ret)}">${x.ret > 0 ? '+' : ''}${x.ret.toFixed(2)}%</div><div class="ts">收 ${x.close.toFixed(2)} · 周内 ${x.lo.toFixed(0)}–${x.hi.toFixed(0)}</div></div>`).join('')}
        ${Object.entries(w.rside || {}).map(([c, r]) => `<div class="tile"><div class="tk">${c === '000001' ? '上证' : '科创50'} 右侧</div><div class="tv">${r.mode === 'hold' ? '固定持有' : `${lab[r.first] ?? r.first} → ${lab[r.last] ?? r.last}`}</div><div class="ts">质量分 ${r.q ?? '—'}/4</div></div>`).join('')}</div>
      <ol class="wklines">${w.lines.map(l => `<li>${esc(l)}</li>`).join('')}</ol>
      ${w.stance && w.stance.length ? `<div class="scroll-x"><table class="ptab" style="min-width:420px"><thead><tr><th>日期</th><th>立场</th><th>姿态</th><th>次日检验</th></tr></thead><tbody>
        ${w.stance.map(s => `<tr><td class="num">${md(s.date)} <span class="faint">${wk(s.date)}</span></td><td>${esc(s.title)}</td><td>${esc(s.posture || '')}</td><td>${s.verdict ? `<span class="chip ${s.verdict === '对' ? 'ok' : s.verdict === '错' ? 'warn' : 'neutral'}">${s.verdict}</span>` : '<span class="faint">待检验</span>'}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <p class="note">周报按台账与当日数据生成。区间只计当前模型，立场不含回算。</p></section>`;
  }

  function bind(root) {
    (root || document).querySelectorAll('[data-expand]').forEach(b => b.addEventListener('click', () => { const t = document.getElementById(b.dataset.expand); if (!t) return;
      if (!b.dataset.lab) b.dataset.lab = b.textContent; const c = t.classList.toggle('collapsed'); b.textContent = c ? b.dataset.lab : '收起'; }));
  }
  return { has: !!X, J, brief, narr, flowPanel, earnPanel, policyPanel, weeklyPanel, bind };
})();
