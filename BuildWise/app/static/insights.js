/* BuildWise Insights (admin only data). Needs the helpers $, esc, NAMES, when, csvSafe, authHeaders from its host page. */
/* ---------- insights: visitors, operations, ratings, places, development report ---------- */
const ix={days:30,demo:true,lang:"en",data:null,map:null,mapLayer:null};
try{ix.lang=localStorage.getItem("bw_ixlang")||"en"}catch(e){}
const SEV_LBL={en:{critical:"Critical",high:"High",medium:"Medium",low:"Low",info:"Note",good:"Working well"},
               ar:{critical:"حرج",high:"عالي",medium:"متوسط",low:"منخفض",info:"ملاحظة",good:"شغّال كويس"}};
const IXT={en:{todev:"What to develop",effort:{S:"Small effort",M:"Medium effort",L:"Large effort"},
  cat:{reliability:"Reliability",performance:"Performance",data:"Data quality",engagement:"Engagement",satisfaction:"User satisfaction"},
  title:"Development report",readiness:"Readiness score",based:(a,b)=>`Based on ${a} of ${b} categories that have enough data`,na:"Not enough data yet",
  lead:"Generated from the numbers on this page. Every finding quotes the figure it comes from, ordered by how much it should block a real launch."},
  ar:{todev:"المطلوب تطويره",effort:{S:"مجهود صغير",M:"مجهود متوسط",L:"مجهود كبير"},
  cat:{reliability:"الاعتمادية",performance:"الأداء",data:"جودة البيانات",engagement:"التفاعل",satisfaction:"رضا المستخدمين"},
  title:"تقرير التطوير",readiness:"درجة الجاهزية",based:(a,b)=>`مبني على ${a} من ${b} فئات فيها بيانات كافية`,na:"لا توجد بيانات كافية بعد",
  lead:"التقرير ده متولّد من الأرقام الظاهرة في الصفحة. كل ملاحظة بتذكر الرقم اللي طلعت منه، ومرتبة حسب تأثيرها على الإطلاق الفعلي."}};
const C_A="#338ced",C_B="#e76624";
const nfmt=n=>n==null?"–":Number(n).toLocaleString("en-US");
const dayLbl=iso=>new Date(iso+"T00:00:00").toLocaleDateString("en-GB",{day:"numeric",month:"short"});
const chipHtml=p=>p==null?"":`<span class="chip ${p>=0?"up":"down"}">${p>=0?"▲":"▼"} ${Math.abs(p)}%</span>`;
const starsHtml=n=>{const k=Math.round(n||0);return `<span class="stars" aria-label="${k} of 5 stars">${"★".repeat(k)}<span class="off">${"★".repeat(5-k)}</span></span>`};

async function loadInsights(){
  const body=$("ixBody");
  try{
    const r=await fetch(`/analytics/summary?days=${ix.days}&include_demo=${ix.demo}&lang=${ix.lang}`,{headers:authHeaders()});
    if(r.status===401||r.status===403){if(window.onAdminDenied)onAdminDenied();return}
    if(window.onAdminOk)onAdminOk();
    if(!r.ok)throw Error("HTTP "+r.status);
    ix.data=await r.json();renderInsights(ix.data);
  }catch(e){body.innerHTML=`<div class="notice">Could not load the insights. ${esc(e.message)}</div>`}
}

