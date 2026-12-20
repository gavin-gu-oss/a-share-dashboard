// ===== 指标层 + 规则层：只从 SNAP 读原始数据，所有页面共用这里的结果 =====
// 缺失数据保留为空。旧版快照可能缺整个分组，或含不完整的报价。
function marketView(raw) {
  const good = a => !!a && typeof a.name === 'string' && Number.isFinite(a.last) && a.last > 0 && Number.isFinite(a.change_pct);
  const list = a => Array.isArray(a) ? a.filter(good) : [];
  const g = raw || {}, groups = {};
  for (const key of ['US','APAC','EU','FX']) groups[key] = list(g.groups?.[key]);
  return {groups, commodities:list(g.commodities), fx:list(g.fx), us_megacap:list(g.us_megacap),
    vix: good(g.vix) ? g.vix : null, sox:good(g.sox) ? g.sox : null, hstech:good(g.hstech) ? g.hstech : null};
}
function modelRows(from = '', to = FC.date) {
  return (FC.ledger?.idx || []).filter(e => e.status === '已结算' && (e.kind || '模型') === '模型' &&
    (e.ver || 'v1') === (FC.model_ver || 'v1') && e.due >= from && e.due <= to);
}
const Engine = (SNAP) => {
  const TK = (typeof TECH !== 'undefined' && TECH) ? TECH : null;   // 结构层（Python 算好，页面只读）
  const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
  const std = a => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const quantile = (arr, q) => { const s = [...arr].sort((a, b) => a - b); const p = (s.length - 1) * q; const lo = Math.floor(p), hi = Math.ceil(p); return s[lo] + (s[hi] - s[lo]) * (p - lo); };
  const smaAt = (arr, n, i) => (i + 1 >= n ? mean(arr.slice(i + 1 - n, i + 1)) : null);

  // ---------- 指标层 ----------
  function indicators(code) {
    const bars = SNAP.k[code];
    const d = bars.map(b => b[0]), o = bars.map(b => b[1]), h = bars.map(b => b[2]), l = bars.map(b => b[3]), c = bars.map(b => b[4]), v = bars.map(b => b[5]);
    const N = c.length, i = N - 1;
    const meta = SNAP.idx[code], q = meta.q, t = meta.t;
    const ma = {}; [5, 10, 20, 60, 120].forEach(n => ma[n] = smaAt(c, n, i));
    const ret = n => c[i] / c[i - n] - 1;
    const lr = c.slice(1).map((x, k) => Math.log(x / c[k]));          // lr[k] = ln(c[k+1]/c[k])
    const rv20 = std(lr.slice(-20)) * Math.sqrt(250);
    const rv250 = std(lr) * Math.sqrt(250);
    const rvSeries = []; for (let k = 20; k <= lr.length; k++) rvSeries.push(std(lr.slice(k - 20, k)) * Math.sqrt(250));
    const rv20Pct = rvSeries.filter(x => x <= rv20).length / rvSeries.length;
    const tr = []; for (let k = 1; k < N; k++) tr.push(Math.max(h[k] - l[k], Math.abs(h[k] - c[k - 1]), Math.abs(l[k] - c[k - 1])));
    const atr14 = mean(tr.slice(-14));
    const iHi = h.indexOf(Math.max(...h)), iLo = l.indexOf(Math.min(...l));
    const hi = n => Math.max(...h.slice(-n)), lo = n => Math.min(...l.slice(-n));
    const vr = mean(v.slice(-5)) / mean(v.slice(-60));                 // 量比（全站唯一口径）= 5 日均量 ÷ 60 日均量
    const volVs5 = v[i] / mean(v.slice(-6, -1));                      // 今日量 ÷ 前 5 日均量
    const boll = t.boll, bollPos = (c[i] - boll.lower) / (boll.upper - boll.lower);
    const ret20z = ret(20) / (rv20 * Math.sqrt(20 / 250));
    const adv = q.advancers, dec = q.decliners, unch = q.unchanged;
    return {
      code, name: meta.name, scope: meta.scope, d, o, h, l, c, v, N, q, t, ma,
      close: c[i], chgPct: q.change_pct / 100, ret5: ret(5), ret20: ret(20), ret60: ret(60), ret20z,
      rv20, rv250, rv20Pct, atr14, atrPct: atr14 / c[i],
      hi250: { v: h[iHi], d: d[iHi] }, lo250: { v: l[iLo], d: d[iLo] },
      hi20: hi(20), lo20: lo(20), hi60: hi(60), lo60: lo(60),
      dd: c[i] / h[iHi] - 1, vr, volVs5, boll, bollPos,
      rsi6: t.rsi.rsi6, rsi12: t.rsi.rsi12, kdj: t.kdj, macd: t.macd, arrangement: t.ma.arrangement,
      adv, dec, unch, decShare: adv != null && dec != null && adv + dec > 0 ? dec / (adv + dec) : null, tech: TK ? TK.idx[code] : null,
    };
  }

  // ---------- 状态分 0–100：50 为中性，逐项加减 ----------
  function stateScore(x) {
    const p = [];
    p.push({ k: '价格 vs MA20', v: x.close > x.ma[20] ? 8 : -8, note: `偏离 ${fmt.pct(x.close / x.ma[20] - 1)}` });
    p.push({ k: 'MA20 vs MA60', v: x.ma[20] > x.ma[60] ? 7 : -7, note: x.ma[20] > x.ma[60] ? '中期向上' : '中期向下' });
    p.push({ k: '均线排列', v: x.arrangement === 'bullish_alignment' ? 5 : x.arrangement === 'bearish_alignment' ? -5 : 0, note: x.arrangement === 'bullish_alignment' ? '多头排列' : x.arrangement === 'bearish_alignment' ? '空头排列' : '交织' });
    p.push({ k: '20 日动量', v: clamp(x.ret20z * 6, -15, 15), note: `${fmt.pct(x.ret20)} · ${x.ret20z.toFixed(1)}σ` });
    p.push(x.decShare == null ? { k: '涨跌宽度', v: 0, note: '缺成分涨跌数据，按 0 计' } : { k: '涨跌宽度', v: (x.adv - x.dec) / (x.adv + x.dec) * 10, note: `涨 ${x.adv} / 跌 ${x.dec}` });
    const up = x.q.change > 0;
    const vs = up ? (x.vr >= 1 ? 5 : 2) : (x.vr >= 1 ? -5 : -2);
    p.push({ k: '量价', v: vs, note: `${up ? '上涨' : '下跌'} · 量比 ${x.vr.toFixed(2)}` });
    const score = clamp(50 + p.reduce((s, a) => s + a.v, 0), 0, 100);
    let state;
    if (x.close > x.ma[20] && x.ma[20] > x.ma[60]) state = '上升';
    else if (x.close < x.ma[20] && x.ma[20] < x.ma[60]) state = '下跌';
    else state = '震荡';
    const oversoldFlags = [];
    if (x.rsi6 < 20) oversoldFlags.push(`RSI6 ${x.rsi6.toFixed(1)} < 20`);
    if (x.bollPos < 0.1) oversoldFlags.push(`布林位置 ${(x.bollPos * 100).toFixed(0)}% < 10%`);
    if (x.ret20z < -2) oversoldFlags.push(`20 日跌幅 ${x.ret20z.toFixed(1)}σ`);
    if (state === '下跌' && oversoldFlags.length) state = '超跌';
    if (x.tech) state = x.tech.stage.k;                              // 六档阶段以结构层为准
    return { parts: p, score, state, oversoldFlags };
  }

  // ---------- 风险分 0–100 ----------
  function riskScore(x) {
    const p = [
      { k: '波动', w: 0.30, v: x.rv20Pct * 100, note: `20 日年化 ${fmt.pct0(x.rv20)}，处于近一年第 ${Math.round(x.rv20Pct * 100)} 百分位` },
      { k: '回撤', w: 0.25, v: clamp(-x.dd / x.rv250 * 60, 0, 100), note: `距一年高点 ${fmt.pct(x.dd)}` },
      x.decShare == null ? { k: '宽度', w: 0.25, v: null, note: '宽度缺失，不计权重' } : { k: '宽度', w: 0.25, v: clamp((x.decShare - 0.5) / 0.4 * 100, 0, 100), note: `下跌家数占 ${fmt.pct0(x.decShare)}` },
      { k: '趋势', w: 0.20, v: (x.close < x.ma[20] ? 50 : 0) + (x.close < x.ma[60] ? 50 : 0), note: `${x.close < x.ma[20] ? '低于' : '高于'} MA20，${x.close < x.ma[60] ? '低于' : '高于'} MA60` },
    ];
    const valid=p.filter(a=>Number.isFinite(a.v)), coverage=valid.reduce((s,a)=>s+a.w,0);
    return {parts:p, coverage, score:valid.reduce((s,a)=>s+a.w*a.v,0)/coverage};
  }

  function externalRisk() {
    const gm = marketView(SNAP.gm);
    const age=x=>x?.asof && /^20\d\d-\d\d-\d\d$/.test(x.asof)? (Date.parse(SNAP.date)-Date.parse(x.asof))/86400000:NaN;
    const vix=age(gm.vix)>=1&&age(gm.vix)<=5?gm.vix:null;
    const names=['日经225','韩国KOSPI','恒生指数'];
    const picked=names.map(n=>gm.groups.APAC.find(a=>a.name===n&&age(a)===0));
    const apac=picked.filter(Boolean), apacAvg=apac.length?mean(apac.map(a=>a.change_pct)):null;
    const vixPart=vix?clamp((vix.last-12)/18*100,0,100):null;
    const apacPart=apacAvg==null?null:clamp(-apacAvg/3*100,0,100);
    const missing=[!vix&&'VIX',...names.filter((n,i)=>!picked[i])].filter(Boolean);
    const coverage=(vix?0.5:0)+apac.length/6;
    const score=coverage?((vixPart??0)*.5+(apacPart??0)*apac.length/6)/coverage:null;
    return {score,coverage,apacAvg,vix,vixPart,apacPart,us:gm.groups.US,missing,note:missing.length?'缺少 '+missing.join('、'):''};
  }

  // ---------- 简易历史分布预测：波动率标准化的经验分位 ----------
  function forecast(x, H) {
    const c = x.c; const lr = c.slice(1).map((v, k) => Math.log(v / c[k]));
    const sigAt = t => std(lr.slice(t - 20, t));                    // 用 t 之前 20 根算日波动
    const samples = [];                                             // {t, z}
    for (let t = 20; t + H < c.length; t++) samples.push({ t, z: Math.log(c[t + H] / c[t]) / (sigAt(t) * Math.sqrt(H)) });
    const zs = samples.map(s => s.z);
    const q10 = quantile(zs, 0.1), q50 = quantile(zs, 0.5), q90 = quantile(zs, 0.9);
    const sNow = std(lr.slice(-20)) * Math.sqrt(H);
    const now = c[c.length - 1];
    // 外样本校验：每个锚点只用锚点之前已结算的样本
    let hit = 0, n = 0;
    for (const a of samples) {
      const past = samples.filter(s => s.t + H <= a.t).map(s => s.z);
      if (past.length < 60) continue;
      const lo = quantile(past, 0.1), hi = quantile(past, 0.9);
      n++; if (a.z >= lo && a.z <= hi) hit++;
    }
    return {
      H, n: zs.length, indep: Math.round(zs.length / H), lo: now * Math.exp(q10 * sNow), mid: now * Math.exp(q50 * sNow), hi: now * Math.exp(q90 * sNow),
      pUp: zs.filter(z => z > 0).length / zs.length, calib: { n, hit: n ? hit / n : null },
    };
  }

  // ---------- 汇总：立场、仓位、计划、风险提示 ----------
  const SH = indicators('000001'), KC = indicators('000688');
  const sSH = stateScore(SH), sKC = stateScore(KC);
  const rSH = riskScore(SH), rKC = riskScore(KC), ext = externalRisk();
  const missing=[...ext.missing,...[rSH,rKC].flatMap((r,i)=>r.parts.filter(a=>!Number.isFinite(a.v)).map(a=>['上证','科创50'][i]+a.k))];
  const coverage=.495*rSH.coverage+.405*rKC.coverage+.1*ext.coverage;
  const risk=(.495*rSH.score*rSH.coverage+.405*rKC.score*rKC.coverage+.1*(ext.score??0)*ext.coverage)/coverage;
  const label=!ext.coverage?'境内参考分':missing.length?'综合风险分（估算）':'综合风险分';
  const riskInfo={version:'risk-2',value:risk,label,coverage,missing,complete:!missing.length,sh:rSH,kc:rKC,external:{score:ext.score,vix:ext.vixPart,apac:ext.apacPart,meanPct:ext.apacAvg}};
  const riskNote=missing.length?label+' · 缺少'+missing.join('、')+'，按已取得的 '+(coverage*100).toFixed(1)+'% 权重折算。仅作参考。':'';


  // 2026-12-18a 仓位方案 A：账户分两份，上证一份 50%、科创50 一份 50%（替代原来的 30% 占位底仓 + 阶段加减 + 风险分封顶）
  const SLEEVE = 50, shW = 0.5, kcW = 0.5, kcBase = 0.5, tilt = 0;
  const TACT = { '上升': 20, '右侧确认': 10, '震荡': 0, '止跌待确认': -5, '超跌': -5, '下跌': -10 };
  // 执行模式（2026-12-09a）：择时回测明显跑输恒定仓位的指数 = 固定持有，阶段不再调整它那一份仓位
  const modeOf = code => (TK && TK.rules && TK.rules[code] && TK.rules[code].mode) || 'timing';
  const holdSH = modeOf('000001') === 'hold', holdKC = modeOf('000688') === 'hold';
  // 2026-12-17b：择时模式的指数按右侧三层的当日仓位调整（满仓 +20、半仓 +10、空仓按阶段且不为正）
  const rsOf = x => x && x.tech && x.tech.rside;
  // 每一份：固定持有 = 满额；择时 = 右侧三层的 0 / 半仓 / 满仓；没有结构层数据时按阶段（上升满、右侧确认半、其余 0）
  const sleeveOf = (x, hold, st) => { if (hold) return 1; const rs = rsOf(x); if (rs) return rs.pos; return st === '上升' ? 1 : st === '右侧确认' ? 0.5 : 0; };
  const sSh = sleeveOf(SH, holdSH, sSH.state), sKc = sleeveOf(KC, holdKC, sKC.state);
  const center = SLEEVE * sSh + SLEEVE * sKc;
  // 风险分只报警、不再封顶（权重未经检验，2026-12-18a 起不进仓位）
  const riskAlert = risk >= 70 ? '高' : risk >= 55 ? '偏高' : null;
  const position = { center, lo: Math.max(0, center - 5), hi: Math.min(100, center + 5), sh: SLEEVE * sSh, kc: SLEEVE * sKc, sSh, sKc, sleeve: SLEEVE,
    shW, kcW, kcBase, tilt, holdSH, holdKC, riskAlert, base: null, tactical: center - 50, cap: 100 };

  let stance = risk >= 70 ? (sSH.state === '超跌' ? { t: '防守，不追杀', tone: 'crit' } : { t: '优先控风险', tone: 'crit' })
    : risk >= 55 ? { t: '谨慎持有', tone: 'warn' } : sSH.state === '上升' ? { t: '顺势持有', tone: 'ok' } : { t: '均衡观望', tone: 'neutral' };
  const stg = [sSH.state, sKC.state];
  if (stg.includes('右侧确认')) stance = risk >= 70 ? { t: '确认出现，小步跟进', tone: 'warn' } : { t: '右侧跟进', tone: 'ok' };
  else if (stg.includes('止跌待确认')) stance = { t: '止跌待确认，不抢跑', tone: 'warn' };
  // 新口径：阶段定底色、当天变化定标题（Python 结构层算好，规则见 stance.py）；风险分 ≥ 70 时加前缀
  if (TK && TK.stance && TK.stance.today) {
    const s = TK.stance.today;
    stance = { t: (risk >= 70 && !s.title.startsWith('高风险') ? '高风险 · ' : '') + s.title, tone: s.tone, sub: s.sub, why: s.why, kind: s.kind, posture: s.posture };
  }

  // 触发条件只定义一次：分批计划与次日计划共用
  const lv = {
    shBollLo: SH.boll.lower, shLo: SH.lo250.v, shMa5: SH.ma[5], shMa10: SH.ma[10], shMa20: SH.ma[20],
    kcLo: KC.lo250.v, kcMa10: KC.ma[10], kcBollLo: KC.boll.lower,
  };
  const dist = (level, from) => level / from - 1;
  let batches = [
    { n: 1, name: '打底', share: 0.4, cond: `上证收盘站上 MA5（${fmt.pt(lv.shMa5)}），且当日量不低于 5 日均量`, level: lv.shMa5, idx: SH },
    { n: 2, name: '确认', share: 0.3, cond: `上证收盘站上 MA10（${fmt.pt(lv.shMa10)}）`, level: lv.shMa10, idx: SH },
    { n: 3, name: '跟随', share: 0.3, cond: `上证收盘站上 MA20（${fmt.pt(lv.shMa20)}），且 MA20 走平或向上`, level: lv.shMa20, idx: SH },
  ].map(b => ({ ...b, dist: dist(b.level, b.idx.close), pct: center * b.share }));

  let plan = [
    { tag: '险', tone: 'crit', who: '上证指数', cond: `收盘跌破布林下轨 ${fmt.pt(lv.shBollLo)}`, dist: dist(lv.shBollLo, SH.close), act: `目标仓位降到区间下沿 ${Math.round(position.lo)}%，暂停所有新增`, why: '下轨失守意味着超跌后仍无承接，今日低点已是近一年最低' },
    { tag: '机', tone: 'ok', who: '上证指数', cond: batches[0].cond, dist: batches[0].dist, act: `执行第 1 批，加 ${+batches[0].pct.toFixed(1)}% 仓位`, why: '超跌后先等站回最短均线再动手，不抄当天的底' },
    { tag: '机', tone: 'ok', who: '上证指数', cond: batches[1].cond, dist: batches[1].dist, act: `执行第 2 批，再加 ${+batches[1].pct.toFixed(1)}%`, why: '站上 MA10 说明反抽延续到第二个台阶' },
    { tag: '险', tone: 'crit', who: '科创50', cond: `收盘跌破一年低点 ${fmt.pt(lv.kcLo)}（${KC.lo250.d}）`, dist: dist(lv.kcLo, KC.close), act: '科创50 部分降为 0，权益全部放在宽基', why: '跌破年内低点后下方没有可参照的支撑' },
    { tag: '机', tone: 'ok', who: '科创50', cond: `收盘站上 MA10 ${fmt.pt(lv.kcMa10)}`, dist: dist(lv.kcMa10, KC.close), act: `科创50 恢复到占权益 ${fmt.pct0(kcBase)}（去掉弱势倾斜）`, why: '科创50 波动是上证的 2 倍以上，先确认止跌再给弹性' },
    { tag: '纪', tone: 'neutral', who: '两个指数', cond: `盘中跌幅超过 1.5 倍 ATR（上证 ${fmt.pct(-1.5 * SH.atrPct)}，科创50 ${fmt.pct(-1.5 * KC.atrPct)}）`, dist: null, act: '当天不新开仓，按收盘价再判断', why: '放量急跌日的盘中买点胜率低' },
  ];

  // ---------- 结构层驱动：分批按「阶段 + 三选二确认清单」，两个指数各用自己的结构位 ----------
  if (TK) {
    const OKST = ['止跌待确认', '右侧确认', '上升'];
    const sleeves = [{ x: SH, w: shW, s: sSH }, { x: KC, w: kcW, s: sKC }];
    batches = []; plan = [];
    sleeves.forEach(({ x, w, s }) => {
      const t = x.tech, k = t.nconf, need = t.need, tp = t.touch5 || {};
      if (modeOf(x.code) === 'hold') {   // 固定持有：不分批，失效位只作风险提示
        const rb = TK.rules[x.code];
        batches.push({ n: 0, name: '固定持有', share: 1, cond: `择时回测跑输同均值恒定仓位（夏普差 ${rb.sharpe_diff.toFixed(2)}），这一份 ${SLEEVE}% 一直满额持有，不分批`, done: true, idx: x, who: x.name, passed: rb.verdict || 'ns', hold: true, level: null, p: null, dist: null, pct: SLEEVE });
        if (t.invalid) plan.push({ tag: '险', tone: 'warn', who: x.name, cond: `收盘跌破 ${fmt.pt(t.invalid.v)}`, dist: dist(t.invalid.v, x.close), p: tp.invalid,
          act: '只作风险提示，不减仓', why: '回测里这个指数按失效位 / 60 日低点止损同样跑输持有' });
        return;
      }
      const trig = [{ v: need.ma10, p: tp.ma10, k: 'ma10' }, { v: need.macd, p: tp.macd, k: 'macd' }].filter(o => !t.confirm[o.k === 'ma10' ? 0 : 1].ok).sort((a, b) => a.v - b.v);
      const rb = TK.rules && TK.rules[x.code], passed = rb ? (rb.verdict || 'ns') : null;   // better / worse / ns（差异不显著）
      const rs = t.rside;
      if (rs) {   // 2026-12-17b 右侧三层：触发半仓 → 质量分 ≥ 2 加满 → 连续 2 日收破 MA20 离场
        const miss = rs.items.filter(i => !i.ok).map(i => i.k);
        [
          { n: 1, name: '触发 · 半仓', share: 0.5, cond: `进入右侧确认（三选二，当前 ${k}/3）`, done: rs.pos > 0, lvl: rs.pos > 0 ? null : trig[0] },
          { n: 2, name: '加满', share: 0.5, cond: `质量分 ≥ 2/4（当前 ${rs.q}/4${miss.length ? `，未满足：${miss.join('、')}` : ''}）`, done: rs.pos >= 1, lvl: null },
          { n: 3, name: '离场', share: 0, exit: true, cond: `连续 2 日收盘跌破 MA20（今日 MA20 ${fmt.pt(rs.ma20)}${rs.below ? `，已连续 ${rs.below} 日收在其下` : ''}）`, done: false, lvl: { v: rs.need_ma20, p: tp.exit20 } },
        ].forEach(b => batches.push({ ...b, idx: x, who: x.name, passed, level: b.lvl ? b.lvl.v : null, p: b.lvl ? b.lvl.p : null,
          dist: b.lvl ? dist(b.lvl.v, x.close) : null, pct: SLEEVE * b.share }));
        if (rs.pos > 0) plan.push({ tag: '险', tone: rs.below ? 'crit' : 'warn', who: x.name, cond: `收盘低于 MA20（明日约 ${fmt.pt(rs.need_ma20)}）${rs.below ? `，已连续 ${rs.below} 日` : ''}`, dist: dist(rs.need_ma20, x.close), p: tp.exit20,
          act: rs.below ? '再收在 MA20 下方即满 2 日：右侧仓位全部离场' : '第 1 日只观察；连续 2 日收在 MA20 下方才离场', why: '按连续两日收盘判断，单日跌破只观察' });
        if (rs.pos === 0) plan.push({ tag: '机', tone: 'ok', who: x.name, cond: `确认清单达到 2/3 进入右侧确认（当前 ${k}/3）`, dist: trig[0] ? dist(trig[0].v, x.close) : null, p: trig[0] ? trig[0].p : null,
          act: `先上半仓（${x.name} 份额的 50%）`, why: '三选二只作触发，不等质量分；质量分决定加不加满' });
        if (rs.pos === 0.5) plan.push({ tag: '机', tone: 'ok', who: x.name, cond: `质量分达到 2/4（当前 ${rs.q}/4，差：${miss.join('、') || '—'}）`, dist: null, p: null,
          act: '加满', why: '质量分不足时只拿半仓，回测里能把回撤再压低 4–10 个百分点' });
        if (t.invalid && rs.pos > 0) plan.push({ tag: '险', tone: 'warn', who: x.name, cond: `收盘跌破 ${fmt.pt(t.invalid.v)}`, dist: dist(t.invalid.v, x.close), p: tp.invalid,
          act: '反弹失败的标志；按规则此前应已在 MA20 离场', why: t.invalid.why });
        return;
      }
      [
        { n: 1, name: '打底', share: 0.4, cond: `确认清单满足 1 项，且收盘守住 ${t.invalid ? fmt.pt(t.invalid.v) : '前低'}`, done: k >= 1 && OKST.includes(s.state), lvl: trig[0] },
        { n: 2, name: '确认', share: 0.3, cond: '满足 2 项，进入右侧确认', done: k >= 2 || ['右侧确认', '上升'].includes(s.state), lvl: trig[1] || trig[0] },
        { n: 3, name: '跟随', share: 0.3, cond: `进入上升：收盘站上 MA20（明日需 ≥ ${fmt.pt(need.ma20)}）且 MA20 高于 MA60`, done: s.state === '上升', lvl: { v: need.ma20, p: tp.ma20 } },
      ].forEach(b => batches.push({ ...b, idx: x, who: x.name, passed, level: b.lvl ? b.lvl.v : null, p: b.lvl ? b.lvl.p : null,
        dist: b.lvl ? dist(b.lvl.v, x.close) : null, pct: SLEEVE * b.share }));
      if (t.invalid) plan.push({ tag: '险', tone: 'crit', who: x.name, cond: `收盘跌破 ${fmt.pt(t.invalid.v)}`, dist: dist(t.invalid.v, x.close), p: tp.invalid,
        act: `${x.name} 只留核心仓，未执行的批次全部取消`, why: t.invalid.why });
      plan.push({ tag: '机', tone: 'ok', who: x.name, cond: t.confirm[0].ok ? `收盘保持在 MA10（明日 ${fmt.pt(need.ma10)}）上方` : `收盘 ≥ ${fmt.pt(need.ma10)}，量不低于 5 日均量`, dist: dist(need.ma10, x.close), p: tp.ma10,
        act: t.confirm[0].ok ? '确认项保持，不减仓' : (k >= 1 ? '确认 +1，满足第 2 批' : '确认 +1，执行第 1 批'), why: '明日 MA10 按今天往前 9 天的收盘反推' });
      plan.push({ tag: '机', tone: 'ok', who: x.name, cond: t.confirm[1].ok ? `收盘保持在 ${fmt.pt(need.macd)} 上方（MACD 维持金叉）` : `收盘 ≥ ${fmt.pt(need.macd)}，日线 MACD 金叉`, dist: dist(need.macd, x.close), p: tp.macd,
        act: t.confirm[1].ok ? '确认项保持' : `确认 +1${need.macd_eta_flat ? `；价格横盘约 ${need.macd_eta_flat} 天也会金叉` : ''}`, why: 'EMA 递推反解：DIF 越过 DEA 所需的收盘价' });
    });
    const ev = (TK.calendar || []).filter(e => e.d > SNAP.date).slice(0, 3);
    if (ev.length) plan.push({ tag: '纪', tone: 'neutral', who: '两个指数', cond: ev.map(e => `${e.d.slice(5).replace('-', '/')} ${e.k}`).join('；'), dist: null, p: null,
      act: '事件当天与前一天不新开仓，收盘后再按清单判断', why: '事件日波动放大，盘中信号可靠性低' });
    plan.push({ tag: '纪', tone: 'neutral', who: '两个指数', cond: `盘中跌幅超过 1.5 倍 ATR（上证 ${fmt.pct(-1.5 * SH.atrPct)}，科创50 ${fmt.pct(-1.5 * KC.atrPct)}）`, dist: null, p: null, act: '当天不新开仓，按收盘价再判断', why: '放量急跌日的盘中买点胜率低' });
  }

  // 风险提示：逐条校验阈值
  const tot = SNAP.breadth.total, mktDecShare = [tot.decliners,tot.advancers].every(Number.isFinite)&&tot.advancers+tot.decliners>0?tot.decliners / (tot.advancers + tot.decliners):null;
  const flowsOK=SNAP.sectors.scope_count===31; const techOut = SNAP.sectors.top_outflow.filter(s => /通信|元件|半导体|电子|计算机|传媒/.test(s.name));
  const checks = [
    { lvl: 'crit', title: `风险分 ${risk == null ? '待补数据' : risk.toFixed(0)}`, hit: risk >= 70, rule: '风险分 ≥ 70', text: '风险分只报警，仓位按各指数的执行规则确定' },
    { lvl: 'warn', title: `上证距一年低点 ${fmt.pct(dist(SH.close, SH.lo250.v))}`, hit: SH.close / SH.lo250.v - 1 <= 0.015, rule: '距一年低点 ≤ 1.5%', text: `今日盘中 ${fmt.pt(SH.l[SH.N - 1])} 已是近一年最低` },
    { lvl: 'warn', title: `科创50 距一年低点 ${fmt.pct(dist(KC.close, KC.lo250.v))}`, hit: KC.close / KC.lo250.v - 1 <= 0.015, rule: '距一年低点 ≤ 1.5%', text: `一年低点 ${fmt.pt(KC.lo250.v)}（${KC.lo250.d}）` },
    { lvl: 'warn', title: mktDecShare==null?'全市场涨跌家数待核验':`全市场 ${tot.decliners} 家下跌 / ${tot.advancers} 家上涨`, hit: mktDecShare >= 0.8, rule: '下跌家数占比 ≥ 80%（不含平盘）', text: '普跌，个股层面难有胜率' },
    { lvl: 'warn', title: `科创50 距一年高点 ${fmt.pct(KC.dd)}`, hit: KC.dd <= -0.3, rule: '回撤 ≥ 30%', text: `高点 ${fmt.pt(KC.hi250.v)}（${KC.hi250.d}），波动大，仓位按波动折算` },
    { lvl: 'warn', title: `上证距一年高点 ${fmt.pct(SH.dd)}`, hit: SH.dd <= -0.15, rule: '回撤 ≥ 15%', text: `高点 ${fmt.pt(SH.hi250.v)}（${SH.hi250.d}）` },
    { lvl: 'warn', title: flowsOK ? `流出前五中的科技行业合计净流出 ${(-techOut.reduce((s,a)=>s+a.main_net_inflow_cny,0)/1e8).toFixed(2)} 亿元` : '科技行业流出排名待核验', hit: flowsOK && techOut.length >= 3, rule: '净流出前 5 中科技类 ≥ 3 个', text: `${techOut.map(s => s.name).join('、')} 位列主力净流出前五` },
    { lvl: 'warn', title: `亚太 ${ext.apacAvg == null ? '缺数据' : fmt.pct(ext.apacAvg / 100)}，VIX ${ext.vix ? ext.vix.last + '（' + fmt.pctSigned(ext.vix.change_pct / 100) + '）' : '缺数据'}`, hit: (ext.apacAvg != null && ext.apacAvg <= -2) || (ext.vix?.change_pct >= 10), rule: '亚太均跌 ≥ 2% 或 VIX 日涨 ≥ 10%', text: '已取得的外围行情触发预警' },
    { lvl: 'warn', title: `上证量比 ${SH.vr.toFixed(2)}`, hit: SH.vr < 0.8, rule: '量比 < 0.8（明显缩量）', text: '缩量阴跌，反弹缺少增量资金' },
    { lvl: 'warn', title: `科创50 量比 ${KC.vr.toFixed(2)}`, hit: KC.vr < 0.8, rule: '量比 < 0.8（明显缩量）', text: '缩量阴跌，反弹缺少增量资金' },
  ];

  const fc = { SH: [forecast(SH, 5), forecast(SH, 20)], KC: [forecast(KC, 5), forecast(KC, 20)] };

  return { ind: indicators, score: stateScore, SH, KC, sSH, sKC, rSH, rKC, ext, risk, riskInfo, riskNote, position, stance, batches, plan, checks, fc, lv, mktDecShare, techOut };
};

const fmt = {
  pt: x => x == null ? '—' : x.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  pct: x => x == null ? '—' : (x >= 0 ? '+' : '') + (x * 100).toFixed(2) + '%',
  pctSigned: x => (x >= 0 ? '+' : '') + (x * 100).toFixed(1) + '%',
  pct0: x => (x * 100).toFixed(0) + '%',
  yi: x => (x >= 0 ? '+' : '') + (x / 1e8).toFixed(1) + ' 亿',
};

if (typeof module !== 'undefined') module.exports = { Engine, fmt };
