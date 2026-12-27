import os,sys,json,datetime,io,contextlib
import numpy as np
import technical as te,model_idx as mi
os.chdir(os.path.dirname(os.path.abspath(__file__)))
os.makedirs('work',exist_ok=True)
data=json.load(open("basis.json"))
if len(sys.argv)>1:
    extra=json.load(open(sys.argv[1]))
    for b in extra:
        if b['row'][0]<=data['rows'][-1][0]:raise ValueError('duplicate date')
        data["rows"].append(b["row"])
        data["archive"]["days"][b['row'][0]]=b['meta']
rows=data["rows"]
date=rows[-1][0]
meta=data["archive"]["days"][date]
codes=['000001','000688']
s=dict(date=date,gen=meta["at"],k={},idx={},sectors=dict(top_outflow=[]),order=codes.copy(),gm=meta.get("globalMarket"),status=dict(label='收盘复盘'),dq=dict(sources=[dict(source='收盘点位',status='ok'),dict(source='日线',status='ok'),dict(source='外盘',status='ok' if meta.get('globalMarket') else '待核验')]))
a,b,c=meta.get("breadth") or [None,None,None]
s['breadth']={'total':dict(advancers=a,decliners=c,unchanged=b)}
raw={}
for i,k in enumerate(codes):
    cut=str(int(date[:4])-1)+date[4:]
    bars=[r for r in data["series"][k]+[[r[0]]+r[i+1] for r in rows] if r[0]>cut]
    assert all(x[0]<y[0] for x,y in zip(bars,bars[1:]))
    assert all(min(o,h,l,p,v)>0 and h>=max(o,p) and l<=min(o,p) for _,o,h,l,p,v in bars)
    s["k"][k]=bars[-250:]
    _,o,h,l,p,v=bars[-1]
    y=bars[-2][4]
    s['idx'][k]={'name':['上证指数','科创50'][i],'scope':['沪市全部 A 股','科创50成分'][i],'q':dict(last=p,prev_close=y,change=round(p-y,2),change_pct=round((p/y-1)*100,2),open=o,high=h,low=l,volume_hand=v*1e4,advancers=None,decliners=None,unchanged=None)}
    width=(meta.get('indexBreadth') or {}).get(k)
    if width is not None:
        if len(width)!=3 or not all(type(t)==int and t>=0 for t in width) or not (sum(width)==50 if i else 1000<sum(width)<5000):raise ValueError('breadth scope')
        s['idx'][k]['q'].update(advancers=width[0],unchanged=width[1],decliners=width[2])
    raw[['sh','kc'][i]]=[[d,o,p,h,l,v*1e6] for d,o,h,l,p,v in bars]
for one in (meta.get('indices') or []):
    key=one['code']
    if key in s['idx'] or one.get('asof')!=date or not one['last']>0 or not abs(one['change_pct'])<100:raise ValueError('invalid index')
    s['idx'][key]=dict(name=one['name'],q={t:one[t] for t in ('last','change_pct','asof')})
    s['order'].append(key)
s['dq']['sources'].append(dict(source='境内指数',status='ok' if len(s['idx'])>=9 else '部分缺失'))
import market
report,hours=market.prepare(date,s,meta)
import strategy
raw['strategy']=strategy.prepare(date,s)
json.dump(s,open('work/snap.json','w'))
json.dump(raw,open('work/raw.json','w'))
te.main()
T=json.load(open('tech_out.json'))
for key,vals in hours.items():
    intraday=te.intraday(vals)
    T['idx'][key]['m60']=intraday
    T['idx'][key]['mtf']['m60']=intraday['trend']