/* ----- charts ----- */
function drawSeries(el,series){
  const W=720,H=250,m={l:34,r:78,t:12,b:30},iw=W-m.l-m.r,ih=H-m.t-m.b,n=series.length;
  const max=Math.max(4,...series.map(d=>Math.max(d.visitors,d.operations)));
  const nice=Math.ceil(max/4)*4,x=i=>m.l+(n<2?iw/2:i*iw/(n-1)),y=v=>m.t+ih-v/nice*ih;
  const path=k=>series.map((d,i)=>`${i?"L":"M"}${x(i).toFixed(1)} ${y(d[k]).toFixed(1)}`).join("");
  let g="";
  for(let t=0;t<=4;t++){const v=nice/4*t;g+=`<line x1="${m.l}" x2="${W-m.r}" y1="${y(v)}" y2="${y(v)}" stroke="#3a3a3a" stroke-width="1" ${t?'stroke-dasharray="3 4"':""}/><text class="svgtext" x="${m.l-8}" y="${y(v)+4}" text-anchor="end" font-size="11" fill="#9a9a9a">${v}</text>`}
  const step=Math.max(1,Math.ceil(n/7));
  series.forEach((d,i)=>{if((i%step===0&&n-1-i>=step*.6)||i===n-1)g+=`<text class="svgtext" x="${x(i)}" y="${H-8}" text-anchor="middle" font-size="11" fill="#9a9a9a">${dayLbl(d.date)}</text>`});
  const last=series[n-1];
  g+=`<path d="${path("visitors")}L${x(n-1)} ${y(0)}L${x(0)} ${y(0)}Z" fill="${C_A}" fill-opacity=".16"/>`
    +`<path d="${path("visitors")}" fill="none" stroke="${C_A}" stroke-width="2" stroke-linejoin="round"/>`
    +`<path d="${path("operations")}" fill="none" stroke="${C_B}" stroke-width="2" stroke-linejoin="round"/>`
    +`<text class="svgtext" x="${W-m.r+6}" y="${y(last.visitors)+(last.visitors>=last.operations?-2:10)}" font-size="11.5" fill="${C_A}">Visitors</text>`
    +`<text class="svgtext" x="${W-m.r+6}" y="${y(last.operations)+(last.operations>last.visitors?-2:10)}" font-size="11.5" fill="${C_B}">Operations</text>`
    +`<g id="ixCross" style="display:none"><line y1="${m.t}" y2="${m.t+ih}" stroke="#8a8a8a" stroke-width="1"/><circle r="4.5" fill="${C_A}" stroke="#242424" stroke-width="2"/><circle r="4.5" fill="${C_B}" stroke="#242424" stroke-width="2"/></g>`
    +`<rect id="ixHit" x="${m.l}" y="${m.t}" width="${iw}" height="${ih}" fill="transparent"/>`;
  el.innerHTML=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Visitors and operations per day">${g}</svg><div class="ix-tip" id="ixTip"></div>`;
  const svg=el.querySelector("svg"),hit=$("ixHit"),cross=$("ixCross"),tip=$("ixTip");
  const show=ev=>{
    const b=svg.getBoundingClientRect(),px=(ev.clientX-b.left)/b.width*W;
    const i=Math.max(0,Math.min(n-1,Math.round((px-m.l)/iw*(n-1)))),d=series[i],cx=x(i);
    cross.style.display="";cross.querySelector("line").setAttribute("x1",cx);cross.querySelector("line").setAttribute("x2",cx);
    const [c1,c2]=cross.querySelectorAll("circle");c1.setAttribute("cx",cx);c1.setAttribute("cy",y(d.visitors));c2.setAttribute("cx",cx);c2.setAttribute("cy",y(d.operations));
    tip.innerHTML=`<b>${dayLbl(d.date)}</b><br><i style="background:${C_A}"></i>Visitors <b>${d.visitors}</b><br><i style="background:${C_B}"></i>Operations <b>${d.operations}</b>`;
    tip.style.display="block";
    const left=cx/W*b.width,flip=left>b.width*.62;
    tip.style.left=(flip?left-tip.offsetWidth-14:left+14)+"px";tip.style.top="8px";
  };
  hit.addEventListener("mousemove",show);hit.addEventListener("touchmove",e=>show(e.touches[0]),{passive:true});
  hit.addEventListener("mouseleave",()=>{cross.style.display="none";tip.style.display="none"});
}
const bar=(pct,cls="")=>`<span class="tr"><i style="width:${Math.max(0,Math.min(100,pct)).toFixed(1)}%"></i></span>`;
function ringSvg(val,label){
  const R=56,C=2*Math.PI*R,off=C*(1-Math.max(0,Math.min(100,val||0))/100);
  return `<div class="ring" role="img" aria-label="${esc(label)}"><svg viewBox="0 0 132 132"><circle class="bg" cx="66" cy="66" r="${R}" fill="none" stroke-width="10"/><circle class="fg" cx="66" cy="66" r="${R}" fill="none" stroke-width="10" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"/></svg><div class="val"><b>${val==null?"–":val}</b><small>/ 100</small></div></div>`;
}

