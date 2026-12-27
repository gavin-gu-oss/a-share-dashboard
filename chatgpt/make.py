import re,json,io,zipfile,base64,pathlib
from pathlib import Path
def read(p):return Path(p).read_text()
def js(x):return json.dumps(x,ensure_ascii=False,separators=(',',':'))
template='<!DOCTYPE html>\n<html lang="zh-CN"><head>'+re.sub(r'--ma250:[^;]+;','',''+read('ui/template.html'))+'\n</html>'
template=template.replace('<nav class="secnav"','<!--DESKBAR--><nav class="secnav"').replace('</style>',''' 
.tape.domestic{grid-template-columns:repeat(3,minmax(0,1fr))}
@media(max-width:640px){.tape.domestic{grid-template-columns:repeat(2,minmax(0,1fr))}.domestic .t:last-child{grid-column:1/-1}}
.deskbar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:4px 0 14px;color:var(--muted)}
.deskbar button,.deskbar select{background:var(--surface);color:var(--head);border:1px solid var(--line);padding:6px 10px;font:inherit;font-size:13px;border-radius:8px;cursor:pointer}
.minor{font-size:16px;color:var(--head);font-weight:650;margin:18px 0 10px}.refs{display:flex;flex-wrap:wrap;gap:12px;font-size:13px;margin-top:16px}.refs a{color:var(--info);text-decoration:none}.pepair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px}.pebox{min-width:0}.pebox svg{display:block;width:100%;margin:10px 0}.readouts{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:16px 0}.readouts>div{background:var(--sunk);padding:12px;border-radius:10px;color:var(--muted);font-size:14px}.readouts b{display:block;color:var(--head);font-size:22px;margin-top:4px}.flows,.probrow{display:grid;grid-template-columns: minmax(108px,1fr) minmax(70px,3fr) 98px 100px;align-items:center;gap:12px;padding:9px 2px;font-size:14px;border-bottom:1px solid var(--line);text-align:right}.flows>:first-child,.probrow>:first-child{text-align:left;font-weight:500}.flows.header{color:var(--muted);font-size:13px}.header span:nth-child(2){text-align:center}.track,.probrow>div{height:8px;position:relative;border-radius:4px;background:var(--sunk)}.track i,.probrow i{height:100%;position:absolute;top:0;border-radius:3px}.track:before{content:"";position:absolute;left:50%;top:-3px;bottom:-3px;border-left:1px solid var(--muted)}.probrow{grid-template-columns:76px 1fr 60px}.probrow i{left:0;background:var(--info)}.panel{min-width:0}.fc-grid>div{min-width:0}.panel .note{line-height:1.65}.panel>details>summary{cursor:pointer}.panel .ptab td{padding:9px 7px}.idxblk{padding-bottom:14px}
@media(max-width:750px){.pepair{grid-template-columns:1fr;gap:10px}.flows{grid-template-columns: minmax(68px,1fr) minmax(32px,1fr) 63px 73px;gap:4px;font-size:12px}.flows.header{font-size:11px}.readouts{grid-template-columns:repeat(2,1fr)}.readouts b{font-size:18px}.fc-grid{display:grid;grid-template-columns:1fr}}
.leaders{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px}.leaders>div{background:var(--sunk);border-radius:10px;padding:12px;min-width:0}.leaders strong{display:block;font-size:16px}.leaders small{color:var(--muted);font-variant-numeric:tabular-nums}.leaders svg{display:block;width:100%;height:50px;margin:10px auto}.leaders span{font-size:14px;color:var(--muted)}.themecontrols{display:flex;align-items:center;flex-wrap:wrap;gap:10px;margin-top:18px}.themecontrols select,.themecontrols input{border:1px solid var(--line);border-radius:8px;color:var(--head);background:var(--surface);padding:7px 8px;font-size:14px;max-width:100%}.themecontrols input{width:160px}.themecontrols select{margin-left:auto}#theme-results table{font-size:14px;font-variant-numeric:tabular-nums}#theme-results tr>*{text-align:right;padding:10px 9px}#theme-results tr>*:nth-child(2){position:sticky;left:0;background:var(--surface);text-align:left;font-weight:650}#theme-results tr:hover{background:var(--sunk)}#theme-results .up{color:var(--up)}#theme-results .down{color:var(--down)}@media(max-width:750px){.leaders{grid-template-columns:repeat(2,minmax(0,1fr))}.leaders>div:first-child{grid-column:1/-1;display:flex;align-items:center;justify-content:space-between}.leaders>div:first-child svg{width:32%;margin:0}.themecontrols select{margin-left:0}}
.deskbar small{margin-right:auto;font-size:13px}
.deskbar button:hover{color:var(--info);border-color:var(--info)}
@media(max-width:640px){.deskbar{gap:5px}.deskbar small{display:none}.deskbar button,.deskbar select{font-size:12px;padding:6px 5px}}
</style>''').replace('</html>','''<script>
document.querySelector('#pickday').onchange=e=>{if(location.protocol!=='file:')location.href='?date='+e.target.value+location.hash};
document.querySelector('#savepage').onclick=async()=>{
 const html=location.protocol==='file:'?null:await (await fetch(location.href)).text();
 if(!html)return;
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}));a.download='A股决策台-'+SNAP.date+'.html';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
};
if(location.protocol==='file:')document.querySelector('.deskbar').hidden=true;
</script></body></html>''')
template=template.replace('</style>',read('ui/report.css')+'</style>').replace('<script>/*DECISION*/','<script>/*REPORT*/</script><script>/*DECISION*/')
# Apply existing breakpoints to the actual space given to the dashboard.
# Keep conventional media queries available on older rendering engines.
def adapt_width(match):
    css=match[1]
    def to_container(m):
        conditions=m[1].strip().split(',')
        condition=' or '.join('('+q.strip()+')' for q in conditions) if len(conditions)>1 else conditions[0]
        return '@container desk '+condition+' {'
    responsive=re.sub(r'@media\s*((?:\((?:min|max)-width:[^{]+))\{',to_container,css)
    responsive=re.sub(r':root\s*\{\s*--sidew:', '.desk-page{--sidew:',responsive)
    responsive=responsive.replace('.side-min { --sidew:', '.side-min .desk-page { --sidew:')
    return '<style>\n@supports (container-type: inline-size){\n'+responsive+'\n}\n@supports not (container-type: inline-size){\n'+css+'\n}\n</style>'
