import datetime as dt, json, math, subprocess, time
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
BASE=Path(__file__).resolve().parent
POOL=json.loads((BASE/'pool.json').read_text())
CORE=['000001','000688']
API='https://www.csindex.com.cn/csindex-home/perf/index-perf'
HOUR='https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData'
def fetch(url,ref):
    return json.loads(subprocess.run(['curl','-fsS','--max-time','24','-e',ref,url],capture_output=True,check=True,timeout=28).stdout)
def collect(day,local=None):
    d=dt.date.fromisoformat(day)
    start=d.replace(year=d.year-1,day=28 if (d.month,d.day)==(2,29) else d.day)+dt.timedelta(days=1)
    end=d.strftime('%Y%m%d')
    out=dict(date=day,prices={},hours={},pe={},issues=[])
    def query(code):
        hourly=code.startswith('sh')
        k=code[2:] if hourly else code
        for n in range(3):
            try:
                if hourly:
                    data=json.loads((local/(k+'.hour')).read_text()) if local else fetch(f'{HOUR}?symbol=sh{k}&scale=60&ma=no&datalen=240','https://finance.sina.com.cn/')
                    rows=[[r['day']]+[float(r[t]) for t in ('open','close','high','low','volume')] for r in data if str(start)<=r['day'][:10]<=day]
                    if len(rows)<81 or rows[-1][0][:16]!=day+' 15:00' or any(a[0]>=b[0] for a,b in zip(rows,rows[1:])):raise ValueError('hour date')
                    if any(min(o,p,h,l,v)<=0 or h<max(o,p) or l>min(o,p) for _,o,p,h,l,v in rows):raise ValueError('ohlc')
                    out['hours'][k]=rows
                else:
                    data=json.loads((local/(k+'.json')).read_text()) if local else fetch(f'{API}?indexCode={k}&startDate={start:%Y%m%d}&endDate={end}','https://www.csindex.com.cn/')['data']
                    prices={}
                    for row in data:
                        t=row['tradeDate']
                        if not start.strftime('%Y%m%d')<=t<=end:continue
                        if row['indexCode']!=k or t in prices:raise ValueError('code/date')
                        c=float(row['close'])
                        if not math.isfinite(c) or c<=0:raise ValueError('price')
                        prices[t]=c
                        if t==end and k in CORE and row.get('peg') and float(row['peg'])>0:out['pe'][k]=float(row['peg'])
                    if end not in prices or len(prices)<61:raise ValueError('stale')
                    out['prices'][k]=prices
                return
            except Exception as ex:
                if n==2:out['issues'].append(code+' '+type(ex).__name__)
                else:time.sleep(n+1)
    with ThreadPoolExecutor(max_workers=5) as ex:
        list(ex.map(query,CORE+['sh'+k for k in CORE]+[x['src_code'] for x in POOL]))
    return out

def prepare(day,s,meta):
    file=BASE/'work'/('market-'+day+'.json')
    if day=='2026-12-18':file=BASE/'market_seed.json'
    obj=json.loads(file.read_text()) if file.exists() else collect(day)
    if obj.get('date')!=day:raise ValueError('wrong market snapshot')
    cal=[a[0].replace('-','') for a in s['k']['000001']]
    if cal[-1]!=day.replace('-','') or len(set(cal))!=len(cal):raise ValueError('calendar')
    px=obj['prices']
    for k in CORE:
        if abs(px.get(k,{}).get(cal[-1],-1)-s['idx'][k]['q']['last'])<.011:
            if obj.get('pe',{}).get(k):
                meta.setdefault('detail',{'date':day}).setdefault('csiPE',{})[k]=obj['pe'][k]
        else:obj['issues'].append('core '+k)
    hours={k:a for k,a in obj['hours'].items() if k in CORE and a and a[-1][0][:16]==day+' 15:00' and abs(a[-1][2]-s['idx'][k]['q']['last'])<.011}
    items=[];missing=[];hist={}
    def strength(c,i):
        return sum(w*math.log(c[i]/c[i-h]) for h,w in [(5,.2),(20,.4),(60,.4)])
    for entry in POOL:
        code=entry['src_code'];mp=px.get(code,{})
        c=[mp.get(t) for t in cal]
        if len(c)<61 or not all(isinstance(v,(int,float)) and math.isfinite(v) and v>0 for v in c[-61:]):
            missing.append(entry['name']);continue
        hist[code]=c
        stats={}
        for h in [5,20]:
            ret=[c[i+h]/c[i]-1 for i in range(len(c)-h) if c[i] and c[i+h] and cal[i]>=(entry['publish'] or '').replace('-','')]
            if ret:stats[str(h)]=[len(ret),round(sum(v>0 for v in ret)/len(ret),5),round(sum(ret)/len(ret),6)]
        items.append(dict(**entry,close=c[-1],returns=[round(c[-1]/c[-1-h]-1,7) for h in [1,5,20,60]],momentum=strength(c,-1),stats=stats))
    ranked=sorted([x for x in items if not x['member']],key=lambda x:-x['momentum'])
    for i,x in enumerate(ranked):x.update(rank=i+1,score=round(100*(1-i/max(1,len(ranked)-1)),2))
    if len(cal)>61 and all(hist[x['src_code']][-62] for x in ranked):
        for i,x in enumerate(sorted(ranked,key=lambda x:-strength(hist[x['src_code']],-2))):x['prior']=i+1
    report=dict(date=day,total=len(POOL),ranked=len(ranked),missing=missing,version='v4-12m',source=API,
                complete=len(items)==len(POOL),data=ranked+[x for x in items if x['member']],dates=cal,history=hist,issues=obj['issues'])
    s['dq']['sources'].extend([dict(source='中证主题指数',status='ok' if report['complete'] else '不全'),dict(source='60 分钟',status='ok' if len(hours)==2 else '不全')])
    meta['themeSnapshot']={'date':day,'coverage':len(items),'ranked':len(ranked),'version':report['version'],'missing':missing,'columns':['代码','收盘','名次','动量分'],'rows':[[x['src_code'],x['close'],x.get('rank'),x.get('score')] for x in report['data']]}
    meta['ranking']='、'.join(x['name'] for x in ranked[:5])
    if isinstance(meta.get('src'),list):meta['src']=list(dict.fromkeys(meta['src']+[API,HOUR]))
    print('theme',day,len(items),len(ranked),'hours',len(hours),'missing',missing,'issues',obj['issues'])
    return report,hours

if __name__=='__main__':
    import sys
    day=dt.date.fromisoformat(sys.argv[1]).isoformat()
    (BASE/'work').mkdir(exist_ok=True)
    obj=collect(day)
    (BASE/'work'/('market-'+day+'.json')).write_text(json.dumps(obj,separators=(',',':')))
    print(day,len(obj['prices']),'series',len(obj['hours']),'hourly',obj['issues'])
