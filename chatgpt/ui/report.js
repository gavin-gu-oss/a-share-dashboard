// Shared presentation and performance analysis. Read only the selected snapshot.
const deskNames=['上证指数','科创50'],deskColors=['var(--c-sh)','var(--c-kc)'];
function goTo(view,key,label){
 return '<button type="button" class="desklink" data-open="'+view+'" data-part="'+key+'">'+label+' <span aria-hidden="true">→</span></button>';
}
document.addEventListener('click',e=>{
 const btn=e.target.closest('[data-open]');
 if(!btn)return;
 document.querySelector('#tab-'+btn.dataset.open).click();
 const dest=document.querySelector('#view-'+btn.dataset.open+' [data-nav="'+btn.dataset.part+'"]');
 if(dest){if(dest.tagName==='DETAILS')dest.open=true;dest.scrollIntoView({block:'start'})}
});
function lineMini(a,col,label){
 const low=Math.min(...a),span=Math.max(...a)-low||1;
 const pts=a.map((v,i)=>(2+i*296/(a.length-1||1)).toFixed(1)+','+(59-52*(v-low)/span).toFixed(1)).join(' ');
 return '<svg class="mini6" viewBox="0 0 300 66" role="img" aria-label="'+label+'"><path d="M2 59H298M2 33H298M2 7H298" stroke="var(--line)" stroke-dasharray="3 4"/><polygon points="2,64 '+pts+' 298,64" fill="'+col+'" opacity=".075"/><polyline points="'+pts+'" stroke-linejoin="round" stroke="'+col+'" stroke-width="2" fill="none"/><circle cx="298" cy="'+(59-52*(a.at(-1)-low)/span)+'" r="3" fill="'+col+'"/></svg>'
}
function quickIndex(x,i){
 const t=x.tech,rs=t.rside,hold=TECH.rules[x.code].mode==='hold',c=deskColors[i];
 const lines=[['MA10 门槛',t.need.ma10],['MA20 门槛',rs.need_ma20],['失效位',t.invalid?.v]];
 const cond=hold?'固定持有':rs.below>=2?'连续跌破 MA20':rs.below?'已低于 MA20 一天':'站在 MA20 上方';
 return '<article class="strip6"><div class="flex6"><b><i class="idot" style="background:'+c+'"></i>'+x.name+'</b><span class="chip neutral">'+t.stage.k+'</span><span class="push">确认 '+t.nconf+'/3</span></div>'+
 '<div class="spark6"><div><strong>'+fmt.pt(x.close)+'</strong><b class="'+(x.chgPct>0?'up':x.chgPct<0?'down':'')+'">'+fmt.pct(x.chgPct)+'</b></div>'+lineMini(x.c.slice(-60),c,x.name+'近 60 日收盘')+'</div>'+
 '<div class="flex6 small6"><span>'+cond+'</span><span class="push">近 60 日收盘</span></div>'+
 '<div class="trip6">'+lines.map(([s,v])=>'<div>'+s+'<b>'+ (Number.isFinite(v)?fmt.pt(v):'—')+'</b></div>').join('')+'</div></article>'
}
function peCompact(){
 return section('估值','<div class="pair6">'+codes.map((k,i)=>{
 const rows=SNAP.peCurve?.[k]||[],a=rows.at(-1);
 if(!a)return note(deskNames[i]+' 估值待补');
 const p=rows.filter(b=>b[2]<=a[2]).length/rows.length;
 return '<div class="val6"><div class="flex6"><b>'+deskNames[i]+'</b><span class="push">'+a[0]+'</span></div><div class="flex6"><strong>'+scoreText(a[2])+' 倍</strong>近一年分位 '+pct(p)+'</div><div class="meter6"><i style="width:'+p*100+'%;background:'+deskColors[i]+'"></i></div></div>'
 }).join('')+'</div>'+ (LIVE.meta.valuation?note(LIVE.meta.valuation):'')+goTo('review','估值与盈利','查看估值走势、静态 PE 与盈利'),'中证指数市盈率 · 不影响风险分或仓位')
}
function breadth6(m){
 const sets=[['沪深京',m.breadth],['沪市 A 股',m.indexBreadth?.['000001']],['科创50 成分股',m.indexBreadth?.['000688']]];
 return section('市场宽度',sets.map(([n,a])=>{
 if(!a||a.length!==3||!a.every(v=>Number.isFinite(v)&&v>=0)||!a.some(Boolean))return note(n+' 家数待核验');
 return '<div class="bread6"><div class="flex6"><b>'+n+'</b><span class="push">上涨占比 '+pct(a[0]/a.reduce((s,v)=>s+v,0))+'</span></div><div class="stackbar">'+a.map((v,i)=>'<i style="flex:'+v+';background:var(--'+['up','faint','down'][i]+')"></i>').join('')+'</div><div class="flex6 small6">'+a.map((v,i)=>'<span class="'+['up','','down'][i]+'">'+['上涨','平盘','下跌'][i]+' '+v+'</span>').join('')+'</div></div>'
 }).join('')+details('统计范围与来源',note(m.sourceNote||'各市场独立计数。')+note('这里的上涨占比包含平盘股。风险分中的宽度仅以涨跌家数为分母。')),'各市场分别统计')
}
function indexGrid(list){
 const quotes=list.map(([code,name])=>({name,code,q:SNAP.idx[code]?.q})),max=Math.max(1,...quotes.map(o=>Math.abs(o.q?.change_pct||0)));
 return '<div class="grid9">'+quotes.map(({name,code,q})=>{
 const p=q?.change_pct,valid=Number.isFinite(p)&&Number.isFinite(q?.last),cls=!valid||p===0?'':p>0?'up':'down';
 return '<div title="'+code+'"><div class="flex6"><b>'+name+'</b><span class="push">'+code+'</span></div><div class="flex6"><strong>'+ (valid?fmt.pt(q.last):'—')+'</strong><b class="push '+cls+'">'+(valid?delta(p):'待核验')+'</b></div><div class="track"><i style="background:var(--'+cls+');width:'+(valid?Math.abs(p)*50/max:0)+'%;'+(p>0?'left':'right')+':50%"></i></div></div>'
 }).join('')+'</div>';
}
function prob6(p){
 return '<div class="stackbar">'+p.map((v,i)=>'<i style="flex:'+v+';background:var(--'+['up','faint','down'][i]+')"></i>').join('')+'</div><div class="flex6 small6">'+p.map((v,i)=>'<span class="'+['up','','down'][i]+'">'+['上涨','震荡','下跌'][i]+' '+pct(v)+'</span>').join('')+'</div>'
}
function compareForecast(f,i){
 const a=f.q.map(r=>r.at(-1)),chg=a[2]/f.now-1;
 return '<div class="forecast6"><div class="flex6"><b><i class="idot" style="background:'+deskColors[i]+'"></i>'+deskNames[i]+'</b><span class="push">收盘 '+fmt.pt(f.now)+'</span></div><div class="flex6"><span>T+'+f.H+' 中位数</span><strong>'+fmt.pt(a[2])+'</strong><b class="'+(chg>0?'up':chg<0?'down':'')+'">'+fmt.pct(chg)+'</b></div>'+prob6(f.p3)+[1,0].map(j=>'<div class="flex6 range6"><span>'+(j?'50':'80')+'% 区间</span><b class="push">'+fmt.pt(a[j])+' – '+fmt.pt(a[4-j])+'</b></div>').join('')+'</div>'
}
function since6(date,months){
 const d=new Date(date+'T00:00:00Z'),n=d.getUTCDate();
 d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()-months);
 const end=new Date(d);end.setUTCMonth(end.getUTCMonth()+1);end.setUTCDate(0);
 d.setUTCDate(Math.min(n,end.getUTCDate()));return d.toISOString().slice(0,10)
}
function curve6(dates,lines,names){
 if(dates.length<2)return note('至少需要两个交易日才能绘制走势。');
 const lo=Math.min(0,...lines.flat()),hi=Math.max(0,...lines.flat()),range=hi-lo||.01;
 const X=i=>54+630*i/(dates.length-1),Y=v=>198-170*(v-lo)/range;
 const grid=Array.from({length:5},(_,i)=>lo+i*range/4);
 let g=grid.map(n=>'<path d="M54 '+Y(n)+'H684" stroke="var(--line)"/><text x="46" y="'+(Y(n)+4)+'" text-anchor="end">'+pct(n)+'</text>').join('')+'<path d="M54 '+Y(0)+'H684" stroke="var(--muted)" stroke-dasharray="4 4"/>';
 lines.forEach((a,j)=>{g+='<polyline points="'+a.map((v,i)=>X(i).toFixed(1)+','+Y(v).toFixed(1)).join(' ')+'" fill="none" stroke="'+deskColors[j]+'" stroke-linejoin="round" stroke-width="2.3"/><circle cx="684" cy="'+Y(a.at(-1))+'" r="3" fill="'+deskColors[j]+'"/>'});
 for(let i of new Set([0,Math.floor((dates.length-1)/2),dates.length-1]))g+='<text x="'+X(i)+'" y="222" text-anchor="'+(i===0?'start':i===dates.length-1?'end':'middle')+'">'+dates[i].slice(5)+'</text>';
 return '<div class="flex6 key6">'+names.map((n,i)=>'<span><i class="idot" style="background:'+deskColors[i]+'"></i>'+n+' <b>'+fmt.pct(lines[i].at(-1))+'</b></span>').join('')+'</div><svg class="compare6" viewBox="0 0 700 236" role="img" aria-label="'+names.join('与')+'累计涨跌幅">'+g+'</svg>'
}
function closes6(){
 const kc=new Map(SNAP.k['000688'].map(a=>[a[0],a[4]]));
 return SNAP.k['000001'].filter(a=>kc.has(a[0])&&a[0]<=SNAP.date).map(a=>[a[0],a[4],kc.get(a[0])]);
}
function direction6(p,t){return p>t?0:p< -t?2:1}
function settle6(rows,i,k,h,v){
 const [lo,hi,dir,threshold]=v.pred[k][h],start=rows[i][1+k],actual=rows[i+h]?.[k+1];
 if(!Number.isFinite(actual))return null;
 const sign=direction6(Math.log(actual/start),threshold);
 return {actual,sign,match:dir===sign,hit:lo<=actual&&actual<=hi,width:(hi-lo)/start,date:rows[i+h][0]}
}
function simulate6(rows,days){
 let net=1,bm=1,peak=1,dd=0,w=[0,0],g=[0,0],cost=0,trades=0;
 const points=[[],[]],dates=[];
 let started=false;
 rows.forEach(([date,...cl],t)=>{
 const prev=t?days[rows[t-1][0]]:null;
 if(prev?.row[3])started=true;
 if(!started)return;
 if(!dates.length){dates.push(rows[t-1][0]);points.forEach(x=>x.push(0))}
 const z=cl.map((v,i)=>v/rows[t-1][i+1]-1);
 const apply=(y,target)=>{
 const factor=1+y[0]*z[0]+y[1]*z[1],drift=y.map((v,i)=>v*(1+z[i])/factor);
 const turnover=target?target.reduce((s,v,i)=>s+Math.abs(v-drift[i]),0):0;
 return [factor*(1-.001*turnover),target||drift,turnover]
 };
 const a=apply(w,prev?.row[3]?prev.weights:null),b=apply(g,prev?.row[3]?[.5,.5]:null);
 w=a[1];g=b[1];net*=a[0];bm*=b[0];if(a[2]>0)trades++;cost+=a[2]*.001;peak=Math.max(peak,net);dd=Math.min(dd,net/peak-1);
 dates.push(date);points[0].push(net-1);points[1].push(bm-1)
 });
 return {dates,points,net,bm,dd,cost,trades}
}
function poolGrade6(rows,days,h){
 const result=[];
 rows.forEach(([d],i)=>{
 const item=days[d],a=item?.meta.themeSnapshot,b=days[rows[i+h]?.[0]]?.meta.themeSnapshot;
 if(!item?.row[3]||!days[rows[i+h]?.[0]]?.row[3]||!Array.isArray(a?.rows)||!Array.isArray(b?.rows)||a?.coverage!==44||b?.coverage!==44||a.ranked!==41||b.ranked!==41||a.version!==b.version)return;
 const prices=new Map(b.rows.map(r=>[r[0],r[1]]));
 const byRank=a.rows.filter(r=>r[2]>0).sort((p,q)=>p[2]-q[2]);
 if(byRank.length!==41||!byRank.every((r,j)=>r[2]===j+1&&prices.get(r[0])>0&&r[1]>0))return;
 const ret=byRank.map(r=>prices.get(r[0])/r[1]-1),mean=x=>x.reduce((s,v)=>s+v,0)/x.length;
 result.push([mean(ret.slice(0,5)),mean(ret)]);
 });
 return [h+' 日',result.length,...[0,1,2].map(j=>result.length?(j===2?v=>signed(v*100):fmt.pct)(result.reduce((s,r)=>s+(j===2?r[0]-r[1]:r[j]),0)/result.length):'—')];
}
function ledger6(rows,days){
 const dirs=['涨','震荡','跌'];
 return rows.map(([date],i)=>{
 const rec=days[date];if(!rec)return '';
 const formal=rec.row[3];
 const lines=deskNames.map((name,k)=>heading(name+' · 目标 '+pct(rec.weights[k]))+tabular(['期限','首发方向','80% 区间','到期日','实际收盘','方向检验','区间检验'],[5,20].map(h=>{
 const [lo,hi,sign]=rec.pred[k][h],s=settle6(rows,i,k,h,rec);
 return [h+' 日',dirs[sign],fmt.pt(lo)+' – '+fmt.pt(hi),s?.date||'—',s?fmt.pt(s.actual):'—',!formal?'不计分':!s?'待到期':dirs[s.sign]+(s.match?' · 命中':' · 未中'),!formal?'不计分':!s?'待到期':s.hit?'区间内':'区间外']
 }))).join('');
 return details(date+'　'+rec.stance+'　'+(formal?'已封存':'初始化 · 不计分'),note(rec.meta.at+' · '+(rec.meta.brief||''))+(rec.risk?riskBreakdown(rec.risk):'')+lines)
 }).reverse().join('')||note('该时间段尚无复盘存档。')
}
window.renderScorecard=()=>{
 const box=document.querySelector('#view-scorecard'),all=closes6(),days=BOOK.days;
 const nav='<div role="group" aria-label="复盘窗口" class="seg">'+[1,3,6,12].map(m=>'<button data-period="'+m+'">'+(m===12?'1 年':m+' 个月')+'</button>').join('')+'</div>';
 const slot=id=>'<div id="'+id+'"></div>';
 box.innerHTML=section('区间走势',nav+slot('market6'),'以首日收盘为起点')+section('预测检验',slot('outcomes'),'只统计正式发布且已到期的判断')+
 section('主线表现',slot('poolgrade'),'按发布当日的前五名分组')+section('模拟组合',slot('portfolio'),'同一执行时间与费率')+section('逐日判断与结算',slot('ledger6'))+
 section('月度对照',BOOK.months.length?BOOK.months.map(m=>details(m.date+' · '+m.title,'<p style="white-space:pre-line">'+escapeLive(m.report)+'</p>')).join(''):note('暂无月报。每月 19 日对照 WorkBuddy 的同日记录，首次为 2027 年 1 月 19 日。'),'全部月报')+
 section('历史记录',slot('history6')+'<a class="desklink" href="/api/records" target="_blank" rel="noopener">查看原始存档 ↗</a>','行情与正式记录分列');
 function refresh(months){
 const from=since6(SNAP.date,months),rows=all.filter(a=>a[0]>from),formal=rows.filter(a=>days[a[0]]?.row[3]);
 const lines=[1,2].map(i=>rows.map(a=>a[i]/rows[0][i]-1));
 const stats=deskNames.map((name,j)=>{
 let peak=0,dd=0;for(let v of lines[j]){peak=Math.max(peak,v);dd=Math.min(dd,(1+v)/(1+peak)-1)}
 return [name,fmt.pt(rows[0][j+1]),fmt.pt(rows.at(-1)[j+1]),fmt.pct(lines[j].at(-1)),fmt.pct(dd)]
 });
 const set=(id,s)=>box.querySelector('#'+id).innerHTML=s;
 set('market6',note(rows[0][0]+' 至 '+SNAP.date+' · '+rows.length+' 个交易日 · '+formal.length+' 份正式复盘')+curve6(rows.map(a=>a[0]),lines,deskNames)+tabular(['指数','期初','期末','区间涨跌','最大回撤'],stats));
 const stat=[];for(let j of [0,1])for(let h of [5,20]){
 const mature=rows.map((r,i)=>days[r[0]]?.row[3]?settle6(rows,i,j,h,days[r[0]]):null).filter(Boolean),n=mature.length;
 const avg=k=>n?pct(mature.reduce((s,r)=>s+Number(r[k]),0)/n):'—';
 stat.push([deskNames[j],h+' 日',n,formal.length-n,avg('match'),avg('hit'),avg('width')])
 }
 set('outcomes',(formal.length?'':note('所选区间没有正式预测。初始化快照不计分，正式预测分别在第 5 和第 20 个交易日收盘检验。'))+
 (formal.length?tabular(['指数','期限','已结算','待到期','方向命中','80% 覆盖','平均区间宽度'],stat):'')+details('如何计算命中率',note('仅纳入窗口内发布的预测。按当时保存的涨跌阈值判定方向，实际收盘落在第 10 至 90 分位之间即区间命中。区间宽度除以发布日收盘。相邻预测期重叠，样本不独立。')));
 const grades=[5,20].map(h=>poolGrade6(rows,days,h));
 set('poolgrade',(grades.some(a=>a[1])?tabular(['期限','样本','前五均值','全池均值','超额（百分点）'],grades):note('等待首批完整样本到期。届时比较前五名与全部 41 个独立主题的等权涨跌幅。'))+details('分组与缺失处理',note('按首发日固定成员，等权持有 5 或 20 个交易日，再按样本日取平均。排除初始化、缺失和版本不一致的记录。银行与红利低波采用全收益指数，其余按各自指数口径计算。')));
 const sim=simulate6(rows,days);
 set('portfolio',(sim.dates.length?curve6(sim.dates,sim.points,['模拟组合','等权基准'])+metrics([['组合最大回撤',pct(sim.dd)],['超额（百分点）',signed(100*(sim.net-sim.bm))],['调仓天数',sim.trades]]):note('首份正式信号发布后的下一个交易日收盘开始模拟。'))+details('执行与费用',note('每个窗口从现金开始。收盘后产生信号，下一交易日收盘按目标权重调仓。基准同期调至两指数各 50%。两者均以调仓前漂移权重计算买卖金额，单边费率 0.1%。无信号时保持原持仓。模拟未计滑点、现金利息及跟踪误差。')));
 set('ledger6',ledger6(rows,days));
 set('history6',details('查看 '+rows.length+' 个交易日的行情',tabular(['交易日','上证指数','科创50','记录'],rows.slice().reverse().map(([d,s,k])=>[d,fmt.pt(s),fmt.pt(k),days[d]?(days[d].row[3]?'正式':'初始化'):'历史行情']))));
 box.querySelectorAll('[data-period]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.period===months));
 }
 box.querySelectorAll('[data-period]').forEach(b=>b.onclick=()=>refresh(+b.dataset.period));refresh(1)
};