/* ----- main render ----- */
function renderInsights(d){
  const v=d.visitors,o=d.operations,r=d.ratings,pl=d.places,ag=d.agents,rep=d.report,T=IXT[ix.lang];
  $("ixDemoWrap").hidden=!(d.demo_rows>0);
  $("ixBanner").innerHTML=d.includes_demo?`<div class="ix-banner"><b>Demo data included.</b> ${nfmt(d.demo_rows)} records were generated by <code>tools/seed_demo_analytics.py</code> to show how this page looks with traffic. They are <b>not real usage</b>. Untick “Include demo data” to see only real numbers. Agent performance and data-quality figures always come from real saved runs.</div>`:"";
  const k=(label,val,sub,hero)=>`<div class="ix-kpi${hero?" hero":""}"><small>${label}</small><b>${val}</b><div class="sub">${sub}</div></div>`;
  let h=`<div class="ix-kpis">`
    +k("Visitors",nfmt(v.unique),`${chipHtml(v.delta_pct)}${v.delta_pct==null?`${nfmt(v.sessions)} sessions`:"vs previous period"}`,1)
    +k("Operations",nfmt(o.total),`${chipHtml(o.delta_pct)}${nfmt(o.workflows)} projects · ${nfmt(o.locations)} places`)
    +k("Active operators",nfmt(o.operators),o.operators?`people who ran an analysis · ${o.per_operator} each`:(o.unattributed?`visitor unknown for ${nfmt(o.unattributed)} earlier runs`:"none yet"))
    +k("Average rating",r.average==null?"–":r.average.toFixed(1)+"<small style='display:inline;font-size:16px;color:#9a9a9a'> / 5</small>",r.count?`${nfmt(r.count)} ratings · ${r.satisfied_pct}% satisfied`:"no ratings yet")
    +k("Success rate",o.success_rate_pct==null?"–":o.success_rate_pct+"%",o.avg_duration_s!=null?`avg ${o.avg_duration_s} s per project analysis`:"no project analyses yet")
    +k("Searches",nfmt(pl.total_searches),`${nfmt(pl.distinct_places)} different places`)
    +`</div>`;

  // row A: time series + journey
  const f=o.funnel,top=Math.max(f.visitors,1);
  const stp=(name,n,note)=>`<div class="st"><span>${name}</span>${bar(n/top*100)}<span><b>${nfmt(n)}</b><small>${f.visitors?Math.round(n/top*100)+"%":""}</small></span></div>`;
  const dev=v.devices,devTot=Object.values(dev).reduce((a,b)=>a+b,0)||1;
  const DEVC={desktop:C_A,mobile:C_B,tablet:"#00a888",unknown:"#555"};
  const split=(obj,colors)=>{const tot=Object.values(obj).reduce((a,b)=>a+b,0)||1;return `<div class="split" role="img" aria-label="${Object.entries(obj).map(([a,b])=>a+" "+Math.round(b/tot*100)+"%").join(", ")}">${Object.entries(obj).map(([a,b])=>`<i style="width:${b/tot*100}%;background:${colors[a]||"#777"}"></i>`).join("")}</div><div class="ix-leg">${Object.entries(obj).map(([a,b])=>`<span><i style="background:${colors[a]||"#777"}"></i>${esc(a.replace(/_/g," "))} ${Math.round(b/tot*100)}%</span>`).join("")}</div>`};
  h+=`<div class="ix-row r21"><article class="panel"><h3>Visitors and operations per day</h3><p class="cap">Unique visitors (blue) and analyses run (orange), same scale.</p>`
    +`<div class="ix-leg"><span><i style="background:${C_A}"></i>Visitors</span><span><i style="background:${C_B}"></i>Operations</span></div>`
    +(v.series.length&&(v.unique||o.total)?`<div class="ix-chart" id="ixSeries"></div><details class="tbl"><summary>Show as table</summary><div class="scroll"><table class="dt"><thead><tr><th>Date</th><th>Visitors</th><th>Operations</th></tr></thead><tbody>${v.series.slice().reverse().map(s=>`<tr><td>${dayLbl(s.date)}</td><td>${s.visitors}</td><td>${s.operations}</td></tr>`).join("")}</tbody></table></div></details>`
      :'<p class="empty">No visits yet. Every page load from now on is counted.</p>')
    +`</article><article class="panel"><h3>Visitor journey</h3><p class="cap">How many visitors reached each step.</p>`
    +(f.visitors?`<div class="fn">${stp("Visited",f.visitors)}${stp("Searched a place",f.searched)}${stp("Ran an analysis",f.operated)}${stp("Left a rating",f.rated)}</div>`
      +`<div class="ix-sub">New vs returning</div>${split({new:v.new,returning:v.returning},{new:C_A,returning:C_B})}<p class="small" style="margin:4px 0 0">Returning = visited on more than one day.</p>`
      +`<div class="ix-sub">Devices</div>${split(dev,DEVC)}`:'<p class="empty">The journey appears once visitors are recorded.</p>')
    +`</article></div>`;

  // row B: places
  const mx=Math.max(1,...pl.top.map(p=>p.searches));
  h+=`<div class="ix-row r11"><article class="panel"><h3>Most searched places</h3><p class="cap">${nfmt(pl.total_searches)} searches · address searches and full place analyses together.</p>`
    +(pl.top.length?`<div class="pl">${pl.top.slice(0,10).map((p,i)=>`<div class="it"><span class="n">${i+1}</span><span class="nm" title="${esc(p.place)}" dir="auto">${esc(p.place)}</span><span class="tr"><i style="width:${p.searches/mx*100}%"></i></span><span><b>${p.searches}</b><small>${p.avg_score!=null?"score "+Math.round(p.avg_score):""}</small></span></div>`).join("")}</div>`
      :'<p class="empty">No searches yet. Searching an address or analyzing a place on the map is counted here.</p>')
    +`</article><article class="panel"><h3>Where people look</h3><p class="cap">Circle size = number of searches.</p><div id="ixMap" role="img" aria-label="Map of searched places"></div></article></div>`;

  // row C: ratings + operations
  const dist=r.distribution,dm=Math.max(1,...Object.values(dist));
  const statusColors={completed:"#b8f53d",partially_completed:"#f2a600",failed:"#e76624"};
  const dec=Object.entries(o.decisions).sort((a,b)=>b[1]-a[1]),decMax=Math.max(1,...dec.map(x=>x[1]));
  const DEC_NAME={"proceed to detailed study":"Proceed to detailed study","review before proceeding":"Review before proceeding","not recommended":"Not recommended","incomplete data":"Incomplete data"};
  h+=`<div class="ix-row r11"><article class="panel"><h3>Ratings</h3><p class="cap">Stars left under project reports and place reports.</p>`
    +(r.count?`<div class="rt-big"><div class="num">${r.average.toFixed(1)}<small> / 5</small><div>${starsHtml(r.average)}</div></div><div class="rd">${[5,4,3,2,1].map(i=>`<div class="r"><span>${i} ★</span><span class="tr"><i style="width:${dist[i]/dm*100}%"></i></span><span>${dist[i]}</span></div>`).join("")}</div></div>`
      +(r.comments.length?`<div class="ix-sub">Latest comments</div><div class="cm">${r.comments.slice(0,4).map(c=>`<div class="c" dir="auto">${starsHtml(c.stars)}${esc(c.comment)}<small>${esc(c.target)} report${c.demo?' · <span class="tag demo">demo</span>':""}</small></div>`).join("")}</div>`:"")
      :'<p class="empty">No ratings yet. A star row now appears under every report.</p>')
    +`</article><article class="panel"><h3>Operations</h3><p class="cap">What people did and what the analyses concluded.</p>`
    +(o.total?`${Object.keys(o.status).length?`<div class="ix-sub" style="margin-top:0">Project analyses by outcome</div>${split(o.status,statusColors)}`:""}`
      +(dec.length?`<div class="ix-sub">Decisions given</div><div class="pl">${dec.map(([n,c])=>`<div class="it" style="grid-template-columns:minmax(100px,190px) 1fr auto"><span class="nm" title="${esc(DEC_NAME[n]||n)}">${esc(DEC_NAME[n]||n)}</span><span class="tr"><i style="width:${c/decMax*100}%"></i></span><b>${c}</b></div>`).join("")}</div>`:"")
      +`<div class="ix-sub">Latest operations</div><div class="cm">${o.recent.slice(0,5).map(x=>`<div class="c"><b style="font-weight:500">${x.kind==="workflow"?"Project analysis":"Place analysis"}</b> · <span dir="auto">${esc(x.place||"–")}</span>${x.decision?` · ${esc(DEC_NAME[x.decision]||x.decision)}`:""}${x.demo?' <span class="tag demo">demo</span>':""}<small>${esc(x.status||"")} · ${when(x.at)}</small></div>`).join("")}</div>`
      :'<p class="empty">No operations yet.</p>')
    +`</article></div>`;

  // agents
  const amax=Math.max(1,...ag.rows.map(a=>a.avg_ms||0));
  h+=`<div class="ix-row"><article class="panel"><h3>Agent performance</h3><p class="cap">From ${nfmt(ag.based_on_runs)} saved project analyses${ag.avg_startup_lag_s!=null?` · time before the first agent starts: average ${ag.avg_startup_lag_s} s, longest ${ag.max_startup_lag_s} s`:""}.</p>`
    +(ag.rows.length?`<div class="ag-wrap"><table class="ag"><thead><tr><th>Agent</th><th class="num">Runs</th><th class="num">Success</th><th>Average time</th><th class="num">Slowest 5%</th><th class="num">Retried</th></tr></thead><tbody>${ag.rows.map(a=>`<tr><td>${esc(NAMES[a.agent]||a.agent)}</td><td class="num">${a.runs}</td><td class="num">${a.success_pct}%</td><td><span class="abar" style="width:${Math.round((a.avg_ms||0)/amax*120)}px"></span>${a.avg_ms==null?"–":a.avg_ms>=1000?(a.avg_ms/1000).toFixed(1)+" s":Math.round(a.avg_ms)+" ms"}</td><td class="num">${a.p95_ms==null?"–":a.p95_ms>=1000?(a.p95_ms/1000).toFixed(1)+" s":Math.round(a.p95_ms)+" ms"}</td><td class="num">${a.retried}</td></tr>`).join("")}</tbody></table></div>`
      :'<p class="empty">Run a project analysis to see how each agent performs.</p>')
    +`</article></div>`;

  // development report
  const rtl=ix.lang==="ar";
  h+=`<div class="ix-row${rtl?" dr-ar":""}" id="ixReport" ${rtl?'dir="rtl"':""}><div><div class="dr-head"><div style="flex:1 1 260px;min-width:0"><h3>${T.title}</h3><p>${T.lead}</p><p style="margin-top:10px;color:#8a8a8a;font-size:13px">${T.based(rep.scored_categories,rep.total_categories)}</p></div>`
    +`<div dir="ltr" style="display:flex;align-items:center;gap:18px">${rep.grade?`<span class="tag dark" style="font-size:20px;padding:10px 18px">${rep.grade}</span>`:""}${ringSvg(rep.overall,T.readiness)}</div>`
    +`<div class="dr-cats">${rep.categories.map(c=>`<div class="r"><span>${esc(c.label)}</span>${c.score==null?`<span class="na">${T.na}</span><span></span>`:`<span class="tr"><i style="width:${c.score}%"></i></span><b style="font-weight:500">${c.score}</b>`}</div>`).join("")}</div></div>`
    +`<div class="exp noprint" style="margin-top:16px"><button class="mini" type="button" id="ixPrint">Print / Save as PDF</button><button class="mini" type="button" id="ixCsv">Download CSV</button><button class="mini" type="button" id="ixMd">Copy as text</button></div>`
    +`<div class="fd">${rep.findings.map(fd=>`<article class="f ${fd.severity}"><span class="sev">${SEV_LBL[ix.lang][fd.severity]}</span><div><h4>${esc(fd.title)}</h4><div class="ev">${esc(fd.evidence)}</div>${fd.severity==="good"?"":`<div class="ac"><b>${T.todev}:</b> ${esc(fd.action)}</div>`}<div class="meta">${esc(T.cat[fd.category]||fd.category)} · ${T.effort[fd.effort]||""}</div></div></article>`).join("")}</div></div></div>`;
  $("ixBody").innerHTML=h;
  if(v.series.length&&(v.unique||o.total))drawSeries($("ixSeries"),v.series);
  drawPlacesMap(pl.top);
  $("ixPrint").addEventListener("click",()=>{document.body.classList.add("print-ix");window.print()});
  $("ixCsv").addEventListener("click",()=>ixCsv(rep));
  $("ixMd").addEventListener("click",ev=>ixCopy(rep,ev.target));
}
addEventListener("afterprint",()=>document.body.classList.remove("print-ix"));

function drawPlacesMap(top){
  const el=$("ixMap");if(!el)return;
  if(!window.L){el.innerHTML='<div class="maperr">The map could not load. Check your internet connection.</div>';return}
  if(ix.map){ix.map.remove();ix.map=null}
  ix.map=L.map(el,{scrollWheelZoom:false,minZoom:5}).setView([29.6,31.2],6);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:18,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}).addTo(ix.map);
  const pts=top.filter(p=>p.lat!=null&&p.lng!=null),group=L.featureGroup();
  pts.forEach(p=>L.circleMarker([p.lat,p.lng],{radius:6+Math.sqrt(p.searches)*3,color:"#101010",weight:2,fillColor:"#b8f53d",fillOpacity:.62})
    .bindPopup(`<b>${esc(p.place)}</b><br>${p.searches} searches${p.avg_score!=null?" · score "+Math.round(p.avg_score):""}`).addTo(group));
  group.addTo(ix.map);
  if(pts.length)ix.map.fitBounds(group.getBounds().pad(.3),{maxZoom:10});
  setTimeout(()=>ix.map&&ix.map.invalidateSize(),150);
}

