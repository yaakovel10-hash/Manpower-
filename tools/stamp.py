# Run before every commit: points index.html at the current app.js (so phones fetch the new one).
import hashlib,re,os
d=os.path.dirname(os.path.abspath(__file__))+"/.."
h=hashlib.md5(open(d+"/app.js","rb").read()).hexdigest()[:10]
p=d+"/index.html";s=open(p).read()
s2=re.sub(r'app\.js\?v=[0-9a-z]+','app.js?v='+h,s)
hi=hashlib.md5(open(d+"/icons.js","rb").read()).hexdigest()[:10]
s2=re.sub(r'icons\.js\?v=[0-9a-z]+','icons.js?v='+hi,s2)
# a readable version for the developer: day.month time (Israel), shown in his settings
import datetime
try:
  from zoneinfo import ZoneInfo;now=datetime.datetime.now(ZoneInfo("Asia/Jerusalem"))
except Exception: now=datetime.datetime.utcnow()+datetime.timedelta(hours=2)
ver=now.strftime("%d.%m.%y %H:%M")
if 'name="app-ver"' in s2: s2=re.sub(r'<meta name="app-ver" content="[^"]*">','<meta name="app-ver" content="'+ver+'">',s2)
else: s2=s2.replace('<meta charset="utf-8">','<meta charset="utf-8">\n<meta name="app-ver" content="'+ver+'">',1)
open(p,"w").write(s2);print("app.js?v="+h,"icons.js?v="+hi,"ver",ver)