T['overlay']={}
fc=dict(date=date,themes=report,idx={},ledger={},model_ver='v2-C',code_ver='r7-long-window-v1',dates=[])
cc=[np.array([p[2] for p in raw[x]]) for x in ['sh','kc']]
for i,k in enumerate(codes):
    z=T['idx'][k];d=z['d'];c=cc[i];now=c[-1]
    s['idx'][k]['t']=dict(boll=dict(upper=d['bu'],lower=d['bl']),ma=dict(arrangement='mixed'),macd={k:d[k] for k in ['dif','dea','hist']},rsi={k:d[k] for k in ['rsi6','rsi12','rsi24']},kdj={k:d[k] for k in ['k','d','j']})
    fc['idx'][k]={}
    T['overlay'][k]={}
    for j,h in enumerate((5,20)):
        r=mi.run(k,c,[],h,cc)
        fac=1.0
        q=np.array(r['q']);q=q[2]+(q-q[2])*fac
        paths=r['paths'];m=np.median(paths,axis=0);paths=m+(paths-m)*fac
        levels=z['levels']['up']+z['levels']['dn']
        lv=[('Z%.2f'%x['mid'],x['mid']) for x in levels]
        if z['invalid']:lv.append(('失效位',z['invalid']['v']))
        touch=mi.touch(paths,now,lv)
        for n in (5,10,20):
            touch.append(dict(name='需MA'+str(n),p=mi.touch_ma(paths,c,n),level=z['need']['ma'+str(n)]))
        touch.append(dict(name='需金叉',p=mi.touch_macd(paths,c),level=z['need']['macd']))
        fc['idx'][k][str(h)]=dict(H=h,now=now,q=q.tolist(),p3=r['p3'],ps=r['p_shape'],rep=r['rep'],touch=touch,theta=r['theta'],nind=r['n_ind'],w=r['w'])
        if h==5:
            price=np.column_stack((np.tile(c[-20:],(len(paths),1)),now*np.exp(paths)))
            ma=np.lib.stride_tricks.sliding_window_view(price,20,axis=1).mean(axis=2)
            below=price[:,19:]<ma
            exit20=float((below[:,:-1]&below[:,1:]).any(axis=1).mean())
            tp={a['name']:a['p'] for a in touch}
            for x in levels:x['p5']=tp['Z%.2f'%x['mid']]
            z['touch5']=dict(ma5=tp['需MA5'],ma10=tp['需MA10'],ma20=tp['需MA20'],macd=tp['需金叉'],invalid=tp.get('失效位'),ma10vol=False,exit20=exit20)
        sig=z.get('active');a=T['signals'][k][str(h)].get(sig)
        if a:
            w=a['nind']/(a['nind']+20)
            T['overlay'][k][str(h)]=dict(sig=sig,p3=[(1-w)*p+w*x for p,x in zip(r['p3'],a['p3'])])
# Time-ordered price verification. Only matured paths can enter each test.
for i,k in enumerate(codes):
    for h in [5,20]:
        if len(cc[i])>=160:
            bt=mi.backtest(cc[i],h,mi.analogs(cc,h),0,step=h,start=119)
            fc['idx'][k][str(h)]['check']={key:bt[key] for key in ['n','hit80','shape_hit','shape_base']}
    curve=[a for a in data['peSeed'][k] if cut<a[0]<=date]
    for row in rows:
        t=row[0]
        if t<=cut or t<='2026-12-17' or t>date:continue
        value=((data['archive']['days'].get(t,{}).get('detail') or {}).get('csiPE') or {}).get(k)
        if isinstance(value,(float,int)) and 0<value<10000:curve.append([t,row[1+i][3],value])
    s.setdefault('peCurve',{})[k]=curve
detail=meta.get('detail') or {}
if detail.get('industry'):
    grouped=sorted(detail['industry'],key=lambda item:item[2])
    s['sectors']['top_outflow']=[dict(name=n,main_net_inflow_cny=round(amt*1e8)) for n,change,amt in grouped[:5] if amt<0]
    s['sectors']['scope_count']=len(grouped)
if detail and detail.get('date')!=date:raise ValueError('wrong report date')
s['dq']['sources'] += [dict(source=label,status='ok' if all(detail.get(k) for k in keys) else '待核验') for label,keys in [('行业资金',['industry']),('科技概念',['concept']),('资金与情绪',['money','mood']),('估值与盈利',['staticPE','income'])]]
obj=dict(SNAP=s,TECH=T,FC=fc,meta=meta,row=rows[-1])
json.dump(obj,open('latest.json','w'),ensure_ascii=False,allow_nan=False,default=float,separators=(',',':'))
print(date,T['stance']['today']['title'],[(k,T['idx'][k]['stage']['k'],T['idx'][k]['nconf']) for k in codes])
