# Run before every commit: points index.html at the current app.js (so phones fetch the new one).
import hashlib,re,os
d=os.path.dirname(os.path.abspath(__file__))+"/.."
h=hashlib.md5(open(d+"/app.js","rb").read()).hexdigest()[:10]
p=d+"/index.html";s=open(p).read()
s2=re.sub(r'app\.js\?v=[0-9a-z]+','app.js?v='+h,s)
hi=hashlib.md5(open(d+"/icons.js","rb").read()).hexdigest()[:10]
s2=re.sub(r'icons\.js\?v=[0-9a-z]+','icons.js?v='+hi,s2)
open(p,"w").write(s2);print("app.js?v="+h,"icons.js?v="+hi)
