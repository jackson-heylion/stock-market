"""Bounded official announcement listing collector. No bypass; retain previous facts on failure."""
import json, os, re, time, urllib.request, urllib.parse, urllib.error, urllib.robotparser
from datetime import datetime, timedelta, timezone
from pathlib import Path
from html import unescape

UA='StockMarketResearchSnapshot/1.0'
ROOT='https://www.cninfo.com.cn'
API=ROOT+'/new/hisAnnouncement/query'
CN=timezone(timedelta(hours=8))
# Verified public CNINFO organization identifiers; intentionally limited issuer coverage.
TARGETS={'300308':'9900022016','300502':'9900026455'}
MAX_PAGES=8
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*args,**kwargs): return None

def request(url, data=None):
 if urllib.parse.urlparse(url).netloc!='www.cninfo.com.cn': raise ValueError('unexpected host')
 body=urllib.parse.urlencode(data).encode() if data is not None else None
 req=urllib.request.Request(url,data=body,headers={'User-Agent':UA,'Accept':'application/json,text/plain','Content-Type':'application/x-www-form-urlencoded; charset=UTF-8' if body else 'text/plain',**({'Origin':ROOT,'Referer':ROOT+'/new/commonUrl/pageOfSearch?url=disclosure/list/search','X-Requested-With':'XMLHttpRequest'} if body else {})})
 with urllib.request.build_opener(NoRedirect()).open(req,timeout=12) as resp:
  raw=resp.read(2_000_001)
  if len(raw)>2_000_000: raise ValueError('response too large')
  return raw.decode('utf-8')

def allowed():
 try: raw=request(ROOT+'/robots.txt')
 except urllib.error.HTTPError as e:
  if e.code==404: return
  raise
 if '<html' in raw.lower(): raise ValueError('robots response not verifiable')
 rp=urllib.robotparser.RobotFileParser();rp.parse(raw.splitlines())
 if not rp.can_fetch(UA,API): raise PermissionError('robots disallows announcement query')
 if rp.crawl_delay(UA) and rp.crawl_delay(UA)>2: raise PermissionError('source crawl delay exceeds bounded job')

def classify(title):
 # Titles describe what was disclosed, not that an event or financial claim is true.
 report=re.search(r'(20\d{2})\s*年\s*(?:第)?(一季|第一季度|1季|半年|中期|三季|第三季度|3季|年度)',title)
 period=None
 if report:
  y,t=report.groups()
  period=y+('-03-31' if '一' in t or '1' in t else '-09-30' if '三' in t or '3' in t else '-06-30' if '半年' in t or '中期' in t else '-12-31')
 if re.search(r'更正|修订|补充|撤回|取消',title) and re.search(r'报告|财务|业绩|会计|预告',title): return ('withdrawal' if re.search(r'撤回|取消',title) else 'revision'),period
 if re.search(r'业绩预告|业绩快报',title): return 'forecast',period
 if report and re.search(r'报告',title) and not re.search(r'摘要|说明会|提示|审议|董事会|监事会|H股公告',title): return 'report',period
 if re.search(r'合同|中标|订单',title): return 'order',period
 if re.search(r'重组|收购|并购',title): return 'restructure',period
 if re.search(r'涨价|价格调整',title): return 'price',period
 if '政策' in title:return 'policy',period
 return 'notice',None

def parse_row(x,code,now):
 if str(x.get('secCode',''))!=code: raise ValueError('issuer mismatch')
 title=' '.join(unescape(re.sub(r'<[^>]+>','',str(x.get('announcementTitle','')))).split())
 name=str(x.get('secName','')).strip()
 path=str(x.get('adjunctUrl','')).lstrip('/')
 m=re.fullmatch(r'finalpage/(\d{4}-\d{2}-\d{2})/(\d{6,20})\.[pP][dD][fF]',path)
 if not m or not name or not title or len(title)>240 or len(name)>80: raise ValueError('invalid disclosure link or identity')
 day,id=m.groups()
 stamp=datetime.strptime(day,'%Y-%m-%d').date()
 if stamp>now.astimezone(CN).date(): raise ValueError('future disclosure date')
 # CNINFO list timestamps can be midnight publication dates. Do not invent intraday time.
 published=None
 t=x.get('announcementTime')
 if isinstance(t,(int,float)) and t>0:
  v=datetime.fromtimestamp(t/1000,timezone.utc)
  if v>now: raise ValueError('future publication')
  local=v.astimezone(CN)
  if local.date()==stamp and local.time()!=datetime.min.time():published=v.isoformat()
 kind,period=classify(title)
 if period and period>day: period=None
 return {'code':code,'name':name,'id':id,'title':title,'url':'https://static.cninfo.com.cn/'+path,'disclosedDate':day,'publishedAt':published,'fetchedAt':now.isoformat(),'kind':kind,'origin':'collected','periodEnd':period,'summary':'官方公告目录；原文内容与财务数值尚待复核。'}

