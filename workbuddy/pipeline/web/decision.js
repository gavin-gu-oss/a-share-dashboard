// ===== 今日决策：立场 → 每个指数一张卡（阶段 · 清单 · 价位梯） → 仓位与纪律 → 风险 → 区间速览 → 操作结论 =====
window.renderDecision2 = function () {
  const R = Engine(SNAP);
  const { SH, KC, sSH, sKC, position: P } = R;
  const T = (typeof TECH !== 'undefined' && TECH) ? TECH : null;
  const $ = s => document.querySelector(s);
  const sgn = x => (x > 0 ? 'up' : x < 0 ? 'down' : '');
  const r0 = x => Number.isFinite(x) ? Math.round(x) : '—';
  const md = d => d.slice(5).replace('-', '/');
  const week = d => '周' + '日一二三四五六'[new Date(d + 'T12:00:00Z').getUTCDay()];
  const pc = p => p == null ? '—' : `${r0(p * 100)}%`;
  const riskLabel = r => r == null ? ['数据不全', 'neutral'] : r >= 70 ? ['高', 'crit'] : r >= 55 ? ['偏高', 'warn'] : r >= 40 ? ['中', 'neutral'] : ['低', 'ok'];
  const stateTone = s => ({ '上升': 'up', '右侧确认': 'up', '震荡': 'neutral', '止跌待确认': 'warn', '超跌': 'down', '下跌': 'down' }[s] || 'neutral');
  const tok = t => t === 'neutral' ? 'var(--muted)' : `var(--${t})`;
  const store = { get(k, d) { try { const v = localStorage.getItem('hk-' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('hk-' + k, JSON.stringify(v)); } catch (e) { } } };
  const SHAPES = ['单边上涨', '先跌后涨', '区间震荡', '先涨后跌', '单边下跌'];
  const SHAPE_TONE = ['var(--pos)', 'var(--pos2)', 'var(--info)', 'var(--cau)', 'var(--neg)'];
  const endQ = f => f.q.map(r => r[f.H - 1]);
  const [rl, rt] = riskLabel(R.risk);
  const nextEv = T ? (T.calendar || []).filter(e => e.d > SNAP.date) : [];
  const tdays = d => { const i = (FC.dates || []).indexOf(d); return i >= 0 ? i + 1 : null; };
  const COL = { '000001': 'var(--c-sh)', '000688': 'var(--c-kc)' };
  // 执行模式：hold = 固定持有（择时回测明显跑输恒定仓位），确认与失效位只作提示
  const isHold = x => !!(T && T.rules && T.rules[x.code] && T.rules[x.code].mode === 'hold');
  // 形态判断只在外样本命中率比基准高 2 个百分点以上时显示（与预测页可信度标签同一口径）
  const shapeOK = f => f.bt && (f.bt.shape_hit - f.bt.shape_base) >= 0.02;

  // 未满足的确认价，按价格从低到高（上涨时先碰到低的）；每一档对应的批次
  const triggers = x => {
    const t = x.tech; if (!t) return [];
    const bs = R.batches.filter(b => b.idx === x);
    return [{ i: 0, k: '放量站上 MA10', v: t.need.ma10, p: t.touch5.ma10, ok: t.confirm[0].ok }, { i: 1, k: 'MACD 金叉', v: t.need.macd, p: t.touch5.macd, ok: t.confirm[1].ok }]
      .sort((a, b) => a.v - b.v)
      .map((o, r, arr) => {
        if (o.ok) return { ...o, act: '确认项保持' };
        if (isHold(x)) return { ...o, act: '仅提示，仓位不变' };
        const after = t.nconf + arr.filter(a => !a.ok && a.v <= o.v).length;
        if (t.rside) {   // 2026-12-18a：右侧三层下，确认达到 2/3 = 第 1 批「触发 · 半仓」；加满看质量分，与确认价无关
          const b1 = bs.find(b => b.n === 1);
          return { ...o, act: after >= 2 && b1 && !b1.done ? `触发 · 半仓 +${(+b1.pct.toFixed(1))}%` : '确认 +1' };
        }
        const b = bs.find(b => b.n === (after >= 2 ? 2 : 1));
        return { ...o, act: b && !b.done ? `第 ${b.n} 批 +${(+b.pct.toFixed(1))}%` : '确认 +1' };
      });
  };

  // ---------- 1b. 复盘昨日立场（下一交易日按收盘机械判定，规则见 stance.py） ----------
  const SL = (FC.ledger && FC.ledger.stance) || [];
  const SDONE = SL.filter(e => e.status === '已结算');
  const yst = SDONE.length && SDONE[SDONE.length - 1].due === SNAP.date ? SDONE[SDONE.length - 1] : null;
  const vTone = v => v === '对' ? 'ok' : v === '错' ? 'warn' : 'neutral';
  const srcChip = e => e.src === '按新规则回算' ? ' <span class="chip neutral">回算</span>' : '';
  const nxtTxt = e => Object.entries(e.next || {}).map(([c, x]) => `${c === '000001' ? '上证' : '科创50'} <span class="num ${sgn(x.chg)}">${fmt.pct(x.chg)}</span>`).join(' · ');
  const recent = SDONE.slice(-20);
  // 胜率只计当日生成的立场；按新规则回算的条目事后补入，不计入
  const LIVE = SDONE.filter(e => e.src === '当日生成'), cnt = k => LIVE.filter(e => e.verdict === k).length;
  const reviewPanel = yst ? `<section class="panel" data-nav="昨日复盘"><div class="ph"><h2>复盘昨日立场</h2><span class="sub">${md(yst.date)} 的立场，按 ${md(yst.due)} 收盘检验；防守 / 观望 / 进攻各有固定判定口径</span></div>
    ${V.jd({ tone: vTone(yst.verdict), tag: yst.verdict, head: `${md(yst.date)}「${yst.title}」（${yst.posture}）`, why: `${yst.reviewWhy || yst.why}。${(yst.lines || []).join('；')}。` })}
    <p class="note">当时看到的：${yst.sub || '暂无原文'}${yst.src === '按新规则回算' ? ' 这一条是改版后按新规则回算的，当天页面上显示的是旧标题。' : ''}</p>
    <details class="more"><summary>当日生成的 ${LIVE.length} 次立场：对 ${cnt('对')} · 错 ${cnt('错')} · 中性 ${cnt('中性')}<span class="faint">（另有回算 ${SDONE.length - LIVE.length} 次不计入）</span></summary>
      <div class="scroll-x"><table class="ltab"><thead><tr><th>日期</th><th>立场</th><th>姿态</th><th>次日</th><th>判定</th><th title="之后 5 个交易日的收盘路径：±1.5 倍 ATR">5 日</th></tr></thead><tbody>
      ${recent.slice().reverse().map(e => `<tr><td class="num">${md(e.date)}</td><td>${e.title}${srcChip(e)}</td><td>${e.posture}</td><td>${nxtTxt(e)}</td><td><span class="chip ${vTone(e.verdict)}">${e.verdict}</span></td><td>${e.v5 ? `<span class="chip ${vTone(e.v5)}">${e.v5}</span>` : '<span class="faint">待满 5 日</span>'}</td></tr>`).join('')}
      </tbody></table></div><p class="note">表里是最近 ${recent.length} 次（含回算，标「回算」）。计数只用当日生成的；样本还少，只用来对照，不代表规则有效。判定只看次日一天，不看后续走势。</p></details></section>` : '';

  // ---------- 1. 立场 ----------
  const lead = T ? [[KC, triggers(KC).find(o => !o.ok)], [SH, triggers(SH).find(o => !o.ok)]].filter(([, o]) => o).sort((a, b) => (b[1].p || 0) - (a[1].p || 0)) : [];
  const stageTxt = sSH.state === sKC.state ? `上证、科创50 都处在<b>${sSH.state}</b>` : `上证处在<b>${sSH.state}</b>，科创50 处在<b>${sKC.state}</b>`;
  const confTxt = T ? (SH.tech.nconf === KC.tech.nconf ? `，确认清单均为 ${SH.tech.nconf}/3` : `，确认清单 ${SH.tech.nconf}/3、${KC.tech.nconf}/3`) : '';
  const nextTxt = lead.length ? `明天先看${lead[0][0].name} 收盘能否 ≥ <span class="num">${fmt.pt(lead[0][1].v)}</span>（${lead[0][1].k}；按逐日均线算${lead[0][1].i === 0 && lead[0][0].tech.touch5.ma10vol ? '并计入放量条件' : ''}，1 周内达成的概率 ${pc(lead[0][1].p)}）${lead[1] ? `，${lead[1][0].name.replace('指数', '')}对应 <span class="num">${fmt.pt(lead[1][1].v)}</span>（${pc(lead[1][1].p)}）` : ''}。` : '';
  const shTot = P.sh, kcTot = P.kc;
  const ev0 = nextEv.length ? nextEv.filter(e => e.d === nextEv[0].d) : [];
  const invRow = x => x.tech && x.tech.invalid ? `<div class="kv"><span>${x.name.replace('指数', '')}</span><b class="num">${fmt.pt(x.tech.invalid.v)}</b><small class="down">${fmt.pct(x.tech.invalid.v / x.close - 1)}</small></div>` : '';
  // 向下的防守线：有失效位用失效位；失效位已跌破时，用下一道底线（一年低点，其次布林下轨）
  const floorOf = x => {
    const t = x.tech;
    if (t && t.invalid && isHold(x)) return { v: t.invalid.v, k: '失效位', title: '近 60 日低点', act: '只作风险提示，不减仓（固定持有）', short: '仅提示' };
    if (t && t.invalid) return { v: t.invalid.v, k: '失效位', title: '近 60 日低点', act: '反弹失败；右侧仓位应已按 MA20 离场', short: '反弹失败' };
    if (isHold(x)) return null;
    const kc = x === KC, act = kc ? '科创50 部分降为 0，权益全部放在宽基' : `目标仓位降到区间下沿 ${r0(P.lo)}%，暂停所有新增`, short = kc ? '科创50 降为 0' : `仓位降到 ${r0(P.lo)}%`;
    if (x.lo250 && x.lo250.v < x.close) return { v: x.lo250.v, k: '一年低点', title: `一年低点（${md(x.lo250.d)}）`, act, short };
    if (x.boll && x.boll.lower < x.close) return { v: x.boll.lower, k: '布林下轨', title: '布林下轨', act, short };
    return null;
  };
  // 每个指数一行：向上的确认线（最近一档未满足的）与向下的防守线
  const lineRow = x => {
    const t = x.tech; if (!t) return '';
    const up = triggers(x).find(o => !o.ok), inv = floorOf(x);
    return `<div class="l2r"><b class="l2n"><span class="idot" style="background:${COL[x.code] || 'var(--muted)'}"></span>${x.name.replace('指数', '')}</b>
      ${up ? `<div class="l2c up"><span class="l2k">站上</span><b class="num">${fmt.pt(up.v)}</b><small class="num">${fmt.pct(up.v / x.close - 1)} · 1 周 ${pc(up.p)}</small><em>→ ${up.act}</em></div>` : '<div class="l2c"><span class="l2k">确认项</span><b>已满足</b></div>'}
      ${inv ? `<div class="l2c dn"><span class="l2k">跌破${inv.k === '失效位' ? '' : inv.k}</span><b class="num">${fmt.pt(inv.v)}</b><small class="num">${fmt.pct(inv.v / x.close - 1)}</small><em>→ ${inv.short}</em></div>` : '<div class="l2c"><span class="l2k">防守线</span><b>暂无</b></div>'}</div>`;
  };
  const ystTile = yst ? `<div class="tile"><div class="tk">昨日立场复盘</div><div class="tv"><span class="chip ${vTone(yst.verdict)}" style="font-size:15px;padding:2px 12px">${yst.verdict}</span></div>
      <div class="ts ink">${yst.title.split('：')[0]}</div><div class="ts">${yst.reviewWhy || yst.why}${yst.src === '按新规则回算' ? '（回算）' : ''}</div><button class="linkbtn" data-jump="昨日复盘">看复盘 →</button></div>` : '';
  const HT = { crit: 'down', warn: 'warn', ok: 'up', neutral: 'neutral' }[R.stance.tone] || 'neutral';
  const hero = `<section class="panel hero" data-nav="立场">
    <div class="hero-main">
      <div class="eyebrow">${SNAP.date} ${week(SNAP.date)} · 今日立场</div>
      <div class="jd big hero-jd t-${HT}"><span class="jd-tag t-${HT}">${R.stance.posture || { crit: '防守', warn: '谨慎', ok: '进攻', neutral: '观望' }[R.stance.tone] || '立场'}</span>
        <div class="jd-b"><h1>${R.stance.t}</h1>${R.stance.why ? `<p>${R.stance.why}</p>` : ''}</div></div>
      ${R.stance.why ? `
      <div class="lines2"><div class="l2h">明日两条线 <span>收盘判断，次日执行</span></div>${[SH, KC].map(lineRow).join('')}</div>` : `<p>${stageTxt}${confTxt}。${nextTxt}</p>`}
    </div>
    <div class="tiles">
      <div class="tile"><div class="tk">风险分</div>
        ${R.risk == null ? '<div class="note" role="status">风险分<br>数据不全</div>' : V.gauge({ value: R.risk, label: '风险分', sub: rl, color: tok(rt), zones: [[0, 40, 'var(--ok)'], [40, 55, 'var(--faint)'], [55, 70, 'var(--warn)'], [70, 100, 'var(--crit)']] })}
        <div class="ts"><span class="chip ${rt}">${rl}</span> 越高越危险</div></div>
      <div class="tile"><div class="tk">目标权益仓位</div><div class="tv num">${r0(P.center)}%</div>
        <div class="ts">上证一份 ${r0(P.sh)}% + 科创50 一份 ${r0(P.kc)}%，现金 ${100 - r0(P.center)}%；执行容差 ±5</div>
        <div class="stack" role="img" aria-label="上证 ${shTot.toFixed(0)}%，科创50 ${kcTot.toFixed(0)}%，现金 ${(100 - P.center).toFixed(0)}%"><i style="width:${shTot}%;background:var(--c-sh)"></i><i style="width:${kcTot}%;background:var(--c-kc)"></i></div>
        <div class="ts"><span class="sw" style="background:var(--c-sh)"></span>上证 ${shTot.toFixed(0)}%　<span class="sw" style="background:var(--c-kc)"></span>科创 ${kcTot.toFixed(0)}%</div></div>
      ${ystTile || `<div class="tile"><div class="tk">失效位</div>${invRow(SH)}${invRow(KC)}<div class="ts">收盘跌破则见底判断作废</div></div>`}
      <div class="tile"><div class="tk">下一个事件</div>${ev0.length ? `<div class="tv num">${md(ev0[0].d)} <small>${week(ev0[0].d)}</small></div>
        <div class="ts ink">${ev0.map(e => e.k).join('、')}</div><div class="ts">${tdays(ev0[0].d) ? `第 ${tdays(ev0[0].d)} 个交易日；` : ''}当天与前一天不新开仓</div>` : '<div class="ts">日历里暂无事件</div>'}</div>
    </div>
  </section>`;

  // ---------- 2. 指数卡：阶段 → 确认清单 → 价位梯 ----------
  const shortSrc = z => z.src.map(s => s.replace(/ \d\d\/\d\d\/\d\d$/, '')).filter((s, i, a) => a.indexOf(s) === i).slice(0, 3).join(' · ');
  function ladderOf(code, x) {
    const t = x.tech, f = FC.idx[code]['5'], e = endQ(f);
    const near = (a, b) => Math.abs(a / b - 1) < 0.0015;
    const ent = [];
    const fl = floorOf(x);
    const inv = t.invalid ? { v: t.invalid.v, kind: 'inv', tag: '失效', title: '近 60 日低点', sub: `跌破概率 ${pc(t.touch5.invalid)} · → ${isHold(x) ? '仅提示' : '只留核心仓'}` }
      : fl ? { v: fl.v, kind: 'inv', tag: '防守', title: fl.title, sub: `失效位已跌破 · 再跌破 → ${fl.short}` } : null;
    const trg = triggers(x).map(o => ({ v: o.v, kind: 'trig', tag: o.ok ? '守住' : '确认', title: `${o.k}（明日所需）`, sub: `1 周内达成 ${pc(o.p)} · → ${o.act}` }));
    [...t.levels.up.slice(0, 3), ...t.levels.dn.slice(0, 3)].forEach(z => {
      const hit = [inv, ...trg].find(o => o && near(o.v, z.mid));
      if (hit) { hit.title += ` · ${shortSrc(z)}`; return; }
      ent.push({ v: z.mid, kind: z.side === '压力' ? 'up' : 'dn', tag: z.side, title: shortSrc(z), sub: `1 周触及 ${pc(z.p5)} · 距 ${fmt.pct(z.dist)}` });
    });
    ent.push(...trg); if (inv) ent.push(inv);
    ent.push({ v: x.close, kind: 'now', tag: '现价', title: `<span class="${sgn(x.chgPct)}">${fmt.pct(x.chgPct)}</span>`, sub: `1 周 80% 区间 ${e[0].toFixed(0)}–${e[4].toFixed(0)} · 中枢 ${e[2].toFixed(0)}` });
    return V.ladder({ entries: ent, band: [e[0], e[4]], band50: [e[1], e[3]], mid: e[2], name: x.name });
  }
  function ladderFallback(code, x) {
    const f = FC.idx[code]['5'], e = endQ(f), tp = n => { const t = f.touch.find(t => t.name === n); return t ? t.p : null; };
    const ent = [['MA5', x.ma[5]], ['MA10', x.ma[10]], ['MA20', x.ma[20]], ['布林下轨', x.boll.lower]].map(([k, v]) => ({ v, kind: v >= x.close ? 'up' : 'dn', tag: v >= x.close ? '压力' : '支撑', title: k, sub: `1 周触及 ${pc(tp(k))}` }));
    ent.push({ v: x.close, kind: 'now', tag: '现价', title: fmt.pct(x.chgPct), sub: `1 周 80% 区间 ${e[0].toFixed(0)}–${e[4].toFixed(0)}` });
    return V.ladder({ entries: ent, band: [e[0], e[4]], band50: [e[1], e[3]], mid: e[2], name: x.name });
  }
  const fact = (k, v, cls = '') => `<div><span>${k}</span><b class="num ${cls}">${v}</b></div>`;
  function idxCard(code, x, s) {
    const t = x.tech, tone = stateTone(s.state);
    const head = `<div class="ic-head">
        <div class="ic-name"><span class="idot" style="background:${COL[code]}"></span><h3>${x.name}</h3><span class="chip ${tone}">${s.state}</span>${t ? `<span class="faint">自 ${md(t.stage.since)} · 第 ${t.stage.days} 天</span>` : ''}</div>
        <div class="ic-px ${sgn(x.q.change)}"><span class="num">${fmt.pt(x.close)}</span><small class="num">${x.q.change > 0 ? '+' : ''}${x.q.change.toFixed(2)}　${fmt.pct(x.chgPct)}</small></div></div>`;
    if (!t) return `<section class="panel icard">${head}${V.stepper({ k: s.state, tone })}<h4 class="h4">价位梯</h4>${ladderFallback(code, x)}</section>`;
    const mtf = t.m60 ? `<div class="mtf"><span>日线 <b class="${t.mtf.daily === '多' ? 'up' : t.mtf.daily === '空' ? 'down' : ''}">${t.mtf.daily}</b></span><span>60 分钟 <b class="${t.mtf.m60 === '多' ? 'up' : t.mtf.m60 === '空' ? 'down' : ''}">${t.mtf.m60}</b></span><span class="faint">${t.mtf.daily !== t.mtf.m60 ? '小周期领先，大周期待跟随' : '两个周期同向'}</span></div>` : '';
    const cks = t.confirm.map((c, i) => `<li class="${c.ok ? 'on' : ''}"><span class="ckb" aria-hidden="true">${c.ok ? '✓' : i + 1}</span><div><b>${c.k}</b><small>${c.note}</small></div></li>`).join('');
    const ev = t.events.slice(0, 4).map(e => `<span class="evc ${e.tone}">${md(e.d)} ${e.k}</span>`).join('');
    const ztab = `<details class="more"><summary>价位明细（依据与强度）</summary><div class="scroll-x"><table class="ztab"><thead><tr><th>区间</th><th class="n">中值</th><th class="n">距现价</th><th>依据</th><th class="n">强度</th><th class="n">1 周触及</th></tr></thead><tbody>
      ${[...t.levels.up.slice().reverse(), ...t.levels.dn].map(z => `<tr><td class="num">${z.lo === z.hi ? fmt.pt(z.lo) : `${fmt.pt(z.lo)}–${fmt.pt(z.hi)}`}</td><td class="n num ${z.side === '压力' ? 'up' : 'down'}">${fmt.pt(z.mid)}</td><td class="n num">${fmt.pct(z.dist)}</td><td class="note">${z.src.join('、')}</td><td class="n num">${z.w.toFixed(1)}</td><td class="n num">${pc(z.p5)}</td></tr>`).join('')}
      </tbody></table></div><p class="note">强度 = 落在同一价位附近的依据加权个数（一年高低点 2、前高前低与 MA20/60 1.5、均线与回撤 1、60 分钟 0.5、整数关口 0.3）。</p></details>`;
    return `<section class="panel icard">
      ${head}
      ${V.stepper({ k: s.state, tone })}
      <ul class="why">${t.stage.why.map(w => `<li>${w}</li>`).join('')}</ul>
      ${mtf}
      <div class="h4row"><h4 class="h4">右侧确认清单</h4><span class="sub">三项满足两项 = 右侧确认</span><span class="chip ${t.nconf >= 2 ? 'ok' : t.nconf === 1 ? 'warn' : 'neutral'}">${t.nconf} / 3</span></div>
      <ol class="cks">${cks}</ol>
      ${rsBlock(x)}
      <div class="h4row"><h4 class="h4">价位梯</h4><span class="sub">竖轴按真实价格比例。压力 / 支撑：1 周内收盘触及的概率；确认价：明日所需收盘价，概率按逐日重算的均线 / MACD 计，MA10 一项计入放量条件</span></div>
      ${ladderOf(code, x)}
      <div class="lad-leg"><span><i class="b80"></i>1 周 80% 区间</span><span><i class="b50"></i>50% 区间</span><span><i class="dot up"></i>压力</span><span><i class="dot dn"></i>支撑</span><span><i class="dot trig"></i>确认价</span><span><i class="dot inv"></i>失效位</span></div>
      <div class="facts">${fact('5 日', fmt.pct(x.ret5), sgn(x.ret5))}${fact('20 日', fmt.pct(x.ret20), sgn(x.ret20))}${fact('距一年高点', fmt.pct(x.dd), 'down')}${fact('量比 5/60', x.vr.toFixed(2))}${fact('RSI6', x.rsi6.toFixed(1))}${fact('ATR', (x.atrPct * 100).toFixed(2) + '%')}</div>
      ${ev ? `<div class="evs"><span class="faint">量价事件</span>${ev}</div>` : ''}
      ${ztab}
    </section>`;
  }

  // 右侧三层（2026-12-17b）：质量分 + 当前仓位 + 离场线
  function rsBlock(x) {
    const t = x.tech, rs = t && t.rside; if (!rs) return '';
    const hold = isHold(x);
    const posChip = hold ? '<span class="chip neutral">固定持有 · 只作提示</span>' : `<span class="chip ${rs.pos >= 1 ? 'ok' : rs.pos > 0 ? 'warn' : 'neutral'}">右侧${rs.label}</span>`;
    const its = rs.items.map((c, i) => `<li class="${c.ok ? 'on' : ''}"><span class="ckb" aria-hidden="true">${c.ok ? '✓' : i + 1}</span><div><b>${c.k}</b><small>${c.note}</small></div></li>`).join('');
    const ex = `离场线 MA20 <b class="num">${fmt.pt(rs.ma20)}</b>（明日约 ${fmt.pt(rs.need_ma20)}）· ${rs.below ? `已连续 <b>${rs.below}</b> 日收在其下${rs.below >= 2 ? '，已触发离场' : '，再 1 日即离场'}` : '收盘在其上'}`;
    return `<div class="h4row"><h4 class="h4">确认质量分</h4><span class="sub">满足 ≥ 2 项加满；不足 2 项只拿半仓</span>${posChip}<span class="chip ${rs.q >= 2 ? 'ok' : rs.q === 1 ? 'warn' : 'neutral'}">${rs.q} / 4</span></div>
      <ol class="cks">${its}</ol>
      <p class="note" style="margin:6px 0 12px">${ex}${hold ? '' : `；当前状态自 ${md(rs.since)} 起第 ${rs.days} 天`}</p>`;
  }

  // ---------- 3. 仓位与纪律 ----------
  const rb = code => T && T.rules ? T.rules[code] : null;
  const batchRows = (x, w) => {
    const bs = R.batches.filter(b => b.idx === x), r = rb(x.code), passed = bs.length ? bs[0].passed : null;
    const vt = { better: ['ok', '回测显著跑赢恒定仓位'], worse: ['crit', '回测显著跑输恒定仓位'], ns: ['neutral', '回测与恒定仓位差异不显著'] }[passed] || ['neutral', '未回测'];
    const bt = passed == null ? '' : `<span class="chip ${vt[0]}" title="${r ? `夏普差 ${r.sharpe_diff.toFixed(2)}，95% 区间 ${r.ci[0].toFixed(2)} ~ ${r.ci[1].toFixed(2)}；规则 年化 ${fmt.pct(r.rule.cagr)} 回撤 ${fmt.pct(r.rule.mdd)}；同均值恒定仓位 年化 ${fmt.pct(r.const.cagr)} 回撤 ${fmt.pct(r.const.mdd)}` : ''}">${vt[1]}</span>`;
    const grp = `<tr class="bgrp"><td colspan="6"><span class="bg-in"><b><span class="idot" style="background:${COL[x.code]}"></span>${x.name}</b><small>占账户 ${r0(w * 100)}%</small>${bt}</span></td></tr>`;
    if (bs.length && bs[0].hold) return grp + `<tr><td class="n"><span class="bt-n done">—</span></td><td class="bn"><b>固定持有</b></td><td class="n num">${(+bs[0].pct.toFixed(1))}%</td>
      <td class="note ink" colspan="3">${bs[0].cond}。阶段与确认清单照常显示，只作提示。</td></tr>`;
    return grp + bs.map((b, j) => `<tr>
      <td class="n"><span class="bt-n ${b.done ? 'done' : ''}">${b.done ? '✓' : b.exit ? '×' : b.n}</span></td><td class="bn"><b>${b.name}</b></td><td class="n num">${b.exit ? '清仓' : `+${(+b.pct.toFixed(1))}%`}</td>
      <td class="note ink">${b.cond}</td><td class="n num">${b.level == null ? '—' : fmt.pt(b.level)}${b.dist == null ? '' : `<br><small class="${sgn(b.dist)}">${fmt.pct(b.dist)}</small>`}</td>
      <td class="n">${b.done ? '<span class="chip ok">已满足</span>' : b.p == null ? '—' : `<span class="pbar"><i style="width:${r0(b.p * 100)}%"></i></span><span class="num">${pc(b.p)}</span>`}</td></tr>`).join('');
  };
  const disc = R.plan.filter(p => p.tag === '纪');
  const posPanel = `<section class="panel" id="pos" data-nav="仓位">
    <div class="ph"><h2>仓位与右侧计划</h2><span class="sub">账户分两份：上证 ${P.sleeve}% + 科创50 ${P.sleeve}%；固定持有的一份始终满额，择时的一份按右侧三层 0 / 半仓 / 满仓</span><span class="right chip neutral">目标 ${r0(P.center)}%</span></div>
    <div class="eq">
      <span><small>上证一份</small><b class="num">${r0(P.sh)}%</b><small>${P.holdSH ? '固定持有' : (SH.tech && SH.tech.rside ? '右侧' + SH.tech.rside.label : sSH.state)} · 满额 ${P.sleeve}%</small></span><i>+</i>
      <span><small>科创50 一份</small><b class="num">${r0(P.kc)}%</b><small>${P.holdKC ? '固定持有' : (KC.tech && KC.tech.rside ? '右侧' + KC.tech.rside.label : sKC.state)} · 满额 ${P.sleeve}%</small></span><i>=</i>
      <span class="hl"><small>目标权益仓位</small><b class="num">${r0(P.center)}%</b><small>执行容差 ±5</small></span>
      <span class="cap"><small>风险分 ${r0(R.risk)}</small><b class="num">${R.risk == null ? '未评估' : P.riskAlert ? '报警' : '正常'}</b><small>只报警，不封顶</small></span>
    </div>
    <div class="posbar" aria-label="目标仓位刻度">
      <div class="rail"></div><div class="capzone" style="left:100%"></div>
      <div class="band" style="left:${P.lo}%;width:${P.hi - P.lo}%"></div>
      <span class="lab top" style="left:${P.center}%${P.center >= 85 ? ";transform:translateX(-100%)" : P.center <= 15 ? ";transform:none" : ""}">目标 ${r0(P.center)}%</span>
      <span class="lab" style="left:0;transform:none">0%</span><span class="lab" style="left:50%">50%</span><span class="lab" style="left:100%;transform:translateX(-100%)">100%</span>
      <div id="curmark2"></div>
    </div>
    <div class="form">
      <label for="in-cap2">总资金（元）<input id="in-cap2" inputmode="numeric"></label>
      <label for="in-cur2">当前权益仓位（%）<input id="in-cur2" inputmode="decimal"></label>
    </div>
    <div class="gap" id="gap2"></div>
    ${T ? `<div class="h4row" style="margin-top:18px"><h4 class="h4">右侧计划</h4><span class="sub">择时模式（右侧三层）：三选二进入右侧确认先上半仓，质量分 ≥ 2/4 加满，连续 2 日收盘跌破 MA20 全部离场；加仓按占总资金计。右侧回测夏普比率比同均值恒定仓位低 0.1 以上的指数改为固定持有</span></div>
    <div class="scroll-x"><table class="btab"><thead><tr><th class="n">批</th><th></th><th class="n">加仓</th><th>条件</th><th class="n">最近触发价</th><th class="n">1 周内达成</th></tr></thead>
      <tbody>${batchRows(SH, P.shW)}${batchRows(KC, P.kcW)}</tbody></table></div>` : ''}
  </section>`;
  const discPanel = disc.length ? `<section class="panel" data-nav="纪律"><div class="ph"><h2>执行纪律</h2><span class="sub">与右侧计划同时生效，优先级更高</span></div>
    <ul class="disc">${disc.map(p => `<li><b>${p.cond}</b><span>→ ${p.act}</span><small>${p.why}</small></li>`).join('')}</ul></section>` : '';

  // ---------- 4. 风险 ----------
  const comp = ['波动', '回撤', '宽度', '趋势'].map((k, i) => ({ k, sh: R.rSH.parts[i].v, kc: R.rKC.parts[i].v, w: R.rSH.parts[i].w }));
  const lvlColor = v => v >= 70 ? 'var(--crit)' : v >= 40 ? 'var(--warn)' : 'var(--ok)';
  const compRows = comp.map(c => `<div class="rc"><span>${c.k}<small> ×${c.w}</small></span>
      <span class="rcbar" title="上证 ${r0(c.sh)}"><i style="width:${c.sh}%;background:${lvlColor(c.sh)}"></i></span><b class="num">${r0(c.sh)}</b>
      <span class="rcbar" title="科创50 ${r0(c.kc)}"><i style="width:${c.kc}%;background:${lvlColor(c.kc)}"></i></span><b class="num">${r0(c.kc)}</b></div>`).join('')
    + `<div class="rc"><span>外围<small> ×0.1</small></span><span class="rcbar wide"><i style="${R.ext.score == null ? 'display:none' : 'width:' + R.ext.score + '%;background:' + lvlColor(R.ext.score)}"></i></span><b class="num" style="grid-column:6">${r0(R.ext.score)}</b></div>`;
  const on = R.checks.filter(c => c.hit), off = R.checks.filter(c => !c.hit);
  const sigs = [...on, ...off].map(c => `<li class="${c.hit ? c.lvl : 'off'}"><span class="st" aria-hidden="true"></span><div><b>${c.title}</b><small>${c.hit ? '触发 · ' : ''}${c.rule}</small></div></li>`).join('');
  const riskPanel = `<section class="panel" data-nav="风险">
    <div class="ph"><h2>风险</h2><span class="sub">分项 0–100，越高越危险；权重为经验值，尚未检验</span><span class="right chip ${rt}">${r0(R.risk)} · ${rl}</span></div>
    <div class="rc rchead"><span></span><span><span class="idot" style="background:var(--c-sh)"></span>上证</span><span></span><span><span class="idot" style="background:var(--c-kc)"></span>科创50</span><span></span></div>
    ${R.ext.note ? '<p class="note">' + R.ext.note + '</p>' : ''}${compRows}
    <div class="h4row" style="margin-top:18px"><h4 class="h4">信号灯</h4><span class="sub">${on.length} 条触发 / ${R.checks.length} 条校验</span></div>
    <ul class="sigs">${sigs}</ul>
  </section>`;

  // ---------- 5. 区间速览 ----------
  const fcCards = [['000001', '5'], ['000001', '20'], ['000688', '5'], ['000688', '20']].map(([code, H]) => {
    const f = FC.idx[code][H], x = code === '000001' ? SH : KC, e = endQ(f);
    const o = f.ps.map((p, i) => [p, i]).sort((a, b) => b[0] - a[0]); const close = o[0][0] - o[1][0] < .08;
    const ov = T && T.overlay[code] ? T.overlay[code][H] : null;
    return `<article class="fcard"><div class="fc-t"><b>${x.name}</b><span class="faint">${H === '5' ? '未来 1 周' : '未来 1 个月'}</span></div>
      ${V.miniFan({ hist: x.c.slice(H === '5' ? -15 : -30), q: f.q.map(r => r.slice(0, f.H)), rep: shapeOK(f) ? f.rep.slice(0, f.H) : f.q[2].slice(0, f.H), color: shapeOK(f) ? SHAPE_TONE[o[0][1]] : 'var(--info)', now: x.close })}
      <div class="fc-b">${shapeOK(f) ? `<span class="chip" style="background:color-mix(in oklab, ${SHAPE_TONE[o[0][1]]} 14%, var(--surface));color:${SHAPE_TONE[o[0][1]]}">${SHAPES[o[0][1]]} ${r0(o[0][0] * 100)}%</span>${close ? '<span class="faint">方向不明</span>' : ''}` : `<span class="chip neutral" title="外样本命中 ${r0(f.bt.shape_hit * 100)}%，基准 ${r0(f.bt.shape_base * 100)}%">形态判断无优势</span>`}</div>
      <div class="fc-r"><span>80% 区间</span><b class="num">${e[0].toFixed(0)}–${e[4].toFixed(0)}</b></div>
      <div class="fc-r"><span>50% 区间</span><b class="num">${e[1].toFixed(0)}–${e[3].toFixed(0)}</b></div>
      ${ov ? `<div class="fc-r"><span>上涨概率 模型 → 修正（参考）</span><b class="num">${r0(f.p3[0] * 100)}% → ${r0(ov.p3[0] * 100)}%</b></div>` : ''}</article>`;
  }).join('');

  // ---------- 6. 操作结论 ----------
  const upCell = x => { const tr = x.tech ? triggers(x).filter(o => !o.ok) : [];
    return tr.length ? tr.map(o => `<div class="cx-l up"><span class="cx-t">加仓</span><span>收盘 ≥ <b class="num">${fmt.pt(o.v)}</b><small>${o.k}${o.i === 0 ? '，量不低于 5 日均量' : ''} · 距 ${fmt.pct(o.v / x.close - 1)}${o.p != null ? ` · 1 周 ${pc(o.p)}` : ''}</small></span><em>→ ${o.act}</em></div>`).join('')
      : `<div class="cx-l"><span class="cx-t">加仓</span><span>${isHold(x) ? '固定持有，不分批' : (x.tech && x.tech.rside ? `右侧${x.tech.rside.label}，质量分 ${x.tech.rside.q}/4` : '确认项已满足，按批次执行')}</span></div>`; };
  const dnCell = x => { const f = floorOf(x);
    return f ? `<div class="cx-l dn"><span class="cx-t">防守</span><span>收盘 &lt; <b class="num">${fmt.pt(f.v)}</b><small>${f.k}${f.k === '失效位' ? '' : '（失效位已跌破）'} · 距 ${fmt.pct(f.v / x.close - 1)}</small></span><em>→ ${f.act}</em></div>` : '<div class="cx-l"><span class="cx-t">防守</span><span>暂无防守线</span></div>'; };
  const stCell = x => `<span class="chip ${({ '上升': 'up', '右侧确认': 'up', '震荡': 'neutral', '止跌待确认': 'warn', '超跌': 'down', '下跌': 'down' })[x.tech ? x.tech.stage.k : ''] || 'neutral'}">${x.tech ? x.tech.stage.k : '—'}</span> <span class="mut">确认 ${x.tech ? x.tech.nconf : '—'}/3 · 收盘 <span class="num">${fmt.pt(x.close)}</span></span>`;
  const calls = `<section class="panel" data-nav="操作结论"><div class="ph"><h2>操作结论</h2><span class="sub">全部按收盘价判断，次日执行</span></div>
    <div class="cmx">
      <div class="cx-h"><span></span><span><i class="idot" style="background:var(--c-sh)"></i>上证指数</span><span><i class="idot" style="background:var(--c-kc)"></i>科创50</span></div>
      <div class="cx-r"><div class="cx-k">立场</div><div class="cx-span"><span class="jd-tag t-${HT}">${R.stance.posture || '立场'}</span> <b>${R.stance.t}</b>
        <div class="cx-kv"><span>目标权益仓位 <b class="num">${r0(P.center)}%</b></span><span>风险分 <b class="num">${r0(R.risk)}</b> <span class="chip ${rt}">${rl}</span></span><span>上证 ${shTot.toFixed(0)}% · 科创50 ${kcTot.toFixed(0)}%</span></div></div></div>
      <div class="cx-r"><div class="cx-k">阶段</div><div class="cx-c">${stCell(SH)}</div><div class="cx-c">${stCell(KC)}</div></div>
      <div class="cx-r"><div class="cx-k">向上</div><div class="cx-c">${upCell(SH)}</div><div class="cx-c">${upCell(KC)}</div></div>
      <div class="cx-r"><div class="cx-k">向下</div><div class="cx-c">${dnCell(SH)}</div><div class="cx-c">${dnCell(KC)}</div></div>
      ${disc.length ? `<div class="cx-r"><div class="cx-k">纪律</div><div class="cx-span">${disc.map(p => `<div class="cx-l nt"><span class="cx-t">纪律</span><span>${p.cond}</span><em>→ ${p.act}</em></div>`).join('')}</div></div>` : ''}
    </div></section>`;

  $('#view-decision').innerHTML = `${hero}
    ${typeof PRO !== 'undefined' && PRO.has ? PRO.brief(R, T) + PRO.narr() : ''}
    ${calls}
    <div class="sect"><h3>两个指数</h3><span>阶段、确认清单与价位梯</span></div>
    <div class="cols" data-nav="两个指数">${idxCard('000001', SH, sSH)}${idxCard('000688', KC, sKC)}</div>
    <div class="sect"><h3>仓位与风险</h3><span>目标仓位、右侧计划与执行纪律</span></div>
    <div class="cols cols-pr">${posPanel}<div class="colstack">${riskPanel}${discPanel}</div></div>
    <div class="sect"><h3>估值</h3><span>中长期赔率，不改仓位</span></div>
    ${VAL.decisionPanel()}
    <div class="sect"><h3>预期与复盘</h3><span>走势区间与昨日立场的检验</span></div>
    <section class="panel" data-nav="区间速览"><div class="ph"><h2>走势区间速览</h2><span class="sub">灰底为预测区；粗线为最可能形态的代表路径，形态判断回测无优势时改画中位数路径</span><button class="pill right" id="go-fc">查看完整预测</button></div><div class="fgrid">${fcCards}</div></section>
    ${reviewPanel}
    <p class="foot">${SNAP.date} 收盘快照（数据 ${SNAP.gen.slice(11, 16)} 生成${FC.code_ver ? `，代码版本 ${FC.code_ver}` : ''}），每个交易日 19:15 自动更新。估值为中证 PE 口径。仅供个人研究，不构成投资建议。</p>`;

  // 仓位输入
  const capIn = $('#in-cap2'), curIn = $('#in-cur2');
  capIn.value = store.get('cap', 500000); curIn.value = store.get('cur', 40);
  const upd = () => {
    const cap = parseFloat(String(capIn.value).replace(/[, ]/g, '')) || 0, cur = parseFloat(curIn.value);
    store.set('cap', capIn.value); store.set('cur', curIn.value);
    const cm = $('#curmark2');
    if (isNaN(cur)) { $('#gap2').textContent = '填入当前权益仓位，查看与目标的差距。'; cm.innerHTML = ''; return; }
    const c = Math.max(0, Math.min(100, cur)), lowRow = Math.abs(c - P.center) < 22;
    cm.innerHTML = `<div class="mark" style="left:calc(${c}% - 1px)"></div><span class="lab ${lowRow ? 'low' : 'top'} cur" style="left:${c}%">当前 ${cur}%</span>`;
    const money = p => '¥' + Math.round(cap * Math.abs(p) / 100).toLocaleString('zh-CN');
    let msg;
    if (cur > P.hi) msg = `高于区间上沿 ${r0(P.hi)}%，反弹日分批减约 <b>${money(cur - P.hi)}</b>，先减科创50。`;
    else if (cur < P.lo) msg = `低于区间下沿 ${r0(P.lo)}%，按右侧计划补到中值约 <b>${money(P.center - cur)}</b>。`;
    else msg = `在目标区间内，维持不动。`;
    $('#gap2').innerHTML = `当前 <b>${cur}%</b>：${msg} <span class="faint">（输入只保存在本浏览器）</span>`;
  };
  capIn.addEventListener('input', upd); curIn.addEventListener('input', upd); upd();
  $('#go-fc').addEventListener('click', () => document.querySelector('#tab-forecast').click());
  document.querySelectorAll('#view-decision [data-jump]').forEach(b => b.addEventListener('click', () => { const t = document.querySelector(`#view-decision [data-nav="${b.dataset.jump}"]`); if (t) { if (t.tagName === 'DETAILS') t.open = true; t.scrollIntoView({ behavior: 'smooth' }); } }));
};
