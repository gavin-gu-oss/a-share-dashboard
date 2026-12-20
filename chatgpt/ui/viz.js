// ===== 可视化组件：纯 SVG / HTML，颜色全部取主题 token =====
const V = (() => {
  const f1 = x => x.toFixed(1);
  const pol = (cx, cy, r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  const arc = (cx, cy, r, a0, a1) => { const [x0, y0] = pol(cx, cy, r, a0), [x1, y1] = pol(cx, cy, r, a1); return `M${f1(x0)},${f1(y0)} A${r},${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${f1(x1)},${f1(y1)}`; };
  const pt = v => v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // 容器实际宽度：隐藏页签里为 0，用兜底值
  const width = (el, fb = 960) => Math.round((el && el.clientWidth) || fb);

  // 小号半圆仪表：zones = [[from,to,color]]，value 0–100
  function gauge({ value, zones, color, label, sub }) {
    const W = 132, H = 78, cx = 66, cy = 66, r = 52, sw = 10, A = v => Math.PI + v / 100 * Math.PI;
    let g = zones.map(([a, b, c]) => `<path d="${arc(cx, cy, r, A(a) + .015, A(b) - .015)}" stroke="${c}" stroke-width="${sw}" fill="none" opacity=".25"/>`).join('');
    g += `<path d="${arc(cx, cy, r, A(0), A(Math.max(0.5, value)))}" stroke="${color}" stroke-width="${sw}" fill="none" stroke-linecap="round"/>`;
    const [mx, my] = pol(cx, cy, r, A(value));
    g += `<circle cx="${f1(mx)}" cy="${f1(my)}" r="6.5" fill="var(--surface)" stroke="${color}" stroke-width="3"/>`;
    g += `<text x="${cx}" y="${cy - 4}" text-anchor="middle" font-size="23" font-weight="800" fill="var(--ink)" font-family="var(--f-num)">${value.toFixed(2)}</text>`;
    return `<svg class="gauge" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label} ${value.toFixed(2)}，${sub}">${g}</svg>`;
  }

  // 阶段步进条：下跌 → 超跌 → 止跌待确认 → 右侧确认 → 上升；震荡不在轨道上
  function stepper({ k, tone }) {
    const S = ['下跌', '超跌', '止跌待确认', '右侧确认', '上升'], cur = S.indexOf(k);
    const li = S.map((s, i) => `<li class="${i < cur ? 'done' : i === cur ? 'cur' : ''}"${i === cur ? ` style="--tone:var(--${tone})" aria-current="step"` : ''}><span>${s}</span></li>`).join('');
    return `<ol class="stepper" aria-label="阶段：${k}">${li}</ol>${cur < 0 ? `<div class="note">当前为「${k}」，不在单边轨道上</div>` : ''}`;
  }

  // 价位梯：竖向价格轴按真实比例；左侧轨道画 1 周 50% / 80% 区间，右侧标签按纵向间距错开
  // entries: [{ v, kind: 'up'|'dn'|'trig'|'inv'|'now', tag, title, sub }]
  function ladder({ entries, band, band50, mid, name }) {
    const rows = entries.slice().sort((a, b) => b.v - a.v);
    const LH = 42, top = 10, H = Math.max(320, rows.length * LH + 2 * top);
    let mn = Math.min(...rows.map(r => r.v), band[0]), mx = Math.max(...rows.map(r => r.v), band[1]);
    const pad = (mx - mn) * .03; mn -= pad; mx += pad;
    const Y = v => top + (mx - v) / (mx - mn) * (H - 2 * top);
    // 标签：先放在自身价位，再按最小间距向下推、越界则整体回收
    const ly = rows.map(r => Y(r.v) - LH / 2);
    for (let i = 0; i < ly.length; i++) ly[i] = Math.max(ly[i], i ? ly[i - 1] + LH : 0);
    if (ly.length && ly[ly.length - 1] > H - LH) { ly[ly.length - 1] = H - LH; for (let i = ly.length - 2; i >= 0; i--) ly[i] = Math.min(ly[i], ly[i + 1] - LH); }
    const RX = 22, LX = 62;
    const col = k => ({ up: 'var(--res)', dn: 'var(--sup)', trig: 'var(--pos)', inv: 'var(--neg)', now: 'var(--ink)' }[k]);
    let g = `<line x1="${RX}" x2="${RX}" y1="${top}" y2="${H - top}" stroke="var(--line)" stroke-width="2" stroke-linecap="round"/>`;
    g += `<rect x="${RX - 7}" y="${f1(Y(band[1]))}" width="14" height="${f1(Y(band[0]) - Y(band[1]))}" rx="7" fill="var(--accent)" opacity=".16"><title>1 周 80% 区间 ${pt(band[0])}–${pt(band[1])}</title></rect>`;
    g += `<rect x="${RX - 7}" y="${f1(Y(band50[1]))}" width="14" height="${f1(Y(band50[0]) - Y(band50[1]))}" rx="7" fill="var(--accent)" opacity=".28"><title>1 周 50% 区间 ${pt(band50[0])}–${pt(band50[1])}</title></rect>`;
    g += `<line x1="${RX - 9}" x2="${RX + 9}" y1="${f1(Y(mid))}" y2="${f1(Y(mid))}" stroke="var(--accent)" stroke-width="2"><title>1 周中枢 ${pt(mid)}</title></line>`;
    rows.forEach((r, i) => {
      const y = Y(r.v), c = col(r.kind), yl = ly[i] + LH / 2;
      g += `<path d="M${RX + 6},${f1(y)} C${RX + 22},${f1(y)} ${LX - 18},${f1(yl)} ${LX - 2},${f1(yl)}" fill="none" stroke="${c}" stroke-width="1.2" opacity="${r.kind === 'now' ? .9 : .55}"/>`;
      g += r.kind === 'now' ? `<circle cx="${RX}" cy="${f1(y)}" r="6.5" fill="var(--ink)" stroke="var(--surface)" stroke-width="2.5"/>`
        : `<circle cx="${RX}" cy="${f1(y)}" r="4" fill="${r.kind === 'trig' ? 'var(--surface)' : c}" stroke="${r.kind === 'trig' ? c : 'var(--surface)'}" stroke-width="${r.kind === 'trig' ? 2 : 1.5}"/>`;
    });
    const labs = rows.map((r, i) => `<div class="lad-l k-${r.kind}" style="top:${f1(ly[i])}px;height:${LH}px">
        <div class="l1"><b class="num">${pt(r.v)}</b><span class="lk">${r.tag}</span><span class="lt">${r.title}</span></div>
        ${r.sub ? `<div class="l2">${r.sub}</div>` : ''}</div>`).join('');
    return `<div class="lad" style="height:${H}px" role="img" aria-label="${name}价位梯：${rows.map(r => `${r.tag} ${pt(r.v)}`).join('，')}">
      <svg class="lad-rail" width="${LX}" height="${H}" viewBox="0 0 ${LX} ${H}" aria-hidden="true">${g}</svg>${labs}</div>`;
  }

  // 迷你扇形图
  function miniFan({ hist, q, rep, color, now, W = 300, H = 120 }) {
    if(!Number.isFinite(now))now=hist.at(-1); const nh = hist.length, n = nh + q[0].length;
    const all = [...hist, ...q[0], ...q[4]]; let mn = Math.min(...all), mx = Math.max(...all); const pad = (mx - mn) * .08; mn -= pad; mx += pad;
    const pl = 4, pr = 40, X = i => pl + i * (W - pl - pr) / (n - 1), Y = v => 6 + (mx - v) / (mx - mn) * (H - 12);
    const band = (lo, hi, op) => `<polygon points="${X(nh - 1)},${Y(now)} ${hi.map((v, i) => `${f1(X(nh + i))},${f1(Y(v))}`).join(' ')} ${lo.map((v, i) => `${f1(X(nh + i))},${f1(Y(v))}`).reverse().join(' ')}" fill="var(--accent)" opacity="${op}"/>`;
    let g = `<rect x="${X(nh - 1)}" y="0" width="${W - pr - X(nh - 1)}" height="${H}" fill="var(--sunk)" opacity=".7"/>`;
    g += band(q[0], q[4], .14) + band(q[1], q[3], .22);
    g += `<polyline fill="none" stroke="var(--ink)" stroke-width="1.6" points="${hist.map((v, i) => `${f1(X(i))},${f1(Y(v))}`).join(' ')}"/>`;
    g += `<polyline fill="none" stroke="${color}" stroke-width="2.2" points="${[now, ...rep].map((v, i) => `${f1(X(nh - 1 + i))},${f1(Y(v))}`).join(' ')}"/>`;
    g += `<circle cx="${f1(X(nh - 1))}" cy="${f1(Y(now))}" r="3" fill="var(--ink)"/>`;
    const e = q.map(r => r[r.length - 1]);
    [[e[4], 'var(--muted)'], [rep[rep.length - 1], color], [e[0], 'var(--muted)']].forEach(([v, c], j) => { g += `<text x="${W - pr + 4}" y="${f1(Y(v) + 4)}" font-size="10.5" fill="${c}" font-family="var(--f-num)" ${j === 1 ? 'font-weight="700"' : ''}>${v.toFixed(0)}</text>`; });
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="走势区间小图">${g}</svg>`;
  }

  // 发散色：v ∈ [-1,1]，正为绿（利多），负为红（利空）
  const div = v => { const p = Math.round(Math.min(1, Math.abs(v)) * 70 + 8); return `color-mix(in oklab, ${v >= 0 ? 'var(--up)' : 'var(--down)'} ${p}%, var(--surface))`; };
  const divInk = v => Math.abs(v) > .55 ? '#fff' : 'var(--ink)';

  // 判断块：每个模块顶部的结论（tone：up 偏多 / down 偏空 / warn 谨慎 / neutral 中性 / ok 可靠）
  const TONE = { up: '偏多', down: '偏空', warn: '谨慎', neutral: '中性', ok: '可靠', crit: '风险' };
  const jtag = j => `<span class="jd-tag t-${j.tone}">${j.tag || TONE[j.tone]}</span>`;
  const jd = (j, big) => `<div class="jd t-${j.tone}${big ? ' big' : ''}">${jtag(j)}<div class="jd-b"><b>${j.head}</b>${j.why ? `<p>${j.why}</p>` : ''}</div></div>`;

  return { gauge, stepper, ladder, miniFan, div, divInk, arc, width, jd, jtag, TONE };
})();
