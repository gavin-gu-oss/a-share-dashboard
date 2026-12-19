// ===== 阶段复盘（综合成绩单，2026-12-17a）：只读台账统计，不影响任何预测 =====
(function () {
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const store = { get(k, d) { try { const v = localStorage.getItem('hk-' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('hk-' + k, JSON.stringify(v)); } catch (e) { } } };
  const SC = (typeof FC !== 'undefined' && FC.scorecard) || null;
  const pct = x => x == null ? '<span style="color:var(--muted)">样本不足</span>' : `${Math.round(x * 100)}%`;
  const sp = x => x == null ? '—' : `<span style="color:var(${x >= 0 ? '--up' : '--down'})">${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%</span>`;
  const tile = (k, v, sub) => `<div class="tile"><div class="kv"><span>${k}</span></div><div style="font-size:22px;font-weight:800">${v}</div><div class="note" style="margin:0">${sub}</div></div>`;

  function body(p) {
    // 同期两个指数共用一个时间窗，按最早到期贪心选择互不重叠的观察期。
    const rowsFor = H => modelRows(p.start,SC.asof).filter(r => r.H === H);
    const metrics = H => {
      const rows = rowsFor(H);
      const dir = rows.filter(r => r.q50 != null && r.q50 !== r.close0 && r.close !== r.close0);
      const n = rows.length, k = rows.filter(r => r.hit80).length;
      return {n,k,hit80:n >= SC.min_n ? k/n : null,dir:dir.length >= SC.min_n ? dir.filter(r => (r.q50-r.close0)*(r.close-r.close0)>0).length/dir.length : null};
    };
    const samples = H => {
      const rows = rowsFor(H).filter(r=>r.date < r.due).sort((a,b) => a.due.localeCompare(b.due));
      let end = '', n = 0;
      for (const r of rows) if (r.date >= end) { n++; end = r.due; }
      return n;
    };
    const s = p.stance, i5 = metrics(5), i20 = metrics(20), t5 = p.theme['5'], t20 = p.theme['20'];
    const n80 = i5.n + i20.n, k80 = i5.k + i20.k, h80 = n80 >= SC.min_n ? k80 / n80 : null;
    const mk = c => p.market[c] ? `${sp(p.market[c].ret)}<small style="color:var(--muted)">（自 ${esc(p.market[c].from)}）</small>` : '—';
    const tiles = `<div class="tiles t4">
      ${tile('立场判对率', pct(s.rate), `对 ${s.ok} · 错 ${s.bad} · 中性 ${s.neu}${s.recalc ? `；回算或来源不明 ${s.recalc} 条不计` : ''}`)}
      ${tile('80% 区间覆盖率', pct(h80), `${k80}/${n80} 条，目标 80%`)}
      ${tile('主线前 5 跑赢全池', pct(t5.beat), `1 周期限，${t5.n} 期`)}
      ${tile('人工研判', p.manual.n ? `${p.manual.hit}/${p.manual.n}` : '—', '首选情景命中 / 已结算')}
    </div>`;
    const row = (nm, x) => `<tr><th scope="row">${nm}</th><td>${x.n}</td><td>${pct(x.hit80)}</td><td>${pct(x.dir)}</td></tr>`;
    const trow = (nm, x) => `<tr><th scope="row">${nm}</th><td>${x.n}</td><td>${sp(x.top)}</td><td>${sp(x.all)}</td><td>${pct(x.beat)}</td></tr>`;
    return `${tiles}
      <h3 style="margin:18px 0 6px">指数区间预测</h3>
      <div class="scroll-x"><table><thead><tr><th>期限</th><th>已结算</th><th>80% 区间覆盖率</th><th>中位方向命中</th></tr></thead>
      <tbody>${row('1 周', i5)}${row('1 月', i20)}</tbody></table></div>
      <p class="note">仅计当前模型，旧版本与结构修正另列。80% 是目标区间覆盖率。涨跌判断另看中位方向。按模型预测到期日筛选、两指数合并去重后，1 周有 ${samples(5)} 个不重叠窗口，1 月有 ${samples(20)} 个。不重叠也不保证相互独立。</p>
      <h3 style="margin:18px 0 6px">主线前 5</h3>
      <div class="scroll-x"><table><thead><tr><th>期限</th><th>已结算</th><th>前 5 平均</th><th>全池平均</th><th>跑赢全池</th></tr></thead>
      <tbody>${trow('1 周', t5)}${trow('1 月', t20)}</tbody></table></div>
      <h3 style="margin:18px 0 6px">同期行情</h3>
      <div class="kv"><span>上证指数</span><b>${mk('000001')}</b></div><div class="kv"><span>科创50</span><b>${mk('000688')}</b></div>
      <p class="note">口径：立场按立场日期、其余按到期日落在「${esc(p.label)}」（${esc(p.start)} 起）内统计；立场只计当日生成的条目；少于 ${SC.min_n} 条显示样本不足。中位方向命中 = 预测中位数相对起点的方向与实际一致的比例（剔除持平）。本页只做回看，不改动任何预测。</p>`;
  }

  window.renderScorecard = function () {
    const box = document.getElementById('view-scorecard'); if (!box) return;
    if (!SC || !SC.periods || !SC.periods.length) { box.innerHTML = '<section class="panel" data-nav="成绩单"><div class="ph"><h2>阶段复盘</h2></div><p class="note">台账暂无数据。</p></section>'; return; }
    let key = store.get('sc-period', '1m'); if (!SC.periods.some(p => p.key === key)) key = '1m';
    const seg = SC.periods.map(p => `<button type="button" data-k="${p.key}" aria-pressed="${p.key === key}">${esc(p.label.replace('近 ', ''))}</button>`).join('');
    box.innerHTML = `${typeof PRO !== 'undefined' && PRO.has ? PRO.weeklyPanel() : ''}<section class="panel" data-nav="成绩单"><div class="ph"><h2>综合成绩单</h2><span class="sub">台账自 ${esc(SC.since)} 起，截至 ${esc(SC.asof)}</span></div>
      <div class="seg" role="group" aria-label="复盘周期" style="margin:4px 0 14px">${seg}</div><div id="sc-body"></div></section>`;
    const draw = () => { const p = SC.periods.find(x => x.key === key); document.getElementById('sc-body').innerHTML = body(p);
      box.querySelectorAll('.seg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === key)); };
    box.querySelector('.seg').addEventListener('click', e => { const b = e.target.closest('button[data-k]'); if (!b) return; key = b.dataset.k; store.set('sc-period', key); draw(); });
    draw();
  };
})();
