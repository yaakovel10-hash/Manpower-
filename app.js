/* keep a copy of the app on the phone so it opens without internet */
if("serviceWorker" in navigator&&window.isSecureContext){addEventListener("load",()=>navigator.serviceWorker.register("sw.js").catch(e=>console.warn("sw",e)));}
/* project settings (Firebase, admin) are in config.js */

(function(){
  {const lc=String.prototype.localeCompare,C={};
   String.prototype.localeCompare=function(b,loc,opt){if(opt||Array.isArray(loc))return lc.call(this,b,loc,opt);const k=loc||"";return (C[k]||(C[k]=new Intl.Collator(loc||undefined))).compare(this,b);};}
  const $=id=>document.getElementById(id);
  /* font thickness: every font-weight in the app's own styles moves by the same step, so the hierarchy stays */
  const fwOrig=new WeakMap();
  function fwApply(step){
    const kw={normal:400,bold:700};
    const walk=L=>{for(const r of L){if(r.cssRules&&!(r instanceof CSSStyleRule))walk(r.cssRules);
      if(!(r instanceof CSSStyleRule))continue;const st=r.style;let o=fwOrig.get(r);
      if(o===undefined){const v=st.getPropertyValue("font-weight").trim();o=v?(kw[v]||(/^\d+$/.test(v)?+v:null)):null;fwOrig.set(r,o);}
      if(o==null)continue;st.setProperty("font-weight",String(Math.max(100,Math.min(900,o+step))),st.getPropertyPriority("font-weight"));}};
    for(const sh of document.styleSheets){let L;try{L=sh.cssRules;}catch(_){continue;}if(L)walk(L);}
  }
  let fwStep=0;try{fwStep=+localStorage.getItem("mp-fw")||0;}catch(_){}
  if(fwStep)fwApply(fwStep);
  const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
  let fs=null,auth=null,authUser=null,uid=null,isAdmin=false,isMaster=false,ready=false,editingMe=false;
  // developer only: see the app exactly as a regular commander sees it (this phone only, until switched off)
  let realAdmin=false,asUser=false;try{asUser=localStorage.getItem("mp-asuser")==="1";}catch(_){}
  const previewing=()=>realAdmin&&asUser;
  // while previewing as a regular commander, personal layout settings start from the defaults and are not saved
  const PV={};
  /* Layout prefs (card order and visibility, bottom tabs, home pins, חניכה categories) come in layers:
     your own choice → defaults of your unit (nearest unit up the chain that set one) → the app default.
     The developer, while showing another unit, edits that unit's defaults instead of his own. */
  const PREF_K=["tileOrder","tileManual","tiles","hide","navTabs","homePins","mkCats","moreOrder"];
  const defUnit=()=>{if(!realAdmin||asUser)return null;const cv=typeof curView==="function"?curView():null;if(!cv||cv==="*"||(me&&cv===me.unitId))return null;return unitById(cv)||null;};
  function unitDefs(u){const o={};if(!u)return o;
    units.filter(x=>x.defs&&x.depth<=u.depth&&sameUpTo(x.path,u.path,x.depth)).sort((a,b)=>a.depth-b.depth).forEach(x=>Object.assign(o,x.defs));return o;}
  const prefSrc=()=>{if(previewing())return PV;const du=defUnit();if(du)return unitDefs(du);
    if(!me)return me;const D=unitDefs(myUnit());if(!Object.keys(D).length)return me;
    const o=Object.assign({},me);PREF_K.forEach(k=>{if(o[k]==null&&D[k]!=null)o[k]=D[k];});return o;};
  // save prefs where they belong (yours, or the shown unit's defaults when the developer edits them)
  function prefWrite(o){const du=defUnit();
    if(du){const up={};Object.keys(o).forEach(k=>{up["defs."+k]=o[k];});du.defs=du.defs||{};Object.keys(o).forEach(k=>{const p=k.split(".");if(p.length>1){du.defs[p[0]]=Object.assign({},du.defs[p[0]],{[p[1]]:o[k]});}else du.defs[k]=o[k];});
      if(!defToast){defToast=1;toast("נשמר כברירת מחדל של "+unitLabel(du));setTimeout(()=>{defToast=0;},4000);}
      return qc(fs.doc("units/"+du.id).update(up));}
    if(!me)return Promise.resolve();Object.keys(o).forEach(k=>{const p=k.split(".");if(p.length>1)me[p[0]]=Object.assign({},me[p[0]],{[p[1]]:o[k]});else me[k]=o[k];});
    if(sandboxed())return Promise.resolve();
    return qc(fs.doc("members/"+uid).update(o));}
  let defToast=0;
  // the preview shows the platoon that was selected in "מסגרת מוצגת" when it was turned on
  const pvUnitId=()=>{try{return localStorage.getItem("mp-asuser-unit")||"";}catch(_){return "";}};
  // the role being previewed ("אני רוצה לראות את האפליקציה בתור"): its level decides the unit, its name becomes the title
  const PV_ROLES=[["mk",'מ"כ',"m"],["samal","סמל","m"],["mm",'מ"מ',"m"],["klali","כללי","m"],["samap",'סמ"פ',"up"],["rasap",'רס"פ',"up"],["srasap",'סרס"פ',"up"],["mashad",'משה"ד',"up"],["madagit",'מדא"גית',"up"],["chopal",'חופ"ל',"up"],["mp",'מ"פ',"up"],["samagad",'סמג"ד',"bn"],["magad",'מג"ד',"bn"]];
  const pvRole=()=>{let k="";try{k=localStorage.getItem("mp-asuser-role")||"";}catch(_){}return PV_ROLES.find(r=>r[0]===k)||null;};
  const pvMe=m=>{if(!(asUser&&m&&pvUnitId()))return m;const r=pvRole(),o={unitId:pvUnitId(),realUnitId:m.unitId};if(r)o.title=r[1];return Object.assign({},m,o);};
  // preview as a regular commander of the platoon on screen ("m") or of the company above it ("up")
  const PV_UP="pv-up:";
  const pvBase=()=>{try{return localStorage.getItem("mp-asuser-base")||pvUnitId();}catch(_){return "";}};
  function setAsUser(v,lvl,role){try{localStorage.setItem("mp-asuser-role",v&&role?role:"");if(v){let base="";try{base=previewing()?pvBase():curView();}catch(_){}
      if(!base||base==="*")base=(me&&(me.realUnitId||me.unitId))||"";let id=base;
      {const T=lvl==="bn"?2:lvl==="up"?3:0,b=unitById(base);
        if(T&&b&&b.depth>T){const r=units.find(x=>x.depth===T&&sameUpTo(x.path,b.path,T));id=r?r.id:PV_UP+(T===b.depth-1?"":"d"+T+":")+base;}}
      localStorage.setItem("mp-asuser-unit",id);localStorage.setItem("mp-asuser-base",base);}}catch(_){}
    try{localStorage.setItem("mp-asuser",v?"1":"0");}catch(_){}fastClear();location.reload();}
  let soldiers=[],weapons=[],events=[],requests=[],units=[],tokens={},allMembers=[];
  let me=null,unsubs=[],mgmtUnsubs=[],scopeKey=null,pendingJoin=null;
  let curSoldier=null,curTab="tzalam",editingW=null;
  const today=new Date();let calY=today.getFullYear(),calM=today.getMonth(),selDay=key(today);
  const personSvg='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="9" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>';
  const gunSvg='<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"><path d="M4 24h40l6-4h10v8H48l-4 4H30l-4 14h-9l3-14H4z"/></svg>';
  const IMP={1:"נמוכה",2:"בינונית",3:"גבוהה",4:"דחופה"};
  /* weapon type name without a lone "צ" (= serial number marker) */
  // a plain "נשק" is written as the platoon's default gun, e.g. "נשק (M4)" (set by the platoon's commander)
  let defGunK="",defGunV="";
  function defGun(){try{const k=verE+"|"+viewUnitId();if(k===defGunK)return defGunV;defGunK=k;let u=unitById(viewUnitId())||myUnit();defGunV="";
      const E=visRO(events);while(u){const d=E.find(x=>x.id==="wdef-"+u.id);if(d&&d.gun){defGunV=d.gun;break;}
        u=units.find(x=>x.depth===u.depth-1&&sameUpTo(x.path,u.path,x.depth));}
      return defGunV;}catch(_){return "";}}
  const wType=t=>{const v=String(t||"").replace(/(^|\s)צ['׳"״.:]?(?=\s|$)/g," ").replace(/\s+/g," ").trim()||"נשק";
    if(/^נשק( אישי)?$/.test(v)||/^[a-z0-9 \-]+$/i.test(v)&&v.length<12){const g=defGun();if(g&&(/^נשק/.test(v)||v.replace(/[\s-]/g,"").toLowerCase()===g.replace(/[\s-]/g,"").toLowerCase()))return "נשק ("+g+")";}return v;};
  const WICON={
    acc:'<rect x="22" y="10" width="20" height="7" rx="2"/><path d="M32 17v10M32 27L15 54M32 27l17 27M32 27v27"/>',
    rifle:'<path d="M2 30.5h8v4H2z"/><path d="M10 28h15v8H10z"/><path d="M14 31v2M17.5 31v2M21 31v2"/><path d="M13 28l1-4h2l1 4"/><path d="M25 27h16v8H25z"/><path d="M36 27v-3h3l1 3"/><path d="M41 29h6v4h-6"/><path d="M47 26h12l3 2v9l-3 2h-4l-3-3h-5z"/><path d="M27 35l-1 9 2 7h5l-1-7 1-9"/><path d="M38 35l2 11h5l-3-11"/><path d="M33 35v2c0 2.5 1.5 4 4 4h1.5"/>',
    mg:'<path d="M2 28h32l3-3h25v4H40l-3 4H26l-2 8h-6l2-8H8l-6 5z"/><path d="M26 33v4h7v-4"/><path d="M48 29l-5 16M48 29l6 15"/><path d="M38 25v-4h9v4"/>',
    scope:'<rect x="14" y="26" width="30" height="10" rx="2"/><path d="M44 24l12-3v20l-12-3z"/><path d="M14 27l-7-2v12l7-2z"/><path d="M26 26v-6h6v6"/><path d="M26 41h10"/>',
    mono:'<path d="M18 24h20l10-4v24l-10-4H18z"/><rect x="8" y="27" width="10" height="10" rx="2"/><circle cx="48" cy="32" r="5"/><path d="M26 24v-5h6v5"/><path d="M22 40v6M34 40v6"/>',
    bino:'<rect x="8" y="22" width="18" height="24" rx="6"/><rect x="38" y="22" width="18" height="24" rx="6"/><path d="M26 30h12M26 38h12"/><circle cx="17" cy="40" r="3"/><circle cx="47" cy="40" r="3"/>',
    pistol:'<path d="M14 22h38v8H30l-3 4h-5l-3 14h-9l4-18h-4z"/><path d="M27 34l1 5h4"/>',
    grenade:'<ellipse cx="30" cy="38" rx="13" ry="16"/><path d="M24 22v-5h12v5"/><path d="M36 19l10 4-2 12"/><circle cx="44" cy="17" r="3"/><path d="M19 34h22M19 42h22"/>',
    launcher:'<rect x="4" y="27" width="56" height="9" rx="2"/><path d="M22 36l-2 9h5l2-9M34 27v-5h8v5"/>',
    radio:'<rect x="18" y="20" width="26" height="34" rx="3"/><path d="M24 20V8"/><rect x="23" y="27" width="16" height="9" rx="1"/><path d="M24 42h4M34 42h4M24 48h4M34 48h4"/>',
    vest:'<path d="M20 10l6 4h12l6-4 8 8v36H12V18z"/><path d="M26 14v12M38 14v12M18 34h28M18 42h28"/>',
    helmet:'<path d="M12 40c0-14 9-24 20-24s20 10 20 24z"/><path d="M8 40h48v4H8z"/><path d="M32 16v24"/>',
    drone:'<rect x="24" y="27" width="16" height="10" rx="3"/><path d="M24 29L14 21M40 29l10-8M24 35l-10 8M40 35l10 8"/><ellipse cx="12" cy="19" rx="8" ry="2.5"/><ellipse cx="52" cy="19" rx="8" ry="2.5"/><ellipse cx="12" cy="45" rx="8" ry="2.5"/><ellipse cx="52" cy="45" rx="8" ry="2.5"/><circle cx="32" cy="40" r="2.5"/>',
    box:'<path d="M10 22l22-10 22 10v22L32 54 10 44z"/><path d="M10 22l22 10 22-10M32 32v22"/>'
  };
  /* sights and the guns they sit on: a sight can be "mounted" on one of its holder's guns (w.mount = gun id).
     They stay separate items (each can be credited alone), the link just says which goes with which.
     A gun is expected to have a sight, unless the commander marked it "no sight" or it's an M16 (armor's M16 usually has none). */
  const isSight=w=>weaponKind(w.type)==="scope"; // night gear (שח"ם) is personal, not mounted on a gun
  // what can sit on a gun: sights, and also pointers / illuminators (שפ"ק, ציין, ירור, לייזר, פנס…)
  const isOptic=w=>isSight(w)||["pointer","acc","part"].includes(weaponKind(w.type))||/צרצר/.test(wType(w.type)); // צרצר rides on the gun too
  // a spare barrel belongs to the gun it's named after (קנס"פ נגב → the נגב, קנה ספייר מאג → the מאג)
  // a spare barrel is always a machine gun's (נגב / מאג / מכ"ח), never a rifle's; the name may say which
  const partGun=o=>{const t=wType(o.type).toLowerCase();return /נגב|negev/.test(t)?"negev":/מאג|mag/.test(t)?"mag":/מכ"?ח/.test(t)?"mkh":"";};
  const gunFam=g=>{const t=wType(g.type).toLowerCase();return /נגב|negev/.test(t)?"negev":/מאג|\bmag\b|fn ?mag/.test(t)?"mag":/מכ"?ח/.test(t)?"mkh":weaponKind(g.type)==="mg"?"mg":"";};
  function partTarget(o,L){const f=partGun(o);const G=L.filter(g=>isGun(g)&&weaponKind(g.type)==="mg"&&(!f||gunFam(g)===f));return G.length===1?G[0]:null;}
  const isGun=w=>["rifle","mg","gl"].includes(weaponKind(w.type));
  const gunNeedsSight=w=>isGun(w)&&!w.noSight&&!/m-?16/i.test(wType(w.type));
  const gunSights=g=>weapons.filter(o=>o.mount===g.id&&o.owner===g.owner&&isSight(o));
  function sightGaps(sid){return weapons.filter(g=>g.owner===sid&&gunNeedsSight(g)&&!gunSights(g).length);}
  // a sight that just reached a soldier goes on his only gun without a sight, if there is exactly one
  // one gun and one sight on the same soldier, not linked yet: they go together (once per item, quietly)
  const linkTried=new Set();let linkT=0;
  function autoLinkSoon(){clearTimeout(linkT);linkT=setTimeout(autoLinkAll,2500);}
  async function autoLinkAll(){if(!ready||previewing()||noWeapEdit()||(typeof devSandbox==="function"&&devSandbox()))return;
    const by=new Map();vis(weapons).forEach(w=>{if(!w.owner)return;if(!by.has(w.owner))by.set(w.owner,[]);by.get(w.owner).push(w);});
    // two guns of one type on a soldier from two lists: the one entered later is right, the older record goes
    for(const [sid,L0] of by){const M=new Map();L0.filter(g=>isGun(g)&&String(g.num||"").trim()).forEach(g=>{const k=weaponKind(g.type)==="rifle"?"rifle":normTy(g.type);if(!M.has(k))M.set(k,[]);M.get(k).push(g);});
      for(const G of M.values()){if(G.length<2)continue;const S=G.slice().sort((a,c)=>(c.at||0)-(a.at||0)),nw=S[0];
        for(const o of S.slice(1)){if(!(nw.at>o.at)||linkTried.has("del"+o.id))continue;linkTried.add("del"+o.id);
          try{for(const x of weapons.filter(x=>x.mount===o.id))await qc(fs.doc("weapons/"+x.id).update({mount:""}));await qc(fs.doc("weapons/"+o.id).delete());
            const i=L0.indexOf(o);if(i>=0)L0.splice(i,1);}catch(_){}}}}
    for(const [sid,L] of by){
      // only one gun: every sight / pointer / tripod he holds goes on it
      for(const o of L.filter(o=>weaponKind(o.type)==="part"&&!o.mount&&!o.mountManual&&!linkTried.has(o.id))){const g=partTarget(o,L);if(!g)continue;linkTried.add(o.id);try{await qc(fs.doc("weapons/"+o.id).update({mount:g.id}));}catch(_){}}
      {const A=L.filter(isGun);if(A.length===1){for(const o of L.filter(o=>isOptic(o)&&weaponKind(o.type)!=="part"&&!o.mount&&!o.mountManual&&!linkTried.has(o.id))){linkTried.add(o.id);try{await qc(fs.doc("weapons/"+o.id).update({mount:A[0].id}));}catch(_){}}continue;}}
      // pair each kind on its own: זאבון ↔ מטולון, other sight ↔ rifle / machine gun; only when it's one and one
      for(const z of [true,false]){const S=L.filter(o=>isSight(o)&&/זאבון/.test(wType(o.type))===z),G=L.filter(g=>isGun(g)&&(weaponKind(g.type)==="gl")===z);
        if(G.length!==1||S.length!==1||S[0].mount||S[0].mountManual||linkTried.has(S[0].id))continue;
        linkTried.add(S[0].id);try{await qc(fs.doc("weapons/"+S[0].id).update({mount:G[0].id}));}catch(_){}}}}
  // a זאבון belongs on the grenade launcher, any other sight on a rifle / machine gun
  const sightGoesOn=(o,g)=>/זאבון/.test(wType(o.type))?weaponKind(g.type)==="gl":weaponKind(g.type)!=="gl";
  function autoMount(o){if(!o||!isOptic(o)||o.mount||!o.owner)return null;
    if(weaponKind(o.type)==="part"){const g=partTarget(o,weapons.filter(g=>g.owner===o.owner));return g?g.id:null;}
    {const A=weapons.filter(g=>g.owner===o.owner&&isGun(g));if(A.length===1)return A[0].id;} // his only gun: everything goes on it
    const G=weapons.filter(g=>g.owner===o.owner&&isGun(g)&&!gunSights(g).length&&sightGoesOn(o,g));return G.length===1?G[0].id:null;}
  function mountPick(o){const G=weapons.filter(g=>g.owner===o.owner&&isGun(g));const b=sheet("על איזה נשק "+wType(o.type)+(o.num?" "+o.num:"")+"?");
    b.append(el("div","mini","השיוך רק אומר שהן הולכות יחד. אפשר עדיין לזכות כל אחד מהם לבד."));
    const ul=el("div","mopts");
    G.forEach(g=>{const x=el("button","mopt"+(o.mount===g.id?" on":""),wType(g.type)+(g.num?" · "+g.num:""));x.type="button";x.onclick=async()=>{closeSheet();await patch("weapons/"+o.id,{mount:g.id,mountManual:true});};ul.append(x);});
    const no=el("button","mopt"+(!o.mount?" on":""),"הפרדה: לא משויך לאף נשק");no.type="button";no.onclick=async()=>{closeSheet();await patch("weapons/"+o.id,{mount:"",mountManual:true});toast("הופרד מהנשק");};ul.append(no);
    if(!G.length)b.append(el("div","mini","לחייל הזה אין נשק רשום."));b.append(ul);}
  function sightFor(g){const O=weapons.filter(o=>o.owner===g.owner&&isOptic(o)&&o.mount!==g.id);const b=sheet("כוונת ל"+wType(g.type)+(g.num?" "+g.num:""));
    const ul=el("div","mopts");
    O.forEach(o=>{const on=o.mount&&weapons.find(x=>x.id===o.mount);const x=el("button","mopt",wType(o.type)+(o.num?" · "+o.num:"")+(on?" (עכשיו על "+wType(on.type)+")":""));x.type="button";x.onclick=async()=>{closeSheet();await patch("weapons/"+o.id,{mount:g.id,mountManual:true});};ul.append(x);});
    if(O.length)b.append(el("div","mini","הכוונות שהחייל חתום עליהן:"),ul);else b.append(el("div","mini","החייל לא חתום על כוונת. מוסיפים אותה בכרטיס החייל (\"הוספת נשק לחייל\") עם הצ' שלה, והיא תשויך לנשק הזה."));
    const ns=el("button","ghost",g.noSight?"בעצם יש לנשק הזה כוונת":"לנשק הזה אין כוונת");ns.type="button";ns.onclick=async()=>{closeSheet();await patch("weapons/"+g.id,{noSight:!g.noSight});};b.append(ns);}
  /* what an item is, from the name a commander typed (Hebrew slang, English model names, with or without dashes/quotes).
     Order matters: more specific kinds first (a "כוונת M4" is a sight, "מאג" before "מגזין"…). */
  function weaponKind(t){
    t=wType(t).toLowerCase().replace(/[׳`]/g,"'").replace(/[״]/g,'"');
    if(/רחפן|רחפנ|drone|מאביק|mavic|dji|מטריס|matrice|אוטל|autel|כטב"?ם|evo/.test(t))return "drone";
    // spare parts that carry a gun's name but aren't a gun (קנס"פ נגב = spare barrel)
    if(/קנס"?פ|קנה ספייר|קנה רזרב|spare ?barrel|מכלול|נצרה/.test(t))return "part";
    // gun accessories: tripod / bipod
    if(/משל[ו]?ש|חצוב|דו.?רגל|bipod|tripod|רגליות/.test(t))return "acc";
    // pointers / illuminators that sit on a gun (not sights)
    if(/(^|[\s-])פק($|[\s\d-])|^פק\d|אי?ו.?פק|io.?peq|eopeq|ogl|או.?ג.?ל|ציינ?|שפ"?ק|ירור|לייזר|laser|פנס|peq|dbal|atpial|ldi|אינפרא|ir ?pointer/.test(t))return "pointer";
    // night & thermal
    if(/מכבית|מכב"?ית|שח"?[םמ]|חד.?עינ|לילה|pvs|אור כוכבים|תרמ|thermal|flir|מאור|nvg|אמר"?ל|שח"?ע|(^|[\s-])(עי?דו|עדי|ido)($|[\s\d-])/.test(t))return "mono";
    if(/משקפ|binoc|מטל"?ר|לטל|rangefind|מד.?טווח/.test(t))return "bino";
    // day sights: red dots, reflex, magnified, fire control
    if(/כוונת|מפרו|mepro|mor|טריג(?!ר)|trij|trijicon|acog|אקוג|eotech|איו?טק|aimpoint|אי?ימפוינט|m-?point|אמ-? ?פוינט|\bm5\b|^m5|comp ?m\d?|קומפ|רפלקס|reflex|red ?dot|רד ?דוט|דוט|זאבון|פגיון|מאיר|mars|מרס|רפאלי|scope|סמאש|smash|nimrod|נמרוד|holo|הולו/.test(t))return "scope";
    if(/נגב|negev|מכ"?ח(?!ו)|מאג(?!ז)|\bmag\b|fn ?mag|מקלע|m249|מינימי|minimi|מא"ג|0\.?5|\.50|בראונינג|browning|קל"?ש/.test(t))return "mg";
    if(/אקדח|glock|גלוק|jericho|יריחו|pistol|ברטה|beretta|sig|סיג|p226/.test(t))return "pistol";
    if(/רימון|grenade|רס"?ס/.test(t))return "grenade";
    // under-barrel grenade launcher (מטולון / M203): its own sight, usually a זאבון
    if(/^מטול$|מטולון|m-?203|\b203\b|מטול רימונים|grenade launcher|m-?320|רומ"ח/.test(t))return "gl";
    if(/מטול|לאו|law|m72|rpg|מטאדור|matador|טיל|ספייק|spike|גיל|מרגמה|mortar|רוני|מטמו/.test(t))return "launcher";
    if(/צרצר|אולר|קשר|מכשיר|radio|710|מ\.?ק(\s|$)|מ"ק|רדיו|פרס|מבן|prc|מוטורולה|motorola|שו"?ב/.test(t))return "radio";
    if(/וסט|אפוד|קרמי|שכפ"?ץ|שכפץ|פלט|plate/.test(t))return "vest";
    if(/קסדה|helmet|קסדת/.test(t))return "helmet";
    if(/m-?4|m-?16|car-?15|ar-?15|תבור|tavor|\btar\b|tar-?21|מיקרו|x-?95|רובה|קרבין|carbine|ארד|arad|גליל|galil|צלף|m24|m110|sr-?25|ברט|barrett|רמינגטון|remington|נשק/.test(t))return "rifle";
    return "box";
  }
  const weaponIcon=t=>'<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">'+(WICON[weaponKind(t)]||WICON[{pointer:"scope",gl:"launcher"}[weaponKind(t)]||"box"])+'</svg>';

  const ST={pending:"ממתין לאישור",approved:"אושר",rejected:"נדחה"};

  /* ---------- units & scope (mirrors firestore.rules) ---------- */
  const LV=["b","g","p","m","k"];
  const LVN={b:"חטיבה",g:"גדוד",p:"פלוגה",m:"מחלקה",k:"כיתה"};
  const LVC={b:"חטיבה",g:"גדוד",p:"פלוגה",m:"מחלקת",k:"כיתה"};
  // small text helpers run thousands of times per screen; remember their answers
  const memo=f=>{let m=new Map();return v=>{const k=v==null?"":String(v);let r=m.get(k);if(r===undefined){if(m.size>8000)m=new Map();r=f(k);m.set(k,r);}return r;};};
  const normU=memo(v=>String(v||"").replace(/["'׳״`]/g,"").replace(/\s+/g," ").trim());
  const mgr=()=>(isAdmin||isMaster)&&!previewing();
  // a company with no unit of its own, made up for the company-commander preview
  // "pv-up:<id>" = one level above that unit; "pv-up:d2:<id>" = its level-2 parent (a battalion), for previewing higher roles
  function pvVirtual(id){let rest=id.slice(PV_UP.length),want=0;{const m=rest.match(/^d(\d):(.+)$/);if(m){want=+m[1];rest=m[2];}}
    const b=units.find(u=>u.id===rest);if(!b||b.depth<2)return null;const d=want&&want<b.depth?want:b.depth-1,p={};LV.slice(0,d).forEach(k=>{if(b.path[k])p[k]=b.path[k];});
    return {id,path:p,depth:d,open:true,virtual:true};}
  const unitById=id=>units.find(u=>u.id===id)||(typeof id==="string"&&id.startsWith(PV_UP)?pvVirtual(id):undefined);
  const myUnit=()=>me&&me.unitId?unitById(me.unitId):null;
  const memberOk=()=>{const u=myUnit();return !!u&&u.open===true;};
  const myLen=()=>mgr()?0:(memberOk()?myUnit().depth:-1);
  function sameUpTo(u,base,n){for(let i=0;i<n;i++){const k=LV[i];if(!u||!base||(u[k]||"")!==(base[k]||""))return false;}return true;}
  const inScope=u=>{const n=myLen();return n===0||(n>0&&sameUpTo(u,myUnit().path,n));};
  // "מחלקת ה7" only in פלוגה מסייעת; elsewhere a numbered platoon is "מחלקה 2"; a named one stays "מחלקת חוד"
  function lvText(k,v,path){v=String(v==null?"":v).trim();
    if(k==="m"&&/^\d+$/.test(v))return /מסייעת/.test(String((path&&path.p)||""))?"מחלקת ה"+v:"מחלקה "+v;
    return LVC[k]+" "+v;}
  function unitText(u,upTo){if(!u)return "ללא מסגרת";const n=upTo==null?5:upTo;return LV.slice(0,n).filter(k=>u[k]).map(k=>lvText(k,u[k],u)).join(" · ");}
  const unitLabel=u=>u?unitText(u.path,u.depth):"";
  const canDecideReq=u=>mgr()||(memberOk()&&myUnit().depth<=4&&inScope(u));
  const pathKey=p=>LV.map(k=>p[k]||"").join("\u0001");

  /* ---------- dates ---------- */
  function key(d){return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");}
  function parseKey(k){const [y,m,d]=k.split("-").map(Number);return new Date(y,m-1,d);}
  const GM=["ינואר","פברואר","מרץ","אפריל","מאי","יוני","יולי","אוגוסט","ספטמבר","אוקטובר","נובמבר","דצמבר"];
  const DOW=["א","ב","ג","ד","ה","ו","ש"],DOWL=["ראשון","שני","שלישי","רביעי","חמישי","שישי","שבת"];
  let hParts,hMonth;
  try{hParts=new Intl.DateTimeFormat("en-u-ca-hebrew",{day:"numeric",year:"numeric"});hMonth=new Intl.DateTimeFormat("he-u-ca-hebrew",{month:"long"});}catch(_){}
  function gem(n){
    const L=[[400,"ת"],[300,"ש"],[200,"ר"],[100,"ק"],[90,"צ"],[80,"פ"],[70,"ע"],[60,"ס"],[50,"נ"],[40,"מ"],[30,"ל"],[20,"כ"],[10,"י"],[9,"ט"],[8,"ח"],[7,"ז"],[6,"ו"],[5,"ה"],[4,"ד"],[3,"ג"],[2,"ב"],[1,"א"]];
    let s="";for(const [v,c] of L){while(n>=v){s+=c;n-=v;}}
    s=s.replace(/יה$/,"טו").replace(/יו$/,"טז");
    return s.length<2?s+"׳":s.slice(0,-1)+"״"+s.slice(-1);
  }
  const hebC=new Map();
  function heb(d){const k=d.getFullYear()*400+d.getMonth()*32+d.getDate();if(hebC.has(k))return hebC.get(k);const r=heb0(d);hebC.set(k,r);return r;}
  function heb0(d){if(!hParts)return null;const p=hParts.formatToParts(d);const g=t=>parseInt((p.find(x=>x.type===t)||{}).value,10);return {day:g("day"),year:g("year"),month:hMonth.format(d)};}
  function hebFull(d){const h=heb(d);return h?gem(h.day)+" ב"+h.month+" "+gem(h.year%1000):"";}
  function fmtG(k){const d=parseKey(k);return d.getDate()+"."+(d.getMonth()+1)+"."+d.getFullYear();}

  /* ---------- helpers ---------- */
  /* a soldier's name that opens his card */
  // show each soldier's פק"ל in small letters next to his name (off by default; app settings)
  let showPk=false;try{showPk=localStorage.getItem("mp-showpk")==="1";}catch(_){}
  function pkSpan(s){return showPk&&s&&s.pakal?el("span","pktag",s.pakal):null;}
  const withPk=(node,s)=>{const p=pkSpan(s);if(p)node.append(" ",p);return node;};
  function sLink(name,sid,noPk){
    const a=el("a","slink",name);
    if(sid&&showPk&&!noPk){const so=soldierById(sid);if(so)withPk(a,so);}
    if(sid){a.href="#soldier-"+sid;a.addEventListener("pointerdown",e=>e.stopPropagation());a.onclick=e=>{e.stopPropagation();};}
    return a;
  }
  const svgCache=new Map();
  function svgSet(node,html){let t=svgCache.get(html);if(!t){t=document.createElement("template");t.innerHTML=html;svgCache.set(html,t);}node.textContent="";node.append(t.content.cloneNode(true));return node;}
  function profBtn(sid){
    const b=el("a","profbtn");b.href="#soldier-"+sid;b.setAttribute("aria-label","כרטיס החייל");svgSet(b,personSvg);
    b.addEventListener("pointerdown",e=>e.stopPropagation());b.onclick=e=>e.stopPropagation();return b;
  }
  function avatar(src,cls){if(src){const im=el("img","av "+(cls||""));im.src=src;im.alt="";return im;}const d=el("div","av "+(cls||""));svgSet(d,personSvg);return d;}
  function delBtn(onDel,label){
    label=label||"מחיקה";const b=el("button","del",label);b.type="button";
    let t;b.onclick=ev=>{ev.stopPropagation();
      if(b.classList.contains("armed")){clearTimeout(t);onDel();return;}
      b.classList.add("armed");b.textContent="לחצו שוב כדי למחוק";t=setTimeout(()=>{b.classList.remove("armed");b.textContent=label;},3000);};
    return b;
  }
  /* one editor for everything that had only "delete": F = [{k,l,t:"text|area|date|time|num|sel|who|chk",o:[options],req,max,ph,h}] */
  const edBtn=f=>{const b=el("button","linkbtn edbtn","✏️ עריכה");b.type="button";b.onclick=e=>{e.stopPropagation();f();};b.addEventListener("pointerdown",e=>e.stopPropagation());return b;};
  function editSheet(title,x,F,save,opt){opt=opt||{};
    const b=sheet(title),I={},Wr={};
    if(opt.intro)b.append(el("div","mini",opt.intro));
    let row=null;
    F.forEach(f=>{let inp;const v=x[f.k];
      if(f.t==="area"){inp=el("textarea");inp.rows=3;inp.value=v||"";}
      else if(f.t==="sel"||f.t==="who"){inp=el("select");
        const O=f.t==="who"?vis(soldiers).slice().sort((a,c)=>(a.name||"").localeCompare(c.name||"","he")).map(z=>[z.id,z.name+(z.squad?" · כיתה "+z.squad:"")]):f.o.map(o=>Array.isArray(o)?o:[o,o]);
        if(f.t==="who"&&!O.some(o=>o[0]===v))O.unshift([v||"",(f.none||"—")]);
        if(f.t==="sel"&&v&&!O.some(o=>o[0]===v))O.push([v,v]);
        O.forEach(([val,txt])=>{const o=el("option",null,txt);o.value=val;inp.append(o);});inp.value=v==null?"":v;}
      else if(f.t==="chk"){inp=el("input");inp.type="checkbox";inp.checked=!!v;const L=el("label","rstog");const tx=el("span","rstx");tx.append(el("b",null,f.l));L.append(tx,inp);I[f.k]=inp;Wr[f.k]=L;b.append(L);return;}
      else{inp=el("input");inp.type=f.t==="num"?"number":f.t||"text";if(f.t==="num")inp.inputMode="numeric";inp.value=v==null?"":v;}
      if(f.max)inp.maxLength=f.max;if(f.ph)inp.placeholder=f.ph;if(f.t==="time"||f.t==="date"||f.t==="num")inp.classList.add("ltrin");
      const L=el("label","f",f.l);
      // a hint next to a half-width field sits on the label line, so the two boxes of the row stay the same height
      if(f.h&&f.half){L.append(el("span","hint hin"," · "+f.h));L.append(inp);}else{L.append(inp);if(f.h)L.append(el("span","hint",f.h));}I[f.k]=inp;Wr[f.k]=L;
      if(f.half){if(!row){row=el("div","row2");b.append(row);}row.append(L);if(row.children.length>=2)row=null;}else{row=null;b.append(L);}});
    // fields that only matter for some answers (hours vs all day, amount vs "other")
    const cur=k=>{const i=I[k];return i.type==="checkbox"?i.checked:i.value;};
    const upd=()=>F.forEach(f=>{if(f.show)Wr[f.k].hidden=!f.show(cur);});
    Object.values(I).forEach(i=>i.addEventListener("change",upd));upd();
    const er=el("p","err");er.hidden=true;er.id="edErr";
    const sv=el("button","primary","שמירת השינויים");sv.type="button";
    sv.onclick=async()=>{const V={};F.forEach(f=>{const i=I[f.k];V[f.k]=f.t==="chk"?i.checked:f.t==="num"?(i.value===""?0:+i.value):String(i.value).trim();});
      for(const f of F)if(f.req&&(V[f.k]===""||V[f.k]==null)){er.hidden=false;er.textContent="צריך למלא: "+f.l;I[f.k].focus();return;}
      const bad=opt.check&&opt.check(V);if(bad){er.hidden=false;er.textContent=bad;return;}
      sv.disabled=true;const ok=await save(V,{editedBy:uid,editedByName:(me&&me.name)||"",editedAt:Date.now()});sv.disabled=false;
      if(ok!==false){closeSheet();toast("השינויים נשמרו ✓");}else{er.hidden=false;er.textContent=er.textContent||"השמירה לא הצליחה. בדקו חיבור ונסו שוב.";}};
    const cn=el("button","ghost","ביטול");cn.type="button";cn.onclick=closeSheet;
    b.append(er,sv,cn);
    if(x.editedAt)b.append(el("div","mini","נערך לאחרונה"+(x.editedByName?' ע"י '+x.editedByName:"")+" · "+fmtG(key(new Date(x.editedAt)))));
  }
  const evSave=(id,map)=>(V,E)=>patch("events/"+id,Object.assign(map?map(V):V,E));
  let lastToast=0,lastAct=0,lastErrT=0;
  // feedback only follows something the user just did — background syncs (merges, backups, notes) stay quiet
  ["pointerdown","keydown","change"].forEach(t=>addEventListener(t,()=>{lastAct=Date.now();},true));
  const byUser=t0=>t0-lastAct<5000;
  function toast(msg){lastToast=Date.now();let t=document.getElementById("toast");if(!t){t=document.createElement("div");t.id="toast";t.className="toast";document.body.append(t);}
    t.textContent=msg;t.classList.add("on");clearTimeout(t._h);t._h=setTimeout(()=>t.classList.remove("on"),2200);}
  // a field that stops the form: flashes red and shakes "no" (left-right, dying out), then calms down
  function fieldShake(t){if(!t)return;t.classList.remove("shk");void t.offsetWidth;t.classList.add("shk");
    try{t.setAttribute("aria-invalid","true");const clr=()=>{t.removeAttribute("aria-invalid");t.removeEventListener("input",clr);};t.addEventListener("input",clr);}catch(_){}
    try{navigator.vibrate&&navigator.vibrate([18,40,18]);}catch(_){}
    clearTimeout(t.__shk);t.__shk=setTimeout(()=>t.classList.remove("shk"),1100);}
  // a request still waiting when its date has already passed is no longer "waiting": it goes to history as "עבר התאריך"
  const reqLapsed=r=>r&&r.status==="pending"&&(r.to||r.from||"")<todayKey();
  const isPend=r=>r&&r.status==="pending"&&!reqLapsed(r);
  function showErr(id,msg){$(id).textContent=msg||"";$(id).hidden=!msg;
    // screen readers hear the error as it appears, and the field points at it
    {const e=$(id);if(e&&!e.hasAttribute("role"))e.setAttribute("role","alert");}
    if(msg){const a=document.activeElement;if(a&&/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName))a.setAttribute("aria-describedby",id);}
    if(msg)setTimeout(()=>{const e=$(id),f=e.closest("form,.rsbody,.panel")||e.parentElement,a=document.activeElement;
      const isF=x=>x&&/^(INPUT|SELECT|TEXTAREA)$/.test(x.tagName);
      let t=isF(a)&&f&&f.contains(a)?a:f&&[...f.querySelectorAll("input,select,textarea")].find(x=>!x.hidden&&x.offsetParent&&(!x.checkValidity()||(x.required&&!String(x.value).trim())));
      fieldShake(t||e);},0);}
  // the browser's own "required" check: no grey bubble, the field itself says no
  document.addEventListener("invalid",e=>{e.preventDefault();const t=e.target;fieldShake(t);
    const f=t.form;if(f&&[...f.elements].find(x=>x.willValidate&&!x.validity.valid)===t){try{t.focus({preventScroll:true});t.scrollIntoView({block:"center",behavior:"smooth"});}catch(_){}}},true);
  const rnd=n=>{const a=new Uint8Array(n);crypto.getRandomValues(a);return Array.from(a,b=>b.toString(16).padStart(2,"0")).join("");};
  const newId=()=>Date.now().toString(36)+rnd(3);
  async function sha256(t){const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(t));return Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,"0")).join("");}
  /* managers choose which unit they look at; default is their own unit */
  let viewSel=null;try{viewSel=localStorage.getItem("viewUnit");}catch(_){}
  // a commander whose own unit is a company (or above) — מ"פ, רס"פ, סמ"פ — sees all its platoons together, or one of them
  const coPlatoons=()=>{const m=myUnit();if(!m)return [];return units.filter(u=>u.depth===4&&sameUpTo(u.path,m.path,m.depth)).sort((a,b)=>pathKey(a.path).localeCompare(pathKey(b.path),"he",{numeric:true}));};
  const coLevel=()=>!mgr()&&memberOk()&&myUnit().depth<4&&coPlatoons().length>0;
  function curView(){
    if(!mgr()){if(viewSel&&viewSel!=="*"&&memberOk()){const m=myUnit(),u=unitById(viewSel);if(m.depth<4&&u&&u.depth>m.depth&&sameUpTo(u.path,m.path,m.depth))return viewSel;}return "*";}
    if(viewSel&&(viewSel==="*"||unitById(viewSel)))return viewSel;
    return me&&me.unitId&&unitById(me.unitId)?me.unitId:"*";
  }
  function inView(u){
    const id=curView();if(id==="*")return true;
    const vu=unitById(id);return !vu||sameUpTo(u,vu.path,vu.depth);
  }
  // filtered lists are asked for hundreds of times per screen; remember the answer until the data or the view changes
  const visCache=new WeakMap();
  const vis=arr=>{
    const k=curView()+"|"+myLen()+"|"+units.length+"|"+(me&&me.unitId||"");
    const c=visCache.get(arr);if(c&&c.k===k&&c.n===arr.length)return c.out.slice();
    const out=arr.filter(x=>inScope(x.unit)&&inView(x.unit));visCache.set(arr,{k,n:arr.length,out});return out.slice();
  };
  // same as vis() but returns the cached array itself (callers must not change it)
  const visRO=arr=>{const r=vis(arr),c=visCache.get(arr);return c&&c.n===arr.length?c.out:r;};
  let sByIdC={a:null,k:null,m:null};
  const soldierById=id=>{const a=visRO(soldiers);if(sByIdC.a!==a){sByIdC={a,m:new Map(a.map(s=>[s.id,s]))};}return sByIdC.m.get(id);};
  // what went wrong, in plain words, and what to do about it
  const errMsg=e=>{const c=e&&e.code;
    if(c==="permission-denied")return "אין לך הרשאה לפעולה הזו במסגרת הזו. אם צריך, בקשו מהמפקד או מהמנהל.";
    if(c==="unavailable"||c==="deadline-exceeded")return "אין חיבור לשרת. בדקו שיש אינטרנט ונסו שוב.";
    if(c==="not-found")return "הפריט כבר לא קיים, אולי מישהו אחר מחק אותו. חזרו למסך ונסו שוב.";
    if(c==="invalid-argument")return "חלק מהפרטים לא תקינים. בדקו את השדות ונסו שוב.";
    if(c==="resource-exhausted")return "יותר מדי פעולות בבת אחת. חכו רגע ונסו שוב.";
    return "השמירה לא הצליחה. בדקו שיש אינטרנט ונסו שוב.";};
  // a short "done" after every save or delete, unless the screen already said something
  const errToast=(t0,e)=>{if(!byUser(t0)||Date.now()-lastErrT<8000)return;lastErrT=Date.now();toast(errMsg(e));};
  const doneToast=(t0,msg)=>setTimeout(()=>{if(byUser(t0)&&lastToast<t0)toast(navigator.onLine?msg:"נשמר בטלפון. יישלח כשיחזור האינטרנט.");},150);
  /* offline: a write is kept on the phone and sent later, so don't wait for the server */
  let pending=0;
  function qc(p){
    pending++;netUI();
    const done=p.then(()=>true).finally(()=>{pending=Math.max(0,pending-1);netUI();});
    done.catch(e=>{console.warn(e);if(e&&e.code==="permission-denied")toast("שינוי נדחה: אין הרשאה");});
    return Promise.race([done,new Promise(r=>setTimeout(()=>r("queued"),navigator.onLine?7000:250))]);
  }
  function netUI(){
    const b=$("netBar");if(!b)return;
    const off=!navigator.onLine;
    b.hidden=!off&&!pending;b.classList.toggle("off",off);
    const st=$("status");if(st&&/מסונכרן|אופליין/.test(st.textContent))st.textContent=off?"אופליין · מוצגים נתונים שמורים":"מסונכרן בזמן אמת";
    b.textContent=off?("אופליין · מוצגים נתונים שמורים"+(pending?" · "+pending+" שינויים יישלחו כשתחזור הקליטה":"")):("שולח "+pending+" שינויים…");
  }
  addEventListener("online",netUI);addEventListener("offline",netUI);
  let fsReadyR;const fsReady=new Promise(r=>{fsReadyR=r;});
  // developer lock: my account never gets attached to a soldier in a unit that isn't mine (or while previewing)
  // developer showing ALL units: a practice mode, nothing is saved for real (the screen may change until the next refresh)
  let sbT=0;
  function devSandbox(){try{return realAdmin&&!asUser&&curView()==="*";}catch(_){return false;}}
  function sandboxed(){if(!devSandbox())return false;if(Date.now()-sbT>2500){sbT=Date.now();toast("תצוגת כל המסגרות: מצב ניסיון, לא נשמר באמת");}return true;}
  // משה"ד: everything a מ"פ has, except changing אמל"ח (weapons can be viewed, not edited)
  const noWeapEdit=()=>!mgr()&&!!me&&/משה["״'׳]?ד/.test(String(me.title||""));
  function weapBlock(path){if(!/^weapons\//.test(path)||!noWeapEdit())return false;toast('משה"ד צופה באמל"ח ולא עורך אותו');return true;}
  function devBlock(path,data){
    if(!realAdmin||!data||!/^soldiers\//.test(path)||!(data.memberId===uid||path==="soldiers/m-"+uid))return false;
    const home=!asUser&&me&&unitById(me.unitId),cur=data.unit||((soldiers.find(x=>"soldiers/"+x.id===path)||{}).unit);
    if(home&&home.path&&cur&&sameUpTo(cur,home.path,home.depth))return false;
    toast("🔒 נעילת מפתח: לא נרשמת כחייל במסגרת אחרת");return true;}
  async function write(path,data,errId){if(sandboxed())return true;if(devBlock(path,data)||weapBlock(path))return false;const t0=Date.now();try{if(!fs)await fsReady;await qc(fs.doc(path).set(data));if(errId)showErr(errId,"");doneToast(t0,"נשמר ✓");return true;}catch(e){console.warn(path,e);if(errId)showErr(errId,errMsg(e));else errToast(t0,e);return false;}}
  async function patch(path,data,errId){if(sandboxed())return true;if(devBlock(path,data)||weapBlock(path))return false;const t0=Date.now();try{if(!fs)await fsReady;await qc(fs.doc(path).update(data));if(errId){showErr(errId,"");doneToast(t0,"השינויים נשמרו ✓");}return true;}catch(e){console.warn(path,e);if(errId)showErr(errId,errMsg(e));else errToast(t0,e);return false;}}
  async function remove(path){if(sandboxed())return true;if(weapBlock(path))return false;const t0=Date.now();try{if(!fs)await fsReady;await qc(fs.doc(path).delete());doneToast(t0,"נמחק ✓");return true;}catch(e){console.warn(path,e);errToast(t0,e);return false;}}
  function unitOptions(sel,val){
    const prev=val!=null?val:sel.value;sel.textContent="";
    const list=units.filter(u=>u.open&&inScope(u.path)&&inView(u.path)).sort((a,b)=>pathKey(a.path).localeCompare(pathKey(b.path),"he"));
    list.forEach(u=>{const o=el("option",null,unitLabel(u));o.value=u.id;sel.append(o);});
    const cv=curView();
    if(list.some(u=>u.id===prev))sel.value=prev;else if(cv!=="*"&&list.some(u=>u.id===cv))sel.value=cv;else if(me&&list.some(u=>u.id===me.unitId))sel.value=me.unitId;
    return list.length;
  }
  function pathOf(unitId){const u=unitById(unitId);return u?Object.assign({},u.path):null;}

  /* ---------- screens ---------- */
  const ALL=["v-guard","v-mk","v-stats","v-goals","v-tasks","v-fitp","v-tash","v-pun","v-config","v-login","v-noaccess","v-setup","v-home","v-units","v-soldiers","v-weapons","v-soldier","v-mine","v-attend","v-verify","v-sched","v-absent","v-wear","v-nmr","v-nmrd","v-gaps","v-orbat","v-zr","v-reqs","v-med","v-fit"];
  // big lists of a screen you left are emptied (they're rebuilt when you come back), so the page stays light
  const HEAVY={"v-weapons":["listW"],"v-zr":["zrBox"],"v-verify":["vfList"],"v-soldiers":["listS"],"v-gaps":["gpS","gpW"],"v-reqs":["rqList"],"v-med":["mdList"]};
  const RM=matchMedia("(prefers-reduced-motion: reduce)").matches;
  // in ביסל"ח the same screen is called "מ"כים מתרגלים"
  function mkName(){let u=null;try{u=unitById(viewUnitId())||myUnit();}catch(_){}const b=u&&u.path&&u.path.b||"";return /ביסל"?ח|ביסלח/.test(String(b))?'מ"כים מתרגלים':'חניכת מ"כים';}
  function mkNames(){const n=mkName();const t=document.querySelector('#homeTiles a[href="#mk"] .t');if(t&&t.textContent!==n)t.textContent=n;
    const h=document.querySelector("#v-mk .bar h1");if(h&&h.textContent!==n)h.textContent=n;}
  function show(ids){
    ALL.forEach(i=>{const hide=!ids.includes(i),el_=$(i);
      if(hide&&!el_.hidden&&HEAVY[i]){HEAVY[i].forEach(x=>{const n=$(x);if(n)n.textContent="";});}
      const opening=!hide&&el_.hidden;el_.hidden=hide;
      if(opening&&el_.animate&&!RM)try{el_.animate([{opacity:0,transform:"translateY(8px)"},{opacity:1,transform:"translateY(-1px)",offset:.7},{opacity:1,transform:"none"}],{duration:260,easing:M_OUT});}catch(_){}
      if(opening&&!RM&&dialOn())try{[...el_.children].filter(c=>!c.hidden&&c.offsetParent!==null).slice(0,10).forEach((c,k)=>wa(c,[{opacity:0,transform:"translateY(10px)"},{opacity:1,transform:"none"}],{duration:300,delay:60+k*45,fill:"backwards"}));}catch(_){}});
    try{mkNames();}catch(_){}
    try{applySens();}catch(_){}
    {const st=$("tileStats");if(st){const on=!!realAdmin&&!asUser;if(st.hidden===on)st.hidden=!on;if(on){const n=allMembers.filter(m=>{const l=m.lastSeen&&(m.lastSeen.toMillis?m.lastSeen.toMillis():+m.lastSeen);return l&&Date.now()-l<864e5;}).length;$("cntSt").textContent=n+" נכנסו היום";}}}
    try{tabsUpdate();}catch(_){}
    if(ids.includes("v-home"))try{renderTileData();}catch(_){}
    $("bootStatus").hidden=true;
    // the app has something to show: the opening can lift away (not while still on "טוען…")
    if(!ids.includes("v-config")&&window.introDone)try{window.introDone();}catch(_){}}
  /* first visit from a phone browser: install the app first, sign in with Google only inside the installed app */
  let instEv=null,instDone=false,instForce=false;
  addEventListener("beforeinstallprompt",e=>{e.preventDefault();instEv=e;try{instRoute();}catch(_){}});
  addEventListener("appinstalled",()=>{instDone=true;instEv=null;try{instRoute();}catch(_){}});
  const instStandalone=()=>matchMedia("(display-mode: standalone)").matches||navigator.standalone===true;
  const instPhone=()=>/Android|iP(hone|ad|od)/.test(navigator.userAgent);
  // a commander on a phone gets in only from the home-screen app (the developer is exempt, so he can still check things in the browser)
  const instHand=()=>{try{return sessionStorage.getItem("mp-handoff")==="1";}catch(_){return false;}};
  const instGate=()=>!instStandalone()&&instPhone()&&!realAdmin&&!(instHand()&&pendingJoin);
  const SHARE_SVG='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>';
  const DOTS_SVG='<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>';
  function instRoute(){const p=$("instPane");if(!p)return;
    const want=instForce||(!instStandalone()&&instPhone()&&!(authUser&&realAdmin)&&!(instHand()&&pendingJoin));
    {const hv=$("instHave");if(hv)hv.hidden=!pendingJoin&&!instForce;}
    if(!want&&instHand()&&pendingJoin&&!instStandalone()){$("loginSub").textContent="מתחברים כאן עם אותו חשבון Google שבאפליקציה. אחרי ההצטרפות היא תיפתח אצלכם לבד.";}
    p.hidden=!want;$("loginPane").hidden=want;document.body.classList.toggle("instmode",want);$("mailForm").hidden=want||$("mailForm").hidden;if(!want){instArrowOff();if(!$("loginSub").textContent)$("loginSub").textContent=pendingJoin?"הוזמנת להצטרף. התחברו עם חשבון Google כדי להמשיך.":"התחברו כדי להמשיך";return;}
    $("loginSub").textContent="";
    const ios=/iP(hone|ad|od)/.test(navigator.userAgent),st=$("instSteps"),b=$("instBtn");
    $("instOk").hidden=!instDone;b.hidden=instDone;
    if(instDone){st.hidden=true;return;}
    if(ios){b.hidden=true;st.hidden=false;const k=instIosKind();instArrow(k);
      const tail="<li>לוחצים <b>\"הוסף\"</b>, ופותחים את האפליקציה מהמסך הראשי</li>";
      st.innerHTML=k==="chrome"?"<li>לוחצים על שיתוף "+SHARE_SVG+" למעלה, ליד הכתובת (החץ מראה איפה)</li><li>בוחרים <b>\"הוספה למסך הבית\"</b></li>"+tail
        :k==="safari26"?"<li>לוחצים על <b>⋯</b> בפינה למטה (החץ מראה איפה)</li><li>בוחרים <b>\"שיתוף\"</b> "+SHARE_SVG+"</li><li>גוללים ובוחרים <b>\"הוספה למסך הבית\"</b></li>"+tail
        :k==="safari"?"<li>לוחצים על שיתוף "+SHARE_SVG+" בתחתית המסך (החץ מראה איפה)</li><li>גוללים ובוחרים <b>\"הוספה למסך הבית\"</b></li>"+tail
        :"<li>הקישור נפתח בתוך אפליקציה אחרת, ומשם אי אפשר להתקין</li><li>מעתיקים את הקישור בכפתור כאן למטה</li><li>פותחים את <b>ספארי</b>, מדביקים בשורת הכתובת, וממשיכים משם</li>";
      if(k==="other"){b.hidden=false;b.textContent="העתקת הקישור";b.onclick=async()=>{const u=location.href;try{await navigator.clipboard.writeText(u);toast("הקישור הועתק. עכשיו פותחים ספארי ומדביקים");}catch(_){prompt("העתיקו את הקישור:",u);}};}}
    else if(instEv){b.hidden=false;st.hidden=true;}
    else{b.hidden=true;st.hidden=false;
      st.innerHTML="<li>לוחצים על "+DOTS_SVG+" למעלה בדפדפן</li><li>בוחרים <b>\"התקנת האפליקציה\"</b> או <b>\"הוספה למסך הבית\"</b></li><li>פותחים את האפליקציה מהמסך הראשי</li>";}}
  // which iPhone browser: its share button sits in a different place in each
  function instIosKind(){const u=navigator.userAgent;
    if(/CriOS/.test(u))return "chrome";
    if(/FxiOS|EdgiOS|FBAN|FBAV|Instagram|GSA\/|Line\/|Twitter/.test(u)||!/Safari\//.test(u))return "other";
    const v=+((u.match(/Version\/(\d+)/)||u.match(/OS (\d+)_/)||[])[1]||0);return v>=26?"safari26":"safari";}
  // a bouncing arrow at the exact spot of the button to press
  function instArrow(k){let x=$("instArrow");if(k==="other"){if(x)x.remove();return;}
    if(!x){x=el("div","instarrow");x.id="instArrow";x.setAttribute("aria-hidden","true");
      x.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v17M5 13l7 7 7-7"/></svg>';document.body.append(x);}
    // a Hebrew (or Arabic) iPhone mirrors Safari's bars: the ⋯ / share button moves to the left side
    const rtl=/^(he|iw|ar|fa|ur)\b/i.test((navigator.languages&&navigator.languages[0])||navigator.language||"");
    x.className="instarrow at-"+k+(rtl?" rtl":"");}
  const instArrowOff=()=>{const x=$("instArrow");if(x)x.remove();};
  $("instHave").onclick=()=>{try{sessionStorage.setItem("mp-handoff","1");}catch(_){}instArrowOff();instRoute();route();};
  $("instBtn").onclick=async()=>{if(!instEv){instRoute();return;}try{instEv.prompt();const r=await instEv.userChoice;if(r&&r.outcome==="accepted")instDone=true;}catch(_){}instEv=null;instRoute();};
  let handDone=false;
  function route(){
    if(!ready)return;
    if(!authUser){
      $("loginSub").textContent=pendingJoin?"הוזמנת להצטרף. התחברו כדי להמשיך.":"התחברו כדי להמשיך";
      // opened from an invite link: Google sign-in only
      $("mailForm").hidden=!!pendingJoin;$("iosNote").hidden=!!pendingJoin||!isIOSApp;if(pendingJoin)$("loginSub").textContent="הוזמנת להצטרף. התחברו עם חשבון Google כדי להמשיך.";
      instRoute();
      return show(["v-login"]);
    }
    if(instGate()){instRoute();return show(["v-login"]);}
    if(pendingJoin&&me&&(me.realUnitId||me.unitId)===pendingJoin.id){clearJoin();
      // joined from Safari on behalf of the home-screen app: done here, go back to the app
      if(instHand()&&!instStandalone()&&!realAdmin){try{sessionStorage.removeItem("mp-handoff");}catch(_){}handDone=true;}}
    if(handDone&&!instStandalone()&&!realAdmin){instRoute();instArrowOff();show(["v-login"]);$("instPane").hidden=true;$("loginPane").hidden=true;$("loginSub").textContent="";
      let d=$("handDone");if(!d){d=el("div","panel instpane");d.id="handDone";d.append(el("b","insth","ההצטרפות הושלמה"),el("p","mini","חוזרים לאפליקציה שבמסך הבית. היא כבר מחוברת למחלקה."));$("loginPane").after(d);}d.hidden=false;return;}
    if(pendingJoin&&!(me&&(me.realUnitId||me.unitId)===pendingJoin.id)&&!asUser)return openSetup("join");
    if(editingMe)return show(["v-setup"]);
    if(mgr()&&!me)return openSetup("profile");
    if(!mgr()){
      if(!me||!me.unitId){$("naTitle").textContent="צריך קישור הצטרפות";$("naText").textContent="כדי להיכנס, פתחו את קישור ההצטרפות של המסגרת שלכם. את הקישור מקבלים מהמפקד או ממנהל המערכת.";return show(["v-noaccess"]);}
      if(!memberOk()){$("naTitle").textContent="המסגרת סגורה";$("naText").textContent="המסגרת שלך ("+(unitLabel(myUnit())||"לא נמצאה")+") סגורה כרגע. פנו למנהל המערכת, או פתחו קישור הצטרפות של מסגרת אחרת.";return show(["v-noaccess"]);}
    }
    const h=location.hash.replace("#","");
    if(h&&rasapOnly()&&!roleOk(h)){location.hash="";return;}
    const sm=h.match(/^soldier-(.+)$/);if(sm)sm[1]=decodeURIComponent(sm[1]); // ids can contain "-" or "_" (e.g. commanders added from the app)
    if(sm){if(curSoldier!==sm[1]){curSoldier=sm[1];setTab("tzalam");$("dEditForm").hidden=true;}show(["v-soldier"]);renderDetail();return;}
    curSoldier=null;
    if(h==="units"&&mgr()){show(["v-units"]);renderUnits();return;}
    if(h==="mine"){show(["v-mine"]);renderMine();return;}
    if(h==="attend"){show(["v-attend"]);renderAttend();return;}
    if(h==="sched"){show(["v-sched"]);renderSched();return;}
    if(h==="wear"){show(["v-wear"]);renderWear();return;}
    if(h==="gaps"){show(["v-gaps"]);renderGaps();return;}
    if(h==="reqs"){show(["v-reqs"]);renderReqList();return;}
    if(h==="med"){if(!canSens()){toast("מידע רגיש: רק מ\"מ וסמל");location.hash="";return;}show(["v-med"]);renderMedList();return;}
    if(h==="fit"){show(["v-fit"]);renderFit();return;}
    {const fm=h.match(/^fitp-(.+)$/);if(fm){fpSid=decodeURIComponent(fm[1]);show(["v-fitp"]);renderFitCard();scrollTo({top:0});return;}}
    if(h==="pun"){show(["v-pun"]);renderPun();return;}
    if(h==="mk"){show(["v-mk"]);renderMk();return;}
    if(h==="tasks"){show(["v-tasks"]);renderTasks();return;}
    if(h==="guard"||/^guard-[A-Za-z0-9]+$/.test(h)){show(["v-guard"]);gdOpen(h);return;}
    if(h==="stats"){if(!realAdmin){location.hash="";return;}show(["v-stats"]);renderStats();stSync();return;}
    {const gm=h==="goals"?[0,null]:h.match(/^goal-([A-Za-z0-9]+)$/);if(gm){glOpen=gm[1]||null;show(["v-goals"]);renderGoals();scrollTo({top:0});return;}}
    if(h==="tash"){if(!canSens()){toast("מידע רגיש: רק מ\"מ וסמל");location.hash="";return;}show(["v-tash"]);renderTash();return;}
    if(h==="zreport"){show(["v-zr"]);renderZR();return;}
    if(h==="orbat"){show(["v-orbat"]);renderOrbat();return;}
    if(h==="nmr"||h==="veh"||h==="tank"||h==="cont"){setVk(h);show(["v-nmr"]);renderNmr();return;}
    {const nm=h.match(/^(nmr|veh|tank|cont)-([A-Za-z0-9]+)$/);if(nm){setVk(nm[1]);if(curNmr!==nm[2])niClose();curNmr=nm[2];show(["v-nmrd"]);renderNmrD();return;}}
    if(h==="absent"){show(["v-absent"]);renderAbsent();return;}
    {const am=h==="alerts";if(am!==alertMode){alertMode=am;document.body.classList.toggle("alertmode",am);$("wTitle").textContent=am?"התראות אמל\"ח":"ניהול אמל\"ח";if(am&&bulk.k)setBulk(null);}
     if(am){$("vfMenu").hidden=true;show(["v-weapons"]);renderW();return;}}
    if(h==="verify"){show(["v-verify"]);renderVerify();return;}
    show([h==="soldiers"?"v-soldiers":h==="weapons"?"v-weapons":"v-home"]);
    if(h==="soldiers"){renderS();siCheck();}else if(h==="weapons")renderW();
  }
  // going back returns to where you were on that screen (a soldier's page → back to the list, same spot); going forward starts at the top
  const scrollPos=new Map(),navStack=[location.hash||"#"];
  const getY=()=>window.scrollY||document.documentElement.scrollTop||document.body.scrollTop||0;
  const setY=y=>{window.scrollTo(0,y);if(document.body.scrollTop!==y&&document.body.scrollHeight>document.body.clientHeight)document.body.scrollTop=y;};
  {let t=0;const save=()=>{t=0;scrollPos.set(location.hash||"#",getY());};
    addEventListener("scroll",()=>{if(!t)t=requestAnimationFrame(save);},{passive:true,capture:true});}
  addEventListener("hashchange",e=>{const nh=location.hash||"#";let oh="#";try{oh=new URL(e.oldURL).hash||"#";}catch(_){}
    const back=navStack.length>1&&navStack[navStack.length-2]===nh;
    if(back)navStack.pop();else{navStack.push(nh);if(navStack.length>40)navStack.shift();}
    readJoin();route();
    const y=back?scrollPos.get(nh):0;
    if(y){setY(y);requestAnimationFrame(()=>{setY(y);setTimeout(()=>setY(y),120);});}else setY(0);});
  document.querySelectorAll("[data-go]").forEach(b=>b.onclick=()=>{location.hash=b.dataset.go;});

  /* ---------- join links ---------- */
  // iPhone: an app added to the home screen keeps its own storage, so a link opened in Safari never reached it and people had to paste it.
  // Now, while an invitation is waiting in Safari, the address keeps "?join=…" and the manifest steps aside, so "Add to Home Screen"
  // saves the address with the invitation in it, and the new app opens already holding it.
  const iosSafari=/iP(hone|ad|od)/.test(navigator.userAgent)&&!(navigator.standalone||matchMedia("(display-mode: standalone)").matches);
  function joinKeep(){if(!iosSafari||!pendingJoin)return;
    const q="?join="+pendingJoin.id+"."+pendingJoin.token;
    if(location.search!==q)history.replaceState(null,"",location.pathname+q+location.hash);
    document.querySelectorAll('link[rel="manifest"]').forEach(l=>l.remove());}
  function joinDrop(){if(/[?&]join=/.test(location.search))history.replaceState(null,"",location.pathname+location.hash);}
  function readJoin(){
    const m=location.hash.match(/^#join=([A-Za-z0-9]+)\.([a-f0-9]+)$/)||location.search.match(/[?&]join=([A-Za-z0-9]+)\.([a-f0-9]+)/);
    if(m){pendingJoin={id:m[1],token:m[2]};try{localStorage.setItem("pendingJoin",JSON.stringify(pendingJoin));}catch(_){}
      if(/^#join=/.test(location.hash))history.replaceState(null,"",location.pathname+location.search);}
    else if(!pendingJoin){try{const v=JSON.parse(localStorage.getItem("pendingJoin")||"null");if(v&&v.id&&v.token)pendingJoin=v;}catch(_){}}
    if(pendingJoin&&iosSafari)joinKeep();else joinDrop();
  }
  // a join link pasted by hand: the iPhone home-screen app keeps its own storage, so a link opened in Safari doesn't reach it
  function useJoinText(t){
    const m=String(t||"").match(/join=([A-Za-z0-9]+)\.([a-f0-9]+)/);
    if(!m){showErr("joinErr","זה לא נראה כמו קישור הצטרפות. בקשו מהמפקד את הקישור המלא.");return false;}
    pendingJoin={id:m[1],token:m[2]};try{localStorage.setItem("pendingJoin",JSON.stringify(pendingJoin));}catch(_){}
    showErr("joinErr","");$("joinIn").value="";route();return true;
  }
  $("joinForm").onsubmit=e=>{e.preventDefault();useJoinText($("joinIn").value);};
  $("joinPaste").onclick=async()=>{try{const t=await navigator.clipboard.readText();$("joinIn").value=t;useJoinText(t);}catch(_){$("joinIn").focus();showErr("joinErr","לחצו לחיצה ארוכה בשדה ובחרו \"הדבקה\".");}};
  function clearJoin(){pendingJoin=null;try{localStorage.removeItem("pendingJoin");}catch(_){}joinDrop();}
  const joinLink=(u,tok)=>location.origin+location.pathname+"#join="+u.id+"."+tok;
  readJoin();

  /* ---------- login ---------- */
  const authErr=e=>({"auth/invalid-credential":"מייל או סיסמה לא נכונים.","auth/wrong-password":"מייל או סיסמה לא נכונים.","auth/user-not-found":"לא נמצא משתמש עם המייל הזה.","auth/email-already-in-use":"המייל הזה כבר רשום. נסו להיכנס.","auth/weak-password":"הסיסמה צריכה להיות לפחות 6 תווים.","auth/invalid-email":"כתובת המייל לא תקינה.","auth/popup-closed-by-user":"","auth/operation-not-allowed":"הכניסה עם מייל עוד לא הופעלה. מנהל המערכת צריך להפעיל אותה ב-Firebase: Authentication › Sign-in method › Email/Password.","auth/too-many-requests":"יותר מדי ניסיונות. חכו כמה דקות ונסו שוב.","auth/missing-initial-state":"הכניסה עם Google לא עובדת כאן. היכנסו עם מייל וסיסמה.","auth/unauthorized-domain":"הכתובת של האתר לא מאושרת ב-Firebase. הוסיפו אותה ב-Authentication › Settings › Authorized domains."}[e&&e.code]??"ההתחברות נכשלה. נסו שוב.");
  $("googleBtn").onclick=async()=>{
    const p=new firebase.auth.GoogleAuthProvider();
    try{await auth.signInWithPopup(p);}
    catch(e){if(e.code==="auth/popup-blocked"||e.code==="auth/operation-not-supported-in-this-environment"){try{await auth.signInWithRedirect(p);}catch(e2){showErr("lErr",authErr(e2));}}else showErr("lErr",authErr(e));}
  };
  // email + password: works everywhere, including the iPhone home-screen app where Google sign-in can get stuck
  const isIOSApp=/iP(hone|ad|od)/.test(navigator.userAgent)&&(navigator.standalone||matchMedia("(display-mode: standalone)").matches);
  $("iosNote").hidden=!isIOSApp;
  const mlVals=()=>({e:$("mlEmail").value.trim(),p:$("mlPass").value});
  $("mailForm").onsubmit=async e=>{e.preventDefault();const {e:m,p}=mlVals();showErr("mlErr","");const b=$("mlIn");b.disabled=true;
    try{await auth.signInWithEmailAndPassword(m,p);}catch(err){showErr("mlErr",authErr(err));}b.disabled=false;};
  $("mlNew").onclick=async()=>{const {e:m,p}=mlVals();if(!m||p.length<6)return showErr("mlErr","כתבו מייל וסיסמה של 6 תווים לפחות, ואז לחצו \"משתמש חדש\".");
    showErr("mlErr","");try{await auth.createUserWithEmailAndPassword(m,p);}catch(err){showErr("mlErr",authErr(err));}};
  $("mlForgot").onclick=async()=>{const m=$("mlEmail").value.trim();if(!m){$("mlEmail").focus();return showErr("mlErr","כתבו את המייל ואז לחצו \"שכחתי סיסמה\".");}
    try{await auth.sendPasswordResetEmail(m);showErr("mlErr","נשלח מייל לאיפוס הסיסמה ל-"+m+".");}catch(err){showErr("mlErr",authErr(err));}};
  // the version this phone runs (written at every update) and the newest one on the site
  const APP_VER=(document.querySelector('meta[name="app-ver"]')||{}).content||"";
  async function latestVer(){try{const r=await fetch("index.html?nc="+Date.now(),{cache:"no-store"});const t=await r.text();const m=t.match(/name="app-ver" content="([^"]*)"/);return m?m[1]:"";}catch(_){return "";}}
  const logout=()=>auth.signOut();
  // the developer disconnected this user: sign out once (every device signed in before that moment); signing in again works as usual
  function kickCheck(){try{if(!me||!me.kickAt||!authUser||realAdmin)return false;
      const t=Date.parse(authUser.metadata&&authUser.metadata.lastSignInTime||"")||0;if(!t||me.kickAt<=t)return false;
      auth.signOut();setTimeout(()=>toast("נותקת מהאפליקציה. כדי לחזור, מתחברים עם Google ומצטרפים בקישור הצטרפות."),400);return true;}catch(e){console.warn("kick",e);return false;}}
  $("logout").onclick=logout;$("naOut").onclick=logout;

  /* ---------- master key ---------- */
  async function probeMaster(){
    if(previewing()){isMaster=false;return;}
    if(isAdmin){isMaster=true;return;}
    const k="isMaster:"+uid;
    if(!navigator.onLine){try{isMaster=localStorage.getItem(k)==="1";}catch(_){isMaster=false;}return;}
    try{await fs.collection("unitTokens").limit(1).get({source:"server"});isMaster=true;}
    catch(e){if(e&&e.code==="permission-denied")isMaster=false;else{try{isMaster=localStorage.getItem(k)==="1";}catch(_){isMaster=false;}return;}}
    try{localStorage.setItem(k,isMaster?"1":"0");}catch(_){}
  }
  $("keyForm").onsubmit=async e=>{
    e.preventDefault();
    const k=await sha256($("keyIn").value);
    try{await fs.doc("masters/"+uid).set({key:k,at:Date.now()});}
    catch(err){return showErr("keyErr","הסיסמה שגויה.");}
    await probeMaster();
    if(!isMaster)return showErr("keyErr","הסיסמה שגויה.");
    $("keyIn").value="";showErr("keyErr","");startMgmt();startData();renderAll();route();
  };
  $("masterForm").onsubmit=async e=>{
    e.preventDefault();
    const pw=$("masterIn").value;if(pw.length<8)return showErr("masterErr","לפחות 8 תווים.");
    const k=await sha256(pw);
    if(await write("config/master",{key:k,at:Date.now()},"masterErr")){mkKeep(pw);$("masterIn").value="";showErr("masterErr","נשמר. מי שנכנס עם סיסמה קודמת צריך להזין את החדשה.");renderMk();}
  };
  // the key itself is never stored on the server (only its fingerprint), so it's kept on the admin's own phone to show and copy
  const mkGet=()=>{try{return localStorage.getItem("masterPlain:"+uid)||"";}catch(_){return "";}};
  const mkKeep=pw=>{try{localStorage.setItem("masterPlain:"+uid,pw);}catch(_){}};
  function renderMk(){
    const box=$("mkShow");if(!box)return;box.textContent="";const pw=mkGet();
    if(pw){
      const row=el("div","mkrow");const v=el("code","mkval ltr",pw);
      const cp=el("button","primary sm","העתקה");cp.type="button";
      cp.onclick=async()=>{try{await navigator.clipboard.writeText(pw);cp.textContent="הועתק ✓";}catch(_){const r=document.createRange();r.selectNodeContents(v);const sl=getSelection();sl.removeAllRanges();sl.addRange(r);cp.textContent="סמנו והעתיקו";}setTimeout(()=>{cp.textContent="העתקה";},1800);};
      const wa=el("a","ghost sm mkwa","וואטסאפ");wa.href="https://wa.me/?text="+encodeURIComponent("סיסמת המפתח לאפליקציית כוח האדם: "+pw);wa.target="_blank";wa.rel="noopener";
      row.append(v,cp,wa);box.append(el("span","mini","הסיסמה הנוכחית:"),row);
    }else{
      box.append(el("span","mini","הסיסמה הנוכחית לא שמורה בטלפון הזה. כדי שתופיע כאן עם כפתור העתקה, הזינו אותה פעם אחת:"));
      const row=el("div","mkrow");const i=el("input");i.type="text";i.className="ltr";i.autocomplete="off";i.placeholder="הסיסמה הנוכחית";
      const ok=el("button","ghost sm","שמירה בטלפון");ok.type="button";
      ok.onclick=async()=>{const t=i.value;if(!t)return;
        try{const d=await fs.doc("config/master").get();const k=d.exists&&d.data().key;if(k&&k!==await sha256(t)){toast("זו לא הסיסמה הנוכחית");return;}}catch(_){}
        mkKeep(t);renderMk();};
      row.append(i,ok);box.append(row);
    }
  }

  /* ---------- setup / join ---------- */
  let setupMode="join";
  function openSetup(mode){
    setupMode=mode;
    const ju=$("joinUnit");
    if(mode==="join"){
      const u=unitById(pendingJoin.id);
      $("setupTitle").textContent="הצטרפות למסגרת";
      ju.hidden=false;ju.textContent=u?unitLabel(u):"המסגרת לא נמצאה";
      if(u&&!u.open)ju.textContent+=" (סגורה)";
      $("setupBtn").textContent="הצטרפות";
      $("setupCancel").hidden=!me;
    }else{
      $("setupTitle").textContent=me?"עריכת פרטים":"פרטים אישיים";
      ju.hidden=!(me&&me.unitId);ju.textContent=me&&me.unitId?unitLabel(myUnit()):"";
      $("setupBtn").textContent="שמירת הפרטים";$("setupCancel").hidden=!me;
    }
    if(!$("uName").value)$("uName").value=(me&&me.name)||(authUser&&authUser.displayName)||"";
    if(!$("uPid").value)$("uPid").value=(me&&me.pid)||"";
    if(!$("uTitle").value)$("uTitle").value=(me&&me.title)||"";
    {const w=$("uUnitWrap"),sel=$("uUnit"),on=mode!=="join"&&!!me&&mgr();w.hidden=!on;
     if(on){sel.textContent="";const o=el("option",null,"ללא מסגרת");o.value="";sel.append(o);
       units.slice().sort((a,b)=>unitLabel(a).localeCompare(unitLabel(b),"he")).forEach(u=>{const x=el("option",null,unitLabel(u));x.value=u.id;sel.append(x);});
       sel.value=me.unitId&&unitById(me.unitId)?me.unitId:"";}}
    $("setupBack").textContent=me&&mode!=="join"?"→ חזרה":"→ חזרה להתחברות";
    show(["v-setup"]);
  }
  $("editMe").onclick=()=>{editingMe=true;$("uName").value="";$("uPid").value="";$("uTitle").value="";openSetup("profile");};
  $("setupBack").onclick=()=>{if(me&&setupMode!=="join"){editingMe=false;route();return;}editingMe=false;auth.signOut();};
  $("setupCancel").onclick=()=>{editingMe=false;if(setupMode==="join")clearJoin();route();};
  $("setupForm").onsubmit=async e=>{
    e.preventDefault();
    const base={name:$("uName").value.trim(),pid:$("uPid").value.trim(),title:$("uTitle").value.trim(),email:authUser.email||"",at:Date.now()};
    const btn=e.submitter;if(btn)btn.disabled=true;
    let ok;
    if(setupMode==="join"){
      const u=unitById(pendingJoin.id);
      if(!u){if(btn)btn.disabled=false;return showErr("uErr","הקישור לא תקין או שהמסגרת נמחקה. בקשו קישור חדש.");}
      if(!u.open){if(btn)btn.disabled=false;return showErr("uErr","המסגרת הזו סגורה כרגע.");}
      ok=await write("members/"+uid,Object.assign(base,{unitId:pendingJoin.id,token:pendingJoin.token}),"uErr");
      if(!ok)showErr("uErr","הקישור לא תקף. בקשו מהמפקד את הקישור של המסגרת.");
      else clearJoin();
    }else{
      const upd={name:base.name,pid:base.pid,title:base.title};
      if(me&&mgr()&&!$("uUnitWrap").hidden){const nu=$("uUnit").value;if(nu!==(me.unitId||"")){upd.unitId=nu;upd.token="";linkDone=false;}}
      ok=me?await patch("members/"+uid,upd,"uErr")
           :await write("members/"+uid,Object.assign(base,{unitId:"",token:""}),"uErr");
    }
    if(btn)btn.disabled=false;
    if(ok){editingMe=false;route();}
  };

  /* ---------- home ---------- */
  function setViewSel(v){viewSel=v;try{localStorage.setItem("viewUnit",viewSel);}catch(_){}
    closeCard&&closeCard();lastSigReset();renderAll();try{applyTileOrder();tabsUpdate();tdSig="";renderTileData();}catch(_){}}
  $("viewUnit").onchange=()=>{setViewSel($("viewUnit").value);
    {const du=defUnit();if(du)toast("מעכשיו שינויי סידור יישמרו כברירת מחדל של "+unitLabel(du));else if(devSandbox()){sbT=Date.now();toast("כל המסגרות: מצב ניסיון. שום שינוי לא יישמר באמת");}}};
  function openViewPick(){const vs=$("viewUnit"),cur=curView(),b=sheet("מסגרת מוצגת");
    const pickU=id=>{vs.value=id;closeSheet();vs.onchange();};
    const top=el("div","vptop");
    const mine=me&&me.unitId&&unitById(me.unitId);
    if(mine){const m=el("button","vpbig"+(cur===mine.id?" on":""));m.type="button";m.append(el("b",null,"המסגרת שלי"),el("span",null,unitLabel(mine)));m.onclick=()=>pickU(mine.id);top.append(m);}
    const al=el("button","vpbig"+(cur==="*"?" on":""));al.type="button";al.append(el("b",null,"כל המסגרות"),el("span",null,units.length+" מסגרות"));al.onclick=()=>pickU("*");top.append(al);
    b.append(top);
    const q=el("input");q.type="search";q.placeholder="חיפוש מסגרת…";q.className="vpq";if(units.length>8)b.append(q);
    const box=el("div","vpbox");b.append(box);
    const draw=()=>{box.textContent="";const t=q.value.trim();
      const U=units.filter(u=>!t||unitLabel(u).includes(t));
      // battalion → company → platoons
      const G=new Map();U.forEach(u=>{const p=u.path||{},gk=(p.b||"")+"\u0001"+(p.g||"");if(!G.has(gk))G.set(gk,{p,list:[]});G.get(gk).list.push(u);});
      [...G.values()].sort((a,c)=>pathKey(a.p).localeCompare(pathKey(c.p),"he")).forEach(({p,list})=>{
        const sec=el("div","vpsec");sec.append(el("div","vph",unitText(p,2)||"ללא מסגרת"));
        const C=new Map();list.forEach(u=>{const k=(u.path||{}).p||"";if(!C.has(k))C.set(k,[]);C.get(k).push(u);});
        [...C.entries()].sort((a,c)=>a[0].localeCompare(c[0],"he")).forEach(([pk,L])=>{
          const card=el("div","vpco");const self=L.find(u=>u.depth<=3);
          const hd=el(self?"button":"div","vpcoh"+(self&&cur===self.id?" on":""),pk?lvText("p",pk,L[0].path):"ללא פלוגה");if(self){hd.type="button";hd.onclick=()=>pickU(self.id);}
          card.append(hd);
          const ch=el("div","chips");
          L.filter(u=>u.depth>3).sort((a,c)=>pathKey(a.path).localeCompare(pathKey(c.path),"he")).forEach(u=>{
            const nm=LV.slice(3,u.depth).map(k=>lvText(k,u.path[k],u.path)).join(" · ");
            const c=el("button","chipbtn"+(cur===u.id?" on":""),nm+(me&&u.id===me.unitId?" · שלי":""));c.type="button";c.onclick=()=>pickU(u.id);ch.append(c);});
          if(ch.children.length)card.append(ch);sec.append(card);});
        box.append(sec);});
      if(!U.length)box.append(el("div","mini","לא נמצא."));};
    q.oninput=draw;draw();}
  /* ---------- company level: one row to switch platoons, and the company at a glance ---------- */
  // a platoon's name as its commander above sees it: the platoon alone for a company, company · platoon for a battalion
  const coName=u=>LV.slice(Math.min(3,Math.max(1,(myUnit()||{}).depth||3)),u.depth).map(k=>lvText(k,u.path[k],u.path)).join(" · ");
  let coSegSig="";
  function coSegRender(){const box=$("coSeg");if(!box)return;const on=coLevel();box.hidden=!on;if(!on){coSegSig="";return;}
    const P=coPlatoons(),cur=curView(),sig=cur+"|"+P.map(u=>u.id).join(",");
    {const cu=cur!=="*"&&unitById(cur);$("meUnit").textContent=cu?"מוצג: "+coName(cu)+" · "+unitText(myUnit().path,myUnit().depth).split(" · ").pop():unitLabel(myUnit())+" · כל המחלקות";}
    if(sig!==coSegSig){coSegSig=sig;box.textContent="";
    const row=el("div","coseg-row");
    const chip=(id,t)=>{const c=el("button","chipbtn sm"+(cur===id?" on":""),t);c.type="button";c.onclick=()=>{if(curView()!==id){setViewSel(id);haptic(false);}};row.append(c);};
    chip("*",myUnit().depth===3?"כל הפלוגה":myUnit().depth===2?"כל הגדוד":"הכול");P.forEach(u=>chip(u.id,coName(u)));
    const st=el("button","costat","תמונת מצב");st.type="button";st.prepend(icon("chart"));st.onclick=openCoStats;
    const sc=el("button","cosumcard");sc.type="button";sc.id="coSumCard";sc.onclick=openCoSum;
    const ic=icon("chart");const tx=el("span","csx");tx.append(el("b",null,"סיכום"),el("span","mini",""));sc.append(ic,tx,el("i",null,"›"));
    box.append(row,st,sc);}
    {const sc=$("coSumCard");if(sc){const hl=csHeadline();const m=sc.querySelector(".csx .mini");if(m.textContent!==hl)m.textContent=hl||"מי הכי טובה בכל תחום, ומה כל מחלקה צריכה לשפר";}}}
  // the numbers of the whole company, whatever platoon is on screen right now
  function coWithAll(fn){const keep=viewSel;viewSel="*";try{return fn();}finally{viewSel=keep;}}
  function openCoStats(){const m=myUnit();if(!m)return;const P=coPlatoons();
    const D=coWithAll(()=>{const S=visRO(soldiers),E=visRO(events),Q=visRO(requests),W=visRO(weapons);
      const one=pth=>{const inU=x=>!pth||sameUpTo(x.unit||{},pth,4),s=S.filter(inU);let out=0;s.forEach(x=>{if(awayInfo(x.id))out++;});
        const wr=E.filter(x=>x.kind==="wear"&&x.status!=="done"&&inU(x)).length,tk=E.filter(x=>x.kind==="task"&&!x.done&&inU(x)).length;
        const tl=E.filter(x=>x.kind==="task"&&!x.done&&x.due&&x.due<todayKey()&&inU(x)).length;
        return {n:s.length,out,in:s.length-out,cmd:s.filter(isCmdSoldier).length,rq:Q.filter(r=>isPend(r)&&inU(r)).length,wr,tk,tl,w:W.filter(inU).length,wfree:W.filter(w=>inU(w)&&!w.owner).length};};
      return {all:one(null),rows:P.map(u=>({u,v:one(u.path)}))};});
    const b=sheet("תמונת מצב · "+unitText(m.path,m.depth).split(" · ").pop());
    const big=(v,lbl,cls)=>{const x=el("div","cokpi"+(cls?" "+cls:""));x.append(el("b",null,String(v)),el("span",null,lbl));return x;};
    {const A=D.all,k=el("div","cokpis");k.append(big(A.n,"חיילים ומפקדים"),big(A.in,"בבסיס","ok"),big(A.out,"בחוץ"),big(A.rq,'בקש"צים ממתינים',A.rq?"warn":""),big(A.wr,"בלאי פתוח"),big(A.tk,"משימות פתוחות",A.tl?"bad":""));b.append(k);}
    b.append(el("div","rsnote","לחיצה על מחלקה מעבירה אליה."));
    const mx=Math.max(1,...D.rows.map(r=>r.v.n));
    D.rows.forEach(({u,v})=>{const c=el("button","corow"+(curView()===u.id?" on":""));c.type="button";
      const h=el("div","corh");h.append(el("b",null,coName(u)),el("span","mini",v.n+" · "+v.in+" בבסיס"));
      const bar=el("div","cobar");const f=el("i");f.style.width=(v.n?Math.round(v.in/v.n*100):0)+"%";bar.append(f);bar.style.width=Math.round(v.n/mx*100)+"%";
      const nums=el("div","conums");[[v.out,"בחוץ"],[v.rq,'בקש"צ',v.rq?"warn":""],[v.wr,"בלאי"],[v.tk,"משימות",v.tl?"bad":""],[v.w,'אמל"ח'],[v.wfree,"לא חתום",v.wfree?"warn":""]].forEach(([n,l,cls])=>{const x=el("span",cls||"");x.append(el("b",null,String(n)),document.createTextNode(" "+l));nums.append(x);});
      c.append(h,bar,nums);c.onclick=()=>{closeSheet();setViewSel(u.id);};b.append(c);});
    {const a=el("button","ghost","שליחת תמונת המצב בוואטסאפ");a.type="button";a.onclick=()=>{const L=["*תמונת מצב "+unitText(m.path,m.depth).split(" · ").pop()+"*",waDate(Date.now()),""];
        const ln=(t,v)=>L.push("*"+t+"*: "+v.n+" · בבסיס "+v.in+" · בחוץ "+v.out+(v.rq?' · בקש"צ ממתינים '+v.rq:"")+(v.wr?" · בלאי "+v.wr:"")+(v.tk?" · משימות "+v.tk:""));
        D.rows.forEach(({u,v})=>ln(coName(u),v));L.push("");ln("סה\"כ",D.all);sendWA(L.join("\n"));};b.append(a);}
  }
  /* ---------- סיכום לפורום מוביל: everything the forum asks about, for today or this week, ready to read out or send ---------- */
  let fmPer="day";
  function fmData(p){const R=csRange(p),T=todayKey(),S=visRO(soldiers),E=visRO(events),Q=visRO(requests);
    const inP=x=>(x.date||(x.at?key(new Date(x.at)):""))>=R.from,atP=x=>(x.at||0)>=R.ms;
    const out=new Map();let nOut=0;S.forEach(s=>{const a=awayInfo(s.id);if(a){nOut++;out.set(a.tag,(out.get(a.tag)||[]).concat(s));}});
    const med=E.filter(x=>x.kind==="med"),inc=E.filter(x=>x.kind==="inc");
    const safe=inc.filter(x=>x.cat==="safe"||x.cat==="safety"),disc=inc.filter(x=>!(x.cat==="safe"||x.cat==="safety"));
    const veh=["tank","nmr","veh"].map(k=>{const L=kindEv(k);return {k,n:L.length,f:L.reduce((s,x)=>s+openFaults(x).length,0),down:L.filter(x=>openFaults(x).length).map(x=>x.num)};}).filter(v=>v.n);
    const tsN=(()=>{try{return S.filter(s=>!isCmdSoldier(s)&&tsHas(s).note).length;}catch(_){return 0;}})();
    return {n:S.length,cmd:S.filter(isCmdSoldier).length,nOut,out:[...out.entries()].sort((a,b)=>b[1].length-a[1].length),
      medOut:S.filter(s=>{const a=awayInfo(s.id);return a&&a.tag==="רפואה";}).length,medPend:med.filter(x=>isPend(x)).length,medNew:med.filter(atP).length,
      rqPend:Q.filter(isPend).length,rqOk:Q.filter(r=>r.status==="approved"&&(r.decidedAt||r.at||0)>=R.ms).length,rqNo:Q.filter(r=>r.status==="rejected"&&(r.decidedAt||r.at||0)>=R.ms).length,
      rqOutToday:Q.filter(r=>r.status==="approved"&&r.from<=T&&(r.to||r.from)>=T).length,
      safeN:safe.filter(inP).length,safeOpen:safe.filter(x=>x.status==="open"||!x.status).length,safeHigh:safe.filter(x=>inP(x)&&x.sev==="high").length,safeMabat:safe.filter(x=>inP(x)&&x.mabat).length,
      discN:disc.filter(inP).length,discOpen:disc.filter(x=>x.status==="open"||!x.status).length,pun:E.filter(x=>x.kind==="pun"&&inP(x)).length,
      tsN,veh,wear:E.filter(x=>x.kind==="wear"&&x.status!=="done").length};}
  const VEH_N={tank:"טנקים",nmr:'נמ"רים',veh:"רכבים"};
  function fmLines(d){const L=[];
    L.push(["כוח אדם",[d.n+" סה\"כ · "+(d.n-d.nOut)+" בבסיס · "+d.nOut+" בחוץ"].concat(d.out.map(([t,s])=>t+": "+s.length+" ("+s.map(x=>cleanName(x.name)).join(", ")+")"))]);
    d.veh.forEach(v=>L.push([VEH_N[v.k]||v.k,[v.n+" סה\"כ · "+(v.n-v.down.length)+" כשירים"+(v.f?" · "+v.f+" תקלות פתוחות":"")].concat(v.down.length?["לא כשירים: "+v.down.join(", ")]:[])]));
    L.push(["רפואה",[d.medOut+" בגימלים / ברפואה"+(d.medPend?" · "+d.medPend+" פניות ממתינות":"")+(d.medNew?" · "+d.medNew+" פניות חדשות":"")]]);
    L.push(['ת"ש',[d.tsN?d.tsN+" חיילים עם ת\"ש":"אין חיילים עם ת\"ש"]]);
    L.push(['בקש"צים',[d.rqOutToday+" בחוץ היום · "+d.rqPend+" ממתינים"+(d.rqOk?" · "+d.rqOk+" אושרו":"")+(d.rqNo?" · "+d.rqNo+" נדחו":"")]]);
    L.push(["בטיחות",[d.safeN+" אירועים"+(d.safeHigh?" · "+d.safeHigh+" חמורים":"")+(d.safeMabat?" · "+d.safeMabat+" לדיווח במבט":"")+(d.safeOpen?" · "+d.safeOpen+" פתוחים":"")]]);
    L.push(["משמעת",[d.discN+" אירועים"+(d.discOpen?" · "+d.discOpen+" פתוחים":"")+(d.pun?" · "+d.pun+" מענים":"")]]);
    if(d.wear)L.push(["בלאי",[d.wear+" פתוח"]]);
    return L;}
  // the way in, on the home screen above the cards: the forum summary, and for a מ"מ the company's picture (read only)
  function fmBtnRender(){const G=$("homeTiles");if(!G)return;let r=$("fmRow");
    const on=!!me&&!rasapOnly();if(!on){if(r)r.remove();return;}
    if(!r){r=el("div","fmrow");r.id="fmRow";
      const f=el("button","fmbtn");f.type="button";f.append(icon("chart"),el("span",null,"סיכום לפורום מוביל"));f.onclick=fmOpen;r.append(f);
      const s=el("button","fmbtn");s.type="button";s.id="fmCoBtn";s.append(icon("chart"),el("span",null,"תמונת מצב הפלוגה"));s.onclick=coSnapOpen;r.append(s);}
    const cs=$("chkBox");(cs&&cs.parentNode===G.parentNode?cs:G).before(r);
    const ms=$("fmCoBtn");if(ms)ms.hidden=!mmSnapOk();}
  // a מ"מ sees the other platoons of his company as numbers only (no names, no editing): the server counts them
  const mmSnapOk=()=>!!me&&!mgr()&&/^מ["״'׳]?מ$/.test(String(me.title||"").trim())&&((myUnit()||{}).depth||0)>=4&&!previewing();
  async function coSnapOpen(){const b=sheet("תמונת מצב הפלוגה");const st=el("div","mini","טוען…");b.append(st);
    try{const t=await auth.currentUser.getIdToken();
      const r=await fetch("https://us-central1-soldier-management-76628.cloudfunctions.net/coSnapshot",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+t},body:"{}"});
      if(!r.ok)throw new Error("http "+r.status);const D=await r.json();st.remove();
      b.append(el("div","rsnote","צפייה בלבד: מספרים של כל מחלקה בפלוגה, בלי שמות ובלי אפשרות לערוך."));
      const big=(v,lbl,cls)=>{const x=el("div","cokpi"+(cls?" "+cls:""));x.append(el("b",null,String(v)),el("span",null,lbl));return x;};
      {const A=D.all,k=el("div","cokpis");k.append(big(A.n,"חיילים ומפקדים"),big(A.in,"בבסיס","ok"),big(A.out,"בחוץ"),big(A.rq,'בקש"צים ממתינים',A.rq?"warn":""),big(A.wr,"בלאי פתוח"),big(A.tk,"משימות פתוחות"));b.append(k);}
      const mx=Math.max(1,...D.rows.map(r=>r.n));
      D.rows.forEach(v=>{const c=el("div","corow"+(v.mine?" on":""));const h=el("div","corh");h.append(el("b",null,v.name+(v.mine?" (שלי)":"")),el("span","mini",v.n+" · "+v.in+" בבסיס"));
        const bar=el("div","cobar");const f=el("i");f.style.width=(v.n?Math.round(v.in/v.n*100):0)+"%";bar.append(f);bar.style.width=Math.round(v.n/mx*100)+"%";
        const nums=el("div","conums");[[v.out,"בחוץ"],[v.rq,'בקש"צ',v.rq?"warn":""],[v.wr,"בלאי"],[v.tk,"משימות",v.tl?"bad":""]].forEach(([n,l,cls])=>{const x=el("span",cls||"");x.append(el("b",null,String(n)),el("i",null,l));nums.append(x);});
        c.append(h,bar,nums);b.append(c);});
      b.append(el("div","mini","עודכן "+new Date().toLocaleTimeString("he-IL",{hour:"2-digit",minute:"2-digit"})));}
    catch(e){console.warn("cosnap",e);st.textContent="לא הצלחתי לטעון את תמונת המצב. נסו שוב בעוד רגע.";}}
  /* ---------- משוב אחרי פעילות: mentoring of commanders (מ"כים, מט"קים): after each drill or duty, stars, 2 שימור, 2 שיפור ---------- */
  const cfbEv=sid=>visRO(events).filter(x=>x.kind==="cfb"&&(!sid||x.soldierId===sid)).sort((a,b)=>(b.date||"").localeCompare(a.date||"")||(b.at||0)-(a.at||0));
  function cfbRender(s){let box=$("dCfbBox");const on=isCmdSoldier(s)&&!rasapOnly()&&canWrite();
    if(!on){if(box)box.remove();return;}
    if(!box){box=el("div","notebox cfbbox");box.id="dCfbBox";$("dNoteBox").after(box);}
    box.textContent="";const L=cfbEv(s.id);
    const hd=el("div","nbhead");hd.append(icon("chart","secico"),el("b",null,"משוב אחרי פעילות"),el("span","seccnt",L.length?String(L.length):""));
    const ad=el("button","ghost sm secadd","+ משוב");ad.type="button";ad.onclick=()=>cfbOpen(s,null);hd.append(ad);box.append(hd);
    if(L.length){const avg=L.filter(x=>x.stars).reduce((p,x,i,A)=>p+x.stars/A.length,0);if(avg)box.append(el("div","mini","ממוצע ★ "+avg.toFixed(1)+" ב־"+L.filter(x=>x.stars).length+" משובים"));}
    const ul=el("ul","notelist");
    L.slice(0,12).forEach(x=>{const li=el("li","cfbit tap");const t=el("div","nltext");
      t.append(el("b",null,(x.act||"פעילות")+" · "+shortD(x.date||todayKey())+(x.stars?" · ★"+x.stars:"")));
      (x.keep||[]).forEach(v=>t.append(el("div","mini","👍 "+v)));(x.improve||[]).forEach(v=>t.append(el("div","mini","🔧 "+v)));
      if(x.note)t.append(el("div","mini",x.note));if(x.byName)t.append(el("div","nlmeta",'נכתב ע"י '+x.byName));
      li.append(t);li.onclick=()=>cfbOpen(s,x);ul.append(li);});
    if(!L.length)ul.append(el("li","mini","עוד אין משובים. אחרי תרגיל, שמירה או משימה כותבים כאן 2 שימור ו־2 שיפור."));
    box.append(ul);}
  function cfbOpen(s,cur){cur=cur||{};const id=cur.id||("cfb-"+newId()),b=sheet("משוב · "+cleanName(s.name));
    const recent=[...new Set(cfbEv().map(x=>x.act).filter(Boolean))].slice(0,12);
    const La=el("label","f","הפעילות");const act=el("input");act.type="text";act.maxLength=60;act.placeholder="לדוגמה: תרגיל כיתה, שמירה, מסע";act.value=cur.act||"";act.setAttribute("list","cfbActs");La.append(act);
    const dl=el("datalist");dl.id="cfbActs";recent.forEach(v=>{const o=el("option");o.value=v;dl.append(o);});
    const Ld=el("label","f","תאריך");const dt=el("input");dt.type="date";dt.value=cur.date||todayKey();Ld.append(dt);
    let stars=cur.stars||0;const st=el("div","mkstars");const sd=()=>[...st.children].forEach((x,i)=>{x.classList.toggle("on",i<stars);x.textContent=i<stars?"★":"☆";});
    for(let i=1;i<=5;i++){const x=el("button",null,"☆");x.type="button";x.setAttribute("aria-label",i+" כוכבים");x.onclick=()=>{stars=stars===i?0:i;sd();try{haptic(true);}catch(_){}};st.append(x);}sd();
    const sw=el("div","mkcat");const sh=el("div","mkch");sh.append(el("b",null,"ציון כללי"),st);sw.append(sh);
    const two=(t,ph,vals)=>{const w=el("div","mk2");w.append(el("b",null,t));const I=[0,1].map(i=>{const x=el("input");x.type="text";x.maxLength=160;x.placeholder=ph+" "+(i+1);x.value=(vals||[])[i]||"";w.append(x);return x;});return [w,I];};
    const [kw,kI]=two("2 שימור","מה לשמר",cur.keep),[iw,iI]=two("2 שיפור","מה לשפר",cur.improve);
    const Ln=el("label","f","הערה (לא חובה)");const nt=el("textarea");nt.maxLength=400;nt.rows=2;nt.value=cur.note||"";Ln.append(nt);
    const er=el("p","err");er.hidden=true;const sv=el("button","primary","שמירה");sv.type="button";
    sv.onclick=async()=>{const keep=kI.map(x=>x.value.trim()).filter(Boolean),improve=iI.map(x=>x.value.trim()).filter(Boolean);
      if(!act.value.trim()){er.hidden=false;er.textContent="כתבו מה הייתה הפעילות.";try{fieldShake(act);}catch(_){}return;}
      if(!stars&&!keep.length&&!improve.length){er.hidden=false;er.textContent="תנו ציון או כתבו לפחות שימור או שיפור אחד.";return;}
      sv.disabled=true;const ok=await write("events/"+id,{kind:"cfb",soldierId:s.id,unit:Object.assign({},s.unit),act:act.value.trim(),date:dt.value||todayKey(),stars,keep,improve,note:nt.value.trim(),by:cur.by||uid,byName:cur.byName||(me&&me.name)||"",at:cur.at||Date.now(),editAt:cur.at?Date.now():0});
      sv.disabled=false;if(ok){closeSheet();toast("המשוב נשמר");try{cfbRender(s);}catch(_){}}};
    b.append(La,dl,Ld,sw,kw,iw,Ln,er,sv);
    if(cur.id)b.append(delBtn(async()=>{if(await remove("events/"+cur.id)){closeSheet();try{cfbRender(s);}catch(_){}}},"🗑 מחיקת המשוב"));}
  function fmOpen(){const b=sheet("סיכום לפורום מוביל");
    const seg=el("div","hsseg");seg.style.gridTemplateColumns="1fr 1fr";const body=el("div");
    const draw=()=>{[...seg.children].forEach(x=>x.classList.toggle("on",x.dataset.p===fmPer));body.textContent="";
      const d=fmData(fmPer);body.append(el("div","mini",(viewName()||"")+" · "+(fmPer==="day"?"היום, "+fmtG(todayKey()):"השבוע מיום ראשון")));
      fmLines(d).forEach(([t,ls])=>{const c=el("div","fmsec");c.append(el("b",null,t));ls.forEach((x,i)=>c.append(el(i?"div":"span",i?"mini":"fmmain",x)));body.append(c);});};
    [["day","סיכום יומי"],["week","סיכום שבועי"]].forEach(([k,t])=>{const x=el("button",null,t);x.type="button";x.dataset.p=k;x.onclick=()=>{fmPer=k;draw();};seg.append(x);});
    const wa=el("button","ghost","שליחה בוואטסאפ");wa.type="button";
    wa.onclick=()=>{const d=fmData(fmPer),L=["*"+(fmPer==="day"?"סיכום יומי":"סיכום שבועי")+" לפורום מוביל"+(viewName()?" – "+viewName():"")+"*",waDate(Date.now()),""];
      fmLines(d).forEach(([t,ls])=>{L.push("*"+t+"*");ls.forEach(x=>L.push(x));L.push("");});sendWA(L.join("\n").trim());};
    b.append(seg,body,wa);draw();}
  /* ---------- company summary (מ"פ): which platoon is best at what, and what each one needs to improve ---------- */
  const CS_PER={day:"היום",week:"השבוע",month:"30 יום"};
  let csPer="week",csCache={k:"",v:null};
  function csRange(p){const t=todayKey(),d=new Date();d.setHours(0,0,0,0);
    if(p==="day")return {from:t,ms:d.getTime()};
    if(p==="week"){d.setDate(d.getDate()-d.getDay());return {from:key(d),ms:d.getTime()};}
    d.setDate(d.getDate()-29);return {from:key(d),ms:d.getTime()};}
  function csData(p){const ck=p+"|"+dataVer+"|"+todayKey()+"|"+(myUnit()||{}).id;if(csCache.k===ck)return csCache.v;
    const P=csUnits(),R=csRange(p),T=todayKey();
    const v=coWithAll(()=>{const S=visRO(soldiers),E=visRO(events),Q=visRO(requests),W=visRO(weapons);
      const rows=P.map(u=>{const inU=x=>sameUpTo(x.unit||{},u.path,u.depth),s=S.filter(inU),sol=s.filter(x=>!isCmdSoldier(x));
        const tk=E.filter(x=>x.kind==="task"&&inU(x));
        const done=tk.filter(x=>x.done&&(x.doneAt||0)>=R.ms).length,late=tk.filter(x=>!x.done&&x.due&&x.due<T).length;
        const dueOpen=tk.filter(x=>!x.done&&x.due&&x.due>=R.from&&x.due<=T).length,open=tk.filter(x=>!x.done).length;
        const goals=E.filter(x=>x.kind==="goal"&&inU(x)).map(g=>{const who=Array.isArray(g.for)&&g.for.length?s.filter(z=>g.for.includes(z.id)):sol;const ok=g.ok||{};return who.length?who.filter(z=>ok[z.id]).length/who.length:null;}).filter(x=>x!=null);
        let out=0;s.forEach(x=>{if(awayInfo(x.id))out++;});
        const rqSlow=Q.filter(r=>isPend(r)&&inU(r)&&Date.now()-(r.at||Date.now())>864e5).length;
        const inc=E.filter(x=>x.kind==="inc"&&inU(x)&&(x.date||"")>=R.from);
        return {u,name:u.label||coName(u),n:s.length,sol:sol.length,out,
          tDone:done,tLate:late,tDue:dueOpen,tOpen:open,tAll:tk.length,tRate:done+late+dueOpen?done/(done+late+dueOpen):null,
          goal:goals.length?goals.reduce((a,b)=>a+b,0)/goals.length:null,
          rqSlow,wear:E.filter(x=>x.kind==="wear"&&x.status!=="done"&&inU(x)).length,wearDone:E.filter(x=>x.kind==="wear"&&x.status==="done"&&(x.doneAt||0)>=R.ms&&inU(x)).length,
          gaps:s.filter(x=>sNotes(x).length).length,disc:inc.filter(x=>x.cat!=="safe"&&x.cat!=="safety").length,safe:inc.filter(x=>x.cat==="safe"||x.cat==="safety").length,
          pun:E.filter(x=>x.kind==="pun"&&inU(x)&&(x.date||"")>=R.from).length,
          wFree:W.filter(w=>inU(w)&&!w.owner).length,info:sol.length?sol.filter(x=>String(x.phone||"").trim()).length/sol.length:null,fit:{}};});
      // fitness: per test type, every soldier's latest result in the last 60 days, averaged per platoon
      {const lim=new Date();lim.setDate(lim.getDate()-60);const lk=key(lim),acts=fitActs();
        const F=fitEv().filter(x=>(x.date||"")>=lk).sort((a,b)=>(a.date||"").localeCompare(b.date||""));
        rows.forEach(r=>{const inU=x=>sameUpTo(x.unit||{},r.u.path,r.u.depth),best={};
          F.filter(inU).forEach(x=>{const t=x.mtype||acts.get(x.act)||"count";for(const sid in (x.results||{})){const val=parseFit(x.results[sid],t);if(val==null)continue;(best[x.act]=best[x.act]||{t,m:{}}).m[sid]=val;}});
          for(const a in best){const vals=Object.values(best[a].m);if(vals.length>=3)r.fit[a]={t:best[a].t,avg:vals.reduce((p,c)=>p+c,0)/vals.length,n:vals.length};}});}
      return rows;});
    // fitness score: for each test at least two platoons did, 1 = best platoon, 0 = weakest; averaged
    const acts={};v.forEach(r=>{for(const a in r.fit)(acts[a]=acts[a]||[]).push(r);});
    v.forEach(r=>{r.fitScore=null;r.fitWorst=[];r.fitBest=[];});
    for(const a in acts){const L=acts[a];if(L.length<2)continue;const t=L[0].fit[a].t,low=t==="time",vals=L.map(r=>r.fit[a].avg),hi=Math.max(...vals),lo=Math.min(...vals);
      L.forEach(r=>{const x=r.fit[a].avg,sc=hi===lo?1:(low?(hi-x):(x-lo))/(hi-lo);(r._fs=r._fs||[]).push(sc);if(hi!==lo&&sc===0)r.fitWorst.push(a);if(hi!==lo&&sc===1)r.fitBest.push(a);});}
    v.forEach(r=>{if(r._fs&&r._fs.length)r.fitScore=r._fs.reduce((a,b)=>a+b,0)/r._fs.length;delete r._fs;});
    csCache={k:ck,v};return v;}
  // what each platoon should improve: its weakest spots against the others, and anything that is simply undone
  // a battalion commander compares companies; a company commander compares platoons
  const csBn=()=>(myUnit()||{}).depth<=2;
  function csUnits(){const P=coPlatoons();if(!csBn())return P;const G=new Map();
    P.forEach(u=>{const k=u.path.p||"";if(G.has(k))return;const path={};LV.slice(0,3).forEach(l=>{if(u.path[l])path[l]=u.path[l];});
      const real=units.find(x=>x.depth===3&&sameUpTo(x.path,path,3));G.set(k,{id:real?real.id:"",path,depth:3,label:k?lvText("p",k,path):"ללא פלוגה"});});
    return [...G.values()].sort((a,b)=>a.label.localeCompare(b.label,"he",{numeric:true}));}
  function csWeak(r,all){const W=[],n=all.length,worst=(f,lowBad)=>{const L=all.map(f).filter(x=>x!=null);if(L.length<2)return false;const x=f(r);if(x==null)return false;const m=lowBad?Math.min(...L):Math.max(...L);return x===m&&Math.min(...L)!==Math.max(...L);};
    if(r.tLate)W.push(r.tLate+(r.tLate===1?" משימה באיחור":" משימות באיחור"));
    else if(n>1&&worst(x=>x.tRate,true))W.push("הכי מעט משימות שבוצעו");
    if(n>1&&worst(x=>x.fitScore,true))W.push("הכי חלשה בכושר"+(r.fitWorst.length?" ("+r.fitWorst.slice(0,2).join(", ")+")":""));
    else if(r.fitWorst.length)W.push("חלשה ב"+r.fitWorst.slice(0,2).join(", "));
    if(r.goal!=null&&r.goal<.5)W.push("השלימה רק "+Math.round(r.goal*100)+"% מההישגים הנדרשים");
    else if(n>1&&worst(x=>x.goal,true))W.push("הכי נמוכה בהישגים הנדרשים ("+Math.round(r.goal*100)+"%)");
    if(r.rqSlow&&!csBn())W.push(r.rqSlow+' בקש"צים מחכים יותר מיממה');
    if(r.disc&&worst(x=>x.disc,false))W.push(r.disc+" אירועי משמעת");
    if(r.safe)W.push(r.safe+(r.safe===1?" אירוע בטיחות":" אירועי בטיחות"));
    if(!csBn()){
      if(r.gaps&&worst(x=>x.gaps,false))W.push(r.gaps+" חיילים עם פערים פתוחים");
      if(r.wear&&worst(x=>x.wear,false))W.push(r.wear+" בלאי פתוח");
      if(r.wFree)W.push(r.wFree+' פריטי אמל"ח לא חתומים');
      if(r.info!=null&&r.info<.8)W.push("פרטים אישיים מלאים רק ל־"+Math.round(r.info*100)+"%");}
    return W;}
  function csAwards(V){const A=[],nm=L=>L.map(r=>r.name).join(", "),
    top=(f,hi,min)=>{const L=V.filter(r=>f(r)!=null&&(min==null||f(r)>=min));if(L.length<2)return null;const b=hi?Math.max(...L.map(f)):Math.min(...L.map(f));if(Math.max(...L.map(f))===Math.min(...L.map(f)))return null;return L.filter(r=>f(r)===b);};
    {const b=top(r=>r.fitScore,true);if(b)A.push(["fit","הכי טובה בכושר",nm(b),b[0].fitBest.length?"מובילה ב"+b[0].fitBest.slice(0,3).join(", "):""]);}
    {const all=V.filter(r=>r.tAll&&!r.tLate&&!r.tDue&&r.tDone);if(all.length)A.push(["tasks","ביצעה את כל המשימות",nm(all),""]);
      else{const b=top(r=>r.tRate,true);if(b)A.push(["tasks","הכי טובה בביצוע משימות",nm(b),Math.round(b[0].tRate*100)+"% בוצעו"]);}
      const bad=V.filter(r=>r.tLate||r.tDue);if(bad.length)A.push(["late","לא השלימה את כל המשימות",nm(bad),bad.map(r=>r.name+": "+(r.tLate+r.tDue)).join(" · ")]);}
    {const b=top(r=>r.goal,true);if(b)A.push(["goal","הכי מתקדמת בהישגים הנדרשים",nm(b),Math.round(b[0].goal*100)+"% הושלם"]);}
    if(!csBn()){const b=V.filter(r=>r.n&&!r.gaps);if(b.length&&b.length<V.length)A.push(["gaps","בלי פערים פתוחים",nm(b),""]);}
    {const b=V.filter(r=>r.n&&!r.disc&&!r.safe);if(b.length&&b.length<V.length)A.push(["disc","בלי אירועי משמעת ובטיחות",nm(b),""]);}
    if(!csBn()){const b=top(r=>r.wearDone,true,1);if(b)A.push(["wear","טיפלה בהכי הרבה בלאי",nm(b),b[0].wearDone+" פריטים"]);}
    return A;}
  function csHeadline(){try{const V=csData("week");if(V.length<2)return "";const w=V.map(r=>[r,csWeak(r,V)]).filter(x=>x[1].length).sort((a,b)=>b[1].length-a[1].length)[0];
      return w?w[0].name+" צריכה לשפר: "+w[1].slice(0,2).join(" · "):"כל המחלקות עומדות במשימות השבוע";}catch(_){return "";}}
  function openCoSum(){const b=sheet(csBn()?"סיכום הגדוד":"סיכום הפלוגה");b.classList.add("cosumsheet");
    const seg=el("div","cs-seg");const body=el("div","cs-body");b.append(seg,body);
    const draw=()=>{seg.textContent="";Object.keys(CS_PER).forEach(k=>{const c=el("button","chipbtn sm"+(csPer===k?" on":""),CS_PER[k]);c.type="button";c.onclick=()=>{csPer=k;draw();};seg.append(c);});
      body.textContent="";const V=csData(csPer);
      if(!V.length){body.append(el("div","rsnote","אין עדיין מחלקות בפלוגה."));return;}
      // 1. who needs to improve, and in what
      body.append(el("div","cs-h",csBn()?"מה כל פלוגה צריכה לשפר":"מה כל מחלקה צריכה לשפר"));
      V.map(r=>[r,csWeak(r,V)]).sort((a,b)=>b[1].length-a[1].length).forEach(([r,L])=>{const c=el("button","cs-pl"+(L.length?"":" ok"));c.type="button";
        const h=el("div","cs-plh");h.append(el("b",null,r.name),el("span","mini",L.length?L.length+(L.length===1?" נושא":" נושאים"):"אין מה לשפר כרגע"));c.append(h);
        if(L.length){const ul=el("ul");L.forEach(t=>ul.append(el("li",null,t)));c.append(ul);}
        c.onclick=()=>{if(!r.u.id)return;closeSheet();setViewSel(r.u.id);};body.append(c);});
      // 2. who is best at what
      const A=csAwards(V);if(A.length){body.append(el("div","cs-h","מצטיינות "+CS_PER[csPer]));const g=el("div","cs-aw");
        A.forEach(([k,t,who,sub])=>{const x=el("div","cs-a"+(k==="late"?" bad":""));x.append(el("span",null,t),el("b",null,who));if(sub)x.append(el("span","mini",sub));g.append(x);});body.append(g);}
      // 3. the numbers side by side
      body.append(el("div","cs-h","השוואה בין המחלקות"));
      const bars=(title,f,fmt,goodHigh)=>{const L=V.map(r=>[r,f(r)]).filter(x=>x[1]!=null);if(!L.length)return;const mx=Math.max(...L.map(x=>x[1]),goodHigh===null?1:0)||1;
        const box=el("div","cs-cmp");box.append(el("b",null,title));
        const best=goodHigh==null?null:(goodHigh?Math.max(...L.map(x=>x[1])):Math.min(...L.map(x=>x[1])));
        L.forEach(([r,x])=>{const row=el("div","cs-r"+(best!=null&&x===best&&L.length>1?" top":""));const bar=el("i");bar.style.width=Math.max(2,Math.round(x/mx*100))+"%";
          const tr=el("span","cs-tr");tr.append(bar);row.append(el("span","cs-n",r.name),tr,el("span","cs-v",fmt(x)));box.append(row);});body.append(box);};
      bars("משימות שבוצעו "+CS_PER[csPer],r=>r.tAll?r.tDone:null,x=>String(x),true);
      bars("משימות באיחור",r=>r.tAll?r.tLate:null,x=>String(x),false);
      bars("כושר (ציון יחסי)",r=>r.fitScore,x=>Math.round(x*100)+"",true);
      bars("הישגים נדרשים",r=>r.goal,x=>Math.round(x*100)+"%",true);
      bars("בבסיס עכשיו",r=>r.n?(r.n-r.out)/r.n:null,x=>Math.round(x*100)+"%",null);
      if(!csBn()){bars("חיילים עם פערים",r=>r.n?r.gaps:null,x=>String(x),false);
      bars("בלאי פתוח",r=>r.n?r.wear:null,x=>String(x),false);}
      bars("אירועי משמעת "+CS_PER[csPer],r=>r.n?r.disc:null,x=>String(x),false);
      if(!csBn())bars("פרטים אישיים מלאים",r=>r.info,x=>Math.round(x*100)+"%",true);
      // fitness per test
      {const acts={};V.forEach(r=>{for(const a in r.fit)(acts[a]=acts[a]||[]).push(r);});
        Object.keys(acts).filter(a=>acts[a].length>1).forEach(a=>{const t=acts[a][0].fit[a].t;bars(a+(t==="time"?" (זמן ממוצע, פחות = טוב)":t==="pass"?" (עברו)":" (ממוצע)"),r=>r.fit[a]?r.fit[a].avg:null,x=>t==="pass"?Math.round(x*100)+"%":fmtFit(x,t),t!=="time");});}
      body.append(el("div","rsnote","כושר: לפי התוצאה האחרונה של כל חייל ב־60 הימים האחרונים, רק במבדקים שלפחות שתי מחלקות עשו. לחיצה על מחלקה מעבירה אליה."));
      const wa=el("button","ghost","שליחת הסיכום בוואטסאפ");wa.type="button";wa.onclick=()=>{const m=myUnit(),L=["*סיכום "+unitText(m.path,m.depth).split(" · ").pop()+" · "+CS_PER[csPer]+"*",waDate(Date.now()),""];
        A.forEach(([k,t,who,sub])=>L.push("*"+t+":* "+who+(sub?" ("+sub+")":"")));if(A.length)L.push("");
        L.push("*מה צריך לשפר*");V.forEach(r=>{const w=csWeak(r,V);L.push("• "+r.name+": "+(w.length?w.join(" · "):"אין"));});sendWA(L.join("\n"));};
      body.append(wa);};
    draw();}
  // רס"פ: the app shows only בלאי and פערים (and the platoon switch, to pick whose)
  const RASAP_OK=["wear","gaps"];
  const rasapOnly0=()=>!mgr()&&!!me&&/רס["״'׳]?פ/.test(String(me.title||""));
  // מדא"גית: only the fitness of the whole company
  const madaOnly=()=>!mgr()&&!!me&&/מדא["״'׳]?גית/.test(String(me.title||""));
  // חופ"ל/ת: the company's medical, and who is out (home, גימלים)
  const chopOnly=()=>!mgr()&&!!me&&/חופ["״'׳]?ל/.test(String(me.title||""));
  const rasapOnly=()=>rasapOnly0()||madaOnly()||chopOnly();
  const roleOk=h=>madaOnly()?(h==="fit"||/^fitp-/.test(h)):chopOnly()?(h==="med"||h==="absent"):RASAP_OK.includes(h);
  function rasapApply(){const on=rasapOnly();document.body.classList.toggle("rasap",on);document.body.classList.toggle("noweap",noWeapEdit());
    document.querySelectorAll("#homeTiles > .tile").forEach(t=>t.classList.toggle("rsphide",on&&!roleOk((t.getAttribute("href")||"").slice(1))));}
  // a squad (כיתה) only makes sense for a soldier or a squad commander; every other role has no squad
  const sqNeeded=r=>{const t=String(r||"").trim();return !t||/^(חייל|מ["״׳']?כ)$/.test(t);};
  function sqSync(roleId,sqId){const r=$(roleId),s=$(sqId);if(!r||!s)return;const w=s.closest("label");if(w)w.hidden=!sqNeeded(r.value);}
  ["sRole:sSquad","deRole:deSquad"].forEach(p=>{const [r,s]=p.split(":");const e=document.getElementById(r);if(e)e.addEventListener("change",()=>sqSync(r,s));});
  function a11yName(root){try{(root.querySelectorAll?root:document).querySelectorAll("input:not([type=hidden]):not([aria-label]),textarea:not([aria-label]),select:not([aria-label])").forEach(x=>{
      if(x.closest("label")||(x.id&&document.querySelector('label[for="'+x.id+'"]'))||x.getAttribute("aria-labelledby"))return;
      const t=x.placeholder||x.title||(x.type==="date"?"תאריך":x.type==="time"?"שעה":x.type==="search"?"חיפוש":"");if(t)x.setAttribute("aria-label",t);});}catch(_){}}
  a11yName(document);
  {let q=0;new MutationObserver(()=>{if(q)return;q=requestAnimationFrame(()=>{q=0;a11yName(document);});}).observe(document.body,{childList:true,subtree:true});}
  function renderMe(){
    if(asUser)try{asUserBanner();}catch(_){}
    if(!me&&!mgr())return;
    HIDEABLE.forEach(([k,,t,c])=>{const sh=tileShown(k);$(t).hidden=!sh;$(c).checked=sh;});
    applyTileOrder();
    $("meName").textContent=(me&&me.name)||"משתמש";$("meId").textContent=(me&&me.pid)||"—";
    const badge=isAdmin?"מנהל":isMaster?"מפתח":(me&&me.title)||"";
    $("meRole").hidden=!badge;$("meRole").textContent=badge;
    $("meUnit").textContent=memberOk()?unitLabel(myUnit()):(mgr()?"גישה לכל המסגרות":"");
    $("openUnits").hidden=!mgr();
    try{coSegRender();rasapApply();}catch(e){console.warn(e);}
    const vw=$("viewWrap"),vs=$("viewUnit");vw.hidden=!mgr();
    if(mgr()&&document.activeElement!==vs){
      vs.textContent="";const cur=curView();
      const oa=el("option",null,"כל המסגרות");oa.value="*";vs.append(oa);
      units.slice().sort((a,b)=>pathKey(a.path).localeCompare(pathKey(b.path),"he")).forEach(u=>{
        const o=el("option",null,unitLabel(u)+(me&&u.id===me.unitId?" (שלי)":""));o.value=u.id;vs.append(o);});
      vs.value=cur;
      $("meUnit").textContent=cur==="*"?"מוצגות כל המסגרות":"מוצג: "+unitLabel(unitById(cur));
      // the native list got long and messy: a button opens a picker grouped by battalion → company
      let vb=$("viewBtn");if(!vb){vb=el("button","viewbtn");vb.type="button";vb.id="viewBtn";vs.after(vb);vs.hidden=true;vb.onclick=openViewPick;}
      const cu=cur==="*"?null:unitById(cur);vb.textContent="";
      vb.append(el("b",null,cu?unitText(cu.path,cu.depth).split(" · ").slice(-2).join(" · "):"כל המסגרות"),el("span",null,cu&&cu.depth>2?unitText(cu.path,2):""),el("i",null,"›"));
    }
  }
  function counts(){
    const S=vis(soldiers),W=vis(weapons);
    $("cntS").textContent=S.length+" חיילים";$("cntS2").textContent=S.length||"";
    $("cntW").textContent=W.length+" פריטים";$("cntW2").textContent=W.length||"";
    const nf=W.filter(w=>openFaults(w).length).length;$("faultBadge").textContent="⚠ "+nf;$("faultBadge").hidden=!nf;{const na=nf+W.filter(w=>!w.ownerMember&&(!w.owner||!soldiers.some(x=>x.id===w.owner))).length;$("vfBellN").textContent=na;$("vfBellN").hidden=!na;$("vfBell").classList.toggle("on",!!na);}
    const pend=vis(requests).filter(r=>isPend(r)&&canDecideReq(r.unit)).length;
    $("pendBadge").textContent=pend;$("pendBadge").hidden=!pend;
  }

  /* ---------- units management ---------- */
  // first pick who the unit is for (its level); only the levels above it and itself are asked — a מג"ד never types a פלוגה
  let nuDepth=4;
  const NU_LV=[[1,"חטיבה",'מח"ט'],[2,"גדוד",'מג"ד'],[3,"פלוגה",'מ"פ'],[4,"מחלקה",'מ"מ'],[5,"כיתה",'מ"כ']];
  function newUnitFields(){
    const box=$("uNew");box.textContent="";
    const seg=el("div","f nulv");seg.append(el("span",null,"רמת המסגרת"));const row=el("div","nulvrow");
    NU_LV.forEach(([d,t,r])=>{const c=el("button","chipbtn sm"+(nuDepth===d?" on":""));c.type="button";c.append(el("b",null,t),el("span","mini",r));
      c.onclick=()=>{nuDepth=d;row.querySelectorAll(".chipbtn").forEach((x,i)=>x.classList.toggle("on",i===d-1));LV.forEach((k,i)=>{const l=$("nu-"+k).closest("label");l.hidden=i>=d;if(i>=d)$("nu-"+k).value="";});};row.append(c);});
    seg.append(row);box.append(seg);
    LV.forEach((k,i)=>{
      const lab=el("label","f",LVN[k]);const inp=el("input");inp.type="text";inp.id="nu-"+k;inp.maxLength=30;inp.setAttribute("list","nu-"+k+"-dl");
      const dl=el("datalist");dl.id="nu-"+k+"-dl";
      [...new Set(units.map(u=>u.path[k]).filter(Boolean))].sort().forEach(v=>{const o=el("option");o.value=v;dl.append(o);});
      lab.append(inp,dl);lab.hidden=i>=nuDepth;box.append(lab);
    });
  }
  /* ---------- home tiles: long-press, then drag to reorder ---------- */
  const tileKey=t=>t.getAttribute("href");
  // the default order, two per row, right to left
  const DEF_TILES=["#attend","#goals","#verify","#tasks","#reqs","#absent","#wear","#gaps","#med","#pun","#sched","#nmr","#orbat","#fit","#tash","#veh","#tank","#cont","#guard"];
  function applyTileOrder(){
    const nav=$("homeTiles");if(nav.classList.contains("editing"))return;
    const P=prefSrc(),ord=(P&&P.tileOrder&&P.tileOrder.length)?P.tileOrder:DEF_TILES;
    const T=[...nav.querySelectorAll(":scope > .tile")];
    // a tile missing from a saved order goes after it, in the default order
    const pos=k=>{const i=ord.indexOf(k);return i>=0?i:100+DEF_TILES.indexOf(k);};
    T.sort((a,b)=>pos(tileKey(a))-pos(tileKey(b)));
    T.forEach(t=>nav.append(t));
  }
  applyTileOrder();
  // the commander arranged the cards himself (drag): keep his order instead of sorting by importance
  const tileManual=()=>{const P=prefSrc();return !!(P&&P.tileManual);};
  {
    const nav=$("homeTiles");let lp=null,drag=null,sx=0,sy=0;
    const enter=()=>{nav.classList.add("editing");haptic(true);};
    const exit=()=>{document.documentElement.classList.remove("tdrag");if(!nav.classList.contains("editing"))return;nav.classList.remove("editing");
      const ord=[...nav.querySelectorAll(":scope > .tile")].map(tileKey);
      if(previewing()){PV.tileOrder=ord;PV.tileManual=true;}else prefWrite({tileOrder:ord,tileManual:true}).catch(e=>toast(errMsg(e)));};
    nav.addEventListener("contextmenu",e=>e.preventDefault());
    nav.addEventListener("click",e=>{if(nav.classList.contains("editing")||nav.dataset.justLp){e.preventDefault();e.stopPropagation();}},true);
    // drag: a floating copy follows the finger; the real tile stays in the grid as a placeholder
    let gx=0,gy=0,lx=0,ly=0,pid=null,ghost=null,lastSwap=0;
    const place=()=>{if(ghost)ghost.style.transform="translate("+(lx-gx)+"px,"+(ly-gy)+"px) scale(1.05)";};
    const start=(t,x,y)=>{
      // the cards may be sorted by importance (CSS order); put the page in that order for real first, so dragging moves what you see
      {const T=[...nav.querySelectorAll(":scope > .tile")];if(T.some(z=>z.style.order)){T.map((z,i)=>[z,+(getComputedStyle(z).order||0),i]).sort((a,b)=>a[1]-b[1]||a[2]-b[2]).forEach(([z])=>nav.append(z));T.forEach(z=>{z.style.order="";});}
        [...nav.children].filter(z=>!z.classList.contains("tile")).forEach(z=>nav.append(z));}
      drag=t;const r=t.getBoundingClientRect();gx=x-r.left;gy=y-r.top;lx=x;ly=y;
      nav.classList.add("dragon");
      // freeze the page under the finger: the browser has already decided this touch may scroll, so we take scrolling away (the edge auto-scroll still works)
      document.documentElement.classList.add("tdrag");
      ghost=t.cloneNode(true);ghost.removeAttribute("id");ghost.querySelectorAll("[id]").forEach(n=>n.removeAttribute("id"));
      ghost.classList.add("tghost");ghost.style.width=r.width+"px";ghost.style.height=r.height+"px";
      document.body.append(ghost);t.classList.add("dragging");place();
      try{nav.setPointerCapture(pid);}catch(_){}
      cancelAnimationFrame(asRaf);asRaf=requestAnimationFrame(autoScroll);};
    // dragging toward the top or bottom edge scrolls the page by itself (faster the closer to the edge)
    let asRaf=0;
    // only once the finger has actually travelled, so picking up a low card doesn't start the page drifting by itself
    const autoScroll=()=>{if(!drag){asRaf=0;return;}const top=100,bot=innerHeight-120;let v=0;
      if(Math.hypot(lx-sx,ly-sy)<24){asRaf=requestAnimationFrame(autoScroll);return;}
      if(ly<top)v=-Math.min(22,Math.ceil((top-ly)/5)+2);else if(ly>bot)v=Math.min(22,Math.ceil((ly-bot)/5)+2);
      if(v){const B=document.body,y0=scrollY+B.scrollTop;scrollBy(0,v);if(scrollY+B.scrollTop===y0)B.scrollBy(0,v);if(scrollY+B.scrollTop!==y0)nav.dispatchEvent(new PointerEvent("pointermove",{clientX:lx,clientY:ly,pointerId:pid,bubbles:true,cancelable:true}));}
      asRaf=requestAnimationFrame(autoScroll);};
    nav.addEventListener("pointerdown",e=>{
      const t=e.target.closest(".tile");if(!t)return;sx=e.clientX;sy=e.clientY;pid=e.pointerId;lx=sx;ly=sy;
      // חיילים stays first in the data view
      if(!document.body.classList.contains("hc")&&tileKey(t)==="#attend")return;
      if(nav.classList.contains("editing")){start(t,sx,sy);return;}
      clearTimeout(lp);lp=setTimeout(()=>{lp=null;nav.dataset.justLp="1";setTimeout(()=>{delete nav.dataset.justLp;},600);enter();start(t,lx,ly);},480);
    });
    nav.addEventListener("pointermove",e=>{
      lx=e.clientX;ly=e.clientY;
      if(lp&&Math.hypot(lx-sx,ly-sy)>10){clearTimeout(lp);lp=null;}
      if(!drag)return;e.preventDefault();move();});
    // On a phone the browser hands the finger to page scrolling (pointercancel) as soon as it moves after the long press,
    // because the card could not be marked "no scrolling" before the press. So with a finger, the drag follows the touch events
    // themselves, which keep coming and whose scrolling we can stop.
    nav.addEventListener("touchmove",e=>{if(!drag&&!nav.classList.contains("editing"))return;if(e.cancelable)e.preventDefault();
      if(!drag||!e.touches[0])return;lx=e.touches[0].clientX;ly=e.touches[0].clientY;move();},{passive:false});
    const move=()=>{place();
      const now=Date.now();if(now-lastSwap<150)return;
      // swap only when the finger is well inside another tile (avoids flicker on the edges)
      const T=[...nav.querySelectorAll(":scope > .tile")].filter(t=>!t.hidden&&(document.body.classList.contains("hc")||tileKey(t)!=="#attend"));
      // layout position (ignores the sliding/wiggle animation, so tiles don't flicker back and forth)
      const nr=nav.getBoundingClientRect(),box=t=>({l:nr.left+t.offsetLeft,t:nr.top+t.offsetTop,w:t.offsetWidth,h:t.offsetHeight});
      const o=T.find(t=>{if(t===drag)return false;const r=box(t),mx=r.w*.2,my=r.h*.2;
        return lx>r.l+mx&&lx<r.l+r.w-mx&&ly>r.t+my&&ly<r.t+r.h-my;});
      if(!o)return;
      const before=new Map(T.map(t=>[t,[t.offsetLeft,t.offsetTop]]));
      const A=[...nav.children],di=A.indexOf(drag),oi=A.indexOf(o);
      if(di<oi)o.after(drag);else o.before(drag);
      // slide every tile that moved from its old spot to the new one
      // (a script animation: the stylesheet's transitions are locked with !important, so an inline transition would be ignored)
      T.forEach(t=>{const [x0,y0]=before.get(t),dx=x0-t.offsetLeft,dy=y0-t.offsetTop;if(!dx&&!dy||!t.animate||RM)return;
        try{t.animate([{translate:dx+"px "+dy+"px"},{translate:"0px 0px"}],{duration:240,easing:M_OUT});}catch(_){}});
      lastSwap=now;haptic(false);
    };
    const up=()=>{clearTimeout(lp);lp=null;
      if(drag){const d=drag,g=ghost;drag=null;ghost=null;
        if(g){const r=d.getBoundingClientRect();g.style.transition="transform 180ms var(--m-out)";g.style.transform="translate("+r.left+"px,"+r.top+"px)";}
        document.documentElement.classList.remove("tdrag");
        setTimeout(()=>{if(g)g.remove();d.classList.remove("dragging");nav.classList.remove("dragon");exit();},190);}};
    nav.addEventListener("pointerup",up);
    nav.addEventListener("pointercancel",e=>{if(drag&&e.pointerType==="touch")return;up();});
    nav.addEventListener("touchend",e=>{if(drag&&!e.touches.length)up();});
    // never leave the page frozen if a drag ended some other way
    document.addEventListener("touchend",()=>{if(!drag)document.documentElement.classList.remove("tdrag");},{passive:true});nav.addEventListener("touchcancel",()=>{if(drag)up();});
    nav.addEventListener("dragstart",e=>e.preventDefault());
    document.addEventListener("pointerdown",e=>{if(nav.classList.contains("editing")&&!e.target.closest("#homeTiles"))exit();});
    addEventListener("hashchange",exit);
  }
  const HIDEABLE=[["nmr",'נמ"ר',"tileNmr","setShowNmr"],["veh","רכב","tileVeh","setShowVeh"],["tank","טנק","tileTank","setShowTank"],["cont","מכולה","tileCont","setShowCont"],["gaps","פערים","tileGaps","setShowGaps"],["orbat","מבנה וארגון לקרב","tileOrbat","setShowOrbat"],["reqs",'בקש"צים',"tileReqs","setShowReqs"],["med","רפואה","tileMed","setShowMed"],["fit","כושר","tileFit","setShowFit"],["pun","מענים","tilePun","setShowPun"],["mk",'חניכת מ"כים',"tileMk","setShowMk"],["tash",'ת"ש',"tileTash","setShowTash"],["tasks","משימות","tileTasks","setShowTasks"],["guard",'שבצ"ק',"tileGuard","setShowGuard"],["goals","הישגים נדרשים","tileGoals","setShowGoals"]];
  // default for a tile: the closest unit (own unit, then its parents) that set it; otherwise shown
  function unitTileDefault(k){
    let u=me&&me.unitId?unitById(me.unitId):null;
    if(!u&&mgr()){const cv=curView();if(cv&&cv!=="*")u=unitById(cv);}
    if(!u)return true;
    const chain=units.filter(x=>x.depth<=u.depth&&sameUpTo(x.path,u.path,x.depth)).sort((a,b)=>b.depth-a.depth);
    for(const x of chain){if(x.tiles&&typeof x.tiles[k]==="boolean")return x.tiles[k];}
    // nobody chose: armored brigades get the tank rubric, Golani/Givati get נמ"ר, any other brigade neither
    const bt=brigadeType(u.path&&u.path.b);
    if(k==="nmr")return bt==="inf";
    if(k==="tank")return bt==="armor";
    return true;
  }
  // brigade by number or name. Armored: 7, 188, 401, 460 (or a name with שריון/ברק/בני אור/סער/עקבות). Golani 1, Givati 84.
  const homeBrigade=()=>{const cv=curView();let u=cv&&cv!=="*"?unitById(cv):null;if(!u)u=myUnit();return u?brigadeType(u.path&&u.path.b):"";};
  function brigadeType(b){const v=String(b||"").replace(/["'׳״]/g,"").trim();
    if(/^(1|84)$/.test(v)||/גולני|גבעתי/.test(v))return "inf";
    if(/^(7|188|401|460)$/.test(v)||/שריון|ברק|בני אור|סער מגולן|עקבות הברזל|געש/.test(v))return "armor";
    return "";}
  function tileShown(k){
    const P=prefSrc();
    if(P&&P.tiles&&typeof P.tiles[k]==="boolean")return P.tiles[k];
    if(P&&(P.hide||[]).includes(k))return false;
    return unitTileDefault(k);
  }
  $("openU").onclick=()=>{newUnitFields();
    HIDEABLE.forEach(([k])=>{$("nuT-"+k).checked=true;});$("formU").hidden=false;$("openU").hidden=true;
    // tick the vehicle rubric that fits the brigade
    $("nu-b").oninput=()=>{const t=brigadeType($("nu-b").value);if(!t)return;$("nuT-tank").checked=t==="armor";$("nuT-nmr").checked=t==="inf";};
    $("nu-b").focus();};
  $("cancelU").onclick=()=>{$("formU").hidden=true;$("openU").hidden=false;showErr("unErr","");};
  $("formU").onsubmit=async e=>{
    e.preventDefault();
    const path={};LV.forEach(k=>path[k]=normU($("nu-"+k).value));
    LV.slice(nuDepth).forEach(k=>path[k]="");
    const miss=LV.slice(0,nuDepth).find(k=>!path[k]);
    if(miss){fieldShake($("nu-"+miss));return showErr("unErr","חסר: "+LVN[miss]+".");}
    const depth=nuDepth;
    if(units.some(u=>pathKey(u.path)===pathKey(path)))return showErr("unErr","המסגרת הזו כבר קיימת.");
    const id=newId(),tok=rnd(16);
    const btn=e.submitter;if(btn)btn.disabled=true;
    const ok=await write("unitTokens/"+id,{token:tok,exp:Date.now()+7*864e5},"unErr")&&await write("units/"+id,{path,depth,open:true,by:uid,at:Date.now(),tiles:Object.fromEntries(HIDEABLE.map(([k])=>[k,$("nuT-"+k).checked]))},"unErr");
    if(btn)btn.disabled=false;
    if(ok){$("formU").hidden=true;$("openU").hidden=false;showErr("unErr","");}
  };
  /* join links expire: each share keeps the link alive for a week; "ביטול" makes every link sent so far stop working */
  let tokExp={};const LINK_DAYS=7;
  async function freshTok(u,tok,renew){const now=Date.now();let t=tok;
    if(renew||!t){t=rnd(16);}
    if(renew||!tokExp[u.id]||tokExp[u.id]-now<LINK_DAYS*864e5-36e5){const exp=now+LINK_DAYS*864e5;if(!(await write("unitTokens/"+u.id,{token:t,exp})))return null;tokens[u.id]=t;tokExp[u.id]=exp;}
    return t;}
  async function shareLink(u,tok){tok=await freshTok(u,tok);if(!tok)return;
    const link=joinLink(u,tok),text="הצטרפות ל"+unitLabel(u)+" באפליקציית כוח אדם:\n"+link;
    if(navigator.share){try{await navigator.share({title:"הצטרפות למסגרת",text});return;}catch(e){if(e&&e.name==="AbortError")return;}}
    window.open("https://wa.me/?text="+encodeURIComponent(text),"_blank");
  }
  async function copyLink(u,tok,btn){tok=await freshTok(u,tok);if(!tok)return;
    const link=joinLink(u,tok);
    try{await navigator.clipboard.writeText(link);btn.textContent="הועתק ✓";}
    catch(_){window.prompt("העתיקו את הקישור:",link);}
    setTimeout(()=>{btn.textContent="העתקה";},2000);
  }
  async function setOpen(u,open){
    const ids=[u.id];
    if(!open)units.forEach(x=>{if(x.id!==u.id&&x.depth>u.depth&&sameUpTo(x.path,u.path,u.depth)&&x.open)ids.push(x.id);});
    const b=fs.batch();ids.forEach(id=>b.update(fs.doc("units/"+id),{open}));
    try{await qc(b.commit());}catch(e){console.warn(e);}
  }
  const openMembers=new Set();
  /* commander row → his soldier page (link to the matching soldier, or create one) */
  function memberSoldier(m){
    let s=soldiers.find(x=>x.memberId===m.id);if(s)return s;
    if(m.pid){s=soldiers.find(x=>!x.memberId&&x.num===m.pid);if(s)return s;}
    const mt=nameToks(m.name||"");if(mt.length<2)return null;
    const c=soldiers.filter(x=>{if(x.memberId)return false;const st=nameToks(x.name||"");return st.length===mt.length&&mt.every(w=>st.includes(w));});
    return c.length===1?c[0]:null;
  }
  /* duplicates: same full name in the same unit */
  // a role written into the name ("יוגב עמירב מכ") is not part of the name
  const ROLE_TOK={"מכ":'מ"כ',"ממ":'מ"מ',"סמל":"סמל","סמח":'סמ"ח',"סמפ":'סמ"פ',"מפ":'מ"פ',"רספ":'רס"פ',"רסל":'רס"ל',"קמנ":'קמ"ן'};
  const baseToks=n=>nameToks(n).filter(t=>!ROLE_TOK[t]);
  /* a company / battalion role sits at that level, not inside a platoon: מ"פ in מחלקה 13 → פלוגה */
  const ROLE_LV={"מחט":1,"סמחט":1,"מגד":2,"סמגד":2,"רסר":2,"קמבץ":2,"מפ":3,"סמפ":3,"רספ":3,"סרספ":3,"משהד":3,"מדאגית":3,"חופל":3,"חופלית":3,"חופלת":3,"מפקדפלוגה":3,"סגןמפקדפלוגה":3};
  const roleLevel=r=>ROLE_LV[String(r||"").replace(/["״׳'\s]/g,"")]||0;
  function unitForRole(u,role){const lv=roleLevel(role);if(!lv||!u)return null;const K=["b","g","p","m","k"];
    if(!K.slice(lv).some(k=>u[k]))return null;const o=Object.assign({},u);K.slice(lv).forEach(k=>{o[k]="";});return o;}
  const roleInName=n=>{const t=nameToks(n).find(t=>ROLE_TOK[t]);return t?ROLE_TOK[t]:"";};
  const cleanName=memo(n=>String(n||"").replace(/\([^)]*\)/g," ").replace(/(^|\s)(מ["״׳']?כ|מ["״׳']?מ|סמל|סמ["״׳']?ח|סמ["״׳']?פ|מ["״׳']?פ|רס["״׳']?פ|רס["״׳']?ל|קמ["״׳']?ן)(?=\s|$)/g," ").replace(/\s+/g," ").trim());
  const sameName=(a,b)=>{const x=baseToks(a),y=baseToks(b);return x.length>=2&&x.length===y.length&&x.every(w=>y.includes(w));};
  // the same person: same name in the same unit, and nothing that tells them apart (two different personal numbers or two different phones' accounts)
  let nameIdx={a:null,m:null};
  const nameKey=n=>{const t=baseToks(n);return t.length>=2?t.slice().sort().join(" "):"";};
  const sameNameCands=s=>{if(nameIdx.a!==soldiers){const m=new Map();soldiers.forEach(x=>{const k=nameKey(x.name);if(!k)return;let L=m.get(k);if(!L)m.set(k,L=[]);L.push(x);});nameIdx={a:soldiers,m};}
    const k=nameKey(s.name);return k?(nameIdx.m.get(k)||[]):[];};
  const dupsOf=s=>sameNameCands(s).filter(x=>x.id!==s.id&&sameName(x.name,s.name)&&sameUpTo(x.unit,s.unit,5)&&(!x.memberId||!s.memberId||x.memberId===s.memberId)&&(!x.num||!s.num||x.num===s.num));
  async function mergeSoldiers(keep,drop){
    const ops=[];
    const loc=[]; // the same changes on this phone right away, so a second merge in a row sees them
    // the items come together sensibly: the same item twice stays once; two guns of the same type: the newer one stays signed, the older goes back
    {const K=weapons.filter(w=>w.owner===keep.id).map(w=>Object.assign({},w)),gone=new Set();
      weapons.filter(w=>w.owner===drop.id).forEach(w=>{
        const twin=String(w.num||"").trim()&&K.find(k=>normNum(k.num)===normNum(w.num)&&sameSlot(k.type,w.type));
        if(twin){ops.push(b=>b.delete(fs.doc("weapons/"+w.id)));gone.add(w.id);loc.push(()=>{const i=weapons.indexOf(w);if(i>=0)weapons.splice(i,1);});return;}
        if(isGun(w)){const rival=K.find(k=>isGun(k)&&!gone.has(k.id)&&(weaponKind(k.type)==="rifle"&&weaponKind(w.type)==="rifle"||normTy(k.type)===normTy(w.type)));
          if(rival){const older=(rival.at||0)>(w.at||0)?w:rival,newer=older===w?rival:w;gone.add(older.id);
            ops.push(b=>b.update(fs.doc("weapons/"+older.id),{owner:"",mount:"",prevOwnerName:cleanName(keep.name)}));{const o0=weapons.find(x=>x.id===older.id);loc.push(()=>{if(o0){o0.owner="";o0.mount="";}});}
            weapons.filter(o=>o.mount===older.id).forEach(o=>ops.push(b=>b.update(fs.doc("weapons/"+o.id),{mount:""})));
            if(newer===w){ops.push(b=>b.update(fs.doc("weapons/"+w.id),{owner:keep.id,unit:keep.unit}));K.push(w);loc.push(()=>{w.owner=keep.id;});}return;}}
        ops.push(b=>b.update(fs.doc("weapons/"+w.id),{owner:keep.id,unit:keep.unit}));K.push(w);loc.push(()=>{w.owner=keep.id;});});}
    events.filter(x=>x.soldierId===drop.id).forEach(x=>ops.push(b=>b.update(fs.doc("events/"+x.id),{soldierId:keep.id})));
    requests.filter(x=>x.soldierId===drop.id).forEach(x=>ops.push(b=>b.update(fs.doc("requests/"+x.id),{soldierId:keep.id})));
    const fill={};["num","phone","photo","squad","memberId"].forEach(k=>{if(!keep[k]&&drop[k])fill[k]=drop[k];});
    if((!keep.role||keep.role==="חייל")&&drop.role&&drop.role!=="חייל")fill.role=drop.role;
    const r0=roleInName(keep.name)||roleInName(drop.name);
    if(cleanName(keep.name)!==keep.name&&cleanName(keep.name))fill.name=cleanName(keep.name);
    if(r0&&(!keep.role||keep.role==="חייל")&&!fill.role)fill.role=r0;
    {const kg=keep.gaps||[],dg=drop.gaps||[];if(dg.length){const ids=new Set(kg.map(x=>x.id));const add=dg.filter(x=>!ids.has(x.id));if(add.length)fill.gaps=kg.concat(add);}}
    if((drop.note||"").trim()&&!(keep.note||"").trim())fill.note=drop.note;
    if(Object.keys(fill).length)ops.push(b=>b.update(fs.doc("soldiers/"+keep.id),fill));
    ops.push(b=>b.delete(fs.doc("soldiers/"+drop.id)));
    for(let i=0;i<ops.length;i+=400){const b=fs.batch();ops.slice(i,i+400).forEach(f=>f(b));await qc(b.commit());}
    loc.forEach(f=>f());verW++;
  }
  // a platoon has one מ"מ (and one סמל): several with that role who share a name are almost surely the same person
  const ONE_ROLE=/^(מ["״]?מ|סמל|מ["״]?פ|סמ["״]?פ|רס["״]?פ)$/;
  function roleDups(){const by=new Map();
    vis(soldiers).forEach(x=>{const r=String(x.role||roleInName(x.name)||"").trim();if(!ONE_ROLE.test(r))return;const k=pathKey(x.unit||{})+"|"+r.replace(/["״]/g,"");if(!by.has(k))by.set(k,[]);by.get(k).push(Object.assign({},x,{role:x.role||r}));});
    const out=[];by.forEach(L=>{if(L.length<2)return;
      // only those who share a name word (סבג / רועי סבג / פיקודית סבג), never two different people
      const T=L.map(x=>new Set(baseToks(x.name)));const G=L.filter((x,i)=>L.some((y,j)=>j!==i&&[...T[i]].some(t=>T[j].has(t))));
      if(G.length>1)out.push(G);});return out;}
  function openRoleMerge(G){const b=sheet("איחוד "+G.length+" "+G[0].role);
    const score=x=>(x.memberId?100:0)+(x.num?20:0)+(x.phone?5:0)+baseToks(x.name).length*3+weapons.filter(w=>w.owner===x.id).length;
    let keep=G.slice().sort((a,c)=>score(c)-score(a))[0];
    b.append(el("div","mini","בוחרים את הרשומה שנשארת. כל השאר מתאחדים אליה: האמל\"ח, ההיעדרויות והבקשות עוברים אליה. פריט שמופיע פעמיים נשאר פעם אחת, ומשני נשקים מאותו סוג נשאר החדש יותר והישן מזוכה."));
    const ul=el("div","mopts");const draw=()=>{ul.textContent="";G.forEach(x=>{const n=weapons.filter(w=>w.owner===x.id).length;
      const o=el("button","mopt"+(x===keep?" on":""),cleanName(x.name)+(x.memberId?" · מחובר לאפליקציה":"")+(x.num?" · "+x.num:"")+" · "+n+' פריטי אמל"ח');o.type="button";o.onclick=()=>{keep=x;draw();};ul.append(o);});};
    draw();b.append(ul);
    const go=el("button","primary","איחוד לרשומה אחת");go.type="button";
    go.onclick=async()=>{go.disabled=true;try{for(const d of G.filter(x=>x!==keep)){await mergeSoldiers(keep,d);}
        closeSheet();toast("אוחדו ל"+cleanName(keep.name));}catch(e){console.warn(e);toast(errMsg(e));go.disabled=false;}};
    b.append(go);}
  async function autoMerge(s){
    const d=dupsOf(s);if(d.length!==1)return false;
    try{await mergeSoldiers(s,d[0]);return true;}catch(e){console.warn("merge",e);return false;}
  }
  async function openMemberPage(m,u){
    let s=memberSoldier(m);
    if(realAdmin&&m.id===uid&&(!s||s.memberId!==uid))return toast("נעילת מפתח: לא נוצר דף חייל בשבילך כאן");
    if(s&&s.memberId!==m.id){const upd={memberId:m.id};if(!s.num&&m.pid)upd.num=m.pid;if((!s.role||s.role==="חייל")&&m.title&&m.title!=="כללי")upd.role=m.title;await patch("soldiers/"+s.id,upd);}
    if(!s){
      const id=newId();const unit=Object.assign({},u.path);
      const ok=await write("soldiers/"+id,{name:m.name||"",num:m.pid||"",phone:"",photo:"",squad:"",role:m.title&&m.title!=="כללי"?m.title:"חייל",memberId:m.id,unit,addedBy:uid,at:Date.now()});
      if(!ok)return toast("לא ניתן לפתוח את הדף");
      s={id,unit};
    }
    const full=soldiers.find(x=>x.id===s.id)||s;if(full.name)await autoMerge(full);
    const vu=units.find(x=>sameUpTo(s.unit,x.path,5));
    if(!inView(s.unit)){viewSel=vu?vu.id:"*";try{localStorage.setItem("viewUnit",viewSel);}catch(_){}}
    location.hash="soldier-"+s.id;
  }
  /* units screen: grouped like the "מסגרת מוצגת" picker (battalion → company → platoons); each row opens its own panel */
  let unitSheetDraw=null,unitQ="";
  function unitPanel(u){
      const c=el("div","unit upanel"+(u.open?"":" closed"));
      const top=el("div","utop");
      const nm=el("div","info");nm.append(el("div","n1",lvText(LV[u.depth-1],u.path[LV[u.depth-1]],u.path)));
      if(u.depth>1)nm.append(el("div","n3",unitText(u.path,u.depth-1)));
      top.append(nm,el("span","pill "+(u.open?"st-approved":"st-rejected"),u.open?"פתוחה":"סגורה"));
      c.append(top);
      const mem=allMembers.filter(m=>m.unitId===u.id);
      const tok=tokens[u.id];
      const row=el("div","ubtns");
      if(u.open&&tok){
        const sh=el("button","primary sm","שליחת קישור");sh.type="button";sh.onclick=()=>shareLink(u,tok);
        const cp=el("button","ghost sm","העתקה");cp.type="button";cp.onclick=()=>copyLink(u,tok,cp);
        const rv=el("button","ghost sm","ביטול קישורים");rv.type="button";rv.onclick=async()=>{if(await freshTok(u,tok,true)){toast("כל הקישורים שנשלחו עד עכשיו בוטלו");renderUnits();}};
        row.append(sh,cp,rv);
      }
      const tg=el("button","ghost sm",u.open?"סגירה":"פתיחה");tg.type="button";tg.onclick=()=>setOpen(u,!u.open);row.append(tg);
      c.append(row);
      if(u.open&&tok){const ex=tokExp[u.id]||0;c.append(el("div","mini linkexp",ex?(ex>Date.now()?"הקישור בתוקף עד "+fmtG(key(new Date(ex))):"הקישור פג. שליחה מחדש מחדשת אותו לשבוע"):"קישור ישן בלי תוקף. שליחה הבאה תקבע לו תוקף של שבוע"));}
      {const tr=el("div","tilechk");tr.append(el("span","mini","כרטיסיות:"));
       HIDEABLE.forEach(([k,nm])=>{const lab=el("label","allday");const cb=el("input");cb.type="checkbox";cb.checked=!(u.tiles&&u.tiles[k]===false);
         cb.onchange=()=>{qc(fs.doc("units/"+u.id).update({["tiles."+k]:cb.checked}));toast(nm+(cb.checked?" יופיע":" יוסתר")+" כברירת מחדל ב"+unitLabel(u));};
         lab.append(cb," "+nm);tr.append(lab);});
       c.append(tr);}
      const row2=el("div","ubtns");
      const mb=el("button","linkbtn",(openMembers.has(u.id)?"הסתרת ":"")+mem.length+" משתמשים");mb.type="button";
      mb.onclick=()=>{openMembers.has(u.id)?openMembers.delete(u.id):openMembers.add(u.id);renderUnits();};
      row2.append(mb);
      if(!mem.length)row2.append(delBtn(async()=>{await remove("units/"+u.id);await remove("unitTokens/"+u.id);},"מחיקה"));
      c.append(row2);
      if(openMembers.has(u.id)){
        const ul=el("ul","list");
        mem.forEach(m=>{const li=el("li","tap");const info=el("div","info");
          info.append(el("div","n1",(m.name||"ללא שם")+(m.title?" · "+m.title:"")),el("div","n2",m.pid||""),el("div","n3",m.email||""));
          if(mgr())info.append(el("div","n3 seen","🕒 "+seenText(m.lastSeen)+(isInst(m)?" · 📱 במסך הבית":m.lastSeen?" · 🌐 לא במסך הבית":"")));
          li.onclick=()=>openMemberPage(m,u);
          li.append(info,delBtn(()=>remove("members/"+m.id),"הסרה"),el("span","mini","‹"));ul.append(li);});
        if(!mem.length)ul.append(el("li","mini","אין משתמשים במסגרת."));
        c.append(ul);
      }
      return c;}
  function openUnitSheet(u){const b=sheet(unitLabel(u));const box=el("div");b.append(box);
    const draw=()=>{const cur=unitById(u.id);if(!box.isConnected){unitSheetDraw=null;return;}if(!cur){closeSheet();return;}box.textContent="";box.append(unitPanel(cur));};
    unitSheetDraw=draw;draw();}
  function renderUnits(){
    if(!mgr())return;
    $("masterForm").hidden=!isAdmin;if(isAdmin)renderMk();
    const box=$("listU");box.textContent="";
    const list=units.slice().sort((a,b)=>pathKey(a.path).localeCompare(pathKey(b.path),"he"));
    $("cntU").textContent=list.length||"";$("emptyU").hidden=list.length>0;
    if(unitSheetDraw)unitSheetDraw();
    if(!list.length)return;
    if(list.length>8){const q=el("input");q.type="search";q.placeholder="חיפוש מסגרת…";q.className="vpq";q.value=unitQ;
      q.oninput=()=>{unitQ=q.value;const p=q.selectionStart;renderUnits();const n=$("listU").querySelector(".vpq");if(n){n.focus();try{n.setSelectionRange(p,p);}catch(_){}}};box.append(q);}
    const t=unitQ.trim(),U=list.filter(u=>!t||unitLabel(u).includes(t));
    const row=(u,label,cls)=>{const mem=allMembers.filter(m=>m.unitId===u.id).length,tok=tokens[u.id];
      const r=el("div","urow"+(cls?" "+cls:"")+(u.open?"":" closed"));
      const main=el("button","urm");main.type="button";main.onclick=()=>openUnitSheet(u);
      const tx=el("span","urt");tx.append(el("b",null,label+(me&&u.id===me.unitId?" · שלי":"")),el("span","mini",(u.open?"פתוחה":"סגורה")+" · "+mem+(mem===1?" משתמש":" משתמשים")));
      main.append(el("i","udot"+(u.open?" on":"")),tx,el("span","stchev","‹"));r.append(main);
      if(u.open&&tok){const sh=el("button","ush");sh.type="button";sh.title="שליחת קישור";sh.append(icon("share"));sh.onclick=()=>shareLink(u,tok);r.append(sh);}
      return r;};
    const G=new Map();U.forEach(u=>{const p=u.path||{},gk=(p.b||"")+"\u0001"+(p.g||"");if(!G.has(gk))G.set(gk,{p,list:[]});G.get(gk).list.push(u);});
    [...G.values()].sort((a,c)=>pathKey(a.p).localeCompare(pathKey(c.p),"he")).forEach(({p,list:L0})=>{
      const sec=el("div","vpsec");sec.append(el("div","vph",unitText(p,2)||"ללא מסגרת"));
      L0.filter(u=>u.depth<=2).forEach(u=>sec.append(row(u,lvText(LV[u.depth-1],u.path[LV[u.depth-1]],u.path),"uhi")));
      const C=new Map();L0.filter(u=>u.depth>2).forEach(u=>{const k=(u.path||{}).p||"";if(!C.has(k))C.set(k,[]);C.get(k).push(u);});
      [...C.entries()].sort((a,c)=>a[0].localeCompare(c[0],"he")).forEach(([pk,L])=>{
        const card=el("div","vpco ucard");const self=L.find(u=>u.depth===3);
        if(self)card.append(row(self,pk?lvText("p",pk,self.path):"פלוגה","uco"));else card.append(el("div","vpcoh",pk?lvText("p",pk,L[0].path):"ללא פלוגה"));
        L.filter(u=>u.depth>3).sort((a,c)=>pathKey(a.path).localeCompare(pathKey(c.path),"he")).forEach(u=>card.append(row(u,LV.slice(3,u.depth).map(k=>lvText(k,u.path[k],u.path)).join(" · "))));
        sec.append(card);});
      box.append(sec);});
  }

  // last time each account opened the app (shown only to the admin)
  let seenAt=0;
  function markSeen(){
    if(!fs||!uid||!me||!navigator.onLine)return;
    const mode=(matchMedia("(display-mode: standalone)").matches||navigator.standalone===true)?"app":"site";
    const now=Date.now();if(now-seenAt<5*60*1000&&me.lastMode===mode)return;seenAt=now;
    // notification state of this phone, so the developer can see why someone gets no push
    const ios=/iP(hone|ad|od)/.test(navigator.userAgent),pn=!("Notification" in window)||!("PushManager" in window)?(ios&&mode!=="app"?"iosweb":"none"):Notification.permission;
    fs.doc("members/"+uid).update({lastSeen:firebase.firestore.FieldValue.serverTimestamp(),lastMode:mode,pnPerm:pn,pnOn:!!pnCfg().on,pnDev:ios?"ios":/Android/.test(navigator.userAgent)?"android":"desktop"}).catch(e=>{seenAt=0;console.warn("seen",e);});
    if(mode==="app")markInst();
  }
  // home-screen install: kept once seen (opened from the home screen, or the browser reported the install), so a later visit from the browser does not hide it
  let instSent=false;
  function markInst(){if(!fs||!uid||!me||me.inst||instSent)return;instSent=true;
    fs.doc("members/"+uid).update({inst:true,instAt:firebase.firestore.FieldValue.serverTimestamp()}).catch(e=>{instSent=false;console.warn("inst",e);});}
  addEventListener("appinstalled",()=>{try{markInst();}catch(_){}});
  const isInst=m=>!!m&&(m.inst===true||m.lastMode==="app");
  /* who has the app on the home screen and who does not, grouped by unit (developer only) */
  function openInstalled(){const b=sheet("מי הוסיף למסך הבית");
    const L=allMembers.slice().sort((a,c)=>{const x=unitById(a.unitId),y=unitById(c.unitId);return (x?unitLabel(x):"~").localeCompare(y?unitLabel(y):"~","he")||(a.name||"").localeCompare(c.name||"","he");});
    const yes=L.filter(isInst),no=L.filter(m=>!isInst(m));
    b.append(el("div","mini",yes.length+" מתוך "+L.length+" הוסיפו את האפליקציה למסך הבית. מסומן אחרי שהמפקד פתח אותה פעם אחת מהאייקון במסך הבית. אם מישהו מחק את האייקון, זה לא נראה כאן."));
    const grp=(t,A,ok)=>{b.append(el("div","n1 instg",(ok?"✓ ":"✕ ")+t+" · "+A.length));const ul=el("ul","list");
      A.forEach(m=>{const u=unitById(m.unitId);const li=el("li","acc");const info=el("div","info");
        info.append(el("div","n1",(m.name||"ללא שם")+(m.title?" · "+m.title:"")+(m.id===uid?" (אני)":"")),el("div","n3",u?unitLabel(u):"בלי מסגרת"),
          el("div","n3 seen",ok?(m.pnDev?{ios:"אייפון",android:"אנדרואיד",desktop:"מחשב"}[m.pnDev]+" · ":"")+seenText(m.lastSeen):(m.lastMode==="site"?"נכנס רק מהדפדפן · ":"")+seenText(m.lastSeen)));
        li.append(info);ul.append(li);});
      if(!A.length)ul.append(el("li","mini","אין."));b.append(ul);};
    grp("עוד לא במסך הבית",no,false);grp("במסך הבית",yes,true);}
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)markSeen();});
  /* ---------- refresh whenever the app is opened again ---------- */
  // 1) redraw everything (times, who is out now, today's date); 2) if a newer version was uploaded, load it
  // The app opens instantly from the saved copy; the service worker checks for a newer version in the background
  // and tells us when there is one, then we reload (unless you're in the middle of typing).
  let hiddenAt=0,newVersion=false;
  // "busy" = typing, or a pop-up form is open on the screen you're looking at (don't refresh under you)
  const busy=()=>(document.activeElement&&/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))||
    [...document.querySelectorAll("form.add:not([hidden])")].some(f=>!["setupForm","formNI","formE"].includes(f.id)&&f.offsetParent!==null);
  const applyUpdate=()=>{if(!newVersion||busy())return;newVersion=false;toast("מעדכן לגרסה החדשה…");setTimeout(()=>location.reload(),300);};
  if("serviceWorker" in navigator){navigator.serviceWorker.addEventListener("message",e=>{if(e.data&&e.data.type==="new-version"){newVersion=true;applyUpdate();}});}
  const askForUpdate=()=>{try{const c=navigator.serviceWorker&&navigator.serviceWorker.controller;if(c&&navigator.onLine)c.postMessage({type:"check"});}catch(_){}};
  function onReturn(){
    try{if(ready&&uid&&me)renderAll();}catch(e){console.warn(e);}
    if(newVersion)applyUpdate();else askForUpdate();
  }
  document.addEventListener("visibilitychange",()=>{if(document.hidden){hiddenAt=Date.now();return;}if(Date.now()-hiddenAt>1500)onReturn();});
  addEventListener("pageshow",e=>{if(e.persisted)onReturn();});
  // keep time-based info fresh while the app stays open
  setInterval(()=>{try{if(!document.hidden&&ready&&uid&&me&&!busy())renderAll();}catch(e){console.warn(e);}},60000);
  addEventListener("online",markSeen);
  /* sensitive data (medical, ת"ש: parents' phones, address) can be limited to senior commanders of the platoon.
     The platoon's מ"מ / סמל (or the developer) chooses; by default everyone in scope sees it, as before. */
  const SENIOR=/^(מ["״]?מ|סמל|מ["״]?פ|סמ["״]?פ|ס?רס["״]?פ|משה["״]?ד|רס["״]?ל|קצין|מפקד מחלקה|מפקד פלוגה)$/;
  const isSeniorMe=()=>realAdmin||mgr()||SENIOR.test(String((me&&me.title)||"").trim())||(()=>{const s=mySoldier&&mySoldier();return !!(s&&SENIOR.test(String(s.role||"").trim()));})();
  function secCfg(){let u=null;try{u=unitById(viewUnitId())||myUnit();}catch(_){}const E=visRO(events);
    while(u){const d=E.find(x=>x.id==="secfg-"+u.id);if(d)return d;u=units.find(x=>x.depth===u.depth-1&&sameUpTo(x.path,u.path,x.depth));}return null;}
  const canSens=()=>{const c=secCfg();return !c||c.mode!=="senior"||isSeniorMe()||chopOnly();};
  function secSettings(b){if(!isSeniorMe())return;const u=(()=>{try{return unitById(viewUnitId())||myUnit();}catch(_){return null;}})();if(!u)return;
    const c=secCfg(),on=!!(c&&c.mode==="senior");const g=shGroup(b,"🔒 מידע רגיש",on?'רק מ"מ וסמל':"כל המפקדים"),B=g.body;
    B.append(el("div","rsnote",'פניות רפואיות, ת"ש, טלפונים של הורים וכתובות. כשמסומן, מ"כים במחלקה לא רואים אותם, רק מ"מ, סמל ומעלה.'));
    shTog(B,'רק מ"מ וסמל רואים מידע רגיש',unitLabel(u),on,async v=>{const ok=await write("events/secfg-"+u.id,{kind:"secfg",unit:Object.assign({},u.path),mode:v?"senior":"all",by:uid,at:Date.now()});
      if(ok){g.sub(v?'רק מ"מ וסמל':"כל המפקדים");toast(v?'מעכשיו רק מ"מ וסמל רואים מידע רגיש':"כל המפקדים רואים מידע רגיש");try{applySens();}catch(_){}}});}
  function applySens(){const ok=canSens();["tileMed","tileTash"].forEach(id=>{const t=$(id);if(t){t.classList.toggle("nosens",!ok);}});const mb=$("dMoreBtn");if(mb)mb.hidden=!ok;}
  /* access review: everyone with an account, when they were last in, to which unit; long-unused accounts stand out and can be removed */
  function openAccess(){const b=sheet("מי יכול להיכנס");const ms=t=>t?(t.toMillis?t.toMillis():+t):0,D=864e5,now=Date.now();
    const L=allMembers.slice().sort((a,c)=>ms(a.lastSeen)-ms(c.lastSeen));
    const old=L.filter(m=>m.id!==uid&&(!ms(m.lastSeen)||now-ms(m.lastSeen)>30*D));
    b.append(el("div","mini",L.length+" חשבונות"+(old.length?" · "+old.length+" לא נכנסו 30 יום או יותר":"")+". מי שכבר לא בתפקיד (השתחרר, עבר יחידה) כדאי להסיר, כדי שלא יוכל להיכנס יותר."));
    const ul=el("ul","list");
    L.forEach(m=>{const t=ms(m.lastSeen),stale=m.id!==uid&&(!t||now-t>30*D),u=unitById(m.unitId);
      const li=el("li",stale?"acc stale":"acc");const info=el("div","info");
      info.append(el("div","n1",(m.name||"ללא שם")+(m.title?" · "+m.title:"")+(m.id===uid?" (אני)":"")),el("div","n3",u?unitLabel(u):"בלי מסגרת"),el("div","n3 seen",(stale?"⚠ ":"")+seenText(m.lastSeen)+(isInst(m)?" · במסך הבית":" · לא במסך הבית")));
      li.append(info);if(m.id!==uid)li.append(delBtn(async()=>{if(await remove("members/"+m.id)){li.remove();toast("הגישה של "+(m.name||"המשתמש")+" הוסרה");}},"הסרה"));ul.append(li);});
    b.append(ul);}
  function seenText(ts){
    if(!ts||!ts.toDate)return "עוד לא נכנס מאז שהתחלנו לעקוב";
    const d=ts.toDate(),m=Math.floor((Date.now()-d)/60000);
    if(m<5)return "נכנס עכשיו";
    if(m<60)return "נכנס לפני "+m+" דק'";
    const h=Math.floor(m/60);if(h<24)return "נכנס לפני "+h+" שע'";
    const dd=Math.floor(h/24);
    const p=n=>String(n).padStart(2,"0");
    return "נכנס לאחרונה "+p(d.getDate())+"."+p(d.getMonth()+1)+"."+d.getFullYear()+" "+p(d.getHours())+":"+p(d.getMinutes())+(dd<30?" (לפני "+dd+" ימים)":"");
  }

  /* ---------- דוח 1: from the absences (with their reason) and from whoever was not marked in today's attendance (חוסרים) ---------- */
  function rep1Text(){
    const sq=squadSelect($("atSquad")),m=getMarks(rollKey("att")),checked=m.size>0,G=new Map(),miss=[],here=[];
    let loc="בבסיס";try{const l=viewLoc();if(l&&l.place)loc=String(l.place).trim();}catch(_){}
    const S=vis(soldiers).filter(s=>sqOk(s,sq)||(isCmdSoldier(s)&&sqOk(s,sq,true)));
    const add=(g,n)=>{if(!G.has(g))G.set(g,[]);G.get(g).push(n);};
    // soldiers who are not on the platoon's list but always go into the report, each in the status picked for him
    rep1X().forEach(x=>{if(x&&x.name&&x.g)add(x.g,x.name);});
    S.forEach(s=>{const a=awayInfo(s.id),n=cleanName(s.name);
      if(a){let g=a.tag||"היעדרות";
        if(g==='בקש"צ'){const r=visRO(requests).find(x=>x.soldierId===s.id&&x.status==="approved"&&reqOutNow(x));const why=r&&String(r.reason||"").trim();if(why&&why.length<=22)g=why;}
        add(g,n);}
      else if(checked&&!m.has(s.id))miss.push(n);
      else here.push(n);});
    const d=new Date(),p2=v=>String(v).padStart(2,"0"),L=["*דוח 1 "+(viewName()||"")+"*",p2(d.getDate())+"/"+p2(d.getMonth()+1)+"/"+d.getFullYear()];
    // "*אשקלון* 11" then the names; numbered when there is more than one
    const block=(g,N)=>{L.push("","*"+g+"* "+N.length);N.sort((x,y)=>x.localeCompare(y,"he")).forEach((n,i)=>L.push(N.length>1?(i+1)+". "+n:n));};
    // first where the platoon itself is now (soldiers and commanders who are with it), then everyone else by why
    if(here.length)block(loc,here.concat(G.get(loc)||[]));G.delete(loc);
    [...G.entries()].sort((x,y)=>y[1].length-x[1].length).forEach(([g,N])=>block(g,N));
    if(miss.length)block("נפקד",miss);
    return {txt:L.join("\n"),loc,here:here.length,abs:[...G.values()].reduce((n,x)=>n+x.length,0),miss:miss.length,checked};}
  const rep1Doc=()=>{const u=unitById(viewUnitId());return u?visRO(events).find(x=>x.id==="rep1x-"+u.id):null;};
  const rep1X=()=>{const d=rep1Doc();return (d&&Array.isArray(d.items))?d.items:[];};
  async function rep1XSave(items){const u=unitById(viewUnitId());if(!u){toast("בחרו קודם מסגרת מוצגת");return false;}
    return await write("events/rep1x-"+u.id,{kind:"rep1x",unit:Object.assign({},u.path),items,by:uid,at:Date.now()});}
  function rep1Open(){const r=rep1Text();const b=sheet("דוח 1");
    b.append(el("div","mini",[(r.loc==="בבסיס"?"בבסיס":"ב"+r.loc)+": "+r.here,r.abs?"היעדרויות: "+r.abs:"אין היעדרויות",!r.checked?"הנוכחות היום עוד לא נבדקה, אז אין נפקדים":r.miss?'נפקדים (לא סומנו בנוכחות): '+r.miss:"אין נפקדים"].join(" · ")+". אפשר לתקן את הטקסט לפני השליחה."));
    const ta=el("textarea","rep1");ta.value=r.txt;ta.rows=Math.min(18,r.txt.split("\n").length+1);ta.dir="rtl";b.append(ta);
    const row=el("div","row2"),wa=el("button","primary","שליחה בוואטסאפ"),cp=el("button","ghost","העתקה");wa.type=cp.type="button";
    wa.onclick=()=>sendWA(ta.value);
    cp.onclick=async()=>{try{await navigator.clipboard.writeText(ta.value);toast("הועתק");}catch(_){ta.select();document.execCommand("copy");toast("הועתק");}};
    row.append(wa,cp);b.append(row);
    // fixed extra soldiers
    b.append(el("h3","d1h","חיילים קבועים בדוח"));
    b.append(el("div","mini","חיילים שלא ברשימת המחלקה ותמיד מופיעים בדוח, כל אחד במצב שבחרתם."));
    const box=el("div","rep1x");b.append(box);
    const G0=['אשקלון','חפש"ש','גימלים','מיוחדת','עמיעד','שבוע נופש','נפקד','רמ 2'];
    const dl=el("datalist");dl.id="rep1g";[...new Set(rep1X().map(x=>x.g).concat(G0))].forEach(g=>{const o=el("option");o.value=g;dl.append(o);});b.append(dl);
    const redraw=()=>{box.textContent="";const X=rep1X();
      if(!X.length)box.append(el("div","mini","עוד אין."));
      X.forEach((x,i)=>{const r1=el("div","rep1xr");r1.append(el("b",null,x.name),el("span","rep1xg",x.g));
        const del=el("button","linkbtn danger","הסרה");del.type="button";
        del.onclick=async()=>{const L=rep1X().slice();L.splice(i,1);if(await rep1XSave(L)){setTimeout(()=>{redraw();ta.value=rep1Text().txt;},150);}};
        r1.append(del);box.append(r1);});};
    redraw();
    const f=el("div","rep1xf"),nm=el("input"),gp=el("input"),ad=el("button","ghost","+ הוספה");
    nm.type=gp.type="text";nm.placeholder="שם החייל";nm.maxLength=40;gp.placeholder="מצב (למשל אשקלון)";gp.maxLength=24;gp.setAttribute("list","rep1g");ad.type="button";
    ad.onclick=async()=>{const n=nm.value.trim(),g=gp.value.trim();if(!n){nm.focus();return;}if(!g){gp.focus();return;}
      ad.disabled=true;const ok=await rep1XSave(rep1X().concat([{name:n,g}]));ad.disabled=false;
      if(ok){nm.value="";setTimeout(()=>{redraw();ta.value=rep1Text().txt;},150);toast("נוסף לדוח");}};
    f.append(nm,gp,ad);b.append(f);}
  // the keyboard: sheets sit above it (Android/iPhone shrink only the visual viewport), so a focused search box stays visible
  if(window.visualViewport){const kb=()=>{const v=visualViewport,h=Math.max(0,Math.round(innerHeight-v.height-v.offsetTop));
      document.documentElement.style.setProperty("--kb",h+"px");document.documentElement.classList.toggle("kbopen",h>80);};
    visualViewport.addEventListener("resize",kb);visualViewport.addEventListener("scroll",kb);kb();
    // whatever field is being typed in stays above the keyboard: once the keyboard is up, bring it to the middle of what's visible
    const isTyping=x=>x&&(/^(TEXTAREA|SELECT)$/.test(x.tagName)||x.tagName==="INPUT"&&!/^(checkbox|radio|button|submit|range|color|file)$/.test(x.type)||x.isContentEditable);
    const keepUp=()=>{const t=document.activeElement;if(!isTyping(t))return;const v=visualViewport,r=t.getBoundingClientRect(),top=v.offsetTop+8,bot=v.offsetTop+v.height-12;
      if(r.bottom>bot||r.top<top)try{t.scrollIntoView({block:"center",behavior:"smooth"});}catch(_){t.scrollIntoView();}};
    document.addEventListener("focusin",e=>{if(!isTyping(e.target))return;setTimeout(keepUp,320);setTimeout(keepUp,650);});
    visualViewport.addEventListener("resize",()=>setTimeout(keepUp,60));}
  /* ---------- soldiers ---------- */
  /* ---------- bulk select & delete ---------- */
  const bulk={k:null,sel:new Set(),vis:[]};
  function setBulk(k){
    bulk.k=k;bulk.sel=new Set();bulk.vis=[];
    $("editS").setAttribute("aria-pressed",String(k==="s"));$("editW").setAttribute("aria-pressed",String(k==="w"));
    $("bulkBar").hidden=!k;document.body.classList.toggle("bulking",!!k);
    if(k){closeCard();resetW();resetS();}
    renderS();renderW();
  }
  function toggleSel(id){bulk.sel.has(id)?bulk.sel.delete(id):bulk.sel.add(id);bulk.k==="s"?renderS():renderW();}
  let bulkArm=null;
  function renderBulk(){
    const n=bulk.sel.size;
    $("bulkCount").textContent="נבחרו "+n+(bulk.k==="s"?" חיילים":" פריטים");
    const all=bulk.vis.length&&bulk.vis.every(id=>bulk.sel.has(id));
    $("bulkAll").textContent=all?"ביטול בחירה":"בחירת הכול ("+bulk.vis.length+")";
    const d=$("bulkDel");d.disabled=!n;
    const uw=$("bulkUnitWrap");uw.hidden=bulk.k!=="s";
    if(bulk.k==="s"&&document.activeElement!==$("bulkUnit")){
      const t=$("bulkUnit"),pv=t.value;t.textContent="";
      const o0=el("option",null,"העברה למסגרת…");o0.value="";t.append(o0);
      units.filter(u=>u.open&&inScope(u.path)).sort((a,b)=>pathKey(a.path).localeCompare(pathKey(b.path),"he")).forEach(u=>{const o=el("option",null,unitLabel(u));o.value=u.id;t.append(o);});
      t.value=[...t.options].some(o=>o.value===pv)?pv:"";
    }
    $("bulkUnitGo").disabled=!n||!$("bulkUnit").value;
    const mw=$("bulkMoveWrap");mw.hidden=bulk.k!=="w";
    if(bulk.k==="w"&&document.activeElement!==$("bulkTo")){
      const t=$("bulkTo"),pv=t.value;t.textContent="";
      const o0=el("option",null,"העברה ל…");o0.value="";t.append(o0);
      if(me){const om=el("option",null,"אני ("+(me.name||"")+")");om.value="me";t.append(om);}
      vis(soldiers).slice().sort((a,b)=>(a.name||"").localeCompare(b.name||"","he")).forEach(x=>{const o=el("option",null,x.name+(x.squad?" · כיתה "+x.squad:""));o.value=x.id;t.append(o);});
      t.value=[...t.options].some(o=>o.value===pv)?pv:"";
    }
    $("bulkMove").disabled=!n||!$("bulkTo").value;
    $("bulkFlip").disabled=!n;$("bulkSwap").hidden=bulk.k!=="s";$("bulkSwap").disabled=!n;
    if(!bulkArm)d.textContent="מחיקה";
  }
  $("editS").onclick=()=>setBulk(bulk.k==="s"?null:"s");
  $("editW").onclick=()=>setBulk(bulk.k==="w"?null:"w");
  $("bulkCancel").onclick=()=>setBulk(null);
  $("bulkTo").onchange=renderBulk;$("bulkUnit").onchange=renderBulk;
  $("bulkUnitGo").onclick=async()=>{
    const u=unitById($("bulkUnit").value),ids=[...bulk.sel];if(!u||!ids.length)return;
    const path=Object.assign({},u.path),set=new Set(ids),ops=[];
    ids.forEach(id=>ops.push(b=>b.update(fs.doc("soldiers/"+id),{unit:path})));
    weapons.filter(w=>set.has(w.owner)).forEach(w=>ops.push(b=>b.update(fs.doc("weapons/"+w.id),{unit:path})));
    events.filter(x=>set.has(x.soldierId)).forEach(x=>ops.push(b=>b.update(fs.doc("events/"+x.id),{unit:path})));
    requests.filter(x=>set.has(x.soldierId)).forEach(x=>ops.push(b=>b.update(fs.doc("requests/"+x.id),{unit:path})));
    const b0=$("bulkUnitGo");b0.disabled=true;b0.textContent="מעביר…";
    try{for(let i=0;i<ops.length;i+=400){const b=fs.batch();ops.slice(i,i+400).forEach(f=>f(b));await qc(b.commit());}
      b0.textContent="העברה";setBulk(null);toast(ids.length+" חיילים הועברו ל"+unitLabel(u));}
    catch(e){console.warn(e);b0.textContent="נכשל";setTimeout(()=>{b0.textContent="העברה";renderBulk();},2500);}
  };
  $("bulkMove").onclick=async()=>{
    const to=$("bulkTo").value,ids=[...bulk.sel];if(!to||!ids.length)return;
    const b0=$("bulkMove");b0.disabled=true;b0.textContent="מעביר…";
    const tgt=to==="me"?null:soldiers.find(x=>x.id===to);
    const data=to==="me"?{owner:"",ownerMember:uid,ownerName:(me&&me.name)||"",prevOwnerName:""}:{owner:to,ownerMember:"",ownerName:"",prevOwnerName:"",unit:tgt.unit};
    try{for(let i=0;i<ids.length;i+=400){const b=fs.batch();ids.slice(i,i+400).forEach(id=>b.update(fs.doc("weapons/"+id),data));await qc(b.commit());}
      b0.textContent="העברה";setBulk(null);}
    catch(e){console.warn(e);b0.textContent="נכשל";setTimeout(()=>{b0.textContent="העברה";renderBulk();},2500);}
  };
  $("bulkFlip").onclick=async()=>{
    const ids=[...bulk.sel];if(!ids.length)return;
    const isS=bulk.k==="s",col=isS?"soldiers/":"weapons/",arr=isS?soldiers:weapons;
    const b0=$("bulkFlip");b0.disabled=true;
    try{for(let i=0;i<ids.length;i+=400){const b=fs.batch();
        ids.slice(i,i+400).forEach(id=>{const x=arr.find(o=>o.id===id);if(!x)return;
          if(isS)b.update(fs.doc(col+id),{name:flipHeb(x.name||"")});
          else b.update(fs.doc(col+id),{type:flipHeb(x.type||"")});});
        await qc(b.commit());}
      toast("השם הופך ב-"+ids.length+(isS?" חיילים":" פריטים"));}
    catch(e){console.warn(e);toast(errMsg(e));}
    b0.disabled=false;
  };
  // "כהן יוסי" → "יוסי כהן"; a family name that opens with בן / אבו / אל / דה / ואן / פון keeps its two words together
  function swapName(n){const w=String(n||"").trim().split(/\s+/).filter(Boolean);if(w.length<2)return n;
    const k=/^(בן|בר|אבו|אבן|אל|דה|דל|ואן|פון|לה|די)$/.test(w[0])&&w.length>2?2:1;return w.slice(k).concat(w.slice(0,k)).join(" ");}
  $("bulkSwap").onclick=async()=>{
    const ids=[...bulk.sel];if(!ids.length)return;const b0=$("bulkSwap");b0.disabled=true;
    try{for(let i=0;i<ids.length;i+=400){const b=fs.batch();
        ids.slice(i,i+400).forEach(id=>{const x=soldiers.find(o=>o.id===id);if(x&&x.name)b.update(fs.doc("soldiers/"+id),{name:swapName(x.name)});});
        await qc(b.commit());}
      toast("הוחלף סדר השם ב-"+ids.length+" חיילים");}
    catch(e){console.warn(e);toast(errMsg(e));}
    b0.disabled=false;};
  $("bulkAll").onclick=()=>{
    const all=bulk.vis.length&&bulk.vis.every(id=>bulk.sel.has(id));
    bulk.vis.forEach(id=>all?bulk.sel.delete(id):bulk.sel.add(id));
    bulk.k==="s"?renderS():renderW();
  };
  $("bulkDel").onclick=async()=>{
    const d=$("bulkDel"),ids=[...bulk.sel];if(!ids.length)return;
    if(!bulkArm){d.textContent="למחוק "+ids.length+"? לחצו שוב";d.classList.add("armed");
      bulkArm=setTimeout(()=>{bulkArm=null;d.classList.remove("armed");renderBulk();},4000);return;}
    clearTimeout(bulkArm);bulkArm=null;d.classList.remove("armed");d.disabled=true;d.textContent="מוחק…";
    const ops=[],isS=bulk.k==="s",idSet=new Set(ids);
    const gone={at:Date.now(),reason:"לפני מחיקה של "+ids.length+(isS?" חיילים":' אמל"ח'),soldiers:isS?soldiers.filter(x=>idSet.has(x.id)):[],weapons:isS?weapons.filter(w=>idSet.has(w.owner)):weapons.filter(w=>idSet.has(w.id))};
    await bkSave(gone.reason);
    if(bulk.k==="s"){
      ids.forEach(id=>{ops.push(b=>b.delete(fs.doc("soldiers/"+id)));
        const sn=(soldiers.find(x=>x.id===id)||{}).name||"";
        weapons.filter(w=>w.owner===id).forEach(w=>ops.push(b=>b.update(fs.doc("weapons/"+w.id),{owner:"",prevOwnerName:sn})));});
    }else ids.forEach(id=>ops.push(b=>b.delete(fs.doc("weapons/"+id))));
    try{for(let i=0;i<ops.length;i+=400){const b=fs.batch();ops.slice(i,i+400).forEach(f=>f(b));await qc(b.commit());}setBulk(null);undoBar((isS?"נמחקו "+ids.length+" חיילים":'נמחקו '+ids.length+' אמל"ח'),gone);}
    catch(e){console.warn(e);d.disabled=false;d.textContent="המחיקה נכשלה";setTimeout(renderBulk,2500);}
  };
  addEventListener("hashchange",()=>{if(bulk.k)setBulk(null);});
  /* ---- backups: copies of the soldiers and weapons kept on this phone, so a mistaken delete can be brought back ---- */
  const BK="mp-backups",BK_KEEP=30;
  const bkKey=at=>location.origin+"/mp-bk/"+at;
  async function bkSave(reason){
    try{
      if(!("caches" in window)||!soldiersLoaded||(!soldiers.length&&!weapons.length))return;
      const at=Date.now(),c=await caches.open(BK);
      const body=JSON.stringify({at,reason,by:(me&&me.name)||"",soldiers,weapons,events,requests});
      await c.put(new Request(bkKey(at)),new Response(body,{headers:{"content-type":"application/json"}}));
      const ks=(await c.keys()).map(r=>({r,at:+r.url.split("/").pop()||0})).sort((a,b)=>b.at-a.at);
      for(const k of ks.slice(BK_KEEP))await c.delete(k.r);
    }catch(e){console.warn("backup",e);}
  }
  async function bkList(){
    try{if(!("caches" in window))return [];const c=await caches.open(BK);const out=[];
      for(const r of await c.keys()){try{const j=await (await c.match(r)).json();if(j&&(j.soldiers||j.weapons||j.events))out.push(j);}catch(_){}}
      return out.sort((a,b)=>(b.at||0)-(a.at||0));}catch(_){return [];}
  }
  // an automatic copy about once an hour while the app is open and up to date
  let bkLast=0;try{bkLast=+localStorage.getItem("bkLast")||0;}catch(_){}
  function bkTick(){
    if(!ready||!soldiersLoaded||!navigator.onLine||Date.now()-bkLast<3600e3)return;
    bkLast=Date.now();try{localStorage.setItem("bkLast",String(bkLast));}catch(_){}
    bkSave("גיבוי אוטומטי");
  }
  setInterval(bkTick,60e3);setTimeout(bkTick,15e3);
  // what in a backup no longer exists: only that comes back, nothing that exists is overwritten
  function bkPlan(bk){
    const haveS=new Set(soldiers.map(x=>x.id)),haveW=new Map(weapons.map(x=>[x.id,x]));
    const ok=x=>x&&x.id&&(!x.unit||inScope(x.unit));
    const S=(bk.soldiers||[]).filter(x=>ok(x)&&!haveS.has(x.id));
    const W=(bk.weapons||[]).filter(x=>ok(x)&&!haveW.has(x.id));
    const haveE=new Set(events.map(x=>x.id)),haveR=new Set(requests.map(x=>x.id));
    const E=(bk.events||[]).filter(x=>ok(x)&&!haveE.has(x.id));
    const R=(bk.requests||[]).filter(x=>ok(x)&&!haveR.has(x.id));
    const back=new Set(S.map(x=>x.id));
    // weapons that stayed but lost their owner when the soldier was deleted: give them back to him
    const L=(bk.weapons||[]).filter(x=>x&&x.owner&&back.has(x.owner)&&haveW.has(x.id)&&!haveW.get(x.id).owner);
    return {S,W,E,R,L};
  }
  async function bkApply({S,W,E=[],R=[],L}){
    const clean=x=>{const o={};for(const k in x)if(k!=="id"&&typeof x[k]!=="function")o[k]=x[k];o.addedBy=uid;o.restoredAt=Date.now();return o;};
    const ops=[];
    S.forEach(x=>ops.push(b=>b.set(fs.doc("soldiers/"+x.id),clean(x))));
    W.forEach(x=>ops.push(b=>b.set(fs.doc("weapons/"+x.id),clean(x))));
    E.forEach(x=>ops.push(b=>b.set(fs.doc("events/"+x.id),clean(x))));
    R.forEach(x=>ops.push(b=>b.set(fs.doc("requests/"+x.id),clean(x))));
    L.forEach(x=>ops.push(b=>b.update(fs.doc("weapons/"+x.id),{owner:x.owner,prevOwnerName:firebase.firestore.FieldValue.delete()})));
    for(let i=0;i<ops.length;i+=400){const b=fs.batch();ops.slice(i,i+400).forEach(f=>f(b));const r=await qc(b.commit());if(r===false)throw new Error("נכשל");}
  }
  function undoBar(msg,gone){
    let u=$("undoBar");if(u)u.remove();
    u=document.createElement("div");u.id="undoBar";u.className="undobar";
    const t=document.createElement("span");t.textContent=msg;
    const b=document.createElement("button");b.type="button";b.textContent="ביטול";
    b.onclick=async()=>{b.disabled=true;b.textContent="מחזיר…";
      try{await bkApply(bkPlan(gone));u.remove();toast("הוחזר");}catch(e){console.warn(e);b.disabled=false;b.textContent="נסו שוב";}};
    u.append(t,b);document.body.append(u);
    setTimeout(()=>{if(u.isConnected&&!b.disabled)u.remove();},12000);
  }
  const bkWhen=at=>{const d=new Date(at),p=n=>String(n).padStart(2,"0");return p(d.getDate())+"/"+p(d.getMonth()+1)+" "+p(d.getHours())+":"+p(d.getMinutes());};
  async function bkOpenUI(){
    let o=$("bkOver");
    if(!o){o=document.createElement("div");o.id="bkOver";o.className="bkover";document.body.append(o);o.addEventListener("click",e=>{if(e.target===o)o.hidden=true;});}
    o.hidden=false;o.textContent="";
    const card=document.createElement("div");card.className="bkcard";o.append(card);
    const head=document.createElement("div");head.className="bkhead";
    const ttl=document.createElement("b");ttl.textContent="שחזור נתונים שנמחקו";
    const x=document.createElement("button");x.className="bkx";x.type="button";x.textContent="✕";x.setAttribute("aria-label","סגירה");x.onclick=()=>{o.hidden=true;};
    head.append(ttl,x);card.append(head);
    const body=document.createElement("div");body.style.display="grid";body.style.gap="8px";card.append(body);
    const mini=t=>{const m=document.createElement("div");m.className="mini";m.textContent=t;return m;};
    const showPlan=(bk,label)=>{
      body.textContent="";const P=bkPlan(bk);
      const h=document.createElement("b");h.textContent=label;body.append(h);
      if(!P.S.length&&!P.W.length&&!P.E.length&&!P.R.length&&!P.L.length){body.append(mini("כל מה שבגיבוי הזה כבר קיים, אין מה להחזיר."));}
      else{
        body.append(mini("מה שמסומן יוחזר. רק דברים שכבר לא קיימים, שום דבר קיים לא יידרס."));
        const groups=[["S","חיילים (כולל הפערים וההערות שלהם)",P.S],["W",'אמל"ח'+(P.L.length?" (ועוד "+P.L.length+" שיחזרו לבעלים שלהם)":""),P.W],["E",'היעדרויות, לו"ז, כושר ושאר האירועים',P.E],["R",'בקש"צים ורפואה',P.R]];
        const on={};
        groups.forEach(([k,t,arr])=>{if(!arr.length&&!(k==="W"&&P.L.length))return;on[k]=true;
          const l=document.createElement("label");l.className="allday";const c=document.createElement("input");c.type="checkbox";c.checked=true;c.onchange=()=>{on[k]=c.checked;};
          l.append(c," "+arr.length+" "+t);body.append(l);
          if(k==="S"&&arr.length){const ul=document.createElement("ul");ul.className="bknames";
            arr.slice().sort((a,b)=>String(a.name||"").localeCompare(String(b.name||""),"he")).forEach(s=>{const li=document.createElement("li");li.textContent=(s.name||"(ללא שם)")+(s.squad?" · "+s.squad:"");ul.append(li);});body.append(ul);}});
        const go=document.createElement("button");go.type="button";go.className="primary";go.textContent="החזר";
        go.onclick=async()=>{if(!navigator.onLine){toast("צריך אינטרנט כדי לשחזר");return;}
          const Q={S:on.S?P.S:[],W:on.W?P.W:[],E:on.E?P.E:[],R:on.R?P.R:[],L:on.W&&on.S?P.L:[]};
          go.disabled=true;go.textContent="מחזיר…";
          try{await bkApply(Q);body.textContent="";const d=document.createElement("b");d.textContent="✓ הוחזרו "+Q.S.length+" חיילים, "+Q.W.length+' אמל"ח, '+Q.E.length+" אירועים ו-"+Q.R.length+' בקש"צים';body.append(d);
            const cl=document.createElement("button");cl.type="button";cl.className="ghost";cl.textContent="סגירה";cl.onclick=()=>{o.hidden=true;};body.append(cl);return;}
          catch(e){console.warn(e);go.disabled=false;go.textContent="השחזור נכשל, נסו שוב";}};
        body.append(go);
      }
      const back=document.createElement("button");back.type="button";back.className="ghost";back.textContent="חזרה לרשימה";back.onclick=list;body.append(back);
    };
    const fileBtn=()=>{
      const l=document.createElement("label");l.className="ghost bkfile btn";l.textContent="שחזור מקובץ גיבוי";
      const f=document.createElement("input");f.type="file";f.accept=".json,application/json";f.hidden=true;l.append(f);
      f.onchange=async()=>{const fl=f.files[0];if(!fl)return;try{const j=JSON.parse(await fl.text());if(!j||!(j.soldiers||j.weapons||j.events))throw 0;showPlan(j,"קובץ: "+fl.name);}catch(_){toast("זה לא קובץ גיבוי");}};
      return l;
    };
    async function list(){
      body.textContent="";body.append(mini("גיבויים שנשמרו בטלפון הזה. בוחרים גיבוי ורואים מה ממנו כבר לא קיים, רק זה יוחזר."));
      const all=await bkList();
      if(!all.length)body.append(mini("עוד אין גיבויים בטלפון הזה. מעכשיו נשמר גיבוי אוטומטי כל שעה, ותמיד לפני מחיקה מרובה."));
      all.forEach(bk=>{
        const P=bkPlan(bk),n=P.S.length+P.W.length+P.E.length+P.R.length;
        const r=document.createElement("button");r.type="button";r.className="bkrow"+(n?"":" none");
        const b=document.createElement("b");b.textContent=bkWhen(bk.at)+" · "+(bk.reason||"גיבוי");
        r.append(b,mini((bk.soldiers||[]).length+" חיילים, "+(bk.weapons||[]).length+' אמל"ח · '+(n?"חסרים עכשיו: "+P.S.length+" חיילים, "+P.W.length+' אמל"ח, '+P.E.length+" אירועים, "+P.R.length+' בקש"צים':"הכול קיים")));
        r.onclick=()=>showPlan(bk,bkWhen(bk.at)+" · "+(bk.reason||"גיבוי"));
        body.append(r);
      });
      body.append(fileBtn());
    }
    list();
  }
  $("bkOpen").onclick=bkOpenUI;

  function renderS(){
    if($("v-soldiers").hidden){counts();return;}
    const q=$("qS").value.trim().toLowerCase(),ul=$("listS");ul.textContent="";if(bulk.k==="s")bulk.vis=[];
    const S=vis(soldiers),len=myLen();
    const fv=squadSelect($("fS"),v=>v==="*"?S.length:S.filter(s=>sqOk(s,v)).length);
    S.filter(s=>sqOk(s,fv)&&(!q||(s.name||"").toLowerCase().includes(q)||(s.num||"").includes(q))).forEach(s=>{
      const li=el("li","tap"+(bulk.k==="s"&&bulk.sel.has(s.id)?" picked":""));
      li.onclick=()=>{if(bulk.k==="s"){toggleSel(s.id);return;}location.hash="soldier-"+s.id;};
      if(bulk.k==="s"){const cb=el("span","pick");cb.textContent=bulk.sel.has(s.id)?"✓":"";li.append(cb);}
      bulk.vis.push(s.id);
      const info=el("div","info");info.append(nameWithNote(s),el("div","n2",s.num));
      const W=vis(weapons).filter(w=>w.owner===s.id).length,P=vis(requests).filter(r=>r.soldierId===s.id&&isPend(r)).length;
      const meta=[];if(len<5&&s.unit){const t=LV.slice(Math.max(len,0)).filter(k=>s.unit[k]).map(k=>lvText(k,s.unit[k],s.unit)).join(" · ");if(t)meta.push(t);}
      {const q=sqName(s);if(q)meta.unshift(q);}
      if(s.role&&s.role!=="חייל")meta.unshift(s.role);
      if(W)meta.push(W+' אמל"ח');if(P)meta.push(P+" בקשות ממתינות");
      if(meta.length)info.append(el("div","n3",meta.join(" · ")));
      if(s.memberId)info.querySelector(".n1").append(el("span","appuser"," 📱"));
      li.append(avatar(s.photo,"sm"),info);if(bulk.k!=="s")li.append(el("span","mini","‹"));ul.append(li);
    });
    $("emptyS").hidden=S.length>0;counts();if(bulk.k==="s")renderBulk();
  }
  $("qS").oninput=renderS;$("fS").onchange=renderS;
  let photoData="";
  $("sPhoto").onchange=e=>{
    const f=e.target.files[0];if(!f)return;
    const img=new Image(),url=URL.createObjectURL(f);
    img.onload=()=>{const s=240,c=document.createElement("canvas");c.width=c.height=s;const m=Math.min(img.width,img.height);
      c.getContext("2d").drawImage(img,(img.width-m)/2,(img.height-m)/2,m,m,0,0,s,s);
      photoData=c.toDataURL("image/jpeg",0.75);URL.revokeObjectURL(url);
      const p=$("sPrev");p.innerHTML="";p.style.backgroundImage="url("+photoData+")";p.style.backgroundSize="cover";};
    img.onerror=()=>showErr("sErr","לא ניתן לקרוא את הקובץ. נסו תמונה אחרת.");
    img.src=url;
  };
  function resetS(){$("formS").reset();photoData="";const p=$("sPrev");p.style.backgroundImage="";p.innerHTML=personSvg;showErr("sErr","");$("formS").hidden=true;$("openS").hidden=false;}
  resetS();
  $("openS").onclick=()=>{
    if(!unitOptions($("sUnitSel"))){toast(mgr()?"קודם צריך לפתוח מסגרת (פלוגה/מחלקה). מעבירים אותך למסך המסגרות.":"אין מסגרת פתוחה. פנו למפקד.");if(mgr())setTimeout(()=>{location.hash="units";},900);return;}
    $("formS").hidden=false;$("openS").hidden=true;$("sName").focus();
  };
  $("cancelS").onclick=resetS;

  /* ---------- PDF import ---------- */
  let impRows=[];
  const loadScript=src=>new Promise((res,rej)=>{const sc=document.createElement("script");sc.src=src;sc.onload=res;sc.onerror=rej;document.head.append(sc);});
  async function pdfLib(){
    if(!window.pdfjsLib){
      await loadScript("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js");
      window.pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    }
    return window.pdfjsLib;
  }
  const HEB=/[֐-׿]/;
  const NOT_NAME=new Set(['שם','שם פרטי','שם משפחה','שם מלא','מספר אישי','מ.א','מ"א','מא','טלפון','פלאפון','נייד','דרגה','תפקיד','מחלקה','כיתה','פלוגה','סטטוס','הערות','מס','מס"ד','מספר',
    'טוראי','טור','רב"ט','רבט','סמל','סמ"ר','סמר','רס"ל','רסל','רס"ר','רסר','סג"מ','סגמ','סגן','סרן','רס"ן','לוחם','לוחמת','מ"כ','מכ','מ"מ','ממ','סמ"פ','מ"פ','קשר','חובש','נהג','צלף','מקלען','נגביסט','מטול','רוגר','מאגיסט']);
  const cleanWord=t=>t.replace(/["'׳״.]/g,"").trim();
  const PHONE_RE=/(?:\+972[\s-]?|0)5\d[\s-]?\d{3}[\s-]?\d{4}/;
  const PID_RE=/^\d{7}$/;
  const IGNORE_COL=/מס"?ד|^מס'?$|^#$|דרגה|תפקיד|הערות|כיתה|מחלקה|פלוגה|סטטוס|ת\.?ז|תעודת/;
  // free-form fallback when there is no header row
  function rowToSoldier(cells){
    const text=cells.join("  ");
    const phM=text.match(PHONE_RE);
    const phone=phM?phM[0].replace(/[\s-]/g,"").replace(/^\+972/,"0"):"";
    const rest=phM?text.replace(phM[0]," "):text;
    const pidM=rest.match(/(?:^|\D)(\d{7})(?!\d)/);if(!pidM)return null;
    const parts=[];
    cells.forEach(c=>{c.split(/\s{2,}/).forEach(t=>{t=t.trim();if(!t||!HEB.test(t)||/\d{3,}/.test(t))return;
      const cw=cleanWord(t);if(NOT_NAME.has(t)||NOT_NAME.has(cw))return;parts.push(t);});});
    return {pid:pidM[1],name:parts.slice(0,3).join(" ").replace(/\s+/g," ").trim(),phone,weapons:[]};
  }
  const SWAP={"(":")",")":"(","[":"]","]":"[","{":"}","}":"{","<":">",">":"<"};
  const flipTok=w=>{if(!HEB.test(w)){return /[0-9A-Za-z]/.test(w)?w:[...w].reverse().map(c=>SWAP[c]||c).join("");}const runs=w.match(/\d+(?:[.,/]\d+)*|[^\d]+/g)||[w];
    return runs.reverse().map(r=>/^\d/.test(r)?r:[...r].reverse().map(c=>SWAP[c]||c).join("")).join("");};
  const flipHeb=t=>t.split(" ").map(flipTok).reverse().join(" ");
  // read every text item with its position (x0..x1, baseline y)
  async function readPdf(file){
    const lib=await pdfLib();
    const doc=await lib.getDocument({data:await file.arrayBuffer()}).promise;
    const pages=[];
    for(let pn=1;pn<=doc.numPages;pn++){
      const page=await doc.getPage(pn);const tc=await page.getTextContent();
      pages.push(tc.items.filter(i=>i.str&&i.str.trim()).map(i=>({s:i.str,x:i.transform[4],w:Math.abs(i.width||0),y:i.transform[5],h:Math.abs(i.transform[3]||i.height||8)})));
    }
    return pages;
  }
  function toLines(items){
    const hs=items.map(i=>i.h).sort((a,b)=>a-b),hMed=hs[Math.floor(hs.length/2)]||8;
    const tol=Math.max(0.8,hMed*0.45);
    const sorted=items.slice().sort((a,b)=>b.y-a.y);
    const lines=[];
    sorted.forEach(it=>{const L=lines.find(l=>Math.abs(l.y-it.y)<=tol);if(L)L.items.push(it);else lines.push({y:it.y,items:[it]});});
    lines.sort((a,b)=>b.y-a.y);
    lines.forEach(l=>l.items.sort((a,b)=>a.x-b.x));
    return lines;
  }
  // column starts for three header alignments; pick the one that keeps 7-digit numbers whole
  function grids(head){
    const H=head.slice().sort((a,b)=>a.x-b.x).map(h=>({t:h.s,x0:h.x,x1:h.x+h.w,c:h.x+h.w/2}));
    const gaps=H.slice(1).map((h,i)=>h.c-H[i].c).sort((a,b)=>a-b);const gap=gaps[Math.floor(gaps.length/2)]||20;
    const mk=starts=>({H,starts,end:starts[starts.length-1]+gap});
    const pad=Math.min(1.2,gap*0.06);
    return [
      mk(H.map(h=>h.x0-pad)),
      mk(H.map((h,i)=>i?H[i-1].x1+pad:h.x0-pad)),
      mk(H.map((h,i)=>i?(H[i-1].c+h.c)/2:h.c-gap/2))
    ];
  }
  const colOf=(g,x)=>{if(x<g.starts[0])return -1;if(x>=g.end)return -2;let i=0;while(i+1<g.starts.length&&x>=g.starts[i+1])i++;return i;};
  function cellsOf(line,g){
    const m=new Map();
    const add=(c,t)=>{m.set(c,(m.get(c)||"")+t);};
    line.items.forEach(it=>{
      const s=it.s;
      if(HEB.test(s)||!it.w||s.length<2){add(colOf(g,it.x+it.w/2),(m.has(colOf(g,it.x+it.w/2))?" ":"")+s);return;}
      const cw=it.w/s.length;let last=null;
      [...s].forEach((ch,k)=>{const c=colOf(g,it.x+cw*(k+0.5));if(last!==null&&c!==last&&m.has(c))add(c," ");add(c,ch);last=c;});
    });
    m.forEach((v,k)=>m.set(k,v.replace(/\s+/g," ").trim()));
    return m;
  }
  // some PDFs store Hebrew in visual (reversed) order: detect by final letters at word starts
  function hebReversed(strs){
    let st=0,en=0;
    strs.forEach(s=>s.split(/\s+/).forEach(w=>{if(w.length<2||!HEB.test(w))return;if(/^[ךםןףץ]/.test(w))st++;if(/[ךםןףץ]$/.test(w))en++;}));
    return st>en;
  }
  const PID_IN=/(?:^|\D)\d{7}(?!\d)/;
  function extract(pages){
    const out=[];let lastHead=null;
    const allStr=[];pages.forEach(p=>p.forEach(i=>allStr.push(i.s)));
    const rev=hebReversed(allStr);
    const fx=t=>rev?flipHeb(t):t;
    pages.forEach(items=>{
      const lines=toLines(items);
      const first=lines.findIndex(l=>PID_IN.test(l.items.map(i=>i.s).join(" ")));
      if(first<0)return;
      let head=null;
      for(let i=Math.max(0,first-3);i<first;i++){
        const n=lines[i].items.filter(it=>/[A-Za-z֐-׿]/.test(it.s)).length;
        if(n>=2&&(!head||n>head.n))head={n,items:lines[i].items};
      }
      if(head)lastHead=head.items;
      if(!lastHead){
        lines.slice(first).forEach(l=>{const r=rowToSoldier(l.items.slice().sort((a,b)=>b.x-a.x).map(x=>fx(x.s)));if(r)out.push(r);});
        return;
      }
      const data=lines.slice(first).filter(l=>PID_IN.test(l.items.map(i=>i.s).join(" ")));
      let best=null;
      grids(lastHead).forEach(g=>{let sc=0;data.forEach(l=>{cellsOf(l,g).forEach(v=>{if(/^\d{7}$/.test(v))sc++;});});if(!best||sc>best.sc)best={sc,g};});
      const g=best.g,heads=g.H.map(h=>fx(h.t).trim());
      data.forEach(l=>{
        const cells=cellsOf(l,g);
        let pid="",pidCol=null;cells.forEach((v,c)=>{if(!pid&&/^\d{7}$/.test(v)){pid=v;pidCol=c;}});
        if(!pid){const r=rowToSoldier(l.items.map(x=>fx(x.s)));if(r)out.push(r);return;}
        const hdr=c=>c>=0?heads[c]:"";
        const nameCols=[];
        cells.forEach((v,c)=>{if(c===pidCol||!HEB.test(v)||/\d{3,}/.test(v))return;const h=hdr(c);if(/שם/.test(h)||!h||(!IGNORE_COL.test(h)&&!nameCols.length&&c<0))nameCols.push(c);});
        if(!nameCols.length)cells.forEach((v,c)=>{if(!nameCols.length&&c!==pidCol&&HEB.test(v)&&!/\d{3,}/.test(v)&&!IGNORE_COL.test(hdr(c)))nameCols.push(c);});
        const name=nameCols.map(c=>fx(cells.get(c))).join(" ").replace(/\s+/g," ").trim();
        let phone="";const weapons=[];
        cells.forEach((v,c)=>{
          if(c===pidCol||nameCols.includes(c)||!v)return;
          const h=hdr(c);
          if(/טלפון|פלאפון|נייד/.test(h)||PHONE_RE.test(v)){if(!phone)phone=v.replace(/[\s-]/g,"").replace(/^\+972/,"0");return;}
          if(c<0||IGNORE_COL.test(h))return;
          weapons.push({type:h||"נשק",num:HEB.test(v)?fx(v):v});
        });
        out.push({pid,name,phone,weapons});
      });
    });
    return out;
  }
  const sameW=(a,b)=>normU(a.type).toLowerCase()===normU(b.type).toLowerCase()&&normU(a.num)===normU(b.num);
  let typeMap={};
  const renderTypes0=()=>{$("impTypes").hidden=true;};
  const tName=w=>wType(typeMap[w.type]!=null?typeMap[w.type]:w.type);
  function renderTypes(){
    const box=$("impTypes");box.textContent="";
    const keys=Object.keys(typeMap);box.hidden=!keys.length;if(!keys.length)return;
    box.append(el("strong",null,'סוגי האמל"ח שזוהו בקובץ'),el("span","mini","אם שם של סוג יצא הפוך או לא נכון, תקנו אותו כאן והתיקון יחול על כל החיילים."));
    keys.forEach((k,i)=>{
      const r=el("div","typerow");
      const ic=el("div","wicon sm");svgSet(ic,weaponIcon(typeMap[k]));
      const inp=el("input");inp.type="text";inp.id="impt"+i;inp.value=wType(typeMap[k]);
      inp.oninput=()=>{typeMap[k]=inp.value;svgSet(ic,weaponIcon(inp.value));renderImp(true);};
      const fl=el("button","ghost sm","⇄ הפיכה");fl.type="button";fl.title="הפיכת סדר האותיות";
      fl.onclick=()=>{typeMap[k]=flipHeb(wType(typeMap[k]));renderTypes();renderImp(true);};
      r.append(ic,inp,fl);box.append(r);
    });
  }
  /* ---------- free-text weapon lists (e.g. "דו"ח צלם") ---------- */
  let impItems=[],impMode="soldiers";
  const nameToksM=memo(t=>normU(String(t||"").replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\u00a0]/g," ")).replace(/[-–:,.*()"'׳״]/g," ").split(/\s+/).filter(w=>w&&HEB.test(w)).map(w=>w.replace(/ך$/,"כ").replace(/ם$/,"מ").replace(/ן$/,"נ").replace(/ף$/,"פ").replace(/ץ$/,"צ")));
  const nameToks=t=>nameToksM(t).slice();
  function matchOwner(text){
    const w=nameToks(text);if(!w.length)return null;
    if(me&&me.name){const mt=nameToks(me.name);if(w.every(x=>mt.includes(x)))return "me";}
    const c=vis(soldiers).filter(s=>{const st=nameToks(s.name);return w.every(x=>st.includes(x));});
    if(c.length===1)return c[0].id;
    // "ממ פיקודית – סבג": a role before the dash, the name after it
    const m=String(text).split(/\s[–-]\s/);if(m.length>1&&m[m.length-1].trim()&&m[m.length-1].trim()!==String(text).trim())return matchOwner(m[m.length-1]);
    return null;
  }
  /* an item already in the app is the same item when its number matches and it's the same kind of thing,
     even if it was typed differently ("M4" / "נשק", "אמר\"ל" / "אמרל"): an updated list updates, it doesn't duplicate */
  const normTy=t=>wType(t).replace(/["'׳״\s.-]/g,"").toLowerCase();
  const normNum=n=>String(n||"").replace(/\s+/g,"").toUpperCase();
  function sameItem(known,type,num,holder){const n=normNum(num);if(!n)return null;
    const exact=known.filter(k=>normNum(k.num)===n&&normTy(k.type)===normTy(type));if(exact.length)return exact.find(k=>k.owner===holder)||exact[0];
    const k0=weaponKind(type),gen=t=>/^נשק/.test(wType(t));
    const C=known.filter(k=>{if(normNum(k.num)!==n&&normNum(k.num).replace(/^0+/,"")!==n.replace(/^0+/,""))return false;
      const kk=weaponKind(k.type);return kk===k0||(gen(k.type)&&k0==="rifle")||(gen(type)&&kk==="rifle");});
    if(C.length===1)return C[0];if(C.length>1)return C.find(k=>k.owner===holder)||null;return null;}
  // the same "slot" on a soldier: same type name, or a plain נשק and a rifle
  const sameSlot=(a,b)=>normTy(a)===normTy(b)||(/^נשק/.test(wType(a))&&weaponKind(b)==="rifle")||(/^נשק/.test(wType(b))&&weaponKind(a)==="rifle");
  // a newer list gives him another צ' of the same type: the old record becomes the new one (it's a different item now, so its faults/notes go)
  function replaceOld(known,holder,type,num,listed,ops){
    const old=known.filter(k=>k.owner===holder&&sameSlot(k.type,type)&&!listed.has(normNum(k.num)));
    if(old.length!==1)return null;const o=old[0];
    ops.push(b=>b.update(fs.doc("weapons/"+o.id),{num,faults:[],notes:"",mount:"",stored:false,storedAt:0}));o.num=num;return o;}
  function joinItems(arr){
    let t="",prev=null;
    arr.forEach(i=>{if(prev){const gap=Math.min(Math.abs(i.x-(prev.x+prev.w)),Math.abs(prev.x-(i.x+i.w)));t+=gap>Math.max(1,(i.h||8)*0.18)?" ":"";}t+=i.s;prev=i;});
    return t;
  }
  // pdf.js gives logical-order words but leaves stand-alone punctuation unmirrored
  const fixP=i=>(!HEB.test(i.s)&&!/[0-9A-Za-z]/.test(i.s))?Object.assign({},i,{s:[...i.s].reverse().map(c=>SWAP[c]||c).join("")}):i;
  const NUM_RE=/(?:^|[^0-9A-Za-z])(\d[\dA-Za-z]{2,}|\d{1,3}(?:\s\d{3,})+)(?=$|[^0-9A-Za-z])/;
  const clean=t=>t.replace(/[*]/g,"").replace(/^[\s\-–:]+|[\s\-–:]+$/g,"").replace(/\s+/g," ").trim();
  /* ---------- table by name: rows = people, columns = equipment types, cells = serial numbers ---------- */
  function clusterCells(items,rev){
    const a=items.slice().sort((p,q)=>p.x-q.x),cells=[];let cur=null;
    a.forEach(it=>{
      if(cur&&it.x-cur.x1<Math.max(1.5,(it.h||8)*0.5)){cur.items.push(it);cur.x1=Math.max(cur.x1,it.x+it.w);}
      else{cur={items:[it],x0:it.x,x1:it.x+it.w};cells.push(cur);}
    });
    cells.forEach(c=>{c.c=(c.x0+c.x1)/2;
      c.t=(rev?flipHeb(joinItems(c.items)):joinItems(c.items.slice().sort((p,q)=>q.x-p.x).map(fixP))).replace(/\s+/g," ").trim();});
    return cells;
  }
  function parseMatrix(pages){
    const allStr=[];pages.forEach(p=>p.forEach(i=>allStr.push(i.s)));
    const rev=hebReversed(allStr),out=[];
    pages.forEach(pg=>{
      const lines=toLines(pg).map(l=>({y:l.y,cells:clusterCells(l.items,rev)}));
      let hi=-1,hc=null;
      lines.forEach((l,i)=>{const cs=l.cells,nl=cs.filter(c=>/[A-Za-z֐-׿]/.test(c.t)&&!/\d{3,}/.test(c.t)).length;
        if(cs.length>=5&&nl>=cs.length*0.7&&(!hc||cs.length>hc.length)){hc=cs;hi=i;}});
      if(!hc||hc.some(c=>/אישי|מ\.א|מ"א|^מא$|ת\.?ז/.test(c.t)))return;
      const sorted=hc.slice().sort((a,b)=>b.c-a.c),right=sorted[0];
      const nameIsHead=/^שם/.test(right.t);
      const bound=nameIsHead?(sorted[1].x1+right.x0)/2:right.x1;
      const cols=hc.filter(c=>!(nameIsHead&&c===right));
      const skipCol=c=>/פריטים|סה.?כ|^#$|מס.?ד|הערות|דרגה|תפקיד/.test(c.t);
      const rows=[],orphans=[];let done=false;
      lines.slice(hi+1).forEach(l=>{
        if(done)return;
        const nameCells=l.cells.filter(c=>c.c>bound&&HEB.test(c.t)).sort((a,b)=>b.c-a.c);
        const data=l.cells.filter(c=>c.c<=bound);
        if(nameCells.length){
          const name=nameCells.map(c=>c.t).join(" ");
          if(/^סה.?כ/.test(name)||/הערות/.test(name)){done=true;return;}
          // the personal number sits in its own column next to the name (often under a header row of its own)
          const pidC=l.cells.find(c=>c.c>bound&&/^\d{7}$/.test(String(c.t).trim()));
          rows.push({y:l.y,name,pid:pidC?String(pidC.t).trim():"",data:data.map(c=>({y:l.y,c}))});
        }else{
          if(l.cells.some(c=>/הערות/.test(c.t))){done=true;return;}
          orphans.push({y:l.y,data});
        }
      });
      if(rows.length<2)return;
      const gaps=rows.slice(1).map((r,i)=>rows[i].y-r.y).filter(g=>g>0).sort((a,b)=>a-b),sp=gaps[Math.floor(gaps.length/2)]||12;
      orphans.forEach(o=>{let best=null;rows.forEach(r=>{const d=Math.abs(r.y-o.y);if(!best||d<best.d)best={d,r};});
        if(best&&best.d<sp*0.9)o.data.forEach(c=>best.r.data.push({y:o.y,c}));});
      rows.forEach(r=>{
        const by=new Map();
        r.data.forEach(d=>{let bi=0,bd=Infinity;cols.forEach((c,ci)=>{const dd=Math.abs(c.c-d.c.c);if(dd<bd){bd=dd;bi=ci;}});
          if(!by.has(bi))by.set(bi,[]);by.get(bi).push(d);});
        const byPid=r.pid&&vis(soldiers).find(s=>String(s.num||"")===r.pid);
        const own=(byPid&&byPid.id)||matchOwner(r.name)||("new:"+nameToks(r.name).join(" "));
        by.forEach((arr,ci)=>{
          const col=cols[ci];if(skipCol(col))return;
          const text=arr.sort((a,b)=>b.y-a.y).map(d=>d.c.t).join(" ");
          text.split("/").forEach(part=>{
            if(/ללא/.test(part))return;
            const m=part.match(NUM_RE);if(!m)return;
            const num=m[1].replace(/\s+/g," ").trim();
            const heb=clean(part.replace(m[1]," "));
            out.push({type:wType(HEB.test(heb)?heb+" "+col.t:col.t),num,owner:own,pid:r.pid||"",nm:String(r.name||"").replace(/\s*[–-]\s*/g," ").replace(/\s+/g," ").trim(),src:r.name+" · "+col.t+(HEB.test(heb)?" · "+clean(part):""),on:true});
          });
        });
      });
    });
    return out;
  }
  function ownerSelect(id,val){
    const sel=el("select");sel.id=id;
    const o0=el("option",null,"לא חתום");o0.value="";sel.append(o0);
    if(me){const om=el("option",null,"אני ("+(me.name||"")+")");om.value="me";sel.append(om);}
    [...new Set(impItems.filter(i=>i.owner.startsWith("new:")).map(i=>i.owner))].sort().forEach(v=>{const o=el("option",null,"＋ חייל חדש: "+v.slice(4));o.value=v;sel.append(o);});
    vis(soldiers).slice().sort((a,b)=>(a.name||"").localeCompare(b.name||"","he")).forEach(s=>{const o=el("option",null,s.name+(s.squad?" · כיתה "+s.squad:""));o.value=s.id;sel.append(o);});
    sel.value=val||"";return sel;
  }
  function renderItems(){
    const box=$("impList");box.textContent="";
    const on=impItems.filter(i=>i.on);
    $("impTools").hidden=!impItems.length;$("impSave").hidden=!impItems.length;$("impFlip").hidden=true;
    const nm=on.filter(i=>!i.owner).length;
    $("impSave").textContent='שמירת '+on.length+' פריטי אמל"ח'+(nm?" ("+nm+" לא חתומים)":"");$("impSave").disabled=!on.length;
    let lastType=null;
    impItems.forEach((it,i)=>{
      if(it.type!==lastType){lastType=it.type;const h=el("div","imphead");const ic=el("span","wicon sm");svgSet(ic,weaponIcon(it.type));h.append(ic,el("b",null,wType(it.type)));box.append(h);}
      const d=el("div","impitem"+(it.owner?"":" noown"));
      const cb=el("input");cb.type="checkbox";cb.checked=it.on;cb.id="iic"+i;cb.onchange=()=>{it.on=cb.checked;renderItems();};
      const ty=el("input");ty.type="text";ty.value=wType(it.type);ty.id="iit"+i;ty.placeholder="סוג";ty.onchange=()=>{it.type=ty.value.trim()||"נשק";renderItems();};
      const nu=el("input");nu.type="text";nu.className="ltr";nu.value=it.num;nu.id="iin"+i;if(it.nonum)nu.placeholder="ללא מס'";nu.oninput=()=>{it.num=nu.value.trim();};
      const ow=ownerSelect("iio"+i,it.owner);ow.onchange=()=>{it.owner=ow.value;renderItems();};
      d.append(cb,ty,nu,ow,el("span","mini src","בקובץ: "+it.src));
      box.append(d);
    });
  }
  async function saveItems(){
    const importId=newId();
    const unit=pathOf($("impUnit").value);
    if(!unit||!inScope(unit))return showErr("impErr","בחרו מסגרת מהרשימה.");
    const list=impItems.filter(i=>i.on&&(i.num||i.nonum));
    const known=vis(weapons).map(w=>Object.assign({},w)),listedBy=new Map();
    list.forEach(i=>{if(!i.owner||String(i.owner).startsWith("new:"))return;if(!listedBy.has(i.owner))listedBy.set(i.owner,new Set());listedBy.get(i.owner).add(normNum(i.num));});
    const nn=v=>String(v||"").replace(/\s+/g,"");
    const ops=[];let nNew=0,nUpd=0;
    const newSold={};let nSold=0;
    list.forEach(it0=>{
      const it=Object.assign({},it0);
      if(it.owner.startsWith("new:")){const nmv=it.owner.slice(4);
        if(!newSold[nmv]){const sid=newId();newSold[nmv]=sid;nSold++;const pid=it.pid||"",nmShow=it.nm||nmv;ops.push(b=>b.set(fs.doc("soldiers/"+sid),{name:nmShow,num:pid,phone:"",photo:"",unit,addedBy:uid,importId,at:Date.now()}));}
        it.owner=newSold[nmv];}
      const type=wType(it.type);
      const own=it.owner==="me"?{owner:"",ownerMember:uid,ownerName:(me&&me.name)||""}:it.owner?{owner:it.owner,ownerMember:"",ownerName:""}:{owner:"",ownerMember:"",ownerName:""};
      const s=it.owner&&it.owner!=="me"?soldiers.find(x=>x.id===it.owner):null;
      const u=s?s.unit:unit;
      // an item with no number is the same item when the type and the holder match
      const ex=it.num?sameItem(known,type,it.num,it.owner)
        :(it.owner&&it.owner!=="me"&&!it.owner.startsWith("new:"))?vis(weapons).find(w=>!nn(w.num)&&w.owner===it.owner&&wType(w.type).toLowerCase()===type.toLowerCase()):null;
      const realOwner=own.owner&&!String(it0.owner).startsWith("new:")?own.owner:"",listed=realOwner?(listedBy.get(realOwner)||new Set()):null;
      if(ex){nUpd++;const pv=(own.owner||own.ownerMember)?"":(ownerNameOf(ex)||ex.prevOwnerName||"");ops.push(b=>b.update(fs.doc("weapons/"+ex.id),Object.assign({prevOwnerName:pv},own,{unit:u})));
        // a newer list: another item of this type he had and isn't on it any more went back
        if(realOwner&&ex.owner!==realOwner)known.filter(k=>k.id!==ex.id&&k.owner===realOwner&&sameSlot(k.type,type)&&!listed.has(normNum(k.num))).forEach(k=>{k.owner="";ops.push(b=>b.update(fs.doc("weapons/"+k.id),{owner:"",mount:"",prevOwnerName:(soldierById(realOwner)||{}).name||""}));});
        ex.owner=realOwner||ex.owner;}
      else if(realOwner&&it.num&&replaceOld(known,realOwner,type,it.num,listed,ops))nUpd++;
      else{nNew++;ops.push(b=>b.set(fs.doc("weapons/"+newId()),Object.assign({type,num:it.num,unit:u,addedBy:uid,importId,at:Date.now()},own)));}
    });
    const btn=$("impSave");btn.disabled=true;$("impStatus").textContent="שומר…";
    try{
      for(let i=0;i<ops.length;i+=400){const b=fs.batch();ops.slice(i,i+400).forEach(f=>f(b));await qc(b.commit());}
      $("impStatus").textContent="נשמר: "+(nSold?nSold+" חיילים חדשים, ":"")+nNew+' פריטי אמל"ח חדשים'+(nUpd?", "+nUpd+" עודכנו":"")+".";
      impItems=[];impMode="soldiers";$("impFile").value="";renderImp();showErr("impErr","");
    }catch(err){console.warn(err);showErr("impErr",errMsg(err));$("impStatus").textContent="";btn.disabled=false;}
  }
  function renderImp(keepTypes){
    if(impMode==="items"){renderTypes0();renderItems();return;}
    $("impFlip").hidden=false;
    if(!keepTypes)renderTypes();
    const box=$("impList");box.textContent="";
    const sel=impRows.filter(r=>r.on);
    $("impTools").hidden=!impRows.length;$("impSave").hidden=!impRows.length;
    const nw=sel.reduce((n,r)=>n+r.weapons.length,0),ns=sel.filter(r=>!r.dup).length;
    const nu=sel.filter(r=>r.dup&&r.det).length;
    $("impSave").textContent="שמירה: "+[ns?ns+" חיילים חדשים":"",nu?nu+" עדכוני פרטים":"",nw?nw+' פריטי אמל"ח':""].filter(Boolean).join(", ");
    $("impSave").disabled=!sel.length;
    impRows.forEach((r,i)=>{
      const d=el("div","improw"+(r.dup?" dup":""));
      const cb=el("input");cb.type="checkbox";cb.checked=r.on;cb.id="impc"+i;cb.onchange=()=>{r.on=cb.checked;renderImp();};
      const nm=el("input");nm.type="text";nm.value=r.name;nm.placeholder="שם";nm.id="impn"+i;nm.oninput=()=>{r.name=nm.value;};
      const pd=el("input");pd.type="text";pd.className="ltr";pd.value=r.pid;pd.id="impp"+i;pd.inputMode="numeric";pd.oninput=()=>{r.pid=pd.value.trim();};
      const ph=el("input");ph.type="tel";ph.className="ltr";ph.value=r.phone;ph.placeholder="טלפון";ph.id="imph"+i;ph.oninput=()=>{r.phone=ph.value.trim();};
      d.append(cb,nm,pd,ph);
      if(r.dup)d.append(el("span","mini warnnote",r.det?"קיים, יתעדכנו הפרטים שלו":'החייל כבר קיים, יתעדכן רק האמל"ח שלו'));
      if(r.det){const x=r.det,bits=[];if(x.address)bits.push("🏠 "+x.address);x.parents.forEach(p=>{if(p.phone||p.name)bits.push((p.who||"")+(p.name?" "+p.name:"")+(p.phone?" "+p.phone:""));});if(x.emerg.phone)bits.push("חירום "+x.emerg.phone);
        if(bits.length)d.append(el("span","mini impdet",bits.join(" · ")));}
      if(r.weapons.length){const w=el("div","impw");r.weapons.forEach(x=>{const c=el("span","chip");c.append(el("b",null,tName(x)+": "),el("span","ltrnum",x.num));w.append(c);});d.append(w);}
      box.append(d);
    });
  }
  $("openImp").onclick=()=>{
    if(!unitOptions($("impUnit"))){toast("קודם צריך לפתוח מסגרת (פלוגה/מחלקה) במסך ניהול מסגרות.");return;}
    $("impPanel").hidden=false;$("openImp").hidden=true;showErr("impErr","");
  };
  /* undo last import: everything I added in the latest import (or the latest burst of additions) */
  function lastImportDocs(){
    const mine=[...soldiers.map(x=>({c:"soldiers",d:x})),...weapons.map(x=>({c:"weapons",d:x}))].filter(o=>o.d.addedBy===uid&&o.d.at);
    if(!mine.length)return [];
    const newest=mine.reduce((a,b)=>a.d.at>b.d.at?a:b);
    if(newest.d.importId)return mine.filter(o=>o.d.importId===newest.d.importId);
    return mine.filter(o=>!o.d.importId&&newest.d.at-o.d.at<15000);
  }
  $("impUndo").onclick=()=>{
    const docs=lastImportDocs(),box=$("undoBox");box.textContent="";box.hidden=false;
    if(!docs.length){box.append(el("div",null,"לא נמצא ייבוא לביטול."));return;}
    const S=docs.filter(o=>o.c==="soldiers"),W=docs.filter(o=>o.c==="weapons");
    box.append(el("strong",null,"יימחקו "+S.length+" חיילים ו-"+W.length+' פריטי אמל"ח שנוספו בייבוא האחרון:'));
    const ul=el("div","mini undolist");ul.textContent=[...S.map(o=>o.d.name+" ("+o.d.num+")"),...W.map(o=>wType(o.d.type)+" "+o.d.num)].join(" · ");box.append(ul);
    const row=el("div","ubtns");
    const go=el("button","reject sm","מחיקה");go.type="button";
    const no=el("button","linkbtn muted","ביטול");no.type="button";no.onclick=()=>{box.hidden=true;};
    go.onclick=async()=>{go.disabled=true;go.textContent="מוחק…";
      const ops=docs.map(o=>b=>b.delete(fs.doc(o.c+"/"+o.d.id)));
      const sids=new Set(S.map(o=>o.d.id));
      weapons.filter(w=>sids.has(w.owner)&&!docs.some(o=>o.d.id===w.id)).forEach(w=>ops.push(b=>b.update(fs.doc("weapons/"+w.id),{owner:"",prevOwnerName:ownerNameOf(w)||w.prevOwnerName||""})));
      try{for(let i=0;i<ops.length;i+=400){const b=fs.batch();ops.slice(i,i+400).forEach(f=>f(b));await qc(b.commit());}
        box.textContent="";box.append(el("div",null,"הייבוא בוטל."));}
      catch(e){console.warn(e);go.disabled=false;go.textContent="מחיקה";showErr("impErr",errMsg(e));}
    };
    row.append(go,no);box.append(row);
  };
  $("impClose").onclick=()=>{$("impPasteBox").hidden=true;$("impPasteBtn").hidden=false;$("impText").value="";$("impUrl").value="";$("impPanel").hidden=true;$("openImp").hidden=false;impRows=[];impItems=[];impMode="soldiers";typeMap={};$("impFile").value="";$("impStatus").textContent="";renderImp();};
  $("impFile").onchange=async e=>{
    const f=e.target.files[0];if(!f)return;
    if(/\.(xlsx|xls|csv)$/i.test(f.name)||/sheet|excel|csv/.test(f.type))return importSheet(f);
    if(/^image\//.test(f.type))return importPhoto(f);
    await importFrom(()=>readPdf(f),"לא הצלחתי לקרוא את הקובץ. ודאו שזה PDF תקין ושיש חיבור לאינטרנט.");
  };
  /* ---------- personal details from a table, a list of "label: value" cards, or a photo of one ---------- */
  // what a column title / a label means
  function detField(t){
    t=String(t||"").replace(/[:：*]/g," ").replace(/\s+/g," ").trim();if(!t)return null;
    const tel=/טל|נייד|פלאפון|פלא|מספר טלפון|טלפון|מס'? ?טל|phone/i.test(t);
    if(/חירום/.test(t))return tel&&!/שם/.test(t)?"emergT":/שם/.test(t)&&tel?"emerg":tel?"emergT":"emerg";
    if(/אמא|^אם\b|\bאם$|אמ"?א/.test(t))return /שם/.test(t)&&tel?"mother":tel?"motherT":/שם/.test(t)?"motherN":"mother";
    if(/אבא|^אב\b|\bאב$/.test(t))return /שם/.test(t)&&tel?"father":tel?"fatherT":/שם/.test(t)?"fatherN":"father";
    if(/הור/.test(t))return "parent";
    if(/אישי|מ\.?א\.?$|^מ\.?א|ת\.?ז/.test(t))return "pid";
    if(/שם פרטי/.test(t))return "first";
    if(/שם משפחה/.test(t))return "last";
    if(/^שם|שם מלא|שם החייל/.test(t))return "name";
    if(/כתובת|רחוב/.test(t))return "street";
    if(/מגורים|עיר|ישוב|יישוב|מקום/.test(t))return "city";
    if(/כיתה/.test(t))return "squad";
    if(tel)return "phone";
    return null;
  }
  const phoneOf=v=>{const m=String(v||"").replace(/[^\d+]/g," ").match(/\+?\d[\d ]{7,}\d/);return m?m[0].replace(/\s+/g,""):"";};
  const nameOf=v=>String(v||"").replace(/\+?\d[\d\s-]{6,}\d/g," ").replace(/[-–:,]/g," ").split(/\s+/).filter(w=>/[\u0590-\u05ffA-Za-z]{2,}/.test(w)&&!/^[a-z]{1,4}$/.test(w)).join(" ").trim();
  // fields → one record in the soldier's shape
  function detRecord(F){
    const r={name:"",pid:"",phone:"",address:"",parents:[{who:"אבא",name:"",phone:""},{who:"אמא",name:"",phone:""}],emerg:{name:"",phone:""},squad:""};
    const put=(k,v)=>{v=String(v||"").trim();if(!v)return;
      if(k==="name")r.name=v;else if(k==="first")r.name=(v+" "+r.name).trim();else if(k==="last")r.name=(r.name+" "+v).trim();
      else if(k==="pid")r.pid=v.replace(/\D/g,"");else if(k==="phone")r.phone=phoneOf(v)||v;
      else if(k==="city")r.address=r.address?r.address+", "+v:v;else if(k==="street")r.address=r.address?v+", "+r.address:v;
      else if(k==="squad")r.squad=v;
      else if(k==="father"||k==="mother"){const p=r.parents[k==="father"?0:1];p.name=p.name||nameOf(v);p.phone=p.phone||phoneOf(v);}
      else if(k==="fatherN"||k==="motherN")r.parents[k==="fatherN"?0:1].name=v;
      else if(k==="fatherT"||k==="motherT")r.parents[k==="fatherT"?0:1].phone=phoneOf(v)||v;
      else if(k==="parent"){const i=r.parents[0].phone?1:0,p=r.parents[i];if(!r.parents[0].phone&&!r.parents[1].phone)p.who="הורה";p.name=p.name||nameOf(v);p.phone=p.phone||phoneOf(v);}
      else if(k==="emerg"){r.emerg.name=r.emerg.name||nameOf(v);r.emerg.phone=r.emerg.phone||phoneOf(v);}
      else if(k==="emergT")r.emerg.phone=phoneOf(v)||v;};
    F.forEach(([k,v])=>put(k,v));
    r.name=r.name.replace(/[.,;:!?]+$/,"").replace(/\s+/g," ").trim();
    return r;
  }
  const hasDetails=r=>!!(r.address||r.parents.some(p=>p.phone||p.name)||r.emerg.phone);
  // a grid (Excel / CSV / pasted table): a title row, then one soldier per row
  function detailsGrid(g){
    for(let h=0;h<Math.min(g.length,15);h++){
      const cols=g[h].map(detField);
      const n=cols.filter(Boolean).length;
      if(n<3||!(cols.includes("name")||cols.includes("first")||cols.includes("pid")))continue;
      if(!cols.some(c=>c&&/mother|father|parent|emerg|city|street/.test(c)))continue;
      // "שם אמא" + the next unnamed column holding the phone
      cols.forEach((c,i)=>{if(!cols[i+1]&&/^(mother|father|emerg)N?$/.test(c||"")&&g.slice(h+1,h+4).some(r=>phoneOf(r[i+1])))cols[i+1]=c.replace(/N$/,"")+"T";});
      const out=[];
      g.slice(h+1).forEach(row=>{if(!row.some(c=>String(c||"").trim()))return;
        const r=detRecord(cols.map((k,i)=>[k,row[i]]).filter(([k])=>k));if(r.name||r.pid)out.push(r);});
      if(out.length)return out;
    }
    return null;
  }
  // cards: "שם מלא: …" "מספר אישי: …" "שם אמא וטלפון: רויטל 0509550548" … one block per soldier
  function detailsCards(txt){
    const lines=String(txt||"").replace(/\r/g,"").split("\n").map(l=>l.replace(/[‎‏‪-‮⁦-⁩]/g,"").trim());
    const out=[];let F=[];
    const flush=()=>{if(F.length){const r=detRecord(F);if(r.name||r.pid)out.push(r);}F=[];};
    lines.forEach(l=>{
      const m=l.match(/^([^:：\d][^:：]{0,40})[:：]\s*(.*)$/);if(!m)return;
      const k=detField(m[1]);if(!k)return;
      if((k==="name"||k==="first")&&F.some(([x])=>x==="name"||x==="first"))flush();
      F.push([k,m[2]]);});
    flush();
    return out.filter(hasDetails).length?out:null;
  }
  // the soldier this record belongs to: personal number, then name (also a fuller name for a one-word one)
  function detMatch(r){
    const S=vis(soldiers);
    if(r.pid){const s=S.find(x=>x.num===r.pid);if(s)return s;}
    const s=r.name&&matchName(r.name);if(s&&(!r.pid||!s.num||s.num===r.pid))return s;
    if(r.name){const t=baseToks(r.name),c=S.filter(x=>{const xt=baseToks(x.name);return xt.length&&xt.length<t.length&&xt.every(w=>t.includes(w))&&(!r.pid||!x.num);});if(c.length===1)return c[0];}
    return null;
  }
  function importDetails(list,how){
    impRows=[];impItems=[];impMode="soldiers";showErr("impErr","");
    list.forEach(r=>{const ex=detMatch(r);
      impRows.push({name:r.name||(ex&&ex.name)||"",pid:r.pid||(ex&&ex.num)||"",phone:r.phone,weapons:[],dup:!!ex,exId:ex?ex.id:"",det:r,on:!!ex||(!!r.name&&/^\d{5,9}$/.test(r.pid))});});
    typeMap={};
    const nEx=impRows.filter(r=>r.dup).length,nNew=impRows.length-nEx;
    $("impStatus").textContent="נקראו פרטים אישיים של "+impRows.length+" חיילים"+(how?" ("+how+")":"")+": "+nEx+" כבר קיימים, יתעדכנו אצלם הטלפון, הכתובת והורים"+(nNew?", "+nNew+" חדשים":"")+". בדקו לפני השמירה.";
    renderImp();return true;
  }
  /* ---------- Excel: a table of names (rows) × item types (columns), each cell holding the item's number ---------- */
  // the header can be two rows (a group like "נשקים" above the types): each column takes the lowest title above the data
  function gridItems(g){
    const W=Math.max(0,...g.map(r=>r.length));
    const isName=c=>/[\u0590-\u05ff]{2,}/.test(c)&&!/\d{3,}/.test(c)&&!/^=/.test(c);
    const val=c=>c&&!/^=/.test(c)&&(/\d{3,}/.test(c)||/ללא/.test(c)||/^[✓✔vV]$/.test(c.trim()));
    // the name column: the one (of the first three) with the most names next to item numbers
    let nc=0,best=-1;
    for(let c=0;c<Math.min(3,W);c++){const n=g.filter(r=>isName(r[c]||"")&&r.some((x,i)=>i!==c&&val(x))).length;if(n>best){best=n;nc=c;}}
    const d0=g.findIndex(r=>isName(r[nc]||"")&&r.some((x,i)=>i!==nc&&val(x)));
    if(d0<1||best<2)return null;
    const head=[];for(let c=0;c<W;c++){let h="";for(let r=d0-1;r>=0;r--){const t=(g[r][c]||"").trim();if(t){h=t;break;}}head.push(h);}
    const skip=h=>!h||/^שם|סה.?כ|^#$|מס.?ד|הערות|דרגה|תפקיד|טלפון|אישי|מ\.א/.test(h);
    const out=[],dup=new Map();let noNum=0;
    for(let r=d0;r<g.length;r++){
      const row=g[r],raw=(row[nc]||"").trim();
      if(/^סה.?כ|^הערות/.test(raw))break;
      if(!isName(raw))continue;
      const name=raw.replace(/\([^)]*\)/g," ").replace(/\s+/g," ").trim();
      const own=matchOwner(name)||("new:"+name);
      for(let c=0;c<W;c++){
        if(c===nc||skip(head[c]))continue;
        const t=String(row[c]||"").trim();if(!t||/^=/.test(t))continue;
        t.split(/[\/,\n]/).forEach(part=>{
          part=part.trim();if(!part)return;
          const m=part.match(NUM_RE);
          if(!m){if(/ללא|^[✓✔vV]$/.test(part)){noNum++;out.push({type:wType(head[c]),num:"",nonum:true,owner:own,src:raw+" · "+head[c]+" · ללא מספר",on:true});}return;}
          const num=m[1].replace(/\s+/g," ").trim(),type=wType(head[c]),k=type+"|"+num.replace(/\s+/g,"");
          if(!dup.has(k))dup.set(k,[]);dup.get(k).push(name);
          out.push({type,num,owner:own,src:raw+" · "+head[c],on:true});
        });
      }
    }
    const twice=[...dup.entries()].filter(([,v])=>v.length>1).map(([k,v])=>k.split("|").join(" ")+" ("+v.join(" / ")+")");
    return out.length?{items:out,noNum,twice}:null;
  }
  // without AI: read the photo's words (OCR) and rebuild "label: value" cards from where the words sit
  function detailsFromWords(W){
    W=W.filter(w=>w.s&&w.s.trim());if(W.length<8)return null;
    const isLab=w=>/[:：?]$/.test(w.s);
    const hs=W.map(w=>w.h).sort((a,b)=>a-b),hMed=hs[Math.floor(hs.length/2)]||12;
    // card columns: the x where label words end (right side of each card)
    const L=W.filter(isLab).map(w=>w.x+w.w).sort((a,b)=>a-b);if(L.length<3)return null;
    const cols=[];L.forEach(x=>{const c=cols.find(c=>Math.abs(c.x-x)<hMed*12);if(c){c.n++;c.x=Math.max(c.x,x);}else cols.push({x,n:1});});
    const C=cols.filter(c=>c.n>=2).sort((a,b)=>a.x-b.x);if(!C.length)return null;
    C.forEach((c,i)=>{c.left=i?C[i-1].x+hMed:-1e9;const lw=W.filter(w=>isLab(w)&&w.x+w.w<=c.x+hMed&&w.x+w.w>c.left);c.labMin=Math.min(...lw.map(w=>w.x))-hMed*2.5;});
    const ORDER=["name","pid","phone","mother","father","city"];
    const out=[];
    C.forEach(c=>{
      const ws=W.filter(w=>w.x+w.w<=c.x+hMed*2&&w.x>c.left).sort((a,b)=>(a.y+a.h/2)-(b.y+b.h/2));
      const rows=[];ws.forEach(w=>{const cy=w.y+w.h/2,r=rows.find(r=>Math.abs(r.cy-cy)<hMed*0.6);if(r)r.w.push(w);else rows.push({cy,w:[w]});});
      rows.sort((a,b)=>a.cy-b.cy);
      const gaps=rows.slice(1).map((r,i)=>r.cy-rows[i].cy).sort((a,b)=>a-b),gMed=gaps[Math.floor(gaps.length/3)]||hMed*2;
      let rec=null,prev=null;
      const flush=()=>{if(rec&&rec.F.length)out.push(rec.F.map(([k,v])=>k+": "+v).join("\n"));rec=null;};
      rows.forEach(r=>{
        const lab=r.w.filter(w=>w.x>=c.labMin).sort((a,b)=>b.x-a.x).map(w=>w.s).join(" ");
        const val=r.w.filter(w=>w.x<c.labMin).sort((a,b)=>b.x-a.x).map(w=>w.s).join(" ").trim();
        if(prev!=null&&r.cy-prev>gMed*1.8)flush();prev=r.cy;
        if(!lab&&/^\d{1,2}$/.test(val))return; // the card's number
        if(!lab&&!val)return;
        if(!rec)rec={F:[],i:0};
        let k=/מלא/.test(lab)?"name":/אישי/.test(lab)?"pid":/אמא/.test(lab)?"mother":/אבא/.test(lab)?"father":/מגורים|מקום/.test(lab)?"city":/טלפון|של|החי/.test(lab)?"phone":ORDER[rec.i]||"";
        if(k==="name"&&rec.F.some(([x])=>x==="שם מלא")){flush();rec={F:[],i:0};}
        rec.i=ORDER.indexOf(k)+1||rec.i+1;
        const LBL={name:"שם מלא",pid:"מספר אישי",phone:"טלפון",mother:"שם אמא וטלפון",father:"שם אבא וטלפון",city:"מקום מגורים"};
        if(k&&val)rec.F.push([LBL[k],val]);
      });
      flush();
    });
    const R=out.length?detailsCards(out.join("\n\n")):null;
    return R&&R.filter(r=>r.pid||hasDetails(r));
  }
  // a photo or screenshot of soldiers' details (cards or a table): the AI reader turns it into rows
  async function importPhoto(f){
    impRows=[];impItems=[];impMode="soldiers";renderImp();showErr("impErr","");$("impStatus").textContent="קורא את התמונה…";
    let aiErr="";
    try{
      const H=["שם מלא","מספר אישי","טלפון החייל","שם אמא","טלפון אמא","שם אבא","טלפון אבא","מקום מגורים"];
      const j=await aiJSON(f,'This image lists soldiers\' personal details (as cards of "label: value" or as a table, Hebrew, right-to-left). '+
        'Return JSON only: {"rows":[[...],...]} with one row per soldier and exactly these 8 cells in this order: '+H.join(" | ")+'. '+
        'Copy names and numbers exactly as written; phone numbers digits only. A parent written as "name + phone" goes to the two matching cells. Use "" when missing. Do not invent anything.');
      const rows=(j&&j.rows)||[];if(!rows.length)throw new Error("empty");
      const d=detailsGrid([H].concat(rows));if(!d)throw new Error("empty");
      importDetails(d,"מתמונה, בעזרת AI");return;
    }catch(err){console.warn(err);aiErr=(err&&(err.code||err.message))||"";}
    // no AI: plain OCR of the words, then their positions
    try{
      $("impStatus").textContent="קורא את התמונה בלי AI… 0%";
      const L=await ocrWords(f,p=>{$("impStatus").textContent="קורא את התמונה בלי AI… "+p+"%";});
      const d=detailsFromWords(L[0]);if(!d)throw new Error("empty");
      importDetails(d,"מתמונה, בדקו את השמות והמספרים, קריאה בלי AI עלולה לטעות");
    }catch(err){console.warn(err);$("impStatus").textContent="";
      showErr("impErr","לא הצלחתי לקרוא את התמונה"+(aiErr?" (AI: "+String(aiErr).slice(0,80)+")":"")+". אפשר להעתיק את הטקסט ולהדביק ב\"הדבקת טקסט מהפתק\".");}
  }
  async function importSheet(f){
    impRows=[];impItems=[];impMode="soldiers";renderImp();showErr("impErr","");$("impStatus").textContent="קורא…";
    try{
      if(!window.XLSX)await loadScript("https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js");
      const wb=XLSX.read(await f.arrayBuffer(),{type:"array"});
      let res=null;
      for(const n of wb.SheetNames){const g=XLSX.utils.sheet_to_json(wb.Sheets[n],{header:1,raw:false,defval:""}).map(r=>r.map(c=>String(c==null?"":c).trim()));
        const dt=detailsGrid(g);if(dt){importDetails(dt,"מאקסל");return;}
        const r=gridItems(g);if(r&&(!res||r.items.length>res.items.length))res=r;
        if(!res){// not a names × types table: hand the rows to the regular reader as text
          const txt=g.map(r=>r.join("\t")).join("\n");if(importListText(txt))return;}}
      if(!res){await importFrom(async()=>{const g=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,raw:false,defval:""});return textToPages(g.map(r=>r.join("\t")).join("\n"));},"לא הצלחתי להבין את הטבלה.");return;}
      impItems=res.items.sort((a,b)=>a.type.localeCompare(b.type,"he"));impMode="items";
      const no=new Set(res.items.filter(i=>i.owner.startsWith("new:")).map(i=>i.owner)).size,np=new Set(res.items.map(i=>i.owner)).size;
      $("impStatus").textContent="נקראה טבלת אקסל: "+res.items.length+' פריטי אמל"ח של '+np+" חיילים. כותרת כל עמודה היא הסוג, והמספר בתא הוא מספר הפריט."
        +(res.noNum?" "+res.noNum+" פריטים רשומים בלי מספר, יישמרו בלי מספר.":"")
        +(no?" "+no+" שמות לא נמצאו ברשימת החיילים, אפשר לבחור חייל קיים מהרשימה בכל שורה, ואחרת יתווספו כחיילים חדשים.":"")
        +(res.twice.length?" ⚠ אותו מספר מופיע אצל שני חיילים: "+res.twice.join(" · ")+", בדקו לפני השמירה.":"");
      renderImp();
    }catch(err){console.warn(err);$("impStatus").textContent="";showErr("impErr","לא הצלחתי לקרוא את קובץ האקסל. ודאו שיש חיבור לאינטרנט ונסו שוב.");}
  }
  async function importFrom(getPages,failMsg){
    impRows=[];impItems=[];impMode="soldiers";renderImp();showErr("impErr","");$("impStatus").textContent="קורא…";
    try{
      const pages=await getPages();
      const mx=parseMatrix(pages);
      if(mx.length){
        impItems=mx.slice().sort((a,b)=>a.type.localeCompare(b.type,"he"));impMode="items";impRows=[];
        const no=new Set(mx.filter(i=>i.owner.startsWith("new:")).map(i=>i.owner)).size,np=new Set(mx.map(i=>i.owner)).size;
        $("impStatus").textContent="זוהתה טבלת אמל\"ח לפי שמות: "+mx.length+" פריטים של "+np+" חיילים. המספר בכל תא הוא מספר האמל\"ח, וכותרת העמודה היא הסוג."+(no?" "+no+" שמות שלא קיימים ברשימת החיילים יתווספו כחיילים חדשים.":"");
        renderImp();return;
      }
      const found=extract(pages);
      const seen=new Set();
      found.forEach(r=>{if(seen.has(r.pid))return;seen.add(r.pid);
        const dup=vis(soldiers).some(s=>s.num===r.pid);impRows.push(Object.assign(r,{dup,on:!!r.name||dup}));});
      typeMap={};impRows.forEach(r=>r.weapons.forEach(w=>{if(!(w.type in typeMap))typeMap[w.type]=w.type;}));
      const nw=impRows.reduce((n,r)=>n+r.weapons.length,0);
      $("impStatus").textContent=impRows.length?"נמצאו "+impRows.length+" חיילים"+(nw?" ו-"+nw+' פריטי אמל"ח':"")+". בדקו את השמות וסוגי הנשק לפני השמירה.":"לא נמצאו בקובץ שורות עם מספר אישי של 7 ספרות. ייתכן שהקובץ סרוק כתמונה.";
    }catch(err){console.warn(err);$("impStatus").textContent="";showErr("impErr",failMsg);}
    renderImp();
  }
  /* ---------- import from an Apple Notes shared link (or text copied from the note) ---------- */
  // text lines -> the same positioned "pages" the PDF reader produces (columns right-to-left, like a Hebrew table)
  function textToPages(txt){
    const lines=String(txt||"").replace(/\r/g,"").split("\n").map(l=>l.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\ufffc]/g,"").trim()).filter(Boolean);
    const items=[];
    lines.forEach((l,li)=>{
      let cells=l.includes("\t")?l.split("\t"):l.includes("|")?l.split("|"):l.split(/\s{2,}|\s[-–—]\s|,\s*/);
      const tab=l.includes("\t")||l.includes("|");
      cells=cells.map(c=>c.trim());if(!tab)cells=cells.filter(Boolean); // in a table an empty cell keeps its column
      if(cells.filter(Boolean).length===1&&!tab){ // one-space separated: keep names together, split numbers off
        cells=(l.match(/\d[\d-]*|[^\d\s][^\d]*?(?=\s\d|$)/g)||[l]).map(c=>c.trim()).filter(Boolean);}
      cells.forEach((c,ci)=>{if(c)items.push({s:c,x:1000-ci*90,w:Math.min(80,c.length*6),y:20000-li*14,h:10});});
    });
    return [items];
  }
  // shared notes are public CloudKit records; the note body is a gzip'd protobuf
  async function readAppleNote(url){
    const m=String(url).match(/icloud\.com\/notes\/([A-Za-z0-9_-]+)/);if(!m)throw new Error("bad-link");
    const r=await fetch("https://ckdatabasews.icloud.com/database/1/com.apple.notes/production/public/records/resolve",{method:"POST",headers:{"Content-Type":"text/plain"},body:JSON.stringify({shortGUIDs:[{value:m[1]}]})});
    if(!r.ok)throw new Error("http "+r.status);
    const j=await r.json();const rec=j&&j.results&&j.results[0]&&j.results[0].rootRecord;if(!rec||!rec.fields)throw new Error("no-record");
    const f=rec.fields,b64=(f.TextDataEncrypted||f.TextData||{}).value;
    let bytes=null;
    if(b64){bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));}
    else if(f.TextDataAsset&&f.TextDataAsset.value&&f.TextDataAsset.value.downloadURL){bytes=new Uint8Array(await (await fetch(f.TextDataAsset.value.downloadURL)).arrayBuffer());}
    if(!bytes)throw new Error("no-body");
    if(bytes[0]===0x1f&&bytes[1]===0x8b){const ds=new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));bytes=new Uint8Array(await new Response(ds).arrayBuffer());}
    // walk the protobuf and keep the longest readable text (that's the note body)
    let best="";const dec=new TextDecoder("utf-8",{fatal:true});
    const walk=(b,depth)=>{let i=0;const vint=()=>{let x=0,sh=0,c;do{c=b[i++];x+=(c&127)*Math.pow(2,sh);sh+=7;}while(c&128&&i<b.length);return x;};
      try{while(i<b.length){const key=vint(),wt=key&7;
        if(wt===0)vint();else if(wt===1)i+=8;else if(wt===5)i+=4;
        else if(wt===2){const len=vint();const sub=b.subarray(i,i+len);i+=len;
          try{const t=dec.decode(sub);if(t.length>best.length&&/[\u0590-\u05ff\w]/.test(t)&&!/[\x00-\x08]/.test(t))best=t;}catch(_){}
          if(depth<6&&len>2)walk(sub,depth+1);}
        else return;}}catch(_){}};
    walk(bytes,0);
    const title=f.TitleEncrypted&&f.TitleEncrypted.value?(()=>{try{return dec.decode(Uint8Array.from(atob(f.TitleEncrypted.value),c=>c.charCodeAt(0)));}catch(_){return "";}})():"";
    if(!best.trim())throw new Error("empty");
    return {title,text:best};
  }
  // WhatsApp/Notes style list: "1. name – 1234567" followed by lines "* צ' נשק: 617775"
  function parseListText(txt){
    const lines=String(txt||"").replace(/\r/g,"").split("\n").map(l=>l.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\ufffc]/g,"").replace(/\\([.\-*#])/g,"$1").trim());
    const out=[];let cur=null;
    lines.forEach(l=>{
      if(!l)return;
      const h=l.match(/^(\d{1,3})\s*[.)]\s*(.+)$/);
      if(h&&!/^צ\s*['׳`’]/.test(h[2])){
        const body=h[2].trim(),pidM=body.match(/(?:^|[\s–—\-:])(\d{7})(?!\d)/);
        let name=body,pid="";
        if(pidM){pid=pidM[1];name=body.replace(pidM[0]," ");}
        else{const parts=body.split(/\s+[–—-]\s+/);if(parts.length>1)name=parts[parts.length-1];} // "ממ פיקודית – סבג" → the name is after the dash
        name=name.replace(/[–—\-:,]+/g," ").replace(/\s+/g," ").trim();
        cur={pid,name,phone:"",weapons:[],role:pidM?"":body.split(/\s+[–—-]\s+/)[0].trim()};out.push(cur);return;}
      const w=l.replace(/^[*•·\-]+\s*/,"").match(/^(?:צ\s*['׳`’]\s*)?([^:：\-–—]+?)\s*[:：\-–—]\s*(.*)$/);
      if(w&&cur){const type=w[1].replace(/^צ\s*['׳`’]\s*/,"").trim(),num=w[2].trim().replace(/\s+/g,"");
        if(!type||!num||/^חסר|^אין$|^-+$/.test(num))return;
        if(!/[0-9A-Za-z]/.test(num))return;
        cur.weapons.push({type,num});}
    });
    return out.filter(r=>r.name||r.pid);
  }
  function importListText(txt){
    const L=parseListText(txt);if(L.length<2)return false;
    impRows=[];impItems=[];impMode="soldiers";showErr("impErr","");
    const seen=new Set();
    L.forEach(r=>{
      if(!r.pid){const ex=vis(soldiers).find(s=>sameName(s.name||"",r.name))||soldierById(matchOwner(r.name)||"");if(ex){if(ex.num)r.pid=ex.num;else r.exId=ex.id;}}
      if(r.pid&&seen.has(r.pid))return;if(r.pid)seen.add(r.pid);
      const dup=(!!r.pid&&vis(soldiers).some(s=>s.num===r.pid))||!!r.exId;
      impRows.push(Object.assign(r,{dup,on:(!!r.pid||!!r.exId)&&(!!r.name||dup)}));});
    typeMap={};impRows.forEach(r=>r.weapons.forEach(w=>{if(!(w.type in typeMap))typeMap[w.type]=w.type;}));
    const nw=impRows.reduce((n,r)=>n+r.weapons.length,0),noPid=impRows.filter(r=>!r.pid);
    $("impStatus").textContent="נמצאו "+impRows.length+" חיילים ו-"+nw+' פריטי אמל"ח. בדקו את השמות וסוגי הנשק לפני השמירה.'+(noPid.length?" ל"+noPid.map(r=>r.name).join(", ")+" אין מספר אישי: כתבו אותו בשורה כדי לכלול אותו.":"");
    renderImp();return true;
  }
  const showPaste=(hint)=>{$("impPasteBox").hidden=false;$("impPasteBtn").hidden=true;if(hint)$("impPasteHint").textContent=hint;};
  $("impPasteBtn").onclick=()=>{showPaste();$("impText").focus();};
  $("impTextGo").onclick=async()=>{const t=$("impText").value;if(!t.trim()){$("impText").focus();return;}
    {const c=detailsCards(t);if(c)return importDetails(c);
     if(/\t|\|/.test(t)){const g=t.split("\n").map(l=>l.split(/\t|\|/).map(x=>x.trim()));const d=detailsGrid(g);if(d)return importDetails(d);}}
    if(importListText(t))return;
    await importFrom(async()=>textToPages(t),"לא הצלחתי להבין את הטקסט. בדקו שיש בו שמות ומספרים אישיים או מספרי אמל\"ח.");};
  $("impUrlGo").onclick=async()=>{
    const u=$("impUrl").value.trim();if(!/icloud\.com\/notes\//.test(u)){showErr("impErr","זה לא קישור של פתק Apple. הקישור נראה כך: icloud.com/notes/…");return;}
    const b=$("impUrlGo");b.disabled=true;b.textContent="קורא…";
    let note=null;try{note=await readAppleNote(u);}catch(e){console.warn("apple note",e);}
    b.disabled=false;b.textContent="קריאת הפתק";
    if(!note){showPaste("Apple לא מאפשרת לקרוא את הפתק הזה ישירות. פותחים את הקישור, לוחצים לחיצה ארוכה ← \"בחירת הכל\" ← \"העתקה\", ומדביקים כאן:");
      try{window.open(u,"_blank");}catch(_){}return;}
    $("impText").value=note.text;showPaste("נקרא מהפתק"+(note.title?" \""+note.title+"\"":"")+". אפשר לתקן כאן ולקרוא שוב:");
    if(importListText(note.text))return;
    await importFrom(async()=>textToPages(note.text),"קראתי את הפתק אבל לא מצאתי בו שמות ומספרים. בדקו את הטקסט למטה.");
  };
  $("impAll").onclick=()=>{impRows.forEach(r=>r.on=true);impItems.forEach(r=>r.on=true);renderImp();};
  $("impNone").onclick=()=>{impRows.forEach(r=>r.on=false);impItems.forEach(r=>r.on=false);renderImp();};
  $("impFlip").onclick=()=>{impRows.forEach(r=>{r.name=flipHeb(r.name);});renderImp(true);};
  $("impSave").onclick=async()=>{
    if(impMode==="items")return saveItems();
    const unit=pathOf($("impUnit").value);
    if(!unit||!inScope(unit))return showErr("impErr","בחרו מסגרת מהרשימה.");
    const list=impRows.filter(r=>r.on);
    const bad=list.find(r=>(!r.dup&&!r.name.trim())||(!r.dup&&!/^\d{5,9}$/.test(r.pid)));
    if(bad)return showErr("impErr","יש שורה מסומנת בלי שם או עם מספר אישי לא תקין ("+(bad.pid||bad.name)+").");
    const ops=[];let nS=0,nNew=0,nMoved=0,nUpd=0;const importId=newId();
    const known=vis(weapons).map(w=>Object.assign({},w));
    list.forEach(r=>{
      const ex=(r.exId&&soldiers.find(s=>s.id===r.exId))||vis(soldiers).find(s=>s.num===r.pid);
      const sid=ex?ex.id:newId();const sUnit=ex?ex.unit:unit;
      // personal details from the table: what it has replaces what's there
      const det={};if(r.det){const d=r.det;if(d.address)det.address=d.address;
        if(d.parents.some(p=>p.name||p.phone)){const old=(ex&&ex.parents)||[];det.parents=d.parents.map((p,i)=>({who:p.who,name:p.name||((old[i]||{}).name)||"",phone:p.phone||((old[i]||{}).phone)||""}));}
        if(d.emerg.phone||d.emerg.name)det.emerg=d.emerg;if(d.squad&&!(ex&&ex.squad))det.squad=d.squad;}
      if(!ex){nS++;ops.push(b=>b.set(fs.doc("soldiers/"+sid),Object.assign({name:r.name.trim(),num:r.pid,phone:r.phone||"",photo:"",unit,addedBy:uid,importId,at:Date.now()},det)));}
      else{const u=Object.assign({},det);if(r.phone&&(r.det||!ex.phone))u.phone=r.phone;if(r.det&&r.pid&&!ex.num)u.num=r.pid;
        if(r.det&&r.name&&baseToks(r.name).length>baseToks(ex.name).length)u.name=r.name.trim();
        if(Object.keys(u).length){nUpd++;ops.push(b=>b.update(fs.doc("soldiers/"+sid),u));}}
      const listed=new Set(r.weapons.map(w=>normNum(w.num)));
      r.weapons.forEach(w=>{
        const type=tName(w),num=w.num.trim();if(!num)return;
        const ew=sameItem(known,type,num,sid);
        if(ew){if(ew.owner!==sid||ew.ownerMember){nMoved++;ops.push(b=>b.update(fs.doc("weapons/"+ew.id),{owner:sid,ownerMember:"",ownerName:"",unit:sUnit}));
            // he had another one of this type that isn't on the new list: it went back
            known.filter(k=>k.id!==ew.id&&k.owner===sid&&sameSlot(k.type,type)&&!listed.has(normNum(k.num))).forEach(k=>{k.owner="";ops.push(b=>b.update(fs.doc("weapons/"+k.id),{owner:"",mount:"",prevOwnerName:(soldierById(sid)||{}).name||""}));});
            ew.owner=sid;}}
        else if(ex&&replaceOld(known,sid,type,num,listed,ops))nUpd++;
        else{nNew++;const wid=newId();known.push({id:wid,type,num,owner:sid});ops.push(b=>b.set(fs.doc("weapons/"+wid),{type,num,owner:sid,unit:sUnit,addedBy:uid,importId,at:Date.now()}));}
      });
    });
    const siDel=list.flatMap(r=>r.siId?[r.siId,...(r.siOld||[])]:[]);siDel.forEach(id=>ops.push(b=>b.delete(fs.doc("selfInfo/"+id))));
    if(!ops.length){$("impStatus").textContent="אין מה לעדכן, הכול כבר קיים.";return;}
    const btn=$("impSave");btn.disabled=true;$("impStatus").textContent="שומר…";
    try{
      for(let i=0;i<ops.length;i+=400){const b=fs.batch();ops.slice(i,i+400).forEach(f=>f(b));await qc(b.commit());}
      if(siDel.length){siList=siList.filter(x=>!siDel.includes(x.id));siDraw();}
      $("impStatus").textContent="נשמר: "+nS+" חיילים חדשים"+(nUpd?", "+nUpd+" עודכנו":"")+", "+nNew+' פריטי אמל"ח חדשים'+(nMoved?", "+nMoved+" פריטים הוחתמו מחדש":"")+".";
      impRows=[];typeMap={};$("impFile").value="";renderImp();showErr("impErr","");
    }catch(err){console.warn(err);showErr("impErr",errMsg(err));$("impStatus").textContent="";btn.disabled=false;}
  };

  $("formS").onsubmit=async e=>{
    e.preventDefault();
    const name=$("sName").value.trim(),num=$("sNum").value.trim(),unit=pathOf($("sUnitSel").value);
    if(!unit||!inScope(unit))return showErr("sErr","בחרו מסגרת מהרשימה.");
    if(vis(soldiers).some(s=>s.num===num))return showErr("sErr","כבר קיים חייל עם המספר האישי הזה.");
    const btn=e.submitter;if(btn)btn.disabled=true;
    const phone=$("sPhone").value.trim();
    if(await write("soldiers/"+newId(),{name,num,phone,squad:sqNeeded($("sRole").value)?$("sSquad").value:"",role:$("sRole").value||"חייל",pakal:$("sPakal").value.trim(),photo:photoData,unit,addedBy:uid,at:Date.now()},"sErr"))resetS();
    if(btn)btn.disabled=false;
  };

  /* ---------- soldier detail ---------- */
  function setTab(t){
    curTab=t;document.querySelectorAll("[data-tab]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.tab===t)));
    $("t-tzalam").hidden=t!=="tzalam";$("t-cal").hidden=t!=="cal";$("t-req").hidden=t!=="req";
  }
  document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{setTab(b.dataset.tab);if(b.dataset.tab==="cal")renderCal();});
  // red dot next to a soldier's name when he has a note; tapping it shows the note
  // a soldier's notes: the list in "gaps", plus an older single "note" if one exists
  function sNotes(s){const L=(s.gaps||[]).filter(g=>g&&(g.text||"").trim());if((s.note||"").trim())L.unshift({id:"_old",text:s.note,at:0});return L;}
  function delNote(s,id){return id==="_old"?patch("soldiers/"+s.id,{note:""}):patch("soldiers/"+s.id,{gaps:(s.gaps||[]).filter(g=>g.id!==id)});}
  // short "when" for a request: 9.12 10:00 – 10.12 14:00
  function reqShort(r,noTime){
    const dm=k=>{if(!k)return "";const d=parseKey(k);return d.getDate()+"."+(d.getMonth()+1);};
    const a=r.from,b=r.to||r.from,ta=noTime?"":r.fromTime||"",tb=noTime?"":r.toTime||"";
    if(a===b)return dm(a)+(ta||tb?" · "+(ta||"")+(tb?"–"+tb:""):"");
    return dm(a)+(ta?" "+ta:"")+" – "+dm(b)+(tb?" "+tb:"");
  }
  // small tidy popup card (replaces the long toast for dots)
  function infoPop(icon,title,rows,onTap){
    let p=document.getElementById("ipop");
    if(!p){p=el("div","ipop");p.id="ipop";document.body.append(p);
      document.addEventListener("pointerdown",e=>{if(!p.contains(e.target))p.classList.remove("on");},true);}
    p.textContent="";const h=el("div","iph");h.append(el("span","ipi",icon),el("b",null,title));p.append(h);
    rows.forEach(r=>{const d=el("div","ipr");d.append(el("div","ipm",r.main));if(r.sub){const sb=el("div","ips",r.sub);sb.dir="ltr";d.append(sb);}p.append(d);});
    p.classList.toggle("tap",!!onTap);p.onclick=onTap?()=>{p.classList.remove("on");onTap();}:null;
    if(onTap)p.append(el("div","ipgo","לרשימת הבקש\"צים ←"));
    p.classList.add("on");clearTimeout(p._h);p._h=setTimeout(()=>p.classList.remove("on"),4500);
  }
  let pendC={a:null,m:null};
  function pendOf(sid){const a=visRO(requests);if(pendC.a!==a){const m=new Map();a.forEach(r=>{if(r.status!=="pending")return;if(!m.has(r.soldierId))m.set(r.soldierId,[]);m.get(r.soldierId).push(r);});pendC={a,m};}return pendC.m.get(sid)||[];}
  // a soldier's nickname, for places with no room for the whole name (else his first name)
  const nickOf=s=>String(s&&s.nick||"").trim()||cleanName(String(s&&s.name||"")).split(" ")[0];
  function nameWithNote(s,cls,short){
    const nk=short&&String(s.nick||"").trim();
    const d=el("div",(cls||"n1")+" nwn");d.append(el("span","nwt",nk||s.name||""));if(nk){d.title=s.name||"";d.append(el("span","nwfull",s.name||""));}{const p=pkSpan(s);if(p){d.append(p);d.classList.add("haspk");}}
    const N=sNotes(s);
    if(N.length){const b=el("button","ndot");b.type="button";const t=N.map(g=>g.text).join(" · ");b.title=t;b.setAttribute("aria-label","הערות: "+t);
      if(N.length>1)b.dataset.n=N.length;
      b.addEventListener("pointerdown",e=>e.stopPropagation());
      b.onclick=e=>{e.stopPropagation();infoPop("📝",s.name,N.map(g=>({main:g.text})));};d.append(b);}
    // yellow dot: a בקש"צ that is still waiting for approval
    const P=pendOf(s.id);
    if(P.length){const b=el("button","ndot pend");b.type="button";const t=P.map(r=>(r.reason||'בקש"צ')+" · "+reqWhen(r)+(reqBy(r)?' · הוזן ע"י '+reqBy(r):"")).join(" | ");
      b.title=t;b.setAttribute("aria-label",'בקש"צ ממתין לאישור: '+t);if(P.length>1)b.dataset.n=P.length;
      b.addEventListener("pointerdown",e=>e.stopPropagation());
      b.onclick=e=>{e.stopPropagation();infoPop("⏳",s.name+' · בקש"צ ממתין',P.map(r=>({main:r.reason||'בקש"צ',sub:reqShort(r,true)})),()=>renderReqList.open(s.name));};d.append(b);}
    return d;
  }
  /* lists on the soldier's page: one switch per list, to put him on several lists quickly */
  function renderSoldierLists(s){
    const L=listsEv(),inN=L.filter(x=>listItems(x).some(i=>i.sid===s.id)).length;
    $("dListN").textContent=L.length?inN+"/"+L.length:"אין רשימות";
    const ul=$("dLists");if(ul.hidden)return;ul.textContent="";
    if(!L.length){ul.append(el("li","mini",'עוד אין רשימות. יוצרים רשימה במסך "חיילים".'));return;}
    const mk="dl:"+s.id,marks=new Set(L.filter(x=>listItems(x).some(i=>i.sid===s.id)).map(x=>x.id));setMarks(mk,marks);
    {// send him, on WhatsApp, the lists he isn't marked on yet
      const li=el("li","dlsend");const b=el("button","dlsendbtn");b.type="button";
      const upd=()=>{const n=L.filter(x=>!getMarks(mk).has(x.id)).length;b.textContent=n?"📤 לשלוח ל"+(nickOf(s)||"חייל")+" במה הוא לא מסומן ("+n+")":"✓ מסומן בכל הרשימות";b.disabled=!n;};
      b.onclick=()=>{const miss=L.filter(x=>!getMarks(mk).has(x.id)).sort((a,c)=>(a.at||0)-(c.at||0));if(!miss.length)return;
        const txt=miss.map((x,i)=>(i+1)+". "+(x.title||"רשימה")).join("\n");
        const ph=String(s.phone||"").replace(/\D/g,"").replace(/^0/,"972");
        location.href="https://wa.me/"+(ph.length>=11?ph:"")+"?text="+encodeURIComponent(txt);};
      upd();li.append(b);ul.append(li);li._upd=upd;}
    L.forEach(x=>{let row=null;row=rollRow(x.id,marks,mk,()=>{
      const on=getMarks(mk).has(x.id),was=listItems(x).some(i=>i.sid===s.id);
      row.classList.toggle("ok",on); // show the change right away; the shared data follows
      if(on&&!was)listUpdate(x,{["sel."+s.id]:{note:"",t:Date.now()}});
      if(!on&&was)listUpdate(x,{["sel."+s.id]:firebase.firestore.FieldValue.delete()});
      const n=[...getMarks(mk)].length;$("dListN").textContent=n+"/"+L.length;
      {const sl=ul.querySelector(".dlsend");if(sl&&sl._upd)sl._upd();}
    },inner=>{const info=el("div","info");info.append(el("div","n1",x.title||"רשימה"),el("div","n3",listItems(x).length+" · "+waDate(x.at||0)+(x.byName?" · "+x.byName:"")));inner.append(info);});ul.append(row);});
  }
  $("dFitBtn").onclick=()=>{if(curSoldier)openFitCard(curSoldier);};
  $("fpBack").onclick=()=>{history.length>1?history.back():(location.hash="fit");};
  $("dListT").onclick=()=>{const ul=$("dLists");ul.hidden=!ul.hidden;$("dListT").setAttribute("aria-expanded",String(!ul.hidden));$("dListBox").classList.toggle("open",!ul.hidden);
    const s=curSoldier&&soldiers.find(x=>x.id===curSoldier);if(s)renderSoldierLists(s);};
  $("dNoteOpen").onclick=()=>{const a=$("dNoteAdd");a.hidden=!a.hidden;if(!a.hidden)$("dNote").focus();};
  $("dNote").onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();$("dNoteSave").click();}};
  $("dNoteSave").onclick=async()=>{const s=curSoldier&&soldierById(curSoldier);if(!s)return;const v=$("dNote").value.trim();if(!v){$("dNote").focus();return;}
    const b=$("dNoteSave");b.disabled=true;
    const ok=await patch("soldiers/"+s.id,{gaps:(s.gaps||[]).concat([{id:newId(),text:v,at:Date.now(),by:(me&&me.name)||""}])});
    b.disabled=false;if(ok){$("dNote").value="";$("dNoteAdd").hidden=true;toast("ההערה נוספה");}};
  function renderDetail(){
    if(!curSoldier||$("v-soldier").hidden)return;
    const s=soldierById(curSoldier);
    if(!s){$("dStatus").textContent="";$("dName").textContent="החייל לא נמצא";$("dNum").textContent="";$("dDel").textContent="";["t-tzalam","t-cal","t-req"].forEach(i=>$(i).hidden=true);return;}
    setTab(curTab);
    monoWarn(s);
    $("dName").textContent="";$("dName").append(s.name);withPk($("dName"),s);if(s.role&&s.role!=="חייל"){const rb=el("span","role",s.role);$("dName").append(" ",rb);}
    {// is he on the app? a commander linked to this page: a phone badge, and (for those who see accounts) when he was last in and on what
      let ab=$("dApp");if(!ab){ab=el("div","appb");ab.id="dApp";$("dNum").after(ab);}ab.textContent="";ab.hidden=true;
      const mid=s.memberId||(/^m-/.test(s.id)?s.id.slice(2):"");
      if(mid){const m=mid===uid?me:allMembers.find(x=>x.id===mid);const P=[];
        if(m){const ls=m.lastSeen&&(m.lastSeen.toMillis?m.lastSeen.toMillis():+m.lastSeen);
          if(isInst(m))P.push("במסך הבית");else if(m.lastMode)P.push("לא במסך הבית");
          if(m.pnDev)P.push({ios:"אייפון",android:"אנדרואיד",desktop:"מחשב"}[m.pnDev]||"");
          if(ls){const d=Date.now()-ls,mn=Math.round(d/60000);P.push(mn<5?"פעיל עכשיו":mn<60?"נכנס לפני "+mn+" דק'":mn<1440?"נכנס לפני "+Math.round(mn/60)+" שע'":"נכנס לפני "+Math.round(mn/1440)+" ימים");}
          if(m.pnOn&&m.pnPerm==="granted")P.push("מקבל התראות");}
        ab.append(el("span","appi","📱"),el("b",null,"מחובר לאפליקציה"));if(P.filter(Boolean).length)ab.append(el("span","apps",P.filter(Boolean).join(" · ")));ab.hidden=false;}}
    $("dEdit").hidden=false;{const n=$("dNum");n.textContent="";if(s.num)n.append(el("span","nlab","מ.א: "),el("span","nval",s.num));n.hidden=!s.num;}
    {// the unit, short: the last two levels (company · platoon); the full path when tapped
      const full=unitText(s.unit),parts=full.split(" · "),u=$("dUnit");u.textContent=parts.slice(-2).join(" · ");u.title=full;u.onclick=()=>{u.textContent=u.textContent===full?parts.slice(-2).join(" · "):full;};}
    const av=avatar(s.photo,"lg");av.id="dAv";$("dAv").replaceWith(av);
    renderPhone(s);renderMore(s);
    renderStatus(s);
    renderSoldierLists(s);
    {const N=sNotes(s),ul=$("dNotes");ul.textContent="";$("dNoteBox").classList.toggle("has",N.length>0);$("dNoteN").textContent=N.length?String(N.length):"";
      {const d=document.querySelector("#dNoteBox .nbhead .ndot");if(d)d.replaceWith(icon("note","secico"));}
     N.forEach(g=>{const li=el("li");const t=el("div","nltext",g.text);const meta=[g.by||"",g.at?new Date(g.at).toLocaleDateString("he-IL"):""].filter(Boolean).join(" · ");
       if(meta){const m=el("span","nlmeta"," · ");if(g.by){const pen=el("span","nlpen");pen.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/></svg>';m.append(pen);}
         m.append(meta);t.append(m);}
       const x=el("button","nlx","✕");x.type="button";x.setAttribute("aria-label","מחיקת ההערה");
       x.onclick=()=>{if(!x.classList.contains("armed")){x.classList.add("armed");x.textContent="למחוק?";setTimeout(()=>{x.classList.remove("armed");x.textContent="✕";},3000);return;}delNote(s,g.id);};
       li.append(t,x);ul.append(li);});
     if(!N.length)ul.append(el("li","mini","אין הערות."));}
    try{cfbRender(s);}catch(e){console.warn("cfb",e);}
    const dsq=$("dSquad");if(document.activeElement!==dsq)dsq.value=s.squad||"";
    {const w=dsq.closest(".sqpick");if(w)w.hidden=!sqNeeded(s.role)&&!s.squad;}
    dsq.onchange=()=>patch("soldiers/"+s.id,{squad:dsq.value});
    const dd=$("dDel");dd.textContent="";dd.append(delBtn(async()=>{
      for(const w of weapons.filter(w=>w.owner===s.id))await patch("weapons/"+w.id,{owner:"",prevOwnerName:s.name||""});
      await remove("soldiers/"+s.id);location.hash="attend";
    },"מחיקת חייל"));
    const W=vis(weapons),mine=W.filter(w=>w.owner===s.id);
    $("cntT").textContent=mine.length;
    const ul=$("listT");ul.textContent="";
    // guns first, each with the sights mounted on it right under it; then everything else
    const ord=[],seen=new Set();
    mine.filter(isGun).forEach(g=>{ord.push(g);seen.add(g.id);mine.filter(o=>isOptic(o)&&o.mount===g.id).forEach(o=>{ord.push(o);seen.add(o.id);});});
    mine.forEach(w=>{if(!seen.has(w.id))ord.push(w);});
    ord.forEach(w=>{
      const sub=isOptic(w)&&w.mount&&mine.some(g=>g.id===w.mount);
      const hasS=isGun(w)&&mine.some(o=>isOptic(o)&&o.mount===w.id),nx=ord[ord.indexOf(w)+1],last=sub&&!(nx&&isOptic(nx)&&nx.mount===w.mount);
      const li=el("li","tap"+(sub?" wsub":"")+(hasS?" whas":"")+(last?" wlast":""));li.onclick=e=>{if(e.target.closest("button"))return;location.hash="weapons";setTimeout(()=>openCard(w),80);};
      const ic=el("div","wicon");svgSet(ic,weaponIcon(w.type));
      const info=el("div","info");info.append(el("div","n1",wType(w.type)),numCell(w));
      const fl=faultLine(w);if(fl)info.append(fl);
      if(isOptic(w)){const g=sub&&mine.find(x=>x.id===w.mount);const m=el("button","wmount"+(g?"":" no"),g?(()=>{const t=wType(g.type);return (/^[\u0590-\u05FF]/.test(t)?"על ה"+t+(g.num?" \u2066"+g.num+"\u2069":""):"על \u2066"+t+(g.num?" "+g.num:"")+"\u2069")+" · שינוי / הפרדה";})():"לא משויכת לנשק · שיוך");m.type="button";m.onclick=()=>mountPick(w);info.append(m);}
      if(isGun(w)&&!gunSights(w).length){const need=gunNeedsSight(w);const m=el("button","wmount"+(need?" warn":" no"),need?"⚠ אין כוונת משויכת · שיוך":"בלי כוונת · שינוי");m.type="button";m.onclick=()=>sightFor(w);info.append(m);}
      // crediting one of them alone breaks the link
      if(sub)li.append(el("span","wlink"));
      li.append(ic,info,delBtn(async()=>{const ok=await patch("weapons/"+w.id,{owner:"",mount:"",prevOwnerName:ownerNameOf(w)||""},"tErr");
        if(ok&&isGun(w))for(const o of weapons.filter(o=>o.mount===w.id))await patch("weapons/"+o.id,{mount:""});},"זיכוי"));ul.append(li);
    });
    $("emptyT").hidden=mine.length>0;
    const sel=$("assignSel"),prev=sel.value;sel.textContent="";
    const free=W.filter(w=>!w.ownerMember&&(!w.owner||!soldierById(w.owner)));
    const o0=el("option",null,free.length?"בחרו נשק פנוי להחתמה":'אין אמל"ח פנוי');o0.value="";sel.append(o0);
    free.forEach(w=>{const o=el("option",null,wType(w.type)+" · "+w.num);o.value=w.id;sel.append(o);});
    sel.value=free.some(w=>w.id===prev)?prev:"";$("assignBtn").disabled=!free.length;
    const ev=vis(events).filter(x=>x.soldierId===s.id&&(!x.kind||x.kind==="abs")),rq=vis(requests).filter(x=>x.soldierId===s.id);
    $("cntE").textContent=ev.length;$("cntR").textContent=rq.length;
    const np=rq.filter(r=>isPend(r)).length;$("dPend").textContent=np;$("dPend").hidden=!np;
    if(curTab==="cal")renderCal();
    renderReqs();
  }
  function resetTW(){$("formTW").reset();$("formTW").hidden=true;$("openTW").hidden=false;}
  $("openTW").onclick=()=>{$("formTW").hidden=false;$("openTW").hidden=true;showErr("tErr","");$("twType").focus();};
  $("cancelTW").onclick=()=>{resetTW();showErr("tErr","");};
  $("formTW").onsubmit=async e=>{
    e.preventDefault();
    const s=soldierById(curSoldier);if(!s)return;
    const type=wType($("twType").value),num=$("twNoNum").checked?"":$("twNum").value.trim();
    if(!num&&!$("twNoNum").checked)return showErr("tErr","כתבו מספר, או סמנו \"אין מספר צ'\".");
    if(num&&weapons.some(w=>String(w.num||"").trim()===String(num).trim()&&wType(w.type)===wType(type)))return showErr("tErr","הנשק הזה כבר רשום. אפשר להחתים אותו מהרשימה למעלה.");
    const btn=e.submitter;if(btn)btn.disabled=true;
    const nw={type,num,qty:num?1:qtyOf("twNoNum"),owner:curSoldier,unit:s.unit,addedBy:uid,at:Date.now()};{const m=autoMount(nw);if(m)nw.mount=m;}
    const ok=await write("weapons/"+newId(),nw,"tErr");
    if(btn)btn.disabled=false;if(ok)resetTW();
  };
  let editingPhone=null;
  const telHref=p=>"tel:"+String(p).replace(/[^\d+]/g,"");
  function renderPhone(s){
    const box=$("dPhone");
    if(editingPhone===s.id&&box.querySelector("input"))return;
    box.textContent="";
    if(editingPhone===s.id){
      const inp=el("input");inp.type="tel";inp.className="ltr";inp.inputMode="tel";inp.maxLength=20;inp.value=s.phone||"";inp.placeholder="050-0000000";
      const sv=el("button","primary sm","שמירה");sv.type="button";
      const cn=el("button","ghost sm","ביטול");cn.type="button";
      sv.onclick=async()=>{sv.disabled=true;await patch("soldiers/"+s.id,{phone:inp.value.trim()});editingPhone=null;renderDetail();};
      cn.onclick=()=>{editingPhone=null;renderDetail();};
      const r=el("div","ubtns");r.append(inp,sv,cn);box.append(r);inp.focus();return;
    }
    if(s.phone){
      const loc=String(s.phone).replace(/^\+972[\s-]*/,"0").replace(/\s+/g,"");
      const a=el("a","tel");a.href=telHref(s.phone);a.setAttribute("aria-label","התקשרות");a.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>';a.append(el("span",null,loc));
      const wa=el("a","wa");wa.href="https://wa.me/"+String(s.phone).replace(/\D/g,"").replace(/^0/,"972");wa.target="_blank";wa.rel="noopener";wa.setAttribute("aria-label","וואטסאפ");
      wa.innerHTML='<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.6.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.3 2.2 2.2 0 0 0 .2-1.3c-.1-.1-.3-.2-.5-.3z"/></svg>';
      box.append(a,wa);
    }else{const ed=el("button","addtel","+ טלפון");ed.type="button";ed.onclick=()=>{editingPhone=s.id;renderDetail();};box.append(ed);}
  }
  /* more details: home address and the parents' phones, folded behind a small button */
  let moreOpen=false,moreEdit=null;
  $("dMoreBtn").onclick=()=>{moreOpen=!moreOpen;moreEdit=null;const s=soldierById(curSoldier);if(s)renderMore(s);};
  // a phone number as a button that opens the dialer
  function callBtn(ph){
    const a=el("a","callbtn");a.href=telHref(ph);a.setAttribute("aria-label","חיוג ל-"+ph);
    a.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>';
    a.append(el("span",null,String(ph).replace(/^\+972[\s-]*/,"0")));return a;
  }
  function renderMore(s){
    const btn=$("dMoreBtn"),box=$("dMore");
    btn.setAttribute("aria-expanded",String(moreOpen));btn.querySelector("span").textContent=moreOpen?"▴":"▾";
    box.hidden=!moreOpen;if(!moreOpen)return;
    if(moreEdit===s.id&&box.querySelector("input"))return;
    moreInto(box,s,moreEdit===s.id,()=>{moreEdit=s.id;renderMore(s);},()=>{moreEdit=null;renderMore(soldierById(s.id)||s);});
  }
  // the details themselves (view or edit), shared by the soldier page and the ת"ש rubric
  function moreInto(box,s,editing,onEdit,onDone){
    box.textContent="";
    const P=(s.parents||[]).concat([{},{}]).slice(0,2);
    if(editing){
      const f=(lbl,v,ph,type,cls)=>{const l=el("label","f",lbl);const i=el("input");i.type=type||"text";if(cls)i.className=cls;if(type==="tel")i.inputMode="tel";i.value=v||"";i.placeholder=ph||"";l.append(i);box.append(l);return i;};
      const ad=f("כתובת מגורים",s.address,"רחוב, מספר, עיר");
      const n1=f("שם האבא",P[0].name,"למשל: יוסי"),t1=f("טלפון האבא",P[0].phone,"050-0000000","tel","ltr");
      const n2=f("שם האמא",P[1].name,"למשל: רונית"),t2=f("טלפון האמא",P[1].phone,"050-0000000","tel","ltr");
      const en=f("איש קשר לחירום",(s.emerg||{}).name,"שם וקרבה, למשל: דנה, אחות"),et=f("טלפון לחירום",(s.emerg||{}).phone,"050-0000000","tel","ltr");
      const tl=el("label","f",'ת"ש');const ts=el("textarea");ts.rows=4;ts.maxLength=2000;ts.value=s.tash||"";ts.placeholder="כל מה שחשוב לדעת, מצב משפחתי, כלכלי, אישורים, מה סוכם…";tl.append(ts);box.append(tl);
      const r=el("div","row2");const sv=el("button","primary","שמירת הפרטים");sv.type="button";const cn=el("button","ghost","ביטול");cn.type="button";
      sv.onclick=async()=>{sv.disabled=true;
        // always two places: [0] is the father, [1] the mother
        const parents=[{who:"אבא",name:n1.value.trim(),phone:t1.value.trim()},{who:"אמא",name:n2.value.trim(),phone:t2.value.trim()}];
        const ok=await patch("soldiers/"+s.id,{address:ad.value.trim(),parents,emerg:{name:en.value.trim(),phone:et.value.trim()},tash:ts.value.trim()});onDone();if(ok)toast("הפרטים נשמרו");};
      cn.onclick=()=>{onDone();};
      r.append(sv,cn);box.append(r);ad.focus();return;
    }
    const row=(lbl,content)=>{const d=el("div","mrow");d.append(el("span","ml",lbl));const v=el("div","mv");content.forEach(c=>v.append(c));d.append(v);box.append(d);};
    if(s.address){
      const t=el("span","mt",s.address);
      const wz=el("a","mlink","Waze");wz.href="https://waze.com/ul?q="+encodeURIComponent(s.address)+"&navigate=yes";wz.target="_blank";wz.rel="noopener";
      const gm=el("a","mlink","מפה");gm.href="https://maps.google.com/?q="+encodeURIComponent(s.address);gm.target="_blank";gm.rel="noopener";
      const lk=el("span","mlinks");lk.append(wz,gm);row("כתובת",[t,lk]);
    }else row("כתובת",[el("span","mini","לא הוזנה")]);
    const ps=P.map((p,i)=>Object.assign({},p||{},{lbl:(p&&p.who)||(i?"אמא":"אבא")})).filter(p=>p.name||p.phone);
    if(ps.length)ps.forEach(p=>{
      const parts=[el("span","mt",p.name||p.lbl)];
      if(p.phone){const a=callBtn(p.phone);
        const wa=el("a","mlink","וואטסאפ");wa.href="https://wa.me/"+String(p.phone).replace(/\D/g,"").replace(/^0/,"972");wa.target="_blank";wa.rel="noopener";
        const lk=el("span","mlinks");lk.append(a,wa);parts.push(lk);}
      row(p.lbl,parts);});
    else{row("אבא",[el("span","mini","לא הוזן")]);row("אמא",[el("span","mini","לא הוזן")]);}
    {const e=s.emerg||{};
      if(e.name||e.phone){const parts=[el("span","mt",e.name||"איש קשר")];
        if(e.phone){const a=callBtn(e.phone);
          const wa=el("a","mlink","וואטסאפ");wa.href="https://wa.me/"+String(e.phone).replace(/\D/g,"").replace(/^0/,"972");wa.target="_blank";wa.rel="noopener";
          const lk=el("span","mlinks");lk.append(a,wa);parts.push(lk);}
        row("חירום",parts);}
      else row("חירום",[el("span","mini","לא הוזן")]);}
    if((s.tash||"").trim())row('ת"ש',[el("div","mtash",s.tash)]);else row('ת"ש',[el("span","mini","לא נכתב")]);
    const ed=el("button","linkbtn",s.address||ps.length||s.tash||(s.emerg&&(s.emerg.name||s.emerg.phone))?"עריכה":"+ הוספת פרטים");ed.type="button";ed.onclick=()=>onEdit();
    box.append(ed);
  }
  /* admin only: edit a soldier and set his role */
  let dePhotoData=null;
  $("dEdit").onclick=()=>{
    const s=soldierById(curSoldier);if(!s)return;
    const f=$("dEditForm");if(!f.hidden){f.hidden=true;return;}
    $("deRole").value=s.role||"חייל";$("deName").value=s.name||"";$("deNick").value=s.nick||"";$("deNum").value=s.num||"";$("deSquad").value=s.squad||"";sqSync("deRole","deSquad");$("dePhone").value=s.phone||"";$("dePakal").value=s.pakal||"";
    dePhotoData=null;const pv=$("dePrev");pv.innerHTML="";pv.style.backgroundImage=s.photo?"url("+s.photo+")":"";pv.style.backgroundSize="cover";if(!s.photo)pv.innerHTML=personSvg;
    showErr("deErr","");f.hidden=false;f.scrollIntoView({block:"nearest"});
    const dd=$("deDup");dd.textContent="";
    const nd=x=>(s.notDup||[]).includes(x.id)||(x.notDup||[]).includes(s.id);
    const cands=soldiers.filter(x=>x.id!==s.id&&!nd(x)&&sameUpTo(x.unit,s.unit,5)&&(sameName(x.name,s.name)||(s.num&&x.num===s.num)||nameToks(x.name).some(w=>nameToks(s.name).includes(w))));
    dd.hidden=!cands.length;
    // one question per look-alike: same person (merge) or two different people (stop asking)
    const info=x=>[x.num?"מ.א "+x.num:"",x.squad?"כיתה "+x.squad:"",weapons.filter(w=>w.owner===x.id).length+' אמל"ח',x.memberId?"📱 מחובר לאפליקציה":""].filter(Boolean).join(" · ");
    cands.forEach(x=>{const q=el("div","dupq");
      q.append(el("strong",null,"האם "+cleanName(s.name)+" ו"+cleanName(x.name)+" הם אותו אדם?"),el("span","mini",x.name+": "+info(x)));
      const yes=el("button","ghost sm","כן, אותו אדם: איחוד");yes.type="button";
      const no=el("button","ghost sm","לא, אנשים שונים");no.type="button";
      yes.onclick=async()=>{yes.disabled=no.disabled=true;
        try{await mergeSoldiers(s,x);toast("הרשומות אוחדו. הצל\"מ, האירועים והבקש\"צים עברו ל"+cleanName(s.name));$("dEditForm").hidden=true;}catch(e){showErr("deErr",errMsg(e));yes.disabled=no.disabled=false;}};
      no.onclick=()=>{patch("soldiers/"+s.id,{notDup:(s.notDup||[]).concat([x.id])});patch("soldiers/"+x.id,{notDup:(x.notDup||[]).concat([s.id])});
        s.notDup=(s.notDup||[]).concat([x.id]);q.remove();if(!dd.querySelector(".dupq"))dd.hidden=true;toast("סומן: אנשים שונים. לא נשאל שוב");};
      const r=el("div","dupbtns");r.append(yes,no);q.append(r);dd.append(q);});
  };
  $("deCancel").onclick=()=>{$("dEditForm").hidden=true;};
  $("dePhoto").onchange=e=>{
    const file=e.target.files[0];if(!file)return;const img=new Image(),url=URL.createObjectURL(file);
    img.onload=()=>{const z=240,c=document.createElement("canvas");c.width=c.height=z;const m=Math.min(img.width,img.height);
      c.getContext("2d").drawImage(img,(img.width-m)/2,(img.height-m)/2,m,m,0,0,z,z);dePhotoData=c.toDataURL("image/jpeg",0.75);URL.revokeObjectURL(url);
      const pv=$("dePrev");pv.innerHTML="";pv.style.backgroundImage="url("+dePhotoData+")";};
    img.src=url;
  };
  $("dEditForm").onsubmit=async e=>{
    e.preventDefault();
    const s=soldierById(curSoldier);if(!s)return;
    const num=$("deNum").value.trim();
    if(num&&vis(soldiers).some(x=>x.id!==s.id&&x.num===num))return showErr("deErr","כבר קיים חייל עם המספר האישי הזה.");
    const data={role:$("deRole").value,name:$("deName").value.trim(),nick:$("deNick").value.trim(),num,squad:sqNeeded($("deRole").value)?$("deSquad").value:"",phone:$("dePhone").value.trim(),pakal:$("dePakal").value.trim()};
    {const nu=unitForRole(s.unit,data.role);if(nu){data.unit=nu;data.squad="";setTimeout(()=>toast(data.role+" – הועבר מהמחלקה לרמת "+(roleLevel(data.role)===3?"הפלוגה":roleLevel(data.role)===2?"הגדוד":"החטיבה")),400);}}
    if(dePhotoData)data.photo=dePhotoData;
    const b=$("deSave");b.disabled=true;const ok=await patch("soldiers/"+s.id,data,"deErr");b.disabled=false;
    if(ok){if((s.pakal||"")!==data.pakal)try{crewFromPakal(s.id,data.pakal);}catch(_){}$("dEditForm").hidden=true;toast("הפרטים נשמרו");}
  };
  /* status today on the soldier page: in base / on duty / absent, with quick changes */
  function renderStatus(s){
    const box=$("dStatus");box.textContent="";
    const t=key(new Date());
    const ab=vis(events).filter(x=>x.kind==="abs"&&x.soldierId===s.id&&x.date&&x.date<=t&&(x.to||x.date)>=t);
    const rq=vis(requests).filter(r=>r.soldierId===s.id&&r.status==="approved"&&reqOutNow(r));
    const head=el("div","sthead");
    const away=ab.some(x=>absNow(x,t))||rq.length;
    const fullDay=ab.some(x=>absNow(x,t)&&(x.allDay||!x.start||!x.end))||rq.some(r=>!r.fromTime&&!r.toTime);
    const partial=ab.some(x=>!x.allDay&&x.start&&x.end);
    head.append(el("span","stdot"+(away?" away":"")),el("b",null,away?(fullDay?"לא בנוכחות היום":"לא בנוכחות עכשיו"):(partial?"בנוכחות עכשיו":"בנוכחות היום")));
    box.append(head);box.classList.toggle("away",!!away);
    const yest=()=>{const d=new Date();d.setDate(d.getDate()-1);return key(d);},tom=()=>{const d=new Date();d.setDate(d.getDate()+1);return key(d);};
    const grp=new Map();ab.forEach(x=>{const k=(x.absType||"")+"|"+(x.allDay||!x.start?"d":x.start+x.end);if(!grp.has(k))grp.set(k,[]);grp.get(k).push(x);});
    [...grp.values()].forEach(G=>{
      const x=Object.assign({},G[0],{to:G.map(y=>y.to||y.date).sort().pop()});
      const r=el("div","strow");
      const txt=absLine(x);
      r.append(el("span","awaytag",x.absType||"היעדרות"),el("span","sttext",txt));
      const back=el("button","approve sm","החזרה לנוכחות");back.type="button";
      back.onclick=async()=>{back.disabled=true;
        for(const x of G){
          if(x.date>=t&&(x.to||x.date)<=t)await remove("events/"+x.id);
          else if(x.date<t)await patch("events/"+x.id,{to:yest()});
          else await patch("events/"+x.id,{date:tom()});}
        toast(s.name+" חזר לנוכחות");};
      r.append(back);box.append(r);
    });
    rq.forEach(q=>{
      const r=el("div","strow");
      r.append(el("span","awaytag",'בקש"צ'),el("span","sttext",(q.reason||"")+" · חוזר "+fmtG(q.to||q.from)+(q.toTime?" ב-\u2066"+q.toTime+"\u2069":"")));
      const back=el("button","approve sm","החזרה לנוכחות");back.type="button";
      back.onclick=()=>{back.disabled=true;returnReq(q,"requests");};
      r.append(back);box.append(r);
    });
    const add=el("button","ghost sm secadd","+ היעדרות");add.type="button";add.setAttribute("aria-label","הוספת תורנות או היעדרות");
    add.onclick=()=>{location.hash="absent";setTimeout(()=>{$("openAB").click();const sel=$("abSoldier");if([...sel.options].some(o=>o.value===s.id))sel.value=s.id;},60);};
    head.append(add);
    punDetail(s);
    {const ov=fitOverall(s.id),n=fitUsed().filter(a=>(fitSeries(a).get(s.id)||[]).length).length;$("dFitN").textContent=ov==null?"":"ציון יחסי "+ov+" · "+n+" פעילויות";}
  }
  $("assignBtn").onclick=async()=>{
    const id=$("assignSel").value;if(!id)return showErr("tErr","בחרו נשק מהרשימה.");
    const s=soldierById(curSoldier);if(!s)return;
    const w=weapons.find(x=>x.id===id),m=w?autoMount(Object.assign({},w,{owner:curSoldier,mount:""})):null;
    await patch("weapons/"+id,{owner:curSoldier,prevOwnerName:"",unit:s.unit,mount:m||""},"tErr");
  };

  /* ---------- calendar ---------- */
  function reqDays(r){
    const out=[];if(!r.from)return out;let d=parseKey(r.from);const end=parseKey(r.to&&r.to>=r.from?r.to:r.from);
    for(let i=0;d<=end&&i<62;i++){out.push(key(d));d=new Date(d.getFullYear(),d.getMonth(),d.getDate()+1);}return out;
  }
  function renderCal(){
    if(!curSoldier||!soldierById(curSoldier))return;
    const first=new Date(calY,calM,1),last=new Date(calY,calM+1,0);
    $("calG").textContent=GM[calM]+" "+calY;
    const h1=heb(first),h2=heb(last);
    $("calH").textContent=h1?(h1.month===h2.month?h1.month:h1.month+" – "+h2.month)+" "+gem(h2.year%1000):"";
    const ev=vis(events).filter(x=>x.soldierId===curSoldier&&(!x.kind||x.kind==="abs"));
    const rqMap={};vis(requests).filter(r=>r.soldierId===curSoldier&&r.status!=="rejected").forEach(r=>reqDays(r).forEach(k=>rqMap[k]=1));
    const evMap={};ev.forEach(x=>evMap[x.date]=(evMap[x.date]||0)+1);
    const g=$("calGrid");g.textContent="";DOW.forEach(d=>g.append(el("div","dow",d)));
    for(let i=0;i<first.getDay();i++)g.append(el("div","day out"));
    const tk=key(new Date());
    for(let d=1;d<=last.getDate();d++){
      const dt=new Date(calY,calM,d),k=key(dt);
      const b=el("button","day"+(k===tk?" today":"")+(k===selDay?" sel":""));b.type="button";
      const h=heb(dt);const top=el("div");top.append(el("span","gd",d));
      const dots=el("div","dots");for(let i=0;i<Math.min(evMap[k]||0,3);i++)dots.append(el("span","dot"));if(rqMap[k])dots.append(el("span","dot r"));
      b.append(top,el("div","hd",h?gem(h.day):""),dots);
      b.setAttribute("aria-label",d+" "+GM[calM]+(h?", "+hebFull(dt):""));
      b.onclick=()=>{selDay=k;renderCal();};g.append(b);
    }
    const sd=parseKey(selDay);
    $("dayHead").textContent="יום "+DOWL[sd.getDay()]+", "+fmtG(selDay)+(hParts?" · "+hebFull(sd):"");
    const ul=$("dayList");ul.textContent="";
    ev.filter(x=>x.date===selDay).sort((a,b)=>(a.time||"").localeCompare(b.time||"")).forEach(x=>{
      const li=el("li");const info=el("div","info");info.append(el("div","n1",x.title));if(x.time)info.append(el("div","n2",x.time));
      const ac=el("div","abacts");ac.append(edBtn(()=>editSheet("עריכת אירוע",x,[{k:"title",l:"מה",req:1,max:80},{k:"date",l:"תאריך",t:"date",req:1,half:1},{k:"time",l:"שעה",t:"time",half:1}],evSave(x.id,V=>({title:V.title,date:V.date,time:V.time})))),
        delBtn(()=>remove("events/"+x.id)));
      li.append(info,ac);ul.append(li);
    });
    vis(requests).filter(r=>r.soldierId===curSoldier&&reqDays(r).includes(selDay)).forEach(r=>{
      const li=el("li");const info=el("div","info");info.append(el("div","n1",'בקש"צ: '+r.reason));li.append(info,el("span","pill st-"+r.status,ST[r.status]||""));ul.append(li);
    });
    if(!ul.children.length)ul.append(el("li","mini","אין אירועים ביום הזה."));
  }
  $("prevM").onclick=()=>{calM--;if(calM<0){calM=11;calY--;}renderCal();};
  $("nextM").onclick=()=>{calM++;if(calM>11){calM=0;calY++;}renderCal();};
  $("formE").onsubmit=async e=>{
    e.preventDefault();const s=soldierById(curSoldier);const title=$("eTitle").value.trim();if(!title||!s)return;
    if(await write("events/"+newId(),{soldierId:curSoldier,unit:s.unit,date:selDay,time:$("eTime").value||"",title,addedBy:uid,at:Date.now()},"eErr"))$("formE").reset();
  };

  /* ---------- requests ---------- */
  // editing a request after it was sent: the one who entered it or a deciding commander; one that's already over — only a master-key holder
  const reqEd=new Map();
  const reqPast=r=>(r.to||r.from||"")<todayKey();
  const canEditReq=r=>reqPast(r)?(isMaster||isAdmin):(canDecideReq(r.unit)||r.addedBy===uid||isMaster||isAdmin);
  function reqEditCard(r,base,c){
    const D=reqEd.get(r.id);
    c.append(el("b",null,"עריכת הבקשה"));
    const f=(lbl,k,type,attrs)=>{const l=el("label","f",lbl);const i=el(type==="textarea"?"textarea":"input");if(type!=="textarea")i.type=type;Object.assign(i,attrs||{});i.value=D[k]||"";i.oninput=()=>{D[k]=i.value;};l.append(i);return l;};
    const r1=el("div","row2");r1.append(f("מתאריך","from","date"),f("שעת יציאה","fromTime","time"));
    const r2=el("div","row2");r2.append(f("עד תאריך","to","date"),f("שעת חזרה","toTime","time"));
    c.append(r1,r2,f("סיבה","reason","text",{maxLength:200}));
    const il=el("label","f",base==="events"?"דחיפות":"חשיבות");const is=el("select");Object.entries(IMP).forEach(([v,t])=>{const o=el("option",null,t);o.value=v;is.append(o);});is.value=String(D.imp||2);is.onchange=()=>{D.imp=Number(is.value);};il.append(is);c.append(il);
    c.append(f("הערות","notes","textarea",{maxLength:500}));
    const er=el("p","err");er.hidden=true;c.append(er);
    const row=el("div","row2");const sv=el("button","primary","שמירת השינויים");sv.type="button";const cn=el("button","ghost","ביטול");cn.type="button";
    sv.onclick=async()=>{
      const from=D.from,to=D.to||D.from;
      if(!from){er.hidden=false;er.textContent="בחרו תאריך התחלה.";return;}
      if(to<from){er.hidden=false;er.textContent="תאריך הסיום מוקדם מתאריך ההתחלה.";return;}
      if(to===from&&D.fromTime&&D.toTime&&D.toTime<=D.fromTime){er.hidden=false;er.textContent="שעת החזרה מוקדמת משעת היציאה.";return;}
      if(!String(D.reason||"").trim()){er.hidden=false;er.textContent="כתבו סיבה.";return;}
      sv.disabled=true;
      const ok=await patch(base+"/"+r.id,{from,to,fromTime:D.fromTime||"",toTime:D.toTime||"",reason:String(D.reason).trim(),imp:Number(D.imp)||2,notes:String(D.notes||"").trim(),editedAt:Date.now(),editedByName:(me&&me.name)||""});
      if(ok){reqEd.delete(r.id);toast("הבקשה עודכנה");renderAllNow(true);}else sv.disabled=false;};
    cn.onclick=()=>{reqEd.delete(r.id);renderAllNow(true);};
    row.append(sv,cn);c.append(row);
    return c;
  }
  // a worn rubber stamp: thick frame, thin inner frame, heavy letters, ink missing in specks
  let stampDefs=false;
  function stampSvg(ok){
    const NS="http://www.w3.org/2000/svg";
    if(!stampDefs){stampDefs=true;const d=document.createElementNS(NS,"svg");d.setAttribute("width","0");d.setAttribute("height","0");d.style.position="absolute";d.setAttribute("aria-hidden","true");
      d.innerHTML='<defs><filter id="stampWorn" x="-5%" y="-10%" width="110%" height="120%">'+
        '<feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="7" result="warp"/>'+
        '<feDisplacementMap in="SourceGraphic" in2="warp" scale="3.2" xChannelSelector="R" yChannelSelector="G" result="rough"/>'+
        '<feTurbulence type="fractalNoise" baseFrequency="0.28" numOctaves="3" seed="3" result="n"/>'+
        '<feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -22 14.8" result="holes"/>'+
        '<feTurbulence type="turbulence" baseFrequency="0.02 0.22" numOctaves="1" seed="11" result="s"/>'+
        '<feColorMatrix in="s" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -30 19" result="scratch"/>'+
        '<feComposite in="holes" in2="scratch" operator="in" result="mask"/>'+
        '<feComposite in="rough" in2="mask" operator="in"/></filter></defs>';
      document.body.append(d);}
    // ok: true = אושר, false = נדחה, "lapsed" = עבר התאריך (grey, smaller letters to fit)
    const lp=ok==="lapsed",t=lp?"עבר התאריך":ok?"אושר":"נדחה",sv=document.createElementNS(NS,"svg");
    sv.setAttribute("viewBox","0 0 230 104");sv.setAttribute("class","stamp "+(lp?"lp":ok?"ok":"no"));sv.setAttribute("role","img");sv.setAttribute("aria-label",t);
    sv.innerHTML='<g filter="url(#stampWorn)"><rect x="5" y="5" width="220" height="94" fill="none" stroke="currentColor" stroke-width="8"/>'+
      '<rect x="17" y="17" width="196" height="70" fill="none" stroke="currentColor" stroke-width="3"/>'+
      '<text x="115" y="70" text-anchor="middle" fill="currentColor" font-size="'+(lp?38:56)+'" font-weight="900" stroke="currentColor" stroke-width="'+(lp?1.8:2.4)+'" stroke-linejoin="round" font-family="Secular One, Assistant, sans-serif" letter-spacing="'+(lp?1:3)+'"'+(lp?' textLength="180" lengthAdjust="spacingAndGlyphs" y="66"':'')+'>'+t+'</text></g>';
    return sv;
  }
  function reqCard(r,withName,base){base=base||"requests";
    const canDecide=canDecideReq(r.unit);
    if(reqEd.has(r.id)){const c=el("div","req editing");return reqEditCard(r,base,c);}
    const sol=soldierById(r.soldierId);
      const c=el("div","req"+(r.status==="approved"&&reqOutNow(r)?" out":""));c.dataset.fid=r.id;
      if(withName){const a=el("a","who",sol?sol.name:r.via==="link"?(r.sname||"חייל")+(r.pid?" · מ.א "+r.pid:""):"חייל שנמחק");if(sol)a.href="#soldier-"+sol.id;const sub=sol?[sol.squad?"כיתה "+sol.squad:"",reqOutNow(r)&&r.status==="approved"?"🏠 בחוץ עכשיו":""].filter(Boolean).join(" · "):"";const hd=el("div");hd.append(a);if(sub)hd.append(el("span","mini"," · "+sub));c.append(hd);}
const top=el("div","top");
      top.append(el("span","when",reqWhen(r)));if(reqLapsed(r)){}else if(r.status==="pending")top.append(el("span","pill st-pending",ST.pending||""));c.append(top);if(reqLapsed(r))c.classList.add("lapsed");
      // decided: a rubber stamp across the card's corner
      if(r.status==="approved"||r.status==="rejected"){c.append(stampSvg(r.status==="approved"));c.classList.add("stamped");}
      else if(reqLapsed(r)){c.append(stampSvg("lapsed"));c.classList.add("stamped");}
      if(hParts)c.append(el("div","mini",hebFull(parseKey(r.from))));
      c.append(el("div","n1",r.reason));
      const im=el("div");im.append(el("span","imp imp-"+r.imp,(base==="events"?"דחיפות: ":"חשיבות: ")+(IMP[r.imp]||"")));c.append(im);
      if(r.notes)c.append(el("div","notes",r.notes));
      if(r.via==="link"){const m=el("div","mini","📱 הוגש ע\"י החייל בקישור"+(r.at?" · "+fmtG(key(new Date(r.at))):""));c.append(m);
        if(!sol){const w=el("div","mini","⚠️ לא נמצא חייל עם המספר האישי הזה. ");const b=el("button","linkbtn","שיוך לחייל");b.type="button";b.onclick=()=>linkAssign("requests",r);w.append(b);c.append(w);}}
      else{const who=reqBy(r);c.append(el("div","mini","✍️ הוזן ע\"י "+(who||"לא ידוע")+(r.at>1e12?" · "+fmtG(key(new Date(r.at))):"")));}
      if(r.returnedAt)c.append(el("div","mini","↩ חזר לנוכחות ב-\u2066"+(r.toTime||"")+"\u2069 · "+fmtG(r.to||"")+(r.returnedByName?' (ע"י '+r.returnedByName+")":"")));
      if(r.status!=="pending"&&r.decidedAt)c.append(el("div","mini",(r.status==="approved"?"אושר":"נדחה")+(r.decidedByName?' ע"י '+r.decidedByName:"")+" · "+fmtG(key(new Date(r.decidedAt)))));
      if(r.editedAt)c.append(el("div","mini","✏️ נערך"+(r.editedByName?' ע"י '+r.editedByName:"")+" · "+fmtG(key(new Date(r.editedAt)))));
      if(canDecide){const row=el("div","row2");
        if(r.status!=="approved"&&!reqLapsed(r)){const a=el("button","approve","אישור");a.type="button";a.onclick=()=>decide(r,"approved",base);row.append(a);}
        if(r.status!=="rejected"){const n=el("button","reject","דחייה");n.type="button";n.onclick=()=>decide(r,"rejected",base);row.append(n);}
        c.append(row);}
      const d=el("div","reqfoot");
      if(canEditReq(r)){const e=el("button","linkbtn","✏️ עריכה");e.type="button";e.onclick=()=>{reqEd.set(r.id,{from:r.from||"",to:r.to||"",fromTime:r.fromTime||"",toTime:r.toTime||"",reason:r.reason||"",imp:r.imp||2,notes:r.notes||""});renderAllNow(true);};d.append(e);}
      d.append(delBtn(()=>remove(base+"/"+r.id)));c.append(d);
    return c;
  }
  function renderReqs(){
    const s=soldierById(curSoldier);if(!s)return;
    const box=$("listR");box.textContent="";
    const order={pending:0,approved:1,rejected:2};
    const rq=vis(requests).filter(r=>r.soldierId===curSoldier).sort((a,b)=>(order[a.status]-order[b.status])||(b.from||"").localeCompare(a.from||""));
    rq.forEach(r=>box.append(reqCard(r,false)));
    $("emptyR").hidden=rq.length>0;
  }
  async function decide(r,status,base){if(!canDecideReq(r.unit))return;await patch((base||"requests")+"/"+r.id,{status,decidedBy:uid,decidedByName:((me&&me.name)||"")+((me&&me.title)?" ("+me.title+")":isAdmin?" (מנהל)":""),decidedAt:Date.now()},"rErr");}
  function resetR(){$("formR").reset();showErr("rErr","");$("formR").hidden=true;$("openR").hidden=false;}
  $("openR").onclick=()=>{$("formR").hidden=false;$("openR").hidden=true;$("rFrom").value=key(new Date());$("rReason").focus();};
  $("cancelR").onclick=resetR;
  $("formR").onsubmit=async e=>{
    e.preventDefault();const s=soldierById(curSoldier);if(!s)return;
    const from=$("rFrom").value,to=$("rTo").value||from;
    if(to<from)return showErr("rErr","תאריך הסיום מוקדם מתאריך ההתחלה.");
    const fromTime=$("rFromT").value,toTime=$("rToT").value;
    if(to===from&&fromTime&&toTime&&toTime<=fromTime)return showErr("rErr","שעת החזרה מוקדמת משעת היציאה.");
    const btn=e.submitter;if(btn)btn.disabled=true;
    const ok=await write("requests/"+newId(),{soldierId:curSoldier,unit:s.unit,from,to,fromTime,toTime,reason:$("rReason").value.trim(),imp:Number($("rImp").value),notes:$("rNotes").value.trim(),status:"pending",decidedBy:"",addedBy:uid,addedByName:(me&&me.name)||"",at:Date.now()},"rErr");
    if(btn)btn.disabled=false;if(ok)resetR();
  };

  /* ---------- weapons ---------- */
  function fillOwnerSelect(val,w){
    const sel=$("wOwner");sel.textContent="";const o0=el("option",null,"לא משויך");o0.value="";sel.append(o0);
    if(me){const om=el("option",null,"אני ("+(me.name||"")+")");om.value="me";sel.append(om);}
    if(w&&w.ownerMember&&w.ownerMember!==uid){const oc=el("option",null,(w.ownerName||"מפקד")+" (מפקד)");oc.value="m:"+w.ownerMember;sel.append(oc);}
    vis(soldiers).sort((a,b)=>(a.name||"").localeCompare(b.name||"","he")).forEach(s=>{const o=el("option",null,s.name+" · "+s.num);o.value=s.id;sel.append(o);});
    sel.value=w&&w.ownerMember?(w.ownerMember===uid?"me":"m:"+w.ownerMember):(val&&soldierById(val)?val:"");
    $("wUnitWrap").hidden=!!soldierById(sel.value);
  }
  $("wOwner").onchange=()=>{$("wUnitWrap").hidden=!!soldierById($("wOwner").value);};
  /* ---------- weapon faults ---------- */
  let faultOnly=false;
  const openFaults=w=>(w.faults||[]).filter(f=>!f.fixed);
  const fmtD=t=>{const d=new Date(t);return d.getDate()+"."+(d.getMonth()+1)+"."+String(d.getFullYear()).slice(2);};
  function faultLine(w){
    const of=openFaults(w);if(!of.length)return null;
    const d=el("div","faultline");d.textContent="⚠ תקלה שעוד לא תוקנה: "+of.map(f=>f.desc).join(" · ");return d;
  }
  let cardW=null;
  async function saveFaults(id,arr){return patch("weapons/"+id,{faults:arr},"wcErr");}
  {let afW=null;
    const afRender=()=>{const q=$("afSearch").value.trim().toLowerCase(),ul=$("afList");ul.textContent="";
      if(!q){ul.hidden=true;return;}
      const own=w=>{const o=w.owner&&soldiers.find(z=>z.id===w.owner);return o?o.name:(w.ownerName||"");};
      const R=vis(weapons).filter(w=>(wType(w.type)+" "+(w.num||"")+" "+own(w)).toLowerCase().includes(q)).slice(0,30);
      if(!R.length){ul.append(el("li","pkhead","לא נמצא"));}
      R.forEach(w=>{const li=el("li","pkitem");li.append(el("span",null,wType(w.type)+" "),el("b",null,"\u2066"+(w.num||"")+"\u2069"),el("span","mini"," "+(own(w)||"לא חתום")));
        li.onclick=()=>{afW=w.id;ul.hidden=true;$("afWrap").hidden=true;const c=$("afChip");c.textContent="";c.append(wType(w.type)+" "+(w.num||"")+(own(w)?" · "+own(w):""));
          const ch=el("button","linkbtn","שינוי");ch.type="button";ch.onclick=()=>{afW=null;c.hidden=true;$("afWrap").hidden=false;$("afSearch").value="";$("afSearch").focus();};c.append(" ",ch);c.hidden=false;$("afDesc").focus();};
        ul.append(li);});
      ul.hidden=false;};
    const afReset=()=>{afW=null;$("formAF").reset();$("formAF").hidden=true;$("openAF").hidden=false;$("afChip").hidden=true;$("afWrap").hidden=false;$("afList").hidden=true;showErr("afErr","");};
    $("afSearch").oninput=afRender;
    $("openAF").onclick=()=>{afReset();$("formAF").hidden=false;$("openAF").hidden=true;$("afSearch").focus();};
    $("afCancel").onclick=afReset;
    $("formAF").onsubmit=async e=>{e.preventDefault();
      const w=afW&&weapons.find(x=>x.id===afW);if(!w)return showErr("afErr","חפשו ובחרו את הפריט.");
      const d=$("afDesc").value.trim();if(!d)return;
      const arr=(w.faults||[]).concat([{id:newId(),desc:d,fixed:false,note:"",at:Date.now(),by:uid,byName:(me&&me.name)||""}]);
      const b=$("afSave");b.disabled=true;const ok=await patch("weapons/"+w.id,{faults:arr},"afErr");b.disabled=false;
      if(ok){afReset();toast("התקלה נוספה");}};
  }
  let cardMode="faults";
  function openCard(w,mode){
    resetW();cardW=w.id;cardMode=mode||"faults";$("wCard").hidden=false;$("openW").hidden=true;$("wcNew").value="";showErr("wcErr","");
    $("wcFaultSec").hidden=cardMode!=="faults";$("wcNoteSec").hidden=cardMode!=="notes";
    $("wcNotes").value=w.notes||"";
    renderCard(true);$("wCard").scrollIntoView({block:"start",behavior:"smooth"});
  }
  // sign an unsigned item on a soldier, straight from its card
  function signOnSoldier(w){
    const b=sheet("החתמה על חייל");
    b.append(el("div","mini",wType(w.type)+" "+(w.num||"")+" · בחרו את החייל שחותם:"));
    const pk=el("div","picker");pk.id="wcSignPick";const pw=el("div");pw.style.minHeight="52vh";pw.append(pk);b.append(pw);
    makePicker("wcSignPick","חיפוש חייל…",true,v=>{const pp=pickedPerson(v),s=pp&&pp.soldier;if(!s){toast("בחרו חייל מהרשימה");return;}
      patch("weapons/"+w.id,{owner:s.id,prevOwnerName:"",unit:s.unit},"wcErr").then(ok=>{if(ok){closeSheet();toast("✓ "+wType(w.type)+" הוחתם על "+cleanName(s.name));}});});
    setTimeout(()=>{const i=pk.querySelector("input");if(i)i.focus();},120);
  }
  function closeCard(){cardW=null;$("wCard").hidden=true;$("openW").hidden=false;}
  function renderCard(force){
    if(!cardW)return;
    const w=weapons.find(x=>x.id===cardW);if(!w){closeCard();return;}
    const sb=$("wcStore");sb.setAttribute("aria-pressed",String(!!w.stored));
    sb.textContent=w.stored?"📦 מאופסן"+(w.storedAt?" מ-"+shortD(key(new Date(w.storedAt))):"")+" · הוצאה":"📦 סימון כמאופסן";
    sb.onclick=()=>patch("weapons/"+w.id,w.stored?{stored:false,storedAt:0}:{stored:true,storedAt:Date.now()},"wcErr");
    // edit right here: name of the item, its צ', or the count for items without one
    {let eb=$("wcEdit");if(!eb){eb=el("button","ghost sm","✏ עריכה");eb.id="wcEdit";eb.type="button";const row=el("div","wcrow");sb.before(row);row.append(sb,eb);}
      eb.onclick=()=>weaponEdit(cardW);}
    $("wcIcon").innerHTML=weaponIcon(w.type);$("wcType").textContent=wType(w.type);$("wcNum").textContent=w.num;
    const s=soldierById(w.owner);
    const wo=$("wcOwner");wo.textContent="";
    if(w.ownerMember)wo.append("חתום: "+(w.ownerMember===uid?"אני":(w.ownerName||"מפקד")));
    else if(s)wo.append("חתום: ",sLink(s.name,s.id));
    else{wo.append("לא חתום"+lastLine(w));
      const sg=el("button","primary sm wcsign","✍ החתמה על חייל");sg.type="button";sg.onclick=()=>signOnSoldier(w);wo.append(el("br"),sg);}
    const box=$("wcFaults");
    if(!force&&box.contains(document.activeElement))return;
    box.textContent="";
    const list=(w.faults||[]).slice().sort((a,b)=>(a.fixed-b.fixed)||(b.at-a.at));
    if(!list.length){box.append(el("span","mini","אין תקלות רשומות לנשק הזה."));return;}
    list.forEach(f=>{
      const c=el("div","fault"+(f.fixed?" fixed":""));
      const top=el("div","utop");
      top.append(el("div","n1",f.desc),el("span","pill "+(f.fixed?"st-approved":"st-rejected"),f.fixed?"תוקן":"לא תוקן"));
      c.append(top);
      c.append(el("div","mini","נפתחה "+fmtD(f.at)+(f.byName?" ע\"י "+f.byName:"")+(f.fixed&&f.fixedAt?" · תוקנה "+fmtD(f.fixedAt)+(f.fixedByName?" ע\"י "+f.fixedByName:""):"")));
      if(!f.fixed){
        const note=el("input");note.type="text";note.id="fn"+f.id;note.placeholder="הערת טיפול (לא חובה)";note.value=f.note||"";note.maxLength=200;
        note.onchange=()=>{const arr=(w.faults||[]).map(x=>x.id===f.id?Object.assign({},x,{note:note.value.trim()}):x);saveFaults(w.id,arr);};
        c.append(note);
        const fix=el("button","approve","✓ התקלה תוקנה");fix.type="button";
        fix.onclick=()=>{const arr=(w.faults||[]).map(x=>x.id===f.id?Object.assign({},x,{fixed:true,fixedAt:Date.now(),fixedBy:uid,fixedByName:(me&&me.name)||""}):x);
          fix.disabled=true;fix.textContent="שומר…";
          saveFaults(w.id,arr).then(ok=>{if(ok){closeCard();toast("✓ התקלה סומנה כתוקנה");}else{fix.disabled=false;fix.textContent="✓ התקלה תוקנה";}});};
        c.append(fix);
      }else if(f.note)c.append(el("div","mini","טיפול: "+f.note));
      const row=el("div","ubtns end");
      if(f.fixed){const re=el("button","linkbtn","פתיחה מחדש");re.type="button";re.onclick=()=>{const arr=(w.faults||[]).map(x=>x.id===f.id?Object.assign({},x,{fixed:false,fixedAt:0,fixedBy:"",fixedByName:""}):x);saveFaults(w.id,arr).then(()=>renderCard(true));};row.append(re);}
      row.append(edBtn(()=>editSheet("עריכת תקלה",f,[{k:"desc",l:"מה התקלה",t:"area",req:1,max:200}],V=>saveFaults(w.id,(w.faults||[]).map(z=>z.id===f.id?Object.assign({},z,{desc:V.desc}):z)).then(ok=>{renderCard(true);return ok;}))),
        delBtn(()=>saveFaults(w.id,(w.faults||[]).filter(x=>x.id!==f.id)).then(()=>renderCard(true))));
      c.append(row);box.append(c);
    });
  }
  $("wcAdd").onclick=()=>{
    const w=weapons.find(x=>x.id===cardW);if(!w)return;
    const d=$("wcNew").value.trim();if(!d){showErr("wcErr","כתבו מה התקלה.");$("wcNew").focus();return;}
    const arr=(w.faults||[]).concat([{id:newId(),desc:d,fixed:false,note:"",at:Date.now(),by:uid,byName:(me&&me.name)||""}]);
    $("wcNew").value="";showErr("wcErr","");saveFaults(w.id,arr).then(()=>renderCard(true));
  };
  $("wcNew").onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();$("wcAdd").click();}};
  $("wcClose").onclick=closeCard;
  $("wcSaveNotes").onclick=async()=>{
    const id=cardW;if(!id)return;const b=$("wcSaveNotes");b.disabled=true;
    const ok=await patch("weapons/"+id,{notes:$("wcNotes").value.trim()},"wcErr");
    b.disabled=false;if(ok){b.textContent="נשמר ✓";setTimeout(()=>{b.textContent="שמירת הערות";},1500);}
  };
  /* three-dots menu */
  let menuW=null;
  function openMenu(w,btn){
    const m=$("wMenu");menuW=w;m.hidden=false;
    const r=btn.getBoundingClientRect(),mw=m.offsetWidth||190;
    // open downwards, or upwards when the bottom bar would cover it
    {const mh=m.offsetHeight||220,tb=document.querySelector(".tabbar:not([hidden])"),lim=innerHeight-(tb?tb.offsetHeight:0)-8;
      m.style.top=(window.scrollY+(r.bottom+4+mh>lim&&r.top-4-mh>8?r.top-4-mh:r.bottom+4))+"px";}
    m.style.left=Math.max(8,Math.min(window.innerWidth-mw-8,r.left))+"px";
    const f=openFaults(w).length;m.querySelector('[data-act="faults"]').textContent="⚠ תקלות נשק"+(f?" ("+f+")":"");
    const d=m.querySelector('[data-act="del"]');d.textContent="🗑 מחיקה";d.classList.remove("armed");
  }
  function closeMenu(){$("wMenu").hidden=true;menuW=null;}
  $("wMenu").querySelectorAll("button").forEach(b=>b.onclick=e=>{
    e.stopPropagation();const w=menuW;
    if(b.dataset.act==="del"&&w){
      if(!b.classList.contains("armed")){b.classList.add("armed");b.textContent="לחצו שוב למחיקת "+wType(w.type)+" "+(w.num||"");return;}
      closeMenu();if(cardW===w.id)closeCard();remove("weapons/"+w.id);toast(wType(w.type)+" "+(w.num||"")+" נמחק");return;}
    closeMenu();if(!w)return;
    if(b.dataset.act==="edit"){closeCard();openW(w);}else openCard(w,b.dataset.act);
  });
  document.addEventListener("click",e=>{if(!$("wMenu").hidden&&!$("wMenu").contains(e.target))closeMenu();});
  addEventListener("scroll",()=>{if(!$("wMenu").hidden)closeMenu();},{passive:true});
  let freeOnly=false,alertMode=false;
  const isFree=w=>!w.ownerMember&&(!w.owner||!soldiers.some(x=>x.id===w.owner));
  // who holds it now (a soldier or a commander), by name
  function ownerNameOf(w){if(!w)return "";if(w.ownerMember)return w.ownerName||(w.ownerMember===uid&&me?me.name:"")||"";const s=w.owner&&soldiers.find(x=>x.id===w.owner);return s?s.name||"":"";}
  // who held it last, for one that nobody holds now: saved when it was released; for older ones, the name of a deleted soldier from the backups on this phone
  let bkNames=null;
  function lastOwnerOf(w){
    if(w.prevOwnerName)return w.prevOwnerName;
    if(w.owner&&bkNames&&bkNames.has(w.owner))return bkNames.get(w.owner);
    return "";
  }
  setTimeout(async()=>{try{const m=new Map();for(const b of (await bkList()).reverse())(b.soldiers||[]).forEach(x=>{if(x&&x.id&&x.name)m.set(x.id,x.name);});bkNames=m;if(m.size&&ready)renderAllNow(true);}catch(_){}},4000);
  const lastLine=w=>{const n=lastOwnerOf(w);return n?" · חתום אחרון: "+n:" · לא ידוע מי היה חתום";};
  $("fFree").onclick=()=>{freeOnly=!freeOnly;renderW();};
  $("atGear").onclick=()=>{location.hash="soldiers";};
  $("vfGear").onclick=e=>{e.stopPropagation();$("vfMenu").hidden=!$("vfMenu").hidden;};
  document.addEventListener("click",e=>{if(!$("vfMenu").hidden&&!$("vfMenu").contains(e.target))$("vfMenu").hidden=true;});
  $("vfMenu").querySelectorAll("button").forEach(b=>b.onclick=()=>{$("vfMenu").hidden=true;
    if(b.dataset.act==="add"){location.hash="weapons";setTimeout(()=>{closeCard();openW(null);$("wType").focus();},60);}
    else{location.hash="soldiers";setTimeout(()=>$("openImp").click(),80);}});
  $("vfBell").onclick=()=>{faultOnly=false;freeOnly=false;$("fFault").setAttribute("aria-pressed","false");location.hash="alerts";};
  $("openImpW").onclick=()=>{location.hash="soldiers";setTimeout(()=>$("openImp").click(),80);};
  $("fFault").onclick=()=>{faultOnly=!faultOnly;$("fFault").setAttribute("aria-pressed",String(faultOnly));renderW();};
  function renderW(){
    if($("v-weapons").hidden){counts();return;}
    // in the alerts screen the search and type filter are hidden, so they must not hide anything either
    const q=alertMode?"":$("qW").value.trim().toLowerCase(),ul=$("listW");ul.textContent="";if(bulk.k==="w")bulk.vis=[];
    const W=vis(weapons);
    // type filter options
    const fsel=$("fW"),fv=fsel.value;
    const tc={};W.forEach(w=>{const t=wType(w.type);tc[t]=(tc[t]||0)+1;});const types=Object.keys(tc).sort((a,b)=>(tc[b]-tc[a])||a.localeCompare(b,"he"));
    fsel.textContent="";const f0=el("option",null,"כל הסוגים ("+W.length+")");f0.value="";fsel.append(f0);
    types.forEach(t=>{const o=el("option",null,t+" ("+W.filter(w=>wType(w.type)===t).length+")");o.value=t;fsel.append(o);});
    fsel.value=types.includes(fv)?fv:"";
    const ft=alertMode?"":fsel.value;
    const nf=W.filter(w=>openFaults(w).length).length;
    $("fFault").textContent=(faultOnly?"✓ ":"")+"⚠ תקלות פתוחות ("+nf+")";
    const nfr=W.filter(isFree).length;
    $("fFree").textContent=(freeOnly?"✓ ":"")+"📦 נשקים לא חתומים ("+nfr+")";$("fFree").setAttribute("aria-pressed",String(freeOnly));
    W.filter(w=>{if(alertMode&&!openFaults(w).length&&!isFree(w))return false;if(freeOnly&&!isFree(w))return false;if(faultOnly&&!openFaults(w).length)return false;if(ft&&wType(w.type)!==ft)return false;const s=soldierById(w.owner);return !q||wType(w.type).toLowerCase().includes(q)||(w.num||"").toLowerCase().includes(q)||(s&&(s.name||"").toLowerCase().includes(q));}).forEach(w=>{
      const li=el("li","tap"+(bulk.k==="w"&&bulk.sel.has(w.id)?" picked":""));
      li.onclick=()=>{if(bulk.k==="w"){toggleSel(w.id);return;}openCard(w);};
      if(bulk.k==="w"){const cb=el("span","pick");cb.textContent=bulk.sel.has(w.id)?"✓":"";li.append(cb);}
      bulk.vis.push(w.id);
      const ic=el("div","wicon");svgSet(ic,weaponIcon(w.type));
      const info=el("div","info");info.append(el("div","n1",wType(w.type)),numCell(w));
      const s=soldierById(w.owner);const on3=el("div","n3");
      if(w.ownerMember)on3.append("שייך ל: "+(w.ownerMember===uid?"אני":(w.ownerName||"מפקד"))+" (מפקד)");
      else if(s)on3.append("שייך ל: ",sLink(s.name,s.id));
      else on3.append("לא חתום"+lastLine(w)+" · "+unitText(w.unit));
      info.append(on3);
      const fl=faultLine(w);if(fl)info.append(fl);
      if(w.stored)info.append(el("div","n3 storedtag","📦 מאופסן"));
      if(w.notes)info.append(el("div","n3 notesnip","📝 "+w.notes));
      const dots=el("button","dots","⋮");dots.type="button";dots.setAttribute("aria-label","אפשרויות");
      dots.onclick=e=>{e.stopPropagation();if(!$("wMenu").hidden&&menuW&&menuW.id===w.id){closeMenu();return;}openMenu(w,dots);};
      li.append(ic,info);if(bulk.k!=="w")li.append(dots);ul.append(li);
    });
    if(alertMode){$("emptyW").textContent="אין תקלות פתוחות ואין נשקים לא חתומים. הכול תקין.";$("emptyW").hidden=ul.children.length>0;}
    else{$("emptyW").textContent="עדיין לא נרשם אמל\"ח. לחצו \"הוספת נשק\" כדי להתחיל.";$("emptyW").hidden=W.length>0;}
    counts();if(bulk.k==="w")renderBulk();
    renderCard();
  }
  $("qW").oninput=renderW;$("fW").onchange=renderW;
  function unitIdForPath(p){const u=units.find(x=>p&&sameUpTo(x.path,p,5));return u?u.id:null;}
  function openW(w){
    editingW=w?w.id:null;$("formW").hidden=false;$("openW").hidden=true;
    $("wType").value=w?w.type:"";$("wNum").value=w?w.num:"";$("wNoNum").checked=!!w&&!String(w.num||"").trim();$("wNoNum").__sync&&$("wNoNum").__sync();if($("wNoNumQty"))$("wNoNumQty").value=String(w?wq(w):1);fillOwnerSelect(w?w.owner:"",w);
    unitOptions($("wUnit"),w?unitIdForPath(w.unit):undefined);
    $("wSave").textContent=w?"עדכון הנשק":"שמירת הנשק";showErr("wErr","");
    const dw=$("wDelWrap");dw.textContent="";dw.hidden=!w;
    if(w)dw.append(delBtn(async()=>{await remove("weapons/"+w.id);resetW();},"מחיקת הנשק"));
    $("formW").scrollIntoView({block:"nearest"});$("wType").focus();
  }
  function resetW(){editingW=null;$("formW").reset();showErr("wErr","");$("formW").hidden=true;$("openW").hidden=false;}
  $("openW").onclick=()=>{closeCard();openW(null);};$("cancelW").onclick=resetW;
  $("formW").onsubmit=async e=>{
    e.preventDefault();
    const type=wType($("wType").value),num=$("wNoNum").checked?"":$("wNum").value.trim(),sel=$("wOwner").value;
    if(!num&&!$("wNoNum").checked)return showErr("wErr","כתבו מספר, או סמנו \"אין מספר צ'\".");
    const prevW0=editingW&&weapons.find(w=>w.id===editingW);
    let owner="",ownerMember="",ownerName="";
    if(sel==="me"){ownerMember=uid;ownerName=(me&&me.name)||"";}
    else if(sel.startsWith("m:")){ownerMember=sel.slice(2);ownerName=(prevW0&&prevW0.ownerName)||"";}
    else owner=sel;
    if(num&&weapons.some(w=>w.id!==editingW&&String(w.num||"").trim()===String(num).trim()&&wType(w.type)===wType(type)))return showErr("wErr","הנשק הזה כבר רשום.");
    const s=owner?soldierById(owner):null;
    const prevW=editingW&&weapons.find(w=>w.id===editingW);
    const unit=s?s.unit:(pathOf($("wUnit").value)||(prevW&&prevW.unit));
    if(!unit)return showErr("wErr","בחרו מסגרת לנשק.");
    const btn=e.submitter;if(btn)btn.disabled=true;
    const ok=editingW?await patch("weapons/"+editingW,{type,num,qty:num?1:qtyOf("wNoNum"),owner,ownerMember,ownerName,unit,prevOwnerName:(owner||ownerMember)?"":(()=>{const o=weapons.find(x=>x.id===editingW)||{};return ownerNameOf(o)||o.prevOwnerName||"";})()},"wErr"):await write("weapons/"+newId(),{type,num,qty:num?1:qtyOf("wNoNum"),owner,ownerMember,ownerName,unit,addedBy:uid,at:Date.now()},"wErr");
    if(btn)btn.disabled=false;if(ok)resetW();
  };

  /* ---------- my weapons (commander) ---------- */
  /* the soldier record that is me (a commander who joined by link and also appears in a PDF list) */
  function mySoldier(){
    if(!me||!uid)return null;
    const S=vis(soldiers);
    let s=S.find(x=>x.memberId===uid);if(s)return s;
    if(me.pid){s=S.find(x=>!x.memberId&&x.num===me.pid);if(s)return s;}
    const mt=nameToks(me.name||"");if(mt.length<2)return null;
    const c=S.filter(x=>{if(x.memberId)return false;const st=nameToks(x.name||"");return st.length>=2&&st.length===mt.length&&mt.every(w=>st.includes(w));});
    return c.length===1?c[0]:null;
  }
  /* developer lock: list soldier records that are me outside my own platoon, and offer to remove them */
  let devChecked=false;
  function devSelfCheck(){
    if(devChecked||!realAdmin||asUser||!me||!soldiersLoaded)return;devChecked=true;
    const home=unitById(me.unitId);if(!home||!home.path)return;
    const bad=soldiers.filter(x=>(x.memberId===uid||x.id==="m-"+uid)&&!sameUpTo(x.unit,home.path,home.depth));
    if(!bad.length)return;
    setTimeout(()=>{const b=sheet("נעילת מפתח");
      b.append(el("div","mini","מצאתי שאתה רשום כחייל מחוץ ל"+unitLabel(home)+". כנראה זה קרה בטעות כשעברת בין מסגרות. לבחור מה להסיר:"));
      bad.forEach(x=>{const u=units.find(z=>sameUpTo(x.unit,z.path,z.depth)&&z.depth===Math.max(...units.filter(q=>sameUpTo(x.unit,q.path,q.depth)).map(q=>q.depth)));
        const nW=weapons.filter(w=>w.owner===x.id).length;
        const r=el("button","rsact");r.type="button";r.style.marginTop="8px";
        r.append(el("span",null,"🗑 "+(x.name||"?")+" · "+(u?unitLabel(u):"מסגרת לא ידועה")));
        const sm=el("div","mini",nW?"חתום עליו "+nW+" פריטים, לכן רק אנתק אותו מהחשבון שלך":"יימחק מרשימת החיילים");sm.style.fontWeight="400";r.append(sm);
        r.onclick=async()=>{r.disabled=true;const ok=nW?await patch("soldiers/"+x.id,{memberId:""}):await remove("soldiers/"+x.id);
          sm.textContent=ok!==false?"✓ טופל":"לא הצליח, נסו שוב";if(ok===false)r.disabled=false;};
        b.append(r);
        // the other way round: this is my real unit, and the account moved by mistake
        if(u){const h=el("button","rsact");h.type="button";h.style.marginTop="6px";h.append(el("span",null,"↩ זו המסגרת שלי: להחזיר את החשבון ל"+unitLabel(u)));
          const hs=el("div","mini","החשבון יעבור לשם, ותצא מ"+unitLabel(home));hs.style.fontWeight="400";h.append(hs);
          h.onclick=async()=>{h.disabled=true;try{await qc(fs.doc("members/"+uid).update({unitId:u.id}));me.unitId=u.id;viewSel=u.id;try{localStorage.setItem("viewUnit",u.id);}catch(_){}
            closeSheet();toast("✓ חזרת ל"+unitLabel(u));setTimeout(()=>location.reload(),900);}catch(e){console.warn(e);h.disabled=false;hs.textContent="לא הצליח, נסו שוב";}};
          b.append(h);}});
      const c=el("button","ghost","סגירה");c.type="button";c.style.marginTop="10px";c.onclick=closeSheet;b.append(c);},2500);
  }
  let linkDone=false,creatingMe=false,soldiersLoaded=false;
  // soldiers who got a company / battalion role but still sit in a platoon: move them up (once per opening)
  let roleSweepDone=false;
  function roleSweep(){if(roleSweepDone||!soldiersLoaded||!me||asUser)return;roleSweepDone=true;
    vis(soldiers).forEach(x=>{const nu=unitForRole(x.unit,x.role||roleInName(x.name));if(nu&&inScope(nu))patch("soldiers/"+x.id,{unit:nu,squad:""});});}
  /* A מ"פ (or רס"פ, סמ"פ, משה"ד, מג"ד…) who joined with a platoon's link belongs to his company (or battalion).
     The developer's app moves him: the member's unit becomes the company, created if it doesn't exist yet.
     Only the developer can do it — a commander can't raise his own access. Each member once per opening. */
  const ruDone=new Set();let ruBusy=false;
  const ruTried=()=>{try{return JSON.parse(localStorage.getItem("mp-rutried")||"{}")||{};}catch(_){return {};}};
  // developer: find anyone (soldier or commander) in every unit by any detail, and open his card
  const dsFlat=(o,out=[])=>{if(o==null)return out;if(typeof o==="string"||typeof o==="number")out.push(String(o));else if(Array.isArray(o))o.forEach(x=>dsFlat(x,out));else if(typeof o==="object")Object.values(o).forEach(x=>dsFlat(x,out));return out;};
  const dsNorm=s=>String(s||"").toLowerCase().replace(/["״'׳\-\s]/g,"");
  const dsUnitOf=p=>{p=p||{};let best=null;units.forEach(u=>{if(u.path&&sameUpTo(p,u.path,u.depth)&&(!best||u.depth>best.depth))best=u;});return best;};
  function openDevSearch(){if(!realAdmin)return;
    const b=sheet("חיפוש בכל המסגרות");
    const q=el("input");q.type="search";q.placeholder="שם, מספר אישי, טלפון, כתובת, תפקיד…";q.setAttribute("aria-label","חיפוש");q.className="dsq";
    const info=el("div","fdssum"),list=el("ul","fdslist");b.append(q,info,list);
    const SOL=soldiers.map(s=>({k:"s",s,txt:dsNorm(dsFlat(Object.assign({},s,{at:null,id:null})).join(" "))}));
    const linked=new Set(soldiers.map(s=>s.memberId).filter(Boolean).concat(soldiers.filter(s=>/^m-/.test(s.id)).map(s=>s.id.slice(2))));
    const MEM=allMembers.filter(m=>!linked.has(m.id)).map(m=>({k:"m",m,txt:dsNorm([m.name,m.pid,m.title,m.email,m.phone].join(" "))}));
    const ALL=SOL.concat(MEM);
    const field=(o,qs)=>{for(const [k,v] of Object.entries(o)){if(/^(id|at|by|addedBy|memberId|unit|lastSeen|movedAt|keepAt)$/.test(k))continue;const s=dsFlat(v).join(" ");if(s&&dsNorm(s).includes(qs))return s.length>40?s.slice(0,40)+"…":s;}return "";};
    const draw=()=>{const qs=dsNorm(q.value);list.textContent="";
      if(qs.length<2){info.textContent=soldiers.length+" חיילים ומפקדים ו־"+allMembers.length+" משתמשים · כותבים לפחות 2 תווים";return;}
      const R_=ALL.filter(x=>x.txt.includes(qs)).slice(0,60);
      info.textContent=R_.length?R_.length+(R_.length===60?"+":"")+" תוצאות":"";
      R_.forEach(x=>{const li=el("li","dsrow tap");
        if(x.k==="s"){const s=x.s,u=dsUnitOf(s.unit),cmd=isCmdSoldier(s);
          const t=el("div","dsi");t.append(el("b",null,cleanName(s.name||"ללא שם")),el("span",null,[s.role||(cmd?"מפקד":"חייל"),s.pid,u?unitLabel(u):""].filter(Boolean).join(" · ")));
          const f=field(s,qs);if(f&&!dsNorm(s.name).includes(qs))t.append(el("small",null,f));
          li.append(t,el("i","dstag"+(cmd?" c":""),cmd?"מפקד":"חייל"));
          li.onclick=e=>{if(e.target.closest(".dsmore"))return;closeSheet();if(u&&!vis([s]).length)setViewSel(u.id);setTimeout(()=>{location.hash="soldier-"+encodeURIComponent(s.id);},60);};
          const mem=allMembers.find(m=>m.id===s.memberId||"m-"+m.id===s.id);
          if(mem){const mb=el("button","dsmore","משתמש ›");mb.type="button";mb.setAttribute("aria-label","פרטי המשתמש של "+(s.name||""));mb.onclick=()=>dsMember(mem);li.append(mb);}}
        else{const m=x.m,u=unitById(m.unitId);
          const t=el("div","dsi");t.append(el("b",null,m.name||m.email||"משתמש"),el("span",null,[m.title,m.pid,u?unitLabel(u):"בלי מסגרת"].filter(Boolean).join(" · ")));
          li.append(t,el("i","dstag c","משתמש"));
          li.onclick=()=>dsMember(m);}
        list.append(li);});
      if(!R_.length)list.append(el("li","mini","לא נמצא."));};
    q.oninput=draw;draw();setTimeout(()=>q.focus(),80);}
  function dsMember(m){const u=unitById(m.unitId),b=sheet(m.name||"משתמש");
    const rows=[["תפקיד",m.title],["מספר אישי",m.pid],["מסגרת",u?unitText(u.path,u.depth):"בלי מסגרת"],["אימייל",m.email],["כניסה אחרונה",m.lastSeen?new Date(m.lastSeen.toMillis?m.lastSeen.toMillis():m.lastSeen).toLocaleString("he-IL"):""]];
    const ul=el("ul","fdslist");rows.filter(r=>r[1]).forEach(([k,v])=>{const li=el("li","dsrow");const t=el("div","dsi");t.append(el("span",null,k),el("b",null,String(v)));li.append(t);ul.append(li);});
    b.append(ul);
    if(u){const go=el("button","primary","מעבר למסגרת שלו");go.type="button";go.onclick=()=>{closeSheet();setViewSel(u.id);location.hash="";};b.append(go);}
    if(m.id!==uid){const k=el("button","dskick","ניתוק מהאפליקציה");k.type="button";let armed=false;
      b.append(k,el("div","fdmore","מנתק אותו בכל הטלפונים ומוציא אותו מהמסגרת ומהתפקיד. כדי לחזור הוא יתחבר שוב עם Google ויצטרף מחדש בקישור הצטרפות."));
      k.onclick=async()=>{if(!armed){armed=true;k.textContent="לחצו שוב לניתוק "+(m.name||"");setTimeout(()=>{armed=false;k.textContent="ניתוק מהאפליקציה";},4000);return;}
        k.disabled=true;k.textContent="מנתק…";
        try{const t=await auth.currentUser.getIdToken();
          const r=await fetch("https://us-central1-soldier-management-76628.cloudfunctions.net/kickMember",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+t},body:JSON.stringify({uid:m.id})});
          if(!r.ok)throw new Error("http "+r.status);
          toast((m.name||"המשתמש")+" נותק מכל הטלפונים והוצא מהמסגרת");closeSheet();}
        catch(e){console.warn("kick",e);k.disabled=false;armed=false;k.textContent="ניתוק מהאפליקציה";
          toast("הניתוק לא הצליח. אם עוד לא הרצת את עדכון השרת, צריך להריץ אותו ב-Cloud Shell");}};}}
  // every commander's account sits at his role's level: מ"פ/רס"פ… at the company, מג"ד at the battalion,
  // מ"מ/סמל/מ"כ at his own platoon (the one his card is in) even if he joined with the company's link
  const PLT_ROLE=/^(מ["״']?מ|סמל|מ["״']?כ|כללי|מפקד מחלקה|מפקד כיתה)$/;
  async function moveMemberSrv(id,unitId){
    try{const t=await auth.currentUser.getIdToken();
      const r=await fetch("https://us-central1-soldier-management-76628.cloudfunctions.net/moveMember",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+t},body:JSON.stringify({uid:id,unitId})});
      if(r.ok)return true;}catch(e){console.warn("move srv",e);}
    return false;}
  async function roleUnitSweep(){
    if(!realAdmin||previewing()||ruBusy||!units.length)return;ruBusy=true;
    try{for(const m of allMembers){
        const u=unitById(m.unitId);if(m.id===uid||!u||!u.path||ruDone.has(m.id))continue;
        const lvS=roleLevel(m.title),plt=!lvS&&PLT_ROLE.test(String(m.title||"").trim());
        let t=null,path=null,lv=0;
        if(lvS){if(u.depth<=lvS)continue;lv=lvS;path={};LV.forEach((k,i)=>path[k]=i<lv?(u.path[k]||""):"");
          if(LV.slice(0,lv).some(k=>!path[k]))continue;t=units.find(x=>x.depth===lv&&sameUpTo(x.path,path,lv));}
        else if(plt){if(u.depth>=4)continue;lv=4;
          const card=soldiers.find(s=>s.memberId===m.id||s.id==="m-"+m.id)||(m.pid?soldiers.find(s=>s.num&&String(s.num)===String(m.pid)):null);
          if(!card||!card.unit||!card.unit.m||!sameUpTo(card.unit,u.path,u.depth))continue;
          path=card.unit;t=units.find(x=>x.depth===4&&sameUpTo(x.path,card.unit,4));if(!t)continue;}
        else continue;
        ruDone.add(m.id);
        // tried once on this phone already (moved, refused or undone): never again, so no repeated notices
        const tried=ruTried();if(tried[m.id]===u.id)continue;tried[m.id]=u.id;try{localStorage.setItem("mp-rutried",JSON.stringify(tried));}catch(_){}
        if(!t){const id=newId(),tok=rnd(16);
          const ok=await write("unitTokens/"+id,{token:tok,exp:Date.now()+7*864e5})&&await write("units/"+id,{path,depth:lv,open:true,by:uid,at:Date.now(),tiles:Object.assign({},u.tiles||{}),auto:"role"});
          if(!ok)continue;t={id};}
        const ok=await moveMemberSrv(m.id,t.id);
        if(ok)toast((m.name||"מפקד")+" ("+m.title+") הועבר ל"+unitText(path,lv).split(" · ").pop());
        else{console.warn("role move refused",m.id);delete tried[m.id];try{localStorage.setItem("mp-rutried",JSON.stringify(tried));}catch(_){}}}}
    finally{ruBusy=false;}}
  async function ensureLink(){
    try{roleSweep();}catch(e){console.warn("roles",e);}
    if(linkDone||!me||!soldiersLoaded)return;
    // the developer walks through other units and previews: never add or link him as a soldier automatically
    if(realAdmin||asUser){devSelfCheck();return;}
    const s=mySoldier();
    if(!s){
      // a commander who joined with the unit link and isn't on the list yet: add him (as a commander)
      if(creatingMe||!me.unitId||!memberOk()||me.selfSoldier)return; // already added once: never again, on any phone
      const mt=nameToks(me.name||"");
      if(soldiers.some(x=>x.id==="m-"+uid||x.memberId===uid||(me.pid&&x.num===me.pid)||(mt.length>=2&&!x.memberId&&(()=>{const st=nameToks(x.name||"");return st.length===mt.length&&mt.every(w=>st.includes(w));})())))return;
      const u=myUnit();if(!u||!u.path)return;
      // A company role (רס"פ, מ"פ…) used to be filed one level up, outside the platoon this account can see: the record
      // never showed up here, so every opening wrote it again (and overwrote it). Keep it where the account can see it,
      // and never write it if it already exists.
      const up=unitForRole(u.path,me.title),place=up&&inScope(up)?up:Object.assign({},u.path);
      {let t=0;try{t=+localStorage.getItem("mp-mewrote:"+uid)||0;}catch(_){}if(Date.now()-t<7*864e5){linkDone=true;return;}}
      creatingMe=true;
      // it may already exist where this account cannot read it: if the check itself fails, do not write blindly
      try{const ex=await fs.doc("soldiers/m-"+uid).get();if(ex.exists){creatingMe=false;linkDone=true;try{fs.doc("members/"+uid).update({selfSoldier:true});}catch(_){}return;}}
      catch(_){creatingMe=false;linkDone=true;return;}
      const ok=await write("soldiers/m-"+uid,{name:me.name||"מפקד",num:me.pid||"",phone:me.phone||"",squad:"",role:me.title||"מפקד",photo:"",unit:place,memberId:uid,addedBy:uid,at:Date.now()});
      creatingMe=false;linkDone=true;if(ok){try{localStorage.setItem("mp-mewrote:"+uid,String(Date.now()));}catch(_){}try{fs.doc("members/"+uid).update({selfSoldier:true}).catch(()=>{});}catch(_){}}else console.warn("could not add me to the list");
      return;
    }
    linkDone=true;
    if(s.memberId===uid&&dupsOf(s).length===1){await autoMerge(s);return;}
    const ops=[];
    if(s.memberId!==uid){
      const upd={memberId:uid};
      if(!s.num&&me.pid)upd.num=me.pid;
      if((!s.role||s.role==="חייל")&&me.title&&me.title!=="כללי")upd.role=me.title;
      if(!s.phone&&me.phone)upd.phone=me.phone;
      ops.push(b=>b.update(fs.doc("soldiers/"+s.id),upd));
    }
    weapons.filter(w=>w.ownerMember===uid&&inScope(w.unit)).forEach(w=>ops.push(b=>b.update(fs.doc("weapons/"+w.id),{owner:s.id,ownerMember:"",ownerName:"",unit:s.unit})));
    if(!ops.length)return;
    try{const b=fs.batch();ops.forEach(f=>f(b));await qc(b.commit());}catch(e){console.warn("link",e);linkDone=false;}
  }
  const myW=()=>{const ms=mySoldier();return vis(weapons).filter(w=>w.ownerMember===uid||(ms&&w.owner===ms.id));};
  function renderMine(){
    const M=myW();$("cntMine").textContent=M.length?"("+M.length+")":"";$("cntMine2").textContent=M.length||"";
    $("openMine").hidden=!me;
    if($("v-mine").hidden)return;
    const ul=$("listMine");ul.textContent="";
    M.forEach(w=>{const li=el("li");const ic=el("div","wicon");svgSet(ic,weaponIcon(w.type));
      const info=el("div","info");info.append(el("div","n1",wType(w.type)),numCell(w));
      li.append(ic,info,delBtn(()=>patch("weapons/"+w.id,{owner:"",ownerMember:"",ownerName:"",prevOwnerName:ownerNameOf(w)||""},"mwErr"),"זיכוי"));ul.append(li);});
    $("emptyMine").hidden=M.length>0;
    const sel=$("mwAssignSel");if(!sel)return;const prev=sel.value;sel.textContent="";
    const free=vis(weapons).filter(w=>!w.ownerMember&&(!w.owner||!soldierById(w.owner)));
    const o0=el("option",null,free.length?"בחרו נשק פנוי להחתמה עליי":'אין אמל"ח פנוי');o0.value="";sel.append(o0);
    free.forEach(w=>{const o=el("option",null,wType(w.type)+" · "+w.num);o.value=w.id;sel.append(o);});
    sel.value=free.some(w=>w.id===prev)?prev:"";$("mwAssignBtn").disabled=!free.length;
  }
  // "אין מספר צ'": items without a serial (e.g. batteries, pouches) can be added too
  // items with no צ' number (סוללות, רצועות…) get a quantity instead: "סוללת ערמון ×2"
  const wq=w=>Math.max(1,Math.round(+(w&&w.qty)||1));
  const qtyOf=c=>{const q=$(c+"Qty");return q&&!q.closest("label").hidden?Math.max(1,Math.min(999,Math.round(+q.value)||1)):1;};
  [["wNum","wNoNum"],["mwNum","mwNoNum"],["twNum","twNoNum"]].forEach(([n,c])=>{const i=$(n),b=$(c);if(!i||!b)return;
    let ql=$(c+"Qty");if(!ql){ql=el("input");ql.type="text";ql.id=c+"Qty";ql.maxLength=3;ql.value="1";ql.inputMode="numeric";ql.pattern="[0-9]*";ql.className="ltrin";
      const L=el("label","f qtyf","כמות");L.append(ql,el("span","hint","כמה יחידות מהפריט הזה, למשל 2 סוללות"));b.closest("label").after(L);ql=ql;}
    const sync=()=>{i.disabled=b.checked;i.required=!b.checked;if(b.checked)i.value="";i.closest("label").classList.toggle("off",b.checked);$(c+"Qty").closest("label").hidden=!b.checked;if(!b.checked)$(c+"Qty").value="1";};
    b.__sync=sync;b.onchange=()=>{sync();if(!b.checked)i.focus();};i.form.addEventListener("reset",()=>setTimeout(sync,0));sync();});
  const numCell=w=>String(w.num||"").trim()?el("div","n2",w.num):el("div","n2 nonumtag",wq(w)>1?"×"+wq(w)+" · ללא מספר צ'":"ללא מספר צ'");
  function resetMW(){showErr("mwFormErr","");$("mwFound").hidden=true;$("formMW").reset();$("formMW").hidden=true;$("openMW").hidden=false;}
  $("openMW").onclick=()=>{
    const n=unitOptions($("mwUnit"));$("mwUnitWrap").hidden=memberOk()||n<2;
    if(!n)return showErr("mwErr","אין מסגרת פתוחה.");
    $("formMW").hidden=false;$("openMW").hidden=true;showErr("mwErr","");$("mwType").focus();
  };
  $("cancelMW").onclick=()=>{resetMW();showErr("mwErr","");};
  $("formMW").onsubmit=async e=>{
    e.preventDefault();
    const type=wType($("mwType").value),num=$("mwNoNum").checked?"":$("mwNum").value.trim();
    showErr("mwFormErr","");$("mwFound").hidden=true;
    if(!num&&!$("mwNoNum").checked)return showErr("mwFormErr","כתבו את מספר הנשק, או סמנו \"אין מספר צ'\".");
    const nn=v=>String(v||"").replace(/\s+/g,"");
    const ex=!num?null:weapons.find(w=>nn(w.num)===nn(num)&&wType(w.type).toLowerCase()===type.toLowerCase())||weapons.find(w=>nn(w.num)===nn(num));
    if(ex){
      const ms0=mySoldier();
      if(ex.ownerMember===uid||(ms0&&ex.owner===ms0.id))return showErr("mwFormErr","הנשק הזה כבר חתום עליך.");
      const s0=soldiers.find(x=>x.id===ex.owner);
      const who=ex.ownerMember?(ex.ownerName||"מפקד אחר"):s0?s0.name:"";
      const f=$("mwFound");f.textContent="";f.hidden=false;
      f.append(el("div",null,wType(ex.type)+" "+ex.num+" כבר רשום במערכת"+(who?", חתום על "+who:", לא חתום")+"."));
      const b=el("button","primary sm","החתמה עליי");b.type="button";
      b.onclick=async()=>{b.disabled=true;const ok=await patch("weapons/"+ex.id,ms0?{owner:ms0.id,ownerMember:"",ownerName:"",prevOwnerName:"",unit:ms0.unit}:{owner:"",ownerMember:uid,ownerName:(me&&me.name)||"",prevOwnerName:""},"mwFormErr");if(ok){resetMW();toast("הנשק הוחתם עליך");}else b.disabled=false;};
      f.append(b);return;
    }
    const unit=memberOk()?Object.assign({},myUnit().path):pathOf($("mwUnit").value);
    if(!unit)return showErr("mwFormErr","בחרו מסגרת.");
    const btn=$("mwSave");btn.disabled=true;btn.textContent="שומר…";
    const slow=setTimeout(()=>showErr("mwFormErr","השמירה לוקחת זמן. בדקו שיש חיבור לאינטרנט."),8000);
    const ms=mySoldier();
    const ok=await write("weapons/"+newId(),ms?{type,num,qty:num?1:qtyOf("mwNoNum"),owner:ms.id,ownerMember:"",ownerName:"",unit:ms.unit,addedBy:uid,at:Date.now()}:{type,num,qty:num?1:qtyOf("mwNoNum"),owner:"",ownerMember:uid,ownerName:(me&&me.name)||"",unit,addedBy:uid,at:Date.now()},"mwFormErr");
    clearTimeout(slow);btn.disabled=false;btn.textContent="הוספת הפריט שלי";
    if(ok){resetMW();toast("הנשק נוסף לצל\"מ שלך");}
  };
  if($("mwAssignBtn"))$("mwAssignBtn").onclick=async()=>{
    const id=$("mwAssignSel").value;if(!id)return showErr("mwErr","בחרו נשק מהרשימה.");
    await patch("weapons/"+id,{owner:"",ownerMember:uid,ownerName:(me&&me.name)||"",prevOwnerName:""},"mwErr");
  };

  /* ---------- roll call & equipment check (swipe right = seen) ---------- */
  const todayKey=()=>key(new Date());
  // is this absence/duty happening right now? (respects the hours when it isn't all day)
  function absNow(x,t){
    t=t||todayKey();if(!x.date||x.date>t||(x.to||x.date)<t)return false;
    if(x.allDay||!x.start||!x.end)return true;
    const d=new Date(),now=String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0"),last=x.to||x.date;
    if(x.date===last&&x.end<=x.start)return now>=x.start; // overnight, ends tomorrow morning
    return (t>x.date||now>=x.start)&&(t<last||now<x.end);
  }
  let awayC={k:null,m:null};
  // "תורנות · 08:00–12:00 · עד 5.1": times only when both are set, otherwise all day / the date range alone
  function absLine(a){const multi=a.to&&a.to!==a.date,P=[a.absType||"היעדרות"];
    if(!a.allDay&&a.start&&a.end)P.push("\u2066"+a.start+"–"+a.end+"\u2069");else if(!multi)P.push("כל היום");
    if(multi)P.push("עד "+fmtG(a.to));return P.join(" · ");}
  function awayInfo(sid){
    const d=new Date(),k=visRO(events).length+"|"+visRO(requests).length+"|"+dataVer+"|"+curView()+"|"+d.getHours()+":"+d.getMinutes()+"|"+todayKey();
    if(awayC.k!==k){const I=new Map(),g=id=>{let o=I.get(id);if(!o){o={med:[],req:[],abs:[]};I.set(id,o);}return o;};
      visRO(events).forEach(x=>{if(x.kind==="med"&&x.status==="approved")g(x.soldierId).med.push(x);else if(x.kind==="abs")g(x.soldierId).abs.push(x);});
      visRO(requests).forEach(r=>{if(r.status==="approved")g(r.soldierId).req.push(r);});
      awayC={k,m:new Map(),I};}
    if(awayC.m.has(sid))return awayC.m.get(sid);
    const r=awayCalc(sid);awayC.m.set(sid,r);return r;
  }
  function awayCalc(sid){
    const ix=(awayC.I&&awayC.I.get(sid))||{med:[],req:[],abs:[]};
    {const m=ix.med.find(x=>reqOutNow(x));if(m)return {tag:"רפואה",text:"רפואה: "+(m.reason||"")+" · חוזר "+fmtG(m.to||m.from)+(m.toTime?" ב-\u2066"+m.toTime+"\u2069":"")};}
    const r=ix.req.find(x=>reqOutNow(x));if(r)return {tag:'בקש"צ',text:'בקש"צ מאושר: '+(r.reason||"")+" · חוזר "+fmtG(r.to||r.from)+(r.toTime?" ב-\u2066"+r.toTime+"\u2069":"")};
    const t=todayKey(),a=ix.abs.find(x=>absNow(x,t));
    if(a)return {tag:a.absType||"היעדרות",text:absLine(a)};
    return null;
  }
  // date + optional leave/return times, e.g. "12.11 14:00 – 14.11 18:00"
  // who entered the בקש"צ (older ones only have the account id, so look it up)
  function reqBy(r){if(r.addedByName)return r.addedByName;if(!r.addedBy)return "";if(r.addedBy===uid)return (me&&me.name)||"";
    const m=allMembers.find(x=>x.id===r.addedBy);if(m)return m.name||"";const s=soldiers.find(x=>x.memberId===r.addedBy);return s?s.name:"";}
  function reqWhen(r){
    const a=fmtG(r.from)+(r.fromTime?" \u2066"+r.fromTime+"\u2069":""),to=r.to||r.from;
    if(to===r.from)return a+(r.toTime?" – \u2066"+r.toTime+"\u2069":"");
    return a+" – "+fmtG(to)+(r.toTime?" \u2066"+r.toTime+"\u2069":"");
  }
  // out right now? respects the leave time on the first day and the return time on the last day
  // back early: the request now ends today at this minute, so he counts as present again everywhere
  async function returnReq(r,base){
    const d=new Date(),hm=String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");
    const ok=await patch((base||"requests")+"/"+r.id,{to:todayKey(),toTime:hm,returnedAt:Date.now(),returnedByName:(me&&me.name)||""});
    if(ok){const s=soldierById(r.soldierId);toast((s?s.name:"החייל")+" חזר לנוכחות");}
  }
  function retBtn(r,base){const b=el("button","retbtn","↩ החזרה לנוכחות");b.type="button";b.onclick=e=>{e.stopPropagation();b.disabled=true;returnReq(r,base);};return b;}
  function reqOutNow(r){
    const t=todayKey();if(!r.from||r.from>t||(r.to||r.from)<t)return false;
    const d=new Date(),hm=String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");
    if(r.from===t&&r.fromTime&&hm<r.fromTime)return false;
    if((r.to||r.from)===t&&r.toTime&&hm>=r.toTime)return false;
    return true;
  }
  function awayReq(sid){
    return visRO(requests).find(r=>r.soldierId===sid&&r.status==="approved"&&reqOutNow(r))||null;
  }
  const rollKey=(kind,extra)=>"roll:"+kind+":"+curView()+":"+todayKey()+(extra?":"+extra:"");
  function getMarks(k){try{return new Set(JSON.parse(localStorage.getItem(k)||"[]"));}catch(_){return new Set();}}
  let marksVer=0;
  function setMarks(k,set){marksVer++;try{localStorage.setItem(k,JSON.stringify([...set]));}catch(_){}}
  /* ---------- company (or wider) view: everything is about the whole unit; the pickers offer each platoon (and its squads) ---------- */
  const viewUnit=()=>{const v=curView();if(v!=="*"&&unitById(v))return unitById(v);return memberOk()?myUnit():null;};
  const multiView=()=>{const u=viewUnit();return !u||u.depth<4;};
  const LV_NOUN={1:"החטיבה",2:"הגדוד",3:"הפלוגה",4:"המחלקה",5:"הכיתה"};
  // "מחלקת חוד" for a platoon, "הפלוגה" for a company
  const unitNoun=(u=viewUnit())=>!u?"היחידה":u.depth===4?(lvText(LV[3],u.path[LV[3]],u.path)||"המחלקה"):LV_NOUN[u.depth]||"היחידה";
  const plCache={k:"",m:new Map()};
  function platoonOf(s){if(!s||!s.unit)return null;const k=pathKey(s.unit);if(plCache.k!==units.length+"")plCache.k=units.length+"",plCache.m=new Map();
    if(!plCache.m.has(k))plCache.m.set(k,units.find(u=>u.depth===4&&sameUpTo(u.path,s.unit,4))||null);return plCache.m.get(k);}
  function viewPlatoons(){const m=new Map();vis(soldiers).forEach(s=>{const u=platoonOf(s);if(u)m.set(u.id,u);});
    return [...m.values()].sort((a,b)=>String(a.path[LV[3]]||"").localeCompare(String(b.path[LV[3]]||""),"he",{numeric:true}));}
  // one filter value for every picker: "*", a squad letter, "u:<platoon>" or "u:<platoon>|<squad>"
  function sqOk(s,sq,cmd){if(!sq||sq==="*")return true;
    if(sq.startsWith("u:")){const [id,q]=sq.slice(2).split("|"),u=unitById(id);if(!u||!s.unit||!sameUpTo(s.unit,u.path,u.depth))return false;
      return q===undefined||(cmd&&!s.squad)||(s.squad||"")===q;}
    return (cmd&&!s.squad)||(s.squad||"")===sq;}
  // "כיתה א", or in a company view "מחלקת חוד · כיתה א"
  const sqName=s=>{const q=s&&s.squad?"כיתה "+s.squad:"";if(!multiView())return q;const u=platoonOf(s);return [u?unitNoun(u):"",q].filter(Boolean).join(" · ");};
  function squadSelect(sel,cnt){
    const v=sel.value||"*";sel.textContent="";const add=(a,b)=>{const n=cnt?cnt(a):null;const o=el("option",null,b+(n!=null?" ("+n+")":""));o.value=a;sel.append(o);};
    if(multiView()){const P=viewPlatoons();add("*","כל "+unitNoun().replace(/^ה/,"ה"));
      P.forEach(u=>{const nm=unitNoun(u);add("u:"+u.id,nm);
        const Q=[...new Set(vis(soldiers).filter(s=>sqOk(s,"u:"+u.id)).map(s=>s.squad).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"he"));
        Q.forEach(q=>add("u:"+u.id+"|"+q,nm+" · כיתה "+q));});}
    else [["*","כל הכיתות"],["א","כיתה א"],["ב","כיתה ב"],["ג","כיתה ג"],["","ללא כיתה"]].forEach(([a,b])=>add(a,b));
    sel.value=v;if(sel.value!==v)sel.value="*";return sel.value;
  }
  // the home line: short enough to sit on one row together with the unit
  function homeDay(){const d=new Date(),k=todayKey().split("-");let h="";try{h=hParts?hebFull(d).replace(/\s+ת[^\s]*$/,""):"";}catch(_){}
    return DOWL[d.getDay()]+" "+Number(k[2])+"."+Number(k[1])+(h?" · "+h:"");}
  function fmtToday(){const d=new Date();return "יום "+DOWL[d.getDay()]+", "+fmtG(todayKey())+(hParts?" · "+hebFull(d):"");}
  // one row = a slide switch: drag the knob to the right to mark, back to the left to unmark
  // a short "click" like flipping a physical switch (Android: vibrate; iPhone 18+: native switch haptic)
  let hapLabel=null;
  const hapOn=()=>{try{return localStorage.getItem("haptic")!=="off";}catch(_){return true;}};
  $("setHaptic").checked=hapOn();
  $("setHaptic").onchange=()=>{try{localStorage.setItem("haptic",$("setHaptic").checked?"on":"off");}catch(_){}if($("setHaptic").checked)haptic(true);};
  HIDEABLE.forEach(([k,,t,c])=>{$(c).onchange=()=>{if(!me)return;const show=$(c).checked;
    const P=prefSrc(),hid=(P.hide||[]).filter(x=>x!==k);
    P.hide=hid;P.tiles=Object.assign({},P.tiles,{[k]:show});$(t).hidden=!show;if(previewing())return;
    prefWrite({hide:hid,["tiles."+k]:show}).catch(e=>toast(errMsg(e)));};});
  $("setBtn").onclick=()=>{const p=$("setPanel");p.hidden=!p.hidden;$("setBtn").setAttribute("aria-expanded",String(!p.hidden));};
  function haptic(on){
    if(!hapOn())return;
    try{if(navigator.vibrate){navigator.vibrate(on?[14]:[8]);return;}}catch(_){}
    try{if(!hapLabel){const i=document.createElement("input");i.type="checkbox";i.setAttribute("switch","");i.id="hapSw";
        hapLabel=document.createElement("label");hapLabel.htmlFor="hapSw";
        const w=document.createElement("div");w.style.cssText="position:fixed;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;left:-9px;top:0";
        w.append(i,hapLabel);document.body.append(w);}
      hapLabel.click();}catch(_){}
  }
  // a small phone next to the name of whoever is linked to the app
  function appMark(n,s){if(!n||!s||!(s.memberId||/^m-/.test(s.id)))return;const d=el("span","appdot","📱");d.title="מחובר לאפליקציה";d.setAttribute("aria-label","מחובר לאפליקציה");n.append(d);}
  function rollRow(id,marks,mk,onChange,build,onTap){
    const on=marks.has(id);
    const li=el("li","rollrow"+(on?" ok":""));
    const track=el("div","rolltrack");
    const body=el("div","rollbody");build(body);
    const knob=el("button","knob");knob.type="button";knob.setAttribute("aria-label",on?"ביטול סימון":"סימון");
    knob.append(el("span","ring"));
    track.append(body,knob);li.append(track);
    // the row flips itself right away; onChange only refreshes counters (no rebuilding of the list)
    const set=v=>{v?marks.add(id):marks.delete(id);setMarks(mk,marks);haptic(v);li.classList.toggle("ok",v);knob.setAttribute("aria-label",v?"ביטול סימון":"סימון");onChange();};
    const span=()=>Math.round(track.clientWidth*0.2);
    let x0=null,y0=null,drag=false,moved=0,lastMx=0,justDragged=false;
    const pos=()=>marks.has(id)?span():0;
    // long press on a soldier's row: offer to call him
    let lpT=0,lpFired=false;const lpStop=()=>clearTimeout(lpT);
    li.addEventListener("pointerdown",e=>{x0=e.clientX;y0=e.clientY;drag=false;moved=0;lastMx=0;lpFired=false;lpStop();
      if(soldierById(id)&&!e.target.closest(".knob"))lpT=setTimeout(()=>{lpFired=true;if(x0!==null){x0=null;drag=false;li.classList.remove("dragging","near");knob.style.transform="";}callSheet(id);},550);});
    li.addEventListener("contextmenu",e=>{if(soldierById(id))e.preventDefault();});
    li.addEventListener("pointermove",e=>{
      if(x0===null)return;const mx=e.clientX-x0,my=e.clientY-y0;if(Math.hypot(mx,my)>8)lpStop();
      if(!drag&&Math.abs(mx)>5&&Math.abs(mx)>Math.abs(my)){drag=true;li.classList.add("dragging");try{li.setPointerCapture(e.pointerId);}catch(_){}}
      if(drag){lastMx=mx;const w=span();moved=Math.max(0,Math.min(w,pos()+mx));knob.style.transform="translateX("+moved+"px)";li.classList.toggle("near",mx>18||(marks.has(id)&&mx>-18));}
    });
    const end=()=>{lpStop();if(x0===null)return;const wasDrag=drag;x0=null;drag=false;li.classList.remove("dragging","near");knob.style.transform="";
      if(wasDrag){justDragged=true;setTimeout(()=>{justDragged=false;},50);
        const v=lastMx>18?true:lastMx<-18?false:marks.has(id);if(v!==marks.has(id))set(v);}};
    li.addEventListener("pointerup",end);li.addEventListener("pointercancel",end);
    knob.onclick=e=>{e.stopPropagation();if(justDragged)return;set(!marks.has(id));};
    track.addEventListener("click",e=>{if(lpFired){lpFired=false;return;}if(justDragged||e.target===knob||e.target.closest("a,button:not(.knob),input,select,textarea"))return;if(onTap){onTap();return;}set(!marks.has(id));});
    return li;
  }
  function callSheet(id){const s=soldierById(id);if(!s)return;try{navigator.vibrate&&navigator.vibrate(15);}catch(_){}
    const b=sheet(cleanName(s.name));const ph=String(s.phone||"").trim();
    if(!ph){b.append(el("div","mini","אין מספר טלפון שמור לחייל הזה."));
      const o=el("button","primary","הוספת טלפון בכרטיס החייל");o.type="button";o.onclick=()=>{closeSheet();location.hash="soldier-"+encodeURIComponent(s.id);};b.append(o);return;}
    b.append(el("div","callnum",ph));
    const c=el("a","primary callbtn");c.href=telHref(ph);c.append(icon("phone"),el("span",null,"התקשרות"));c.onclick=()=>setTimeout(closeSheet,300);
    const w=el("a","ghost callbtn");w.href="https://wa.me/"+String(ph).replace(/\D/g,"").replace(/^0/,"972");w.target="_blank";w.rel="noopener";w.append(el("span",null,"הודעה בוואטסאפ"));
    const x=el("button","ghost","ביטול");x.type="button";x.onclick=closeSheet;b.append(c,w,x);}
  function progress(bar,count,n,tot){bar.style.width=(tot?Math.round(n/tot*100):0)+"%";count.textContent=n+"/"+tot;}

  // commanders (a role other than חייל, or a linked app user) are not part of the roll call
  const isMe=s=>!!me&&(s.memberId===uid||(!!me.pid&&s.num===me.pid)||sameName(s.name,me.name||""));
  const CMD_ORDER=['מג"ד','סמג"ד','מ"פ','סמ"פ','מ"מ','סמל','מ"כ','כללי'],rankIx=r=>{const i=CMD_ORDER.indexOf(r);return i<0?99:i;};
  const isCmdSoldier=s=>!!s.memberId||(!!s.role&&s.role!=="חייל")||isMe(s);
  /* דו"ח 1: everyone with personal number and נמצא / לא נמצא (with the reason when known), from the attendance marks, to WhatsApp */
  function d1Data(){const sq=squadSelect($("atSquad")),m=getMarks(rollKey("att"));
    const S=vis(soldiers).filter(s=>!isCmdSoldier(s)&&sqOk(s,sq)).sort((a,b)=>(a.squad||"ת").localeCompare(b.squad||"ת","he")||(a.name||"").localeCompare(b.name||"","he"));
    const C=vis(soldiers).filter(s=>isCmdSoldier(s)&&sqOk(s,sq,true)).sort((a,b)=>rankIx(a.role)-rankIx(b.role)||(a.name||"").localeCompare(b.name||"","he"));
    const row=s=>{const r=awayInfo(s.id),here=!r&&m.has(s.id);return {s,here,why:r?r.tag:(m.has(s.id)?"":"לא סומן")};};
    return {S:S.map(row),C:C.map(row)};}
  const d1Mark=x=>{const em=zStyleFor((unitById(viewUnitId())||{}).path)==="emoji";return x.here?(em?"✅":"נמצא"):(em?"❌":"לא נמצא")+(x.why?" ("+x.why+")":"");};
  function d1Open(){const {S,C}=d1Data(),A=[...S,...C],n=A.filter(x=>x.here).length;
    const b=sheet('דו"ח 1');
    b.append(el("div","mini","לפי הסימון בנוכחות: מי שסומן = נמצא. מי שלא סומן או שיש לו בקש\"צ / היעדרות = לא נמצא, עם הסיבה."));
    const top=el("div","d1top");top.append(el("b",null,n+"/"+A.length),el("span","mini","נמצאים"));b.append(top);
    const sec=(t,L)=>{if(!L.length)return;b.append(el("h3","d1h",t));const ul=el("div","d1list");
      L.forEach(x=>{const r=el("div","d1row"+(x.here?" ok":" no"));r.append(el("span","d1n",x.s.name),el("span","d1p",x.s.num||"—"),el("span","d1s",d1Mark(x)));ul.append(r);});b.append(ul);};
    sec("חיילים",S);sec("מפקדים",C);
    const wa=el("button","primary","שליחה בוואטסאפ");wa.type="button";
    wa.onclick=()=>{const L=['*דו"ח 1'+(viewName()?" – "+viewName():"")+"*",waDate(Date.now())+" · "+new Date().toTimeString().slice(0,5),"נמצאים: "+n+"/"+A.length,""];
      let i=0;const out=(t,X)=>{if(!X.length)return;L.push("*"+t+":*");X.forEach(x=>L.push((++i)+". "+x.s.name+" | "+(x.s.num||"-")+" | "+d1Mark(x)));L.push("");};
      out("חיילים",S);out("מפקדים",C);sendWA(L.join("\n").trim());};
    // same choice as the דוח צ: ✅ / ❌ (default) or words
    const cn=el("button","ghost","סגירה");cn.type="button";cn.onclick=closeSheet;b.append(wa,cn);}
  let chkOff=new Set();
  function renderAttend(){
    if($("v-attend").hidden)return;
    {let bx=$("atChkBox");if(!bx){bx=el("div","atchk");bx.id="atChkBox";$("lstBar").after(bx);}bx.textContent="";
      const x=chkLive().find(z=>!chkOff.has(z.id));document.body.classList.toggle("chkmode",!!x);
      if(x){bx.append(chkCard(x,renderAttend));const bk=el("button","ghost sm","חזרה לרשימת החיילים");bk.type="button";bk.onclick=()=>{chkOff.add(x.id);renderAttend();};bx.append(bk);}}
    $("atDate").textContent=fmtToday();try{locDraw();}catch(e){console.warn(e);}
    const sq=squadSelect($("atSquad"));
    const L=curList();document.body.classList.toggle("listmode",!!L);
    $("atHint").textContent=L?"מצב רשימה: לוחצים על השורה כדי להוסיף לרשימה או להוציא ממנה.":"מקריאים שם ולוחצים על השורה כשהחייל נמצא. לחיצה נוספת מבטלת.";
    const mk=L?"list:"+L.id:rollKey("att");
    if(L)setMarks(mk,new Set(listItems(L).map(x=>x.sid)));
    const marks=getMarks(mk),onCh=L?listChanged:attLight;
    function attLight(){const m=getMarks(mk);progress($("atBar"),$("atCount"),here.filter(s=>m.has(s.id)).length,here.length);
      $("atCmdN").textContent=cHere.length?cHere.filter(s=>m.has(s.id)).length+"/"+cHere.length:"";renderHomeCounts();}
    renderListPanel(L);
    const S=vis(soldiers).filter(s=>!isCmdSoldier(s)&&sqOk(s,sq)).sort((a,b)=>(a.squad||"ת").localeCompare(b.squad||"ת","he")||(a.name||"").localeCompare(b.name||"","he"));
    const here=[],away=[];S.forEach(s=>{const r=awayInfo(s.id);r?away.push({s,r}):here.push(s);});
    // commanders (including you): separate list at the bottom, can be hidden
    const C=vis(soldiers).filter(s=>isCmdSoldier(s)&&sqOk(s,sq,true)).sort((a,b)=>rankIx(a.role)-rankIx(b.role)||(a.name||"").localeCompare(b.name||"","he"));
    const cHere=[];C.forEach(s=>{const r=awayInfo(s.id);r?away.push({s,r}):cHere.push(s);});
    let showC=true;try{showC=localStorage.getItem("showCmds")!=="off";}catch(_){}
    $("atCmdH").hidden=!cHere.length;$("atCmdT").textContent=showC?"הסתרה":"הצגה";
    $("atCmdN").textContent=cHere.length?cHere.filter(s=>marks.has(s.id)).length+"/"+cHere.length:"";
    const uc=$("atCmd");uc.textContent="";uc.hidden=!showC;
    if(showC)cHere.forEach(s=>uc.append(rollRow(s.id,marks,mk,onCh,inner=>{
      const info=el("div","info");info.append(nameWithNote(s));appMark(info.firstChild,s);
      info.append(el("div","n3",[s.role&&s.role!=="חייל"?s.role:"מפקד",sqName(s),showPk&&s.pakal?s.pakal:""].filter(Boolean).join(" · ")));
      inner.append(info,profBtn(s.id));
    })));
    $("atSolH").hidden=true;
    const ul=$("atList");ul.textContent="";
    here.forEach(s=>ul.append(rollRow(s.id,marks,mk,onCh,inner=>{
      const info=el("div","info");info.append(nameWithNote(s));appMark(info.firstChild,s);
      info.append(el("div","n3",[sqName(s),showPk&&s.pakal?s.pakal:"",multiView()?"":s.num||""].filter(Boolean).join(" · ")));
      inner.append(info,profBtn(s.id));
    })));
    const n=here.filter(s=>marks.has(s.id)).length;
    progress($("atBar"),$("atCount"),n,here.length);
    $("atEmpty").hidden=S.length>0;
    const ua=$("atAway");ua.textContent="";$("atAwayH").hidden=!away.length;
    if(L){away.forEach(({s,r})=>ua.append(rollRow(s.id,marks,mk,onCh,inner=>{
      const info=el("div","info");info.append(nameWithNote(s),el("div","n3",r.text));inner.append(info,el("span","awaytag",r.tag));})));return;}
    away.forEach(({s,r})=>{const li=el("li","rollrow off");const inner=el("div","rolltrack");const body=el("div","rollbody");
      const info=el("div","info");info.append(nameWithNote(s),el("div","n3",r.text));
      body.append(info,el("span","awaytag",r.tag),el("span","mini","‹"));inner.append(body);li.append(inner);
      li.classList.add("tap");li.onclick=()=>{location.hash="soldier-"+s.id;};ua.append(li);});
  }

  /* ---------- lists: pick soldiers for any purpose, with a note per soldier, send in WhatsApp ---------- */
  let listId=null;try{listId=localStorage.getItem("atListId");}catch(_){}
  const listsEv=()=>vis(events).filter(x=>x.kind==="list").sort((a,b)=>(b.at||0)-(a.at||0));
  // Each soldier on a list is its own field, so several commanders can add/remove/write notes at the same time
  // without overwriting each other. Everyone sees the changes live.
  let listLocal=null;
  function curList(){if(!listId)return null;const d=events.find(x=>x.id===listId);
    if(d){listLocal=null;return d;}return listLocal&&listLocal.id===listId?listLocal:null;}
  const setListId=id=>{listId=id;try{id?localStorage.setItem("atListId",id):localStorage.removeItem("atListId");}catch(_){}};
  const listItems=L=>{if(!L)return [];
    if(L.sel)return Object.entries(L.sel).filter(([,v])=>v).sort((a,b)=>(a[1].t||0)-(b[1].t||0)).map(([sid,v])=>({sid,note:v.note||""}));
    return L.items||[];};
  const FV=()=>firebase.firestore.FieldValue;
  async function listUpdate(L,upd){
    try{
      // an older list (saved as one block) is converted to per-soldier fields the first time it's changed
      if(!L.sel&&L.items){const sel={};L.items.forEach((x,i)=>{sel[x.sid]={note:x.note||"",t:i+1};});
        await qc(fs.doc("events/"+L.id).update({sel,items:FV().delete()}));L.sel=sel;}
      // "at" stays the creation time so the order of the lists never changes; "mt" = last change
      await qc(fs.doc("events/"+L.id).update(Object.assign({},upd,{mt:Date.now()})));
    }catch(e){toast(errMsg(e));}
  }
  function listChanged(){const L=curList();if(!L)return;const m=getMarks("list:"+L.id),cur=new Set(listItems(L).map(x=>x.sid)),upd={};let t=Date.now();
    m.forEach(sid=>{if(!cur.has(sid))upd["sel."+sid]={note:"",t:t++};});
    cur.forEach(sid=>{if(!m.has(sid))upd["sel."+sid]=FV().delete();});
    if(Object.keys(upd).length)listUpdate(L,upd);} // the row already flipped; the list redraws when the change comes back
  function renderListPanel(L){
    $("lstPanel").hidden=!L;$("lstBar").hidden=!!L;
    if(L)$("lstOldBox").hidden=true;
    if(!L)return;
    const nm=$("lstName");if(document.activeElement!==nm)nm.value=L.title||"";
    const items=listItems(L).filter(x=>soldiers.some(s=>s.id===x.sid));$("lstN").textContent=items.length||"";
    const ul=$("lstItems");if(ul.contains(document.activeElement))return;ul.textContent="";
    items.forEach((x,i)=>{const s=soldiers.find(z=>z.id===x.sid);const li=el("li");
      const inp=el("input");inp.type="text";inp.maxLength=80;inp.placeholder="הערה (לא חובה)";inp.value=x.note||"";
      inp.onchange=()=>{listUpdate(L,{["sel."+x.sid+".note"]:inp.value.trim()});};
      li.append(el("span","num",String(i+1)),el("span","nm",s.name||""),inp);ul.append(li);});
    if(!items.length)ul.append(el("li","mini","עוד לא נבחרו חיילים."));
  }
  $("lstNew").onclick=()=>{$("lstForm").hidden=false;$("lstOldBox").hidden=true;$("lstTitle").value="";$("lstTitle").focus();};
  $("lstCancel").onclick=()=>{$("lstForm").hidden=true;};
  $("lstForm").onsubmit=e=>{e.preventDefault();const t=$("lstTitle").value.trim();if(!t)return;
    const unit=writeUnit();if(!unit){toast("בחרו מסגרת מוצגת");return;}
    const id="list-"+newId(),doc={kind:"list",soldierId:"",unit,date:"",title:t,sel:{},at:Date.now(),by:uid,byName:(me&&me.name)||""};
    listLocal=Object.assign({id},doc);setListId(id);$("lstForm").hidden=true;write("events/"+id,doc);renderAttend();window.scrollTo(0,0);};
  $("lstName").onchange=()=>{const L=curList();if(!L)return;listUpdate(L,{title:$("lstName").value.trim()||"רשימה"});};
  $("lstDone").onclick=()=>{setListId(null);listLocal=null;renderAttend();toast("הרשימה נשמרה בהיסטוריית הרשימות");};
  {let arm=null;$("lstDel").onclick=()=>{const b=$("lstDel");if(!arm){b.textContent="לחצו שוב למחיקה";arm=setTimeout(()=>{arm=null;b.textContent="מחיקת הרשימה";},3000);return;}
    clearTimeout(arm);arm=null;b.textContent="מחיקת הרשימה";const L=curList();setListId(null);listLocal=null;if(L)remove("events/"+L.id);renderAttend();toast("הרשימה נמחקה");};}
  $("lstWa").onclick=()=>{const L=curList();if(!L)return;sendList(L);};
  function sendList(L){
    const items=listItems(L).map(x=>({x,s:soldiers.find(z=>z.id===x.sid)})).filter(o=>o.s);
    if(!items.length){toast("הרשימה ריקה");return;}
    const RLM="‏",out=["*"+(L.title||"רשימה")+"*",waDate(L.at||Date.now())+(viewName()?" · "+viewName():""),""];
    items.forEach(({x,s},i)=>out.push(RLM+"✅ "+(i+1)+". "+s.name+(x.note?" – "+x.note:"")));
    out.push("","סה\"כ "+items.length);
    // everyone in the unit who isn't on the list
    const inL=new Set(items.map(o=>o.s.id)),rest=vis(soldiers).filter(s=>!inL.has(s.id)).sort((a,b)=>(a.name||"").localeCompare(b.name||"","he"));
    if(rest.length){out.push("","*לא סומנו* ("+rest.length+")");rest.forEach(s=>out.push(RLM+"❌ "+s.name));}
    sendWA(out.join("\n"));
  }
  $("lstOld").onclick=()=>{const box=$("lstOldBox");box.hidden=!box.hidden;if(box.hidden)return;box.textContent="";
    const all=listsEv();if(!all.length)box.append(el("div","mini","עוד אין רשימות. רשימה שתיצרו תישמר כאן."));
    all.forEach(L=>{const r=el("div","lo");const info=el("div","loinfo");
      info.append(el("b",null,L.title||"רשימה"),el("span","mini",listItems(L).length+" חיילים · "+waDate(L.at||0)+(L.byName?" · "+L.byName:"")));r.append(info);
      const o=el("button","ghost sm","פתיחה");o.type="button";o.onclick=()=>{setListId(L.id);listLocal=null;box.hidden=true;renderAttend();window.scrollTo(0,0);};
      const w=el("button","ghost sm","וואטסאפ");w.type="button";w.onclick=()=>sendList(L);
      // tick several lists to send them together
      const cb=el("input","lochk");cb.type="checkbox";cb.dataset.id=L.id;cb.setAttribute("aria-label","לבחור את "+(L.title||"הרשימה")+" לשליחה משותפת");
      const upd=()=>{const n=box.querySelectorAll(".lochk:checked").length;const f=$("lstMulti");if(f){f.hidden=n<2;f.textContent="שליחת "+n+" רשימות בהודעה אחת";}
        const d=$("lstMultiDel");if(d){d.hidden=!n;d.disabled=false;d.textContent=n===1?"🗑 מחיקת הרשימה שנבחרה":"🗑 מחיקת "+n+" רשימות";delete d.dataset.arm;}
        const a=$("lstAll");if(a){a.hidden=!n&&!box.classList.contains("picking");a.textContent=n===all.length?"ביטול הבחירה":"בחירת כל הרשימות";}
        if(!n)box.classList.remove("picking");};
      cb.onchange=upd;
      // long-press a list to start picking; while picking, a tap on a list ticks it
      let lp=null,sx=0,sy=0;
      r.addEventListener("pointerdown",e=>{if(e.target.closest("button,input"))return;sx=e.clientX;sy=e.clientY;
        lp=setTimeout(()=>{lp=null;box.classList.add("picking");cb.checked=true;haptic(true);upd();r.dataset.lp="1";setTimeout(()=>delete r.dataset.lp,500);},450);});
      r.addEventListener("pointermove",e=>{if(lp&&Math.hypot(e.clientX-sx,e.clientY-sy)>8){clearTimeout(lp);lp=null;}});
      ["pointerup","pointercancel","pointerleave"].forEach(t=>r.addEventListener(t,()=>{clearTimeout(lp);lp=null;}));
      r.addEventListener("contextmenu",e=>e.preventDefault());
      r.addEventListener("click",e=>{if(r.dataset.lp||e.target.closest("button,input"))return;if(box.classList.contains("picking")){cb.checked=!cb.checked;upd();}});
      r.prepend(cb);r.append(w,o);box.append(r);});
    if(all.length>1){box.append(el("div","mini lohint","לחיצה ארוכה על רשימה – כדי לבחור כמה רשימות, ולשלוח או למחוק אותן יחד."));
      const f=el("button","primary sm","");f.id="lstMulti";f.type="button";f.hidden=true;
      f.onclick=()=>{const ids=[...box.querySelectorAll(".lochk:checked")].map(x=>x.dataset.id);sendLists(all.filter(L=>ids.includes(L.id)));};box.append(f);}
    if(all.length){
      const ab=el("button","ghost sm","בחירת כל הרשימות");ab.id="lstAll";ab.type="button";ab.hidden=true;
      ab.onclick=()=>{const cbs=[...box.querySelectorAll(".lochk")],on=!cbs.every(c=>c.checked);cbs.forEach(c=>c.checked=on);box.classList.toggle("picking",on);cbs[0]&&cbs[0].onchange();};
      // delete several lists at once: tick them, then two taps (like every delete in the app)
      const d=el("button","ghost sm lodel","");d.id="lstMultiDel";d.type="button";d.hidden=true;
      d.onclick=async()=>{const ids=[...box.querySelectorAll(".lochk:checked")].map(x=>x.dataset.id);if(!ids.length)return;
        if(!d.dataset.arm){d.dataset.arm="1";d.textContent="לחצו שוב כדי למחוק "+(ids.length===1?"את הרשימה":ids.length+" רשימות");setTimeout(()=>{if(d.dataset.arm){delete d.dataset.arm;d.textContent=ids.length===1?"🗑 מחיקת הרשימה שנבחרה":"🗑 מחיקת "+ids.length+" רשימות";}},4000);return;}
        delete d.dataset.arm;d.disabled=true;d.textContent="מוחק…";
        if(ids.includes(listId)){setListId(null);listLocal=null;}
        try{if(!fs)await fsReady;for(let i=0;i<ids.length;i+=400){const bt=fs.batch();ids.slice(i,i+400).forEach(id=>bt.delete(fs.doc("events/"+id)));await qc(bt.commit());}
          events=events.filter(e=>!ids.includes(e.id));verE++;dataVer++;
          toast(ids.length===1?"הרשימה נמחקה ✓":ids.length+" רשימות נמחקו ✓");}
        catch(e){console.warn(e);toast(errMsg(e));}
        box.hidden=true;$("lstOld").onclick();renderAttend();};
      const bar=el("div","lomulti");bar.append(ab,d);box.append(bar);}};
  // several lists in one message; at the end, who isn't on any of them
  function sendLists(Ls){
    const RLM="\u200f",out=["*"+(viewName()||"רשימות")+"*",waDate(Date.now())],inAny=new Set();
    Ls.forEach(L=>{const items=listItems(L).map(x=>({x,s:soldiers.find(z=>z.id===x.sid)})).filter(o=>o.s);
      out.push("","*"+(L.title||"רשימה")+"* ("+items.length+")");
      if(!items.length)out.push(RLM+"—");
      items.forEach(({x,s},i)=>{inAny.add(s.id);out.push(RLM+"✅ "+(i+1)+". "+s.name+(x.note?" – "+x.note:""));});
      // who isn't on this list
      const inL=new Set(items.map(o=>o.s.id)),miss=vis(soldiers).filter(s=>!inL.has(s.id)).sort((a,b)=>(a.name||"").localeCompare(b.name||"","he"));
      miss.forEach(s=>out.push(RLM+"❌ "+s.name));});
    const rest=vis(soldiers).filter(s=>!inAny.has(s.id)).sort((a,b)=>(a.name||"").localeCompare(b.name||"","he"));
    if(rest.length){out.push("","*לא סומנו באף רשימה* ("+rest.length+")");rest.forEach(s=>out.push(RLM+"❌ "+s.name));}
    sendWA(out.join("\n"));
  }
  $("atSquad").onchange=renderAttend;
  $("atCmdT").onclick=()=>{let v="off";try{v=localStorage.getItem("showCmds")==="off"?"on":"off";localStorage.setItem("showCmds",v);}catch(_){}renderAttend();};
  $("atReset").onclick=()=>{setMarks(rollKey("att"),new Set());renderAttend();toast("הנוכחות אופסה");};

  function openDefGun(){const u=unitById(viewUnitId());if(!u){toast("בחרו קודם מחלקה במסך הראשי");return;}
    const cur=(visRO(events).find(x=>x.id==="wdef-"+u.id)||{}).gun||"";
    editSheet("נשק ברירת מחדל · "+unitLabel(u),{gun:cur},[{k:"gun",l:"איזה נשק הוא ה\"נשק\" הרגיל במחלקה?",ph:"למשל M4",h:'כל פריט שרשום רק "נשק" יוצג כ"נשק (M4)". פריטים עם שם אחר (נגב, מאג, מטול…) לא משתנים. משאירים ריק כדי לבטל.'}],
      async V=>write("events/wdef-"+u.id,{kind:"wdef",unit:Object.assign({},u.path),gun:String(V.gun||"").trim(),by:uid,at:Date.now()}));}
  function renderVerify(){
    if($("v-verify").hidden)return;
    $("vfDate").textContent=fmtToday();
    const W=vis(weapons).filter(w=>!$("vfUnstored").checked||!w.stored);
    const tsel=$("vfType"),tv=vfWant||tsel.value;vfWant="";tsel.textContent="";
    const tc={};W.forEach(w=>{const t=wType(w.type);tc[t]=(tc[t]||0)+1;});const types=Object.keys(tc).sort((a,b)=>(tc[b]-tc[a])||a.localeCompare(b,"he"));
    const oa=el("option",null,'כל הצל"מ ('+W.length+")");oa.value="*";tsel.append(oa);
    types.forEach(t=>{const o=el("option",null,t+" ("+W.filter(w=>wType(w.type)===t).length+")");o.value=t;tsel.append(o);});
    // first a card per kind (נשק, כוונת…); tapping one shows its list. The pick stays only while on the screen
    const pick=vfTouched&&(tv==="*"||types.includes(tv))?tv:"";
    const cats=$("vfCats");cats.textContent="";cats.hidden=!!pick;$("vfHead").hidden=!pick;
    {const g=defGun(),u=unitById(viewUnitId());const c=el("button","vfdef",g?'נשק ברירת מחדל במחלקה: '+g+" · שינוי":"קביעת נשק ברירת מחדל למחלקה");c.type="button";c.onclick=openDefGun;if(u)cats.append(c);}
    if(!pick){
      const ul0=$("vfList"),ua0=$("vfAway");ul0.textContent="";ua0.textContent="";$("vfAwayH").hidden=true;$("vfEmpty").hidden=W.length>0;
      let dn=0;
      const card=(t,L,all)=>{const m=getMarks(rollKey("vf",t)),d=L.filter(w=>m.has(w.id)).length,fl=L.filter(w=>openFaults(w).length).length;if(!all)dn+=d;
        const b=el("button","vfcat"+(all?" all":"")+(L.length&&d===L.length?" done":""));b.type="button";
        const ic=el("div","vfic");svgSet(ic,all?weaponIcon(types[0]||""):weaponIcon(L[0].type));
        const p=el("div","vfp"),f=el("i");f.style.width=(L.length?d/L.length*100:0).toFixed(1)+"%";p.append(f);
        b.append(ic,el("b",null,all?'כל הצל"מ':t),el("span","vfn",(()=>{const u=L.reduce((n,w)=>n+wq(w),0);return u===1?"פריט אחד":u+" פריטים";})()+(d?" · "+d+" נבדקו":"")),p);
        if(L.length&&d===L.length)b.append(el("span","vfok","✓"));else if(fl){const x=el("span","vfflt","⚠ "+fl);x.title=fl+" עם תקלה";b.append(x);}
        b.onclick=()=>{if(b.__lp){b.__lp=false;return;}vfTouched=true;tsel.value=all?"*":t;renderVerify();scrollTo({top:0});};
        if(!all){let tm=0,x0=0,y0=0;const stop=()=>clearTimeout(tm);
          b.addEventListener("pointerdown",e=>{x0=e.clientX;y0=e.clientY;b.__lp=false;stop();tm=setTimeout(()=>{b.__lp=true;try{navigator.vibrate&&navigator.vibrate(15);}catch(_){}vfCatMenu(t);},520);});
          b.addEventListener("pointermove",e=>{if(Math.hypot(e.clientX-x0,e.clientY-y0)>10)stop();});
          ["pointerup","pointercancel","pointerleave"].forEach(ev=>b.addEventListener(ev,stop));
          b.addEventListener("contextmenu",e=>e.preventDefault());}
        cats.append(b);};
      types.forEach(t=>card(t,W.filter(w=>wType(w.type)===t)));
      if(types.length>1)card("*",W,true);
      if(types.length)cats.append(el("div","mini vfhint","לחיצה ארוכה על כרטיסייה: עריכת השם או איחוד עם כרטיסיות אחרות."));
      progress($("vfBar"),$("vfCount"),dn,W.length);
      return;
    }
    tsel.value=pick;$("vfRen").hidden=pick==="*";
    $("vfBt").textContent=pick==="*"?'כל הצל"מ':pick;svgSet($("vfBic"),weaponIcon(pick==="*"?(types[0]||""):(W.find(w=>wType(w.type)===pick)||{}).type||""));
    const ty=tsel.value,sq=squadSelect($("vfSquad"));
    const ul=$("vfList"),ua=$("vfAway");ul.textContent="";ua.textContent="";
    if(!ty){$("vfEmpty").hidden=true;$("vfAwayH").hidden=true;progress($("vfBar"),$("vfCount"),0,0);$("vfCount").textContent="";return;}
    const mk=rollKey("vf",ty),marks=getMarks(mk);
    const ownerOf=w=>w.ownerMember?{name:w.ownerMember===uid?"אני":(w.ownerName||"מפקד"),squad:""}:soldiers.find(x=>x.id===w.owner)||null;
    const whoKey=w=>w.ownerMember?"m:"+w.ownerMember:(w.owner||"-");
    const bySq=W.filter(w=>(ty==="*"||wType(w.type)===ty)).filter(w=>{if(sq==="*")return true;const o=ownerOf(w);return o&&sqOk(o,sq);});
    {// soldier filter: everyone who holds an item in the current type/squad
      const ws=$("vfWho"),wv=ws.value;ws.textContent="";const o0=el("option",null,"כל החיילים");o0.value="";ws.append(o0);
      const C=new Map();bySq.forEach(w=>{const k=whoKey(w);if(!C.has(k))C.set(k,{n:k==="-"?"לא חתום":((ownerOf(w)||{}).name||"?"),c:0});C.get(k).c++;});
      [...C.entries()].sort((a,b)=>a[1].n.localeCompare(b[1].n,"he")).forEach(([k,v])=>{const o=el("option",null,v.n+" ("+v.c+")");o.value=k;ws.append(o);});
      ws.value=C.has(wv)?wv:"";}
    const who=$("vfWho").value;
    // the same item (type + number) twice on the same person shows once, with ×2
    const dupN=new Map();
    const list=(()=>{const seen=new Map(),out=[];bySq.filter(w=>!who||whoKey(w)===who).forEach(w=>{
        const k=String(w.num||"").trim()?wType(w.type)+"|"+String(w.num).trim()+"|"+whoKey(w):null;
        if(k&&seen.has(k)){const f=seen.get(k);dupN.set(f.id,(dupN.get(f.id)||1)+1);return;}
        if(k)seen.set(k,w);out.push(w);});return out;})()
      .sort((a,b)=>(ty==="*"?(tc[wType(b.type)]-tc[wType(a.type)])||wType(a.type).localeCompare(wType(b.type),"he"):0)||((ownerOf(a)||{}).name||"ת").localeCompare((ownerOf(b)||{}).name||"ת","he")||String(a.num).localeCompare(String(b.num)));
    const here=[],away=[];list.forEach(w=>{const r=w.owner&&!w.ownerMember?awayInfo(w.owner):null;r?away.push({w,r}):here.push(w);});
    const row=(w,inner)=>{const ic=el("div","wicon");svgSet(ic,weaponIcon(w.type));const o=ownerOf(w);
      const info=el("div","info"),who=o?o.name:"לא חתום";
      // all items: the type is the big line and the name is small; one type: the name is big
      const xn="";
      const qn=wq(w)>1?"×"+wq(w):"",nm=String(w.num||"").trim();
      if(ty==="*")info.append(el("div","n1",wType(w.type)+(qn?" "+qn:"")),el("div","n3",[who,nm,o&&o.squad?"כיתה "+o.squad:""].filter(Boolean).join(" · ")));
      else info.append(el("div","n1",who+(qn?" · "+qn:"")),el("div","n3",[nm,o&&o.squad?"כיתה "+o.squad:""].filter(Boolean).join(" · ")));
      {const of=openFaults(w);if(of.length){const d=el("div","faultline","⚠ "+of.map(f=>f.desc).join(" · "));d.title=d.textContent;info.append(d);}}inner.append(ic,info);
    };
    const vfLight=()=>{const m=getMarks(mk);progress($("vfBar"),$("vfCount"),list.filter(w=>m.has(w.id)).length,list.length);};
    // a tap opens the item itself; in "סימון מהיר" a tap marks it (the round knob always marks)
    const tapOf=w=>vfQuick?null:()=>weaponSheet(w.id,mk);
    {const q=$("vfQuick");if(q){q.classList.toggle("on",vfQuick);q.setAttribute("aria-pressed",String(vfQuick));}
      const h=$("vfHint");if(h)h.textContent=vfQuick?"סימון מהיר: לחיצה על שורה מסמנת שראיתם את הפריט. לחיצה נוספת מבטלת.":"לחיצה על שורה פותחת את הפריט. העיגול מסמן שראיתם אותו.";}
    here.forEach(w=>ul.append(rollRow(w.id,marks,mk,vfLight,inner=>row(w,inner),tapOf(w))));
    away.forEach(({w,r})=>ua.append(rollRow(w.id,marks,mk,vfLight,inner=>{row(w,inner);
      const inf=inner.querySelector(".info");inf.append(el("div","n3 awaynote","⚠ החותם לא נוכח · "+r.text));},tapOf(w))));
    progress($("vfBar"),$("vfCount"),list.filter(w=>marks.has(w.id)).length,list.length);
    $("vfEmpty").hidden=list.length>0;$("vfAwayH").hidden=!away.length;
  }
  let vfTouched=false,vfWant="",vfQuick=false;
  {const q=$("vfQuick");if(q)q.onclick=()=>{vfQuick=!vfQuick;renderVerify();toast(vfQuick?"סימון מהיר: לחיצה על שורה מסמנת":"לחיצה על שורה פותחת את הפריט");};}
  /* one item, everything about it: who holds it, what sits on it / what it sits on, faults now and before, edit, stored, seen today */
  function weaponSheet(id,mk){const w=weapons.find(x=>x.id===id);if(!w)return;const b=sheet(wType(w.type)+(w.num?" "+w.num:""));
    const hd=el("div","wsh");const ic=el("div","wicon");svgSet(ic,weaponIcon(w.type));const t=el("div");
    t.append(el("b",null,wType(w.type)),el("div","mini",(w.num?"צ' "+w.num:"בלי מספר צ'")+(wq(w)>1?" · כמות "+wq(w):"")));hd.append(ic,t);b.append(hd);
    const sec=(title)=>{const d=el("div","wshs");d.append(el("div","wsht",title));b.append(d);return d;};
    {const d=sec("חתום");const so=soldierById(w.owner);
      if(w.ownerMember)d.append(el("div",null,w.ownerMember===uid?"אני":(w.ownerName||"מפקד")));
      else if(so){const a=sLink(so.name,so.id);a.addEventListener("click",()=>closeSheet());d.append(a);const r=awayInfo(so.id);if(r)d.append(el("div","mini","לא נוכח היום · "+r.text));}
      else d.append(el("div","mini","לא חתום על אף אחד"+(w.prevOwnerName?" (היה אצל "+w.prevOwnerName+")":"")));}
    {const on=w.mount&&weapons.find(x=>x.id===w.mount),S=weapons.filter(o=>o.mount===w.id&&o.owner===w.owner);
      if(on||S.length){const d=sec("משויך");
        if(on)d.append(el("div",null,"יושב על "+wType(on.type)+(on.num?" \u2066"+on.num+"\u2069":"")));
        S.forEach(o=>d.append(el("div",null,"עליו: "+wType(o.type)+(o.num?" \u2066"+o.num+"\u2069":""))));
        if(isOptic(w)&&w.owner){const c=el("button","linkbtn","שינוי שיוך");c.type="button";c.onclick=()=>{closeSheet();setTimeout(()=>mountPick(w),200);};d.append(c);}}
      else if(isGun(w)&&w.owner&&gunNeedsSight(w)){const d=sec("כוונת");d.append(el("div","mini","אין כוונת משויכת"));const c=el("button","linkbtn","שיוך כוונת");c.type="button";c.onclick=()=>{closeSheet();setTimeout(()=>sightFor(w),200);};d.append(c);}}
    {const F=(w.faults||[]).slice().sort((a,c)=>(a.fixed-c.fixed)||(c.at-a.at)),d=sec("תקלות");
      if(!F.length)d.append(el("div","mini","לא נרשמו תקלות לפריט הזה."));
      F.forEach(f=>{const r=el("div","wshf"+(f.fixed?" fixed":""));r.append(el("b",null,(f.fixed?"תוקנה: ":"פתוחה: ")+(f.desc||"")),
        el("div","mini","נפתחה "+fmtD(f.at)+(f.byName?" ע\"י "+f.byName:"")+(f.fixed&&f.fixedAt?" · תוקנה "+fmtD(f.fixedAt):"")));d.append(r);});
      const ad=el("button","linkbtn","+ תקלה חדשה / טיפול בתקלות");ad.type="button";ad.onclick=()=>{closeSheet();location.hash="weapons";setTimeout(()=>openCard(w),120);};d.append(ad);}
    if((w.notes||"").trim()){const d=sec("הערה");d.append(el("div",null,w.notes));}
    const acts=el("div","wsha");
    if(mk){const m=getMarks(mk),on=m.has(w.id);const c=el("button",on?"ghost":"primary",on?"✓ נבדק · ביטול":"סימון שראיתי");c.type="button";
      c.onclick=()=>{const M=getMarks(mk);on?M.delete(w.id):M.add(w.id);setMarks(mk,M);haptic(!on);closeSheet();renderVerify();};acts.append(c);}
    const ed=el("button","ghost","✏ עריכה");ed.type="button";ed.onclick=()=>{closeSheet();setTimeout(()=>weaponEdit(w.id),200);};
    const st=el("button","ghost",w.stored?"📦 הוצאה מאפסון":"📦 סימון כמאופסן");st.type="button";st.onclick=async()=>{await patch("weapons/"+w.id,w.stored?{stored:false,storedAt:0}:{stored:true,storedAt:Date.now()});closeSheet();};
    acts.append(ed,st);b.append(acts);}
  function weaponEdit(id){const x=weapons.find(y=>y.id===id);if(!x)return;const noNum=!x.num;
    const F=[{k:"type",l:"סוג / שם",ph:"למשל M4, כוונת מפרו"},{k:"num",l:"מספר צ'",ph:noNum?"אין (ריק)":"",h:"משאירים ריק לפריט בלי מספר"},{k:"qty",l:"כמות",t:"num",show:c=>!String(c("num")||"").trim()}];
    editSheet("עריכת "+wType(x.type),{type:wType(x.type),num:x.num||"",qty:String(x.qty||1)},F,async V=>{
      const type=String(V.type||"").trim(),num=String(V.num||"").trim();
      return patch("weapons/"+x.id,{type,num,qty:num?1:Math.max(1,parseInt(V.qty,10)||1)});},
      {check:V=>{const type=wType(String(V.type||"").trim()),num=String(V.num||"").trim();if(!type)return "כתבו סוג";
        if(num&&weapons.some(y=>y.id!==x.id&&String(y.num||"").trim()===num&&wType(y.type)===type))return "כבר יש "+type+" עם הצ' הזה";return "";}});}
  addEventListener("hashchange",()=>{if(location.hash!=="#verify")vfTouched=false;});
  $("vfType").onchange=()=>{vfTouched=true;renderVerify();};
  // rename a kind ("שחם" → "שח\"ם"): every item of that kind changes; a name that already exists merges them
  $("vfRen").onclick=()=>vfRenameOpen($("vfType").value,true);
  function vfRenameOpen(old,stay){if(!old||old==="*")return;
    const L=vis(weapons).filter(w=>wType(w.type)===old),others=[...new Set(vis(weapons).map(w=>wType(w.type)))].filter(t=>t!==old).sort((a,b)=>a.localeCompare(b,"he"));
    const b=sheet("שינוי שם הסוג");
    {const u=L.reduce((n,w)=>n+wq(w),0);b.append(el("div","mini","השם ישתנה "+(u===1?"לפריט האחד":"לכל "+u+" הפריטים")+" מסוג \""+old+"\". אם תכתבו שם של סוג שכבר קיים, הפריטים יצטרפו אליו."));}
    const Lb=el("label","f","השם החדש");const inp=el("input");inp.type="text";inp.maxLength=40;inp.value=old;inp.setAttribute("list","vfRenL");Lb.append(inp);b.append(Lb);
    const dl=el("datalist");dl.id="vfRenL";others.forEach(t=>{const o=el("option");o.value=t;dl.append(o);});b.append(dl);
    if(others.length){b.append(el("div","mini","או צירוף לסוג קיים:"));const ch=el("div","chips");others.slice(0,14).forEach(t=>{const c=el("button","chipbtn",t);c.type="button";c.onclick=()=>{inp.value=t;upd();};ch.append(c);});b.append(ch);}
    const note=el("div","mini");note.style.fontWeight="600";b.append(note);
    const upd=()=>{const n=wType(inp.value);note.textContent=n&&n!==old&&others.includes(n)?"⤷ יצורף ל\""+n+"\" ("+vis(weapons).filter(w=>wType(w.type)===n).length+" פריטים)":"";};inp.oninput=upd;
    const er=el("p","err");er.hidden=true;
    const sv=el("button","primary","שמירה");sv.type="button";
    sv.onclick=async()=>{const n=wType(inp.value);if(!inp.value.trim()){er.hidden=false;er.textContent="כתבו שם.";return;}
      if(n===old){closeSheet();return;}
      sv.disabled=true;
      try{const ops=L.map(w=>bt=>bt.update(fs.doc("weapons/"+w.id),{type:n}));
        for(let i=0;i<ops.length;i+=400){const bt=fs.batch();ops.slice(i,i+400).forEach(f=>f(bt));await qc(bt.commit());}
        L.forEach(w=>{w.type=n;});verW++;closeSheet();toast("השם שונה ל\""+n+"\"");if(stay){vfWant=n;vfTouched=true;}renderVerify();}
      catch(e){console.warn(e);sv.disabled=false;er.hidden=false;er.textContent="השמירה לא הצליחה. בדקו חיבור ונסו שוב.";}};
    const cn=el("button","ghost","ביטול");cn.type="button";cn.onclick=closeSheet;b.append(er,sv,cn);setTimeout(()=>{try{inp.focus();inp.select();}catch(_){}},250);}
  // long press on a kind's card: rename it, or merge several cards under one name
  function vfCatMenu(t){const L=vis(weapons).filter(w=>wType(w.type)===t),u=L.reduce((n,w)=>n+wq(w),0);
    const b=sheet(t);b.append(el("div","mini",u===1?"פריט אחד":u+" פריטים"));
    const r=el("button","primary","✎ עריכת השם");r.type="button";r.onclick=()=>{closeSheet();setTimeout(()=>vfRenameOpen(t,false),250);};
    const m=el("button","ghost","⧉ איחוד עם כרטיסיות אחרות");m.type="button";m.onclick=()=>{closeSheet();setTimeout(()=>vfMergeOpen([t]),250);};
    const o=el("button","ghost","פתיחת הרשימה");o.type="button";o.onclick=()=>{closeSheet();vfTouched=true;$("vfType").value=t;vfWant=t;renderVerify();scrollTo({top:0});};
    b.append(r,m,o);}
  function vfMergeOpen(pre){
    const W=vis(weapons),cnt=t=>W.filter(w=>wType(w.type)===t).reduce((n,w)=>n+wq(w),0);
    const types=[...new Set(W.map(w=>wType(w.type)))].sort((x,y)=>cnt(y)-cnt(x)||x.localeCompare(y,"he"));
    const sel=new Set(pre);const b=sheet("איחוד כרטיסיות");
    b.append(el("div","mini","מסמנים את הכרטיסיות שהן בעצם אותו דבר, ובוחרים להן שם אחד. כל הפריטים שבהן יעברו לשם הזה."));
    const box=el("div","vfmerge");b.append(box);
    const Lb=el("label","f","השם המאוחד");const inp=el("input");inp.type="text";inp.maxLength=40;inp.setAttribute("list","vfMrgL");Lb.append(inp);
    const dl=el("datalist");dl.id="vfMrgL";types.forEach(t=>{const o=el("option");o.value=t;dl.append(o);});
    let typed=false;inp.oninput=()=>{typed=true;upd();};
    const sum=el("div","mini");sum.style.fontWeight="600";
    const upd=()=>{if(!typed){const best=[...sel].sort((x,y)=>cnt(y)-cnt(x))[0]||"";inp.value=best;}
      const n=[...sel].reduce((s,t)=>s+cnt(t),0);sum.textContent=sel.size>1?"יאוחדו "+sel.size+" כרטיסיות · "+n+" פריטים":"סמנו לפחות שתי כרטיסיות.";sv.disabled=sel.size<2;};
    const draw=()=>{box.textContent="";types.forEach(t=>{const on=sel.has(t),r=el("button","vfmr"+(on?" on":""));r.type="button";
      const ic=el("span","vfmic");svgSet(ic,weaponIcon((W.find(w=>wType(w.type)===t)||{}).type||t));
      r.append(el("span","vfmck",on?"✓":""),ic,el("b",null,t),el("span","mini",String(cnt(t))));
      r.onclick=()=>{on?sel.delete(t):sel.add(t);draw();upd();};box.append(r);});};
    const er=el("p","err");er.hidden=true;const sv=el("button","primary","איחוד");sv.type="button";
    sv.onclick=async()=>{const n=wType(inp.value);if(!inp.value.trim()){er.hidden=false;er.textContent="כתבו שם.";return;}
      const L=W.filter(w=>sel.has(wType(w.type))&&wType(w.type)!==n);sv.disabled=true;
      try{for(let i=0;i<L.length;i+=400){const bt=fs.batch();L.slice(i,i+400).forEach(w=>bt.update(fs.doc("weapons/"+w.id),{type:n}));await qc(bt.commit());}
        L.forEach(w=>{w.type=n;});verW++;closeSheet();toast("אוחדו "+sel.size+" כרטיסיות ל\""+n+"\"");renderVerify();}
      catch(e){console.warn(e);sv.disabled=false;er.hidden=false;er.textContent="השמירה לא הצליחה. בדקו חיבור ונסו שוב.";}};
    const cn=el("button","ghost","ביטול");cn.type="button";cn.onclick=closeSheet;
    b.append(Lb,dl,sum,er,sv,cn);draw();upd();}
  $("vfBack").onclick=()=>{$("vfType").value="";vfTouched=false;renderVerify();scrollTo({top:0});};$("vfSquad").onchange=renderVerify;$("vfWho").onchange=renderVerify;$("vfUnstored").onchange=renderVerify;
  $("vfReset").onclick=()=>{const ty=$("vfType").value;if(!ty)return;setMarks(rollKey("vf",ty),new Set());renderVerify();toast("הבדיקה אופסה");};

  /* ---------- schedule (unit events) & absences / duties ---------- */
  const EV_COLORS=["#2f9e5b","#2f7fc1","#c0392b","#d4a017","#8e44ad","#16a085","#e67e22","#6b7a8f"];
  const AB_TYPES=["תורן מפלג","מטבח","גימלים","מסופח","שמירות בבסיס","נשאר בבסיס"];
  const AB_DEF={"שמירות בבסיס":{allDay:true,days:1},"תורן מפלג":{allDay:true,days:1},"מטבח":{allDay:false,start:"06:00",end:"21:00",days:1},"גימלים":{allDay:true,days:2},"מסופח":{allDay:true,days:7},"נשאר בבסיס":{allDay:true,days:1}};
  const daysOf=(from,to)=>{const out=[];if(!from)return out;let d=parseKey(from);const e=parseKey(to&&to>=from?to:from);for(let i=0;d<=e&&i<120;i++){out.push(key(d));d=new Date(d.getFullYear(),d.getMonth(),d.getDate()+1);}return out;};
  const onDay=(x,k)=>x.date&&x.date<=k&&(x.to||x.date)>=k;
  const unitEv=()=>visRO(events).filter(x=>x.kind==="unit");
  /* ---------- where the platoon is (base, or e.g. אלפורן): soldiers who are present are "with the platoon" there;
     those who stayed behind are marked with an absence such as "נשאר בבסיס" / "שמירות בבסיס" ---------- */
  const isBase=p=>!p||/^ב?בסיס$/.test(String(p).trim());
  const pathDepth=u=>LV.filter(k=>u&&u[k]).length;
  // a unit's location doc holds a plan: [{id,place,since,sinceTime,until,untilTime}]; old docs hold one segment in their own fields
  const locPlan=x=>Array.isArray(x.plan)?x.plan.filter(z=>z&&z.place):(x.place&&!isBase(x.place)?[{id:"old",place:x.place,since:x.since,sinceTime:x.sinceTime,until:x.until,untilTime:x.untilTime}]:[]);
  const locDoc=path=>{let best=null,bd=-1;visRO(events).forEach(x=>{if(x.kind!=="loc"||!x.unit)return;const d=pathDepth(x.unit);if(d>bd&&LV.every(k=>!x.unit[k]||path[k]===x.unit[k])){best=x;bd=d;}});return best;};
  const segA=z=>locStamp(z.since,z.sinceTime||"00:00"),segB=z=>z.until?locStamp(z.until,z.untilTime||"23:59"):"9999";
  // where the unit is right now: the segment that covers this minute (the later one if two overlap); none = base
  function unitLoc(path){if(!path)return null;const d=locDoc(path);if(!d)return null;
    const P=locPlan(d).filter(z=>!isBase(z.place)&&locActive(z)).sort((a,b)=>segA(b).localeCompare(segA(a)));
    return P.length?Object.assign({},P[0],{unit:d.unit,docId:d.id}):null;}
  const nowStamp=()=>{const n=new Date();return key(n)+"T"+String(n.getHours()).padStart(2,"0")+":"+String(n.getMinutes()).padStart(2,"0");};
  function unitLocNext(path){const d=path&&locDoc(path);if(!d)return null;const t=nowStamp();
    return locPlan(d).filter(z=>segA(z)>t).sort((a,b)=>segA(a).localeCompare(segA(b)))[0]||null;}
  // the place counts from its start until its end (date + optional time); after that the platoon is back at base by itself
  const locStamp=(d,t)=>d?d+"T"+(/^\d{1,2}:\d{2}$/.test(t||"")?t.padStart(5,"0"):""):"";
  function locActive(x){const now=nowStamp();
    const a=locStamp(x.since,x.sinceTime||"00:00"),b=x.until?locStamp(x.until,x.untilTime||"23:59"):"";
    return (!a||now>=a)&&(!b||now<b);}
  const viewUnitId=()=>{const v=curView();if(v!=="*"&&unitById(v))return v;return memberOk()?me.unitId:"";};
  const viewLoc=()=>{const u=unitById(viewUnitId());return u?unitLoc(u.path):null;};
  // "בבסיס" or "באלפורן"
  const placeWord=l=>"ב"+String(l.place).trim();
  // platoons under a company view that are somewhere else right now
  const subLocs=()=>{if(!multiView())return [];return viewPlatoons().map(u=>[u,unitLoc(u.path)]).filter(([u,l])=>l&&pathDepth(l.unit)>=4);};
  const hereWord=()=>{const l=viewLoc();if(l&&!subLocs().length)return placeWord(l);if(subLocs().length)return "נוכחים";return l?placeWord(l):"בבסיס";};
  const segWhen=z=>{const t=todayKey(),dd=k=>k===t?"":fmtG(k).slice(0,-5)+" ";
    const a=z.since?dd(z.since)+(z.sinceTime||""):"",b=z.until?((z.until===z.since?"":dd(z.until))+(z.untilTime||"")):"";
    return ltr((a||"עכשיו")+(b?"–"+b:""));};
  let locT=0;
  function locDraw(){const b=$("atLoc");if(!b)return;const u=unitById(viewUnitId());b.hidden=!u;if(!u)return;const l=viewLoc(),nx=unitLocNext(u.path);
    b.textContent="";b.append(icon("pin"),el("span",null,(l?unitNoun()+" "+placeWord(l)+(l.until?" עד "+(l.until===todayKey()?"":fmtG(l.until).slice(0,-5)+" ")+(l.untilTime?ltr(l.untilTime):""):""):unitNoun()+" בבסיס")+(nx?" · אחר כך: "+nx.place+" "+(nx.since===todayKey()?ltr(nx.sinceTime||""):fmtG(nx.since).slice(0,-5)):"")),el("b",null,"לו\"ז מיקום"));
    {const old=b.nextElementSibling&&b.nextElementSibling.classList.contains("locsub")?b.nextElementSibling:null;if(old)old.remove();
      const L=subLocs();if(L.length){const d=el("div","locsub");L.forEach(([pu,pl])=>d.append(el("span",null,"📍 "+unitNoun(pu)+" "+placeWord(pl))));b.after(d);}}
    b.classList.toggle("away",!!l);
    // the screen follows the plan by itself: redraw when the next change comes
    clearTimeout(locT);{const d=locDoc(u.path);if(d){const t=Date.now(),Ts=[];locPlan(d).forEach(z=>{[segA(z),z.until?segB(z):""].forEach(st=>{if(!st||st==="9999")return;const ms=new Date(st.length===16?st:st+"00:00").getTime();if(ms>t)Ts.push(ms);});});
      if(Ts.length){const w=Math.min(...Ts)-t+1500;if(w<6*36e5)locT=setTimeout(()=>{try{renderAll();}catch(_){}},w);}}}}
  function openLoc(){const u=unitById(viewUnitId());if(!u){toast("בחרו מסגרת");return;}
    const N=unitNoun(u),b=sheet("איפה "+N+" תהיה");
    b.append(el("div","mini","מוסיפים מקומות לפי שעות, למשל אוטובוס 12:00–13:00, שטח 13:00–14:00. האפליקציה עוברת לבד ממקום למקום, ובין לבין "+N+" בבסיס. מי שנשאר מאחור מסמנים לו היעדרות \"נשאר בבסיס\"."+(u.depth<4?" מחלקה שקבעה לו\"ז משלה נשארת עם שלה.":"")));
    const d0=locDoc(u.path),own=d0&&pathDepth(d0.unit)===pathDepth(u.path)?d0:null;
    let plan=own?locPlan(own).map(z=>Object.assign({},z)):[];
    // drop what already ended more than a day ago
    {const y=new Date(Date.now()-864e5),ys=key(y)+"T"+String(y.getHours()).padStart(2,"0")+":00";plan=plan.filter(z=>!z.until||segB(z)>ys);}
    const list=el("div","locplan");b.append(list);
    let recent=[];try{recent=JSON.parse(localStorage.getItem("mp-locs")||"[]");}catch(_){}
    const persist=async()=>{plan.sort((a,c)=>segA(a).localeCompare(segA(c)));const f=plan[0]||{};
      const ok=await write("events/loc-"+u.id,{kind:"loc",unit:Object.assign({},u.path),plan,place:f.place||"",since:f.since||"",sinceTime:f.sinceTime||"",until:f.until||"",untilTime:f.untilTime||"",at:Date.now(),by:uid,byName:(me&&me.name)||""});
      if(ok)setTimeout(()=>{try{locDraw();}catch(_){}},200);return ok;};
    let editId=null;
    const draw=()=>{list.textContent="";plan.sort((a,c)=>segA(a).localeCompare(segA(c)));const t=nowStamp();
      if(!plan.length){list.append(el("div","mini",N+" בבסיס. אין מקומות מתוכננים."));return;}
      plan.forEach(z=>{const on=locActive(z),past=z.until&&segB(z)<=t;
        const r=el("div","locseg"+(on?" now":"")+(past?" past":""));
        const tx=el("div","lstx");tx.append(el("b",null,(on?"עכשיו: ":"")+z.place),el("span","mini",segWhen(z)));
        const e1=el("button","linkbtn","✏️");e1.type="button";e1.setAttribute("aria-label","עריכה");e1.onclick=()=>{editId=z.id;fill(z);};
        const x1=el("button","xdel","✕");x1.type="button";x1.setAttribute("aria-label","מחיקה");x1.onclick=async()=>{plan=plan.filter(q=>q!==z);draw();await persist();};
        r.append(tx,e1,x1);list.append(r);});};
    draw();
    b.append(el("h3","locaddh","הוספת מקום"));
    const inp=el("input");inp.type="text";inp.placeholder="שם המקום, למשל: אוטובוס, שטח, אלפורן";inp.maxLength=40;
    const lab=el("label","f","מקום");lab.append(inp);
    const chips=el("div","locchips");[...new Set(["שטח","אוטובוס",...recent])].slice(0,8).forEach(p=>{const c=el("button","chipbtn",p);c.type="button";c.onclick=()=>{inp.value=p;};chips.append(c);});
    const mk=(lab,type,val)=>{const i=el("input");i.type=type;i.value=val||"";const L=el("label","f",lab);L.append(i);return [L,i];};
    const [ls,sd]=mk("מתאריך","date",""),[lst,st]=mk("משעה","time",""),[lu,ud]=mk("עד תאריך","date",""),[lut,ut]=mk("עד שעה","time","");
    const r1=el("div","row2"),r2=el("div","row2");r1.append(ls,lst);r2.append(lu,lut);
    const pad=n=>String(n).padStart(2,"0");
    // a new place starts where the last one ended (or now), for an hour
    const fillNew=()=>{editId=null;inp.value="";const last=plan.filter(z=>z.until&&z.untilTime).sort((a,c)=>segB(c).localeCompare(segB(a)))[0];
      let s0=last&&segB(last)>nowStamp()?new Date(last.until+"T"+last.untilTime):new Date();if(!last||segB(last)<=nowStamp()){s0.setMinutes(Math.ceil(s0.getMinutes()/15)*15,0,0);}
      const e0=new Date(s0.getTime()+36e5);sd.value=key(s0);st.value=pad(s0.getHours())+":"+pad(s0.getMinutes());ud.value=key(e0);ut.value=pad(e0.getHours())+":"+pad(e0.getMinutes());go.textContent="+ הוספה";cn.hidden=true;};
    const fill=z=>{inp.value=z.place;sd.value=z.since||"";st.value=z.sinceTime||"";ud.value=z.until||"";ut.value=z.untilTime||"";go.textContent="שמירת השינוי";cn.hidden=false;inp.focus();};
    st.addEventListener("change",()=>{if(!ud.value)ud.value=sd.value;});
    const er=el("p","err");er.hidden=true;
    const go=el("button","primary","+ הוספה");go.type="button";
    const cn=el("button","ghost","ביטול העריכה");cn.type="button";cn.hidden=true;cn.onclick=fillNew;
    go.onclick=async()=>{er.hidden=true;const place=inp.value.trim().replace(/\s+/g," ");
      if(!place||isBase(place)){er.hidden=false;er.textContent="כתבו שם מקום. כדי לחזור לבסיס פשוט לא מוסיפים מקום לשעות האלה.";return;}
      const z={id:editId||newId(),place,since:sd.value||todayKey(),sinceTime:st.value,until:ud.value||(ut.value?sd.value||todayKey():""),untilTime:ut.value};
      if(z.until&&segB(z)<=segA(z)){er.hidden=false;er.textContent="שעת הסיום לפני ההתחלה."+(z.until===z.since&&ut.value&&+ut.value.slice(0,2)<12&&st.value&&+st.value.slice(0,2)>=12?" אם הכוונה ל-"+pad(+ut.value.slice(0,2)+12)+ut.value.slice(2)+" אחר הצהריים, כתבו כך. אם עד הלילה, שנו את \"עד תאריך\" למחר.":"");return;}
      go.disabled=true;const prev=plan;plan=plan.filter(q=>q.id!==z.id);
      // a new place cuts what overlaps it: the earlier one ends when this starts
      plan=plan.map(q=>{const a=segA(q),bq=segB(q);if(a<segA(z)&&bq>segA(z))return Object.assign({},q,{until:z.since,untilTime:z.sinceTime||"00:00"});return q;}).filter(q=>!(segA(q)>=segA(z)&&segB(q)<=segB(z)));
      plan.push(z);const ok=await persist();go.disabled=false;if(!ok){plan=prev;return;}
      recent=[place,...recent.filter(x=>x!==place)].slice(0,6);try{localStorage.setItem("mp-locs",JSON.stringify(recent));}catch(_){}
      draw();fillNew();toast(place+" נוסף ללו\"ז");};
    const back=el("button","ghost",N+" חוזרת לבסיס עכשיו");back.type="button";
    back.onclick=async()=>{const t=nowStamp(),[dk,tm]=t.split("T");
      plan=plan.filter(z=>segA(z)<t).map(z=>locActive(z)?Object.assign({},z,{until:dk,untilTime:tm}):z);
      if(await persist()){draw();toast(N+" בבסיס");}};
    b.append(lab,chips,r1,r2,er,go,cn,back);fillNew();}
  const absEv=()=>visRO(events).filter(x=>x.kind==="abs");
  function abEdit(x){const ad=x.allDay||!x.start;
    editSheet("עריכת היעדרות",Object.assign({},x,{allDay:ad,to:x.to&&x.to!==x.date?x.to:""}),[
      {k:"soldierId",l:"חייל",t:"who"},{k:"absType",l:"סוג",t:"sel",o:allAbTypes()},
      {k:"date",l:"מתאריך",t:"date",req:1,half:1},{k:"to",l:"עד תאריך",t:"date",half:1,h:"ריק = יום אחד"},
      {k:"allDay",l:"כל היום",t:"chk"},{k:"start",l:"משעה",t:"time",half:1,show:g=>!g("allDay")},{k:"end",l:"עד שעה",t:"time",half:1,show:g=>!g("allDay")},{k:"note",l:"הערה",max:200}],
      evSave(x.id,V=>{const all=V.allDay||!V.start,o={absType:V.absType,date:V.date,to:V.to||V.date,allDay:all,start:all?"":V.start,end:all?"":V.end,time:all?"":V.start,note:V.note,title:V.absType+(all?"":" "+tr(V.start,V.end))};
        if(V.soldierId&&V.soldierId!==x.soldierId){const so=soldierById(V.soldierId);if(so){o.soldierId=so.id;o.unit=so.unit;}}return o;}),
      {check:V=>V.to&&V.to<V.date?"תאריך הסיום מוקדם מההתחלה.":!V.allDay&&V.start&&!V.end?"מלאו עד איזו שעה, או סמנו כל היום.":(!V.allDay&&V.start&&V.end&&(!V.to||V.to===V.date)&&V.end<=V.start)?"שעת הסיום לפני ההתחלה.":""});}
  function writeUnit(){const id=curView();if(id!=="*"&&unitById(id))return Object.assign({},unitById(id).path);if(memberOk())return Object.assign({},myUnit().path);const u=units.find(x=>x.open&&inScope(x.path));return u?Object.assign({},u.path):null;}
  const ltr=t=>"\u2066"+t+"\u2069",tr=(a,b)=>ltr(a+(b?"–"+b:"")),dr=(a,b)=>ltr(fmtG(a)+"\u00a0–\u00a0"+fmtG(b));
  const hm=t=>{if(!t)return null;const [h,m]=t.split(":").map(Number);return h*60+m;};
  function durText(x){
    if(x.allDay)return (x.to&&x.to!==x.date)?daysOf(x.date,x.to).length+" ימים":"כל היום";
    const a=hm(x.start),b=hm(x.end);if(a==null||b==null)return "";
    let m=b-a;if(m<=0)m+=1440;const h=Math.floor(m/60),mm=m%60;
    return (h?h+" שעות":"")+(h&&mm?" ו-":"")+(mm?mm+" דק'":"");
  }

  /* --- schedule --- */
  let scY=today.getFullYear(),scM=today.getMonth(),scSel=key(today),seColor=EV_COLORS[0];
  function renderColors(){
    const box=$("seColors");box.textContent="";
    EV_COLORS.forEach((c,i)=>{const b=el("button","sw"+(c===seColor?" on":""));b.type="button";b.style.setProperty("--sw",c);
      b.setAttribute("role","radio");b.setAttribute("aria-checked",String(c===seColor));b.setAttribute("aria-label","צבע "+(i+1));
      b.onclick=()=>{seColor=c;renderColors();};box.append(b);});
  }
  let seEdit=null;
  $("openSE").onclick=()=>{seEdit=null;$("seSave").textContent="שמירת האירוע";$("formSE").hidden=false;$("openSE").hidden=true;$("openSP").hidden=true;$("seDate").value=scSel;$("seTo").value="";renderColors();showErr("seErr","");$("seTitle").focus();};
  // edit an event that's already in: the same form, filled in
  function editSE(x){
    seEdit=x;$("formSE").reset();$("formSE").hidden=false;$("openSE").hidden=true;$("openSP").hidden=true;showErr("seErr","");
    $("seTitle").value=x.title||"";$("seDate").value=x.date||scSel;$("seTo").value=x.to&&x.to!==x.date?x.to:"";
    $("seFrom").value=x.start||"";$("seUntil").value=x.end||"";$("seNote").value=x.note||"";$("seLoc").value=x.loc||"";seColor=x.color||EV_COLORS[0];renderColors();
    $("seSave").textContent="עדכון האירוע";$("formSE").scrollIntoView({behavior:"smooth",block:"start"});setTimeout(()=>$("seTitle").focus(),300);
  }
  const resetSE=()=>{seEdit=null;$("seSave").textContent="שמירת האירוע";$("formSE").reset();$("formSE").hidden=true;$("openSE").hidden=false;$("openSP").hidden=false;};
  $("cancelSE").onclick=resetSE;
  $("formSE").onsubmit=async e=>{
    e.preventDefault();
    const unit=writeUnit();if(!unit)return showErr("seErr","אין מסגרת פתוחה.");
    const date=$("seDate").value,to=$("seTo").value||date;if(to<date)return showErr("seErr","תאריך הסיום מוקדם מההתחלה.");
    const btn=$("seSave");btn.disabled=true;
    if(seEdit){const ok=await patch("events/"+seEdit.id,{title:$("seTitle").value.trim(),date,to,start:$("seFrom").value||"",end:$("seUntil").value||"",time:$("seFrom").value||"",color:seColor,note:$("seNote").value.trim(),loc:$("seLoc").value.trim(),editedBy:uid,editedByName:(me&&me.name)||"",editedAt:Date.now()},"seErr");
      btn.disabled=false;if(ok){scSel=date;const d=parseKey(date);scY=d.getFullYear();scM=d.getMonth();resetSE();renderSched();toast("האירוע עודכן ✓");}return;}
    const ok=await write("events/"+newId(),{kind:"unit",soldierId:"",unit,title:$("seTitle").value.trim(),date,to,start:$("seFrom").value||"",end:$("seUntil").value||"",time:$("seFrom").value||"",color:seColor,note:$("seNote").value.trim(),loc:$("seLoc").value.trim(),addedBy:uid,addedByName:(me&&me.name)||"",at:Date.now()},"seErr");
    btn.disabled=false;if(ok){scSel=date;const d=parseKey(date);scY=d.getFullYear();scM=d.getMonth();resetSE();renderSched();toast("האירוע נוסף");}
  };

  /* --- paste a whole day's schedule from WhatsApp --- */
  const pad2=n=>String(n).padStart(2,"0");
  function spDayFrom(txt){ // "למחר", "היום", "מחרתיים", a weekday or a date in the text
    const t=new Date(),k=n=>key(new Date(t.getFullYear(),t.getMonth(),t.getDate()+n));
    const head=txt.split("\n").slice(0,3).join(" ");
    const dm=head.match(/(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?/);
    if(dm&&!/\d{1,2}:\d{2}/.test(dm[0])){let y=dm[3]?Number(dm[3]):t.getFullYear();if(y<100)y+=2000;const d=new Date(y,Number(dm[2])-1,Number(dm[1]));if(!isNaN(d)&&d.getMonth()===Number(dm[2])-1)return key(d);}
    if(/מחרתיים/.test(head))return k(2);
    if(/מחר/.test(head))return k(1);
    if(/היום|להיום/.test(head))return k(0);
    const days=["ראשון","שני","שלישי","רביעי","חמישי","שישי","שבת"];
    for(let i=0;i<7;i++)if(new RegExp("(יום|ל|ב)\\s*"+days[i]+"(?![א-ת])").test(head)){let n=(i-t.getDay()+7)%7;if(!n)n=7;return k(n);}
    return null;
  }
  function spParse(txt){
    const out=[];
    txt.replace(/\r/g,"").split("\n").forEach(raw=>{
      let line=raw.replace(/[‎‏⁦-⁩*_~]/g,"").trim();if(!line)return;
      let m=line.match(/^(\d{1,2})[:.](\d{2})(?:\s*(?:-|–|—|עד)\s*(\d{1,2})[:.](\d{2}))?\s*(בערך|בערך\.|~)?\s*[-–—:,.]?\s*(.*)$/);
      let tail=null;
      if(!m){tail=line.match(/^(.*?)[\s\-–—:,]+(\d{1,2})[:.](\d{2})\s*$/);}
      if(m&&Number(m[1])<24&&Number(m[2])<60){
        let title=(m[6]||"").replace(/^[-–—:,.\s]+/,"").trim();let note=m[5]?"בערך":"";
        if(/^בערך\b/.test(title)){title=title.replace(/^בערך[\s\-–—:,]*/,"");note="בערך";}
        out.push({start:pad2(m[1])+":"+m[2],end:m[3]?pad2(m[3])+":"+m[4]:"",title:title||"אירוע",note});
      }else if(tail&&Number(tail[2])<24){
        out.push({start:pad2(tail[2])+":"+tail[3],end:"",title:tail[1].trim()||"אירוע",note:""});
      }else if(out.length){ // a line without a time continues the previous item
        const p=out[out.length-1];p.note=(p.note?p.note+" · ":"")+line;
      }
    });
    return out;
  }
  function spPreview(){
    const txt=$("spText").value,items=spParse(txt),ul=$("spPre");ul.textContent="";
    items.forEach(x=>{const li=el("li");li.append(el("b",null,x.start+(x.end?"–"+x.end:"")),el("span",null,x.title+(x.loc?" · 📍 "+x.loc:"")));if(x.note)li.append(el("span","mini",x.note));ul.append(li);});
    const d=$("spDate").value,have=d?unitEv().filter(x=>x.date===d&&(x.to||x.date)===d).length:0;
    $("spRepWrap").hidden=!have;if(!have)$("spRep").checked=false;
    $("spHint").textContent=items.length?"זוהו "+items.length+" אירועים"+(d?" ליום "+DOWL[parseKey(d).getDay()]+" "+fmtG(d):"")+(have?" · כבר רשומים ביום הזה "+have+" אירועים":""):(txt.trim()?"לא זוהו שעות. כל שורה צריכה להתחיל בשעה, למשל 12:00 - ארוחת צהריים":"");
    $("spSave").textContent=items.length?"הוספת "+items.length+" אירועים ללו\"ז":"הוספה ללו\"ז";
  }
  let spAuto=true;
  $("spText").oninput=()=>{if(spAuto){const d=spDayFrom($("spText").value);if(d)$("spDate").value=d;}spPreview();};
  $("spDate").oninput=()=>{spAuto=false;spPreview();};
  const resetSP=()=>{$("formSP").reset();$("spPre").textContent="";$("spHint").textContent="";$("spRepWrap").hidden=true;showErr("spErr","");$("formSP").hidden=true;$("openSP").hidden=false;$("openSE").hidden=false;};
  $("gcalBtn").onclick=()=>gcSync(true);
  $("atLoc").onclick=()=>openLoc();
  $("gcalPull").onclick=()=>gcPull();
  $("openSP").onclick=()=>{resetSE();spAuto=true;$("formSP").hidden=false;$("openSP").hidden=true;$("openSE").hidden=true;$("spDate").value=scSel;spPreview();$("spText").focus();};
  $("cancelSP").onclick=resetSP;
  $("formSP").onsubmit=async e=>{
    e.preventDefault();
    const unit=writeUnit();if(!unit)return showErr("spErr","אין מסגרת פתוחה.");
    const date=$("spDate").value;if(!date)return showErr("spErr","בחרו יום.");
    const items=spParse($("spText").value);if(!items.length)return showErr("spErr","לא זוהו אירועים. כל שורה צריכה להתחיל בשעה.");
    const btn=$("spSave");btn.disabled=true;
    const day=unitEv().filter(x=>x.date===date&&(x.to||x.date)===date);
    if($("spRep").checked)await Promise.all(day.map(x=>remove("events/"+x.id)));
    const keep=$("spRep").checked?[]:day,dup=x=>keep.some(y=>y.start===x.start&&(y.title||"").trim()===x.title);
    const add=items.filter(x=>!dup(x));const now=Date.now();
    const res=await Promise.all(add.map((x,i)=>write("events/"+newId(),{kind:"unit",soldierId:"",unit,title:x.title.slice(0,80),date,to:date,start:x.start,end:x.end,time:x.start,color:seColor,note:x.note.slice(0,200),src:"paste",addedBy:uid,addedByName:(me&&me.name)||"",at:now+i},"spErr")));
    btn.disabled=false;
    if(res.every(Boolean)){scSel=date;const d=parseKey(date);scY=d.getFullYear();scM=d.getMonth();resetSP();renderSched();
      toast(add.length+" אירועים נוספו ללו\"ז"+(items.length>add.length?" ("+(items.length-add.length)+" כבר היו)":""));}
  };
  $("scPrev").onclick=()=>{scM--;if(scM<0){scM=11;scY--;}renderSched();};
  $("scNext").onclick=()=>{scM++;if(scM>11){scM=0;scY++;}renderSched();};
  let scAll=false;
  // where are we in a pasted day schedule: the item happening now, the one before and the one after
  function nowPos(P,day){
    const t=todayKey();
    if(day>t)return {cur:-1,next:0,label:"מתחיל"};
    if(day<t)return {cur:P.length-1,label:"הסתיים"};
    const d=new Date(),now=pad2(d.getHours())+":"+pad2(d.getMinutes());
    let i=-1;P.forEach((x,j)=>{if(x.start<=now)i=j;});
    if(i<0)return {cur:-1,next:0,label:"בקרוב"};
    const x=P[i];if(x.end&&x.end>x.start&&now>=x.end&&i===P.length-1)return {cur:i,label:"הסתיים"};
    return {cur:i,label:"עכשיו"};
  }
  function nowCard(P,day){
    const li=el("li","nowcard"),pos=nowPos(P,day);
    const ci=pos.cur>=0?pos.cur:pos.next,cur=P[ci],prev=pos.cur>=0?P[pos.cur-1]:null,next=P[ci+1];
    const sm=(cls,lbl,x)=>{const d=el("div",cls);d.append(el("span",null,lbl),el("b",null,x.start),el("span",null,x.title));return d;};
    if(prev)li.append(sm("np","קודם:",prev));
    const c=el("div","nc");c.append(el("span","lb",pos.cur>=0?pos.label:(pos.label==="מתחיל"?"ראשון ביום":"הבא בתור")),el("span","tt",cur.title),el("span","tm",cur.start+(cur.end?"–"+cur.end:"")+(cur.note?" · "+cur.note:"")));
    whoToggle(c,cur);li.append(c);
    if(next&&pos.label!=="הסתיים")li.append(sm("nn","אחר כך:",next));
    const b=el("button","linkbtn",scAll?"הסתרת הלו\"ז המלא":"הצגת כל הלו\"ז ("+P.length+")");b.type="button";b.onclick=()=>{scAll=!scAll;renderSched();};li.append(b);
    return li;
  }

  /* ---------- Jewish calendar: holidays, Shabbat times, sun times (all computed on the phone) ---------- */
  const CAL_LOCS=[["ירושלים",31.778,35.235,40],["תל אביב",32.085,34.781,20],["חיפה",32.794,34.99,30],["באר שבע",31.252,34.791,20],["אילת",29.558,34.952,20],["צפת",32.965,35.496,20],["טבריה",32.795,35.531,20],["קריית שמונה",33.207,35.57,20],["נהריה",33.006,35.098,20],["כרמיאל",32.919,35.304,20],["עפולה",32.608,35.289,20],["קצרין",32.993,35.69,20],["נתניה",32.332,34.86,20],["פתח תקווה",32.087,34.887,20],["ראשון לציון",31.964,34.804,20],["מודיעין",31.898,35.01,20],["בית שמש",31.747,34.988,30],["אשדוד",31.804,34.655,20],["אשקלון",31.669,34.571,20],["שדרות",31.525,34.596,20],["אריאל",32.106,35.187,20],["חברון / קריית ארבע",31.532,35.099,20],["דימונה",31.069,35.033,20],["מצפה רמון",30.61,34.801,20],["עמיעד",32.917,35.534,20]];
  let calCfg={loc:0,hol:true,z:true,gps:null,custom:[]};
  try{Object.assign(calCfg,JSON.parse(localStorage.getItem("calCfg")||"{}"));}catch(_){}
  const saveCal=()=>{try{localStorage.setItem("calCfg",JSON.stringify(calCfg));}catch(_){}};
  const calLoc=()=>{const L=calCfg.loc;
    if(L==="gps"&&calCfg.gps)return ["המיקום שלי",calCfg.gps[0],calCfg.gps[1],20];
    if(typeof L==="string"&&L.startsWith("c")){const c=(calCfg.custom||[])[+L.slice(1)];if(c)return [c.n,c.lat,c.lon,20];}
    return CAL_LOCS[L]||CAL_LOCS[0];};
  let hFull;try{hFull=new Intl.DateTimeFormat("en-u-ca-hebrew",{day:"numeric",month:"long"});}catch(_){}
  function hmd(d){if(!hFull)return null;const p=hFull.formatToParts(d);return {m:(p.find(x=>x.type==="month")||{}).value,d:parseInt((p.find(x=>x.type==="day")||{}).value,10)};}
  const addD=(d,n)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);
  // holidays in Israel for one day; .yt = a day of rest (yom tov)
  const holC=new Map();
  function holidays(dt){const k=dt.getFullYear()*400+dt.getMonth()*32+dt.getDate();if(!holC.has(k))holC.set(k,holidays0(dt));return holC.get(k);}
  function holidays0(dt){
    const h=hmd(dt);if(!h)return [];const {m,d}=h,w=dt.getDay(),L=[],add=(n,yt)=>L.push({n,yt:!!yt});
    const adar=m==="Adar"||m==="Adar II";
    if(m==="Tishri"){if(d===1||d===2)add("ראש השנה",1);if((d===3&&w!==6)||(d===4&&w===0))add("צום גדליה");if(d===9)add("ערב יום כיפור");if(d===10)add("יום כיפור",1);
      if(d===14)add("ערב סוכות");if(d===15)add("סוכות",1);if(d>=16&&d<=20)add("חול המועד סוכות");if(d===21)add("הושענא רבה");if(d===22)add("שמחת תורה",1);}
    if(m==="Elul"&&d===29)add("ערב ראש השנה");
    if(m==="Kislev"&&d===24)add("ערב חנוכה");
    if(m==="Kislev"&&d>=25)add("חנוכה – נר "+(d-24));
    if(m==="Tevet"&&d<=3){const kl=hmd(addD(dt,-d)).d,n=kl-24+d;if(n<=8)add("חנוכה – נר "+n);}
    if(m==="Tevet"&&d===10)add("צום עשרה בטבת");
    if(m==="Shevat"&&d===15)add("ט״ו בשבט");
    if(m==="Adar I"&&d===14)add("פורים קטן");
    if(adar){if((d===13&&w!==6)||(d===11&&w===4))add("תענית אסתר");if(d===14)add("פורים");if(d===15)add("שושן פורים");}
    if(m==="Nisan"){if(d===14)add("ערב פסח");if(d===15)add("פסח",1);if(d>=16&&d<=20)add("חול המועד פסח");if(d===21)add("שביעי של פסח",1);
      if((d===27&&w!==5&&w!==0)||(d===26&&w===4)||(d===28&&w===1))add("יום השואה");}
    if(m==="Iyar"){if((d===4&&w===2)||(d===3&&w===3)||(d===2&&w===3)||(d===5&&w===1))add("יום הזיכרון");
      if((d===5&&w===3)||(d===4&&w===4)||(d===3&&w===4)||(d===6&&w===2))add("יום העצמאות");
      if(d===18)add("ל״ג בעומר");if(d===28)add("יום ירושלים");}
    if(m==="Sivan"){if(d===5)add("ערב שבועות");if(d===6)add("שבועות",1);}
    if(m==="Tamuz"&&((d===17&&w!==6)||(d===18&&w===0)))add("צום י״ז בתמוז");
    if(m==="Av"){if((d===9&&w!==6)||(d===10&&w===0))add("תשעה באב");if(d===15)add("ט״ו באב");}
    if((d===30)||(d===1&&m!=="Tishri"))add("ראש חודש");
    return L;
  }
  /* IDF prayer times by General Staff order 34.0301 (section 12):
     שחרית between sunrise and 09:00 · מנחה from 12:30 (winter) / 13:30 (summer) until sunset · ערבית from half an hour after sunset until 23:30.
     Lengths from the current table "זמני תפילות מטכ\"ליים" (Dec 2026). ערבית is the prayer of that evening, so it follows the day that starts at night. */
  function isDST(dt){try{const p=new Intl.DateTimeFormat("en-US",{timeZone:"Asia/Jerusalem",timeZoneName:"shortOffset"}).formatToParts(new Date(dt.getFullYear(),dt.getMonth(),dt.getDate(),12));
    return /\+3/.test((p.find(x=>x.type==="timeZoneName")||{}).value||"");}catch(_){const m=dt.getMonth();return m>=3&&m<=9;}}
  function dayFlags(dt){const N=holidays(dt).map(x=>x.n),has=t=>N.some(n=>n.includes(t)),h=hmd(dt)||{},w=dt.getDay();
    const rh=has("ראש השנה")&&!has("ערב"),yk=N.includes("יום כיפור");
    return {w,shab:w===6,yt:holidays(dt).some(x=>x.yt),hm:has("חול המועד")||has("הושענא רבה"),rc:N.includes("ראש חודש"),chan:has("חנוכה –"),
      purim:N.includes("פורים"),av:has("תשעה באב"),yha:has("יום העצמאות"),yy:has("יום ירושלים"),rh,yk,
      fast:has("צום")||has("תענית")||has("תשעה באב"),
      elul:!rh&&!yk&&(h.m==="Elul"||(h.m==="Tishri"&&h.d<=9)),erh:N.includes("ערב ראש השנה"),eyk:N.includes("ערב יום כיפור"),
      hms:has("חול המועד סוכות"),hr:N.includes("הושענא רבה"),st:N.includes("שמחת תורה"),hmp:has("חול המועד פסח"),pes:N.includes("פסח")||N.includes("שביעי של פסח")};}
  // 65 → "שעה ו־5 דקות", 120 → "שעתיים", 20 → "20 דקות"
  function durHe(m){const h=Math.floor(m/60),r=m%60;if(!h)return m+" דקות";
    const H=h===1?"שעה":h===2?"שעתיים":h+" שעות";return r===0?H:r===30?H+" וחצי":r===15?H+" ורבע":H+" ו־"+r+" דקות";}
  function prayTimes(dt,z){
    const f=dayFlags(dt),nx=dayFlags(addD(dt,1)),hm2=x=>x?zhm(x):"—",mx=(a,b)=>Math.max(a,b);
    // שחרית: Sun 45 · Mon 55 · Tue/Wed 45 · Thu 55 · Fri 45 · Shabbat/chag 2h
    let sh=[45,55,45,45,55,45,120][f.w];if(f.shab||f.yt)sh=120;
    if(f.rc||f.chan||f.yha||f.yy)sh=mx(sh,60);if(f.fast)sh=mx(sh,75);if(f.av)sh=mx(sh,120);if(f.purim||f.hmp)sh=mx(sh,90);
    if(f.hms)sh=mx(sh,105);if(f.st)sh=mx(sh,150);if(f.hr)sh=mx(sh,180);if(f.rh||f.yk)sh=240;
    if(f.erh)sh+=60;else if(f.elul)sh+=40;
    // מנחה: 20 · Shabbat/chag 30 · fast 45 · Yom Kippur: מנחה + נעילה 2h (ערבית included)
    let mn=20;if(f.shab||f.yt||f.eyk)mn=30;if(f.fast)mn=45;if(f.yk)mn=120;
    // ערבית of this evening: 15 · entering Shabbat/chag 30 · leaving it 35 (with הבדלה)
    const rest=f.shab||f.yt,nrest=nx.shab||nx.yt,leave=rest&&!nrest;
    let ar=15;if(nrest)ar=30;if(leave)ar=35;
    if(nx.chan)ar=leave?45:mx(ar,30);if(nx.purim)ar=60;if(nx.yha||nx.yy)ar=60;if(nx.av)ar=45;
    if(nx.rh)ar=45;if(nx.pes&&!f.pes)ar=60;if(nx.st)ar=90;if(nx.yk)ar=120;if(f.yk)ar=0;
    const ev=z.set?new Date(+z.set+30*6e4):null;
    return [["שחרית",hm2(z.rise),"09:00",sh],[f.yk?"מנחה ונעילה":"מנחה",isDST(dt)?"13:30":"12:30",hm2(z.set),mn],["ערבית",hm2(ev),"23:30",ar]];
  }
  const isRest=dt=>dt.getDay()===6||holidays(dt).some(x=>x.yt);
  // sunrise/sunset style event: zenith in degrees (90.833 = sunrise/sunset), returns a Date or null
  function sunEv(dt,lat,lon,zen,rise){
    const R=Math.PI/180,y=dt.getFullYear(),N=Math.round((Date.UTC(y,dt.getMonth(),dt.getDate())-Date.UTC(y,0,0))/864e5);
    const lh=lon/15,t=N+((rise?6:18)-lh)/24,M=0.9856*t-3.289;
    let Lg=(M+1.916*Math.sin(M*R)+0.02*Math.sin(2*M*R)+282.634)%360;if(Lg<0)Lg+=360;
    let RA=Math.atan(0.91764*Math.tan(Lg*R))/R;RA=(RA+360)%360;RA+=Math.floor(Lg/90)*90-Math.floor(RA/90)*90;RA/=15;
    const sd=0.39782*Math.sin(Lg*R),cd=Math.cos(Math.asin(sd)),ch=(Math.cos(zen*R)-sd*Math.sin(lat*R))/(cd*Math.cos(lat*R));
    if(ch>1||ch<-1)return null;
    let H=rise?360-Math.acos(ch)/R:Math.acos(ch)/R;H/=15;
    let UT=(H+RA-0.06571*t-6.622-lh)%24;if(UT<0)UT+=24;
    return new Date(Date.UTC(y,dt.getMonth(),dt.getDate())+UT*36e5);
  }
  let hmFmt;try{hmFmt=new Intl.DateTimeFormat("en-GB",{hour:"2-digit",minute:"2-digit",hour12:false,timeZone:"Asia/Jerusalem"});}catch(_){hmFmt=new Intl.DateTimeFormat("en-GB",{hour:"2-digit",minute:"2-digit",hour12:false});}
  const zhm=d=>d?hmFmt.format(d):"—";
  function zmanim(dt){
    const [nm,lat,lon,cl]=calLoc();
    const sunset=sunEv(dt,lat,lon,90.833,false);
    return {nm,cl,dawn:sunEv(dt,lat,lon,106.1,true),rise:sunEv(dt,lat,lon,90.833,true),set:sunset,tzeit:sunEv(dt,lat,lon,98.5,false),
      candles:sunset?new Date(sunset.getTime()-cl*6e4):null};
  }
  setInterval(()=>{try{if(ready&&!$("v-sched").hidden&&document.visibilityState==="visible"){lastSigReset&&lastSigReset();renderSched();}}catch(_){}},60000);
  function zCard(k){
    const dt=parseKey(k),li=el("li","zcard");
    const H=calCfg.hol?holidays(dt):[];
    if(H.length){const h=el("div","hols");H.forEach(x=>h.append(el("span",null,x.n)));li.append(h);}
    // today: the running schedule — what's on now (bold, with time left), what was and what's next (faded)
    if(k===todayKey())try{const R=schedRun(k),{P,ci,ni,pi,nm,endOf}=R;
      if(P.length&&(ci>=0||ni>=0)){const box=el("div","drun zrun");
        if(pi>=0){const r=el("div","drprev");r.append(el("span","drt",P[pi].start),el("span","drn",P[pi].title));box.append(r);}
        if(ci>=0){const s0=R.m(P[ci].start),e0=endOf(ci),left=Math.max(0,e0-nm),pct=Math.min(100,Math.max(0,(nm-s0)/Math.max(1,e0-s0)*100));
          const r1=el("div","drnow");r1.append(el("span","drtag","עכשיו"),el("b",null,P[ci].title));box.append(r1);
          const bar=el("div","drbar"),f=el("i");f.style.width=pct.toFixed(1)+"%";bar.append(f);box.append(bar);
          box.append(el("div","drleft",(left>=60?Math.floor(left/60)+" ש׳ "+(left%60?left%60+" ד׳":""):left+" ד׳")+" נותרו · עד "+(P[ci].end||(P[ci+1]&&P[ci+1].start)||"")));}
        if(ni>=0){const r=el("div","drnext dim");r.append(el("span","drt",P[ni].start),el("span","drn",P[ni].title));box.append(r);}
        li.append(box);}}catch(e){console.warn("zrun",e);}
    if(calCfg.z){
      const z=zmanim(dt),rest=isRest(dt),next=isRest(addD(dt,1));
      const nextH=holidays(addD(dt,1)).some(x=>x.yt),nextS=addD(dt,1).getDay()===6,curH=holidays(dt).some(x=>x.yt),curS=dt.getDay()===6;
      const lbl=(s,h)=>s&&h?"שבת וחג":s?"שבת":"חג";
      if(!rest&&next){const r=el("div","shb");r.append(el("span",null,"🕯️ כניסת "+lbl(nextS,nextH)),el("b",null,zhm(z.candles)));li.append(r);}
      if(rest&&!next){const r=el("div","shb");r.append(el("span",null,"✨ יציאת "+lbl(curS,curH)),el("b",null,zhm(z.tzeit)));li.append(r);}
      const g=el("div","zt");[["עלות השחר",z.dawn],["הנץ החמה (זריחה)",z.rise],["שקיעה",z.set],["צאת הכוכבים",z.tzeit]].forEach(([a,b])=>{const c=el("div");c.append(el("span",null,a),el("b",null,zhm(b)));g.append(c);});
      {const P=prayTimes(dt,z),r=el("div","shb prt");r.append(el("span",null,"🙏 זמן תפילה מטכ\"לי:"),el("b",null,durHe(P[0][3])));li.append(r);
       li.append(el("div","zsub",P[1][0]+" "+durHe(P[1][3])+" · ערבית "+(P[2][3]?durHe(P[2][3]):"כלולה בנעילה")));}
      li.append(g,el("div","zloc","📍 "+z.nm+" · זמנים מחושבים, ייתכן הפרש של דקה"));
    }
    return (H.length||calCfg.z)?li:null;
  }
  function fillLocs(){const sel=$("scLoc");sel.textContent="";
    (calCfg.custom||[]).forEach((c,i)=>{const o=el("option",null,"⭐ "+c.n);o.value="c"+i;sel.append(o);});
    CAL_LOCS.forEach((c,i)=>{const o=el("option",null,c[0]);o.value=i;sel.append(o);});const og=el("option",null,"📍 המיקום הנוכחי שלי");og.value="gps";sel.append(og);}
  fillLocs();
  const getPos=(ok)=>{if(!navigator.geolocation){toast("אין גישה למיקום בטלפון הזה");return;}
    $("scLocNote").textContent="מאתר מיקום…";
    navigator.geolocation.getCurrentPosition(p=>ok([+p.coords.latitude.toFixed(3),+p.coords.longitude.toFixed(3)]),
      ()=>{toast("לא הצלחתי לקבל מיקום. בדקו שהרשאת המיקום פתוחה.");syncCalSet();},{enableHighAccuracy:false,timeout:15000,maximumAge:6e5});};
  $("scAddBtn").onclick=()=>{$("scAddRow").hidden=false;$("scAddName").focus();};
  $("scAddSave").onclick=()=>{const n=$("scAddName").value.trim();if(!n){$("scAddName").focus();return;}
    getPos(g=>{calCfg.custom=(calCfg.custom||[]).concat({n,lat:g[0],lon:g[1]});calCfg.loc="c"+(calCfg.custom.length-1);saveCal();fillLocs();$("scAddRow").hidden=true;$("scAddName").value="";syncCalSet();renderSched();toast("\""+n+"\" נשמר");});};
  $("scDelBtn").onclick=()=>{const i=+String(calCfg.loc).slice(1);calCfg.custom.splice(i,1);calCfg.loc=0;saveCal();fillLocs();syncCalSet();renderSched();};
  const syncCalSet=()=>{$("scLoc").value=String(calCfg.loc);$("scDelBtn").hidden=!String(calCfg.loc).startsWith("c");$("scShowHol").checked=calCfg.hol;$("scShowZ").checked=calCfg.z;$("scLocNote").textContent=calCfg.loc==="gps"&&calCfg.gps?"לפי המיקום שנשמר בטלפון":"";};
  $("scSetBtn").onclick=()=>{const p=$("scSet");p.hidden=!p.hidden;syncCalSet();};
  $("scSetDone").onclick=()=>{$("scSet").hidden=true;$("scAddRow").hidden=true;};$("scSet").onsubmit=e=>e.preventDefault();
  $("scShowHol").onchange=e=>{calCfg.hol=e.target.checked;saveCal();renderSched();};
  $("scShowZ").onchange=e=>{calCfg.z=e.target.checked;saveCal();renderSched();};
  $("scLoc").onchange=e=>{const v=e.target.value;$("scAddRow").hidden=true;
    if(v!=="gps"){calCfg.loc=v.startsWith("c")?v:Number(v);saveCal();syncCalSet();renderSched();return;}
    getPos(g=>{calCfg.loc="gps";calCfg.gps=g;saveCal();syncCalSet();renderSched();toast("המיקום נשמר");});};
  /* ---------- Google Calendar: the unit's לו"ז copied into a calendar of its own in the commander's Google account ----------
     A second Firebase app signs in to Google only to get a Calendar token, so the app's own sign-in is never touched.
     The token lasts about an hour: while it's valid every change is copied on its own; after that one tap renews it. */
  const GC_SCOPE="https://www.googleapis.com/auth/calendar.app.created",GC_READ="https://www.googleapis.com/auth/calendar.readonly",GC_API="https://www.googleapis.com/calendar/v3";
  const gcLS={get:k=>{try{return localStorage.getItem(k);}catch(_){return null;}},set:(k,v)=>{try{v==null?localStorage.removeItem(k):localStorage.setItem(k,v);}catch(_){}}};
  let gcBusy=false,gcTimer=0,gcLastSig="";
  function gcAuth(){if(!window.firebase)return null;let a;try{a=firebase.app("gcal");}catch(_){a=firebase.initializeApp(FIREBASE_CONFIG,"gcal");}return a.auth();}
  function gcTok(read){try{const t=JSON.parse(gcLS.get("mp-gcal-tok")||"null");return t&&t.exp>Date.now()+60000&&(!read||t.r)?t.t:null;}catch(_){return null;}}
  function gcKeep(cred,read){if(cred&&cred.accessToken){gcLS.set("mp-gcal-tok",JSON.stringify({t:cred.accessToken,exp:Date.now()+55*60000,r:!!read}));if(!read)gcLS.set("mp-gcal-on","1");return true;}return false;}
  async function gcLogin(read){const a=gcAuth();if(!a)throw new Error("offline");const p=new firebase.auth.GoogleAuthProvider();p.addScope(GC_SCOPE);if(read)p.addScope(GC_READ);
    const em=auth&&auth.currentUser&&auth.currentUser.email;p.setCustomParameters(em?{login_hint:em,prompt:"consent"}:{prompt:"consent"});
    try{const r=await a.signInWithPopup(p);if(!gcKeep(r.credential,read))throw new Error("no-token");}
    catch(e){if(e&&(e.code==="auth/popup-blocked"||e.code==="auth/operation-not-supported-in-this-environment")){gcLS.set("mp-gcal-redir",read?"r":"1");await a.signInWithRedirect(p);return false;}throw e;}
    return true;}
  // back from the Google page (when the popup couldn't open)
  function gcRedirectBack(){const how=gcLS.get("mp-gcal-redir");if(how!=="1"&&how!=="r")return;gcLS.set("mp-gcal-redir",null);const a=gcAuth();if(!a)return;
    a.getRedirectResult().then(r=>{if(r&&gcKeep(r.credential,how==="r")){location.hash="sched";setTimeout(()=>how==="r"?gcPull():gcSync(true),800);}}).catch(e=>{console.warn("gcal redirect",e);gcStatus("err",gcErrText(e));});}
  async function gcFetch(path,opt={}){const t=gcTok(opt.read);if(!t)throw Object.assign(new Error("token"),{code:"token"});
    const r=await fetch(GC_API+path,Object.assign({},opt,{read:undefined,headers:Object.assign({Authorization:"Bearer "+t,"Content-Type":"application/json"},opt.headers||{})}));
    if(r.status===204)return null;const j=await r.json().catch(()=>({}));
    if(!r.ok){if(r.status===401)gcLS.set("mp-gcal-tok",null);const e=new Error((j.error&&j.error.message)||("http "+r.status));e.status=r.status;e.reason=j.error&&j.error.errors&&j.error.errors[0]&&j.error.errors[0].reason;throw e;}
    return j;}
  function gcErrText(e){const m=String((e&&(e.message||e.code))||e);
    if(e&&(e.reason==="accessNotConfigured"||/has not been used|is disabled/i.test(m)))return "שירות היומן של Google עוד לא מופעל בפרויקט. מנהל המערכת צריך להפעיל אותו פעם אחת (בהגדרות ← מפתח יש קישור).";
    if(e&&(e.code==="auth/popup-closed-by-user"||e.code==="auth/cancelled-popup-request"))return "החיבור ל-Google בוטל.";
    if(e&&e.code==="token")return "החיבור ל-Google פג. לחצו לסנכרון כדי להתחבר שוב.";
    if(e&&e.status===403)return "Google לא נתן הרשאה ליומן. נסו שוב, ואשרו את הגישה ליומן.";
    return "הסנכרון לא הצליח: "+m.slice(0,120);}
  const gcView=()=>{try{return curView();}catch(_){return "*";}};
  const gcName=()=>{const v=gcView(),u=v!=="*"&&unitById(v)?unitById(v):myUnit();return 'לו"ז · '+(u?lvText(LV[u.depth-1],u.path[LV[u.depth-1]],u.path):"המסגרת");};
  // what goes to Google: the unit's events from a month back to half a year ahead
  function gcEvents(){const a=key(new Date(Date.now()-30*864e5)),b=key(new Date(Date.now()+183*864e5));
    return unitEv().filter(x=>x.date&&(x.to||x.date)>=a&&x.date<=b&&x.title).slice(0,600);}
  const gcHex=s=>[...new TextEncoder().encode(String(s))].map(b=>b.toString(16).padStart(2,"0")).join("");
  const gcNext=k=>{const d=parseKey(k);d.setDate(d.getDate()+1);return key(d);};
  function gcBody(x){const TZ="Asia/Jerusalem",tm=v=>/^\d{1,2}:\d{2}$/.test(v||"")?v.padStart(5,"0"):"";
    const s=tm(x.start),e=tm(x.end),to=x.to||x.date,b={summary:String(x.title).slice(0,200),location:x.loc||"",
      description:[x.note||"",'נוסף מאפליקציית כוח האדם'+(x.addedByName?" · "+x.addedByName:"")].filter(Boolean).join("\n\n"),
      extendedProperties:{private:{mp:"1"}},reminders:{useDefault:false,overrides:[]}};
    if(!s||x.allDay){b.start={date:x.date};b.end={date:gcNext(to)};}
    else{let ed=to,et=e;if(!et){const [h,m]=s.split(":").map(Number);const t=h*60+m+60;et=t>=1440?"23:59":String(Math.floor(t/60)).padStart(2,"0")+":"+String(t%60).padStart(2,"0");}
      if(ed===x.date&&et<=s)ed=gcNext(x.date);b.start={dateTime:x.date+"T"+s+":00",timeZone:TZ};b.end={dateTime:ed+"T"+et+":00",timeZone:TZ};}
    b.extendedProperties.private.sig=gcHex(JSON.stringify([b.summary,b.location,b.description,b.start,b.end])).slice(0,200);return b;}
  async function gcCalendar(){const v=gcView(),k="mp-gcal-cal-"+v,name=gcName();let id=gcLS.get(k);
    if(id){try{await gcFetch("/calendars/"+encodeURIComponent(id));return id;}catch(e){if(e.status!==404&&e.status!==403&&e.status!==410)throw e;id=null;}}
    // look for one made before (another phone, cleared storage)
    try{let page="";do{const L=await gcFetch("/users/me/calendarList?maxResults=250"+(page?"&pageToken="+page:""));const f=(L.items||[]).find(c=>c.summary===name&&c.accessRole==="owner");if(f){id=f.id;break;}page=L.nextPageToken||"";}while(page);}catch(e){if(e.status!==403)throw e;}
    if(!id){const c=await gcFetch("/calendars",{method:"POST",body:JSON.stringify({summary:name,description:'הלו"ז מאפליקציית כוח האדם. מתעדכן מהאפליקציה; שינויים כאן לא חוזרים לאפליקציה.',timeZone:"Asia/Jerusalem"})});id=c.id;
      try{await gcFetch("/users/me/calendarList/"+encodeURIComponent(id),{method:"PATCH",body:JSON.stringify({colorId:"10"})});}catch(_){}}
    gcLS.set(k,id);return id;}
  async function gcSync(manual){
    if(gcBusy)return;if(!gcTok()){if(manual){try{if(!await gcLogin())return;}catch(e){gcStatus("err",gcErrText(e));return;}}else{gcStatus();return;}}
    gcBusy=true;gcStatus("busy");
    try{const cal=await gcCalendar(),E=gcEvents(),want=new Map();E.forEach(x=>want.set("mp"+gcHex(x.id),gcBody(x)));
      const have=new Map();let page="";
      do{const L=await gcFetch("/calendars/"+encodeURIComponent(cal)+"/events?maxResults=2500&showDeleted=false&privateExtendedProperty=mp%3D1"+(page?"&pageToken="+page:""));(L.items||[]).forEach(e=>have.set(e.id,e));page=L.nextPageToken||"";}while(page);
      const jobs=[];let add=0,upd=0,del=0;
      want.forEach((b,id)=>{const h=have.get(id);if(!h){add++;jobs.push(()=>gcFetch("/calendars/"+encodeURIComponent(cal)+"/events",{method:"POST",body:JSON.stringify(Object.assign({id},b))}).catch(e=>{if(e.status===409)return gcFetch("/calendars/"+encodeURIComponent(cal)+"/events/"+id,{method:"PUT",body:JSON.stringify(b)});throw e;}));}
        else if(((h.extendedProperties||{}).private||{}).sig!==b.extendedProperties.private.sig){upd++;jobs.push(()=>gcFetch("/calendars/"+encodeURIComponent(cal)+"/events/"+id,{method:"PUT",body:JSON.stringify(b)}));}});
      const lo=key(new Date(Date.now()-30*864e5));
      have.forEach((h,id)=>{if(want.has(id))return;const d=(h.start&&(h.start.date||String(h.start.dateTime||"").slice(0,10)))||"";if(d&&d<lo)return;del++;jobs.push(()=>gcFetch("/calendars/"+encodeURIComponent(cal)+"/events/"+id,{method:"DELETE"}).catch(e=>{if(e.status!==404&&e.status!==410)throw e;}));});
      // a few at a time (Google limits bursts)
      let i=0;const run=async()=>{while(i<jobs.length){const j=jobs[i++];await j();}};await Promise.all([run(),run(),run(),run()]);
      gcLS.set("mp-gcal-at",String(Date.now()));gcLS.set("mp-gcal-on","1");gcLastSig=gcSigNow();
      gcStatus("ok",add+upd+del?"עודכנו "+(add+upd+del)+" אירועים ביומן":"");
      if(manual)toast(add+upd+del?'הלו"ז סונכרן ליומן Google':"היומן כבר מעודכן");
    }catch(e){console.warn("gcal",e);gcStatus("err",gcErrText(e));}
    finally{gcBusy=false;}}
  const gcSigNow=()=>gcView()+"|"+gcEvents().map(x=>[x.id,x.title,x.date,x.to,x.start,x.end,x.allDay?1:0,x.loc,x.note].join("\u0001")).join("\u0002");
  // a change in the לו"ז: copy it on its own while the Google sign-in is still valid
  function gcAuto(){if(gcLS.get("mp-gcal-on")!=="1"||previewing())return;clearTimeout(gcTimer);
    gcTimer=setTimeout(()=>{if(!gcTok()){gcStatus();return;}const s=gcSigNow();if(s===gcLastSig&&gcLS.get("mp-gcal-at"))return;gcSync(false);},4000);}
  function gcStatus(st,msg){const b=$("gcalBtn"),t=$("gcalSt");if(!b||!t)return;const on=gcLS.get("mp-gcal-on")==="1",at=+gcLS.get("mp-gcal-at")||0,tok=!!gcTok();
    b.disabled=st==="busy";b.classList.toggle("on",on&&tok&&st!=="err");
    {const p=$("gcalPull");if(p&&!p.querySelector(".ico")){p.textContent="";p.append(icon("calIn"),el("span","","ייבוא מיומן Google"));}}
    b.textContent="";b.append(icon("calOut"),el("span","",st==="busy"?"מסנכרן…":on&&!tok?"חיבור מחדש וייצוא":"ייצוא ליומן Google"));
    const ago=at?(()=>{const m=Math.round((Date.now()-at)/60000);return m<1?"עכשיו":m<60?"לפני "+m+" ד׳":m<1440?"לפני "+Math.round(m/60)+" ש׳":"ב-"+fmtG(key(new Date(at))).slice(0,-5);})():"";
    t.className="gcalst"+(st==="err"?" err":"");
    t.textContent=st==="err"?msg:st==="busy"?"":on?(at?"סונכרן "+ago+". ":"")+(tok?"שינויים בלו\"ז מועתקים ליומן אוטומטית.":"החיבור ל-Google פג (כל שעה). לחיצה אחת מחדשת ומעדכנת את היומן.")+(msg?" "+msg+".":""):
      'יוצר ביומן Google שלך יומן בשם "'+gcName()+'" ומעתיק אליו את כל האירועים. היומן מתעדכן מהאפליקציה.';}
  /* pull events from the commander's own Google calendars into the unit's לו"ז (he picks the calendar, the dates and the events) */
  const gcLocal=iso=>{const d=new Date(iso),f=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jerusalem",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(d),g=t=>(f.find(x=>x.type===t)||{}).value||"";
    return {date:g("year")+"-"+g("month")+"-"+g("day"),time:g("hour")+":"+g("minute")};};
  const gcPrev=k=>{const d=parseKey(k);d.setDate(d.getDate()-1);return key(d);};
  function gcToApp(e){const t=String(e.summary||"").trim()||"(ללא כותרת)";
    if(e.start&&e.start.date){const to=e.end&&e.end.date?gcPrev(e.end.date):e.start.date;return {title:t,date:e.start.date,to:to<e.start.date?e.start.date:to,start:"",end:""};}
    const a=gcLocal(e.start.dateTime),b=e.end&&e.end.dateTime?gcLocal(e.end.dateTime):a;
    return {title:t,date:a.date,to:b.date<a.date?a.date:b.date,start:a.time,end:b.date===a.date&&b.time===a.time?"":b.time};}
  async function gcPull(){
    if(!gcTok(true)){try{if(!await gcLogin(true))return;}catch(e){toast(gcErrText(e));return;}}
    const unit=writeUnit();if(!unit){toast("אין מסגרת פתוחה.");return;}
    const b=sheet("ייבוא מיומן Google");b.append(el("div","mini","טוען את היומנים…"));
    let cals=[];
    try{let page="";do{const L=await gcFetch("/users/me/calendarList?maxResults=250&minAccessRole=reader"+(page?"&pageToken="+page:""),{read:true});cals=cals.concat(L.items||[]);page=L.nextPageToken||"";}while(page);}
    catch(e){b.textContent="";b.append(el("p","err",gcErrText(e)));return;}
    // not the calendars this app writes to (that would bring the לו"ז back in twice)
    cals=cals.filter(c=>!/אפליקציית כוח האדם/.test(c.description||"")).sort((a,c)=>(c.primary?1:0)-(a.primary?1:0));
    b.textContent="";
    b.append(el("div","mini",'בוחרים יומן וטווח תאריכים, מסמנים את האירועים ומוסיפים אותם ללו"ז של '+gcName().replace(/^לו"ז · /,"")+". אירוע שכבר יובא לא יתווסף פעמיים."));
    const cs=el("select");cals.forEach(c=>{const o=el("option",null,(c.primary?"היומן הראשי":c.summaryOverride||c.summary||c.id));o.value=c.id;cs.append(o);});
    const lc=el("label","f","יומן");lc.append(cs);b.append(lc);
    // a company calendar that isn't in his list: paste its link or ID (shared with him, or public)
    {const o=el("option",null,"יומן אחר (הדבקת קישור / מזהה)…");o.value="__other";cs.append(o);}
    const oth=el("input");oth.type="text";oth.dir="ltr";oth.placeholder="קישור ליומן או מזהה, למשל ...@group.calendar.google.com";const lo=el("label","f","קישור או מזהה של היומן");lo.append(oth);lo.hidden=true;b.append(lo);
    const calId=()=>{if(cs.value!=="__other")return cs.value;let v=oth.value.trim();if(!v)return "";
      try{const u=new URL(v);const src=u.searchParams.get("src");if(src)return src;const cid=u.searchParams.get("cid");if(cid){try{const d=atob(cid.replace(/-/g,"+").replace(/_/g,"/"));if(/@/.test(d))return d;}catch(_){}return cid;}
        const m=u.pathname.match(/\/calendar\/(?:ical|embed)\/([^/]+)/);if(m)return decodeURIComponent(m[1]);}catch(_){}
      return v;};
    const last=gcLS.get("mp-gcal-pullcal");if(last&&(cals.some(c=>c.id===last)||last==="__other"))cs.value=last;oth.value=gcLS.get("mp-gcal-pullother")||"";oth.oninput=()=>gcLS.set("mp-gcal-pullother",oth.value.trim());
    const r2=el("div","row2"),fa=el("input"),ta=el("input");fa.type=ta.type="date";fa.value=todayKey();{const d=new Date();d.setDate(d.getDate()+30);ta.value=key(d);}
    const l1=el("label","f","מתאריך"),l2=el("label","f","עד תאריך");l1.append(fa);l2.append(ta);r2.append(l1,l2);b.append(r2);
    const list=el("div","gclist"),err=el("p","err");err.hidden=true;const go=el("button","primary",'הוספה ללו"ז');go.type="button";go.disabled=true;
    b.append(list,err,go);
    let items=[];
    const draw=()=>{list.textContent="";
      if(!items.length){list.append(el("div","mini","אין אירועים ביומן הזה בתאריכים האלה."));go.disabled=true;go.textContent='הוספה ללו"ז';return;}
      const all=el("button","linkbtn",items.every(x=>x.on||x.dup)?"ביטול הסימון":"סימון הכול");all.type="button";all.onclick=()=>{const v=!items.every(x=>x.on||x.dup);items.forEach(x=>{if(!x.dup)x.on=v;});draw();};list.append(all);
      items.forEach(x=>{const r=el("label","gcrow"+(x.dup?" dup":"")),cb=el("input");cb.type="checkbox";cb.checked=x.on;cb.disabled=x.dup;cb.onchange=()=>{x.on=cb.checked;draw();};
        const t=el("div");t.append(el("b",null,x.a.title),el("span","mini",fmtG(x.a.date).slice(0,-5)+(x.a.to!==x.a.date?" – "+fmtG(x.a.to).slice(0,-5):"")+(x.a.start?" · "+ltr(x.a.start+(x.a.end?"–"+x.a.end:"")):" · כל היום")+(x.dup?" · כבר בלו\"ז":"")));
        r.append(cb,t);list.append(r);});
      const n=items.filter(x=>x.on&&!x.dup).length;go.disabled=!n;go.textContent=n?"הוספת "+n+' אירועים ללו"ז':'הוספה ללו"ז';};
    const load=async()=>{list.textContent="";list.append(el("div","mini","טוען אירועים…"));go.disabled=true;err.hidden=true;
      if(!fa.value||!ta.value||ta.value<fa.value){list.textContent="";list.append(el("div","mini","בחרו טווח תאריכים תקין."));return;}
      lo.hidden=cs.value!=="__other";const CID=calId();if(!CID){list.textContent="";list.append(el("div","mini","מדביקים למעלה את הקישור ליומן הפלוגתי (מ\"הגדרות ושיתוף\" של היומן ב-Google) או את המזהה שלו."));return;}
      gcLS.set("mp-gcal-pullcal",cs.value);
      const tz=v=>new Date(parseKey(v).getTime()).toISOString();
      try{let page="",E=[];do{const L=await gcFetch("/calendars/"+encodeURIComponent(CID)+"/events?singleEvents=true&orderBy=startTime&maxResults=500&timeMin="+encodeURIComponent(tz(fa.value))+"&timeMax="+encodeURIComponent(tz(gcNext(ta.value)))+(page?"&pageToken="+page:""),{read:true});E=E.concat(L.items||[]);page=L.nextPageToken||"";}while(page&&E.length<1000);
        const have=new Set(unitEv().map(x=>x.gcalId).filter(Boolean)),same=new Set(unitEv().map(x=>x.date+"|"+(x.start||"")+"|"+(x.title||"").trim()));
        items=E.filter(e=>e.status!=="cancelled"&&e.start&&(e.start.date||e.start.dateTime)).map(e=>{const a=gcToApp(e),dup=have.has(e.id)||same.has(a.date+"|"+a.start+"|"+a.title);return {e,a,dup,on:!dup};});
        draw();}
      catch(e){list.textContent="";err.hidden=false;err.textContent=gcErrText(e);}};
    cs.onchange=load;fa.onchange=load;ta.onchange=load;oth.onchange=load;
    go.onclick=async()=>{const sel=items.filter(x=>x.on&&!x.dup);if(!sel.length)return;go.disabled=true;go.textContent="מוסיף…";const now=Date.now();
      const res=await Promise.all(sel.map((x,i)=>write("events/"+newId(),{kind:"unit",soldierId:"",unit,title:x.a.title.slice(0,80),date:x.a.date,to:x.a.to,start:x.a.start,end:x.a.end,time:x.a.start,color:EV_COLORS[0],
        note:String(x.e.description||"").replace(/<[^>]+>/g," ").replace(/\s+/g," ").trim().slice(0,200),loc:String(x.e.location||"").slice(0,100),src:"gcal",gcalId:x.e.id,addedBy:uid,addedByName:(me&&me.name)||"",at:now+i})));
      const n=res.filter(Boolean).length;closeSheet();toast(n?"נוספו "+n+' אירועים ללו"ז':"ההוספה לא הצליחה");};
    load();}
  function renderSched(){
    if($("v-sched").hidden)return;
    try{gcStatus();if(gcLS.get("mp-gcal-on")==="1"&&gcTok()&&gcSigNow()!==gcLastSig)gcAuto();}catch(_){}
    const first=new Date(scY,scM,1),last=new Date(scY,scM+1,0);
    $("scG").textContent=GM[scM]+" "+scY;
    const h1=heb(first),h2=heb(last);
    $("scH").textContent=h1?(h1.month===h2.month?h1.month:h1.month+" – "+h2.month)+" "+gem(h2.year%1000):"";
    const k0=key(first),k1=key(last),inM=x=>x.date&&x.date<=k1&&(x.to||x.date)>=k0;
    const U=unitEv().filter(inM),A=absEv().filter(inM);
    const g=$("scGrid");g.textContent="";DOW.forEach(d=>g.append(el("div","dow",d)));
    for(let i=0;i<first.getDay();i++)g.append(el("div","day out"));
    const tk=key(new Date());
    for(let d=1;d<=last.getDate();d++){
      const dt=new Date(scY,scM,d),k=key(dt);
      const HL=calCfg.hol?holidays(dt).filter(x=>x.n!=="ראש חודש"):[];
      const b=el("button","day"+(k===tk?" today":"")+(k===scSel?" sel":"")+(HL.some(x=>x.yt)?" holy":""));b.type="button";
      const hh=heb(dt),top=el("div");top.append(el("span","gd",d));
      const dots=el("div","dots");
      U.filter(x=>onDay(x,k)).slice(0,4).forEach(x=>{const s=el("span","dot");s.style.background=x.color||EV_COLORS[0];dots.append(s);});
      if(A.some(x=>onDay(x,k)))dots.append(el("span","dot ab"));
      b.append(top,el("div","hd",hh?gem(hh.day):""));if(HL.length)b.append(el("div","hol",HL[0].n.replace(/ – נר .*/,"").replace(/^צום /,"").replace("עשרה בטבת","י׳ בטבת")));b.append(dots);
      b.setAttribute("aria-label",d+" "+GM[scM]+(hh?", "+hebFull(dt):""));
      b.onclick=()=>{scSel=k;g.querySelectorAll(".day.sel").forEach(x=>x.classList.remove("sel"));b.classList.add("sel");renderSchedDay();};g.append(b);
    }
    renderSchedDay();
  }
  // the selected day's details (tapping a day redraws only this part)
  function renderSchedDay(){
    const U=unitEv(),A=absEv();
    const first=new Date(scY,scM,1);
    const sd=parseKey(scSel);
    $("scDayHead").textContent="יום "+DOWL[sd.getDay()]+", "+fmtG(scSel)+(hParts?" · "+hebFull(sd):"");
    const ul=$("scDay");ul.textContent="";
    {const zc=zCard(scSel);if(zc)ul.append(zc);}
    const all=U.filter(x=>onDay(x,scSel)).sort((a,b)=>(a.start||"").localeCompare(b.start||""));
    const P=all.filter(x=>x.src==="paste"&&x.start);
    const list=all.filter(x=>!P.includes(x));
    if(P.length){ul.append(el("li","schead","לו\"ז יומי"));ul.append(nowCard(P,scSel));
      if(scAll)P.forEach(x=>ul.append(evRow(x,true)));}
    ul.append(el("li","schead","אירועים"));
    list.forEach(x=>ul.append(evRow(x)));
    const ab=A.filter(x=>onDay(x,scSel));
    if(ab.length){const li=el("li","evrow abs");li.style.setProperty("--ec","var(--muted)");const info=el("div","info");
      info.append(el("div","n1",ab.length+" היעדרויות ותורנויות"),el("div","n3",ab.slice(0,4).map(x=>x.title).join(" · ")+(ab.length>4?" …":"")));
      li.append(el("span","evbar"),info);li.classList.add("tap");li.onclick=()=>{abDay=scSel;location.hash="absent";};ul.append(li);}
    if(!list.length&&!ab.length)ul.append(el("li","mini","אין אירועים ביום הזה."));
    $("scCount").textContent=U.filter(x=>x.date&&x.date.slice(0,7)===key(first).slice(0,7)).length||"";
  }
  // tapping shows who added it
  function whoToggle(node,x){const w=el("div","n3 whoadd","נוסף ע\"י "+(x.addedByName||"לא ידוע")+(x.at?" · "+fmtG(key(new Date(x.at))):"")+(x.editedAt?" · נערך ע\"י "+(x.editedByName||"?")+" · "+fmtG(key(new Date(x.editedAt))):""));w.hidden=true;node.append(w);
    node.classList.add("tap");node.addEventListener("click",e=>{if(e.target.closest("button"))return;w.hidden=!w.hidden;});}
  function evRow(x,paste){
    if(paste){const li=el("li","evrow sprow");li.style.setProperty("--ec",x.color||EV_COLORS[0]);
      const info=el("div","info"),n1=el("div","n1");n1.append(el("span","sptm",x.start+(x.end?"–"+x.end:"")),el("span",null,x.title));info.append(n1);
      if(x.loc)info.append(locLine(x.loc));if(x.note)info.append(el("div","n3",x.note));whoToggle(info,x);
      li.append(el("span","evbar"),info,evActs(x));return li;}
    const li=el("li","evrow sprow");li.style.setProperty("--ec",x.color||EV_COLORS[0]);
    const info=el("div","info"),n1=el("div","n1");n1.append(el("span","sptm"+(x.start?"":" allday"),x.start?x.start+(x.end?"–"+x.end:""):"כל היום"),el("span",null,x.title));info.append(n1);
    if(x.to&&x.to!==x.date)info.append(el("div","n3","עד "+ltr(fmtG(x.to))));
    if(x.loc)info.append(locLine(x.loc));if(x.note)info.append(el("div","n3",x.note));whoToggle(info,x);
    li.append(el("span","evbar"),info,evActs(x));return li;
  }
  // "📍 place" — inside the base it's just text; a tap offers Waze / Google Maps for real addresses
  function locLine(t){const d=el("div","n3 evloc");d.append("📍 "+t);
    const m=el("a","evmap","ניווט");m.href="https://waze.com/ul?q="+encodeURIComponent(t);m.target="_blank";m.rel="noopener";m.onclick=e=>e.stopPropagation();
    d.append(" ",m);return d;}
  function evActs(x){const w=el("div","evacts");const e=el("button","linkbtn","עריכה");e.type="button";e.onclick=ev=>{ev.stopPropagation();editSE(x);};
    w.append(e,delBtn(()=>remove("events/"+x.id)));return w;}

  /* --- absences --- */
  let abDay=key(today),abType=null,abCfgDoc=null;
  const cfgId=()=>{const id=curView();return "abscfg-"+(id!=="*"?id:(me&&me.unitId)||"all");};
  function cfgOf(t){const c=(abCfgDoc&&abCfgDoc.types&&abCfgDoc.types[t])||AB_DEF[t]||{allDay:true};return c;}
  function loadCfg(){abCfgDoc=events.find(x=>x.id===cfgId())||null;}
  // the built-in reasons plus the ones this unit added (shared with everyone in the unit)
  const allAbTypes=()=>[...AB_TYPES,...((abCfgDoc&&abCfgDoc.extra)||[]).filter(t=>!AB_TYPES.includes(t))];
  async function saveCfgDoc(upd){
    const unit=writeUnit();if(!unit){toast("אין מסגרת פתוחה");return false;}
    const base=abCfgDoc?{types:abCfgDoc.types||{},extra:abCfgDoc.extra||[]}:{types:{},extra:[]};
    const d=Object.assign({kind:"cfg",soldierId:"",unit,date:"",by:uid},base,upd,{at:Date.now()});
    const ok=await write("events/"+cfgId(),d,"abErr");if(ok)abCfgDoc=Object.assign({id:cfgId()},d);return ok;
  }
  function renderTypes(){
    const box=$("abTypes");box.textContent="";
    [...allAbTypes(),"אחר"].forEach(t=>{const b=el("button","chipbtn"+(t===abType?" on":""),t==="אחר"?"✎ אחר":t);b.type="button";
      b.setAttribute("role","radio");b.setAttribute("aria-checked",String(t===abType));
      b.onclick=()=>{abType=t;renderTypes();applyCfg();};box.append(b);});
    // "+" adds a new reason for the whole unit
    const add=el("button","chipbtn addtype","+ סיבה חדשה");add.type="button";
    add.onclick=()=>{add.hidden=true;const w=el("div","addtypew");const i=el("input");i.type="text";i.maxLength=24;i.placeholder="שם הסיבה, למשל: קורס";
      const ok=el("button","primary sm","הוספה");ok.type="button";const no=el("button","ghost sm","ביטול");no.type="button";
      no.onclick=()=>renderTypes();
      const go=async()=>{const t=i.value.trim();if(!t){i.focus();return;}
        if(allAbTypes().includes(t)||t==="אחר"){abType=t;renderTypes();applyCfg();return;}
        ok.disabled=true;const done=await saveCfgDoc({extra:[...((abCfgDoc&&abCfgDoc.extra)||[]),t]});ok.disabled=false;
        if(done){abType=t;renderTypes();applyCfg();toast('"'+t+'" נוספה לכל המסגרת');}};
      ok.onclick=go;i.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();go();}};
      w.append(i,ok,no);box.append(w);i.focus();};
    box.append(add);
    $("abOtherWrap").hidden=abType!=="אחר";
  }
  function applyCfg(){
    const c=(!abType||abType==="אחר")?{allDay:true}:cfgOf(abType);
    $("abAllDay").checked=!!c.allDay;$("abStart").value=c.start||"";$("abEnd").value=c.end||"";$("abTimes").hidden=!!c.allDay;
    setDays(c.days||1);
    if(abType==="אחר")$("abOther").focus();
  }
  // "Enter" on the keyboard in the reason box only closes the keyboard, it doesn't save yet
  $("abOther").onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();e.target.blur();}};
  $("abAllDay").onchange=()=>{$("abTimes").hidden=$("abAllDay").checked;};
  /* number of days <-> end date */
  function setDays(n){n=Math.max(1,Math.min(90,parseInt(n,10)||1));$("abDays").value=n;
    const f=$("abFrom").value;if(f){const d=parseKey(f);$("abTo").value=n>1?key(new Date(d.getFullYear(),d.getMonth(),d.getDate()+n-1)):"";}
    $("abDayChips").querySelectorAll("button").forEach(b=>b.classList.toggle("on",+b.dataset.n===n));}
  function syncDays(){const f=$("abFrom").value,t=$("abTo").value;const n=f&&t&&t>=f?daysOf(f,t).length:1;$("abDays").value=n;
    $("abDayChips").querySelectorAll("button").forEach(b=>b.classList.toggle("on",+b.dataset.n===n));}
  [1,2,3,4,7,14].forEach(n=>{const b=el("button","chipbtn sm",n===1?"יום אחד":n===7?"שבוע":n===14?"שבועיים":n+" ימים");b.type="button";b.dataset.n=n;b.onclick=()=>setDays(n);$("abDayChips").append(b);});
  $("abDays").oninput=()=>setDays($("abDays").value);
  $("abDaysMinus").onclick=()=>setDays((+$("abDays").value||1)-1);
  $("abDaysPlus").onclick=()=>setDays((+$("abDays").value||1)+1);
  $("abFrom").onchange=()=>setDays($("abDays").value);
  $("abTo").onchange=syncDays;
  $("openAB").onclick=()=>{
    const sel=$("abSoldier");sel.textContent="";const o0=el("option",null,"בחרו חייל");o0.value="";sel.append(o0);
    vis(soldiers).slice().sort((a,b)=>(a.name||"").localeCompare(b.name||"","he")).forEach(s=>{const o=el("option",null,s.name+(s.squad?" · כיתה "+s.squad:""));o.value=s.id;sel.append(o);});
    loadCfg();abType=null;$("abOther").value="";$("formAB").hidden=false;$("openAB").hidden=true;$("abCfg").hidden=true;$("abFrom").value=abDay;$("abTo").value="";showErr("abErr","");renderTypes();applyCfg();
  };
  const resetAB=()=>{$("formAB").reset();$("formAB").hidden=true;$("openAB").hidden=false;};
  $("cancelAB").onclick=resetAB;
  $("formAB").onsubmit=async e=>{
    e.preventDefault();
    const s=soldierById($("abSoldier").value);if(!s)return showErr("abErr","בחרו חייל.");
    if(!abType)return showErr("abErr","בחרו את סוג ההיעדרות.");
    const type=abType==="אחר"?$("abOther").value.trim():abType;if(!type){$("abOther").focus();return showErr("abErr","כתבו מה הסיבה בשדה \"פירוט\".");}
    const date=$("abFrom").value,to=$("abTo").value||date;if(to<date)return showErr("abErr","תאריך הסיום מוקדם מההתחלה.");
    const nowHM=()=>{const d=new Date();return String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");};
    const allDay=$("abAllDay").checked,start=allDay?"":($("abStart").value||nowHM()),end=allDay?"":$("abEnd").value;
    if(!allDay&&!end)return showErr("abErr","מלאו עד איזו שעה, או סמנו כל היום.");
    const title=type+(allDay?"":" "+tr(start,end));
    const btn=$("abSave");
    // same soldier, same reason, dates touching or overlapping: stretch the one that exists instead of adding a twin
    if(allDay){const nx=k=>{const d=parseKey(k);d.setDate(d.getDate()+1);return key(d);};
      const tw=vis(events).filter(x=>x.kind==="abs"&&x.soldierId===s.id&&x.absType===type&&(x.allDay||!x.start)&&x.date&&x.date<=nx(to)&&nx(x.to||x.date)>=date);
      if(tw.length){btn.disabled=true;
        const nd=[date,...tw.map(x=>x.date)].sort()[0],nt=[to,...tw.map(x=>x.to||x.date)].sort().pop();
        const ok=await patch("events/"+tw[0].id,{date:nd,to:nt});
        for(const x of tw.slice(1))await remove("events/"+x.id);
        btn.disabled=false;if(ok){abDay=date;resetAB();renderAbsent();toast(s.name+' כבר היה ב"'+type+'", עודכנו התאריכים');}
        return;}}
    btn.disabled=true;
    const ok=await write("events/"+newId(),{kind:"abs",soldierId:s.id,unit:s.unit,absType:type,title,date,to,allDay,start,end,time:start,note:$("abNote").value.trim(),addedBy:uid,addedByName:(me&&me.name)||"",at:Date.now()},"abErr");
    btn.disabled=false;if(ok){abDay=date;resetAB();renderAbsent();toast("נוספה היעדרות: "+type);}
  };
  $("abPrev").onclick=()=>{const d=parseKey(abDay);abDay=key(new Date(d.getFullYear(),d.getMonth(),d.getDate()-1));renderAbsent();};
  $("abNext").onclick=()=>{const d=parseKey(abDay);abDay=key(new Date(d.getFullYear(),d.getMonth(),d.getDate()+1));renderAbsent();};
  // settings
  $("abCfgBtn").onclick=()=>{const p=$("abCfg");if(!p.hidden){p.hidden=true;return;}loadCfg();renderCfg();p.hidden=false;resetAB();showErr("abCfgErr","");};
  $("abCfgClose").onclick=()=>{$("abCfg").hidden=true;};
  function renderCfg(){
    const box=$("abCfgList");box.textContent="";
    allAbTypes().forEach((t,i)=>{const c=cfgOf(t);
      const r=el("div","cfgrow");r.append(el("b",null,t));
      if(!AB_TYPES.includes(t)){const x=el("button","linkbtn muted","הסרה");x.type="button";x.onclick=async()=>{
        if(!x.dataset.arm){x.dataset.arm="1";x.textContent="להסיר?";setTimeout(()=>{delete x.dataset.arm;x.textContent="הסרה";},2500);return;}
        const types=Object.assign({},(abCfgDoc&&abCfgDoc.types)||{});delete types[t];
        if(await saveCfgDoc({extra:((abCfgDoc&&abCfgDoc.extra)||[]).filter(z=>z!==t),types})){if(abType===t)abType=null;renderCfg();toast('"'+t+'" הוסרה');}};r.append(x);}
      const lab=el("label","allday");const cb=el("input");cb.type="checkbox";cb.id="cfa"+i;cb.checked=!!c.allDay;lab.append(cb," כל היום");
      const st=el("input");st.type="time";st.id="cfs"+i;st.value=c.start||"";
      const en=el("input");en.type="time";en.id="cfe"+i;en.value=c.end||"";
      const tm=el("div","cfgtimes");tm.append(st,el("span","mini","עד"),en);tm.hidden=cb.checked;
      const dw=el("label","cfgdays");const dn=el("input");dn.type="number";dn.min="1";dn.max="90";dn.id="cfd"+i;dn.value=c.days||1;dn.inputMode="numeric";dw.append("מספר ימים ",dn);
      cb.onchange=()=>{tm.hidden=cb.checked;};
      r.append(lab,dw,tm);box.append(r);});
  }
  $("abCfgSave").onclick=async()=>{
    const types={},T=allAbTypes();
    for(let i=0;i<T.length;i++){const a=$("cfa"+i).checked,st=$("cfs"+i).value,en=$("cfe"+i).value,dy=Math.max(1,Math.min(90,parseInt($("cfd"+i).value,10)||1));
      if(!a&&(!st||!en))return showErr("abCfgErr","ב"+T[i]+": מלאו שעות או סמנו כל היום.");
      types[T[i]]=a?{allDay:true,days:dy}:{allDay:false,start:st,end:en,days:dy};}
    const ok=await saveCfgDoc({types});
    if(ok){$("abCfg").hidden=true;toast("ההגדרות נשמרו");}
  };
  function absStatus(x,k){
    if(k!==key(new Date()))return "";
    if(x.allDay)return "now";
    const n=new Date().getHours()*60+new Date().getMinutes(),a=hm(x.start),b=hm(x.end);
    const multi=x.to&&x.to!==x.date;
    if(a==null||b==null)return "";
    if(b>a){if(n<a)return "later";if(n>=b&&!multi)return "done";return "now";}
    return (n>=a||n<b)?"now":"later";
  }
  function renderAbsent(){
    loadCfg();
    if($("v-absent").hidden)return;
    const d=parseKey(abDay);
    $("abDayG").textContent=(abDay===key(new Date())?"היום · ":"")+"יום "+DOWL[d.getDay()]+", "+fmtG(abDay);
    $("abDayH").textContent=hParts?hebFull(d):"";
    const ul=$("abList");ul.textContent="";
    const rows=absEv().filter(x=>onDay(x,abDay)).map(x=>({x,s:soldiers.find(z=>z.id===x.soldierId)}));
    vis(requests).filter(r=>r.status==="approved"&&r.from&&r.from<=abDay&&(r.to||r.from)>=abDay).forEach(r=>{
      rows.push({x:{id:"rq-"+r.id,absType:'בקש"צ',allDay:true,date:r.from,to:r.to||r.from,note:r.reason,req:true,r,ret:r.returnedAt&&(r.to||r.from)===abDay?(r.toTime||""):null},s:soldiers.find(z=>z.id===r.soldierId)});});
    const ord={now:0,later:1,"":2,done:3};
    rows.sort((a,b)=>(ord[absStatus(a.x,abDay)]-ord[absStatus(b.x,abDay)])||((a.x.start||"").localeCompare(b.x.start||""))||((a.s&&a.s.name)||"").localeCompare((b.s&&b.s.name)||"","he"));
    rows.forEach(({x,s})=>{
      const st=x.ret!=null?"done":absStatus(x,abDay);
      const li=el("li","abrow"+(st?" st-"+st:""));li.dataset.fid=x.id;
      const tag=el("span","abtag",x.absType||x.type||"היעדרות");tag.dataset.t=x.req?"req":(AB_TYPES.indexOf(x.absType)>=0?String(AB_TYPES.indexOf(x.absType)):(allAbTypes().includes(x.absType)?"x":"o"));
      const info=el("div","info");
      {const n1=el("div","n1");n1.append(s?sLink(s.name,s.id):"חייל שנמחק");info.append(n1);}
      const ad=x.allDay||!x.start;// no hours = the whole day
      const when=ad?(x.to&&x.to!==x.date?dr(x.date,x.to):"כל היום"):(tr(x.start,x.end)+(x.to&&x.to!==x.date?" · עד "+ltr(fmtG(x.to)):""));
      info.append(el("div","n3",when+(durText(x)&&!ad?" · "+durText(x):"")+(ad&&x.to&&x.to!==x.date?" · "+daysOf(x.date,x.to).length+" ימים":"")));
      if(x.note)info.append(el("div","n3",x.note));
      if(x.ret!=null)info.append(el("div","n3 retd","↩ חזר לנוכחות"+(x.ret?" ב-\u2066"+x.ret+"\u2069":"")));
      if(x.req&&abDay===todayKey()&&reqOutNow(x.r))info.append(retBtn(x.r,"requests"));
      const stTxt={now:"כעת",later:"מ-"+ltr(x.start||""),done:"הסתיים"}[st];
      const right=el("div","abside");right.append(tag);if(stTxt)right.append(el("span","abst",stTxt));
      li.append(right,info);
      if(!x.req){const ac=el("div","abacts");ac.append(edBtn(()=>abEdit(x)),delBtn(()=>remove("events/"+x.id)));li.append(ac);}
      ul.append(li);
    });
    $("abEmpty").hidden=rows.length>0;
    $("abCount").textContent=rows.length||"";
  }

  const swept=new Set();
  let pasteFixed=false;
  function fixOldPaste(){
    if(pasteFixed||!events.length)return;pasteFixed=true;
    const G={};unitEv().filter(x=>!x.src&&x.start&&x.addedBy===uid&&x.date&&(x.to||x.date)===x.date&&x.at).forEach(x=>{(G[x.date]=G[x.date]||[]).push(x);});
    Object.values(G).forEach(L=>{L.sort((a,b)=>a.at-b.at);
      let grp=[];const flush=()=>{if(grp.length>=3){const S=grp.slice().sort((a,b)=>a.start.localeCompare(b.start));
          S.forEach((x,i)=>{const n=S[i+1],upd={src:"paste"};if(x.end&&n&&x.end===n.start)upd.end="";patch("events/"+x.id,upd);});}grp=[];};
      L.forEach(x=>{if(grp.length&&x.at-grp[grp.length-1].at>50)flush();grp.push(x);});flush();});
  }
  // the same item (same type + same number) entered twice is one item: merge into one record
  const wDedupDone=new Set();
  // two guns of one type on a soldier: keep one (the newest entered is suggested), credit the rest
  // two night-vision devices (אמר"ל) on one soldier: ask, on his page, whether it's real; "yes" silences it until the items change
  const monoOf=sid=>weapons.filter(w=>w.owner===sid&&weaponKind(w.type)==="mono");
  const monoSig=L=>L.map(w=>w.id).sort().join(",");
  const monoAsk=so=>{const L=monoOf(so.id);return L.length>1&&so.monoOk!==monoSig(L)?L:null;};
  function monoWarn(s){const t=$("t-tzalam");if(!t)return;let w=$("dMonoWarn");
    if(!w){w=el("div","monowarn");w.id="dMonoWarn";t.querySelector("h2").after(w);}
    const L=monoAsk(s);w.hidden=!L;w.textContent="";if(!L)return;
    w.append(el("b",null,"חתום על "+L.length+' אמר"לים: '+L.map(g=>wType(g.type)+(g.num?" "+g.num:"")).join(", ")),el("div","mini","באמת שניהם, או שאחד מהם בטעות?"));
    const r=el("div","row2"),y=el("button","ghost sm","באמת שניהם"),n=el("button","primary sm","בטעות, לזכות אחד");y.type=n.type="button";
    y.onclick=async()=>{y.disabled=true;if(await patch("soldiers/"+s.id,{monoOk:monoSig(L)})){s.monoOk=monoSig(L);monoWarn(s);toast("סומן: חתום על שניהם");}else y.disabled=false;};
    n.onclick=()=>keepOneGun(s,L);r.append(n,y);w.append(r);}
  function keepOneGun(so,L){const b=sheet("מה נשאר אצל "+cleanName(so.name)+"?");
    b.append(el("div","mini","מה שלא נבחר מזוכה (נשאר באפליקציה בלי חותם). מה שהוזן אחרון מסומן."));
    let keep=L.slice().sort((a,c)=>(c.at||0)-(a.at||0))[0];const ul=el("div","mopts");
    const draw=()=>{ul.textContent="";L.forEach(g=>{const o=el("button","mopt"+(g===keep?" on":""),wType(g.type)+" · "+g.num+(g.at?" · הוזן "+fmtD(g.at):""));o.type="button";o.onclick=()=>{keep=g;draw();};ul.append(o);});};draw();b.append(ul);
    const go=el("button","primary","להשאיר את הנבחר ולזכות את השאר");go.type="button";go.onclick=async()=>{go.disabled=true;
      for(const g of L.filter(x=>x!==keep)){await patch("weapons/"+g.id,{owner:"",mount:"",prevOwnerName:so.name||""});for(const o of weapons.filter(o=>o.mount===g.id))await patch("weapons/"+o.id,{mount:""});}
      closeSheet();toast("נשאר: "+wType(keep.type)+" "+keep.num);};
    const op=el("button","ghost","לכרטיס החייל");op.type="button";op.onclick=()=>{closeSheet();location.hash="soldier-"+encodeURIComponent(so.id);};
    b.append(go,op);}
  function weaponDedupe(){
    if(!weapons.length||!uid)return;
    const G=new Map();
    visRO(weapons).forEach(w=>{const n=String(w.num||"").trim();if(!n)return;const k=(weaponKind(w.type)==="rifle"?"rifle":normTy(w.type))+"|"+normNum(n);if(!G.has(k))G.set(k,[]);G.get(k).push(w);});
    G.forEach((L,k)=>{
      if(L.length<2)return;const sig=k+"|"+L.map(w=>w.id).sort().join(",");if(wDedupDone.has(sig))return;wDedupDone.add(sig);
      const byAge=L.slice().sort((a,b)=>(a.at||0)-(b.at||0)||String(a.id).localeCompare(String(b.id)));
      const keep=byAge[0],rest=byAge.slice(1);
      const latest=L.filter(w=>w.owner||w.ownerMember).sort((a,b)=>(b.at||0)-(a.at||0))[0]||keep;
      const F=[],seenF=new Set();L.forEach(w=>(w.faults||[]).forEach(f=>{const fk=f.id||f.desc;if(seenF.has(fk))return;seenF.add(fk);F.push(f);}));
      const notes=[...new Set(L.map(w=>(w.notes||"").trim()).filter(Boolean))].join(" · ");
      const upd={faults:F,notes};
      ["owner","ownerMember","ownerName"].forEach(f=>{if(latest[f]!==undefined)upd[f]=latest[f];});
      if(latest.stored!==undefined)upd.stored=latest.stored;
      patch("weapons/"+keep.id,upd).then(ok=>{if(ok!==false)rest.forEach(w=>remove("weapons/"+w.id));});
    });
  }
  function mergeSweep(){
    try{weaponDedupe();}catch(e){console.warn("dedupe",e);}
    if(!soldiers.length)return;
    // any two soldiers with the same name in the same unit become one; the one with more on it stays
    const score=x=>(x.memberId?100:0)+(x.num?20:0)+(x.phone?5:0)+(x.photo?3:0)+(x.squad?2:0)+weapons.filter(w=>w.owner===x.id).length+(cleanName(x.name)===x.name?1:0);
    soldiers.filter(x=>!swept.has(x.id)&&inScope(x.unit)).forEach(x=>{if(swept.has(x.id))return;swept.add(x.id);
      const d=dupsOf(x).filter(y=>inScope(y.unit));
      if(!d.length){// alone, but with the role written into the name: move it to the role
        const cn=cleanName(x.name),r=roleInName(x.name);
        if(cn!==x.name&&baseToks(cn).length>=2){const u={name:cn};if(r&&(!x.role||x.role==="חייל"))u.role=r;patch("soldiers/"+x.id,u);}
        return;}
      if(d.length!==1)return;const y=d[0];swept.add(y.id);
      const keep=(score(x)>score(y)||(score(x)===score(y)&&x.id<y.id))?x:y,drop=keep===x?y:x;
      mergeSoldiers(keep,drop).then(()=>toast("אוחדו: "+cleanName(keep.name))).catch(e=>console.warn("merge",e));});
  }
  /* ---------- בלאי (worn-out gear) ---------- */
  const SHIRT_SVG='<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"><path d="M22 8l-14 8 5 12 6-3v31h26V25l6 3 5-12-14-8c-2 4-6 6-10 6s-8-2-10-6z" fill="var(--accent)" fill-opacity=".25"/><path d="M30 30l4 6-5 4 6 7M40 44l-3 6"/></svg>';
  const APC_SVG='<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"><path d="M6 36h52l-4-10H40l-4-6H18l-4 6H8z" fill="var(--accent)" fill-opacity=".25"/><path d="M30 20v-6h14"/><rect x="4" y="36" width="56" height="12" rx="6"/><circle cx="14" cy="42" r="3"/><circle cx="25" cy="42" r="3"/><circle cx="36" cy="42" r="3"/><circle cx="48" cy="42" r="3"/></svg>';
  const wearEv=()=>visRO(events).filter(x=>x.kind==="wear");
  let wrOpen=null,wrHist=false;
  /* searchable person picker: soldiers of the unit + commanders */
  function peopleList(){
    const S=vis(soldiers);
    const out=S.map(x=>({v:"s:"+x.id,name:x.name||"",sub:[x.role&&x.role!=="חייל"?x.role:"",x.squad?"כיתה "+x.squad:"",x.memberId?"📱":""].filter(Boolean).join(" · "),cmd:isCmdSoldier(x)}));
    const linked=new Set(soldiers.map(x=>x.memberId).filter(Boolean));
    const cv=curView(),vu=cv!=="*"?unitById(cv):(!mgr()&&me?unitById(me.unitId):null);
    allMembers.filter(m=>!linked.has(m.id)).forEach(m=>{const mu=unitById(m.unitId);if(vu&&(!mu||mu.depth<vu.depth||!sameUpTo(mu.path,vu.path,vu.depth)))return;
      out.push({v:"m:"+m.id,name:m.name||"",sub:[m.title||"מפקד",mu?unitLabel(mu):""].filter(Boolean).join(" · "),cmd:true});});
    if(me&&!mySoldier()&&!out.some(o=>o.v==="m:"+uid))out.push({v:"me",name:me.name||"אני",sub:"אני",cmd:true});
    return out.sort((a,b)=>(b.cmd-a.cmd)||a.name.localeCompare(b.name,"he"));
  }
  const pickers={};
  function makePicker(id,ph,soldiersOnly,onPick){
    const box=$(id);box.textContent="";
    const st={value:"",label:""};
    const inp=el("input");inp.type="search";inp.id=id+"In";inp.placeholder=ph||"חיפוש שם…";inp.autocomplete="off";inp.setAttribute("role","combobox");
    const list=el("ul","pklist");list.hidden=true;
    const chip=el("div","pkchip");chip.hidden=true;
    const wrap=el("label","searchbox pksearch");wrap.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>';wrap.append(inp);
    box.append(chip,wrap,list);
    const draw=()=>{
      const q=nameToks(inp.value).join(" ");const raw=inp.value.trim();
      const all=soldiersOnly?peopleList().filter(p=>p.v.startsWith("s:")):peopleList();
      const m=all.filter(p=>!raw||p.name.includes(raw)||nameToks(p.name).join(" ").includes(q)).slice(0,40);
      list.textContent="";
      if(!m.length)list.append(el("li","mini","לא נמצא שם כזה"));
      let lastCmd=null;
      m.forEach(p=>{
        if(p.cmd!==lastCmd){lastCmd=p.cmd;list.append(el("li","pkhead",p.cmd?"מפקדים":"חיילים"));}
        const li=el("li","pkitem");li.append(el("b",null,p.name));if(p.sub)li.append(el("span","mini",p.sub));
        li.addEventListener("pointerdown",e=>e.preventDefault());
        li.onclick=()=>{if(onPick){onPick(p.v);inp.value="";list.hidden=true;inp.blur();return;}st.value=p.v;st.label=p.name;chip.textContent="";chip.append(el("b",null,p.name));
          const x=el("button","linkbtn muted","שינוי");x.type="button";x.onclick=()=>{st.value="";chip.hidden=true;wrap.hidden=false;inp.value="";inp.focus();draw();list.hidden=false;};
          chip.append(x);chip.hidden=false;wrap.hidden=true;list.hidden=true;};
        list.append(li);
      });
    };
    inp.onfocus=()=>{draw();list.hidden=false;};
    inp.oninput=()=>{draw();list.hidden=false;};
    inp.onblur=()=>setTimeout(()=>{list.hidden=true;},150);
    const api={get value(){return st.value;},get label(){return st.label;},reset(){st.value="";st.label="";chip.hidden=true;wrap.hidden=false;inp.value="";list.hidden=true;}};
    pickers[id]=api;return api;
  }
  function pickedPerson(v){
    if(!v)return null;
    if(v==="me")return {soldier:null,name:(me&&me.name)||"",memberId:uid};
    if(v.startsWith("s:")){const s=soldiers.find(x=>x.id===v.slice(2));return s?{soldier:s,name:s.name,memberId:s.memberId||""}:null;}
    if(v.startsWith("m:")){const m=allMembers.find(x=>x.id===v.slice(2));return m?{soldier:null,name:m.name||"",memberId:m.id}:null;}
    return null;
  }
  function soldierOptions(sel,withMe){
    const pv=sel.value;sel.textContent="";const o0=el("option",null,"בחרו");o0.value="";sel.append(o0);
    if(withMe&&me){const ms=mySoldier();if(!ms){const om=el("option",null,"אני ("+(me.name||"")+")");om.value="me";sel.append(om);}}
    vis(soldiers).slice().sort((a,b)=>(a.name||"").localeCompare(b.name||"","he")).forEach(s=>{const o=el("option",null,s.name+(s.squad?" · כיתה "+s.squad:""));o.value=s.id;sel.append(o);});
    if([...sel.options].some(o=>o.value===pv))sel.value=pv;
  }
  $("openWR").onclick=()=>{makePicker("wrPick","חיפוש חייל או מפקד…");$("formWR").hidden=false;$("openWR").hidden=true;showErr("wrErr","");$("wrItem").focus();};
  const resetWR=()=>{$("formWR").reset();$("formWR").hidden=true;$("openWR").hidden=false;};
  $("cancelWR").onclick=resetWR;
  $("formWR").onsubmit=async e=>{
    e.preventDefault();
    const pp=pickedPerson(pickers.wrPick&&pickers.wrPick.value);if(!pp)return showErr("wrErr","חפשו ובחרו של מי הבלאי.");
    const s=pp.soldier;
    const unit=s?s.unit:writeUnit();if(!unit)return showErr("wrErr","אין מסגרת פתוחה.");
    const b=$("wrSave");b.disabled=true;
    const ok=await write("events/"+newId(),{kind:"wear",soldierId:s?s.id:"",ownerName:s?"":pp.name,ownerMember:s?"":pp.memberId,unit,item:$("wrItem").value.trim(),why:$("wrWhy").value.trim(),status:"open",date:"",at:Date.now(),addedBy:uid,addedByName:(me&&me.name)||""},"wrErr");
    b.disabled=false;if(ok){resetWR();toast("הבלאי נוסף");}
  };
  async function wearDone(list){
    if(!list.length)return;const now=Date.now();
    const ops=list.map(x=>b=>b.update(fs.doc("events/"+x.id),{status:"done",doneAt:now,doneBy:uid,doneByName:(me&&me.name)||""}));
    for(let i=0;i<ops.length;i+=400){const b=fs.batch();ops.slice(i,i+400).forEach(f=>f(b));await qc(b.commit());}
  }
  $("wrAllDone").onclick=async()=>{
    const b=$("wrAllDone"),open=wearEv().filter(x=>x.status!=="done");if(!open.length)return toast("אין בלאי פתוח");
    if(!b.classList.contains("armed")){b.classList.add("armed");b.textContent="להעביר "+open.length+" להיסטוריה?";setTimeout(()=>{b.classList.remove("armed");b.textContent="✓ הכול טופל";},3500);return;}
    b.classList.remove("armed");b.textContent="✓ הכול טופל";await wearDone(open);toast("הכול הועבר להיסטוריית הבלאי");
  };
  $("wrHistBtn").onclick=()=>{wrHist=!wrHist;renderWear();};
  function wearRow(x,hist){
    const s=x.soldierId?soldiers.find(z=>z.id===x.soldierId):null;
    const li=el("li","wrrow"+(wrOpen===x.id?" open":""));li.dataset.fid=x.id;
    const ic=el("div","wricon");svgSet(ic,SHIRT_SVG);
    const info=el("div","info");info.append(el("div","n1",x.item||"בלאי"));
    const n3=el("div","n3");n3.append(s?sLink(s.name,s.id,true):(x.ownerName||"—"));if(x.via==="link"){n3.append(el("span","linkreq","📱 מהקישור"));}
    n3.append(" · "+(hist?"טופל "+fmtG(key(new Date(x.doneAt||x.at))):"נפתח "+fmtG(key(new Date(x.at)))));info.append(n3);
    if(x.why)info.append(el("div","n3 why",x.why));
    li.append(ic,info);
    if(!hist){
      li.classList.add("tap");li.onclick=()=>{wrOpen=wrOpen===x.id?null:x.id;renderWear();};
      if(wrOpen===x.id){
        const act=el("div","wract");
        const done=el("button","approve sm","✓ טופל");done.type="button";done.onclick=async e=>{e.stopPropagation();await wearDone([x]);wrOpen=null;toast("הועבר להיסטוריית הבלאי");};
        const del=delBtn(()=>remove("events/"+x.id));
        const ed=edBtn(()=>editSheet("עריכת בלאי",x,[{k:"soldierId",l:"של מי",t:"who",none:x.ownerName||"—"},{k:"item",l:"מה בלאי",req:1,max:60},{k:"why",l:"פירוט",t:"area",max:300}],
          evSave(x.id,V=>{const o={item:V.item,why:V.why};if(V.soldierId&&V.soldierId!==x.soldierId){const so=soldierById(V.soldierId);o.soldierId=V.soldierId;o.ownerName="";o.ownerMember="";if(so)o.unit=so.unit;}return o;})));
        act.append(done,ed,del);li.append(act);
      }
    }else{
      const re=el("button","linkbtn","החזרה לפתוח");re.type="button";re.onclick=()=>patch("events/"+x.id,{status:"open",doneAt:0});
      li.append(re);
    }
    return li;
  }
  // "2 מחסניות", "מחסנית x2", "מעיל" → [name, qty]; then group by type (singular/plural treated as one)
  function wearQty(t){t=String(t||"").trim();let q=1,m;
    if((m=t.match(/^(\d+)\s*(?:x|×|\*)?\s+(.+)$/i))){q=+m[1];t=m[2];}
    else if((m=t.match(/^(.+?)\s*(?:x|×|\*)\s*(\d+)$/i))||(m=t.match(/^(.+?)\s+(\d+)$/))){t=m[1];q=+m[2];}
    return [t.trim(),Math.max(1,q||1)];}
  const wearStem=t=>t.replace(/["'׳״.,()\-]/g,"").replace(/\s+/g," ").trim().split(" ").map(w=>w.replace(/(יות|ות|ים|ית|ה)$/,"")).join(" ");
  function wearSummary(L){const G=new Map();
    L.forEach(x=>{const [nm,q]=wearQty(x.item);if(!nm)return;const k=wearStem(nm);if(!G.has(k))G.set(k,{n:0,names:new Map()});const g=G.get(k);g.n+=q;g.names.set(nm,(g.names.get(nm)||0)+q);});
    // show the plural form someone used when there are several, else the most used form
    return [...G.values()].map(g=>{const N=[...g.names.entries()].sort((a,b)=>b[1]-a[1]);let nm=N[0][0];
      if(g.n>1){const pl=N.find(([w])=>/(ים|ות)$/.test(w));if(pl)nm=pl[0];}return [g.n,nm];}).sort((a,b)=>b[0]-a[0]||a[1].localeCompare(b[1],"he"));}
  function renderWear(){
    const all=wearEv(),open=all.filter(x=>x.status!=="done").sort((a,b)=>(b.at||0)-(a.at||0)),done=all.filter(x=>x.status==="done").sort((a,b)=>(b.doneAt||0)-(a.doneAt||0));
    $("cntWr").textContent=open.length?open.length+" פתוחים":"אין בלאי פתוח";
    if($("v-wear").hidden)return;
    $("wrCount").textContent=open.length||"";
    {let sm=$("wrSum");if(!sm){sm=el("div","wrsum");sm.id="wrSum";$("wrList").before(sm);}sm.textContent="";
      const S=wearSummary(open);sm.hidden=!S.length;
      if(S.length){sm.append(el("div","wrsh","סיכום לפי סוג"));const ch=el("div","wrsc");S.forEach(([n,nm])=>{const c=el("span","wrsi");c.append(el("b",null,String(n)),el("span",null,nm));ch.append(c);});sm.append(ch);}}
    const ul=$("wrList");ul.textContent="";open.forEach(x=>ul.append(wearRow(x,false)));
    $("wrEmpty").hidden=open.length>0;$("wrAllDone").disabled=!open.length;
    const hb=$("wrHistBtn");hb.textContent=(wrHist?"▾ ":"▸ ")+"היסטוריית בלאי ("+done.length+")";hb.setAttribute("aria-expanded",String(wrHist));hb.hidden=!done.length;
    const uh=$("wrHist");uh.hidden=!wrHist;uh.textContent="";if(wrHist)done.forEach(x=>uh.append(wearRow(x,true)));
  }

  /* ---------- נמ"ר (vehicle kit check) ---------- */
  const CAR_SVG='<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"><path d="M6 44v-9l5-3 7-11h26l8 11 6 3v9z" fill="var(--accent)" fill-opacity=".25"/><path d="M20 23l-4 9h14v-9zM34 23v9h14l-6-9z"/><circle cx="18" cy="44" r="6" fill="var(--bg)"/><circle cx="46" cy="44" r="6" fill="var(--bg)"/><path d="M6 37h4M54 37h4"/></svg>';
  const VK={nmr:{name:'נמ"ר',plural:'נמ"רים',numL:"מספר כלי",ph:"למשל: 817345",icon:()=>APC_SVG,
      items:['מאג חש"ן',"ברוס מאג","מעיל רוח","פטיש 5","מטף","ערכת עזרה ראשונה","אלונקה","ג'ריקן מים","ג'ריקן דלק","כבל גרירה","מפתח גלגלים","ג'ק","פנס","רשת הסוואה","מכשיר קשר"]},
    veh:{name:"רכב",plural:"רכבים",numL:"מספר רכב",ph:"למשל: 12-345-67",icon:()=>CAR_SVG,
      items:['מאג חש"ן',"ברוס מאג","מטף","ערכת עזרה ראשונה","משולש אזהרה","אפוד זוהר","גלגל רזרבי","ג'ק","מפתח גלגלים","כבל גרירה","כבלי הנעה","פנס","רישיון רכב","ביטוח","יומן רכב","מכשיר קשר"]},
    tank:{name:"טנק",plural:"טנקים",numL:"מספר טנק",ph:"למשל: 817345",icon:()=>TANK_SVG,
      items:['מאג חש"ן',"ברוס מאג","מטף","ערכת עזרה ראשונה","אלונקה","ג'ריקן מים","ג'ריקן שמן","כבל גרירה","פטיש 5","מוט ניקוי קנה","חוליות זחל רזרביות","פיני זחל","מפתח זחל","ארגז כלים","משקפת","פנס","רשת הסוואה","מכשיר קשר","קסדות צוות"]},
    // a storage container: what is inside it, checked like a vehicle's kit
    cont:{name:"מכולה",plural:"מכולות",numL:"שם או מספר המכולה",ph:"למשל: מכולת ציוד 1",icon:()=>CONT_SVG,items:[]}};
  const CONT_SVG='<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"><rect x="6" y="18" width="52" height="30" rx="2" fill="var(--accent)" fill-opacity=".25"/><path d="M15 22v22M24 22v22M33 22v22M42 22v22M51 22v22"/><path d="M6 48h52M10 52h44"/></svg>';
  const TANK_SVG='<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"><path d="M22 30l4-8h16l5 8z" fill="var(--accent)" fill-opacity=".25"/><path d="M42 25h17"/><path d="M8 30h48l-4 8H12z" fill="var(--accent)" fill-opacity=".25"/><rect x="6" y="38" width="52" height="12" rx="6"/><circle cx="14" cy="44" r="2.5"/><circle cx="23" cy="44" r="2.5"/><circle cx="32" cy="44" r="2.5"/><circle cx="41" cy="44" r="2.5"/><circle cx="50" cy="44" r="2.5"/></svg>';
  let vk="nmr";
  function setVk(k){if(vk===k&&$("nmH1").dataset.k===k)return;vk=k;const c=VK[k];$("nmH1").dataset.k=k;
    $("nmH1").textContent=c.name;$("openNM").textContent="+ הוספת "+c.name;$("nmEmpty").textContent="עוד אין "+c.plural+'. לחצו "הוספת '+c.name+'" כדי להתחיל.';
    $("nmNumL").textContent=c.numL;$("nmNum").placeholder=c.ph;$("ndBack").dataset.go=k;$("ndBack").textContent="→ "+c.name;
    $("niTitle").textContent="הוספת פריט ל"+c.name;$("niOpen").textContent="+ הוספת פריט ל"+c.name;$("ndEmpty").textContent="עוד אין פריטים ב"+c.name+". הוסיפו את הציוד שאמור להיות בו.";
    const dl=$("niNames");dl.textContent="";c.items.forEach(v=>{const o=document.createElement("option");o.value=v;dl.append(o);});
    // a container is named in Hebrew ("מכולת ציוד 1"), a vehicle by its number
    $("nmBulk").textContent="הוספה מרשימה";$("nmBulk").setAttribute("aria-label","הוספת כמה "+c.plural+" מרשימה");
    $("nmNum").classList.toggle("ltr",k!=="cont");$("nmNum").maxLength=k==="cont"?40:20;$("nmSave").textContent=k==="cont"?"שמירת המכולה":"שמירת הכלי";
    if(!$("formNM").hidden){$("formNM").reset();$("formNM").hidden=true;$("openNM").hidden=false;}}
  const kindEv=k=>visRO(events).filter(x=>x.kind===k).sort((a,b)=>String(a.num).localeCompare(String(b.num)));
  const nmrEv=()=>kindEv(vk);
  let curNmr=null;
  const respName=x=>{if(x.respId){const s=soldiers.find(z=>z.id===x.respId);if(s)return s.name;}return x.respName||"";};
  $("openNM").onclick=()=>{makePicker("nmPick","חיפוש מפקד או חייל…");$("formNM").hidden=false;$("openNM").hidden=true;showErr("nmErr","");$("nmNum").focus();};
  const resetNM=()=>{$("formNM").reset();$("formNM").hidden=true;$("openNM").hidden=false;nmAddSync();};
  // containers: from the second one on, adding is a small button up in the title row instead of the big one
  function nmAddSync(){const sm=$("nmAddSm");if(!sm)return;const small=vk==="cont"&&kindEv("cont").length>=1,formOpen=!$("formNM").hidden;
    sm.hidden=!small||formOpen;if(!formOpen)$("openNM").hidden=small;}
  $("nmAddSm").onclick=()=>{$("openNM").onclick();$("nmAddSm").hidden=true;};
  $("cancelNM").onclick=resetNM;
  $("formNM").onsubmit=async e=>{
    e.preventDefault();
    const num=$("nmNum").value.trim();if(!num)return;
    if(nmrEv().some(x=>vNum(x.num)===vNum(num)))return showErr("nmErr","כבר קיים "+VK[vk].name+" עם המספר הזה.");
    const pp=pickedPerson(pickers.nmPick&&pickers.nmPick.value);if(!pp)return showErr("nmErr","חפשו ובחרו מי אחראי על ה"+VK[vk].name+".");
    const s=pp.soldier;
    const unit=writeUnit();if(!unit)return showErr("nmErr","אין מסגרת פתוחה.");
    const id=newId(),b=$("nmSave");b.disabled=true;
    const ok=await write("events/"+id,{kind:vk,soldierId:"",unit,num,respId:s?s.id:"",respName:pp.name,respMember:pp.memberId||"",items:[],date:"",at:Date.now(),addedBy:uid},"nmErr");
    b.disabled=false;if(ok){resetNM();location.hash=vk+"-"+id;}
  };
  /* many vehicles and their kit in one paste, the way it is written in WhatsApp:
       יהל 604                  ← who is responsible and the vehicle number
       מאג חיר- 9570536         ← an item with its own number
       *7 ברוס מאג*             ← an amount
       *מעיל רוח* / מעילי רוח:  ← a heading; the bare numbers under it are one item each */
  function nmParse(txt){const V=[];let cur=null,sec="",blank=true;
    const clean=l=>l.replace(/[*_~]/g,"").replace(/[\u200e\u200f\u2066-\u2069]/g,"").replace(/\s+/g," ").trim();
    const sing=s=>s.replace(/:$/,"").trim().replace(/^מעילי(?=\s|$)/,"מעיל").replace(/^ג'ריקנים(?=\s|$)/,"ג'ריקן").replace(/^אלונקות(?=\s|$)/,"אלונקה").replace(/^פנסים(?=\s|$)/,"פנס");
    String(txt||"").split(/\r?\n/).forEach(raw=>{const l=clean(raw);if(!l){blank=true;return;}
      let m;
      if((blank||!cur)&&(m=l.match(/^([^\d:\-–]+?)\s+(\d{2,7})$/))){cur={who:m[1].trim(),num:m[2],items:[]};V.push(cur);sec="";blank=false;return;}
      blank=false;if(!cur){cur={who:"",num:"",items:[]};V.push(cur);}
      if((m=l.match(/^\d{4,}$/))){cur.items.push({name:sec||"פריט",num:l,qty:1});return;}
      if((m=l.match(/^(.+?)\s*[-–:]\s*(\d{4,})$/))){cur.items.push({name:m[1].trim(),num:m[2],qty:1});sec="";return;}
      if((m=l.match(/^(\d{1,3})\s+(.+)$/))){cur.items.push({name:m[2].trim(),num:"",qty:Math.min(999,+m[1])});sec="";return;}
      if((m=l.match(/^(.+?)\s+[x×]?\s*(\d{1,3})$/))&&!/\d{4,}/.test(l)){cur.items.push({name:m[1].trim(),num:"",qty:Math.min(999,+m[2])});sec="";return;}
      if(!/\d/.test(l)){sec=sing(l);return;}
      cur.items.push({name:l,num:"",qty:1});});
    // the usual short forms get their geresh: מאג חי"ר (the regular one), מאג חש"ן (the armor one: thicker barrel, no stock), מק"כ
    const ab=s=>s.replace(/(^|\s)חיר(?=\s|$)/g,'$1חי"ר').replace(/(^|\s)חשן(?=\s|$)/g,'$1חש"ן').replace(/(^|\s)מקכ(?=\s|$)/g,'$1מק"כ');
    V.forEach(v=>v.items.forEach(i=>{i.name=ab(i.name);}));
    return V.filter(v=>v.num||v.items.length);}
  // "יהל", "סבג", "ון לואן": nickname, first name or last name, when only one soldier fits
  function nmResp(w){if(!w)return null;const n=cleanName(w).replace(/\s+/g," ").trim();if(!n)return null;
    const S=visRO(soldiers),eq=(a,b)=>cleanName(a).replace(/["'׳״]/g,"")===cleanName(b).replace(/["'׳״]/g,"");
    let m=S.filter(s=>s.nick&&eq(s.nick,n));if(m.length===1)return m[0];
    m=S.filter(s=>{const nm=cleanName(s.name||"");return nm===n||nm.startsWith(n+" ")||nm.endsWith(" "+n);});if(m.length===1)return m[0];
    return matchName(n);}
  function nmBulk(){const c=VK[vk],b=sheet("הוספת "+c.plural+" מרשימה");
    b.append(el("div","mini","מדביקים את הרשימה כמו שהיא בוואטסאפ: שורה עם שם האחראי ומספר ה"+c.name+", מתחתיה הציוד. מספר בתחילת שורה הוא כמות. כותרת כמו \"מעיל רוח\" עם מספרים מתחתיה הופכת כל מספר לפריט."));
    const ta=el("textarea");ta.rows=10;ta.maxLength=20000;ta.setAttribute("aria-label","הרשימה");ta.placeholder="יהל 604\nמאג חיר- 9570536\n*7 ברוס מאג*\n\n*מעיל רוח*\n04230432";
    const pv=el("div","nmbpv"),er=el("p","err");er.hidden=true;
    const sv=el("button","primary","הוספה");sv.type="button";sv.disabled=true;
    const plan=()=>{const P=nmParse(ta.value),ex=nmrEv();return P.map(v=>{const old=v.num?ex.find(x=>vNum(x.num)===vNum(v.num)):null,r=nmResp(v.who);
      const have=new Set((old&&old.items||[]).map(i=>i.name+"|"+(i.num||"")));const add=v.items.filter(i=>!have.has(i.name+"|"+(i.num||"")));
      return Object.assign({},v,{old,r,add,dup:v.items.length-add.length});});};
    const draw=()=>{const P=plan();pv.textContent="";sv.disabled=!P.some(v=>v.num&&(v.add.length||!v.old));
      P.forEach(v=>{const card=el("div","nmbc");
        const h=el("div","nmbh");h.append(el("b",null,c.name+" "+(v.num||"בלי מספר")),el("span","mini",v.old?"קיים · יתווספו "+v.add.length+" פריטים"+(v.dup?" ("+v.dup+" כבר קיימים)":""):"חדש · "+v.add.length+" פריטים"));card.append(h);
        if(!v.num)card.append(el("div","err","חסר מספר "+c.name+" בשורה הראשונה, החלק הזה לא יתווסף."));
        else if(!v.old)card.append(el("div","mini",v.r?"אחראי: "+cleanName(v.r.name):v.who?'אחראי: '+v.who+' (לא מצאתי חייל בשם הזה, יישמר כשם בלבד)':"בלי אחראי"));
        const g=new Map();v.add.forEach(i=>{const k=i.name;if(!g.has(k))g.set(k,[]);g.get(k).push(i);});
        g.forEach((L,k)=>{const nums=L.filter(i=>i.num).map(i=>i.num),q=L.reduce((s,i)=>s+(i.num?0:i.qty),0);
          card.append(el("div","nmbi",k+(q?" ×"+q:"")+(nums.length?" · "+(nums.length>1?nums.length+" יחידות: ":"")+nums.join(", "):"")));});
        pv.append(card);});
      if(!P.length&&ta.value.trim())pv.append(el("div","mini","לא זיהיתי "+c.plural+". השורה הראשונה של כל "+c.name+" צריכה להיות שם ומספר, למשל \"יהל 604\"."));};
    ta.oninput=draw;
    sv.onclick=async()=>{const P=plan().filter(v=>v.num);if(!P.length)return;const unit=writeUnit();if(!unit){er.hidden=false;er.textContent="אין מסגרת פתוחה.";return;}
      sv.disabled=true;let nv=0,ni=0;
      try{const bt=fs.batch();
        P.forEach(v=>{const items=v.add.map(i=>({id:newId(),name:i.name.slice(0,60),num:i.num||"",qty:i.num?1:i.qty}));ni+=items.length;
          if(v.old){if(items.length)bt.update(fs.doc("events/"+v.old.id),{items:(v.old.items||[]).concat(items)});}
          else{nv++;bt.set(fs.doc("events/"+newId()),{kind:vk,soldierId:"",unit,num:v.num,respId:v.r?v.r.id:"",respName:v.r?v.r.name:(v.who||""),respMember:v.r&&v.r.memberId||"",items,date:"",at:Date.now(),addedBy:uid});}});
        await qc(bt.commit());closeSheet();toast((nv?"נוספו "+nv+" "+c.plural+" · ":"")+ni+" פריטים");}
      catch(e){console.warn(e);sv.disabled=false;er.hidden=false;er.textContent="השמירה לא הצליחה. בדקו חיבור ונסו שוב.";}};
    b.append(ta,pv,er,sv);setTimeout(()=>ta.focus(),80);}
  $("nmBulk").onclick=nmBulk;
  // a vehicle number is its last group of digits ("איתן 594" and "594" are the same נמ"ר)
  const vNum=n=>{const m=String(n||"").match(/\d{2,}/g);return m?m[m.length-1]:String(n||"").trim();};
  // two records of one vehicle number become one: all the kit (no doubles), all the faults, the real responsible soldier
  const vkMerged=new Set();
  async function vkMergeDups(){if(!canWrite()||previewing())return;
    const by=new Map();nmrEv().forEach(x=>{const k=vNum(x.num);if(!k)return;if(!by.has(k))by.set(k,[]);by.get(k).push(x);});
    for(const [k,L] of by){if(L.length<2)continue;const sig=vk+":"+L.map(x=>x.id).sort().join(",");if(vkMerged.has(sig))continue;vkMerged.add(sig);
      L.sort((p,q)=>(q.items||[]).length-(p.items||[]).length||(p.at||0)-(q.at||0));const keep=L[0],rest=L.slice(1);
      const seen=new Set(),items=[];L.forEach(x=>(x.items||[]).forEach(i=>{const s=i.name+"|"+(i.num||"");if(seen.has(s))return;seen.add(s);items.push(i);}));
      const faults=[].concat(...L.map(x=>x.faults||[]));
      const rp=L.find(x=>x.respId)||keep;
      try{const bt=fs.batch();bt.update(fs.doc("events/"+keep.id),{num:k,items,faults,respId:rp.respId||"",respName:rp.respName||keep.respName||"",respMember:rp.respMember||""});
        rest.forEach(x=>bt.delete(fs.doc("events/"+x.id)));await qc(bt.commit());
        toast(VK[vk].name+" "+k+": אוחדו "+L.length+" רשומות לאחת");if(rest.some(x=>x.id===curNmr))location.hash=vk+"-"+keep.id;}
      catch(e){console.warn("vk merge",e);}}}
  function renderNmr(){
    {const a=kindEv("nmr").length,v=kindEv("veh").length;$("cntNm").textContent=a?a+" כלים":"אין כלים";$("cntVh").textContent=v?v+" רכבים":"אין רכבים";const tn=kindEv("tank").length;$("cntTn").textContent=tn===1?"טנק אחד":tn?tn+" טנקים":"אין טנקים";
      {const cl=kindEv("cont"),ni=cl.reduce((s,x)=>s+(x.items||[]).length,0);const c=$("cntCt");if(c)c.textContent=cl.length?(cl.length===1?"מכולה אחת":cl.length+" מכולות")+" · "+ni+" פריטים":"אין מכולות";}
      [["nmr","cntNm"],["veh","cntVh"],["tank","cntTn"],["cont","cntCt"]].forEach(([k,id])=>{const nf=kindEv(k).reduce((s,x)=>s+openFaults(x).length,0);if(nf)$(id).textContent+=" · ⚠ "+nf;});}
    const L=nmrEv();
    if($("v-nmr").hidden)return;
    nmAddSync();setTimeout(vkMergeDups,300);
    $("nmCount").textContent=L.length||"";
    const ul=$("nmList");ul.textContent="";
    L.forEach(x=>{
      const items=x.items||[],m=getMarks(rollKey(vk,x.id)),ok=items.filter(i=>m.has(i.id)).length;
      const li=el("li","tap nmrow");li.onclick=()=>{location.hash=vk+"-"+x.id;};
      const ic=el("div","nmicon");svgSet(ic,VK[vk].icon());
      const info=el("div","info");info.append(el("div","n1 ltrnum","⁦"+x.num+"⁩"));
      const n3=el("div","n3");const rn=respName(x);n3.append("אחראי: ");n3.append(x.respId&&soldiers.some(z=>z.id===x.respId)?sLink(rn,x.respId):(rn||"—"));n3.append(" · "+items.length+" פריטים");info.append(n3);
      const pg=el("div","minibar");const sp=el("span");sp.style.width=(items.length?Math.round(ok/items.length*100):0)+"%";pg.append(sp);
      const st=el("span","nmst"+(items.length&&ok===items.length?" full":""),items.length?ok+"/"+items.length:"—");
      {const nf=openFaults(x).length;if(nf)n3.append(el("span","nmflt"," · ⚠ "+(nf===1?"תקלה":nf+" תקלות")));}
      li.append(ic,info,st,el("span","mini","‹"));li.append(pg);ul.append(li);
    });
    $("nmEmpty").hidden=L.length>0;{const c=$("nmEmpty").nextElementSibling;if(c&&c.classList.contains("emptycta"))c.textContent="+ הוספת "+VK[vk].name;}
  }
  $("niHasNum").onchange=()=>{$("niNumWrap").hidden=!$("niHasNum").checked;if($("niHasNum").checked){$("niQty").value=1;$("niNum").focus();}};
  $("formNI").onsubmit=async e=>{
    e.preventDefault();
    const x=events.find(z=>z.id===curNmr);if(!x)return;
    const name=$("niName").value.trim(),hasNum=$("niHasNum").checked,num=hasNum?$("niNum").value.trim():"";
    if(!name)return;if(hasNum&&!num)return showErr("niErr","כתבו את מספר הפריט, או בטלו את הסימון.");
    const qty=hasNum?1:Math.max(1,Math.min(99,parseInt($("niQty").value,10)||1));
    const items=(x.items||[]).concat([{id:newId(),name,num,qty}]);
    const b=$("niSave");b.disabled=true;const ok=await patch("events/"+x.id,{items},"niErr");b.disabled=false;
    if(ok){$("niName").value="";$("niNum").value="";$("niQty").value=1;showErr("niErr","");$("niName").focus();toast("נוסף: "+name);}
  };
  // the add form stays folded behind one button; after adding, it stays open for the next item until "סיום"
  function niClose(){$("formNI").hidden=true;$("niOpen").hidden=false;showErr("niErr","");$("ndFltForm").hidden=true;$("ndFltOpen").hidden=false;}
  $("niOpen").onclick=()=>{$("formNI").hidden=false;$("niOpen").hidden=true;$("niName").focus();};
  $("ndFltOpen").onclick=()=>{$("ndFlt").hidden=false;$("ndFltForm").hidden=false;$("ndFltOpen").hidden=true;$("ndFlt").scrollIntoView({block:"nearest",behavior:"smooth"});setTimeout(()=>$("ndFltIn").focus(),60);};
  // many items at once: one per line, a number before or after the name is the quantity ("פנס 3", "3 פנסים", "אלונקה x2")
  function niBulk(){const x=events.find(z=>z.id===curNmr);if(!x)return;const c=VK[vk];const b=sheet("הוספת רשימת פריטים ל"+c.name);
    b.append(el("div","mini","כותבים או מדביקים רשימה, פריט בכל שורה. מספר לפני השם או אחריו הוא הכמות, למשל \"פנס 3\" או \"2 אלונקות\"."));
    const ta=el("textarea");ta.rows=9;ta.maxLength=4000;ta.placeholder="מטף 2\nאלונקה\nג'ריקן מים 4";ta.setAttribute("aria-label","רשימת פריטים");
    const pv=el("div","mini");const parse=()=>ta.value.split(/\n+/).map(l=>l.replace(/^[\s\-•*\d]+[.)]\s+/,"").trim()).filter(Boolean).map(l=>{let q=1,n=l;
      let m=l.match(/^(.*?)[\s×xX*:-]+(\d{1,2})$/);if(m&&m[1].trim()){n=m[1].trim();q=+m[2];}else{m=l.match(/^(\d{1,2})[\s×xX*]+(.+)$/);if(m){q=+m[1];n=m[2].trim();}}
      return {name:n.slice(0,60),qty:Math.max(1,Math.min(99,q))};}).filter(i=>i.name);
    ta.oninput=()=>{const L=parse();pv.textContent=L.length?L.length+" פריטים: "+L.slice(0,6).map(i=>i.name+(i.qty>1?" ×"+i.qty:"")).join(", ")+(L.length>6?"…":""):"";};
    const er=el("p","err");er.hidden=true;const sv=el("button","primary","הוספה");sv.type="button";
    sv.onclick=async()=>{const L=parse();if(!L.length){er.hidden=false;er.textContent="כתבו לפחות פריט אחד.";return;}
      sv.disabled=true;const items=(x.items||[]).concat(L.map(i=>({id:newId(),name:i.name,num:"",qty:i.qty})));
      const ok=await patch("events/"+x.id,{items});sv.disabled=false;if(ok){closeSheet();toast("נוספו "+L.length+" פריטים");}};
    b.append(ta,pv,er,sv);setTimeout(()=>ta.focus(),80);}
  $("niBulk").onclick=niBulk;
  $("niDone").onclick=niClose;
  $("ndReset").onclick=()=>{if(!curNmr)return;setMarks(rollKey(vk,curNmr),new Set());renderNmrD();toast("הבדיקה אופסה");};
  function renderNmrD(){
    if($("v-nmrd").hidden||!curNmr)return;
    const x=vis(events).find(z=>z.id===curNmr&&z.kind===vk);
    if(!x){$("ndTitle").textContent=VK[vk].name+" לא נמצא";$("ndList").textContent="";return;}
    $("ndTitle").textContent=VK[vk].name+" "+"⁦"+x.num+"⁩";
    $("ndIcon").innerHTML=VK[vk].icon();$("ndNum").textContent="⁦"+x.num+"⁩";
    const rn=respName(x),r=$("ndResp");r.textContent="אחראי: ";r.append(x.respId&&soldiers.some(z=>z.id===x.respId)?sLink(rn,x.respId):(rn||"—"));
    $("ndDate").textContent=fmtToday();
    const mk=rollKey(vk,x.id),marks=getMarks(mk),items=x.items||[];
    const ul=$("ndList");ul.textContent="";
    items.forEach(it=>ul.append(rollRow(it.id,marks,mk,renderNmrD,inner=>{
      const info=el("div","info");info.append(el("div","n1",it.name+(it.qty>1?" ×"+it.qty:"")));
      info.append(el("div","n3",it.num?"מס' "+"⁦"+it.num+"⁩":"ללא מספר"));
      const del=el("button","xdel","✕");del.type="button";del.setAttribute("aria-label","הסרת הפריט");
      del.addEventListener("pointerdown",e=>e.stopPropagation());
      del.onclick=e=>{e.stopPropagation();if(!del.classList.contains("armed")){del.classList.add("armed");del.textContent="להסיר?";setTimeout(()=>{del.classList.remove("armed");del.textContent="✕";},3000);return;}
        patch("events/"+x.id,{items:(x.items||[]).filter(z=>z.id!==it.id)});};
      const ed=el("button","xdel","✏️");ed.type="button";ed.setAttribute("aria-label","עריכת הפריט");ed.addEventListener("pointerdown",e=>e.stopPropagation());
      ed.onclick=e=>{e.stopPropagation();editSheet("עריכת פריט",{name:it.name,qty:it.qty||1,num:it.num||""},[{k:"name",l:"שם הפריט",req:1,max:60},{k:"qty",l:"כמות",t:"num",half:1},{k:"num",l:"מספר (צ')",half:1,max:30}],
        V=>patch("events/"+x.id,{items:(x.items||[]).map(z=>z.id===it.id?Object.assign({},z,{name:V.name,qty:Math.max(1,Math.round(V.qty)||1),num:V.num}):z)}));};
      inner.append(info,ed,del);
    })));
    progress($("ndBar"),$("ndCount"),items.filter(i=>marks.has(i.id)).length,items.length);
    $("ndEmpty").hidden=items.length>0;
    const dd=$("ndDel");dd.textContent="";
    {const eb=el("button","ghost","✏️ עריכת מספר ואחראי");eb.type="button";eb.onclick=()=>editSheet("עריכת "+VK[vk].name,{num:x.num,respId:x.respId||""},[{k:"num",l:VK[vk].numL,req:1,max:30},{k:"respId",l:"אחראי",t:"who",none:x.respName||"—"}],
      V=>{if(nmrEv().some(z=>z.id!==x.id&&String(z.num)===V.num)){toast("כבר קיים "+VK[vk].name+" עם המספר הזה");return false;}
        const o={num:V.num,editedBy:uid,editedByName:(me&&me.name)||"",editedAt:Date.now()};if(V.respId&&V.respId!==x.respId){const so=soldierById(V.respId);if(so){o.respId=so.id;o.respName=so.name;o.respMember="";}}
        return patch("events/"+x.id,o);});dd.append(eb);}
    dd.append(delBtn(async()=>{await remove("events/"+x.id);location.hash=vk;},"מחיקת ה"+VK[vk].name));
    ndFaults(x);
  }
  /* faults on a vehicle (נמ"ר / טנק / רכב): open ones on top, a tap marks fixed; fixed ones are kept below */
  let ndShowOld=false;
  const vfSave=(x,arr)=>patch("events/"+x.id,{faults:arr});
  function ndFaults(x){
    const F=x.faults||[],O=F.filter(f=>!f.fixed).sort((a,b)=>(b.at||0)-(a.at||0)),D=F.filter(f=>f.fixed).sort((a,b)=>(b.fixedAt||0)-(a.fixedAt||0));
    $("ndFltN").textContent=O.length?O.length+" פתוחות":"אין תקלות פתוחות";$("ndFlt").classList.toggle("has",O.length>0);
    // the faults box shows only when there are faults or one is being written (the add button sits next to "הוספת פריט")
    $("ndFlt").hidden=!O.length&&!D.length&&$("ndFltForm").hidden;
    const row=(f,old)=>{const li=el("li");const info=el("div","info");info.append(el("div","n1",f.desc||""));
      info.append(el("div","n3",(f.byName||"")+(f.at?" · "+shortD(key(new Date(f.at))):"")+(old&&f.fixedAt?" · תוקנה ע\"י "+(f.fixedByName||"?")+" · "+shortD(key(new Date(f.fixedAt))):"")));
      const b=el("button",old?"linkbtn":"ghost sm",old?"פתיחה מחדש":"✓ תוקנה");b.type="button";
      b.onclick=()=>{const arr=(x.faults||[]).map(z=>z.id===f.id?Object.assign({},z,old?{fixed:false,fixedAt:0,fixedBy:"",fixedByName:""}:{fixed:true,fixedAt:Date.now(),fixedBy:uid,fixedByName:(me&&me.name)||""}):z);vfSave(x,arr);if(!old)toast("✓ התקלה סומנה כמתוקנת");};
      const ac=el("div","abacts");ac.append(edBtn(()=>editSheet("עריכת תקלה",f,[{k:"desc",l:"מה התקלה",t:"area",req:1,max:200}],V=>vfSave(x,(x.faults||[]).map(z=>z.id===f.id?Object.assign({},z,{desc:V.desc}):z)))),b);
      li.append(info,ac);if(old)li.append(delBtn(()=>vfSave(x,(x.faults||[]).filter(z=>z.id!==f.id))));return li;};
    const ul=$("ndFltList");ul.textContent="";O.forEach(f=>ul.append(row(f,false)));
    const ob=$("ndFltOld");ob.hidden=!D.length;ob.textContent=(ndShowOld?"▾ ":"‹ ")+"תקלות שתוקנו ("+D.length+")";
    const ol=$("ndFltOldList");ol.hidden=!ndShowOld||!D.length;ol.textContent="";if(ndShowOld)D.slice(0,30).forEach(f=>ol.append(row(f,true)));
    ob.onclick=()=>{ndShowOld=!ndShowOld;ndFaults(x);};
    $("ndFltForm").onsubmit=e=>{e.preventDefault();const d=$("ndFltIn").value.trim();if(!d){$("ndFltIn").focus();return;}
      $("ndFltIn").value="";$("ndFltForm").hidden=true;$("ndFltOpen").hidden=false;vfSave(x,(x.faults||[]).concat([{id:newId(),desc:d,fixed:false,note:"",at:Date.now(),by:uid,byName:(me&&me.name)||""}]));};
  }

  /* ---------- פערים: all notes on soldiers and weapons ---------- */
  // send a list as a WhatsApp message (opens WhatsApp with the text ready; you pick the chat)
  function viewName(){const cv=curView();let u=cv&&cv!=="*"?unitById(cv):null;if(!u)u=me&&me.unitId&&unitById(me.unitId);
    if(!u)return "";const k=LV[u.depth-1];return lvText(k,u.path[k],u.path);}
  function sendWA(text){location.href="https://wa.me/?text="+encodeURIComponent(text);}
  const waDate=t=>{const d=new Date(t);return String(d.getDate()).padStart(2,"0")+"."+String(d.getMonth()+1).padStart(2,"0")+"."+d.getFullYear();};
  $("wrWa").onclick=()=>{
    const open=wearEv().filter(x=>x.status!=="done").sort((a,b)=>(a.at||0)-(b.at||0));
    if(!open.length){toast("אין בלאי פתוח לשליחה");return;}
    const L=["*בלאי פתוח"+(viewName()?" – "+viewName():"")+"*",waDate(Date.now()),""];
    const line=(x,i)=>{const s=x.soldierId&&soldiers.find(z=>z.id===x.soldierId);return (i+1)+". "+(x.item||"בלאי")+" – "+(s?s.name:(x.ownerName||"ללא שם"))+(x.why?" ("+x.why+")":"");};
    // a company list (רס"פ): one block per platoon
    const plat=x=>{const p=x.unit||{};return p.m?lvText("m",p.m,p):"";},G=new Map();open.forEach(x=>{const k=plat(x);if(!G.has(k))G.set(k,[]);G.get(k).push(x);});
    if(G.size>1){[...G.entries()].sort((a,b)=>(a[0]||"\uffff").localeCompare(b[0]||"\uffff","he",{numeric:true})).forEach(([k,X])=>{L.push("*"+(k||"פלוגתי")+"* ("+X.length+")");X.forEach((x,i)=>L.push(line(x,i)));L.push("");});L.pop();}
    else open.forEach((x,i)=>L.push(line(x,i)));
    {const S=wearSummary(open);if(S.length){L.push("","*סיכום לפי סוג*");S.forEach(([n,nm])=>L.push(n+" "+nm));}}
    L.push("","סה\"כ "+open.length+" פריטים");
    sendWA(L.join("\n"));
  };
  // "דוח צ": every item of the displayed unit, grouped by type, with who holds it and whether it's stored
  // how the דוח צ marks on-him / stored: words or ✅ / ❌, set per unit (the closest unit that chose wins)
  function zStyleFor(path){
    if(path){const own=units.filter(u=>u.zStyle&&sameUpTo(path,u.path,u.depth)).sort((a,b)=>b.depth-a.depth)[0];if(own)return own.zStyle;}
    try{const l=localStorage.getItem("zStyle");if(l)return l;}catch(_){}
    return "emoji"; // ✅ / ❌ unless the unit chose words
  }
  const isRatak=u=>!!u&&/^א['׳"]?$/.test(String(u.p||"").replace(/^פלוגה\s*/,"").trim())&&/רתק/.test(String(u.m||""));
  $("vfWa").onclick=()=>{
    const W=vis(weapons);if(!W.length){toast('אין אמל"ח לשליחה');return;}
    const ownM=new Map(),sm=new Map(soldiers.map(z=>[z.id,z]));
    const own=w=>{if(ownM.has(w.id))return ownM.get(w.id);let r;if(w.ownerMember)r=w.ownerMember===uid?((me&&me.name)||""):(w.ownerName||"");else{const o=w.owner&&sm.get(w.owner);r=o?o.name:"";}ownM.set(w.id,r);return r;};
    const G={};W.forEach(w=>{const t=wType(w.type)||"אחר";(G[t]=G[t]||[]).push(w);});
    const types=Object.keys(G).sort((a,b)=>(G[b].length-G[a].length)||a.localeCompare(b,"he"));
    const cv=curView();let u=cv&&cv!=="*"?unitById(cv):null;if(!u)u=me&&me.unitId&&unitById(me.unitId);
    const uname=u?u.path[LV[u.depth-1]]:"";
    const d=new Date(),dd=String(d.getDate()).padStart(2,"0")+"/"+String(d.getMonth()+1).padStart(2,"0");
    const L=["*דוח צ"+(uname?" "+uname:"")+"*","*"+dd+"*"];
    types.forEach(t=>{
      L.push("","*"+t+"* ("+G[t].length+")");
      G[t].sort((a,b)=>(own(a)||"ת").localeCompare(own(b)||"ת","he")).forEach(w=>{
        const o=own(w),n=w.num||"ללא מספר",f=openFaults(w).length?" ⚠ תקלה":"";
        // מחלקת הרתק, פלוגה א: ✅ on him, ❌ stored
        if(zStyleFor(w.unit)==="emoji"){L.push((o||"לא חתום")+" - "+n+" "+(w.stored?"❌":"✅")+f);return;}
        L.push(o?o+" - "+n+". "+(w.stored?"מאופסן":"עליו")+f:"לא חתום - "+n+(w.stored?". מאופסן":"")+f);});
    });
    sendWA(L.join("\n"));
  };
  $("openZR").onclick=()=>{$("zrQ").value="";$("zrQx").hidden=true;location.hash="zreport";};
  $("zrQ").oninput=()=>{$("zrQx").hidden=!$("zrQ").value;renderZR();};
  $("zrQx").onclick=e=>{e.preventDefault();$("zrQ").value="";$("zrQx").hidden=true;renderZR();$("zrQ").focus();};
  function renderZR(){
    if($("v-zr").hidden)return;
    const ownM=new Map(),sm=new Map(soldiers.map(z=>[z.id,z]));
    const own=w=>{if(ownM.has(w.id))return ownM.get(w.id);let r;if(w.ownerMember)r=w.ownerMember===uid?((me&&me.name)||""):(w.ownerName||"");else{const o=w.owner&&sm.get(w.owner);r=o?o.name:"";}ownM.set(w.id,r);return r;};
    const q=$("zrQ").value.trim().toLowerCase();
    const W=vis(weapons).filter(w=>!q||(wType(w.type)+" "+(w.num||"")+" "+(own(w)||"לא חתום")).toLowerCase().includes(q));
    const G={};W.forEach(w=>{const t=wType(w.type)||"אחר";(G[t]=G[t]||[]).push(w);});
    const types=Object.keys(G).sort((a,b)=>(G[b].length-G[a].length)||a.localeCompare(b,"he"));
    const st=W.filter(w=>w.stored).length;
    $("zrCount").textContent=W.length||"";$("zrEmpty").hidden=W.length>0;$("zrEmpty").textContent=q?"לא נמצא פריט שמתאים לחיפוש.":'אין אמל"ח במסגרת המוצגת.';
    $("zrSum").textContent=W.length?"עליו "+(W.length-st)+" · מאופסן "+st:"";
    const box=$("zrBox");box.textContent="";
    types.forEach(t=>{
      box.append(el("h2","sec",t+" ("+G[t].reduce((n,w)=>n+wq(w),0)+")"));
      const ul=el("ul","list");
      G[t].sort((a,b)=>(own(a)||"ת").localeCompare(own(b)||"ת","he")).forEach(w=>{
        const li=el("li","zrrow");const ic=el("div","wicon");svgSet(ic,weaponIcon(w.type));
        const info=el("div","info");const o=own(w);
        info.append(el("div","n1",(o||"לא חתום")+(wq(w)>1?" · ×"+wq(w):"")),el("div","n2","\u2066"+(w.num||"ללא מספר")+"\u2069"+(openFaults(w).length?" · ⚠ תקלה":"")));
        const sw=el("button","stsw");sw.type="button";sw.setAttribute("aria-pressed",String(!!w.stored));
        sw.setAttribute("aria-label",(w.stored?"מאופסן":"עליו")+" – לחצו לשינוי");
        sw.append(el("span","a","עליו"),el("span","b","מאופסן"),el("span","k"));
        sw.onclick=()=>{const v=!w.stored;w.stored=v;sw.setAttribute("aria-pressed",String(v));haptic(v);
          patch("weapons/"+w.id,v?{stored:true,storedAt:Date.now()}:{stored:false,storedAt:0});
          const s2=W.filter(x=>x.stored).length;$("zrSum").textContent="עליו "+(W.length-s2)+" · מאופסן "+s2;};
        const del=el("button","zrdel");del.type="button";del.setAttribute("aria-label","מחיקת "+wType(w.type)+" "+(w.num||""));del.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>';
        let dt;del.onclick=()=>{if(!del.classList.contains("armed")){del.classList.add("armed");del.textContent="למחוק?";dt=setTimeout(()=>{del.classList.remove("armed");del.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>';},3000);return;}
          clearTimeout(dt);li.remove();remove("weapons/"+w.id);toast(wType(w.type)+" "+(w.num||"")+" נמחק");};
        li.append(ic,info,sw,del);ul.append(li);});
      box.append(ul);
    });
  }
  $("alWa").onclick=()=>{
    const W=vis(weapons),F=W.filter(w=>openFaults(w).length),U=W.filter(w=>isFree(w));
    if(!F.length&&!U.length){toast("אין התראות לשליחה");return;}
    const own=w=>{const o=w.owner&&soldiers.find(z=>z.id===w.owner);return o?o.name:(w.ownerName||"");};
    const L=['*התראות אמל"ח'+(viewName()?" – "+viewName():"")+"*",waDate(Date.now())];
    if(F.length){L.push("","*תקלות פתוחות ("+F.length+")*");F.forEach(w=>{const of=openFaults(w);
      L.push("• "+wType(w.type)+" "+(w.num||"")+(own(w)?" ("+own(w)+")":"")+": "+of.map(f=>f.desc).join(" · "));});}
    if(U.length){L.push("","*נשקים לא חתומים ("+U.length+")*");U.forEach(w=>L.push("• "+wType(w.type)+" "+(w.num||"")+(lastOwnerOf(w)?" (חתום אחרון: "+lastOwnerOf(w)+")":"")));}
    sendWA(L.join("\n"));
  };
  $("gpWa").onclick=()=>{
    let S=vis(soldiers).filter(x=>sNotes(x).length).sort((a,b)=>(a.squad||"ת").localeCompare(b.squad||"ת","he")||(a.name||"").localeCompare(b.name||"","he"));
    let W=vis(weapons).filter(w=>(w.notes||"").trim());
    if(gpF){S=S.filter(x=>x.id===gpF);W=W.filter(w=>w.owner===gpF);}
    if(!S.length&&!W.length){toast("אין פערים לשליחה");return;}
    const fs0=gpF&&soldiers.find(z=>z.id===gpF);const L=["*פערים"+(fs0?" – "+fs0.name:(viewName()?" – "+viewName():""))+"*",waDate(Date.now())];
    if(S.length){L.push("","*חיילים*");S.forEach(x=>{const N=sNotes(x);
      if(N.length===1)L.push("• "+x.name+": "+N[0].text);else{L.push("• "+x.name+":");N.forEach(g=>L.push("   – "+g.text));}});}
    if(W.length){L.push("",'*אמל"ח*');W.forEach(w=>{const o=w.owner&&soldiers.find(z=>z.id===w.owner);
      L.push("• "+wType(w.type)+" "+(w.num||"")+(o?" ("+o.name+")":(w.ownerName?" ("+w.ownerName+")":""))+": "+w.notes);});}
    sendWA(L.join("\n"));
  };
  let gpF="";
  $("gpF").onchange=()=>{gpF=$("gpF").value;renderGaps();};
  function renderGaps(){
    try{frmDraw();}catch(_){}
    let S=vis(soldiers).filter(x=>sNotes(x).length).sort((a,b)=>(a.squad||"ת").localeCompare(b.squad||"ת","he")||(a.name||"").localeCompare(b.name||"","he"));
    let W=vis(weapons).filter(w=>(w.notes||"").trim()).sort((a,b)=>wType(a.type).localeCompare(wType(b.type),"he"));
    const n=S.reduce((t,x)=>t+sNotes(x).length,0)+W.length;$("cntGp").textContent=n?n+" פתוחים":"אין פערים";
    {const ns=S.length,gb=$("gapBadge");gb.hidden=!ns;gb.textContent="⚠ "+ns;gb.title=ns+" חיילים עם פערים";}
    if($("v-gaps").hidden)return;
    $("gpCount").textContent=n||"";
    {// filter by soldier: everyone with a note or a weapon note
      const sel=$("gpF"),ids=new Set(S.map(x=>x.id));W.forEach(w=>{if(w.owner&&soldiers.some(z=>z.id===w.owner))ids.add(w.owner);});
      const opts=[...ids].map(id=>soldiers.find(z=>z.id===id)).filter(Boolean).sort((a,b)=>(a.name||"").localeCompare(b.name||"","he"));
      if(gpF&&!ids.has(gpF))gpF="";
      sel.textContent="";const o0=el("option",null,"כולם ("+n+")");o0.value="";sel.append(o0);
      opts.forEach(x=>{const k=sNotes(x).length+W.filter(w=>w.owner===x.id).length;const o=el("option",null,x.name+" ("+k+")");o.value=x.id;sel.append(o);});
      sel.value=gpF;$("gpFWrap").hidden=!opts.length;
      if(gpF){S=S.filter(x=>x.id===gpF);W=W.filter(w=>w.owner===gpF);}}
    const done=(path,data,label)=>{const b=el("button","ghost sm","✓ טופל");b.type="button";
      b.onclick=e=>{e.stopPropagation();if(!b.classList.contains("armed")){b.classList.add("armed");b.textContent="למחוק את ההערה?";setTimeout(()=>{b.classList.remove("armed");b.textContent="✓ טופל";},3000);return;}
        patch(path,data).then(ok=>{if(ok)toast(label+" – ההערה נמחקה");});};return b;};
    const us=$("gpS");us.textContent="";
    S.forEach(x=>sNotes(x).forEach(g=>{const li=el("li","tap gaprow");li.onclick=()=>{location.hash="soldier-"+x.id;};
      const info=el("div","info");const n1=el("div","n1");n1.append(el("span","ndot")," "+x.name);
      info.append(n1,el("div","gapnote",g.text),el("div","n3",[x.squad?"כיתה "+x.squad:"",x.role&&x.role!=="חייל"?x.role:"",g.at?new Date(g.at).toLocaleDateString("he-IL"):""].filter(Boolean).join(" · ")));
      const b=done("",null,x.name);b.onclick=e=>{e.stopPropagation();if(!b.classList.contains("armed")){b.classList.add("armed");b.textContent="למחוק את ההערה?";setTimeout(()=>{b.classList.remove("armed");b.textContent="✓ טופל";},3000);return;}
        delNote(x,g.id).then(ok=>{if(ok)toast(x.name+" – ההערה נמחקה");});};
      const ed=edBtn(()=>editSheet("עריכת פער · "+x.name,{text:g.text},[{k:"text",l:"הפער",t:"area",req:1,max:300}],
        V=>g.id==="_old"?patch("soldiers/"+x.id,{note:V.text}):patch("soldiers/"+x.id,{gaps:(x.gaps||[]).map(z=>z.id===g.id?Object.assign({},z,{text:V.text}):z)})));
      const bx=el("div","gpacts");bx.append(ed,b);li.append(info,bx);us.append(li);}));
    const uw=$("gpW");uw.textContent="";
    W.forEach(w=>{const li=el("li","gaprow");const o=w.owner&&soldiers.find(z=>z.id===w.owner);
      if(o){li.classList.add("tap");li.onclick=()=>{location.hash="soldier-"+o.id;};}
      const info=el("div","info");const n1=el("div","n1");n1.append(el("span","ndot")," "+wType(w.type)+" ","⁦"+(w.num||"")+"⁩");
      info.append(n1,el("div","gapnote",w.notes),el("div","n3",o?"שייך ל: "+o.name:(w.ownerName?"שייך ל: "+w.ownerName:"לא חתום")));
      const bx=el("div","gpacts");bx.append(edBtn(()=>editSheet("עריכת פער · "+wType(w.type)+" "+(w.num||""),{notes:w.notes},[{k:"notes",l:"הפער",t:"area",req:1,max:300}],V=>patch("weapons/"+w.id,{notes:V.notes}))),
        done("weapons/"+w.id,{notes:""},wType(w.type)+" "+(w.num||"")));
      li.append(info,bx);uw.append(li);});
    $("gpSH").hidden=!S.length;$("gpWH").hidden=!W.length;$("gpEmpty").hidden=n>0;
  }

  /* ---------- בקש"צים / רפואה screens (same screen, two data sources) ---------- */
  function medEv(){return visRO(events).filter(x=>x.kind==="med");}
  function reqScreen(o){ // o: {v,P,Q,src,base,title,noun,toastNoun,extra}
    const $$=x=>$(o.P+x),$q=x=>$(o.Q+x);let tab="pending";
    function render(){
      const t=todayKey(),R=o.src();
      const pend=R.filter(r=>isPend(r)),appr=R.filter(r=>r.status==="approved"&&(r.to||r.from||"")>=t);
      if(alFocusId&&!$(o.v).hidden){const it=R.find(r=>r.id===alFocusId);if(it){tab=pend.includes(it)?"pending":appr.includes(it)?"approved":"past";$$("Q").value="";}}
      const outNow=appr.filter(reqOutNow).length;
      $(o.cnt).textContent=pend.length?pend.length+" ממתינים":(outNow?outNow+" בחוץ עכשיו":"אין ממתינים");
      {const np=pend.filter(r=>canDecideReq(r.unit)).length,b=$(o.badge);b.hidden=!np;b.textContent=np;}
      if($(o.v).hidden)return;
      $$("N-pending").textContent=pend.length?"("+pend.length+")":"";$$("N-approved").textContent=appr.length?"("+appr.length+")":"";
      $$("Tabs").querySelectorAll("button").forEach(b=>b.classList.toggle("on",b.dataset.t===tab));
      let L=tab==="pending"?pend.slice().sort((a,b)=>(b.imp||0)-(a.imp||0)||(a.from||"").localeCompare(b.from||""))
        :tab==="approved"?appr.slice().sort((a,b)=>(reqOutNow(b)-reqOutNow(a))||(a.from||"").localeCompare(b.from||"")||(a.fromTime||"").localeCompare(b.fromTime||""))
        :R.filter(r=>!pend.includes(r)&&!appr.includes(r)).sort((a,b)=>(b.from||"").localeCompare(a.from||""));
      const q=$$("Q").value.trim();
      if(q)L=L.filter(r=>{const so=soldierById(r.soldierId);return ((so&&so.name)||r.sname||"").includes(q)||(r.reason||"").includes(q)||(r.notes||"").includes(q);});
      $$("Count").textContent=pend.length||"";
      const box=$$("List");box.textContent="";
      L.slice(0,tab==="past"?150:500).forEach(r=>box.append(reqCard(r,true,o.base)));
      const e=$$("Empty");e.hidden=L.length>0;e.textContent=q?"לא נמצא.":tab==="pending"?"אין "+o.noun+" שממתינים לאישור.":tab==="approved"?"אין "+o.noun+" מאושרים קרובים.":"אין היסטוריה עדיין.";
    }
    $$("Tabs").onclick=e=>{const b=e.target.closest("button");if(!b)return;tab=b.dataset.t;render();};
    $$("Q").oninput=render;
    const form=$(o.form),open=$(o.open);
    const reset=()=>{form.reset();showErr(o.Q+"Err","");form.hidden=true;open.hidden=false;};
    open.onclick=()=>{makePicker(o.P+"Pick","חיפוש חייל…",true);form.hidden=false;open.hidden=true;$q("From").value=key(new Date());showErr(o.Q+"Err","");};
    $(o.cancel).onclick=reset;
    form.onsubmit=async e=>{
      e.preventDefault();const pk=pickers[o.P+"Pick"],pp=pickedPerson(pk&&pk.value),s=pp&&pp.soldier;
      if(!s)return showErr(o.Q+"Err","בחרו חייל מהרשימה.");
      const from=$q("From").value,to=$q("To").value||from;
      if(to<from)return showErr(o.Q+"Err","תאריך הסיום מוקדם מתאריך ההתחלה.");
      const fromTime=$q("FromT").value,toTime=$q("ToT").value;
      if(to===from&&fromTime&&toTime&&toTime<=fromTime)return showErr(o.Q+"Err","שעת החזרה מוקדמת משעת היציאה.");
      const btn=e.submitter;if(btn)btn.disabled=true;
      const ok=await write(o.base+"/"+newId(),Object.assign({soldierId:s.id,unit:s.unit,from,to,fromTime,toTime,reason:$q("Reason").value.trim(),imp:Number($q("Imp").value),notes:$q("Notes").value.trim(),status:"pending",decidedBy:"",addedBy:uid,addedByName:(me&&me.name)||"",at:Date.now()},o.extra||{},o.extra?{date:from}:{}),o.Q+"Err");
      if(btn)btn.disabled=false;if(ok){reset();tab="pending";toast(o.toastNoun+" של "+s.name+" נשמר");render();}
    };
    $$("Wa").onclick=()=>{
      const t=todayKey(),R=o.src(),nm=r=>{const so=soldierById(r.soldierId);return so?so.name:(r.sname||"?");};
      const pend=R.filter(r=>isPend(r)).sort((a,b)=>(a.from||"").localeCompare(b.from||""));
      const appr=R.filter(r=>r.status==="approved"&&(r.to||r.from||"")>=t).sort((a,b)=>(a.from||"").localeCompare(b.from||""));
      if(!pend.length&&!appr.length){toast("אין מה לשלוח");return;}
      const line=r=>"• "+nm(r)+" – "+reqWhen(r).replace(/[⁦⁩]/g,"")+(r.reason?" – "+r.reason:"");
      const L=["*"+o.title+(viewName()?" – "+viewName():"")+"*",waDate(Date.now())];
      if(pend.length){L.push("","*ממתינים לאישור*");pend.forEach(r=>L.push(line(r)));}
      if(appr.length){L.push("","*מאושרים*");appr.forEach(r=>L.push(line(r)));}
      sendWA(L.join("\n"));
    };
    render.open=q=>{tab="pending";$$("Q").value=q||"";location.hash=o.v.slice(2);render();};
    return render;
  }
  const renderReqList=reqScreen({v:"v-reqs",P:"rq",Q:"q",cnt:"cntRq",badge:"rqBadge",form:"formRQ",open:"openRQ",cancel:"cancelRQ",src:()=>vis(requests),base:"requests",title:'בקש"צים',noun:'בקש"צים',toastNoun:'הבקש"צ'});
  const renderMedList=reqScreen({v:"v-med",P:"md",Q:"mq",cnt:"cntMd",badge:"mdBadge",form:"formMD",open:"openMD",cancel:"cancelMD",src:medEv,base:"events",title:"רפואה",noun:"פניות",toastNoun:"הפנייה הרפואית",extra:{kind:"med"}});

  /* ---------- כושר: fitness results and each soldier's progress ---------- */
  // better: "low" = less is better (times), "high" = more is better
  const FIT_PRESETS=[["ריצת 3 ק\"מ","time"],["ריצת 2 ק\"מ","time"],["ריצת 1 ק\"מ","time"],["ספרינטים","time"],["מתח","count"],["מקבילים","count"],["טראפ בר","count"],["זריזות","time"],["שכיבות סמיכה","count"],["כפיפות בטן","count"],["ציון סופי","count"],["עבר / לא עבר","pass"]];
  const FIT_PASS="עבר / לא עבר",FIT_SCORE="ציון סופי";
  // order of categories on a soldier's card
  const fitRank=a=>{const L=[/ריצ/,/מתח/,/מקביל/,/טראפ/,/זריז/,/ספרינט/,/שכיב/,/בטן/];for(let i=0;i<L.length;i++)if(L[i].test(a))return i;return a===FIT_SCORE?50:40;};
  // a time of 0:00 means "didn't do it", never "ran it in 0 seconds" — such results are left out everywhere
  let fitC={a:null,r:null};
  const isZero=v=>v!==""&&v!=null&&+v===0;
  const fitEv=()=>{const a=visRO(events);if(fitC.a===a)return fitC.r;
    const r=a.filter(x=>x.kind==="fit").map(x=>{const t=x.mtype||(FIT_PRESETS.find(p=>p[0]===x.act)||[])[1];
      if(t!=="time"||!x.results||!Object.values(x.results).some(isZero))return x;
      const o={};for(const k in x.results)if(!isZero(x.results[k]))o[k]=x.results[k];return Object.assign({},x,{results:o});});
    fitC={a,r};return r;};
  const fitBetter=t=>t==="time"?"low":"high";
  const passVal=v=>{v=String(v||"").trim();if(!v)return null;if(/לא|^x$|✗|✘|נכשל/i.test(v))return 0;if(/עו?בר|^v$|✓|✔|כן/i.test(v))return 1;return null;};
  function fitActs(){const m=new Map();FIT_PRESETS.forEach(([n,t])=>m.set(n,t));fitEv().forEach(x=>{if(x.act&&!m.has(x.act))m.set(x.act,x.mtype||"count");});return m;}
  function parseFit(v,t){if(t==="time"){const x=parseFit0(v,t);return x===0?null:x;}return parseFit0(v,t);}
  function parseFit0(v,t){if(t==="pass")return passVal(v);v=String(v||"").trim().replace(",",".");if(!v)return null;
    if(t==="time"){let m=v.match(/^(\d{1,2}):(\d{1,2}):(\d{1,2})(?:\.\d+)?$/);if(m)return +m[1]*3600+ +m[2]*60+ +m[3];
      m=v.match(/^(\d{1,3}):(\d{1,2})\.(\d)\d*$/);if(m)return +m[1]*60+ +m[2]+ +m[3]/10;
      m=v.match(/^(\d{1,3})[:.'’ ](\d{1,2})$/);if(m)return +m[1]*60+ +m[2];
      if(/^\d{3,4}$/.test(v))return +v.slice(0,-2)*60+ +v.slice(-2);if(/^\d{1,2}$/.test(v))return +v*60;return null;}
    const n=Number(v);return isFinite(n)&&n>=0?n:null;}
  const fmtFit=(v,t)=>{if(v==null)return "";if(t==="pass")return v?"עבר":"לא עבר";
    if(t==="time"){const tot=Math.round(v*10)/10,h=Math.floor(tot/3600),mi=Math.floor((tot%3600)/60),se=tot%60,ss=(se<10?"0":"")+(Number.isInteger(se)?se:se.toFixed(1));return (h?h+":"+String(mi).padStart(2,"0"):mi)+":"+ss;}
    return String(+(+v).toFixed(2));};
  let ftTab="dash",ftOpen=null,ftDashAnim=true;
  // all measurements of one activity, oldest first: [{date,v,at}] per soldier
  function fitSeries(act){const M=new Map();
    fitEv().filter(x=>x.act===act).sort((a,b)=>(a.date||"").localeCompare(b.date||"")||(a.at||0)-(b.at||0)).forEach(x=>{
      Object.entries(x.results||{}).forEach(([sid,v])=>{if(v==null||v==="")return;if(!M.has(sid))M.set(sid,[]);M.get(sid).push({date:x.date,v:+v,id:x.id});});});
    return M;}
  /* ---------- כושר overview: the unit at a glance, with an opening animation ---------- */
  let ftDashSig="";
  function renderFitDash(){
    const box=$("ftDash"),E=fitEv(),S=fitSoldiers("*"),ids=new Set(S.map(s=>s.id)),acts=fitActs();
    const sig=[verE,verS,S.length].join("|");if(sig===ftDashSig&&box.firstChild)return;ftDashSig=sig;
    const anim=ftDashAnim&&!(window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches);ftDashAnim=false;
    const A=(n,k,o)=>{if(anim)wa(n,k,o);};
    box.textContent="";
    if(!E.length&&!trEv().length){box.append(el("div","fdempty","עוד אין מדידות או אימונים. מוסיפים מדידה בלשונית \"מדידות\" או אימון בלשונית \"אימונים\"."));return;}
    const sorted=E.slice().sort((a,b)=>(a.date||"").localeCompare(b.date||"")||(a.at||0)-(b.at||0)),last=sorted[sorted.length-1];
    // 1. three numbers on top
    {const k=el("div","fdk");
      // the last test day as a whole (all its activities), not just the last activity entered
      const day=last&&last.date,dayEv=day?sorted.filter(x=>x.date===day):[],who=new Set();
      dayEv.forEach(x=>Object.entries(x.results||{}).forEach(([sid,v])=>{if(ids.has(sid)&&v!==""&&v!=null)who.add(sid);}));
      const did=who.size;
      const t1=el("div");t1.append(vzRingS([[did,"ok"],[Math.max(0,S.length-did),"mute"]],S.length?Math.round(did/S.length*100)+"%":"—",anim),el("span",null,day?"נמדדו במבדק "+fmtG(day).slice(0,-5)+(dayEv.length>1?" · "+dayEv.length+" מקצים":""):"נמדדו"));
      const wk=key(addD(new Date(),-6)),T=trEv().filter(x=>(x.date||"")>=wk);
      const part=T.length?Math.round(T.reduce((a,x)=>{const ex=trEx(x),el_=S.filter(s=>!ex[s.id]);return a+(el_.length?Object.keys(trDid(x)).filter(i=>ids.has(i)).length/el_.length:0);},0)/T.length*100):null;
      const t2=el("div"),b2=el("b",null,String(T.length));t2.append(b2,el("span",null,"אימונים השבוע"));if(anim&&T.length>1)countUp(b2,String(T.length));
      const t3=el("div"),b3=el("b",null,part==null?"—":part+"%");t3.append(b3,el("span",null,"השתתפות"));if(anim&&part)countUp(b3,part+"%");
      if(day){t1.classList.add("tap");t1.setAttribute("role","button");t1.tabIndex=0;t1.setAttribute("aria-label","תוצאות כולם במבדק "+fmtG(day));t1.onclick=()=>{ftTab="res";ftDay=day;ftDayAct=null;$("ftDQ").value="";renderFit();scrollTo({top:0});};}
      [t2,t3].forEach(t=>{if(!trEv().length)return;t.classList.add("tap");t.setAttribute("role","button");t.tabIndex=0;t.onclick=()=>fdOpenTrain(S);});
      k.append(t1,t2,t3);box.append(k);A(k,[{opacity:0,transform:"translateY(10px)"},{opacity:1,transform:"none"}],{duration:450,easing:M_OUT,fill:"backwards"});}
    // 2. one card per activity: latest average, best, change, the trend, and how the results spread
    const byAct=new Map();sorted.forEach(x=>{if(!x.act||x.act===FIT_SCORE)return;if(!byAct.has(x.act))byAct.set(x.act,[]);byAct.get(x.act).push(x);});
    [...byAct.entries()].sort((a,b)=>fitRank(a[0])-fitRank(b[0])).forEach(([act,L],ci)=>{
      const t=acts.get(act)||"count",low=fitBetter(t)==="low";
      const vals=x=>Object.entries(x.results||{}).filter(([sid,v])=>ids.has(sid)&&v!==""&&v!=null).map(([sid,v])=>[sid,+v]).filter(([,v])=>isFinite(v));
      const avg=x=>{const v=vals(x).map(a=>a[1]);return v.length?v.reduce((a,b)=>a+b,0)/v.length:null;};
      const pts=L.map(x=>({d:x.date,v:avg(x)})).filter(p=>p.v!=null).slice(-8);
      const cur=L[L.length-1],cv=vals(cur),ca=avg(cur),prev=L.length>1?avg(L[L.length-2]):null;
      const c=el("div","fdc"),h=el("h3");h.append(act,el("small",null,fmtG(cur.date)+" · "+cv.length+" נמדדו"));c.append(h);
      const row=el("div","fdrow");
      if(t==="pass"){const ok=cv.filter(([,v])=>v===1).length;row.append(fdStat(cv.length?Math.round(ok/cv.length*100)+"%":"—","עברו"),fdStat(String(ok),"עברו"),fdStat(String(cv.length-ok),"לא עברו"));}
      else{const best=cv.slice().sort((a,b)=>low?a[1]-b[1]:b[1]-a[1])[0],bs=best&&S.find(s=>s.id===best[0]);
        const ch=prev!=null&&ca!=null?ca-prev:null,better=ch!=null&&(low?ch<0:ch>0),dl=fitDelta(ch,t,act),chTxt=ch==null||Math.abs(ch)<1e-9?"—":(better?"▲ ":"▼ ")+dl.v;
        row.append(fdStat(ca!=null?fmtFit(ca,t):"—","ממוצע"),fdBest(best?fmtFit(best[1],t):"—","הכי טוב"+(bs?" · "+nickOf(bs):"")),fdDelta(chTxt,ch==null||Math.abs(ch)<1e-9?"":dl.u,ch==null||Math.abs(ch)<1e-9?"מהמדידה הקודמת":dl.w+" מהמדידה הקודמת",ch==null?"":better?"up":"dn"));}
      c.append(row);
      if(t!=="pass"){const ch=el("div","fdcharts"),l=el("div"),r=el("div");
        l.append(fdLine(pts,t,low,anim,ci),el("div","fdcap",pts.length>1?"ממוצע לאורך זמן"+(low?" (נמוך = טוב)":""):"עוד מדידה אחת ונראה מגמה"));
        r.append(fdHist(cv.map(a=>a[1]),t,low,anim,ci),el("div","fdcap","פיזור התוצאות"));ch.append(l,r);c.append(ch);}
      c.classList.add("tap");c.setAttribute("role","button");c.tabIndex=0;c.setAttribute("aria-label","תוצאות כולם ב"+act);c.onclick=()=>fdOpenAct(act,L,t,S);
      c.append(el("div","fdmore","לחיצה מציגה את התוצאות של כולם"));
      box.append(c);A(c,[{opacity:0,transform:"translateY(14px)"},{opacity:1,transform:"none"}],{duration:500,delay:120+ci*90,easing:M_OUT,fill:"backwards"});});
    // 3. trainings: the last 6 weeks
    {const T=trEv();if(T.length){const c=el("div","fdc"),h=el("h3");h.append("אימונים",el("small",null,"6 שבועות אחרונים"));c.append(h);
      const W=[];for(let i=5;i>=0;i--){const a=key(addD(new Date(),-7*i-6)),b=key(addD(new Date(),-7*i));const L=T.filter(x=>(x.date||"")>=a&&(x.date||"")<=b);W.push({n:L.length,lab:i?"לפני "+i:"השבוע"});}
      c.append(fdBars(W,anim));c.classList.add("tap");c.setAttribute("role","button");c.tabIndex=0;c.onclick=()=>fdOpenTrain(S);c.append(el("div","fdmore","לחיצה מציגה מי השתתף"));box.append(c);A(c,[{opacity:0},{opacity:1}],{duration:500,delay:300,fill:"backwards"});}}
  }
  // everyone's result in one activity: pick the measurement, ranked best first, change from each soldier's previous result
  function fdOpenAct(act,L,t,S){
    const low=fitBetter(t)==="low",ids=new Set(S.map(s=>s.id)),D=L.filter(x=>Object.keys(x.results||{}).some(k=>ids.has(k)));
    let cur=D.length-1;const b=sheet(act);
    const chips=el("div","fdsdates"),list=el("ul","fdslist"),sum=el("div","fdssum");b.append(chips,sum,list);
    const has=v=>v!=null&&v!==""&&isFinite(+v);
    const go=s=>{closeSheet();location.hash=(madaOnly()?"fitp-":"soldier-")+encodeURIComponent(s.id);};
    const draw=()=>{chips.textContent="";if(D.length>1)D.slice(-6).forEach(x=>{const i=D.indexOf(x),c=el("button","chip"+(i===cur?" on":""),fmtG(x.date).slice(0,-5));c.type="button";c.onclick=()=>{cur=i;draw();};chips.append(c);});
      const x=D[cur]||{},res=x.results||{};
      const prevOf=sid=>{for(let i=cur-1;i>=0;i--){const v=(D[i].results||{})[sid];if(has(v))return +v;}return null;};
      const R_=S.filter(s=>has(res[s.id])).map(s=>({s,v:+res[s.id],p:prevOf(s.id)}));
      if(t==="pass")R_.sort((a,b)=>b.v-a.v||(a.s.name||"").localeCompare(b.s.name||"","he"));else R_.sort((a,b)=>low?a.v-b.v:b.v-a.v);
      const miss=S.filter(s=>!has(res[s.id]));
      sum.textContent="";
      if(R_.length){const V=R_.map(r=>r.v),avg=V.reduce((a,b)=>a+b,0)/V.length;
        sum.append(el("span",null,(t==="pass"?"עברו "+V.filter(v=>v===1).length+" מתוך "+V.length:"ממוצע "+fmtFit(avg,t))+(D.length<2&&x.date?" · "+fmtG(x.date):"")),el("span",null,R_.length+" נמדדו"+(miss.length?" · "+miss.length+" לא":"")));}
      list.textContent="";
      R_.forEach((r,i)=>{const li=el("li","fdsrow tap");li.append(el("span","rk",t==="pass"?"":String(i+1)),el("span","nm",cleanName(r.s.name)));
        if(t==="pass")li.append(el("span","ftpass "+(r.v?"ok":"no"),r.v?"עבר":"לא עבר"),el("span"));
        else{li.append(el("b","rv",fmtFit(r.v,t)));const d=r.p==null?null:r.v-r.p,up=d!=null&&(low?d<0:d>0);
          li.append(el("span","fdsch"+(d==null||Math.abs(d)<1e-9?"":up?" up":" dn"),d==null?"":Math.abs(d)<1e-9?"=":(up?"▲ ":"▼ ")+fitDelta(d,t,act).s));}
        li.onclick=()=>go(r.s);list.append(li);});
      if(miss.length){list.append(el("li","fdshead","לא נמדדו ("+miss.length+")"));miss.forEach(s=>{const li=el("li","fdsrow miss tap");li.append(el("span","rk"),el("span","nm",cleanName(s.name)),el("b","rv","—"),el("span"));li.onclick=()=>go(s);list.append(li);});}
      if(!R_.length&&!miss.length)list.append(el("li","mini","אין תוצאות."));};
    draw();}
  // trainings in the last 6 weeks: how many each soldier attended, out of the ones he was not excused from
  function fdOpenTrain(S){
    const from=key(addD(new Date(),-41)),T=trEv().filter(x=>(x.date||"")>=from),b=sheet("השתתפות באימונים");
    b.append(el("div","fdssum",T.length+" אימונים ב־6 השבועות האחרונים"));const list=el("ul","fdslist");b.append(list);
    const R_=S.map(s=>{let n=0,m=0;T.forEach(x=>{if(trEx(x)[s.id])return;n++;if(trDid(x)[s.id])m++;});return {s,n,m};}).filter(r=>r.n)
      .sort((a,b)=>b.m/b.n-a.m/a.n||b.m-a.m||(a.s.name||"").localeCompare(b.s.name||"","he"));
    R_.forEach(r=>{const li=el("li","fdsrow tap"),p=Math.round(r.m/r.n*100);li.append(el("span","rk"),el("span","nm",cleanName(r.s.name)),el("b","rv",r.m+"/"+r.n),el("span","fdsch"+(p>=80?" up":p<50?" dn":""),p+"%"));
      li.onclick=()=>{closeSheet();location.hash=(madaOnly()?"fitp-":"soldier-")+encodeURIComponent(r.s.id);};list.append(li);});
    if(!R_.length)list.append(el("li","mini","אין אימונים בתקופה הזאת."));}
  // a change between two measurements, with what it counts: seconds/minutes faster or slower, more or fewer reps, points
  function fitDelta(d,t,act){if(d==null)return {v:"",l:"",s:""};const x=Math.abs(d);
    if(t==="time"){const w=d<0?"מהר יותר":"לאט יותר";if(x<60){const v=String(+x.toFixed(1));return {v,u:"שניות",w,s:v+" שנ׳"};}
      const v=fmtFit(x,t);return {v,u:"דקות",w,s:v+" דק׳"};}
    const v=String(+x.toFixed(2)),u=/ציון/.test(act||"")?"נקודות":"חזרות";return {v,u,w:d>0?"יותר":"פחות",s:v+" "+(u==="חזרות"?"חז׳":"נק׳")};}
  // the change stat: number and its unit on one line in one colour, the rest of the sentence under it
  const fdDelta=(v,u,l,cls)=>{const d=el("div"),b=el("b",cls||null,v);if(u)b.append(el("small","fdu"," "+u));d.append(b,el("span",null,l));return d;};
  // categories that are really the same (ריצה / ריצת 3 ק"מ): pick them, give one name, every measurement moves to it;
  // two of them on the same day become one measurement with everyone's results
  function fitMergeOpen(pre){
    const E=fitEv().filter(x=>x.act&&x.act!==FIT_PASS),A=fitActs(),cnt=n=>E.filter(x=>x.act===n).length,ty=n=>A.get(n)||"count";
    const names=[...new Set(E.map(x=>x.act))].sort((x,y)=>cnt(y)-cnt(x)||x.localeCompare(y,"he"));
    const sel=new Set(pre),b=sheet("איחוד קטגוריות");
    b.append(el("div","mini","מסמנים קטגוריות שהן בעצם אותו מבדק, למשל \"ריצה\" ו\"ריצת 3 ק\"מ\", ובוחרים להן שם אחד. כל המדידות שלהן יעברו לשם הזה."));
    const box=el("div","vfmerge");b.append(box);
    const Lb=el("label","f","השם המאוחד");const inp=el("input");inp.type="text";inp.maxLength=40;inp.setAttribute("list","ftMrgL");Lb.append(inp);
    const dl=el("datalist");dl.id="ftMrgL";names.forEach(t=>{const o=el("option");o.value=t;dl.append(o);});
    let typed=false;inp.oninput=()=>{typed=true;upd();};
    const sum=el("div","mini");sum.style.fontWeight="600";const er=el("p","err");er.hidden=true;
    const tName=t=>t==="time"?"זמן":t==="pass"?"עבר/לא עבר":"מספר";
    const upd=()=>{if(!typed){inp.value=[...sel].sort((x,y)=>cnt(y)-cnt(x)||y.length-x.length)[0]||"";}
      const T=new Set([...sel].map(ty)),n=[...sel].reduce((s,t)=>s+cnt(t),0);
      er.hidden=T.size<2;if(T.size>1)er.textContent="אי אפשר לאחד קטגוריה של זמן עם קטגוריה של מספר.";
      sum.textContent=sel.size>1?"יאוחדו "+sel.size+" קטגוריות · "+n+" מדידות":"סמנו לפחות שתי קטגוריות.";sv.disabled=sel.size<2||T.size>1;};
    const draw=()=>{box.textContent="";names.forEach(t=>{const on=sel.has(t),r=el("button","vfmr"+(on?" on":""));r.type="button";
      r.append(el("span","vfmck",on?"✓":""),el("b",null,t),el("span","mini",tName(ty(t))+" · "+cnt(t)+" מדידות"));
      r.onclick=()=>{on?sel.delete(t):sel.add(t);draw();upd();};box.append(r);});};
    const sv=el("button","primary","איחוד");sv.type="button";
    sv.onclick=async()=>{const n=inp.value.trim().replace(/\s+/g," ");if(!n){er.hidden=false;er.textContent="כתבו שם.";return;}
      const t=ty([...sel][0]),L=E.filter(x=>sel.has(x.act));sv.disabled=true;
      // one measurement per day: the one already called by the new name (or the first) keeps everyone's results
      const byDay=new Map();L.forEach(x=>{const k=x.date||x.id;if(!byDay.has(k))byDay.set(k,[]);byDay.get(k).push(x);});
      const ops=[];byDay.forEach(G=>{G.sort((p,q)=>(q.act===n)-(p.act===n)||(p.at||0)-(q.at||0));const keep=G[0],res=Object.assign({},...G.slice(1).reverse().map(x=>x.results||{}),keep.results||{});
        ops.push(["u",keep.id,{act:n,mtype:t,results:res}]);G.slice(1).forEach(x=>ops.push(["d",x.id]));});
      try{for(let i=0;i<ops.length;i+=400){const bt=fs.batch();ops.slice(i,i+400).forEach(([k,id,d])=>k==="u"?bt.update(fs.doc("events/"+id),d):bt.delete(fs.doc("events/"+id)));await qc(bt.commit());}
        closeSheet();toast("אוחדו "+sel.size+" קטגוריות ל\""+n+"\"");ftDashSig="";renderFit();}
      catch(e){console.warn(e);sv.disabled=false;er.hidden=false;er.textContent="השמירה לא הצליחה. בדקו חיבור ונסו שוב.";}};
    const cn=el("button","ghost","ביטול");cn.type="button";cn.onclick=closeSheet;
    b.append(Lb,dl,sum,er,sv,cn);draw();upd();}
  // the best result gets a small gold first-place cup
  const CUP_SVG='<svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="cupg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F6D365"/><stop offset="1" stop-color="#D49A1E"/></linearGradient></defs><path d="M7 3.5h10v4.2a5 5 0 0 1-10 0z" fill="url(#cupg)"/><path d="M7 5H4.2v1.6A3.4 3.4 0 0 0 7.6 10M17 5h2.8v1.6a3.4 3.4 0 0 1-3.4 3.4" fill="none" stroke="#D49A1E" stroke-width="1.6" stroke-linecap="round"/><path d="M10.6 12.4h2.8l.5 4h-3.8z" fill="#D49A1E"/><rect x="7.8" y="16.2" width="8.4" height="3.4" rx="1" fill="url(#cupg)"/><text x="12" y="8.6" font-size="5.6" font-weight="800" text-anchor="middle" fill="#7A5408" font-family="system-ui,sans-serif">1</text></svg>';
  const fdBest=(v,l)=>{const d=el("div","fdbest");const b=el("b");const cup=el("span","fdcup");cup.innerHTML=CUP_SVG;b.append(cup,v);d.append(b,el("span",null,l));return d;};
  const fdStat=(v,l,cls)=>{const d=el("div");d.append(el("b",cls||null,v),el("span",null,l));return d;};
  function vzRingS(segs,center,anim){const keep=vzAnim;vzAnim=anim;try{return vzRing(segs.map(([n,c])=>[n,c]),center,"",!segs.some(s=>s[0]>0));}finally{vzAnim=keep;}}
  function fdLine(pts,t,low,anim,ci){
    const W=200,H=86,P=8;if(pts.length<2){const w=el("div");w.innerHTML='<svg viewBox="0 0 200 86"><line x1="8" x2="192" y1="70" y2="70" style="stroke:var(--line)" stroke-dasharray="3 4"/></svg>';return w.firstChild;}
    const vs=pts.map(p=>p.v),mn=Math.min(...vs),mx=Math.max(...vs),rg=mx-mn||1;
    const X=i=>P+i*(W-2*P)/(pts.length-1),Y=v=>{const r=(v-mn)/rg;return 10+(low?r:1-r)*(H-30);};
    const d=pts.map((p,i)=>(i?"L":"M")+X(i).toFixed(1)+" "+Y(p.v).toFixed(1)).join(" ");
    let s='<svg viewBox="0 0 '+W+' '+H+'" aria-hidden="true" style="direction:ltr"><line x1="'+P+'" x2="'+(W-P)+'" y1="'+(H-16)+'" y2="'+(H-16)+'" style="stroke:var(--line)"/>';
    s+='<path d="'+d+' L'+X(pts.length-1).toFixed(1)+' '+(H-16)+' L'+X(0)+' '+(H-16)+' Z" style="fill:color-mix(in srgb,var(--c1,var(--ok)) 14%,transparent)" class="fda"/>';
    s+='<path d="'+d+'" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="stroke:var(--c1,var(--ok))" class="fdl"/>';
    pts.forEach((p,i)=>{s+='<circle cx="'+X(i).toFixed(1)+'" cy="'+Y(p.v).toFixed(1)+'" r="'+(i===pts.length-1?4:2.6)+'" style="fill:var(--c1,var(--ok));stroke:var(--surface)" stroke-width="1.5" class="fdp"/>';});
    s+='<text x="'+P+'" y="'+(H-2)+'" font-size="9.5" style="fill:var(--muted)">'+fmtG(pts[0].d).slice(0,-5)+'</text><text x="'+(W-P)+'" y="'+(H-2)+'" font-size="9.5" text-anchor="end" style="fill:var(--muted)">'+fmtG(pts[pts.length-1].d).slice(0,-5)+'</text>';
    s+='<text x="'+X(pts.length-1).toFixed(1)+'" y="'+(Y(pts[pts.length-1].v)-8).toFixed(1)+'" font-size="10" font-weight="700" text-anchor="end" style="fill:var(--fg)">'+fmtFit(pts[pts.length-1].v,t)+'</text></svg>';
    const w=el("div");w.innerHTML=s;const svg=w.firstChild;
    if(anim){const l=svg.querySelector(".fdl"),len=l.getTotalLength?0:0;const L=600;l.style.strokeDasharray=L;wa(l,[{strokeDashoffset:L},{strokeDashoffset:0}],{duration:900,delay:250+ci*90,easing:"cubic-bezier(.3,.7,.2,1)",fill:"backwards"});
      wa(svg.querySelector(".fda"),[{opacity:0},{opacity:1}],{duration:500,delay:700+ci*90,fill:"backwards"});
      svg.querySelectorAll(".fdp").forEach((p,i)=>wa(p,[{opacity:0},{opacity:1}],{duration:250,delay:300+ci*90+i*90,fill:"backwards"}));}
    return svg;}
  function fdHist(v,t,low,anim,ci){
    const W=120,H=86;if(!v.length){const w=el("div");w.innerHTML='<svg viewBox="0 0 120 86"></svg>';return w.firstChild;}
    const mn=Math.min(...v),mx=Math.max(...v),n=5,bw=(mx-mn)/n||1,B=new Array(n).fill(0);
    v.forEach(x=>{let i=Math.floor((x-mn)/bw);if(i>=n)i=n-1;B[i]++;});
    // best bucket on the right (RTL reading: right = start), so "good" reads first
    const order=low?B.slice():B.slice().reverse(),top=Math.max(...order);
    let s='<svg viewBox="0 0 '+W+' '+H+'" aria-hidden="true" style="direction:ltr">';
    order.forEach((c,i)=>{const x=W-(i+1)*(W/n)+3,h=c/top*(H-30),y=H-16-h;
      s+='<rect class="fdb" x="'+x.toFixed(1)+'" y="'+y.toFixed(1)+'" width="'+(W/n-6).toFixed(1)+'" height="'+Math.max(h,1.5).toFixed(1)+'" rx="3" style="fill:'+(i===0?"var(--c1,var(--ok))":"var(--c2,var(--info))")+';opacity:'+(c?1:.35)+'"/>';
      if(c)s+='<text x="'+(x+(W/n-6)/2).toFixed(1)+'" y="'+(y-3).toFixed(1)+'" font-size="9" font-weight="700" text-anchor="middle" style="fill:var(--fg)">'+c+'</text>';});
    s+='<text x="'+W+'" y="'+(H-2)+'" font-size="9.5" text-anchor="end" style="fill:var(--muted)">'+fmtFit(low?mn:mx,t)+'</text><text x="0" y="'+(H-2)+'" font-size="9.5" style="fill:var(--muted)">'+fmtFit(low?mx:mn,t)+'</text></svg>';
    const w=el("div");w.innerHTML=s;const svg=w.firstChild;
    if(anim)svg.querySelectorAll(".fdb").forEach((r,i)=>{r.style.transformBox="fill-box";r.style.transformOrigin="50% 100%";wa(r,[{transform:"scaleY(0)"},{transform:"scaleY(1)"}],{duration:550,delay:300+ci*90+i*60,easing:M_OUT,fill:"backwards"});});
    return svg;}
  function fdBars(W,anim){
    const w=320,H=96,top=Math.max(1,...W.map(x=>x.n)),bw=w/W.length;let s='<svg viewBox="0 0 '+w+' '+H+'" aria-hidden="true" style="width:100%;height:auto;direction:ltr">';
    W.forEach((x,i)=>{const X=w-(i+1)*bw+8,h=x.n/top*(H-34),y=H-18-h,last=i===0;
      s+='<rect class="fdb" x="'+X.toFixed(1)+'" y="'+y.toFixed(1)+'" width="'+(bw-16).toFixed(1)+'" height="'+Math.max(h,2).toFixed(1)+'" rx="4" style="fill:'+(last?"var(--c1,var(--ok))":"var(--c2,var(--info))")+'"/>';
      s+='<text x="'+(X+(bw-16)/2).toFixed(1)+'" y="'+(y-4).toFixed(1)+'" font-size="11" font-weight="700" text-anchor="middle" style="fill:var(--fg)">'+x.n+'</text>';
      s+='<text x="'+(X+(bw-16)/2).toFixed(1)+'" y="'+(H-3)+'" font-size="10" text-anchor="middle" style="fill:var(--muted)">'+x.lab+'</text>';});
    s+="</svg>";const d=el("div");d.innerHTML=s;const svg=d.firstChild;
    if(anim)svg.querySelectorAll(".fdb").forEach((r,i)=>{r.style.transformBox="fill-box";r.style.transformOrigin="50% 100%";wa(r,[{transform:"scaleY(0)"},{transform:"scaleY(1)"}],{duration:600,delay:350+i*70,easing:M_OUT,fill:"backwards"});});
    return svg;}
  function renderFit(){
    const E=fitEv();
    {const last=E.slice().sort((a,b)=>(b.date||"").localeCompare(a.date||"")||(b.at||0)-(a.at||0))[0];
      $("cntFt").textContent=last?last.act+" · "+fmtG(last.date).slice(0,-5):"אין מדידות";}
    if($("v-fit").hidden)return;
    $("ftCount").textContent=E.length||"";
    $("ftTabs").querySelectorAll("button").forEach(b=>b.classList.toggle("on",b.dataset.t===ftTab));
    $("ftResTab").hidden=ftTab!=="res";$("ftProgTab").hidden=ftTab!=="prog";$("ftTrTab").hidden=ftTab!=="train";$("ftDashTab").hidden=ftTab!=="dash";
    if(ftTab==="dash")renderFitDash();else if(ftTab==="res")renderFitRes();else if(ftTab==="train")renderTrain();else renderFitProg();
  }

  /* ---------- training sessions: what kind, who did it and who didn't, and who keeps missing which kind ---------- */
  const TR_TYPES=["ריצה","כוח","אינטרוולים","מסע","קרב מגע","גמישות"];
  const trEv=()=>visRO(events).filter(x=>x.kind==="train");
  let trType=null,trOpen=null,trOpenS=null;
  const trDid=x=>x.did||{},trEx=x=>x.ex||{};
  function trDrawTypes(){
    const box=$("trTypes");box.textContent="";
    const used=[...new Set(trEv().map(x=>x.type).filter(t=>t&&!TR_TYPES.includes(t)))];
    TR_TYPES.concat(used,["אחר"]).forEach(t=>{const b=el("button","chipbtn"+(trType===t?" on":""),t);b.type="button";b.setAttribute("role","radio");b.setAttribute("aria-checked",String(trType===t));b.onclick=()=>{trType=t;trDrawTypes();};box.append(b);});
    $("trOtherW").hidden=trType!=="אחר";
  }
  $("trNew").onclick=()=>{trType=null;$("trForm").reset();$("trDate").value=todayKey();showErr("trErr","");$("trForm").hidden=false;$("trNew").hidden=true;trDrawTypes();};
  $("trCancel").onclick=()=>{$("trForm").hidden=true;$("trNew").hidden=false;};
  $("trForm").onsubmit=async e=>{e.preventDefault();
    if(!trType)return showErr("trErr","בחרו סוג אימון.");
    const type=trType==="אחר"?$("trOther").value.trim():trType;if(!type)return showErr("trErr","כתבו את שם האימון.");
    const date=$("trDate").value||todayKey();
    // who isn't on base that day is excused, not missing
    const ex={};fitSoldiers("*").forEach(s=>{const a=awayInfo(s.id);if(a&&date===todayKey())ex[s.id]=a.tag||"לא בבסיס";});
    const id=newId(),u=writeUnit();
    const ok=await write("events/"+id,{kind:"train",type,date,note:$("trNote").value.trim(),did:{},ex,unit:u,at:Date.now(),addedBy:uid,addedByName:(me&&me.name)||""},"trErr");
    if(ok){$("trForm").hidden=true;$("trNew").hidden=false;trOpen=id;renderFit();scrollTo({top:0});}
  };
  $("trSDone").onclick=()=>{const x=trEv().find(z=>z.id===trOpen);trOpen=null;renderFit();
    if(x){const n=Object.keys(trDid(x)).length;toast("נשמר: "+x.type+" · "+n+" עשו");}};
  $("trDel").onclick=()=>{const id=trOpen;if(!id)return;trOpen=null;remove("events/"+id);renderFit();};
  $("trSquad").onchange=()=>renderFit();
  $("trAll").onclick=()=>{const x=trEv().find(z=>z.id===trOpen);if(!x)return;const sq=$("trSquad").value||"*",ex=trEx(x),u={};
    fitSoldiers(sq).forEach(s=>{if(!ex[s.id]&&!trDid(x)[s.id])u["did."+s.id]=1;});if(Object.keys(u).length)patch("events/"+x.id,u);
    setMarks("tr:"+x.id,new Set(Object.keys(trDid(x)).concat(Object.keys(u).map(k=>k.slice(4)))));renderFit();};
  $("trPer").onchange=()=>renderFit();$("trPType").onchange=()=>renderFit();
  function renderTrain(){
    const E=trEv().sort((a,b)=>(b.date||"").localeCompare(a.date||"")||(b.at||0)-(a.at||0));
    const cur=trOpen&&E.find(x=>x.id===trOpen);if(trOpen&&!cur)trOpen=null;
    $("trSess").hidden=!cur;$("trMain").hidden=!!cur;$("trNew").hidden=!!cur||!$("trForm").hidden;
    if(cur){
      $("trSTitle").textContent=cur.type;$("trSSub").textContent=" · "+fmtG(cur.date)+(cur.note?" · "+cur.note:"");
      squadSelect($("trSquad"));
      const sq=$("trSquad").value||"*",ex=trEx(cur),S=fitSoldiers(sq),mk="tr:"+cur.id;
      const marks=new Set(Object.keys(trDid(cur)));setMarks(mk,marks);
      const act=S.filter(s=>!ex[s.id]),cnt=()=>{const n=act.filter(s=>marks.has(s.id)).length;progress($("trBar"),$("trCnt"),n,act.length);$("trCnt").textContent=n+" מתוך "+act.length+" עשו";};
      const ul=$("trRows");ul.textContent="";
      act.forEach(s=>{const row=rollRow(s.id,marks,mk,()=>{const on=marks.has(s.id);patch("events/"+cur.id,{["did."+s.id]:on?1:firebase.firestore.FieldValue.delete()});cnt();},
        b=>{const i=el("div","info");i.append(withPk(el("div","n1",s.name),s),el("div","n3",sqName(s)));b.append(i);});ul.append(row);});
      cnt();
      const ue=$("trEx");ue.textContent="";const E2=S.filter(s=>ex[s.id]);$("trExH").hidden=!E2.length;
      E2.forEach(s=>{const li=el("li");const i=el("div","info");i.append(el("div","n1",s.name),el("div","n3","פטור · "+ex[s.id]));
        const b=el("button","linkbtn","להחזיר לרשימה");b.type="button";b.onclick=()=>patch("events/"+cur.id,{["ex."+s.id]:firebase.firestore.FieldValue.delete()});li.append(i,b);ue.append(li);});
      return;
    }
    // follow-up: per soldier and kind, how many he did out of the ones he wasn't excused from
    const per=+$("trPer").value,from=per?key(new Date(Date.now()-per*864e5)):"";
    const types=[...new Set(E.map(x=>x.type))];
    {const sel=$("trPType"),v=sel.value;sel.textContent="";const o=el("option",null,"כל הסוגים");o.value="";sel.append(o);types.forEach(t=>{const p=el("option",null,t);p.value=t;sel.append(p);});sel.value=types.includes(v)?v:"";}
    const ft=$("trPType").value,X=E.filter(x=>(!from||x.date>=from)&&(!ft||x.type===ft));
    const S=fitSoldiers("*"),rows=[];
    S.forEach(s=>{const by={};let tot=0,did=0;
      X.forEach(x=>{if(trEx(x)[s.id])return;const k=x.type;by[k]=by[k]||{n:0,d:0,miss:[]};by[k].n++;tot++;if(trDid(x)[s.id]){by[k].d++;did++;}else by[k].miss.push(x);});
      if(tot)rows.push({s,by,tot,did,miss:tot-did});});
    rows.sort((a,b)=>b.miss-a.miss||(a.did/a.tot)-(b.did/b.tot)||String(a.s.name).localeCompare(String(b.s.name),"he"));
    const ul=$("trTrack");ul.textContent="";
    $("trTrEmpty").hidden=rows.length>0;$("trTrEmpty").textContent=E.length?"אין אימונים בתקופה הזו.":'עוד אין אימונים. לוחצים "+ הוספת אימון", בוחרים סוג ומסמנים מי עשה.';
    rows.forEach(r=>{const li=el("li","trrow"+(trOpenS===r.s.id?" open":""));const hd=el("div","tshd");const who=el("div","who");
      who.append(sLink(r.s.name,r.s.id));
      const tg=el("div","tstags");
      Object.entries(r.by).sort((a,b)=>(b[1].n-b[1].d)-(a[1].n-a[1].d)).forEach(([t,v])=>{const m=v.n-v.d,rate=v.n?m/v.n:0;
        tg.append(el("span","trtag"+(m===0?" ok":rate>=0.4&&m>=2?" bad":" mid"),t+" "+v.d+"/"+v.n));});
      who.append(tg);
      const sc=el("div","trscore"+(r.miss===0?" ok":r.miss/r.tot>=0.4?" bad":""));sc.append(el("b",null,String(r.did)),el("span",null,"מתוך "+r.tot));
      hd.append(who,sc);li.append(hd);
      hd.onclick=e=>{if(e.target.closest("a"))return;trOpenS=trOpenS===r.s.id?null:r.s.id;renderFit();};
      if(trOpenS===r.s.id){const box=el("div","trmiss");const M=Object.values(r.by).flatMap(v=>v.miss).sort((a,b)=>(b.date||"").localeCompare(a.date||""));
        if(!M.length)box.append(el("div","mini","✓ לא פספס אף אימון בתקופה הזו."));
        else{box.append(el("div","mini","פספס:"));M.forEach(x=>box.append(el("div","trm","❌ "+x.type+" · "+fmtG(x.date))));}
        {const cb=el("button","fpopen","כרטיס כושר ›");cb.type="button";cb.onclick=e=>{e.stopPropagation();openFitCard(r.s.id);};box.append(cb);}
        li.append(box);}
      ul.append(li);});
    // the trainings themselves
    const uh=$("trHist");uh.textContent="";$("trHistH").hidden=!E.length;
    E.slice(0,60).forEach(x=>{const ex=trEx(x),tot=S.filter(s=>!ex[s.id]).length,d=S.filter(s=>!ex[s.id]&&trDid(x)[s.id]).length;
      const li=el("li","tap");const i=el("div","info");i.append(el("div","n1",x.type+" · "+fmtG(x.date)),el("div","n3",d+" מתוך "+tot+" עשו"+(x.note?" · "+x.note:"")+(x.addedByName?" · "+x.addedByName:"")));
      li.append(i);li.onclick=()=>{trOpen=x.id;renderFit();scrollTo({top:0});};uh.append(li);});
  }

  /* ---------- כרטיס כושר: everything about one soldier's fitness, with charts and where he stands in the unit ---------- */
  let fpSid=null,fpEdit=false;
  const NSV="http://www.w3.org/2000/svg";
  const sv=(tag,a)=>{const e=document.createElementNS(NSV,tag);for(const k in a||{})e.setAttribute(k,a[k]);return e;};
  // where a value stands among the unit's latest results of the same activity
  function fitStanding(act,sid){
    const t=fitActs().get(act)||"count",better=fitBetter(t),ser=fitSeries(act),ids=new Set(fitSoldiers("*").map(s=>s.id));
    const last=[...ser.entries()].filter(([k])=>ids.has(k)).map(([k,L])=>({k,v:L[L.length-1].v}));
    const me_=last.find(x=>x.k===sid);if(!me_)return null;
    const isB=(a,b)=>better==="low"?a<b:a>b;
    const rank=1+last.filter(x=>isB(x.v,me_.v)).length,worse=last.filter(x=>isB(me_.v,x.v)).length,ties=last.length-rank-worse;
    const pct=last.length>1?Math.round((worse+ties*0.5)/(last.length-1)*100):100;
    const vals=last.map(x=>x.v).sort((a,b)=>a-b),avg=vals.reduce((a,b)=>a+b,0)/vals.length,top=better==="low"?vals[0]:vals[vals.length-1];
    return {rank,n:last.length,pct,avg,top,t,better};
  }
  const fitUsed=()=>[...new Set(fitEv().map(x=>x.act))].filter(a=>a&&a!==FIT_PASS&&a!==FIT_SCORE).sort((a,b)=>fitRank(a)-fitRank(b));
  function fitOverall(sid){const P=fitUsed().map(a=>fitStanding(a,sid)).filter(Boolean);return P.length?Math.round(P.reduce((s,p)=>s+p.pct,0)/P.length):null;}
  // a line chart: his results over time, the unit's average (dashed) and his goal (dotted); "up" always means better
  function fitChart(L,st,goal){
    const W=320,H=150,pl=46,pr=10,pt=12,pb=24,svg=sv("svg",{viewBox:"0 0 "+W+" "+H,class:"fpchart",role:"img"});
    const V=L.map(p=>p.v).concat([st.avg]).concat(goal!=null?[goal]:[]),mn=Math.min(...V),mx=Math.max(...V),pad=(mx-mn)*0.12||1,lo=mn-pad,hi=mx+pad;
    const Y=v=>{const k=(v-lo)/(hi-lo);return pt+(H-pt-pb)*(st.better==="low"?k:1-k);};
    const X=i=>L.length===1?(pl+W-pr)/2:pl+(W-pl-pr)*i/(L.length-1);
    [0,0.5,1].forEach(f=>{const v=lo+(hi-lo)*f,y=Y(v);svg.append(sv("line",{x1:pl,x2:W-pr,y1:y,y2:y,class:"g"}));const tx=sv("text",{x:pl-4,y:y+4,class:"ax","text-anchor":"end"});tx.textContent=fmtFit(fpRound(v,st.t),st.t);svg.append(tx);});
    {const y=Y(st.avg);svg.append(sv("line",{x1:pl,x2:W-pr,y1:y,y2:y,class:"avg"}));const tx=sv("text",{x:W-pr,y:y-4,class:"lab","text-anchor":"end"});tx.textContent="ממוצע";svg.append(tx);}
    if(goal!=null){const y=Y(goal);svg.append(sv("line",{x1:pl,x2:W-pr,y1:y,y2:y,class:"goal"}));const tx=sv("text",{x:pl+2,y:y-4,class:"lab goal"});tx.textContent="יעד";svg.append(tx);}
    if(L.length>1){const d=L.map((p,i)=>(i?"L":"M")+X(i).toFixed(1)+" "+Y(p.v).toFixed(1)).join(" ");
      svg.append(sv("path",{d:d+" L"+X(L.length-1).toFixed(1)+" "+(H-pb)+" L"+X(0).toFixed(1)+" "+(H-pb)+" Z",class:"area"}),sv("path",{d,class:"ln"}));}
    L.forEach((p,i)=>{svg.append(sv("circle",{cx:X(i),cy:Y(p.v),r:i===L.length-1?4.5:3,class:i===L.length-1?"pt last":"pt"}));});
    [0,L.length-1].filter((v,i,a)=>a.indexOf(v)===i).forEach(i=>{const tx=sv("text",{x:X(i),y:H-6,class:"ax","text-anchor":i?"end":"start"});tx.textContent=fmtG(L[i].date).slice(0,-5);svg.append(tx);});
    return svg;
  }
  // a spider chart of where he stands in each activity (the ring at 50% is the middle of the unit)
  function fitRadar(items){
    const n=items.length,W=340,H=280,cx=W/2,cy=H/2+4,R=92,svg=sv("svg",{viewBox:"0 0 "+W+" "+H,class:"fpradar",role:"img"});
    const pt=(i,f)=>{const a=-Math.PI/2+i*2*Math.PI/n;return [cx+Math.cos(a)*R*f,cy+Math.sin(a)*R*f];};
    [0.25,0.5,0.75,1].forEach(f=>svg.append(sv("polygon",{points:items.map((_,i)=>pt(i,f).join(",")).join(" "),class:f===0.5?"mid":"ring"})));
    items.forEach((it,i)=>{const [x,y]=pt(i,1);svg.append(sv("line",{x1:cx,y1:cy,x2:x,y2:y,class:"spoke"}));
      const [lx,ly]=pt(i,1.2),tx=sv("text",{x:lx,y:ly+4,class:"rl","text-anchor":Math.abs(lx-cx)<8?"middle":lx<cx?"end":"start"});tx.textContent=it.a.length>12?it.a.slice(0,11)+"…":it.a;svg.append(tx);});
    svg.append(sv("polygon",{points:items.map((it,i)=>pt(i,Math.max(0.04,it.p/100)).join(",")).join(" "),class:"me"}));
    items.forEach((it,i)=>{const [x,y]=pt(i,Math.max(0.04,it.p/100));svg.append(sv("circle",{cx:x,cy:y,r:3.5,class:"md"}));});
    return svg;
  }
  const fpRound=(v,t)=>t==="time"?Math.round(v):Math.round(v*10)/10;
  function openFitCard(sid){fpSid=sid;fpEdit=false;location.hash="fitp-"+encodeURIComponent(sid);}
  function renderFitCard(){
    const s=soldierById(fpSid),box=$("fpBody");if(!s||!box){if(box)box.textContent="";return;}
    if(fpEdit&&box.querySelector(".fpedit input"))return;
    box.textContent="";$("fpName").textContent=s.name;
    const F=s.fit||{},acts=fitUsed(),A=fitActs();
    const mine=acts.map(a=>({a,L:fitSeries(a).get(s.id)||[],st:fitStanding(a,s.id)})).filter(x=>x.L.length);
    // headline: his overall standing
    {const ov=fitOverall(s.id),all=fitSoldiers("*").map(x=>({x,o:fitOverall(x.id)})).filter(x=>x.o!=null).sort((a,b)=>b.o-a.o),pos=all.findIndex(x=>x.x.id===s.id)+1;
      const hero=el("div","fphero");
      const ring=el("div","fpring");ring.style.setProperty("--p",ov==null?0:ov);ring.append(el("b",null,ov==null?"—":String(ov)),el("span",null,"ציון יחסי"));
      const tx=el("div","fphtx");tx.append(el("div","fphn",pos?"מקום "+pos+" מתוך "+all.length:"עוד אין מדידות"),el("div","mini",pos?(ov>=75?"ברבע העליון של "+unitNoun():ov>=50?"מעל אמצע "+unitNoun():ov>=25?"מתחת לאמצע "+unitNoun():"ברבע התחתון של "+unitNoun()):"אחרי מדידה ראשונה יופיע כאן מקומו ביחס למחלקה"));
      const prs=mine.filter(x=>{if(x.L.length<2)return false;const b=x.st.better,last=x.L[x.L.length-1].v;return x.L.slice(0,-1).every(p=>b==="low"?last<p.v:last>p.v);}).length;
      const imp=mine.filter(x=>x.L.length>1&&(x.st.better==="low"?x.L[x.L.length-1].v<x.L[0].v:x.L[x.L.length-1].v>x.L[0].v)).length;
      const bd=el("div","fpbadges");if(prs)bd.append(el("span","fpbadge gold","🏆 "+prs+" שיאים אישיים"));if(imp)bd.append(el("span","fpbadge","📈 השתפר ב-"+imp+" מתוך "+mine.length));
      const pass=fitEv().filter(x=>x.act===FIT_PASS&&(x.results||{})[s.id]!=null).sort((a,b)=>(b.date||"").localeCompare(a.date||""))[0];
      if(pass)bd.append(el("span","fpbadge "+(pass.results[s.id]===1?"ok":"no"),pass.results[s.id]===1?"✓ עבר מבחן":"✗ לא עבר מבחן"));
      tx.append(bd);hero.append(ring,tx);box.append(hero);}
    // numbers at a glance
    {const T=trEv().filter(x=>!(x.ex||{})[s.id]),did=T.filter(x=>(x.did||{})[s.id]).length;
      let streak=0;T.slice().sort((a,b)=>(b.date||"").localeCompare(a.date||"")).some(x=>{if((x.did||{})[s.id]){streak++;return false;}return true;});
      const bmi=F.h&&F.w?(F.w/Math.pow(F.h/100,2)):null;
      const g=el("div","fpstats");
      [[String(mine.reduce((n,x)=>n+x.L.length,0)),"מדידות"],[T.length?Math.round(did/T.length*100)+"%":"—","נוכחות באימונים"],[String(streak),"אימונים ברצף"],[bmi?bmi.toFixed(1):"—","BMI"]].forEach(([v,l])=>{const c=el("div","fpstat");c.append(el("b",null,v),el("span",null,l));g.append(c);});
      box.append(g);}
    // personal data: what the commander fills in
    {const sec=el("div","fpsec");const hd=el("div","fpsh");hd.append(el("b",null,"נתונים אישיים"));
      const eb=el("button","linkbtn",fpEdit?"":"✏️ עריכה");eb.type="button";eb.onclick=()=>{fpEdit=true;renderFitCard();};if(!fpEdit)hd.append(eb);sec.append(hd);
      const FIELDS=[["h","גובה","ס\"מ","number"],["w","משקל","ק\"ג","number"],["fat","אחוז שומן","%","number"],["hr","דופק במנוחה","פעימות","number"],["waist","היקף מותניים","ס\"מ","number"],["profile","פרופיל","","text"],["goal","מטרה","","text"],["coach","הערות מאמן","","textarea"]];
      if(fpEdit){const f=el("div","fpedit");const I={};
        FIELDS.forEach(([k,l,u,t])=>{const lb=el("label","f",l+(u?" ("+u+")":""));const i=el(t==="textarea"?"textarea":"input");if(t!=="textarea"){i.type="text";if(t==="number")i.inputMode="decimal";}i.value=F[k]!=null?F[k]:"";lb.append(i);f.append(lb);I[k]=i;});
        const gl=el("div","f","יעדים לכל פעילות");const gg=el("div","fpgoals");const G={};
        acts.forEach(a=>{const t=A.get(a)||"count";if(t==="pass")return;const r=el("label","fpgoal");r.append(el("span",null,a));const i=el("input");i.type="text";i.inputMode=t==="time"?"text":"decimal";i.placeholder=t==="time"?"דק:שנ":"מספר";const gv=(F.goals||{})[a];i.value=gv!=null?fmtFit(gv,t):"";r.append(i);gg.append(r);G[a]=[i,t];});
        if(acts.length){gl.append(gg);f.append(gl);}
        const row=el("div","row2");const ok=el("button","primary","שמירת הנתונים");ok.type="button";const cn=el("button","ghost","ביטול");cn.type="button";
        ok.onclick=async()=>{const n={};FIELDS.forEach(([k,,,t])=>{const v=I[k].value.trim();n[k]=t==="number"?(v===""||isNaN(+v.replace(",","."))?null:+v.replace(",",".")):v;});
          const goals={};Object.entries(G).forEach(([a,[i,t]])=>{const v=parseFit(i.value,t);if(v!=null&&!isNaN(v))goals[a]=v;});n.goals=goals;
          // weight over time, for its own chart
          const log=(F.wlog||[]).slice();if(n.w!=null&&n.w!==F.w)log.push({d:todayKey(),w:n.w});n.wlog=log.slice(-60);
          ok.disabled=true;const r=await patch("soldiers/"+s.id,{fit:n});fpEdit=false;if(r)toast("נשמר");renderFitCard();};
        cn.onclick=()=>{fpEdit=false;renderFitCard();};row.append(ok,cn);f.append(row);sec.append(f);}
      else{const g=el("div","fpdata");let any=false;
        FIELDS.forEach(([k,l,u])=>{if(F[k]==null||F[k]==="")return;any=true;const d=el("div","fpd"+(k==="coach"||k==="goal"?" wide":""));d.append(el("span",null,l),el("b",null,F[k]+(u&&typeof F[k]==="number"?" "+u:"")));g.append(d);});
        if(!any)g.append(el("div","mini","עוד לא הוזנו. לחצו \"עריכה\" כדי להוסיף גובה, משקל, דופק, יעדים ועוד."));
        sec.append(g);
        if((F.wlog||[]).length>1){const L=F.wlog.map(x=>({date:x.d,v:x.w}));const ch=fitChart(L,{avg:L.reduce((a,b)=>a+b.v,0)/L.length,t:"num",better:"high"},null);ch.classList.add("wchart");sec.append(el("div","mini","משקל לאורך זמן"),ch);}}
      box.append(sec);}
    // the spider chart
    if(mine.length>=3){const sec=el("div","fpsec");sec.append(el("div","fpsh"));sec.firstChild.append(el("b",null,"איפה הוא חזק"));
      sec.append(fitRadar(mine.map(x=>({a:x.a,p:x.st.pct}))),el("div","mini fpcap","הקו האמצעי = אמצע "+unitNoun()+". ככל שהצורה רחבה יותר, הוא טוב יותר ביחס לאחרים."));box.append(sec);}
    // one card per activity
    mine.forEach(({a,L,st})=>{
      const t=st.t,last=L[L.length-1],first=L[0],isB=(x,y)=>st.better==="low"?x<y:x>y,best=L.reduce((m,p)=>isB(p.v,m.v)?p:m,L[0]),goal=(F.goals||{})[a];
      const c=el("div","fpsec fpact");const hd=el("div","fpsh");hd.append(el("b",null,a),el("span","fprank"+(st.rank<=3?" top":""),(st.rank===1?"🥇 ":st.rank===2?"🥈 ":st.rank===3?"🥉 ":"")+"מקום "+st.rank+"/"+st.n));c.append(hd);
      const top=el("div","fpbig");top.append(el("b",null,fmtFit(last.v,t)));
      if(L.length>1){const d=last.v-first.v,good=isB(last.v,first.v),pc=first.v?Math.abs(d/first.v*100):0;top.append(el("span","fpdelta "+(d===0?"eq":good?"up":"dn"),(d===0?"= ":good?"▲ ":"▼ ")+fmtFit(Math.abs(d),t)+(pc?" ("+pc.toFixed(0)+"%)":"")+" מההתחלה"));}
      c.append(top);
      const bar=el("div","fppct");const fill=el("div","fppf");fill.style.width=st.pct+"%";bar.append(fill);const mk=el("span","fppm");mk.style.insetInlineStart="calc("+st.pct+"% - 1px)";bar.append(mk);
      c.append(bar,el("div","fppl","טוב מ-"+st.pct+"% מ"+unitNoun()));
      c.append(fitChart(L,st,goal!=null?goal:null));
      const kv=el("div","fpkv");
      [["שיא",fmtFit(best.v,t)],["ראשונה",fmtFit(first.v,t)],["ממוצע מחלקה",fmtFit(fpRound(st.avg,t),t)],["הכי טוב במחלקה",fmtFit(st.top,t)]].concat(goal!=null?[["יעד",fmtFit(goal,t)+(isB(last.v,goal)||last.v===goal?" ✓":" · נשאר "+fmtFit(Math.abs(last.v-goal),t))]]:[])
        .forEach(([k,v])=>{const d=el("div");d.append(el("span",null,k),el("b",null,v));kv.append(d);});
      c.append(kv);box.append(c);});
    // trainings by kind
    {const T=trEv().filter(x=>!(x.ex||{})[s.id]);if(T.length){const sec=el("div","fpsec");sec.append(el("div","fpsh"));sec.firstChild.append(el("b",null,"אימונים"));
      const by={};T.forEach(x=>{by[x.type]=by[x.type]||{n:0,d:0,miss:[]};by[x.type].n++;if((x.did||{})[s.id])by[x.type].d++;else by[x.type].miss.push(x.date);});
      Object.entries(by).sort((a,b)=>b[1].n-a[1].n).forEach(([k,v])=>{const r=el("div","fptr");const p=Math.round(v.d/v.n*100);
        r.append(el("span","fptl",k));const b=el("div","fptb");const f=el("div","fptf"+(p<60?" bad":p<85?" mid":""));f.style.width=p+"%";b.append(f);r.append(b,el("span","fptn",v.d+"/"+v.n));sec.append(r);
        if(v.miss.length)sec.append(el("div","mini fptm","פספס: "+v.miss.sort().reverse().slice(0,4).map(d=>fmtG(d).slice(0,-5)).join(", ")+(v.miss.length>4?"…":"")));});
      box.append(sec);}}
    if(!mine.length&&!trEv().length)box.append(el("div","empty","עוד אין מדידות ואימונים לחייל הזה."));
  }
  function fitSoldiers(sq){return visRO(soldiers).filter(s=>!isCmdSoldier(s)&&sqOk(s,sq)).sort((a,b)=>(a.squad||"ת").localeCompare(b.squad||"ת","he")||(a.name||"").localeCompare(b.name||"","he"));}
  let ftDay=null,ftDayAct=null;
  function renderFitRes(){
    const E=fitEv().sort((a,b)=>(b.date||"").localeCompare(a.date||"")||(b.at||0)-(a.at||0));
    const cur=ftOpen&&E.find(x=>x.id===ftOpen);if(ftOpen&&!cur)ftOpen=null;
    if(ftDay&&!E.some(x=>x.date===ftDay))ftDay=null;
    $("ftSess").hidden=!cur;$("ftDay").hidden=!!cur||!ftDay;
    $("ftBtns").hidden=!!cur||!!ftDay||!$("ftForm").hidden||!$("ftImp").hidden;
    if(cur)renderFitSess(cur);else if(ftDay)renderFitDay(ftDay,E.filter(x=>x.date===ftDay));
    // one row per day of measurements
    const ul=$("ftHist");ul.textContent="";const days=[...new Set(E.map(x=>x.date))];
    const showList=!cur&&!ftDay;
    if(showList)days.forEach(d=>{const X=E.filter(x=>x.date===d),sids=new Set();X.forEach(x=>Object.keys(x.results||{}).forEach(k=>sids.add(k)));
      const pass=X.find(x=>x.act===FIT_PASS),np=pass?Object.values(pass.results||{}).filter(v=>v===1).length:null,nf=pass?Object.values(pass.results||{}).filter(v=>v===0).length:null;
      const li=el("li","tap");const info=el("div","info");
      info.append(el("div","n1","מבחן כושר · "+fmtG(d)),el("div","n3",X.map(x=>x.act).sort((a,b)=>fitRank(a)-fitRank(b)).filter(a=>a!==FIT_PASS).join(" · ")));
      info.append(el("div","n3",sids.size+" חיילים"+(pass?" · עברו "+np+(nf?" · לא עברו "+nf:""):"")));
      li.append(info,delBtn(()=>X.forEach(x=>remove("events/"+x.id))));li.onclick=()=>{ftDay=d;$("ftDQ").value="";renderFit();scrollTo({top:0});};ul.append(li);});
    $("ftHistH").hidden=!showList||!days.length;$("ftEmpty").hidden=E.length>0||!$("ftForm").hidden;
  }
  // a day of measurements: one card per soldier, tap to see every category
  const ftOpenCards=new Set();
  // one result, by hand: fix a typo or fill something the import didn't have (sprints, a late soldier)
  function fitEditOne(x,s){const t=x.mtype||fitActs().get(x.act)||"count",v=(x.results||{})[s.id],has=!(v==null||v==="");
    const F=t==="pass"?[{k:"v",l:"תוצאה",t:"sel",o:[["","—"],["1","עבר"],["0","לא עבר"]]}]
      :[{k:"v",l:t==="time"?"זמן (דקות:שניות)":"תוצאה",ph:t==="time"?"למשל 12:30":"מספר",h:"משאירים ריק כדי למחוק את התוצאה"}];
    editSheet((x.act===FIT_PASS?"עבר / לא עבר":x.act)+" · "+s.name,{v:t==="pass"?(has?String(+v):""):(has?fmtFit(+v,t):"")},F,
      async V=>{const raw=String(V.v||"").trim();
        if(!raw)return patch("events/"+x.id,{["results."+s.id]:FV().delete()});
        const val=t==="pass"?+raw:parseFit(raw,t);return patch("events/"+x.id,{["results."+s.id]:val});},
      {check:V=>{const raw=String(V.v||"").trim();if(!raw||t==="pass")return "";return parseFit(raw,t)==null?(t==="time"?"זמן לא תקין. כותבים למשל 12:30":"מספר לא תקין"):"";}});
    setTimeout(()=>{const i=document.querySelector(".rsbody input");if(i){i.inputMode=t==="time"?"decimal":"decimal";i.focus();}},250);}
  function renderFitDay(d,X){
    const A=fitActs();
    $("ftDTitle").textContent="מבחן כושר";$("ftDSub").textContent=" · "+fmtG(d);
    const acts=X.slice().sort((a,b)=>fitRank(a.act)-fitRank(b.act));
    const ch=$("ftDActs");ch.textContent="";
    if(ftDayAct&&!acts.some(x=>x.id===ftDayAct))ftDayAct=null;
    // tapping a category shows everyone's result in it; tap again (or ✕) to go back to the soldier cards
    acts.forEach(x=>{const b=el("button","chip"+(ftDayAct===x.id?" on":""),x.act===FIT_PASS?"עבר/לא עבר":x.act);b.type="button";b.onclick=()=>{ftDayAct=ftDayAct===x.id?null:x.id;renderFitRes();};ch.append(b);});
    const add=el("button","chip add","+ קטגוריה");add.type="button";add.onclick=()=>{$("ftNew").click();$("ftDate").value=d;};ch.append(add);
    const mg=el("button","chip add","⧉ איחוד קטגוריות");mg.type="button";mg.onclick=()=>fitMergeOpen([]);ch.append(mg);
    const sids=new Set();X.forEach(x=>Object.keys(x.results||{}).forEach(k=>sids.add(k)));
    const pass=X.find(x=>x.act===FIT_PASS),score=X.find(x=>x.act===FIT_SCORE);
    const q=$("ftDQ").value.trim();
    const S=[...sids].map(id=>soldierById(id)).filter(Boolean).filter(s=>!q||(s.name||"").includes(q))
      .sort((a,b)=>(a.name||"").localeCompare(b.name||"","he"));
    const ul=$("ftDCards");ul.textContent="";
    if(ftDayAct){const x=acts.find(z=>z.id===ftDayAct),t=x.mtype||A.get(x.act)||"count",better=fitBetter(t);
      const hd=el("li","ftcathead");const ttl=el("b",null,x.act===FIT_PASS?"עבר / לא עבר":x.act);
      // average of everyone who has a result (pass/fail: how many passed)
      {const V=S.map(s=>(x.results||{})[s.id]).filter(v=>v!=null&&v!=="").map(Number).filter(v=>isFinite(v));
        if(V.length){const avg=V.reduce((a,b)=>a+b,0)/V.length;
          ttl.append(el("span","ftavg",t==="pass"?"עברו "+V.filter(v=>v===1).length+" מתוך "+V.length:"ממוצע "+(t==="time"?fmtFit(Math.round(avg),t):String(Math.round(avg*10)/10))+" · "+V.length+" חיילים"));}}
      hd.append(ttl);
      const pen=el("button","pencil sm");pen.type="button";pen.setAttribute("aria-label","עריכת "+x.act);pen.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/></svg>';pen.onclick=()=>{ftOpen=x.id;renderFit();scrollTo({top:0});};
      const cl=el("button","ghost sm","✕");cl.type="button";cl.setAttribute("aria-label","חזרה לכל החיילים");cl.onclick=()=>{ftDayAct=null;renderFitRes();};
      hd.append(pen,cl);ul.append(hd);
      const L=S.map(s=>({s,v:(x.results||{})[s.id]})).sort((a,b)=>{const ea=a.v==null||a.v==="",eb=b.v==null||b.v==="";if(ea!==eb)return ea?1:-1;if(ea)return 0;return t==="pass"?b.v-a.v:better==="low"?a.v-b.v:b.v-a.v;});
      L.forEach(({s,v},i)=>{const li=el("li","ftrank");const has=!(v==null||v==="");
        li.append(el("span","rk",has&&t!=="pass"?String(i+1):""),withPk(el("span","nm",s.name),s));
        if(t==="pass"&&has)li.append(el("span","ftpass "+(+v?"ok":"no"),+v?"עבר":"לא עבר"));else li.append(el("b","rv",has?fmtFit(+v,t):"—"));
        li.classList.add("tap");li.onclick=e=>{if(e.target.closest("a"))return;fitEditOne(x,s);};
        ul.append(li);});
      return;}
    S.forEach(s=>{const li=el("li","ftcard tap"+(ftOpenCards.has(d+s.id)?" open":""));
      const top=el("div","fttop");top.append(withPk(el("b",null,s.name),s));
      const pv=pass?(pass.results||{})[s.id]:null;
      // fixed columns: pass/fail always in one column, the score in the next (empty cells keep their place)
      const pc=el("span","ftpcol");if(pv===1||pv===0)pc.append(el("span","ftpass "+(pv?"ok":"no"),pv?"עבר":"לא עבר"));top.append(pc);
      const sv=score?(score.results||{})[s.id]:null;top.append(el("span","ftscore",sv!=null&&sv!==""?String(sv):""));
      li.append(top);
      const grid=el("div","ftcats");
      acts.filter(x=>x.act!==FIT_PASS).forEach(x=>{const v=(x.results||{})[s.id];const t=x.mtype||A.get(x.act)||"count";
        const c=el("button","ftcat"+(x.act===FIT_SCORE?" sc":""));c.type="button";c.setAttribute("aria-label","עריכת "+x.act+" של "+s.name);
        c.append(el("span",null,x.act),el("b",null,v==null||v===""?"—":fmtFit(+v,t)));c.onclick=()=>fitEditOne(x,s);grid.append(c);});
      {const pc2=el("button","ftcat ftpe");pc2.type="button";pc2.append(el("span",null,"עבר / לא עבר"),el("b",null,pv===1?"עבר":pv===0?"לא עבר":"—"));
        if(pass){pc2.onclick=()=>fitEditOne(pass,s);grid.append(pc2);}}
      grid.append(el("div","ftedhint","לחיצה על תוצאה מתקנת אותה או ממלאת אותה ידנית"));
      li.append(grid);
      li.onclick=e=>{if(e.target.closest("a,button"))return;const k=d+s.id;ftOpenCards.has(k)?ftOpenCards.delete(k):ftOpenCards.add(k);li.classList.toggle("open");};
      ul.append(li);});
    if(!S.length)ul.append(el("li","mini",q?"לא נמצא.":"אין תוצאות ביום הזה."));
  }
  $("ftMerge").onclick=()=>fitMergeOpen([]);
  $("ftDBack").onclick=()=>{ftDay=null;ftDayAct=null;renderFit();};
  $("ftDQ").oninput=()=>renderFitRes();
  function renderFitSess(x){
    const t=x.mtype||fitActs().get(x.act)||"count";
    $("ftSTitle").textContent=x.act;$("ftSSub").textContent=" · "+fmtG(x.date)+(t==="time"?" · זמן בדקות:שניות":"");
    $("ftSHint").textContent=t==="time"?"כותבים זמן כמו 12:30 (או 1230). התוצאה נשמרת מיד, ואפשר להזין כמה מפקדים במקביל.":"כותבים את המספר. התוצאה נשמרת מיד, ואפשר להזין כמה מפקדים במקביל.";
    const sq=squadSelect($("ftSquad"));const ul=$("ftRows");
    if(ul.contains(document.activeElement)&&ul.dataset.id===x.id){ // don't rebuild under the typing finger; just refresh values
      ul.querySelectorAll("input").forEach(inp=>{if(inp!==document.activeElement){const v=(x.results||{})[inp.dataset.sid];inp.value=fmtFit(v==null||v===""?null:+v,t);}});return;}
    ul.dataset.id=x.id;ul.textContent="";
    const ser=fitSeries(x.act);
    const prevOf=sid=>{const L=(ser.get(sid)||[]).filter(p=>p.id!==x.id&&(p.date<x.date||(p.date===x.date)));return L[L.length-1];};
    const S=fitSoldiers(sq);
    S.forEach((s,i)=>{const li=el("li");const info=el("div","info");info.append(withPk(el("div","n1",s.name),s));
      const pv=prevOf(s.id);info.append(el("div","ph",pv?"קודם: "+fmtFit(pv.v,t)+" ("+fmtG(pv.date).slice(0,-5)+")":(sqName(s))));
      const inp=el("input");inp.type="text";inp.inputMode=t==="pass"?"text":"decimal";inp.placeholder=t==="time"?"דק:שנ":t==="pass"?"עבר/לא":"—";inp.dataset.sid=s.id;
      const v=(x.results||{})[s.id];inp.value=fmtFit(v==null||v===""?null:+v,t);if(inp.value)li.classList.add("saved");
      inp.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();const nx=ul.querySelectorAll("input")[i+1];if(nx)nx.focus();else inp.blur();}};
      inp.onchange=()=>{const raw=inp.value.trim();
        if(!raw){li.classList.remove("saved");patch("events/"+x.id,{["results."+s.id]:FV().delete()});return;}
        const val=parseFit(raw,t);if(val==null){toast(t==="time"?"זמן לא תקין. כותבים למשל 12:30":"מספר לא תקין");inp.select();return;}
        inp.value=fmtFit(val,t);li.classList.add("saved");patch("events/"+x.id,{["results."+s.id]:val});};
      li.append(info,inp);ul.append(li);});
    if(!S.length)ul.append(el("li","mini","אין חיילים בכיתה הזאת."));
  }
  function renderFitProg(){
    const A=fitActs(),sel=$("ftPAct"),pv=sel.value;sel.textContent="";
    const used=[...new Set(fitEv().map(x=>x.act))].filter(a=>a!==FIT_PASS).sort((a,b)=>fitRank(a)-fitRank(b));
    used.forEach(a=>{const o=el("option",null,a);o.value=a;sel.append(o);});
    const ul=$("ftProg");ul.textContent="";ul.className="list ftprog";
    if(!used.length){sel.hidden=true;$("ftPHint").textContent="עוד אין מדידות. אחרי שמזינים תוצאות, כאן רואים את ההתקדמות של כל חייל.";return;}
    sel.hidden=false;sel.value=used.includes(pv)?pv:used[0];
    const act=sel.value,t=A.get(act)||"count",better=fitBetter(t),sq=squadSelect($("ftPSquad"));
    const ser=fitSeries(act);const isBetter=(a,b)=>better==="low"?a<b:a>b;
    $("ftPHint").textContent=(better==="low"?"זמן נמוך יותר = שיפור.":"יותר = שיפור.")+" ▲ ירוק = השתפר מהמדידה הקודמת, ▼ אדום = ירד. לוחצים על חייל כדי לראות את כל המדידות.";
    const rows=fitSoldiers(sq).map(s=>({s,L:ser.get(s.id)||[]}));
    rows.sort((a,b)=>{if(!a.L.length||!b.L.length)return b.L.length-a.L.length;const x=a.L[a.L.length-1].v,y=b.L[b.L.length-1].v;return better==="low"?x-y:y-x;});
    rows.forEach(({s,L})=>{const li=el("li","tap");const info=el("div","info");const n1=withPk(el("div","n1",s.name),s);info.append(n1);
      const right=el("div");
      if(!L.length){info.append(el("div","n3","אין מדידות"));li.append(info,right);ul.append(li);return;}
      const last=L[L.length-1],prev=L[L.length-2],first=L[0],best=L.reduce((m,p)=>isBetter(p.v,m.v)?p:m,L[0]);
      if(L.length>1&&best===last)n1.append(el("span","ftpb","שיא אישי"));
      info.append(el("div","n3",L.length+" מדידות"+(L.length>1?" · מההתחלה: "+fmtDelta(last.v-first.v,t,better):"")));
      right.append(el("div","ftv",fmtFit(last.v,t)));
      if(prev){const d=last.v-prev.v,good=isBetter(last.v,prev.v),eq=d===0;right.append(el("div","ftd "+(eq?"eq":good?"up":"dn"),(eq?"= ":good?"▲ ":"▼ ")+fmtFit(Math.abs(d),t)));}
      li.append(info,right);
      if(L.length>1)li.append(spark(L.map(p=>p.v),better));
      // every measurement of this soldier; ✕ removes a result that was entered by mistake
      const h=el("div","fthist");h.hidden=true;L.slice().reverse().forEach(p=>{const sp=el("span","ftpt",fmtG(p.date).slice(0,-5)+" ");sp.append(el("b",null,fmtFit(p.v,t)));
        const x=el("button","ftx","✕");x.type="button";x.setAttribute("aria-label","מחיקת התוצאה");
        x.onclick=e=>{e.stopPropagation();if(!x.classList.contains("armed")){x.classList.add("armed");x.textContent="למחוק?";setTimeout(()=>{x.classList.remove("armed");x.textContent="✕";},3000);return;}
          sp.remove();patch("events/"+p.id,{["results."+s.id]:FV().delete()});};
        sp.append(x);h.append(sp);});
      li.append(h);
      const cardB=el("button","fpopen","כרטיס כושר ›");cardB.type="button";cardB.onclick=e=>{e.stopPropagation();openFitCard(s.id);};h.prepend(cardB);
      li.onclick=()=>{h.hidden=!h.hidden;};ul.append(li);});
  }
  function fmtDelta(d,t,better){if(!d)return "ללא שינוי";const good=better==="low"?d<0:d>0;return (good?"השתפר ב־":"ירד ב־")+fmtFit(Math.abs(d),t);}
  // small trend line; "up" on screen always means better
  function spark(V,better){const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg");svg.setAttribute("viewBox","0 0 100 30");svg.setAttribute("preserveAspectRatio","none");svg.classList.add("ftspark");
    const mn=Math.min(...V),mx=Math.max(...V),r=mx-mn||1;const Y=v=>{const k=(v-mn)/r;return 4+22*(better==="low"?k:1-k);};
    const pts=V.map((v,i)=>(V.length===1?50:i*100/(V.length-1)).toFixed(1)+","+Y(v).toFixed(1)).join(" ");
    const pl=document.createElementNS(ns,"polyline");pl.setAttribute("points",pts);pl.setAttribute("fill","none");pl.setAttribute("stroke","var(--accent)");pl.setAttribute("stroke-width","2");pl.setAttribute("vector-effect","non-scaling-stroke");
    svg.append(pl);return svg;}

  /* --- כושר: import results from a photo or PDF of a results table --- */
  // words: [{s,x,y,w,h}] (y grows downward). Finds the table even if the photo is slightly rotated.
  function fitTable(words){
    words=words.filter(w=>w.s&&w.s.trim()&&w.h>4).map(w=>({...w,s:w.s.trim().replace(/^[\[\]|(){}]+|[\[\]|(){}]+$/g,""),cx:w.x+w.w/2,cy:w.y+w.h/2})).filter(w=>w.s);
    if(!words.length)return null;
    const hMed=words.map(w=>w.h).sort((a,b)=>a-b)[Math.floor(words.length/2)];
    const isNum=t=>/^[A-Za-z]?\d[\d:.\/,]*$/.test(t);
    const rowsFor=k=>{const P=words.map(w=>({w,y:w.cy-k*w.cx,x:w.cx+k*w.cy})).sort((a,b)=>a.y-b.y);const R=[];
      P.forEach(p=>{const r=R[R.length-1];if(r&&Math.abs(p.y-r.y)<hMed*0.6){r.items.push(p);r.y=(r.y*(r.items.length-1)+p.y)/r.items.length;}else R.push({y:p.y,items:[p]});});return R;};
    // pick the rotation that lines the numbers up best
    // tilt of the picture: the slope between each word and its nearest neighbour on the same line (median of all pairs)
    const sl=[];words.forEach(a=>{let bb=null;words.forEach(b=>{const dx=a.cx-b.cx;if(dx<hMed*2.5||dx>hMed*22||Math.abs(a.cy-b.cy)>hMed*0.7)return;if(!bb||dx<bb.dx)bb={dx,dy:a.cy-b.cy};});if(bb)sl.push(bb.dy/bb.dx);});
    sl.sort((x,y)=>x-y);let k0=sl.length>=6?sl[Math.floor(sl.length/2)]:0;if(Math.abs(k0)<0.004)k0=0;
    // fine-tune around it (a narrow window, so neighbouring lines can never be glued together)
    let best=null;for(let d=-0.012;d<=0.0121;d+=0.003){const k=k0+d,R=rowsFor(k);const sc=R.filter(r=>r.items.filter(p=>isNum(p.w.s)).length>=3).reduce((a,r)=>a+r.items.length**2,0)-Math.abs(d)*1e3;if(!best||sc>best.sc)best={k,R,sc};}
    const R=best.R;R.forEach(r=>{r.items.sort((a,b)=>b.x-a.x); // right to left
      // words of one name ("אברהם כהן") are one cell
      const M=[];r.items.forEach(p=>{const L=M[M.length-1];const txt=t=>/[\u0590-\u05ffA-Za-z]{2,}/.test(t)&&!/\d/.test(t);
        if(L&&txt(L.w.s)&&txt(p.w.s)&&(L.w.x-(p.w.x+p.w.w))<hMed*1.3){L.w={...L.w,s:L.w.s+" "+p.w.s,x:p.w.x,w:L.w.x+L.w.w-p.w.x,cx:(p.w.x+L.w.x+L.w.w)/2};L.x=(L.x+p.x)/2;}
        else M.push({...p,w:{...p.w}});});r.items=M;});
    const data=R.filter(r=>r.items.filter(p=>isNum(p.w.s)).length>=3);
    if(data.length<2)return null;
    // columns: cluster x of every cell in data rows
    const xs=[];data.forEach(r=>r.items.forEach(p=>xs.push(p)));xs.sort((a,b)=>b.x-a.x);
    const wMed=xs.map(p=>p.w.w).sort((a,b)=>a-b)[Math.floor(xs.length/2)];
    const cols=[];xs.forEach(p=>{const c=cols.find(c=>Math.abs(c.x-p.x)<Math.max(wMed*0.7,hMed*1.5));if(c){c.n++;c.x+=(p.x-c.x)/c.n;}else cols.push({x:p.x,n:1});});
    cols.sort((a,b)=>b.x-a.x);
    const keep=cols.filter(c=>c.n>=Math.max(2,data.length*0.3));
    const colOf=p=>{let bi=-1,bd=1e9;const hw=/\d/.test(p.w.s)?0:p.w.w/2; // a long name: anywhere inside it counts
      keep.forEach((c,i)=>{const d=Math.max(0,Math.abs(c.x-p.x)-hw);if(d<bd){bd=d;bi=i;}});return bd<Math.max(wMed,hMed*2.5)?bi:-1;};
    // rows where OCR missed some numbers still count if they sit in the table's columns
    const firstY=data[0].y,lastY=data[data.length-1].y,heads=keep.map(()=>[]);
    const fits=r=>r.items.filter(p=>colOf(p)>=0).length>=2&&r.items.some(p=>isNum(p.w.s)&&colOf(p)>=0);
    const above=R.filter(r=>r.y<firstY).sort((a,b)=>b.y-a.y);
    const extraTop=[];for(const r of above){if(fits(r))extraTop.push(r);else break;}
    // header: the closest line above the table that has several words (not a title sentence further up)
    const rest=above.filter(r=>!extraTop.includes(r));
    const hebCells=r=>new Set(r.items.filter(p=>/[\u0590-\u05ff]{2,}/.test(p.w.s)).map(colOf).filter(i=>i>=0)).size;
    const hRow=rest.find(r=>hebCells(r)>=3);
    (hRow?[hRow]:rest.slice(0,2)).forEach(r=>r.items.forEach(p=>{const i=colOf(p);if(i>=0&&!isNum(p.w.s))heads[i].push(p.w.s);}));
    const body=extraTop.reverse().concat(R.filter(r=>r.y>=firstY&&r.y<lastY+hMed*3&&(data.includes(r)||fits(r))));
    const rows=body.map(r=>{const cells=keep.map(()=>[]);r.items.forEach(p=>{const i=colOf(p);if(i>=0)cells[i].push(p.w.s);});return cells.map(c=>c.join(" "));});
    const out=keep.map((c,i)=>{const vals=rows.map(r=>r[i]).filter(Boolean);
      const kind=vals.filter(v=>/^\d{1,2}[\/.]\d{1,2}[\/.]\d{2,4}$/.test(v)).length>vals.length*0.5?"date":
        vals.filter(v=>/^\d{6,9}$/.test(v)).length>vals.length*0.5?"pid":
        vals.filter(v=>/^(\d{1,2}:)?\d{1,3}:\d{2}(\.\d+)?$/.test(v)).length>vals.length*0.5?"time":
        vals.filter(v=>/^\d+(\.\d+)?$/.test(v)).length>vals.length*0.5?"num":
        (vals.filter(v=>/[\u0590-\u05ff]{2,}/.test(v)&&!/\d/.test(v)).length>vals.length*0.6&&new Set(vals).size>vals.length*0.6&&!vals.every(v=>passVal(v)!=null))?"name":
        "other";
      const hd=heads[i].filter(t=>/[\u0590-\u05ff]{2,}/.test(t)).join(" ");
      return {i,head:hd,kind,samples:vals.slice(0,4)};});
    const top=Math.min(...body[0].items.map(p=>p.w.y));
    // a row without a name / personal number (a title bar, a stray line) isn't a soldier
    const key=out.filter(c=>c.kind==="name"||c.kind==="pid").map(c=>c.i);
    const rows2=key.length?rows.filter(r=>key.some(i=>r[i])):rows;
    return {cols:out,rows:rows2,top,hMed};
  }

  // Excel / CSV: the table is read exactly as it is (no guessing like in a photo)
  async function sheetTable(file){
    if(!window.XLSX)await loadScript("https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js");
    const wb=XLSX.read(await file.arrayBuffer(),{type:"array",cellDates:false});
    let best=null;
    wb.SheetNames.forEach(n=>{const g=XLSX.utils.sheet_to_json(wb.Sheets[n],{header:1,raw:false,defval:""}).map(r=>r.map(c=>String(c==null?"":c).trim()));
      // header = first line with 3+ words that is followed by lines of data
      for(let i=0;i<Math.min(g.length,30);i++){const h=g[i];if(h.filter(c=>/[\u0590-\u05ffA-Za-z]{2,}/.test(c)).length<3)continue;
        const data=g.slice(i+1).filter(r=>r.some(c=>c));if(data.filter(r=>r.filter(c=>/\d/.test(c)).length>=2).length<2)continue;
        if(!best||data.length>best.rows.length)best={head:h,rows:data};break;}});
    if(!best)return null;
    return gridTable(best.head,best.rows);
  }
  // a clean grid (header + rows of cell text) → the same table shape the importer works with
  function gridTable(head,rowsIn){
    const best={head:head.map(c=>String(c==null?"":c).trim()),rows:rowsIn.map(r=>r.map(c=>String(c==null?"":c).trim()))};
    const n=Math.max(best.head.length,...best.rows.map(r=>r.length));
    const rows=best.rows.map(r=>Array.from({length:n},(_,i)=>r[i]||"")).filter(r=>r.some(c=>c));
    const cols=[];for(let i=0;i<n;i++){const vals=rows.map(r=>r[i]).filter(Boolean);if(!vals.length&&!best.head[i])continue;
      const kind=vals.filter(v=>/^\d{1,2}[\/.]\d{1,2}[\/.]\d{2,4}$/.test(v)).length>vals.length*0.5?"date":
        vals.filter(v=>/^\d{6,9}$/.test(v)).length>vals.length*0.5?"pid":
        vals.filter(v=>/^(\d{1,2}:)?\d{1,3}:\d{2}(\.\d+)?$/.test(v)).length>vals.length*0.5?"time":
        vals.filter(v=>/^-?\d+(\.\d+)?$/.test(v)).length>vals.length*0.5?"num":
        (vals.filter(v=>/[\u0590-\u05ff]{2,}/.test(v)&&!/\d/.test(v)).length>vals.length*0.6&&new Set(vals).size>vals.length*0.6&&!vals.every(v=>passVal(v)!=null))?"name":"other";
      cols.push({i,head:best.head[i]||"",kind,samples:vals.slice(0,4)});}
    // keep only the used columns, renumbered
    const idx=cols.map(c=>c.i);cols.forEach((c,j)=>c.i=j);
    const R=rows.map(r=>idx.map(i=>r[i]));
    const key=cols.filter(c=>c.kind==="name"||c.kind==="pid").map(c=>c.i);
    return {cols,rows:key.length?R.filter(r=>key.some(i=>r[i])):R,top:0,hMed:0};
  }
  // reading the photo with Gemini (Firebase AI Logic): understands skewed photos of a screen, merged cells, colours…
  let aiModel=null,aiErr="";
  async function aiReady(){
    if(aiModel)return aiModel;
    if(!RECAPTCHA_SITE_KEY)throw new Error("no-key");
    const V="12.5.0",B="https://www.gstatic.com/firebasejs/"+V+"/";
    const [{initializeApp,getApps},{initializeAppCheck,ReCaptchaEnterpriseProvider},{getAI,getGenerativeModel,GoogleAIBackend}]=await Promise.all([import(B+"firebase-app.js"),import(B+"firebase-app-check.js"),import(B+"firebase-ai.js")]);
    const app=getApps().find(a=>a.name==="ai")||initializeApp(FIREBASE_CONFIG,"ai");
    try{initializeAppCheck(app,{provider:new ReCaptchaEnterpriseProvider(RECAPTCHA_SITE_KEY),isTokenAutoRefreshEnabled:true});}catch(_){}
    const ai=getAI(app,{backend:new GoogleAIBackend()});
    aiModel=n=>getGenerativeModel(ai,{model:n,generationConfig:{responseMimeType:"application/json",temperature:0}});
    return aiModel;
  }
  async function aiJSON(file,prompt){
    const mk=await aiReady();
    const img=await createImageBitmap(file);const sc=Math.min(1,2200/Math.max(img.width,img.height));
    const c=document.createElement("canvas");c.width=Math.round(img.width*sc);c.height=Math.round(img.height*sc);c.getContext("2d").drawImage(img,0,0,c.width,c.height);
    const data=c.toDataURL("image/jpeg",0.9).split(",")[1];
    let res=null,err=null;
    for(const n of ["gemini-3.8-flash","gemini-3.5-flash","gemini-3.5-flash-lite"]){
      try{res=await mk(n).generateContent([prompt,{inlineData:{data,mimeType:"image/jpeg"}}]);break;}catch(e){err=e;console.warn("ai",n,e);}}
    if(!res)throw err||new Error("ai");
    return JSON.parse(res.response.text().trim().replace(/^```(?:json)?|```$/g,""));
  }
  async function aiTable(file){
    const mk=await aiReady();
    // shrink big photos (faster upload, same reading)
    const img=await createImageBitmap(file);const sc=Math.min(1,2200/Math.max(img.width,img.height));
    const c=document.createElement("canvas");c.width=Math.round(img.width*sc);c.height=Math.round(img.height*sc);c.getContext("2d").drawImage(img,0,0,c.width,c.height);
    const data=c.toDataURL("image/jpeg",0.9).split(",")[1];
    const prompt='Read the main data table in this image (it may be a photo of a screen, tilted, with coloured cells or a Hebrew right-to-left layout). '+
      'Return JSON only: {"header":[...],"rows":[[...],...]}. header = the column titles exactly as written. Each row = one table row, cells in the same order as header, '+
      'copied exactly as written (keep times like 0:12:23 or 00:50.0, keep Hebrew text). Use "" for an empty cell. Skip title lines, totals and the spreadsheet\'s row/column labels. Do not invent values.';
    let res=null,err=null;
    for(const n of ["gemini-3.8-flash","gemini-3.5-flash","gemini-3.5-flash-lite"]){
      try{res=await mk(n).generateContent([prompt,{inlineData:{data,mimeType:"image/jpeg"}}]);break;}catch(e){err=e;console.warn("ai",n,e);}}
    if(!res)throw err||new Error("ai");
    let txt=res.response.text().trim().replace(/^```(?:json)?|```$/g,"");
    const j=JSON.parse(txt);
    if(!j||!Array.isArray(j.header)||!Array.isArray(j.rows)||!j.rows.length)throw new Error("ai-empty");
    return gridTable(j.header,j.rows);
  }
  // pick the soldier for a personal number read by OCR (digits may be missing or extra)
  function matchPid(t){
    const d=String(t||"").replace(/\D/g,"");if(d.length<5)return null;
    const S=visRO(soldiers).filter(s=>s.num);let m=S.filter(s=>s.num===d);if(m.length===1)return m[0];
    m=S.filter(s=>s.num.includes(d)||d.includes(s.num));if(m.length===1)return m[0];
    const lev=(a,b)=>{const D=[...Array(b.length+1).keys()];for(let i=1;i<=a.length;i++){let p=D[0];D[0]=i;for(let j=1;j<=b.length;j++){const t=D[j];D[j]=Math.min(D[j]+1,D[j-1]+1,p+(a[i-1]===b[j-1]?0:1));p=t;}}return D[b.length];};
    m=S.filter(s=>lev(s.num,d)<=1);return m.length===1?m[0]:null;}
  // pick the soldier by a name read from the table (OCR may miss a letter)
  function matchName(t){
    const norm=x=>String(x||"").replace(/["'׳״`.,()\-–]/g," ").replace(/\s+/g," ").trim();
    const n=norm(t);if(n.replace(/\s/g,"").length<3)return null;
    const S=visRO(soldiers);let m=S.filter(s=>norm(s.name)===n);if(m.length===1)return m[0];
    const toks=x=>norm(x).split(" ").sort().join(" ");m=S.filter(s=>toks(s.name)===toks(n));if(m.length===1)return m[0];
    m=S.filter(s=>sameName(s.name||"",n));if(m.length===1)return m[0];
    const lev=(a,b)=>{const D=[...Array(b.length+1).keys()];for(let i=1;i<=a.length;i++){let p=D[0];D[0]=i;for(let j=1;j<=b.length;j++){const q=D[j];D[j]=Math.min(D[j]+1,D[j-1]+1,p+(a[i-1]===b[j-1]?0:1));p=q;}}return D[b.length];};
    if(n.length>=5){const sc=S.map(s=>({s,d:lev(norm(s.name),n)})).filter(x=>x.d<=2).sort((a,b)=>a.d-b.d);if(sc.length&&(sc.length===1||sc[0].d<sc[1].d))return sc[0].s;}
    return null;}
  // photo → bigger, grey, stretched contrast (OCR reads it much better)
  async function prepImage(file){
    const img=await createImageBitmap(file);const sc=Math.min(2,Math.max(1,1600/img.width,1400/img.height));
    const c=document.createElement("canvas");c.width=Math.round(img.width*sc);c.height=Math.round(img.height*sc);const g=c.getContext("2d");g.drawImage(img,0,0,c.width,c.height);
    const id=g.getImageData(0,0,c.width,c.height),a=id.data,H=new Array(256).fill(0);
    for(let i=0;i<a.length;i+=4){const v=Math.round(a[i]*0.3+a[i+1]*0.59+a[i+2]*0.11);a[i]=v;H[v]++;}
    const n=a.length/4;let lo=0,hi=255,acc=0;while(acc<n*0.02&&lo<255)acc+=H[lo++];acc=0;while(acc<n*0.02&&hi>0)acc+=H[hi--];const r=Math.max(1,hi-lo);
    for(let i=0;i<a.length;i+=4){const v=Math.max(0,Math.min(255,(a[i]-lo)*255/r));a[i]=a[i+1]=a[i+2]=v;}
    g.putImageData(id,0,0);return c;}
  let ocrWorker=null;
  async function ocrWords(file,onP){
    if(!window.Tesseract)await loadScript("https://cdn.jsdelivr.net/npm/tesseract.js@5.1.0/dist/tesseract.min.js");
    if(!ocrWorker){ocrWorker=await Tesseract.createWorker(["heb","eng"],1,{logger:m=>{if(m&&m.status==="recognizing text")onP(Math.round((m.progress||0)*100));}});
      await ocrWorker.setParameters({tessedit_pageseg_mode:"11"});}
    const c=await prepImage(file);const {data}=await ocrWorker.recognize(c);
    const toW=(d,dy)=>(d.words||[]).filter(w=>w.confidence>10).map(w=>({s:w.text,x:w.bbox.x0,y:w.bbox.y0+dy,w:w.bbox.x1-w.bbox.x0,h:w.bbox.y1-w.bbox.y0}));
    let W=toW(data,0);
    // the header row (often light text on a coloured band) reads much better on its own: OCR just that strip again
    // (two strip heights; the caller keeps the clearer header for each column)
    const out=[W];
    try{const T=fitTable(W);if(T){const y1=Math.max(0,Math.round(T.top-2));
      for(const k of [4.5,6,8,11]){const y0=Math.max(0,Math.round(T.top-T.hMed*k));if(y1-y0<8)continue;
        const b=document.createElement("canvas");b.width=c.width;b.height=y1-y0;b.getContext("2d").drawImage(c,0,y0,c.width,y1-y0,0,0,c.width,y1-y0);
        const r=await ocrWorker.recognize(b);const H=toW(r.data,y0);
        if(H.some(w=>/[\u0590-\u05ff]{2,}/.test(w.s)))out.push(W.filter(w=>w.y+w.h<y0||w.y>=y1).concat(H));}}}catch(e){console.warn("header ocr",e);}
    return out;}
  async function pdfWords(file){const pages=await readPdf(file);const W=[];let off=0;
    pages.forEach(pg=>{let mx=0;pg.forEach(i=>{W.push({s:i.s,x:i.x,y:off-i.y-i.h,w:i.w,h:i.h});mx=Math.max(mx,i.y);});off+=mx+200;});return W;}
  let ftI=null; // {cols,rows,map:[act|""],types:{},sids:[]}
  const FT_GUESS=[[/מתח/,"מתח"],[/שכיב/,"שכיבות סמיכה"],[/בטן/,"כפיפות בטן"],[/מקביל/,"מקבילים"],[/טראפ|trap/i,"טראפ בר"],[/זריז/,"זריזות"],[/150|ספרינט/,"ספרינטים"],[/2\s*ק/,"ריצת 2 ק\"מ"],[/1\s*ק/,"ריצת 1 ק\"מ"],[/3\s*ק|ריצ/,"ריצת 3 ק\"מ"]];
  // a column header against the unit's categories: exact, then a cut-off header ("טראפ ב", "מקבילי"), then the usual names
  const ftNorm=s=>String(s||"").replace(/["'׳״]/g,"").replace(/[×xX*]/g,"x").replace(/\s+/g," ").trim();
  function ftActFor(head){const nh=ftNorm(head),keys=[...fitActs().keys()];if(!nh)return "";
    const ex=keys.find(k=>ftNorm(k)===nh);if(ex)return ex;
    if(nh.length>=3){const pf=keys.filter(k=>{const nk=ftNorm(k);return nk.startsWith(nh)||nh.startsWith(nk)&&nk.length>=3;});if(pf.length===1)return pf[0];}
    // "150x2" / "2x150": a category of the unit that has the same numbers in its name
    const nums=(nh.match(/\d+/g)||[]).sort().join(",");if(nums){const nk=keys.find(k=>((ftNorm(k).match(/\d+/g)||[]).sort().join(","))===nums&&/\d/.test(k));if(nk)return nk;}
    for(const [re,act] of FT_GUESS)if(re.test(nh)){const k=keys.find(x=>ftNorm(x)===ftNorm(act))||keys.find(x=>re.test(ftNorm(x)));return k||act;}
    return "";}
  function guessAct(c){
    if(c.kind==="other"&&c.samples.length&&c.samples.every(v=>passVal(v)!=null))return FIT_PASS;
    if(/ציון/.test(c.head)&&c.kind==="num")return FIT_SCORE;
    if(c.kind==="num"){const v=c.samples.map(Number);if(v.length>=3&&v.every(x=>x>=50&&x<=100)&&new Set(v).size>1&&/ציון|סופי/.test(c.head||"ציון"))return FIT_SCORE;}
    if(c.kind==="pid"||c.kind==="date"||c.kind==="other")return "";
    if(/עו?בר/.test(c.head))return FIT_PASS;
    if(/ציון/.test(c.head))return FIT_SCORE;
    if(/הערכ|הער|קבוצ|שימוש|מס"?ד|מחלקה|^שם|תאריך|אישי|^מ\.?א/.test(c.head))return "";
    // whatever is written at the top of the column is the category
    {const f=ftActFor(c.head);if(f)return f;const nh=c.head.replace(/["'׳״]/g,"").trim();if(/[\u0590-\u05ff]{2,}/.test(nh))return "new:"+c.head.trim();}
    for(const [re,a] of FT_GUESS)if(re.test(c.head))return a;
    if(c.kind==="time"){const v=c.samples.map(x=>parseFit(x,"time")).filter(x=>x!=null);const avg=v.reduce((a,b)=>a+b,0)/(v.length||1);if(avg>=480)return "ריצת 3 ק\"מ";}
    return "";}
  function ftIRender(){
    const A=fitActs(),box=$("ftIMap");box.textContent="";
    ftI.cols.forEach((c,ci)=>{if(c.kind==="pid"||c.kind==="date"||c.kind==="name")return;
      const r=el("div","mrow");r.append(el("div",null,(c.head?"\""+c.head+"\"":"עמודה "+(ci+1))+(c.kind==="time"?" · זמנים":c.kind==="num"?" · מספרים":"")),el("div","smp",c.samples.join("  ·  ")));
      const sel=el("select");[["","לא לייבא"],...[...A.keys()].map(a=>[a,a]),["__new","+ פעילות חדשה…"]].forEach(([v,t])=>{const o=el("option",null,t);o.value=v;sel.append(o);});
      const cur=ftI.map[ci]||"";const isNew=cur.startsWith("new:");sel.value=isNew?"__new":cur;
      const cn=el("div","cn");cn.hidden=!isNew;const nm=el("input");nm.type="text";nm.placeholder="שם הפעילות";nm.value=isNew?cur.slice(4):(c.head||"");
      const ty=el("select");[["time","זמן (פחות = טוב)"],["count","כמות (יותר = טוב)"]].forEach(([v,t])=>{const o=el("option",null,t);o.value=v;ty.append(o);});ty.value=ftI.types[ci]||(c.kind==="time"?"time":"count");
      sel.onchange=()=>{ftI.map[ci]=sel.value==="__new"?"new:"+(nm.value.trim()||"פעילות"):sel.value;ftIRender();};
      nm.onchange=()=>{ftI.map[ci]="new:"+(nm.value.trim()||"פעילות");};ty.onchange=()=>{ftI.types[ci]=ty.value;};
      cn.append(nm,ty);r.append(sel,cn);box.append(r);});
    // rows
    const used=ftI.cols.map((c,ci)=>ci).filter(ci=>ftI.map[ci]);
    const t=el("table"),hr=el("tr");hr.append(el("th",null,"חייל"));used.forEach(ci=>hr.append(el("th",null,ftI.map[ci].replace(/^new:/,""))));t.append(hr);
    const S=visRO(soldiers).slice().sort((a,b)=>(a.name||"").localeCompare(b.name||"","he"));
    let ok=0;
    const nc=ftI.cols.findIndex(c=>c.kind==="name"),pc0=ftI.cols.findIndex(c=>c.kind==="pid");
    ftI.rows.forEach((row,ri)=>{const tr=el("tr");const sel=el("select");
      const o0=el("option",null,"— לא לייבא");o0.value="";sel.append(o0);
      const nm=nc>=0?(ftI.names[ri]!=null?ftI.names[ri]:row[nc]||""):"";
      if(nm&&/[\u0590-\u05ff]{2,}/.test(nm)){const on=el("option",null,"➕ חייל חדש: "+nm);on.value="new";sel.append(on);}
      S.forEach(s=>{const o=el("option",null,s.name+(s.num?" · "+s.num:""));o.value=s.id;sel.append(o);});
      sel.value=ftI.sids[ri]||"";tr.classList.toggle("skip",!sel.value);tr.classList.toggle("nomatch",!sel.value&&!ftI.skipped[ri]);
      if(sel.value)ok++;tr.classList.toggle("isnew",sel.value==="new");
      sel.onchange=()=>{ftI.sids[ri]=sel.value;ftI.skipped[ri]=!sel.value;ftIRender();};
      const td=el("td");td.append(sel);
      if(sel.value==="new"){const ni=el("input");ni.type="text";ni.value=nm;ni.className="ftnm";ni.onchange=()=>{ftI.names[ri]=ni.value.trim();ftIRender();};td.append(ni);}
      else{const info=[nc>=0&&row[nc]?row[nc]:"",pc0>=0&&row[pc0]?row[pc0]:""].filter(Boolean).join(" · ");if(info)td.append(el("div","mini",info));}
      tr.append(td);
      used.forEach(ci=>{const inp=el("input");inp.type="text";inp.inputMode="decimal";inp.value=row[ci]||"";inp.onchange=()=>{row[ci]=inp.value.trim();};const d=el("td");d.append(inp);tr.append(d);});
      t.append(tr);});
    const g=$("ftIRows");g.textContent="";g.append(t);
    const nn=ftI.sids.filter(v=>v==="new").length,isName=ri=>{const v=nc>=0?(ftI.names[ri]!=null?ftI.names[ri]:ftI.rows[ri][nc]||""):"";return /[\u0590-\u05ff]{2,}/.test(v)&&!/ללא שם/.test(v);};
    const miss=ftI.rows.map((r,ri)=>ri).filter(ri=>!ftI.sids[ri]&&!ftI.skipped[ri]&&isName(ri));
    const h=$("ftIRowsHint");h.textContent=ok+" מתוך "+ftI.rows.length+" שורות שויכו לחיילים"+(nn?" ("+nn+" מהם חיילים חדשים שייווצרו)":"")+"."+
      (miss.length?" "+miss.length+" שמות לא נמצאו ברשימת החיילים, והם לא ייובאו. אפשר לבחור לכל אחד חייל קיים, או להוסיף אותם כחיילים חדשים.":"")+" אפשר לתקן כל מספר שנקרא לא נכון.";
    if(miss.length){const b=el("button","linkbtn","➕ הוספת "+(miss.length===1?"השם שלא נמצא":"כל "+miss.length+" השמות שלא נמצאו")+" כחיילים חדשים");b.type="button";
      b.onclick=()=>{miss.forEach(ri=>{ftI.sids[ri]="new";});ftIRender();};h.append(" ",b);}
  }
  $("ftFile").onchange=async e=>{
    const f=e.target.files[0];e.target.value="";if(!f)return;
    $("ftImp").hidden=false;$("ftBtns").hidden=true;$("ftIBody").hidden=true;$("ftIClose2").hidden=false;showErr("ftIErr","");
    const st=$("ftIStatus");
    try{
      let W;
      let T0=null;aiErr="";
      if(/\.(xlsx|xls|csv)$/i.test(f.name)||/sheet|excel|csv/i.test(f.type)){st.textContent="קורא את הגיליון…";T0=await sheetTable(f);W=[];}
      else if(/pdf/i.test(f.type)||/\.pdf$/i.test(f.name)){st.textContent="קורא את ה־PDF…";W=await pdfWords(f);
        if(W.length<10){st.textContent="ה־PDF סרוק כתמונה, מזהה טקסט…";throw new Error("scanned");}}
      else if(RECAPTCHA_SITE_KEY&&await (async()=>{st.textContent="קורא את הטבלה (AI)…";try{T0=await aiTable(f);W=[];return !!T0;}catch(e){console.warn("ai table",e);T0=null;aiErr=String(e&&(e.message||e.code)||e).replace(/Error fetching from \S+:\s+/i,"").replace(/https?:\/\/\S+/g,"").trim().slice(0,160);return false;}})()){}
      else{st.textContent="מזהה את הטבלה בתמונה… (בפעם הראשונה זה לוקח קצת יותר)";W=await ocrWords(f,p=>{st.textContent="מזהה את הטבלה בתמונה… "+p+"%";});}
      const Ws=Array.isArray(W[0])?W:[W],Ts=T0?[T0]:Ws.map(fitTable),T=Ts[0];
      if(T)T.cols.forEach((c,i)=>{const heb=h=>(String(h||"").match(/[\u0590-\u05ff]/g)||[]).length;
        Ts.forEach(t=>{const h=t&&t.cols.length===T.cols.length&&t.cols[i].head;if(heb(h)>heb(c.head))c.head=h;});});
      if(!T||!T.rows.length){st.textContent="לא מצאתי טבלה עם תוצאות. נסו תמונה ישרה וחדה יותר, שבה רואים את כל השורות.";return;}
      // summary rows under the table ("ממוצע", "סה\"כ") are not soldiers
      T.rows=T.rows.filter(r=>!r.some(v=>/^\s*(ממוצע(ים)?|סה["״]?כ|סיכום|average)\s*$/i.test(String(v||""))));
      if(!T.rows.length){st.textContent="לא מצאתי טבלה עם תוצאות. נסו תמונה ישרה וחדה יותר, שבה רואים את כל השורות.";return;}
      ftI={cols:T.cols,rows:T.rows,map:[],types:{},sids:[],skipped:[]};
      T.cols.forEach((c,ci)=>{const g=guessAct(c);ftI.map[ci]=g;});
      const pc=T.cols.findIndex(c=>c.kind==="pid");
      const nc=T.cols.findIndex(c=>c.kind==="name");ftI.names=[];
      T.rows.forEach((r,ri)=>{let s=pc>=0?matchPid(r[pc]):null;if(!s&&nc>=0)s=matchName(r[nc]);
        ftI.sids[ri]=s?s.id:"";});// names that aren't in the unit are not added unless asked
      const dc=T.cols.findIndex(c=>c.kind==="date");let date=todayKey();
      if(dc>=0){const C={};T.rows.forEach(r=>{const m=String(r[dc]||"").match(/^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})$/);if(m){const k=m[3]+"-"+m[2].padStart(2,"0")+"-"+m[1].padStart(2,"0");C[k]=(C[k]||0)+1;}});
        const b=Object.entries(C).sort((a,b)=>b[1]-a[1])[0];if(b)date=b[0];}
      $("ftIDate").value=date;
      st.textContent=(T0&&!W.length&&!/\.(xlsx|xls|csv)$/i.test(f.name)?"✨ נקרא בעזרת AI. ":"")+"נמצאו "+T.rows.length+" שורות. בדקו מה יש בכל עמודה ואת השיוך לחיילים, ואז שמרו."+(aiErr?" (הקריאה החכמה לא הצליחה: "+aiErr+")":"");
      $("ftIBody").hidden=false;$("ftIClose2").hidden=true;ftIRender();
    }catch(err){console.warn(err);st.textContent=err&&err.message==="scanned"?"ה־PDF הזה סרוק כתמונה. צלמו את הטבלה (צילום מסך) ובחרו את התמונה.":"לא הצלחתי לקרוא את הקובץ. בדקו שיש חיבור לאינטרנט ונסו שוב.";}
  };
  const ftICloseF=()=>{ftI=null;$("ftImp").hidden=true;renderFit();};
  $("ftIClose").onclick=ftICloseF;$("ftIClose2").onclick=ftICloseF;
  $("ftISave").onclick=async()=>{
    if(!ftI)return;const unit=writeUnit();if(!unit)return showErr("ftIErr","אין מסגרת פתוחה.");
    const date=$("ftIDate").value;if(!date)return showErr("ftIErr","בחרו תאריך.");
    const used=ftI.cols.map((c,ci)=>ci).filter(ci=>ftI.map[ci]);if(!used.length)return showErr("ftIErr","בחרו לפחות עמודה אחת לייבוא.");
    const btn=$("ftISave");
    const nc=ftI.cols.findIndex(c=>c.kind==="name"),pc=ftI.cols.findIndex(c=>c.kind==="pid");
    const news=ftI.sids.map((v,ri)=>v==="new"?ri:-1).filter(ri=>ri>=0);
    if(news.length&&!btn.classList.contains("armed")){btn.classList.add("armed");btn.textContent="ייווצרו "+news.length+" חיילים חדשים – ללחוץ שוב לאישור";
      showErr("ftIErr","חיילים חדשים: "+news.map(ri=>ftI.names[ri]!=null?ftI.names[ri]:ftI.rows[ri][nc]).join(", "));
      setTimeout(()=>{btn.classList.remove("armed");btn.textContent="שמירת התוצאות";},6000);return;}
    btn.classList.remove("armed");btn.textContent="שמירת התוצאות";showErr("ftIErr","");
    const A=fitActs();let n=0,bad=0;btn.disabled=true;
    for(const ri of news){const name=(ftI.names[ri]!=null?ftI.names[ri]:ftI.rows[ri][nc]||"").trim();if(!name){ftI.sids[ri]="";continue;}
      const num=pc>=0?String(ftI.rows[ri][pc]||"").replace(/\D/g,""):"";const id=newId();
      const ok=await write("soldiers/"+id,{name,num:/^\d{7}$/.test(num)?num:"",phone:"",photo:"",squad:"",role:"חייל",unit,addedBy:uid,at:Date.now()},"ftIErr");
      ftI.sids[ri]=ok?id:"";}
    for(const ci of used){
      const mp=ftI.map[ci],act=mp.startsWith("new:")?mp.slice(4):mp,mtype=mp.startsWith("new:")?(ftI.types[ci]||(ftI.cols[ci].kind==="time"?"time":"count")):(A.get(act)||"count");
      const res={};ftI.rows.forEach((r,ri)=>{const sid=ftI.sids[ri];if(!sid)return;const v=parseFit(r[ci],mtype);if(v==null){if(r[ci])bad++;return;}res[sid]=v;n++;});
      if(!Object.keys(res).length)continue;
      const ex=fitEv().find(x=>x.act===act&&x.date===date);
      if(ex){const upd={};Object.entries(res).forEach(([k,v])=>upd["results."+k]=v);await patch("events/"+ex.id,upd,"ftIErr");}
      else await write("events/"+newId(),{kind:"fit",soldierId:"",unit,act,mtype,date,results:res,addedBy:uid,byName:(me&&me.name)||"",at:Date.now()},"ftIErr");
    }
    btn.disabled=false;ftDay=date;toast("נשמרו "+n+" תוצאות"+(bad?" ("+bad+" ערכים לא תקינים דולגו)":""));ftICloseF();
  };
  $("ftTabs").onclick=e=>{const b=e.target.closest("button");if(!b)return;ftTab=b.dataset.t;if(ftTab==="dash"){ftDashAnim=true;ftDashSig="";}renderFit();};
  addEventListener("hashchange",()=>{if(location.hash==="#fit"){ftTab="dash";ftDashAnim=true;ftDashSig="";}});
  $("ftPAct").onchange=renderFitProg;$("ftPSquad").onchange=renderFitProg;$("ftSquad").onchange=()=>{$("ftRows").dataset.id="";renderFitRes();};
  function fillFitActs(){const sel=$("ftAct");sel.textContent="";fitActs().forEach((t,n)=>{const o=el("option",null,n);o.value=n;sel.append(o);});const o=el("option",null,"+ פעילות אחרת…");o.value="__new";sel.append(o);}
  $("ftAct").onchange=()=>{$("ftCustom").hidden=$("ftAct").value!=="__new";};
  $("ftNew").onclick=()=>{fillFitActs();$("ftCustom").hidden=true;$("ftDate").value=todayKey();showErr("ftErr","");$("ftForm").hidden=false;$("ftBtns").hidden=true;$("ftEmpty").hidden=true;};
  $("ftCancel").onclick=()=>{$("ftForm").hidden=true;renderFit();};
  $("ftForm").onsubmit=async e=>{e.preventDefault();
    const unit=writeUnit();if(!unit)return showErr("ftErr","אין מסגרת פתוחה.");
    let act=$("ftAct").value,mtype=fitActs().get(act);
    if(act==="__new"){act=$("ftCName").value.trim();mtype=$("ftCType").value;if(!act)return showErr("ftErr","כתבו שם לפעילות.");}
    const date=$("ftDate").value;if(!date)return showErr("ftErr","בחרו תאריך.");
    const id=newId();const ok=await write("events/"+id,{kind:"fit",soldierId:"",unit,act,mtype,date,results:{},addedBy:uid,byName:(me&&me.name)||"",at:Date.now()},"ftErr");
    if(ok){$("ftForm").hidden=true;ftOpen=id;ftDay=date;renderFit();}
  };
  $("ftSClose").onclick=()=>{if(document.activeElement)document.activeElement.blur();setTimeout(()=>{const x=fitEv().find(z=>z.id===ftOpen);if(x)ftDay=x.date;ftOpen=null;renderFit();},50);};
  $("ftSDel").onclick=()=>{const b=$("ftSDel");if(!b.classList.contains("armed")){b.classList.add("armed");b.textContent="ללחוץ שוב כדי למחוק";setTimeout(()=>{b.classList.remove("armed");b.textContent="מחיקת המדידה";},3000);return;}
    const id=ftOpen;ftOpen=null;remove("events/"+id);b.classList.remove("armed");b.textContent="מחיקת המדידה";renderFit();};
  $("ftWa").onclick=()=>{
    const E=fitEv().sort((a,b)=>(b.date||"").localeCompare(a.date||"")||(b.at||0)-(a.at||0));
    const x=(ftOpen&&E.find(z=>z.id===ftOpen))||E[0];if(!x){toast("אין תוצאות לשליחה");return;}
    const t=x.mtype||"count",better=fitBetter(t);
    const R=Object.entries(x.results||{}).filter(([,v])=>v!=null&&v!=="").map(([sid,v])=>({s:soldierById(sid),v:+v})).filter(r=>r.s)
      .sort((a,b)=>better==="low"?a.v-b.v:b.v-a.v);
    if(!R.length){toast("אין תוצאות במדידה הזאת");return;}
    const L=["*"+x.act+(viewName()?" – "+viewName():"")+"*",fmtG(x.date),""];R.forEach((r,i)=>L.push((i+1)+". "+r.s.name+" – "+fmtFit(r.v,t)));
    sendWA(L.join("\n"));
  };

  /* ---------- מבנה וארגון לקרב ---------- */
  const FIG='<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11a7 6 0 0 1 14 0z" fill="currentColor" fill-opacity=".25"/><path d="M7 11h18"/><circle cx="16" cy="14" r="4"/><path d="M8 29c0-5 3.5-8 8-8s8 3 8 8"/><path d="M22 20l6-5"/></svg>';
  let obTab="iron",obSel=null,obSaveT=null;
  try{obTab=localStorage.getItem("obTab")||"iron";}catch(_){}if(obTab==="front")obTab="iron"; // "2 לפנים" is locked for now
  const obId=()=>{const id=curView();return "orbat-"+(id!=="*"?id:(me&&me.unitId)||"all");};
  const obDoc=()=>events.find(x=>x.id===obId())||null;
  let obLocal=null; // working copy, saved shortly after each change
  let obDirty=false;
  function obData(){
    const doc=obDoc();
    // keep my working copy while I'm editing; otherwise take the latest saved version (someone else may have changed it)
    if(obLocal&&obLocal.id===obId()&&(obDirty||!doc||(doc.at||0)<=(obLocal.at||0)))return obLocal;
    const d=JSON.parse(JSON.stringify(Object.assign({front:null,cols:null,at:0},doc||{},{id:obId()})));
    if(!d.front||!Array.isArray(d.front.groups))d.front={groups:[{id:newId(),title:"חוליית פיקוד",ids:[]},{id:newId(),title:"כיתה א'",ids:[]},{id:newId(),title:"כיתה ב'",ids:[]},{id:newId(),title:"כיתה ג'",ids:[]}]};
    if(!d.cols)d.cols={mode:"regular",right:[],left:[]};
    if(!Array.isArray(d.crews))d.crews=[1,2,3].map(i=>({id:"t"+i,name:"טנק "+i,s:{}})); // fixed ids: a rebuilt default copy still matches what is on screen
    obLocal=d;return d;
  }
  function obSave(){
    obDirty=true;if(obLocal)obLocal.at=Date.now();
    clearTimeout(obSaveT);obSaveT=setTimeout(async()=>{
      const d=obLocal;if(!d){obDirty=false;return;}const unit=writeUnit();if(!unit){obDirty=false;return showErr("obErr","בחרו מסגרת מוצגת.");}
      await write("events/"+d.id,{kind:"orbat",soldierId:"",unit,date:"",front:d.front,cols:d.cols,crews:d.crews||[],at:d.at,by:uid},"obErr");
      obDirty=false;
    },350);
  }
  const obPeople=()=>{const P=vis(soldiers);return P.slice().sort((a,b)=>((a.iron||9999)-(b.iron||9999))||(isCmdSoldier(b)-isCmdSoldier(a))||(a.name||"").localeCompare(b.name||"","he"));};
  function oCard(s,place){
    const b=el("button","ocard");b.type="button";svgSet(b,FIG);b.dataset.sid=s.id;
    b.append(el("span","pk",s.pakal||(isCmdSoldier(s)?(s.role&&s.role!=="חייל"?s.role:"מפקד"):"—")),el("span","nm",s.name||""));
    if(s.iron)b.append(el("span","ir",String(s.iron)));
    if(obSel&&obSel.sid===s.id)b.classList.add("sel");
    b.onclick=e=>{e.stopPropagation();obTap({sid:s.id,place});};
    return b;
  }
  // remove a soldier from wherever he is in the current tab's layout
  function obPull(d,sid){
    if(obTab==="front")d.front.groups.forEach(g=>{g.ids=g.ids.filter(x=>x!==sid);});
    else{d.cols.right=d.cols.right.filter(x=>x!==sid);d.cols.left=d.cols.left.filter(x=>x!==sid);}
  }
  const obList=(d,place)=>place==="pool"?null:obTab==="front"?(d.front.groups.find(g=>g.id===place)||{}).ids:place==="R"?d.cols.right:d.cols.left;
  // tap logic: first tap picks a soldier, second tap on a soldier swaps, on a "+" slot moves there
  function obTap(t){
    const d=obData();
    if(!obSel){if(t.sid){obSel=t;haptic(true);}renderOrbat();return;}
    const a=obSel;obSel=null;
    if(t.sid&&t.sid===a.sid){renderOrbat();return;}
    if(t.sid){ // swap places
      const la=obList(d,a.place),lb=obList(d,t.place);
      const ia=la?la.indexOf(a.sid):-1,ib=lb?lb.indexOf(t.sid):-1;
      if(la&&lb){la[ia]=t.sid;lb[ib]=a.sid;}
      else if(la&&!lb){la[ia]=t.sid;}          // a was placed, t from pool: t takes a's spot
      else if(!la&&lb){lb[ib]=a.sid;}          // a from pool takes t's spot
    }else if(t.slot){obPull(d,a.sid);const l=obList(d,t.slot);if(l)l.push(a.sid);}
    else if(t.pool){obPull(d,a.sid);}
    haptic(false);if(obTab==="cols")obRenumber(d);obSave();renderOrbat();
  }
  /* ---------- armor: a tank with four seats (מפקד, תותחן, טען, נהג) per crew ---------- */
  const CREW_SEATS=[["cmd","מפקד"],["gun","תותחן"],["ldr","טען"],["drv","נהג"]];
  // seat positions on the drawing (tank seen from above, front up): driver front, turret behind it
  const SEAT_POS={drv:[33,17],gun:[70,45],cmd:[70,69],ldr:[30,57]};
  const TANK_TOP='<svg viewBox="0 0 300 330" aria-hidden="true"><g fill="none" stroke-linejoin="round">'
    +'<rect x="38" y="40" width="34" height="262" rx="12" style="fill:var(--surface-2);stroke:var(--line-2)" stroke-width="2"/>'
    +'<rect x="228" y="40" width="34" height="262" rx="12" style="fill:var(--surface-2);stroke:var(--line-2)" stroke-width="2"/>'
    +[0,1,2,3,4,5,6,7,8,9,10].map(i=>'<path d="M40 '+(54+i*23)+'h30M230 '+(54+i*23)+'h30" style="stroke:var(--line)" stroke-width="2"/>').join("")
    +'<path d="M78 70 L96 30 H204 L222 70 V296 H78 Z" style="fill:color-mix(in srgb,var(--accent) 9%,var(--surface));stroke:var(--accent)" stroke-width="2.2"/>'
    +'<rect x="140" y="-6" width="20" height="150" rx="6" style="fill:color-mix(in srgb,var(--accent) 16%,var(--surface));stroke:var(--accent)" stroke-width="2"/>'
    +'<path d="M104 128 Q150 96 196 128 L208 236 Q150 262 92 236 Z" style="fill:color-mix(in srgb,var(--accent) 14%,var(--surface));stroke:var(--accent)" stroke-width="2.2"/>'
    +'<path d="M120 268h60M120 282h60" style="stroke:var(--line-2)" stroke-width="2"/>'
    +'</g></svg>';
  const obArmor=()=>{const cv=curView();let u=cv&&cv!=="*"?unitById(cv):null;if(!u)u=myUnit();return !!u&&brigadeType(u.path&&u.path.b)==="armor";};
  function crewWhere(d,sid){for(const c of d.crews)for(const [k,n] of CREW_SEATS)if(c.s[k]===sid)return {c,k,n};return null;}
  function renderCrews(){
    const d=obData(),box=$("obCrewList"),P=obPeople(),byId=new Map(P.map(s=>[s.id,s]));
    if(box.contains(document.activeElement)&&document.activeElement.tagName==="INPUT")return;
    box.textContent="";
    d.crews.forEach((c,ci)=>{
      const card=el("div","crewcard"),hd=el("div","crewhd");
      const nm=el("input");nm.value=c.name||"";nm.maxLength=24;nm.setAttribute("aria-label","שם הטנק");nm.placeholder="טנק "+(ci+1);
      nm.onchange=()=>{c.name=nm.value.trim()||("טנק "+(ci+1));obSave();};nm.onkeydown=e=>{if(e.key==="Enter")nm.blur();};
      const full=CREW_SEATS.filter(([k])=>c.s[k]&&byId.has(c.s[k])).length;
      const x=el("button","crewx","✕");x.type="button";x.setAttribute("aria-label","מחיקת הטנק");
      x.onclick=()=>{if(full&&!confirmTap(x,"למחוק?"))return;d.crews.splice(ci,1);obSave();renderCrews();};
      hd.append(nm,el("span","crewn",full+"/4"),x);card.append(hd);
      const tb=el("div","tankbox");tb.innerHTML=TANK_TOP;
      CREW_SEATS.forEach(([k,n])=>{const sid=c.s[k],s=sid&&byId.get(sid),b=el("button","seat"+(s?"":" empty"));b.type="button";
        const [x0,y0]=SEAT_POS[k];b.style.left=x0+"%";b.style.top=y0+"%";
        b.append(el("span","seatr",n),el("span","sn",s?cleanName(s.name):"+ שיבוץ"));
        b.onclick=()=>crewPick(c.id,k,n);tb.append(b);});
      card.append(tb);box.append(card);});
    if(!d.crews.length)box.append(el("div","empty","אין טנקים. לוחצים \"הוספת טנק\"."));
  }
  // a destructive tap needs a second tap within 3 seconds
  function confirmTap(b,txt){if(b.dataset.armed){delete b.dataset.armed;return true;}b.dataset.armed="1";const o=[...b.childNodes];b.textContent=txt;setTimeout(()=>{delete b.dataset.armed;b.replaceChildren(...o);},3000);return false;}
  // typing a tank role as someone's פק"ל seats him (armor only): his old seat is freed, the first free seat of that role is taken
  function crewFromPakal(sid,v){if(!obArmor())return;const seat=CREW_SEATS.find(([,n])=>n===v),d=obData(),cur=crewWhere(d,sid);
    if(cur&&(!seat||cur.k!==seat[0]))delete cur.c.s[cur.k];
    if(seat&&!(cur&&cur.k===seat[0])){const c=d.crews.find(x=>!x.s[seat[0]]);if(c)c.s[seat[0]]=sid;}
    obSave();}
  function crewPick(cid,k,n){
    const d=obData(),c=d.crews.find(x=>x.id===cid);if(!c)return;
    const P=obPeople(),b=sheet((c.name||"טנק")+" · "+n),w=el("div","crewpick");
    const put=sid=>{const d=obData(),c=d.crews.find(x=>x.id===cid);if(!c)return;
      // the seat is the soldier's פק"ל: whoever leaves a seat loses that role, whoever sits gets it
      const prev=c.s[k];
      if(prev&&prev!==sid){const ps=soldierById(prev);if(ps&&ps.pakal===n){ps.pakal="";patch("soldiers/"+prev,{pakal:""},"obErr");}}
      d.crews.forEach(x=>CREW_SEATS.forEach(([kk])=>{if(x.s[kk]===sid)delete x.s[kk];}));if(sid)c.s[k]=sid;else delete c.s[k];
      if(sid){const ns=soldierById(sid);if(ns&&ns.pakal!==n){ns.pakal=n;patch("soldiers/"+sid,{pakal:n},"obErr");}}
      haptic(true);obSave();closeSheet();renderCrews();};
    if(c.s[k]){const e0=el("button",null,"ריקון המקום");e0.type="button";e0.onclick=()=>put(null);w.append(e0);}
    const fit=s=>(s.pakal||"").trim()===n?0:1;
    const free=P.filter(s=>!crewWhere(d,s.id)).sort((a,b)=>fit(a)-fit(b)),busy=P.filter(s=>crewWhere(d,s.id));
    free.concat(busy).forEach(s=>{const wh=crewWhere(d,s.id),x=el("button",s.id===c.s[k]?"cur":"");x.type="button";
      x.append(cleanName(s.name),el("span",null,wh?(wh.c.name+" · "+wh.n):(s.pakal||"")));x.onclick=()=>put(s.id);w.append(x);});
    if(!P.length)w.append(el("div","mini","אין חיילים במסגרת המוצגת."));
    b.append(w);
  }
  $("obCrewAdd").onclick=()=>{const d=obData();d.crews.push({id:newId(),name:"טנק "+(d.crews.length+1),s:{}});obSave();renderCrews();
    setTimeout(()=>{const l=$("obCrewList").lastElementChild;if(l)l.scrollIntoView({behavior:"smooth",block:"center"});},50);};
  $("obCrewWa").onclick=()=>{const d=obData(),byId=new Map(vis(soldiers).map(s=>[s.id,s]));
    const t=d.crews.map(c=>"*"+(c.name||"טנק")+"*\n"+CREW_SEATS.map(([k,n])=>n+": "+(c.s[k]&&byId.get(c.s[k])?cleanName(byId.get(c.s[k]).name):"—")).join("\n")).join("\n\n");
    sendWA("*צוותי טנקים* · "+(viewName()||"")+"\n\n"+t);};
  // what is still locked here stays open for the developer, to try it out
  function obDevUnlock(){if(!realAdmin)return;document.querySelectorAll("#obTabs button.locked, #obColMode button.locked").forEach(b=>{b.classList.remove("locked");b.removeAttribute("aria-disabled");b.querySelectorAll("svg.ei").forEach(x=>x.remove());b.textContent=b.textContent.replace(/^🔒\s*/,"").trim();b.title="נעול לשאר המשתמשים";});}
  function renderOrbat(){obDevUnlock();
    {const P=vis(soldiers);if(obArmor()){const d=obData(),n=d.crews.reduce((a,c)=>a+CREW_SEATS.filter(([k])=>c.s[k]&&P.some(s=>s.id===c.s[k])).length,0);$("cntOb").textContent=d.crews.length?n+"/"+d.crews.length*4+" בצוותים":"—";}
     else{const n=P.filter(s=>s.iron).length;$("cntOb").textContent=P.length?n+"/"+P.length+" ממוספרים":"—";}}
    if($("v-orbat").hidden)return;
    {const ar=obArmor();$("obTabs").hidden=ar;$("obCrew").hidden=!ar;
      if(ar){["obIron","obFront","obCols","obPoolWrap","obWa","obImg"].forEach(id=>{if($(id))$(id).hidden=true;});renderCrews();return;}}
    document.querySelectorAll("#obTabs button").forEach(b=>{const on=b.dataset.t===obTab;b.classList.toggle("on",on);b.setAttribute("aria-selected",String(on));});
    $("obWa").hidden=obTab!=="cols";$("obImg").hidden=obTab!=="cols";
    $("obIron").hidden=obTab!=="iron";$("obFront").hidden=obTab!=="front";$("obCols").hidden=obTab!=="cols";
    document.body.classList.toggle("obsel",!!obSel);
    const P=obPeople(),byId=new Map(P.map(s=>[s.id,s]));
    if(obTab==="iron"){
      $("obPoolWrap").hidden=true;
      const ul=$("obIronList");if(ul.contains(document.activeElement))return;ul.textContent="";
      P.forEach(s=>{const li=el("li","ironrow"+(isCmdSoldier(s)?" cmd":""));
        const n=el("input","ironin");n.type="number";n.inputMode="numeric";n.min="1";n.value=s.iron||"";n.placeholder="#";n.setAttribute("aria-label","מספר ברזל של "+s.name);
        n.onchange=async()=>{const v=parseInt(n.value,10)||0;
          if(v&&P.some(o=>o.id!==s.id&&o.iron===v)){const o=P.find(o=>o.id!==s.id&&o.iron===v);toast("מספר "+v+" כבר שייך ל"+o.name);n.value=s.iron||"";return;}
          s.iron=v||0;n.blur();renderOrbat(); // move him to his place in the list right away
          await patch("soldiers/"+s.id,{iron:v||0},"obErr");};
        n.onkeydown=e=>{if(e.key==="Enter")n.blur();};
        const info=el("div","info");info.append(el("div","n1",s.name||""),el("div","n3",[sqName(s),s.role&&s.role!=="חייל"?s.role:""].filter(Boolean).join(" · ")||" "));
        const k=el("input","pakin");k.type="text";k.setAttribute("list","pakalList");k.maxLength=20;k.value=s.pakal||"";k.placeholder='פק"ל';k.setAttribute("aria-label",'פק"ל של '+s.name);
        k.onchange=()=>{const v=k.value.trim();patch("soldiers/"+s.id,{pakal:v},"obErr");crewFromPakal(s.id,v);};
        li.append(n,info,k);ul.append(li);});
      if(!P.length)ul.append(el("li","mini","אין חיילים במסגרת המוצגת."));
      return;
    }
    const d=obData(),placed=new Set();
    if(obTab==="front"){
      $("obPoolWrap").hidden=true;
      if(!$("bdOver").hidden)renderBoard();
      return;
    }else{
      const m=realAdmin&&d.cols.mode==="staggered"?"staggered":"regular"; // "staggered" is locked for now (open to the developer)
      document.querySelectorAll("#obColMode button").forEach(b=>b.classList.toggle("on",b.dataset.m===m));
      $("obColsBox").classList.toggle("staggered",m==="staggered");
      ["right","left"].forEach(key=>{d.cols[key]=d.cols[key].filter(id=>byId.has(id)&&!placed.has(id));d.cols[key].forEach(id=>placed.add(id));});
      if(Math.abs(d.cols.right.length-d.cols.left.length)>1){obRenumber(d);obSave();}
      const longest=Math.max(d.cols.right.length,d.cols.left.length);
      [["R","right",$("obColR"),"טור ימין"],["L","left",$("obColL"),"טור שמאל"]].forEach(([pl,key,col,lab])=>{
        col.textContent="";col.append(el("div","ocolh",lab));
        // shorter column: an empty "חסרה" box one before the last, so both columns are the same length
        const gap=longest-d.cols[key].length,missing=()=>{for(let k=0;k<gap;k++){const m=el("div","ocard colcard missing");m.append(el("span","cir","—"),el("span","nm","חסרה"));col.append(m);}};
        if(gap&&!d.cols[key].length)missing();
        d.cols[key].forEach((id,i)=>{const c=oCard(byId.get(id),pl);const s=byId.get(id);
          c.textContent="";c.classList.add("colcard");c.append(el("span","cir",s.iron?String(s.iron):"—"),el("span","nm",s.name||""),el("span","pk",s.pakal||""));
          const x=el("span","x","✕");x.onclick=e=>{e.stopPropagation();obPull(d,id);obSel=null;obRenumber(d);obSave();renderOrbat();};c.append(x);
          if(gap&&i===d.cols[key].length-1)missing();
          col.append(c);});
        if(!d.cols[key].length){const sl=el("button","oslot","+");sl.type="button";sl.onclick=()=>{if(obSel)obTap({slot:pl});else toast("מחזיקים חייל וגוררים לכאן");};col.append(sl);}});
    }
    const pool=P.filter(s=>!placed.has(s.id)),pb=$("obPool");pb.textContent="";
    pool.forEach(s=>pb.append(oCard(s,"pool")));
    $("obPoolWrap").hidden=false;$("obPoolN").textContent=pool.length?"("+pool.length+")":"— כולם משובצים";
    $("obPoolWrap").onclick=()=>{if(obSel&&obSel.place!=="pool")obTap({pool:true});};
  }
  document.querySelectorAll("#obTabs button").forEach(b=>b.onclick=()=>{if(b.classList.contains("locked")){toast("2 לפנים – בקרוב...");return;}obTab=b.dataset.t;obSel=null;try{localStorage.setItem("obTab",obTab);}catch(_){}renderOrbat();});
  document.querySelectorAll("#obColMode button").forEach(b=>b.onclick=()=>{
    if(b.classList.contains("locked")){toast("2 טורים רגיל – בקרוב...");return;}
    const d=obData();d.cols.mode=b.dataset.m;obSave();renderOrbat();});
  // destructive buttons need a second tap within 3 seconds

  /* ---------- "2 לפנים": an empty board turned 90°; drag soldiers anywhere on it ---------- */
  // positions are saved as fractions of the board (0..1), so they look the same on every phone
  function bdPos(){const d=obData();d.front=d.front||{};d.front.pos=d.front.pos||{};return d.front.pos;}
  function bdCard(s){const c=el("div","bdcard");c.dataset.sid=s.id;
    c.append(el("span","bir",s.iron?String(s.iron):"—"),el("span","bnm",s.name||""));
    if(s.pakal)c.append(el("span","bpk",s.pakal));return c;}
  function renderBoard(){
    const P=obPeople(),pos=bdPos(),byId=new Map(P.map(s=>[s.id,s]));
    Object.keys(pos).forEach(id=>{if(!byId.has(id))delete pos[id];});
    $("bdTitle").textContent="2 לפנים"+(viewName()?" · "+viewName():"");
    const B=$("bdBoard");B.querySelectorAll(".bdcard").forEach(x=>x.remove());
    // keep every card fully inside the board (a card dropped at the edge isn't cut off)
    const bw=B.clientWidth,bh=B.clientHeight;
    Object.entries(pos).forEach(([id,p])=>{const c=bdCard(byId.get(id));B.append(c);
      const cw=c.offsetWidth,ch=c.offsetHeight;
      c.style.left=Math.min(Math.max(p.x*bw,cw/2+2),bw-cw/2-2)+"px";c.style.top=Math.min(Math.max(p.y*bh,ch/2+2),bh-ch/2-2)+"px";});
    $("bdHint").hidden=Object.keys(pos).length>0;
    const pool=$("bdPool");pool.textContent="";
    const rest=P.filter(s=>!pos[s.id]);
    if(!rest.length)pool.append(el("span","mini","כולם על הלוח · גוררים חייל לכאן כדי להוריד אותו"));
    rest.forEach(s=>pool.append(bdCard(s)));
  }
  {
    // the inner frame is rotated 90° clockwise: board-x runs down the screen, board-y runs right-to-left
    const toBoard=(cx,cy)=>{const r=$("bdBoard").getBoundingClientRect();return {u:cy-r.top,v:r.right-cx,W:r.height,H:r.width};};
    let drag=null,ghost=null,off={u:0,v:0},lp=null,sx=0,sy=0;
    const over=$("bdOver");
    const begin=(c,cx,cy)=>{
      const fromBoard=c.parentNode===$("bdBoard");
      ghost=fromBoard?c:bdCard(byIdNow(c.dataset.sid));
      if(!fromBoard){ghost.classList.add("bdghost");$("bdBoard").append(ghost);c.classList.add("bdgone");}
      const b=toBoard(cx,cy);off={u:0,v:0};drag={c,fromBoard,sid:c.dataset.sid};ghost.classList.add("bddrag");move(cx,cy);haptic(true);};
    const byIdNow=id=>soldiers.find(x=>x.id===id);
    const move=(cx,cy)=>{if(!ghost)return;const b=toBoard(cx,cy);
      ghost.style.left=Math.max(0,Math.min(100,b.u/b.W*100))+"%";ghost.style.top=Math.max(0,Math.min(100,b.v/b.H*100))+"%";
      $("bdPool").classList.toggle("drop",b.v>b.H);};
    // the bottom row scrolls by swiping along it (the page is turned, so we scroll it ourselves)
    let scr=null;
    over.addEventListener("pointerdown",e=>{
      if(e.target.closest("#bdPool"))scr={y:e.clientY,x:e.clientX,on:false};
      const c=e.target.closest(".bdcard");if(!c||!over.contains(c))return;
      sx=e.clientX;sy=e.clientY;
      if(c.parentNode===$("bdBoard")){e.preventDefault();begin(c,sx,sy);return;}
      clearTimeout(lp);lp=setTimeout(()=>{lp=null;begin(c,sx,sy);},180);});
    over.addEventListener("pointermove",e=>{
      if(lp&&Math.hypot(e.clientX-sx,e.clientY-sy)>10){clearTimeout(lp);lp=null;}
      if(drag){e.preventDefault();move(e.clientX,e.clientY);return;}
      if(scr&&!lp){const dy=e.clientY-scr.y;if(scr.on||Math.abs(dy)>6){scr.on=true;$("bdPool").scrollLeft-=dy;scr.y=e.clientY;}}});
    const end=e=>{clearTimeout(lp);lp=null;scr=null;if(!drag)return;
      const b=toBoard(e.clientX,e.clientY),pos=bdPos(),inBoard=b.u>=0&&b.u<=b.W&&b.v>=0&&b.v<=b.H;
      if(inBoard)pos[drag.sid]={x:+(b.u/b.W).toFixed(4),y:+(b.v/b.H).toFixed(4)};else delete pos[drag.sid];
      $("bdPool").classList.remove("drop");drag=null;ghost=null;obSave();renderBoard();};
    over.addEventListener("pointerup",end);over.addEventListener("pointercancel",end);
    over.addEventListener("touchmove",e=>{e.preventDefault();},{passive:false});
    over.addEventListener("contextmenu",e=>e.preventDefault());
  }
  $("bdOpen").onclick=()=>{$("bdOver").hidden=false;document.body.classList.add("bdopen");renderBoard();};
  $("bdClose").onclick=()=>{$("bdOver").hidden=true;document.body.classList.remove("bdopen");};
  addEventListener("hashchange",()=>{$("bdOver").hidden=true;document.body.classList.remove("bdopen");});
  {let t=null;const b=$("bdClear");b.onclick=()=>{if(!t){b.textContent="לחצו שוב לניקוי";b.classList.add("armed");t=setTimeout(()=>{t=null;b.textContent="ניקוי";b.classList.remove("armed");},3000);return;}
    clearTimeout(t);t=null;b.textContent="ניקוי";b.classList.remove("armed");const d=obData();d.front.pos={};obSave();renderBoard();};}
  $("bdImg").onclick=()=>{
    const P=obPeople(),pos=bdPos(),byId=new Map(P.map(s=>[s.id,s]));const ids=Object.keys(pos).filter(id=>byId.has(id));
    if(!ids.length){toast("הלוח ריק");return;}
    const W=1600,H=1000,c=document.createElement("canvas");c.width=W;c.height=H+110;const x=c.getContext("2d");x.direction="rtl";x.textBaseline="middle";
    x.fillStyle="#f4f3ec";x.fillRect(0,0,W,H+110);x.fillStyle="#3d4a1e";x.fillRect(0,0,W,90);
    x.fillStyle="#fff";x.textAlign="right";x.font='44px "Secular One", sans-serif';x.fillText($("bdTitle").textContent,W-30,46);
    x.font='600 26px "Assistant", sans-serif';x.fillStyle="#dfe6c8";x.textAlign="left";x.fillText(waDate(Date.now()),30,48);
    const rr=(X,Y,w,h,r)=>{x.beginPath();x.moveTo(X+r,Y);x.arcTo(X+w,Y,X+w,Y+h,r);x.arcTo(X+w,Y+h,X,Y+h,r);x.arcTo(X,Y+h,X,Y,r);x.arcTo(X,Y,X+w,Y,r);x.closePath();};
    ids.forEach(id=>{const s=byId.get(id),p=pos[id];
      // card width follows the name, so nothing is cut off
      x.font='700 24px "Assistant", sans-serif';const nw=x.measureText(s.name||"").width;
      x.font='600 20px "Assistant", sans-serif';const pw=s.pakal?x.measureText(s.pakal).width:0;
      const w=Math.ceil(Math.max(nw+40+28,pw+28,120)),h=s.pakal?88:64;
      // board-x runs along the long side; on the picture the long side is horizontal (right → left like Hebrew)
      let cx=W-30-p.x*(W-60),cy=110+p.y*(H-40);
      cx=Math.min(Math.max(cx,w/2+10),W-w/2-10);cy=Math.min(Math.max(cy,90+h/2+10),H+110-h/2-10);
      x.fillStyle="#fff";rr(cx-w/2,cy-h/2,w,h,14);x.fill();x.strokeStyle="#c9c7b6";x.lineWidth=2;x.stroke();
      x.fillStyle="#2b3216";rr(cx+w/2-48,cy-h/2+10,38,38,10);x.fill();x.fillStyle="#fff";x.textAlign="center";x.font='700 21px "Assistant", sans-serif';x.fillText(s.iron?String(s.iron):"—",cx+w/2-29,cy-h/2+30);
      x.textAlign="right";x.fillStyle="#1d2110";x.font='700 24px "Assistant", sans-serif';x.fillText(s.name||"",cx+w/2-56,cy-h/2+30);
      if(s.pakal){x.fillStyle="#6b705c";x.font='600 20px "Assistant", sans-serif';x.fillText(s.pakal,cx+w/2-14,cy+h/2-20);}});
    c.toBlob(async blob=>{if(!blob)return;const f=new File([blob],"2-lefanim.png",{type:"image/png"});
      try{if(navigator.canShare&&navigator.canShare({files:[f]})){await navigator.share({files:[f],title:"2 לפנים"});return;}}catch(e){if(e&&e.name==="AbortError")return;}
      const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="2-lefanim.png";document.body.append(a);a.click();a.remove();toast("התמונה נשמרה בהורדות");},"image/png");
  };
  $("obWa").onclick=()=>{
    const d=obData(),byId=new Map(vis(soldiers).map(s=>[s.id,s]));
    const R=d.cols.right.filter(id=>byId.has(id)),L=d.cols.left.filter(id=>byId.has(id));
    if(!R.length&&!L.length){toast("הטורים ריקים");return;}
    const n=Math.max(R.length,L.length),pad=a=>{const g=n-a.length;if(!g)return a;if(!a.length)return Array(g).fill(null);return [...a.slice(0,-1),...Array(g).fill(null),a[a.length-1]];};
    const r=pad(R),l=pad(L);
    // one person per line, each column as its own list (side-by-side text breaks in WhatsApp)
    const RLM="\u200f";
    const line=id=>{if(!id)return RLM+"▫️ חסרה";const s=byId.get(id);return RLM+(s.iron?"*"+s.iron+"*":"–")+" "+s.name+(s.pakal?" · "+s.pakal:"");};
    const L2=["*2 טורים מדורג"+(viewName()?" – "+viewName():"")+"*",waDate(Date.now()),"","*טור ימין* ⬇️"];
    r.forEach(id=>L2.push(line(id)));
    L2.push("","*טור שמאל* ⬇️");
    l.forEach(id=>L2.push(line(id)));
    L2.push("","סה\"כ "+(R.length+L.length)+" · 1 למטה מימין");
    sendWA(L2.join("\n"));
  };
  // the two columns as a picture (a table you can send in WhatsApp)
  $("obImg").onclick=async()=>{
    const d=obData(),byId=new Map(vis(soldiers).map(s=>[s.id,s]));
    const R=d.cols.right.filter(id=>byId.has(id)),L=d.cols.left.filter(id=>byId.has(id));
    if(!R.length&&!L.length){toast("הטורים ריקים");return;}
    const n=Math.max(R.length,L.length),pad=a=>{const g=n-a.length;if(!g)return a;if(!a.length)return Array(g).fill(null);return [...a.slice(0,-1),...Array(g).fill(null),a[a.length-1]];};
    const r=pad(R),l=pad(L);
    try{await document.fonts.load('700 30px "Assistant"');await document.fonts.load('30px "Secular One"');}catch(_){}
    const W=1080,M=36,G=24,CW=(W-2*M-G)/2,RH=104,TOP=230,H=TOP+n*(RH+14)+110;
    const c=document.createElement("canvas");c.width=W;c.height=H;const x=c.getContext("2d");
    x.direction="rtl";x.textBaseline="middle";
    x.fillStyle="#f4f3ec";x.fillRect(0,0,W,H);
    x.fillStyle="#3d4a1e";x.fillRect(0,0,W,150);
    x.fillStyle="#fff";x.textAlign="right";x.font='54px "Secular One", sans-serif';
    x.fillText("2 טורים מדורג",W-M,62);
    x.font='600 30px "Assistant", sans-serif';x.fillStyle="#dfe6c8";
    x.fillText([viewName(),waDate(Date.now())].filter(Boolean).join("  ·  "),W-M,116);
    x.fillStyle="#5b6440";x.font='700 30px "Assistant", sans-serif';x.textAlign="center";
    x.fillText("טור ימין",W-M-CW/2,195);x.fillText("טור שמאל",M+CW/2,195);
    const rr=(X,Y,w,h,rad)=>{x.beginPath();x.moveTo(X+rad,Y);x.arcTo(X+w,Y,X+w,Y+h,rad);x.arcTo(X+w,Y+h,X,Y+h,rad);x.arcTo(X,Y+h,X,Y,rad);x.arcTo(X,Y,X+w,Y,rad);x.closePath();};
    const fit=(t,maxW)=>{if(x.measureText(t).width<=maxW)return t;while(t.length>1&&x.measureText(t+"…").width>maxW)t=t.slice(0,-1);return t+"…";};
    const cell=(id,X,Y)=>{
      if(!id){x.setLineDash([12,8]);x.strokeStyle="#c0504d";x.lineWidth=3;rr(X,Y,CW,RH,18);x.stroke();x.setLineDash([]);
        x.fillStyle="#c0504d";x.font='700 34px "Assistant", sans-serif';x.textAlign="center";x.fillText("חסרה",X+CW/2,Y+RH/2);return;}
      const s=byId.get(id);
      x.fillStyle="#fff";rr(X,Y,CW,RH,18);x.fill();x.strokeStyle="#d9d7c8";x.lineWidth=2;x.stroke();
      x.fillStyle="#2b3216";rr(X+CW-18-74,Y+15,74,74,14);x.fill();
      x.fillStyle="#fff";x.textAlign="center";x.font='700 38px "Assistant", sans-serif';x.fillText(s.iron?String(s.iron):"—",X+CW-18-37,Y+RH/2+2);
      x.textAlign="right";x.fillStyle="#1d2110";x.font='700 33px "Assistant", sans-serif';
      const tx=X+CW-18-74-18,mw=CW-18-74-18-18;
      x.fillText(fit(s.name||"",mw),tx,Y+(s.pakal?38:RH/2));
      if(s.pakal){x.fillStyle="#6b705c";x.font='600 26px "Assistant", sans-serif';x.fillText(fit(s.pakal,mw),tx,Y+74);}
    };
    for(let i=0;i<n;i++){const Y=TOP+i*(RH+14);cell(r[i],W-M-CW,Y);cell(l[i],M,Y);}
    x.fillStyle="#5b6440";x.font='600 28px "Assistant", sans-serif';x.textAlign="center";
    x.fillText("סה\"כ "+(R.length+L.length)+"  ·  1 למטה מימין",W/2,H-55);
    c.toBlob(async blob=>{
      if(!blob){toast("לא הצלחתי ליצור תמונה");return;}
      const f=new File([blob],"2-turim.png",{type:"image/png"});
      try{if(navigator.canShare&&navigator.canShare({files:[f]})){await navigator.share({files:[f],title:"2 טורים מדורג"});return;}}catch(e){if(e&&e.name==="AbortError")return;}
      const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="2-turim.png";document.body.append(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(a.href),4000);toast("התמונה נשמרה בהורדות – אפשר לשלוח אותה בוואטסאפ");
    },"image/png");
  };
  const armTwice=(btn,label,ask,act)=>{let t;btn.onclick=()=>{
    if(!btn.classList.contains("armed")){btn.classList.add("armed");btn.textContent=ask;haptic(true);t=setTimeout(()=>{btn.classList.remove("armed");btn.textContent=label;},3000);return;}
    clearTimeout(t);btn.classList.remove("armed");btn.textContent=label;act();};};
  $("obAuto").onclick=async()=>{
    const P=obPeople(),used=new Set(P.map(s=>s.iron).filter(Boolean));let n=1,ops=0;
    const b=fs.batch();
    P.filter(s=>!s.iron).forEach(s=>{while(used.has(n))n++;used.add(n);b.update(fs.doc("soldiers/"+s.id),{iron:n});ops++;});
    if(!ops){toast("לכולם כבר יש מספר");return;}
    try{await qc(b.commit());toast("מוספרו "+ops);}catch(e){showErr("obErr",errMsg(e));}
  };
  const colsAuto=()=>{
    const d=obData(),P=obPeople().filter(s=>s.iron);
    if(!P.length){toast("קודם תנו מספרי ברזל");return;}
    // highest number on top, 1 at the bottom
    const desc=P.slice().sort((a,b)=>b.iron-a.iron);
    d.cols.right=desc.filter(s=>s.iron%2===1).map(s=>s.id);d.cols.left=desc.filter(s=>s.iron%2===0).map(s=>s.id);
    obSel=null;obRenumber(d);obSave();renderOrbat();toast("סודר לפי מספרי ברזל");
  };
  armTwice($("obColsAuto"),"מילוי לפי מספרי ברזל","לחצו שוב – הטורים יוחלפו",colsAuto);
  armTwice($("obColsClr"),"ניקוי","לחצו שוב לניקוי הטורים",()=>{const d=obData();d.cols.right=[];d.cols.left=[];obSel=null;obSave();renderOrbat();toast("הטורים נוקו");});
  /* iron numbers follow the two columns: bottom row right = 1, left = 2, the row above 3,4 …
     ("חסרה" boxes are skipped). Anyone not in the columns has no number. */
  function obRenumber(d){
    // never more than one "חסרה": take the soldier standing next to the empty box and move him into it
    const fix=(lg,sh)=>{while(lg.length-sh.length>1){const m=sh.length,at=Math.max(0,m-1);sh.splice(at,0,lg.splice(at,1)[0]);}};
    fix(d.cols.right,d.cols.left);fix(d.cols.left,d.cols.right);
    const R=d.cols.right.slice(),L=d.cols.left.slice(),n=Math.max(R.length,L.length);
    const pad=a=>{const g=n-a.length;if(!g)return a;if(!a.length)return Array(g).fill(null);return [...a.slice(0,-1),...Array(g).fill(null),a[a.length-1]];};
    const r=pad(R),l=pad(L),num=new Map();let k=1;
    for(let i=n-1;i>=0;i--){if(r[i])num.set(r[i],k++);if(l[i])num.set(l[i],k++);}
    const b=fs.batch();let ops=0;
    vis(soldiers).forEach(s=>{const v=num.get(s.id)||0;if((s.iron||0)!==v){s.iron=v;b.update(fs.doc("soldiers/"+s.id),{iron:v});ops++;}});
    if(ops)qc(b.commit()).catch(e=>showErr("obErr",errMsg(e)));
  }
  /* long-press a soldier in "2 טורים" and drag him: to another spot, the other column, or back to the list */
  {
    const root=$("v-orbat");let lp=null,drag=null,ghost=null,gx=0,gy=0,lx=0,ly=0,sx=0,sy=0,last=0,justDragged=false;
    let snap=null,cur=null,rects=null,els=null;
    const cardsIn=sel=>[...document.querySelectorAll(sel.split(",").map(x=>x.trim()+" .ocard[data-sid]").join(","))];
    const inside=(r,mx,my)=>lx>r.left+mx&&lx<r.right-mx&&ly>r.top+my&&ly<r.bottom-my;
    const place=()=>{if(ghost)ghost.style.transform="translate("+(lx-gx)+"px,"+(ly-gy)+"px) scale(1.04)";};
    const clone=o=>({R:o.R.slice(),L:o.L.slice(),P:o.P.slice()});
    const where=(o,id)=>{for(const k of ["R","L","P"]){const i=o[k].indexOf(id);if(i>=0)return [k,i];}return [null,-1];};
    const missEl=()=>{const m=el("div","ocard colcard missing");m.append(el("span","cir","—"),el("span","nm","חסרה"));return m;};
    // lay the cards out in this order (the "חסרה" box stays one before the last of the shorter column)
    function arrange(o){
      const n=Math.max(o.R.length,o.L.length);
      [["R",$("obColR")],["L",$("obColL")]].forEach(([k,col])=>{
        col.querySelectorAll(".ocard").forEach(x=>{if(x.classList.contains("missing"))x.remove();});
        const slot=col.querySelector(".oslot"),put=x=>slot?col.insertBefore(x,slot):col.append(x);
        const a=o[k],gap=n-a.length;
        if(gap&&!a.length)for(let g=0;g<gap;g++)put(missEl());
        a.forEach((id,i)=>{if(gap&&i===a.length-1)for(let g=0;g<gap;g++)put(missEl());put(els.get(id));});});
      o.P.forEach(id=>$("obPool").append(els.get(id)));
      cur=o;
    }
    const start=c=>{drag=c;const r=c.getBoundingClientRect();gx=sx-r.left;gy=sy-r.top;
      const ids=sel=>cardsIn(sel).map(x=>x.dataset.sid);
      snap={R:ids("#obColR"),L:ids("#obColL"),P:ids("#obPool")};cur=clone(snap);
      els=new Map(cardsIn("#obColR, #obColL, #obPool").map(x=>[x.dataset.sid,x]));
      rects=new Map([...els].map(([id,x])=>[id,x.getBoundingClientRect()]));
      ghost=c.cloneNode(true);ghost.classList.add("oghost");ghost.style.width=r.width+"px";ghost.style.height=r.height+"px";document.body.append(ghost);
      c.classList.add("odragging");obSel=null;document.body.classList.remove("obsel");
      root.querySelectorAll(".ocard.sel").forEach(x=>x.classList.remove("sel"));haptic(true);place();};
    root.addEventListener("pointerdown",e=>{
      if(obTab!=="cols")return;const c=e.target.closest(".ocard[data-sid]");
      if(!c||e.target.closest(".x")||!c.closest("#obColsBox,#obPool"))return;
      sx=lx=e.clientX;sy=ly=e.clientY;clearTimeout(lp);lp=setTimeout(()=>{lp=null;start(c);},280);});
    root.addEventListener("pointermove",e=>{
      lx=e.clientX;ly=e.clientY;
      if(lp&&Math.hypot(lx-sx,ly-sy)>8){clearTimeout(lp);lp=null;}
      if(!drag)return;e.preventDefault();place();
      const now=Date.now();if(now-last<120)return;
      const me_=drag.dataset.sid,[dk,di]=where(snap,me_);
      const t=cardsIn("#obColR, #obColL, #obPool").filter(x=>x!==drag).find(x=>{const r=x.getBoundingClientRect();return inside(r,r.width*.15,r.height*.2);});
      if(t){
        const tid=t.dataset.sid,[tk,ti]=where(snap,tid),o=clone(snap);
        const rd=rects.get(me_),rt=rects.get(tid),h=rd.height,dy=Math.abs(rt.top-rd.top);
        // right next to where he stood (above/below, or beside him): just swap the two
        const near=dk!=="P"&&tk!=="P"&&((tk===dk&&dy<h*1.7)||(tk!==dk&&dy<h*.5));
        if(near){o[dk][di]=tid;o[tk][ti]=me_;}
        else{o[dk].splice(di,1);const idx=o[tk].indexOf(tid);o[tk].splice(tk===dk&&di<=ti?idx+1:idx,0,me_);}
        if(JSON.stringify(o)!==JSON.stringify(cur)){arrange(o);last=now;haptic(false);}
        return;}
      // over an empty part of a column → to its end; over the list → back to the list
      for(const [k,col] of [["R",$("obColR")],["L",$("obColL")]]){const r=col.getBoundingClientRect();
        if(inside(r,0,0)&&where(cur,me_)[0]!==k&&!t){const o=clone(snap);o[dk].splice(di,1);o[k].push(me_);arrange(o);last=now;haptic(false);return;}}
      const pr=$("obPoolWrap").getBoundingClientRect();
      if(inside(pr,0,0)&&where(cur,me_)[0]!=="P"){const o=clone(snap);o[dk].splice(di,1);o.P.push(me_);arrange(o);last=now;haptic(false);}
    });
    const end=()=>{clearTimeout(lp);lp=null;if(!drag)return;
      const c=drag;drag=null;if(ghost){ghost.remove();ghost=null;}c.classList.remove("odragging");
      justDragged=true;setTimeout(()=>{justDragged=false;},350);
      const d=obData(),o=cur||snap;d.cols.right=o.R.slice();d.cols.left=o.L.slice();
      obRenumber(d);obSave();renderOrbat();};
    root.addEventListener("pointerup",end);root.addEventListener("pointercancel",end);
    root.addEventListener("touchmove",e=>{if(drag)e.preventDefault();},{passive:false});
    root.addEventListener("click",e=>{if(justDragged){e.preventDefault();e.stopPropagation();}},true);
    root.addEventListener("contextmenu",e=>{if(e.target.closest(".ocard"))e.preventDefault();});
  }
  addEventListener("hashchange",()=>{obSel=null;if(!obDirty)obLocal=null;});

  /* notes that mention "בלאי" go to the wear list automatically (one wear item per note, never twice) */
  const wearItemFromNote=t=>(t||"").replace(/בלאי/g," ").replace(/[-–:,.]+/g," ").replace(/\s+/g," ").trim()||"בלאי";
  let wearSyncBusy=false;
  async function syncWearNotes(){
    if(wearSyncBusy||!uid||!soldiersLoaded)return;
    const todo=[];
    vis(soldiers).forEach(s=>sNotes(s).forEach(g=>{if(!/בלאי/.test(g.text||""))return;
      if(g.id==="_old"?s.noteWear:g.wear)return; // already sent to the wear list
      todo.push({s,g,wid:"wear-"+s.id+"-"+(g.id==="_old"?"note":g.id)});}));
    if(!todo.length)return;
    wearSyncBusy=true;
    try{const b=fs.batch();
      const bySol=new Map();todo.forEach(t=>{if(!bySol.has(t.s.id))bySol.set(t.s.id,t.s);});
      bySol.forEach(s=>{const ids=new Set(todo.filter(t=>t.s.id===s.id).map(t=>t.g.id)),upd={};
        if(ids.has("_old"))upd.noteWear=true;
        if((s.gaps||[]).some(g=>ids.has(g.id)))upd.gaps=(s.gaps||[]).map(g=>ids.has(g.id)?Object.assign({},g,{wear:true}):g);
        b.update(fs.doc("soldiers/"+s.id),upd);});
      todo.forEach(({s,g,wid})=>b.set(fs.doc("events/"+wid),{kind:"wear",soldierId:s.id,ownerName:"",ownerMember:"",unit:s.unit,item:wearItemFromNote(g.text),why:"מהערה: "+g.text,status:"open",date:"",at:g.at||Date.now(),addedBy:uid,addedByName:(me&&me.name)||"",fromNote:true}));
      await qc(b.commit());}catch(e){console.warn("wear sync",e);}
    wearSyncBusy=false;
  }
  // updates from the server often come in bursts: redraw once per burst instead of once per update
  let renderQueued=false,touching=0,renderLater=false;
  // while a finger is on the screen (swiping a switch, dragging) don't redraw under it; catch up when it lifts
  addEventListener("pointerdown",()=>{touching++;},true);
  const lift=()=>{touching=Math.max(0,touching-1);if(!touching&&renderLater){renderLater=false;renderAll();}};
  addEventListener("pointerup",lift,true);addEventListener("pointercancel",lift,true);
  function renderAll(){
    if(!ready||renderQueued)return;
    if(touching){renderLater=true;setTimeout(()=>{if(renderLater&&touching){touching=0;lift();}},4000);return;}
    renderQueued=true;
    requestAnimationFrame(()=>{renderQueued=false;try{renderAllNow();}catch(e){console.warn("render",e);}});
  }
  const SNAP_IDS=["meName","meRole","meUnit","meId","cntAt","cntVf","cntSc","scTP","scTN","scTPP","scTNN","cntAb","cntWr","cntNm","cntOb","cntGp","cntVh","cntRq","rqBadge","cntMd","mdBadge","cntFt","cntMine","pendBadge","gapBadge","faultBadge","openUnits","viewWrap"];
  let lastSnap="";
  function saveHomeSnap(){
    try{const t={};SNAP_IDS.forEach(id=>{const e=$(id);if(e)t[id]=[id==="openUnits"||id==="viewWrap"?null:e.textContent,e.hidden];});
      const tiles=[...$("homeTiles").querySelectorAll(":scope > .tile")].map(x=>{const d=x.querySelector(":scope > .td");let html="";if(d){const c=d.cloneNode(true);c.querySelectorAll(".vz").forEach(v=>v.replaceWith(el("div","vz")));html=c.innerHTML;}return [x.getAttribute("href"),x.hidden,html];});
      const vs=$("viewUnit"),vo=vs&&vs.selectedOptions&&vs.selectedOptions[0];
      const D=$("homeDash"),dash=D&&!D.hidden&&D.parentNode===$("homeTiles")?D.innerHTML:"",en=$("tdEmptyNote");
      const j=JSON.stringify({t,tiles,view:vo?vo.textContent:"",dash,empties:[...$("homeTiles").querySelectorAll(":scope > .tile.tdempty")].map(x=>x.getAttribute("href")),en:en&&!en.hidden?en.textContent:""});if(j!==lastSnap){lastSnap=j;localStorage.setItem("homeSnap",j);}}catch(_){}
  }
  // which data each screen shows; a screen is redrawn only when one of these changed
  let verS=0,verW=0,verE=0,verR=0,verM=0,verU=0,verT=0,verMe=0,verSeen=0,dataVer=0,membersKey="",meKey="";
  const SCREEN_DEPS={"v-guard":"se","v-goals":"se","v-tasks":"se","v-fitp":"se","v-tash":"s","v-pun":"se","v-weapons":"wsmu","v-zr":"wsmu","v-orbat":"se","v-soldiers":"swremu","v-gaps":"sw","v-wear":"es","v-fit":"se","v-nmr":"e","v-nmrd":"e","v-mine":"wm","v-units":"umtx","v-attend":"sermua","v-verify":"wsermua"};
  const lastSig={};const lastSigReset=()=>{for(const k in lastSig)delete lastSig[k];};
  function screenSig(id){
    const dep=SCREEN_DEPS[id],d=new Date();
    const V={s:verS,w:verW,e:verE,r:verR,m:verM,u:verU,t:verT,x:verSeen,get a(){return todayKey()+":"+visRO(soldiers).filter(z=>awayInfo(z.id)).map(z=>z.id).join(".");}};
    return (dep?dep.split("").map(c=>V[c]).join(","):[verS,verW,verE,verR,verM,verU,verT,d.getHours()+":"+d.getMinutes()].join(","))+(id==="v-home"?"|"+verSeen:"")+"|"+curView()+"|"+location.hash+"|"+verMe;
  }
  function renderAllNow(force){
    if(!ready)return;
    const cur=ALL.find(i=>!$(i).hidden);let skip=null;
    if(cur){const sg=screenSig(cur);if(!force&&lastSig[cur]===sg)skip=cur;lastSig[cur]=sg;}
    renderAllFull(skip);
  }
  // every screen's renderer; the hidden ones only refresh their home-tile numbers
  function renderAllFull(skip){
    setTimeout(saveHomeSnap,0);try{stPush();}catch(_){}
    if(fs)setTimeout(syncWearNotes,0);
    if(fs)choresLater();
    const R=(id,f)=>{if(skip!==id)f();};
    renderMe();R("v-soldiers",renderS);R("v-weapons",renderW);
    if(curSoldier)R("v-soldier",renderDetail);
    if(!$("v-units").hidden)R("v-units",renderUnits);
    R("v-mine",renderMine);R("v-attend",renderAttend);R("v-verify",renderVerify);R("v-sched",renderSched);R("v-absent",renderAbsent);R("v-wear",renderWear);R("v-nmr",renderNmr);R("v-nmrd",renderNmrD);R("v-gaps",renderGaps);R("v-orbat",renderOrbat);R("v-zr",renderZR);R("v-reqs",renderReqList);R("v-med",renderMedList);R("v-fit",renderFit);R("v-pun",renderPun);R("v-mk",renderMk);R("v-tasks",renderTasks);R("v-guard",renderGuard);R("v-goals",renderGoals);R("v-tash",renderTash);R("v-fitp",renderFitCard);
    renderHomeCounts();try{renderOnboard();}catch(e){console.warn(e);}try{renderBoard();}catch(e){console.warn("board",e);}try{tabsUpdate();}catch(_){}
  }
  let choresT=null;
  function choresLater(){if(choresT)return;choresT=setTimeout(()=>{choresT=null;if(!ready||!fs)return;
    try{ensureLink();}catch(e){console.warn(e);}try{mergeSweep();}catch(e){console.warn(e);}try{linkSweep();}catch(e){console.warn(e);}try{fixOldPaste();}catch(e){console.warn(e);}},700);}
  function renderHomeCounts(){
    {const t=key(new Date()),ue=unitEv().filter(x=>onDay(x,t)).length,ab=absEv().filter(x=>onDay(x,t)).length+vis(requests).filter(r=>r.status==="approved"&&r.from&&r.from<=t&&(r.to||r.from)>=t).length;
     const P=unitEv().filter(x=>x.start&&/^\d{1,2}:\d{2}/.test(x.start)&&onDay(x,t)).sort((a,b)=>a.start.localeCompare(b.start)),pos=P.length?nowPos(P,t):null;
     {const cur=pos&&pos.cur>=0&&pos.label==="עכשיו"?pos.cur:-1,pv=cur>0?P[cur-1]:null,nx=cur>=0?P[cur+1]:(pos&&pos.label==="בקרוב"?P[1]:null);
      const pp=cur>1?P[cur-2]:null,nn=cur>=0?P[cur+2]:(pos&&pos.label==="בקרוב"?P[2]:null),ln=x=>x?x.start+" "+x.title:"";
      $("scTPP").hidden=!pp;$("scTPP").textContent=ln(pp);$("scTNN").hidden=!nn;$("scTNN").textContent=ln(nn);
      $("scTP").hidden=!pv;$("scTP").textContent=pv?pv.start+" "+pv.title:"";$("scTN").hidden=!nx;$("scTN").textContent=nx?nx.start+" "+nx.title:"";}
     $("cntSc").textContent=pos&&pos.cur>=0&&pos.label==="עכשיו"?"עכשיו: "+P[pos.cur].title:pos&&pos.label==="בקרוב"?"בקרוב: "+P[0].title:(ue?ue+" אירועים היום":"אין אירועים היום");$("cntAb").textContent=ab?ab+" היום":"אין היום";}
    {const S=vis(soldiers).filter(s=>!isCmdSoldier(s)),here=S.filter(s=>!awayInfo(s.id)),m=getMarks(rollKey("att"));
     $("cntAt").textContent=here.length+" "+hereWord()+(S.length-here.length?" · "+(S.length-here.length)+(viewLoc()?" לא איתם":" בבית"):"")+(m.size?" · ✓"+here.filter(s=>m.has(s.id)).length:"");
     $("cntVf").textContent=vis(weapons).length+" פריטים";}
    try{alertsRefresh();}catch(e){console.warn(e);}
    try{renderWidgets();}catch(e){console.warn(e);}
    renderTileData();
  }



  /* ---------- מענים: the commander decides the punishment; the app only collects, schedules and keeps track ---------- */
  const PUN_T={hours:{n:"שעות ביציאה",u:"שעות",one:"שעה"},day:{n:"ימים ביציאה",u:"ימים",one:"יום"},shabbat:{n:"שבת",u:"שבתות",one:"שבת"},other:{n:"אחר",u:"",one:""}};
  const PUN_WHY=["איחור","ציוד חסר","אי-ציות","ניקיון","טלפון","הופעה","שינה בשמירה","יציאה ללא אישור"];
  const punEv=()=>visRO(events).filter(x=>x.kind==="pun");
  const punOpen=()=>punEv().filter(x=>x.status!=="done"&&x.status!=="canceled");
  const punTxt=x=>x.ptype==="other"?(x.other||"אחר"):x.amount===1?(x.ptype==="hours"?"שעה ביציאה":x.ptype==="day"?"יום ביציאה":"שבת"):(x.amount+" "+(x.ptype==="hours"?"שעות ביציאה":x.ptype==="day"?"ימים ביציאה":"שבתות"));
  const satKey=k=>{const d=parseKey(k);d.setDate(d.getDate()+((6-d.getDay()+7)%7));return key(d);};
  const nextSats=n=>{const out=[];let k=satKey(todayKey());for(let i=0;i<n;i++){out.push(k);const d=parseKey(k);d.setDate(d.getDate()+7);k=key(d);}return out;};
  const shortD=k=>{const d=parseKey(k);return d.getDate()+"."+(d.getMonth()+1);};
  let puType=null,puPicked=[],puOpenS=null,puFilter="",puHist=false,puWhenK="";
  // how much a soldier owes, one line per kind ("6 שעות · יום · 2 שבתות")
  function debtOf(list){
    const sum={hours:0,day:0,shabbat:0},oth=[];
    list.forEach(x=>{if(x.ptype==="other")oth.push(x.other||"אחר");else sum[x.ptype]=(sum[x.ptype]||0)+(+x.amount||0);});
    const P=[];
    if(sum.hours)P.push({t:sum.hours===1?"שעה":sum.hours+" שעות",k:"hours"});
    if(sum.day)P.push({t:sum.day===1?"יום":sum.day+" ימים",k:"day"});
    if(sum.shabbat)P.push({t:sum.shabbat===1?"שבת":sum.shabbat+" שבתות",k:"shabbat"});
    oth.forEach(o=>P.push({t:o,k:"other"}));
    return {sum,P};
  }
  const recentN=sid=>{const from=key(new Date(Date.now()-30*864e5));return punEv().filter(x=>x.soldierId===sid&&x.status!=="canceled"&&(x.date||"")>=from).length;};

  /* the form */
  function puDrawSel(){
    const box=$("puSel");box.textContent="";
    puPicked.forEach(id=>{const s=soldierById(id);if(!s)return;const c=el("span","pch",s.name);const x=el("button",null,"✕");x.type="button";x.setAttribute("aria-label","הסרה");x.onclick=()=>{puPicked=puPicked.filter(z=>z!==id);puDrawSel();};c.append(x);box.append(c);});
  }
  function puPickerInit(){
    // each pick adds a soldier and clears the search, so several can be added
    makePicker("puPick","חיפוש חייל…",true,v=>{if(v&&v.startsWith("s:")){const id=v.slice(2);if(!puPicked.includes(id))puPicked.push(id);puDrawSel();}});
    const sq=$("puSquads");sq.textContent="";
    const squads=[...new Set(vis(soldiers).map(s=>(s.squad||"").trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"he"));
    if(squads.length>1)squads.forEach(q=>{const b=el("button","chipbtn","+ כל כיתה "+q);b.type="button";b.onclick=()=>{vis(soldiers).filter(s=>(s.squad||"").trim()===q&&!isCmdSoldier(s)).forEach(s=>{if(!puPicked.includes(s.id))puPicked.push(s.id);});puDrawSel();};sq.append(b);});
  }
  function puDrawTypes(){
    const box=$("puTypes");box.textContent="";
    ["hours","day","shabbat","other"].forEach(k=>{const b=el("button","chipbtn"+(puType===k?" on":""),PUN_T[k].n);b.type="button";b.setAttribute("role","radio");b.setAttribute("aria-checked",String(puType===k));
      b.onclick=()=>{puType=k;puDrawTypes();};box.append(b);});
    $("puAmtWrap").hidden=!puType||puType==="other";$("puOtherWrap").hidden=puType!=="other";
    if(puType&&puType!=="other")$("puAmtL").textContent="כמה "+PUN_T[puType].u;
    puDrawWhen();
  }
  function puDrawWhen(){
    const box=$("puWhen");box.textContent="";
    const opts=puType==="shabbat"?nextSats(4).map((k,i)=>[k,(i===0?"השבת הקרובה":"שבת")+" "+shortD(k)]):[];
    opts.forEach(([k,t])=>{const b=el("button","chipbtn"+(puWhenK===k?" on":""),t);b.type="button";b.onclick=()=>{puWhenK=puWhenK===k?"":k;$("puOn").value=puWhenK;puDrawWhen();};box.append(b);});
    box.hidden=!opts.length;
  }
  function puReset(){
    $("formPU").reset();$("formPU").hidden=true;$("openPU").hidden=false;puType=null;puPicked=[];puWhenK="";showErr("puErr","");
  }
  $("openPU").onclick=()=>{
    puReset();$("formPU").hidden=false;$("openPU").hidden=true;$("puDate").value=todayKey();$("puAmt").value="";
    const wc=$("puWhyChips");wc.textContent="";
    PUN_WHY.forEach(w=>{const b=el("button","chipbtn",w);b.type="button";b.onclick=()=>{const i=$("puWhy");i.value=i.value.trim()?i.value.trim()+", "+w:w;};wc.append(b);});
    puPickerInit();puDrawSel();puDrawTypes();
  };
  $("cancelPU").onclick=()=>{const back=incPending;puReset();if(back){const x=incEv().find(z=>z.id===back);incPending=null;if(x)puSetMode(x.cat||"disc");}};
  $("puMinus").onclick=()=>{const i=$("puAmt");i.value=Math.max(1,(+i.value||1)-1);};
  $("puPlus").onclick=()=>{const i=$("puAmt");i.value=Math.min(99,(+i.value||0)+1);};
  $("puOn").onchange=()=>{puWhenK=$("puOn").value;puDrawWhen();};
  $("formPU").onsubmit=async e=>{
    e.preventDefault();
    if(!puPicked.length)return showErr("puErr","בחרו לפחות חייל אחד.");
    const why=$("puWhy").value.trim();if(!why)return showErr("puErr","כתבו מה קרה.");
    if(!puType)return showErr("puErr","בחרו את העונש שהחלטתם עליו.");
    let amount=0,other="";
    if(puType==="other"){other=$("puOther").value.trim();if(!other)return showErr("puErr","כתבו מה העונש.");}
    else{amount=Math.round(+$("puAmt").value);if(!(amount>=1))return showErr("puErr","כתבו כמה "+PUN_T[puType].u+".");}
    const date=$("puDate").value||todayKey(),on=$("puOn").value||"",note=$("puNote").value.trim();
    const b=$("puSave");b.disabled=true;
    const ops=puPicked.map(id=>{const s=soldierById(id);return s&&(bt=>bt.set(fs.doc("events/"+newId()),{kind:"pun",soldierId:s.id,unit:s.unit,ptype:puType,amount,other,why,date,on,note,status:"open",at:Date.now(),addedBy:uid,addedByName:(me&&me.name)||""}));}).filter(Boolean);
    try{const bt=fs.batch();ops.forEach(f=>f(bt));if(incPending){const iid=incPending;bt.update(fs.doc("events/"+iid),{status:"pun",doneAt:Date.now(),doneByName:(me&&me.name)||""});}await qc(bt.commit());incPending=null;const n=ops.length;puReset();toast(n===1?"המענה נשמר":"נשמרו "+n+" מענים");}
    catch(err){console.warn(err);showErr("puErr",errMsg(err));}
    b.disabled=false;
  };

  /* serving, partly or fully; scheduling; canceling */
  async function punServe(x,n){
    const by=(me&&me.name)||"",log=(x.log||[]).concat([{n:n||x.amount||0,at:Date.now(),by}]);
    if(x.ptype!=="other"&&n&&n<x.amount)return patch("events/"+x.id,{amount:x.amount-n,served:(x.served||0)+n,log});
    return patch("events/"+x.id,{status:"done",served:(x.served||0)+(x.ptype==="other"?0:(n||x.amount)),doneAt:Date.now(),doneByName:by,log});
  }
  function punItem(x,hist){
    const li=el("div","puit"+(hist?" done":""));
    const t1=el("div","t1");t1.append(el("b",null,punTxt(x)));
    if(x.on&&!hist)t1.append(el("span","pubadge"+(x.ptype==="shabbat"?" sh":""),(x.ptype==="shabbat"?"שבת ":"")+shortD(x.on)));
    if(hist)t1.append(el("span","mini",x.status==="canceled"?"בוטל":"✓ רוצה"));
    li.append(t1,el("div","mini",(x.why||"")+" · "+fmtG(x.date||key(new Date(x.at)))+(x.addedByName?' · ע"י '+x.addedByName:"")));
    if(x.served&&!hist)li.append(el("div","mini","כבר רוצו "+x.served+" "+PUN_T[x.ptype].u));
    if(x.note)li.append(el("div","mini punote",x.note));
    if(hist){if(x.status==="canceled"&&x.cancelWhy)li.append(el("div","mini","סיבת ביטול: "+x.cancelWhy));
      if(x.doneByName)li.append(el("div","mini",(x.status==="canceled"?"בוטל":"סומן")+' ע"י '+x.doneByName+" · "+fmtG(key(new Date(x.doneAt||x.at)))));
      const re=el("button","linkbtn","החזרה לפתוח");re.type="button";re.onclick=()=>patch("events/"+x.id,{status:"open",doneAt:0});li.append(re);return li;}
    const acts=el("div","acts");
    if(x.ptype!=="other"&&x.amount>1){
      const part=el("div","part");const inp=el("input");inp.type="number";inp.min=1;inp.max=x.amount;inp.value=x.amount;inp.inputMode="numeric";inp.setAttribute("aria-label","כמה רוצו");
      const ok=el("button","approve sm","✓ רוצו");ok.type="button";ok.onclick=async()=>{const n=Math.max(1,Math.min(x.amount,Math.round(+inp.value||x.amount)));ok.disabled=true;await punServe(x,n);toast(n<x.amount?"נרשם: רוצו "+n+", נשארו "+(x.amount-n):"✓ רוצה במלואו");};
      part.append(inp,ok);acts.append(part);
    }else{const ok=el("button","approve sm","✓ רוצה");ok.type="button";ok.onclick=async()=>{ok.disabled=true;await punServe(x,x.amount||0);toast("✓ רוצה");};acts.append(ok);}
    const d=el("input");d.type="date";d.value=x.on||"";d.setAttribute("aria-label","מתי ירוצה");d.onchange=()=>patch("events/"+x.id,{on:d.value||""});acts.append(d);
    const cn=el("button","linkbtn muted","ביטול");cn.type="button";
    cn.onclick=()=>{const r=prompt("סיבת הביטול (לא חובה):","");if(r===null)return;patch("events/"+x.id,{status:"canceled",cancelWhy:r.trim(),doneAt:Date.now(),doneByName:(me&&me.name)||""});};
    acts.append(edBtn(()=>editSheet("עריכת מענה",x,[
      {k:"ptype",l:"העונש",t:"sel",o:Object.keys(PUN_T).map(k=>[k,PUN_T[k].n])},{k:"amount",l:"כמה",t:"num",show:g=>g("ptype")!=="other"},{k:"other",l:"מה העונש",max:80,show:g=>g("ptype")==="other"},
      {k:"why",l:"מה קרה",req:1,max:200},{k:"date",l:"תאריך האירוע",t:"date",half:1},{k:"on",l:"מתי ירוצה",t:"date",half:1},{k:"note",l:"הערה",max:200}],
      evSave(x.id,V=>({ptype:V.ptype,amount:V.ptype==="other"?0:Math.max(1,Math.round(V.amount)||1),other:V.ptype==="other"?V.other:"",why:V.why,date:V.date,on:V.on,note:V.note})),
      {check:V=>V.ptype==="other"&&!V.other?"כתבו מה העונש.":V.ptype!=="other"&&!(V.amount>=1)?"כתבו כמה.":""})),cn,delBtn(()=>remove("events/"+x.id)));
    li.append(acts);return li;
  }
  function puSoldierRow(sid,L,hist){
    const ok=hist?"h:"+sid:sid,s=soldierById(sid),li=el("li","purow tap"+(puOpenS===ok?" open":""));li.dataset.fid="s:"+sid;
    const ph=el("div","ph"),who=el("div","who");
    who.append(s?sLink(s.name,s.id):el("b",null,"חייל שנמחק"));
    const debt=el("div","debt");
    if(!hist){debtOf(L).P.forEach(p=>debt.append(el("span","pubadge"+(p.k==="shabbat"?" sh":""),p.t)));const rn=recentN(sid);if(rn>=3)debt.append(el("span","pubadge rep",rn+" בחודש האחרון"));}
    else debt.append(el("span","mini",L.length+" מענים"));
    who.append(debt);ph.append(who,el("span","chev","›"));li.append(ph);
    ph.onclick=e=>{if(e.target.closest("a"))return;puOpenS=puOpenS===ok?null:ok;renderPun();};
    if(puOpenS===ok){const it=el("div","puitems");L.forEach(x=>it.append(punItem(x,hist)));li.append(it);}
    return li;
  }
  function renderPun(){
    const open=punOpen();
    $("cntPu").textContent=open.length?(new Set(open.map(x=>x.soldierId)).size)+" חיילים · "+open.length+" פתוחים":"אין מענים פתוחים";
    {const n=incOpen().length;if(n)$("cntPu").textContent+=" · "+n+" אירועים לטיפול";}
    if($("v-pun").hidden)return;
    if(puMode!=="pun"){renderInc();return;}
    [...$("puMode").children].forEach(b=>{const m=b.dataset.m;if(m==="pun")return;const n=incOpen(m).length;b.textContent=(m==="disc"?"משמעת":"בטיחות")+(n?" · "+n:"");});
    $("puCount").textContent=open.length||"";
    {// totals that also filter
      const box=$("puSum");box.textContent="";const {sum}=debtOf(open);
      [["hours","שעות ביציאה"],["day","ימים ביציאה"],["shabbat","שבתות"]].forEach(([k,t])=>{const b=el("button",puFilter===k?"on":"");b.type="button";b.append(el("b",null,String(sum[k]||0)),el("span",null,t));b.onclick=()=>{puFilter=puFilter===k?"":k;renderPun();};box.append(b);});
    }
    {// this coming Shabbat: who stays, and Shabbat punishments not yet given a date
      const sat=satKey(todayKey()),box=$("puNext");box.textContent="";
      const stay=open.filter(x=>x.ptype==="shabbat"&&x.on===sat),loose=open.filter(x=>x.ptype==="shabbat"&&!x.on);
      box.hidden=!stay.length&&!loose.length;
      const nh=el("div","nh");nh.append(el("b",null,"השבת הקרובה · "+shortD(sat)),el("span","mini",stay.length?stay.length+" נשארים":"אף אחד לא שובץ"));box.append(nh);
      if(stay.length){const nm=el("div","names");stay.forEach(x=>{const s=soldierById(x.soldierId);if(s)nm.append(sLink(s.name,s.id));});box.append(nm);}
      if(loose.length){const r=el("div","mini",loose.length===1?"שבת אחת עוד לא קיבלה תאריך":loose.length+" שבתות עוד לא קיבלו תאריך");box.append(r);
        const nm=el("div","names");loose.forEach(x=>{const s=soldierById(x.soldierId);if(!s)return;const b=el("button","chipbtn","+ "+s.name);b.type="button";b.title="שיבוץ לשבת הקרובה";b.onclick=()=>{patch("events/"+x.id,{on:sat});toast(s.name+" שובץ לשבת "+shortD(sat));};nm.append(b);});
        box.append(el("span","mini","לחיצה על שם משבצת אותו לשבת הקרובה:"),nm);}
    }
    {// filter chips
      const fb=$("puF");fb.textContent="";
      [["","הכול"],["hours","שעות"],["day","ימים"],["shabbat","שבתות"],["other","אחר"]].forEach(([k,t])=>{const b=el("button","chipbtn"+(puFilter===k?" on":""),t);b.type="button";b.onclick=()=>{puFilter=k;renderPun();};fb.append(b);});
    }
    const q=$("puQ").value.trim();
    const pass=x=>(!puFilter||x.ptype===puFilter)&&(!q||((soldierById(x.soldierId)||{}).name||"").includes(q));
    const by=new Map();open.filter(pass).forEach(x=>{if(!by.has(x.soldierId))by.set(x.soldierId,[]);by.get(x.soldierId).push(x);});
    const w=L=>{const {sum}=debtOf(L);return sum.shabbat*100+sum.day*10+sum.hours+L.length*0.01;};
    const ul=$("puList");ul.textContent="";
    [...by.entries()].sort((a,b)=>w(b[1])-w(a[1])).forEach(([sid,L])=>ul.append(puSoldierRow(sid,L.sort((a,b)=>(a.date||"").localeCompare(b.date||"")),false)));
    $("puEmpty").hidden=by.size>0;$("puEmpty").textContent=open.length?"אין מענים שמתאימים לסינון.":"אין מענים פתוחים.";
    const done=punEv().filter(x=>x.status==="done"||x.status==="canceled").filter(pass);
    const hb=$("puHistBtn");hb.hidden=!done.length;hb.textContent=(puHist?"▾ ":"▸ ")+"היסטוריה ("+done.length+")";hb.setAttribute("aria-expanded",String(puHist));
    const uh=$("puHist");uh.hidden=!puHist;uh.textContent="";
    if(puHist){const hb2=new Map();done.sort((a,b)=>(b.doneAt||0)-(a.doneAt||0)).forEach(x=>{if(!hb2.has(x.soldierId))hb2.set(x.soldierId,[]);hb2.get(x.soldierId).push(x);});
      hb2.forEach((L,sid)=>uh.append(puSoldierRow(sid,L,true)));}
  }
  $("puQ").oninput=()=>renderPun();
  $("puHistBtn").onclick=()=>{puHist=!puHist;renderPun();};
  $("puWa").onclick=()=>{
    if(puMode!=="pun"){incWa();return;}
    const open=punOpen();if(!open.length){toast("אין מענים פתוחים לשליחה");return;}
    const L=["*מענים פתוחים"+(viewName()?" – "+viewName():"")+"*",waDate(Date.now()),""];
    const by=new Map();open.forEach(x=>{if(!by.has(x.soldierId))by.set(x.soldierId,[]);by.get(x.soldierId).push(x);});
    let i=0;by.forEach((X,sid)=>{const s=soldierById(sid);L.push((++i)+". "+(s?s.name:"חייל")+" – "+debtOf(X).P.map(p=>p.t).join(" + "));});
    const sat=satKey(todayKey()),stay=open.filter(x=>x.ptype==="shabbat"&&x.on===sat);
    if(stay.length){L.push("","*נשארים בשבת "+shortD(sat)+":*");stay.forEach(x=>{const s=soldierById(x.soldierId);L.push("• "+(s?s.name:"חייל"));});}
    sendWA(L.join("\n"));
  };
  /* ---------- אירועי משמעת / בטיחות: jot each incident as it happens; at the end of the week decide what gets a מענה ---------- */
  const INC={disc:{n:"אירועי משמעת",one:"אירוע משמעת",ph:"מה קרה? לדוגמה: איחור למסדר בוקר, טלפון בשמירה"},safe:{n:"אירועי בטיחות",one:"אירוע בטיחות",ph:"מה קרה? לדוגמה: נשק לא מאובטח, הליכה בלי קסדה בשטח"}};
  let puMode="pun",incPicked=[],incHist=false,incPending=null;
  const incEv=c=>visRO(events).filter(x=>x.kind==="inc"&&(!c||x.cat===c));
  const incOpen=c=>incEv(c).filter(x=>x.status==="open"||!x.status);
  function puSetMode(m){puMode=m;[...$("puMode").children].forEach(b=>b.classList.toggle("on",b.dataset.m===m));
    $("punView").hidden=m!=="pun";$("incView").hidden=m==="pun";if(m!=="pun"){$("incTxt").placeholder=INC[m].ph;incPickInit();}renderPun();}
  [...$("puMode").children].forEach(b=>b.onclick=()=>puSetMode(b.dataset.m));
  function incDrawSel(){const box=$("incSel");box.textContent="";
    incPicked.forEach(id=>{const s=soldierById(id);if(!s)return;const c=el("span","pch",s.name);const x=el("button",null,"✕");x.type="button";x.setAttribute("aria-label","הסרה");x.onclick=()=>{incPicked=incPicked.filter(z=>z!==id);incDrawSel();};c.append(x);box.append(c);});}
  function incPickInit(){makePicker("incPick","מי מעורב? (לא חובה)",true,v=>{if(v&&v.startsWith("s:")){const id=v.slice(2);if(!incPicked.includes(id))incPicked.push(id);incDrawSel();}});
    if(!$("incDate").value)$("incDate").value=todayKey();incDrawSel();}
  $("incForm").onsubmit=async e=>{e.preventDefault();
    const text=$("incTxt").value.trim();if(!text){showErr("incErr","כתבו מה קרה.");$("incTxt").focus();return;}
    const unit=writeUnit();if(!unit){showErr("incErr","בחרו קודם מסגרת מוצגת במסך הראשי.");return;}
    showErr("incErr","");$("incSave").disabled=true;
    const ok=await write("events/"+newId(),{kind:"inc",cat:puMode,text,soldierIds:incPicked.slice(),date:$("incDate").value||todayKey(),status:"open",unit,addedBy:uid,addedByName:(me&&me.name)||"",at:Date.now()},"incErr");
    $("incSave").disabled=false;
    if(ok){$("incTxt").value="";incPicked=[];incDrawSel();$("incDate").value=todayKey();toast("האירוע נרשם");}};
  // from an incident to a מענה: the form opens already filled in, and the incident is marked once the מענה is saved
  function incToPun(x){incPending=x.id;puSetMode("pun");$("openPU").click();
    puPicked=(x.soldierIds||[]).filter(id=>soldierById(id));puDrawSel();$("puWhy").value=x.text||"";$("puDate").value=x.date||todayKey();
    setTimeout(()=>{const f=$("formPU");if(f&&f.scrollIntoView)f.scrollIntoView({block:"start",behavior:"smooth"});},60);}
  const incDay=k=>{const d=parseKey(k);return (d.getDay()===6?"שבת":"יום "+DOW[d.getDay()]+"'")+" "+shortD(k);};
  function incItem(x,hist){
    const li=el("div","incit"+(hist?" done":""));
    const t1=el("div","t1");t1.append(el("span","d",incDay(x.date||key(new Date(x.at)))),el("span","tx",x.text||""));
    if(hist)t1.append(el("span","st"+(x.status==="pun"?" pun":""),x.status==="pun"?"ניתן מענה":x.cat==="safe"?"טופל":"נסגר בלי מענה"));
    li.append(t1);
    const S=(x.soldierIds||[]).map(id=>soldierById(id)).filter(Boolean);
    {const w=el("div","who");S.forEach(s=>w.append(sLink(s.name,s.id)));if(x.addedByName)w.append(el("i","by",'נרשם ע"י '+x.addedByName));if(w.children.length)li.append(w);}
    if(x.cat==="safe")li.append(incSevRow(x));
    const acts=el("div","acts");
    if(hist){const re=el("button","linkbtn","החזרה לפתוחים");re.type="button";re.onclick=()=>patch("events/"+x.id,{status:"open",doneAt:0});acts.append(re);}
    else{
      if(S.length){const p=el("button","approve sm","מתן מענה");p.type="button";p.onclick=()=>incToPun(x);acts.append(p);}
      const c=el("button","ghost sm",x.cat==="safe"?"✓ טופל":"סגירה בלי מענה");c.type="button";
      c.onclick=()=>{patch("events/"+x.id,{status:"closed",doneAt:Date.now(),doneByName:(me&&me.name)||""});toast(x.cat==="safe"?"סומן כטופל":"נסגר");};acts.append(c);
      acts.append(el("span","sp"));acts.append(edBtn(()=>editSheet("עריכת "+INC[x.cat||"disc"].one,x,[{k:"text",l:"מה קרה",t:"area",req:1,max:300},{k:"date",l:"מתי קרה",t:"date"}],evSave(x.id,V=>({text:V.text,date:V.date})))));}
    acts.append(delBtn(()=>remove("events/"+x.id)));li.append(acts);return li;}
  // safety: the סמ"פ (and company/battalion commanders) grade each report and mark whether it goes to מבט; everyone sees the grade
  const INC_SEV=[["low","קלה"],["mid","בינונית"],["high","חמורה"]];
  const canGradeSafe=()=>mgr()||(()=>{const l=roleLevel(me&&me.title);return l>0&&l<=3&&!rasapOnly();})();
  function incSevRow(x){const w=el("div","incsev"),can=canGradeSafe();
    if(!can&&!x.sev&&!x.mabat)return w;
    w.append(el("span","mini","חומרה:"));
    INC_SEV.forEach(([k,t])=>{const on=x.sev===k;if(!can&&!on)return;const b=el("button","sevch "+k+(on?" on":""),t);b.type="button";b.disabled=!can;
      if(can)b.onclick=()=>patch("events/"+x.id,{sev:on?"":k,sevBy:uid,sevByName:(me&&me.name)||""});w.append(b);});
    if(can){const L=el("label","mabat");const cb=el("input");cb.type="checkbox";cb.checked=!!x.mabat;cb.onchange=()=>patch("events/"+x.id,{mabat:cb.checked,sevBy:uid,sevByName:(me&&me.name)||""});L.append(cb,el("span",null,"לדווח במבט"));w.append(L);}
    else if(x.mabat)w.append(el("span","sevch mab on","לדווח במבט"));
    return w;}
  function renderInc(){
    const c=puMode,O=incOpen(c).sort((a,b)=>(b.date||"").localeCompare(a.date||"")||(b.at||0)-(a.at||0));
    $("puCount").textContent=O.length||"";
    const box=$("incList");box.textContent="";
    const tw=weekStart(todayKey()),wk=new Map();O.forEach(x=>{const w=weekStart(x.date||key(new Date(x.at)));if(!wk.has(w))wk.set(w,[]);wk.get(w).push(x);});
    wk.forEach((L,w)=>{const we=key(new Date(parseKey(w).getTime()+6*864e5)),h=el("div","incwk");
      const S=new Set();L.forEach(x=>(x.soldierIds||[]).forEach(id=>S.add(id)));
      h.append(el("b",null,(w===tw?"השבוע":"שבוע")+" \u2066"+shortD(w)+"–"+shortD(we)+"\u2069"),el("span","mini",(L.length===1?"אירוע אחד":L.length+" אירועים")+(S.size?" · "+S.size+" חיילים":"")));
      box.append(h);L.forEach(x=>box.append(incItem(x,false)));});
    $("incEmpty").hidden=O.length>0;$("incEmpty").textContent="אין "+INC[c].n+" פתוחים. כל אירוע שנרשם כאן מחכה להחלטה בסוף השבוע.";
    const D=incEv(c).filter(x=>x.status&&x.status!=="open").sort((a,b)=>(b.doneAt||0)-(a.doneAt||0));
    const hb=$("incHistBtn");hb.hidden=!D.length;hb.textContent=(incHist?"▾ ":"▸ ")+(c==="safe"?"טופלו":"טופלו / נסגרו")+" ("+D.length+")";hb.setAttribute("aria-expanded",String(incHist));
    const hh=$("incHist");hh.hidden=!incHist;hh.textContent="";if(incHist)D.slice(0,60).forEach(x=>hh.append(incItem(x,true)));
    [...$("puMode").children].forEach(b=>{const m=b.dataset.m;if(m==="pun")return;const n=incOpen(m).length;b.textContent=(m==="disc"?"משמעת":"בטיחות")+(n?" · "+n:"");});}
  $("incHistBtn").onclick=()=>{incHist=!incHist;renderInc();};
  function incWa(){const c=puMode,O=incOpen(c);if(!O.length){toast("אין "+INC[c].n+" פתוחים לשליחה");return;}
    const L=["*"+INC[c].n+(viewName()?" – "+viewName():"")+"*",waDate(Date.now()),""];
    O.sort((a,b)=>(a.date||"").localeCompare(b.date||"")).forEach((x,i)=>{const S=(x.soldierIds||[]).map(id=>(soldierById(id)||{}).name).filter(Boolean);
      const sv=c==="safe"?[x.sev?"חומרה "+(INC_SEV.find(s=>s[0]===x.sev)||[,""])[1]:"",x.mabat?"לדווח במבט":""].filter(Boolean).join(" · "):"";
      L.push((i+1)+". "+shortD(x.date||todayKey())+" – "+x.text+(S.length?" ("+S.join(", ")+")":"")+(sv?" ["+sv+"]":""));});
    sendWA(L.join("\n"));}

  /* ---------- חניכת מ"כים: practicing squad leaders, rated 1–5 stars per category, daily or weekly ---------- */
  const MK_CATS=["פיקוד ושליטה","מתן תדריך והוראות","מקצועיות","סדר ומשמעת","יחס לחיילים","דוגמה אישית","יוזמה ואחריות"];
  let mkPer="run",mkDay=null;
  const mkUnit=()=>unitById(viewUnitId());
  const mkCfg=()=>{const u=mkUnit();return u?visRO(events).find(x=>x.kind==="mkcfg"&&x.id==="mkcfg-"+u.id):null;};
  // each commander rates by his own categories (saved on his account, so on every phone); otherwise the unit's, otherwise the default
  // one set of categories for the whole platoon: whoever changes it, every commander rates the trainees by it
  const mkCats=()=>{const c=mkCfg();if(c&&Array.isArray(c.cats)&&c.cats.length)return c.cats;const P=prefSrc();if(P&&Array.isArray(P.mkCats)&&P.mkCats.length)return P.mkCats;return [];};
  // the summary covers every category someone rated, whoever's list it came from
  const mkAllCats=R=>{const o=[...mkCats()];R.forEach(r=>r.E.forEach(x=>Object.keys(x.scores||{}).forEach(c=>{if(!o.includes(c))o.push(c);})));return o;};
  // who practices now: picked, and his period (if one was set) hasn't ended
  const mkPerOf=sid=>{const c=mkCfg();return (c&&c.per&&c.per[sid])||null;};
  const mkTrainees=()=>{const c=mkCfg(),t=todayKey();return c?(c.ids||[]).filter(id=>{const p=c.per&&c.per[id];return !p||!p.to||p.to>=t;}).map(id=>soldierById(id)).filter(Boolean):[];};
  const weekStart=k=>{const d=parseKey(k);d.setDate(d.getDate()-d.getDay());return key(d);};
  const mkKey=(per,k)=>per==="week"?weekStart(k):k;
  // a trainee is rated once for his whole training period (every older daily/weekly rating inside it counts too)
  const mkRunKey=sid=>{const p=mkPerOf(sid);return (p&&p.from)||"all";};
  const mkRunEnd=sid=>{const p=mkPerOf(sid);return (p&&p.to)||"";};
  const mkEvalId=(sid,per,k)=>"mkev-"+sid+"-"+per+"-"+mkKey(per,k);
  const mkEvals=()=>visRO(events).filter(x=>x.kind==="mkev");
  // a week counts its weekly evaluation and every daily one inside it
  function mkScores(sid,per,k){const L=mkEvals().filter(x=>x.soldierId===sid);
    if(per==="run"){const f=mkRunKey(sid),e=mkRunEnd(sid);return L.filter(x=>x.per==="run"?x.key===f:(f==="all"||((x.per==="week"?key(addD(parseKey(x.key),6)):x.key)>=f&&(!e||x.key<=e))));}
    if(per==="day")return L.filter(x=>x.per==="day"&&x.key===k);
    const ws=weekStart(k),we=key(new Date(parseKey(ws).getTime()+6*864e5));return L.filter(x=>x.per==="week"?x.key===ws:(x.key>=ws&&x.key<=we));}
  function mkAvg(E,cat){const v=[];E.forEach(x=>{const sc=x.scores||{};Object.keys(sc).forEach(c=>{if((!cat||c===cat)&&sc[c]>0)v.push(sc[c]);});});return {avg:v.length?v.reduce((a,b)=>a+b,0)/v.length:0,n:v.length};}
  function mkRank(T,per,k){return T.map(so=>{const E=mkScores(so.id,per,k),a=mkAvg(E);return {s:so,E,avg:a.avg,n:a.n};}).sort((a,b)=>b.avg-a.avg||b.n-a.n);}
  const starTxt=v=>"★".repeat(Math.round(v))+"☆".repeat(5-Math.round(v));
  const mkWhen=()=>{const k=mkDay||todayKey();if(mkPer==="day")return k===todayKey()?"היום · "+fmtG(k):fmtG(k);const ws=weekStart(k),we=key(new Date(parseKey(ws).getTime()+6*864e5));return "שבוע "+shortD(ws)+"–"+shortD(we)+(ws===weekStart(todayKey())?" (השבוע)":"");};
  // categories someone already set for himself become the platoon's shared ones (once, when none are shared yet)
  let mkMig=false;
  function mkMigrate(){if(mkMig||previewing())return;const u=mkUnit(),c=mkCfg();if(!u||!me||!Array.isArray(me.mkCats)||!me.mkCats.length)return;
    if(c&&Array.isArray(c.cats)&&c.cats.length){mkMig=true;return;}
    mkMig=true;write("events/mkcfg-"+u.id,{kind:"mkcfg",unit:Object.assign({},u.path),ids:(c&&c.ids)||[],cats:me.mkCats.slice(),by:uid,at:Date.now()}).catch(()=>{mkMig=false;});}
  /* the overview: everyone who has practiced, with numbers, bars and a trend (animated once when the screen opens) */
  let mkDashAnim=true,mkDashSig="";
  addEventListener("hashchange",()=>{if(location.hash==="#mk"){mkDashAnim=true;mkDashSig="";}});
  function renderMkDash(){const box=$("mkDash");if(!box)return;const u=mkUnit();
    const E=mkEvals().filter(x=>u&&x.unit&&sameUpTo(x.unit,u.path,u.depth)),sig=[verE,verS,u&&u.id].join("|");if(sig===mkDashSig&&box.firstChild)return;mkDashSig=sig;
    const anim=mkDashAnim&&!(window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches);mkDashAnim=false;const A=(n,k,o)=>{if(anim)wa(n,k,o);};
    box.textContent="";const T=mkTrainees(),t=todayKey();
    const ids=[...new Set(E.map(x=>x.soldierId).concat(T.map(x=>x.id)))].filter(id=>soldierById(id));
    if(!ids.length){box.append(el("div","fdempty",'עוד אין מ"כים שתרגלו. מוסיפים מ"כ מתרגל בכפתור למעלה, ואחר כך מדרגים אותו בכוכבים.'));return;}
    const vals=L=>{const v=[];L.forEach(x=>Object.values(x.scores||{}).forEach(n=>{if(n>0)v.push(n);}));return v;};
    const mean=v=>v.length?v.reduce((a,b)=>a+b,0)/v.length:0;
    // 1. three numbers
    {const k=el("div","fdk"),did=T.filter(s=>mkScores(s.id,"run").length).length;
      const t1=el("div");t1.append(vzRingS([[did,"ok"],[Math.max(0,T.length-did),"mute"]],T.length?did+"/"+T.length:"—",anim),el("span",null,"הוערכו"));
      const t2=el("div"),b2=el("b",null,String(ids.length));t2.append(b2,el("span",null,'מ"כים תרגלו'));if(anim)countUp(b2,String(ids.length));
      const av=mean(vals(E)),t3=el("div"),b3=el("b",null,av?"★"+av.toFixed(1):"—");t3.append(b3,el("span",null,"ממוצע כללי"));
      k.append(t1,t2,t3);box.append(k);A(k,[{opacity:0,transform:"translateY(10px)"},{opacity:1,transform:"none"}],{duration:450,easing:M_OUT,fill:"backwards"});}
    // 2. the table of everyone: average, how many ratings, his period, now / before
    {const c=el("div","fdc"),h=el("h3");h.append('כל המ"כים',el("small",null,"ממוצע כוכבים מכל ההערכות"));c.append(h);
      const R=ids.map(id=>{const L=E.filter(x=>x.soldierId===id);return {s:soldierById(id),L,av:mean(vals(L)),now:T.some(x=>x.id===id),p:mkPerOf(id)};}).sort((a,b)=>(b.av-a.av)||(b.L.length-a.L.length));
      R.forEach((r,i)=>{const row=el("button","mkdrow"+(i===0&&r.av?" top":""));row.type="button";
        const nm=el("div","mkdn");nm.append(el("b",null,cleanName(r.s.name)),el("span","mini",[r.now?(r.p&&r.p.to?"עד "+shortD(r.p.to):"מתרגל"):"תרגל",r.L.length+" הערכות"].join(" · ")));
        const bar=el("div","mkdbar"),fill=el("i");fill.style.width=(r.av/5*100).toFixed(0)+"%";bar.append(fill);
        row.append(el("span","mkrk",String(i+1)),nm,bar,el("b","mkavg"+(r.av?"":" none"),r.av?"★"+r.av.toFixed(1):"—"));
        row.onclick=()=>mkOpen(r.s);c.append(row);fill.style.transformOrigin="right center";A(fill,[{transform:"scaleX(0)"},{transform:"scaleX(1)"}],{duration:800,delay:200+i*70,easing:M_OUT,fill:"backwards"});});
      box.append(c);A(c,[{opacity:0,transform:"translateY(14px)"},{opacity:1,transform:"none"}],{duration:500,delay:100,easing:M_OUT,fill:"backwards"});}
    // 3. by category: the platoon's average and who leads it
    {const C=mkAllCats(ids.map(id=>({E:E.filter(x=>x.soldierId===id)}))).filter(cat=>E.some(x=>(x.scores||{})[cat]>0));
      if(C.length){const c=el("div","fdc"),h=el("h3");h.append("לפי קטגוריה",el("small",null,"ממוצע · המוביל"));c.append(h);
        C.map(cat=>{const v=[];let best=null,bv=0;ids.forEach(id=>{const a=mkAvg(E.filter(x=>x.soldierId===id),cat);if(a.n){v.push(a.avg);if(a.avg>bv){bv=a.avg;best=id;}}});
          return {cat,av:mkAvg(E,cat).avg,best,bv};}).sort((a,b)=>b.av-a.av).forEach((r,i)=>{
          const row=el("div","mkdcat"),bar=el("div","mkdbar"),fill=el("i");fill.style.width=(r.av/5*100).toFixed(0)+"%";bar.append(fill);
          const tx=el("div","mkdn");tx.append(el("b",null,r.cat),el("span","mini",r.best?"מוביל: "+cleanName(soldierById(r.best).name)+" ★"+r.bv.toFixed(1):""));
          row.append(tx,bar,el("b","mkavg","★"+r.av.toFixed(1)));c.append(row);
          // a tap shows the whole name and how each one did in it
          row.onclick=()=>{const op=row.classList.toggle("open");const old=row.querySelector(".mkdsub");if(old)old.remove();if(!op)return;
            const sb=el("div","mkdsub");ids.map(id=>({s:soldierById(id),a:mkAvg(E.filter(x=>x.soldierId===id),r.cat)})).filter(x=>x.a.n).sort((a,b)=>b.a.avg-a.a.avg)
              .forEach(x=>{const ln=el("div");ln.append(el("span",null,cleanName(x.s.name)),el("b",null,"★"+x.a.avg.toFixed(1)));sb.append(ln);});row.append(sb);};A(fill,[{width:"0%"},{width:fill.style.width}],{duration:800,delay:350+i*50,easing:M_OUT,fill:"backwards"});});
        box.append(c);A(c,[{opacity:0,transform:"translateY(14px)"},{opacity:1,transform:"none"}],{duration:500,delay:200,easing:M_OUT,fill:"backwards"});}}
    // 4. the trend: daily average, last 14 days
    {const D=[];for(let i=13;i>=0;i--){const d=key(addD(new Date(),-i)),L=E.filter(x=>x.per==="day"&&x.key===d),v=vals(L);D.push({d,v:v.length?mean(v):null});}
      const pts=D.filter(p=>p.v!=null);if(pts.length){const c=el("div","fdc"),h=el("h3");h.append("מגמה",el("small",null,"ממוצע יומי · 14 ימים"));c.append(h);
        const W=300,H=96,P=10,X=i=>P+i*(W-2*P)/13,Y=v=>12+(1-(v-1)/4)*(H-34);
        let sv='<svg viewBox="0 0 '+W+' '+H+'" style="direction:ltr;width:100%" aria-hidden="true">';
        [1,3,5].forEach(g=>{sv+='<line x1="'+P+'" x2="'+(W-P)+'" y1="'+Y(g)+'" y2="'+Y(g)+'" style="stroke:var(--line)" stroke-dasharray="2 4"/><text x="'+(W-P+2)+'" y="'+(Y(g)+3)+'" font-size="9" style="fill:var(--muted)">'+g+'</text>';});
        const P2=D.map((p,i)=>p.v==null?null:[X(i),Y(p.v)]).filter(Boolean),d=P2.map((p,i)=>(i?"L":"M")+p[0].toFixed(1)+" "+p[1].toFixed(1)).join(" ");
        if(P2.length>1)sv+='<path class="mkdl" d="'+d+'" fill="none" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="stroke:var(--ok)"/>';
        P2.forEach(p=>{sv+='<circle class="mkdp" cx="'+p[0].toFixed(1)+'" cy="'+p[1].toFixed(1)+'" r="3.2" style="fill:var(--ok);stroke:var(--surface)" stroke-width="1.5"/>';});
        sv+='<text x="'+P+'" y="'+(H-3)+'" font-size="9.5" style="fill:var(--muted)">'+shortD(D[0].d)+'</text><text x="'+(W-P)+'" y="'+(H-3)+'" font-size="9.5" text-anchor="end" style="fill:var(--muted)">היום</text></svg>';
        const w=el("div");w.innerHTML=sv;const svg=w.firstChild;c.append(svg);
        if(anim){const l=svg.querySelector(".mkdl");if(l){l.style.strokeDasharray=800;wa(l,[{strokeDashoffset:800},{strokeDashoffset:0}],{duration:1100,delay:400,easing:"cubic-bezier(.4,0,.2,1)",fill:"backwards"});}
          svg.querySelectorAll(".mkdp").forEach((p,i)=>wa(p,[{opacity:0},{opacity:1}],{duration:250,delay:450+i*60,fill:"backwards"}));}
        box.append(c);A(c,[{opacity:0},{opacity:1}],{duration:500,delay:300,fill:"backwards"});}}
  }
  // add a practicing squad leader: who, and for how long
  function mkAddOpen(){const u=mkUnit();if(!u){toast("בחרו קודם מחלקה במסך הראשי");return;}
    const c=mkCfg(),cur=new Set(mkTrainees().map(x=>x.id));const b=sheet('הוספת מ"כ מתרגל');
    let pick=null,days=7,to="";
    b.append(el("div","wsht","מי מתרגל?"));
    const q=el("input");q.type="search";q.placeholder="חיפוש חייל…";q.className="vpq";b.append(q);
    const ul=el("div","mopts mkaddl");b.append(ul);
    const draw=()=>{ul.textContent="";const tq=q.value.trim();
      vis(soldiers).filter(s=>!cur.has(s.id)&&(!tq||(s.name||"").includes(tq))).sort((a,c2)=>(a.squad||"ת").localeCompare(c2.squad||"ת")||(a.name||"").localeCompare(c2.name||"","he")).slice(0,40).forEach(s=>{
        const o=el("button","mopt"+(pick===s.id?" on":""));o.type="button";o.append(el("b",null,s.name),el("span","mini"," "+[s.role&&s.role!=="חייל"?s.role:"",s.squad?"כיתה "+s.squad:""].filter(Boolean).join(" · ")));
        o.onclick=()=>{pick=s.id;draw();};ul.append(o);});
      if(!ul.children.length)ul.append(el("div","mini","לא נמצא."));};
    q.oninput=draw;draw();
    b.append(el("div","wsht","לכמה זמן?"));
    const ch=el("div","chips mkdur"),D=[[7,"שבוע"],[1,"יום"],[3,"3 ימים"],[14,"שבועיים"],[0,"עד תאריך"]];
    const dt=el("input");dt.type="date";dt.hidden=true;dt.min=todayKey();
    const drawC=()=>{ch.textContent="";D.forEach(([n,l])=>{const x=el("button","chipbtn"+(days===n?" on":""),l);x.type="button";x.onclick=()=>{days=n;dt.hidden=n!==0;drawC();};ch.append(x);});};drawC();
    dt.onchange=()=>{to=dt.value;};b.append(ch,dt);
    const er=el("p","err");er.hidden=true;const sv=el("button","primary","הוספה");sv.type="button";
    sv.onclick=async()=>{if(!pick){er.hidden=false;er.textContent="בחרו מי מתרגל.";return;}
      const end=days?key(addD(new Date(),days-1)):to;if(!end){er.hidden=false;er.textContent="בחרו תאריך סיום.";return;}
      sv.disabled=true;const ids=[...new Set(((c&&c.ids)||[]).concat(pick))],per=Object.assign({},(c&&c.per)||{},{[pick]:{from:todayKey(),to:end}});
      const ok=await write("events/mkcfg-"+u.id,{kind:"mkcfg",unit:Object.assign({},u.path),ids,per,cats:(c&&c.cats)||[],by:uid,at:Date.now()});
      sv.disabled=false;if(ok){closeSheet();toast(cleanName(soldierById(pick).name)+" מתרגל עד "+shortD(end));mkDashSig="";renderMk();}};
    b.append(er,sv);}
  function renderMk(){
    try{mkMigrate();}catch(_){}
    try{renderMkDash();}catch(e){console.warn("mkdash",e);}
    const k=mkDay||todayKey(),T=mkTrainees(),R=mkRank(T,mkPer,k);
    document.querySelectorAll("#mkPer button").forEach(b=>b.classList.toggle("on",b.dataset.p===mkPer));
    $("mkWhen").textContent="";
    $("mkCount").textContent=T.length?R.filter(r=>r.n).length+"/"+T.length:"";
    const done=R.filter(r=>r.n).length;$("cntMk").textContent=T.length?T.length+' מ"כים · '+done+" הוערכו":'בחירת מ"כים מתרגלים';
    const ul=$("mkList");ul.textContent="";
    $("mkPick").textContent=T.length?'✎ שינוי המ"כים המתרגלים':'+ בחירת מ"כים מתרגלים';
    if(!T.length&&!$("mkDash").textContent.trim())ul.append(el("li","empty",'עוד אין מ"כים מתרגלים. מוסיפים בכפתור למעלה, ואחר כך לוחצים על שם ומדרגים בכוכבים.'));
    T.slice().sort((a,b)=>(a.name||"").localeCompare(b.name||"","he")).forEach(so=>{const E=mkScores(so.id,mkPer,k),a=mkAvg(E);
      const li=el("li","tap");li.dataset.fid=so.id;const n=el("div","mkn");n.append(el("b",null,so.name),el("span","mini",[mkRunTxt(so.id),E.length?"הוערך"+(E[0].byName?' ע"י '+E[0].byName:""):"עוד לא הוערך"].filter(Boolean).join(" · ")));
      li.append(n,el("span","mkavg"+(a.n?"":" none"),a.n?"★ "+a.avg.toFixed(1):"—"));li.onclick=()=>mkOpen(so);ul.append(li);});
    // the summary: who was best overall and in what
    const box=$("mkSum");box.textContent="";const rated=R.filter(r=>r.n);
    if(rated.length){box.append(el("h2","sec","סיכום"));const b=el("div","mkbest");
      rated.forEach((r,i)=>{const row=el("div","mkrow"+(i===0?" top":""));row.append(el("span","mkrk",String(i+1)),el("span","mkn",r.s.name),el("b","mkavg","★ "+r.avg.toFixed(1)));b.append(row);});
      b.append(el("h3","sec",'הכי טוב בכל קטגוריה'));
      mkAllCats(rated).forEach(c=>{let best=null,bv=0;rated.forEach(r=>{const a=mkAvg(r.E,c);if(a.n&&a.avg>bv){bv=a.avg;best=r.s;}});
        if(best){const ln=el("div","mkcatbest");ln.append(el("span",null,c),el("b",null,cleanName(best.name)+" · ★"+bv.toFixed(1)));b.append(ln);}});
      const notes=rated.map(r=>{const k1=[],i1=[];r.E.forEach(x=>{(x.keep||(x.sum?[x.sum]:[])).forEach(t=>k1.push(t));(x.improve||[]).forEach(t=>i1.push(t));});return [r.s.name,k1,i1];}).filter(x=>x[1].length||x[2].length);
      if(notes.length){b.append(el("h3","sec","שימור ושיפור"));notes.forEach(([nm,k1,i1])=>{const d=el("div","mkki");d.append(el("b",null,nm));
        k1.forEach(t=>d.append(el("div","mini","👍 "+t)));i1.forEach(t=>d.append(el("div","mini","🔧 "+t)));b.append(d);});}
      box.append(b);}
  }
  // "6.12–12.12 · יום 2 מתוך 7"
  function mkRunTxt(sid){const p=mkPerOf(sid);if(!p||!p.from)return "";const t=todayKey(),f=p.from,e=p.to||"";
    const n=e?Math.round((parseKey(e)-parseKey(f))/864e5)+1:0,i=Math.min(n||1e9,Math.round((parseKey(t)-parseKey(f))/864e5)+1);
    return "\u2066"+shortD(f)+(e&&e!==f?"–"+shortD(e):"")+"\u2069"+(n>1&&i>=1?" · יום "+i+" מתוך "+n:n===1?" · יום אחד":"");}
  function mkOpen(so){const k=mkRunKey(so.id),id=mkEvalId(so.id,"run",k),cur=visRO(events).find(x=>x.id===id)||{};
    const sc=Object.assign({},cur.scores||{}),nt=Object.assign({},cur.notes||{});
    const b=sheet(cleanName(so.name)+" · סיכום תרגול");b.append(el("div","mini",[mkRunTxt(so.id),cur.byName?'הוערך ע"י '+cur.byName:""].filter(Boolean).join(" · ")));
    {const ed=el("button","linkbtn","⚙︎ קטגוריות לדירוג");ed.type="button";ed.style.justifySelf="start";ed.onclick=()=>{closeSheet();setTimeout(()=>mkCatsOpen(()=>mkOpen(so)),250);};b.append(ed);}
    if(!mkCats().length&&!Object.keys(sc).length){const ad=el("button","primary","+ הוספת קטגוריות לדירוג");ad.type="button";ad.onclick=()=>{closeSheet();setTimeout(()=>mkCatsOpen(()=>mkOpen(so)),250);};
      b.append(el("div","mini","עוד לא נקבעו קטגוריות לדירוג במחלקה."),ad);}
    [...new Set([...mkCats(),...Object.keys(sc)])].forEach(c=>{const w=el("div","mkcat"),h=el("div","mkch");h.append(el("b",null,c));const st=el("div","mkstars");
      const draw=()=>[...st.children].forEach((x,i)=>{x.classList.toggle("on",i<(sc[c]||0));x.textContent=i<(sc[c]||0)?"★":"☆";});
      for(let i=1;i<=5;i++){const x=el("button",null,"☆");x.type="button";x.setAttribute("aria-label",i+" כוכבים ב"+c);x.onclick=()=>{sc[c]=sc[c]===i?0:i;draw();try{haptic(true);}catch(_){}};st.append(x);}
      draw();h.append(st);w.append(h);
      const ni=el("input","mknote");ni.type="text";ni.maxLength=200;ni.placeholder="הערה (לא חובה)";ni.value=nt[c]||"";ni.oninput=()=>{nt[c]=ni.value.trim();};w.append(ni);b.append(w);});
    // the end of the evaluation: 2 שימור, 2 שיפור
    const two=(t,ph,vals)=>{const w=el("div","mk2");w.append(el("b",null,t));const I=[0,1].map(i=>{const x=el("input");x.type="text";x.maxLength=160;x.placeholder=ph+" "+(i+1);x.value=(vals||[])[i]||"";w.append(x);return x;});b.append(w);return I;};
    const keepI=two("2 שימור","מה לשמר",cur.keep||(cur.sum&&!cur.keep?[cur.sum]:[])),impI=two("2 שיפור","מה לשפר",cur.improve);
    const er=el("p","err");er.hidden=true;
    const sv=el("button","primary","שמירה");sv.type="button";
    sv.onclick=async()=>{const S={},N={};Object.keys(sc).forEach(c=>{if(sc[c]>0)S[c]=sc[c];});Object.keys(nt).forEach(c=>{if(nt[c])N[c]=nt[c];});
      const keep=keepI.map(x=>x.value.trim()).filter(Boolean),improve=impI.map(x=>x.value.trim()).filter(Boolean);
      if(!Object.keys(S).length&&!keep.length&&!improve.length){er.hidden=false;er.textContent="סמנו כוכבים לפחות בקטגוריה אחת.";return;}
      sv.disabled=true;const ok=await write("events/"+id,{kind:"mkev",soldierId:so.id,unit:Object.assign({},so.unit),per:"run",key:k,scores:S,notes:N,keep,improve,sum:"",by:uid,byName:(me&&me.name)||"",at:Date.now()});
      sv.disabled=false;if(ok){closeSheet();toast("נשמר: "+cleanName(so.name)+(Object.keys(S).length?" ★"+mkAvg([{scores:S}]).avg.toFixed(1):""));renderMk();}};
    b.append(er,sv);
    if(cur.at){b.append(delBtn(async()=>{if(await remove("events/"+id)){closeSheet();renderMk();}},"🗑 מחיקת ההערכה"));}
    {const u=mkUnit(),c=mkCfg();if(u&&c&&(c.ids||[]).includes(so.id)){const rm=el("button","linkbtn danger",'הסרה מהמ"כים המתרגלים');rm.type="button";rm.style.justifySelf="center";
      rm.onclick=async()=>{if(!rm.dataset.sure){rm.dataset.sure="1";rm.textContent="לחיצה נוספת להסרה (ההערכות נשמרות)";setTimeout(()=>{delete rm.dataset.sure;rm.textContent='הסרה מהמ"כים המתרגלים';},4000);return;}
        const cc=Object.assign({},c);delete cc.id;
        const ok=await write("events/mkcfg-"+u.id,Object.assign(cc,{kind:"mkcfg",unit:Object.assign({},u.path),ids:(c.ids||[]).filter(x=>x!==so.id),by:uid,at:Date.now()}));
        if(ok){closeSheet();toast("הוסר");renderMk();}};b.append(rm);}}
  }
  function mkPickOpen(){const u=mkUnit();if(!u){toast("בחרו מסגרת");return;}
    const c=mkCfg(),sel=new Set(c?c.ids||[]:[]);const b=sheet('מ"כים מתרגלים');
    b.append(el("div","mini",'מסמנים את החיילים שמתרגלים פיקוד. אפשר לשנות בכל רגע.'));
    const list=el("div","mkpick");vis(soldiers).slice().sort((a,c2)=>(a.squad||"ת").localeCompare(c2.squad||"ת")||(a.name||"").localeCompare(c2.name||"","he")).forEach(so=>{
      const L=el("label","rstog");const tx=el("span","rstx");tx.append(el("b",null,so.name),el("span","mini",[so.role,so.squad?"כיתה "+so.squad:""].filter(Boolean).join(" · ")));
      const cb=el("input");cb.type="checkbox";cb.checked=sel.has(so.id);cb.onchange=()=>{cb.checked?sel.add(so.id):sel.delete(so.id);};L.append(tx,cb);list.append(L);});
    b.append(list);
    const sv=el("button","primary","שמירה");sv.type="button";
    sv.onclick=async()=>{sv.disabled=true;
      const ok=await write("events/mkcfg-"+u.id,{kind:"mkcfg",unit:Object.assign({},u.path),ids:[...sel],per:(c&&c.per)||{},cats:(c&&c.cats)||[],by:uid,at:Date.now()});
      sv.disabled=false;if(ok){closeSheet();renderMk();}};
    b.append(sv);}
  // my own rating categories: add, rename, remove, reorder by retyping
  function mkCatsOpen(after){const b=sheet("קטגוריות לדירוג");
    b.append(el("div","mini","הקטגוריות משותפות לכל מפקדי המחלקה: שינוי כאן מתעדכן אצל כולם, לכל המ\"כים המתרגלים."));
    let L=[...mkCats()];const box=el("div","mkcats");b.append(box);
    const draw=()=>{box.textContent="";L.forEach((c,i)=>{const r=el("div","mkcatrow");const inp=el("input");inp.type="text";inp.maxLength=40;inp.value=c;inp.oninput=()=>{L[i]=inp.value;};
      const x=el("button","xdel","✕");x.type="button";x.setAttribute("aria-label","הסרת "+c);x.onclick=()=>{L.splice(i,1);draw();};r.append(inp,x);box.append(r);});};
    draw();
    const add=el("button","ghost","+ קטגוריה");add.type="button";add.onclick=()=>{if(L.length>=15)return toast("עד 15 קטגוריות");L.push("");draw();const i=box.querySelectorAll("input");i[i.length-1].focus();};
    const sv=el("button","primary","שמירה");sv.type="button";
    sv.onclick=async()=>{const C=[...new Set(L.map(x=>x.trim().replace(/\s+/g," ")).filter(Boolean))];if(!C.length)return toast("צריך לפחות קטגוריה אחת");
      sv.disabled=true;try{const u=mkUnit(),c=mkCfg();if(!u)throw new Error("no unit");
        const ok=await write("events/mkcfg-"+u.id,{kind:"mkcfg",unit:Object.assign({},u.path),ids:(c&&c.ids)||[],cats:C,by:uid,at:Date.now()});if(!ok){sv.disabled=false;return;}closeSheet();toast("הקטגוריות נשמרו");renderMk();if(after)setTimeout(after,250);}
      catch(e){console.warn(e);sv.disabled=false;toast("השמירה לא הצליחה. בדקו חיבור.");}};
    if(!L.length)box.append(el("div","mini","עוד אין קטגוריות. לוחצים \"+ קטגוריה\" ומוסיפים את מה שרוצים לדרג."));b.append(add,sv);}
  $("d1Btn").onclick=rep1Open;
  $("mkAdd").onclick=mkAddOpen;
  $("mkPick").onclick=mkPickOpen;
  $("mkCatsBtn").onclick=()=>mkCatsOpen();
  document.querySelectorAll("#mkPer button").forEach(x=>x.onclick=()=>{mkPer=x.dataset.p;renderMk();});
  const mkStep=dir=>{const d=parseKey(mkDay||todayKey());d.setDate(d.getDate()+(mkPer==="week"?7:1)*dir);let k=key(d);if(k>todayKey())k=todayKey();mkDay=k===todayKey()?null:k;renderMk();};
  $("mkPrev").onclick=()=>mkStep(-1);$("mkNext").onclick=()=>mkStep(1);
  $("mkWa").onclick=()=>{const k=mkDay||todayKey(),R=mkRank(mkTrainees(),mkPer,k).filter(r=>r.n);if(!R.length){toast("עוד אין הערכות לשלוח");return;}
    const L=['*'+mkName()+' – '+fmtG(todayKey())+"*",""];R.forEach((r,i)=>L.push((i+1)+". "+r.s.name+" – ★"+r.avg.toFixed(1)));
    L.push("","*הכי טוב בכל קטגוריה:*");mkAllCats(R).forEach(c=>{let best=null,bv=0;R.forEach(r=>{const a=mkAvg(r.E,c);if(a.n&&a.avg>bv){bv=a.avg;best=r.s;}});if(best)L.push("• "+c+": "+cleanName(best.name)+" ★"+bv.toFixed(1));});
    const KI=R.map(r=>{const k1=[],i1=[];r.E.forEach(x=>{(x.keep||[]).forEach(t=>k1.push(t));(x.improve||[]).forEach(t=>i1.push(t));});return [r.s.name,k1,i1];}).filter(x=>x[1].length||x[2].length);
    if(KI.length){L.push("","*שימור ושיפור:*");KI.forEach(([nm,k1,i1])=>{L.push(nm+":");k1.forEach(t=>L.push("  👍 "+t));i1.forEach(t=>L.push("  🔧 "+t));});}
    sendWA(L.join("\n"));};
  // on the soldier's own page: what he owes, with a shortcut to add one
  function punDetail(s){
    let box=$("dPun");if(!box){box=el("div","pdbox");box.id="dPun";$("dStatus").after(box);}
    box.textContent="";const L=punOpen().filter(x=>x.soldierId===s.id);
    const nh=el("div","nh");nh.append(icon("scale","secico"),el("b",null,"מענים"),el("span","seccnt",L.length?String(L.length):""));
    const add=el("button","ghost sm secadd","+ מענה");add.type="button";add.onclick=()=>{location.hash="pun";setTimeout(()=>{$("openPU").click();puPicked=[s.id];puDrawSel();},80);};
    nh.append(add);box.append(nh);
    if(L.length){const d=el("div","debt");d.style.display="flex";d.style.flexWrap="wrap";d.style.gap="6px";debtOf(L).P.forEach(p=>d.append(el("span","pubadge"+(p.k==="shabbat"?" sh":""),p.t)));box.append(d);
      L.forEach(x=>box.append(el("div","mini","• "+punTxt(x)+", "+(x.why||"")+(x.on?" · ירוצה "+shortD(x.on):""))));}
    else box.append(el("span","mini","אין מענים פתוחים."));
  }


  /* ---------- ת"ש: address, parents, emergency contact and notes for every soldier, the same details as "יותר פרטים" ---------- */
  let tsFilter="",tsOpen=null,tsEdit=null;
  // leaving the screen closes the open soldier, so coming back shows the list closed
  addEventListener("hashchange",()=>{if(location.hash!=="#tash"){tsOpen=null;tsEdit=null;}});
  const tsHas=s=>{const P=s.parents||[],e=s.emerg||{};return {addr:!!(s.address||"").trim(),par:P.some(p=>p&&(p.phone||"").trim()),em:!!(e.phone||"").trim(),note:!!(s.tash||"").trim()};};
  const TS_F=[["","הכול",()=>true],["note",'יש ת"ש',h=>h.note],["par","בלי טלפון הורים",h=>!h.par],["em","בלי מספר חירום",h=>!h.em],["addr","בלי כתובת",h=>!h.addr]];
  function renderTash(){
    const S=vis(soldiers).filter(s=>!isCmdSoldier(s));
    const H=new Map(S.map(s=>[s.id,tsHas(s)]));
    const nNote=S.filter(s=>H.get(s.id).note).length,nMiss=S.filter(s=>{const h=H.get(s.id);return !h.par||!h.em;}).length;
    $("cntTs").textContent=S.length?(nNote?nNote+' עם ת"ש':'אין ת"ש')+(nMiss?" · "+nMiss+" חסרים":""):"—";
    if($("v-tash").hidden)return;
    if(tsEdit&&$("tsList").querySelector(".tsbox input"))return; // don't wipe what's being typed
    $("tsCount").textContent=S.length||"";
    {// how complete the details are
      const box=$("tsSum");box.textContent="";
      [["par","טלפון הורים"],["em","מספר חירום"],["addr","כתובת"]].forEach(([k,t])=>{const n=S.filter(s=>H.get(s.id)[k]).length;
        const b=el("div","tsbar");const pct=S.length?Math.round(n/S.length*100):0;
        b.append(el("span","tl",t),el("span","tn",n+"/"+S.length));const tr=el("div","tt");const fi=el("div","tf");fi.style.width=pct+"%";tr.append(fi);b.append(tr);box.append(b);});
    }
    const fb=$("tsF");fb.textContent="";
    TS_F.forEach(([k,t,f])=>{const n=S.filter(s=>f(H.get(s.id))).length;const b=el("button","chipbtn"+(tsFilter===k?" on":""),t+(k?" ("+n+")":""));b.type="button";b.onclick=()=>{tsFilter=k;renderTash();};fb.append(b);});
    const q=$("tsQ").value.trim(),fn=TS_F.find(x=>x[0]===tsFilter)[2];
    const L=S.filter(s=>fn(H.get(s.id))&&(!q||(s.name||"").includes(q))).sort((a,b)=>(H.get(b.id).note-H.get(a.id).note)||String(a.name).localeCompare(String(b.name),"he"));
    const ul=$("tsList");ul.textContent="";
    $("tsEmpty").hidden=L.length>0;$("tsEmpty").textContent=S.length?"אין חיילים שמתאימים לסינון.":"אין חיילים במסגרת.";
    L.forEach(s=>{
      const h=H.get(s.id),li=el("li","tsrow"+(tsOpen===s.id?" open":""));
      const hd=el("div","tshd");const who=el("div","who");who.append(sLink(s.name,s.id));
      const tg=el("div","tstags");
      [["par","הורים"],["em","חירום"],["addr","כתובת"]].forEach(([k,t])=>tg.append(el("span","tstag"+(h[k]?" ok":""),(h[k]?"✓ ":"✗ ")+t)));
      who.append(tg);
      if(h.note&&tsOpen!==s.id)who.append(el("div","tsprev",s.tash));
      hd.append(who,el("span","chev","›"));li.append(hd);
      hd.onclick=e=>{if(e.target.closest("a"))return;tsOpen=tsOpen===s.id?null:s.id;tsEdit=null;renderTash();};
      if(tsOpen===s.id){const box=el("div","morebox tsbox");li.append(box);
        moreInto(box,s,tsEdit===s.id,()=>{tsEdit=s.id;renderTash();},()=>{tsEdit=null;renderTash();});}
      ul.append(li);
    });
  }
  $("tsQ").oninput=()=>renderTash();
  // pick a soldier and go straight to editing his details
  $("tsAdd").onclick=()=>{$("tsPickBox").hidden=false;$("tsAdd").hidden=true;
    makePicker("tsPick","חיפוש חייל…",true,v=>{if(!v||!v.startsWith("s:"))return;const id=v.slice(2);$("tsPickBox").hidden=true;$("tsAdd").hidden=false;
      tsFilter="";$("tsQ").value="";tsOpen=id;tsEdit=id;renderTash();setTimeout(()=>{const r=$("tsList").querySelector(".tsrow.open");if(r)r.scrollIntoView({block:"start",behavior:"smooth"});},60);});
    setTimeout(()=>{const i=$("tsPickIn");if(i)i.focus();},50);};
  $("tsPickX").onclick=()=>{$("tsPickBox").hidden=true;$("tsAdd").hidden=false;};
  $("tsWa").onclick=()=>{
    const S=vis(soldiers).filter(s=>!isCmdSoldier(s)).sort((a,b)=>String(a.name).localeCompare(String(b.name),"he"));
    const L=['*טלפוני הורים וחירום'+(viewName()?" – "+viewName():"")+"*",waDate(Date.now()),""];let n=0;
    S.forEach(s=>{const P=(s.parents||[]).filter(p=>p&&p.phone),e=s.emerg||{};if(!P.length&&!e.phone)return;n++;
      const parts=P.map((p,i)=>((p.who||(i?"אמא":"אבא"))+(p.name?" "+p.name:"")+": "+p.phone));if(e.phone)parts.push("חירום"+(e.name?" ("+e.name+")":"")+": "+e.phone);
      L.push("*"+s.name+"*",...parts.map(x=>"• "+x),"");});
    if(!n){toast("עוד לא הוזנו טלפונים");return;}
    sendWA(L.join("\n"));
  };


  /* ---------- widgets: small live cards on the home screen, picked and ordered in the home settings ---------- */
  const WG={
    now:{n:'לו"ז עכשיו',w:2,go:"sched"},
    att:{n:"נוכחות היום",w:1,go:"attend"},
    away:{n:"לא בנוכחות עכשיו",w:2,go:"absent"},
    pend:{n:"ממתינים לאישור",w:1,go:"reqs"},
    back:{n:"חוזרים היום",w:1,go:"absent"},
    shab:{n:"השבת הקרובה",w:1,go:"pun"},
    zman:{n:"זמני היום",w:1,go:"sched"},
    flt:{n:'תקלות אמל"ח',w:1,go:"alerts"},
    gaps:{n:"פערים פתוחים",w:1,go:"gaps"},
    tasks:{n:"משימות פתוחות",w:2,go:"tasks"}
  };
  const WG_DEF=[]; // none until the user picks some in the home settings
  const wgList=()=>{try{const v=JSON.parse(localStorage.getItem("widgets")||"null");if(Array.isArray(v))return v.filter(k=>WG[k]);}catch(_){}return WG_DEF.slice();};
  const wgSave=v=>{try{localStorage.setItem("widgets",JSON.stringify(v));}catch(_){}renderWidgets();};
  const wHM=d=>d?pad2(d.getHours())+":"+pad2(d.getMinutes()):"—";
  function wgBody(k,c){
    const t=todayKey(),nm=id=>{const s=soldierById(id);return s?s.name:"";};
    const big=(v,sub)=>{c.append(el("div","wbig",String(v)));if(sub)c.append(el("div","wsub",sub));};
    if(k==="now"){
      const P=unitEv().filter(x=>x.src==="paste"&&x.start&&onDay(x,t)).sort((a,b)=>a.start.localeCompare(b.start)),pos=P.length?nowPos(P,t):null;
      const cur=pos&&pos.cur>=0&&pos.label==="עכשיו"?P[pos.cur]:null,nx=cur?P[pos.cur+1]:(pos&&pos.label==="בקרוב"?P[0]:null);
      if(!P.length){const ue=unitEv().filter(x=>onDay(x,t)).length;big(ue||"—",ue?"אירועים היום":'אין לו"ז להיום');return;}
      if(cur){c.append(el("div","wnow",cur.title||""),el("div","wsub","מ-⁦"+cur.start+"⁩"+(cur.end?" עד ⁦"+cur.end+"⁩":"")));}
      else c.append(el("div","wnow",pos&&pos.label==="הסתיים"?'הלו"ז של היום הסתיים':"עוד לא התחיל"));
      if(nx)c.append(el("div","wnext","אחר כך · ⁦"+nx.start+"⁩ "+(nx.title||"")));
      return;}
    if(k==="att"){
      const S=vis(soldiers).filter(s=>!isCmdSoldier(s)),here=S.filter(s=>!awayInfo(s.id)),m=getMarks(rollKey("att")),ok=here.filter(s=>m.has(s.id)).length;
      const pct=here.length?Math.round(ok/here.length*100):0;
      const ring=el("div","wring");ring.style.setProperty("--p",pct);ring.append(el("b",null,String(here.length)),el("span",null,"מתוך "+S.length));
      c.append(ring,el("div","wsub",m.size?"✓ "+ok+" סומנו":"הנוכחות עוד לא נבדקה"));return;}
    if(k==="away"){
      const A=vis(soldiers).filter(s=>!isCmdSoldier(s)).map(s=>({s,a:awayInfo(s.id)})).filter(x=>x.a);
      if(!A.length){c.append(el("div","wnow","כולם בנוכחות ✓"));return;}
      const ch=el("div","wchips");A.slice(0,10).forEach(({s,a})=>{const x=el("span","wchip");x.append(el("b",null,s.name),el("span",null,a.tag||""));ch.append(x);});
      if(A.length>10)ch.append(el("span","wchip more","+"+(A.length-10)));
      c.append(ch);return;}
    if(k==="pend"){
      const R=vis(requests).filter(r=>isPend(r)&&canDecideReq(r.unit)),M=medEv().filter(r=>isPend(r)&&canDecideReq(r.unit));
      big(R.length+M.length,R.length+M.length?[R.length?R.length+' בקש"צ':"",M.length?M.length+" רפואה":""].filter(Boolean).join(" · "):"אין בקשות");
      return;}
    if(k==="back"){
      const B=absEv().filter(x=>(x.to||x.date)===t&&x.date<=t).map(x=>nm(x.soldierId)).concat(vis(requests).concat(medEv()).filter(r=>r.status==="approved"&&(r.to||r.from)===t).map(r=>nm(r.soldierId))).filter(Boolean);
      big(B.length||"—",B.length?[...new Set(B)].slice(0,3).join(", ")+(B.length>3?"…":""):"אף אחד לא חוזר היום");return;}
    if(k==="shab"){
      const sat=satKey(t),fri=parseKey(sat);fri.setDate(fri.getDate()-1);const z=zmanim(fri),zs=zmanim(parseKey(sat));
      c.append(el("div","wnow","שבת "+shortD(sat)),el("div","wsub","כניסה ⁦"+wHM(z.candles)+"⁩ · יציאה ⁦"+wHM(zs.tzeit)+"⁩"));
      const st=punOpen().filter(x=>x.ptype==="shabbat"&&x.on===sat);if(st.length)c.append(el("div","wnext",st.length+" נשארים בעונש"));return;}
    if(k==="zman"){
      const z=zmanim(new Date());
      c.append(el("div","wrow2",""));const r=c.lastChild;
      [["זריחה",z.rise],["שקיעה",z.set]].forEach(([a,b])=>{const d=el("div","wz");d.append(el("b",null,wHM(b)),el("span",null,a));r.append(d);});
      c.append(el("div","wsub",z.nm||""));return;}
    if(k==="flt"){
      const F=vis(weapons).filter(w=>openFaults(w).length);big(F.length||"✓",F.length?F.slice(0,2).map(w=>wType(w.type)+" "+(w.num||"")).join(", ")+(F.length>2?"…":""):"אין תקלות פתוחות");return;}
    if(k==="tasks"){
      const O=tkOpen();if(!O.length){c.append(el("div","wnow","אין משימות פתוחות ✓"));return;}
      const u=O.filter(x=>x.pri===1).length;c.append(el("div","wsub",O.length+" פתוחות"+(u?" · "+u+" דחופות":"")));
      const ul=el("ul","wtk");O.slice(0,3).forEach(x=>{const li=el("li");li.append(el("span","tkdot p"+x.pri),el("span",null,x.title));ul.append(li);});c.append(ul);return;}
    if(k==="gaps"){
      const G=vis(soldiers).filter(s=>sNotes(s).length);big(G.length||"✓",G.length?"חיילים עם פערים":"אין פערים פתוחים");return;}
  }
  function renderWidgets(){
    const box=$("widgets");if(!box)return;box.textContent="";box.hidden=true;return;const L=wgList();
    L.forEach(k=>{const W=WG[k];const a=el("a","wg w"+W.w+" wg-"+k);a.href="#"+W.go;a.append(el("div","wt",W.n));
      try{wgBody(k,a);}catch(e){console.warn("widget",k,e);}
      box.append(a);});
  }
  // in the home settings: which widgets, in what order
  function wgSettings(b){
    const sum=()=>{const n=wgList().length;return n?n+" מוצגים":"אין";};
    const g=shGroup(b,"🧩 ווידג'טים במסך הראשי",sum());
    const draw=()=>{g.body.textContent="";const L=wgList();
      g.body.append(el("div","rsnote","כרטיסים קטנים ומתעדכנים מעל הכרטיסיות. מסמנים מה להציג, והחצים קובעים את הסדר."));
      L.concat(Object.keys(WG).filter(k=>!L.includes(k))).forEach(k=>{const on=L.includes(k);
        const row=el("div","wgset");
        const tg=el("label","rstog");const tx=el("span","rstx");tx.append(el("b",null,WG[k].n));const c=document.createElement("input");c.type="checkbox";c.checked=on;
        c.onchange=()=>{const v=wgList().filter(x=>x!==k);if(c.checked)v.push(k);wgSave(v);g.sub(sum());draw();};tg.append(tx,c);row.append(tg);
        if(on){const i=L.indexOf(k);const up=el("button","wgmv","↑");up.type="button";up.disabled=i===0;up.setAttribute("aria-label","למעלה");
          up.onclick=()=>{const v=wgList();[v[i-1],v[i]]=[v[i],v[i-1]];wgSave(v);draw();};
          const dn=el("button","wgmv","↓");dn.type="button";dn.disabled=i===L.length-1;dn.setAttribute("aria-label","למטה");
          dn.onclick=()=>{const v=wgList();[v[i+1],v[i]]=[v[i],v[i+1]];wgSave(v);draw();};row.append(up,dn);}
        g.body.append(row);});};
    draw();
  }
  setInterval(()=>{if(ready&&!$("v-home").hidden)renderWidgets();},60000);

  /* ---------- one language for every rubric: the bell (what needs you) and the gear (its settings), always in the same corner ---------- */
  const BELL_SVG=$("vfBell").querySelector("svg:not(.ei)").outerHTML,GEAR_SVG=$("setBtn").querySelector("svg:not(.ei)").outerHTML;
  const RUB={
    attend:{n:"חיילים",go:"attend",scr:["v-attend","v-soldiers"]},
    verify:{n:'אמל"ח',go:"verify",scr:["v-verify","v-weapons","v-zr","v-mine"]},
    reqs:{n:'בקש"צים',go:"reqs",scr:["v-reqs"],hide:"reqs"},
    med:{n:"רפואה",go:"med",scr:["v-med"],hide:"med"},
    gaps:{n:"פערים",go:"gaps",scr:["v-gaps"],hide:"gaps"},
    wear:{n:"בלאי",go:"wear",scr:["v-wear"]},
    sched:{n:'לו"ז',go:"sched",scr:["v-sched"]},
    absent:{n:"היעדרויות",go:"absent",scr:["v-absent"]},
    fit:{n:"כושר",go:"fit",scr:["v-fit","v-fitp"],hide:"fit"},
    pun:{n:"מענים",go:"pun",scr:["v-pun"],hide:"pun"},
    mk:{n:'חניכת מ"כים',go:"mk",scr:["v-mk"],hide:"mk"},
    tasks:{n:"משימות",go:"tasks",scr:["v-tasks"],hide:"tasks"},
    guard:{n:'שבצ"ק',go:"guard",scr:["v-guard"],hide:"guard"},
    goals:{n:"הישגים נדרשים",go:"goals",scr:["v-goals"],hide:"goals"},
    tash:{n:'ת"ש',go:"tash",scr:["v-tash"],hide:"tash"},
    nmr:{n:'נמ"ר',go:"nmr",scr:[],hide:"nmr"},
    veh:{n:"רכב",go:"veh",scr:[],hide:"veh"},
    tank:{n:"טנק",go:"tank",scr:[],hide:"tank"},
    cont:{n:"מכולה",go:"cont",scr:[],hide:"cont"},
    orbat:{n:"מבנה וארגון לקרב",go:"orbat",scr:["v-orbat"],hide:"orbat"}
  };
  const TILE_RUB={attend:"attend",verify:"verify",reqs:"reqs",med:"med",gaps:"gaps",wear:"wear",sched:"sched",absent:"absent",fit:"fit",pun:"pun",mk:"mk",tasks:"tasks",guard:"guard",goals:"goals",tash:"tash",nmr:"nmr",veh:"veh",tank:"tank",cont:"cont",orbat:"orbat"};
  const secRub=id=>(id==="v-nmr"||id==="v-nmrd")?vk:Object.keys(RUB).find(k=>RUB[k].scr.includes(id))||"home";
  const muted=r=>{try{return localStorage.getItem("amute:"+r)==="1";}catch(_){return false;}};
  const setMuted=(r,v)=>{try{localStorage.setItem("amute:"+r,v?"1":"0");}catch(_){}};
  const rubOn=k=>!RUB[k].hide||tileShown(RUB[k].hide);
  const goHash=h=>()=>{location.hash=h;};

  // what needs attention, per rubric; each item: level (bad / warn / info), text, detail, where a tap takes you
  let ALR={};
  let alrKey="";
  function alertsCompute(force){
    {const k=[verS,verW,verE,verR,verM,verU,verMe,dataVer,marksVer,curView(),todayKey(),Math.floor(Date.now()/60000)].join("|");if(!force&&k===alrKey)return;alrKey=k;}
    const A={},t=todayKey(),tom=(()=>{const d=new Date();d.setDate(d.getDate()+1);return key(d);})();
    // only what is urgent and worth the eye becomes an alert; plain information (who returns today, what's next in the לו"ז…) stays on its own screen
    const add=(k,lvl,tx,sub,go)=>{if(lvl==="info")return;(A[k]=A[k]||[]).push({lvl,t:tx,s:sub||"",go});};
    const nm=id=>{const s=soldierById(id);return s?s.name:"חייל";};
    const toS=id=>goHash("soldier-"+encodeURIComponent(id));
    const S=vis(soldiers).filter(s=>!isCmdSoldier(s));
    {// soldiers: today's attendance started but not finished, soldiers with no squad
      const m=getMarks(rollKey("att"));
      if(m.size){const un=S.filter(s=>!awayInfo(s.id)&&!m.has(s.id)).length;if(false&&un)add("attend","warn",(un===1?"חייל אחד "+hereWord()+" עוד לא סומן":un+" חיילים "+hereWord()+" עוד לא סומנו")+" היום","הנוכחות התחילה ולא הושלמה",goHash("attend"));}
      roleDups().forEach(G=>add("attend","warn",G.length+" "+G[0].role+" באותה מחלקה: "+G.map(x=>cleanName(x.name)).join(", "),"כנראה אותו אדם שנרשם כמה פעמים · לאחד?",()=>openRoleMerge(G)));
      dupPairs().forEach(([a,b])=>add("attend","warn","שני חיילים בשם "+cleanName(a.name),(a.num&&b.num?"מספר אישי "+a.num+" / "+b.num:"רק שם אחד בלי שם משפחה")+" · אותו אדם?",()=>openDup(a,b)));
      // soldiers without a squad: not worth an alert (asked to drop it)
    }
    {// weapons: open faults, items nobody signed for
      const W=vis(weapons),goA=()=>{faultOnly=false;freeOnly=false;$("fFault").setAttribute("aria-pressed","false");location.hash="alerts";};
      W.filter(w=>openFaults(w).length).forEach(w=>add("verify","bad","תקלה: "+wType(w.type)+(w.num?" "+w.num:""),openFaults(w).map(f=>f.desc||"").filter(Boolean).join(" · "),goA));
      const free=W.filter(w=>!w.ownerMember&&(!w.owner||!soldiers.some(x=>x.id===w.owner))).length;
      if(free)add("verify","warn",(free===1?'פריט אמל"ח אחד':free+' פריטי אמל"ח')+" בלי חותם","צריך לשייך אותם לחייל",goA);
      // a gun with no sight recorded: which sight and its צ' are missing
      {const L=vis(soldiers).map(so=>({so,G:sightGaps(so.id)})).filter(x=>x.G.length);
        if(L.length>3)add("verify","warn",L.length+" חיילים עם נשק בלי כוונת","צריך לרשום איזו כוונת יש לכל אחד והצ' שלה",()=>{const b=sheet("נשק בלי כוונת");
          b.append(el("div","mini","לוחצים על חייל ומשייכים כוונת לנשק בכרטיס שלו. אם לנשק אין כוונת, מסמנים שם \"לנשק הזה אין כוונת\"."));const ul=el("div","mopts");
          L.forEach(({so,G})=>{const x=el("button","mopt",so.name+" · "+G.map(g=>wType(g.type)).join(", "));x.type="button";x.onclick=()=>{closeSheet();location.hash="soldier-"+encodeURIComponent(so.id);};ul.append(x);});b.append(ul);});
        else L.forEach(({so,G})=>add("verify","warn",so.name+": "+G.map(g=>wType(g.type)).join(", ")+" בלי כוונת","לא נרשמה כוונת והצ' שלה. אם לנשק אין כוונת, מסמנים זאת בכרטיס החייל.",toS(so.id)));}
      // two guns of the same type on one soldier: almost always an old one that wasn't credited
      {const P=[];vis(soldiers).forEach(so=>{const G=weapons.filter(w=>w.owner===so.id&&isGun(w)&&String(w.num||"").trim()),M=new Map();
          G.forEach(g=>{const k=weaponKind(g.type)==="rifle"?"rifle":normTy(g.type);if(!M.has(k))M.set(k,[]);M.get(k).push(g);});
          M.forEach(L=>{if(L.length>1)P.push({so,L});});});
        P.forEach(({so,L})=>add("verify","warn",so.name+": "+L.length+" "+(weaponKind(L[0].type)==="rifle"?"נשקים":wType(L[0].type))+" על שמו",
          L.map(g=>wType(g.type)+" "+g.num).join(" · ")+". כנראה צריך לזכות אחד מהם",()=>keepOneGun(so,L)));}
      // two night/thermal devices (אמר"ל: שח"ם, עידו, מכבית…) on one soldier: check whether it's real or a leftover
      {vis(soldiers).forEach(so=>{const L=monoAsk(so);
          if(L)add("verify","warn",so.name+': '+L.length+' אמר"לים על שמו',L.map(g=>wType(g.type)+(g.num?" "+g.num:"")).join(" · ")+". לבדוק אם הוא באמת חתום על שניהם או שצריך לזכות אחד",toS(so.id));});}
      // a machine gun (נגב / מאג / מכ"ח) comes with its spare barrel, and a spare barrel without a machine gun makes no sense
      {const P=[];
        vis(soldiers).forEach(so=>{const L=weapons.filter(w=>w.owner===so.id),G=L.filter(w=>isGun(w)&&weaponKind(w.type)==="mg"),B=L.filter(w=>weaponKind(w.type)==="part"),miss=[];
          G.forEach(g=>{const f=gunFam(g);if(!B.some(b=>!partGun(b)||partGun(b)===f))miss.push(wType(g.type)+' בלי קנס"פ');});
          B.forEach(b=>{const f=partGun(b);if(!G.some(g=>!f||gunFam(g)===f))miss.push(wType(b.type)+" בלי "+(f?{negev:"נגב",mag:"מאג",mkh:'מכ"ח'}[f]:"מקלע"));});
          if(miss.length)P.push({so,miss});});
        if(P.length>3)add("verify","warn",P.length+' חיילים עם מקלע וקנס"פ לא תואמים',"מי שחתום על נגב / מאג צריך להיות חתום גם על הקנה הספייר שלו, ולהפך",()=>{const b=sheet('מקלע וקנס"פ');const ul=el("div","mopts");
          P.forEach(({so,miss})=>{const x=el("button","mopt",so.name+" · "+miss.join(", "));x.type="button";x.onclick=()=>{closeSheet();location.hash="soldier-"+encodeURIComponent(so.id);};ul.append(x);});b.append(ul);});
        else P.forEach(({so,miss})=>add("verify","warn",so.name+": "+miss.join(", "),"מי שחתום על נגב / מאג צריך להיות חתום גם על הקנה הספייר שלו, ולהפך",toS(so.id)));}
    }
    {// requests and medical: waiting for a decision, coming back today
      const R=vis(requests);
      R.filter(r=>isPend(r)&&canDecideReq(r.unit)).forEach(r=>add("reqs","warn","ממתין לאישור: "+nm(r.soldierId),[r.reason,reqWhen(r)].filter(Boolean).join(" · "),goHash("reqs")));
      R.filter(r=>r.status==="approved"&&(r.to||r.from)===t&&reqOutNow(r)).forEach(r=>add("reqs","info","חוזר היום: "+nm(r.soldierId),(r.toTime?"ב-⁦"+r.toTime+"⁩ · ":"")+(r.reason||""),toS(r.soldierId)));
      if(canSens())medEv().filter(r=>isPend(r)&&canDecideReq(r.unit)).forEach(r=>add("med","warn","ממתין לאישור: "+nm(r.soldierId),[r.reason,reqWhen(r)].filter(Boolean).join(" · "),goHash("med")));
      if(canSens())medEv().filter(r=>r.status==="approved"&&(r.to||r.from)===t&&reqOutNow(r)).forEach(r=>add("med","info","חוזר היום: "+nm(r.soldierId),(r.toTime?"ב-⁦"+r.toTime+"⁩ · ":"")+(r.reason||""),toS(r.soldierId)));
    }
    {// gaps: per soldier, oldest first
      vis(soldiers).map(s=>({s,L:sNotes(s)})).filter(x=>x.L.length).sort((a,b)=>Math.min(...a.L.map(g=>g.at||0))-Math.min(...b.L.map(g=>g.at||0)))
        .forEach(({s,L})=>add("gaps","warn",s.name+(L.length>1?" · "+L.length+" פערים":""),L.map(g=>g.text).join(" · "),toS(s.id)));
      vis(weapons).filter(w=>(w.notes||"").trim()).forEach(w=>add("gaps","warn",wType(w.type)+(w.num?" "+w.num:""),w.notes,goHash("gaps")));
    }
    {// wear: open items
      wearEv().filter(x=>x.status!=="done").sort((a,b)=>(a.at||0)-(b.at||0)).forEach(x=>add("wear","warn",x.item||"בלאי",x.soldierId?nm(x.soldierId):(x.ownerName||""),goHash("wear")));
    }
    {// schedule: what starts in the next two hours
      const d=new Date(),now=d.getHours()*60+d.getMinutes();
      unitEv().filter(x=>onDay(x,t)&&x.start).forEach(x=>{const [h,mi]=x.start.split(":").map(Number),dm=h*60+mi-now;
        if(dm>=0&&dm<=120)add("sched",dm<=15?"warn":"info",(dm<1?"עכשיו":"בעוד "+(dm<60?dm+" דק'":Math.floor(dm/60)+":"+String(dm%60).padStart(2,"0")+" שע'"))+": "+(x.title||""),"⁦"+x.start+"⁩",goHash("sched"));});
    }
    {// absences: who comes back today, who leaves tomorrow
      absEv().filter(x=>(x.to||x.date)===t&&x.date<=t).forEach(x=>add("absent","info","חוזר היום: "+nm(x.soldierId),(x.absType||"")+(x.allDay?"":" · עד ⁦"+(x.end||"")+"⁩"),toS(x.soldierId)));
      absEv().filter(x=>x.date===tom).forEach(x=>add("absent","info","יוצא מחר: "+nm(x.soldierId),x.absType||"",toS(x.soldierId)));
    }
    {// trainings: who keeps missing a kind
      const from=key(new Date(Date.now()-30*864e5)),X=trEv().filter(x=>x.date>=from);
      if(X.length)S.forEach(s=>{const by={};X.forEach(x=>{if((x.ex||{})[s.id])return;const k=x.type;by[k]=by[k]||{n:0,m:0};by[k].n++;if(!(x.did||{})[s.id])by[k].m++;});
        Object.entries(by).forEach(([k,v])=>{if(v.m>=3&&v.m/v.n>=0.5)add("fit","warn",s.name+" מפספס "+k,"פספס "+v.m+" מתוך "+v.n+" בחודש האחרון",()=>{location.hash="fit";});});});
    }
    {// fitness: the latest test of each kind, soldiers with no result
      const last=new Map();fitEv().forEach(x=>{if(!x.act||!x.date)return;const p=last.get(x.act);if(!p||x.date>p.date)last.set(x.act,x);});
      const old=key(new Date(Date.now()-30*864e5));
      last.forEach(x=>{if(x.date<old)return;const res=x.results||{};const miss=S.filter(s=>res[s.id]==null||res[s.id]==="").length;
        if(miss&&miss<S.length)add("fit","info",x.act+": "+miss+" בלי תוצאה","מדידה מ-"+fmtG(x.date),goHash("fit"));});
    }
    {// punishments: who stays this Shabbat, Shabbats with no date yet
      const op=punOpen(),sat=satKey(t),stay=op.filter(x=>x.ptype==="shabbat"&&x.on===sat),loose=op.filter(x=>x.ptype==="shabbat"&&!x.on);
      if(stay.length)add("pun","info","השבת הקרובה נשארים: "+stay.map(x=>nm(x.soldierId)).join(", "),"שבת "+shortD(sat),goHash("pun"));
      if(loose.length)add("pun","warn",(loose.length===1?"שבת עונש אחת":loose.length+" שבתות עונש")+" בלי תאריך",loose.map(x=>nm(x.soldierId)).join(", "),goHash("pun"));
      const today=op.filter(x=>x.on===t&&x.ptype!=="shabbat");if(today.length)add("pun","info","מרצים היום: "+today.map(x=>nm(x.soldierId)+" ("+punTxt(x)+")").join(", "),"",goHash("pun"));
    }
    {// required achievements: date passed or coming within a week, and not everyone meets them yet
      glEv().forEach(g=>{const S=glFor(g),miss=S.filter(s=>!(g.ok||{})[s.id]);if(!miss.length||!g.due)return;
        const days=Math.round((parseKey(g.due)-parseKey(t))/864e5);
        if(days<0)add("goals","bad","⏰ "+g.title+": "+miss.length+" לא עומדים, והתאריך עבר",miss.slice(0,4).map(s=>s.name).join(", "),goHash("goal-"+g.id));
        else if(days<=7)add("goals","warn",g.title+": "+miss.length+" עוד לא עומדים · "+(days===0?"היום":"עוד "+days+(days===1?" יום":" ימים")),miss.slice(0,4).map(s=>s.name).join(", "),goHash("goal-"+g.id));});
    }
    {// tasks: urgent ones still open, past their date, due today
      const O=tkOpen(),late=O.filter(x=>x.due&&x.due<t),tod=O.filter(x=>x.due===t),urg=O.filter(x=>x.pri===1&&!(x.due&&x.due<t));
      if(late.length)add("tasks","bad",(late.length===1?"משימה אחת":late.length+" משימות")+" באיחור",late.slice(0,3).map(x=>x.title).join(" · "),goHash("tasks"));
      if(urg.length)add("tasks","warn",(urg.length===1?"משימה דחופה אחת פתוחה":urg.length+" משימות דחופות פתוחות"),urg.slice(0,3).map(x=>x.title).join(" · "),goHash("tasks"));
      if(tod.length)add("tasks","info","להיום: "+tod.length+(tod.length===1?" משימה":" משימות"),tod.slice(0,3).map(x=>x.title).join(" · "),goHash("tasks"));
      // every other open task still needs doing: it shows under "דורש טיפול" too
      const rest=O.filter(x=>!late.includes(x)&&!urg.includes(x)).sort((a,b)=>(a.pri||3)-(b.pri||3));
      if(rest.length)add("tasks","warn",rest.length===1?"משימה אחת פתוחה":rest.length+" משימות פתוחות",rest.slice(0,3).map(x=>x.title).join(" · "),goHash("tasks"));
    }
    {// ת"ש: soldiers with no parents' phone or emergency number
      const miss=S.filter(s=>{const h=tsHas(s);return !h.par||!h.em;});
      if(miss.length)add("tash","info",(miss.length===1?"לחייל אחד":"ל-"+miss.length+" חיילים")+" חסר טלפון הורים או מספר חירום",miss.slice(0,6).map(s=>s.name).join(", ")+(miss.length>6?"…":""),()=>{tsFilter="";location.hash="tash";});
    }
    ["nmr","veh","tank"].forEach(k=>{// vehicle kit: what wasn't checked today
      kindEv(k).forEach(x=>{const of=openFaults(x);if(of.length)add(k,"warn","⚠ ⁦"+x.num+"⁩: "+(of.length===1?"תקלה פתוחה":of.length+" תקלות פתוחות"),of.slice(0,3).map(f=>f.desc).join(" · "),goHash(k+"-"+x.id));});
      kindEv(k).forEach(x=>{const items=x.items||[];if(!items.length)return;const m=getMarks(rollKey(k,x.id)),left=items.filter(i=>!m.has(i.id)).length;
        if(left)add(k,"info","⁦"+x.num+"⁩: "+left+" מתוך "+items.length+" לא נבדקו היום","",goHash(k+"-"+x.id));});
    });
    ALR=A;
  }
  const alertN=r=>muted(r)?0:(ALR[r]||[]).length;
  function alertsRefresh(){
    try{alertsCompute();}catch(e){console.warn("alerts",e);return;}
    document.querySelectorAll("#homeTiles .tile").forEach(t=>{const r=TILE_RUB[(t.getAttribute("href")||"").slice(1)];if(!r)return;
      let b=t.querySelector(".abadge");if(!b){b=el("span","abadge");t.append(b);}
      const L=muted(r)?[]:(ALR[r]||[]);b.hidden=!L.length;b.textContent=L.length;b.classList.toggle("bad",L.some(a=>a.lvl==="bad"));b.classList.toggle("warn",!L.some(a=>a.lvl==="bad")&&L.some(a=>a.lvl==="warn"));
      const ck=t.querySelector(".chkadd");if(ck)ck.classList.toggle("withb",!b.hidden);});
    {const ks=Object.keys(RUB).filter(k=>rubOn(k)&&!muted(k)),n=ks.reduce((s,k)=>s+alertN(k),0),b=$("homeBellN"),all=ks.flatMap(k=>ALR[k]||[]);b.hidden=!n;b.textContent=n>99?"99+":n;
      b.dataset.l=all.some(a=>a.lvl==="bad")?"bad":all.some(a=>a.lvl==="warn")?"warn":"info";}
    document.querySelectorAll(".rbell").forEach(b=>{const r=secRub(b.closest("section").id),n=alertN(r),c=b.querySelector(".belln"),L=ALR[r]||[];c.hidden=!n;c.textContent=n;c.dataset.l=L.some(a=>a.lvl==="bad")?"bad":L.some(a=>a.lvl==="warn")?"warn":"info";b.classList.toggle("on",(ALR[r]||[]).some(a=>a.lvl==="bad")&&!muted(r));});
    try{renderTodo();tabsUpdate();}catch(e){console.warn("todo",e);}
    renderTileData();
  }

  /* the bottom sheet both of them open */
  let shMoved=[],shObs=null;
  function sheet(title){
    let o=$("rsheet");
    if(!o){o=el("div","rsheet");o.id="rsheet";o.hidden=true;o.addEventListener("click",e=>{if(e.target===o)closeSheet();});
      o.addEventListener("touchmove",e=>{if(window.__shDragMove)window.__shDragMove(e);},{passive:false});document.body.append(o);}
    closeSheet();o.textContent="";
    if(!shTrigger){const a=document.activeElement;shTrigger=a&&a!==document.body?a:null;}
    const card=el("div","rscard");card.setAttribute("role","dialog");card.setAttribute("aria-modal","true");card.setAttribute("aria-label",title);card.tabIndex=-1;
    const grip=el("div","rsgrip");const head=el("div","rshead");const h=el("b",null,title);const x=el("button","rsx","✕");x.type="button";x.setAttribute("aria-label","סגירה");x.onclick=closeSheet;
    head.append(h,x);const body=el("div","rsbody");card.append(grip,head,body);o.append(card);o.hidden=false;document.body.classList.add("sheeton");
    try{card.focus({preventScroll:true});}catch(_){}
    return body;
  }
  let shTrigger=null;
  document.addEventListener("keydown",e=>{const o=$("rsheet");if(!o||o.hidden)return;
    if(e.key==="Escape"){e.preventDefault();closeSheet();return;}
    if(e.key!=="Tab")return;const card=o.querySelector(".rscard");if(!card)return;
    const F=[...card.querySelectorAll('button,a[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter(x=>!x.disabled&&x.offsetParent);if(!F.length)return;
    const f0=F[0],f1=F[F.length-1];if(e.shiftKey&&(document.activeElement===f0||document.activeElement===card)){e.preventDefault();f1.focus();}else if(!e.shiftKey&&document.activeElement===f1){e.preventDefault();f0.focus();}});
  // pull a sheet down to close it: from its handle or title, or from its content when that is scrolled to the top
  (function(){let st=null;
    const NO=".navzone,.moregrid,.wgset,input,textarea,select,[data-nodrag],.bdover";
    document.addEventListener("touchstart",e=>{if(e.touches.length!==1)return;const card=e.target.closest&&e.target.closest(".rscard");if(!card)return;
      const body=card.querySelector(".rsbody"),fromTop=e.target.closest(".rsgrip,.rshead"),inBody=body&&body.contains(e.target);
      if(!fromTop&&(!inBody||body.scrollTop>2||e.target.closest(NO)))return;
      st={card,body,y:e.touches[0].clientY,x:e.touches[0].clientX,t:Date.now(),dy:0,on:false,top:!!fromTop};},{passive:true});
    window.__shDragMove=e=>{if(!st)return;const t=e.touches[0],dy=t.clientY-st.y,dx=t.clientX-st.x;
      if(!st.on){if(Math.abs(dx)>Math.abs(dy)+4||dy<-4){st=null;return;}if(dy<8)return;if(!st.top&&st.body.scrollTop>2){st=null;return;}st.on=true;st.card.style.transition="none";st.card.style.animation="none";}
      st.dy=Math.max(0,dy);st.card.style.transform="translateY("+(st.dy<40?st.dy:40+(st.dy-40)*.92)+"px)";
      const o=$("rsheet");if(o)o.style.backgroundColor="rgba(0,0,0,"+Math.max(.05,.45-st.dy/900)+")";
      if(e.cancelable)e.preventDefault();};
    const end=()=>{if(!st)return;const s0=st;st=null;if(!s0.on)return;const v=s0.dy/Math.max(1,Date.now()-s0.t),o=$("rsheet");
      if(s0.dy>110||v>.6&&s0.dy>30){s0.card.style.transition="transform .2s var(--m-out)";s0.card.style.transform="translateY(110%)";
        setTimeout(()=>{closeSheet();s0.card.style.transform="";s0.card.style.transition="";if(o)o.style.backgroundColor="";},190);}
      else{s0.card.style.transition="transform .28s var(--m-spring)";s0.card.style.transform="";if(o)o.style.backgroundColor="";setTimeout(()=>{s0.card.style.transition="";},300);}};
    document.addEventListener("touchend",end);document.addEventListener("touchcancel",end);})();
  function closeSheet(){
    const o=$("rsheet");if(!o||o.hidden)return;
    if(document.body.classList.contains("moreopen")){document.body.classList.remove("moreopen");tabsSig="";setTimeout(()=>{try{tabsUpdate();}catch(_){}},0);}
    if(shObs){shObs.disconnect();shObs=null;}
    shMoved.forEach(({n,ph})=>{n.hidden=true;ph.replaceWith(n);});shMoved=[];
    o.hidden=true;document.body.classList.remove("sheeton");
    {const t=shTrigger;shTrigger=null;if(t&&t.isConnected&&t.focus)try{t.focus({preventScroll:true});}catch(_){}}
  }
  // a settings panel that already exists moves into the sheet while it's open, then goes back to its place
  function moveIn(body,n){
    const ph=document.createComment("sheet");n.replaceWith(ph);shMoved.push({n,ph});n.hidden=false;body.append(n);
    shObs=shObs||new MutationObserver(()=>{if(shMoved.some(m=>m.n.hidden))closeSheet();});
    shObs.observe(n,{attributes:true,attributeFilter:["hidden"]});
  }
  addEventListener("hashchange",closeSheet);
  const shSec=(b,t)=>b.append(el("div","rssec",t));
  // a folded group: only its title (and a one-line summary) until tapped

  /* ---------- search in the settings: words, prefixes, typos and everyday synonyms ---------- */
  const ST_SYN=[
    ["גופן","פונט font כתב אותיות טקסט סגנון צבאי נקי"],
    ["עובי","עבה דק בולד מודגש משקל כהה בהיר"],
    ["איך נראה","תצוגה עיצוב פריסה מראה layout קלאסי ישן חדש ריבועים כרטיסים נתונים גרפים"],
    ["כרטיסיות שמופיעות","כרטיסייה אריחים כפתורים להסתיר הסתרה להציג מסך בית ראשי להוריד"],
    ["סרגל ניווט","תפריט למטה טאבים ניווט סרגל לשונית קיצורים bottom"],
    ["התראות","פעמון נוטיפיקציות הודעות להשתיק השתקה notifications באדג' מספר אדום"],
    ["קבלת התראות בטלפון","פוש push טלפון נוטיפיקציה צלצול"],
    ["רטט","ויברציה vibration רעידה רוטט"],
    ["שחזור","מחקתי נמחק שחזר undo אשפה פח החזרה החזר"],
    ["מדריך","עזרה הסבר help איך לומדים הוראות"],
    ["משוב","באג תקלה באפליקציה הצעה הערה feedback דיווח רעיון"],
    ['פק"לים',"פקל פקלים תפקיד מקצוע מאגיסט נגביסט"],
    ["נתוני שימוש","סטטיסטיקה גרפים כניסות משתמשים"],
    ["לראות את האפליקציה בתור","תצוגה כמשתמש הרשאות מפקד רגיל תפקיד רספ מפ ממ מכ סמל"]
  ];
  // places outside this sheet that people look for in "settings"
  const ST_EXT=[
    ["סוגי היעדרות ותורנות","היעדרות תורנות סוגים חופשה גימלים מיוחדת",()=>openGear("absent")],
    ['לוח שנה בלו"ז',"לוז לוח שנה תאריך עברי שבוע מתחיל זמנים תפילה",()=>openGear("sched")],
    ['דוח צ בוואטסאפ','דוח צ צל"מ וואטסאפ עליו מאופסן אימוג\'י',()=>openGear("verify")],
    ["ניהול מסגרות וקישורים","מסגרות קישור הצטרפות הזמנה מפקדים פלוגה מחלקה",()=>{location.hash="units";},()=>!$("openUnits").hidden],
    ['קישור לחיילים לבקש"צ','קישור חיילים בקשצ לינק בלי אפליקציה',()=>openSoldierLink("req")],
    ['קישור לחיילים לדיווח בלאי','קישור חיילים בלאי לינק בלי אפליקציה',()=>openSoldierLink("wear")],
    ['קישור לחיילים: מילוי פרטים אישיים','קישור חיילים פרטים אישיים טלפון כתובת הורים לינק',()=>openSoldierLink("info")],
    ["עריכת הפרטים שלי","שם מספר אישי תפקיד פרטים שלי פרופיל",()=>$("editMe").click()],
    ["התנתקות","יציאה לצאת חשבון גוגל logout",()=>$("logout").click()]
  ];
  const stNorm=t=>String(t||"").toLowerCase().replace(/[֑-ׇ]/g,"").replace(/[״"׳'`]/g,"").replace(/ך/g,"כ").replace(/ם/g,"מ").replace(/ן/g,"נ").replace(/ף/g,"פ").replace(/ץ/g,"צ");
  const stToks=t=>stNorm(t).split(/[^0-9a-zא-ת]+/).filter(Boolean);
  const stStem=w=>{const o=[w];let x=w;for(let k=0;k<2&&x.length>3&&"הובלמשכ".includes(x[0]);k++){x=x.slice(1);o.push(x);}if(w.length>4&&/(ים|ות)$/.test(w))o.push(w.slice(0,-2));return o;};
  const stLev=(a,b)=>{if(Math.abs(a.length-b.length)>1)return 9;const d=Array.from({length:a.length+1},(_,i)=>[i]);for(let j=1;j<=b.length;j++)d[0][j]=j;
    for(let i=1;i<=a.length;i++)for(let j=1;j<=b.length;j++)d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+(a[i-1]===b[j-1]?0:1));return d[a.length][b.length];};
  const ST_STOP=new Set(stToks("משהו איך איפה אני רוצה רציתי לשנות לעשות את של על זה זאת אפשר צריך יש אין לי מה כל עם גם או רק בבקשה please the how to my"));
  function stScore(q,words,ctx){
    let Q=stToks(q);const Q2=Q.filter(t=>!ST_STOP.has(t));if(Q2.length)Q=Q2;if(!Q.length)return 0;let sc=0,hit=0;
    const m1=(t,W)=>{let best=0;for(const v of stStem(t))for(const w of W){
        if(w===v)best=Math.max(best,3);else if(v.length>=2&&w.startsWith(v))best=Math.max(best,2);else if(v.length>=3&&w.includes(v))best=Math.max(best,1.5);
        else if(v.length>=4&&w.length>=4&&stLev(v,w)<=1)best=Math.max(best,1);}return best;};
    for(const t of Q){const b=Math.max(m1(t,words),ctx?m1(t,ctx)*.4:0);if(b)hit++;sc+=b;}
    return hit?sc*(hit/Q.length):0;}
  function stSearchBox(b){
    const w=el("div","stsrch"),i=el("input");i.type="search";i.placeholder="חיפוש בהגדרות… (פונט, רטט, למחוק)";i.setAttribute("aria-label","חיפוש בהגדרות");i.autocomplete="off";
    const res=el("div","stres");res.hidden=true;w.append(i);b.append(w,res);return {i,res};}
  function stSearchIndex(b,S){
    const items=[];
    b.querySelectorAll(".rsgroup").forEach(g=>{const gt=(g.querySelector(".rsghead b")||{}).textContent||"";
      {const synG=ST_SYN.filter(([k])=>stNorm(gt).includes(stNorm(k))).map(([k,v])=>k+" "+v).join(" ");
        items.push({lab:gt,where:"קטגוריה בהגדרות",words:stToks(gt+" "+synG),go:()=>{if(g.querySelector(".rsgbody").hidden)g.querySelector(".rsghead").click();setTimeout(()=>g.scrollIntoView({block:"start",behavior:"smooth"}),60);}});}
      g.querySelectorAll(".rsgbody .rstog,.rsgbody .rsact,.rsgbody .rssub,.rsgbody .wgset,.rsgbody .rssec").forEach(e=>{
        const lab=(e.querySelector("b")||e).textContent.trim();if(!lab)return;
        let words=stToks(lab);const ctx=stToks(gt);
        ST_SYN.forEach(([k,v])=>{if(stNorm(lab).includes(stNorm(k)))words=words.concat(stToks(v+" "+k));});
        items.push({lab,where:gt,words,ctx,go:()=>{const body=g.querySelector(".rsgbody");if(body.hidden)g.querySelector(".rsghead").click();
          setTimeout(()=>{e.scrollIntoView({block:"center",behavior:"smooth"});e.classList.remove("stflash");void e.offsetWidth;e.classList.add("stflash");},60);}});});});
    ST_EXT.forEach(([lab,syn,f,ok])=>{if(ok&&!ok())return;items.push({lab,where:"במקום אחר באפליקציה",words:stToks(lab+" "+syn),go:()=>{closeSheet();setTimeout(f,120);}});});
    const draw=()=>{const q=S.i.value.trim();S.res.textContent="";
      b.querySelectorAll(":scope > .rsgroup").forEach(g=>g.hidden=!!q);
      if(!q){S.res.hidden=true;return;}S.res.hidden=false;
      let R=items.map(x=>({x,s:stScore(q,x.words,x.ctx)})).filter(r=>r.s>0).sort((a,c)=>c.s-a.s);
      if(R.length)R=R.filter(r=>r.s>=R[0].s*.6);
      const seen=new Set();R=R.filter(r=>{const k=r.x.lab+"|"+r.x.where;if(seen.has(k))return false;seen.add(k);return true;}).slice(0,8);
      if(!R.length){S.res.append(el("div","stnone","לא מצאתי הגדרה כזו. נסו מילה אחרת, או ספרו לי במשוב מה חיפשתם."));
        const f=el("button","rsact","💬 שליחת משוב: לא מצאתי \""+q+"\"");f.type="button";f.onclick=()=>{closeSheet();openFeedback();};S.res.append(f);return;}
      R.forEach(({x})=>{const a=el("button","stitem");a.type="button";a.append(el("b",null,x.lab),el("span",null,x.where));
        a.onclick=()=>{S.i.value="";draw();x.go();};S.res.append(a);});};
    S.i.oninput=draw;
  }
  var shOpenG=new Set();
  function shGroup(b,t,sub){
    const w=el("div","rsgroup"),h=el("button","rsghead");h.type="button";h.setAttribute("aria-expanded","false");
    const tx=el("span","rstx");const tb=el("b"),ts=el("span","mini",sub||"");{const [ic,tt]=emoSplit(t);if(ic)tb.append(ic);tb.append(tt);}tx.append(tb,ts);h.append(tx,el("span","rschev","›"));
    const body=el("div","rsgbody");body.hidden=!shOpenG.has(t);if(!body.hidden){h.setAttribute("aria-expanded","true");w.classList.add("open");}
    h.onclick=()=>{body.hidden=!body.hidden;h.setAttribute("aria-expanded",String(!body.hidden));w.classList.toggle("open",!body.hidden);if(body.hidden)shOpenG.delete(t);else{shOpenG.add(t);
      // opened low on the screen: bring it up so what opened can be seen and tapped
      requestAnimationFrame(()=>{const r=w.getBoundingClientRect(),vh=(window.visualViewport&&visualViewport.height)||innerHeight;
        if(r.bottom>vh-12)w.scrollIntoView({block:"start",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});});}};
    w.append(h,body);b.append(w);
    return {body,sub:v=>{ts.textContent=v;}};
  }


  /* ---------- app lock: fingerprint / face (the phone's own lock) or a PIN, on this phone only ---------- */
  const LK={get:k=>{try{return localStorage.getItem(k);}catch(_){return null;}},set:(k,v)=>{try{v==null?localStorage.removeItem(k):localStorage.setItem(k,v);}catch(_){}}};
  const LOCK_OFF=false;/* disabled for now; set false to bring it back */
  const lockOn=()=>!LOCK_OFF&&LK.get("mp-lock")==="1";
  const lockMins=()=>+(LK.get("mp-lock-min")||"1");
  const b64u=buf=>btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
  const ub64=s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")+"===".slice((s.length+3)%4)),c=>c.charCodeAt(0));
  async function pinHash(p){const salt=LK.get("mp-lock-salt")||(()=>{const v=b64u(crypto.getRandomValues(new Uint8Array(16)));LK.set("mp-lock-salt",v);return v;})();
    const d=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(salt+"|"+p));return b64u(d);}
  async function bioAvailable(){try{return !!(window.PublicKeyCredential&&await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());}catch(_){return false;}}
  async function bioRegister(){const ch=crypto.getRandomValues(new Uint8Array(32));
    const c=await navigator.credentials.create({publicKey:{challenge:ch,rp:{name:"מעקב כוח אדם"},user:{id:new TextEncoder().encode(String(uid||"u")).slice(0,64),name:(me&&me.name)||"מפקד",displayName:(me&&me.name)||"מפקד"},
      pubKeyCredParams:[{type:"public-key",alg:-7},{type:"public-key",alg:-257}],authenticatorSelection:{authenticatorAttachment:"platform",userVerification:"required",residentKey:"discouraged"},timeout:60000}});
    LK.set("mp-lock-cred",b64u(c.rawId));return true;}
  async function bioCheck(){const id=LK.get("mp-lock-cred");if(!id)return false;
    const r=await navigator.credentials.get({publicKey:{challenge:crypto.getRandomValues(new Uint8Array(32)),allowCredentials:[{type:"public-key",id:ub64(id)}],userVerification:"required",timeout:60000}});return !!r;}
  let lockShown=false,lkHidAt=0;
  function lockScreen(){if(lockShown||!lockOn()||!uid)return;lockShown=true;
    const o=el("div","lockov");o.id="lockOv";const card=el("div","lockcard");
    card.append(el("div","lockic","🔒"),el("b",null,"האפליקציה נעולה"),el("div","mini",(me&&me.name?me.name+" · ":"")+"פותחים כדי להמשיך"));
    const err=el("p","err");err.hidden=true;
    const done=()=>{lockShown=false;o.classList.add("out");setTimeout(()=>o.remove(),200);};
    if(LK.get("mp-lock-cred")){const bb=el("button","primary","פתיחה בטביעת אצבע / זיהוי פנים");bb.type="button";
      bb.onclick=async()=>{err.hidden=true;try{if(await bioCheck())done();}catch(e){err.hidden=false;err.textContent="לא נפתח. נסו שוב"+(LK.get("mp-lock-pin")?" או הקישו קוד":"")+".";}};card.append(bb);
      setTimeout(()=>bb.click(),250);}
    if(LK.get("mp-lock-pin")){const pi=el("input","lockpin");pi.type="password";pi.inputMode="numeric";pi.autocomplete="off";pi.maxLength=8;pi.placeholder="קוד";
      const go=async()=>{if(await pinHash(pi.value)===LK.get("mp-lock-pin"))done();else{err.hidden=false;err.textContent="קוד שגוי";pi.value="";try{haptic(false);}catch(_){}}};
      pi.oninput=()=>{if(pi.value.length>=4&&pi.value.length===(+LK.get("mp-lock-len")||4))go();};pi.onkeydown=e=>{if(e.key==="Enter")go();};card.append(pi);if(!LK.get("mp-lock-cred"))setTimeout(()=>pi.focus(),200);}
    const out=el("button","linkbtn","לא מצליח לפתוח? יציאה מהחשבון");out.type="button";out.onclick=()=>{["mp-lock","mp-lock-cred","mp-lock-pin","mp-lock-len"].forEach(k=>LK.set(k,null));done();logout();};
    card.append(err,out);o.append(card);document.body.append(o);}
  document.addEventListener("visibilitychange",()=>{if(document.hidden){lkHidAt=Date.now();return;}
    if(lockOn()&&lkHidAt&&Date.now()-lkHidAt>=lockMins()*60000)lockScreen();});
  // a fresh open locks right away
  {let first=true;const t=setInterval(()=>{if(!first)return clearInterval(t);if(uid&&ready){first=false;clearInterval(t);if(lockOn())lockScreen();}},150);setTimeout(()=>clearInterval(t),20000);}
  function lockSettings(b){const g=shGroup(b,"🔒 נעילת אפליקציה",lockOn()?"פעילה":"כבויה · מומלץ להפעיל"),B=g.body;
    B.append(el("div","rsnote","אם הטלפון אובד, אף אחד לא נכנס לנתוני החיילים בלי טביעת האצבע / הפנים שלך או קוד. הנעילה רק בטלפון הזה."));
    shTog(B,"נעילה בפתיחה ואחרי יציאה מהאפליקציה","",lockOn(),async v=>{
      if(!v){["mp-lock","mp-lock-cred","mp-lock-pin","mp-lock-len"].forEach(k=>LK.set(k,null));g.sub("כבויה");toast("הנעילה כובתה");return;}
      // set up: the phone's fingerprint / face if it has one, and a PIN as a backup
      closeSheet();setTimeout(async()=>{const s2=sheet("הפעלת נעילה");const bio=await bioAvailable();
        s2.append(el("div","mini",bio?"קודם מאשרים טביעת אצבע / פנים, ואז בוחרים קוד גיבוי של 4–8 ספרות.":"הטלפון לא תומך בטביעת אצבע לאפליקציות אינטרנט, אז הנעילה תהיה בקוד של 4–8 ספרות."));
        const p1=el("input","lockpin");p1.type="password";p1.inputMode="numeric";p1.maxLength=8;p1.placeholder="קוד";const p2=el("input","lockpin");p2.type="password";p2.inputMode="numeric";p2.maxLength=8;p2.placeholder="שוב את הקוד";
        const er=el("p","err");er.hidden=true;const ok=el("button","primary","הפעלה");ok.type="button";s2.append(p1,p2,er,ok);
        ok.onclick=async()=>{er.hidden=true;if(!/^\d{4,8}$/.test(p1.value)){er.hidden=false;er.textContent="קוד של 4 עד 8 ספרות";return;}if(p1.value!==p2.value){er.hidden=false;er.textContent="הקודים לא זהים";return;}
          if(bio){try{await bioRegister();}catch(e){LK.set("mp-lock-cred",null);toast("טביעת אצבע לא הופעלה, רק קוד");}}
          LK.set("mp-lock-pin",await pinHash(p1.value));LK.set("mp-lock-len",String(p1.value.length));LK.set("mp-lock","1");closeSheet();toast("הנעילה הופעלה");};},220);});
    const sel=el("select");[[0,"מיד"],[1,"אחרי דקה"],[5,"אחרי 5 דקות"],[15,"אחרי רבע שעה"]].forEach(([v,l])=>{const o=el("option",null,l);o.value=v;sel.append(o);});sel.value=String(lockMins());
    sel.onchange=()=>LK.set("mp-lock-min",sel.value);const lb=el("label","f","נעילה כשחוזרים לאפליקציה");lb.append(sel);B.append(lb);}
  /* ---------- line icons instead of emoji (one stroke style across the app) ---------- */
  const ICO={
    share:'<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4 20-7z"/>',
    pin:'<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>',
    cal:'<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    scale:'<path d="M12 4v16M8 20h8M5 7h14M12 4l-7 3M12 4l7 3"/><path d="M5 7l-2.5 6a2.5 2.5 0 0 0 5 0zM19 7l-2.5 6a2.5 2.5 0 0 0 5 0z"/>',
    note:'<path d="M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v9.5L15.5 20.5H5A1.5 1.5 0 0 1 3.5 19V6A1.5 1.5 0 0 1 5 4.5z"/><path d="M15.5 20.5V16a.5.5 0 0 1 .5-.5h4.5M7.5 9h9M7.5 12.5h6"/>',
    calOut:'<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M12 18v-5M9.6 15.2 12 12.8l2.4 2.4"/>',
    calIn:'<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M12 12.6v5M9.6 15.4 12 17.8l2.4-2.4"/>',
    out:'<path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14"/><path d="M10 16l-4-4 4-4M6 12h10"/>',
    doc:'<path d="M14 3.5H7.5A2 2 0 0 0 5.5 5.5v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8z"/><path d="M14 3.5V8h4.5M9 13h6M9 16.5h4"/>',
    check:'<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M8.5 12.2l2.4 2.4 4.6-4.8"/>',
    alert:'<path d="M12 4.2L21 19.5H3z"/><path d="M12 10v4.2M12 17h.01"/>',
    clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    home:'<path d="M3.5 10.5L12 4l8.5 6.5"/><path d="M5.5 9v10.5h13V9"/><path d="M10 19.5v-5h4v5"/>',
    nav:'<rect x="3.5" y="14" width="17" height="6" rx="2"/><path d="M7.5 17h.01M12 17h.01M16.5 17h.01M6 4h12M6 8h12"/>',
    grid:'<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>',
    bell:'<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
    type:'<path d="M4 19l5-14h1l5 14M5.8 14h7.4"/><path d="M16 11.5a2.6 2.6 0 0 1 4.5 1.7V19M20.5 15.2c-3 0-4.8.6-4.8 2.1 0 1 .8 1.7 1.9 1.7 1.6 0 2.9-1.2 2.9-3"/>',
    tool:'<path d="M14.5 6.5a4 4 0 0 0-5.3 5.3L4 17l3 3 5.2-5.2a4 4 0 0 0 5.3-5.3l-2.4 2.4-2.6-.6-.6-2.6z"/>',
    chat:'<path d="M20 12a7.5 7.5 0 0 1-11 6.6L4.5 20l1.3-4.2A7.5 7.5 0 1 1 20 12z"/>',
    code:'<path d="M8.5 8L4.5 12l4 4M15.5 8l4 4-4 4M13.5 5.5l-3 13"/>',
    book:'<path d="M4.5 5.5A2 2 0 0 1 6.5 4H19v14H6.5a2 2 0 0 0-2 2z"/><path d="M4.5 20a2 2 0 0 1 2-2H19v2.5H6.5"/>',
    undo:'<path d="M8 9H4.5V5.5"/><path d="M4.8 9a8 8 0 1 1-.6 6"/>',
    inbox:'<path d="M4 13.5l2.5-8h11l2.5 8v5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5z"/><path d="M4 13.5h4.5l1.2 2.2h4.6l1.2-2.2H20"/>',
    chart:'<path d="M4 20h16"/><rect x="5.5" y="11" width="3" height="6.5" rx="1"/><rect x="10.5" y="6" width="3" height="11.5" rx="1"/><rect x="15.5" y="13.5" width="3" height="4" rx="1"/>',
    eye:'<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    pack:'<path d="M7 8V6.5A2.5 2.5 0 0 1 9.5 4h5A2.5 2.5 0 0 1 17 6.5V8"/><rect x="5" y="8" width="14" height="12.5" rx="3"/><path d="M9 13h6M12 13v3"/>',
    gear:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1v.3a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-2.7-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.6 1.6 0 0 0 3.6 15H3.3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.2-2.7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.6 1.6 0 0 0 10 4.6v-.3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.2 2.7h.3a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5.9z"/>',
    plus:'<path d="M12 5v14M5 12h14"/>',
    edit:'<path d="M15.5 5.5l3 3L9 18H6v-3z"/><path d="M13.5 7.5l3 3"/>',
    trash:'<path d="M4.5 7h15M10 7V5h4v2M6.5 7l1 12.5h9L17.5 7"/><path d="M10.5 11v5M13.5 11v5"/>',
    stack:'<path d="M12 4l8.5 4.5L12 13 3.5 8.5z"/><path d="M3.5 12.5L12 17l8.5-4.5M3.5 16.5L12 21l8.5-4.5"/>',
    phone:'<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 17.5h2"/>',
    globe:'<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.5 3.5 5.5 3.5 8.5s-1 6-3.5 8.5c-2.5-2.5-3.5-5.5-3.5-8.5s1-6 3.5-8.5z"/>',
    run:'<circle cx="14.5" cy="4.8" r="1.8"/><path d="M9 21l2.5-5 2.5 2V21M7 11.5l3-3.5 4 1 2 3 3 .5M11.5 16l1-5.5"/>',
    list:'<path d="M9 6.5h11M9 12h11M9 17.5h11"/><path d="M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/>',
    users:'<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19.5a5.5 5.5 0 0 1 11 0"/><path d="M15.5 5.6a3 3 0 0 1 0 5.8M17.5 14.3a5.5 5.5 0 0 1 3 5.2"/>',
    folder:'<path d="M3.5 7.5A2 2 0 0 1 5.5 5.5H10l2 2.2h6.5a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
    clip:'<rect x="5.5" y="5" width="13" height="16" rx="2.5"/><path d="M9 5V3.5h6V5M9 11h6M9 15h4"/>'
  };
  const EMO={"📅":"cal","🏠":"home","📝":"doc","✅":"check","⚠️":"alert","⚠":"alert","🙏":"clock","🧭":"nav","🧩":"grid","🔔":"bell","🎨":"type","🧰":"tool","💬":"chat","🛠":"code","📖":"book","↺":"undo","📥":"inbox","📊":"chart","👁":"eye","🎒":"pack","⚙︎":"gear","⚙":"gear","➕":"plus","✏️":"edit","✏":"edit","🗑":"trash","📦":"stack","📱":"phone","🌐":"globe","🏃":"run","👥":"users","🗂":"folder","📋":"clip","📄":"doc"};
  function icon(n,cls){const x=el("span","ico"+(cls?" "+cls:""));x.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(ICO[n]||"")+"</svg>";return x;}
  // "📊 נתוני שימוש" → [icon, "נתוני שימוש"]; text without a known emoji stays as is
  function emoSplit(t){const m=/^(\S+?)\s+([\s\S]+)$/.exec(String(t||""));if(m){const k=EMO[m[1]]||EMO[m[1].replace(/️/g,"")];if(k)return [icon(k),m[2]];}return [null,String(t||"")];}
  const shAct=(b,t,f,cls)=>{const [ic,tt]=emoSplit(t),x=el("button","rsact"+(cls?" "+cls:""));if(ic)x.append(ic);x.append(tt);x.type="button";x.onclick=()=>{closeSheet();f();};b.append(x);return x;};
  const shTog=(b,t,sub,on,f)=>{const l=el("label","rstog");const tx=el("span","rstx");{const [ic,tt]=emoSplit(t),bb=el("b");if(ic)bb.append(ic);bb.append(tt);tx.append(bb);}if(sub)tx.append(el("span","mini",sub));
    const c=document.createElement("input");c.type="checkbox";c.setAttribute("switch","");c.checked=on;c.onchange=()=>f(c.checked);l.append(tx,c);b.append(l);};

  // same name, but something stops the automatic merge (two personal numbers, or a one-word name): the commander decides
  function dupPairs(){
    const S=vis(soldiers).filter(x=>inScope(x.unit)),out=[];
    const key=x=>baseToks(x.name).slice().sort().join(" ");
    const by=new Map();S.forEach(x=>{const k=key(x);if(!k)return;if(!by.has(k))by.set(k,[]);by.get(k).push(x);});
    by.forEach(L=>{for(let i=0;i<L.length;i++)for(let j=i+1;j<L.length;j++){const a=L[i],b=L[j];
      if(!sameUpTo(a.unit,b.unit,5))continue;
      if(a.memberId&&b.memberId&&a.memberId!==b.memberId)continue;
      if((a.notDup||[]).includes(b.id)||(b.notDup||[]).includes(a.id))continue;
      const auto=baseToks(a.name).length>=2&&(!a.num||!b.num||a.num===b.num);if(auto)continue;
      out.push([a,b]);}});
    return out;
  }
  function openDup(a,b){
    const body=sheet("אותו אדם?");let keep=a.memberId?a:b.memberId?b:(weapons.filter(w=>w.owner===b.id).length>weapons.filter(w=>w.owner===a.id).length?b:a);
    body.append(el("div","rsnote","יש שני חיילים בשם "+cleanName(a.name)+". אם זה אותו אדם, בחרו איזה פרטים להשאיר, וכל מה שרשום על השני (אמל\"ח, היעדרויות, בקש\"צים, פערים, מענים) יעבור אליו."));
    const cards=el("div","dupcards");
    const draw=()=>{cards.textContent="";[a,b].forEach(x=>{
      const c=el("button","dupcard"+(keep===x?" on":""));c.type="button";c.setAttribute("aria-pressed",String(keep===x));
      const wn=weapons.filter(w=>w.owner===x.id).length,en=events.filter(e=>e.soldierId===x.id).length;
      c.append(el("b",null,x.name||""),el("span","mini","מספר אישי: "+(x.num||"—")),el("span","mini","טלפון: "+(x.phone||"—")),el("span","mini",[x.role&&x.role!=="חייל"?x.role:"",x.squad?"כיתה "+x.squad:"",x.memberId?"📱 מחובר לאפליקציה":""].filter(Boolean).join(" · ")||" "),
        el("span","mini",wn+' פריטי אמל"ח · '+en+" רשומות"),el("span","dupkeep",keep===x?"✓ נשאר":"לחצו כדי להשאיר"));
      c.onclick=()=>{keep=x;draw();};cards.append(c);});};
    draw();body.append(cards);
    shAct(body,"איחוד לחייל אחד",async()=>{const drop=keep===a?b:a;try{await mergeSoldiers(keep,drop);toast("אוחדו: "+cleanName(keep.name));}catch(e){console.warn(e);toast("האיחוד נכשל");}},"go");
    shAct(body,"אלה שני אנשים שונים",()=>{patch("soldiers/"+a.id,{notDup:(a.notDup||[]).concat([b.id])});patch("soldiers/"+b.id,{notDup:(b.notDup||[]).concat([a.id])});toast("סומן, לא נשאל שוב");},"ghost");
  }
  function openGear(r){
    const R=RUB[r],b=sheet("הגדרות · "+(R?R.n:"מסך ראשי"));
    if(r==="home"){
      const srch=stSearchBox(b);
      // every part of the settings is a closed card; tapping it opens it
      {const sum=()=>HIDEABLE.filter(([k])=>tileShown(k)).length+" מתוך "+HIDEABLE.length+" כרטיסיות",hsum=()=>(homeClassic?"ריבועים":"כרטיסי נתונים")+" · "+sum();
        const g=shGroup(b,"🏠 מסך ראשי",hsum()),B=g.body;
      {const w=el("div","hsseg"),pick=v=>{homeClassic=v;try{localStorage.setItem("mp-home",v?"classic":"data");}catch(_){}document.body.classList.toggle("hc",v);
          w.querySelectorAll("button").forEach((q,i)=>q.classList.toggle("on",(i===1)===v));renderTileData();try{renderBoard();}catch(_){}g.sub(hsum());};
        const opt=(t,sub,svg,v)=>{const q=el("button",(homeClassic===v)?"on":"");q.type="button";const ic=el("span");svgSet(ic,svg);q.append(ic.firstChild||ic,el("span",null,t),el("span","mini",sub));q.onclick=()=>pick(v);w.append(q);};
        B.append(el("div","rssub","איך נראה"));
        opt("כרטיסי נתונים","כל כרטיסייה לרוחב המסך, עם מספרים ופס",'<svg viewBox="0 0 64 48" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="3" width="56" height="19" rx="4"/><rect x="4" y="26" width="56" height="19" rx="4"/><path d="M10 15h44" stroke="var(--ok)" stroke-width="3"/><path d="M10 38h30" stroke="var(--warn)" stroke-width="3"/><path d="M40 38h14" stroke="var(--ok)" stroke-width="3"/></svg>',false);
        opt("ריבועים","שני ריבועים בשורה, כמו קודם",'<svg viewBox="0 0 64 48" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="3" width="26" height="19" rx="4"/><rect x="34" y="3" width="26" height="19" rx="4"/><rect x="4" y="26" width="26" height="19" rx="4"/><rect x="34" y="26" width="26" height="19" rx="4"/></svg>',true);
        B.append(w);}
        B.append(el("div","rssub","כרטיסיות שמופיעות"));
        HIDEABLE.forEach(([k,n,,c])=>shTog(B,n,"",tileShown(k),v=>{$(c).checked=v;$(c).onchange();alertsRefresh();g.sub(hsum());}));
        shTog(B,"סידור אוטומטי לפי חשיבות","מה שדורש טיפול עולה למעלה. גרירה של כרטיסייה מכבה את זה ושומרת את הסדר שלך",!tileManual(),v=>{
          if(previewing())PV.tileManual=!v;else prefWrite({tileManual:!v}).catch(e=>toast(errMsg(e)));
          if(v){applyTileOrder();}tdSig="";renderTileData();});
        B.append(el("div","rsnote","לשינוי הסדר: לחיצה ארוכה על כרטיסייה וגרירה למקום החדש."));}
      if(!LOCK_OFF)lockSettings(b);
      secSettings(b);
      navSettings(b);
      {const ks=Object.keys(RUB).filter(rubOn),sum=()=>{const m=ks.filter(muted).length,c=pnCfg(),ph=c.on&&pnSupported()&&Notification.permission==="granted";return (m?m+" מושתקות":"הכול פעיל")+" · בטלפון: "+(ph?"פועל":"כבוי");};
        const g=shGroup(b,"🔔 התראות",sum()),B=g.body;
        B.append(el("div","rssub","מה נספר על הפעמון"));
        B.append(el("div","rsnote","מה שמושתק עדיין מופיע כשפותחים את הפעמון בתוך הכרטיסייה."));
        ks.forEach(k=>shTog(B,RUB[k].n,"",!muted(k),v=>{setMuted(k,!v);alertsRefresh();g.sub(sum());}));
        try{pnSettings(B);}catch(e){console.warn(e);}
        if(stAndroid()){B.append(el("div","rssub","מסך הנעילה"));
          shTog(B,"סטטוס קבוע על מסך הנעילה","התראה אחת שקטה שמתעדכנת: מה עכשיו בלו\"ז, כמה בבסיס, ממתינים ומשימות. בלי צליל, מתחלפת במקום",stOn(),v=>{stSet(v).then(ok=>{if(ok)toast(v?"הסטטוס יופיע על מסך הנעילה":"הסטטוס כובה");});});}}
      {const FN={mil:"צבאי",clean:"נקי",plex:"קודם"},fsum=()=>"גופן "+FN[["mil","clean","plex"].find(k=>document.documentElement.classList.contains("f-"+k))||"mil"]+(showPk?' · פק"לים מוצגים':"");
        const g=shGroup(b,"🎨 תצוגה",fsum()),B=g.body;
      shTog(B,"טקסט דק יותר","כל הטקסט באפליקציה פחות מודגש. רק בטלפון הזה",(()=>{try{return localStorage.getItem("mp-thin")==="1";}catch(_){return false;}})(),v=>{try{localStorage.setItem("mp-thin",v?"1":"0");}catch(_){}document.documentElement.classList.toggle("thin",v);});
      {const F=window.__FONTS||{},cur=["mil","clean","plex"].find(k=>document.documentElement.classList.contains("f-"+k))||"mil";
        // load all three once so each button shows its own font
        Object.keys(F).forEach(k=>{if(document.getElementById("fontpv-"+k)||document.documentElement.classList.contains("f-"+k))return;const l=document.createElement("link");l.rel="stylesheet";l.id="fontpv-"+k;l.href="https://fonts.googleapis.com/css2?"+F[k]+"&display=swap";document.head.append(l);});
        const w=el("div","hsseg fontpick");w.style.gridTemplateColumns="1fr 1fr 1fr";
        B.append(el("div","rssub","גופן"));
        [["mil","צבאי","Secular One","Assistant"],["clean","נקי","Heebo","Heebo"],["plex","קודם","IBM Plex Sans Hebrew","IBM Plex Sans Hebrew"]].forEach(([k,n,f1,f2])=>{
          const q=el("button",k===cur?"on":"");q.type="button";const a=el("span","fs","חוד 14");a.style.fontFamily='"'+f1+'"';a.style.fontWeight="700";if(k==="mil")a.style.fontSize="30px";
          const t=el("span",null,n);t.style.fontFamily='"'+f2+'"';q.append(a,t);
          q.onclick=()=>{try{localStorage.setItem("mp-font",k);}catch(_){}const h=document.documentElement;["mil","clean","plex"].forEach(z=>h.classList.toggle("f-"+z,z===k));
            const l=document.getElementById("fontcss");if(l)l.href="https://fonts.googleapis.com/css2?"+F[k]+"&display=swap";
            w.querySelectorAll("button").forEach(z=>z.classList.toggle("on",z===q));renderTileData();g.sub(fsum());};
          w.append(q);});
        B.append(w);}
      {B.append(el("div","rssub","עובי הגופן"));const wr=el("div","fwrow"),r=document.createElement("input");r.type="range";r.min="-200";r.max="300";r.step="50";r.value=String(fwStep);r.setAttribute("aria-label","עובי הגופן");
        const out=el("span","fwout"),lab=v=>v===0?"רגיל":v<0?"דק יותר":"עבה יותר";const sm=el("span","fwa","א"),bg=el("span","fwa big","א");
        const set=()=>{const v=+r.value;out.textContent=lab(v)+(v?" ("+(v>0?"+":"")+v/50+")":"");};
        r.oninput=()=>{fwStep=+r.value;fwApply(fwStep);set();try{localStorage.setItem("mp-fw",String(fwStep));}catch(_){}};set();
        wr.append(sm,r,bg);B.append(wr,out);
        const rs=el("button","linkbtn","איפוס לרגיל");rs.type="button";rs.onclick=()=>{r.value="0";r.oninput();};out.append(" ",rs);}
      shTog(B,"עיצוב זכוכית","משטחים שקופים ומוארים בסגנון Liquid Glass של אפל. כיבוי מחזיר את העיצוב הקודם",document.documentElement.classList.contains("glass"),v=>{document.documentElement.classList.toggle("glass",v);try{localStorage.setItem("mp-glass2",v?"1":"0");}catch(_){}});
      shTog(B,'הצגת פק"לים','ליד כל חייל יופיע בקטן הפק"ל שלו (את הפק"ל קובעים בעריכת החייל או ב"מבנה וארגון לקרב")',showPk,v=>{showPk=v;try{localStorage.setItem("mp-showpk",v?"1":"0");}catch(_){}dataVer++;verS++;renderAllNow(true);});
        shTog(B,"רטט בסימון סוויץ'","",$("setHaptic").checked,v=>{$("setHaptic").checked=v;$("setHaptic").onchange();});}
      {const g=shGroup(b,"🧰 כלים ועזרה","מדריך · שחזור נתונים"),B=g.body;
        shAct(B,"👆 מדריך אינטראקטיבי: מראה איפה ללחוץ",()=>{closeSheet();setTimeout(openTours,250);});
        shAct(B,"📖 מדריך למשתמש: מה כל דבר עושה",()=>window.open("guide.html","_blank"));
        shAct(B,"↺ שחזור נתונים שנמחקו",bkOpenUI);}
      {const n=isAdmin?fbList.filter(x=>!x.read).length:0,g=shGroup(b,"💬 משוב","כתיבת הערה על האפליקציה"+(n?" · "+n+" חדשים":"")),B=g.body;
        shAct(B,"💬 שליחת משוב או הערה על האפליקציה",openFeedback);
        if(isAdmin)shAct(B,"📥 משובים שהתקבלו ("+fbList.length+(n?", "+n+" חדשים":"")+")",openFbInbox);}
      if(realAdmin){const g=shGroup(b,"🛠 מפתח","גרסה "+APP_VER+" · נתוני שימוש · לראות את האפליקציה בתור תפקיד אחר"),B=g.body;
        {const vr=el("div","verrow");vr.append(el("span",null,"גרסה בטלפון: "),el("b",null,APP_VER||"לא ידועה"));const st=el("span","mini"," · בודק…");vr.append(st);B.append(vr);
          latestVer().then(v=>{if(!v){st.textContent="";return;}if(v===APP_VER){st.textContent=" · מעודכנת";st.className="mini ok";}else{st.textContent=" · יש גרסה חדשה "+v+". סגור ופתח את האפליקציה";st.className="mini warn";}});}shAct(B,"🔎 חיפוש חייל או מפקד בכל המסגרות",()=>{closeSheet();setTimeout(openDevSearch,250);});shAct(B,"📣 התראה למסגרת",()=>{closeSheet();setTimeout(nudgeCompose,250);});shAct(B,"👥 מי יכול להיכנס (בדיקת גישה)",()=>{closeSheet();setTimeout(openAccess,200);});shAct(B,"📱 מי הוסיף למסך הבית",()=>{closeSheet();setTimeout(openInstalled,200);});shAct(B,"🧪 הדמיית כניסה ראשונה של מפקד",()=>{closeSheet();setTimeout(demoFirstRun,200);});shAct(B,"📊 נתוני שימוש באפליקציה",()=>{closeSheet();location.hash="stats";});{let up=false;try{up=asUser&&localStorage.getItem("mp-asuser-unit")!==localStorage.getItem("mp-asuser-base");}catch(_){}
          {const r=asUser&&pvRole();const row=el("button","pvrow");row.type="button";
            row.append(el("span",null,"אני רוצה לראות את האפליקציה בתור:"),el("b",null,r?r[1]:asUser?(up?'מ"פ':'מ"כ'):"אני"),el("i",null,"›"));row.onclick=openPvPick;B.append(row);}
          shTog(B,"🍎 מראה בסגנון Apple",'לפי הנחיות העיצוב של Apple: רקע אפור עם כרטיסים לבנים, גופן המערכת, טקסט 17, כחול כצבע הדגשה, סרגל תחתון שקוף. אפשר להגדיל בצביטה. רק לך, רק בטלפון הזה',(()=>{try{return localStorage.getItem("mp-apple")==="1";}catch(_){return false;}})(),v=>{try{localStorage.setItem("mp-apple",v?"1":"0");if(v)localStorage.setItem("mp-dial","0");}catch(_){}fastClear();location.reload();});
          shTog(B,"📈 מצב חוגה","כל האפליקציה בסגנון לוח הבקרה מהסרטון: רקע שחור, צבע הדגשה אחד, חוגות ופסים של שנתות, ותנועה שמאטה לקראת הסוף. רק לך, רק בטלפון הזה",dialOn(),v=>{try{localStorage.setItem("mp-dial",v?"1":"0");}catch(_){}fastClear();location.reload();});
          if(dialOn()){const row=el("div","dacc-row"),cur=document.documentElement.getAttribute("data-dacc")||"red";
            [["red","#e5484d","אדום"],["amber","#f5a524","ענבר"],["green","#46a758","ירוק"],["blue","#4c9aff","כחול"],["violet","#9d6bff","סגול"],["white","#e8e8e8","לבן"]].forEach(([k,c,n])=>{
              const bt=el("button");bt.type="button";bt.style.background=c;bt.setAttribute("aria-label","צבע הדגשה: "+n);bt.setAttribute("aria-pressed",k===cur?"true":"false");
              bt.onclick=()=>{document.documentElement.setAttribute("data-dacc",k);try{localStorage.setItem("mp-dial-acc",k);}catch(_){}row.querySelectorAll("button").forEach(x=>x.setAttribute("aria-pressed",x===bt?"true":"false"));};row.append(bt);});
            B.append(el("div","mini","צבע ההדגשה במצב חוגה"),row);}}
}
      stSearchIndex(b,srch);
      return;}
    if(r==="absent"){loadCfg();renderCfg();showErr("abCfgErr","");shSec(b,"סוגי היעדרות ותורנות");moveIn(b,$("abCfg"));}
    if(r==="sched"){shSec(b,"לוח שנה");moveIn(b,$("scSet"));syncCalSet();}
    if(r==="attend"){shSec(b,"פעולות");
      shAct(b,"+ הוספת חייל",()=>{location.hash="soldiers";setTimeout(()=>$("openS").click(),80);});
      shAct(b,"📄 ייבוא חיילים מ-PDF, אקסל או פתק",()=>{location.hash="soldiers";setTimeout(()=>$("openImp").click(),80);});
      shAct(b,"👥 ניהול חיילים, בחירה ומחיקה",goHash("soldiers"));
      shAct(b,"🔗 קישור לחיילים: מילוי פרטים אישיים",()=>{closeSheet();setTimeout(()=>openSoldierLink("info"),250);});}
    if(r==="verify"){shSec(b,"פעולות");
      shAct(b,'+ הוספת אמל"ח',()=>{location.hash="weapons";setTimeout(()=>{closeCard();openW(null);$("wType").focus();},60);});
      shAct(b,"📄 ייבוא מ-PDF או אקסל",()=>{location.hash="soldiers";setTimeout(()=>$("openImp").click(),80);});
      shAct(b,'🗂 ניהול אמל"ח',goHash("weapons"));
      shAct(b,'📋 דו"ח צל"מ',goHash("zreport"));
      {// דוח צ in WhatsApp: words or ✅ / ❌, for the unit on screen
        const cv=curView();let u=cv&&cv!=="*"?unitById(cv):null;if(!u)u=me&&me.unitId&&unitById(me.unitId);
        shSec(b,'דוח צ ודו"ח 1 בוואטסאפ'+(u?" · "+lvText(LV[u.depth-1],u.path[LV[u.depth-1]],u.path):""));
        const cur=zStyleFor(u&&u.path),row=el("div","zstyle");
        [["emoji","✅ / ❌","משה - 4518922 ✅"],["text","במילים","משה - 4518922. עליו / נמצא"]].forEach(([k,t,ex])=>{
          const o=el("button","zopt"+(cur===k?" on":""));o.type="button";o.setAttribute("aria-pressed",String(cur===k));o.append(el("b",null,t),el("span","mini ltrx",ex));
          o.onclick=async()=>{row.querySelectorAll(".zopt").forEach(x=>{x.classList.toggle("on",x===o);x.setAttribute("aria-pressed",String(x===o));});
            let ok=false;if(u&&mgr()){try{await fs.doc("units/"+u.id).update({zStyle:k});u.zStyle=k;ok=true;}catch(e){console.warn(e);}}
            if(!ok){try{localStorage.setItem("zStyle",k);}catch(_){}}
            toast(ok?"נשמר לכל "+lvText(LV[u.depth-1],u.path[LV[u.depth-1]],u.path):"נשמר בטלפון הזה");};
          row.append(o);});
        b.append(row);
      }}
    const sec=ALL.find(i=>!$(i).hidden),wa=sec&&[...$(sec).querySelectorAll(".bar .pencil.wa")].find(x=>x.offsetParent);
    shSec(b,"כללי");
    if(wa)shAct(b,"שליחה בוואטסאפ",()=>wa.click(),"wa");
    if(R.hide){const h=HIDEABLE.find(x=>x[0]===R.hide);shTog(b,"מופיע במסך הראשי","",tileShown(R.hide),v=>{const c=$(h[3]);c.checked=v;c.onchange();alertsRefresh();});}
    shTog(b,"התראות","מספר על הפעמון ועל הכרטיסייה",!muted(r),v=>{setMuted(r,!v);alertsRefresh();});
    shAct(b,"📖 מדריך: איך עובדים עם "+(R?R.n:"המסך הזה"),()=>window.open("guide.html#rubrics","_blank"),"ghost");
  }
  function openBell(r){
    const R=RUB[r],home=r==="home",b=sheet(home?"התראות":"התראות · "+R.n);
    const keys=home?Object.keys(RUB).filter(k=>rubOn(k)&&!muted(k)&&(ALR[k]||[]).length):[r];
    const row=a=>{const x=el("button","rsal "+a.lvl);x.type="button";const tx=el("span","rstx");tx.append(el("b",null,a.t));if(a.s)tx.append(el("span","mini",a.s));
      x.append(el("span","rsdot"),tx,el("span","rsgo","›"));x.onclick=()=>{closeSheet();a.go();};return x;};
    let any=false;
    keys.forEach(k=>{const L=ALR[k]||[];if(!L.length)return;any=true;
      if(home){const hd=el("button","rsgrp");hd.type="button";hd.append(el("b",null,RUB[k].n),el("span","rscnt",L.length),el("span","rsgo","›"));hd.onclick=()=>{closeSheet();location.hash=RUB[k].go;};b.append(hd);}
      (home?L.slice(0,3):L).forEach(a=>b.append(row(a)));
      if(home&&L.length>3){const m=el("button","rsmore","ועוד "+(L.length-3)+" ›");m.type="button";m.onclick=()=>{closeSheet();location.hash=RUB[k].go;};b.append(m);}
    });
    if(!any){const e=el("div","rsempty");e.append(el("div","rsok","✓"),el("b",null,"אין כרגע מה לטפל"),el("span","mini","כשמשהו ידרוש תשומת לב, הוא יופיע כאן"));b.append(e);}
    if(!home&&muted(r)&&any)b.prepend(el("div","rsnote","ההתראות כאן מושתקות, הן לא נספרות על הפעמון ועל הכרטיסייה. אפשר להחזיר בהגדרות ⚙︎"));
    if(r==="verify")shAct(b,'למסך התראות האמל"ח',()=>{faultOnly=false;freeOnly=false;$("fFault").setAttribute("aria-pressed","false");location.hash="alerts";},"ghost");
  }

  // every screen gets the same corner: [its own actions] [🔔] [⚙︎]
  ["vfBell","vfGear","atGear","scSetBtn","abCfgBtn"].forEach(id=>{const b=$(id);if(b)b.hidden=true;});
  document.querySelectorAll("section .bar").forEach(bar=>{
    const sec=bar.closest("section");if(!sec||["v-setup","v-soldier","v-units"].includes(sec.id))return;
    const tools=el("div","bartools");[...bar.querySelectorAll(":scope>.pencil")].forEach(p=>tools.append(p));
    const bell=el("button","pencil bell rbell");bell.type="button";bell.setAttribute("aria-label","התראות");bell.innerHTML=BELL_SVG;const n=el("span","belln");n.hidden=true;bell.append(n);
    bell.onclick=()=>openBell(secRub(sec.id));
    const gear=el("button","pencil rgear");gear.type="button";gear.setAttribute("aria-label","הגדרות");gear.innerHTML=GEAR_SVG;gear.onclick=()=>openGear(secRub(sec.id));
    tools.append(bell,gear);bar.append(tools);
  });
  // a word under every icon button, so nobody has to guess what it does
  function iconWords(){
    const W=b=>b.classList.contains("obhelp")?"עזרה":b.classList.contains("bell")?"התראות":b.classList.contains("wa")?"וואטסאפ":b.classList.contains("rgear")||b.classList.contains("homegear")?"הגדרות":
      b.id==="obImg"?"תמונה":b.id==="dEdit"?"עריכה":b.id==="editS"||b.id==="editW"?"בחירה":"";
    document.querySelectorAll(".bartools .pencil,.hometools .pencil,.sh .pencil,#dEdit").forEach(b=>{if(b.querySelector(".plab"))return;const w=W(b);if(!w)return;b.append(el("span","plab",w));b.classList.add("haslab");});
  }
  {// home: the bell next to the gear, the gear opens the same sheet
    const hb=el("button","pencil bell homebell");hb.type="button";hb.id="homeBell";hb.setAttribute("aria-label","כל ההתראות");hb.innerHTML=BELL_SVG;
    const n=el("span","belln");n.id="homeBellN";n.hidden=true;hb.append(n);hb.onclick=()=>openBell("home");
    // "?": the getting-started steps, tucked away; a small dot while there's still a step to do
    const qb=el("button","pencil obhelp");qb.type="button";qb.id="obHelp";qb.hidden=true;qb.setAttribute("aria-label","איך מתחילים");
    qb.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10.3"/><path d="M9.2 9.2a2.9 2.9 0 0 1 5.6 1c0 1.9-2.8 2.5-2.8 4.2"/><path d="M12 17.8h.01" stroke-width="2.6"/></svg>';qb.append(el("i","obdot"));
    qb.onclick=()=>{const b=sheet("איך מתחילים");moveIn(b,$("onboard"));};
    const w=el("div","hometools");$("setBtn").before(w);w.append(qb,hb,$("setBtn"));$("setBtn").onclick=()=>openGear("home");
    $("heroTools").append(w);
    {const hd=document.querySelector("#v-home header.top");if(hd){hd.classList.add("acct");$("v-home").append(hd);}}
  }
  iconWords();




  function openPvPick(){const b=sheet("לראות את האפליקציה בתור");const cur=asUser?(pvRole()||[""])[0]:"me";
    b.append(el("div","rsnote","רק בטלפון הזה. האפליקציה נראית בדיוק כמו אצל מי שבתפקיד, בלי הרשאות מפתח. "+'תפקידי פלוגה (רס"פ, סמ"פ, מ"פ) רואים את כל המחלקות של הפלוגה.'));
    const L=el("div","pvlist");const opt=(k,t,sub,fn)=>{const o=el("button","pvopt"+(cur===k?" on":""));o.type="button";o.append(el("b",null,t),el("span",null,sub));o.onclick=()=>{closeSheet();fn();};L.append(o);};
    opt("me","אני","מפתח, עם כל ההרשאות",()=>{if(asUser)setAsUser(false);});
    PV_ROLES.forEach(([k,t,lvl])=>opt(k,t,lvl==="bn"?"רמת גדוד":lvl==="up"?"רמת פלוגה":"רמת מחלקה",()=>setAsUser(true,lvl,k)));
    b.append(L);}
  function asUserBanner(){let b=$("asUserBar");
    document.body.classList.toggle("asuser-on",previewing());
    if(!previewing()){if(b)b.remove();return;}
    if(!b){b=el("div","asuser");b.id="asUserBar";document.body.append(b);}
    const ROLE={1:'מח"ט',2:'מג"ד',3:'מ"פ',4:'מ"מ',5:'מ"כ'};
    b.textContent="";{const sp=el("span"),pu=unitById(pvUnitId()),base=unitById(pvBase()),isUp=!!(pu&&base&&pu.depth<base.depth);
      const eye=icon("eye","aseye");eye.setAttribute("aria-label","כיווץ / פתיחה");sp.append(eye,"כך רואה "+((pvRole()||[])[1]||(pu?ROLE[pu.depth]||"מפקד":"מפקד"))+" ב"+(pu?lvText(LV[pu.depth-1],pu.path[LV[pu.depth-1]],pu.path):"מסגרת שלו"));b.append(sp);
      {const sw=el("button","assw","החלפה");sw.type="button";sw.onclick=openPvPick;b.append(sw);}
      const x=el("button",null,"יציאה");x.type="button";x.onclick=()=>setAsUser(false);b.append(x);
      const g=el("span","asgrip");g.innerHTML='<svg viewBox="0 0 10 16" fill="currentColor"><circle cx="2.5" cy="3" r="1.4"/><circle cx="7.5" cy="3" r="1.4"/><circle cx="2.5" cy="8" r="1.4"/><circle cx="7.5" cy="8" r="1.4"/><circle cx="2.5" cy="13" r="1.4"/><circle cx="7.5" cy="13" r="1.4"/></svg>';b.prepend(g);}
    {let m=false;try{m=localStorage.getItem("mp-asuser-min")==="1";}catch(_){}b.classList.toggle("min",m);}
    asUserDrag(b);}
  // the banner floats over the page (nothing moves under it) and can be dragged anywhere; the spot is remembered
  function asUserDrag(b){
    const put=(x,y)=>{const r=b.getBoundingClientRect(),W=innerWidth,H=innerHeight;x=Math.max(4,Math.min(W-r.width-4,x));y=Math.max(4,Math.min(H-r.height-4,y));
      b.classList.add("moved");b.style.left=x+"px";b.style.top=y+"px";return [x,y];};
    if(!b.__pos){b.__pos=1;try{const p=JSON.parse(localStorage.getItem("mp-asuser-pos")||"null");if(p)requestAnimationFrame(()=>put(p[0]*innerWidth,p[1]*innerHeight));}catch(_){}}
    if(b.__drag)return;b.__drag=1;
    let st=null;
    b.addEventListener("pointerdown",e=>{if(e.target.closest("button"))return;const r=b.getBoundingClientRect();st={dx:e.clientX-r.left,dy:e.clientY-r.top,id:e.pointerId,mv:false,x0:e.clientX,y0:e.clientY,eye:!!e.target.closest(".aseye")||b.classList.contains("min")};try{b.setPointerCapture(e.pointerId);}catch(_){}});
    b.addEventListener("pointermove",e=>{if(!st||e.pointerId!==st.id)return;if(!st.mv&&Math.hypot(e.clientX-st.x0,e.clientY-st.y0)<6)return;st.mv=true;b.classList.add("dragging");st.p=put(e.clientX-st.dx,e.clientY-st.dy);e.preventDefault();});
    const end=e=>{if(!st)return;b.classList.remove("dragging");
      // a tap on the eye (or on the small circle) folds the banner into a circle and back
      if(!st.mv&&st.eye&&e.type==="pointerup"){const m=!b.classList.contains("min");b.classList.toggle("min",m);try{localStorage.setItem("mp-asuser-min",m?"1":"0");}catch(_){}
        if(b.classList.contains("moved")){const r=b.getBoundingClientRect();b.style.left=Math.max(4,Math.min(innerWidth-r.width-4,r.left))+"px";}}if(st.mv&&st.p)try{localStorage.setItem("mp-asuser-pos",JSON.stringify([st.p[0]/innerWidth,st.p[1]/innerHeight]));}catch(_){}st=null;};
    b.addEventListener("pointerup",end);b.addEventListener("pointercancel",end);}

  /* ---------- usage: each commander's phone counts its own opens, screens and hours (one small record per user per day) ---------- */
  const US={opens:0,views:{},hours:{},t:null,hid:0};
  const usDev=()=>{const u=navigator.userAgent;return /iPhone|iPad|iPod/.test(u)?"ios":/Android/.test(u)?"android":"desktop";};
  const usPwa=()=>matchMedia("(display-mode: standalone)").matches||navigator.standalone===true;
  function usNote(k,screen){
    if(realAdmin||!uid||!me)return;
    const hh=String(new Date().getHours()).padStart(2,"0");
    if(k==="open"){US.opens++;US.hours[hh]=(US.hours[hh]||0)+1;}
    if(screen)US.views[screen]=(US.views[screen]||0)+1;
    if(!US.t)US.t=setTimeout(usFlush,20000);
  }
  function usFlush(){
    if(US.t){clearTimeout(US.t);US.t=null;}
    if(!fs||!uid||!me||realAdmin)return;
    if(!US.opens&&!Object.keys(US.views).length)return;
    const inc=n=>firebase.firestore.FieldValue.increment(n),day=todayKey();
    const d={uid,day,name:me.name||"",unitId:me.unitId||"",dev:usDev(),pwa:usPwa(),last:Date.now()};
    if(US.opens)d.opens=inc(US.opens);
    const v={};Object.entries(US.views).forEach(([k,n])=>v[k]=inc(n));if(Object.keys(v).length)d.views=v;
    const h={};Object.entries(US.hours).forEach(([k,n])=>h[k]=inc(n));if(Object.keys(h).length)d.hours=h;
    US.opens=0;US.views={};US.hours={};
    fs.doc("usage/"+uid+"_"+day).set(d,{merge:true}).catch(e=>console.warn("usage",e&&e.code));
  }
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden){US.hid=Date.now();usFlush();}
    else if(US.hid&&Date.now()-US.hid>30*60*1000)usNote("open");});
  addEventListener("hashchange",()=>{const k=(location.hash.replace("#","")||"home").split("-")[0];usNote("view",k);});

  /* ---------- developer dashboard: who uses the app, how much, when and for what ---------- */
  let stDays=30,stUsage=null,stUsageErr="",stLoading=false;
  const ST_RUB={inc:"מענים",abs:"היעדרויות",unit:'לו"ז',fit:"כושר",train:"כושר",list:"רשימות",wear:"בלאי",med:"רפואה",pun:"מענים",task:"משימות",guard:'שבצ"ק',goal:"הישגים נדרשים",nmr:'נמ"ר',veh:"רכב",tank:"טנק"};
  const ST_SCR={home:"מסך ראשי",attend:"חיילים",soldier:"דף חייל",soldiers:"ניהול חיילים",verify:'אמל"ח',weapons:'ניהול אמל"ח',reqs:'בקש"צים',med:"רפואה",sched:'לו"ז',absent:"היעדרויות",wear:"בלאי",gaps:"פערים",fit:"כושר",fitp:"כרטיס כושר",pun:"מענים",tash:'ת"ש',tasks:"משימות",guard:'שבצ"ק',goals:"הישגים נדרשים",goal:"הישגים נדרשים",nmr:'נמ"ר',veh:"רכב",tank:"טנק",orbat:"מבנה וארגון",zreport:'דו"ח צל"מ',units:"מסגרות",mine:'הצל"מ שלי',alerts:"התראות"};
  $("stRange").querySelectorAll("button").forEach(b=>b.onclick=()=>{stDays=+b.dataset.d;$("stRange").querySelectorAll("button").forEach(x=>x.classList.toggle("on",x===b));renderStats();});
  $("stRefresh").onclick=()=>{stSync(true);renderStats(true);};
  /* The usage and action log used to be downloaded whole (thousands of entries) on every opening, so the screen sat on
     zeros. Now the last copy is kept on the phone and shown at once, and only what is new since then is fetched. */
  let stCache=null,stSyncAt=0;
  try{localStorage.removeItem("mp-stcache-v1");}catch(_){}
  function stCacheGet(){if(stCache)return stCache;try{stCache=JSON.parse(localStorage.getItem("mp-stcache-v2")||"null");}catch(_){}
    if(!stCache||stCache.uid!==uid)stCache={uid,usage:[],log:[],uAt:0,lAt:0};return stCache;}
  function stCacheSave(){try{const lim95=Date.now()-95*864e5,from=key(addD(new Date(),-95));const c=stCacheGet();
      c.usage=c.usage.filter(u=>u.day>=from);c.log=c.log.filter(e=>e.at>=lim95);localStorage.setItem("mp-stcache-v2",JSON.stringify(c));}catch(_){}}
  function stSync(force){if(!force&&Date.now()-stSyncAt<60000)return;stSyncAt=Date.now();stLoad(true);stLoadLog(true);}
  async function stLoad(again){
    if((stUsage&&!again)||stLoading)return;stLoading=true;const c=stCacheGet();
    if(!stUsage&&c.uAt){stUsage=c.usage.slice();if(!$("v-stats").hidden)renderStats();}
    $("v-stats").classList.add("stsync");
    try{if(!fs)await fsReady;
      // a day's usage entry keeps growing during that day: refetch the last two days, the rest is settled
      const from=c.uAt?key(addD(new Date(),-2)):key(addD(new Date(),-95));
      const q=await fs.collection("usage").where("day",">=",from).get();
      const fresh=q.docs.map(d=>Object.assign({_id:d.id},d.data()));const ids=new Set(fresh.map(x=>x._id));
      c.usage=c.usage.filter(u=>!(u.day>=from)&&!ids.has(u._id)).concat(fresh);c.uAt=Date.now();stCacheSave();
      stUsage=c.usage.slice();stUsageErr="";}
    catch(e){console.warn("usage read",e);if(!stUsage)stUsage=[];stUsageErr=e&&e.code||"err";}
    stLoading=false;stSyncDone();if(!$("v-stats").hidden)renderStats();
  }
  function stSyncDone(){if(!stLoading&&!stLogLoading)$("v-stats").classList.remove("stsync");}
  // tiny SVG charts (no library): one series each, a readout line answers taps
  function stCard(title,sub){const c=el("div","stcard");const h=el("div","sth");h.append(el("b",null,title));if(sub)h.append(el("span",null,sub));c.append(h);$("stBody").append(c);return c;}
  function stRead(c){let r=c.querySelector(".stread");if(!r){r=el("div","stread");c.append(r);}return r;}
  const NS="http://www.w3.org/2000/svg",svE=(t,a)=>{const e=document.createElementNS(NS,t);for(const k in a)e.setAttribute(k,a[k]);return e;};
  const dLab=k=>{const d=parseKey(k);return d.getDate()+"."+(d.getMonth()+1);};
  function stSeries(c,days,vals,kind,unit){
    const W=340,H=150,pl=28,pr=6,pt=10,pb=22,n=vals.length,max=Math.max(1,...vals),nice=max<=4?4:Math.ceil(max/4)*4;
    const x=i=>pl+(n===1?(W-pl-pr):(W-pl-pr)*i/(n-1)),y=v=>pt+(H-pt-pb)*(1-v/nice);
    const g=svE("svg",{viewBox:`0 0 ${W} ${H}`,class:"stsvg",role:"img"});
    for(let k=0;k<=4;k++){const v=nice*k/4,yy=y(v);g.append(svE("line",{x1:pl,x2:W-pr,y1:yy,y2:yy,class:"stgrid"}));const t=svE("text",{x:pl-6,y:yy+3.5,class:"stax","text-anchor":"end"});t.textContent=String(Math.round(v));g.append(t);}
    const step=Math.max(1,Math.round(n/6));days.forEach((d,i)=>{if(i%step&&i!==n-1)return;const t=svE("text",{x:kind==="bar"?pl+(W-pl-pr)*(i+.5)/n:x(i),y:H-6,class:"stax","text-anchor":i===n-1?"end":i===0&&kind!=="bar"?"start":"middle"});t.textContent=dLab(d);g.append(t);});
    const rd=stRead(c),say=i=>{rd.textContent=dLab(days[i])+": "+vals[i]+" "+unit;};
    if(kind==="bar"){const bw=Math.max(2,(W-pl-pr)/n-2),bx=i=>pl+(W-pl-pr)*(i+.5)/n;
      vals.forEach((v,i)=>{const h0=y(0)-y(v),r=svE("rect",{x:bx(i)-bw/2,y:y(v),width:bw,height:Math.max(v?2:0,h0),rx:Math.min(3,bw/2),class:"stbar"});
        const hit=svE("rect",{x:bx(i)-(W-pl-pr)/n/2,y:pt,width:(W-pl-pr)/n,height:H-pt-pb,fill:"transparent"});hit.onclick=hit.onmouseenter=()=>{say(i);g.querySelectorAll(".stbar.on").forEach(z=>z.classList.remove("on"));r.classList.add("on");};
        const tt=svE("title",{});tt.textContent=dLab(days[i])+": "+v;hit.append(tt);g.append(r,hit);});}
    else{const pts=vals.map((v,i)=>x(i)+","+y(v)).join(" ");
      g.append(svE("polygon",{points:x(0)+","+y(0)+" "+pts+" "+x(n-1)+","+y(0),class:"starea"}),svE("polyline",{points:pts,class:"stline"}));
      const dot=svE("circle",{r:4.5,class:"stdot",cx:-20,cy:-20});const vl=svE("line",{class:"stvl",x1:-20,x2:-20,y1:pt,y2:H-pb});g.append(vl,dot);
      const ov=svE("rect",{x:pl,y:pt,width:W-pl-pr,height:H-pt-pb,fill:"transparent"});
      const pick=e=>{const r=g.getBoundingClientRect(),px=(e.clientX-r.left)/r.width*W;let bi=0,bd=1e9;vals.forEach((v,i)=>{const d=Math.abs(x(i)-px);if(d<bd){bd=d;bi=i;}});
        dot.setAttribute("cx",x(bi));dot.setAttribute("cy",y(vals[bi]));vl.setAttribute("x1",x(bi));vl.setAttribute("x2",x(bi));say(bi);};
      ov.addEventListener("pointermove",pick);ov.addEventListener("pointerdown",pick);g.append(ov);
      {const i=n-1;dot.setAttribute("cx",x(i));dot.setAttribute("cy",y(vals[i]));}}
    c.append(g);say(n-1);
  }
  function stBars(c,rows,unit){// rows: [[label,value]] sorted
    const max=Math.max(1,...rows.map(r=>r[1])),w=el("div","sthb");
    rows.forEach(([l,v])=>{const r=el("div","sthr");const b=el("span","sthbar");b.style.width=Math.max(2,v/max*100)+"%";
      const t=el("div","sthl");t.append(el("span",null,l),el("b",null,String(v)));const tr=el("div","sthtrack");tr.append(b);r.append(t,tr);r.title=l+": "+v+" "+unit;w.append(r);});
    if(!rows.length)w.append(el("div","mini","אין נתונים בתקופה הזו."));c.append(w);
  }
  function stShare(c,parts){// [[label,value,colorVar]]
    const tot=parts.reduce((a,p)=>a+p[1],0);if(!tot){c.append(el("div","mini","אין נתונים."));return;}
    const st=el("div","stshare");parts.forEach(([l,v,col])=>{if(!v)return;const s=el("span");s.style.flex=String(v);s.style.background=col;s.title=l+": "+v;st.append(s);});
    const lg=el("div","stleg");parts.forEach(([l,v,col])=>{const x=el("span");const i=el("i");i.style.background=col;x.append(i,l+" ",el("b",null,Math.round(v/tot*100)+"%"),el("span","mini"," ("+v+")"));lg.append(x);});
    c.append(st,lg);
  }
  function stHeat(c,M,unit){// M[dow][hour]
    const max=Math.max(1,...M.flat()),w=el("div","stheat");const DN=["א","ב","ג","ד","ה","ו","ש"];
    w.append(el("span"));for(let h=0;h<24;h++)w.append(el("span","sthh",h%3?"":String(h)));
    const rd=stRead(c);
    for(let d=0;d<7;d++){w.append(el("span","sthd",DN[d]));for(let h=0;h<24;h++){const v=M[d][h],x=el("span","sthc");
      x.style.background=v?"color-mix(in srgb,var(--c1) "+Math.round(18+82*v/max)+"%,var(--surface-2))":"var(--surface-2)";
      x.title="יום "+DN[d]+"' "+h+":00 · "+v+" "+unit;x.onclick=()=>{rd.textContent="יום "+DN[d]+"' בין "+h+":00 ל־"+(h+1)+":00: "+v+" "+unit;};w.append(x);}}
    c.append(w);rd.textContent="לחצו על משבצת כדי לראות את המספר";
  }
  const ago=t=>{if(!t)return "אף פעם";const m=Math.round((Date.now()-t)/60000);if(m<2)return "עכשיו";if(m<60)return "לפני "+m+" דק'";const h=Math.round(m/60);if(h<24)return "לפני "+h+" שע'";const d=Math.round(h/24);return d===1?"אתמול":"לפני "+d+" ימים";};
  /* ---------- home map: where soldiers and commanders live ----------
     Addresses never leave the phone: each address is matched against this built-in list of Israeli localities
     (approximate town-centre coordinates), so the map shows one dot per town, not the exact house.
     Only the map pictures (tiles) come from OpenStreetMap, and they carry no soldier data. */
  const GEO_RAW="קריית שמונה|קרית שמונה:33.207,35.570;מטולה:33.277,35.578;צפת:32.965,35.496;ראש פינה:32.969,35.543;חצור הגלילית|חצור:32.983,35.545;טבריה:32.795,35.531;נהריה:33.006,35.098;עכו:32.927,35.082;כרמיאל:32.914,35.296;מעלות תרשיחא|מעלות:33.016,35.272;שלומי:33.075,35.145;קצרין:32.990,35.690;חספין:32.849,35.790;בית שאן:32.497,35.497;עפולה:32.607,35.289;נצרת:32.699,35.303;נוף הגליל|נצרת עילית:32.708,35.323;מגדל העמק:32.676,35.240;יקנעם עילית|יקנעם:32.659,35.110;טירת כרמל:32.760,34.971;חיפה:32.794,34.990;קריית אתא|קרית אתא:32.809,35.106;קריית ביאליק|קרית ביאליק:32.833,35.085;קריית מוצקין|קרית מוצקין:32.837,35.077;קריית ים|קרית ים:32.850,35.067;נשר:32.766,35.044;זכרון יעקב:32.571,34.952;בנימינה|בנימינה גבעת עדה|גבעת עדה:32.522,34.945;פרדס חנה|פרדס חנה כרכור|כרכור:32.475,34.970;חדרה:32.434,34.919;אור עקיבא:32.508,34.920;קיסריה:32.500,34.900;עתלית:32.689,34.940;חריש:32.461,35.044;שפרעם:32.806,35.170;סחנין:32.864,35.297;טמרה:32.853,35.199;אום אל פחם:32.519,35.153;באקה אל גרביה|באקה:32.418,35.042;כפר קרע:32.505,35.054;ערערה:32.496,35.093;עראבה:32.851,35.336;מגאר:32.889,35.407;בית גן:32.965,35.381;פקיעין:32.976,35.330;מגד אל כרום:32.920,35.250;דלית אל כרמל:32.693,35.049;עוספיא:32.720,35.066;רמת ישי:32.704,35.169;קריית טבעון|קרית טבעון:32.722,35.128;יבנאל:32.706,35.506;כפר תבור:32.688,35.420;כפר ורדים:32.996,35.262;מגדל:32.838,35.505;"+
    "נתניה:32.321,34.853;אבן יהודה:32.270,34.888;קדימה צורן|קדימה:32.280,34.918;תל מונד:32.255,34.917;כפר יונה:32.316,34.935;פרדסיה:32.305,34.909;אליכין:32.408,34.925;כפר ויתקין:32.381,34.875;טייבה:32.266,35.009;טירה:32.234,34.950;קלנסווה:32.285,34.982;כפר סבא:32.178,34.907;רעננה:32.184,34.871;הוד השרון:32.150,34.890;הרצליה:32.166,34.844;כפר שמריהו:32.185,34.820;רמת השרון:32.146,34.839;כוכב יאיר|צור יגאל:32.223,34.993;פתח תקווה|פתח תקוה:32.087,34.887;ראש העין:32.096,34.957;אלעד:32.052,34.951;כפר קאסם:32.114,34.976;בני ברק:32.084,34.834;רמת גן:32.068,34.824;גבעתיים:32.072,34.812;תל אביב|תל אביב יפו|תא:32.080,34.780;יפו:32.050,34.755;חולון:32.011,34.774;בת ים:32.017,34.750;אזור:32.025,34.802;אור יהודה:32.029,34.856;יהוד|יהוד מונוסון:32.033,34.887;סביון:32.048,34.878;גבעת שמואל:32.077,34.849;קריית אונו|קרית אונו:32.063,34.855;גני תקווה|גני תקוה:32.063,34.873;שוהם:31.998,34.946;לוד:31.952,34.895;רמלה:31.929,34.866;כפר חבד:31.990,34.852;בית דגן:32.002,34.830;מודיעין|מודיעין מכבים רעות|מכבים|רעות:31.898,35.010;מודיעין עילית|קריית ספר|קרית ספר:31.932,35.043;חשמונאים:31.931,35.022;כפר האורנים:31.912,35.042;ראשון לציון|ראשלצ:31.964,34.804;נס ציונה:31.930,34.798;רחובות:31.894,34.811;יבנה:31.877,34.739;באר יעקב:31.940,34.836;גבעת ברנר:31.865,34.803;קריית עקרון|קרית עקרון:31.860,34.822;מזכרת בתיה:31.853,34.840;גדרה:31.813,34.777;גן יבנה:31.787,34.706;"+
    "אשדוד:31.804,34.655;קריית מלאכי|קרית מלאכי:31.730,34.745;אשקלון:31.668,34.574;קריית גת|קרית גת:31.610,34.764;שדרות:31.525,34.596;נתיבות:31.421,34.588;אופקים:31.314,34.620;רהט:31.393,34.754;באר שבע|בש:31.252,34.791;עומר:31.264,34.849;להבים:31.371,34.815;מיתר:31.326,34.937;ערד:31.258,35.213;דימונה:31.069,35.032;ירוחם:30.988,34.931;שדה בוקר:30.874,34.794;מצפה רמון:30.610,34.801;אילת:29.558,34.948;"+
    "ירושלים|י-ם:31.778,35.215;בית שמש:31.746,34.988;צור הדסה:31.719,35.097;מבשרת ציון|מבשרת:31.802,35.150;גבעת זאב:31.861,35.169;מעלה אדומים:31.776,35.299;כפר אדומים:31.823,35.337;ביתר עילית|ביתר:31.697,35.115;אפרת:31.655,35.149;אלון שבות:31.654,35.125;תקוע:31.645,35.247;קריית ארבע|קרית ארבע:31.531,35.121;אריאל:32.105,35.170;ברקן:32.105,35.108;קדומים:32.213,35.159;אלקנה:32.110,35.035;אורנית:32.130,35.010;קרני שומרון:32.173,35.096;עמנואל:32.161,35.136;בית אל:31.943,35.223;עפרה:31.954,35.261;כוכב יעקב:31.882,35.247;שילה:32.054,35.296;יצהר:32.172,35.243;אלון מורה:32.230,35.330";
  let GEO=null;
  const geoNorm=t=>(" "+String(t||"").replace(/["״׳'`]/g,"").replace(/[-–,./()]/g," ").replace(/\s+/g," ").trim()+" ");
  function geoList(){if(GEO)return GEO;GEO=[];GEO_RAW.split(";").forEach(r=>{const i=r.lastIndexOf(":");const names=r.slice(0,i).split("|"),[la,ln]=r.slice(i+1).split(",").map(Number);
      names.forEach(n=>GEO.push({k:geoNorm(n),name:names[0],at:[la,ln]}));});return GEO;}
  // a town name right after "רחוב/רח/שדרות/דרך" or right before a house number is a street ("רחוב יפו 10"), not the town.
  // Among the real ones, the one written last wins (addresses end with the town), then the longest name.
  const GEO_STREET=/ (רחוב|רח|שדרות|שד|דרך|סמטת|כיכר|ככר) $/;
  function geoFind(addr){const a=geoNorm(addr);if(a.length<3)return null;let best=null,alt=null;
    geoList().forEach(g=>{let i=a.indexOf(g.k);while(i>=0){const end=i+g.k.length,c={end,len:g.k.length,g};
        const street=GEO_STREET.test(a.slice(Math.max(0,i-8),i+1))||/^\d/.test(a.slice(end));
        const pick=(b)=>!b||end>b.end||(end===b.end&&g.k.length>b.len);
        if(street){if(pick(alt))alt=c;}else if(pick(best))best=c;
        i=a.indexOf(g.k,i+1);}});
    return (best||alt)?(best||alt).g:null;}
  let leafP=null;
  function leafLoad(){if(window.L&&window.L.map)return Promise.resolve();if(leafP)return leafP;
    const base="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/";
    leafP=Promise.all([fetch(base+"leaflet.css").then(r=>{if(!r.ok)throw new Error("css");return r.text();}).then(css=>{const st=document.createElement("style");st.textContent=css;document.head.append(st);}),
      loadScript(base+"leaflet.js")]).catch(e=>{leafP=null;throw e;});return leafP;}
  function homeMapData(){const S=visRO(soldiers);const by=new Map(),miss=[],none=[];
    S.forEach(s=>{const ad=String(s.address||"").trim();if(!ad){none.push(s);return;}const g=geoFind(ad);if(!g){miss.push(s);return;}
      let c=by.get(g.name);if(!c){c={name:g.name,at:g.at,P:[]};by.set(g.name,c);}c.P.push(s);});
    return {towns:[...by.values()].sort((a,b)=>b.P.length-a.P.length),miss,none,total:S.length};}
  function homeMapCard(){const c=stCard("מפת מגורים","איפה גרים החיילים והמפקדים");
    if(!canSens()){c.append(el("div","mini","כתובות מוצגות רק למ\"מ, סמל ומעלה."));return;}
    const D=homeMapData(),on=D.towns.reduce((n,t)=>n+t.P.length,0);
    c.append(el("div","mini",on+" על המפה, ב־"+D.towns.length+" ישובים"+(D.miss.length?" · "+D.miss.length+" לא זוהו":"")+(D.none.length?" · "+D.none.length+" בלי כתובת":"")));
    if(D.towns.length){const tops=D.towns.slice(0,4).map(t=>t.name+" "+t.P.length).join(" · ");c.append(el("div","mini",tops));}
    const b=el("button","primary","פתיחת המפה");b.type="button";b.onclick=openHomeMap;c.append(b);}
  function openHomeMap(){const D=homeMapData();const b=sheet("מפת מגורים");b.classList.add("hmapsheet");
    const box=el("div","hmap");box.setAttribute("data-nodrag","");box.textContent="טוען מפה…";const sel=el("div","hmsel");sel.append(el("div","mini","לחיצה על נקודה מראה מי גר שם."));
    b.append(box,sel);
    const showTown=t=>{sel.textContent="";const h=el("div","hmh");h.append(el("b",null,t.name),el("span","mini",t.P.length+(t.P.length===1?" איש":" אנשים")));sel.append(h);
      const L_=el("div","hmlist");t.P.slice().sort((a,b)=>(isCmdSoldier(b)-isCmdSoldier(a))||String(a.name).localeCompare(String(b.name),"he")).forEach(s=>{
        const r=el("button","hmrow");r.type="button";const cmd=isCmdSoldier(s);r.append(el("i","hmdot"+(cmd?" c":"")),el("span","hmn",s.name||"(ללא שם)"),el("span","mini",(cmd?(s.role||"מפקד"):"חייל")+(s.squad?" · "+s.squad:"")));
        r.title=s.address||"";r.onclick=()=>{closeSheet();location.hash="soldier-"+encodeURIComponent(s.id);};L_.append(r);});sel.append(L_);};
    if(D.miss.length||D.none.length){const x=el("details","hmmiss");x.append(el("summary",null,(D.miss.length?D.miss.length+" שהכתובת שלהם לא זוהתה":"")+(D.miss.length&&D.none.length?" · ":"")+(D.none.length?D.none.length+" בלי כתובת":"")));
      D.miss.concat(D.none).forEach(s=>{const r=el("button","hmrow");r.type="button";r.append(el("i","hmdot"+(isCmdSoldier(s)?" c":"")),el("span","hmn",s.name||"(ללא שם)"),el("span","mini",s.address||"אין כתובת"));
        r.onclick=()=>{closeSheet();location.hash="soldier-"+encodeURIComponent(s.id);};x.append(r);});b.append(x);}
    if(!D.towns.length){box.textContent="אין עדיין כתובות שזוהו. כתובות מוזנות בכרטיס החייל או דרך קישור מילוי הפרטים האישיים.";box.classList.add("empty");return;}
    leafLoad().then(()=>{if(!box.isConnected)return;box.textContent="";const L=window.L;
      const m=L.map(box,{zoomControl:true,attributionControl:true,tap:true}).setView([31.6,34.9],7);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:17,attribution:"© OpenStreetMap"}).addTo(m);
      const mk=[];let cur=null;
      D.towns.forEach(t=>{const cmd=t.P.some(isCmdSoldier),n=t.P.length,sz=Math.min(44,24+Math.round(Math.sqrt(n)*5));
        const ic=L.divIcon({className:"hmpin",html:'<span class="hmp'+(cmd?" c":"")+'" style="width:'+sz+'px;height:'+sz+'px">'+n+'</span>',iconSize:[sz,sz],iconAnchor:[sz/2,sz/2]});
        const p=L.marker(t.at,{icon:ic,title:t.name,keyboard:true}).addTo(m);
        p.on("click",()=>{if(cur)cur.classList.remove("on");cur=p.getElement()&&p.getElement().firstChild;if(cur)cur.classList.add("on");showTown(t);sel.scrollIntoView({behavior:RM?"auto":"smooth",block:"nearest"});});mk.push(t.at);});
      const fit=()=>{m.invalidateSize();if(mk.length>1)m.fitBounds(mk,{padding:[30,30],maxZoom:11});else m.setView(mk[0],11);};
      setTimeout(fit,460);fit();
    }).catch(()=>{box.textContent="לא הצלחתי לטעון את המפה. בדקו את החיבור לאינטרנט ונסו שוב.";box.classList.add("empty");});}
  function stCopySheet(t){const b=sheet("סיכום שימוש");
    const ta=el("textarea","stcopy");ta.value=t;ta.readOnly=true;ta.rows=14;b.append(ta);
    const btn=el("button","primary","העתקה");btn.type="button";
    const done=()=>{btn.textContent="הועתק ✓";toast("הועתק. הדביקו בצ׳אט עם Claude");};
    btn.onclick=()=>{ta.focus();ta.select();try{ta.setSelectionRange(0,t.length);}catch(_){}
      let ok=false;try{ok=document.execCommand("copy");}catch(_){}
      if(ok){done();return;}
      if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(t).then(done,()=>toast("לחצו לחיצה ארוכה על הטקסט ← בחירת הכול ← העתקה"));
      else toast("לחצו לחיצה ארוכה על הטקסט ← בחירת הכול ← העתקה");};
    b.append(btn,el("div","mini","אם ההעתקה לא עובדת: לחיצה ארוכה על הטקסט, \"בחירת הכול\" ואז \"העתקה\"."));}
  function renderStats(force){
    if($("v-stats").hidden)return;
    if(!stUsage){stLoad();}
    if(!stLog)stLoadLog();
    const D=stDays,days=[];for(let i=D-1;i>=0;i--)days.push(key(addD(new Date(),-i)));const from=days[0];
    const M=new Map(allMembers.map(m=>[m.id,m]));
    const tsOf=x=>{const t=x.lastSeen;return t&&t.toMillis?t.toMillis():typeof t==="number"?t:t&&t.seconds?t.seconds*1000:0;};
    // actions: everything people added (with who and when)
    const acts=[],oldAdds=[];const pushA=(arr,rub,col)=>arr.forEach(x=>{if(!x.at||!x.addedBy||x.addedBy==="link")return;const k=key(new Date(x.at));if(k<from)return;acts.push({uid:x.addedBy,day:k,at:x.at,rub:rub(x)});
      oldAdds.push({uid:x.addedBy,name:(M.get(x.addedBy)||{}).name||"",at:x.at,op:"add",col,kind:x.kind||"",label:alLabel(col,x.id,x),f:[],n:1,v:{}});});
    pushA(events,x=>ST_RUB[x.kind]||"אחר","events");pushA(requests,()=>'בקש"צים',"requests");pushA(soldiers,()=>"חיילים","soldiers");pushA(weapons,()=>'אמל"ח',"weapons");
    // the full log (adds, edits, deletes) since it started; before that, what we can tell from the data itself
    const LG=(stLog||[]).filter(e=>e.uid!==uid&&e.at>=parseKey(from).getTime()),logStart=LG.length?Math.min(...LG.map(e=>e.at)):Date.now();
    const ALL=LG.concat(oldAdds.filter(e=>e.at<logStart&&e.uid!==uid)).sort((a,b)=>b.at-a.at);
    const U=(stUsage||[]).filter(u=>u.day>=from);
    const actByDay=new Map(days.map(d=>[d,0])),activeByDay=new Map(days.map(d=>[d,new Set()]));
    acts.forEach(a=>{actByDay.set(a.day,(actByDay.get(a.day)||0)+1);activeByDay.get(a.day)&&activeByDay.get(a.day).add(a.uid);});
    U.forEach(u=>{activeByDay.get(u.day)&&activeByDay.get(u.day).add(u.uid);});
    const opensByDay=new Map(days.map(d=>[d,0]));U.forEach(u=>opensByDay.set(u.day,(opensByDay.get(u.day)||0)+(u.opens||0)));
    const users=allMembers.filter(m=>m.id!==uid),t=todayKey(),d7=key(addD(new Date(),-6));
    const activeIn=k0=>{const S=new Set();acts.forEach(a=>{if(a.day>=k0)S.add(a.uid);});U.forEach(u=>{if(u.day>=k0)S.add(u.uid);});users.forEach(m=>{const ts=tsOf(m);if(ts&&key(new Date(ts))>=k0)S.add(m.id);});S.delete(uid);return S;};
    const aT=activeIn(t),a7=activeIn(d7),aR=activeIn(from);
    $("stCount").textContent=users.length||"";
    const note=$("stNote");note.hidden=!stUsageErr&&!(stUsage&&!stUsage.length);
    note.textContent=stUsageErr==="permission-denied"?'כדי לראות כניסות, מסכים ושעות שימוש צריך להוסיף ל-Firebase את כלל "usage" (נשלח בצ׳אט). בינתיים מוצגים נתונים מהפעולות שנשמרו.':stUsageErr?"לא הצלחתי לקרוא את נתוני הכניסות. בדקו חיבור ונסו שוב.":"איסוף הכניסות, המסכים והשעות התחיל עכשיו. הגרפים שלהם יתמלאו בימים הקרובים.";
    const K=$("stKpis");K.textContent="";
    // each number opens what's behind it
    const kCnt={},kOp={},kLast={};ALL.forEach(e=>kCnt[e.uid]=(kCnt[e.uid]||0)+1);U.forEach(u=>{kOp[u.uid]=(kOp[u.uid]||0)+(u.opens||0);kLast[u.uid]=Math.max(kLast[u.uid]||0,u.last||0);});
    const lastOf=m=>Math.max(tsOf(m),kLast[m.id]||0,...ALL.filter(e=>e.uid===m.id).slice(0,1).map(e=>e.at));
    const userList=(title,L,sub,note)=>{const b=sheet(title);if(note)b.append(el("div","mini",note));
      if(!L.length){b.append(el("div","mini","אין."));return;}
      const box=el("div","stusers");L.forEach(m=>{const r=el("div","stu"),u=unitById(m.unitId);const i=el("div","info");
        i.append(el("div","n1",m.name||"(ללא שם)"),el("div","n3",[u?unitLabel(u):"",m.title||""].filter(Boolean).join(" · ")));
        const st=el("div","stus");st.append(el("b",null,ago(lastOf(m))),el("span",null,sub(m)));
        r.append(i,st,el("span","stchev","‹"));r.onclick=()=>openUserLog(m,ALL.filter(e=>e.uid===m.id));box.append(r);});b.append(box);};
    const actSub=(m,k0)=>{const n=ALL.filter(e=>e.uid===m.id&&(!k0||key(new Date(e.at))>=k0)).length,o=U.filter(u=>u.uid===m.id&&(!k0||u.day>=k0)).reduce((s,u)=>s+(u.opens||0),0);return n+" פעולות"+(o?" · "+o+" כניסות":"");};
    const byLast=L=>L.slice().sort((a,b)=>lastOf(b)-lastOf(a));
    const kOpen={
      reg:()=>{const L=byLast(users);userList("משתמשים רשומים · "+L.length,L,m=>{const j=m.at?"הצטרף "+fmtG(key(new Date(m.at))):"";return [j,isInst(m)?"📱 במסך הבית":m.lastMode==="site"?"🌐 דפדפן":"עוד לא נכנס"].filter(Boolean).join(" · ");},"כל מי שמחובר לאפליקציה. לחיצה על משתמש: כל הפעולות שלו.");},
      today:()=>userList("פעילים היום · "+aT.size,byLast(users.filter(m=>aT.has(m.id))),m=>actSub(m,t),"מי שנכנס לאפליקציה או עשה פעולה היום."),
      week:()=>userList("פעילים ב־7 ימים · "+a7.size,byLast(users.filter(m=>a7.has(m.id))),m=>actSub(m,d7),"מי שנכנס או עשה פעולה בשבוע האחרון. מי שלא מופיע כאן לא היה פעיל."),
      acts:()=>{const b=sheet("פעולות ב־"+D+" ימים · "+ALL.length);
        const C={add:0,edit:0,del:0,batch:0};ALL.forEach(e=>{if(C[e.op]!=null)C[e.op]++;});
        b.append(el("div","mini","➕ "+C.add+" הוספות · ✏️ "+C.edit+" עדכונים · 🗑 "+C.del+" מחיקות"+(C.batch?" · 📦 "+C.batch+" פעולות מרובות":"")));
        {const W={};ALL.forEach(e=>{const n=e.name||(M.get(e.uid)||{}).name||"?";W[n]=(W[n]||0)+1;});const top=Object.entries(W).sort((a,b)=>b[1]-a[1]).slice(0,5);
          if(top.length)b.append(el("div","mini","הכי פעילים: "+top.map(([n,c])=>n+" ("+c+")").join(" · ")));}
        const box=el("div","allist");b.append(box);let shown=100;alRows(box,ALL.slice(0,shown),true);
        if(ALL.length>shown){const more=el("button","ghost","עוד");more.type="button";more.onclick=()=>{shown+=150;box.textContent="";alRows(box,ALL.slice(0,shown),true);more.hidden=shown>=ALL.length;};b.append(more);}}
    };
    [[users.length,"משתמשים רשומים","reg"],[aT.size,"פעילים היום","today"],[a7.size,"פעילים ב־7 ימים","week"],[ALL.length,"פעולות ב־"+D+" ימים","acts"]].forEach(([v,l,k])=>{const x=el("button","stk");x.type="button";x.append(el("b",null,String(v)),el("span",null,l));x.onclick=kOpen[k];K.append(x);});
    $("stBody").textContent="";
    try{homeMapCard();}catch(e){console.warn(e);}
    stSeries(stCard("משתמשים פעילים ביום","מי שנכנס או עשה פעולה"),days,days.map(d=>{const S=activeByDay.get(d);S.delete(uid);return S.size;}),"line","משתמשים");
    if(U.length)stSeries(stCard("כניסות לאפליקציה ביום"),days,days.map(d=>opensByDay.get(d)),"bar","כניסות");
    stSeries(stCard("פעולות ביום","הוספות ושמירות: חיילים, בקש\"צים, אירועים ועוד"),days,days.map(d=>actByDay.get(d)),"bar","פעולות");
    {const R={};acts.forEach(a=>R[a.rub]=(R[a.rub]||0)+1);stBars(stCard("במה משתמשים","פעולות לפי כרטיסייה"),Object.entries(R).sort((a,b)=>b[1]-a[1]),"פעולות");}
    if(U.length){const V={};U.forEach(u=>Object.entries(u.views||{}).forEach(([k,n])=>{const l=ST_SCR[k]||k;V[l]=(V[l]||0)+n;}));stBars(stCard("מסכים שנפתחו"),Object.entries(V).sort((a,b)=>b[1]-a[1]).slice(0,12),"פתיחות");}
    {const H=Array.from({length:7},()=>Array(24).fill(0));acts.forEach(a=>{const d=new Date(a.at);H[d.getDay()][d.getHours()]++;});
      U.forEach(u=>{const dw=parseKey(u.day).getDay();Object.entries(u.hours||{}).forEach(([h,n])=>{H[dw][+h]+=n;});});
      stHeat(stCard("מתי משתמשים","לפי יום בשבוע ושעה"),H,"פעולות וכניסות");}
    {const c=stCard("איך נכנסים");const app=users.filter(isInst).length,site=users.filter(m=>!isInst(m)&&m.lastMode==="site").length,none=users.length-app-site;
      c.append(el("div","stsub","אפליקציה במסך הבית או דפדפן"));stShare(c,[["במסך הבית",app,"var(--c1)"],["רק דפדפן",site,"var(--c2)"],["עוד לא נכנסו",none,"var(--c3)"]]);
      {const lb=el("button","linkbtn","📱 מי במסך הבית ומי לא");lb.type="button";lb.onclick=openInstalled;c.append(lb);}
      if(U.length){const last={};U.forEach(u=>{if(!last[u.uid]||u.last>last[u.uid].last)last[u.uid]=u;});const L=Object.values(last);
        c.append(el("div","stsub","סוג טלפון"));stShare(c,[["אייפון",L.filter(u=>u.dev==="ios").length,"var(--c1)"],["אנדרואיד",L.filter(u=>u.dev==="android").length,"var(--c2)"],["מחשב",L.filter(u=>u.dev==="desktop").length,"var(--c3)"]]);c.append(el("div","mini","לפי "+L.length+(L.length===1?" משתמש שנכנס":" משתמשים שנכנסו")+" מאז שהתחילה המדידה (לא כולל אותך, המפתח)"));}}
    {const j=users.map(m=>m.at||0).filter(Boolean).sort((a,b)=>a-b);if(j.length){const c=stCard("הצטרפות משתמשים","סך הכול לאורך התקופה");
      stSeries(c,days,days.map(d=>{const end=parseKey(d).getTime()+864e5;return j.filter(x=>x<end).length;}),"line","משתמשים");}}
    {// units
      const byU=new Map();users.forEach(m=>{const u=unitById(m.unitId);const n=u?unitLabel(u):"ללא מסגרת";if(!byU.has(n))byU.set(n,{n,users:0,act:0,a7:0});const o=byU.get(n);o.users++;if(a7.has(m.id))o.a7++;});
      acts.forEach(a=>{const m=M.get(a.uid);const u=m&&unitById(m.unitId);const n=u?unitLabel(u):"ללא מסגרת";if(byU.has(n))byU.get(n).act++;});
      const c=stCard("לפי מסגרת");const tb=el("table","sttab");const hd=el("tr");["מסגרת","משתמשים","פעילים 7 ימים","פעולות"].forEach(x=>hd.append(el("th",null,x)));tb.append(hd);
      [...byU.values()].sort((a,b)=>b.act-a.act||b.users-a.users).forEach(o=>{const r=el("tr");[o.n,o.users,o.a7,o.act].forEach((x,i)=>r.append(el("td",i?"num":"",String(x))));tb.append(r);});c.append(tb);}
    // a usage summary to paste to Claude: counts only, no names, no phone numbers (people appear as their role + unit)
    {const c=stCard("סיכום שימוש להעתקה","בלי שמות: תפקידים, מסגרות ומספרים בלבד");
      const b=el("button","primary","העתקת הסיכום");b.type="button";
      b.onclick=()=>{try{stSumBuild();}catch(e){console.warn(e);toast("לא הצלחתי לבנות את הסיכום: "+(e&&e.message||e));}};
      const stSumBuild=()=>{const users=allMembers.filter(m=>m.id!==uid),L=[],cnt=o=>Object.entries(o).sort((x,y)=>y[1]-x[1]);
        L.push("סיכום שימוש באפליקציית מעקב כוח אדם · "+D+" ימים אחרונים · עד "+todayKey());
        L.push("משתמשים רשומים: "+users.length+" · פעילים היום: "+aT.size+" · פעילים ב־7 ימים: "+a7.size+" · פעולות בתקופה: "+ALL.length);
        {const v=days.map(d=>{const S=new Set(activeByDay.get(d));S.delete(uid);return S.size;});L.push("משתמשים פעילים ביום (ממוצע / מקסימום): "+(v.reduce((x,y)=>x+y,0)/Math.max(1,v.length)).toFixed(1)+" / "+Math.max(0,...v));}
        {const R={};acts.forEach(x=>R[x.rub]=(R[x.rub]||0)+1);L.push("","פעולות לפי כרטיסייה:");cnt(R).forEach(([k,v])=>L.push("- "+k+": "+v));}
        {const C={add:0,edit:0,del:0,batch:0};ALL.forEach(e=>{if(C[e.op]!=null)C[e.op]++;});L.push("סוג פעולה: הוספות "+C.add+" · עדכונים "+C.edit+" · מחיקות "+C.del+" · מרובות "+C.batch);}
        if(U.length){const V={};U.forEach(u=>Object.entries(u.views||{}).forEach(([k,n])=>{const l=ST_SCR[k]||k;V[l]=(V[l]||0)+n;}));L.push("","מסכים שנפתחו:");cnt(V).forEach(([k,v])=>L.push("- "+k+": "+v));}
        {const H=Array(24).fill(0),W=Array(7).fill(0);acts.forEach(x=>{const d=new Date(x.at);H[d.getHours()]++;W[d.getDay()]++;});U.forEach(u=>{const dw=parseKey(u.day).getDay();Object.entries(u.hours||{}).forEach(([h,n])=>{H[+h]+=n;W[dw]+=n;});});
          const dn=["א","ב","ג","ד","ה","ו","ש"];L.push("","שעות (פעולות וכניסות): "+H.map((n,h)=>h+":"+n).filter(s=>!s.endsWith(":0")).join(" "),"ימים בשבוע: "+W.map((n,i)=>dn[i]+":"+n).join(" "));}
        {const app=users.filter(isInst).length,site=users.filter(m=>!isInst(m)&&m.lastMode==="site").length;L.push("","מותקן במסך הבית: "+app+" · רק דפדפן: "+site+" · לא נכנסו: "+(users.length-app-site));}
        const byU=new Map();users.forEach(m=>{const u=unitById(m.unitId);const nm=u?unitLabel(u):"ללא מסגרת";if(!byU.has(nm))byU.set(nm,{n:nm,users:0,act:0,a7:0});const q=byU.get(nm);q.users++;if(a7.has(m.id))q.a7++;});
        acts.forEach(x=>{const m=M.get(x.uid);const u=m&&unitById(m.unitId);const nm=u?unitLabel(u):"ללא מסגרת";if(byU.has(nm))byU.get(nm).act++;});
        L.push("","לפי מסגרת (משתמשים / פעילים 7 ימים / פעולות):");[...byU.values()].sort((x,y)=>y.act-x.act).forEach(u=>L.push("- "+u.n+": "+u.users+" / "+u.a7+" / "+u.act));
        // per user, without names
        {const P=new Map();acts.forEach(x=>{const p=P.get(x.uid)||{n:0,r:{},d:new Set()};p.n++;p.r[x.rub]=(p.r[x.rub]||0)+1;p.d.add(key(new Date(x.at)));P.set(x.uid,p);});
          U.forEach(u=>{const p=P.get(u.uid)||{n:0,r:{},d:new Set()};p.d.add(u.day);p.o=(p.o||0)+(u.opens||0);P.set(u.uid,p);});
          L.push("","לפי משתמש (תפקיד · מסגרת: ימים פעילים / כניסות / פעולות / כרטיסיות עיקריות):");
          users.map(m=>[m,P.get(m.id)]).sort((x,y)=>((y[1]||{}).n||0)-((x[1]||{}).n||0)).forEach(([m,p],i)=>{const u=unitById(m.unitId);
            L.push("- משתמש "+(i+1)+" ("+(m.title||"?")+" · "+(u?unitLabel(u):"ללא מסגרת")+"): "+(p?p.d.size:0)+" / "+(p&&p.o||0)+" / "+(p?p.n:0)+(p&&p.n?" · "+cnt(p.r).slice(0,3).map(([k,v])=>k+" "+v).join(", "):""));});}
        stCopySheet(L.join("\n"));};
      c.append(b);$("stBody").prepend(c);}
    {// users
      {const c=stCard("יומן פעולות","מה כל משתמש הוסיף, עדכן ומחק");
        if(stLogErr==="permission-denied")c.append(el("div","stnote",'כדי לראות עדכונים ומחיקות צריך להוסיף ל-Firebase את כלל "actlog" (נשלח בצ׳אט). בינתיים מוצגות רק הוספות.'));
        else if(!LG.length)c.append(el("div","mini","היומן המלא (עדכונים ומחיקות) נאסף מעכשיו. מה שלפני כן: רק הוספות."));
        const q=el("input");q.type="search";q.placeholder="סינון לפי שם או פעולה…";c.append(q);const box=el("div","allist");c.append(box);
        const draw=()=>{box.textContent="";const f=q.value.trim();const L=ALL.filter(e=>!f||(e.name||"").includes(f)||alText(e).includes(f)).slice(0,60);
          if(!L.length)box.append(el("div","mini","אין פעולות."));else alRows(box,L,true);};
        q.oninput=draw;draw();
        c.append(el("div","mini","לחיצה על משתמש ברשימה למטה מראה את כל הפעולות שלו."));}
      const c=stCard("משתמשים","מי נכנס לאחרונה · לחיצה לפעולות");const q=el("input");q.type="search";q.placeholder="חיפוש משתמש…";c.append(q);const tb=el("div","stusers");c.append(tb);
      const cnt={},op={};ALL.forEach(a=>cnt[a.uid]=(cnt[a.uid]||0)+1);U.forEach(u=>op[u.uid]=(op[u.uid]||0)+(u.opens||0));
      const L=users.map(m=>({m,last:Math.max(tsOf(m),...U.filter(u=>u.uid===m.id).map(u=>u.last||0)),n:cnt[m.id]||0,o:op[m.id]||0})).sort((a,b)=>b.last-a.last);
      const draw=()=>{tb.textContent="";const f=q.value.trim();L.filter(x=>!f||(x.m.name||"").includes(f)).forEach(x=>{const r=el("div","stu");const u=unitById(x.m.unitId);
        const i=el("div","info");i.append(el("div","n1",x.m.name||"(ללא שם)"),el("div","n3",[u?unitLabel(u):"",x.m.title||"",isInst(x.m)?"📱 במסך הבית":x.m.lastMode==="site"?"🌐 דפדפן":""].filter(Boolean).join(" · ")));
        const s=el("div","stus");s.append(el("b",null,ago(x.last)),el("span",null,x.n+" פעולות"+(x.o?" · "+x.o+" כניסות":"")));
        r.classList.toggle("fresh",x.last&&Date.now()-x.last<864e5);r.append(i,s,el("span","stchev","‹"));r.onclick=()=>openUserLog(x.m,ALL.filter(e=>e.uid===x.m.id));tb.append(r);});};
      q.oninput=draw;draw();}
  }

  /* ---------- action log: every change a commander makes (add / edit / delete), for the developer's usage screen ---------- */
  const AL_SKIP=/^(actlog|usage|feedback|members|masters|config|unitTokens|pushTokens|pushTests)\//;
  const alPend=new Map();let alT=null,alOn=true;
  function alLabel(col,id,data){
    const d=Object.assign({},(col==="soldiers"?soldiers:col==="weapons"?weapons:col==="events"?events:col==="requests"?requests:col==="units"?units:[]).find(x=>x.id===id)||{},data||{});
    const sn=sid=>{const s=soldiers.find(x=>x.id===sid);return s?cleanName(s.name):"";};
    if(col==="soldiers")return cleanName(d.name||"");
    if(col==="weapons")return (wType(d.type)||"")+" "+(d.num||"");
    if(col==="requests")return [sn(d.soldierId)||d.sname||"",d.reason||""].filter(Boolean).join(" · ");
    if(col==="units")return d.path?unitLabel({path:d.path,depth:d.depth}):"";
    if(col==="events")return [d.title||d.item||d.reason||d.act||d.num||"",sn(d.soldierId)].filter(Boolean).join(" · ");
    return "";}
  const alKind=(col,id,data)=>{if(col!=="events")return "";const d=events.find(x=>x.id===id)||{};return (data&&data.kind)||d.kind||"";};
  function alNote(op,path,data){
    if(!alOn||!uid||!me||realAdmin||typeof path!=="string"||AL_SKIP.test(path))return;
    const [col,id]=path.split("/");if(!id)return;
    let e=alPend.get(path);
    const f=op==="edit"?Object.keys(data||{}):[];
    if(!e){e={op,col,id,kind:alKind(col,id,data),label:alLabel(col,id,data),f:new Set(f),n:1,at:Date.now(),v:{}};alPend.set(path,e);}
    else{e.n++;f.forEach(k=>e.f.add(k));if(op==="del")e.op="del";e.label=e.label||alLabel(col,id,data);}
    if(data&&col==="soldiers"&&Array.isArray(data.gaps)){const so=soldiers.find(x=>x.id===id)||{},old=so.gaps||[],nw=data.gaps;
      const add=nw.find(g=>g&&!old.some(o=>o&&o.id===g.id)),del=old.find(o=>o&&!nw.some(g=>g&&g.id===o.id));
      if(add)e.v.gapAdd=String(add.text||"").slice(0,80);if(del)e.v.gapDel=String(del.text||"").slice(0,80);}
    if(data&&col==="events"){const mk=Object.keys(data).filter(k=>/^done\./.test(k)&&data[k]).map(k=>{const so=soldiers.find(x=>x.id===k.slice(5));return so?cleanName(so.name):"";}).filter(Boolean);
      if(mk.length)e.v.marked=[...new Set([...(e.v.marked||[]),...mk])].slice(0,30);}
    if(data){if("status" in data)e.v.status=data.status;if("done" in data)e.v.done=data.done;if("fixed" in data)e.v.fixed=data.fixed;if("stored" in data)e.v.stored=data.stored;}
    if(op==="del")e.label=e.label||alLabel(col,id);
    clearTimeout(alT);alT=setTimeout(alFlush,12000);
  }
  function alBatch(ops){
    if(!alOn||!uid||!me||realAdmin)return;const C={};let lab="";
    const f=new Set();ops.forEach(([op,path,data])=>{if(AL_SKIP.test(path))return;const [col,id]=path.split("/");const c=C[col]||(C[col]={add:0,edit:0,del:0});c[op]++;if(!lab)lab=alLabel(col,id,data);if(op==="edit"&&data&&typeof data==="object")Object.keys(data).forEach(k=>f.add(k));});
    if(!Object.keys(C).length)return;
    alPend.set("batch:"+Date.now()+Math.random(),{op:"batch",col:"",id:"",label:lab,c:C,f,n:ops.length,at:Date.now(),v:{}});
    clearTimeout(alT);alT=setTimeout(alFlush,4000);
  }
  function alFlush(){
    if(!fs||!alPend.size)return;const L=[...alPend.values()];alPend.clear();
    L.forEach(e=>{const d={uid,name:(me&&me.name)||"",unitId:(me&&me.unitId)||"",at:e.at,day:key(new Date(e.at)),op:e.op,col:e.col,doc:e.id,kind:e.kind||"",label:String(e.label||"").slice(0,120),f:[...e.f].slice(0,20),n:e.n,v:e.v};
      if(e.c)d.c=e.c;
      try{fs.collection("actlog").doc().set(d).catch(err=>{if(err&&err.code==="permission-denied")alOn=false;});}catch(_){}});
  }
  addEventListener("pagehide",()=>{try{alFlush();}catch(_){}});
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden")try{alFlush();}catch(_){}});
  function alInstall(){
    const F=firebase.firestore,DR=F.DocumentReference&&F.DocumentReference.prototype,WB=F.WriteBatch&&F.WriteBatch.prototype;
    if(DR&&!DR.__al){DR.__al=1;const s0=DR.set,u0=DR.update,d0=DR.delete;
      DR.set=function(d,o){const p=this.path,r=s0.apply(this,arguments);try{const ex=[soldiers,weapons,events,requests,units].some(A=>A.some(x=>x.id===this.id));alNote(ex||(o&&o.merge)?"edit":"add",p,d);}catch(_){}return r;};
      DR.update=function(d){const p=this.path,r=u0.apply(this,arguments);try{if(d&&typeof d==="object")alNote("edit",p,d);}catch(_){}return r;};
      DR.delete=function(){const p=this.path;try{alNote("del",p);}catch(_){}return d0.apply(this,arguments);};}
    if(WB&&!WB.__al){WB.__al=1;const s0=WB.set,u0=WB.update,d0=WB.delete,c0=WB.commit;
      const rec=(b,op,ref,d)=>{try{(b.__ops||(b.__ops=[])).push([op,ref.path,d]);}catch(_){}};
      WB.set=function(ref,d){const ex=[soldiers,weapons,events,requests].some(A=>A.some(x=>x.id===ref.id));rec(this,ex?"edit":"add",ref,d);return s0.apply(this,arguments);};
      WB.update=function(ref,d){rec(this,"edit",ref,d);return u0.apply(this,arguments);};
      WB.delete=function(ref){rec(this,"del",ref);return d0.apply(this,arguments);};
      WB.commit=function(){const ops=this.__ops||[];const r=c0.apply(this,arguments);try{if(ops.length===1)alNote(...ops[0]);else if(ops.length)alBatch(ops);}catch(_){}return r;};}
  }
  /* how a log line reads */
  const AL_COL={pushTokens:"רישום הטלפון להתראות",selfInfo:"דיווח מהקישור",soldiers:"חייל",weapons:'אמל"ח',requests:'בקש"צ',units:"מסגרת",reqLinks:"קישור לחיילים"};
  const AL_COLS={soldiers:"חיילים",weapons:'פריטי אמל"ח',requests:'בקש"צים',events:"רשומות",units:"מסגרות"};
  const AL_EVK={cfb:"משוב אחרי פעילות",nudge:"התראה למסגרת",inc:"אירוע משמעת / בטיחות",mkev:"הערכת מ\"כ מתרגל",mkcfg:"מ\"כים מתרגלים",chk:"סימון נוכחות מהיר",orbat:"מבנה וארגון לקרב",cfg:"הגדרות",abs:"היעדרות",unit:'אירוע בלו"ז',fit:"מדידת כושר",train:"אימון",list:"רשימה",wear:"בלאי",med:"פנייה רפואית",pun:"מענה",task:"משימה",guard:'שבצ"ק',goal:"הישג נדרש",nmr:'נמ"ר',veh:"רכב",tank:"טנק"};
  const AL_F={gaps:"פערים",fit:"כושר",notDup:"סימון שזה לא כפול",did:"סימון ביצוע",ex:"פטור",served:"ריצוי",cancelWhy:"ביטול",crews:"צוותים",time:"שעה",allDay:"כל היום",color:"צבע",act:"מקצה",reqs:"דרישות",wear:"בלאי",item:"פריט",why:"סיבה",status:"סטטוס",owner:"חתימה",ownerMember:"חתימה",faults:"תקלות",notes:"הערות",stored:"איפסון",done:"סימון בוצע",ok:"סימון עומדים",items:"פריטים",sel:"סימונים",name:"שם",phone:"טלפון",num:"מספר",squad:"כיתה",role:"תפקיד",pakal:'פק"ל',results:"תוצאות",unit:"מסגרת",soldierId:"שיוך לחייל",iron:"מספור",tash:'ת"ש',parents:"הורים",address:"כתובת",emerg:"איש קשר לחירום",date:"תאריך",to:"תאריך סיום",from:"תאריך",title:"כותרת",loc:"מיקום",pri:"עדיפות",due:"תאריך יעד",reason:"סיבה",photo:"תמונה",type:"סוג",note:"הערה",type2:"סוג",amount:"כמות",ptype:"סוג",on:"תאריך",for:"עבור מי",open:"פתיחה",tiles:"כרטיסיות",start:"שעה",end:"שעה",absType:"סוג"};
  // the fields a change touched, in plain words ("results.<id>" counts as תוצאות)
  const alFields=e=>[...new Set((e.f||[]).map(k=>AL_F[String(k).split(".")[0]]).filter(Boolean))];
  function alText(e){
    let what=e.col==="events"?(AL_EVK[e.kind]||(e.kind?"":"")):(AL_COL[e.col]||"");
    if(e.col==="events"&&!what)what=(e.f||[]).includes("soldierId")||/ · /.test(e.label||"")?"אירוע אישי של חייל":"רשומה";
    const lab=e.label?": "+e.label:"";
    const F=alFields(e),fl=F.length?F.slice(0,5).join(", "):"";
    const times=e.n>1?" ("+e.n+" שינויים)":"";
    if(e.op==="batch"){const P=[];Object.entries(e.c||{}).forEach(([c,o])=>{const n=AL_COLS[c]||c;if(o.add)P.push("הוסיף "+o.add+" "+n);if(o.edit)P.push("עדכן "+o.edit+" "+n);if(o.del)P.push("מחק "+o.del+" "+n);});
      return (P.join(" · ")||"כמה שינויים")+" בבת אחת"+(fl?" · שינה: "+fl:"");}
    if(e.col==="pushTokens")return e.op==="del"?"הסיר את הטלפון מההתראות":"רשם את הטלפון לקבלת התראות";
    if(e.op==="add")return "הוסיף "+(what||"פריט")+lab;
    if(e.op==="del")return "מחק "+(what||"פריט")+lab;
    const v=e.v||{};
    if(v.marked&&v.marked.length)return "סימן ב"+(e.label||"משימת סימון")+": "+v.marked.slice(0,6).join(", ")+(v.marked.length>6?" ועוד "+(v.marked.length-6):"");
    if(v.gapAdd)return "רשם פער לחייל"+lab+" · "+v.gapAdd;
    if(v.gapDel)return "סגר פער של החייל"+lab+" · "+v.gapDel;
    if(v.status==="approved")return "אישר "+what+lab;
    if(v.status==="rejected")return "דחה "+what+lab;
    if(v.status==="canceled")return "ביטל "+what+lab;
    if(v.status==="done"||v.done===true)return "סימן כבוצע "+what+lab;
    if(v.status==="open")return "פתח מחדש "+what+lab;
    if(v.stored===true)return "סימן כמאופסן "+what+lab;
    if(v.stored===false)return "הוציא מאיפסון "+what+lab;
    if(e.col==="soldiers")return "דף החייל"+(e.label?" "+e.label:"")+": "+(fl?"שינה "+fl:"עדכון פרטים")+times;
    return (what||"פריט")+lab+" · "+(fl?"שינה "+fl:"עדכון")+times;
  }
  const AL_ICON={add:"plus",edit:"edit",del:"trash",batch:"stack"};
  let stLog=null,stLogErr="",stLogLoading=false;
  async function stLoadLog(again){
    if((stLog&&!again)||stLogLoading)return;stLogLoading=true;const c=stCacheGet();
    if(!stLog&&c.lAt){stLog=c.log.slice();if(!$("v-stats").hidden)renderStats();}
    try{if(!fs)await fsReady;
      // only entries newer than the newest one already on the phone
      const since=c.lAt&&c.log.length?Math.max(...c.log.map(e=>e.at||0)):Date.now()-95*864e5;
      const q=await fs.collection("actlog").where("at",">",since).orderBy("at","desc").limit(4000).get();
      // merged by entry id, so an entry fetched twice is still one entry
      const fresh=q.docs.map(d=>Object.assign({_id:d.id},d.data())),seen=new Set();
      c.log=fresh.concat(c.log).filter(e=>{const k=e._id||((e.at||0)+"|"+(e.by||"")+"|"+(e.path||e.p||""));if(seen.has(k))return false;seen.add(k);return true;});c.lAt=Date.now();stCacheSave();
      stLog=c.log.slice();stLogErr="";}
    catch(e){console.warn("actlog read",e);if(!stLog)stLog=[];stLogErr=e&&e.code||"err";}
    stLogLoading=false;stSyncDone();if(!$("v-stats").hidden)renderStats();
  }
  function alRows(box,L,showName){
    let lastDay="";
    L.forEach(e=>{const d=new Date(e.at),k=key(d);if(k!==lastDay){lastDay=k;box.append(el("div","alday",k===todayKey()?"היום":fmtG(k)));}
      const r=el("div","alrow al-"+e.op);r.append(icon(AL_ICON[e.op]||"list","alic"));
      const t=el("div","altx");if(showName)t.append(el("b",null,e.name||"?"));t.append(el("span",null,alText(e)));
      r.append(t,el("span","alt",pad2(d.getHours())+":"+pad2(d.getMinutes())));
      r.tabIndex=0;r.setAttribute("role","button");r.onclick=()=>alOpen(e);r.onkeydown=ev=>{if(ev.key==="Enter")alOpen(e);};
      box.append(r);});
  }
  /* tap a log line: go to the thing that changed; if it can't be reached (deleted, another unit), show what is known */
  const AL_GO={cont:"cont",guard:"guard",inc:"pun",task:"tasks",goal:"goals",wear:"wear",abs:"absent",pun:"pun",mkev:"mk",mkcfg:"mk",med:"med",unit:"sched",fit:"fit",train:"fit",orbat:"orbat",chk:""};
  let alFocusId=null;
  // show the unit the item belongs to (the developer may be looking at another one)
  function alShowUnit(u){if(!u||!mgr()||inView(u))return;
    const c=units.filter(z=>z.path&&sameUpTo(u,z.path,z.depth)).sort((a,b)=>b.depth-a.depth)[0];
    viewSel=c?c.id:"*";try{localStorage.setItem("viewUnit",viewSel);}catch(_){}try{lastSigReset();}catch(_){}}
  // after the screen opens: scroll to the item and make it glow for a moment
  function alFlash(id,tries){tries=tries||0;
    const n=[...document.querySelectorAll('[data-fid="'+id+'"]')].find(z=>z.offsetParent&&!z.closest("section[hidden]"));
    if(!n){if(tries<12)return void setTimeout(()=>alFlash(id,tries+1),150);alFocusId=null;return;}
    n.scrollIntoView({block:"center",behavior:"smooth"});n.classList.remove("fidflash");void n.offsetWidth;n.classList.add("fidflash");setTimeout(()=>{n.classList.remove("fidflash");},2600);alFocusId=null;}
  function alTarget(e){
    if(e.op==="batch"||e.op==="del"||!e.doc)return null;
    const A={soldiers,weapons,events,requests,units}[e.col];const x0=A&&A.find(z=>z.id===e.doc);
    if(!x0)return null;
    const go=alTarget0(e,x0);if(!go)return null;
    return ()=>{alShowUnit(x0.unit);alFocusId=x0.id;
      if(e.col==="events"){if(x0.kind==="wear")wrOpen=x0.id;if(x0.kind==="pun"){puOpenS=x0.soldierId;alFocusId="s:"+x0.soldierId;}if(x0.kind==="abs"&&x0.date)try{abDay=x0.date<=todayKey()&&(x0.to||x0.date)>=todayKey()?todayKey():x0.date;}catch(_){}}
      const fid=alFocusId;go();try{renderAll();}catch(_){}setTimeout(()=>alFlash(fid),300);};
  }
  function alTarget0(e,x){
    if(e.col==="soldiers")return x?()=>{location.hash="soldier-"+encodeURIComponent(x.id);}:null;
    if(e.col==="weapons")return x?()=>{location.hash="weapons";setTimeout(()=>{try{openW(x);}catch(_){}},250);}:null;
    if(e.col==="requests")return x?()=>{location.hash=x.kind==="med"?"med":"reqs";}:null;
    if(e.col==="units")return mgr()?()=>{location.hash="units";}:null;
    if(e.col==="selfInfo")return ()=>{location.hash="soldiers";};
    if(e.col==="events"){if(!x)return null;const k=x.kind||e.kind;
      if(k==="nmr"||k==="veh"||k==="tank"||k==="cont")return ()=>{location.hash=k+"-"+x.id;};
      if(k==="goal")return ()=>{location.hash="goal-"+x.id;};
      if(k in AL_GO)return ()=>{location.hash=AL_GO[k];};
      if(x.soldierId&&soldierById(x.soldierId))return ()=>{location.hash="soldier-"+encodeURIComponent(x.soldierId);};}
    return null;
  }
  function alOpen(e){
    const go=alTarget(e);if(go){closeSheet();setTimeout(go,60);return;}
    const b=sheet("מה השתנה"),d=new Date(e.at);
    const row=(k,v)=>{if(!v)return;const r=el("div","alkv");r.append(el("span","mini",k),el("b",null,v));b.append(r);};
    row("פעולה",alText(e));row("מי",e.name);row("מתי",fmtG(key(d))+" · "+pad2(d.getHours())+":"+pad2(d.getMinutes()));
    const what=e.col==="events"?AL_EVK[e.kind]:AL_COL[e.col];row("סוג",what);row("פריט",e.label);
    const F=alFields(e);if(F.length)row("שדות ששונו",F.join(", "));
    const v=e.v||{};if(v.marked)row("סומנו",v.marked.join(", "));if(v.gapAdd)row("פער",v.gapAdd);if(v.gapDel)row("פער שנסגר",v.gapDel);
    b.append(el("div","mini",e.op==="del"?"הפריט נמחק, לכן אי אפשר לעבור אליו.":e.op==="batch"?"כמה שינויים בבת אחת, אין פריט אחד לעבור אליו.":e.col==="pushTokens"?"אין לזה דף באפליקציה.":"הפריט כבר לא קיים, או שהוא במסגרת שלא מוצגת עכשיו. אפשר להחליף מסגרת מוצגת במסך הבית ולנסות שוב."));
  }
  function openUserLog(m,L){
    const b=sheet("פעולות · "+(m.name||""));
    if(!L.length){b.append(el("div","mini","אין פעולות רשומות בתקופה הזו."));return;}
    const C={add:0,edit:0,del:0};L.forEach(e=>{if(C[e.op]!=null)C[e.op]++;});
    b.append(el("div","mini",L.length+" פעולות · ➕ "+C.add+" הוספות · ✏️ "+C.edit+" עדכונים · 🗑 "+C.del+" מחיקות"));
    const box=el("div","allist");b.append(box);
    let shown=0;const more=el("button","ghost","עוד");more.type="button";
    const step=()=>{alRows(box,L.slice(shown,shown+80),false);shown+=80;more.hidden=shown>=L.length;};
    // keep day headers right across pages: draw everything up to `shown` again
    more.onclick=()=>{box.textContent="";shown+=80;alRows(box,L.slice(0,shown),false);more.hidden=shown>=L.length;};
    step();b.append(more);
  }
  /* ---------- v2 shell: greeting, platoon status board, to-do strip, bottom tabs ---------- */
  function hello(){const h=new Date().getHours(),fn=String((me&&me.name)||"").trim().split(/\s+/)[0]||"";
    const g=h>=5&&h<12?"בוקר טוב":h>=12&&h<17?"צהריים טובים":h>=17&&h<22?"ערב טוב":"לילה טוב";
    $("hello").textContent=g+(fn?", "+fn:"");const vn=viewName();$("helloSub").textContent=homeDay()+(vn?" · "+vn:"");}
  const AWAY_C=["var(--info)","var(--warn)","var(--plum)","var(--teal)","var(--sand)","var(--steel)"];
  function renderBoard(){
    const b=$("board");if(!b)return;hello();if(!homeClassic){b.hidden=true;return;} // the soldiers card on the home screen shows the same split now
    const S=vis(soldiers).filter(s=>!isCmdSoldier(s));if(!S.length){b.hidden=true;return;}
    const by=new Map();let out=0;S.forEach(s=>{const a=awayInfo(s.id);if(!a)return;out++;const t=a.tag||"בחוץ";by.set(t,(by.get(t)||0)+1);});
    const inB=S.length-out,cats=[...by.entries()].sort((a,b)=>b[1]-a[1]);
    b.textContent="";b.hidden=false;
    const top=el("div","bt");const big=el("div","big",String(inB));big.append(el("small",null," / "+S.length));
    top.append(big,el("div","bl",hereWord()+" עכשיו"),el("span","bgo","לבדיקת נוכחות ‹"));b.append(top);
    const st=el("div","stack");const seg=(n,c)=>{if(!n)return;const x=el("span");x.style.flex=String(n);x.style.background=c;st.append(x);};
    seg(inB,"var(--ok)");cats.forEach(([t,n],i)=>seg(n,AWAY_C[i%AWAY_C.length]));b.append(st);
    const lg=el("div","legend");const it=(c,t,n)=>{const x=el("span");const i=el("i");i.style.background=c;x.append(i,t+" ",el("b",null,String(n)));lg.append(x);};
    it("var(--ok)",hereWord(),inB);cats.forEach(([t,n],i)=>it(AWAY_C[i%AWAY_C.length],t,n));b.append(lg);
  }
  function renderTodo(){
    const w=$("todo");if(!w)return;w.textContent="";
    const ks=Object.keys(RUB).filter(k=>rubOn(k)&&!muted(k)&&(ALR[k]||[]).length);
    const rank=k=>{const L=ALR[k];return L.some(a=>a.lvl==="bad")?0:L.some(a=>a.lvl==="warn")?1:2;};
    ks.sort((a,b)=>(rank(a)===0?0:1)-(rank(b)===0?0:1)||topicPri(a)-topicPri(b));
    if(!ks.length){if(!soldiers.length){w.hidden=true;return;}const a=el("a","ok");a.href="#";a.onclick=e=>{e.preventDefault();};a.append(el("i"),"אין דברים פתוחים");w.append(a);w.hidden=false;return;}
    ks.forEach(k=>{const L=ALR[k],a=el("a",["bad","","info"][rank(k)]);a.href="#"+RUB[k].go;a.onclick=e=>{e.preventDefault();openBell(k);};
      a.append(el("i"),RUB[k].n+" ",el("b",null,String(L.length)));w.append(a);});
    w.hidden=false;
  }
  /* ---------- home summary: what needs attention, and today at a glance ---------- */
  const TOPIC_PRI=["goals","verify","attend","guard","nmr","tank","veh","med","reqs","tasks","absent","sched","wear","pun","fit","orbat","gaps","tash"];
  const topicPri=k=>{const i=TOPIC_PRI.indexOf(k);return i<0?50:i;};
  function schedRun(t){
    const P=unitEv().filter(x=>onDay(x,t||todayKey())&&x.start&&/^\d{1,2}:\d{2}/.test(x.start)).sort((a,b)=>a.start.localeCompare(b.start));
    const m=v=>{const [h,mm]=String(v||"").split(":").map(Number);return (h||0)*60+(mm||0);},now=new Date(),nm=now.getHours()*60+now.getMinutes();
    const endOf=i=>P[i].end&&/^\d/.test(P[i].end)?m(P[i].end):P[i+1]?m(P[i+1].start):m(P[i].start)+60;
    let ci=-1;for(let i=0;i<P.length;i++){if(m(P[i].start)<=nm&&nm<endOf(i))ci=i;}
    let ni=P.findIndex(x=>m(x.start)>nm);if(ci>=0&&ni<=ci)ni=ci+1<P.length?ci+1:-1;
    let pi=-1;for(let i=P.length-1;i>=0;i--){if(i!==ci&&endOf(i)<=nm){pi=i;break;}}
    return {P,ci,ni,pi,nm,m,endOf};
  }
  // long press on a row (not a button): fn, and the tap that ends it doesn't open the row
  function onLong(n,fn){let t=0,x=0,y=0,fired=0;
    n.addEventListener("pointerdown",e=>{x=e.clientX;y=e.clientY;clearTimeout(t);t=setTimeout(()=>{fired=Date.now();try{haptic(true);}catch(_){}fn();},550);});
    n.addEventListener("pointermove",e=>{if(Math.hypot(e.clientX-x,e.clientY-y)>10)clearTimeout(t);});
    ["pointerup","pointercancel","pointerleave"].forEach(k=>n.addEventListener(k,()=>clearTimeout(t)));
    n.addEventListener("click",e=>{if(fired&&Date.now()-fired<900){e.preventDefault();e.stopImmediatePropagation();fired=0;}},true);
    n.addEventListener("contextmenu",e=>e.preventDefault());n.style.webkitTouchCallout="none";n.style.userSelect="none";}
  /* ---------- interactive guide: a dimmed screen with a lit spot on the real button, and what to do with it ---------- */
  const byText=(sel,tx)=>()=>[...document.querySelectorAll(sel)].find(n=>n.offsetParent&&(n.textContent||"").includes(tx));
  const vis1=sel=>()=>[...document.querySelectorAll(sel)].find(n=>n.offsetParent);
  const TOURS=[
    {id:"welcome",ic:"👋",t:"סיור באפליקציה",sub:"הדברים הכי שימושיים, בדקה",steps:[
      {go:"",el:vis1('#homeTiles>.tile[href="#attend"]'),tx:"חיילים: מי בבסיס ומי בחוץ מתעדכן לבד. בקש\"צ שאושר, היעדרות או תורנות מופיעים מיד בכל המסכים ואצל כל המפקדים, בלי לשלוח רשימות."},
      {el:vis1("#homeTiles .chkadd"),tx:"סימון נוכחות מהיר: עולים לאוטובוס? פותחים רשימה, כל המפקדים מסמנים ביחד מהטלפון, וכשכולם סומנו כולם מקבלים התראה."},
      {go:"verify",el:vis1("#vfCats .vfcat"),tx:"צל\"מ: כרטיס לכל סוג (M4, כוונות…). נכנסים, לוחצים על מה שראיתם, ורואים כמה נבדקו מכל סוג."},
      {el:vis1("#openZR"),tx:"דו\"ח צ מוכן לוואטסאפ בשתי דקות: לכל פריט \"עליו\" או \"מאופסן\"."},
      {go:"reqs",el:vis1("#rqTabs"),tx:"בקש\"צים: מה שממתין לך ומי יוצא בקרוב. אישור או דחייה בלחיצה, והמפקד שהגיש מקבל התראה."},
      {el:vis1('#v-reqs [data-slink="req"]'),tx:"שולחים לחיילים קישור, והם מגישים בקש\"צ לבד בלי אפליקציה. אתה רק מאשר."},
      {go:"wear",el:vis1("#openWR"),tx:"בלאי: מה התבלה ולמי, עד שזה מוחלף. גם כאן החיילים יכולים לדווח לבד בקישור."},
      {go:"weapons",el:vis1("#fFault"),tx:"תקלות נשק: כל מה שלא תקין במקום אחד. על תקלה חדשה המפקדים מקבלים התראה."},
      {go:"",el:()=>{const n=$("homeBellN");return n&&n.parentElement;},tx:"הפעמון: כל מה שמחכה לטיפול מכל הכרטיסיות. מתחילים ממנו כל בוקר."},
      {tx:"זהו! לחיצה ארוכה על כל כפתור מסבירה בשביל מה הוא. עוד מדריכים לפי משימה תמיד ב-☰ עוד ← \"מדריך: איך עושים\"."}]},
    {id:"attend",ic:"✅",t:"נוכחות בבוקר",sub:"מי כאן, מי בחוץ, ורשימות",steps:[
      {go:"",el:vis1('#homeTiles>.tile[href="#attend"]'),tx:"לוחצים על כרטיס החיילים.",tap:1},
      {el:vis1("#atLoc"),tx:"כאן רואים איפה המחלקה עכשיו. אם אתם לא בבסיס, לוחצים ומוסיפים מקום לפי שעות."},
      {el:vis1("#atList .rollrow"),tx:"רואים חייל? לוחצים על השורה שלו, והיא נצבעת בירוק. לחיצה נוספת מבטלת.",tap:1},
      {el:vis1("#atCount"),tx:"כאן הספירה: כמה סומנו מתוך כמה צריכים להיות."},
      {el:vis1("#lstNew"),tx:"צריך לדעת מי קיבל ציוד, מי חתם או מי חסר? יוצרים רשימה עם כותרת, וכל המפקדים מסמנים בה."}]},
    {id:"chk",ic:"🚌",t:"סימון נוכחות מהיר",sub:"למשל: כולם עלו לאוטובוס",steps:[
      {go:"",el:vis1("#homeTiles .chkadd"),tx:"בכרטיס החיילים לוחצים על \"סימון נוכחות מהיר\".",tap:1},
      {el:vis1(".rsbody input[type=text]"),tx:"כותבים מה בודקים, או בוחרים מהכפתורים למטה."},
      {el:vis1(".rsbody select"),tx:"בוחרים מי ברשימה: מי שנמצא, כולם, או כיתה."},
      {el:vis1(".rsbody button.primary"),tx:"פותחים. הרשימה מופיעה במסך הבית אצל כל המפקדים, וכל אחד מסמן מהטלפון שלו. כשכולם מסומנים, כולם מקבלים התראה."}]},
    {id:"req",ic:"📝",t:"אישור בקש\"צ",sub:"ממתינים, אישור, וקישור לחיילים",steps:[
      {go:"reqs",el:vis1("#rqTabs"),tx:"\"ממתינים\" זה מה שמחכה לך. \"מאושרים\" זה מי יוצא בקרוב."},
      {el:vis1("#rqList .approve"),tx:"אישור או דחייה בלחיצה אחת. המפקד שהגיש מקבל התראה."},
      {el:vis1("#openRQ"),tx:"כך מגישים בקש\"צ בשם חייל."},
      {el:vis1('#v-reqs [data-slink="req"]'),tx:"ועדיף: שולחים לחיילים את הקישור, והם מגישים לבד. אתה רק מאשר."}]},
    {id:"soldier",ic:"➕",t:"הוספת חיילים",sub:"אחד אחד, או כולם מקובץ",steps:[
      {go:"soldiers",el:vis1("#openImp"),tx:"הכי מהיר: ייבוא מקובץ. אקסל, PDF או אפילו צילום מסך של רשימה, וכל המחלקה נכנסת בבת אחת."},
      {el:vis1("#openS"),tx:"או חייל אחד: לוחצים כאן.",tap:1},
      {el:vis1("#sName"),tx:"שם מלא, ומתחת מספר אישי ותפקיד."},
      {el:vis1('#formS button[type=submit], #formS .primary'),tx:"שומרים, והחייל מופיע אצל כל המפקדים במסגרת."}]},
    {id:"zr",ic:"🔫",t:"בדיקת צל\"מ ודו\"ח צ",sub:"לפי סוג, ושליחה בוואטסאפ",steps:[
      {go:"verify",el:vis1("#vfCats .vfcat"),tx:"כל כרטיס הוא סוג (M4, כוונות…). לוחצים על סוג כדי לבדוק אותו.",tap:1},
      {el:vis1("#vfList .rollrow"),tx:"רואים את הפריט? לוחצים על השורה, והיא נצבעת בירוק."},
      {el:vis1("#vfBack"),tx:"חזרה לכל הסוגים. על כל כרטיס כתוב כמה נבדקו."},
      {el:vis1("#openZR"),tx:"דו\"ח צ: לכל פריט \"עליו\" או \"מאופסן\", ושליחה בוואטסאפ בשתי דקות."}]},
    {id:"loc",ic:"📍",t:"לו\"ז מיקום",sub:"אוטובוס, שטח, בסיס, לפי שעות",steps:[
      {go:"attend",el:vis1("#atLoc"),tx:"לוחצים על לו\"ז מיקום.",tap:1},
      {el:vis1(".rsbody .locchips"),tx:"בוחרים מקום, או כותבים אחד חדש."},
      {el:vis1(".rsbody input[type=time]"),tx:"השעות מתמלאות לבד: המקום החדש מתחיל כשהקודם נגמר. מתקנים אם צריך."},
      {el:vis1(".rsbody button.primary"),tx:"מוסיפים. האפליקציה עוברת לבד ממקום למקום, ובין לבין המחלקה בבסיס."}]},
    {id:"push",ic:"🔔",t:"התראות לטלפון",sub:"שלא יתפספס בקש\"צ או תקלה",steps:[
      {go:"",el:vis1("#setBtn"),tx:"לוחצים על הגדרות.",tap:1},
      {el:byText(".rsghead","התראות"),tx:"פותחים את \"התראות\".",tap:1},
      {el:vis1(".rsgroup.open .rstog"),tx:"מדליקים, ובוחרים על מה לקבל התראה. ההתראות מגיעות גם כשהאפליקציה סגורה."}]},
    {id:"edit",ic:"✏️",t:"תיקון טעות",sub:"עריכה במקום מחיקה",steps:[
      {go:"wear",el:vis1("#wrList li"),tx:"לוחצים על השורה כדי לפתוח אותה.",tap:1},
      {el:vis1("#wrList .edbtn"),tx:"\"✏️ עריכה\" מתקנת בלי למחוק. כפתור כזה יש ליד כל רשומה באפליקציה."},
      {tx:"טיפ: לא בטוחים מה כפתור עושה? לחיצה ארוכה עליו מסבירה בשביל מה הוא."}]},
  ];
  let tourOn=null;
  function tourEnd(){if(!tourOn)return;const T=tourOn;tourOn=null;T.ov.remove();T.bub.remove();removeEventListener("scroll",T.pos,true);removeEventListener("resize",T.pos);document.removeEventListener("click",T.tapL,true);}
  function tourStart(id){tourEnd();closeSheet&&closeSheet();const tour=TOURS.find(x=>x.id===id);if(!tour)return;
    const ov=el("div","tourov"),spot=el("div","tourspot"),bub=el("div","tourbub");ov.append(spot);document.body.append(ov,bub);
    const T={tour,i:0,ov,bub,spot,target:null};tourOn=T;
    T.pos=()=>{const n=T.target;if(!n||!n.isConnected){spot.hidden=true;bub.classList.add("center");bub.style.top="";bub.style.left="";return;}
      const r=n.getBoundingClientRect(),pd=6;spot.hidden=false;bub.classList.remove("center");
      Object.assign(spot.style,{left:(r.left-pd)+"px",top:(r.top-pd)+"px",width:(r.width+pd*2)+"px",height:(r.height+pd*2)+"px"});
      const h=bub.offsetHeight,vh=innerHeight;let y=r.bottom+16;if(y+h>vh-90)y=Math.max(12,r.top-h-16);bub.style.top=y+"px";bub.style.left="";};
    T.tapL=e=>{const st=T.tour.steps[T.i];if(!st||!st.tap||!T.target)return;if(T.target.contains(e.target))setTimeout(()=>step(T.i+1),450);};
    addEventListener("scroll",T.pos,true);addEventListener("resize",T.pos);document.addEventListener("click",T.tapL,true);
    const step=async i=>{if(tourOn!==T)return;if(i>=tour.steps.length){tourEnd();toast("✓ סיימת: "+tour.t);return;}
      T.i=i;const st=tour.steps[i];
      if(st.go!=null){if(location.hash.replace("#","")!==st.go)location.hash=st.go;else try{route();}catch(_){}await new Promise(r=>setTimeout(r,450));}
      let n=null;for(let k=0;k<12&&!n;k++){n=st.el?st.el():null;if(!n)await new Promise(r=>setTimeout(r,120));}
      if(tourOn!==T)return;T.target=n;
      if(n){n.scrollIntoView({block:"center",behavior:"instant"});}
      bub.textContent="";
      const top=el("div","tourtop");top.append(el("span","tourn",tour.ic+" "+tour.t+" · "+(i+1)+"/"+tour.steps.length));
      const x=el("button","tourx","✕");x.type="button";x.setAttribute("aria-label","סגירת המדריך");x.onclick=tourEnd;top.append(x);
      bub.append(top,el("p",null,n||!st.el?st.tx:st.tx+" (אין כאן כרגע פריטים להראות, אז רק מסבירים)"));
      const ft=el("div","tourft");
      if(i>0){const bk=el("button","ghost sm","הקודם");bk.type="button";bk.onclick=()=>step(i-1);ft.append(bk);}
      const nx=el("button","primary sm",st.tap&&n?"דלג":i===tour.steps.length-1?"סיום":"הבא");nx.type="button";if(st.tap&&n)nx.className="ghost sm";nx.onclick=()=>step(i+1);ft.append(nx);
      if(st.tap&&n)ft.prepend(el("span","tourhint","👆 לחצו על המקום המסומן"));
      bub.append(ft);ov.classList.toggle("pass",!!(st.tap&&n));
      requestAnimationFrame(()=>{T.pos();setTimeout(T.pos,350);});};
    step(0);}
  // the first time a commander opens the app: offer the tour once
  let welcomeQ=false,welcomeOpen=false;
  function welcomeSoon(){if(welcomeQ||previewing()||asUser||tourOn)return;let seen=null;try{seen=localStorage.getItem("mp-welcome");}catch(_){return;}if(seen)return;welcomeQ=true;
    setTimeout(()=>{{const o=$("rsheet");if(o&&!o.hidden){welcomeQ=false;return;}}if($("v-home").hidden){welcomeQ=false;return;}
      try{localStorage.setItem("mp-welcome",String(Date.now()));}catch(_){}welcomeOpen=true;
      const b=sheet("ברוך הבא"+(me&&me.name?", "+String(me.name).split(" ")[0]:"")+" 👋");
      b.append(el("div","pnask",""));const w=b.lastChild;
      w.append(el("b",null,"סיור של דקה בדברים הכי שימושיים?"),el("div","mini","נוכחות שמתעדכנת לבד אצל כל המפקדים, סימון נוכחות מהיר, צל\"מ, בקש\"צים, בלאי ותקלות נשק. המדריך מסמן על המסך איפה ללחוץ."));
      const go=el("button","primary","יאללה, סיור");go.type="button";go.onclick=()=>{welcomeOpen=false;closeSheet();setTimeout(()=>tourStart("welcome"),300);};
      const later=el("button","ghost","אחר כך");later.type="button";later.onclick=()=>{welcomeOpen=false;closeSheet();toast("הסיור תמיד זמין ב-☰ עוד ← מדריך");};
      w.append(go,later);},1800);}
  /* developer: walk through what a new commander sees, without signing out. Nothing is saved */
  // KEEP IN SYNC: any change to the entry flow (install page, login, setup, welcome) updates these steps too (see CLAUDE.md)
  function demoFirstRun(){closeSheet();const steps=[
      ["inst","1/4 · דף ההתקנה: מי שפותח את קישור ההצטרפות בטלפון, בדפדפן, רואה קודם את זה. אין המשך בדפדפן: נכנסים רק מהאפליקציה במסך הבית. מי שכבר התקין לוחץ \"כבר הוספתי למסך הבית\", מתחבר כאן, והאפליקציה שלו מתעדכנת לבד."],
      ["v-login","2/4 · מסך ההתחברות: אחרי ההתקנה, מתוך האפליקציה, המפקד נכנס עם Google."],
      ["v-setup","3/4 · הצטרפות: שם, מספר אישי ותפקיד. בהדמיה אי אפשר לשמור כלום."],
      [null,"4/4 · עכשיו האפליקציה תיפתח כמו בפעם הראשונה: מסך פתיחה, הצעת סיור ובקשת התראות."]];
    let i=0;document.body.classList.add("demo");const bar=el("div","demobar");document.body.append(bar);
    const end=()=>{document.body.classList.remove("demo");bar.remove();instForce=false;try{instRoute();route();}catch(_){}};
    const draw=()=>{const [v,tx]=steps[i];bar.textContent="";bar.append(el("b",null,"🧪 הדמיית כניסה ראשונה"),el("span",null,tx));
      const nx=el("button","primary sm",i<steps.length-1?"הבא ›":"להפעלה");nx.type="button";
      nx.onclick=()=>{if(i<steps.length-1){i++;draw();return;}
        try{sessionStorage.removeItem("mp-intro");sessionStorage.setItem("mp-demo","1");localStorage.removeItem("mp-welcome");localStorage.removeItem("mp-pnask2");}catch(_){}
        location.hash="";location.reload();};
      const x=el("button","ghost sm","יציאה");x.type="button";x.onclick=end;const r=el("div","demobtns");r.append(x,nx);bar.append(r);
      if(v){try{instForce=v==="inst";instRoute();if(v==="v-setup"){$("uName").value="";$("uPid").value="";}show([v==="inst"?"v-login":v]);}catch(e){console.warn(e);}scrollTo({top:0});}};
    draw();}
  // after the reload of the simulation: one round of the first-run things, then back to normal
  {let d=null;try{d=sessionStorage.getItem("mp-demo");}catch(_){}if(d)setTimeout(()=>{try{sessionStorage.removeItem("mp-demo");}catch(_){}},60000);}
  function openTours(){const b=sheet("מדריך: איך עושים");
    b.append(el("div","mini","בוחרים משימה, והמדריך מראה על המסך עצמו איפה ללחוץ, צעד אחרי צעד."));
    TOURS.forEach(t=>{const x=el("button","rsact tourpick");x.type="button";x.append(el("span","tpic",t.ic));const tx=el("span","rstx");tx.append(el("b",null,t.t),el("span","mini",t.sub));x.append(tx);
      x.onclick=()=>{closeSheet();setTimeout(()=>tourStart(t.id),250);};b.append(x);});
    const full=el("button","ghost","📖 המדריך המלא בטקסט");full.type="button";full.style.marginTop="10px";full.onclick=()=>window.open("guide.html","_blank");b.append(full);}
  // the text guide links here: index.html#tour=attend
  {const m=location.hash.match(/^#tour=([a-z]+)$/);if(m){const id=m[1];history.replaceState(null,"",location.pathname+location.search);setTimeout(()=>{const w=()=>{if(ready&&me)tourStart(id);else setTimeout(w,400);};w();},1200);}}
  /* ---------- long press on a button: a very short explanation of what it does ---------- */
  const TIP_ID={
    setBtn:"מתאימים את האפליקציה אליך: מה רואים, על מה מקבלים התראות",editMe:"כשעברת תפקיד או מסגרת, מעדכנים כאן ורואים את האנשים הנכונים",logout:"כשמעבירים את הטלפון למישהו אחר",
    bkOpen:"מישהו מחק חיילים בטעות? מחזירים בלי להזין מחדש",openU:"מקימים מסגרת חדשה ושולחים למפקדים שלה קישור, כל אחד רואה רק את שלו",
    openSP:"הלו\"ז הגיע בוואטסאפ? מדביקים ונחסכת הקלדה",gcalBtn:"הלו\"ז מופיע לך ביומן בטלפון, עם תזכורות",gcalPull:"אירועים שכבר ביומן שלך נכנסים ללו\"ז בלי להקליד",
    scSetBtn:"מקומות קבועים ותצוגה, כדי שהוספת אירוע תהיה מהירה",abCfgBtn:"קובעים פעם אחת כמה זמן כל סוג, ואז היעדרות היא שתי לחיצות",atGear:"מכניסים את כל המחלקה בבת אחת מקובץ או צילום",
    atLoc:"יודעים בכל רגע איפה המחלקה אמורה להיות, וכולם רואים את אותו דבר",atReset:"מתחילים ספירה חדשה, למשל אחרי חזרה מהשטח",lstNew:"במקום פתקים: מי קיבל, מי חתם, מי חסר. כל המפקדים רואים",
    lstOld:"בודקים מה היה ברשימה שכבר נסגרה",atCmdT:"מתמקדים רק בחיילים, או רואים גם את המפקדים",openZR:"דו\"ח צ מסודר בוואטסאפ בשתי דקות, בלי לכתוב ידנית",
    vfBack:"חזרה לתמונה הכללית: כמה נבדק מכל סוג",vfRen:"מאחדים שמות שנכתבו שונה, כדי שהספירה תהיה נכונה",vfReset:"מתחילים בדיקה חדשה של הסוג הזה",
    vfGear:"מכניסים את כל טבלת ההחתמות בבת אחת",vfBell:"רואים מיד מה לא תקין או לא חתום, לפני שזה נהיה בעיה",editS:"מעבירים או מוחקים הרבה חיילים בבת אחת, במקום אחד אחד",
    editW:"מעבירים או מוחקים הרבה פריטים בבת אחת",openImp:"חוסך הקלדה של כל המחלקה: קובץ, PDF או צילום מסך",openImpW:"טבלת ההחתמות נכנסת עם השיוך לחיילים, בלי הקלדה",
    siNew:"פרטים שהחיילים מילאו בעצמם. מאשרים ונחסכת הקלדה",gpLost:"דיווחים שהחיילים שלחו. מטפלים במקום לרדוף אחריהם",dEdit:"מתקנים פרטים של החייל כשמשהו השתנה",
    dMoreBtn:"מספרי הורים וחירום ביד ברגע שצריך",assignBtn:"יודעים בדיוק מה על כל חייל, כולל בהחזרה",fFault:"רואים בבת אחת מה צריך לתקן",fFree:"תופסים ציוד שאף אחד לא אחראי עליו",
    wcStore:"הדו\"ח יודע מה עליו ומה באיפסון",wrAllDone:"אחרי שהציוד הוחלף, סוגרים הכל בלחיצה",wrHistBtn:"בודקים מה כבר הוחלף ולמי",tkMoreBtn:"משימה עם תאריך ואחראי לא נשכחת",
    tkDoneBtn:"רואים מה כבר נסגר",tkClear:"מנקים את הרשימה ומשאירים רק מה שפתוח",puHistBtn:"רואים מי כבר ריצה ומה",glAll:"כשכולם עומדים בהישג, מסמנים בבת אחת",
    glEdit:"משנים את ההישג כשהדרישה משתנה",glOldBtn:"הישגים שעבר זמנם, למעקב",trAll:"כשכל המחלקה עשתה את האימון, מסמנים בבת אחת",ndReset:"מתחילים בדיקת ציוד חדשה לכלי",
    stRefresh:"מראה את הנתונים העדכניים",obAuto:"כל מי שחסר לו מספר ברזל מקבל אחד, בלי לחשב",bulkFlip:"שמות שנקלטו הפוך מתוקנים בבת אחת",obImg:"שולחים את הסידור לקבוצה כתמונה ברורה",
    tsAdd:"מספרי הורים וחירום זמינים לכל המפקדים ברגע שצריך",fbNew:"משהו מפריע או חסר? מבקשים ישר",scPrev:"חודש קודם",scNext:"חודש הבא",abPrev:"יום קודם",abNext:"יום הבא",
    prevM:"חודש קודם",nextM:"חודש הבא"};
  function tipFor(b){
    if(b.dataset.tip)return b.dataset.tip;
    if(b.id&&TIP_ID[b.id])return TIP_ID[b.id];
    const c=b.classList,t=(b.textContent||"").replace(/\s+/g," ").trim(),al=b.getAttribute("aria-label")||"";
    if(c.contains("chkadd"))return "יודעים תוך דקה שכולם עלו לאוטובוס, וכל המפקדים מסמנים ביחד";
    if(c.contains("wa"))return "עדכון מסודר לקבוצה בלחיצה, בלי לכתוב";
    if(c.contains("bell")||c.contains("rbell"))return "מה שדורש ממך טיפול כאן, כדי ששום דבר לא יתפספס";
    if(c.contains("back"))return "חזרה למסך הקודם";
    if(c.contains("edbtn"))return "טעית בהזנה? מתקנים במקום, בלי להתחיל מחדש";
    if(c.contains("xdel")||c.contains("mdel")||/^(🗑\s*)?מחיק/.test(t))return "מוחק. צריך שתי לחיצות, כדי שלא יימחק בטעות";
    if(b.dataset.slink==="req")return "החיילים מגישים בקש\"צ לבד, ואתה רק מאשר";
    if(b.dataset.slink==="wear")return "החיילים מדווחים בלאי לבד, ואתה מקבל רשימה מסודרת";
    if(b.dataset.slink==="info")return "החיילים ממלאים פרטים בעצמם, וחוסכים לך הקלדה";
    if(b.id==="gpLink")return "שואלים את כל המחלקה שאלה אחת, והפערים נאספים לבד";
    if(c.contains("pencil")&&/הגדרות/.test(al))return "מתאימים את המסך הזה לעבודה שלך";
    if(/^ביטול/.test(t))return "סגירה בלי לשמור";
    if(/^(שמירת|שמירה|הוספה|הוספת הפריט|שליחת בקשה)/.test(t))return "שומר, וכל המפקדים במסגרת רואים את אותו מידע";
    if(/^\+/.test(t))return "מוסיף "+t.replace(/^\+\s*/,"").replace(/^הוספת\s*/,"")+", וכל המפקדים רואים מיד";
    if(/^איפוס/.test(t))return "מתחילים ספירה חדשה מאפס";
    if(/^(סגירת|סיום)/.test(t))return "סוגר את החלון";
    if(al&&al!==t)return al;
    return "";
  }
  {let tipT=0,tipX=0,tipY=0,tipB=null,tipShown=0,bub=null;
    const hide=()=>{if(bub){bub.remove();bub=null;}};
    const show=b=>{const tx=tipFor(b);if(!tx)return false;hide();
      bub=el("div","tipbub",tx);bub.setAttribute("role","tooltip");document.body.append(bub);
      const r=b.getBoundingClientRect(),w=bub.offsetWidth,h=bub.offsetHeight,vw=innerWidth;
      let x=Math.min(vw-w-10,Math.max(10,r.left+r.width/2-w/2)),y=r.top-h-10;if(y<10){y=r.bottom+10;bub.classList.add("below");}
      bub.style.left=x+"px";bub.style.top=y+"px";bub.style.setProperty("--ax",Math.max(14,Math.min(w-14,r.left+r.width/2-x))+"px");
      try{haptic(true);}catch(_){}
      tipShown=Date.now();setTimeout(()=>{if(bub&&Date.now()-tipShown>=2800)hide();},3000);return true;};
    // buttons that move with a long press (tiles, the bottom bar, roll rows, ordering) keep their own long press
    const skip=n=>!!n.closest(".tabbar, .rollrow, .ocard, .lifting, [draggable=true]")||(!!n.closest("#homeTiles>.tile")&&!n.closest(".chkadd"));
    document.addEventListener("pointerdown",e=>{hide();const b=e.target.closest("button, a.linkbtn, [data-tip]");if(!b||b.disabled||skip(b))return;
      tipB=b;tipX=e.clientX;tipY=e.clientY;clearTimeout(tipT);tipT=setTimeout(()=>{if(tipB===b)show(b);},550);},true);
    const cancel=()=>{clearTimeout(tipT);tipB=null;};
    document.addEventListener("pointermove",e=>{if(tipB&&Math.hypot(e.clientX-tipX,e.clientY-tipY)>10)cancel();},true);
    ["pointerup","pointercancel","scroll"].forEach(k=>document.addEventListener(k,cancel,true));
    // the finger lifting after the explanation is not a tap
    document.addEventListener("click",e=>{if(tipShown&&Date.now()-tipShown<900){e.preventDefault();e.stopPropagation();tipShown=0;}},true);
    document.addEventListener("contextmenu",e=>{if(e.target.closest("button, a.linkbtn"))e.preventDefault();});}
  /* ---------- quick roll call: a short-lived check list on everyone's home screen ("עלייה לאוטובוס") ---------- */
  const CHK_PRE=["עלייה לאוטובוס","חזרה מהשטח","ספירת נשקים","קבלת ציוד"];
  const chkLive=()=>visRO(events).filter(x=>x.kind==="chk"&&(x.until||0)>Date.now()).sort((a,b)=>(b.at||0)-(a.at||0));
  const chkLeft=x=>{const m=Math.max(0,Math.ceil(((x.until||0)-Date.now())/60000));return m>=60?Math.floor(m/60)+" ש׳"+(m%60?" "+m%60+" ד׳":""):m+" ד׳";};
  const shortName=n=>{const t=String(n||"").trim().split(/\s+/);return t.length>2?t[0]+" "+t[t.length-1]:t.join(" ");};
  let chkT=0;
  // who belongs on a quick roll call right now: whoever was on it and is still here (or already marked), plus anyone of that
  // unit who came back since. Someone who became absent after it opened drops off by himself.
  function chkIds(x){const done=x.done||{},u=x.unit||{},inU=s=>{const p=s.unit||{};return ["b","g","p","m","k"].every(k=>!u[k]||p[k]===u[k]);};
    const L=(x.ids||[]).filter(id=>soldierById(id)&&(done[id]||!awayInfo(id)));const seen=new Set(L);
    vis(soldiers).forEach(s=>{if(!seen.has(s.id)&&!awayInfo(s.id)&&inU(s))L.push(s.id);});
    return L;}
  function chkCard(x,re){const ids=chkIds(x),done=x.done||{};const n=ids.filter(id=>done[id]).length,all=ids.length&&n===ids.length;
      const c=el("div","chkcard"+(all?" alldone":""));
      if(all){const ok=el("div","chkok");ok.append(el("span","chkv","✓"),el("b",null,"כולם "+chkPast(x.title)),el("span","mini",n+" מתוך "+ids.length+" · נסגר בעוד "+chkLeft(x)));c.append(ok);
        const cl=el("button","linkbtn","סגירה");cl.type="button";cl.onclick=()=>patch("events/"+x.id,{until:Date.now()});c.append(cl);return c;}
      const hd=el("div","chkhd");hd.append(el("b",null,x.title),el("span","chkcnt",n+"/"+ids.length));c.append(hd);
      const bar=el("div","chkbar"),f=el("i");f.style.width=(ids.length?n/ids.length*100:0).toFixed(1)+"%";bar.append(f);c.append(bar);
      c.append(el("div","mini","מסמנים מי ש"+chkPast(x.title)+" · נשאר "+chkLeft(x)+(x.addedByName?' · פתח: '+x.addedByName:"")));
      const g=el("div","chkgrid");
      // soldiers first, commanders at the end; a squad of more than 7 puts itself on top for its commander, the rest under a grey line
      const P=ids.map(id=>soldierById(id)).filter(Boolean),byName=(a,b)=>(a.name||"").localeCompare(b.name||"","he");
      const sol=P.filter(s=>!isCmdSoldier(s)),cmd=P.filter(isCmdSoldier).sort(byName),ms=mySoldier(),mySq=ms&&ms.squad||"";
      const mineAll=mySq?sol.filter(s=>s.squad===mySq):[],mine=mineAll.length>7?mineAll.sort(byName):[],rest=sol.filter(s=>!mine.includes(s)).sort((a,b)=>(a.squad||"ת").localeCompare(b.squad||"ת","he")||byName(a,b));
      const div=t=>{const d=el("div","chkdiv");if(t)d.append(el("span",null,t));g.append(d);};
      const order=[];if(mine.length){order.push(["h","כיתה "+mySq]);mine.forEach(s=>order.push(s));order.push(["h","שאר המחלקה"]);}
      rest.forEach(s=>order.push(s));if(cmd.length){order.push(["h","מפקדים"]);cmd.forEach(s=>order.push(s));}
      order.forEach(so=>{if(Array.isArray(so)){if(so[0]==="h")div(so[1]);return;}
        const on=!!done[so.id],b=el("button","chkp"+(on?" on":""));b.type="button";b.append(el("span","chki",on?"✓":""),el("span",null,String(so.nick||"").trim()||shortName(so.name)));
        b.onclick=async()=>{b.classList.toggle("on");b.firstChild.textContent=b.classList.contains("on")?"✓":"";
          const o={lastBy:uid};o["done."+so.id]=on?0:Date.now();if(!(await patch("events/"+x.id,o)))re();};
        g.append(b);});
      c.append(g);
      const ft=el("div","chkft");
      const all1=el("button","linkbtn","כולם ✓");all1.type="button";all1.onclick=()=>{const o={lastBy:uid};ids.forEach(id=>{if(!done[id])o["done."+id]=Date.now();});if(Object.keys(o).length>1)patch("events/"+x.id,o);};
      const end=el("button","linkbtn danger","ביטול");end.type="button";end.onclick=()=>patch("events/"+x.id,{until:Date.now()});
      ft.append(all1,end);c.append(ft);return c;}
  function renderChk(){
    let box=$("chkBox");const G=$("homeTiles");if(!G)return;
    if(!box){box=el("div","chkbox");box.id="chkBox";G.before(box);}
    box.textContent="";
    const L=chkLive();
    // clean up old ones I opened (an hour after they ended)
    visRO(events).filter(x=>x.kind==="chk"&&x.addedBy===uid&&(x.until||0)<Date.now()-36e5).forEach(x=>remove("events/"+x.id));
    clearTimeout(chkT);if(L.length)chkT=setTimeout(()=>{try{renderChk();}catch(_){}},30000);
    L.forEach(x=>box.append(chkCard(x,renderChk)));
    // the way in: a small "+ סימון מהיר" on the soldiers card
    {const t=document.querySelector('#homeTiles > .tile[href="#attend"]');if(t){let b=t.querySelector(".chkadd");
      if(!canWrite()||L.length){if(b)b.remove();}
      else if(!b){b=el("button","chkadd");b.type="button";b.setAttribute("aria-label","סימון נוכחות מהיר, למשל עלייה לאוטובוס");
        b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7l1.6 1.6L8.5 5.7M4 15l1.6 1.6 2.9-2.9"/><path d="M12 7.5h8M12 15.5h8"/></svg>';b.append(el("span",null,"סימון נוכחות מהיר"));
        const stop=e=>{e.stopPropagation();};b.addEventListener("pointerdown",stop);b.addEventListener("touchstart",stop,{passive:true});
        b.onclick=e=>{e.preventDefault();e.stopPropagation();openChkNew();};t.append(b);}
      // the topic's alert count sits in the same corner: the pill moves over to make room
      if(b&&b.isConnected){const ab=t.querySelector(".abadge");b.classList.toggle("withb",!!ab&&!ab.hidden);}}}
    box.hidden=!box.children.length;
  }
  // "עלייה לאוטובוס" → "עלו לאוטובוס" for the done line; otherwise "סומנו"
  const chkPast=t=>{t=String(t||"");const M=[[/^עלייה ל/,"עלו ל"],[/^חזרה /,"חזרו "],[/^קבלת /,"קיבלו "],[/^הגעה ל?/,"הגיעו "],[/^ספירת /,"נספרו ב"]];for(const [r,v] of M)if(r.test(t))return t.replace(r,v);return "סומנו";};
  const canWrite=()=>!!(me&&(memberOk()||isAdmin||isMaster))&&!asUser;
  // quick roll call in one gesture: hold the button, slide to an option, let go (a plain tap opens the full form)
  async function chkCreate(title,mins){const S=vis(soldiers),P=S.filter(x=>!awayInfo(x.id));
    if(!P.length){toast("אין אף אחד ברשימה");return false;}
    const unit=writeUnit();if(!unit){toast("בחרו קודם מסגרת מוצגת במסך הראשי");return false;}
    const ok=await write("events/"+newId(),{kind:"chk",title,ids:P.map(x=>x.id),done:{},until:Date.now()+(mins||20)*60000,unit,addedBy:uid,addedByName:(me&&me.name)||"",at:Date.now()});
    if(ok){try{renderChk();renderAttend();}catch(_){}toast("נפתח: "+title);}return ok;}
  {const QF=["עלייה לאוטובוס","ירידה מהאוטובוס","ספירה"],b=$("qfBtn");
    let fan=null,tm=null,sel=-1,bd=null,px=0,py=0,mv=false;
    const close=()=>{clearTimeout(tm);tm=null;if(fan){fan.remove();fan=null;}if(bd){bd.remove();bd=null;}};
    const pick=(x,y)=>{if(!fan)return;sel=-1;fan.querySelectorAll(".qo").forEach(o=>{const r=o.getBoundingClientRect();const on=x>=r.left-14&&x<=r.right+14&&y>=r.top-5&&y<=r.bottom+5;o.classList.toggle("on",on);if(on)sel=+o.dataset.i;});};
    const open=()=>{tm=null;try{haptic(true);}catch(_){}
      // the screen blurs and the options open around the finger itself: a dot where it touched, the options on a short arc right around it
      bd=el("div","qfbd");document.body.append(bd);fan=el("div","qfan");document.body.append(fan);
      const dot=el("div","qdot");dot.style.left=px+"px";dot.style.top=py+"px";fan.append(dot);
      // a short column right beside the finger, its middle at the finger's height (to the side that has room)
      const toLeft=px>innerWidth/2,O=QF.map((t,i)=>{const o=el("div","qo",t);o.dataset.i=i;fan.append(o);return o;});
      const w=Math.max(...O.map(o=>o.offsetWidth)),h=O[0].offsetHeight,g=10,H=O.length*h+(O.length-1)*g;
      let x=toLeft?px+28-w:px-28;x=Math.min(innerWidth-w-8,Math.max(8,x));
      let y=Math.min(innerHeight-H-8,Math.max(8,py-H/2));
      O.forEach((o,i)=>{o.style.width=w+"px";o.style.left=x+"px";o.style.top=(y+i*(h+g))+"px";});};
    if(b){b.addEventListener("pointerdown",e=>{sel=-1;mv=false;px=e.clientX;py=e.clientY;try{b.setPointerCapture(e.pointerId);}catch(_){}tm=setTimeout(open,230);});
      b.addEventListener("pointermove",e=>{if(Math.hypot(e.clientX-px,e.clientY-py)>8)mv=true;if(fan&&mv)pick(e.clientX,e.clientY);});
      b.addEventListener("pointerup",e=>{const was=!!fan;if(fan&&mv)pick(e.clientX,e.clientY);const i=sel;close();
        if(!was){openChkNew();return;}if(i>=0)chkCreate(QF[i],20);});
      b.addEventListener("pointercancel",close);b.addEventListener("contextmenu",e=>e.preventDefault());}}
  function openChkNew(){
    const b=sheet("סימון נוכחות מהיר");
    b.append(el("div","mini","מופיעה במסך הבית אצל כל המפקדים, וכל אחד יכול לסמן. כשכולם מסומנים היא נהיית ירוקה."));
    const L1=el("label","f","מה בודקים");const ti=el("input");ti.type="text";ti.maxLength=50;ti.value=CHK_PRE[0];L1.append(ti);b.append(L1);
    const pr=el("div","chips");CHK_PRE.forEach(t=>{const c=el("button","chipbtn",t);c.type="button";c.onclick=()=>{ti.value=t;};pr.append(c);});b.append(pr);
    const S=vis(soldiers);
    const L2=el("label","f","מי צריך להיות מסומן");const who=el("select");
    const sq=[...new Set(S.filter(x=>x.squad).map(x=>x.squad))].sort();
    [["here","מי שנמצא עכשיו ("+S.filter(x=>!awayInfo(x.id)).length+")"],["all","כולם ("+S.length+")"],["sol","רק חיילים, בלי מפקדים"],...sq.map(q=>["sq:"+q,"כיתה "+q])].forEach(([v,t])=>{const o=el("option",null,t);o.value=v;who.append(o);});
    L2.append(who);b.append(L2);
    const L3=el("label","f","כמה זמן היא מוצגת");const du=el("select");[[10,"10 דקות"],[20,"20 דקות"],[30,"חצי שעה"],[60,"שעה"],[120,"שעתיים"]].forEach(([v,t])=>{const o=el("option",null,t);o.value=v;du.append(o);});du.value="20";L3.append(du);b.append(L3);
    const er=el("p","err");er.hidden=true;
    const go=el("button","primary","פתיחת המשימה לכולם");go.type="button";
    go.onclick=async()=>{const title=ti.value.trim().replace(/\s+/g," ");if(!title){er.hidden=false;er.textContent="כתבו מה בודקים.";return;}
      const w=who.value;let P=S;if(w==="here")P=S.filter(x=>!awayInfo(x.id));else if(w==="sol")P=S.filter(x=>!isCmdSoldier(x)&&!awayInfo(x.id));else if(w.startsWith("sq:"))P=S.filter(x=>x.squad===w.slice(3)&&!awayInfo(x.id));
      if(!P.length){er.hidden=false;er.textContent="אין אף אחד ברשימה הזו.";return;}
      const unit=writeUnit();if(!unit){er.hidden=false;er.textContent="בחרו קודם מסגרת מוצגת במסך הראשי.";return;}
      go.disabled=true;
      const ok=await write("events/"+newId(),{kind:"chk",title,ids:P.map(x=>x.id),done:{},until:Date.now()+(+du.value)*60000,unit,addedBy:uid,addedByName:(me&&me.name)||"",at:Date.now()});
      go.disabled=false;if(ok){closeSheet();renderChk();location.hash="attend";setTimeout(()=>{try{renderAttend();}catch(_){}},80);}};
    const cn=el("button","ghost","ביטול");cn.type="button";cn.onclick=closeSheet;
    b.append(er,go,cn);
  }
  // a home card's list: full lines when everything fits, one line each when it doesn't, and a fade when even that is too much
  const dFitOne=box=>{if(!box.clientHeight)return;box.classList.add("dwrap");const over=()=>box.scrollHeight>box.clientHeight+2;
    if(over())box.classList.remove("dwrap");dFade(box);};
  // the list scrolls with a finger; the fade shows only while there is more below
  const dFade=box=>box.classList.toggle("fade",box.scrollTop+box.clientHeight<box.scrollHeight-2);
  const dFitRO=window.ResizeObserver?new ResizeObserver(es=>es.forEach(e=>dFitOne(e.target))):null;
  // the two small cards always sit side by side, as tall as the shorter one's text (never empty space);
  // whatever doesn't fit in the taller one scrolls inside it with a fade
  let dPairW=0;addEventListener("resize",()=>{if(innerWidth!==dPairW){dPairW=innerWidth;dPair();}});
  function dPair(){const D=$("homeDash");if(!D||!D.offsetParent)return;const C=[...D.querySelectorAll(":scope > .dcard.dneed")];if(C.length!==2)return;
    const L=C.map(c=>c.querySelector(".dlist"));if(L.some(x=>!x))return;
    L.forEach(l=>l.style.maxHeight="none");D.classList.add("meas");
    const h=C.map(c=>c.getBoundingClientRect().height),lh=L.map(l=>l.getBoundingClientRect().height);
    const T=Math.max(Math.min(h[0],h[1]),170);
    L.forEach((l,i)=>{l.style.maxHeight=Math.max(60,T-(h[i]-lh[i]))+"px";});D.classList.remove("meas");
    L.forEach(l=>dFitOne(l));}
  function dFit(box){box.classList.add("dwrap");box.addEventListener("scroll",()=>dFade(box),{passive:true});if(dFitRO)dFitRO.observe(box);if(box.isConnected)dFitOne(box);else requestAnimationFrame(()=>dFitOne(box));}

  /* ---------- developer → a unit: a targeted notice about something its commanders still need to do, with the button that does it ---------- */
  const NUDGE_ACTS={
    info:{l:'שליחת קישור לחיילים למילוי פרטים',go:()=>openSoldierLink("info")},
    att:{l:"פתיחת סימון נוכחות",go:()=>{location.hash="attend";}},
    imp:{l:'ייבוא חיילים ואמל"ח מקובץ',go:()=>{location.hash="soldiers";setTimeout(()=>$("openImp").click(),80);}},
    tz:{l:'פתיחת מסך האמל"ח',go:()=>{location.hash="verify";}},
    sol:{l:"פתיחת ניהול חיילים",go:()=>{location.hash="soldiers";}},
    reqs:{l:'פתיחת הבקש"צים',go:()=>{location.hash="reqs";}},
    tasks:{l:"פתיחת המשימות",go:()=>{location.hash="tasks";}},
    fit:{l:"פתיחת כושר",go:()=>{location.hash="fit";}},
    sched:{l:'פתיחת הלו"ז',go:()=>{location.hash="sched";}},
    wear:{l:"שליחת קישור בלאי לחיילים",go:()=>openSoldierLink("wear")},
    rqlink:{l:'שליחת קישור בקש"צ לחיילים',go:()=>openSoldierLink("req")},
    "":{l:"",go:null}};
  const ndHidden=()=>{try{return JSON.parse(localStorage.getItem("mp-nudge-x")||"[]");}catch(_){return [];}};
  // personal details count as filled when the soldier has a phone number
  const infoMissing=u=>{const p=u&&u.path||{},inU=s=>{const q=s.unit||{};return ["b","g","p","m","k"].every(k=>!p[k]||q[k]===p[k]);};
    const S=soldiers.filter(s=>inU(s)&&!isCmdSoldier(s));return {tot:S.length,miss:S.filter(s=>!String(s.phone||"").trim()).length};};
  function renderNudges(D){
    let box=$("nudgeBox");if(!box){box=el("div","nudges");box.id="nudgeBox";D.parentNode.insertBefore(box,D);}
    box.textContent="";const X=ndHidden(),shown=[];
    const L=visRO(events).filter(x=>x.kind==="nudge"&&!x.off&&!X.includes(x.id)&&(!x.until||x.until>Date.now())).sort((a,b)=>(b.at||0)-(a.at||0));
    L.forEach(x=>{
      // a details nudge clears itself once every soldier has filled in
      // a notice about a gap disappears by itself once the gap is closed
      {const u=unitById(x.unitId);if(u){if(x.gap&&!/^(join|idle)$/.test(x.gap)&&!unitGaps(u).some(g=>g.id===x.gap))return;
        if(!x.gap&&x.act==="info"){const m=infoMissing(u);if(m.tot&&!m.miss)return;}}}
      shown.push(x);
      const c=el("div","nudge");c.append(icon("bell","ndic"));const t=el("div","ndt");t.append(el("b",null,x.title||""),el("p",null,x.body||""));c.append(t);
      const r=el("div","ndr");const A=NUDGE_ACTS[x.act||""];
      if(A&&A.go){const go=el("button","primary sm",A.l);go.type="button";go.onclick=A.go;r.append(go);}
      const no=el("button","ghost sm","הבנתי");no.type="button";no.onclick=()=>{const H=ndHidden();H.push(x.id);try{localStorage.setItem("mp-nudge-x",JSON.stringify(H.slice(-200)));}catch(_){}renderNudges(D);};
      r.append(no);t.append(r);box.append(c);});
    box.hidden=!box.children.length;
    nudgeFloat(shown,()=>renderNudges(D));}
  // a notice the commander hasn't seen yet floats over the app when he opens it, one at a time
  let ndFloatOn=false;
  const ndSeen=()=>{try{return JSON.parse(localStorage.getItem("mp-nudge-seen")||"[]");}catch(_){return [];}};
  function nudgeFloat(L,redraw){if(ndFloatOn||previewing()&&false)return;const S=ndSeen(),x=L.find(z=>!S.includes(z.id));if(!x||!$("v-home")||$("v-home").hidden)return;
    ndFloatOn=true;const seen=()=>{const s=ndSeen();s.push(x.id);try{localStorage.setItem("mp-nudge-seen",JSON.stringify(s.slice(-300)));}catch(_){}};
    const ov=el("div","ndfloat");ov.setAttribute("role","dialog");const c=el("div","ndfcard");ov.append(c);
    c.append(icon("bell","ndic"),el("b",null,x.title||""),el("p",null,x.body||""));
    const close=()=>{seen();ov.classList.add("out");setTimeout(()=>{ov.remove();ndFloatOn=false;redraw();},220);};
    const A=NUDGE_ACTS[x.act||""];
    if(A&&A.go){const go=el("button","primary",A.l);go.type="button";go.onclick=()=>{close();setTimeout(A.go,240);};c.append(go);}
    const later=el("button","ghost","אחר כך");later.type="button";later.onclick=close;
    const ok=el("button","linkbtn","הבנתי, לא להציג שוב");ok.type="button";ok.onclick=()=>{const H=ndHidden();H.push(x.id);try{localStorage.setItem("mp-nudge-x",JSON.stringify(H.slice(-200)));}catch(_){}close();};
    c.append(later,ok);ov.onclick=e=>{if(e.target===ov)close();};document.body.append(ov);}
  // every gap a unit has, worked out from its own data: each becomes a ready notice (title, explanation, the button that fixes it)
  function unitGaps(u){if(!u)return [];const p=u.path||{},n=unitLabel(u),G=[];
    const inP=q=>{q=q||{};return ["b","g","p","m","k"].every(k=>!p[k]||q[k]===p[k]);};
    const S=soldiers.filter(s=>inP(s.unit)),SS=S.filter(s=>!isCmdSoldier(s)),C=S.filter(isCmdSoldier),W=weapons.filter(w=>inP(w.unit)),E=events.filter(x=>inP(x.unit)),t=todayKey();
    const add=(id,cnt,title,body,act)=>G.push({id,cnt,title,body,act});
    if(!S.length){add("imp",0,'אין עדיין רשימת חיילים','ב'+n+' עוד אין חיילים באפליקציה. הכי מהיר: מייבאים את קובץ הצל"ם או רשימת שמות (PDF, אקסל או טקסט מהוואטסאפ), והאפליקציה מסדרת לבד.',"imp");return G;}
    const ph=SS.filter(s=>!String(s.phone||"").trim()).length;
    if(ph)add("info",ph,"חסרים פרטים אישיים של חיילים",ph+" מתוך "+SS.length+" חיילים ב"+n+" עוד לא מילאו טלפון, כתובת ופרטי הורים. שולחים את הקישור בקבוצת הוואטסאפ של המחלקה, וכל חייל ממלא בעצמו מהטלפון, בלי להתקין. הפרטים מגיעים אליכם לאישור.","info");
    const pid=S.filter(s=>!String(s.num||"").trim()).length;
    if(pid)add("pid",pid,"חסרים מספרים אישיים",pid+" אנשים ב"+n+" בלי מספר אישי. בלי מספר אישי קשה לזהות אותם בייבוא ובדוחות. נכנסים לחייל ומוסיפים, או מייבאים שוב את הצל\"ם.","sol");
    // squads are a field on the soldier; only a gap where the platoon already uses squads
    const hasSq=!p.k&&SS.some(s=>String(s.squad||"").trim());
    const nosq=hasSq?SS.filter(s=>!String(s.squad||"").trim()).length:0;
    if(nosq)add("squad",nosq,"חיילים בלי כיתה",nosq+" חיילים ב"+n+" לא משויכים לכיתה. כשכל חייל בכיתה שלו, כל מ\"כ רואה את שלו, ודוח 1 ונוכחות מסתדרים לפי כיתות.","sol");
    if(!W.length)add("now",0,'אין אמל"ח באפליקציה','ב'+n+' עוד לא הוזן אמל"ח. מייבאים את קובץ הצל"ם, והנשקים מתחברים לחיילים לבד.',"imp");
    else{
      const nogun=SS.filter(s=>!W.some(w=>w.owner===s.id&&isGun(w))).length;
      if(nogun)add("nogun",nogun,'חיילים בלי נשק חתום',nogun+" חיילים ב"+n+" בלי נשק אישי חתום. בודקים אם הם באמת בלי נשק, או שהחתימה לא הוזנה.","tz");
      const free=W.filter(w=>!w.owner).length;
      if(free)add("free",free,'אמל"ח שלא חתום על אף אחד',free+' פריטי אמל"ח ב'+n+' לא חתומים על אף חייל. מחתימים אותם או מסמנים מה באחסון.',"tz");
      const ns=SS.reduce((k,s)=>k+(sightGaps(s.id).length?1:0),0);
      if(ns)add("sight",ns,"נשקים בלי כוונת",ns+" חיילים ב"+n+" עם נשק שאין עליו כוונת מורכבת. מוסיפים את הכוונת או מסמנים שהנשק בלי כוונת.","tz");}
    const pr=requests.filter(r=>inP(r.unit)&&isPend(r)&&(r.at||0)<Date.now()-864e5).length;
    if(pr)add("reqs",pr,'בקש"צים שמחכים יותר מיום',pr+' בקש"צים ב'+n+' מחכים לתשובה יותר מיממה. החיילים מחכים: מאשרים או דוחים.',"reqs");
    const late=E.filter(x=>x.kind==="task"&&!x.done&&x.due&&x.due<t).length;
    if(late)add("tasks",late,"משימות באיחור",late+" משימות ב"+n+" עברו את תאריך היעד. מסיימים, דוחים את התאריך או מוחקים מה שכבר לא רלוונטי.","tasks");
    if(!E.some(x=>x.kind==="fit"))add("fit",0,"עוד לא הוזנו תוצאות כושר","ב"+n+" אין עדיין תוצאות כושר. מזינים את המבדק האחרון, ואפשר לעקוב אחרי השיפור של כל חייל.","fit");
    const wk=key(new Date(Date.now()+7*864e5)),wb=key(new Date(Date.now()-7*864e5));
    if(!E.some(x=>x.start&&/^\d/.test(x.start)&&(x.date||"")>=wb&&(x.date||"")<=wk))add("sched",0,'הלו"ז ריק','ב'+n+' אין פעילויות בלו"ז השבוע. כשהלו"ז מוזן, מסך הבית מראה מה עכשיו ומה הבא, וכולם מסונכרנים.',"sched");
    if(!E.some(x=>x.kind==="wear")&&SS.length)add("wear",0,"דיווח בלאי מהחיילים","ב"+n+" עוד לא התקבל אף דיווח בלאי. שולחים לחיילים את קישור הבלאי, והם מדווחים לבד בלי להתקין.","wear");
    const ms=v=>v?(v.toMillis?v.toMillis():+v):0;
    const M=allMembers.filter(m=>m.unitId===u.id||(m.unit&&inP(m.unit)));
    const stale=M.filter(m=>!ms(m.lastSeen)||ms(m.lastSeen)<Date.now()-14*864e5).length;
    if(M.length&&stale===M.length)add("idle",M.length,"אף מפקד לא נכנס שבועיים","אף אחד מהמפקדים ב"+n+" לא נכנס לאפליקציה בשבועיים האחרונים. כדאי לחזור לעדכן נוכחות, בקש\"צים ואמל\"ח.","att");
    return G;}
  function nudgeCompose(){
    const b=sheet("התראה למסגרת");
    b.append(el("div","mini","בוחרים מסגרת ונושא. המפקדים שלה יקבלו התראה לטלפון וכרטיס במסך הבית, עם כפתור שעושה בדיוק את מה שצריך."));
    const sel=el("select");const lu=el("label","f","מסגרת");lu.append(sel);unitOptions(sel,curView()!=="*"&&unitById(curView())?curView():undefined);b.append(lu);
    const gbox=el("div","ngaps");b.append(el("h3","d1h","פערים שנמצאו"),gbox);
    let gsel=new Set();
    const drawGaps=()=>{gbox.textContent="";const G=unitGaps(unitById(sel.value));gsel=new Set(G.map(g=>g.id));
      if(!G.length){gbox.append(el("div","mini","לא נמצאו פערים במסגרת הזאת."));}
      G.forEach(g=>{const r=el("button","vfmr on");r.type="button";const ck=el("span","vfmck","✓");
        const tx=el("span","ngtx");tx.append(el("b",null,g.title),el("span","mini",g.body));r.append(ck,tx);
        r.onclick=()=>{const on=!gsel.has(g.id);on?gsel.add(g.id):gsel.delete(g.id);r.classList.toggle("on",on);ck.textContent=on?"✓":"";gs.textContent=gsel.size?"שליחת "+gsel.size+(gsel.size===1?" התראה":" התראות"):"בחרו פער";gs.disabled=!gsel.size;};
        gbox.append(r);});
      gs.textContent=G.length?"שליחת "+G.length+(G.length===1?" התראה":" התראות"):"אין מה לשלוח";gs.disabled=!G.length;};
    const gs=el("button","primary","");gs.type="button";
    gs.onclick=async()=>{const u=unitById(sel.value);const G=unitGaps(u).filter(g=>gsel.has(g.id));if(!G.length)return;gs.disabled=true;
      let n=0;for(const g of G){if(await write("events/"+newId(),{kind:"nudge",unit:Object.assign({},u.path),unitId:u.id,gap:g.id,title:g.title,body:g.body,act:g.act,addedBy:uid,at:Date.now(),until:Date.now()+14*864e5}))n++;}
      closeSheet();toast("נשלחו "+n+" התראות ל"+unitLabel(u));};
    b.append(gs);
    b.append(el("h3","d1h","או התראה בנוסח חופשי"));
    const T={"":"טקסט חופשי",info:"פרטים אישיים חסרים",att:"נוכחות לא נבדקת",imp:"אין חיילים או אמל\"ח",tz:"אמל\"ח לא מעודכן"};
    const ts=el("select");Object.entries(T).forEach(([k,v])=>{const o=el("option",null,v);o.value=k;ts.append(o);});const lt=el("label","f","נושא");lt.append(ts);b.append(lt);
    const ti=el("input");ti.type="text";ti.maxLength=70;const l1=el("label","f","כותרת");l1.append(ti);
    const bo=el("textarea");bo.rows=4;bo.maxLength=400;const l2=el("label","f","הסבר");l2.append(bo);b.append(l1,l2);
    const stat=el("div","mini");b.append(stat);
    const fill=()=>{const u=unitById(sel.value),k=ts.value,n=u?unitLabel(u):"";stat.textContent="";
      if(k==="info"){const m=infoMissing(u);ti.value="חסרים פרטים אישיים של חיילים";
        bo.value=(m.miss?m.miss+" מתוך "+m.tot+" חיילים ב"+n+" עוד לא מילאו טלפון, כתובת ופרטי הורים.":"כדאי שכל החיילים ב"+n+" ימלאו טלפון, כתובת ופרטי הורים.")+" לוחצים על הכפתור כאן, שולחים את הקישור בקבוצת הוואטסאפ של המחלקה, וכל חייל ממלא בעצמו מהטלפון, בלי להתקין. הפרטים מגיעים אליכם לאישור.";
        stat.textContent=m.tot?"כרגע: "+(m.tot-m.miss)+" מתוך "+m.tot+" מילאו. כשכולם ימלאו, הכרטיס ייעלם לבד.":"";}
      else if(k==="att"){ti.value="סימון נוכחות יומי";bo.value="הנוכחות ב"+n+" לא נבדקת. פעם ביום פותחים את מסך החיילים ומסמנים מי נמצא. לוקח דקה, ומזין את דוח 1 ואת מסך הבית.";}
      else if(k==="imp"){ti.value='להכניס את החיילים והאמל"ח';bo.value='ב'+n+' עוד אין רשימת חיילים או אמל"ח. הכי מהיר: מייבאים את קובץ הצל"ם או רשימת השמות (PDF, אקסל או טקסט מהוואטסאפ), והאפליקציה מסדרת לבד.';}
      else if(k==="tz"){ti.value='לעדכן את האמל"ח';bo.value='יש ב'+n+' פריטי אמל"ח בלי חותם או עם התראות פתוחות. נכנסים למסך האמל"ח ומטפלים בהתראות לפי הסדר.';}
      else{ti.value="";bo.value="";}};
    sel.onchange=()=>{fill();drawGaps();};ts.onchange=fill;fill();drawGaps();
    const er=el("p","err");er.hidden=true;er.id="ndErr";const sv=el("button","primary","שליחה");sv.type="button";
    sv.onclick=async()=>{const u=unitById(sel.value);if(!ti.value.trim()){showErr("ndErr","כתבו כותרת.");ti.focus();return;}if(!u){showErr("ndErr","בחרו מסגרת.");return;}
      sv.disabled=true;const ok=await write("events/"+newId(),{kind:"nudge",unit:Object.assign({},u.path),unitId:u.id,title:ti.value.trim(),body:bo.value.trim(),act:ts.value,addedBy:uid,at:Date.now(),until:Date.now()+14*864e5},"ndErr");
      sv.disabled=false;if(ok){closeSheet();toast("נשלח ל"+unitLabel(u));}};
    b.append(er,sv);
    // what was already sent: switch off
    const S=visRO(events).filter(x=>x.kind==="nudge"&&!x.off).sort((a,c)=>(c.at||0)-(a.at||0));
    if(S.length){b.append(el("h3","d1h","פעילות עכשיו"));S.forEach(x=>{const r=el("div","rep1xr");r.append(el("b",null,x.title),el("span","rep1xg",unitLabel(unitById(x.unitId))||""));
      const off=el("button","linkbtn danger","הפסקה");off.type="button";off.onclick=async()=>{if(await patch("events/"+x.id,{off:true})){r.remove();toast("הופסק");}};r.append(off);b.append(r);});}}
  function renderDash(){
    try{renderChk();}catch(e){console.warn("chk",e);}
    try{fmBtnRender();}catch(e){console.warn("fm",e);}
    const D=$("homeDash");if(!D)return;
    try{renderNudges(D);}catch(e){console.warn("nudge",e);}
    // data view: the soldiers card first, then the summary, then the other cards (all in one column)
    {const G=$("homeTiles"),hs=G.previousElementSibling;
      if(homeClassic){if(D.parentNode===G)$("todo").after(D);}else if(D.parentNode!==G)G.prepend(D);
      if(hs&&hs.classList.contains("hsec"))hs.hidden=!homeClassic;}
    if(homeClassic){D.hidden=true;return;}
    D.hidden=false;D.textContent="";const t=todayKey();
    const card=(title,count)=>{const c=el("div","dcard");const hd=el("div","dhead");hd.append(el("b",null,title));if(count)hd.append(el("span","dcount",String(count)));c.append(hd);return c;};
    const mrow=(c,lead,label,val,go,cls)=>{const r=el("button","dmrow"+(cls?" "+cls:""));r.type="button";r.append(lead,el("span","dml",label),el("b","dmv",val));r.onclick=go;c.append(r);};
    // 1. needs attention: the 3 topics that matter most right now (half width)
    {const ks=Object.keys(RUB).filter(k=>rubOn(k)&&!muted(k)&&(ALR[k]||[]).length);
      const rank=k=>{const L=ALR[k];return L.some(a=>a.lvl==="bad")?0:L.some(a=>a.lvl==="warn")?1:2;};
      // red (urgent) first; otherwise by how much the topic matters day to day, not by how many items it has
      ks.sort((a,b)=>(rank(a)===0?0:1)-(rank(b)===0?0:1)||topicPri(a)-topicPri(b));
      const tot=ks.reduce((n,k)=>n+ALR[k].length,0),c=card("דורש טיפול",tot);c.classList.add("dalert");
      if(!ks.length)c.append(el("div","dok","✓ אין דברים פתוחים"));
      else{
        // every topic with its own items under it; as much as fits in the card, the rest fades out
        c.classList.add("dneed");const hd=c.querySelector(".dhead");
        hd.style.cursor="pointer";hd.onclick=()=>openBell("home");
        const box=el("div","dlist");c.append(box);
        ks.forEach(k=>{mrow(box,el("i","ddot "+["bad","warn","info"][rank(k)]),RUB[k].n,String(ALR[k].length),()=>openBell(k),rank(k)===0?"bad":"");
          let I;
          if(k==="tasks")I=tkOpen().slice().sort((x,y)=>((x.due&&x.due<t)?0:1)-((y.due&&y.due<t)?0:1)||(x.pri||3)-(y.pri||3)).map(x=>[x.due&&x.due<t||x.pri===1?"bad":x.pri===2?"warn":"ok",x.title||""]);
          else I=ALR[k].map(x=>[x.lvl,String(x.t||"").replace(/^[^\p{L}\d]+/u,"")]);
          if(!I.length)return;const L=el("button","dtk");L.type="button";L.onclick=()=>k==="tasks"?(location.hash="tasks"):openBell(k);
          I.slice(0,3).forEach(([lv,tx])=>{const r=el("div","dtki");r.append(el("i","ddot "+lv),el("span",null,tx));L.append(r);});
          
          box.append(L);});
        dFit(box);}
      D.append(c);}
    // 2. today: a running schedule when there is one (what's on now, how long left, what's next), then the most useful facts
    {const c=card("היום"),L=[];let sched=false;
      // the whole card opens the לו"ז (its rows that lead elsewhere keep their own target)
      c.classList.add("dtap");c.setAttribute("role","link");c.tabIndex=0;c.querySelector(".dhead").append(el("span","dgo",'לו"ז ›'));
      c.addEventListener("click",e=>{if(e.target.closest("button")&&!e.target.closest(".drun"))return;location.hash="sched";});
      c.addEventListener("keydown",e=>{if(e.key==="Enter")location.hash="sched";});
      try{const R=schedRun(t),{P,ci,ni,pi,nm,endOf}=R;
        if(P.length&&(ci>=0||ni>=0)){sched=true;const box=el("button","drun");box.type="button";box.onclick=()=>{location.hash="sched";};
          if(pi>=0){const r=el("div","drprev");r.append(el("span","drt",P[pi].start),el("span","drn",P[pi].title));box.append(r);}
          if(ci>=0){const s0=R.m(P[ci].start),e0=endOf(ci),left=Math.max(0,e0-nm),pct=Math.min(100,Math.max(0,(nm-s0)/Math.max(1,e0-s0)*100));
            const r1=el("div","drnow");r1.append(el("span","drtag","עכשיו"),el("b",null,P[ci].title));box.append(r1);
            const bar=el("div","drbar"),fill=el("i");fill.style.width=pct.toFixed(1)+"%";bar.append(fill);box.append(bar);
            box.append(el("div","drleft",(left>=60?Math.floor(left/60)+" ש׳ "+(left%60?left%60+" ד׳":""):left+" ד׳")+" נותרו · עד "+(P[ci].end||(P[ci+1]&&P[ci+1].start)||"")));}
          (ni>=0?P.slice(ni,ni+4):[]).forEach((e,k)=>{const r=el("div","drnext"+(ci<0&&!k?" first":"")+(ci>=0?" dim":""));r.append(el("span","drt",e.start),el("span","drn",e.title));box.append(r);});
          c.append(box);}}catch(e){console.warn("run",e);}
      // today's movement: who leaves and who comes back today (requests and absences); otherwise whether attendance was checked
      {const S=vis(soldiers).filter(s=>!isCmdSoldier(s)),ids=new Set(S.map(s=>s.id)),d10=v=>String(v||"").slice(0,10);
        const R=vis(requests).filter(r=>r.status==="approved"&&ids.has(r.soldierId)),A=absEv().filter(x=>ids.has(x.soldierId));
        const lv=new Set(R.filter(r=>d10(r.from)===t).map(r=>r.soldierId).concat(A.filter(x=>d10(x.date||x.from)===t).map(x=>x.soldierId)));
        const bk=new Set(R.filter(r=>d10(r.to||r.from)===t&&d10(r.from)!==t).map(r=>r.soldierId).concat(A.filter(x=>d10(x.to)===t&&d10(x.date||x.from)!==t).map(x=>x.soldierId)));
        if(lv.size||bk.size)L.push(["out",[lv.size?"יוצאים היום "+lv.size:"",bk.size?"חוזרים "+bk.size:""].filter(Boolean).join(" · "),"","#attend"]);
        else if(S.length){const m=getMarks(rollKey("att")),here=S.filter(s=>!awayInfo(s.id)),ck=here.filter(s=>m.has(s.id)).length;
          L.push(["check","נוכחות",m.size?ck+"/"+here.length+" נבדקו":"לא נבדקה","#attend"]);}}
      if(rubOn("reqs")){const p=vis(requests).filter(r=>isPend(r)).length;if(p)L.push(["doc","ממתינים לאישור",String(p),"#reqs"]);}
      if(rubOn("tasks")){const O=tkOpen(),u=O.filter(x=>x.pri===1||(x.due&&x.due<=t)).length;if(u)L.push(["check","משימות דחופות",String(u),"#tasks"]);}
      if(rubOn("verify")){const f=vis(weapons).filter(w=>openFaults(w).length).length;if(f)L.push(["alert",'תקלות אמל"ח',String(f),"#weapons"]);}
      try{if(L.length<3&&calCfg.z){const dt=new Date(),P=prayTimes(dt,zmanim(dt));L.push(["clock","שחרית",P[0][3]+"′","#sched"]);}}catch(_){}
      L.forEach(([ic,lab,v,h])=>mrow(c,icon(ic,"dic"),lab,v,()=>{location.hash=h.slice(1);}));
      if(!L.length&&!sched)c.append(el("div","dok","יום שקט"));
      {const w=el("div","dlist");[...c.children].filter(x=>!x.classList.contains("dhead")).forEach(x=>w.append(x));c.append(w);c.classList.add("dneed");dFit(w);}
      D.append(c);}
    dPair();requestAnimationFrame(dPair);
  }
  /* ---------- home: every rubric card shows its own numbers (big number, a split bar, a short legend) ---------- */
  const TD_C={ok:"var(--ok)",warn:"var(--warn)",bad:"var(--danger)",info:"var(--info)",plum:"var(--plum)",teal:"var(--teal)",sand:"var(--sand)",steel:"var(--steel)",mute:"var(--line-2)"};
  function tdData(k){
    const t=todayKey(),pl=(n,one,many)=>n===1?one:n+" "+many;
    if(k==="attend"){const S=vis(soldiers).filter(s=>!isCmdSoldier(s));if(!S.length)return {empty:"אין חיילים עדיין",lab:hereWord()+" עכשיו"};
      const by=new Map();let out=0;S.forEach(s=>{const a=awayInfo(s.id);if(!a)return;out++;const g=a.tag||"בחוץ";by.set(g,(by.get(g)||0)+1);});
      const inB=S.length-out,m=getMarks(rollKey("att")),ck=S.filter(s=>!awayInfo(s.id)&&m.has(s.id)).length;
      const hw=hereWord();
      return {n:inB,of:S.length,lab:hw,segs:[[inB,"ok",hw]].concat([...by.entries()].sort((a,b)=>b[1]-a[1]).map(([g,n],i)=>[n,AWAY_C[i%AWAY_C.length],g])),
        note:m.size?ck+" סומנו בנוכחות":"הנוכחות היום עוד לא נבדקה"};}
    if(k==="verify"){const W=vis(weapons);if(!W.length)return {empty:'אין אמל"ח עדיין',lab:"פריטים"};
      const f=W.filter(w=>openFaults(w).length).length,un=W.filter(w=>!openFaults(w).length&&!w.owner&&!w.ownerMember).length;
      const T=new Map();W.forEach(w=>{const y=wType(w.type)||"אחר";T.set(y,(T.get(y)||0)+1);});
      return {n:W.length,lab:"פריטים",segs:[[W.length-f-un,"ok","תקין"],[un,"warn","לא חתום"],[f,"bad","בתקלה"]],
        note:[...T.entries()].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([y,n])=>y+" "+n).join(" · ")};}
    if(k==="tasks"){const O=tkOpen(),D=tkEv().filter(x=>x.done&&x.doneAt&&Date.now()-x.doneAt<7*864e5).length;
      if(!O.length)return {empty:"אין משימות פתוחות",lab:"פתוחות",note:D?pl(D,"משימה אחת","משימות")+" הושלמו השבוע":""};
      const late=O.filter(x=>x.due&&x.due<t).length;
      return {n:O.length,lab:"פתוחות",segs:[[O.filter(x=>x.pri===1).length,"bad","דחוף"],[O.filter(x=>x.pri===2).length,"warn","חשוב"],[O.filter(x=>x.pri!==1&&x.pri!==2).length,"info","בינוני"]],
        note:late?"⏰ "+late+" באיחור":D?D+" הושלמו השבוע":"",
        items:O.slice().sort((x,y)=>((x.due&&x.due<t)?0:1)-((y.due&&y.due<t)?0:1)||(x.pri||3)-(y.pri||3)).map(x=>[x.due&&x.due<t||x.pri===1?"bad":x.pri===2?"warn":"info",x.title||"",x.due&&x.due<t?"באיחור":x.due===t?"היום":x.due?shortD(x.due):""])};}
    if(k==="guard"){const E=gdEv(),now=Date.now(),g=E.find(x=>x.from<=now&&x.to>now),nx=E.filter(x=>x.from>now).pop();
      if(!g)return {n:nx?gdT(nx.from):"+",lab:nx?"מתחיל ביום "+gdDay(nx.from):'יצירת שבצ"ק'};
      const on=g.slots.filter(z=>z.s<=now&&z.e>now),nm=z=>(g.posts.find(p=>p.id===z.p)||{}).n||"";
      return {n:on.reduce((q,z)=>q+z.w.filter(Boolean).length,0),lab:"שומרים עכשיו",note:"הרשימה עד יום "+gdDay(g.to)+" "+gdT(g.to),items:on.map(z=>["ok",nm(z)+": "+z.w.map(s=>s?gdName(g,s):"חסר").join(", "),"עד "+gdT(z.e)])};}
    if(k==="goals"){const G=glEv(),act=G.filter(g=>!g.due||g.due>=t);if(!G.length)return {empty:"אין הישגים נדרשים",lab:"עומדים"};
      let ok=0,tot=0;act.forEach(g=>{const x=glStat(g);ok+=x.n;tot+=x.tot;});
      const nx=act.filter(g=>g.due).sort((a,b)=>a.due.localeCompare(b.due))[0];
      if(!act.length)return {empty:"אין הישגים פעילים",lab:"עומדים",note:G.length+" הסתיימו"};
      return {n:tot?Math.round(ok/tot*100)+"%":"—",lab:"עומדים",segs:[[ok,"ok","עומדים"],[tot-ok,"mute","עוד לא"]],note:pl(act.length,"הישג פעיל","הישגים פעילים")+(nx?" · הקרוב "+shortD(nx.due):"")};}
    if(k==="reqs"||k==="med"){const R=k==="reqs"?vis(requests):medEv(),from=key(new Date(Date.now()-30*864e5));
      const p=R.filter(r=>isPend(r)).length,out=R.filter(r=>r.status==="approved"&&reqOutNow(r)).length,
        up=R.filter(r=>r.status==="approved"&&r.from&&r.from>t).length,no=R.filter(r=>r.status==="rejected"&&((r.from||"")>=from)).length;
      if(!p&&!out&&!up)return {empty:k==="reqs"?'אין בקש"צים פתוחים':"אין פניות פתוחות",lab:"ממתינים לאישור",note:no?no+" נדחו החודש":""};
      return {n:p,lab:"ממתינים לאישור",segs:[[p,"warn","ממתינים"],[out,"info","בחוץ עכשיו"],[up,"ok","מאושרים קדימה"]]};}
    if(k==="absent"){const A=absEv().filter(x=>onDay(x,t)),R=vis(requests).filter(r=>r.status==="approved"&&r.from&&r.from<=t&&(r.to||r.from)>=t);
      if(!A.length&&!R.length)return {empty:"אין היעדרויות היום",lab:"היום"};
      const T=new Map();A.forEach(x=>{const y=x.absType||"היעדרות";T.set(y,(T.get(y)||0)+1);});if(R.length)T.set('בקש"צ',R.length);
      return {n:A.length+R.length,lab:"היום",segs:[...T.entries()].sort((a,b)=>b[1]-a[1]).map(([y,n],i)=>[n,AWAY_C[i%AWAY_C.length],y])};}
    if(k==="wear"){const W=wearEv(),o=W.filter(x=>x.status!=="done").length,d=W.filter(x=>x.status==="done"&&x.doneAt&&Date.now()-x.doneAt<30*864e5).length;
      if(!o)return {empty:"אין בלאי פתוח",lab:"פתוחים",note:d?d+" טופלו החודש":""};
      return {n:o,lab:"פתוחים",segs:[[o,"warn","פתוח"],[d,"ok","טופל החודש"]]};}
    if(k==="gaps"){const S=vis(soldiers).filter(s=>!isCmdSoldier(s)),g=S.filter(s=>sNotes(s).length).length,w=vis(weapons).filter(x=>(x.notes||"").trim()).length;
      if(!g&&!w)return {empty:"אין פערים פתוחים",lab:"חיילים עם פערים"};
      return {n:g,lab:"חיילים עם פערים",segs:[[g,"warn","עם פער"],[S.length-g,"ok","בלי"]],note:w?pl(w,'פריט אמל"ח אחד','פריטי אמל"ח')+" עם הערה":""};}
    if(k==="mk"){const T=mkTrainees(),R=mkRank(T,"day",todayKey());if(!T.length)return {empty:'לא נבחרו מ"כים מתרגלים',lab:'מ"כים מתרגלים'};
      const done=R.filter(r=>r.n).length;return {n:T.length,lab:'מ"כים מתרגלים',segs:[[done,"ok","הוערכו היום"],[T.length-done,"warn","עוד לא"]],note:R[0]&&R[0].n?"הכי טוב: "+cleanName(R[0].s.name)+" ★"+R[0].avg.toFixed(1):""};}
    if(k==="pun"){const O=punOpen();if(!O.length)return {empty:"אין מענים פתוחים",lab:"חיילים עם מענים"};
      const c=ty=>O.filter(x=>x.ptype===ty).length;
      return {n:new Set(O.map(x=>x.soldierId)).size,lab:"חיילים עם מענים",segs:[[c("hours"),"warn","שעות"],[c("day"),"sand","ימים"],[c("shabbat"),"bad","שבתות"],[c("other"),"steel","אחר"]]};}
    if(k==="nmr"||k==="veh"||k==="tank"||k==="cont"){const L=kindEv(k);if(!L.length)return {empty:k==="veh"?"אין רכבים":k==="tank"?"אין טנקים":k==="cont"?"אין מכולות":"אין כלים",lab:"תקינים"};
      const f=L.filter(x=>openFaults(x).length).length,nf=L.reduce((s,x)=>s+openFaults(x).length,0);
      return {n:L.length-f,of:L.length,lab:"תקינים",segs:[[L.length-f,"ok","תקין"],[f,"bad","עם תקלה"]],note:nf?pl(nf,"תקלה פתוחה","תקלות פתוחות"):"אין תקלות פתוחות"};}
    if(k==="orbat"&&obArmor()){const d=obData(),P=vis(soldiers),seats=d.crews.length*4,n=d.crews.reduce((a,c)=>a+CREW_SEATS.filter(([kk])=>c.s[kk]&&P.some(s=>s.id===c.s[kk])).length,0);
      if(!d.crews.length)return {empty:"אין טנקים",lab:"משובצים"};
      return {n,of:seats,lab:"משובצים",segs:[[n,"ok","משובץ"],[seats-n,"mute","מקום פנוי"]],note:d.crews.length+" טנקים"};}
    if(k==="orbat"){const P=vis(soldiers);if(!P.length)return {empty:"אין חיילים עדיין",lab:"ממוספרים"};const n=P.filter(s=>s.iron).length;
      return {n,of:P.length,lab:"ממוספרים",segs:[[n,"ok","ממוספר"],[P.length-n,"mute","עוד לא"]]};}
    if(k==="fit"){const E=fitEv();if(!E.length)return {empty:"אין מדידות",lab:"נמדדו"};
      const last=E.slice().sort((a,b)=>(b.date||"").localeCompare(a.date||"")||(b.at||0)-(a.at||0))[0],S=fitSoldiers("*");
      const did=S.filter(s=>{const v=(last.results||{})[s.id];return v!=null&&v!=="";}).length;
      return {n:did,of:S.length,lab:"נמדדו",segs:[[did,"teal","נמדדו"],[S.length-did,"mute","לא נמדדו"]],note:last.act+" · "+shortD(last.date)};}
    if(k==="tash"){const S=vis(soldiers).filter(s=>!isCmdSoldier(s));if(!S.length)return {empty:"אין חיילים עדיין",lab:"פרטים מלאים"};
      const H=S.map(tsHas),full=H.filter(h=>h.par&&h.em&&h.addr).length,nn=H.filter(h=>h.note).length;
      return {n:full,of:S.length,lab:"פרטים מלאים",segs:[[full,"ok","מלא"],[S.length-full,"warn","חסר"]],note:nn?nn+' עם ת"ש':""};}
    if(k==="sched"){const U=unitEv().filter(x=>onDay(x,t)),R=schedRun(t),P=R.P;
      if(P.length){const {ci,ni,pi}=R,done=P.filter((_,i)=>i!==ci&&R.endOf(i)<=R.nm).length,left=P.length-done-(ci>=0?1:0);
        return {n:left,of:P.length,lab:"נשארו היום",run:{prev:pi>=0?P[pi]:null,now:ci>=0?P[ci]:null,next:ni>=0?P[ni]:null},segs:[[done,"mute","עברו"],[ci>=0?1:0,"plum","עכשיו"],[left,"info","בהמשך"]]};}
      if(!U.length)return {empty:'אין לו"ז להיום',lab:"אירועים היום"};
      if(!P.length)return {n:U.length,lab:"אירועים היום",segs:[[U.length,"plum","היום"]]};
      const pos=nowPos(P,t),cur=pos.label==="עכשיו"?pos.cur:-1,doneN=pos.label==="הסתיים"?P.length:Math.max(cur,0),nx=cur>=0?P[cur+1]:pos.label==="בקרוב"?P[0]:null;
      return {n:P.length-doneN-(cur>=0?1:0),of:P.length,lab:"נשארו היום",segs:[[doneN,"mute","עברו"],[cur>=0?1:0,"plum","עכשיו"],[P.length-doneN-(cur>=0?1:0),"info","בהמשך"]],
        note:cur>=0?"עכשיו: "+P[cur].title:nx?"הבא: \u2066"+nx.start+"\u2069 "+nx.title:'הלו"ז של היום הסתיים'};}
    return undefined;
  }
  /* ---------- a small picture per topic: a ring for "how it splits", 7 bars for "the coming week", a strip for "today's schedule" ---------- */
  const HEB_D="אבגדהוש";
  // Developer-only "animated dials" mode (localStorage mp-dial, this phone only): rings become a 300° sweep of short
  // radial ticks with the gap at the bottom, mirrored so it fills right to left; ticks light up one after another on a power3-out schedule and the centre counts up.
  // the Apple look is a developer switch: drop it on any phone where the account is not the developer
  function appleGuard(){if(!realAdmin&&document.documentElement.classList.contains("apple")){document.documentElement.classList.remove("apple");try{localStorage.setItem("mp-apple","0");}catch(_){}}}
  let DIAL_F=null;function dialOn(){if(!realAdmin)return false;if(DIAL_F===null){try{DIAL_F=localStorage.getItem("mp-dial")==="1";}catch(_){DIAL_F=false;}}return DIAL_F;}
  function vzDial(segs,center,sub,empty){
    const N=40,R=50,r1=R-3,r0=R-13,tot=segs.reduce((a,[n])=>a+n,0);let acc=0;
    const bounds=segs.map(([n,c])=>{acc+=tot?n/tot:0;return [acc,TD_C[c]||c];}),track=[],lit={};
    for(let i=0;i<N;i++){const a=(-240+i/(N-1)*300)*Math.PI/180,d="M"+(R-Math.cos(a)*r0).toFixed(1)+" "+(R+Math.sin(a)*r0).toFixed(1)+"L"+(R-Math.cos(a)*r1).toFixed(1)+" "+(R+Math.sin(a)*r1).toFixed(1);
      track.push(d);if(tot&&!empty){const f=(i+.5)/N,b=bounds.find(x=>f<=x[0]+1e-9)||bounds[bounds.length-1];(lit[b[1]]=lit[b[1]]||[]).push(d);}}
    const mid="vdm"+(++vzDialN);
    let p='<svg viewBox="0 0 100 100" aria-hidden="true"><path d="'+track.join("")+'" stroke-width="2.6" stroke-linecap="round" style="stroke:var(--line)"/>';
    if(Object.keys(lit).length){
      let md="";for(let j=0;j<=60;j++){const a=(-244+j/60*308)*Math.PI/180;md+=(j?"L":"M")+(R-Math.cos(a)*43).toFixed(1)+" "+(R+Math.sin(a)*43).toFixed(1);}
      p+='<mask id="'+mid+'"><path class="vdmc" d="'+md+'" fill="none" stroke="#fff" stroke-width="20" pathLength="100" stroke-dasharray="100 100"/></mask><g mask="url(#'+mid+')">';
      Object.keys(lit).forEach(c=>{p+='<path d="'+lit[c].join("")+'" stroke-width="2.6" stroke-linecap="round" style="stroke:'+c+'"/>';});p+="</g>";}
    p+="</svg>";
    const w=el("div","vz vring vdial");w.innerHTML=p;
    if(vzAnim){const m=w.querySelector(".vdmc");if(m)m.animate([{strokeDashoffset:100},{strokeDashoffset:0}],{duration:1600,easing:M_OUT,fill:"backwards"});}
    const cn=el("div","vcen");
    if(empty){cn.append(el("b","vok","✓"));}else{const b=el("b",null,center);cn.append(b);if(sub)cn.append(el("span",null,sub));if(vzAnim)countUp(b,String(center),1600);}
    w.append(cn);return w;}
  let vzDialN=0;
  function vzRing(segs,center,sub,empty){
    if(dialOn())return vzDial(segs,center,sub,empty);
    const C=2*Math.PI*40,tot=segs.reduce((a,[n])=>a+n,0);let p='<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="40" fill="none" style="stroke:var(--line)" stroke-width="11"/>';
    if(tot&&!empty){const gap=segs.length>1?2.6:0;let at=0;
      segs.forEach(([n,c])=>{const len=Math.max(n/tot*C-gap,0.8),fin=len.toFixed(2)+" "+(C-len).toFixed(2),st=vzAnim?" 0 "+C.toFixed(2):fin;
        p+='<circle class="vseg" data-f="'+fin+'" data-d="'+Math.round(250+750*n/tot)+'" data-b="'+Math.round(150+900*at/C)+'" cx="50" cy="50" r="40" fill="none" stroke-width="11" style="stroke:'+(TD_C[c]||c)+'" stroke-dasharray="'+fin+'" stroke-dashoffset="'+(-at).toFixed(2)+'" transform="rotate(-90 50 50)"/>';at+=n/tot*C;});}
    p+="</svg>";
    const w=el("div","vz vring"+(vzAnim?" anim":""));w.innerHTML=p;
    if(vzAnim)w.querySelectorAll(".vseg").forEach(c=>wa(c,[{strokeDasharray:"0 "+C.toFixed(2)},{strokeDasharray:c.dataset.f}],{duration:+c.dataset.d,delay:+c.dataset.b,easing:"cubic-bezier(.25,.8,.25,1)",fill:"backwards"}));
    const cn=el("div","vcen");
    if(empty){cn.append(el("b","vok","✓"));}else{cn.append(el("b",null,center));if(sub)cn.append(el("span",null,sub));}
    if(vzAnim)wa(cn,[{opacity:0},{opacity:1}],{duration:450,delay:500,fill:"backwards"});
    w.append(cn);return w;}
  function vzWeek(rows,note){ // rows: [{d:Date,a:n,b:n}] today first; drawn right to left
    const max=Math.max(1,...rows.map(r=>r.a+(r.b||0))),H=46,base=56;let p='<svg viewBox="0 0 116 74" aria-hidden="true">';
    p+='<line x1="0" x2="116" y1="'+(base+.5)+'" y2="'+(base+.5)+'" style="stroke:var(--line)" stroke-width="1"/>';
    rows.forEach((r,i)=>{const x=116-(i+1)*16.4+3,ha=r.a/max*H,hb=(r.b||0)/max*H,tot=r.a+(r.b||0);
      if(dialOn()){const tk=(y0,h,c,j)=>{let q="";for(let y=y0+h-3;y>=y0-.01;y-=4.5)q+='<rect class="vb" x="'+x.toFixed(1)+'" y="'+y.toFixed(1)+'" width="11" height="3" rx="1" style="fill:'+c+';--i:'+j+'"/>';return q;};
        if(ha>0)p+=tk(base-ha,ha,"var(--fg)",i);if(hb>0)p+=tk(base-ha-hb-(ha>0?1.5:0),hb,"var(--dacc)",i+1);}else{
      if(ha>0)p+='<rect class="vb" x="'+x.toFixed(1)+'" y="'+(base-ha).toFixed(1)+'" width="11" height="'+ha.toFixed(1)+'" rx="2.5" style="fill:var(--info);--i:'+i+'"/>';
      if(hb>0)p+='<rect class="vb" x="'+x.toFixed(1)+'" y="'+(base-ha-hb-(ha>0?1.5:0)).toFixed(1)+'" width="11" height="'+hb.toFixed(1)+'" rx="2.5" style="fill:var(--warn);--i:'+(i+1)+'"/>';}
      if(!tot)p+='<rect x="'+x.toFixed(1)+'" y="'+(base-2)+'" width="11" height="2" rx="1" style="fill:var(--line-2)"/>';
      if(tot)p+='<text class="vt" style="--i:'+i+'" x="'+(x+5.5).toFixed(1)+'" y="'+(base-ha-hb-(ha&&hb?1.5:0)-3).toFixed(1)+'" text-anchor="middle" font-size="9" font-weight="700" style="fill:var(--fg)">'+tot+'</text>';
      p+='<text x="'+(x+5.5).toFixed(1)+'" y="70" text-anchor="middle" font-size="9.5" style="fill:'+(i?"var(--muted)":"var(--fg)")+'" font-weight="'+(i?400:700)+'">'+(i?HEB_D[r.d.getDay()]:"היום")+'</text>';});
    p+="</svg>";const w=el("div","vz vweek"+(vzAnim?" anim":""));w.innerHTML=p;
    if(vzAnim){w.querySelectorAll(".vb").forEach(r=>{const i=+getComputedStyle(r).getPropertyValue("--i")||+(r.getAttribute("style").match(/--i:(\d+)/)||[0,0])[1];wa(r,[{transform:"scaleY(0)"},{transform:"scaleY(1)"}],{duration:650,delay:150+i*70,easing:M_OUT,fill:"backwards"});});
      w.querySelectorAll(".vt").forEach(r=>{const i=+(r.getAttribute("style").match(/--i:(\d+)/)||[0,0])[1];wa(r,[{opacity:0},{opacity:1}],{duration:350,delay:550+i*70,fill:"backwards"});});}
    return w;}
  function vzDay(P){ // today's pasted schedule on a 06–23 strip, now marked
    const m=s=>{const [h,mm]=String(s||"").split(":").map(Number);return (h||0)*60+(mm||0);},A=360,B=1380,X=v=>4+Math.max(0,Math.min(1,(v-A)/(B-A)))*108;
    const now=new Date(),nm=now.getHours()*60+now.getMinutes(),lanes=[0,0,0];let p='<svg viewBox="0 0 116 74" aria-hidden="true">';
    [6,12,18].forEach(h=>{const x=X(h*60);p+='<line x1="'+x+'" x2="'+x+'" y1="4" y2="56" style="stroke:var(--line)" stroke-width="1" stroke-dasharray="2 3"/><text x="'+x+'" y="70" text-anchor="middle" font-size="9.5" style="fill:var(--muted)">'+h+'</text>';});
    const E=P.map((e,i)=>{const s0=m(e.start),nx=P[i+1],e0=e.end?m(e.end):nx&&m(nx.start)>s0?Math.min(m(nx.start),s0+120):s0+30;
      let L=lanes.findIndex(v=>v<=s0);if(L<0)L=lanes.indexOf(Math.min(...lanes));lanes[L]=e0;return {s0,e0,L};});
    const used=Math.max(...E.map(x=>x.L))+1,hh=used===1?22:used===2?18:13,top=used===1?18:used===2?10:6,step=hh+3;
    E.forEach(({s0,e0,L},bi)=>{const x1=X(s0),x2=Math.max(X(e0),x1+3),past=e0<=nm,curE=s0<=nm&&nm<e0;
      p+='<rect class="vk" x="'+x1.toFixed(1)+'" y="'+(top+L*step)+'" width="'+(x2-x1-1).toFixed(1)+'" height="'+hh+'" rx="3" style="fill:'+(curE?"var(--plum)":past?"var(--line-2)":"var(--info)")+';--i:'+bi+'"/>';});
    if(nm>=A&&nm<=B){const x=X(nm);p+='<line x1="'+x+'" x2="'+x+'" y1="2" y2="58" style="stroke:var(--fg)" stroke-width="1.6"/><circle cx="'+x+'" cy="2.5" r="2.5" style="fill:var(--fg)"/>';}
    p+="</svg>";const w=el("div","vz vday"+(vzAnim?" anim":""));w.innerHTML=p;
    if(vzAnim)w.querySelectorAll(".vk").forEach(r=>{const i=+(r.getAttribute("style").match(/--i:(\d+)/)||[0,0])[1];wa(r,[{transform:"scaleX(0)"},{transform:"scaleX(1)"}],{duration:550,delay:150+i*80,easing:M_OUT,fill:"backwards"});});
    return w;}
  // the opening animation runs once per app open (and never with "reduce motion")
  var vzAnim=!(window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches),vzAnimT=null,homeSnapUsed=false,vzAnimAt=0,vzWaitT=null;
  function countUp(node,txt,dur){const m=/^(\d+)(.*)$/.exec(txt);if(!m)return;const to=+m[1],suf=m[2];if(to<2)return;
    const t0=performance.now(),D=dur||(dialOn()?1600:750),f=t=>{const p=Math.min(1,(t-t0)/D),e=1-Math.pow(1-p,3);if(node.firstChild&&node.firstChild.nodeType===3)node.firstChild.nodeValue=Math.round(to*e)+suf;if(p<1)requestAnimationFrame(f);};
    if(node.firstChild&&node.firstChild.nodeType===3)node.firstChild.nodeValue="0"+suf;requestAnimationFrame(f);}
  const M_EASE="cubic-bezier(.45,0,.2,1)",M_OUT="cubic-bezier(.22,.9,.3,1)",M_SPRING="cubic-bezier(.34,1.5,.55,1)";
  // every scripted animation goes through here: growing / arriving things overshoot and settle (follow through),
  // lines that draw and fades use slow-in/slow-out; nothing is linear
  const wa=(n,k,o)=>{try{if(!n.animate)return;o=Object.assign({},o||{});const s=JSON.stringify(k);
      if(/scale|translate/.test(s))o.easing=M_SPRING;else if(/strokeDash/.test(s))o.easing=M_EASE;else o.easing=M_OUT;
      n.animate(k,o);}catch(_){}};
  function tdViz(k,d){
    const t=todayKey(),T0=new Date();
    if(k==="absent"||k==="reqs"){const rows=[];
      for(let i=0;i<7;i++){const dt=addD(T0,i),dk=key(dt),cov=r=>r.from&&r.from.slice(0,10)<=dk&&String(r.to||r.from).slice(0,10)>=dk;
        if(k==="absent")rows.push({d:dt,a:absEv().filter(x=>onDay(x,dk)).length+vis(requests).filter(r=>r.status==="approved"&&cov(r)).length});
        else{const R=vis(requests);rows.push({d:dt,a:R.filter(r=>r.status==="approved"&&cov(r)).length,b:R.filter(r=>r.status==="pending"&&cov(r)).length});}}
      return vzWeek(rows);}
    if(k==="sched"){const P=schedRun(t).P;if(P.length)return vzDay(P);}
    const segs=d.empty?[]:(d.segs||[]).filter(x=>x[0]>0),tot=segs.reduce((a,[n])=>a+n,0);
    if(d.empty||!tot)return vzRing([],"","",true);
    const f=(d.segs||[])[0]||segs[0];
    return vzRing(segs,/%$/.test(String(d.n))?f[0]+"/"+tot:Math.round(f[0]/tot*100)+"%",f[2]);
  }
  // dial mode: change since the last day this tile was seen on this phone (kept locally, 14 days), shown as a small
  // green / red arrow with the percentage, like the stats cards in the "Dashboard V22" clip
  let TDH=null;
  function tdChange(k,n){if(!dialOn())return null;const v=parseFloat(n);if(!isFinite(v))return null;
    if(!TDH){try{TDH=JSON.parse(localStorage.getItem("mp-tdhist")||"{}");}catch(_){TDH={};}}
    const today=todayKey(),h=TDH[k]=TDH[k]||{};
    if(h[today]!==v){h[today]=v;Object.keys(h).sort().slice(0,-14).forEach(x=>delete h[x]);clearTimeout(tdChange.t);tdChange.t=setTimeout(()=>{try{localStorage.setItem("mp-tdhist",JSON.stringify(TDH));}catch(_){}},1500);}
    const prev=Object.keys(h).filter(x=>x<today).sort().pop();if(!prev)return null;const p=h[prev];if(p===v)return null;
    const up=v>p,txt=p?Math.round(Math.abs(v-p)/p*100)+"%":String(Math.abs(v-p));
    const e=el("span","tdup"+(up?"":" dn"));e.innerHTML='<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(up?'<path d="M7 17L17 7M8 7h9v9"/>':'<path d="M7 7l10 10M17 8v9H8"/>')+'</svg>';
    e.append(txt);e.setAttribute("aria-label",(up?"עלייה של ":"ירידה של ")+txt+" מאז "+prev.slice(8,10)+"/"+prev.slice(5,7));return e;}
  function tdDraw(t,k){
    let d;try{d=tdData(k);}catch(e){console.warn("td",k,e);d=undefined;}
    let b=t.querySelector(":scope > .td");
    if(d===undefined){if(b)b.remove();t.classList.remove("hasd");return;}
    if(!b){b=el("div","td");t.append(b);}
    b.textContent="";t.classList.add("hasd");
    if(!d)d={empty:(t.querySelector(".c")||{}).textContent||"",lab:""};
    // text on one side (number, legend, note), the picture on the other
    const tx=el("div","tdtxt");
    const r=el("div","tdr");const big=el("b","tdb",d.empty?"0":String(d.n));if(vzAnim&&!homeSnapUsed&&!d.empty)countUp(big,String(d.n));if(d.of!=null&&!d.empty)big.append(el("small",null,"/"+d.of));r.append(big,el("span","tdl",d.lab||""));if(!d.empty){const ch=tdChange(k,d.n);if(ch)r.append(ch);}tx.append(r);
    const segs=d.empty?[]:(d.segs||[]).filter(x=>x[0]>0);
    const st=el("div","tds");segs.forEach(([n,c])=>{const x=el("span");x.style.flex=String(n);x.style.background=TD_C[c]||c;st.append(x);});tx.append(st);
    const lg=el("div","tdg");
    if(d.empty){const x=el("span","tdok");const i=el("i");x.append(i,d.empty);lg.append(x);}
    else if(k==="sched"&&d.run){lg.classList.add("tdrun");const R=d.run;
      [["היה",R.prev,"p"],["עכשיו",R.now,"n"],["הבא",R.next,"x"]].forEach(([l,e,c])=>{if(!e)return;const x=el("div","trl t"+c);x.append(el("span","trk",l),el("span","trt",e.start),el("span","trn",e.title));lg.append(x);});
      if(!R.now&&!R.next)lg.append(el("div","trl tp",'הלו"ז של היום הסתיים'));}
        else if(k==="reqs"){[["var(--info)","מאושר"],["var(--warn)","ממתין"]].forEach(([c,l])=>{const x=el("span");const i=el("i");i.style.background=c;x.append(i,l);lg.append(x);});
      segs.forEach(([n,c,l])=>{const x=el("span");x.append(l+" ",el("b",null,String(n)));lg.append(x);});}
    else segs.forEach(([n,c,l])=>{const x=el("span");const i=el("i");i.style.background=TD_C[c]||c;x.append(i,l+" ",el("b",null,String(n)));lg.append(x);});
    tx.append(lg,el("div","tdn",d.note||(k==="absent"?"7 הימים הקרובים":k==="reqs"?"מי בחוץ ב־7 הימים הקרובים":" ")));
    b.append(tx);
    try{b.append(tdViz(k,d));}catch(e){console.warn("viz",k,e);}
    // the open items themselves (tasks): up to 5, the rest as "ועוד"
    t.classList.toggle("tdtall",!d.empty&&!!(d.items&&d.items.length));
    if(!d.empty&&d.items&&d.items.length){const L=el("div","tditems");
      d.items.slice(0,5).forEach(([c,tx,dt])=>{const r=el("div","tdit");const i=el("i");i.style.background=TD_C[c]||c;r.append(i,el("span",null,tx));if(dt)r.append(el("small",c==="bad"&&dt==="באיחור"?"late":"",dt));L.append(r);});
      if(d.items.length>5)L.append(el("div","tdit more","ועוד "+(d.items.length-5)));
      b.append(L);}
  }
  var tdQ=false,tdSig="";
  var homeClassic=(()=>{try{return localStorage.getItem("mp-home")==="classic";}catch(_){return false;}})();
  document.body.classList.toggle("hc",homeClassic);
  function renderTileData(){
    if(tdQ)return;tdQ=true;
    requestAnimationFrame(()=>{tdQ=false;if(!ready||$("v-home").hidden)return;
      if(me){welcomeSoon();pnAskSoon();}
      if(me)prefsResetAcct();
      // keep this phone's push registration fresh (once a day, or when the unit changed)
      if(me&&pnCfg().on&&typeof Notification!=="undefined"&&Notification.permission==="granted"){let k="";try{k=localStorage.getItem("mp-push-at")||"";}catch(_){}
        const want=todayKey()+"|"+(me.unitId||"")+"|"+(typeof FCM_VAPID_KEY!=="undefined"&&FCM_VAPID_KEY?1:0)+"|2";if(k!==want||!pushOn)setTimeout(()=>pushRegister().then(ok=>{if(ok)try{localStorage.setItem("mp-push-at",want);}catch(_){}}),4000);}
      // let the opening animation finish before redrawing the cards
      {const left=1400-(performance.now()-vzAnimAt);if(vzAnimAt&&left>0){clearTimeout(vzWaitT);vzWaitT=setTimeout(renderTileData,left);return;}}
      {const sig=[verS,verW,verE,verR,dataVer,marksVer,curView(),homeClassic,todayKey(),Math.floor(Date.now()/60000),[...document.querySelectorAll("#homeTiles > .tile")].map(t=>t.hidden?0:1).join("")].join("|");
        if(sig===tdSig&&document.querySelector("#homeTiles .td"))return;tdSig=sig;}
      try{renderDash();}catch(e){console.warn("dash",e);}
      if(homeClassic){document.querySelectorAll("#homeTiles > .tile").forEach(t=>{t.style.order="";});document.querySelectorAll("#homeTiles .td").forEach(d=>d.remove());document.querySelectorAll("#homeTiles .hasd").forEach(t=>t.classList.remove("hasd"));try{renderBoard();}catch(_){}try{saveHomeSnap();}catch(_){}return;}
      document.querySelectorAll("#homeTiles > .tile").forEach(t=>{if(t.hidden)return;const k=(t.getAttribute("href")||"").slice(1);tdDraw(t,k);
        // a card with nothing to show steps aside (it's still under "עוד")
        {const bt=homeBrigade(),core=k==="attend"||(k==="tank"&&bt==="armor")||(k==="nmr"&&bt==="inf");
          t.classList.toggle("tdempty",!core&&!homePins().includes(k)&&(!!t.querySelector(".tdok")||!t.querySelector(":scope > .td")));}
        // most relevant first: topics with something open, by importance; then the rest by importance
        if(tileManual())t.style.order="";else if(k!=="attend"){const n=TILE_RUB[k]?alertN(TILE_RUB[k]):0;t.style.order=String((n?0:100)+topicPri(k));}});
      {const E=[...document.querySelectorAll("#homeTiles > .tile.tdempty")].filter(t=>!t.hidden).map(t=>(t.querySelector(".t")||{}).textContent).filter(Boolean),x=$("tdEmptyNote");
        if(x){x.hidden=!E.length;x.textContent=E.length?"בלי נתונים כרגע: "+E.join(" · "):"";}}
      // the opening animation plays on the first real draw only; later updates redraw without it
      if(vzAnim&&document.querySelector("#homeTiles .vz.anim")){vzAnim=false;vzAnimAt=performance.now();
        if(!homeSnapUsed)[...document.querySelectorAll("#homeTiles > .tile:not([hidden]):not(.tdempty), #homeDash .dcard")].slice(0,8).forEach((n,i)=>wa(n,[{opacity:0,transform:"translateY(14px)"},{opacity:1,transform:"none"}],{duration:520,delay:i*60,easing:M_OUT,fill:"backwards"}));}
      try{saveHomeSnap();}catch(_){}});
  }
  /* bottom bar: home plus the rubrics each commander picks (up to 4), in the order they pick */
  const NAV_MAX=3;
  const navTiles=()=>[...document.querySelectorAll("#homeTiles > .tile")].filter(t=>!t.hidden&&!t.classList.contains("nosens")&&!t.classList.contains("rsphide"));
  function navList(){
    const vis1=navTiles().map(t=>t.getAttribute("href").slice(1));
    let v=null;const P=prefSrc();if(P&&Array.isArray(P.navTabs))v=P.navTabs;else{try{const x=JSON.parse(localStorage.getItem("navTabs")||"null");if(Array.isArray(x))v=x;}catch(_){}}
    if(!v)return vis1.slice(0,NAV_MAX);
    return v.filter(k=>vis1.includes(k)).slice(0,NAV_MAX);
  }
  // tabs pinned to the home screen even when they have nothing to show right now
  function homePins(){const P=prefSrc();if(P&&Array.isArray(P.homePins))return P.homePins;try{return JSON.parse(localStorage.getItem("homePins")||"[]")||[];}catch(_){return [];}}
  function homePinSave(v){try{localStorage.setItem("homePins",JSON.stringify(v));}catch(_){}
    if(previewing()){PV.homePins=v;}else{try{prefWrite({homePins:v}).catch(e=>console.warn(e));}catch(_){}}tdSig="";try{renderTileData();}catch(_){}}
  function navSave(v){try{localStorage.setItem("navTabs",JSON.stringify(v));}catch(_){}
    if(previewing()){PV.navTabs=v;}else{try{prefWrite({navTabs:v}).catch(e=>console.warn(e));}catch(_){}}tabsUpdate();}
  function navSettings(b){
    const sum=()=>{const n=navList().length;return n?n+" מתוך "+NAV_MAX:"רק מסך ראשי";};
    const g=shGroup(b,"🧭 סרגל ניווט תחתון",sum());
    navPicker(g.body,"set",()=>g.sub(sum()));
  }
  const MORE_SVG='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
  // the order of the cards inside "עוד" (your own, or the shown unit's default for the developer)
  function moreOrder(){const P=prefSrc();return P&&Array.isArray(P.moreOrder)?P.moreOrder:[];}
  function moreSorted(T){const O=moreOrder();if(!O.length)return T;const ix=t=>{const i=O.indexOf(t.getAttribute("href").slice(1));return i<0?999:i;};
    return T.map((t,i)=>[t,i]).sort((a,b)=>ix(a[0])-ix(b[0])||a[1]-b[1]).map(x=>x[0]);}
  function openMoreOrder(){const T=moreSorted(navTiles());let K=T.map(t=>t.getAttribute("href").slice(1));
    const nm=k=>{const t=T.find(x=>x.getAttribute("href")==="#"+k);return t?(t.querySelector(".t")||{}).textContent||k:k;};
    const b=sheet("סידור הכרטיסיות ב\"עוד\"");b.append(el("div","mini","החצים מזיזים כרטיסייה למעלה או למטה. נשמר מיד."));
    const ul=el("ul","mord");b.append(ul);
    const save=()=>{if(previewing())PV.moreOrder=K.slice();else prefWrite({moreOrder:K.slice()}).catch(e=>toast(errMsg(e)));};
    const draw=()=>{ul.textContent="";K.forEach((k,i)=>{const li=el("li");li.append(el("span","mn",String(i+1)),el("b",null,nm(k)));
      const up=el("button","ghost sm","↑"),dn=el("button","ghost sm","↓");up.type=dn.type="button";up.disabled=!i;dn.disabled=i===K.length-1;
      up.setAttribute("aria-label","למעלה");dn.setAttribute("aria-label","למטה");
      up.onclick=()=>{[K[i-1],K[i]]=[K[i],K[i-1]];save();draw();};dn.onclick=()=>{[K[i+1],K[i]]=[K[i],K[i+1]];save();draw();};
      li.append(up,dn);ul.append(li);});};
    draw();
    const dn=el("button","primary","סיום");dn.type="button";dn.onclick=()=>{closeSheet();setTimeout(openMore,150);};b.append(dn);}
  function openMore(){
    const b=sheet("כל הכרטיסיות");document.body.classList.add("moreopen");tabsSig="";tabsUpdate();
    b.append(el("div","rsnote","לחיצה ארוכה וגרירה: על כרטיסייה אחרת משנה את הסדר כאן, אל הסרגל למטה מחליפה את מה שיש שם."));
    navPicker(b,"more");
    // tabs that are only here (nothing to show on the home screen right now): put them on the home screen
    {const T=navTiles(),pins=homePins(),off=T.filter(t=>t.classList.contains("tdempty")||pins.includes(t.getAttribute("href").slice(1)));
      if(off.length){const w=el("div","homepin");w.append(el("b",null,"במסך הבית"),el("div","mini","כרטיסיות בלי נתונים כרגע מופיעות רק כאן. לחיצה מוסיפה אותן למסך הבית, לחיצה נוספת מחזירה."));
        const ch=el("div","chips");off.forEach(t=>{const k=t.getAttribute("href").slice(1),on=homePins().includes(k),nm=(t.querySelector(".t")||{}).textContent||k;
          const c=el("button","chipbtn"+(on?" on":""),(on?"✓ ":"+ ")+nm);c.type="button";
          c.onclick=()=>{const v=homePins().filter(x=>x!==k);if(!on)v.push(k);homePinSave(v);toast(on?nm+" – רק בעוד":nm+" – נוסף למסך הבית");closeSheet();setTimeout(openMore,150);};ch.append(c);});
        w.append(ch);b.append(w);}}
    const ex=el("div","moreex");
    const lk=(t,f)=>{const [ic,tt]=emoSplit(t),x=el("button","morex");if(ic)x.append(ic);x.append(tt);x.type="button";x.onclick=()=>{closeSheet();setTimeout(f,120);};ex.append(x);};
    lk("🔔 התראות",()=>openBell("home"));
    {const bn=$("homeBellN");if(bn&&!bn.hidden&&bn.textContent)ex.lastChild.append(el("span","tb",bn.textContent));}
    // whatever else sits on the home screen is reachable from here too
    if(!$("openUnits").hidden)lk("🗂 ניהול מסגרות וקישורים",()=>{location.hash="units";});
    if(!$("fbNew").hidden)lk("📥 משובים חדשים",()=>openFbInbox());
    {const q=$("obHelp");if(q&&!q.hidden)lk("🧭 איך מתחילים",()=>q.click());}
    lk('🎒 הצל"מ שלי',()=>{location.hash="mine";});lk("⚙︎ הגדרות",()=>openGear("home"));lk("📖 מדריך: איך עושים",()=>{closeSheet();setTimeout(openTours,250);});
    b.append(ex);
  }
  // the bar on top + every rubric below. "more": a tap opens the rubric. "set": tap a slot, then a rubric (or a rubric fills the first empty slot).
  // In both, a long press lifts a rubric to drag it onto a slot.
  function navPlace(k,i){const v=navList(),j=v.indexOf(k);
    if(j>=0){if(i<v.length){v[j]=v[i];v[i]=k;}else{v.splice(j,1);v.push(k);}}
    else if(i<v.length)v[i]=k;else v.push(k);
    navSave(v.slice(0,NAV_MAX));}
  function navPicker(host,mode,onChange){
    const g=el("div","moregrid"),h=location.hash.replace("#",""),set=mode==="set";
    const T=moreSorted(navTiles()),nameOf=k=>{const t=T.find(x=>x.getAttribute("href")==="#"+k);return t?(t.querySelector(".t")||{}).textContent||k:k;},
      svgOf=k=>{const t=T.find(x=>x.getAttribute("href")==="#"+k),sv=t&&t.querySelector("svg:not(.ei)");return sv?sv.outerHTML:"";};
    let sel=null;
    const zw=el("div","navzone"),zone=el("div","nzrow"),lab=el("div","nzlab");
    zw.append(lab,zone);if(set)host.append(zw);
    const changed=()=>{drawZone();if(onChange)onChange();};
    const drawZone=()=>{zone.textContent="";const L=navList();
      lab.textContent=set?(sel!=null?"עכשיו בוחרים כרטיסייה למשבצת "+(sel+1)+" ↓":"לוחצים על משבצת ואז על כרטיסייה, או לחיצה ארוכה על כרטיסייה וגרירה לכאן"):"הסרגל שלך · לחיצה ארוכה על כרטיסייה וגרירה לכאן";
      const slot=(cls,svg,txt,i)=>{const d=el("div","nzs "+cls);if(i!=null)d.dataset.i=String(i);const ic=el("span","nzic");ic.innerHTML=svg;d.append(ic,el("span","nzt",txt));
        if(set&&i!=null){d.setAttribute("role","button");d.tabIndex=0;if(sel===i)d.classList.add("sel");
          d.onclick=()=>{sel=sel===i?null:i;drawZone();};
          if(L[i]){const x=el("button","nzx","✕");x.type="button";x.setAttribute("aria-label","הוצאה מהסרגל");
            x.onclick=e=>{e.stopPropagation();const v=navList();v.splice(i,1);navSave(v);sel=null;changed();toast("הוצא מהסרגל");};d.append(x);}}
        zone.append(d);};
      slot("fixed",HOME_SVG,"ראשי");
      for(let i=0;i<NAV_MAX;i++){const k=L[i];if(k)slot("",svgOf(k),nameOf(k),i);else slot("empty","<b>+</b>","ריק",i);}
      slot("fixed",MORE_SVG,"עוד");
      g.querySelectorAll(".morei").forEach(a=>a.classList.toggle("inbar",L.includes(a.dataset.k)));};
    T.forEach(t=>{const k=t.getAttribute("href").slice(1),a=el("a","morei");a.href="#"+k;a.dataset.k=k;
      if(!set&&(h===k||h.startsWith(k+"-")))a.classList.add("on");
      const ic=el("span","moreic");ic.innerHTML=svgOf(k);a.append(ic,el("span","moret",nameOf(k)));
      const n=TILE_RUB[k]?alertN(TILE_RUB[k]):0;if(n&&!set)a.append(el("span","tb",n>99?"99+":String(n)));
      a.onclick=e=>{if(a.__sup){e.preventDefault();return;}
        if(!set){closeSheet();return;}
        e.preventDefault();const L=navList();let i=sel;
        if(i==null){if(L.includes(k)){toast("כבר בסרגל. לשינוי מקום: לוחצים על משבצת ואז על הכרטיסייה");return;}if(L.length>=NAV_MAX){toast("קודם לוחצים על משבצת בסרגל שרוצים להחליף");return;}i=L.length;}
        navPlace(k,i);sel=null;changed();toast("✓ "+nameOf(k)+" בסרגל");};
      a.oncontextmenu=e=>e.preventDefault();
      moreDrag(a,k,zone,changed);g.append(a);});
    host.append(g);drawZone();
  }
  // long press lifts a rubric; drag it onto a slot of the bar
  function moreDrag(a,k,zone,redraw){
    let tm=null,sx=0,sy=0,drag=false,ghost=null,over=null;
    const clean=()=>{clearTimeout(tm);tm=null;drag=false;if(ghost){ghost.remove();ghost=null;}if(over)over.classList.remove("over");over=null;a.classList.remove("lifting");zone.classList.remove("dropping");document.body.classList.remove("nzdragging");if(tabsEl)tabsEl.classList.remove("dropping");};
    const move=(x,y)=>{
      if(!drag){if(tm&&Math.hypot(x-sx,y-sy)>9){clearTimeout(tm);tm=null;}return;}
      ghost.style.transform="translate("+(x-38)+"px,"+(y-44)+"px)";
      const t=document.elementFromPoint(x,y);let s=t&&t.closest(".nzs[data-i],.tabbar [data-i]");
      // over another card in the grid: drop it there (reorders "עוד")
      if(!s&&t){const m=t.closest(".morei");if(m&&m!==a)s=m;}
      // anywhere else on the bar: the first empty slot, if there is one
      if(!s&&t&&t.closest(".tabbar")){const L=navList();if(L.length<NAV_MAX)s=document.querySelector('.tabbar [data-i="'+L.length+'"]');}
      if(over!==s){if(over)over.classList.remove("over");over=s;if(s)s.classList.add("over");}};
    const start=(x,y)=>{sx=x;sy=y;clearTimeout(tm);
      tm=setTimeout(()=>{tm=null;drag=true;a.classList.add("lifting");zone.classList.add("dropping");document.body.classList.add("nzdragging");if(!zone.isConnected&&tabsEl)tabsEl.classList.add("dropping");
        try{navigator.vibrate&&navigator.vibrate(15);}catch(_){}
        ghost=el("div","moreghost");ghost.innerHTML=a.querySelector(".moreic").innerHTML;ghost.append(el("span",null,a.querySelector(".moret").textContent));document.body.append(ghost);
        if(zone.isConnected)zone.scrollIntoView({block:"nearest",behavior:"smooth"});move(x,y);},420);};
    const end=()=>{
      if(drag){a.__sup=true;setTimeout(()=>{a.__sup=false;},450);
        if(over&&over.classList.contains("morei")){const g=a.parentNode,K=[...g.querySelectorAll(".morei")].map(x=>x.dataset.k).filter(x=>x!==k),i=K.indexOf(over.dataset.k),
            after=[...g.children].indexOf(a)<[...g.children].indexOf(over);K.splice(after?i+1:i,0,k);
          if(after)over.after(a);else over.before(a);
          if(previewing())PV.moreOrder=K;else prefWrite({moreOrder:K}).catch(e=>toast(errMsg(e)));}
        else if(over){navPlace(k,+over.dataset.i);redraw();toast("✓ "+(a.querySelector(".moret")||{}).textContent+" בסרגל");}}
      clean();};
    a.addEventListener("touchstart",e=>{if(e.touches.length!==1)return;start(e.touches[0].clientX,e.touches[0].clientY);},{passive:true});
    a.addEventListener("touchmove",e=>{if(drag)e.preventDefault();move(e.touches[0].clientX,e.touches[0].clientY);},{passive:false});
    a.addEventListener("touchend",e=>{if(drag)e.preventDefault();end();},{passive:false});
    a.addEventListener("touchcancel",clean);
    a.draggable=false;a.addEventListener("dragstart",e=>e.preventDefault());
    a.addEventListener("mousedown",e=>{if(e.button)return;e.preventDefault();start(e.clientX,e.clientY);
      const mm=ev=>move(ev.clientX,ev.clientY),mu=()=>{document.removeEventListener("mousemove",mm);document.removeEventListener("mouseup",mu);end();};
      document.addEventListener("mousemove",mm);document.addEventListener("mouseup",mu);});
  }
  const HOME_SVG='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 10.5L12 4l8.5 6.5"/><path d="M5.5 9v10.5h13V9"/><path d="M10 19.5v-5h4v5"/></svg>';
  let tabsEl=null,tabsSig="";
  function tabsUpdate(){
    if(!tabsEl){tabsEl=el("nav","tabbar");tabsEl.setAttribute("aria-label","ניווט ראשי");tabsEl.hidden=true;document.body.append(tabsEl);}
    const authScr=["v-login","v-setup","v-noaccess","v-config"].some(id=>$(id)&&!$(id).hidden);
    const on=!!(ready&&authUser&&me&&!authScr);tabsEl.hidden=!on;document.body.classList.toggle("notabs",!on);if(!on)return;
    const T=navTiles(),L=navList();
    const h=location.hash.replace("#","");
    const mo=document.body.classList.contains("moreopen");
    {const sig=mkName()+(mo?"M":"")+L.join(",")+"|"+h+"|"+T.map(t=>{const k=t.getAttribute("href").slice(1);return k+":"+(TILE_RUB[k]?alertN(TILE_RUB[k]):0);}).join(",");if(sig===tabsSig&&tabsEl.firstChild)return;tabsSig=sig;}
    const inner=el("div","tin");
    // the bar is narrow: long names get a short form so nothing is cut ("הישגים נד…")
    const TAB_SHORT={goals:"הישגים",orbat:"מבנה",mk:mkName()==='חניכת מ"כים'?"חניכה":'מ"כים',verify:'אמל"ח',absent:"היעדרויות",tash:'ת"ש',nmr:'נמ"ר',mine:'הצל"מ שלי'};
    const tab=(href,svg,label,rub,act)=>{const a=el("a",act?"on":"");a.href=href;
      const ic=el("span");svgSet(ic,svg);a.append(ic.firstChild||ic,el("span","tl",label));
      const n=rub?alertN(rub):0;if(n){a.append(el("span","tb",n>99?"99+":String(n)));}
      if(act)a.setAttribute("aria-current","page");return a;};
    inner.append(tab("#",HOME_SVG,"ראשי","",!h));
    let anyAct=!h||mo;if(mo)inner.firstChild.classList.remove("on");
    L.forEach((k,i)=>{const t=T.find(x=>x.getAttribute("href")==="#"+k);if(!t)return;const sv=t.querySelector("svg:not(.ei)"),full=(t.querySelector(".t")||{}).textContent||"",lab=TAB_SHORT[k]||full;
      const act=!!h&&(h===k||h.startsWith(k+"-")||(k==="attend"&&/^(soldier-|soldiers)/.test(h))||(k==="verify"&&/^(weapons|zreport|alerts)/.test(h)));
      if(act)anyAct=true;const a=tab("#"+k,sv?sv.outerHTML:"",lab,TILE_RUB[k],act&&!mo);a.dataset.i=String(i);inner.append(a);});
    if(mo)for(let i=L.length;i<NAV_MAX;i++){const a=el("a","tslot");a.dataset.i=String(i);a.append(el("span","tplus","+"),el("span","tl","ריק"));inner.append(a);}
    // "עוד": everything else, one tap away
    {const rest=T.map(t=>t.getAttribute("href").slice(1)).filter(k=>!L.includes(k)),n=rest.reduce((a,k)=>a+(TILE_RUB[k]?alertN(TILE_RUB[k]):0),0);
      const m=tab("#more",MORE_SVG,"עוד","",mo||(!anyAct&&!!h));m.removeAttribute("href");m.setAttribute("role","button");m.setAttribute("aria-haspopup","dialog");
      if(n)m.append(el("span","tb dot",""));m.onclick=e=>{e.preventDefault();if(mo)closeSheet();else openMore();};inner.append(m);}
    [...tabsEl.children].forEach(n=>{if(n!==tabsInd)n.remove();});tabsEl.append(inner);
    requestAnimationFrame(()=>{try{tabsSlide();}catch(_){}}); // measured with the frame's own layout, not forcing an extra one
  }
  // the glass lozenge behind the active tab glides (and stretches a little, like a drop) to the tab you tapped
  let tabsInd=null,tabsIndX=null;
  function tabsSlide(){
    if(!tabsEl||tabsEl.hidden)return;
    if(!tabsInd){tabsInd=el("div","tind");tabsInd.setAttribute("aria-hidden","true");tabsEl.prepend(tabsInd);}
    const a=tabsEl.querySelector(".tin .on");if(!a){tabsInd.style.opacity="0";return;}
    const R=tabsEl.getBoundingClientRect(),r=a.getBoundingClientRect();if(!r.width)return;
    // as wide as the cell, or as the label when the label is wider (large fonts), centred on the tab
    const tl=a.querySelector(".tl"),lw=tl?Math.max(tl.scrollWidth,tl.getBoundingClientRect().width):0,w=Math.max(r.width-6,lw+16),x=r.left-R.left+(r.width-w)/2;
    if(tabsIndX==null){tabsInd.style.transition="none";requestAnimationFrame(()=>requestAnimationFrame(()=>{tabsInd.style.transition="";}));}
    tabsInd.style.width=w+"px";tabsInd.style.opacity="1";
    const from=tabsIndX,to="translateX("+x+"px)";tabsInd.style.transform=to;
    if(from!=null&&Math.abs(from-x)>1&&tabsInd.animate&&!matchMedia("(prefers-reduced-motion:reduce)").matches){
      const d=Math.abs(x-from),mid=(from+x)/2;
      tabsInd.animate([{transform:"translateX("+from+"px) scaleX(1)"},{transform:"translateX("+mid+"px) scaleX("+(1+Math.min(.45,d/w*.22))+") scaleY(.92)",offset:.45},{transform:to+" scaleX(.97)",offset:.8},{transform:to}],
        {duration:Math.min(620,380+d*.6),easing:M_OUT});}
    tabsIndX=x;}
  addEventListener("resize",()=>{try{tabsIndX=null;tabsSlide();}catch(_){}});
  /* swipe sideways on a screen = the next / previous tab in the bar (RTL: finger to the right → the tab on the left).
     The screen follows the finger; let go past ~a fifth of the width (or flick) and the next one slides in. */
  let swipeIn=0;
  (function(){let st=null;
    const NO="input,textarea,select,.rscard,.tabbar,.bdover,.rollrow,.knob,.moregrid,#homeTiles.editing,[data-noswipe],canvas,.hsseg,.ocard,.bdcard,svg";
    const scrollsX=t=>{for(let e=t;e&&e!==document.body;e=e.parentElement){if(e.scrollWidth>e.clientWidth+4){const o=getComputedStyle(e).overflowX;if(o==="auto"||o==="scroll")return true;}}return false;};
    const order=()=>tabsEl&&!tabsEl.hidden?[...tabsEl.querySelectorAll(".tin a[href]")].map(a=>a.getAttribute("href")):[];
    const view=()=>[...document.querySelectorAll(".wrap > section[id^=v-]")].find(x=>!x.hidden);
    document.addEventListener("touchstart",e=>{st=null;if(e.touches.length!==1||!tabsEl||tabsEl.hidden)return;
      const o=$("rsheet");if(o&&!o.hidden)return;if(document.body.classList.contains("nzdragging")||document.querySelector("#homeTiles.editing"))return;
      const t=e.touches[0];if(t.clientX<18||t.clientX>innerWidth-18)return;// the edges stay the phone's back gesture
      if(e.target.closest&&e.target.closest(NO)||scrollsX(e.target))return;
      const L=order(),i=L.indexOf(location.hash||"#");if(i<0)return;
      st={x:t.clientX,y:t.clientY,t:Date.now(),L,i,on:false,v:null,dx:0,lx:t.clientX,lt:Date.now(),vx:0};},{passive:true});
    document.addEventListener("touchmove",e=>{if(!st)return;const t=e.touches[0],dx=t.clientX-st.x,dy=t.clientY-st.y;
      // a long press started dragging something (a card, a rubric): that drag wins
      if(document.body.classList.contains("nzdragging")||document.querySelector("#homeTiles.editing,.lifting,.tghost")){if(st.on&&st.v){st.v.style.transform="";st.v.style.opacity="";}st=null;return;}
      if(!st.on){if(Math.abs(dy)>10&&Math.abs(dy)>Math.abs(dx)){st=null;return;}if(Math.abs(dx)<10||Math.abs(dx)<Math.abs(dy)*1.3)return;
        st.on=true;st.v=view();if(!st.v){st=null;return;}st.v.style.transition="none";st.v.style.willChange="transform";st.x=t.clientX;}
      const now=Date.now();st.vx=(t.clientX-st.lx)/Math.max(1,now-st.lt);st.lx=t.clientX;st.lt=now;
      let d=t.clientX-st.x;const j=st.i+(d>0?1:-1);if(j<0||j>=st.L.length)d*=.25;// nothing there: rubber band
      st.dx=d;st.v.style.transform="translateX("+d+"px)";st.v.style.opacity=String(1-Math.min(.35,Math.abs(d)/innerWidth*.6));},{passive:true});
    const end=()=>{if(!st)return;const s0=st;st=null;if(!s0.on)return;const v=s0.v,d=s0.dx,dir=d>0?1:-1,j=s0.i+dir;
      const go=j>=0&&j<s0.L.length&&(Math.abs(d)>innerWidth*.2||(Math.abs(s0.vx)>.45&&Math.abs(d)>30&&Math.sign(s0.vx)===dir));
      if(!go){v.style.transition="transform .22s var(--m-out),opacity .22s var(--m-out)";v.style.transform="";v.style.opacity="";
        setTimeout(()=>{v.style.transition="";v.style.willChange="";},240);return;}
      v.style.transition="transform .12s ease-in,opacity .12s";v.style.transform="translateX("+dir*innerWidth*.6+"px)";v.style.opacity="0";
      setTimeout(()=>{v.style.transition="";v.style.transform="";v.style.opacity="";v.style.willChange="";swipeIn=dir;location.hash=s0.L[j];},110);};
    document.addEventListener("touchend",end);document.addEventListener("touchcancel",end);})();
  // the new screen comes in from the side the finger went to
  addEventListener("hashchange",()=>{if(!swipeIn)return;const d=swipeIn;swipeIn=0;
    requestAnimationFrame(()=>{const v=[...document.querySelectorAll(".wrap > section[id^=v-]")].find(x=>!x.hidden);
      if(v&&v.animate&&!matchMedia("(prefers-reduced-motion:reduce)").matches)v.animate([{transform:"translateX("+(-d*innerWidth*.35)+"px) rotate("+(d*.6)+"deg)",opacity:.2},{transform:"translateX("+(d*4)+"px)",opacity:1,offset:.72},{transform:"none",opacity:1}],{duration:320,easing:M_OUT});});});
  document.addEventListener("click",e=>{if(!document.body.classList.contains("moreopen"))return;const a=e.target.closest&&e.target.closest(".tabbar a[href]");if(a)closeSheet();},true);
  // tap: start gliding right away, before the screen changes
  document.addEventListener("pointerdown",e=>{const a=e.target.closest&&e.target.closest(".tabbar .tin a[href]");if(!a||!tabsEl)return;
    tabsEl.querySelectorAll(".tin a.on").forEach(z=>z.classList.remove("on"));a.classList.add("on");tabsSlide();},true);
  addEventListener("hashchange",()=>{try{tabsUpdate();}catch(_){}});
  {let usOpened=false;const t=setInterval(()=>{if(usOpened){clearInterval(t);return;}if(ready&&fs&&me&&uid){usOpened=true;usNote("open",(location.hash.replace("#","")||"home").split("-")[0]);}},1500);}
  // the back arrow is drawn as an icon; its words stay for screen readers
  document.querySelectorAll(".bar .back").forEach(b=>{if(!b.getAttribute("aria-label"))b.setAttribute("aria-label",(b.textContent||"חזרה").replace(/[→←]/g,"").trim()||"חזרה");});
  {let raf=0;addEventListener("scroll",()=>{if(raf)return;raf=requestAnimationFrame(()=>{raf=0;document.body.classList.toggle("scrolled",scrollY>4);});},{passive:true});}
  /* ---------- a link for soldiers: send a בקש"צ or report בלאי from a plain web page, without the app ---------- */
  const SL_BASE=location.origin+location.pathname.replace(/[^/]*$/,"")+"req.html";
  const slTried=new Set();
  const normPid=v=>String(v||"").replace(/\D/g,"").replace(/^0+/,"");
  // match what arrived from the link to the soldier with the same personal number (or the same full name)
  function linkSweep(){
    if(!soldiersLoaded)return;
    const L=[...requests.filter(r=>r.via==="link"&&!r.soldierId).map(r=>["requests",r]),...events.filter(x=>x.via==="link"&&x.kind==="wear"&&!x.soldierId).map(x=>["events",x])];
    L.forEach(([col,r])=>{if(slTried.has(r.id))return;slTried.add(r.id);
      const p=normPid(r.pid),nm=String(r.sname||r.ownerName||"").trim();
      let m=p?soldiers.filter(s=>normPid(s.num)===p):[];
      if(!m.length&&nm)m=soldiers.filter(s=>String(s.name||"").trim()===nm);
      if(m.length!==1)return;
      patch(col+"/"+r.id,col==="events"?{soldierId:m[0].id,ownerName:""}:{soldierId:m[0].id});});
  }
  function linkAssign(col,r){
    const b=sheet("שיוך לחייל");
    b.append(el("div","mini","הבקשה נשלחה בשם "+(r.sname||r.ownerName||"?")+(r.pid?" (מ.א "+r.pid+")":"")+". בחרו את החייל הנכון:"));
    const pk=el("div","picker");pk.id="slPick";b.append(pk);
    makePicker("slPick","חיפוש חייל…",true,v=>{const pp=pickedPerson(v),s=pp&&pp.soldier;if(!s)return;
      patch(col+"/"+r.id,col==="events"?{soldierId:s.id,ownerName:""}:{soldierId:s.id}).then(ok=>{if(ok){toast("שויך ל"+s.name+" ✓");closeSheet();}});});
  }
  async function openSoldierLink(kind){
    const b=sheet(kind==="req"?'קישור לחיילים: בקש"צ':kind==="wear"?"קישור לחיילים: בלאי":"קישור לחיילים");
    b.append(el("div","mini",kind==="info"?'שולחים לחיילים את הקישור (למשל בקבוצת הוואטסאפ). כל חייל פותח אותו בדפדפן, בלי להתקין ובלי להתחבר, וממלא את הפרטים שלו: טלפון, כתובת, הורים ואיש קשר לחירום. הפרטים מגיעים למסך ניהול החיילים, ואתה בודק ושומר את כולם בלחיצה אחת.':(kind==="wear"?'שולחים לחיילים את הקישור (למשל בקבוצת הוואטסאפ). הם פותחים אותו בדפדפן, בלי להתקין ובלי להתחבר, ומדווחים על בלאי. הדיווחים מגיעים לרשימת הבלאי.':'שולחים לחיילים את הקישור (למשל בקבוצת הוואטסאפ). הם פותחים אותו בדפדפן, בלי להתקין ובלי להתחבר, ומגישים בקש"צ. הבקשות מגיעות לכאן ומחכות לאישור. זה קישור נפרד מהקישור של הבלאי.')));
    const sel=el("select");const lab=el("label","f","מסגרת");lab.append(sel);
    const n=unitOptions(sel,curView()!=="*"&&unitById(curView())?curView():(memberOk()?me.unitId:undefined));
    if(!n){b.append(el("p","err","אין מסגרת פתוחה. קודם פותחים מסגרת במסך ניהול מסגרות."));return;}
    if(n>1)b.append(lab);
    const box=el("div");b.append(box);
    const draw=async()=>{
      box.textContent="";box.append(el("div","mini","טוען…"));
      const u=unitById(sel.value);if(!u){box.textContent="";return;}
      let cur=null;
      try{const q=await scoped("reqLinks").get();// בקש"צ has a link of its own (only:"req"); the older shared link is now the בלאי (and personal details) link
        cur=q.docs.map(d=>({id:d.id,...d.data()})).find(x=>x.unit&&!x.form&&(kind==="req"?x.only==="req":!x.only)&&pathKey(x.unit)===pathKey(u.path))||null;}
      catch(e){console.warn(e);box.textContent="";box.append(el("p","err",e&&e.code==="permission-denied"?"האפשרות עוד לא הופעלה: מנהל המערכת צריך לעדכן את כללי האבטחה ב-Firebase.":"אין חיבור כרגע. נסו שוב."));return;}
      box.textContent="";
      const make=async()=>{
        const t=Array.from(crypto.getRandomValues(new Uint8Array(15)),x=>"abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"[x%57]).join("");
        const ok=await write("reqLinks/"+t,Object.assign({unit:Object.assign({},u.path),unitName:unitLabel(u),by:uid,byName:(me&&me.name)||"",at:Date.now()},kind==="req"?{only:"req"}:{}));
        if(!ok){box.append(el("p","err","לא הצלחתי ליצור קישור. אם זה חוזר – מנהל המערכת צריך לעדכן את כללי האבטחה ב-Firebase."));return null;}
        return t;};
      if(!cur){const c=el("button","primary","יצירת קישור לחיילים");c.type="button";c.onclick=async()=>{c.disabled=true;c.textContent="יוצר…";if(await make())draw();else{c.disabled=false;c.textContent="יצירת קישור לחיילים";}};box.append(c);return;}
      const url=(kind==="info"?SL_BASE.replace(/req\.html$/,"info.html"):SL_BASE)+"#"+cur.id;
      box.append(el("div","rssec","הקישור של "+unitLabel(u)),el("div","slbox",url));
      const row=el("div","slrow");
      const cp=el("button","primary","העתקת הקישור");cp.type="button";cp.onclick=async()=>{try{await navigator.clipboard.writeText(url);cp.textContent="הועתק ✓";toast("הקישור הועתק ✓");}catch(_){toast("לחצו לחיצה ארוכה על הקישור כדי להעתיק");}};
      const wa=el("button","ghost","שליחה בוואטסאפ");wa.type="button";
      wa.onclick=()=>window.open("https://wa.me/?text="+encodeURIComponent((kind==="info"?"מילוי פרטים אישיים (טלפון, כתובת, הורים)":kind==="wear"?"לדיווח בלאי":'להגשת בקש"צ')+" – פותחים את הקישור וממלאים:\n"+url),"_blank");
      row.append(cp,wa);box.append(row);
      const op=el("a","linkbtn","פתיחת הדף כמו שהחיילים רואים");op.href=url;op.target="_blank";box.append(op);
      const rp=el("button","linkbtn","החלפת הקישור (הקישור הישן יפסיק לעבוד)");rp.type="button";
      let armed=false;rp.onclick=async()=>{if(!armed){armed=true;rp.textContent="לחצו שוב כדי להחליף";return;}
        rp.disabled=true;const t=await make();if(t){await remove("reqLinks/"+cur.id);toast("נוצר קישור חדש ✓");draw();}else rp.disabled=false;};
      box.append(el("div"),rp);
    };
    sel.onchange=draw;draw();
  }
  document.querySelectorAll("[data-slink]").forEach(b=>b.onclick=()=>openSoldierLink(b.dataset.slink));
  /* ---------- personal details soldiers filled in through the link (info.html): reviewed in the import list, then saved ---------- */
  let siList=[],siAt=0,siLive=false;
  async function siCheck(force){
    if(siLive&&!force)return siDraw();
    if(!fs||!uid||previewing()&&!force)return;if(!force&&Date.now()-siAt<20000)return siDraw();siAt=Date.now();
    try{const q=await scoped("selfInfo").get();siList=q.docs.map(d=>({id:d.id,...d.data()})).filter(x=>x.unit&&inScope(x.unit)&&x.kind!=="form").sort((a,b)=>(a.at||0)-(b.at||0));}
    catch(e){if(!(e&&e.code==="permission-denied"))console.warn("selfInfo",e);siList=[];}
    siDraw();}
  function siDraw(){const b=$("siNew");if(!b)return;
    // one per soldier: the latest he sent
    const n=new Set(siList.map(x=>x.pid||x.name)).size;b.hidden=!n;if(!n)return;
    b.textContent="";b.append(icon("doc"),el("span",null,n===1?"חייל אחד מילא פרטים בקישור":n+" חיילים מילאו פרטים בקישור"),el("b",null,"בדיקה ושמירה"));}
  function siOpen(){
    if(!siList.length)return;
    if(!unitOptions($("impUnit"))){toast("קודם צריך לפתוח מסגרת (פלוגה/מחלקה) במסך ניהול מסגרות.");return;}
    const last=new Map();siList.forEach(x=>last.set(x.pid||x.name,x));
    const L=[...last.values()],old=siList.filter(x=>!L.includes(x));
    // older copies from the same soldier are dropped together with the one that is saved
    const recs=L.map(x=>({name:String(x.name||"").trim(),pid:String(x.pid||"").replace(/\D/g,""),phone:String(x.phone||"").trim(),address:String(x.address||"").trim(),
      parents:[0,1].map(i=>{const p=(x.parents||[])[i]||{};return {who:p.who||(i?"אמא":"אבא"),name:String(p.name||"").trim(),phone:String(p.phone||"").trim()};}),
      emerg:{name:String((x.emerg||{}).name||"").trim(),phone:String((x.emerg||{}).phone||"").trim()},squad:""}));
    $("impPanel").hidden=false;$("openImp").hidden=true;
    importDetails(recs,"נשלחו בקישור");
    impRows.forEach((r,i)=>{r.siId=L[i].id;});
    old.forEach(x=>{const r=impRows.find(r=>r.siId===(last.get(x.pid||x.name)||{}).id);if(r){r.siOld=(r.siOld||[]).concat(x.id);}});
    renderImp();$("impPanel").scrollIntoView({block:"start",behavior:"smooth"});}
  $("siNew").onclick=siOpen;

  /* ---------- report forms (form.html): the commander makes a short form (e.g. "פער בדסקית": נעליים / צוואר), soldiers fill it in,
     and each answer lands by itself as a פער on that soldier. Forms live as extra reqLinks docs (token = the form), answers in selfInfo (kind:"form"). ---------- */
  let frmList=[];const frmBusy=new Set();
  const FORM_BASE=()=>SL_BASE.replace(/req\.html$/,"form.html");
  const frmText=x=>[x.form||"",[(x.ans||[]).join(", "),x.note||""].filter(Boolean).join(" – ")].filter(Boolean).join(": ");
  // the soldier who sent it: same מספר אישי, else the same name, inside the unit of the link
  function frmWho(x){const inU=z=>z.unit&&LV.every(k=>!x.unit[k]||z.unit[k]===x.unit[k]);const S=soldiers.filter(inU);
    const pid=String(x.pid||"").replace(/\D/g,"");if(pid){const m=S.filter(z=>String(z.num||"").replace(/\D/g,"")===pid);if(m.length===1)return m[0];}
    const n=cleanName(x.name||"");const m=S.filter(z=>cleanName(z.name||"")===n||sameName(z.name||"",x.name||""));return m.length===1?m[0]:null;}
  // the answer becomes a פער on the soldier and the answer is removed, in one go (two open phones can't add it twice)
  async function frmApply(x,so){const ref=fs.doc("selfInfo/"+x.id),sr=fs.doc("soldiers/"+so.id),text=frmText(x);
    return fs.runTransaction(async t=>{const a=await t.get(ref);if(!a.exists)return false;const b=await t.get(sr);if(!b.exists)return false;
      const G=b.data().gaps||[];if(!G.some(g=>g&&(g.text||"").trim()===text))t.update(sr,{gaps:G.concat([{id:newId(),text,at:x.at||Date.now(),by:"דרך הקישור"}])});
      t.delete(ref);return true;});}
  function frmRun(){if(!fs||previewing()||!soldiersLoaded)return;
    frmList.forEach(x=>{if(frmBusy.has(x.id))return;const so=frmWho(x);if(!so)return;frmBusy.add(x.id);
      frmApply(x,so).catch(e=>console.warn("form",e)).finally(()=>setTimeout(()=>frmBusy.delete(x.id),5000));});
    frmDraw();}
  function frmDraw(){const b=$("gpLost");if(!b)return;const L=frmList.filter(x=>!frmWho(x));b.hidden=!L.length;if(!L.length)return;
    b.textContent="";b.append(icon("alert"),el("span",null,L.length===1?"דיווח אחד מהקישור לא שויך לחייל":L.length+" דיווחים מהקישור לא שויכו לחייל"),el("b",null,"שיוך"));}
  // answers whose sender wasn't found: the commander picks the soldier (or drops it)
  function frmLost(){const L=frmList.filter(x=>!frmWho(x));const b=sheet("דיווחים שלא שויכו");
    b.append(el("div","mini","לא מצאתי חייל עם המספר האישי או השם שנכתבו. בוחרים לאיזה חייל זה שייך, והפער נוסף אליו."));
    if(!L.length){b.append(el("div","mini","אין דיווחים שמחכים."));return;}
    L.forEach(x=>{const c=el("div","frmlost");c.append(el("b",null,(x.name||"ללא שם")+(x.pid?" · מ.א "+x.pid:"")),el("div","mini",frmText(x)));
      const sel=el("select");sel.append(new Option("בחירת חייל…",""));visRO(soldiers).slice().sort((a,z)=>(a.name||"").localeCompare(z.name||"","he")).forEach(z=>sel.append(new Option(z.name,z.id)));
      const r=el("div","slrow"),ok=el("button","primary","הוספה כפער");ok.type="button";const del=el("button","ghost","מחיקה");del.type="button";
      ok.onclick=async()=>{const so=soldiers.find(z=>z.id===sel.value);if(!so){toast("בחרו חייל");return;}ok.disabled=true;
        try{await frmApply(x,so);toast("נוסף פער ל"+so.name);c.remove();}catch(e){console.warn(e);ok.disabled=false;toast("לא נשמר. נסו שוב.");}};
      del.onclick=async()=>{del.disabled=true;if(await remove("selfInfo/"+x.id))c.remove();else del.disabled=false;};
      r.append(ok,del);c.append(sel,r);b.append(c);});}
  // the forms: make one, send it, close it
  async function openForms(){
    const b=sheet("קישור לחיילים: דיווח פערים");
    b.append(el("div","mini","בונים טופס קצר (למשל \"פער בדסקית\" עם האפשרויות נעליים וצוואר) ושולחים את הקישור לחיילים. כל מי שממלא נכנס אוטומטית לרשימת הפערים, על השם שלו."));
    const sel=el("select");const lab=el("label","f","מסגרת");lab.append(sel);
    const n=unitOptions(sel,curView()!=="*"&&unitById(curView())?curView():(memberOk()?me.unitId:undefined));
    if(!n){b.append(el("p","err","אין מסגרת פתוחה. קודם פותחים מסגרת במסך ניהול מסגרות."));return;}
    if(n>1)b.append(lab);
    const list=el("div","frmlist"),mk=el("div","frmnew");b.append(list,mk);
    const t=el("input");t.type="text";t.placeholder="למשל: פער בדסקית";t.maxLength=60;const lt=el("label","f","על מה הטופס");lt.append(t);
    const o=el("textarea");o.placeholder="נעליים\nצוואר";o.rows=3;const lo=el("label","f","אפשרויות לבחירה (כל אחת בשורה, אפשר להשאיר ריק)");lo.append(o);
    const cb=(txt,on)=>{const l=el("label","frmck"),c=el("input");c.type="checkbox";c.checked=on;l.append(c,el("span",null,txt));return [l,c];};
    const [lm,m]=cb("אפשר לבחור כמה אפשרויות",true),[lf,f]=cb("שדה הערה חופשית",true);
    const go=el("button","primary","יצירת קישור");go.type="button";
    mk.append(el("div","rssec","טופס חדש"),lt,lo,lm,lf,go);
    const send=(x,url)=>window.open("https://wa.me/?text="+encodeURIComponent((x.form.title||"דיווח")+" – מי שיש לו, פותח את הקישור וממלא:\n"+url),"_blank");
    const draw=async()=>{list.textContent="";const u=unitById(sel.value);if(!u)return;
      let F=[];try{const q=await scoped("reqLinks").get();F=q.docs.map(d=>({id:d.id,...d.data()})).filter(x=>x.form&&x.unit&&pathKey(x.unit)===pathKey(u.path)).sort((a,z)=>(z.at||0)-(a.at||0));}
      catch(e){list.append(el("p","err",e&&e.code==="permission-denied"?"האפשרות עוד לא הופעלה: צריך לעדכן את כללי האבטחה ב-Firebase.":"אין חיבור כרגע. נסו שוב."));return;}
      if(!F.length)return;list.append(el("div","rssec","טפסים פתוחים"));
      F.forEach(x=>{const url=FORM_BASE()+"#"+x.id,c=el("div","frmcard");
        c.append(el("b",null,x.form.title||"דיווח"),el("div","mini",(x.form.opts||[]).length?x.form.opts.join(" · "):"תשובה חופשית"));
        const r=el("div","slrow"),wa=el("button","primary","שליחה בוואטסאפ"),cp=el("button","ghost","העתקה"),cl=el("button","linkbtn","סגירת הטופס");[wa,cp,cl].forEach(z=>z.type="button");
        wa.onclick=()=>send(x,url);
        cp.onclick=async()=>{try{await navigator.clipboard.writeText(url);toast("הקישור הועתק ✓");}catch(_){toast(url);}};
        let armed=false;cl.onclick=async()=>{if(!armed){armed=true;cl.textContent="לחצו שוב כדי לסגור";return;}if(await remove("reqLinks/"+x.id)){toast("הטופס נסגר. הקישור שלו כבר לא עובד.");draw();}};
        r.append(wa,cp);c.append(r,cl);list.append(c);});};
    sel.onchange=draw;
    go.onclick=async()=>{const title=t.value.trim();if(!title){toast("כתבו על מה הטופס");t.focus();return;}
      const u=unitById(sel.value);if(!u)return;
      const opts=[...new Set(o.value.split(/[\n,]/).map(z=>z.trim()).filter(Boolean))].slice(0,12);
      const tok=Array.from(crypto.getRandomValues(new Uint8Array(15)),x=>"abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"[x%57]).join("");
      go.disabled=true;go.textContent="יוצר…";
      const form={title:title.slice(0,60),opts,multi:m.checked,free:f.checked||!opts.length};
      const ok=await write("reqLinks/"+tok,{unit:Object.assign({},u.path),unitName:unitLabel(u),form,by:uid,byName:(me&&me.name)||"",at:Date.now()});
      go.disabled=false;go.textContent="יצירת קישור";
      if(!ok){toast("לא הצלחתי ליצור את הטופס");return;}
      t.value="";o.value="";await draw();send({form},FORM_BASE()+"#"+tok);};
    draw();}
  $("gpLink").onclick=openForms;
  $("gpLost").onclick=frmLost;

  /* ---------- phone notifications: chosen alerts pop up as regular phone notifications while the app is open or in the background ---------- */
  const PN_T=[["rq",'בקש"צ חדש ממתין לאישור',"reqs"],["mine",'הבקש"צ שהגשתי אושר או נדחה',"reqs"],["md","פנייה רפואית חדשה","med"],
    ["wp",'תקלה חדשה באמל"ח',"weapons"],["tk","משימה דחופה חדשה","tasks"],["vf",'תקלה חדשה בכלי (נמ"ר, טנק, רכב)',""],["wr","דיווח בלאי חדש","wear"],["si","חייל מילא פרטים אישיים בקישור","soldiers"],["gl","פער חדש דרך הקישור","gaps"],["ck","סימון נוכחות מהיר הושלמה (כולם סומנו)",""],["nu","משתמש חדש נרשם לאפליקציה","",1],["fb","משוב חדש על האפליקציה","",true]];
  function pnCfg(){let c=null;try{c=JSON.parse(localStorage.getItem("mp-pn")||"null");}catch(_){}c=c||{on:false,t:{}};PN_T.forEach(([k])=>{if(c.t[k]===undefined)c.t[k]=true;});return c;}
  function pnSave(c){try{localStorage.setItem("mp-pn",JSON.stringify(c));}catch(_){}try{pushSync();}catch(_){}}
  /* ---------- Push from the server (functions/index.js): this phone registers once, and the server notifies it even when the app is closed ---------- */
  let pushOn=false;try{pushOn=!!localStorage.getItem("mp-push");}catch(_){}
  const sha=async t=>[...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(t)))].map(b=>b.toString(16).padStart(2,"0")).join("").slice(0,40);
  async function pushRegister(){
    try{
      pushErr="";
      if(typeof FCM_VAPID_KEY==="undefined"||!FCM_VAPID_KEY||!fs||!uid||!me||previewing()){pushErr="האפליקציה עוד לא מוכנה";return false;}
      if(!("serviceWorker" in navigator)||!("PushManager" in window)||!("Notification" in window)){pushErr=/iPhone|iPad/.test(navigator.userAgent)?"באייפון צריך לפתוח את האפליקציה מהאייקון במסך הבית (דרך Safari ← שיתוף ← הוסף למסך הבית)":"הדפדפן הזה לא תומך בהתראות";return false;}
      if(Notification.permission!=="granted"){pushErr=Notification.permission==="denied"?"ההתראות חסומות בהגדרות הטלפון לאפליקציה הזו":"צריך קודם להפעיל התראות למעלה";return false;}
      if(!firebase.messaging)await loadScript("https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js");
      if(firebase.messaging.isSupported&&!(await firebase.messaging.isSupported())){pushErr="הדפדפן הזה לא תומך בהתראות מהשרת";return false;}
      const reg=await navigator.serviceWorker.ready;
      const tok=await firebase.messaging().getToken({vapidKey:FCM_VAPID_KEY,serviceWorkerRegistration:reg});
      if(!tok){pushErr="לא התקבל מזהה מהשרת";return false;}
      const id=await sha(tok),u=myUnit(),c=pnCfg();
      await fs.doc("pushTokens/"+id).set({token:tok,uid,unit:u?Object.assign({},u.path):null,depth:u?u.depth:0,on:!!c.on,t:c.t,at:Date.now(),dev:usDev(),adm:!!realAdmin},{merge:true});
      if(stOn()&&stAndroid())fs.doc("pushTokens/"+id).set({st:true},{merge:true}).catch(e=>console.warn("st",e));
      pushOn=true;try{localStorage.setItem("mp-push",id);}catch(_){}
      return true;
    }catch(e){console.warn("push",e);pushErr=String(e&&(e.code||e.message)||e);return false;}
  }
  /* ---------- Android: one quiet status notification on the lock screen, replaced in place (never a new ping) ---------- */
  const stOn=()=>{try{return localStorage.getItem("mp-stn")==="1";}catch(_){return false;}};
  const stAndroid=()=>/Android/.test(navigator.userAgent);
  let stT=null,stLast="";
  function stSnap(){
    const t=todayKey(),S=vis(soldiers).filter(s=>!isCmdSoldier(s)),here=S.filter(s=>!awayInfo(s.id)).length;
    const pend=vis(requests).filter(r=>isPend(r)).length,tk=rubOn("tasks")?tkOpen().length:0;
    let alr=0;try{alr=Object.keys(ALR).filter(k=>rubOn(k)&&!muted(k)).reduce((n,k)=>n+ALR[k].length,0);}catch(_){}
    let P=[];try{const R=schedRun(t);P=R.P.map((x,i)=>({s:R.m(x.start),e:R.endOf(i),t:String(x.title||"")}));}catch(_){}
    return {on:true,day:t,at:Date.now(),unit:viewName()||"",here,tot:S.length,pend,tk,alr,P};}
  function stPush(now){if(!stOn()||!stAndroid()||previewing()||!ready||!("serviceWorker" in navigator))return;
    clearTimeout(stT);stT=setTimeout(async()=>{try{const s=stSnap(),sig=JSON.stringify(Object.assign({},s,{at:0}));if(sig===stLast&&!now)return;stLast=sig;
      const reg=await navigator.serviceWorker.ready;if(reg.active)reg.active.postMessage({type:"status",snap:s});}catch(e){console.warn("status",e);}},now?0:2500);}
  async function stSet(v){
    try{localStorage.setItem("mp-stn",v?"1":"0");}catch(_){}
    let id=null;try{id=localStorage.getItem("mp-push");}catch(_){}
    if(v){if(Notification.permission!=="granted"){const p=await Notification.requestPermission();if(p!=="granted"){toast("צריך לאשר התראות לאפליקציה");try{localStorage.setItem("mp-stn","0");}catch(_){}return false;}}
      if(!id){await pushRegister();try{id=localStorage.getItem("mp-push");}catch(_){}}
      stLast="";stPush(true);}
    else{try{const reg=await navigator.serviceWorker.ready;if(reg.active)reg.active.postMessage({type:"status",snap:{on:false}});}catch(_){}}
    if(id&&fs)fs.doc("pushTokens/"+id).set({st:!!v},{merge:true}).catch(e=>console.warn("st",e));
    return true;}
  document.addEventListener("visibilitychange",()=>{if(document.hidden)stPush(true);});
  let pushErr="";
  // settings changed (types on/off, all off): tell the server
  function pushSync(){let id=null;try{id=localStorage.getItem("mp-push");}catch(_){}if(!id||!fs||!uid)return;const c=pnCfg();
    fs.doc("pushTokens/"+id).set({uid,on:!!c.on,t:c.t,at:Date.now()},{merge:true}).catch(e=>console.warn("push sync",e));}
  const pnSupported=()=>"Notification" in window&&"serviceWorker" in navigator;
  const nmOf=d=>{const so=soldierById(d.soldierId);return so?so.name:(d.sname||d.ownerName||"");};
  function pnCheck(col,type,d,prev){
    const c=pnCfg();if(!c.on||!ready)return;
    if(col==="requests"){
      if(type==="added"&&d.status==="pending"&&d.addedBy!==uid)pnQueue("rq",[nmOf(d),fmtRange(d),d.reason].filter(Boolean).join(" · "),d.id);
      else if(type==="modified"&&prev&&prev.status!==d.status&&d.status!=="pending"&&d.addedBy===uid&&d.decidedBy!==uid)
        pnQueue("mine",(d.status==="approved"?"✅ אושר":"❌ נדחה")+": "+[nmOf(d),fmtRange(d)].filter(Boolean).join(" · "),d.id);
    }else if(col==="events"&&type==="added"&&d.addedBy!==uid){
      if(d.kind==="med"&&d.status==="pending")pnQueue("md",[nmOf(d),d.reason||d.title].filter(Boolean).join(" · "),d.id);
    }
    if(col==="events"&&type==="modified"&&prev&&VK[d.kind]){
      const was=new Set(openFaults(prev).map(f=>f.id)),nw=openFaults(d).filter(f=>!was.has(f.id)&&f.by!==uid);
      if(nw.length)pnQueue("vf",VK[d.kind].name+" "+d.num+": "+nw.map(f=>f.desc).join(" · "),d.id);
    }
    if(col==="events"&&type==="added"&&d.addedBy!==uid){
      if(d.kind==="task"&&d.pri===1)pnQueue("tk",d.title+(d.who?" · באחריות "+d.who:""),d.id);
      else if(d.kind==="wear")pnQueue("wr",[nmOf(d),d.item].filter(Boolean).join(" · ")+(d.via==="link"?" (מהקישור)":""),d.id);
    }else if(col==="weapons"&&type==="modified"&&prev){
      const was=new Set(openFaults(prev).map(f=>f.id)),nw=openFaults(d).filter(f=>!was.has(f.id)&&f.by!==uid);
      if(nw.length)pnQueue("wp",[d.type,d.num].filter(Boolean).join(" ")+": "+nw.map(f=>f.desc).join(" · "),d.id);
    }
  }
  function fmtRange(r){const a=r.from||r.date||"",b=r.to||"";if(!a)return "";return fmtG(a).slice(0,-5)+(b&&b!==a?"–"+fmtG(b).slice(0,-5):"");}
  // a burst of the same kind (e.g. 6 requests synced at once) becomes one notification
  let pnQ={},pnT=null;
  function pnQueue(k,body,id){(pnQ[k]=pnQ[k]||[]).push(body);if(!pnT)pnT=setTimeout(pnFlush,1200);}
  function pnFlush(){pnT=null;const q=pnQ;pnQ={};const c=pnCfg();
    Object.keys(q).forEach(k=>{if(!c.t[k])return;const T=PN_T.find(x=>x[0]===k);if(!T)return;const L=q[k];
      const title=L.length>1?T[1]+" ("+L.length+")":T[1],body=L.slice(0,4).join("\n")+(L.length>4?"\n…":"");
      pnShow(title,body,k,T[2]);});}
  function pnShow(title,body,tag,hash){
    if(document.visibilityState==="visible"){toast("🔔 "+title+(body?" · "+body.split("\n")[0]:""));haptic(true);return;}
    if(pushOn&&tag!=="fb")return;// the server's push covers it
    if(!pnSupported()||Notification.permission!=="granted")return;
    navigator.serviceWorker.ready.then(reg=>reg.showNotification(title,{body,tag:"mp-"+tag,renotify:true,icon:"icon-192.png",badge:"badge-96.png",lang:"he",dir:"rtl",data:{hash:hash||""}})).catch(e=>console.warn("pn",e));
  }
  if("serviceWorker" in navigator)navigator.serviceWorker.addEventListener("message",e=>{if(e.data&&e.data.type==="nav"){location.hash=e.data.hash||"";if(e.data.go)notifGo(e.data.go);}if(e.data&&e.data.type==="act")notifAct(e.data.act,e.data.id);});
  /* one tap from a notification: אישור / דחייה on a new בקש"צ. The app opens, waits for the request to load, decides it,
     says so, and shows the requests screen. Anyone who may not decide it just lands on the screen. */
  function notifAct(act,id){if(!act||!id)return;let tries=0;
    const go=()=>{const r=ready&&requests.find(x=>x.id===id);
      if(!r){if(++tries<40){setTimeout(go,500);return;}toast('הבקש"צ לא נמצא');location.hash="reqs";return;}
      location.hash="reqs";
      if(r.status!=="pending"){toast(r.status==="approved"?'הבקש"צ כבר אושר':'הבקש"צ כבר נדחה');return;}
      if(!canDecideReq(r.unit)){toast('אין לך הרשאה להחליט על הבקש"צ הזה');return;}
      const ok=act==="rq-ok",s=r.soldierId&&soldiers.find(x=>x.id===r.soldierId),nm=s?cleanName(s.name):(r.sname||"החייל");
      decide(r,ok?"approved":"rejected").then(()=>{toast((ok?'אישרת את הבקש"צ של ':'דחית את הבקש"צ של ')+nm);haptic(true);});};
    go();}
  // tapping a notification: open the exact item it is about (a request, a task, a weapon, a vehicle…) and make it glow
  function notifGo(go){const i=String(go||"").indexOf(":");if(i<0)return;const col=go.slice(0,i),doc=go.slice(i+1);let tries=0;
    const run=()=>{const A={soldiers,weapons,events,requests}[col];const x=ready&&A&&A.find(z=>z.id===doc);
      if(!x){if(++tries<40)setTimeout(run,500);return;}
      if(x.kind==="chk")return; // a finished quick check: the attendance screen it opened on is the place
      const f=alTarget({op:"edit",col,doc,kind:x.kind});if(f)f();};
    run();}
  {const q=new URLSearchParams(location.search),act=q.get("act"),id=q.get("id"),go=q.get("go");
    if((act&&id)||go){try{history.replaceState(null,"",location.pathname+location.hash);}catch(_){}}
    if(act&&id)notifAct(act,id);else if(go)notifGo(go);}
  async function pnTurnOn(){
    if(!pnSupported()){toast(/iPhone|iPad/.test(navigator.userAgent)?"באייפון התראות עובדות רק מהאפליקציה שבמסך הבית (iOS 16.4 ומעלה).":"הדפדפן הזה לא תומך בהתראות.");return false;}
    let p=Notification.permission;if(p==="default")p=await Notification.requestPermission();
    if(p!=="granted"){toast("ההתראות חסומות. מאשרים אותן בהגדרות הטלפון ← הדפדפן או האפליקציה ← התראות.");return false;}
    pushRegister();// also when the app is closed (server push)
    return true;
  }
  // once, on the next open: offer to turn on phone notifications (the system prompt needs a tap, so we ask in-app first)
  // the account half of the one-time reset (see the head of index.html): rubric order, bar and hidden rubrics back to the defaults
  let prefsResetDone=false;
  function prefsResetAcct(){
    if(prefsResetDone||!me||!fs||previewing())return;
    try{if(localStorage.getItem("mp-prefv-acct")!=="1"){prefsResetDone=true;return;}}catch(_){return;}
    prefsResetDone=true;const D=firebase.firestore.FieldValue.delete();
    ["tileOrder","navTabs","tiles","hide","tileManual"].forEach(k=>{delete me[k];});
    qc(fs.doc("members/"+uid).update({tileOrder:D,navTabs:D,tiles:D,hide:D})).then(()=>{try{localStorage.removeItem("mp-prefv-acct");}catch(_){}}).catch(e=>{console.warn("prefs reset",e);prefsResetDone=false;});
    try{renderMe();}catch(_){}tabsSig="";try{tabsUpdate();}catch(_){}tdSig="";renderTileData();
  }
  let pnAskQ=false;
  function pnAskSoon(){if(pnAskQ)return;pnAskQ=true;setTimeout(pnAsk,2200);}
  function pnAsk(){
    if(tourOn||welcomeOpen)return void setTimeout(pnAsk,6000); // after the tour, not on top of it
    if(previewing())return; // the "regular commander" preview keeps no personal settings, so it would ask on every refresh
    // asked again for everyone after server push went live; "not now" asks again after 3 days
    try{const t=+localStorage.getItem("mp-pnask2")||0;if(t&&Date.now()-t<3*864e5)return;}catch(_){return;}
    const iosWeb=/iP(hone|ad|od)/.test(navigator.userAgent)&&!usPwa();
    if(!iosWeb&&!pnSupported())return;
    let demo=false;try{demo=!!sessionStorage.getItem("mp-demo");}catch(_){}
    const c=pnCfg();if(!demo&&!iosWeb&&c.on&&Notification.permission==="granted")return;
    {const o=$("rsheet");if(o&&!o.hidden)return void setTimeout(pnAsk,4000);} // don't cover something already open
    try{localStorage.setItem("mp-pnask2",String(Date.now()));}catch(_){}
    if(iosWeb||Notification.permission==="denied"){
      const b=sheet("התראות בטלפון");const w=el("div","pnask");w.append(icon("bell","pnaskic"));
      if(iosWeb){w.append(el("b",null,"כדי לקבל התראות באייפון, צריך להתקין את האפליקציה"),
        el("div","mini","1. בספארי לוחצים על כפתור השיתוף (ריבוע עם חץ למעלה).\n2. בוחרים \"הוסף למסך הבית\".\n3. פותחים את האפליקציה מהאייקון החדש ומאשרים התראות."));}
      else{w.append(el("b",null,"ההתראות חסומות בטלפון הזה"),
        el("div","mini","כדי לקבל בקש\"צים חדשים, תקלות ומשימות דחופות גם כשהאפליקציה סגורה: הגדרות הטלפון ← אפליקציות ← (הדפדפן או האפליקציה) ← התראות ← לאפשר. אחר כך פותחים שוב את האפליקציה."));}
      w.lastChild.style.whiteSpace="pre-line";
      const ok=el("button","primary","הבנתי");ok.type="button";ok.onclick=()=>closeSheet();w.append(ok);b.append(w);return;}
    const b=sheet("התראות בטלפון");
    const w=el("div","pnask");w.append(icon("bell","pnaskic"),el("b",null,"לקבל התראות גם כשהאפליקציה ברקע?"),
      el("div","mini","בקש\"צים חדשים, תקלות, משימות דחופות ודברים שחתמו עליך. ההתראות מגיעות גם כשהאפליקציה סגורה. אפשר לבחור מה בדיוק ולכבות בכל רגע: ⚙︎ ← התראות."));
    const yes=el("button","primary","אישור התראות");yes.type="button";
    yes.onclick=async()=>{yes.disabled=true;if(await pnTurnOn()){const c2=pnCfg();c2.on=true;pnSave(c2);closeSheet();pnTest();toast("✓ ההתראות פועלות");}else{yes.disabled=false;closeSheet();}};
    const no=el("button","ghost","לא עכשיו");no.type="button";no.onclick=()=>closeSheet();
    const row=el("div","row2");row.append(yes,no);w.append(row);b.append(w);
  }
  // the test always goes to the phone's notification area, so you see what it looks like
  function pnTest(){navigator.serviceWorker.ready.then(reg=>reg.showNotification("ההתראות פועלות ✓",{body:"ככה ייראו ההתראות מהאפליקציה",tag:"mp-test",icon:"icon-192.png",badge:"badge-96.png",lang:"he",dir:"rtl",data:{hash:""}})).catch(()=>toast("ההתראות פועלות ✓"));}
  function pnSettings(b){
    const c=pnCfg();
    shSec(b,"התראות בטלפון");
    const perm=pnSupported()?Notification.permission:"none";
    shTog(b,"קבלת התראות בטלפון",perm==="denied"?"חסום בהגדרות הטלפון":"כשהאפליקציה פתוחה או ברקע",c.on&&perm==="granted",async v=>{
      if(v&&!(await pnTurnOn())){openGear("home");return;}c.on=v;pnSave(c);if(v)pnTest();openGear("home");});
    const live=c.on&&perm==="granted";
    if(live)PN_T.forEach(([k,n,,adm])=>{if(adm&&!isAdmin)return;shTog(b,n,"",c.t[k],v=>{c.t[k]=v;pnSave(c);});});
    if(live&&!pushOn)b.append(el("div","mini","אם האפליקציה סגורה לגמרי, ההתראות לא יגיעו. מה שהצטבר יופיע בפעמון בפתיחה הבאה."));
    if(isAdmin&&!previewing()){const x=el("button","rsact","🔔 שליחת התראה למי שבוחרים");x.type="button";x.onclick=openPushTest;b.append(x);
      b.append(el("div","mini","רק לך: בוחרים מפקד (או את עצמך), והשרת שולח לטלפון שלו התראה, גם כשהאפליקציה סגורה."));}
  }
  /* admin only: send a real server push to one commander's phones, to see that it arrives */
  async function openPushTest(){
    const b=sheet("שליחת התראה");
    // what the notification says (empty = a test notification)
    const cm=el("div","pncompose");const ti=el("input");ti.type="text";ti.maxLength=60;ti.placeholder="כותרת, למשל: מסדר בעוד 10 דקות";
    const bo=el("textarea");bo.rows=2;bo.maxLength=240;bo.placeholder="תוכן ההתראה (לא חובה)";
    const L1=el("label","f","כותרת");L1.append(ti);const L2=el("label","f","תוכן");L2.append(bo);cm.append(L1,L2,el("div","mini","בלי כותרת נשלחת התראת בדיקה."));b.append(cm);
    const st=el("div","mini","טוען את הטלפונים הרשומים…");b.append(st);
    const pick=new Set();let sendBtn=null;const upd=()=>{if(sendBtn){sendBtn.disabled=!pick.size;sendBtn.textContent=pick.size?"שליחה ל-"+(pick.size===1?"אחד":pick.size):"בוחרים למי לשלוח";}};
    const rowsById={};
    let snap;try{snap=await fs.collection("pushTokens").get();}catch(e){console.warn(e);st.textContent=e&&e.code==="permission-denied"?"אין הרשאה לקרוא את רשימת הטלפונים. צריך להוסיף כלל ב-Firestore Rules (ראו בהודעה מ-Claude).":"לא הצלחתי לטעון. בדקו חיבור ונסו שוב.";return;}
    const by={};snap.forEach(d=>{const x=d.data();if(!x.uid)return;(by[x.uid]=by[x.uid]||[]).push(x);});
    // everyone who has an account, not only the registered phones: the others get the reason
    const MB={};try{(await fs.collection("members").get()).forEach(d=>{MB[d.id]=Object.assign({id:d.id},d.data());});}catch(e){console.warn(e);}
    const ids=[...new Set([...Object.keys(by),...Object.keys(MB),uid])].filter(id=>MB[id]||by[id]);if(!ids.includes(uid))ids.push(uid);
    const nm={};ids.forEach(id=>{nm[id]=(MB[id]&&MB[id].name)||"";});
    await Promise.all(ids.filter(id=>!nm[id]).map(async id=>{try{const d=await fs.doc("members/"+id).get();nm[id]=(d.exists&&d.data().name)||"";}catch(_){}}));
    const seen=id=>{const t=MB[id]&&MB[id].lastSeen;return t&&t.toMillis?t.toMillis():typeof t==="number"?t:t&&t.seconds?t.seconds*1000:0;};
    ids.sort((a,c)=>(a===uid?-1:c===uid?1:(!!by[c]-!!by[a])||(seen(c)-seen(a))));
    const nReg=ids.filter(id=>by[id]).length;
    st.textContent=nReg+" מתוך "+ids.length+" רשומים להתראות. מסמנים למי לשלוח ולוחצים שליחה. אצל מי שלא רשום כתוב למה הוא לא מקבל.";
    {const r=el("div","pnallrow");const all=el("button","linkbtn","בחירת כל הרשומים");all.type="button";
      all.onclick=()=>{const on=pick.size<ids.filter(id=>by[id]).length;ids.forEach(id=>{if(!by[id])return;on?pick.add(id):pick.delete(id);const x=rowsById[id];if(x)x.classList.toggle("on",on);});all.textContent=on?"ביטול הבחירה":"בחירת כל הרשומים";upd();};r.append(all);b.append(r);}
    const why=id=>{const m=MB[id]||{},sn=seen(id),ago1=sn?" · נראה "+ago(sn):"";
      if(!sn)return "לא נכנס לאפליקציה מאז שנרשם";
      if(!m.pnPerm)return "עוד לא פתח את הגרסה החדשה של האפליקציה"+ago1;
      if(m.pnPerm==="iosweb")return "אייפון: פותח מ-Safari ולא מהאייקון במסך הבית, ככה אייפון לא שולח התראות"+ago1;
      if(m.pnPerm==="none")return "הדפדפן שלו לא תומך בהתראות"+ago1;
      if(m.pnPerm==="denied")return "חסם התראות בהגדרות הטלפון"+ago1;
      if(m.pnPerm==="default"||!m.pnOn)return "עוד לא אישר התראות באפליקציה"+ago1;
      return "אישר התראות, אבל הטלפון עוד לא נרשם. כדאי שיסגור ויפתח את האפליקציה"+ago1;};
    const DV={ios:"אייפון",android:"אנדרואיד",desktop:"מחשב"};
    ids.forEach(id=>{const L=by[id]||[];
      const x=el("button","rsact");x.type="button";x.style.marginTop="8px";
      x.append(el("span",null,id===uid?"אני"+(nm[id]?" ("+nm[id]+")":""):(nm[id]||"מפקד בלי שם")));
      const last=Math.max(0,...L.map(t=>t.at||0));
      const sub=!L.length?(id===uid?"הטלפון שלך עוד לא רשום להתראות מהשרת":why(id)):L.map(t=>DV[t.dev]||"טלפון").join(", ")+" · נראה "+ago(last)+(L.every(t=>!t.on)?" · כיבה התראות":"");
      const sm=el("div","mini",sub);sm.style.fontWeight="400";x.append(sm);
      if(!L.length){if(id!==uid){x.style.opacity=".8";x.style.cursor="default";}else{x.onclick=async()=>{x.disabled=true;sm.textContent="רושם את הטלפון…";
        if(await pushRegister()){openPushTest();}else{x.disabled=false;sm.textContent="✗ הרישום לא הצליח: "+(pushErr||"שגיאה לא ידועה")+". לחצו לנסות שוב.";}};
        sm.textContent+=" · לחצו כדי לרשום אותו עכשיו";}b.append(x);return;}
      rowsById[id]=x;x.classList.add("pnpick");x.prepend(el("span","pnck",""));
      x.onclick=()=>{pick.has(id)?pick.delete(id):pick.add(id);x.classList.toggle("on",pick.has(id));upd();};
      x.__send=async()=>{sm.textContent="שולח…";const title=ti.value.trim(),body=bo.value.trim();
        try{const ref=await fs.collection("pushTests").add(Object.assign({to:id,by:uid,at:Date.now()},title?{title,body}:{}));
          let un=null;const tm=setTimeout(()=>{if(un)un();sm.textContent="השרת לא ענה תוך 20 שניות. יכול להיות שהפונקציה pushTest עוד לא הועלתה.";x.disabled=false;},20000);
          un=ref.onSnapshot(d=>{const r=d.data()||{};if(!r.done)return;clearTimeout(tm);un();
            sm.textContent=r.ok?"✓ נשלח ל-"+(r.ok===1?"טלפון אחד":r.ok+" טלפונים")+(r.fail?" · "+r.fail+" נכשלו (כנראה הסירו את האפליקציה)":"")+". אם לא קפצה התראה, בדקו שההתראות מותרות בהגדרות הטלפון."
              :r.n?"✗ השליחה נכשלה: "+(r.err||"שגיאה לא ידועה"):"✗ אין טלפון רשום";},e=>{console.warn(e);});
        }catch(e){console.warn(e);sm.textContent=e&&e.code==="permission-denied"?"השליחה נחסמה. צריך להוסיף את הכלל של pushTests ב-Firestore Rules.":"השליחה לא הצליחה. נסו שוב.";}};
      b.append(x);});
    sendBtn=el("button","primary sticky-send");sendBtn.type="button";
    sendBtn.onclick=async()=>{if(!pick.size)return;if(ti.value.trim()&&!confirmTwice(sendBtn))return;
      const L=[...pick];pick.clear();Object.values(rowsById).forEach(x=>x.classList.remove("on"));upd();
      for(const id of L){const x=rowsById[id];if(x&&x.__send)await x.__send();}
      toast("נשלח ל-"+L.length);};
    b.append(sendBtn);upd();
  }
  // a message to people needs a second tap, so nothing goes out by mistake
  function confirmTwice(btn){if(btn.dataset.armed){delete btn.dataset.armed;return true;}btn.dataset.armed="1";const t=[...btn.childNodes];btn.textContent="לשלוח? לחצו שוב";setTimeout(()=>{if(btn.dataset.armed){delete btn.dataset.armed;btn.replaceChildren(...t);}},3500);return false;}


  /* ---------- הישגים נדרשים: what every soldier must reach by a date, and who already does ---------- */
  const glEv=()=>visRO(events).filter(x=>x.kind==="goal");
  // who the achievement is required of: everyone (default) or a chosen list
  const glFor=(g,sq)=>{const S=fitSoldiers(sq||"*");return Array.isArray(g.for)&&g.for.length?S.filter(s=>g.for.includes(s.id)):S;};
  let glOpen=null,glEditId=null,glShowOld=false;
  function glDaysTxt(due){if(!due)return "";const d=Math.round((parseKey(due)-parseKey(todayKey()))/864e5);
    return d<0?"⏰ עבר התאריך ("+shortD(due)+")":d===0?"📅 עד היום":d===1?"📅 עד מחר":"📅 עד "+shortD(due)+" · עוד "+d+" ימים";}
  function glStat(g){const S=glFor(g),n=S.filter(s=>(g.ok||{})[s.id]).length;return {n,tot:S.length};}
  function renderGoals(){
    const G=glEv().sort((a,b)=>(a.due||"9").localeCompare(b.due||"9")),t=todayKey(),act=G.filter(g=>!g.due||g.due>=t||glStat(g).n<glStat(g).tot);
    {const nx=act.find(g=>g.due&&g.due>=t);$("cntGl").textContent=G.length?act.length+" פעילים"+(nx?" · הקרוב "+shortD(nx.due):""):"אין הישגים";}
    if($("v-goals").hidden)return;
    const cur=glOpen&&G.find(g=>g.id===glOpen);if(glOpen&&!cur){glOpen=null;}
    $("glMain").hidden=!!cur;$("glOne").hidden=!cur;
    $("glH").textContent=cur?cur.title:"הישגים נדרשים";$("glBack").textContent=cur?"→ הישגים":"→ חזרה";
    if(cur){
      $("glODue").textContent=glDaysTxt(cur.due);$("glONote").textContent=[Array.isArray(cur.for)&&cur.for.length?"👥 נדרש מ־"+glFor(cur).length+" חיילים מסוימים":"👥 נדרש מכל החיילים",cur.note||""].filter(Boolean).join(" · ");
      squadSelect($("glSquad"));
      const sq=$("glSquad").value||"*",S=glFor(cur,sq),mk="gl:"+cur.id,marks=new Set(Object.keys(cur.ok||{}));setMarks(mk,marks);
      const cnt=()=>{const n=S.filter(s=>marks.has(s.id)).length;progress($("glBar"),$("glCnt"),n,S.length);$("glCnt").textContent=n+" מתוך "+S.length+" עומדים · "+(S.length-n)+" עוד לא";$("glCount").textContent=n+"/"+S.length;};
      const ul=$("glRows");ul.textContent="";
      S.forEach(s=>ul.append(rollRow(s.id,marks,mk,()=>{const on=marks.has(s.id);patch("events/"+cur.id,{["ok."+s.id]:on?1:firebase.firestore.FieldValue.delete()});cnt();},
        b=>{const i=el("div","info");i.append(withPk(el("div","n1",s.name),s),el("div","n3",sqName(s)));b.append(i);})));
      cnt();
      const dd=$("glDel");dd.textContent="";dd.append(delBtn(async()=>{if(await remove("events/"+cur.id))location.hash="goals";},"מחיקת ההישג"));
      return;
    }
    $("glCount").textContent=G.length||"";
    const row=g=>{const st=glStat(g),li=el("li","tap glrow"+(g.due&&g.due<t&&st.n<st.tot?" late":"")+(st.tot&&st.n===st.tot?" full":""));li.onclick=()=>{location.hash="goal-"+g.id;};
      onLong(li,()=>{const b=sheet(g.title);b.append(el("div","mini",glDaysTxt(g.due)+" · "+st.n+"/"+st.tot+" עומדים"));
        const ed=el("button","rsact","✏️ עריכת ההישג");ed.type="button";ed.onclick=()=>{closeSheet();setTimeout(()=>glFormOpen(g),250);};
        b.append(ed,delBtn(async()=>{if(await remove("events/"+g.id)){closeSheet();toast("נמחק: "+g.title);}},"🗑 מחיקת ההישג"));
        const cn=el("button","ghost","ביטול");cn.type="button";cn.onclick=closeSheet;b.append(cn);});
      const info=el("div","info");info.append(el("div","n1",g.title),el("div","n3",glDaysTxt(g.due)+(g.note?" · "+g.note:"")));
      const pg=el("div","minibar");const sp=el("span");sp.style.width=(st.tot?Math.round(st.n/st.tot*100):0)+"%";pg.append(sp);
      li.append(info,el("span","nmst"+(st.tot&&st.n===st.tot?" full":""),st.n+"/"+st.tot),el("span","mini","‹"),pg);return li;};
    const old=G.filter(g=>!act.includes(g));
    glDoneDraw(G,t);
    const ul=$("glList");ul.textContent="";act.forEach(g=>ul.append(row(g)));
    $("glEmpty").hidden=G.length>0;
    const ob=$("glOldBtn");ob.hidden=!old.length;ob.textContent=(glShowOld?"▾ ":"‹ ")+"הושלמו ("+old.length+")";
    const ol=$("glOld");ol.hidden=!glShowOld||!old.length;ol.textContent="";if(glShowOld)old.slice().reverse().forEach(g=>ol.append(row(g)));
  }
  $("glOldBtn").onclick=()=>{glShowOld=!glShowOld;renderGoals();};
  // goals everyone met whose date has passed: ask once whether to delete them (or keep them, and don't ask again)
  const glKeep=()=>{try{return new Set(JSON.parse(localStorage.getItem("mp-glkeep")||"[]"));}catch(_){return new Set();}};
  // goals whose date has passed (met or not): a small line on the page, and once per visit a floating card asks whether to delete them
  const glSaveKeep=ids=>{const k=glKeep();ids.forEach(i=>k.add(i));try{localStorage.setItem("mp-glkeep",JSON.stringify([...k].slice(-200)));}catch(_){}};
  let glAskSig="",glFloatOn=false;
  function glDoneDraw(G,t){const box=$("glDone");if(!box)return;const K=glKeep();
    const D=G.filter(g=>g.due&&g.due<t&&!g.keepPast&&!K.has(g.id)).sort((a,b)=>a.due.localeCompare(b.due));
    box.hidden=!D.length;box.textContent="";if(!D.length)return;
    const b=el("button","gldline");b.type="button";b.innerHTML=GL_CLOCK;
    b.append(el("span",null,D.length===1?"להישג אחד עבר התאריך":"ל־"+D.length+" הישגים עבר התאריך"),el("b",null,"טיפול"));
    b.onclick=()=>glAskFloat(D);box.append(b);
    const sig=D.map(g=>g.id).join(",");if(sig!==glAskSig){glAskSig=sig;setTimeout(()=>{if(!$("v-goals")||$("v-goals").hidden)return;glAskFloat(D);},450);}}
  const GL_CLOCK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M5 3.5 2.5 6M19 3.5 21.5 6"/></svg>';
  function glAskFloat(D){if(glFloatOn||!D.length)return;glFloatOn=true;
    const ov=el("div","ndfloat glfloat");ov.setAttribute("role","dialog");ov.setAttribute("aria-modal","true");const c=el("div","ndfcard");ov.append(c);
    const ic=el("span","glfic");ic.innerHTML=GL_CLOCK;
    const head=el("div","glfhead"),ttl=el("div");ttl.append(el("b",null,"עבר התאריך"),el("p",null,D.length===1?"להישג הזה כבר עבר התאריך. למחוק אותו?":"ל־"+D.length+" הישגים כבר עבר התאריך. למחוק אותם?"));head.append(ic,ttl);c.append(head);
    let left=D.slice();
    const close=()=>{ov.classList.add("out");setTimeout(()=>{ov.remove();glFloatOn=false;},220);};
    const all=el("button","glfall");all.type="button";let armed=false;
    const setAll=()=>{all.textContent=armed?"לחצו שוב למחיקת כל "+left.length:"מחיקת כל "+left.length;all.classList.toggle("armed",armed);all.hidden=left.length<2;};
    all.onclick=async()=>{if(!armed){armed=true;setAll();setTimeout(()=>{armed=false;if(document.body.contains(all))setAll();},4000);return;}
      all.disabled=true;const n=left.length;for(const g of left)await remove("events/"+g.id);toast("נמחקו "+n+" הישגים");close();};
    setAll();c.append(all);
    const list=el("div","glflist");c.append(list);
    const gone=(r,g)=>{left=left.filter(x=>x!==g);setAll();
      r.animate([{opacity:1,transform:"none"},{opacity:0,transform:"translateX(24px)"}],{duration:220,easing:M_OUT,fill:"forwards"}).onfinish=()=>{r.remove();if(!left.length)close();};};
    D.forEach(g=>{const st=glStat(g),done=st.tot&&st.n===st.tot,r=el("div","glfrow");
      const info=el("div","glfi");info.append(el("b",null,g.title),el("span",done?"ok":null,(done?"הושלם":st.n+"/"+st.tot)+" · עד "+shortD(g.due)));
      const del=el("button","glfdel","מחיקה"),keep=el("button","glfkeep","להשאיר");del.type=keep.type="button";
      del.onclick=async()=>{del.disabled=true;if(await remove("events/"+g.id))gone(r,g);else del.disabled=false;};
      // "keep" is saved on the goal itself, so it stops asking every commander in the unit
      keep.onclick=async()=>{keep.disabled=true;glSaveKeep([g.id]);await patch("events/"+g.id,{keepPast:true,keepBy:uid,keepAt:Date.now()});gone(r,g);};
      r.append(info,keep,del);list.append(r);});
    const later=el("button","ghost","אחר כך");later.type="button";later.onclick=close;c.append(later);
    ov.onclick=e=>{if(e.target===ov)close();};
    const esc=e=>{if(e.key==="Escape"){close();document.removeEventListener("keydown",esc);}};document.addEventListener("keydown",esc);
    document.body.append(ov);setTimeout(()=>later.focus({preventScroll:true}),50);}
  $("glBack").onclick=()=>{location.hash=glOpen?"goals":"";};
  $("glSquad").onchange=()=>renderGoals();
  let glSel=null;// null = everyone, else a Set of soldier ids
  function glPickDraw(){
    $("glForSeg").querySelectorAll("button").forEach(b=>b.classList.toggle("on",(b.dataset.v==="some")===!!glSel));
    $("glPick").hidden=!glSel;if(!glSel)return;
    const S=fitSoldiers("*"),q=$("glPickQ");q.textContent="";
    const grp=(label,L)=>{if(!L.length)return;const all=L.every(s=>glSel.has(s.id));const b=el("button","chipbtn"+(all?" on":""),label+" · "+L.length);b.type="button";
      b.onclick=()=>{L.forEach(s=>all?glSel.delete(s.id):glSel.add(s.id));glPickDraw();};q.append(b);};
    if(multiView())viewPlatoons().forEach(u=>grp(unitNoun(u),S.filter(s=>sqOk(s,"u:"+u.id))));
    else [...new Set(S.map(s=>s.squad||""))].sort((a,b)=>(a||"ת").localeCompare(b||"ת","he")).forEach(sq=>grp(sq?"כיתה "+sq:"ללא כיתה",S.filter(s=>(s.squad||"")===sq)));
    [...new Set(S.map(s=>s.pakal).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"he")).forEach(p=>grp('פק"ל '+p,S.filter(s=>s.pakal===p)));
    $("glPickN").textContent="נבחרו "+S.filter(s=>glSel.has(s.id)).length+" מתוך "+S.length+" חיילים";
    const ul=$("glPickL");ul.textContent="";
    S.forEach(s=>{const li=el("li");const lb=el("label","glpi");const cb=el("input");cb.type="checkbox";cb.checked=glSel.has(s.id);
      cb.onchange=()=>{cb.checked?glSel.add(s.id):glSel.delete(s.id);glPickDraw();};
      lb.append(cb,el("span",null,s.name),el("span","mini",[sqName(s),s.pakal||""].filter(Boolean).join(" · ")));li.append(lb);ul.append(li);});
  }
  $("glForSeg").querySelectorAll("button").forEach(b=>b.onclick=()=>{glSel=b.dataset.v==="some"?(glSel||new Set()):null;glPickDraw();});
  const glFormOpen=g=>{glEditId=g?g.id:null;glSel=g&&Array.isArray(g.for)&&g.for.length?new Set(g.for):null;glPickDraw();$("glForm").hidden=false;$("glNew").hidden=true;$("glFormT").textContent=g?"עריכת הישג נדרש":"הישג נדרש חדש";
    $("glSave").textContent=g?"שמירת השינויים":"שמירת ההישג";$("glTitle").value=g?g.title:"";$("glDue").value=g?g.due||"":"";$("glNote").value=g?g.note||"":"";showErr("glErr","");
    if(g){$("glMain").hidden=false;$("glOne").hidden=true;}setTimeout(()=>$("glTitle").focus(),100);};
  const glFormClose=()=>{$("glForm").hidden=true;$("glNew").hidden=false;glEditId=null;};
  $("glNew").onclick=()=>glFormOpen(null);
  $("glCancel").onclick=()=>{const was=glEditId;glFormClose();if(was)renderGoals();};
  $("glEdit").onclick=()=>{const g=glEv().find(x=>x.id===glOpen);if(g)glFormOpen(g);};
  $("glForm").onsubmit=async e=>{e.preventDefault();
    const title=$("glTitle").value.trim(),due=$("glDue").value,note=$("glNote").value.trim();
    if(!title)return showErr("glErr","כתבו מה ההישג הנדרש.");if(!due)return showErr("glErr","בחרו עד מתי צריך לעמוד בהישג.");
    const forIds=glSel?[...glSel].filter(id=>soldierById(id)):null;
    if(glSel&&!forIds.length)return showErr("glErr","בחרו לפחות חייל אחד, או \"כל החיילים\".");
    const forV=forIds||[];
    const btn=$("glSave");btn.disabled=true;let ok;
    if(glEditId)ok=await patch("events/"+glEditId,{title,due,note,for:forV,editedBy:uid,editedByName:(me&&me.name)||"",editedAt:Date.now()},"glErr");
    else{const unit=writeUnit();if(!unit){btn.disabled=false;return showErr("glErr","בחרו קודם מסגרת מוצגת במסך הראשי.");}
      const id=newId();ok=await write("events/"+id,{kind:"goal",title,due,note,for:forV,ok:{},unit,addedBy:uid,addedByName:(me&&me.name)||"",at:Date.now()},"glErr");if(ok)glOpen=null;}
    btn.disabled=false;if(ok){glFormClose();renderGoals();}};
  $("glAll").onclick=()=>{const g=glEv().find(x=>x.id===glOpen);if(!g)return;const S=glFor(g,$("glSquad").value||"*"),u={};
    S.forEach(s=>{u["ok."+s.id]=1;});if(S.length)patch("events/"+g.id,u);};
  // WhatsApp: one goal = full detail (who's missing by squad, then who meets it); all goals = a short block each
  function glWaText(G,full){
    const t=todayKey(),bar=p=>"🟩".repeat(Math.round(p/10))+"⬜".repeat(10-Math.round(p/10));
    const due=g=>{if(!g.due)return "";const d=Math.round((parseKey(g.due)-parseKey(t))/864e5);return "📅 עד "+waDate(parseKey(g.due))+(d<0?" · ⏰ עבר התאריך":d===0?" · היום!":d===1?" · מחר":" · עוד "+d+" ימים");};
    const multi=new Set(fitSoldiers("*").map(s=>s.squad||"")).size>1;
    const bySq=L=>{const sq=[...new Set(L.map(s=>s.squad||""))];if(!multi)return L.map(s=>"• "+s.name);
      return sq.sort((a,b)=>(a||"ת").localeCompare(b||"ת","he")).map(q=>(q?"כיתה "+q:"ללא כיתה")+": "+L.filter(s=>(s.squad||"")===q).map(s=>s.name).join(", "));};
    const out=[];const vn=viewName();
    if(!full)out.push("🏆 *הישגים נדרשים*"+(vn?" · "+vn:"")+" · "+waDate(parseKey(t)));
    G.forEach(g=>{const S=glFor(g),ok=S.filter(s=>(g.ok||{})[s.id]),miss=S.filter(s=>!(g.ok||{})[s.id]),p=S.length?Math.round(ok.length/S.length*100):0;
      out.push("");out.push((full?"🏆 ":"▪️ ")+"*"+g.title+"*");if(g.due)out.push(due(g));if(full&&g.note)out.push("📝 "+g.note);
      out.push("📊 "+ok.length+"/"+S.length+" עומדים ("+p+"%) "+bar(p));
      if(!miss.length){out.push("✅ כולם עומדים בהישג!");return;}
      if(full){out.push("","❌ *עוד לא עומדים ("+miss.length+"):*",...bySq(miss));if(ok.length)out.push("","✅ *עומדים ("+ok.length+"):*",...bySq(ok));}
      else out.push("❌ עוד לא: "+miss.map(s=>s.name).join(", "));});
    return out.join("\n").replace(/^\n/,"");
  }
  $("glWa").onclick=()=>{
    const t=todayKey(),G=glEv().sort((a,b)=>(a.due||"9").localeCompare(b.due||"9")),one=glOpen&&G.find(g=>g.id===glOpen);
    if(one){sendWA(glWaText([one],true));return;}
    const A=G.filter(g=>!g.due||g.due>=t||glFor(g).some(s=>!(g.ok||{})[s.id]));if(!A.length){toast("אין הישגים לשליחה");return;}
    if(A.length===1){sendWA(glWaText(A,false));return;}
    // choose which goals go in the message
    const b=sheet("שליחה בוואטסאפ");b.append(el("div","mini","מסמנים אילו הישגים לשלוח. אפשר לשלוח אחד אחד, או כמה ביחד בהודעה אחת."));
    const sel=new Set(A.map(g=>g.id)),list=el("div","glwal");
    const go=el("button","primary","");go.type="button";
    const upd=()=>{go.textContent=sel.size?"שליחת "+(sel.size===1?"הישג אחד":sel.size+" הישגים"):"בחרו הישג";go.disabled=!sel.size;};
    const tg=el("button","linkbtn","");tg.type="button";const tgU=()=>{tg.textContent=sel.size===A.length?"ביטול הסימון":"סימון הכול";};
    tg.onclick=()=>{const on=sel.size!==A.length;A.forEach(g=>on?sel.add(g.id):sel.delete(g.id));list.querySelectorAll("input").forEach(c=>c.checked=on);upd();tgU();};
    A.forEach(g=>{const st=glStat(g),l=el("label","gcrow"),c=el("input");c.type="checkbox";c.checked=true;c.onchange=()=>{c.checked?sel.add(g.id):sel.delete(g.id);upd();tgU();};
      const d=el("div");d.append(el("b",null,g.title),el("span","mini",st.n+"/"+st.tot+" עומדים"+(g.due?" · "+glDaysTxt(g.due):"")));
      const one=el("button","ghost","רק זה");one.type="button";one.onclick=e=>{e.preventDefault();closeSheet();sendWA(glWaText([g],true));};
      l.append(c,d,one);list.append(l);});
    go.onclick=()=>{const L=A.filter(g=>sel.has(g.id));closeSheet();sendWA(L.length===1?glWaText(L,true):glWaText(L,false));};
    upd();tgU();b.append(tg,list,go);};
  /* ---------- שבצ"ק: who guards, which posts, when everyone must be awake → the app builds the list by itself ---------- */
  const GD_H=36e5;
  // every shift of every post between the two times. hist = shifts from earlier lists (a shift that is still going on is carried in)
  function gdSlots(G,hist){
    const out=[];
    G.posts.forEach(p=>{const a=Math.max(G.from,p.f||G.from),b=Math.min(G.to,p.t||G.to),d=p.d*GD_H,cap=Math.max(1,p.cap||1);let t=a;
      if(!(d>0)||!(b>a))return;
      const on=hist.filter(x=>x.n===p.n&&x.s<a&&x.e>a).slice(0,cap);
      if(on.length){const e=Math.min(b,Math.max(...on.map(x=>x.e)));const w=on.map(x=>x.sid);while(w.length<cap)w.push("");out.push({p:p.id,s:a,e,w,k:w.map(x=>x?1:0),c:1});t=e;}
      for(;t<b;t+=d)out.push({p:p.id,s:t,e:Math.min(b,t+d),w:Array(cap).fill(""),k:Array(cap).fill(0)});});
    return out.sort((x,y)=>x.s-y.s||G.posts.findIndex(p=>p.id===x.p)-G.posts.findIndex(p=>p.id===y.p));
  }
  // the hours nobody may sleep, as real times
  function gdAwake(G,from,to){
    const o=[],hm=v=>{const m=/^(\d{1,2}):(\d{2})$/.exec(v||"");return m?+m[1]*60+ +m[2]:null;};
    const d=new Date(from);d.setHours(0,0,0,0);d.setDate(d.getDate()-1);
    for(;d.getTime()<to;d.setDate(d.getDate()+1))(G.awake||[]).forEach(w=>{const a=hm(w.f),b=hm(w.t);if(a==null||b==null||a===b)return;
      const at=(m,x)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+x,0,m).getTime();
      const s=at(a,0),e=at(b,b<a?1:0);if(e>from&&s<to)o.push([Math.max(s,from),Math.min(e,to)]);});
    o.sort((x,y)=>x[0]-y[0]);const r=[];o.forEach(x=>{const l=r[r.length-1];if(l&&x[0]<=l[1])l[1]=Math.max(l[1],x[1]);else r.push(x);});return r;
  }
  const gdBusy=(G,sid)=>{const l=(G.lim||{})[sid]||{};return l.bf&&l.bt&&l.bt>l.bf?[{s:l.bf,e:l.bt,n:l.bn||"עסוק",r:Math.min(12,3*(l.bt-l.bf)/GD_H),fix:1,busy:1}]:[];};
  // one soldier's shifts in order: earlier lists, a fixed task, and this list
  function gdLine(G,hist,sid,slots){
    const P={};G.posts.forEach(p=>{P[p.id]=p;});
    const L=hist.filter(x=>x.sid===sid&&!slots.some(z=>z.c&&z.w.includes(sid)&&P[z.p].n===x.n&&x.e>G.from)).map(x=>({s:x.s,e:x.e,n:x.n,r:x.r,fix:1,old:1})).concat(gdBusy(G,sid));
    slots.forEach(z=>{if(z.w.includes(sid)){const h=z.c?hist.find(x=>x.sid===sid&&x.n===P[z.p].n&&x.e>G.from):null;L.push({s:h?Math.min(h.s,z.s):z.s,e:z.e,n:P[z.p].n,r:P[z.p].r,p:z.p,sl:z,fix:z.c?1:0});}});
    return L.sort((a,b)=>a.s-b.s||a.e-b.e);
  }
  // every rest that is shorter than the rule, every overlap, every empty place
  function gdIssues(G,hist,slots){
    const o=[];
    [...new Set(slots.flatMap(z=>z.w).filter(Boolean))].forEach(sid=>{const L=gdLine(G,hist,sid,slots),lim=(G.lim||{})[sid]||{};
      for(let i=0;i<L.length;i++){const x=L[i],a=L[i-1];
        if(!x.fix&&((lim.f&&x.s<lim.f)||(lim.t&&x.e>lim.t)||(lim.no||[]).includes(x.p)))o.push({t:"lim",sid,at:x.s,n:x.n});
        if(!a||(x.fix&&a.fix))continue;const g=(x.s-a.e)/GD_H;if(g<0)o.push({t:"over",sid,at:x.s,n:x.n});else if(g<a.r-1e-6)o.push({t:"rest",sid,at:x.s,n:x.n,g,r:a.r,after:a.n});}});
    slots.forEach(z=>{const m=z.w.filter(x=>!x).length;if(m)o.push({t:"empty",at:z.s,n:(G.posts.find(p=>p.id===z.p)||{}).n,m});});
    return o.sort((a,b)=>a.at-b.at);
  }
  // how much each one can sleep: not on duty, not busy, not in the awake hours
  function gdSleep(G,hist,slots,sid){
    const lim=(G.lim||{})[sid]||{},a=Math.max(G.from,lim.f||0),b=Math.min(G.to,lim.t||G.to);if(b<=a)return {tot:0,max:0};
    const B=gdLine(G,hist,sid,slots).map(x=>[x.s,x.e]).concat(gdAwake(G,a,b)).filter(x=>x[1]>a&&x[0]<b).sort((x,y)=>x[0]-y[0]);
    let c=a,tot=0,max=0;B.concat([[b,b]]).forEach(([s,e])=>{const g=s-c;if(g>0){tot+=g;max=Math.max(max,g);}c=Math.max(c,e);});
    return {tot:tot/GD_H,max:max/GD_H};
  }
  // how many people the rules need if everybody rests in full
  const gdNeed=G=>G.posts.filter(p=>!p.f&&!p.t).reduce((n,p)=>n+(p.cap||1)*(p.d+p.r)/p.d,0);
  // the search: start from a random list, keep changing and swapping, settle on the best. rests first, then equal load
  function gdSolver(G,hist,slots,rnd){
    const who=G.who.slice(),N=who.length,P={};G.posts.forEach(p=>{P[p.id]=p;});
    const Z=slots.map(z=>{const p=P[z.p],aw=gdAwake(G,z.s,z.e).reduce((n,x)=>n+x[1]-x[0],0);return {s:z.s,e:z.e,n:p.n,r:p.r,p:z.p,long:p.d>=6,ld:(z.e-z.s-aw)/GD_H,h:(z.e-z.s)/GD_H,c:!!z.c};});
    const seats=[];slots.forEach((z,i)=>z.w.forEach((sid,j)=>seats.push({z:i,j,lock:!!z.k[j]&&(!!sid),a:sid?who.indexOf(sid):-1})));
    const st=who.map(sid=>{const l=(G.lim||{})[sid]||{},H=hist.filter(x=>x.sid===sid&&!(slots.some(z=>z.c&&z.w.includes(sid)&&P[z.p].n===x.n)&&x.e>G.from)).map(x=>({s:x.s,e:x.e,n:x.n,r:x.r,fix:1,old:1}));
      const fix=H.concat(gdBusy(G,sid)).sort((a,b)=>a.s-b.s);
      const av=Math.max(.2,(Math.min(G.to,l.t||G.to)-Math.max(G.from,l.f||0))/(G.to-G.from));
      const ho=H.filter(x=>x.e>G.from-72*GD_H).reduce((n,x)=>{const aw=gdAwake(G,x.s,x.e).reduce((m,y)=>m+y[1]-y[0],0);return n+(x.e-x.s-aw)/GD_H;},0);
      const lg=hist.filter(x=>x.sid===sid&&x.e-x.s>=6*GD_H&&x.s<G.from).map(x=>x);
      return {l,fix,av,ho,lg,L:[]};});
    const BAD=1e7,EMPTY=5e4;
    const cost=q=>{const o=st[q],L=o.fix.concat(o.L.map(i=>Z[i]));L.sort((a,b)=>a.s-b.s);let c=0,ld=o.ho,first=true,longs=0;
      for(let i=0;i<L.length;i++){const x=L[i],a=i?L[i-1]:null;
        if(a&&!(a.fix&&(x.fix||x.c))){const g=(x.s-a.e)/GD_H;if(g<0)c+=BAD;else{if(g<a.r){const f=(a.r-g)/a.r;c+=400+20000*f*f;}const m=Math.min(6,a.r);if(g<m)c+=1500+1500*(m-g)*(m-g);}}
        if(x.fix)continue;
        ld+=x.ld;
        if(!x.c){if((o.l.f&&x.s<o.l.f)||(o.l.t&&x.e>o.l.t)||(o.l.no||[]).includes(x.p))c+=BAD;
          if(first&&a&&a.old&&a.n===x.n)c+=150;
          if(x.long){if(longs)c+=2500;for(const y of o.lg)if(y.n===x.n){const d=(x.s-y.s)/(24*GD_H);if(d<4)c+=500*(4-d);}longs++;}}
        first=false;
        let w=0;for(let k=i;k>=0&&L[k].s>x.e-24*GD_H;k--)w+=(L[k].e-L[k].s)/GD_H;if(w>10&&!x.c)c+=700*(w-10);}
      return c+40*ld*ld/o.av;};
    seats.forEach(s=>{if(s.a>=0)st[s.a].L.push(s.z);});
    const free=seats.filter(s=>!s.lock&&!Z[s.z].c),cst=who.map((_,q)=>cost(q));
    let cur=cst.reduce((a,b)=>a+b,0)+seats.filter(s=>s.a<0).length*EMPTY,best=cur,bestA=seats.map(s=>s.a);
    const rm=(q,z)=>{const L=st[q].L;L.splice(L.indexOf(z),1);};
    const step=T=>{const s=free[rnd()*free.length|0];let s2=null,na;
      if(rnd()<.45&&free.length>1){s2=free[rnd()*free.length|0];if(s2.a===s.a||s2.z===s.z)return;na=s2.a;}
      else{na=rnd()*N|0;if(na===s.a)return;}
      const oa=s.a;let d=0;
      if(oa>=0){rm(oa,s.z);if(s2)st[oa].L.push(s2.z);}else if(!s2)d-=EMPTY;
      if(na>=0){if(s2)rm(na,s2.z);st[na].L.push(s.z);}
      const c1=oa>=0?cost(oa):0,c2=na>=0?cost(na):0;d+=c1-(oa>=0?cst[oa]:0)+c2-(na>=0?cst[na]:0);
      if(d<=0||(T>0&&rnd()<Math.exp(-d/T))){if(oa>=0)cst[oa]=c1;if(na>=0)cst[na]=c2;s.a=na;if(s2)s2.a=oa;cur+=d;if(cur<best-1e-6){best=cur;bestA=seats.map(x=>x.a);}}
      else{if(na>=0){rm(na,s.z);if(s2)st[na].L.push(s2.z);}if(oa>=0){if(s2)rm(oa,s2.z);st[oa].L.push(s.z);}}};
    const load=A=>{st.forEach(o=>{o.L=[];});seats.forEach((s,i)=>{s.a=A[i];if(s.a>=0)st[s.a].L.push(s.z);});who.forEach((_,q)=>{cst[q]=cost(q);});cur=cst.reduce((a,b)=>a+b,0)+seats.filter(s=>s.a<0).length*EMPTY;};
    return {free:free.length,step,restart:()=>load(bestA.slice()),scramble:()=>load(seats.map(s=>s.lock||Z[s.z].c?s.a:-1)),best:()=>best,
      result:()=>{
        // a place that could only be filled by breaking a hard rule stays empty, and the list says so
        load(bestA.slice());free.forEach(s=>{if(s.a<0)return;const q=s.a;if(cst[q]>=BAD){rm(q,s.z);const c=cost(q);if(cst[q]-c>=BAD/2){s.a=-1;cst[q]=c;}else st[q].L.push(s.z);}});
        const w=slots.map(z=>z.w.slice());seats.forEach(s=>{w[s.z][s.j]=s.a>=0?who[s.a]:(s.lock?w[s.z][s.j]:"");});return slots.map((z,i)=>Object.assign({},z,{w:w[i],k:z.k.slice()}));}};
  }
  const gdEv=()=>visRO(events).filter(x=>x.kind==="guard"&&x.from&&x.to&&Array.isArray(x.slots)).sort((a,b)=>b.from-a.from);
  // shifts from the lists before this one. where lists overlap, the later one wins
  function gdHist(from,exId){
    const E=gdEv().filter(x=>x.id!==exId&&x.from<from&&x.to>from-96*GD_H).sort((a,b)=>b.from-a.from||(b.at||0)-(a.at||0));let lim=from;const o=[];
    E.forEach(g=>{if(g.from>=lim&&lim!==from)return;const P={};(g.posts||[]).forEach(p=>{P[p.id]=p;});
      g.slots.forEach(z=>{if(z.s>=lim||!P[z.p])return;z.w.forEach(sid=>{if(sid)o.push({sid,s:z.s,e:z.e,n:P[z.p].n,r:P[z.p].r});});});lim=Math.min(lim,g.from);});
    return o;
  }
  const GD_D=["ראשון","שני","שלישי","רביעי","חמישי","שישי","שבת"];
  const gdT=t=>{const d=new Date(t);return p2g(d.getHours())+":"+p2g(d.getMinutes());},p2g=n=>String(n).padStart(2,"0");
  const gdDay=t=>GD_D[new Date(t).getDay()],gdDM=t=>{const d=new Date(t);return d.getDate()+"."+(d.getMonth()+1);};
  const gdIn=t=>{if(!t)return "";const d=new Date(t);return d.getFullYear()+"-"+p2g(d.getMonth()+1)+"-"+p2g(d.getDate())+"T"+gdT(t);},gdOut=v=>{const t=v?new Date(v).getTime():0;return isFinite(t)?t:0;};
  const gdN=h=>String(Math.round(h*10)/10);
  const gdHrs=h=>h<=0?"0 שעות":h===1?"שעה":h===2?"שעתיים":gdN(h)+" שעות";
  const gdName=(G,sid)=>{const s=soldierById(sid);return s?s.name:((G.names||{})[sid]||"חייל שנמחק");};
  const gdTitle=G=>'שבצ"ק '+gdDM(G.from)+(gdDM(G.to)!==gdDM(G.from)?" עד "+gdDM(G.to):"");
  const GD_PRE=[['ש"ג',2,8],["סיור",4,12],["עמדה",8,16]];
  const GD_LOCK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
  let gdMode="list",gdId=null,gdD=null,gdStale=false,gdRun=0,gdOld=false;
  const gdKeep=()=>{try{if(gdD)localStorage.setItem("mp-gdraft",JSON.stringify({u:curView(),d:gdD}));else localStorage.removeItem("mp-gdraft");}catch(_){}};
  const gdTouch=()=>{if(gdD&&gdD.slots&&gdD.slots.length)gdStale=true;gdKeep();gdResDraw();};
  const gdSoldiers=()=>visRO(soldiers).slice().sort((a,b)=>(isCmdSoldier(a)?1:0)-(isCmdSoldier(b)?1:0)||sqName(a).localeCompare(sqName(b),"he")||(a.name||"").localeCompare(b.name||"","he"));
  function gdNew(prev,after){
    const E=gdEv(),L=prev||E[0],now=new Date();now.setMinutes(0,0,0);
    let from=after?after.to:0;
    if(!from){from=L&&L.to>Date.now()-12*GD_H?L.to:now.getTime()+GD_H;}
    const S=gdSoldiers(),ids=new Set(S.map(s=>s.id));
    return {from,to:from+24*GD_H,posts:L?L.posts.map(p=>({id:p.id,n:p.n,d:p.d,r:p.r,cap:p.cap||1})):[{id:"p1",n:'ש"ג',d:2,r:8,cap:1}],
      awake:L?(L.awake||[]).map(w=>({f:w.f,t:w.t})):[{f:"05:30",t:"07:30"},{f:"16:30",t:"18:30"}],
      who:L?(L.who||[]).filter(i=>ids.has(i)):S.filter(s=>!isCmdSoldier(s)&&!awayInfo(s.id)).map(s=>s.id),lim:{},slots:[]};
  }
  function gdOpen(h){ // "guard", "guard-new", "guard-edit", "guard-<id>"
    const k=h==="guard"?"":h.slice(6);gdRun++;
    if(!k){gdMode="list";gdId=null;}
    else if(k==="new"||k==="edit"){gdMode="edit";gdId=null;
      if(!gdD){try{const v=JSON.parse(localStorage.getItem("mp-gdraft")||"null");if(v&&v.d&&v.u===curView()&&v.d.to>Date.now()-24*GD_H)gdD=v.d;}catch(_){}}
      if(!gdD)gdD=gdNew();}
    else{gdMode="view";gdId=k;}
    renderGuard(true);
  }
  function renderGuard(force){
    const E=gdEv(),now=Date.now(),cur=E.find(g=>g.from<=now&&g.to>now),nx=E.filter(g=>g.from>now).pop();
    $("cntGd").textContent=cur?"עד "+gdDay(cur.to)+" "+gdT(cur.to):nx?"מתחיל "+gdDay(nx.from)+" "+gdT(nx.from):"יצירת רשימת שמירות";
    if($("v-guard").hidden)return;
    $("gdMain").hidden=gdMode!=="list";$("gdEdit").hidden=gdMode!=="edit";$("gdView").hidden=gdMode!=="view";
    $("gdBack").textContent=gdMode==="list"?"→ חזרה":"→ רשימות";
    $("gdCount").textContent=gdMode==="list"&&E.length?String(E.length):"";
    if(gdMode==="edit"){$("gdH").textContent=gdD&&gdD.id?'עריכת שבצ"ק':'שבצ"ק חדש';if(force)gdEditDraw();return;}
    if(gdMode==="view"){const g=E.find(x=>x.id===gdId);$("gdH").textContent=g?gdTitle(g):'שבצ"ק';gdViewDraw(g);return;}
    $("gdH").textContent='שבצ"ק';
    const row=g=>{const li=el("li","tap gdrow");li.onclick=()=>{location.hash="guard-"+g.id;};const i=el("div","info");
      i.append(el("div","n1",gdTitle(g)),el("div","n3",gdDay(g.from)+" "+gdT(g.from)+" עד "+gdDay(g.to)+" "+gdT(g.to)+" · "+g.posts.map(p=>p.n).join(", ")+(g.addedByName?" · "+g.addedByName:"")));
      li.append(i);if(g.from<=now&&g.to>now)li.append(el("span","gdnow","עכשיו"));li.append(el("span","mini","‹"));return li;};
    const act=E.filter(g=>g.to>now).reverse(),old=E.filter(g=>g.to<=now),ul=$("gdList");ul.textContent="";act.forEach(g=>ul.append(row(g)));
    $("gdEmpty").hidden=E.length>0;
    const ob=$("gdOldBtn");ob.hidden=!old.length;ob.textContent=(gdOld?"▾ ":"‹ ")+"קודמות ("+old.length+")";ob.setAttribute("aria-expanded",String(gdOld));
    const ol=$("gdOld");ol.hidden=!gdOld||!old.length;ol.textContent="";if(gdOld)old.forEach(g=>ol.append(row(g)));
  }
  /* the form */
  const gdFld=(lab,inp)=>{const l=el("label","f",lab);l.append(inp);return l;};
  const gdInp=(type,val,fn,o)=>{const i=el("input","gdi");i.type=type;i.value=val;Object.assign(i,o||{});i.onchange=()=>fn(i);return i;};
  function gdEditDraw(){
    const G=gdD,b=$("gdForm");b.textContent="";
    gdWhoDraw=null;const sec=(n,t,sub)=>{const s=el("div","gdsec"),h=el("div","gdsh");h.append(el("span","gdnum",String(n)),el("b",null,t));s.append(h);if(sub)s.append(el("p","mini",sub));b.append(s);return s;};
    {const s=sec(1,"מתי"),r=el("div","gddt");
      const a=gdInp("datetime-local",gdIn(G.from),i=>{const v=gdOut(i.value);if(!v)return;const len=G.to-G.from;G.from=v;G.to=v+len;z.value=gdIn(G.to);gdTouch();}),z=gdInp("datetime-local",gdIn(G.to),i=>{const v=gdOut(i.value);if(v)G.to=v;gdTouch();});
      r.append(gdFld("מתחיל",a),gdFld("נגמר",z));s.append(r);
      const c=el("div","chips");[[12,"12 שעות"],[24,"יממה"],[48,"יומיים"],[72,"3 ימים"]].forEach(([h,t])=>{const x=el("button","chipbtn sm",t);x.type="button";x.onclick=()=>{G.to=G.from+h*GD_H;z.value=gdIn(G.to);gdTouch();};c.append(x);});s.append(c);
      const n=gdHist(G.from,G.id).length;s.append(el("p","mini",n?"הרשימה ממשיכה מהשבצ\"ק הקודם: המנוחות נספרות גם ממנו.":"אין שבצ\"ק קודם שמור, אז כולם נחשבים נחים. מי שסיים שמירה עכשיו: לחצו ליד השם שלו על \"מגבלה\"."));}
    {const s=sec(2,"עמדות","כמה זמן כל שמירה, וכמה נחים אחריה."),w=el("div","gdposts");s.append(w);
      const draw=()=>{w.textContent="";G.posts.forEach((p,i)=>{const c=el("div","gdpost"),t=el("div","gdpt");
        t.append(gdInp("text",p.n,x=>{p.n=x.value.trim()||"עמדה";gdTouch();},{maxLength:24,ariaLabel:"שם העמדה",placeholder:"שם העמדה"}));
        const x=el("button","del","הסרה");x.type="button";x.onclick=()=>{G.posts.splice(i,1);draw();if(gdWhoDraw)gdWhoDraw();gdTouch();};t.append(x);c.append(t);
        const num=(lab,k,min,max,st)=>gdFld(lab,gdInp("number",p[k]||1,q=>{const v=Math.min(max,Math.max(min,parseFloat(q.value)||min));p[k]=v;q.value=v;if(gdWhoDraw)gdWhoDraw();gdTouch();},{min,max,step:st,inputMode:"decimal"}));
        const g=el("div","gdnums");g.append(num("שעות שמירה","d",.5,24,.5),num("שעות מנוחה","r",.5,72,.5),num("שומרים יחד","cap",1,6,1));c.append(g);
        const lim=el("div","gddt gdlim");const lf=gdFld("העמדה מתחילה ב",gdInp("datetime-local",gdIn(p.f),q=>{const v=gdOut(q.value);if(v)p.f=v;else delete p.f;gdTouch();})),lt=gdFld("העמדה נסגרת ב",gdInp("datetime-local",gdIn(p.t),q=>{const v=gdOut(q.value);if(v)p.t=v;else delete p.t;gdTouch();}));
        lim.append(lf,lt);lim.hidden=!p.f&&!p.t;
        const m=el("button","linkbtn",lim.hidden?"העמדה פעילה רק בחלק מהזמן":"העמדה פעילה כל הזמן");m.type="button";m.onclick=()=>{if(lim.hidden)lim.hidden=false;else{delete p.f;delete p.t;lim.hidden=true;lim.querySelectorAll("input").forEach(q=>{q.value="";});gdTouch();}m.textContent=lim.hidden?"העמדה פעילה רק בחלק מהזמן":"העמדה פעילה כל הזמן";};
        c.append(m,lim);w.append(c);});};
      draw();
      // a new post of your own: blank name to type, the usual 2 hours on and 6 off
      {const ad=el("button","ghost sm gdaddp","+ הוספת עמדה");ad.type="button";ad.onclick=()=>{let nm="עמדה חדשה",k=2;while(G.posts.some(p=>p.n===nm))nm="עמדה חדשה "+k++;
        G.posts.push({id:"p"+newId(),n:nm,d:2,r:6,cap:1});draw();if(gdWhoDraw)gdWhoDraw();gdTouch();
        setTimeout(()=>{const I=w.querySelectorAll(".gdpt input");const q=I[I.length-1];if(q){q.focus();q.select();}},40);};s.append(ad);}
      s.append(el("div","mini","או עמדה מוכנה:"));const ch=el("div","chips");GD_PRE.forEach(([n,d,r])=>{const x=el("button","chipbtn addtype sm","+ "+n+" "+d+"/"+r);x.type="button";x.onclick=()=>{let nm=n,k=2;while(G.posts.some(p=>p.n===nm))nm=n+" "+k++;G.posts.push({id:"p"+newId(),n:nm,d,r,cap:1});draw();if(gdWhoDraw)gdWhoDraw();gdTouch();};ch.append(x);});s.append(ch);}
    {const s=sec(3,"מתי חייבים להישאר ערים","בשעות האלה אף אחד לא ישן. הרשימה מחלקת את שעות השינה שנשארות כמה שיותר שווה."),w=el("div","gdaw");s.append(w);
      const draw=()=>{w.textContent="";G.awake.forEach((x,i)=>{const r=el("div","gdawr");r.append(gdFld("משעה",gdInp("time",x.f,q=>{x.f=q.value;gdTouch();})),gdFld("עד שעה",gdInp("time",x.t,q=>{x.t=q.value;gdTouch();})));
        const d=el("button","del","הסרה");d.type="button";d.onclick=()=>{G.awake.splice(i,1);draw();gdTouch();};r.append(d);w.append(r);});};
      draw();const a=el("button","ghost sm","+ הוספת שעות");a.type="button";a.onclick=()=>{G.awake.push({f:"05:30",t:"07:30"});draw();gdTouch();};s.append(a);}
    {const s=sec(4,"מי עולה שמירה"),q=el("div","chips"),n=el("p","mini gdwn"),ul=el("ul","list glpl");s.append(q,n,ul);const S=gdSoldiers();
      const draw=()=>{const on=new Set(G.who);q.textContent="";
        const grp=(t,L)=>{if(!L.length)return;const all=L.every(x=>on.has(x.id)),c=el("button","chipbtn sm"+(all?" on":""),t+" · "+L.length);c.type="button";c.onclick=()=>{L.forEach(x=>all?on.delete(x.id):on.add(x.id));G.who=S.filter(x=>on.has(x.id)).map(x=>x.id);draw();gdTouch();};q.append(c);};
        const sol=S.filter(x=>!isCmdSoldier(x));grp("כל החיילים",sol);const sq=[...new Set(sol.map(sqName))];if(sq.length>1)sq.forEach(k=>grp(k||"ללא כיתה",sol.filter(x=>sqName(x)===k)));grp("מפקדים",S.filter(isCmdSoldier));
        const need=Math.ceil(gdNeed(G)-1e-6);n.textContent="נבחרו "+G.who.length+(need?". כדי שכולם ינוחו לפי הכללים צריך בערך "+need:"")+".";n.classList.toggle("gdlow",G.who.length<need);
        ul.textContent="";S.forEach(x=>{const li=el("li","gdw"),lb=el("label","glpi"),cb=el("input");cb.type="checkbox";cb.checked=on.has(x.id);cb.onchange=()=>{cb.checked?on.add(x.id):on.delete(x.id);G.who=S.filter(z=>on.has(z.id)).map(z=>z.id);draw();gdTouch();};
          const aw=awayInfo(x.id),t=gdLimTxt(G,x.id),i=el("span","gdwi");i.append(el("b",null,x.name),el("span","mini",[sqName(x),aw?(aw.tag||"לא בבסיס"):"",t].filter(Boolean).join(" · ")));lb.append(cb,i);
          li.append(lb);if(on.has(x.id)){const m=el("button","linkbtn","מגבלה");m.type="button";m.onclick=()=>gdLimSheet(x,draw);li.append(m);}ul.append(li);});};
      gdWhoDraw=draw;draw();if(!S.length)ul.append(el("li","mini","אין עדיין חיילים במסגרת הזו."));}
    gdResDraw();
  }
  let gdWhoDraw=null;
  function gdLimTxt(G,sid){const l=(G.lim||{})[sid];if(!l)return "";const o=[];const dt=t=>gdDay(t)+" "+gdT(t);if(l.f)o.push("זמין מ"+dt(l.f));if(l.t)o.push("זמין עד "+dt(l.t));if(l.bf&&l.bt)o.push((l.bn||"עסוק")+" "+dt(l.bf)+" עד "+gdT(l.bt));
    const no=(l.no||[]).map(i=>(G.posts.find(p=>p.id===i)||{}).n).filter(Boolean);if(no.length)o.push("לא ב"+no.join(", "));return o.join(" · ");}
  function gdLimSheet(s,done){
    const G=gdD,l=Object.assign({},(G.lim||{})[s.id]||{}),b=sheet("מגבלה: "+s.name),V={};
    const dt=(k,t)=>{V[k]=gdInp("datetime-local",gdIn(l[k]),()=>{});return gdFld(t,V[k]);};
    const r1=el("div","gddt");r1.append(dt("f","זמין מ"),dt("t","זמין עד"));
    b.append(el("div","mini","ממלאים רק מה שצריך. מי שמגיע באמצע או יוצא באמצע:"),r1,el("div","mini","משימה אחרת, למשל סיור. לא ישובץ אז, ויקבל מנוחה לפניה ואחריה:"));
    V.bn=gdInp("text",l.bn||"",()=>{},{maxLength:30,placeholder:"לדוגמה: סיור"});b.append(gdFld("מה המשימה",V.bn));
    const r2=el("div","gddt");r2.append(dt("bf","מתחילה ב"),dt("bt","נגמרת ב"));b.append(r2);
    const no=new Set(l.no||[]);if(G.posts.length>1){b.append(el("div","mini","עמדות שהוא לא עולה בהן:"));const c=el("div","chips");G.posts.forEach(p=>{const x=el("button","chipbtn sm"+(no.has(p.id)?" on":""),p.n);x.type="button";x.onclick=()=>{no.has(p.id)?no.delete(p.id):no.add(p.id);x.classList.toggle("on",no.has(p.id));};c.append(x);});b.append(c);}
    const er=el("p","err");er.hidden=true;const ok=el("button","primary","אישור"),cl=el("button","ghost","ניקוי המגבלה");ok.type=cl.type="button";
    const put=n=>{G.lim=G.lim||{};if(Object.keys(n).length)G.lim[s.id]=n;else delete G.lim[s.id];closeSheet();done();gdTouch();};
    ok.onclick=()=>{const n={};["f","t","bf","bt"].forEach(k=>{const v=gdOut(V[k].value);if(v)n[k]=v;});if(V.bn.value.trim())n.bn=V.bn.value.trim();if(no.size)n.no=[...no];
      if((n.f&&n.t&&n.t<=n.f)||(n.bf&&n.bt&&n.bt<=n.bf)||(!!n.bf!==!!n.bt)){er.hidden=false;er.textContent=!!n.bf!==!!n.bt?"למשימה צריך גם התחלה וגם סוף.":"הסוף צריך להיות אחרי ההתחלה.";return;}
      if(!n.bf)delete n.bn;put(n);};
    cl.onclick=()=>put({});b.append(er,ok,cl);
  }
  function gdCheck(G){
    if(!G.posts.length)return "הוסיפו לפחות עמדה אחת.";if(!(G.to>G.from))return "שעת הסיום צריכה להיות אחרי ההתחלה.";if(G.to-G.from>7*24*GD_H)return "אפשר ליצור עד שבוע בכל פעם.";
    if(new Set(G.posts.map(p=>p.n)).size<G.posts.length)return "יש שתי עמדות באותו שם. תנו שם אחר לאחת מהן.";
    if(!G.who.length)return "סמנו מי עולה שמירה.";return "";}
  async function gdMake(again){
    const G=gdD,er=gdCheck(G);showErr("gdErr",er);if(er)return;
    const run=++gdRun,btn=$("gdGo"),hist=gdHist(G.from,G.id),old=G.slots||[],slots=gdSlots(G,hist);
    if(slots.reduce((n,z)=>n+z.w.length,0)>700){showErr("gdErr","יותר מדי שמירות בבת אחת. קצרו את התקופה.");return;}
    // places the commander fixed by hand stay where they are
    slots.forEach(z=>{if(z.c)return;const o=old.find(x=>x.p===z.p&&x.s===z.s&&x.e===z.e&&!x.c);if(o)o.w.forEach((sid,j)=>{if(o.k&&o.k[j]&&sid&&j<z.w.length&&G.who.includes(sid)){z.w[j]=sid;z.k[j]=1;}});});
    // someone still on a shift from the last list but not marked for this one finishes it anyway
    const S=gdSolver(Object.assign({},G,{who:[...new Set(G.who.concat(slots.filter(z=>z.c).flatMap(z=>z.w).filter(Boolean)))],lim:Object.assign({},G.lim,Object.fromEntries(slots.filter(z=>z.c).flatMap(z=>z.w).filter(x=>x&&!G.who.includes(x)).map(x=>[x,{no:G.posts.map(p=>p.id)}])))}),hist,slots,Math.random);
    btn.disabled=true;$("gdProg").hidden=false;
    const T=again?4500:3000,R=3,t0=performance.now();S.scramble();let ph=0;
    if(S.free)await new Promise(res=>{const tick=()=>{if(run!==gdRun)return res();const el0=performance.now()-t0,f=Math.min(1,el0/T),p=Math.min(R-1,f*R|0);
        if(p!==ph){ph=p;S.scramble();}
        const x=f*R-p,tm=x>.92?0:4000*Math.pow(.002,x/.92),e=performance.now()+22;while(performance.now()<e)for(let i=0;i<60;i++)S.step(tm);
        $("gdBar").style.width=Math.round(f*100)+"%";f>=1?res():setTimeout(tick,0);};tick();});
    if(run!==gdRun){btn.disabled=false;$("gdProg").hidden=true;return;}
    G.slots=S.result();gdStale=false;btn.disabled=false;$("gdProg").hidden=true;gdKeep();gdResDraw();haptic(true);
    const r=$("gdRes");wa(r,[{opacity:0,transform:"translateY(14px)"},{opacity:1,transform:"none"}],{duration:420,easing:M_OUT});r.scrollIntoView({behavior:RM?"auto":"smooth",block:"start"});
  }
  /* the list itself: one column per post, a row for every change of guard */
  function gdGrid(G){
    const B=[...new Set([G.from,G.to,...G.slots.flatMap(z=>[z.s,z.e])])].filter(t=>t>=G.from&&t<=G.to).sort((a,b)=>a-b);
    const cols=G.posts.map(p=>{const Z=G.slots.filter(z=>z.p===p.id).sort((a,b)=>a.s-b.s),o=[];let t=G.from;Z.forEach(z=>{if(z.s>t)o.push({s:t,e:z.s,z:null});o.push({s:z.s,e:z.e,z});t=z.e;});if(t<G.to)o.push({s:t,e:G.to,z:null});return {p,o};});
    return {B,cols};
  }
  function gdTable(G,onCell){
    const {B,cols}=gdGrid(G),w=el("div","gdtw"),t=el("table","gdt"),hd=el("tr");hd.append(el("th",null,"שעה"));cols.forEach(c=>hd.append(el("th",null,c.p.n)));const th=el("thead");th.append(hd);const tb=el("tbody"),now=Date.now();
    const iss=new Set(gdIssues(G,gdHist(G.from,G.id),G.slots).filter(x=>x.sid).map(x=>x.sid+"|"+x.at));
    for(let i=0;i<B.length-1;i++){const r=el("tr"),h=el("td","gdh"+(new Date(B[i]).getDay()%2?" alt":"")+(B[i]<=now&&B[i+1]>now?" now":""));h.append(el("b",null,gdT(B[i])),el("span",null,gdDay(B[i])));r.append(h);
      cols.forEach((c,ci)=>{const x=c.o.find(y=>y.s===B[i]);if(!x)return;const td=el("td",x.z?"gdc c"+(c.o.indexOf(x)%2):"gdoff");td.rowSpan=B.filter(y=>y>=x.s&&y<x.e).length;
        if(!x.z)td.append(el("span","mini","אין שמירה"));
        else{x.z.w.forEach((sid,j)=>{const n=el(onCell&&!x.z.c?"button":"span","gdn"+(sid?"":" miss")+(iss.has(sid+"|"+x.s)?" short":""),sid?gdName(G,sid):"חסר שומר");if(n.tagName==="BUTTON"){n.type="button";n.onclick=()=>onCell(x.z,j);}if(onCell&&x.z.k&&x.z.k[j]&&sid&&!x.z.c){const l=el("i","gdlk");l.innerHTML=GD_LOCK;n.append(l);}td.append(n);});
          td.append(el("span","gdr",gdT(x.s)+"-"+gdT(x.e)));}
        r.append(td);});tb.append(r);}
    t.append(th,tb);w.append(t);return w;
  }
  function gdSum(G){
    const hist=gdHist(G.from,G.id),I=gdIssues(G,hist,G.slots),b=el("div","gdsum"),em=I.filter(x=>x.t==="empty").reduce((n,x)=>n+x.m,0),rs=I.filter(x=>x.t==="rest"),hard=I.filter(x=>x.t==="over"||x.t==="lim");
    const h=el("div","gdst "+(em||hard.length?"bad":rs.length?"warn":"ok"),!I.length?"כל המנוחות מלאות, ואין אף מקום ריק.":[em?(em===1?"מקום אחד בלי שומר":em+" מקומות בלי שומר"):"",hard.length?(hard.length===1?"שיבוץ אחד לא אפשרי":hard.length+" שיבוצים לא אפשריים"):"",rs.length?(rs.length===1?"מנוחה אחת קצרה מהכלל":rs.length+" מנוחות קצרות מהכלל"):""].filter(Boolean).join(" · "));b.append(h);
    if(rs.length||em){const need=Math.ceil(gdNeed(G)-1e-6);if(need>G.who.length)b.append(el("p","mini","הכללים דורשים בערך "+need+" שומרים ונבחרו "+G.who.length+", אז החוסר פוזר ביניהם."));}
    if(I.length){const ul=el("ul","gdiss");I.forEach(x=>{const w=gdDay(x.at)+" "+gdT(x.at);ul.append(el("li",x.t==="rest"?"":"bad",x.t==="empty"?w+", "+x.n+": חסר שומר":x.t==="over"?gdName(G,x.sid)+": בשני מקומות באותו זמן ("+w+")":x.t==="lim"?gdName(G,x.sid)+": שובץ בניגוד למגבלה שלו ("+w+", "+x.n+")":gdName(G,x.sid)+": "+gdHrs(x.g)+" מנוחה במקום "+gdN(x.r)+", לפני "+x.n+" ב"+w));});b.append(ul);}
    const d=el("details","gdsl"),sm=el("summary",null,"שעות שינה אפשריות לכל אחד");d.append(sm);const T=el("table","gdslt"),hr=el("tr");["שם","סך הכול","הרצף הארוך","שמירות"].forEach(x=>hr.append(el("th",null,x)));T.append(hr);
    G.who.map(sid=>[sid,gdSleep(G,hist,G.slots,sid),G.slots.filter(z=>z.w.includes(sid)).reduce((n,z)=>n+(z.e-z.s)/GD_H,0)]).sort((a,c)=>a[1].tot-c[1].tot).forEach(([sid,s,g])=>{const r=el("tr");r.append(el("td",null,gdName(G,sid)),el("td",null,gdN(s.tot)),el("td",null,gdN(s.max)),el("td",null,gdN(g)));T.append(r);});
    d.append(T,el("p","mini","בשעות. בלי שמירות, משימות והשעות שחייבים להיות ערים."));b.append(d);return b;
  }
  function gdResDraw(){
    const G=gdD,r=$("gdRes");if(!r||!G)return;const has=!!(G.slots&&G.slots.length);r.hidden=!has;$("gdGo").textContent=has?"יצירה מחדש":"יצירת השבצ\"ק";if(!has)return;
    r.textContent="";r.append(el("h2","gdrt",gdTitle(G)));
    if(gdStale){r.append(el("div","gdst warn","ההגדרות השתנו. לחצו \"יצירה מחדש\" כדי לעדכן את הרשימה."));return;}
    r.append(gdSum(G),el("p","mini","לחיצה על שם מחליפה אותו. מי שהוחלף ידנית ננעל, ויישאר במקומו גם ביצירה מחדש."),gdTable(G,gdCell));
    const sv=el("button","primary",G.id?"שמירת השינויים":"שמירה, כל המפקדים יראו");sv.type="button";sv.onclick=()=>gdSave(sv);const ag=el("button","ghost","ניסיון נוסף, סידור אחר");ag.type="button";ag.onclick=()=>gdMake(true);
    r.append(sv,ag);
  }
  function gdCell(z,j){
    const G=gdD,p=G.posts.find(x=>x.id===z.p),b=sheet(p.n+" · "+gdDay(z.s)+" "+gdT(z.s)+"-"+gdT(z.e)),hist=gdHist(G.from,G.id),cur=z.w[j];z.k=z.k||z.w.map(()=>0);
    const base=gdIssues(G,hist,G.slots).filter(x=>x.t!=="empty").length;
    if(cur){const lk=el("button","rsact",z.k[j]?"ביטול הנעילה של "+gdName(G,cur):"נעילת "+gdName(G,cur)+" כאן");lk.type="button";lk.onclick=()=>{z.k[j]=z.k[j]?0:1;closeSheet();gdKeep();gdResDraw();};b.append(lk);}
    b.append(el("div","mini","מי יעלה במקום? ליד כל שם: כמה הוא נח לפני ואחרי."));
    const ul=el("ul","list gdpick");
    G.who.filter(s=>s!==cur&&!z.w.includes(s)).map(sid=>{const o=z.w[j];z.w[j]=sid;const L=gdLine(G,hist,sid,G.slots),i=L.findIndex(x=>x.sl===z),a=L[i-1],n=L[i+1],bf=a?(z.s-a.e)/GD_H:null,af=n?(n.s-z.e)/GD_H:null,iss=gdIssues(G,hist,G.slots).filter(x=>x.t!=="empty");z.w[j]=o;
      const mine=iss.filter(x=>x.sid===sid);return {sid,bf,af,hard:mine.some(x=>x.t!=="rest"),bad:iss.length-base,sh:mine.some(x=>x.t==="rest"&&(x.at===z.s||(n&&x.at===n.s)))};})
      .sort((a,c)=>(a.hard-c.hard)||(a.bad-c.bad)||(Math.min(c.bf??99,c.af??99)-Math.min(a.bf??99,a.af??99))).forEach(x=>{const li=el("li"),bt=el("button","rsact"+(x.hard?" gdno":""));bt.type="button";
        bt.append(el("b",null,gdName(G,x.sid)),el("span","mini"+(x.sh||x.hard?" gdlow":""),x.hard?"לא אפשרי: חופף לשמירה אחרת או למגבלה":[x.bf==null?"לא שמר לפני":"נח "+gdHrs(x.bf)+" לפני",x.af==null?"":gdHrs(x.af)+" אחרי"].filter(Boolean).join(" · ")));
        bt.onclick=()=>{z.w[j]=x.sid;z.k[j]=1;closeSheet();gdKeep();gdResDraw();};li.append(bt);ul.append(li);});
    b.append(ul);
  }
  async function gdSave(btn){
    const G=gdD,unit=writeUnit();if(!unit){toast("בחרו קודם מסגרת מוצגת במסך הראשי");return;}
    const id=G.id||newId(),names={};[...G.who,...G.slots.flatMap(z=>z.w)].forEach(s=>{if(s)names[s]=gdName(G,s);});
    const lim={};G.who.forEach(s=>{if((G.lim||{})[s])lim[s]=G.lim[s];});
    const ex=G.id&&gdEv().find(x=>x.id===G.id),d={kind:"guard",title:gdTitle(G),from:G.from,to:G.to,posts:G.posts,awake:G.awake,who:G.who,lim,names,
      slots:G.slots.map(z=>{const o={p:z.p,s:z.s,e:z.e,w:z.w,k:z.k||z.w.map(()=>0)};if(z.c)o.c=1;return o;}),unit:ex?ex.unit:unit,addedBy:ex?ex.addedBy:uid,addedByName:ex?ex.addedByName||"":(me&&me.name)||"",at:ex?ex.at:Date.now()};
    if(ex)Object.assign(d,{editedBy:uid,editedByName:(me&&me.name)||"",editedAt:Date.now()});
    btn.disabled=true;const ok=await write("events/"+id,JSON.parse(JSON.stringify(d)));btn.disabled=false;
    if(ok){gdD=null;gdStale=false;gdKeep();if(sandboxed()){location.hash="guard";return;}location.replace("#guard-"+id);}
  }
  function gdViewDraw(g){
    const b=$("gdView");b.textContent="";if(!g){b.append(el("div","empty","השבצ\"ק הזה כבר לא קיים."));return;}
    const now=Date.now(),on=g.slots.filter(z=>z.s<=now&&z.e>now);
    if(on.length){const n=el("div","gdnowbox");n.append(el("b",null,"שומרים עכשיו"));on.forEach(z=>{const p=g.posts.find(x=>x.id===z.p);n.append(el("span",null,p.n+": "+z.w.map(s=>s?gdName(g,s):"חסר").join(", ")+" (עד "+gdT(z.e)+")"));});b.append(n);}
    b.append(gdTable(g));
    const r=el("div","row2 gdsh2"),im=el("button","primary","שליחה כתמונה"),tx=el("button","ghost","שליחה בוואטסאפ כטקסט");im.type=tx.type="button";im.onclick=()=>gdImage(g);tx.onclick=()=>sendWA(gdText(g));r.append(im,tx);b.append(r,gdSum(g));
    const e=el("div","row2 ndfoot"),ed=el("button","ghost sm","עריכה"),nx=el("button","ghost sm",'שבצ"ק המשך');ed.type=nx.type="button";
    ed.onclick=()=>{gdD=JSON.parse(JSON.stringify({id:g.id,from:g.from,to:g.to,posts:g.posts,awake:g.awake||[],who:g.who||[],lim:g.lim||{},slots:g.slots,names:g.names||{}}));gdStale=false;gdKeep();location.hash="guard-edit";};
    nx.onclick=()=>{gdD=gdNew(g,g);gdStale=false;gdKeep();location.hash="guard-new";};
    e.append(nx,ed,delBtn(async()=>{if(await remove("events/"+g.id))location.hash="guard";},'מחיקת השבצ"ק'));b.append(e);
  }
  function gdText(G){const o=["*"+gdTitle(G)+"*",gdDay(G.from)+" "+gdT(G.from)+" עד "+gdDay(G.to)+" "+gdT(G.to)];
    G.posts.forEach(p=>{o.push("","*"+p.n+"*");let d="";G.slots.filter(z=>z.p===p.id).forEach(z=>{const k=gdDay(z.s);if(k!==d){d=k;o.push("_יום "+k+"_");}o.push(gdT(z.s)+"-"+gdT(z.e)+" "+z.w.map(s=>s?gdName(G,s):"חסר שומר").join(", "));});});
    if((G.awake||[]).length)o.push("","אסור לישון: "+G.awake.map(w=>w.f+"-"+w.t).join(", "));return o.join("\n");}
  function gdDrawImg(G){
    const {B,cols}=gdGrid(G),RH=84,TW=210,CW=Math.max(230,Math.min(300,900/cols.length)),W=TW+CW*cols.length+60,top=210,n=B.length-1,H=top+n*RH+((G.awake||[]).length?90:40);
    const c=document.createElement("canvas"),k=Math.min(2,Math.sqrt(16e6/(W*H)));c.width=W*k;c.height=H*k;const x=c.getContext("2d");x.scale(k,k);x.direction="rtl";x.textAlign="center";x.textBaseline="middle";
    const F=(s,w)=>(w||700)+" "+s+'px "Assistant", sans-serif',fit=(t,s,m,w)=>{while(s>13){x.font=F(s,w);if(x.measureText(t).width<=m)break;s--;}};
    x.fillStyle="#fff";x.fillRect(0,0,W,H);x.fillStyle="#1d2110";fit(gdTitle(G),46,W-60);x.fillText(gdTitle(G),W/2,62);
    const R=W-30,box=(r,y,w,h,bg)=>{x.fillStyle=bg;x.fillRect(r-w,y,w,h);x.strokeStyle="#55584a";x.lineWidth=2;x.strokeRect(r-w,y,w,h);};
    const hd=(r,w,t)=>{box(r,120,w,90,"#3d4826");x.fillStyle="#fff";fit(t,36,w-20);x.fillText(t,r-w/2,165);};hd(R,TW,"שעה");cols.forEach((q,i)=>hd(R-TW-i*CW,CW,q.p.n));
    for(let i=0;i<n;i++){const y=top+i*RH;box(R,y,TW,RH,["#e4e8d6","#dbe4ee"][new Date(B[i]).getDay()%2]);x.fillStyle="#1d2110";x.font=F(25);x.save();x.direction="ltr";x.fillText(gdT(B[i])+" - "+gdT(B[i+1]),R-TW/2,y+30);x.restore();x.fillStyle="#565a45";x.font=F(20,600);x.fillText(gdDay(B[i]),R-TW/2,y+60);}
    cols.forEach((q,i)=>q.o.forEach((o,m)=>{const a=B.indexOf(o.s),b=B.indexOf(o.e),r=R-TW-i*CW,y=top+a*RH,h=(b-a)*RH;box(r,y,CW,h,o.z?(m%2?"#fff":["#f3f1e4","#e9f1e4","#fbeedd","#e8eef6"][i%4]):"#dcdcd6");
      if(!o.z){x.fillStyle="#77796c";x.font=F(24,600);x.fillText("אין שמירה",r-CW/2,y+h/2);return;}
      const N=o.z.w.map(s=>s?gdName(G,s):"חסר שומר"),lh=Math.min(36,(h-30)/N.length),y0=y+h/2-12-(N.length-1)*lh/2;N.forEach((t,j)=>{x.fillStyle=o.z.w[j]?"#1d2110":"#a3372a";fit(t,Math.min(30,lh),CW-18);x.fillText(t,r-CW/2,y0+j*lh);});
      x.fillStyle="#565a45";x.font=F(20,600);x.save();x.direction="ltr";x.fillText(gdT(o.s)+" - "+gdT(o.e),r-CW/2,Math.min(y+h-14,y0+N.length*lh+2));x.restore();}));
    if((G.awake||[]).length){x.fillStyle="#a3372a";const t="אסור לישון: "+G.awake.map(w=>w.f+"-"+w.t).join(" וגם ");fit(t,30,W-60);x.fillText(t,W/2,top+n*RH+45);}
    return c;
  }
  async function gdImage(G){
    try{await document.fonts.load('700 30px "Assistant"');}catch(_){}
    gdDrawImg(G).toBlob(async bl=>{if(!bl){toast("התמונה לא נוצרה. נסו שליחה כטקסט.");return;}const nm="shavtzak_"+gdDM(G.from)+".png",f=new File([bl],nm,{type:"image/png"});
      try{if(navigator.canShare&&navigator.canShare({files:[f]})){await navigator.share({files:[f]});return;}}catch(e){if(e&&e.name==="AbortError")return;}
      const a=document.createElement("a");a.href=URL.createObjectURL(bl);a.download=nm;document.body.append(a);a.click();a.remove();toast("התמונה נשמרה בהורדות");},"image/png");
  }
  $("gdBack").onclick=()=>{location.hash=gdMode==="list"?"":"guard";};
  $("gdNew").onclick=()=>{location.hash="guard-new";};
  $("gdGo").onclick=()=>gdMake(false);
  $("gdReset").onclick=()=>{gdD=gdNew();gdStale=false;gdKeep();gdEditDraw();scrollTo({top:0});};
  $("gdOldBtn").onclick=()=>{gdOld=!gdOld;renderGuard();};

  /* ---------- משימות: a shared to-do list, like a shopping list — type, pick urgency, tick when done ---------- */
  const TK_P=[[1,"🔴 דחוף","דחוף"],[2,"🟠 חשוב","חשוב"],[3,"🟢 בינוני","בינוני"]];
  const tkEv=()=>visRO(events).filter(x=>x.kind==="task");
  const tkSort=(a,b)=>(a.pri||3)-(b.pri||3)||((a.due||"9")<(b.due||"9")?-1:(a.due||"9")>(b.due||"9")?1:0)||(a.at||0)-(b.at||0);
  const tkOpen=()=>tkEv().filter(x=>!x.done).sort(tkSort);
  let tkPri=2,tkFilter=0,tkShowDone=false;
  const CHK_SVG='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  function tkDrawPri(){const w=$("tkPri");w.textContent="";TK_P.forEach(([p,t])=>{const b=el("button","p"+p+(tkPri===p?" on":""),t);b.type="button";b.setAttribute("role","radio");b.setAttribute("aria-checked",String(tkPri===p));
    b.onclick=()=>{tkPri=p;tkDrawPri();$("tkTitle").focus();};w.append(b);});}
  tkDrawPri();
  $("tkMoreBtn").onclick=()=>{const m=$("tkMore");m.hidden=!m.hidden;$("tkMoreBtn").setAttribute("aria-expanded",String(!m.hidden));
    if(!m.hidden){const dl=$("tkWhoList");dl.textContent="";[...new Set([(me&&me.name)||"",...vis(soldiers).filter(isCmdSoldier).map(s=>s.name)].filter(Boolean))].forEach(n=>{const o=el("option");o.value=n;dl.append(o);});}};
  $("tkForm").onsubmit=async e=>{
    e.preventDefault();const title=$("tkTitle").value.trim().replace(/\s+/g," ");
    if(!title){showErr("tkErr","כתבו מה צריך לעשות, ואז \"הוספה\".");$("tkTitle").focus();return;}
    const unit=writeUnit();if(!unit){showErr("tkErr","בחרו קודם מסגרת מוצגת במסך הראשי.");return;}
    const d={kind:"task",title,pri:tkPri,due:$("tkDue").value||"",who:$("tkWho").value.trim(),note:$("tkNote").value.trim(),done:false,unit,
      addedBy:uid,addedByName:(me&&me.name)||"",at:Date.now()};
    $("tkTitle").value="";$("tkTitle").focus();
    const ok=await write("events/"+newId(),d,"tkErr");
    if(ok){$("tkDue").value="";$("tkWho").value="";$("tkNote").value="";$("tkMore").hidden=true;$("tkMoreBtn").setAttribute("aria-expanded","false");}
    else $("tkTitle").value=title;
  };
  function tkToggle(x,li){
    const done=!x.done;haptic(true);
    if(li){li.classList.toggle("done",done);if(done)li.classList.add("going");}
    setTimeout(()=>patch("events/"+x.id,done?{done:true,doneAt:Date.now(),doneBy:uid,doneByName:(me&&me.name)||""}:{done:false,doneAt:0,doneBy:"",doneByName:""}),done?350:0);
    if(done)toast("✓ בוצע: "+x.title);
  }
  function tkDue(x,t){if(!x.due)return null;const s=el("span",null,"📅 "+shortD(x.due));
    if(!x.done&&x.due<t){s.className="late";s.textContent="⏰ באיחור · "+shortD(x.due);}else if(!x.done&&x.due===t){s.className="today";s.textContent="📅 היום";}return s;}
  function tkRow(x){
    const t=todayKey(),li=el("li","p"+(x.pri||3)+(x.done?" done":""));li.dataset.fid=x.id;
    const c=el("button","tkchk");c.type="button";c.innerHTML=CHK_SVG;c.setAttribute("aria-label",x.done?"החזרה לפתוחות":"סימון שבוצע");c.onclick=()=>tkToggle(x,li);
    const body=el("div","tkbody");body.append(el("div","tkt",x.title||""));
    const m=el("div","tkmeta");const d=tkDue(x,t);if(d)m.append(d);if(x.who)m.append(el("span",null,"👤 "+x.who));if(x.note)m.append(el("span",null,"📝 "+x.note));
    if(x.done)m.append(el("span",null,"✓ "+(x.doneByName||"")+(x.doneAt?" · "+shortD(key(new Date(x.doneAt))):"")));
    if(m.childNodes.length)body.append(m);
    body.onclick=()=>tkEdit(x);
    li.append(c,body);return li;
  }
  function renderTasks(){
    const all=tkEv(),O=all.filter(x=>!x.done).sort(tkSort),D=all.filter(x=>x.done).sort((a,b)=>(b.doneAt||0)-(a.doneAt||0));
    const u=O.filter(x=>x.pri===1).length,late=O.filter(x=>x.due&&x.due<todayKey()).length;
    $("cntTk").textContent=O.length?(u?u+" דחופות · ":"")+O.length+" פתוחות":"אין משימות פתוחות";
    if($("v-tasks").hidden)return;
    $("tkCount").textContent=O.length?String(O.length):"";
    const f=$("tkF");f.textContent="";
    [[0,"הכול",O.length],...TK_P.map(([p,,n])=>[p,n,O.filter(x=>x.pri===p).length])].forEach(([p,n,c])=>{const b=el("button","chipbtn"+(tkFilter===p?" on":""),n+(c?" · "+c:""));b.type="button";b.onclick=()=>{tkFilter=p;renderTasks();};f.append(b);});
    if(late)f.append(el("span","mini tklate","⏰ "+late+" באיחור"));
    const box=$("tkLists");box.textContent="";
    TK_P.filter(([p])=>!tkFilter||tkFilter===p).forEach(([p,t,n])=>{const L=O.filter(x=>(x.pri||3)===p);if(!L.length)return;
      const h=el("div","tkgrp");h.append(el("span","tkdot p"+p),el("span",null,n),el("span","n",String(L.length)));box.append(h);
      const ul=el("ul","list tklist");L.forEach(x=>ul.append(tkRow(x)));box.append(ul);});
    $("tkEmpty").hidden=O.length>0;
    const db=$("tkDoneBtn");db.hidden=!D.length;db.textContent=(tkShowDone?"▾ ":"‹ ")+"בוצעו ("+D.length+")";db.setAttribute("aria-expanded",String(tkShowDone));
    const dl=$("tkDone");dl.hidden=!tkShowDone||!D.length;dl.textContent="";if(tkShowDone)D.slice(0,60).forEach(x=>dl.append(tkRow(x)));
    $("tkClear").hidden=!tkShowDone||!D.length;
  }
  $("tkDoneBtn").onclick=()=>{tkShowDone=!tkShowDone;renderTasks();};
  {const b=$("tkClear");let arm=false;b.onclick=async()=>{const D=tkEv().filter(x=>x.done);if(!D.length)return;
    if(!arm){arm=true;b.textContent="לחצו שוב כדי למחוק "+D.length+" משימות שבוצעו";setTimeout(()=>{arm=false;b.textContent="🗑 ניקוי כל המשימות שבוצעו";},4000);return;}
    arm=false;b.disabled=true;
    try{if(!fs)await fsReady;for(let i=0;i<D.length;i+=400){const bt=fs.batch();D.slice(i,i+400).forEach(x=>bt.delete(fs.doc("events/"+x.id)));await qc(bt.commit());}
      toast(D.length+" משימות נמחקו ✓");}catch(e){console.warn(e);toast(errMsg(e));}
    b.disabled=false;b.textContent="🗑 ניקוי כל המשימות שבוצעו";tkShowDone=false;renderTasks();};}
  function tkEdit(x){
    const b=sheet(x.done?"משימה שבוצעה":"עריכת משימה");
    const ti=el("input");ti.type="text";ti.maxLength=120;ti.value=x.title||"";const l1=el("label","f","מה צריך לעשות");l1.append(ti);
    let pri=x.pri||3;const pr=el("div","tkpri");const dp=()=>{pr.textContent="";TK_P.forEach(([p,t])=>{const o=el("button","p"+p+(pri===p?" on":""),t);o.type="button";o.onclick=()=>{pri=p;dp();};pr.append(o);});};dp();
    const du=el("input");du.type="date";du.value=x.due||"";const l2=el("label","f","עד מתי");l2.append(du);
    const wh=el("input");wh.type="text";wh.maxLength=40;wh.value=x.who||"";wh.setAttribute("list","tkWhoList");wh.placeholder="לדוגמה: סמל כהן";const l3=el("label","f","באחריות");l3.append(wh);
    const no=el("input");no.type="text";no.maxLength=200;no.value=x.note||"";const l4=el("label","f","הערה");l4.append(no);
    const er=el("p","err");er.hidden=true;er.id="tkEErr";
    const sv=el("button","primary","שמירת השינויים");sv.type="button";
    sv.onclick=async()=>{const t=ti.value.trim();if(!t){er.hidden=false;er.textContent="המשימה צריכה שם.";return;}
      const ok=await patch("events/"+x.id,{title:t,pri,due:du.value||"",who:wh.value.trim(),note:no.value.trim(),editedBy:uid,editedByName:(me&&me.name)||"",editedAt:Date.now()},"tkEErr");if(ok)closeSheet();};
    const tg=el("button","ghost",x.done?"↩ החזרה למשימות הפתוחות":"✓ סימון שבוצעה");tg.type="button";tg.onclick=()=>{tkToggle(x,null);closeSheet();};
    b.append(l1,el("div","f","עדיפות"),pr,el("div","row2"),l3,l4,er,sv,tg);
    b.querySelector(".row2").append(l2,el("span"));
    b.append(el("div","mini","נוספה ע\"י "+(x.addedByName||"?")+(x.at?" · "+fmtG(key(new Date(x.at))):"")+(x.editedAt?" · נערכה ע\"י "+(x.editedByName||"?"):"")),
      delBtn(()=>remove("events/"+x.id).then(ok=>{if(ok)closeSheet();})));
  }
  $("tkWa").onclick=()=>{
    const O=tkOpen(),t=todayKey();if(!O.length){toast("אין משימות פתוחות לשליחה");return;}
    const L=['*משימות פתוחות* · '+shortD(t)];
    TK_P.forEach(([p,,n])=>{const G=O.filter(x=>(x.pri||3)===p);if(!G.length)return;L.push("",(p===1?"🔴":p===2?"🟠":"🟢")+" *"+n+"*");
      G.forEach(x=>L.push("⬜ "+x.title+(x.due?" · עד "+shortD(x.due)+(x.due<t?" ⏰":""):"")+(x.who?" · "+x.who:"")));});
    window.open("https://wa.me/?text="+encodeURIComponent(L.join("\n")),"_blank");
  };
  /* ---------- first-time guidance: a first-action button under every empty list, and a start card on home ---------- */
  function goAndClick(hash,btn){
    const b=btn&&$(btn);
    if(location.hash.replace("#","")===hash||!hash){if(b)b.click();return;}
    location.hash=hash;if(b)setTimeout(()=>b.click(),60);
  }
  {
    const E={atEmpty:["+ הוספת חייל","soldiers","openS"],emptyS:["+ הוספת חייל","","openS"],vfEmpty:["+ הוספת נשק","weapons","openW"],
      zrEmpty:["+ הוספת נשק","weapons","openW"],emptyW:["+ הוספת נשק","","openW"],emptyMine:["+ הוספת נשק שאני חתום עליו","","openMW"],
      abEmpty:["+ הוספת היעדרות","","openAB"],rqEmpty:['+ בקש"צ חדש',"","openRQ"],mdEmpty:["+ פנייה רפואית חדשה","","openMD"],
      emptyR:['+ בקש"צ חדש',"","openR"],wrEmpty:["+ הוספת בלאי","","openWR"],nmEmpty:['+ הוספת נמ"ר',"","openNM"],ndEmpty:["+ הוספת פריט","","niOpen"],
      emptyT:["+ הוספת נשק לחייל","","openTW"],emptyU:["+ פתיחת מסגרת","","openU"],puEmpty:["+ מענה חדש","","openPU"],tkEmpty:["+ הוספת משימה","","tkAddBtn"],glEmpty:["+ הוספת הישג נדרש","","glNew"],tsEmpty:["+ הזנת פרטים לחייל","","tsAdd"],
      trTrEmpty:["+ הוספת אימון","","trNew"],ftEmpty:["+ מדידה חדשה","","ftNew"]};
    Object.keys(E).forEach(id=>{const d=$(id),[t,h,btn]=E[id];if(!d||!$(btn))return;
      const c=el("button","ghost emptycta",t);c.type="button";c.onclick=()=>goAndClick(h,btn);d.after(c);
      // the button follows its empty message, and hides when the target button is hidden (no permission)
      // on the same screen as a visible add button it would only repeat it, so it shows only when that button is not there
      const sync=()=>{const tb=$(btn);c.hidden=d.hidden||!tb||!h;};
      sync();new MutationObserver(sync).observe(d,{attributes:true,attributeFilter:["hidden"]});
      new MutationObserver(sync).observe($(btn),{attributes:true,attributeFilter:["hidden"]});});
  }
  document.querySelectorAll("[data-ob]").forEach(b=>b.onclick=()=>{const [h,btn]=b.dataset.ob.split("|");goAndClick(h,btn);});
  function renderOnboard(){
    const o=$("onboard");if(!o)return;
    let off=false;try{off=localStorage.getItem("mp-ob-off")==="1";}catch(_){}
    const S=vis(soldiers).length,W=vis(weapons).length;
    const want=!off&&soldiersLoaded&&!(S>0&&W>0)&&!!(mgr()||(me&&me.unitId));
    // the steps live behind the "?" at the top; the card itself only shows inside that sheet
    {const q=$("obHelp");if(q)q.hidden=!want;const inSheet=!!o.closest(".rsheet");if(!inSheet)o.hidden=true;else if(!want)o.hidden=true;}
    {const noU=mgr()&&!units.some(u=>u.open),b1=$("obS1").querySelector("button"),x1=$("obS1").querySelector(".obx");
     x1.firstChild.textContent=noU?"פותחים מסגרת ומוסיפים חיילים":"מוסיפים חיילים";
     b1.textContent=noU?"פתיחת מסגרת":"הוספת חיילים";b1.dataset.ob=noU?"units|openU":"soldiers|openS";}
    $("obS1").classList.toggle("done",S>0);$("obS2").classList.toggle("done",W>0);
    $("obS3").hidden=!mgr();
  }

  /* ---------- data subscriptions (queries match the security rules) ---------- */
  function scoped(col){
    let q=fs.collection(col);const n=myLen();
    if(n>0){const p=myUnit().path;for(let i=0;i<n;i++)q=q.where("unit."+LV[i],"==",p[LV[i]]);}
    return q;
  }
  // keep each collection in a map and only re-read the documents that changed (not the whole collection every time)
  const snapMaps={};
  function applySnap(col,s){
    let m=snapMaps[col];const ch=s.docChanges();
    if(!m){m=snapMaps[col]=new Map();s.docs.forEach(d=>m.set(d.id,{id:d.id,...d.data()}));}
    else ch.forEach(c=>{if(c.type==="removed"){m.delete(c.doc.id);return;}
      const prev=m.get(c.doc.id),d={id:c.doc.id,...c.doc.data()};m.set(c.doc.id,d);
      if(!c.doc.metadata.hasPendingWrites)try{pnCheck(col,c.type,d,prev);}catch(e){console.warn("pn",e);}});
    return [...m.values()];
  }
  function startData(){
    const n=myLen();const k=n<0?"none":n+"|"+(n?LV.slice(0,n).map(x=>myUnit().path[x]).join("|"):"all");
    if(k===scopeKey)return;
    unsubs.forEach(u=>{try{u();}catch(_){}});unsubs=[];scopeKey=k;
    const keepFast=fastKeep;fastKeep=false;
    if(!keepFast||n<0){soldiers=[];weapons=[];events=[];requests=[];soldiersLoaded=false;}
    for(const k in snapMaps)delete snapMaps[k];
    if(n<0)return;
    let got=0;const seen=new Set(),t0=Date.now();if(!keepFast)$("status").textContent="טוען נתונים…";
    const sub=(col,set,label)=>unsubs.push(scoped(col).onSnapshot(s=>{set(applySnap(col,s));dataVer++;seen.add(col);
      if(seen.size>=4||Date.now()-t0>1500){renderAll();if(seen.size>=4)fastSaveSoon();}else setTimeout(renderAll,1600);
      if(++got===4)$("status").textContent=navigator.onLine?"מסונכרן בזמן אמת":"אופליין · מוצגים נתונים שמורים";},e=>{console.warn(col,e);$("status").textContent="שגיאה בטעינת "+label+(e.code==="permission-denied"?" (אין הרשאה)":"")+".";}));
    sub("soldiers",v=>{soldiers=v.sort((a,b)=>(b.at||0)-(a.at||0));soldiersLoaded=true;verS++;if(frmList.length)setTimeout(()=>{try{frmRun();}catch(_){}},300);},"החיילים");
    sub("weapons",v=>{weapons=v.sort((a,b)=>(b.at||0)-(a.at||0));verW++;autoLinkSoon();},'האמל"ח');
    sub("events",v=>{events=v;verE++;try{gcalAuto();}catch(_){}},"האירועים");
    sub("requests",v=>{requests=v;verR++;},'הבקש"צים');
    // personal details sent through the soldiers' link: live, with a notification for each new one
    if(!previewing()){let first=true;siLive=true;
      unsubs.push(scoped("selfInfo").onSnapshot(q=>{const A=q.docs.map(d=>({id:d.id,...d.data()})).filter(x=>x.unit&&inScope(x.unit)).sort((a,b)=>(a.at||0)-(b.at||0));
        siList=A.filter(x=>x.kind!=="form");frmList=A.filter(x=>x.kind==="form");siDraw();frmRun();
        if(!first)q.docChanges().forEach(c=>{if(c.type==="added"&&!c.doc.metadata.hasPendingWrites){const x=c.doc.data();if(!x.unit||!inScope(x.unit))return;
          if(x.kind==="form")pnQueue("gl",(x.name||"חייל")+": "+frmText(x),c.doc.id);else pnQueue("si",(x.name||"חייל")+(x.pid?" · מ.א "+x.pid:""),c.doc.id);}});first=false;},
        e=>{siLive=false;if(!(e&&e.code==="permission-denied"))console.warn("selfInfo",e);}));}
  }
  function startMgmt(){
    mgmtUnsubs.forEach(u=>{try{u();}catch(_){}});mgmtUnsubs=[];tokens={};allMembers=[];
    if(!mgr())return;
    mgmtUnsubs.push(fs.collection("unitTokens").onSnapshot(s=>{tokens={};tokExp={};s.docs.forEach(d=>{tokens[d.id]=d.data().token;tokExp[d.id]=d.data().exp||0;});verT++;renderAll();},e=>console.warn("tokens",e)));
    mgmtUnsubs.push(fs.collection("members").onSnapshot(s=>{allMembers=s.docs.map(d=>({id:d.id,...d.data()}));
      // "last seen" changes all the time; only the management screen shows it
      const mk=JSON.stringify(allMembers.map(m=>Object.assign({},m,{lastSeen:0,lastMode:0})));
      if(mk!==membersKey){membersKey=mk;verM++;dataVer++;}verSeen++;renderAll();try{roleUnitSweep();}catch(err){console.warn("role units",err);}},e=>console.warn("members",e)));
  }
  let fbList=[],fbUnsub=null;
  function startFb(){
    if(fbUnsub){try{fbUnsub();}catch(_){}fbUnsub=null;}fbList=[];fbBanner();
    if(!isAdmin||!fs)return;
    let first=true;
    fbUnsub=fs.collection("feedback").orderBy("at","desc").limit(200).onSnapshot(s=>{fbList=s.docs.map(d=>({id:d.id,...d.data()}));fbBanner();
      if(!first)s.docChanges().forEach(c=>{if(c.type==="added"&&!c.doc.metadata.hasPendingWrites){const x=c.doc.data();if(x.uid!==uid)pnQueue("fb",(x.name||"מישהו")+": "+String(x.text||"").slice(0,90),"");}});first=false;},e=>console.warn("feedback",e));
  }
  function fbBanner(){const b=$("fbNew");if(!b)return;const n=fbList.filter(x=>!x.read).length;b.hidden=!n;b.textContent="📥 "+(n===1?"משוב חדש אחד":n+" משובים חדשים")+" על האפליקציה ›";}
  $("fbNew").onclick=()=>openFbInbox();
  const FB_K=[["idea","💡 הצעה לשיפור"],["bug","🐞 משהו לא עובד"],["other","💬 אחר"]];
  function openFeedback(){
    const b=sheet("משוב על האפליקציה");
    b.append(el("div","mini","מה אפשר לשפר? משהו לא עובד? רעיון לכרטיסייה חדשה? ההודעה מגיעה ישר למי שבונה את האפליקציה."));
    let kind="idea";const row=el("div","fbkinds");
    FB_K.forEach(([k,t])=>{const o=el("button","fbk"+(k===kind?" on":""),t);o.type="button";o.onclick=()=>{kind=k;row.querySelectorAll(".fbk").forEach(x=>x.classList.toggle("on",x===o));};row.append(o);});
    const ta=el("textarea");ta.maxLength=2000;ta.rows=6;ta.placeholder="לדוגמה: היה נוח אם בבדיקת הנוכחות אפשר היה לסמן את כל הכיתה בלחיצה אחת";
    const lab=el("label","f","מה תרצו לכתוב?");lab.append(ta);
    const sc=el("label","fbchk");const cb=el("input");cb.type="checkbox";cb.checked=true;sc.append(cb,el("span",null,"לצרף את המסך שבו הייתי ואת סוג הטלפון (עוזר לתקן תקלות)"));
    const er=el("p","err");er.hidden=true;
    const send=el("button","primary","שליחת המשוב");send.type="button";
    const from=String(location.hash||"").replace("#","")||"home";
    send.onclick=async()=>{
      const text=ta.value.trim();er.hidden=true;
      if(text.length<3){er.hidden=false;er.textContent="כתבו כמה מילים לפני השליחה.";ta.focus();return;}
      const u=myUnit();
      const d={uid,name:(me&&me.name)||"",email:(authUser&&authUser.email)||"",unit:u?unitLabel(u):"",kind,text,at:Date.now(),read:false,
        screen:cb.checked?from:"",device:cb.checked?navigator.userAgent.slice(0,200):""};
      send.disabled=true;send.textContent="שולח…";
      const id=Date.now().toString(36)+Math.random().toString(36).slice(2,7);
      try{if(!fs)await fsReady;await qc(fs.doc("feedback/"+id).set(d));toast("תודה! המשוב נשלח ✓");closeSheet();}
      catch(e){console.warn(e);send.disabled=false;send.textContent="שליחת המשוב";er.hidden=false;
        if(e&&e.code==="permission-denied"){er.textContent="המשוב עדיין לא מופעל בשרת. נסו שוב מאוחר יותר.";}
        else er.textContent=errMsg(e);}
    };
    b.append(row,lab,sc,er,send);setTimeout(()=>ta.focus(),250);
  }
  function openFbInbox(){
    const b=sheet("משובים שהתקבלו");
    if(!fbList.length){b.append(el("div","rsempty","עוד לא התקבלו משובים."));return;}
    const kn=k=>(FB_K.find(x=>x[0]===k)||FB_K[2])[1];
    fbList.forEach(x=>{const c=el("div","fbitem"+(x.read?"":" new"));
      const h=el("div","fbh");h.append(el("b",null,kn(x.kind)),el("span","mini",(x.name||"?")+(x.unit?" · "+x.unit:"")+" · "+fmtG(key(new Date(x.at||0)))));
      c.append(h,el("div","fbtx",x.text||""));
      if(x.screen||x.email)c.append(el("div","mini",[x.screen?"מסך: "+x.screen:"",x.email||""].filter(Boolean).join(" · ")));
      const acts=el("div","fbacts");
      const rd=el("button","ghost sm",x.read?"סימון כחדש":"✓ נקרא");rd.type="button";rd.onclick=()=>{patch("feedback/"+x.id,{read:!x.read});x.read=!x.read;c.classList.toggle("new",!x.read);rd.textContent=x.read?"סימון כחדש":"✓ נקרא";};
      if(x.email){const re=el("a","ghost sm","↩ תשובה במייל");re.href="mailto:"+encodeURIComponent(x.email)+"?subject="+encodeURIComponent("לגבי המשוב שלך על אפליקציית כוח אדם");acts.append(re);}
      acts.append(rd,delBtn(()=>remove("feedback/"+x.id).then(ok=>{if(ok)c.remove();})));
      c.append(acts);b.append(c);});
  }
  function stopAll(){[...unsubs,...mgmtUnsubs].forEach(u=>{try{u();}catch(_){}});unsubs=[];mgmtUnsubs=[];scopeKey=null;soldiers=[];weapons=[];events=[];requests=[];tokens={};allMembers=[];}

  /* ---------- fast start: the last data this phone saw, kept in one record, drawn before Firebase even loads ----------
     (Firebase's own offline cache is read document by document and is slow on phones; this is one read) */
  let fastUid=null,fastKeep=false,fastDone=false,fastT=null,fastLast=-1;
  function fastDB(){return new Promise((res,rej)=>{try{const r=indexedDB.open("mp-fast",1);r.onupgradeneeded=()=>r.result.createObjectStore("s");r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);}catch(e){rej(e);}});}
  async function fastGet(){const db=await fastDB();return new Promise(res=>{const q=db.transaction("s").objectStore("s").get("boot");q.onsuccess=()=>res(q.result||null);q.onerror=()=>res(null);});}
  async function fastPut(v){const db=await fastDB();return new Promise(res=>{const t=db.transaction("s","readwrite");t.objectStore("s").put(v,"boot");t.oncomplete=t.onerror=()=>res();});}
  function fastClear(){fastDB().then(db=>{db.transaction("s","readwrite").objectStore("s").delete("boot");}).catch(()=>{});}
  function fastSaveSoon(){if(fastT)return;fastT=setTimeout(fastSave,1500);}
  function fastSave(now){
    if(fastT){clearTimeout(fastT);}fastT=null;if(!ready||!uid||!soldiersLoaded||fastLast===dataVer)return;
    const go=()=>{try{fastLast=dataVer;
      const v=JSON.parse(JSON.stringify({ver:1,at:Date.now(),uid,email:authUser&&authUser.email||"",ev:!!(authUser&&authUser.emailVerified),isMaster,adm:!!realAdmin,me,units,soldiers,weapons,events,requests}));
      fastPut(v).catch(e=>console.warn("fast",e));}catch(e){console.warn("fast",e);}};
    if(now)go();else (window.requestIdleCallback||(f=>setTimeout(f,50)))(go,{timeout:4000});
  }
  // leaving the app: save right away (the phone may close it before an idle moment comes)
  addEventListener("pagehide",()=>fastSave(true));
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden")fastSave(true);});
  /* SHA-256 סינכרוני קטן, לבדיקת מנהל לפי טביעה בלי לשמור מייל בקוד */
  function sha256s(s){const K=[],H=[];let n=2,i=0;const fr=x=>(x-(x|0))*4294967296|0;
    for(;i<64;n++){let p=1;for(let d=2;d*d<=n;d++)if(n%d===0){p=0;break;}if(p){if(i<8)H[i]=fr(Math.pow(n,1/2));K[i++]=fr(Math.pow(n,1/3));}}
    const b=Array.from(new TextEncoder().encode(s)),l=b.length*8;b.push(128);while(b.length%64!==56)b.push(0);
    for(let j=7;j>=0;j--)b.push(j>3?0:(l>>>(j*8))&255);
    const r=(x,y)=>(x>>>y)|(x<<(32-y)),h=H.slice(),w=[];
    for(let o=0;o<b.length;o+=64){for(let t=0;t<64;t++){if(t<16)w[t]=(b[o+t*4]<<24)|(b[o+t*4+1]<<16)|(b[o+t*4+2]<<8)|b[o+t*4+3];
      else{const a1=w[t-15],a2=w[t-2];w[t]=(w[t-16]+(r(a1,7)^r(a1,18)^(a1>>>3))+w[t-7]+(r(a2,17)^r(a2,19)^(a2>>>10)))|0;}}
      let [A,B,C,D,E,F,G,Hh]=h;
      for(let t=0;t<64;t++){const t1=(Hh+(r(E,6)^r(E,11)^r(E,25))+((E&F)^(~E&G))+K[t]+w[t])|0,t2=((r(A,2)^r(A,13)^r(A,22))+((A&B)^(A&C)^(B&C)))|0;
        Hh=G;G=F;F=E;E=(D+t1)|0;D=C;C=B;B=A;A=(t1+t2)|0;}
      [A,B,C,D,E,F,G,Hh].forEach((v,k)=>h[k]=(h[k]+v)|0);}
    return h.map(v=>(v>>>0).toString(16).padStart(8,"0")).join("");}
  const adminHash=(email,ev)=>!!ev&&!!email&&(typeof ADMIN_HASHES!=="undefined"?ADMIN_HASHES:[]).includes(sha256s(String(email).trim().toLowerCase()));
  function adminClaim(u){if(!u||!u.getIdTokenResult)return;u.getIdTokenResult().then(r=>{if(r&&r.claims&&r.claims.admin&&authUser===u&&!realAdmin){realAdmin=true;if(previewing()){isAdmin=false;isMaster=false;}else{isAdmin=true;isMaster=true;}asUserBanner();try{route();}catch(_){}}}).catch(()=>{});}
  function fastStart(){
    let on=false;try{on=localStorage.getItem("signedIn")==="1";}catch(_){}
    if(!on||!window.indexedDB)return;
    fastGet().then(v=>{
      if(!v||v.ver!==1||fastDone||!v.uid||!v.me)return;
      fastUid=v.uid;authUser={uid:v.uid,email:v.email,emailVerified:v.ev};uid=v.uid;
      isAdmin=!!v.adm||adminHash(v.email,v.ev);isMaster=!!v.isMaster||isAdmin;
      realAdmin=isAdmin;if(previewing()){isAdmin=false;isMaster=false;}asUserBanner();try{appleGuard();}catch(_){}
      me=pvMe(v.me);units=v.units||[];soldiers=v.soldiers||[];weapons=v.weapons||[];events=v.events||[];requests=v.requests||[];soldiersLoaded=true;
      verS++;verW++;verE++;verR++;verU++;verMe++;dataVer++;fastLast=dataVer;
      ready=true;renderAll();route();
    }).catch(e=>console.warn("fast",e));
  }
  fastStart();

  /* ---------- boot ---------- */
  /* ---------- instant start: show the home screen as it was last time, while the data loads ---------- */
  var painted=false;
  try{
    const snap=JSON.parse(localStorage.getItem("homeSnap")||"null");
    if(snap&&localStorage.getItem("signedIn")==="1"&&(!location.hash||location.hash==="#")){
      Object.entries(snap.t||{}).forEach(([id,[t,h]])=>{const e=$(id);if(e){if(t!=null)e.textContent=t;e.hidden=h;}});
      homeSnapUsed=true;vzAnim=false; // the cards are already on screen: redraw them in place, never replay the opening animation
      (snap.tiles||[]).forEach(([href,h,td])=>{const t=$("homeTiles").querySelector('a[href="'+href+'"]');if(t){t.hidden=h;$("homeTiles").append(t);if(td){const d=document.createElement("div");d.className="td";d.innerHTML=td;t.append(d);t.classList.add("hasd");}}});
      if(snap.view){const o=document.createElement("option");o.textContent=snap.view;$("viewUnit").append(o);}
      // same layout as last time: hidden empty cards, the summary cards in place, so nothing shifts when live data arrives
      (snap.empties||[]).forEach(h=>{const t=$("homeTiles").querySelector('a[href="'+h+'"]');if(t)t.classList.add("tdempty");});
      if(snap.dash&&!homeClassic){const D=$("homeDash");D.innerHTML=snap.dash;D.hidden=false;$("homeTiles").prepend(D);const hs=$("homeTiles").previousElementSibling;if(hs&&hs.classList.contains("hsec"))hs.hidden=true;}
      if(snap.en){const x=$("tdEmptyNote");if(x){x.textContent=snap.en;x.hidden=false;}}
      show(["v-home"]);painted=true;
    }
  }catch(_){}
  // Firebase loads in the background (deferred) so the saved home screen shows first
  function bootFirebase(){
  if(String(FIREBASE_CONFIG.apiKey).includes("PASTE")){show(["v-config"]);return;}
  if(!window.firebase){$("bootStatus").textContent="לא ניתן לטעון את Firebase. בדקו חיבור לאינטרנט.";return;}
  firebase.initializeApp(FIREBASE_CONFIG);
  // App Check: proves requests come from this app (once enforced in the console, a copied API key alone can't read the database)
  try{if(firebase.appCheck&&typeof RECAPTCHA_SITE_KEY==="string"&&RECAPTCHA_SITE_KEY)firebase.appCheck().activate(new firebase.appCheck.ReCaptchaEnterpriseProvider(RECAPTCHA_SITE_KEY),true);}catch(e){console.warn("appcheck",e);}
  auth=firebase.auth();fs=firebase.firestore();fsReadyR();
  try{alInstall();}catch(e){console.warn("actlog",e);}
  fs.enablePersistence({synchronizeTabs:true}).catch(e=>console.warn("offline cache",e&&e.code));
  netUI();
  auth.getRedirectResult().catch(e=>showErr("lErr",authErr(e)));
  try{gcRedirectBack();}catch(e){console.warn(e);}
  let meUnsub=null,unitsUnsub=null;
  auth.onAuthStateChanged(async u=>{
    fastDone=true;const keep=!!u&&fastUid===u.uid;fastUid=null;fastKeep=keep;
    authUser=u;uid=u?u.uid:null;
    if(meUnsub){meUnsub();meUnsub=null;}if(unitsUnsub){unitsUnsub();unitsUnsub=null;}
    if(keep){unsubs=[];mgmtUnsubs=[];scopeKey=null;tokens={};allMembers=[];}
    else{stopAll();me=null;units=[];}
    editingMe=false;isMaster=false;linkDone=false;
    isAdmin=!!u&&adminHash(u.email,u.emailVerified);
    realAdmin=isAdmin;if(previewing())isAdmin=false;asUserBanner();adminClaim(u);
    try{startFb();}catch(e){console.warn(e);}
    if(!u){try{localStorage.removeItem("signedIn");localStorage.removeItem("homeSnap");}catch(_){}fastClear();painted=false;ready=true;route();return;}
    try{localStorage.setItem("signedIn","1");}catch(_){}
    if(!keep)ready=false;
    if(!painted&&!keep){$("bootStatus").hidden=false;$("bootStatus").textContent="טוען…";ALL.forEach(i=>$(i).hidden=true);}
    // "key holder" check: use the answer remembered on this phone now, and confirm with the server in the background
    {const k="isMaster:"+uid;let cached=isAdmin;try{cached=isAdmin||localStorage.getItem(k)==="1";}catch(_){}if(previewing())cached=false;
     isMaster=cached;
     if(!isAdmin)probeMaster().then(()=>{if(isMaster!==cached&&uid===(u&&u.uid)){scopeKey=null;mgmtUnsubs.forEach(x=>{try{x();}catch(_){}});mgmtUnsubs=[];if(ready){startMgmt();startData();renderAll();route();}}});}
    let gotMe=false,gotUnits=false;
    let routedKey=null;
    const step=()=>{if(!gotMe||!gotUnits)return;ready=true;
      if(!mgmtUnsubs.length)startMgmt();
      startData();renderAll();
      // only re-route when something that changes the screen changed (first load, joined/changed unit, profile created)
      const k=[!!me,me&&me.unitId,me&&me.name,pendingJoin&&pendingJoin.id,editingMe].join("|");
      if(k!==routedKey){routedKey=k;route();}};
    unitsUnsub=fs.collection("units").onSnapshot(s=>{units=s.docs.map(d=>({id:d.id,...d.data()}));verU++;dataVer++;gotUnits=true;step();},e=>{console.warn("units",e);gotUnits=true;step();});
    meUnsub=fs.doc("members/"+uid).onSnapshot(s=>{me=pvMe(s.exists?{id:uid,...s.data()}:null);{const k=JSON.stringify(me&&Object.assign({},me,{lastSeen:0,lastMode:0}));if(k!==meKey){meKey=k;verMe++;}}gotMe=true;if(kickCheck())return;step();markSeen();},e=>{gotMe=true;step();});
  });
  }
  if(window.firebase)bootFirebase();else document.addEventListener("DOMContentLoaded",bootFirebase,{once:true});
})();