/* ----- exports of the development report ----- */
function ixCsv(rep){
  const head=["severity","category","title","evidence","what_to_develop","effort"];
  const rows=rep.findings.map(f=>[f.severity,f.category,f.title,f.evidence,f.action,f.effort]);
  const csv="\ufeff"+[head,...rows].map(r=>r.map(csvSafe).join(",")).join("\r\n");
  const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
  a.download="buildwise-development-report.csv";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
function ixCopy(rep,btn){
  const T=IXT[ix.lang];
  const txt=`${T.title} — ${T.readiness}: ${rep.overall==null?"n/a":rep.overall+"/100 ("+rep.grade+")"}\n\n`+rep.findings.map(f=>`[${SEV_LBL[ix.lang][f.severity]}] ${f.title}\n  ${f.evidence}\n  ${f.severity==="good"?"":T.todev+": "+f.action}`).join("\n\n");
  const done=()=>{const t=btn.textContent;btn.textContent="Copied";setTimeout(()=>btn.textContent=t,1500)};
  (navigator.clipboard?navigator.clipboard.writeText(txt).then(done,()=>prompt("Copy:",txt)):Promise.reject()).catch(()=>prompt("Copy:",txt));
}

/* ----- controls ----- */
$("ixRange").addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;ix.days=+b.dataset.days;
  $("ixRange").querySelectorAll("button").forEach(x=>x.setAttribute("aria-pressed",String(x===b)));loadInsights()});
$("ixLang").addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;ix.lang=b.dataset.lang;
  try{localStorage.setItem("bw_ixlang",ix.lang)}catch(err){}
  $("ixLang").querySelectorAll("button").forEach(x=>x.setAttribute("aria-pressed",String(x===b)));loadInsights()});
$("ixDemo").addEventListener("change",e=>{ix.demo=e.target.checked;loadInsights()});
$("ixRefresh").addEventListener("click",loadInsights);
$("ixLang").querySelectorAll("button").forEach(x=>x.setAttribute("aria-pressed",String(x.dataset.lang===ix.lang)));