def collect(code,org,from_day,required_ids,now,loader=None,delay=time.sleep):
 if loader is None:loader=lambda fields:json.loads(request(API,fields))
 records={}; total=None; received=0
 for page in range(1,MAX_PAGES+1):
  if page>1:delay(2)
  raw=loader({'pageNum':page,'pageSize':30,'column':'szse' if code.startswith(('00','30')) else 'sse','tabName':'fulltext','plate':'','stock':code+','+org,'searchkey':'','secid':'','category':'','trade':'','seDate':from_day+'~'+now.astimezone(CN).date().isoformat(),'sortName':'','sortType':'','isHLtitle':'true'})
  if not isinstance(raw,dict) or not isinstance(raw.get('announcements'),list) or type(raw.get('hasMore')) is not bool or type(raw.get('totalAnnouncement')) is not int: raise ValueError('unrecognized announcement response: '+str({k:type(v).__name__ for k,v in raw.items()})[:180] if isinstance(raw,dict) else 'unrecognized announcement response type')
  if total is None:total=raw['totalAnnouncement']
  if total!=raw['totalAnnouncement'] or total<0:raise ValueError('pagination count changed')
  received+=len(raw['announcements'])
  for x in raw['announcements']:
   row=parse_row(x,code,now)
   if row['disclosedDate']<from_day:raise ValueError('outside requested range')
   if row['id'] in records:raise ValueError('duplicate page record')
   records[row['id']]=row
  if not raw['hasMore']:
   if received!=total or not set(required_ids).issubset(records):raise ValueError('incomplete coverage or reviewed report missing')
   return list(records.values())
 raise ValueError('page cap reached, cannot prove complete issuer coverage')

def merge(old,new):
 seen={}
 for row in sorted(old+new,key=lambda x:x['fetchedAt']):
  key=json.dumps({k:v for k,v in row.items() if k!='fetchedAt'},sort_keys=True,ensure_ascii=False)
  seen.setdefault(key,row)
 return list(seen.values())

def main():
 now=datetime.now(timezone.utc)
 path=Path('data/fundamental-notices.json')
 old=json.loads(path.read_text())
 if old.get('schema')!=1 or not isinstance(old.get('disclosures'),list):raise ValueError('old snapshot invalid, leave untouched')
 review=json.loads(Path('data/fundamental-reviewed.json').read_text())
 records=old['disclosures'];sources={}
 access_error=None
 try:allowed()
 except Exception as e:access_error=e
 for code,org in TARGETS.items():
  reviewed=[x for x in review['disclosures'] if x['code']==code and x['kind']=='report']
  if not reviewed:continue
  start=min(x['disclosedDate'] for x in reviewed)
  prior=old.get('sources',{}).get(code,{})
  checked=now.isoformat()
  try:
   if access_error:raise access_error
   rows=collect(code,org,start,[x['id'] for x in reviewed],now)
   records=merge(records,rows)
   sources[code]={'state':'ok','checkedAt':checked,'lastSuccessAt':checked,'coverageFrom':start,'count':len(rows),'error':''}
  except Exception as e:
   sources[code]={'state':'blocked' if isinstance(e,PermissionError) or getattr(e,'code',None) in (401,403,429) else 'unavailable','checkedAt':checked,'lastSuccessAt':prior.get('lastSuccessAt'),'coverageFrom':prior.get('coverageFrom'),'count':prior.get('count'),'error':str(e)[:240]}
  print(json.dumps({'code':code,**sources[code]},ensure_ascii=False))
  if not access_error:time.sleep(2)
 if len(records)>5000:raise ValueError('record cap exceeded; preserve prior snapshot')
 tmp=path.with_suffix('.tmp')
 tmp.write_text(json.dumps({'schema':1,'checkedAt':now.isoformat(),'sources':sources,'disclosures':records},ensure_ascii=False,indent=2)+'\n')
 os.replace(tmp,path)

if __name__=='__main__': main()
