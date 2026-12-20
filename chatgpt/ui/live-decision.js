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
    return [{ i: 0, k: '放量站上 MA10', v: t.need.ma10, p: t.touch5.ma10, ok: t.confirm[0].ok }, { i: 1, k: 'DIF 高于 DEA', v: t.need.macd, p: t.touch5.macd, ok: t.confirm[1].ok }]
      .sort((a, b) => a.v - b.v);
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
  const recorded = SDONE.filter(e => e.src === '当日生成'), cnt = k => recorded.filter(e => e.verdict === k).length;
  const reviewPanel = yst ? `<section class="panel" data-nav="昨日复盘"><div class="ph"><h2>复盘昨日立场</h2><span class="sub">${md(yst.date)} 的立场，按 ${md(yst.due)} 收盘检验；防守 / 观望 / 进攻各有固定判定口径</span></div>
    ${V.jd({ tone: vTone(yst.verdict), tag: yst.verdict, head: `${md(yst.date)}「${yst.title}」（${yst.posture}）`, why: `${yst.reviewWhy || yst.why}。${(yst.lines || []).join('；')}。` })}
    <p class="note">当时看到的：${yst.sub || '暂无原文'}${yst.src === '按新规则回算' ? ' 这一条是改版后按新规则回算的，当天页面上显示的是旧标题。' : ''}</p>
    <details class="more"><summary>当日生成的 ${recorded.length} 次立场：对 ${cnt('对')} · 错 ${cnt('错')} · 中性 ${cnt('中性')}<span class="faint">（另有回算 ${SDONE.length - recorded.length} 次不计入）</span></summary>
      <div class="scroll-x"><table class="ltab"><thead><tr><th>日期</th><th>立场</th><th>姿态</th><th>次日</th><th>判定</th><th title="之后 5 个交易日的收盘路径：±1.5 倍 ATR">5 日</th></tr></thead><tbody>
      ${recent.slice().reverse().map(e => `<tr><td class="num">${md(e.date)}</td><td>${e.title}${srcChip(e)}</td><td>${e.posture}</td><td>${nxtTxt(e)}</td><td><span class="chip ${vTone(e.verdict)}">${e.verdict}</span></td><td>${e.v5 ? `<span class="chip ${vTone(e.v5)}">${e.v5}</span>` : '<span class="faint">待满 5 日</span>'}</td></tr>`).join('')}
      </tbody></table></div><p class="note">表里是最近 ${recent.length} 次（含回算，标「回算」）。计数只用当日生成的；样本还少，只用来对照，不代表规则有效。判定只看次日一天，不看后续走势。</p></details></section>` : '';

  const ev0=nextEv.filter(e=>e.d===nextEv[0]?.d);
  const HT={crit:'down',warn:'warn',ok:'up',neutral:'neutral'}[R.stance.tone]||'neutral';
  const wPrev=Object.values(BOOK.days).filter(v=>v.row[0]<SNAP.date).sort((a,b)=>b.row[0].localeCompare(a.row[0]))[0];
  const riskDelta=Number.isFinite(wPrev?.risk?.value)?'较 '+md(wPrev.row[0])+' '+signed(R.risk-wPrev.risk.value):'满分 100';
  const prevWeight=wPrev?.weights?.reduce((a,b)=>a+b,0)*100;
  const changeLabel=!Number.isFinite(prevWeight)?'':prevWeight===P.center?' · 持平':' · '+signed(P.center-prevWeight)+' 个百分点';
  const headline=R.stance.t;
  const hero=`<section class="panel glance6" data-nav="今日立场">
    <div class="glanceRow">
      <div class="stance6"><span class="chip ${HT}">${R.stance.posture||'今日立场'}</span>
      <h2>${headline}</h2><p>${R.stance.why||escapeLive(LIVE.meta.brief)}</p></div>
      <button class="risk6" data-jump="风险"><b>${R.riskInfo.label} · ${rl}</b>
      ${V.gauge({value:R.risk,label:'风险分',sub:rl,color:tok(rt),zones:[[0,40,'var(--ok)'],[40,55,'var(--faint)'],[55,70,'var(--warn)'],[70,100,'var(--crit)']]})}
      <small>${riskDelta}</small></button>
      <button class="weight6" data-jump="仓位"><b>模型目标仓位${changeLabel}</b><strong>${P.center}%</strong>
      <div class="stackbar"><i style="flex:${P.sh};background:var(--c-sh)"></i><i style="flex:${P.kc};background:var(--c-kc)"></i><i style="flex:${100-P.center};background:var(--line)"></i></div>
      <small><span>上证 ${P.sh}%</span> <span>科创 ${P.kc}%</span> <span>现金 ${100-P.center}%</span></small></button>
    </div>
    <div class="pair6 quotes6">${quickIndex(SH,0)}${quickIndex(KC,1)}</div>
    <div class="foot6">均线门槛按下一交易日收盘测算。MA10 确认还需放量，失效位仅提示风险。${goTo('review','K 线','看 K 线')}</div>
    ${ev0.length?note('近期事件　'+ev0[0].d+' '+ev0.map(e=>e.k).join('、')):''}
  </section>`;

  // ---------- 2. 指数卡：阶段 → 确认清单 → 价位梯 ----------
  const shortSrc = z => z.src.map(s => s.replace(/ \d\d\/\d\d\/\d\d$/, '')).filter((s, i, a) => a.indexOf(s) === i).slice(0, 3).join(' · ');
  function ladderOf(code, x) {
    const t = x.tech, f = FC.idx[code]['5'], e = endQ(f);
    const near = (a, b) => Math.abs(a / b - 1) < 0.0015;
    const ent = [];
    const fl = isHold(x)?null:x.lo250?.v<x.close?{v:x.lo250.v,title:'一年低点'}:x.boll?.lower<x.close?{v:x.boll.lower,title:'布林下轨'}:null;
    const inv = t.invalid ? { v: t.invalid.v, kind: 'inv', tag: '失效', title: '近 60 日低点', sub: `5 日触及 ${pc(t.touch5.invalid)} · 风险提示` }
      : fl ? { v: fl.v, kind: 'inv', tag: '防守', title: fl.title, sub: `失效位已跌破 · 参考位` } : null;
    const trg = triggers(x).map(o => ({ v: o.v, kind: 'trig', tag: o.ok ? '守住' : '确认', title: `${o.k}（次日所需）`, sub: `5 日价格达标 ${pc(o.p)} · ${o.i===0?'另验量能':'DIF 高于 DEA'}` }));
    [...t.levels.up.slice(0, 3), ...t.levels.dn.slice(0, 3)].forEach(z => {
      const hit = [inv, ...trg].find(o => o && near(o.v, z.mid));
      if (hit) { hit.title += ` · ${shortSrc(z)}`; return; }
      ent.push({ v: z.mid, kind: z.side === '压力' ? 'up' : 'dn', tag: z.side, title: shortSrc(z), sub: `5 日触及 ${pc(z.p5)} · 距 ${fmt.pct(z.dist)}` });
    });
    ent.push(...trg); if (inv) ent.push(inv);
    ent.push({ v: x.close, kind: 'now', tag: '现价', title: `<span class="${sgn(x.chgPct)}">${fmt.pct(x.chgPct)}</span>`, sub: `5 日 80% 区间 ${e[0].toFixed(2)}–${e[4].toFixed(2)} · 中枢 ${e[2].toFixed(0)}` });
    return V.ladder({ entries: ent, band: [e[0], e[4]], band50: [e[1], e[3]], mid: e[2], name: x.name });
  }
  function ladderFallback(code, x) {
    const f = FC.idx[code]['5'], e = endQ(f), tp = n => { const t = f.touch.find(t => t.name === n); return t ? t.p : null; };
    const ent = [['MA5', x.ma[5]], ['MA10', x.ma[10]], ['MA20', x.ma[20]], ['布林下轨', x.boll.lower]].map(([k, v]) => ({ v, kind: v >= x.close ? 'up' : 'dn', tag: v >= x.close ? '压力' : '支撑', title: k, sub: `5 日触及 ${pc(tp(k))}` }));
    ent.push({ v: x.close, kind: 'now', tag: '现价', title: fmt.pct(x.chgPct), sub: `5 日 80% 区间 ${e[0].toFixed(2)}–${e[4].toFixed(2)}` });
    return V.ladder({ entries: ent, band: [e[0], e[4]], band50: [e[1], e[3]], mid: e[2], name: x.name });
  }
  const fact = (k, v, cls = '') => `<div><span>${k}</span><b class="num ${cls}">${v}</b></div>`;
  function idxCard(code, x, s) {
    const t = x.tech, tone = stateTone(s.state);
    const head = `<div class="ic-head">
        <div class="ic-name"><span class="idot" style="background:${COL[code]}"></span><h3>${x.name}</h3><span class="chip ${tone}">${s.state}</span>${t ? `<span class="faint">自 ${md(t.stage.since)} · 第 ${t.stage.days} 天</span>` : ''}</div>
        <div class="ic-px ${sgn(x.q.change)}"><span class="num">${fmt.pt(x.close)}</span><small class="num">${x.q.change > 0 ? '+' : ''}${x.q.change.toFixed(2)}　${fmt.pct(x.chgPct)}</small></div></div>`;
    if (!t) return `<section class="panel icard">${head}${V.stepper({ k: s.state, tone })}<h4 class="h4">价位梯</h4>${ladderFallback(code, x)}</section>`;
    const mtf = t.m60 ? `<div class="mtf"><span>日线 <b class="${t.mtf.daily === '多' ? 'up' : t.mtf.daily === '空' ? 'down' : ''}">${t.mtf.daily}</b></span><span>60 分钟 <b class="${t.mtf.m60 === '多' ? 'up' : t.mtf.m60 === '空' ? 'down' : ''}">${t.mtf.m60}</b></span><span class="faint">${t.mtf.daily !== t.mtf.m60 ? '两个周期方向不同' : '两个周期同向'}</span></div>` : '';
    const cks = t.confirm.map((c, i) => `<li class="${c.ok ? 'on' : ''}"><span class="ckb" aria-hidden="true">${c.ok ? '✓' : i + 1}</span><div><b>${c.k}</b><small>${c.note}</small></div></li>`).join('');
    const ev = t.events.slice(0, 4).map(e => `<span class="evc ${e.tone}">${md(e.d)} ${e.k}</span>`).join('');
    const ztab = `<details class="more"><summary>价位明细（依据与强度）</summary><div class="scroll-x"><table class="ztab"><thead><tr><th>区间</th><th class="n">中值</th><th class="n">距现价</th><th>依据</th><th class="n">强度</th><th class="n">5 日触及</th></tr></thead><tbody>
      ${[...t.levels.up.slice().reverse(), ...t.levels.dn].map(z => `<tr><td class="num">${z.lo === z.hi ? fmt.pt(z.lo) : `${fmt.pt(z.lo)}–${fmt.pt(z.hi)}`}</td><td class="n num ${z.side === '压力' ? 'up' : 'down'}">${fmt.pt(z.mid)}</td><td class="n num">${fmt.pct(z.dist)}</td><td class="note">${z.src.join('、')}</td><td class="n num">${z.w.toFixed(1)}</td><td class="n num">${pc(z.p5)}</td></tr>`).join('')}
      </tbody></table></div><p class="note">强度 = 落在同一价位附近的依据加权个数（一年高低点 2、前高前低与 MA20/60 1.5、均线与回撤 1、60 分钟 0.5、整数关口 0.3）。</p></details>`;
    return `<section class="panel icard">
      ${head}
      ${V.stepper({ k: s.state, tone })}
      <ul class="why">${t.stage.why.map(w => `<li>${w}</li>`).join('')}</ul>
      ${mtf}
      <div class="h4row"><h4 class="h4">右侧确认清单</h4><span class="sub">三项中至少满足两项，再结合阶段判断</span><span class="chip ${t.nconf >= 2 ? 'ok' : t.nconf === 1 ? 'warn' : 'neutral'}">${t.nconf} / 3</span></div>
      <ol class="cks">${cks}</ol>
      ${rsBlock(x)}
      <div class="h4row"><h4 class="h4">价位梯</h4><span class="sub">竖轴按真实价格比例。压力 / 支撑：5 个交易日内收盘触及的概率；确认价：次日所需收盘价，概率按逐日重算的均线 / MACD 计，MA10 概率仅统计价格，放量条件另外核对</span></div>
      <div class="scroll-x ladder6">${ladderOf(code, x)}</div>
      <div class="lad-leg"><span><i class="b80"></i>5 日 80% 区间</span><span><i class="b50"></i>50% 区间</span><span><i class="dot up"></i>压力</span><span><i class="dot dn"></i>支撑</span><span><i class="dot trig"></i>确认价</span><span><i class="dot inv"></i>失效位</span></div>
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
    const ex = `离场线 MA20 <b class="num">${fmt.pt(rs.ma20)}</b>（下个交易日约 ${fmt.pt(rs.need_ma20)}）· ${rs.below ? `已连续 <b>${rs.below}</b> 日收在其下${rs.below >= 2 ? '，已触发离场' : '，再 1 日即离场'}` : '收盘在其上'}`;
    return `<div class="h4row"><h4 class="h4">确认质量分</h4><span class="sub">达到 2 项可加满，之后低于 2 项不自动减仓</span>${posChip}<span class="chip ${rs.q >= 2 ? 'ok' : rs.q === 1 ? 'warn' : 'neutral'}">${rs.q} / 4</span></div>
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
    <div class="ph"><h2>仓位与右侧计划</h2><span class="sub">每个指数上限 50% · 收盘判断，下一交易日收盘模拟执行</span><span class="right chip neutral">目标 ${r0(P.center)}%</span></div>
    <p class="note">立场反映当天走势，仓位沿用上次信号，满足调仓条件才变化。质量分回落不会单独触发减仓。</p>
    <div class="eq">
      <span><small>上证指数</small><b class="num">${r0(P.sh)}%</b><small>${P.holdSH ? '固定持有' : (SH.tech && SH.tech.rside ? '右侧' + SH.tech.rside.label : sSH.state)} · 满额 ${P.sleeve}%</small></span><i>+</i>
      <span><small>科创50</small><b class="num">${r0(P.kc)}%</b><small>${P.holdKC ? '固定持有' : (KC.tech && KC.tech.rside ? '右侧' + KC.tech.rside.label : sKC.state)} · 满额 ${P.sleeve}%</small></span><i>=</i>
      <span class="hl"><small>目标权益仓位</small><b class="num">${r0(P.center)}%</b><small>容差 ±5 个百分点</small></span>
      <span class="cap"><small>风险分 ${scoreText(R.risk)}</small><b class="num">${R.risk == null ? '未评估' : P.riskAlert ? '报警' : '正常'}</b><small>只报警，不封顶</small></span>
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
    <details class="more"><summary>右侧计划与执行条件</summary>${T ? `<div class="h4row" style="margin-top:18px"><span class="sub">进入右侧确认时先取该份额的一半，质量分达到 2/4 即可加满。此后即使质量分回落，也等连续两日收盘低于 MA20 才离场。触及价格的概率未计放量条件。择时夏普比率低于同均值恒定仓位超过 0.1 时，改用固定持有。</span></div>
    <div class="scroll-x"><table class="btab"><thead><tr><th class="n">批</th><th></th><th class="n">加仓</th><th>条件</th><th class="n">最近触发价</th><th class="n">5 日价格条件</th></tr></thead>
      <tbody>${batchRows(SH, P.shW)}${batchRows(KC, P.kcW)}</tbody></table></div>` : ''}</details>
  </section>`;
  const discPanel = disc.length ? `<section class="panel" data-nav="纪律"><div class="ph"><h2>执行纪律</h2><span class="sub">单独列示，模拟组合仅使用模型目标权重</span></div>
    <ul class="disc">${disc.map(p => `<li><b>${p.cond}</b><span>→ ${p.act}</span></li>`).join('')}</ul></section>` : '';

  // ---------- 4. 风险 ----------
  const comp = ['波动', '回撤', '宽度', '趋势'].map((k, i) => ({ k, sh: R.rSH.parts[i].v, kc: R.rKC.parts[i].v, w: R.rSH.parts[i].w }));
  const lvlColor = v => v >= 70 ? 'var(--crit)' : v >= 40 ? 'var(--warn)' : 'var(--ok)';
  const compRows = comp.map(c => `<div class="rc"><span>${c.k}<small> ×${c.w}</small></span>
      <span class="rcbar" title="上证 ${r0(c.sh)}"><i style="width:${c.sh??0}%;background:${lvlColor(c.sh)}"></i></span><b class="num">${r0(c.sh)}</b>
      <span class="rcbar" title="科创50 ${r0(c.kc)}"><i style="width:${c.kc??0}%;background:${lvlColor(c.kc)}"></i></span><b class="num">${r0(c.kc)}</b></div>`).join('')
    + `<div class="rc"><span>外围<small> ×0.1</small></span><span class="rcbar wide"><i style="${R.ext.score == null ? 'display:none' : 'width:' + R.ext.score + '%;background:' + lvlColor(R.ext.score)}"></i></span><b class="num" style="grid-column:5">${r0(R.ext.score)}</b></div>`;
  const on = R.checks.filter(c => c.hit), off = R.checks.filter(c => !c.hit);
  const sigs = items=>items.map(c => `<li class="${c.hit ? c.lvl : 'off'}"><span class="st" aria-hidden="true"></span><div><b>${c.title}</b><small>${c.hit ? '触发 · ' : ''}${c.rule}</small></div></li>`).join('');
  const riskPanel = `<section class="panel" data-nav="风险">
    <div class="ph"><h2>${R.riskInfo.label}</h2><span class="sub">0–100 分，分数越高风险越大 · 权重为经验值</span><span class="right chip ${rt}">${R.risk.toFixed(2)} · ${rl}</span></div>
    <div class="rc rchead"><span></span><span><span class="idot" style="background:var(--c-sh)"></span>上证</span><span></span><span><span class="idot" style="background:var(--c-kc)"></span>科创50</span><span></span></div>
    ${compRows}
    ${details('权重、覆盖范围与外围分项',riskBreakdown(R.riskInfo))}
    <p class="note">风险分只用于提示，不改变仓位。宽度取各自范围内下跌家数占涨跌家数之比，不含平盘。</p>
    <div class="h4row" style="margin-top:18px"><h4 class="h4">信号灯</h4><span class="sub">${on.length} 条触发 / ${R.checks.length} 条校验</span></div>
    <ul class="sigs">${sigs(on)}</ul>
    ${off.length?details('其他 '+off.length+' 项检查','<ul class="sigs">'+sigs(off)+'</ul>'):''}
  </section>`;

  // ---------- 5. 区间速览 ----------
  const fcCards = [['000001', '5'], ['000001', '20'], ['000688', '5'], ['000688', '20']].map(([code, H]) => {
    const f = FC.idx[code][H], x = code === '000001' ? SH : KC, e = endQ(f);
    const o = f.ps.map((p, i) => [p, i]).sort((a, b) => b[0] - a[0]); const close = o[0][0] - o[1][0] < .08;

    return `<article class="fcard"><div class="fc-t"><b>${x.name}</b><span class="faint">${H === '5' ? '未来 5 个交易日' : '未来 20 个交易日'}</span></div>
      ${V.miniFan({ hist: x.c.slice(H === '5' ? -20 : -40), q: f.q.map(r => r.slice(0, f.H)), rep: shapeOK(f) ? f.rep.slice(0, f.H) : f.q[2].slice(0, f.H), color: shapeOK(f) ? SHAPE_TONE[o[0][1]] : 'var(--info)', now: x.close })}
      <div class="fc-b">${shapeOK(f) ? `<span class="chip" style="background:color-mix(in oklab, ${SHAPE_TONE[o[0][1]]} 14%, var(--surface));color:${SHAPE_TONE[o[0][1]]}">${SHAPES[o[0][1]]} ${r0(o[0][0] * 100)}%</span>${close ? '<span class="faint">方向不明</span>' : ''}` : `<span class="chip neutral" >中位数路径</span>`}</div>
      <div class="fc-r"><span>80% 区间</span><b class="num">${e[0].toFixed(2)}–${e[4].toFixed(2)}</b></div>
      <div class="fc-r"><span>50% 区间</span><b class="num">${e[1].toFixed(2)}–${e[3].toFixed(2)}</b></div>
</article>`;
  }).join('');

  $('#view-decision').innerHTML = `${hero}
    ${wPrev&&!reviewPanel?section('上次立场',note(wPrev.row[0]+'　'+wPrev.stance+'　模型仓位 '+prevWeight+'%')+goTo('scorecard','逐日判断与结算','核对历次判断'),wPrev.row[3]?'上次存档':'初始化，不计分'):reviewPanel}
    <div class="pair6 by6">${posPanel}${riskPanel}</div>
    <details class="panel fold fx" data-nav="指数明细"><summary><h2>双指数明细</h2><span class="sub">确认清单、质量分、支撑与压力价位梯</span></summary>
    <div class="fold-body"><div class="cols">${idxCard('000001',SH,sSH)}${idxCard('000688',KC,sKC)}</div></div></details>
    ${discPanel}
    ${peCompact()}
    <section class="panel" data-nav="区间速览"><div class="ph"><h2>走势区间速览</h2><button class="desklink right" id="go-fc">查看完整预测 →</button></div><div class="fgrid">${fcCards}</div>${note('灰底为预测期，蓝线为中位数。深浅色带分别覆盖中间 50% 和 80% 的模拟路径。')}</section>
    ${themePanel()}
    <p class="foot">模型仓位仅供复盘研究，不代表真实持仓。交易日 19:20 启动更新。</p>`;
  // 仓位输入
  const capIn = $('#in-cap2'), curIn = $('#in-cur2');
  capIn.value = store.get('cap', ''); curIn.value = store.get('cur', '');
  const upd = () => {
    const raw=capIn.value.replace(/[,， ]/g,''),cap=Number(raw),cur=Number(curIn.value);
    const out=$('#gap2'),cm=$('#curmark2'); cm.innerHTML='';
    if(raw&&(!Number.isFinite(cap)||cap<=0)){out.textContent='总资金须为正数，也可以留空。';return}
    if(curIn.value.trim()&&(!Number.isFinite(cur)||cur<0||cur>100)){out.textContent='权益仓位请输入 0 到 100 之间的数字。';return}
    store.set('cap', capIn.value); store.set('cur', curIn.value);
    if(!curIn.value.trim()){out.textContent='填写当前仓位即可比较比例，总资金选填。输入仅保存在本浏览器。';return}
    const gap=P.center-cur;
    cm.innerHTML='<div class="mark" style="left:calc('+cur+'% - 1px)"></div>';
    out.textContent=(cur>=P.lo&&cur<=P.hi?'在目标范围内':'在目标范围外')+' · 当前 '+cur+'%，'+(gap===0?'与目标一致':(gap>0?'低于':'高于')+'目标 '+Number(Math.abs(gap).toFixed(2))+' 个百分点'+(cap?'，约 ¥'+Math.round(cap*Math.abs(gap)/100).toLocaleString('zh-CN'):''))+'。';
  };
  capIn.addEventListener('input', upd); curIn.addEventListener('input', upd); upd();
  $('#themes-open')?.addEventListener('click',()=>{document.querySelector('#tab-forecast').click();document.querySelector('#view-forecast [data-nav="主线排名"]')?.scrollIntoView({block:'start'})});
  $('#go-fc').addEventListener('click', () => document.querySelector('#tab-forecast').click());
  document.querySelectorAll('#view-decision [data-jump]').forEach(b => b.addEventListener('click', () => { const t = document.querySelector(`#view-decision [data-nav="${b.dataset.jump}"]`); if (t) { if (t.tagName === 'DETAILS') t.open = true; t.scrollIntoView({ behavior: 'smooth' }); } }));
};