template=re.sub(r'<style>(.*?)</style>',adapt_width,template,flags=re.S)
classic={}
def make(old):
 def inject(m):
    k=m[1]
    if old:
        if k in classic:return 'const '+k+' = '+js(classic[k]).replace('</','<\\/')+';'
        return read('ui/'+k.lower()+'.js')
    if k in ['TECH','FC','NARR','PRO','REVIEW2','VALUATION','SCORECARD']:return ''
    if k=='SNAP':return '/*PAYLOAD*/'
    if k=='FORECAST':return read('ui/live.js')
    if k in ('APP','DECISION'):return read('ui/live-'+k.lower()+'.js')
    return read('ui/'+k.lower()+'.js')
 return re.sub(r'/\*([A-Z0-9]+)\*/',inject,template)
B=io.BytesIO()
with zipfile.ZipFile(B,'w',compression=zipfile.ZIP_DEFLATED) as z:
 for name in ('basis.json','market.py','pool.json','market_seed.json','technical.py','strategy.py','stance.py','day.py','decode.py','model_idx.py','events.json','audit.py'):z.write('calc/'+name,name)
basis=json.loads(read('calc/basis.json'))
vals=dict(zip=base64.b64encode(B.getvalue()).decode(),page=make(False),first=json.loads(read('calc/latest.json')),baseline=dict(rows=basis['rows'],sources=basis['archive']['sources']))
Path('worker').mkdir(exist_ok=True)
Path('worker/index.js').write_text(''.join('const '+k+'='+js(v)+';\n' for k,v in vals.items())+"\nfunction computeRisk(v){const {SNAP,TECH,FC}=v;\n"+read('ui/engine.js').split("if (typeof module")[0]+"\nreturn Engine(SNAP).riskInfo;}\nfirst.risk=computeRisk(first);\n"+read('server.mjs'))
