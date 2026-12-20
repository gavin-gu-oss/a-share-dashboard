const escapeLive=x=>String(x??'待核验').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const tabular=(cols,values)=>'<div style="overflow:auto"><table class="ptab" style="width:100%;white-space:nowrap"><thead><tr>'+cols.map(t=>'<th>'+escapeLive(t)+'</th>').join('')+'</tr></thead><tbody>'+values.map(row=>'<tr>'+row.map(t=>'<td class="num">'+escapeLive(t)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const section=(title,body,sub='')=>'<section class="panel" data-nav="'+title+'"><div class="ph"><h2>'+title+'</h2><span class="sub">'+sub+'</span></div>'+body+'</section>';
const scoreText=x=>Number.isFinite(x)?x.toFixed(2):'—';
const riskBreakdown=r=>'<p><b>'+escapeLive(r.label)+' '+scoreText(r.value)+'</b>　原始权重覆盖 '+pct(r.coverage)+'</p>'+
  '<p class="note">上证 '+scoreText(r.sh.score)+' × 49.5%　科创 50 '+scoreText(r.kc.score)+' × 40.5%　外围 '+scoreText(r.external.score)+' × 10%</p>'+
  '<p class="note">外围中 VIX 与亚太各占一半。VIX 风险 '+scoreText(r.external.vix)+' 分，亚太平均涨跌 '+(r.external.meanPct==null?'—':fmt.pct(r.external.meanPct/100))+'，对应 '+scoreText(r.external.apac)+' 分。</p>'+
  (r.missing.length?'<p class="note">缺少 '+escapeLive(r.missing.join('、'))+'。剔除缺项后按剩余权重折算。</p>':'');
const abroad=m=>{
 const gm=marketView(m.globalMarket),vals=[gm.vix,...gm.groups.APAC,...gm.groups.US,...gm.groups.EU,...gm.groups.FX,gm.sox,gm.hstech].filter(Boolean);
 return (vals.length?tabular(['指数','收盘','涨跌幅','当地交易日'],vals.map(a=>[a.name,fmt.pt(a.last),fmt.pct(a.change_pct/100),a.asof])):'')+'<p class="note">'+escapeLive(m.overseas||'按当地已收盘日期记录')+'</p>'
}
const note=s=>'<p class="note">'+escapeLive(s)+'</p>';
const heading=s=>'<h3 class="minor">'+escapeLive(s)+'</h3>';
const signed=v=>Number.isFinite(v)?(v>0?'+':'')+v.toFixed(2):'—';
const delta=v=>Number.isFinite(v)?signed(v)+'%':'—';
const metrics=items=>'<div class="readouts">'+items.map(([key,value])=>'<div><span>'+escapeLive(key)+'</span><b class="num">'+escapeLive(value)+'</b></div>').join('')+'</div>';
const fallback=(s,reason)=>'<p>'+escapeLive(s||reason)+'</p>';
const details=(title,body)=>'<details class="more"><summary>'+escapeLive(title)+'</summary>'+body+'</details>';
const dataOf=m=>m.detail?.date===SNAP.date?m.detail:{};
function links(d,items){
 return '<div class="refs">'+items.map(([i,n])=>{const v=d.refs?.[i];return typeof v==='string'&&/^https:\/\//.test(v)?'<a rel="noopener noreferrer" target="_blank" href="'+escapeLive(v)+'">'+escapeLive(n)+' ↗</a>':''}).join('')+'</div>'
}
function flowList(rows,fields){
 const top=Math.max(1,...rows.map(a=>Math.abs(a[1])));
 return '<div class="flowgrid"><div class="flows header">'+fields.map(a=>'<span>'+a+'</span>').join('')+'</div>'+rows.map(([n,v,l])=>'<div class="flows"><strong>'+escapeLive(n)+'</strong><div class="track"><i style="width:'+(Math.abs(v)*50/top)+'%;'+(v>=0?'left:50%;background:var(--up)':'right:50%;background:var(--down)')+'"></i></div><b class="num '+(v>0?'up':v<0?'down':'')+'">'+signed(v)+'</b><span class="num">'+escapeLive(l)+'</span></div>').join('')+'</div>'
}
function pePlot(k){
 const rows=SNAP.peCurve?.[k]||[],x=SNAP.idx[k],end=rows.at(-1);
 if(!end)return note(x.name+' 暂无同口径历史估值');
 const [date,close,pe]=end,values=rows.map(a=>a[2]),sorted=values.slice().sort((a,b)=>a-b),p=values.filter(v=>v<=pe).length/values.length;
 const lo=sorted[0],hi=sorted.at(-1),xx=i=>12+372*i/Math.max(rows.length-1,1),yy=v=>90-75*(v-lo)/(hi-lo||1),point=(v,i)=>xx(i)+','+yy(v);
 let split=-1;const breaks=new Set();for(let i=1;i<values.length;i++)if(Math.abs(Math.log((rows[i][1]/rows[i-1][1])/(values[i]/values[i-1])))>.25){split=i;breaks.add(i)}
 let line='';for(let i=0;i<rows.length;i++)line+=(i===0||breaks.has(i)?'M':'L')+point(values[i],i)+' ';
 const quant=b=>sorted[Math.floor(b*(sorted.length-1))];
 const bars='<div class="meter6"><i style="width:'+(100*p)+'%"></i></div><svg viewBox="0 0 400 117" role="img" aria-label="'+x.name+'近一年市盈率曲线"><path stroke="var(--line)" d="M12 '+yy(quant(.5))+'H384" stroke-dasharray="4 3"/><path fill="none" stroke="var(--info)" stroke-width="1.7" d="'+line+'"/><circle cx="384" cy="'+yy(pe)+'" r="3.4" fill="var(--info)"/><g fill="var(--muted)" font-size="12"><text x="10" y="111">'+rows[0][0]+'</text><text x="386" text-anchor="end" y="111">'+date+'</text></g></svg>';
 return '<div class="pebox">'+heading(x.name+'　'+pe.toFixed(2)+' 倍')+note('中证口径 · 截至 '+date+' · 近一年分位 '+pct(p)+' · '+rows.length+' 期')+bars+
 tabular(['分位','市盈率','盈利不变时的点位'],[.2,.5,.8].map(t=>[Math.round(t*100)+'%',scoreText(quant(t)),fmt.pt(close/pe*quant(t))]))+
 (split>0?note(rows[split][0]+' 估值口径出现跳变，曲线已断开。跨断点分位只作参考。'):'')+'</div>'
}
function valuationBlock(m,short=false){
 const d=dataOf(m),pe=d.staticPE||[],income=d.income||[],broad=d.broad||[];
 const only=(short?pe.slice(0,2):pe).filter(a=>Number.isFinite(a[1])&&a[1]>0);
 const table=only.length?tabular(['指数','静态 PE','盈利收益率',...(Number.isFinite(d.bond)?['相对国债利差']:[])],only.map(([name,v])=>[name,scoreText(v)+' 倍',pct(1/v),...(Number.isFinite(d.bond)?[signed(100/v-d.bond)+' 个百分点']:[])])):note('未取得当日上交所静态市盈率');
 const current=heading(SNAP.date+' · 当日估值')+table+note('上交所静态市盈率按上一年度年报计算，剔除亏损公司。盈利收益率为市盈率的倒数。'+(Number.isFinite(d.bond)?'中国 10 年期国债收益率 '+d.bond.toFixed(3)+'%。':''))+(m.valuation?note(m.valuation):'');
 const charts='<div class="pepair">'+codes.map(pePlot).join('')+'</div>'+note('历史曲线仅用近 12 个月的中证指数 PE，12 月 17 日及以前取自原项目存档。虚线为中位数。表内点位固定该曲线末日隐含盈利，仅作情景测算。');
 const earnings=heading((d.period||'财报')+' · 已披露盈利')+(income.length?tabular(['范围','营业收入（亿元）','同比','净利润（亿元）','同比'],income.map(([n,a,b,c,e])=>[n,fmt.pt(a),delta(b),fmt.pt(c),delta(e)]))+note('资料日期 '+d.reportDate+'。板块和指数的成分范围不同，科创板合计不代表科创 50 成分股。'):note('没有可核对报告期的盈利数据'));
 const multipliers=broad.length?heading('宽基指数估值对照')+tabular(['指数','滚动 PE','市净率 PB'],broad.map(([n,a,b])=>[n,scoreText(a),scoreText(b)]))+note('来自大波浪当日估值表，按其标注的滚动口径展示。与上交所静态值分列，不接入中证历史曲线。'):'';
 return section(short?'估值':'估值与盈利',current+(short?charts+details('查看盈利与宽基估值',earnings+multipliers):charts+earnings+details('查看宽基估值对照',multipliers||note('宽基估值待补')))+links(d,[[4,'上交所'],[5,'财报汇总'],[6,'宽基估值'],[7,'国债收益率']]),'独立展示，不改变风险分与仓位')
}
function supplement(m){
 const d=dataOf(m),industries=(d.industry||[]).slice().sort((a,b)=>b[2]-a[2]),tech=d.concept||[],z=d.mood||{};
 const fl=a=>flowList(a.map(([n,p,t])=>[n,t,delta(p)]),['申万一级','资金方向','净额（亿）','涨跌幅']);
 let part=section('行业资金',fallback(m.flows,'缺少同日行业资金明细')+(industries.length?(industries.length>10?fl(industries.slice(0,5).concat(industries.slice(-5)))+details('展开全部 '+industries.length+' 个行业',fl(industries)):fl(industries)):'')+links(d,[[0,'证券时报 · 数据宝']]),industries.length?(industries.length>10?'净额前五和后五':'按主力净额排列')+' · 共 '+industries.length+' 个行业':'分项待核验');
 part+=section('科技概念',fallback(m.themes,'当日概念数据待核验')+(tech.length?flowList(tech.map(([n,a,b])=>[n,a,signed(b)]),['概念','资金方向','净额（亿）','较昨日（亿）'])+note('同花顺概念资金口径。概念间有重叠，不可相加，也不能与行业主力净额直接比较。'):'')+links(d,[[1,'Metafunt · 概念资金']]),'选取当日有可核验数据的主题');
 const rate=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&b>0&&a>=0&&a<=b?pct(a/b):'—';
 const mtr=[['涨停',z.limitUp],['炸板',z.broken],['封板率',Number.isFinite(z.broken)?rate(z.limitUp,z.limitUp+z.broken):'—'],['连板',z.streak],['最高连板',z.height],['连板晋级率',rate(z.advanced,z.prior)]];
 part+=section('资金与情绪',fallback(m.sentiment,'当日情绪指标待核验')+metrics(mtr.filter(x=>x[1]!=null&&x[1]!=='—'))+(d.money?.length?flowList(d.money.map(([n,v])=>[n,v,v>0?'净流入':v<0?'净流出':'持平']),['市场范围','方向','净额（亿）','状态']):'')+note('板块范围有重叠。封板率为涨停数除以涨停与炸板总数，晋级率按昨日连板股计算。')+links(d,[[0,'数据宝'],[2,'财联社 · 焦点复盘'],[3,'连板统计']]),'短线情绪与资金流向');
 return part
}
const codes=['000001','000688'];
const pct=p=>Number.isFinite(p)?(p*100).toFixed(1)+'%':'—';
function themePanel(full=false){
 const t=FC.themes;
 if(!t?.data?.length)return section('主线排名',note('当日没有通过日期和完整性检查的主题行情，暂不排名。'));
 const header=t.data.length+' / '+t.total+' 条行情 · '+t.ranked+' 项排名';
 const lead=t.data.filter(x=>x.rank).slice(0,5);
 const overview=(!t.complete?note('部分排名，缺少 '+t.missing.join('、')+'。仅在有数据的代表指数中比较。'):'')+
 '<div class="leaders">'+lead.map(x=>{
    const a=t.history[x.src_code].slice(-60),lo=Math.min(...a),span=Math.max(...a)-lo||1;
    const pts=a.map((v,i)=>(2+i*2)+','+(33-30*(v-lo)/span).toFixed(2)).join(' ');
    return '<div><strong><small>'+x.rank+'</small> '+escapeLive(x.name)+'</strong><svg viewBox="0 0 122 36" role="img" aria-label="'+escapeLive(x.name)+'近60日收盘"><polyline points="'+pts+'" fill="none" stroke="var(--info)" stroke-width="1.8"/></svg><span>20 日 <b class="'+(x.returns[2]>=0?'up':'down')+'">'+fmt.pct(x.returns[2])+'</b></span></div>'
 }).join('')+'</div>'+note('按 5、20、60 个交易日的对数涨幅加权排名，权重分别为 20%、40%、40%。折线为近 60 个交易日收盘。');
 if(!full)return section('主线前五',overview+'<button id="themes-open" class="pill">查看全部主题</button>',header);
 return section('主线排名',overview+
 '<div class="themecontrols"><div class="seg" role="group" aria-label="主题统计周期"><button data-hist="5" aria-pressed="true">5 日统计</button><button data-hist="20" aria-pressed="false">20 日统计</button></div>'+
 '<select aria-label="排序依据" id="theme-sort"><option value="-1">动量排名</option><option value="0">当日涨幅</option><option value="1">5 日涨幅</option><option value="2">20 日涨幅</option><option value="3">60 日涨幅</option></select><select aria-label="主题分类" id="theme-group"><option value="">全部分类</option>'+[...new Set(t.data.map(x=>x.grp))].map(g=>'<option>'+escapeLive(g)+'</option>').join('')+'</select><input id="theme-key" type="search" placeholder="查主题或代码" aria-label="查主题或代码"></div>'+
 '<div id="theme-results"></div>'+note('集成电路、芯片产业归入半导体，中证生科归入创新药。三项保留行情，不重复排名。银行和红利低波使用全收益指数。')+
 note('动量分位越高，近期相对表现越强。统计周期只改变历史上涨占比和平均涨幅，排名不变。统计限最近一年发布后的重叠区间，不代表未来上涨概率。')+
 '<p class="note">来源　<a href="https://www.csindex.com.cn/" target="_blank" rel="noopener noreferrer">中证指数官网 ↗</a>　按上证交易日对齐 · '+t.date+'</p>',header);
}
function bindThemes(){
 const box=document.getElementById('theme-results');if(!box)return;
 const pool=FC.themes.data,group=document.getElementById('theme-group'),field=document.getElementById('theme-key');
 const sort=document.getElementById('theme-sort');
 let h=5;
 function paint(){
 const key=field.value.trim().toUpperCase();
 const view=pool.filter(x=>(!group.value||x.grp===group.value)&&[x.name,x.code,x.full,x.cluster,x.src_code].join(' ').toUpperCase().includes(key));
 if(+sort.value>=0)view.sort((a,b)=>b.returns[+sort.value]-a.returns[+sort.value]);
 const rows=view.map(x=>{
 const parent=pool.find(a=>a.code===x.rep),stat=x.stats[h],change=x.prior-x.rank;
 const movement=!x.rank||!x.prior?'—':change>0?'↑'+change:change<0?'↓'+(-change):'持平';
 return [x.rank||'并入'+(parent?.name||x.cluster),x.name,...x.returns.map(fmt.pct),movement,x.rank?x.score.toFixed(1)+'%':'—',stat?pct(stat[1]):'—',stat?fmt.pct(stat[2]):'—',stat?.[0]??'—',fmt.pt(x.close),x.src_code,x.grp]
 });
 box.innerHTML=note('显示 '+view.length+' 条 · 名次变化对比上一交易日 · 颜色越深，同周期涨跌幅越大 · 横滑查看代码')+(rows.length?tabular(['名次','主题','当日','5 日','20 日','60 日','排名变化','动量分位',h+' 日上涨占比',h+' 日平均涨幅','样本数','收盘','取数代码','分类'],rows):note('未找到对应主题'));
 box.querySelectorAll('tbody tr').forEach(tr=>{for(let i of [2,3,4,5,9]){const td=tr.children[i];if(td.textContent.startsWith('+'))td.classList.add('up');if(td.textContent.startsWith('-'))td.classList.add('down');
 const val=parseFloat(td.textContent);
 if(Number.isFinite(val)&&i!==9)td.style.background='color-mix(in srgb,var(--'+(val>0?'up':'down')+') '+Math.min(22,Math.abs(val)*[5,2,1,.6][i-2])+'%, transparent)'}});
 }
 sort.onchange=group.onchange=field.oninput=paint;
 const buttons=document.querySelectorAll('[data-hist]');
 buttons.forEach(btn=>btn.onclick=()=>{h=Number(btn.dataset.hist);buttons.forEach(b=>b.setAttribute('aria-pressed',b===btn));paint()});
 paint();
}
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
  function fan(code, H) {
    const f = FC.idx[code][H], x = IDX[code].x, nh = f.H === 5 ? 20 : 40;
    const hist = x.c.slice(-nh), hd = x.d.slice(-nh), fd = Array.from({length:f.H},(_,i)=>'T+'+(i+1));
    const q = f.q.map(r => r.slice(0, f.H)), rep = q[2];
    const lv = [{ k: 'MA20', v: x.ma[20], c: 'var(--ma20)' }];
    const box = $('#fanbox-' + code), W = V.width(box, 720), narrow = W < 620;
    const Hh = narrow ? 248 : 324, pl = 6, pr = narrow ? 46 : 62, top = 14, bot = 30;
    const n = nh + f.H, step = (W - pl - pr) / (n - 1);
    const all = [...hist, ...q[0], ...q[4], ...lv.map(l => l.v)];
    let mn = Math.min(...all), mx = Math.max(...all); const pad = (mx - mn) * .05; mn -= pad; mx += pad;
    const X = i => pl + i * step, Y = v => top + (mx - v) / (mx - mn) * (Hh - top - bot);
    let g = '';
    const raw = (mx - mn) / 5, mag = 10 ** Math.floor(Math.log10(raw)), tick = [1, 2, 2.5, 5, 10].map(m => m * mag).find(t => t >= raw);
    for (let t = Math.ceil(mn / tick) * tick; t <= mx; t += tick) if(Math.abs(Y(t)-Y(rep.at(-1)))>14)g += `<line x1="${pl}" x2="${W - pr}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--line)"/><text x="${W - pr + 6}" y="${Y(t) + 4}" font-size="11" fill="var(--muted)" font-family="var(--f-num)">${t.toFixed(0)}</text>`;
    const x0 = X(nh - 1);
    g += `<rect x="${x0}" y="${top}" width="${W - pr - x0}" height="${Hh - top - bot}" fill="var(--sunk)" opacity=".55"/>`;
    g += `<text x="${x0 + 6}" y="${top + 13}" font-size="11" fill="var(--muted)">${narrow ? '预测' : `预测区（${f.H} 个交易日）`}</text>`;
    const band = (lo, hi, op) => { const up = hi.map((v, i) => `${X(nh - 1 + i + 1).toFixed(1)},${Y(v).toFixed(1)}`); const dn = lo.map((v, i) => `${X(nh - 1 + i + 1).toFixed(1)},${Y(v).toFixed(1)}`).reverse();
      return `<polygon points="${X(nh - 1)},${Y(x.close)} ${up.join(' ')} ${dn.join(' ')}" fill="var(--accent)" opacity="${op}"/>`; };
    g += band(q[0], q[4], .14) + band(q[1], q[3], .22);
    lv.forEach((l, j) => { g += `<line x1="${pl}" x2="${W - pr}" y1="${Y(l.v)}" y2="${Y(l.v)}" stroke="${l.c}" stroke-dasharray="5 4"/><text x="${pl + 4}" y="${Y(l.v) - 4}" font-size="11" fill="${l.c}" paint-order="stroke" stroke="var(--surface)" stroke-width="3">${l.k} ${fmt.pt(l.v)}</text>`; });
    g += `<polyline fill="none" stroke="var(--ink)" stroke-width="1.8" points="${hist.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')}"/>`;
    const col='var(--info)';
    g += `<polyline fill="none" stroke="${col}" stroke-width="2.3" stroke-dasharray="5 3" points="${[x.close, ...rep].map((v, i) => `${X(nh - 1 + i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')}"/>`;
    g += `<circle cx="${X(n - 1)}" cy="${Y(rep[f.H - 1])}" r="4" fill="${col}"/><text x="${X(n - 1) + 6}" y="${Y(rep[f.H - 1]) + 4}" font-size="11.5" font-weight="600" fill="${col}" font-family="var(--f-num)">${rep[f.H - 1].toFixed(0)}</text>`;
    g += `<circle cx="${X(nh - 1)}" cy="${Y(x.close)}" r="3.5" fill="var(--ink)"/>`;
    const ev = Math.max(1, Math.ceil(n / (narrow ? 4 : 8)));
    for (let i = 0; i < n-ev*.65; i += ev) { const d = i < nh ? hd[i] : fd[i - nh]; g += `<text x="${X(i)}" y="${Hh - 10}" text-anchor="${i === 0 ? 'start' : 'middle'}" font-size="11" fill="var(--muted)" font-family="var(--f-num)">${i < nh ? md(d) : d}</text>`; }
    g+='<text x="'+(W-pr+2)+'" y="'+(Hh-10)+'" font-size="11" fill="var(--muted)">T+'+f.H+'</text>';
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
        <span class="mut" style="color:${col}">收盘基准</span><span style="color:${col}">${fmt.pt(x.close)}</span></div>`; }
      tip.hidden = false; const bx = box.getBoundingClientRect(), px = ev.clientX - bx.left;
      tip.style.left = Math.max(0, Math.min(bx.width - tip.offsetWidth, px > bx.width / 2 ? px - tip.offsetWidth - 12 : px + 12)) + 'px'; tip.style.top = '8px';
    };
    hit.addEventListener('pointermove', showTip); hit.addEventListener('pointerdown', showTip);
    hit.addEventListener('pointerleave', () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); });
  }

  const range=(q,a,b)=>fmt.pt(q[a])+' – '+fmt.pt(q[b]);
  const result=f=>f.q.map(r=>r.at(-1));
  const dirs=['上涨','震荡','下跌'];
  const head=[],tests=[];
  for(let k of codes)for(let h of [5,20]){
    const f=FC.idx[k][h],q=result(f),i=f.p3.indexOf(Math.max(...f.p3)),b=f.check;
    head.push([IDX[k].name,h+' 日',fmt.pt(f.now),fmt.pt(q[2]),range(q,1,3),range(q,0,4),dirs[i]+' '+pct(f.p3[i])]);
    if(b)tests.push([IDX[k].name,h+' 日',b.n,pct(b.hit80),pct(b.shape_hit),pct(b.shape_base)]);
  }
  const touchTable=k=>{
    const a=FC.idx[k][5].touch,b=FC.idx[k][20].touch;
    return heading(IDX[k].name)+tabular(['条件','参考点位','5 日触及','20 日触及'],a.map(t=>{
       const dynamic=t.name.startsWith('需'),lab=t.name.startsWith('Z')?(t.level>IDX[k].x.close?'压力位':'支撑位'):(t.name==='需金叉'?'DIF > DEA':t.name.replace('需','站上 '));
       return [lab,fmt.pt(t.level)+(dynamic?' *':''),pct(t.p),pct(b.find(u=>u.name===t.name)?.p)]
    }))
  };
  const row=k=>'<div class="idxblk">'+heading(IDX[k].name+'　'+fmt.pt(IDX[k].x.close))+'<div class="fc-grid"><div style="min-width:0"><div class="chart" id="fanbox-'+k+'"></div></div><div id="forecast-side-'+k+'" style="min-width:0"></div></div><div id="daily-'+k+'"></div></div>';
  const switcher='<div role="group" aria-label="预测期限" class="seg"><button data-fh="5">未来 5 个交易日</button><button data-fh="20">未来 20 个交易日</button></div>';
  const maindiv=$('#view-forecast');
  maindiv.innerHTML=section('核心结论',switcher+'<div id="fc-pair" class="pair6"></div>'+details('两种期限对照',tabular(['指数','期限','基准收盘','期末中位','50% 区间','80% 区间','最高概率情景'],head))+
    note('方向按期末收盘判定。80% 区间对应模拟分布的第 10 至 90 分位，概率独立四舍五入，合计可能略有偏差。'),SNAP.date+' · '+(LIVE.row[3]?'已封存':'初始化，不计分'))+
    section('点位路径','<div class="flex6"><div role="group" aria-label="路径指数" class="seg">'+codes.map((k,j)=>'<button data-index="'+k+'">'+deskNames[j]+'</button>').join('')+'</div>'+switcher.replace('预测期限','路径期限')+'</div>'+codes.map(row).join('')+note('实线为历史收盘，蓝色虚线为模拟中位数，深浅带分别覆盖中间 50% 和 80%。悬停或轻触查看每日点位。'))+
    section('关键点位触及概率','<div id="touch6"></div>'+note('按期间至少一个交易日收盘满足条件统计。星号为下一交易日门槛，均线及 DIF 高于 DEA 的门槛沿路径更新。MA10 仅计价格，不包含放量。'),'与上方路径指数联动')+
    themePanel(true)+
    section('模型检验',(tests.length?tabular(['指数','期限','不重叠样本','80% 区间命中','形态命中','形态基准'],tests):note('样本不足'))+note('使用近一年日线，前 120 个交易日训练，此后每次前移一个预测周期。形态基准采用此前已到期的最常见形态。样本有限，历史检验与正式成绩分开。')+goTo('scorecard','逐日判断与结算','查看已发布预测与结算'),'历史滚动检验')+
    section('计算口径',note('对近一年收益率做波动率调整，按 5 日一组模拟 20,000 条路径。符合超跌条件时才混入相近历史样本。方向由期末涨跌与阈值决定，路径形态描述期间顺序。'),'方向与形态如何区分');
  let h=5,selected=codes[0];
  const draw=()=>{
    maindiv.querySelectorAll('[data-fh]').forEach(b=>b.setAttribute('aria-pressed',Number(b.dataset.fh)===h));
    maindiv.querySelectorAll('[data-index]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.index===selected));
    $('#fc-pair').innerHTML=codes.map((k,i)=>compareForecast(FC.idx[k][h],i)).join('');
    const tbl=$('#touch6');
    tbl.innerHTML=touchTable(selected);
    tbl.querySelectorAll('tbody tr').forEach(tr=>{for(let cell of [...tr.cells].slice(2)){
      const value=parseFloat(cell.textContent);
      if(Number.isFinite(value))cell.style.background='linear-gradient(to right,var(--info-soft) '+value+'%,transparent '+value+'%)';
    }});
    for(let k of codes){
      $('#fanbox-'+k).closest('.idxblk').hidden=k!==selected;
      if(k!==selected)continue;
      const f=FC.idx[k][h],q=result(f);
      $('#forecast-side-'+k).innerHTML=heading('路径形态 · '+h+' 日')+
        SHAPES.map((name,i)=>[name,f.ps[i]]).sort((a,b)=>b[1]-a[1]).map(([name,v])=>'<div class="probrow"><span>'+name+'</span><div><i style="width:'+v*100+'%"></i></div><b>'+pct(v)+'</b></div>').join('')+
        note('期末低于 '+fmt.pt(f.now*Math.exp(-f.theta))+' 计下跌，高于 '+fmt.pt(f.now*Math.exp(f.theta))+' 计上涨，其余计震荡。');
      $('#daily-'+k).innerHTML=details('逐日预测区间 · '+h+' 个交易日',tabular(['交易日','10 分位','25 分位','中位数','75 分位','90 分位'],Array.from({length:h},(_,i)=>['T+'+(i+1),...f.q.map(a=>fmt.pt(a[i]))])));
      fan(k,h);
    }
  };
  maindiv.querySelectorAll('[data-fh]').forEach(b=>b.onclick=()=>{h=Number(b.dataset.fh);draw()});
  maindiv.querySelectorAll('[data-index]').forEach(b=>b.onclick=()=>{selected=b.dataset.index;draw()});
  bindThemes(); window.HK_DRAW.forecast=[draw];
};
