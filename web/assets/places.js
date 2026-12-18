// The Places page (index.html). DATA_VERSION comes from <html data-version>, which the build fills in.
"use strict";
const BOUNDS=[0,1,2,3,4,5,6,8,10];
const RAMP_L=["#ffd23f","#ffa630","#f26b3a","#d1435b","#9c3f7c","#6c4585","#4f4f7d","#5a6675"];
// Dark basemap: same hues, but the high end is lifted so 4-8 sigma stays visible on near-black land.
const RAMP_D=["#ffd23f","#ffa630","#f47a45","#e0566c","#c05c9e","#9a6cc4","#7a7fc0","#7f8b99"];
let RAMP=RAMP_L;
const SSP_PLAIN={"SSP1-2.6":"Low","SSP2-4.5":"Middle","SSP3-7.0":"High","SSP5-8.5":"Very high"},sspName=n=>SSP_PLAIN[n]||n;
// Same wording as the Organisms page (web/species/app.js SSPD); warming is the IPCC AR6 best estimate for 2081–2100.
const SSP_DESC=["Low emissions (SSP1-2.6): emissions fall quickly. About 1.8 °C of global warming by 2100.","Middle emissions (SSP2-4.5): a middle road: emissions peak mid-century, then fall. About 2.7 °C by 2100.","High emissions (SSP3-7.0): emissions keep rising. About 3.6 °C by 2100.","Very high emissions (SSP5-8.5): emissions keep rising fast. About 4.4 °C by 2100; now widely considered unlikely."];
const SEAS=["Winter","Spring","Summer","Fall"],SEASM=["Dec–Feb","Mar–May","Jun–Aug","Sep–Nov"];
function seasons(lat){return lat<23.5?SEASM:SEAS;}
function measNames(lat){const S4=seasons(lat),f=x=>S4===SEAS?x.toLowerCase():x;return[...S4.map(x=>f(x)+" highs"),...S4.map(x=>f(x)+" lows"),...S4.map(x=>f(x)+(S4===SEAS?" rain":" precipitation")),...S4.map(x=>f(x)+" dewpoint")];}
/* BEGIN era5-agreement */let era5Sig=new Float32Array(0);/* END era5-agreement */
/* BEGIN baseline-agreement */let agrSig=new Float32Array(0),AGN=0;/* END baseline-agreement */
let NV=12,K=12,MI=[0,1,2,3,4,5,6,7,8,9,10,11],HAS10=false,kgNow,zoneNow,ffpNow,kgFut,zoneFut,ffpFut,recentA,recSig;
// columns >= 16 are optional extra matched variables (D.xlog flags log-transformed ones), stored x D.xscale
const isP=i=>(i>=8&&i<12)||(i>=16&&!!D.xlog[i-16]),decT=(v,i)=>i>=16?v/D.xscale:isP(i)?v/1000:v/100,decR=(v,i)=>i>=16?(D.xlog[i-16]?Math.exp(v/D.xscale)-1:v/D.xscale):isP(i)?Math.exp(v/1000)-1:v/100;
const OPEN=new Set();const op=k=>OPEN.has(k)?" open":"";
let D,NP,NT,NM,pool,poolRaw,cellRC,plat,plon,base,fut,sd,Msh,Mtr,bestIdx,bestSig,sigTab,places,cellPlace,cellCity;
let OVS,OVP;   // overview: per place x 32 (period, scenario, ensemble, method): sigma x100 (65535 = none), best-match lat/lon x100
let POOLS=[],PI=0,NTNA=0,worldState="none"; // PI: 0 = North America 15 km pool, 1 = global 0.5° pool
const MBW={w:-180,e:180,s:-60,n:84,W:2160,H:0};let heatW=null,hctxW,heatImgW,heat32W,lutW=null,gridToCellW;
const S={mode:"year",gi:1,per:1,gsel:-1,darkMap:false,cmp:0,sel:-1,ssp:1,ens:"tcr_likely",pm:0,metric:false,showModels:true,showAll:true,hover:null};
let cur=null; // current computation
// ---------- theme: saved choice, else the system setting
const THEME_KEY="ct-theme",sysDark=matchMedia("(prefers-color-scheme: dark)");
function savedTheme(){try{const t=localStorage.getItem(THEME_KEY);return t==="dark"||t==="light"?t:null;}catch(e){return null;}}
const SUN='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4.2" fill="currentColor" stroke="none"/><path d="M12 2.5v2.3M12 19.2v2.3M2.5 12h2.3M19.2 12h2.3M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></svg>';
const MOON='<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20.3 14.6A8.6 8.6 0 0 1 9.4 3.7a8.6 8.6 0 1 0 10.9 10.9z"/></svg>';
function themeBtn(anim){const b=document.getElementById("themebtn");if(!b)return;const d=S.darkMap,lbl=d?"Light map":"Dark map";
  const set=()=>{b.innerHTML=d?SUN:MOON;b.setAttribute("aria-label",lbl);b.title=lbl+" (your choice is remembered)";b.setAttribute("aria-pressed",String(d));};
  if(!anim||RM){set();return;}b.classList.add("spin");setTimeout(()=>{set();b.classList.remove("spin");},180);}
function applyTheme(dark,save,anim){
  S.darkMap=dark;document.documentElement.setAttribute("data-theme",dark?"dark":"light");
  if(save){try{localStorage.setItem(THEME_KEY,dark?"dark":"light");}catch(e){}}
  RAMP=dark?RAMP_D:RAMP_L;RAMPRGB=RAMP.map(hex2rgb);themeBtn(anim);
  if(!map||!D)return;
  setAttrib();
  if(usingFallback)setBaseStyle();else if(map.isStyleLoaded()){paintBase();stateLines();}
  for(const id of["heat","heatw"])if(map.getLayer(id))map.setPaintProperty(id,"raster-opacity",dark?0.84:0.72);
  if(cur){compute();updateMapLayers();}
  legend();draw();}
// Positron recoloured for dark mode, layer by layer. Anything not listed goes through darkColor() below.
const LBL_HALO="rgba(17,24,30,.9)";
const DARK_BASE={
  background:{"background-color":"#1d262e"},park:{"fill-color":"#1f2a2a"},water:{"fill-color":"#0d151b"},
  landcover_ice_shelf:{"fill-color":"#2a333b"},landcover_glacier:{"fill-color":"#2a333b"},
  landuse_residential:{"fill-color":"#222b33"},landcover_wood:{"fill-color":"#1f2a28"},
  waterway:{"line-color":"#15212a"},building:{"fill-color":"#27313a","fill-outline-color":"#303a44"},
  "aeroway-area":{"fill-color":"#2a333b"},"aeroway-runway":{"line-color":"#39434c"},"aeroway-taxiway":{"line-color":"#313b44"},"aeroway-runway-casing":{"line-color":"#2a333b"},
  road_area_pier:{"fill-color":"#1d262e"},road_pier:{"line-color":"#1d262e"},
  highway_path:{"line-color":"#2e3841"},highway_minor:{"line-color":"#333d47"},
  highway_major_casing:{"line-color":"#2a333c"},highway_major_inner:{"line-color":"#3e4852"},highway_major_subtle:{"line-color":"rgba(78,90,101,.55)"},
  highway_motorway_casing:{"line-color":"#2a333c"},highway_motorway_inner:{"line-color":"#4a5560"},highway_motorway_subtle:{"line-color":"rgba(78,90,101,.5)"},
  highway_motorway_bridge_casing:{"line-color":"#2a333c"},highway_motorway_bridge_inner:{"line-color":"#4a5560"},
  tunnel_motorway_casing:{"line-color":"#2a333c"},tunnel_motorway_inner:{"line-color":"#343e48"},
  railway:{"line-color":"#3a444d"},railway_dashline:{"line-color":"#1d262e"},railway_transit:{"line-color":"#3a444d"},railway_transit_dashline:{"line-color":"#1d262e"},
  railway_service:{"line-color":"#3a444d"},railway_service_dashline:{"line-color":"#1d262e"},
  boundary_2:{"line-color":"#8793a0"},boundary_3:{"line-color":"#5f6b77"},boundary_disputed:{"line-color":"#8793a0"},
  waterway_line_label:{"text-color":"#667a88","text-halo-color":"rgba(13,21,27,.75)"},
  water_name_point_label:{"text-color":"#86a0d2","text-halo-color":"rgba(13,21,27,.75)"},water_name_line_label:{"text-color":"#86a0d2","text-halo-color":"rgba(13,21,27,.75)"},
  "highway-name-path":{"text-color":"#8f9aa4","text-halo-color":"#172028"},"highway-name-minor":{"text-color":"#9aa5ae","text-halo-color":"#172028"},"highway-name-major":{"text-color":"#9aa5ae","text-halo-color":"#172028"},
  "highway-shield-non-us":{"icon-opacity":0.55},"highway-shield-us-interstate":{"icon-opacity":0.55},road_shield_us:{"icon-opacity":0.55},
  airport:{"text-color":"#9aa5ae","text-halo-color":"#172028"},
  label_other:{"text-color":"#aeb8c1","text-halo-color":LBL_HALO},label_state:{"text-color":"#aeb8c1","text-halo-color":LBL_HALO},
  label_village:{"text-color":"#dfe5ea","text-halo-color":LBL_HALO},label_town:{"text-color":"#e6ebef","text-halo-color":LBL_HALO},
  label_city:{"text-color":"#eef2f5","text-halo-color":LBL_HALO},label_city_capital:{"text-color":"#eef2f5","text-halo-color":LBL_HALO},
  label_country_1:{"text-color":"#eef2f5","text-halo-color":LBL_HALO},label_country_2:{"text-color":"#e6ebef","text-halo-color":LBL_HALO},label_country_3:{"text-color":"#dfe5ea","text-halo-color":LBL_HALO}};
const cnorm=(()=>{const c=document.createElement("canvas").getContext("2d");return v=>{c.fillStyle="#000";c.fillStyle=v;return c.fillStyle;};})();
// Fallback for layers not in DARK_BASE: fills/lines become dark slate, text becomes light, halos dark.
function darkColor(v,prop){
  if(Array.isArray(v))return v.map(x=>darkColor(x,prop));
  if(typeof v!=="string"||!/^(#|rgb|hsl)/i.test(v))return v;
  const n=cnorm(v);let r,g,b,a=1;
  if(n[0]==="#"){const x=parseInt(n.slice(1),16);r=x>>16&255;g=x>>8&255;b=x&255;}else{const m=n.match(/[\d.]+/g).map(Number);[r,g,b]=m;if(m.length>3)a=m[3];}
  const L=(0.2126*r+0.7152*g+0.0722*b)/255,mix=(t,base)=>base.map(c=>Math.round(c+t*(255-c)));
  let o;if(prop==="text-color")o=mix(0.55+0.35*(1-L),[40,50,60]);else if(prop==="text-halo-color")o=[17,24,30];else o=mix(0.03+0.14*(1-L),[24,32,40]);
  return a<1?`rgba(${o[0]},${o[1]},${o[2]},${a})`:`rgb(${o[0]},${o[1]},${o[2]})`;}
let baseOrig=null;   // Positron's own paint values, captured on each style load, restored in light mode
// State, province and territory lines (admin level 4): the base style only draws them from zoom 8 and mixes in
// counties; show just the first level below countries from the continent view down, fainter than national borders.
function stateLines(){if(usingFallback||!map||!map.getLayer("boundary_3"))return;
  try{map.setLayerZoomRange("boundary_3",2,24);
    map.setFilter("boundary_3",["all",["==",["get","admin_level"],4],["!=",["get","maritime"],1]]);
    map.setPaintProperty("boundary_3","line-color",S.darkMap?"#6f7c89":"#98a1ab");
    map.setPaintProperty("boundary_3","line-width",["interpolate",["linear"],["zoom"],2,0.6,5,1,8,1.4,12,2]);
    map.setPaintProperty("boundary_3","line-opacity",["interpolate",["linear"],["zoom"],2,0.65,4,1]);
    map.setPaintProperty("boundary_3","line-dasharray",[3,2]);}catch(e){}}
function paintBase(){if(usingFallback||!map)return;const st=map.getStyle();if(!st||!st.layers)return;
  if(!baseOrig){baseOrig={};for(const l of st.layers){if(l.id==="heat"||l.id==="heatw")continue;const o={},p=l.paint||{};
    for(const k in p)if(/color|icon-opacity/.test(k))o[k]=p[k];baseOrig[l.id]=o;}}
  for(const l of st.layers){const o=baseOrig[l.id];if(!o)continue;const d=DARK_BASE[l.id]||{};
    const keys=new Set([...Object.keys(o),...Object.keys(d)]);
    for(const k of keys){let v;if(S.darkMap)v=k in d?d[k]:/color/.test(k)?darkColor(o[k],k):o[k];else v=o[k];
      try{map.setPaintProperty(l.id,k,v);}catch(e){}}}}
const ov=document.getElementById("ov"),ctx=ov.getContext("2d"),wrap=document.getElementById("mapwrap");
let map=null,mapReady=false,gridToCell,lut,heat,hctx,heatImg,heat32;
const MB={w:-170,e:-50,s:14,n:75,W:1600,H:0};
const RM=matchMedia("(prefers-reduced-motion: reduce)").matches;
const STYLES={light:"https://tiles.openfreemap.org/styles/positron",dark:"https://tiles.openfreemap.org/styles/dark"};
// Lambert azimuthal equal-area on WGS84 (lat0 45N, lon0 100W), Snyder 1987; matches pyproj to <1e-7 m
const LA=(()=>{const a=6378137,f=1/298.257223563,e2=f*(2-f),e=Math.sqrt(e2);const q=ph=>{const s=Math.sin(ph);return(1-e2)*(s/(1-e2*s*s)-(1/(2*e))*Math.log((1-e*s)/(1+e*s)));};
  const qp=q(Math.PI/2),Rq=a*Math.sqrt(qp/2),lat0=45*Math.PI/180,b1=Math.asin(q(lat0)/qp),m1=Math.cos(lat0)/Math.sqrt(1-e2*Math.sin(lat0)**2);
  return{e2,q,qp,Rq,lon0:-100*Math.PI/180,sb1:Math.sin(b1),cb1:Math.cos(b1),D:a*m1/(Rq*Math.cos(b1))};})();
function laeaFwd(lon,lat){const r=Math.PI/180,b=Math.asin(LA.q(lat*r)/LA.qp),dl=lon*r-LA.lon0,cb=Math.cos(b),sb=Math.sin(b),cd=Math.cos(dl);
  const B=LA.Rq*Math.sqrt(2/(1+LA.sb1*sb+LA.cb1*cb*cd));return[B*LA.D*cb*Math.sin(dl),(B/LA.D)*(LA.cb1*sb-LA.sb1*cb*cd)];}
function laeaInv(x,y){const Dd=LA.D,rho=Math.hypot(x/Dd,Dd*y);if(rho<1e-6)return[-100,45];const ce=2*Math.asin(Math.min(1,rho/(2*LA.Rq))),sc=Math.sin(ce),cc=Math.cos(ce);
  const b=Math.asin(cc*LA.sb1+Dd*y*sc*LA.cb1/rho),lam=LA.lon0+Math.atan2(x*sc,Dd*rho*LA.cb1*cc-Dd*Dd*y*LA.sb1*sc),e2=LA.e2;
  const ph=b+(e2/3+31*e2*e2/180+517*e2**3/5040)*Math.sin(2*b)+(23*e2*e2/360+251*e2**3/3780)*Math.sin(4*b)+(761*e2**3/45360)*Math.sin(6*b);return[lam*180/Math.PI,ph*180/Math.PI];}

function b64u8(b){if(b&&b.buf)return new Uint8Array(b.buf,b.off,b.n);const s=atob(b);const u=new Uint8Array(s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);return u;}
function arr(b,T){if(b&&b.buf)return b.t==="i16p"?unplane16(b):new T(b.buf.slice(b.off,b.off+b.n));const u=b64u8(b);return new T(u.buffer,u.byteOffset,u.byteLength/T.BYTES_PER_ELEMENT);}
const DATA_VERSION=document.documentElement.dataset.version;
async function fetchCTW(url){const r=await fetch(url+"?v="+DATA_VERSION);if(!r.ok)throw new Error("HTTP "+r.status+" for "+url);
  const u=new Uint8Array(await r.arrayBuffer());let buf=u.buffer;
  if(u[0]===0x1f&&u[1]===0x8b)buf=await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  return unpackWorld(buf);}
async function fetchJSON(url){const r=await fetch(url+"?v="+DATA_VERSION);if(!r.ok)throw new Error("HTTP "+r.status+" for "+url);return r.json();}
// Startup needs three small-or-fixed-size files: index.json (every place), overview.dat (every place's best match, for the
// arrows shown before a pick) and na.dat (the North American pool). Per-place data comes in shards (data/p/*.dat) when a place is
// picked; the world pool (world.dat) when the first world place is picked (or after a quiet moment on a fast connection).
async function load(){
  const[d,idx,ov]=await Promise.all([fetchCTW("data/na.dat"),fetchJSON("data/index.json"),fetchCTW("data/overview.dat")]);
  if(idx.v!==d.data_version||ov.v!==d.data_version)throw new Error("the data files come from different builds (reload the page)");
  d.idx=idx;d.ov=ov;return d;}
function css(v){return getComputedStyle(document.documentElement).getPropertyValue(v).trim();}
function hav(a1,o1,a2,o2){const r=Math.PI/180,dl=(a2-a1)*r,dn=(o2-o1)*r;const h=Math.sin(dl/2)**2+Math.cos(a1*r)*Math.cos(a2*r)*Math.sin(dn/2)**2;return 12742.0176*Math.asin(Math.min(1,Math.sqrt(h)));}
function bearing(a1,o1,a2,o2){const r=Math.PI/180,dx=(o2-o1)*Math.cos((a1+a2)/2*r),dy=a2-a1;return(Math.atan2(dx,dy)/r+360)%360;}
function compass(b){return ["north","northeast","east","southeast","south","southwest","west","northwest"][Math.round(b/45)%8];}
function sigma(Dv,k){const t=Dv/D.sig_dstep;const n=D.sig_n;const row=(k-1)*n;if(t>=n-1)return 99;const i=Math.floor(t),f=t-i;return sigTab[row+i]*(1-f)+sigTab[row+i+1]*f;}
function colorFor(s){for(let i=BOUNDS.length-1;i>=0;i--)if(s>=BOUNDS[i])return i<RAMP.length?RAMP[i]:null;return RAMP[0];}
function hex2rgb(h){const n=parseInt(h.slice(1),16);return[(n>>16)&255,(n>>8)&255,n&255];}
let RAMPRGB=RAMP.map(hex2rgb);

function init(d){
  applyTheme(savedTheme()?savedTheme()==="dark":sysDark.matches,false);
  document.getElementById("themebtn").onclick=()=>applyTheme(!S.darkMap,true,true);
  sysDark.addEventListener("change",e=>{if(!savedTheme())applyTheme(e.matches,false,true);});
  D=d;NP=d.NP;NM=d.models.length;
  if(!d.idx)throw new Error("data/index.json is missing");
  {const cols=d.idx.cols;d.targets=d.idx.rows.map(r=>{const o={};for(let j=0;j<cols.length;j++)o[cols[j]]=r[j];return o;});}   // {n,lat,lon,pop,c,icv,k,g,s,i}
  NT=d.targets.length;NTNA=d.idx.na;d.glob={};d.gglob={};
  NV=d.nv||12;MI=d.midx||MI;K=MI.length;HAS10=NV>=16;
  const p16=arr(d.pool,Int16Array);pool=new Float32Array(NV*NP);poolRaw=new Float32Array(NV*NP);
  for(let i=0;i<NV;i++)for(let p=0;p<NP;p++){const v=p16[i*NP+p];pool[i*NP+p]=decT(v,i);poolRaw[i*NP+p]=decR(v,i);}
  const m=b64u8(d.mask);cellRC=new Uint32Array(NP);let c=0;
  for(let g=0;g<d.nx*d.ny;g++){if(m[g>>3]&(128>>(g&7)))cellRC[c++]=g;}
  plat=arr(d.plat,Float32Array);plon=arr(d.plon,Float32Array);
  // Per-place arrays are allocated for every place (about 9 kB each) and filled shard by shard as places are picked (ingestShard).
  const nt=NT,nc=nt*16,pp=2*4*NM;                   // pp: 2 periods x 4 scenarios x models
  base=new Int16Array(nt*NV);fut=new Int16Array(nt*pp*NV);
  kgNow=new Uint8Array(nt);zoneNow=new Uint8Array(nt);ffpNow=new Uint16Array(nt);
  kgFut=new Uint8Array(nc);zoneFut=new Uint8Array(nc);ffpFut=new Uint16Array(nc);
  recentA=new Int16Array(nt*NV);recSig=new Float32Array(nt);
  /* BEGIN era5-agreement */era5Sig=new Float32Array(nt).fill(-1);/* END era5-agreement */
  /* BEGIN baseline-agreement */AGN=(D.agr_src||[]).length;agrSig=new Float32Array(nt*AGN).fill(-1);/* END baseline-agreement */
  Msh=new Float32Array(nt*K*K);Mtr=new Float32Array(nt*K*K);sd=new Float32Array(nt*NV);
  bestIdx=new Int32Array(nt*32).fill(-1);bestSig=new Float32Array(nt*32);
  gwlLoad(d);
  {const o=d.ov,n=o.n;OVS=arr(o.sig,Uint16Array);const p=arr(o.pos,Int16Array);OVP=p;if(OVS.length!==n*32)throw new Error("overview does not match the place list");}
  sigTab=arr(d.sig_tab,Float32Array);places=d.places;
  cellPlace=arr(d.cell_place,Uint16Array);cellCity=arr(d.cell_city,Uint16Array);
  POOLS[0]={g:0,NP,pool,poolRaw,cellRC,plat,plon,places,cellPlace,cellCity,kg:d.kg_pool?arr(d.kg_pool,Uint8Array):null,zone:d.zone_pool?arr(d.zone_pool,Uint8Array):null,ffp:d.ffp_pool?arr(d.ffp_pool,Uint16Array):null,sep:150,region:"North America",area:c=>225};
  buildLUT();
  document.getElementById("modelslist").textContent="Models: "+d.models.map((m,i)=>{const r=d.tcr?d.tcr[i]:null;return m+(d.ens.tcr_likely.includes(i)?"":r==null?" (no TCR)":r>2.2?" (hot)":" (cool)");}).join(", ")+". Marked models are outside the default mid-range screen.";
}
// ---------- world pool (global 0.5°), place shards: fetched on demand
function usePool(g){const P=POOLS[g];if(!P)return;PI=g;({NP,pool,poolRaw,cellRC,plat,plon,places,cellPlace,cellCity}=P);ppCache={key:null,Pp:null};}
function cat(A,B){const o=new A.constructor(A.length+B.length);o.set(A,0);o.set(B,A.length);return o;}
// The world pool (world.dat, ~2 MB) loads once, when a world place is first picked or after a quiet moment on a fast connection.
let worldP=null,busy=0;
function setWStat(msg){const st=document.getElementById("wstat");if(st)st.textContent=msg||"";}
function ensureWorld(){if(worldP)return worldP;worldState="loading";
  worldP=fetchCTW("data/world.dat").then(w=>{addWorld(w);worldState="ready";}).catch(e=>{worldState="failed";worldP=null;throw e;});return worldP;}
// Per-place data lives in shards (data/p/*.dat, ~50 places each). ensureShard(n) fetches one at most once (retrying after a failure).
function ensureShard(n){const s=D.idx.shards[n];if(s.done)return Promise.resolve();
  if(!s.p)s.p=fetchCTW("data/"+s.f).then(w=>{ingestShard(w);s.done=true;}).catch(e=>{s.p=null;throw e;});return s.p;}
const placeReady=t=>{const r=D.targets[t];return !!D.idx.shards[r.s].done&&(r.g===0||worldState==="ready");};
// Everything a place needs before it can be shown: its shard, and the world pool for world places.
function ensurePlace(t){if(placeReady(t))return Promise.resolve();const r=D.targets[t];
  busy++;setWStat("Loading data for "+r.n+"…");
  const ps=[ensureShard(r.s)];if(r.g===1)ps.push(ensureWorld());
  return Promise.all(ps).then(()=>{}).finally(()=>{if(--busy<=0){busy=0;setWStat("");}});}
// Copy a shard's per-place arrays into the page-wide arrays at each place's index (w.ids[slot] = page index).
function ingestShard(w){const ids=w.ids,n=ids.length;
  const put=(dst,src,st)=>{for(let j=0;j<n;j++)dst.set(src.subarray(j*st,(j+1)*st),ids[j]*st);};
  const b=warr(w.base,Int16Array);if(b.length!==n*NV)throw new Error("place data uses a different set of measures");
  const f=unplane16(w.fut_d),per=f.length/b.length;                                            // per = 2 periods x 4 SSPs x NM models
  for(let t=0;t<n;t++)for(let j=0;j<per;j++){const o=(t*per+j)*NV;for(let i=0;i<NV;i++)f[o+i]+=b[t*NV+i];}
  put(base,b,NV);put(fut,f,per*NV);
  put(Msh,warr(w.Msh,Float32Array),K*K);put(Mtr,warr(w.Mtr,Float32Array),K*K);put(sd,warr(w.icvsd,Float32Array),NV);
  put(bestIdx,warr(w.best_idx,Int32Array),32);put(bestSig,warr(w.best_sig,Float32Array),32);
  put(kgNow,arr(w.kg_now,Uint8Array),1);put(zoneNow,arr(w.zone_now,Uint8Array),1);put(ffpNow,arr(w.ffp_now,Uint16Array),1);
  put(kgFut,arr(w.kg_fut,Uint8Array),16);put(zoneFut,arr(w.zone_fut,Uint8Array),16);put(ffpFut,arr(w.ffp_fut,Uint16Array),16);
  put(recentA,arr(w.recent,Int16Array),NV);put(recSig,arr(w.rec_sig,Float32Array),1);
  /* BEGIN era5-agreement */if(w.era5)put(era5Sig,arr(w.era5,Float32Array),1);/* END era5-agreement */
  /* BEGIN baseline-agreement */if(w.agr&&AGN)put(agrSig,arr(w.agr,Float32Array),AGN);/* END baseline-agreement */
  for(const j in (w.sl||{}))D.targets[ids[+j]].sl=w.sl[j];
  gwlIngest(w,put,b);
  Object.assign(D.glob,w.glob||{});Object.assign(D.gglob,w.gglob||{});}
// world.dat = [gzip] "CTW1" | uint32 header length | JSON header | 4-byte-aligned binary arrays referenced as {"$b":[offset,nbytes]}
function unpackWorld(buf){const dv=new DataView(buf),u=new Uint8Array(buf);
  const mg=String.fromCharCode(u[0],u[1],u[2],u[3]);if(mg!=="CTW1"&&mg!=="CTW2")throw new Error("unexpected data format");
  const hl=dv.getUint32(4,true),bin=8+hl,w=JSON.parse(new TextDecoder().decode(u.subarray(8,bin)));
  for(const k in w){const v=w[k];if(v&&v.$b)w[k]={buf,off:bin+v.$b[0],n:v.$b[1],t:v.$b[2]};}return w;}
function warr(x,T){return x.buf?new T(x.buf.slice(x.off,x.off+x.n)):arr(x,T);}
function wu8(x){return x.buf?new Uint8Array(x.buf,x.off,x.n):b64u8(x);}
function unplane16(x){const u=new Uint8Array(x.buf,x.off,x.n),n=x.n>>1,o=new Int16Array(n);for(let i=0;i<n;i++)o[i]=(u[i]|(u[n+i]<<8))<<16>>16;return o;}
function addWorld(w){
  if(w.models.join()!==D.models.join())throw new Error("world data uses different models");
  if((w.nv||12)!==NV)throw new Error("world data uses a different set of measures");
  const NPw=w.NP,p16=unplane16(w.pool_p),pl=new Float32Array(NV*NPw),pr=new Float32Array(NV*NPw);
  for(let i=0;i<NV;i++)for(let p=0;p<NPw;p++){const v=p16[i*NPw+p];pl[i*NPw+p]=decT(v,i);pr[i*NPw+p]=decR(v,i);}
  const m=wu8(w.mask),rc=new Uint32Array(NPw),la=new Float32Array(NPw),lo=new Float32Array(NPw);let c=0;
  for(let g=0;g<w.nx*w.ny;g++){if(m[g>>3]&(128>>(g&7))){rc[c]=g;la[c]=90-(Math.floor(g/w.nx)+.5)*w.res;lo[c]=-180+(g%w.nx+.5)*w.res;c++;}}
  const lf=wu8(w.land),ckm=(w.res*111.195)**2;
  gridToCellW=new Int32Array(w.nx*w.ny).fill(-1);for(let p=0;p<NPw;p++)gridToCellW[rc[p]]=p;
  POOLS[1]={g:1,NP:NPw,pool:pl,poolRaw:pr,cellRC:rc,plat:la,plon:lo,places:w.places,cellPlace:warr(w.cell_place,Uint16Array),cellCity:warr(w.cell_city,Uint16Array),kg:w.kg_pool?arr(w.kg_pool,Uint8Array):null,zone:w.zone_pool?arr(w.zone_pool,Uint8Array):null,ffp:w.ffp_pool?arr(w.ffp_pool,Uint16Array):null,
    sep:300,region:"the world",nx:w.nx,ny:w.ny,res:w.res,area:p=>ckm*Math.cos(la[p]*Math.PI/180)*lf[p]/255};
  heatW=document.createElement("canvas");const r=Math.PI/180,my=l=>Math.log(Math.tan(Math.PI/4+l*r/2));
  MBW.H=Math.round(MBW.W*(my(MBW.n)-my(MBW.s))/((MBW.e-MBW.w)*r));heatW.width=MBW.W;heatW.height=MBW.H;
  D.fallbackWorld=w.fallback||null;if(usingFallback)setBaseStyle();else if(mapReady)addWorldHeat();
  legend();draw();
}
function buildWorldLUT(){const W=MBW.W,H=MBW.H,P=POOLS[1],r=Math.PI/180,my=l=>Math.log(Math.tan(Math.PI/4+l*r/2)),yN=my(MBW.n),yS=my(MBW.s);
  hctxW=heatW.getContext("2d");heatImgW=hctxW.createImageData(W,H);heat32W=new Uint32Array(heatImgW.data.buffer);lutW=new Int32Array(W*H).fill(-1);
  const col=new Int32Array(W);for(let i=0;i<W;i++){col[i]=Math.min(P.nx-1,Math.floor(((MBW.w+(i+.5)/W*(MBW.e-MBW.w))+180)/P.res));}
  for(let j=0;j<H;j++){const lat=(2*Math.atan(Math.exp(yN-(j+.5)/H*(yN-yS)))-Math.PI/2)/r,row=Math.floor((90-lat)/P.res);if(row<0||row>=P.ny)continue;
    const o=row*P.nx;for(let i=0;i<W;i++)lutW[j*W+i]=gridToCellW[o+col[i]];}}
function wrapLon(lon,ref){while(lon-ref>180)lon-=360;while(lon-ref<-180)lon+=360;return lon;}
// ---------- climate vectors (transformed space: temps °C, precip log(mm+1))
function PER(){return gwlOn()?gwlPer():D.periods[S.per];}
function futVec(t,si,mi,per){if(per===undefined){if(gwlOn())return gFutVec(t,S.gi,mi);per=S.per;}const o=new Float64Array(NV);const b=(((t*2+per)*4+si)*NM+mi)*NV;for(let i=0;i<NV;i++)o[i]=decT(fut[b+i],i);return o;}
function ensVec(t,si,ens,per){const ml=per===undefined&&gwlOn()?D.ens[ens].filter(mi=>D.gwl.reach[S.gi][mi]):D.ens[ens];const o=new Float64Array(NV);for(const mi of ml){const v=futVec(t,si,mi,per);for(let i=0;i<NV;i++)o[i]+=isP(i)?Math.exp(v[i])-1:v[i];}for(let i=0;i<NV;i++){o[i]/=ml.length;if(isP(i))o[i]=Math.log(o[i]+1);}return o;}
function baseVec(t){const o=new Float64Array(NV);for(let i=0;i<NV;i++)o[i]=decT(base[t*NV+i],i);return o;}
function toRaw(v){return Array.from(v,(x,i)=>isP(i)?Math.exp(x)-1:x);}
/* GWL-BEGIN: warming-level view. Alternative to (period, scenario): each model's change over the 20-year window centred on
   the year it reaches a level of global warming above 1850-1900, pooled over the scenarios that reach it (see methods).
   Data: D.gwl {levels, ref, now, n[ens][level], ok[level][ens], when[ens][level][ssp], reach[level][model]} and per place
   gfut_d, gbest_idx, gbest_sig, gkg/gzone/gffp (page order of ensembles: 0 all, 1 likely-range). */
let OVGS=null,OVGP=null;   // overview for warming levels: per place x NG x 2 x 2
let gFut=null,gBestIdx=null,gBestSig=null,gKg=null,gZone=null,gFfp=null,NG=0;
function gwlOn(){return S.mode==="gwl"&&!!gFut&&!!D.gwl;}
function gwlDec(x,b,n){const per=n*NM;for(let t=0;t<b.length/NV;t++)for(let j=0;j<per;j++){const o=(t*per+j)*NV;for(let i=0;i<NV;i++)x[o+i]+=b[t*NV+i];}return x;}
function gwlLoad(d){if(!d.gwl)return;NG=d.gwl.levels.length;const nt=NT;      // preallocated for every place; shards fill it (gwlIngest)
  gFut=new Int16Array(nt*NG*NM*NV);gBestIdx=new Int32Array(nt*NG*4).fill(-1);gBestSig=new Float32Array(nt*NG*4);
  gKg=new Uint8Array(nt*NG*2);gZone=new Uint8Array(nt*NG*2);gFfp=new Uint16Array(nt*NG*2);
  if(d.ov.gsig){OVGS=arr(d.ov.gsig,Uint16Array);OVGP=arr(d.ov.gpos,Int16Array);}}
function gwlIngest(w,put,b){if(!gFut||!w.gfut_d)return;
  put(gFut,gwlDec(unplane16(w.gfut_d),b,NG),NG*NM*NV);put(gBestIdx,warr(w.gbest_idx,Int32Array),NG*4);put(gBestSig,warr(w.gbest_sig,Float32Array),NG*4);
  put(gKg,warr(w.gkg,Uint8Array),NG*2);put(gZone,warr(w.gzone,Uint8Array),NG*2);put(gFfp,warr(w.gffp,Uint16Array),NG*2);}
function gFutVec(t,gi,mi){const o=new Float64Array(NV),b=((t*NG+gi)*NM+mi)*NV;for(let i=0;i<NV;i++)o[i]=decT(gFut[b+i],i);return o;}
function bestAt(t,ei,pm){return gwlOn()?gBestIdx[((t*NG+S.gi)*2+ei)*2+pm]:bestIdx[(((t*2+S.per)*4+S.ssp)*2+ei)*2+pm];}
function bestSigAt(t,ei,pm){return gwlOn()?gBestSig[((t*NG+S.gi)*2+ei)*2+pm]:bestSig[(((t*2+S.per)*4+S.ssp)*2+ei)*2+pm];}
function ensModels(){return gwlOn()?D.ens[S.ens].filter(mi=>D.gwl.reach[S.gi][mi]):D.ens[S.ens];}
const gwlNum=L=>Number.isInteger(L)?String(L):L.toFixed(1);
function gwlLab(i=S.gi){return "+"+gwlNum(D.gwl.levels[i])+" °C";}
function gwlPer(){return{label:gwlLab(),years:gwlNum(D.gwl.levels[S.gi])+" °C above 1850–1900"};}
function PL(){return gwlOn()?"at "+gwlLab():"around "+PER().label;}
function WHENP(){return gwlOn()?`In a world ${gwlNum(D.gwl.levels[S.gi])} °C warmer than 1850–1900`:`By around ${PER().label}, with ${sspName(D.ssps[S.ssp]).toLowerCase()} emissions`;}
function WHEN(){return gwlOn()?`a world ${gwlNum(D.gwl.levels[S.gi])} °C warmer than 1850–1900`:`${PER().years} under ${D.ssps[S.ssp]}`;}
function UNDER(){return gwlOn()?` at ${gwlLab()} of global warming`:` under ${D.ssps[S.ssp]}`;}
function BY(){return gwlOn()?`In a world ${gwlNum(D.gwl.levels[S.gi])} °C warmer than 1850–1900,`:`By around ${PER().label}, with ${sspName(D.ssps[S.ssp]).toLowerCase()} emissions,`;}
function gwlDesc(){const g=D.gwl,ei=S.ens==="tcr_likely"?1:0,L=g.levels[S.gi],w=g.when[ei][S.gi].map((y,s)=>y?{y,s:D.ssps[s]}:null).filter(Boolean).sort((a,b)=>a.y-b.y);
  return `Global warming of ${gwlNum(L)} °C above the 1850–1900 average (1991–2020 is already about +${(+g.now).toFixed(1)} °C). ${g.n[ei][S.gi]} of ${D.ens[S.ens].length} models reach it`+(w.length?`, around ${w[0].y} (${w[0].s}) to ${w[w.length-1].y} (${w[w.length-1].s}).`:".")+" Results pool every scenario that gets there.";}
function gwlSync(){if(!D||!D.gwl||!gFut)return;const g=D.gwl,ei=S.ens==="tcr_likely"?1:0,on=gwlOn();
  if(!g.ok[S.gi][ei]){const j=g.ok.map((r,i)=>r[ei]?i:-1).filter(i=>i>=0);if(j.length)S.gi=j.reduce((a,b)=>Math.abs(b-S.gi)<Math.abs(a-S.gi)?b:a);}
  const $=id=>document.getElementById(id),tg=(el,off)=>{if(el)el.classList.toggle("gw-off",off);};
  [...$("gwl-mode").children].forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.m===S.mode)));
  [...$("gwl-seg").children].forEach((b,i)=>{const ok=!!g.ok[i][ei];b.disabled=!ok;b.setAttribute("aria-pressed",String(i===S.gi));
    b.title=ok?`${gwlNum(g.levels[i])} °C above 1850–1900, averaged over the 20 years around the year each model reaches it`:`Fewer than ${g.min_models} of the selected models reach ${gwlLab(i)} this century.`+(S.ens==="tcr_likely"?" Try Settings, Include the models outside the likely range.":"");});
  tg($("per-ctl"),on);tg($("ssp-ctl"),on);tg($("gwl-ctl"),!on);
  document.querySelectorAll(".pk-per,.pk-ssp,#mper,#mssp").forEach(x=>tg(x,on));
  document.querySelectorAll(".pk-gwl").forEach(x=>{tg(x,!on);x.value=S.gi;[...x.options].forEach((o,i)=>o.disabled=!g.ok[i][ei]);});
  document.querySelectorAll(".pk-mode").forEach(x=>x.value=S.mode);
  $("ssp-desc").textContent=on?gwlDesc():SSP_DESC[S.ssp];}
function gwlInit(){if(!D.gwl||!gFut)return;const g=D.gwl,$=id=>document.getElementById(id);
  const setMode=m=>{S.mode=m;refresh();};
  const modes=[["year","Year & scenario","Pick a future period and an emissions scenario"],["gwl","Warming level","Pick how much the world has warmed (above 1850–1900) and see the climate at that point, whichever year and scenario gets there"]];
  modes.forEach(([m,l,t])=>{const b=document.createElement("button");b.textContent=l;b.title=t;b.dataset.m=m;b.onclick=()=>setMode(m);$("gwl-mode").appendChild(b);});
  g.levels.forEach((L,i)=>{const b=document.createElement("button");b.textContent="+"+gwlNum(L)+" °C";b.setAttribute("aria-label",`${gwlNum(L)} degrees Celsius of global warming`);b.onclick=()=>{S.gi=i;refresh();};$("gwl-seg").appendChild(b);});
  document.querySelectorAll(".pk-mode").forEach(x=>{x.innerHTML=modes.map(([m,l])=>`<option value="${m}">${m==="year"?"Years":"Warming"}</option>`).join("");x.onchange=()=>setMode(x.value);});
  document.querySelectorAll(".pk-gwl").forEach(x=>{x.innerHTML=g.levels.map((L,i)=>`<option value="${i}">+${gwlNum(L)} °C</option>`).join("");x.onchange=()=>{S.gi=+x.value;refresh();};});
  $("gwl-mode-ctl").classList.remove("gw-off");document.querySelectorAll(".pk-mode").forEach(x=>x.classList.remove("gw-off"));gwlSync();}
/* GWL-END */
function metric(t,pm){const src=pm?Mtr:Msh,k=pm?D.targets[t].k:K;const M=new Float64Array(K*k);for(let i=0;i<K;i++)for(let j=0;j<k;j++)M[i*k+j]=src[t*K*K+i*K+j];return{k,M};}
function proj(v,mt){const q=new Float64Array(mt.k);for(let j=0;j<mt.k;j++){let s=0;for(let i=0;i<K;i++)s+=v[MI[i]]*mt.M[i*mt.k+j];q[j]=s;}return q;}
let ppCache={key:null,Pp:null};
function projectPool(t,pm,mt){const key=t+":"+pm;if(ppCache.key===key)return ppCache.Pp;const k=mt.k;const Pp=new Float32Array(k*NP);
  for(let i=0;i<K;i++){const off=MI[i]*NP;for(let j=0;j<k;j++){const m=mt.M[i*k+j];const o=j*NP;for(let p=0;p<NP;p++)Pp[o+p]+=pool[off+p]*m;}}
  ppCache={key,Pp};return Pp;}
function dist2(Pp,q,k,out){out.fill(0);for(let j=0;j<k;j++){const o=j*NP,qj=q[j];for(let p=0;p<NP;p++){const d=Pp[o+p]-qj;out[p]+=d*d;}}return out;}
function argmin(a){let b=0,bv=Infinity;for(let i=0;i<a.length;i++)if(a[i]<bv){bv=a[i];b=i;}return b;}
function nearName(c){const p=places[cellPlace[c]];const dk=hav(plat[c],plon[c],p[1],p[2]);return{name:p[0],km:dk};}
function cityName(c){const p=places[cellCity[c]];return{name:p[0],km:hav(plat[c],plon[c],p[1],p[2])};}
function gname(q){return q[5]<25?`near ${q[3]}, ${q[4]}`:`${Math.round(kmU(q[5]))} ${distU()} from ${q[3]}, ${q[4]}`;}
function describeCell(c){const n=nearName(c);return n.km<12?"near "+n.name:(Math.round(kmU(n.km))+" "+distU()+" from "+n.name);}
function kmU(k){return S.metric?k:k*0.621371;} function distU(){return S.metric?"km":"mi";}

function compute(){
  if(S.sel<0){cur=null;return;}
  const t=S.sel,mt=metric(t,S.pm),k=mt.k,Pp=projectPool(t,S.pm,mt);
  const ev=ensVec(t,S.ssp,S.ens),q=proj(ev,mt);
  const glob=gwlOn()?((D.gglob||{})[`g${S.gi}|${t}|${S.ens==="tcr_likely"?1:0}`]||null):(D.glob||{})[`${S.per}|${t}|${S.ssp}|${S.ens==="tcr_likely"?1:0}`]||null;
  const D2=dist2(Pp,q,k,new Float32Array(NP));
  const sig=new Float32Array(NP);for(let p=0;p<NP;p++)sig[p]=sigma(Math.sqrt(D2[p]),k);
  const best=argmin(D2);
  // distinct sites >=150 km apart
  const idx=new Uint32Array(NP);for(let i=0;i<NP;i++)idx[i]=i;idx.sort((a,b)=>D2[a]-D2[b]);
  const sep=POOLS[PI].sep;const sites=[best];for(let n=0;n<NP&&sites.length<5&&n<40000;n++){const c=idx[n];if(sites.every(s=>hav(plat[c],plon[c],plat[s],plon[s])>=sep))sites.push(c);}
  // models
  const models=[];const tmp=new Float32Array(NP);
  for(const mi of ensModels()){const qm=proj(futVec(t,S.ssp,mi),mt);dist2(Pp,qm,k,tmp);const c=argmin(tmp);models.push({mi,c,s:sigma(Math.sqrt(tmp[c]),k)});}
  const qb=proj(baseVec(t),mt);let dd=0;for(let j=0;j<k;j++)dd+=(q[j]-qb[j])**2;const own=sigma(Math.sqrt(dd),k);
  let area=0;const ar=POOLS[PI].area;for(let p=0;p<NP;p++)if(sig[p]<2)area+=ar(p);
  // other PC mode (precomputed) for robustness
  const ei=S.ens==="tcr_likely"?1:0; // batch order: all=0, tcr_likely=1
  const oi=bestAt(t,ei,1-S.pm),os=bestSigAt(t,ei,1-S.pm);
  cur={glob,t,k,sig,best,sites,models,own,area,ev,other:{c:oi,s:os}};
  // heat image in Web Mercator via the lookup table
  const cellCol=new Uint32Array(NP);
  for(let p=0;p<NP;p++){const sv=sig[p];let ci=-1;for(let b=BOUNDS.length-1;b>=0;b--)if(sv>=BOUNDS[b]){ci=b;break;}if(ci<0||ci>=7)continue;const c=RAMPRGB[ci];const a=ci===6?120:225;cellCol[p]=((a<<24)|(c[2]<<16)|(c[1]<<8)|c[0])>>>0;}
  if(PI===1){if(!lutW)buildWorldLUT();for(let i=0;i<lutW.length;i++){const p=lutW[i];heat32W[i]=p>=0?cellCol[p]:0;}hctxW.putImageData(heatImgW,0,0);
    const P=POOLS[1],nx=P.nx,ny=P.ny,rs=P.res,inside=new Uint8Array(nx*ny);for(let p=0;p<NP;p++)if(sig[p]<2)inside[cellRC[p]]=1;
    const lines=[],L=c=>-180+c*rs,A=r=>90-r*rs;
    for(let r=0;r<ny;r++)for(let c=0;c<nx;c++){const v=inside[r*nx+c];
      if(v!==inside[r*nx+(c+1)%nx])lines.push([[L(c+1),A(r)],[L(c+1),A(r+1)]]);
      if(r<ny-1&&v!==inside[(r+1)*nx+c])lines.push([[L(c),A(r+1)],[L(c+1),A(r+1)]]);}
    cur.contour=lines;return;}
  for(let i=0;i<lut.length;i++){const p=lut[i];heat32[i]=p>=0?cellCol[p]:0;}
  hctx.putImageData(heatImg,0,0);
  // 2-sigma outline as cell edges, converted to lon/lat
  const inside=new Uint8Array(D.nx*D.ny);for(let p=0;p<NP;p++)if(sig[p]<2)inside[cellRC[p]]=1;
  const nx=D.nx,ny=D.ny,cm=D.cell_m,P=(c,r)=>laeaInv(D.x0+c*cm,D.y0-r*cm),lines=[];
  for(let r=0;r<ny;r++)for(let c=0;c<nx;c++){const v=inside[r*nx+c];
    if(c<nx-1&&v!==inside[r*nx+c+1])lines.push([P(c+1,r),P(c+1,r+1)]);
    if(r<ny-1&&v!==inside[(r+1)*nx+c])lines.push([P(c,r+1),P(c+1,r+1)]);}
  cur.contour=lines;
}
function buildLUT(){gridToCell=new Int32Array(D.nx*D.ny).fill(-1);for(let p=0;p<NP;p++)gridToCell[cellRC[p]]=p;
  const W=MB.W,r=Math.PI/180,my=l=>Math.log(Math.tan(Math.PI/4+l*r/2)),yN=my(MB.n),yS=my(MB.s);
  const H=MB.H=Math.round(W*(yN-yS)/((MB.e-MB.w)*r));
  heat=document.createElement("canvas");heat.width=W;heat.height=H;hctx=heat.getContext("2d");heatImg=hctx.createImageData(W,H);heat32=new Uint32Array(heatImg.data.buffer);
  lut=new Int32Array(W*H).fill(-1);const cosdl=new Float64Array(W),sindl=new Float64Array(W);
  for(let i=0;i<W;i++){const dl=(MB.w+(i+.5)/W*(MB.e-MB.w))*r-LA.lon0;cosdl[i]=Math.cos(dl);sindl[i]=Math.sin(dl);}
  for(let j=0;j<H;j++){const yy=yN-(j+.5)/H*(yN-yS),lat=2*Math.atan(Math.exp(yy))-Math.PI/2,b=Math.asin(LA.q(lat)/LA.qp),cb=Math.cos(b),sb=Math.sin(b);
    for(let i=0;i<W;i++){const cd=cosdl[i],B=LA.Rq*Math.sqrt(2/(1+LA.sb1*sb+LA.cb1*cb*cd));
      const x=B*LA.D*cb*sindl[i],y=(B/LA.D)*(LA.cb1*sb-LA.sb1*cb*cd),c=Math.floor((x-D.x0)/D.cell_m),rr=Math.floor((D.y0-y)/D.cell_m);
      if(c>=0&&rr>=0&&c<D.nx&&rr<D.ny)lut[j*W+i]=gridToCell[rr*D.nx+c];}}}
// ---------- drawing
function cellXY(c){return[plon[c],plat[c]];}
function toScr(lon,lat){const p=map.project([wrapLon(lon,map.getCenter().lng),lat]);return[p.x,p.y];}
function sizeOv(){const r=wrap.getBoundingClientRect(),dpr=window.devicePixelRatio||1;ov.width=Math.max(1,Math.round(r.width*dpr));ov.height=Math.max(1,Math.round(r.height*dpr));ov.style.width=r.width+"px";ov.style.height=r.height+"px";}
function resize(){if(!map)return;map.resize();sizeOv();const r=wrap.getBoundingClientRect();if(r.width>=20&&r.height>=20){if(!fitted)fit();if(pendingFocus&&cur){pendingFocus=false;focusOn();}}draw();}
let fitted=false,pendingFocus=false;
function fit(){const r=wrap.getBoundingClientRect();if(r.width<20||r.height<20)return;fitted=true;map.fitBounds([[-124.8,24.4],[-66.9,49.4]],{padding:24,animate:false});}
// Arrow = shaft + filled head. The shaft ends at the head's base (so it never pokes past the point) and the head is
// always clearly wider than the shaft. halo/hw: outline colour and width drawn under the whole arrow.
function arrow(x0,y0,x1,y1,col,w,head,dash,halo,hw){
  const L=Math.hypot(x1-x0,y1-y0);if(L<2)return;const ux=(x1-x0)/L,uy=(y1-y0)/L;
  const hl=Math.min(head,L*0.8),hb=Math.max(hl*0.5,w*1.9);            // head length, half-width of its base
  const bx=x1-ux*hl,by=y1-uy*hl,px=-uy*hb,py=ux*hb;
  const shaft=()=>{ctx.beginPath();ctx.moveTo(x0,y0);ctx.lineTo(bx+ux*0.5,by+uy*0.5);};
  const tri=()=>{ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(bx+px,by+py);ctx.lineTo(bx-px,by-py);ctx.closePath();};
  ctx.lineCap="butt";ctx.lineJoin="round";
  if(halo){ctx.strokeStyle=halo;ctx.setLineDash(dash?[w*2.2,w*1.8]:[]);ctx.lineWidth=w+2*hw;shaft();ctx.stroke();ctx.setLineDash([]);
    ctx.lineWidth=2*hw;tri();ctx.stroke();}
  ctx.strokeStyle=col;ctx.fillStyle=col;ctx.lineWidth=w;ctx.setLineDash(dash?[w*2.2,w*1.8]:[]);shaft();ctx.stroke();ctx.setLineDash([]);tri();ctx.fill();}
let popOrder=null;
function overviewLimit(z){return z<3.6?110:z<4.4?260:z<5.2?480:1e9;}
function draw(){
  if(!D||!map)return;posTip();const dpr=window.devicePixelRatio||1,W=ov.width/dpr,H=ov.height/dpr;
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,W,H);
  const m=MC(),z=map.getZoom(),ei=S.ens==="tcr_likely"?1:0;
  if(!popOrder)popOrder=D.targets.map((t,i)=>i).sort((a,b)=>D.targets[b].pop-D.targets[a].pop);
  const lim=overviewLimit(z),shown=new Uint8Array(NT);
  if(S.showAll&&!cur){ctx.lineCap="butt";
    let nOn=0;for(let n=0;n<NT&&nOn<lim;n++){const t=popOrder[n];const tt=D.targets[t];const[a,b]=toScr(tt.lon,tt.lat);
      if(a<-8||a>W+8||b<-8||b>H+8)continue;nOn++;shown[t]=1;const gw=gwlOn()&&OVGS,oo=gw?((t*NG+S.gi)*2+ei)*2+S.pm:t*32+((S.per*4+S.ssp)*2+ei)*2+S.pm,sq=(gw?OVGS:OVS)[oo];if(sq===65535)continue;
      const OP=gw?OVGP:OVP,[x,y]=toScr(wrapLon(OP[oo*2+1]/100,tt.lon),OP[oo*2]/100);
      const sg=sq/100;if(sg>=4||(sg>=2&&Math.hypot(x-a,y-b)<4)){ctx.beginPath();ctx.arc(a,b,6,0,7);ctx.lineWidth=3.4;ctx.strokeStyle=m.casing;ctx.stroke();ctx.lineWidth=2;ctx.strokeStyle=RAMP[5];ctx.stroke();continue;}
      const dash=sg>=2;arrow(a,b,x,y,colorFor(sg)||"#5a6675",1.8,8,dash,m.casing,0.9);}}
  const r0=z<3.5?2:z<5?2.8:3.6;
  for(let t=0;t<NT;t++){const tt=D.targets[t];const[x,y]=toScr(tt.lon,tt.lat);if(x<-10||y<-10||x>W+10||y>H+10)continue;
    const faint=S.showAll&&!cur&&!shown[t];ctx.globalAlpha=faint?0.35:1;ctx.beginPath();ctx.arc(x,y,faint?r0*0.8:r0,0,7);ctx.fillStyle=m.dot;ctx.fill();ctx.lineWidth=1;ctx.strokeStyle=m.rim;ctx.stroke();}
  ctx.globalAlpha=1;
  if(cur){const tt=D.targets[cur.t];const[a,b]=toScr(tt.lon,tt.lat);
    ctx.strokeStyle=m.ink;ctx.lineWidth=1.4;ctx.lineCap="square";ctx.beginPath();
    for(const[p0,p1]of cur.contour){const u=toScr(p0[0],p0[1]),v=toScr(p1[0],p1[1]);ctx.moveTo(u[0],u[1]);ctx.lineTo(v[0],v[1]);}ctx.stroke();
    if(S.showModels){for(const md of cur.models){const[x,y]=toScr(plon[md.c],plat[md.c]);ctx.beginPath();ctx.arc(x,y,3.2,0,7);ctx.fillStyle=m.halo;ctx.fill();ctx.lineWidth=1.2;ctx.strokeStyle=m.ink;ctx.stroke();}}
    cur.sites.slice(1).forEach((c,i)=>{const[x,y]=toScr(plon[c],plat[c]);ctx.beginPath();ctx.arc(x,y,8,0,7);ctx.fillStyle=S.cmp===i+1?css("--warn"):m.halo;ctx.fill();ctx.lineWidth=1.5;ctx.strokeStyle=m.ink;ctx.stroke();ctx.fillStyle=m.ink;ctx.font="700 10px "+css("--font-body");ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillText(String(i+2),x,y+.5);});
    if(cur.glob)cur.glob.sites.forEach((q,i)=>{const[x,y]=toScr(q[1],q[0]);if(x<-20||y<-20||x>W+20||y>H+20)return;const r=S.gsel===i?11:9;
      ctx.beginPath();ctx.moveTo(x,y-r);ctx.lineTo(x+r,y);ctx.lineTo(x,y+r);ctx.lineTo(x-r,y);ctx.closePath();ctx.fillStyle=S.gsel===i?m.acc:m.halo;ctx.fill();ctx.lineWidth=1.5;ctx.strokeStyle=m.ink;ctx.stroke();
      ctx.fillStyle=S.gsel===i?m.halo:m.ink;ctx.font="700 9px "+css("--font-body");ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillText("W"+(i+1),x,y+.5);
      if(S.gsel===i)label(`${q[3]}, ${q[4]}`,x,y+20,m.ink,m.halo);});
    const[x,y]=toScr(wrapLon(plon[cur.best],tt.lon),plat[cur.best]);
    ctx.lineCap="round";const dsh=cur.sig[cur.best]>=2,selfm=hav(tt.lat,tt.lon,plat[cur.best],plon[cur.best])<60;
    if(!selfm){const L=Math.hypot(x-a,y-b),gap=10;                                   // stop the tip just outside the match dot and its outline
    if(L>gap+16)arrow(a,b,x-(x-a)/L*gap,y-(y-b)/L*gap,m.acc,3,13,dsh,m.halo,1.3);
    else{ctx.beginPath();ctx.moveTo(a,b);ctx.lineTo(x,y);ctx.lineWidth=3;ctx.strokeStyle=m.acc;ctx.setLineDash(dsh?[6.6,5.4]:[]);ctx.stroke();ctx.setLineDash([]);}
    ctx.beginPath();ctx.arc(x,y,6.5,0,7);ctx.fillStyle=m.acc;ctx.fill();ctx.lineWidth=2;ctx.strokeStyle=m.halo;ctx.stroke();}
    else{ctx.beginPath();ctx.arc(a,b,15,0,7);ctx.lineWidth=2.5;ctx.strokeStyle=RAMP[5];ctx.stroke();}
    star(a,b,9,m.dot,m.halo);
    label(tt.n,a,b-(selfm?22:14),m.ink,m.halo);const nn=nearName(cur.best);if(!selfm&&(Math.hypot(x-a,y-b)>45||y>b+20))label(nn.name,x,y+18,m.ink,m.halo);}
}
function star(x,y,r,f,s){ctx.beginPath();for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,rr=i%2?r*.45:r;ctx.lineTo(x+rr*Math.cos(a),y+rr*Math.sin(a));}ctx.closePath();ctx.fillStyle=f;ctx.fill();ctx.lineWidth=1.5;ctx.strokeStyle=s;ctx.stroke();}
function label(t,x,y,f,s){ctx.font="700 13px "+css("--font-body");ctx.textAlign="center";ctx.textBaseline="middle";ctx.lineWidth=4;ctx.strokeStyle=s;ctx.lineJoin="round";ctx.strokeText(t,x,y);ctx.fillStyle=f;ctx.fillText(t,x,y);}
// ---------- panel
function tropNote(s){const t=D.targets[cur.t];if(s<2||Math.abs(t.lat)>=30)return "";
  return `<p class="small tropnote"><strong>Why no ${s>=4?"":"close "}match?</strong> Places that are already among the warmest on Earth have nowhere warmer to compare with, and their climates vary little from year to year, so warming stands out sharply. <a href="methods.html#tropics">More on this</a></p>`;}
function quality(s){if(s<1)return["Strong match","q-good"];if(s<2)return["Reasonable match","q-fair"];if(s<4)return["Partial match","q-partial"];return["No real match","q-novel"];}
function fT(c){return S.metric?c.toFixed(1)+"°":(c*9/5+32).toFixed(0)+"°";}
function fdT(c){const v=S.metric?c:c*9/5;return(v>=0?"+":"")+v.toFixed(1)+"°";}
function fP(mm){return S.metric?Math.round(mm)+"":(mm/25.4).toFixed(1);}
function esc(s){return s.replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));}
function diffs(c){const t=cur.t,q=cur.ev;const out=[];
  for(const i of MI){const x=pool[i*NP+c];const z=(x-q[i])/sd[t*NV+i];out.push({i,z,d:x-q[i]});}
  out.sort((a,b)=>Math.abs(b.z)-Math.abs(a.z));
  const nm=measNames(D.targets[t].lat);
  const txt=out.filter(o=>Math.abs(o.z)>=0.7).slice(0,2).map(o=>{if(!isP(o.i)){const v=Math.abs(S.metric?o.d:o.d*9/5);return `${nm[o.i]} ${v.toFixed(v<1?1:0)}° ${o.i>=12?(o.d>0?"more humid":"less humid"):(o.d>0?"warmer":"cooler")}`;}
    const pct=Math.round((Math.exp(o.d)-1)*100);return `${nm[o.i]} ${Math.abs(pct)}% ${pct>0?"wetter":"drier"}`;});
  return txt.length?"differs most in "+txt.join(", "):`close on all ${K} measures`;}
// The date/scenario controls and the caveat sit between the answer and "See the details" once a place is shown (the same
// order as the Organisms page). They are real nodes with their own listeners, so they are parked back in #ctlhome before
// the result is redrawn and moved in again afterwards.
const MOVABLE=["ctlbar","ssp-desc","pcaveat"];
function parkControls(){const home=document.getElementById("ctlhome");if(home)for(const id of MOVABLE){const n=document.getElementById(id);if(n&&n.parentNode!==home)home.appendChild(n);}}
function placeControls(el){const dg=el.querySelector("details.dig");if(dg)for(const id of MOVABLE){const n=document.getElementById(id);if(n)el.insertBefore(n,dg);}}
function panel(){
  parkControls();
  const el=document.getElementById("result");
  if(!cur){el.innerHTML=`<p class="muted small">Or tap any dot on the map. Each arrow runs from a place to where its future climate can be found today.</p>`;return;}
  const tt=D.targets[cur.t],c=cur.best,bs=cur.sig[c];const [ql,qc]=quality(bs);
  const km=hav(tt.lat,tt.lon,plat[c],plon[c]),br=compass(bearing(tt.lat,tt.lon,plat[c],plon[c]));
  const nn=nearName(c),city=cityName(c);
  const ensN=ensModels().length;
  const agree=cur.models.filter(m=>hav(plat[m.c],plon[m.c],plat[c],plon[c])<500).length;
  const oc=cur.other.c,od=oc>=0?hav(plat[oc],plon[oc],plat[c],plon[c]):0;
  const where=nn.km<12?esc(nn.name):`${Math.round(kmU(nn.km))} ${distU()} from ${esc(nn.name)}`,whereP=nn.km<12?esc(nn.name):`the area ${where}`;
  const selfMatch=km<60,noMatch=bs>=4||(selfMatch&&bs>=2),partial=!noMatch&&bs>=2;
  const dirTxt=`${Math.round(kmU(km))} ${distU()} ${br}`;
  let h=`<h2>${esc(tt.n)}</h2>`,confH="";
  if(noMatch){
    h+=`<p class="answer"><strong>${PI?"No place on Earth":"No place in North America"} has this climate today.</strong> `+(selfMatch
      ?`In ${WHEN()}, its climate is ${cur.own.toFixed(1)}σ from its own present climate, and nowhere else ${PI?"in the world":"on the continent"} comes closer.</p>`
      :`The closest partial match${UNDER()} is ${where}, ${dirTxt}.</p>`);
    if(cur.glob&&cur.glob.s<2){const g0=cur.glob.sites[0];h+=`<p class="answer">Worldwide, the closest match today is <strong>${gname(g0)}</strong> (${g0[2].toFixed(2)}σ).</p>`;}
    h+=`<span class="badge q-novel">No match, ${bs.toFixed(1)}σ</span>`+tropNote(bs);
  }else{
    h+=partial?`<p class="answer">In ${WHEN()}, only a partial match exists today. The closest is <strong>${where}</strong>, ${dirTxt}.</p>`
      :selfMatch?`<p class="answer">In ${WHEN()}, <strong>no place today is a closer match than ${esc(tt.n)} itself.</strong> It will warm, but its weather already varies so much from year to year that the projected change is small by comparison.</p>`
      :`<div class="twin" style="--q:${RAMP[Math.max(0,Math.min(RAMP.length-1,BOUNDS.findIndex((b,i)=>bs<BOUNDS[i+1])))]}"><p class="tw-lead">${WHENP()}, ${esc(tt.n)}'s climate is projected to be most like today's climate ${nn.km<12?"in":"near"}</p><p class="tw-name">${esc(nn.name)}</p><p class="tw-tail">${dirTxt}${nn.km<12?"":` (${Math.round(kmU(nn.km))} ${distU()} from the town)`}</p></div>`;
    h+=`<p class="tw-q"><span class="badge ${qc}" title="σ (sigma): difference in units of normal year-to-year swings; under 1σ is as alike as two ordinary years">${ql}</span> <button type="button" class="linkbtn small muted" data-sig title="What does σ mean?">${bs.toFixed(2)}σ, what's that?</button></p>`+tropNote(bs);
    const af=agree/ensN,mAgree=oc<0||od<500;
    let lvl=(af>=0.6&&mAgree)?"high":(af<0.4||(!mAgree&&af<0.6))?"low":"medium";
    /* BEGIN baseline-agreement: independent datasets (ERA5 on all measures, CHIRPS on precipitation, CHELSA on temperature and precipitation)
       are compared with the place's present climate; the worst one decides, and a poor agreement lowers the badge one level */
    const e5t=D.era5_thr||[2,3.5];
    let e5=-1,e5n="",e5all=[],e5vals=[];
    const corro=(D.agr_combine||"worst")==="corroborated";
    if(AGN){for(let q=0;q<AGN;q++){const v=agrSig[cur.t*AGN+q];if(v>=0){e5all.push(D.agr_src[q]);e5vals.push([v,D.agr_src[q]]);if(v>e5){e5=v;e5n=D.agr_src[q];}}}}
    else if(era5Sig[cur.t]>=0){e5=era5Sig[cur.t];e5n="ERA5";e5all=["ERA5"];e5vals=[[e5,"ERA5"]];}
    if(corro){ /* two independent datasets must both disagree: the second-largest disagreement decides, and one source alone says nothing */
      e5vals.sort((a,b)=>b[0]-a[0]);
      if(e5vals.length>=2){e5=e5vals[1][0];e5n=e5vals[0][1]+" and "+e5vals[1][1];}else{e5=-1;e5n="";}
    }
    const e5what=corro?"":(()=>{const q=AGN?D.agr_src.indexOf(e5n):-1,c=q>=0&&D.agr_cols?D.agr_cols[q].length:16;return c>=16?"":c>=12?" (temperature and precipitation)":" (precipitation only)";})();
    const e5poor=e5>e5t[1];
    const lvl0=lvl;if(e5poor)lvl=lvl==="high"?"medium":"low";
    const e5line=e5<0?"":e5poor?`<br>${e5n}${e5what}, ${corro?"independent datasets, both describe":"an independent dataset, describes"} this place's present climate quite differently (${e5.toFixed(1)}σ)${lvl!==lvl0?", so confidence is lowered one level":""}.`
      :e5>e5t[0]?`<br>${e5n}${e5what}, ${corro?"independent datasets, both differ":"an independent dataset, differs"} somewhat on this place's present climate (${e5.toFixed(1)}σ).`
      :corro&&e5vals[0][0]>e5t[0]?`<br>${e5vals[1][1]}, an independent dataset, agrees on this place's present climate.`
      :e5all.length>1?`<br>Independent datasets (${e5all.join(", ")}) agree on this place's present climate.`:`<br>${e5n}, an independent dataset, agrees on this place's present climate.`;
    /* END baseline-agreement */
    let why=`${agree} of ${ensN} models point to this area`;
    why+=mAgree?(lvl==="high"?", and a second statistical method agrees.":". A second statistical method agrees."):`. A second statistical method picks ${esc(describeCell(oc))}, ${Math.round(kmU(od))} ${distU()} away.`;
    if(lvl==="low")why+=" Treat the arrow as one of several plausible answers, and see the other matches below.";
    confH=`<section class="conf"><h3>Confidence: ${lvl}</h3><p>${why}${e5line}</p><p class="small">Period and scenario: ${WHEN()}.</p></section>`;
  }
  const iNex=h.length;h+=nexHTML(tt);
  const iFacts=h.length;h+=`<details class="more" data-k="facts"${op("facts")}><summary>More about this result</summary><dl class="facts">
  <dt>Change from its own 1991–2020 climate</dt><dd>${cur.own.toFixed(1)}σ</dd>
  <dt>Land area within 2σ (outlined)</dt><dd>${cur.area>=500?Math.round(cur.area*(S.metric?1:0.386102)/1000).toLocaleString()+"k "+(S.metric?"km²":"mi²"):"none"}</dd>
  <dt>Models agreeing within 500 km</dt><dd>${agree} of ${ensN}</dd>
  <dt>Largest city nearby</dt><dd>${esc(city.name)}, ${Math.round(kmU(city.km))} ${distU()}</dd></dl></details>`;
  const iWorld=h.length;if(cur.glob){const g=cur.glob;
    h+=`<section class="world"><h3>Closest matches worldwide</h3><p class="small">Outside the US, Canada and Mexico, at least 300 km apart. Tap one to see it on the map.</p><ol class="sites">`;
    g.sites.forEach((q,i)=>{h+=`<li${S.gsel===i?' style="font-weight:700"':''}><button class="linkbtn" data-g="${i}">${esc(gname(q))}</button> <span class="muted">${q[2].toFixed(2)}σ</span></li>`;});
    h+=`</ol><p class="small">${g.a} of ${g.n} models put their own best worldwide match within 1,000 km of the first site.${g.s>=4?" Even the best worldwide match is poor, so this future climate may be new to the planet.":""} Worldwide comparisons use TerraClimate, a coarser global dataset, for both places.</p>${S.gsel>=0?`<button class="linkbtn small" id="backhome">Back to ${esc(tt.n)}</button>`:""}</section>`;}
  const iSites=h.length;if(cur.sites.length>1){const li=(s,i)=>`<li${S.cmp===i?' aria-current="true"':''}><button class="linkbtn" data-site="${i}">${esc(describeCell(s).replace(/^near /,""))}</button> <span class="muted">${cur.sig[s].toFixed(2)}σ; ${diffs(s)}</span></li>`;
    const n=cur.sites.length-1,k="sites";if(S.cmp>0)OPEN.add(k);
    h+=`<ol class="sites" start="1">${li(cur.sites[0],0)}</ol><details class="moresites" data-k="${k}"${op(k)}><summary>${n} more good match${n>1?"es":""}, at least ${Math.round(kmU(POOLS[PI].sep))} ${distU()} apart</summary><ol class="sites" start="2">${cur.sites.slice(1).map((s,i)=>li(s,i+1)).join("")}</ol><p class="small">Matches under 1σ are about equally good. Tap one to compare it below.</p></details>`;}
  // climate comparison
  const cc=cur.sites[S.cmp]??c;const now=toRaw(baseVec(cur.t)),fu=toRaw(cur.ev);let an=[];for(let i=0;i<NV;i++)an.push(poolRaw[i*NP+cc]);
  const Pf=POOLS[PI],eiF=S.ens==="tcr_likely"?1:0,fo=((cur.t*2+S.per)*4+S.ssp)*2+eiF,gfo=(cur.t*NG+S.gi)*2+eiF;
  let feat=HAS10&&Pf.kg?{now:[kgNow[cur.t],zoneNow[cur.t],ffpNow[cur.t]],fut:gwlOn()?[gKg[gfo],gZone[gfo],gFfp[gfo]]:[kgFut[fo],zoneFut[fo],ffpFut[fo]],an:[Pf.kg[cc],Pf.zone[cc],Pf.ffp[cc]]}:null;
  let mname=describeCell(cc),mlab=S.cmp?"Match "+(S.cmp+1):"Best match";
  if(S.gsel>=0&&cur.glob){const q=cur.glob.sites[S.gsel];an=q[6];mname=gname(q);mlab="Worldwide match "+(S.gsel+1);if(feat)feat.an=q.length>9?[q[7],q[8],q[9]]:null;}
  const iCmp=h.length;h+=compareHTML(tt.n,tt.lat,now,fu,an,mlab,mname,feat,tt);
  const iModels=h.length;
  // per-model list
  h+=`<details><summary>Each model's best match (${ensN})</summary><div class="tablewrap"><table><thead><tr><th>Model</th><th>Summer highs</th><th>Match</th><th>σ</th></tr></thead><tbody>`;
  const ms=cur.models.slice().sort((a,b)=>a.s-b.s);
  for(const m of ms){const v=toRaw(futVec(cur.t,S.ssp,m.mi));h+=`<tr><td>${esc(D.models[m.mi])}</td><td>${fdT(v[2]-now[2])}</td><td style="text-align:left;padding-left:8px">${esc(describeCell(m.c).replace(/^near /,""))}</td><td>${m.s.toFixed(1)}</td></tr>`;}
  h+=`</tbody></table></div></details>`;
  h+=`<p class="small">Year-to-year variability from ${tt.icv}; ${cur.k} of ${K} components used.${PI?" Present climate from TerraClimate; matches use 0.5° cells (about 55 km).":""}</p>`;
  { const seg=(a,b)=>h.slice(a,b),hero=seg(0,iNex),nex=seg(iNex,iFacts),facts=seg(iFacts,iWorld),world=seg(iWorld,iSites),sites=seg(iSites,iCmp),cmp=seg(iCmp,iModels),rest=seg(iModels);
    const other=sites?`<section class="others"><h3>Other good matches</h3>${sites}</section>`:"";
    h=hero+`<details class="dig" data-k="dig"${op("dig")}><summary>See the details</summary><div class="dig-in">${cmp}${nex}${confH}${other}${world}${facts}${rest}</div></details>`; }
  el.innerHTML=h;placeControls(el);
  el.querySelectorAll("[data-g]").forEach(b=>b.addEventListener("click",()=>{S.gsel=+b.dataset.g;const q=cur.glob.sites[S.gsel];panel();draw();map.flyTo({center:[q[1],q[0]],zoom:4.2,duration:RM?0:1400});}));
  {const bh=el.querySelector("#backhome");if(bh)bh.addEventListener("click",()=>{S.gsel=-1;panel();draw();focusOn();});}
  el.querySelectorAll("details[data-k]").forEach(d=>d.addEventListener("toggle",()=>{d.open?OPEN.add(d.dataset.k):OPEN.delete(d.dataset.k);}));
  el.querySelectorAll("[data-site]").forEach(b=>b.addEventListener("click",()=>{S.gsel=-1;S.cmp=+b.dataset.site;const [x,y]=cellXY(cur.sites[S.cmp]);panel();draw();centerOn(x,y);}));
}
/* interactive figures (see "BEGIN figures"): one set of delegated listeners on the results pane */
(function(){const el=document.getElementById("result");if(!el)return;
  const att=f=>f.dataset.view==="chg"?"data-c":"data-a",
    ins=f=>f.querySelector(".exc:not([hidden]) .insp")||f.querySelector(".insp"),
    base=f=>{const e=f.querySelector(".exc:not([hidden])");return e?e.dataset.def:f.querySelector(".insp").getAttribute(f.dataset.view==="chg"?"data-dc":"data-da");},
    show=(f,t)=>{const i=ins(f);if(i)i.textContent=t;},
    scope=r=>r.closest(".exc")||r.closest(".fig"),
    sync=f=>{const s=(f.querySelector(".exc:not([hidden])")||f).querySelector(".crow.sel");show(f,s?s.getAttribute(att(f)):base(f));};
  el.addEventListener("click",e=>{
    if(e.target.closest("#xall")){const b=e.target.closest("#xall"),ds=[...el.querySelectorAll("details.topic")],open=ds.some(d=>!d.open);ds.forEach(d=>{d.open=open;});b.textContent=open?"Collapse all":"Expand all";return;}
    const v=e.target.closest("button[data-view]");
    if(v){const f=v.closest(".fig");VIEW[v.dataset.view]=v.dataset.v;f.dataset.view=v.dataset.v;f.querySelectorAll(".vt button").forEach(x=>x.setAttribute("aria-pressed",String(x===v)));sync(f);return;}
    const x=e.target.closest("[data-ex]");
    if(x){const f=x.closest(".fig");EXSEL=x.dataset.ex;f.querySelectorAll("[data-ex]").forEach(b=>b.setAttribute("aria-pressed",String(b===x)));f.querySelectorAll(".exc").forEach(c=>{c.hidden=c.dataset.id!==EXSEL;});
      const cp=f.querySelector(":scope > .cap");if(cp){const nm=x.textContent;cp.innerHTML=cp.innerHTML.replace(/^[^,]*,/,esc(nm)+",");}sync(f);return;}
    const r=e.target.closest(".fig .crow");
    if(r){const f=r.closest(".fig"),sc=scope(r),on=r.classList.contains("sel");sc.querySelectorAll(".crow.sel").forEach(y=>y.classList.remove("sel"));
      if(!on)sc.querySelectorAll(`.crow[data-i="${r.dataset.i}"]`).forEach(y=>y.classList.add("sel"));sync(f);}
  });
  const over=e=>{const r=e.target.closest&&e.target.closest(".fig .crow");if(r)show(r.closest(".fig"),r.getAttribute(att(r.closest(".fig"))));};
  const out=e=>{const f=e.target.closest&&e.target.closest(".fig");if(f&&!f.contains(e.relatedTarget))sync(f);};
  el.addEventListener("mouseover",over);el.addEventListener("focusin",over);el.addEventListener("mouseout",out);el.addEventListener("focusout",out);
  el.addEventListener("keydown",e=>{if((e.key==="Enter"||e.key===" ")&&e.target.classList&&e.target.classList.contains("crow")){e.preventDefault();e.target.click();}});
})();
// Here now / here in the future / the match: summary, stat blocks, seasonal range bars and precipitation bars.
function comfort(td){const f=td*9/5+32;return f<50?"dry":f<60?"comfortable":f<65?"humid":f<70?"muggy":"oppressive";}
/* BEGIN figures: interactive charts for the data pane. Every figure holds two views ("Values" and "Change") rendered together;
   the toggle only flips data-view, so nothing is recomputed. Rows are focusable: hover, focus or a tap shows that row's numbers in the
   inspector line under the chart, and a tap pins it. */
const VIEW={temp:"abs",hum:"abs",ppt:"abs"};let EXSEL=null;
const esa=s=>esc(String(s)).replace(/\s+/g," ");
const sg1=(v,u)=>(v>=0?"+":"−")+Math.abs(v).toFixed(1)+u;
function figHead(k){return `<div class="figbar"><div class="vt" role="group" aria-label="Chart view">${[["abs","Values"],["chg","Change"]].map(([v,l])=>`<button type="button" data-view="${k}" data-v="${v}" aria-pressed="${VIEW[k]===v}">${l}</button>`).join("")}</div></div>`;}
function chgChart(rows,fmt){let lo=0,hi=0;for(const r of rows)for(const v of[r.f,r.m]){lo=Math.min(lo,v);hi=Math.max(hi,v);}
  const sp=(hi-lo)||1,pl=lo<0?sp*0.3:0,pr=hi>0?sp*0.3:0,t0=lo-pl,T=sp+pl+pr,Z=(-t0/T*100).toFixed(2);   /* room beside the bars for their labels; the zero line sits where zero falls */
  const bar=(c,v,top)=>{const w=(Math.abs(v)/T*100).toFixed(2);return `<div class="bar ${c}" style="top:${top}px;left:${v>=0?Z:(Z-w).toFixed(2)}%;width:${w}%"><b class="${v>=0?"hi":"lo"}">${fmt(v)}</b></div>`;};
  return `<div class="chart v-chg"><i class="gl zero" style="left:calc(var(--lw) + (100% - var(--lw))*${Z/100})"></i>`+rows.map(r=>`<div class="crow" tabindex="0" data-i="${r.i}" data-a="${esa(r.a)}" data-c="${esa(r.c)}"><div class="lab">${r.lab}</div><div class="trk">${bar("s-fut",r.f,8)}${bar("s-mat",r.m,20)}</div></div>`).join("")+`</div>`;}
/* o: sum(v,q) the season's value, bar(c,j,v,q) one bar in the Values view, chg(a,b) the change from b to a, cfmt(x) its label,
   txtA(q) / txtC(q,f,m) the inspector texts, defA / defC the texts with nothing selected, grid / axis extras, cap / capC captions */
function seasonFig(k,SN,S3,o){let a=`<div class="chart v-abs">${o.grid||""}`;const rc=[];
  for(let q=0;q<4;q++){const x=S3.map(e=>o.sum(e[3],q)),f=o.chg(x[1],x[0]),m=o.chg(x[2],x[0]),A=o.txtA(q),Cx=o.txtC(q,f,m);
    a+=`<div class="crow" tabindex="0" data-i="${q}" data-a="${esa(A)}" data-c="${esa(Cx)}"><div class="lab">${SN[q]}</div><div class="trk">${S3.map(([c, , ,v],j)=>o.bar(c,j,v,q)).join("")}</div></div>`;
    rc.push({lab:SN[q],f,m,i:q,a:A,c:Cx});}
  a+=`${o.axis||""}</div>`;
  return `<div class="fig" data-fig="${k}" data-view="${VIEW[k]}">${figHead(k)}${a}${chgChart(rc,o.cfmt)}<div class="insp" aria-live="polite" data-da="${esa(o.defA)}" data-dc="${esa(o.defC)}">${esc(VIEW[k]==="chg"?o.defC:o.defA)}</div><p class="cap v-abs">${o.cap}</p><p class="cap v-chg">${o.capC}</p></div>`;}
/* END figures */
function humidHTML(SN,S3,topic,C,TU,M){const mx=v=>Math.max(v[12],v[13],v[14],v[15]),deg=v=>Math.round(C(v))+"°";
  let h=topic("hum","Humidity",`dewpoint ${TU}, muggiest season`,S3.map((x,i)=>{const d=C(mx(x[3]))-C(mx(S3[0][3]));return `${deg(mx(x[3]))}<small>${i&&Math.abs(d)>=0.5?sg1(d,"°"):comfort(mx(x[3]))}</small>`;}));
  let lo=Infinity,hi=-Infinity;for(const[, , ,v]of S3)for(let q=0;q<4;q++){lo=Math.min(lo,C(v[12+q]));hi=Math.max(hi,C(v[12+q]));}
  const z0=Math.min(lo,M?-5:25)-(M?2:4),z1=hi+(hi-z0)*0.12,X=v=>((C(v)-z0)/(z1-z0)*100).toFixed(2),dC=v=>M?v:v*9/5;
  const yr=S3.map(([, , ,v])=>(v[12]+v[13]+v[14]+v[15])/4);
  h+=seasonFig("hum",SN,S3,{sum:(v,q)=>v[12+q],chg:(a,b)=>dC(a-b),cfmt:x=>sg1(x,"°"),
    bar:(c,j,v,q)=>`<div class="bar ${c}" style="top:${2+j*12}px;left:0;width:${X(v[12+q])}%"><b class="hi">${deg(v[12+q])}</b></div>`,
    txtA:q=>`${SN[q]} dewpoint: ${deg(S3[0][3][12+q])} now, ${deg(S3[1][3][12+q])} ahead, ${deg(S3[2][3][12+q])} at the match.`,
    txtC:(q,f,m)=>`${SN[q]} dewpoint, change from here today: ${sg1(f,"°")} ahead, ${sg1(m,"°")} at the match.`,
    defA:`Muggiest season ${deg(mx(S3[0][3]))} now, ${deg(mx(S3[1][3]))} ahead, ${deg(mx(S3[2][3]))} at the match. Hover or tap a season.`,
    defC:`Yearly dewpoint ${sg1(dC(yr[1]-yr[0]),"°")} ahead and ${sg1(dC(yr[2]-yr[0]),"°")} at the match, compared with here today. Hover or tap a season.`,
    cap:`Dewpoint tracks the moisture in the air. Above about ${M?"18°C":"65°F"} most people find it muggy. ${K>12?"Matches are chosen on Dec–Feb and Jun–Aug dewpoint along with temperature and precipitation.":""}`,
    capC:`Change in each season's dewpoint compared with here today (1991–2020). Dark: here ahead. Red: the match place today.`});
  return h+`</div></details>`;}
function zoneTxt(z){return z?`${Math.floor(z/2)}${z%2?"b":"a"}`:"–";}
function featHTML(f,S3,topic){const cols=[f.now,f.fut,f.an];
  const code=i=>D.kg&&i<D.kg.length?`<abbr title="${esc(D.kg_name[i])}">${D.kg[i]}</abbr>`:"–",name=i=>D.kg&&i<D.kg.length?esc(D.kg_name[i]):"–";
  const lab=[["s-now","Here now"],["s-fut",`Here ${PL()}`],["s-mat","Match"]];
  const jny=inner=>`<div class="jny">${inner.join('<span class="ja" aria-hidden="true">→</span>')}</div>`;
  let h=topic("kg","Climate type","Köppen–Geiger",cols.map(c=>c?code(c[0]):"–"));
  h+=jny(lab.map(([k,l],j)=>`<div class="jc ${k}"><span class="jl">${l}</span><span class="jv">${cols[j]?code(cols[j][0]):"–"}</span><span class="jn">${cols[j]?name(cols[j][0]):""}</span></div>`));
  h+=`<p class="cap">${f.now[0]!==f.fut[0]&&D.kg&&f.now[0]<D.kg.length&&f.fut[0]<D.kg.length?`The climate type shifts from <strong>${D.kg[f.now[0]]}</strong> to <strong>${D.kg[f.fut[0]]}</strong>. `:"The climate type stays the same. "}Köppen–Geiger climate types, computed from monthly averages with the rules of Beck et al. (2018).</p></div></details>`;
  h+=topic("zone","Hardiness zone","estimated",cols.map(c=>c?zoneTxt(c[1]):"–"));
  h+=jny(lab.map(([k,l],j)=>{const c=cols[j],d=c?c[2]:0;return `<div class="jc ${k}"><span class="jl">${l}</span><span class="jv">${c?zoneTxt(c[1]):"–"}</span><span class="gs" role="img" aria-label="${c?(d>=365?"growing season all year":`growing season about ${d} days`):"no data"}"><i style="width:${Math.min(100,d/365*100).toFixed(1)}%"></i></span><span class="jn">${c?(d>=365?"all year":`~${d} days`):""}</span></div>`;}));
  h+=`<p class="cap">The bar is the growing season: the days between the last spring and first fall frost. Hardiness zone and growing season are estimated from monthly averages. They are not the official USDA Plant Hardiness Zone Map. <a href="methods.html#features">How these are estimated</a>.</p></div></details>`;
  return h;}
function recentHTML(place,now){const t=cur.t;if(!HAS10||!recSig[t])return "";const M=S.metric,y=D.recent_years;
  let a=0;for(let i=0;i<8;i++)a+=recentA[t*NV+i]/100;a/=8;if(!(Math.abs(a)<5))return "";   /* a decade's change is never 5 °C: anything larger is a data error, so say nothing */
  const dv=M?a:a*9/5;
  const f50=toRaw(ensVec(t,1,S.ens,0));let p=0;for(let i=0;i<8;i++)p+=(f50[i]-now[i]);p/=8;
  const share=p>0.2&&a>0?Math.round(a/p*100):null;
  return `<p class="recent"><strong>Already happening:</strong> ${y[0]}–${y[1]} averaged ${Math.abs(dv).toFixed(1)}°${M?"C":"F"} ${a>=0?"warmer":"cooler"} here than 1991–2020${share!==null&&share<=150?`, about ${share}% of the warming projected by around 2050 with middle emissions`:""}.</p>`;}
function seaHTML(sl){const M=S.metric,sc=D.ssps[S.ssp],v=sl.v&&sl.v[sc];if(!v||!v["2050"]||!v["2100"]||[...v["2050"],...v["2100"]].some(x=>typeof x!=="number"))return "";const n=x=>M?Math.abs(x).toFixed(2):(Math.abs(x)*3.281).toFixed(1),un=M?" m":" ft";
  const rng=a=>a[0]>=0?`likely ${n(a[0])}–${n(a[2])}${un}`:a[2]<=0?`likely ${n(a[2])}–${n(a[0])}${un}`:`likely between a ${n(a[0])}${un} fall and a ${n(a[2])}${un} rise`;
  const dir=a=>a[1]>=0?"rise":"fall",a5=v["2050"],a1=v["2100"];
  const r=(a,verb)=>`${verb?dir(a)+" ":""}${n(a[1])}${un} (${rng(a)})`;
  return `<p class="slr"><strong>Sea level:</strong> projected to ${r(a5,true)} by 2050 and ${r(a1,dir(a1)!==dir(a5))} by 2100 with ${sspName(sc).toLowerCase()} emissions, relative to 1995–2014, including local land motion (IPCC AR6, ${sl.km<3?"projection for a tide gauge here":`nearest projection site ${Math.round(kmU(sl.km))} ${distU()} away`}).</p>`;}
/* BEGIN nexcheck (nexcheck.json): one line, only where the projection is highly sensitive to model resolution (see methods) */
let NEXC;   // undefined: not requested; null: loading or unavailable; object: loaded
function nexLoad(){NEXC=null;fetch("data/nexcheck.json?v="+DATA_VERSION).then(r=>r.ok?r.json():null).then(j=>{if(j&&j.places){NEXC=j;if(typeof cur!=="undefined"&&cur)panel();}}).catch(()=>{});}
function nexHTML(tt){
  if(NEXC===undefined){nexLoad();return"";}
  const q=NEXC&&NEXC.places[tt.lat.toFixed(4)+","+tt.lon.toFixed(4)];
  const NM={nex:"NASA NEX-GDDP",wc:"WorldClim",aw:"AdaptWest",cmip6:"the coarse model grids"},by=q&&q.flagged_by&&q.flagged_by.length?" ("+q.flagged_by.map(x=>NM[x]||x).join(", ")+")":"";
  return q&&q.gcm_res_sensitivity==="high"?`<p class="small muted">Sensitive to model resolution: climate data at another resolution${by} give a noticeably different future here, so treat this result with extra caution. <a href="methods.html#resolution">Why</a></p>`:"";}
/* END nexcheck */
/* BEGIN extreme-days (extremes.json): loaded lazily on the first place shown; the block is omitted while it loads
   or when the file / the place is missing. Source: NASA NEX-GDDP-CMIP6, the scenarios listed in the file (see methods). */
let EXTTAB="";let EXT;   // undefined: not requested yet; null: loading or unavailable; object: loaded
function extLoad(){EXT=null;fetch("data/extremes.json?v="+DATA_VERSION).then(r=>r.ok?r.json():null).then(j=>{if(j&&j.places&&j.indices){EXT=j;if(typeof cur!=="undefined"&&cur)panel();}}).catch(()=>{});}
function extHTML(tt,topic,S3,M){
  if(!tt)return"";
  if(EXT===undefined){extLoad();return"";}
  if(!EXT)return"";
  const P=EXT.places[tt.lat.toFixed(4)+","+tt.lon.toFixed(4)],pk=EXT.periods[S.per];
  if(!P||!P.f||!P.f[pk])return `<p class="ext-none">Extreme-day counts are not available for this place (the daily-data grid has no land cell here).</p>`;
  const want=D.ssps[S.ssp],ids=EXT.scenarios,order=["ssp126","ssp245","ssp370","ssp585"];
  let sid=ids.find(i=>EXT.labels[i]===want),near=false;
  if(!sid){near=true;sid=ids.slice().sort((a,b)=>Math.abs(order.indexOf(a)-S.ssp)-Math.abs(order.indexOf(b)-S.ssp)||order.indexOf(b)-order.indexOf(a))[0];}
  const avail=ids.map(i=>EXT.labels[i]).join(" and "),slab=EXT.labels[sid];
  const num=(v,k)=>v==null?"–":(k==="rx1"?(M?Math.round(v):(v/25.4).toFixed(1)):Math.round(v)).toLocaleString();
  const cell=(a,k)=>a[0]==null?"–":`${num(a[0],k)}<br><small>${num(a[1],k)}–${num(a[2],k)}</small>`;
  const rows=EXT.indices.map((ix,i)=>{const now=[P.b[i],P.br[i][0],P.br[i][1]],c5=P.f[EXT.periods[0]][sid][i],c1=P.f[EXT.periods[EXT.periods.length-1]][sid][i];return{ix,i,now,c5,c1};})
    .filter(r=>[r.now,r.c5,r.c1].some(a=>a[0]!=null&&a[0]>=0.5));
  if(!rows.length)return"";
  const fut=r=>P.f[pk][sid][r.i];
  const head=rows.find(r=>r.ix.id==="tx35"&&(r.now[0]>=1||fut(r)[0]>=1))||rows.find(r=>r.ix.id==="tx30"&&(r.now[0]>=1||fut(r)[0]>=1))||rows.find(r=>r.ix.id==="tr20")||rows.find(r=>r.ix.id==="fd")||rows[0];
  const unit=r=>r.ix.id==="rx1"?(M?"mm":"inches"):r.ix.unit;
  const short=id=>({tx35:"Days over 35 °C (95 °F)",tx30:"Days over 30 °C (86 °F)",tr20:"Tropical nights (low 20 °C+)",fd:"Frost days (low below 0 °C)",wb28:"Hot-humid days (wet-bulb 28 °C+)",cdd:"Longest dry spell",rx1:"Wettest day"})[id];
  const ncol=(v,k)=>num(v,k);
  const dlt=(a,b,k)=>{if(a==null||b==null)return"";const d=a-b;if(Math.abs(d)<0.5&&k!=="rx1")return"";return (d>=0?"+":"−")+num(Math.abs(d),k);};
  const fh=fut(head);
  let h=topic("ext","Extreme days",`${short(head.ix.id)}, per year`,[num(head.now[0],head.ix.id),num(fh[0],head.ix.id)+(dlt(fh[0],head.now[0],head.ix.id)?`<small>${dlt(fh[0],head.now[0],head.ix.id)}</small>`:""),"–"]);
  const sel=rows.some(r=>r.ix.id===EXSEL)?EXSEL:head.ix.id;
  h+=`<div class="fig exfig" data-fig="ext"><div class="exs" role="group" aria-label="Which extreme">${rows.map(r=>`<button type="button" data-ex="${r.ix.id}" aria-pressed="${r.ix.id===sel}">${short(r.ix.id).replace(/ \(.*\)/,"")}</button>`).join("")}</div>`;
  const per=[["Now","1991–2020",null,"s-now"],...EXT.periods.map((p,j)=>{const L=D.periods[j]?D.periods[j].label.replace(/^~/,""):p;return[L,L+" ("+p.replace("-","–")+")",p,"s-fut"];})];
  let ins="";
  for(const r of rows){
    const set=[[r.now,per[0]],...EXT.periods.map((p,j)=>[P.f[p][sid][r.i],per[j+1]])];
    let mx=0;for(const[a]of set)for(const v of a)if(v!=null)mx=Math.max(mx,v);mx=(mx||1)*1.3;
    const W=v=>(v/mx*100).toFixed(2),u=unit(r),id=r.ix.id;
    const txt=(a,pl)=>`${short(id)}, ${pl[1]}: ${num(a[0],id)} ${u} a year${a[1]!=null?` (models range ${num(a[1],id)}–${num(a[2],id)})`:""}${pl[2]!==null&&r.now[0]!=null?`, ${dlt(a[0],r.now[0],id)||"no change"} from now`:""}.`;
    const def=`${short(id)} per year: ${num(r.now[0],id)} now, ${EXT.periods.map((p,j)=>`${num(P.f[p][sid][r.i][0],id)} by ${per[j+1][0]}`).join(", ")}. Hover or tap a bar for the model range.`;
    ins+=`<div class="exc" data-id="${id}"${id===sel?"":" hidden"} data-def="${esa(def)}"><div class="chart">`;
    for(const[a,pl]of set){
      if(a[0]==null)continue;
      const hiE=Math.max(a[0],a[2]==null?0:a[2]);
      ins+=`<div class="crow" tabindex="0" data-i="${pl[1]}" data-a="${esa(txt(a,pl))}" data-c="${esa(txt(a,pl))}"><div class="lab">${pl[0]}</div><div class="trk ext1">${a[1]!=null?`<i class="exr ${pl[3]}" style="left:${W(a[1])}%;width:${Math.max(0.5,W(a[2])-W(a[1]))}%"></i>`:""}<i class="exb ${pl[3]}" style="width:${W(a[0])}%"></i><b class="exv" style="left:calc(${W(hiE)}% + 6px)">${num(a[0],id)}</b></div></div>`;
    }
    ins+=`</div><div class="insp" aria-live="polite">${esc(def)}</div></div>`;
  }
  h+=ins;
  h+=`<p class="cap">${short(rows.find(r=>r.ix.id===sel).ix.id)}, per year, under ${slab}. Now is 1991–2020; the future bars are 2041–2060 and 2081–2100. The bar is the median of ${EXT.n_models} climate models, and the pale band behind it is the range across models. Daily data from NASA NEX-GDDP-CMIP6 (25 km, bias-corrected)${near?`, available for ${avail} only, so ${slab} is shown for ${want}`:""}. Hot-humid days use an approximate wet-bulb temperature. <a href="methods.html#extremes">How this is calculated</a></p></div>`;
  let tb=`<p class="exh">Extreme days per year, ${slab}</p><div class="tablewrap"><table class="clim ext-tab"><thead><tr><th>Per year, ${slab}</th><th>Now</th>${EXT.periods.map(p=>`<th>~${p}</th>`).join("")}</tr></thead><tbody>`;
  for(const r of rows)tb+=`<tr><td>${short(r.ix.id)}<small> ${unit(r)}</small></td><td>${cell(r.now,r.ix.id)}</td>${EXT.periods.map(p=>`<td>${cell(P.f[p][sid][r.i],r.ix.id)}</td>`).join("")}</tr>`;
  EXTTAB=tb+`</tbody></table></div>`;   /* shown under "Exact values" rather than as one more expander */
  h+=`</div></details>`;
  return h;}
/* END extreme-days */
function compareHTML(place,lat,now,fu,an,mlab,mname,feat,tt){
  const SN=seasons(lat);
  const M=S.metric,TU=M?"°C":"°F",C=v=>M?v:v*9/5+32,dC=v=>M?v:v*9/5,P=mm=>M?mm:mm/25.4;
  const annT=v=>{let x=0;for(let i=0;i<8;i++)x+=v[i];return x/8;},annP=v=>v[8]+v[9]+v[10]+v[11];
  const deg=v=>Math.round(C(v))+"°",dd=x=>(M?Math.abs(x).toFixed(1):Math.round(Math.abs(x)))+"°",pv=mm=>M?Math.round(P(mm)).toLocaleString():P(mm).toFixed(1);
  const sgn=x=>(x>=0?"+":"−")+dd(x);
  const ta=v=>M?+C(annT(v)).toFixed(1):Math.round(C(annT(v))),tas=v=>(M?ta(v).toFixed(1):ta(v))+"°",tdel=(a,b)=>{const x=+(ta(a)-ta(b)).toFixed(1);return x===0?null:(x>0?"+":"−")+(M?Math.abs(x).toFixed(1):Math.abs(x))+"°";};
  const S3=[["s-now","Here now","1991–2020",now],["s-fut",`Here ${PL()}`,PER().years,fu],["s-mat",`${mlab} now`,"1991–2020",an]];
  const nm=measNames(lat);
  // plain-language summary
  const dT=ta(fu)-ta(now),pr=annP(fu)/annP(now)-1;
  let big=0;for(let i=1;i<8;i++)if(Math.abs(fu[i]-now[i])>Math.abs(fu[big]-now[big]))big=i;
  let sum=`${BY()} ${esc(place)} is ${M?Math.abs(dT).toFixed(1):Math.abs(dT)}°${M?"C":"F"} ${dT>=0?"warmer":"cooler"} on average, most in its ${nm[big]} (${sgn(dC(fu[big]-now[big]))}), and `+
    (Math.abs(pr)<0.03?"about as wet as today.":`${Math.round(Math.abs(pr)*100)}% ${pr>0?"wetter":"drier"} over the year.`);
  let wi=0;for(let i=1;i<8;i++)if(Math.abs(an[i]-fu[i])>Math.abs(an[wi]-fu[wi]))wi=i;
  const wd=dC(an[wi]-fu[wi]),pm=annP(an)/annP(fu)-1,ok=Math.abs(wd)<=(M?1.5:2.5);
  const selfCmp=!!(tt&&cur&&S.cmp===0&&S.gsel<0&&hav(tt.lat,tt.lon,plat[cur.best],plon[cur.best])<60);
  if(selfCmp){const ch=dC(fu[wi]-an[wi]);
    sum+=ok?` Its climate today is already within ${dd(Math.max(Math.abs(wd),M?0.5:1))} of that in every season.`
           :` Its weather already swings so much from year to year that this still counts as a close match, and no other place today comes closer.`;}
  else{
  sum+=ok?` Today the climate ${esc(mname)} is within ${dd(Math.max(Math.abs(wd),M?0.5:1))} of that in every season`
         :` Today the climate ${esc(mname)} ${S.cmp>0||S.gsel>=0?"is also close":"comes closest"}, though its ${nm[wi]} are ${dd(wd)} ${wd>0?"warmer":"cooler"}`;
  sum+=Math.abs(pm)<0.06?", with similar yearly precipitation.":`, with ${Math.round(Math.abs(pm)*100)}% ${pm>0?"more":"less"} precipitation.`;}
  let h=`<section class="cmp" aria-labelledby="cmp-h"><h3 id="cmp-h">How the climates compare</h3><p class="cmp-sum">${sum}</p>`;
  h+=recentHTML(place,now);if(tt&&tt.sl&&!gwlOn())h+=seaHTML(tt.sl);
  // temperature: stat blocks + range bars on one axis
  const topic=(k,t,sub,vals)=>`<details class="topic" data-k="t-${k}"${op("t-"+k)}><summary><span class="t">${t}<small>${sub}</small></span>${vals.map(v=>`<span class="v">${v}</span>`).join("")}</summary><div class="tb">`;
  h+=`<div class="glance-h"><span><button type="button" class="linkbtn xall" id="xall" aria-label="Expand or collapse every section below">Expand all</button></span>${S3.map(([k,l])=>`<span><i class="sw ${k}"></i>${k==="s-now"?"Now":k==="s-fut"?(gwlOn()?PL():PER().label):"Match"}</span>`).join("")}</div>`;
  const stat=(f,dl)=>`<div class="stats">${S3.map(([k,l,y,v],i)=>`<div class="st ${k}"><div class="k">${l}</div><div class="v">${f(v)}</div><div class="d">${dl(i,v,y)}</div></div>`).join("")}</div>`;
  h+=topic("temp","Temperature",`${TU}, yearly average`,S3.map((x,i)=>tas(x[3])+(i&&tdel(x[3],now)?`<small>${tdel(x[3],now)}</small>`:"")));
  let lo=Infinity,hi=-Infinity;for(const[, , ,v]of S3)for(let i=0;i<8;i++){lo=Math.min(lo,C(v[i]));hi=Math.max(hi,C(v[i]));}
  const span=Math.max(hi-lo,1),pad=0.15,d0=lo-span*pad/(1-2*pad),d1=hi+span*pad/(1-2*pad),X=v=>((C(v)-d0)/(d1-d0)*100).toFixed(2);
  const steps=M?[2,5,10,20]:[5,10,20,40];let step=steps[3];for(const st of steps)if(Math.floor(d1/st)-Math.ceil(d0/st)+1<=6){step=st;break;}
  const frz=M?0:32,gx=t=>((t-d0)/(d1-d0)*100).toFixed(2);
  let g="",ax="";const hasF=frz>d0&&frz<d1;for(let t=Math.ceil(d0/step)*step;t<=d1;t+=step){if(t===frz)continue;if(hasF&&Math.abs(gx(t)-gx(frz))<13){g+=`<i class="gl" style="left:calc(var(--lw) + (100% - var(--lw))*${gx(t)/100})"></i>`;continue;}g+=`<i class="gl" style="left:calc(var(--lw) + (100% - var(--lw))*${gx(t)/100})"></i>`;ax+=`<span style="left:${gx(t)}%">${t}°</span>`;}
  if(frz>d0&&frz<d1){g+=`<i class="gl frz" style="left:calc(var(--lw) + (100% - var(--lw))*${gx(frz)/100})"></i>`;ax+=`<span style="left:${gx(frz)}%">${frz}°</span>`;}
  const yT=S3.map(x=>annT(x[3]));
  h+=seasonFig("temp",SN,S3,{sum:(v,q)=>(v[q]+v[4+q])/2,chg:(a,b)=>dC(a-b),cfmt:x=>sg1(x,"°"),grid:g,axis:`<div class="axis">${ax}</div>`,
    bar:(c,j,v,q)=>{const a=X(v[4+q]),b=X(v[q]);return `<div class="bar ${c}" style="top:${2+j*12}px;left:${a}%;width:${(b-a).toFixed(2)}%"><b class="lo">${deg(v[4+q])}</b><b class="hi">${deg(v[q])}</b></div>`;},
    txtA:q=>`${SN[q]}: highs ${deg(now[q])} now, ${deg(fu[q])} ahead, ${deg(an[q])} at the match. Lows ${deg(now[4+q])}, ${deg(fu[4+q])}, ${deg(an[4+q])}.`,
    txtC:(q,f,m)=>`${SN[q]}, change from here today: ${sg1(f,"°")} ahead (highs ${sg1(dC(fu[q]-now[q]),"°")}, lows ${sg1(dC(fu[4+q]-now[4+q]),"°")}), ${sg1(m,"°")} at the match.`,
    defA:`Yearly average ${tas(now)} now, ${tas(fu)} ahead, ${tas(an)} at the match. Hover or tap a season.`,
    defC:`Yearly average ${sg1(dC(yT[1]-yT[0]),"°")} ahead and ${sg1(dC(yT[2]-yT[0]),"°")} at the match, compared with here today. Hover or tap a season.`,
    cap:`Each bar runs from the season's average daily low to its average daily high.${hasF?` The dashed line marks freezing (${frz}${TU}).`:""}`,
    capC:`Change in each season's average temperature (highs and lows combined) compared with here today (1991–2020). Dark: here ahead. Red: the match place today.`});
  h+=`</div></details>`;
  if(HAS10&&an.length>=16&&isFinite(an[12]))h+=humidHTML(SN,S3,topic,C,TU,M);
  // precipitation: stat blocks + bars from zero
  const PU=M?"mm":"inches";
  h+=topic("ppt","Precipitation",`${PU} a year`,S3.map((x,i)=>{const r=annP(x[3])/annP(now)-1;return pv(annP(x[3]))+(i&&Math.abs(r)>=0.005?`<small>${r>0?"+":"−"}${Math.round(Math.abs(r)*100)}%</small>`:"");}));
  let pmx=0;for(const[, , ,v]of S3)for(let q=0;q<4;q++)pmx=Math.max(pmx,v[8+q]);
  const PX=mm=>(mm/(pmx*1.25||1)*100).toFixed(2);
  const pc=(a,b)=>((a+1)/(b+1)-1)*100,sp=x=>(x>=0?"+":"−")+Math.abs(x).toFixed(0)+"%";
  h+=seasonFig("ppt",SN,S3,{sum:(v,q)=>v[8+q],chg:pc,cfmt:sp,
    bar:(c,j,v,q)=>`<div class="bar ${c}" style="top:${2+j*12}px;left:0;width:${PX(v[8+q])}%"><b class="hi">${pv(v[8+q])}</b></div>`,
    txtA:q=>`${SN[q]}: ${pv(now[8+q])} ${PU} now, ${pv(fu[8+q])} ahead, ${pv(an[8+q])} at the match.`,
    txtC:(q,f,m)=>`${SN[q]}, change from here today: ${sp(f)} ahead, ${sp(m)} at the match.`,
    defA:`${pv(annP(now))} ${PU} a year now, ${pv(annP(fu))} ahead, ${pv(annP(an))} at the match. Hover or tap a season.`,
    defC:`Yearly total ${sp(pc(annP(fu),annP(now)))} ahead and ${sp(pc(annP(an),annP(now)))} at the match, compared with here today. Hover or tap a season.`,
    cap:`Total precipitation in each season, rain and snow as water.`,
    capC:`Change in each season's precipitation compared with here today (1991–2020). Dark: here ahead. Red: the match place today.`});
  h+=`</div></details>`;
  EXTTAB="";h+=extHTML(tt,topic,S3,M);   // extreme-days block: see "BEGIN extreme-days" below
  if(feat)h+=featHTML(feat,S3,topic);
  // exact values, also the accessible version of the charts
  const cols=[now,fu,an];
  h+=`<p class="small fbline"><button type="button" class="linkbtn" data-fb="wrong">Something look off for this place? Tell me</button></p>`;
  h+=`<details class="exact" data-k="exact"${op("exact")}><summary>Exact values</summary><div class="tablewrap"><table class="clim ex"><thead><tr><th></th>${S3.map(([k,l])=>`<th><span class="sw ${k}"></span>${l.replace("Here ","").replace(" now","")}</th>`).join("")}</tr></thead><tbody>`;
  h+=`<tr class="grp"><th colspan="4">Temperature (${TU})</th></tr><tr class="tot"><td>Annual average</td>${cols.map(v=>`<td>${fT(annT(v))}</td>`).join("")}</tr>`;
  for(let q=0;q<4;q++)for(const[o,w]of[[0,"high"],[4,"low"]])h+=`<tr><td>${SN[q]} ${w}</td>${cols.map(v=>`<td>${fT(v[o+q])}</td>`).join("")}</tr>`;
  h+=`<tr class="grp"><th colspan="4">Precipitation (${PU})</th></tr><tr class="tot"><td>Annual total</td>${cols.map(v=>`<td>${fP(annP(v))}</td>`).join("")}</tr>`;
  for(let q=0;q<4;q++)h+=`<tr><td>${SN[q]}</td>${cols.map(v=>`<td>${fP(v[8+q])}</td>`).join("")}</tr>`;
  if(HAS10&&an.length>=16&&isFinite(an[12])){h+=`<tr class="grp"><th colspan="4">Dewpoint (${TU})</th></tr>`;for(let q=0;q<4;q++)h+=`<tr><td>${SN[q]}</td>${cols.map(v=>`<td>${fT(v[12+q])}</td>`).join("")}</tr>`;}
  h+=`</tbody></table></div>${EXTTAB}<p class="cap">Highs and lows are averages of daily values; precipitation is each season's total${HAS10?"; dewpoint is the season's average":""}.</p></details></section>`;
  return h;}
function glyph(kind,m){const W=26,H=14,y=7;const c=m||MC();const acc=c.acc,ink=c.ink,halo=c.halo;let g="";
  const arrowSvg=(col,dash,w)=>`<line x1="2" y1="${y}" x2="17" y2="${y}" stroke="${c.casing}" stroke-width="${w+1.6}" stroke-linecap="butt"${dash?' stroke-dasharray="3.2 2.6"':''}/><line x1="2" y1="${y}" x2="17" y2="${y}" stroke="${col}" stroke-width="${w}" stroke-linecap="butt"${dash?' stroke-dasharray="3.2 2.6"':''}/><path d="M24 ${y} L16 ${y-4.5} L16 ${y+4.5} Z" fill="${col}" stroke="${c.casing}" stroke-width=".8"/>`;
  if(kind==="dot")g=`<circle cx="13" cy="${y}" r="3.4" fill="${c.dot}" stroke="${c.rim}" stroke-width="1"/>`;
  else if(kind==="faint")g=`<circle cx="13" cy="${y}" r="2.6" fill="${c.dot}" opacity=".35"/>`;
  else if(kind==="arrow")g=arrowSvg(RAMP[1],false,1.8);
  else if(kind==="dashed")g=arrowSvg(RAMP[2],true,1.8);
  else if(kind==="ring")g=`<circle cx="13" cy="${y}" r="5.5" fill="none" stroke="${c.casing}" stroke-width="3.4"/><circle cx="13" cy="${y}" r="5.5" fill="none" stroke="${RAMP[5]}" stroke-width="2"/>`;
  else if(kind==="star"){let d="";for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,r=i%2?3.2:7;d+=(i?"L":"M")+(13+r*Math.cos(a)).toFixed(2)+" "+(y+r*Math.sin(a)).toFixed(2);}g=`<path d="${d}Z" fill="${c.dot}" stroke="${halo}" stroke-width="1.3"/>`;}
  else if(kind==="best"||kind==="bestd")g=`<line x1="1" y1="${y}" x2="16" y2="${y}" stroke="${acc}" stroke-width="2.6" stroke-linecap="round"${kind==="bestd"?' stroke-dasharray="3.5 3"':''}/><circle cx="20" cy="${y}" r="4.6" fill="${acc}" stroke="${halo}" stroke-width="1.6"/>`;
  else if(kind==="here")g=`<circle cx="13" cy="${y}" r="6.2" fill="none" stroke="${RAMP[5]}" stroke-width="2.2"/><circle cx="13" cy="${y}" r="1.8" fill="${c.dot}"/>`;
  else if(kind==="alt")g=`<circle cx="13" cy="${y}" r="6.5" fill="${halo}" stroke="${ink}" stroke-width="1.3"/><text x="13" y="${y+3}" text-anchor="middle" font-size="8.5" font-weight="700" fill="${ink}">2</text>`;
  else if(kind==="world")g=`<path d="M13 ${y-7} L20 ${y} L13 ${y+7} L6 ${y} Z" fill="${halo}" stroke="${ink}" stroke-width="1.3"/><text x="13" y="${y+2.8}" text-anchor="middle" font-size="6.5" font-weight="700" fill="${ink}">W</text>`;
  else if(kind==="model")g=`<circle cx="9" cy="${y+1}" r="2.6" fill="${halo}" stroke="${ink}" stroke-width="1.1"/><circle cx="17" cy="${y-2}" r="2.6" fill="${halo}" stroke="${ink}" stroke-width="1.1"/>`;
  else if(kind==="blank")g=`<rect x="4" y="2" width="18" height="10" rx="3" fill="none" stroke="${c.line2}" stroke-width="1" stroke-dasharray="2 2"/>`;
  else if(kind==="outline")g=`<rect x="4" y="2" width="18" height="10" rx="3" fill="${RAMP[0]}" stroke="${ink}" stroke-width="1.3"/>`;
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${g}</svg>`;}
function legend(){const el=document.getElementById("legend");if(!el)return;
  const bar=(n,ticks,end)=>`<div class="sw">${RAMP.slice(0,n).map(c=>`<span style="background:${c}"></span>`).join("")}</div><div class="ticks">${ticks.map(b=>`<span>${b}</span>`).join("")}${end?`<span class="end">${end}</span>`:""}</div>`;
  const key=rows=>`<div class="lg-more"><div class="key">${rows.map(([k,t])=>glyph(k)+`<span>${t}</span>`).join("")}</div></div>`;
  const info=`<span class="lg-i" aria-hidden="true">ⓘ</span>`;
  if(!cur){if(!S.showAll){el.innerHTML=`<div class="lg-title">Tap a dot to see its climate twin</div>`+key([["dot","Place with a climate twin"]]);return;}
    const nshow=map?overviewLimit(map.getZoom()):110;
    const rows=[["dot","Place: tap for details"],["arrow","Arrow to its climate twin"],["dashed","Dashed: only a partial twin"],["ring","Ring: no close twin anywhere"]];
    if(nshow<NT)rows.push(["faint","Faint: smaller places, zoom in"]);
    el.innerHTML=`<div class="lg-title">Arrow colour: closeness (σ)${info}</div>${bar(4,[0,1,2,3,4])}`+key(rows);return;}
  const tt=D.targets[cur.t],selfm=hav(tt.lat,tt.lon,plat[cur.best],plon[cur.best])<60,dsh=cur.sig[cur.best]>=2;
  const rows=[["star",esc(tt.n)]];
  rows.push(selfm?["here","Best match is right here"]:[dsh?"bestd":"best",dsh?"Best match (partial)":"Best match"]);
  if(cur.sites.length>1)rows.push(["alt","Other matches, by rank"]);
  if(cur.glob&&cur.glob.sites.length)rows.push(["world","Matches outside North America"]);
  if(S.showModels&&cur.models&&cur.models.length)rows.push(["model","Each model’s match"]);
  rows.push(["outline","Outlined: under 2σ, close"]);
  rows.push(["blank","No colour: over 8σ"]);
  el.innerHTML=`<div class="lg-title">How alike to ${esc(tt.n)}, ${PL()} (σ)${info}</div>${bar(7,BOUNDS.slice(0,8))}`+key(rows);}
function refresh(){gwlSync();{const mp=document.getElementById("mper"),ms=document.getElementById("mssp");if(mp){mp.value=S.per;ms.value=S.ssp;}document.querySelectorAll(".pk-per").forEach(x=>x.value=S.per);document.querySelectorAll(".pk-ssp").forEach(x=>x.value=S.ssp);}S.cmp=0;S.gsel=-1;hideTip();compute();panel();legend();updateMapLayers();draw();}
(()=>{const as=document.querySelector("aside"),bar=()=>document.getElementById("ctlbar");if(as)as.addEventListener("scroll",()=>{const b=bar();if(b)b.classList.toggle("stuck",as.scrollTop>(b.offsetTop-30));},{passive:true});})();
// Width the floating glass panel covers on the right of the map (desktop), so centring and fitting use the visible part.
function deskRight(){const a=document.querySelector("aside");return document.documentElement.classList.contains("panel-hidden")||!a?0:Math.round(a.getBoundingClientRect().width+28);}
function deskPad(){if(typeof map!=="undefined"&&map&&map.setPadding&&!matchMedia("(max-width:820px) and (orientation:portrait)").matches)map.setPadding({top:0,left:0,bottom:0,right:deskRight()});}
const SIDE=(()=>{const root=document.documentElement,btn=document.getElementById("sidetog");
  const set=h=>{root.classList.toggle("panel-hidden",h);const t=h?"Show the panel":"Hide the panel";
    btn.setAttribute("aria-expanded",String(!h));btn.setAttribute("aria-label",t);btn.title=t;
    if(typeof map!=="undefined"&&map)requestAnimationFrame(()=>{map.resize();deskPad();});};
  btn.addEventListener("click",()=>set(!root.classList.contains("panel-hidden")));
  return{set,get hidden(){return root.classList.contains("panel-hidden")}};})();
const SHEET=(()=>{const mq=matchMedia("(max-width:820px) and (orientation:portrait)"),as=document.querySelector("aside"),hd=document.getElementById("sheethead"),g=document.getElementById("grab"),tog=document.getElementById("sh-tog"),root=document.documentElement;
  let state="peek",last="peek",drag=null;
  const H=()=>{const vh=innerHeight;return{hidden:Math.round(hd.getBoundingClientRect().height)+2,peek:Math.round(Math.min(300,Math.max(230,vh*0.34))),half:Math.round(vh*0.6),full:Math.round(vh-48)};};
  const pad=h=>{if(typeof map!=="undefined"&&map&&map.setPadding)map.setPadding({top:0,left:0,right:mq.matches?0:deskRight(),bottom:mq.matches?h:0});};
  function set(st){if(!mq.matches)return;if(st!=="hidden")last=st;state=st;const h=H()[st];root.style.setProperty("--sheet-h",h+"px");pad(h);
    as.classList.toggle("full",st==="full");as.classList.toggle("collapsed",st==="hidden");root.classList.toggle("sheet-hidden",st==="hidden");
    if(st==="hidden")as.scrollTop=0;
    g.setAttribute("aria-expanded",String(st!=="hidden"));tog.setAttribute("aria-label",st==="hidden"?"Show the panel":"Hide the panel");tog.setAttribute("aria-expanded",String(st!=="hidden"));}
  const cycle=()=>set(state==="hidden"?last:state==="peek"?"half":state==="half"?"full":"peek");
  hd.addEventListener("pointerdown",e=>{if(!mq.matches||e.target.closest("select,#sh-tog"))return;drag={y:e.clientY,h:as.getBoundingClientRect().height,moved:false};as.classList.add("dragging");hd.setPointerCapture(e.pointerId);});
  hd.addEventListener("pointermove",e=>{if(!drag)return;const dy=drag.y-e.clientY;if(Math.abs(dy)>6)drag.moved=true;
    if(drag.moved){as.classList.remove("collapsed");as.style.height=Math.max(H().hidden,Math.min(innerHeight-40,drag.h+dy))+"px";}});
  const end=()=>{if(!drag)return;const moved=drag.moved,h=as.getBoundingClientRect().height;drag=null;as.classList.remove("dragging");as.style.height="";
    if(!moved){cycle();return;}const s=H();let best="peek";for(const k in s)if(Math.abs(s[k]-h)<Math.abs(s[best]-h))best=k;set(best);};
  hd.addEventListener("pointerup",end);hd.addEventListener("pointercancel",end);
  g.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();cycle();}});
  tog.addEventListener("click",()=>set(state==="hidden"?last:"hidden"));
  const onMode=()=>{if(mq.matches)set(state);else{root.style.removeProperty("--sheet-h");root.classList.remove("sheet-hidden");as.classList.remove("collapsed","full");pad(0);}};
  addEventListener("resize",onMode);mq.addEventListener("change",onMode);
  const toResult=()=>{const r=document.getElementById("result");if(mq.matches&&r)requestAnimationFrame(()=>as.scrollTo({top:Math.max(0,r.offsetTop-hd.offsetHeight-6),behavior:RM?"auto":"smooth"}));};
  return{set,toResult,get on(){return mq.matches},get state(){return state}};})();
let fbOpened=0;
function fbContext(){const p=[];
  if(cur){const t=D.targets[cur.t];p.push(`Place: ${t.n}`,...(gwlOn()?[`Warming level: ${PER().label} above 1850–1900`]:[`Period: ~${PER().label} (${PER().years})`,`Scenario: ${D.ssps[S.ssp]}`]),
    `Models: ${S.ens==="tcr_likely"?"likely-range models":"all models"}`,`Best match: ${describeCell(cur.best).replace(/^near /,"")} (${cur.sig[cur.best].toFixed(2)}σ)`);}
  else p.push("No place selected");
  p.push(`Screen: ${SHEET.on?"phone, upright":innerWidth<900?"small screen, sideways":"desktop"}, ${S.darkMap?"dark":"light"} map`,`Data version: ${D.data_version||"?"}`);
  return p.join("\n");}
function openFeedback(kind){const d=document.getElementById("fbdlg"),f=document.getElementById("fbform"),m=document.getElementById("fbmsg"),b=document.getElementById("fbsend");
  f.reset();m.textContent="";m.className="small";b.disabled=false;b.textContent="Send";
  f.querySelector(`input[name=kind][value="${kind||"other"}"]`).checked=true;
  const v=document.getElementById("fbctxview");v.textContent=fbContext();v.hidden=false;
  fbOpened=Date.now();d.showModal();f.message.focus();}
async function sendFeedback(e){e.preventDefault();const f=document.getElementById("fbform"),m=document.getElementById("fbmsg"),b=document.getElementById("fbsend");
  const msg=f.message.value.trim();if(msg.length<3){m.textContent="Please write a few words.";m.className="small err";f.message.focus();return;}
  b.disabled=true;m.className="small";m.textContent="Sending…";
  try{const r=await fetch("/api/feedback",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({kind:f.kind.value,message:msg,email:f.email.value.trim(),
      context:f.ctx.checked?fbContext():"",website:f.website.value,elapsed:Date.now()-fbOpened})});
    const j=await r.json().catch(()=>({}));
    if(r.ok&&j.ok){m.className="small ok";m.textContent=f.email.value.trim()?"Thank you! Your note is on its way, and you may hear back.":"Thank you! Your note is on its way.";b.textContent="Sent";setTimeout(()=>document.getElementById("fbdlg").close(),2400);}
    else{m.className="small err";m.innerHTML=esc(j.error||"Feedback isn't available on this copy of the site.")+(j.alt?` You can also <a href="${esc(j.alt)}" target="_blank" rel="noopener">open an issue on GitHub</a>.`:"");b.disabled=false;}}
  catch(err){m.className="small err";m.textContent="Couldn't reach the server. Please try again later.";b.disabled=false;}}
let reqOpened=0;
function reqMiss(q,loading){const el=document.getElementById("reqline");if(!el)return;
  if(q&&loading){el.classList.add("miss");el.textContent="World cities are still loading. Try again in a moment.";return;}
  el.classList.toggle("miss",!!q);
  el.innerHTML=q?`No place called “${esc(q)}” on the map yet. <button type="button" class="linkbtn" id="reqopen">Request it</button>`:`Don't see your place? <button type="button" class="linkbtn" id="reqopen">Request it</button>`;
  document.getElementById("reqopen").onclick=()=>openReq(q);}
document.addEventListener("click",e=>{if(e.target.closest("[data-req]"))openReq((document.getElementById("search")||{}).value||"");});
function openReq(q){const d=document.getElementById("reqdlg"),f=document.getElementById("reqform"),m=document.getElementById("reqmsg");
  f.reset();m.textContent="";m.className="small";document.getElementById("reqsend").disabled=false;
  const parts=(q||"").split(",");f.place.value=parts[0].trim();f.region.value=parts.slice(1).join(",").trim();
  reqOpened=Date.now();d.showModal();(f.place.value?f.region:f.place).focus();}
async function sendReq(e){e.preventDefault();const f=document.getElementById("reqform"),m=document.getElementById("reqmsg"),b=document.getElementById("reqsend");
  if(!f.place.value.trim()){m.textContent="Please enter a place name.";m.className="small err";return;}
  b.disabled=true;m.className="small";m.textContent="Sending…";
  try{const r=await fetch("/api/request",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({place:f.place.value,region:f.region.value,note:f.note.value,website:f.website.value,elapsed:Date.now()-reqOpened})});
    const j=await r.json().catch(()=>({}));
    if(r.ok&&j.ok){m.className="small ok";m.textContent="Thanks! Your request is in. If the data cover it, it will appear after a data update.";b.textContent="Sent";setTimeout(()=>{document.getElementById("reqdlg").close();b.textContent="Send request";},2600);}
    else{m.className="small err";m.textContent=j.error||"Requests aren't available on this copy of the site.";b.disabled=false;}}
  catch(err){m.className="small err";m.textContent="Couldn't reach the server. Please try again later.";b.disabled=false;}}
const COMBO=(()=>{let sr,ul,pickFn,items=[],act=-1,ALL=null,justFocused=false,lastQ=null;
  const fold=s=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const all=()=>{if(!ALL||ALL.length!==D.targets.length)ALL=D.targets.map((t,i)=>({i,n:t.n,f:fold(t.n)})).sort((a,b)=>a.n.localeCompare(b.n));return ALL;};
  const show=v=>{ul.hidden=!v;sr.setAttribute("aria-expanded",String(v));if(!v){sr.removeAttribute("aria-activedescendant");act=-1;}};
  const hl=(n,f)=>{if(!f)return esc(n);const k=fold(n).indexOf(f);return k<0?esc(n):esc(n.slice(0,k))+"<mark>"+esc(n.slice(k,k+f.length))+"</mark>"+esc(n.slice(k+f.length));};
  function render(q){const f=fold(q.trim());lastQ=f;let list=all();
    if(f){const a=[],b=[];for(const x of list){const k=x.f.indexOf(f);if(k===0||(k>0&&/[\s,(-]/.test(x.f[k-1])))a.push(x);else if(k>0)b.push(x);}list=a.concat(b).slice(0,120);}
    items=list;ul.innerHTML=items.length?items.map((x,j)=>`<li role="option" id="po${j}" data-i="${x.i}" aria-selected="false"${x.i===S.sel?' class="cur"':''}>${hl(x.n,f)}</li>`).join("")
      :`<li class="none" role="option" aria-disabled="true">No place called “${esc(q.trim())}” on the map</li>`;
    show(true);ul.scrollTop=0;}
  function move(j){if(!items.length)return;act=(j+items.length)%items.length;ul.querySelectorAll('[aria-selected="true"]').forEach(x=>x.setAttribute("aria-selected","false"));
    const li=document.getElementById("po"+act);li.setAttribute("aria-selected","true");sr.setAttribute("aria-activedescendant",li.id);li.scrollIntoView({block:"nearest"});}
  function choose(i){show(false);sr.value=D.targets[i].n;reqMiss("");select(i,true);sr.blur();refocus();}
  function init(input,pick){sr=input;ul=document.getElementById("plist");pickFn=pick;
    sr.addEventListener("focus",()=>{justFocused=true;setTimeout(()=>{sr.setSelectionRange(0,sr.value.length);},0);render("");
      if(S.sel>=0){const j=items.findIndex(x=>x.i===S.sel);if(j>=0){move(j);const li=document.getElementById("po"+j);ul.scrollTop=Math.max(0,li.offsetTop-ul.clientHeight/2);}}});
    sr.addEventListener("mouseup",e=>{if(justFocused){e.preventDefault();justFocused=false;}});
    sr.addEventListener("input",()=>{justFocused=false;render(sr.value);if(sr.value.trim())move(0);});
    sr.addEventListener("keydown",e=>{
      if(e.key==="ArrowDown"){e.preventDefault();if(ul.hidden)render(sr.value);move(act+1);}
      else if(e.key==="ArrowUp"){e.preventDefault();move(act-1);}
      else if(e.key==="Enter"){e.preventDefault();if(act>=0&&items[act])choose(items[act].i);else{show(false);pickFn();}}
      else if(e.key==="Escape"){if(!ul.hidden){e.stopPropagation();show(false);}}});
    ul.addEventListener("pointerdown",e=>{const li=e.target.closest("li[data-i]");if(!li)return;e.preventDefault();choose(+li.dataset.i);});
    sr.addEventListener("blur",()=>setTimeout(()=>show(false),120));}
  return{init};})();
// Picking a place first makes sure its data is here (its shard, plus the world pool for a world place), then shows it.
// Returns a promise that settles once the place is shown; a newer pick cancels an older one that is still loading.
let selTok=0;
function select(t,focus){const tok=++selTok;
  if(t<0||placeReady(t)){selectNow(t,focus);return Promise.resolve();}
  return ensurePlace(t).then(()=>{if(tok===selTok)selectNow(t,focus);},e=>{if(tok===selTok)setWStat("The data for "+D.targets[t].n+" could not load. Check your connection and try again. ("+e.message+")");});}
function selectNow(t,focus){S.sel=t;document.querySelector("aside").classList.toggle("picked",t>=0);{const nm=t>=0?D.targets[t].n:"Climate Twins";for(const id of ["sh-title","mb-title"]){const st=document.getElementById(id);if(st)st.textContent=nm;}}if(t>=0){const it=document.getElementById("intro");if(it)it.open=false;}if(t>=0&&matchMedia("(orientation:landscape) and (max-height:520px)").matches){const as=document.querySelector("aside"),bar=document.getElementById("ctlbar");setTimeout(()=>{const r=document.getElementById("result");if(r)as.scrollTo({top:Math.max(0,r.offsetTop-(bar?bar.offsetHeight:0)-8),behavior:RM?"auto":"smooth"});},60);}
  if(SHEET.on&&SHEET.state!=="hidden"){if(t>=0){if(SHEET.state!=="half")SHEET.set("half");setTimeout(SHEET.toResult,60);}else SHEET.set("peek");}if(t>=0)usePool(D.targets[t].g);document.getElementById("legend").classList.remove("open");document.getElementById("search").value=t>=0?D.targets[t].n:"";refresh();
  if(focus&&t>=0)focusOn();}
/* after a search the soft keyboard closes and the sheet settles, which resizes the map: frame the match again once it has */
function refocus(){if(!SHEET.on)return;setTimeout(()=>{if(S.sel>=0&&map){map.resize();sizeOv();focusOn();}},500);}
function focusOn(){if(!cur||!map)return;{const q=wrap.getBoundingClientRect();if(q.width<20||q.height<20){pendingFocus=true;return;}}
  // Centre on the arrow (place -> best match), measured in the map's own projection so it is centred on screen.
  const MC=maplibregl.MercatorCoordinate,tt=D.targets[cur.t],P=(lo,la)=>MC.fromLngLat([wrapLon(lo,tt.lon),la]);
  const a=P(tt.lon,tt.lat),b=P(plon[cur.best],plat[cur.best]),cx=(a.x+b.x)/2,cy=(a.y+b.y)/2;
  const minH=90/(40075*Math.cos(tt.lat*Math.PI/180));                       // at least ~90 km of context each way
  let hx=Math.max(Math.abs(a.x-b.x)/2,minH),hy=Math.max(Math.abs(a.y-b.y)/2,minH*0.75);
  const lim=Math.max(hx,hy)*1.8;                                              // other matches join only if they fit near this frame
  for(const c of cur.sites){if(c===cur.best)continue;const p=P(plon[c],plat[c]),nx=Math.abs(p.x-cx),ny=Math.abs(p.y-cy);
    if(Math.max(nx,ny)<=lim){hx=Math.max(hx,nx);hy=Math.max(hy,ny);}}
  const sw=new MC(cx-hx,cy+hy).toLngLat(),ne=new MC(cx+hx,cy-hy).toLngLat();
  const r=wrap.getBoundingClientRect(),mob=r.width<600,lg=document.getElementById("legend"),lh=lg&&!SHEET.on?lg.getBoundingClientRect().height:0;
  const pad=mob?{top:70,bottom:60,left:50,right:50}:{top:80,bottom:Math.max(80,lh+30),left:90,right:90};  // balanced; room above the key
  map.fitBounds([[sw.lng,Math.max(-84,sw.lat)],[ne.lng,Math.min(84,ne.lat)]],{padding:pad,maxZoom:7,duration:RM?0:800});}
function centerOn(lon,lat){map.easeTo({center:[lon,lat],duration:RM?0:500});}
// ---------- controls
function segs(){
  document.getElementById("dver").textContent=`Data version ${D.data_version}. Climate models: CMIP6. Baseline: 1991–2020.`;
  const pe=document.getElementById("per");D.periods.forEach((q,i)=>{const b=document.createElement("button");b.textContent="Around "+q.label;b.title=q.years;b.setAttribute("aria-label",`${q.label} (${q.years})`);b.setAttribute("aria-pressed",i===S.per);b.onclick=()=>{S.per=i;[...pe.children].forEach((c,j)=>c.setAttribute("aria-pressed",j===i));refresh();};pe.appendChild(b);});
  const s=document.getElementById("ssp");D.ssps.forEach((n,i)=>{const b=document.createElement("button");b.textContent=sspName(n);b.title=n;b.setAttribute("aria-pressed",i===S.ssp);b.onclick=()=>{S.ssp=i;[...s.children].forEach((c,j)=>c.setAttribute("aria-pressed",j===i));document.getElementById("ssp-desc").textContent=SSP_DESC[i];refresh();};s.appendChild(b);});
  document.getElementById("ssp-desc").textContent=SSP_DESC[S.ssp];
  gwlInit();
  const mp=document.getElementById("mper"),ms=document.getElementById("mssp");
  mp.innerHTML=D.periods.map((q,i)=>`<option value="${i}">${q.label}</option>`).join("");ms.innerHTML=D.ssps.map((n,i)=>`<option value="${i}">${sspName(n)}</option>`).join("");
  mp.value=S.per;ms.value=S.ssp;mp.onchange=()=>pe.children[+mp.value].click();ms.onchange=()=>s.children[+ms.value].click();
  document.querySelectorAll(".pk-per").forEach(x=>{x.innerHTML=mp.innerHTML;x.value=S.per;x.onchange=()=>pe.children[+x.value].click();});
  document.querySelectorAll(".pk-ssp").forEach(x=>{x.innerHTML=ms.innerHTML;x.value=S.ssp;x.onchange=()=>s.children[+x.value].click();});
  document.getElementById("optModels").onchange=ev=>{S.showModels=ev.target.checked;legend();draw();};
  document.getElementById("optAll").onchange=ev=>{S.showAll=ev.target.checked;legend();draw();};
  document.getElementById("optUnits").onchange=ev=>{S.metric=ev.target.checked;panel();};
  document.getElementById("optHot").onchange=ev=>{S.ens=ev.target.checked?"all":"tcr_likely";refresh();};
  const sr=document.getElementById("search");const pick=()=>{const v=sr.value.trim().toLowerCase();if(!v)return;let i=D.targets.findIndex(t=>t.n.toLowerCase()===v);if(i<0)i=D.targets.findIndex(t=>t.n.toLowerCase().startsWith(v));if(i>=0){select(i,true);sr.blur();reqMiss("");refocus();}else reqMiss(sr.value.trim(),false);};
  document.addEventListener("click",e=>{const b=e.target.closest("[data-fb]");if(b){e.preventDefault();openFeedback(b.dataset.fb);}});
  document.querySelectorAll("[data-try]").forEach(b=>b.addEventListener("click",()=>{const i=D.targets.findIndex(t=>t.n===b.dataset.try);if(i>=0){document.getElementById("search").value=D.targets[i].n;select(i,true);}}));
  document.addEventListener("click",e=>{if(e.target.closest("[data-sig]"))document.getElementById("sigdlg").showModal();});
  document.getElementById("sigopen").onclick=()=>document.getElementById("sigdlg").showModal();document.getElementById("sigclose").onclick=()=>document.getElementById("sigdlg").close();
  document.getElementById("fbform").addEventListener("submit",sendFeedback);document.getElementById("fbcancel").onclick=()=>document.getElementById("fbdlg").close();
  document.getElementById("fbform").message.addEventListener("input",()=>{const m=document.getElementById("fbmsg");if(m.classList.contains("err")){m.textContent="";m.className="small";}});
  document.getElementById("fbform").ctx.addEventListener("change",e=>{document.getElementById("fbctxview").hidden=!e.target.checked;});
  reqMiss("");document.getElementById("reqform").addEventListener("submit",sendReq);document.getElementById("reqcancel").onclick=()=>document.getElementById("reqdlg").close();
  sr.addEventListener("input",()=>{if(document.getElementById("reqline").classList.contains("miss"))reqMiss("");});
  COMBO.init(sr,pick);
  document.getElementById("search").addEventListener("focus",()=>{if(SHEET.on)SHEET.set("full");});
  const reset=()=>{hideTip();if(S.sel>=0)select(-1,false);if(location.hash)history.replaceState(null,"",location.pathname+location.search);map.fitBounds([[-124.8,24.4],[-66.9,49.4]],{padding:24,duration:RM?0:700});};
  document.getElementById("zreset").onclick=reset;
  document.addEventListener("keydown",e=>{if(e.key==="Escape"&&document.activeElement!==document.getElementById("search"))reset();});
  document.getElementById("zworld").onclick=()=>map.fitBounds([[-175,-50],[178,72]],{padding:10,duration:RM?0:600});
}
// ---------- map
function heatCoords(){return[[MB.w,MB.n],[MB.e,MB.n],[MB.e,MB.s],[MB.w,MB.s]];}
function addOverlays(){if(!map.getSource("heat")){
    map.addSource("heat",{type:"canvas",canvas:heat,coordinates:heatCoords(),animate:false});
    const first=(map.getStyle().layers||[]).find(l=>l.type==="symbol");
    map.addLayer({id:"heat",type:"raster",source:"heat",layout:{visibility:"none"},paint:{"raster-opacity":S.darkMap?0.84:0.72,"raster-resampling":"nearest","raster-fade-duration":0}},first?first.id:undefined);}
  if(heatW)addWorldHeat();
  mapReady=true;updateMapLayers();}
function addWorldHeat(){if(map.getSource("heatw"))return;
  map.addSource("heatw",{type:"canvas",canvas:heatW,coordinates:[[MBW.w,MBW.n],[MBW.e,MBW.n],[MBW.e,MBW.s],[MBW.w,MBW.s]],animate:false});
  const first=(map.getStyle().layers||[]).find(l=>l.type==="symbol");
  map.addLayer({id:"heatw",type:"raster",source:"heatw",layout:{visibility:"none"},paint:{"raster-opacity":S.darkMap?0.84:0.72,"raster-resampling":"nearest","raster-fade-duration":0}},first?first.id:undefined);}
function updateMapLayers(){if(!mapReady||!map.getLayer("heat"))return;map.setLayoutProperty("heat","visibility",cur&&PI===0?"visible":"none");
  if(map.getLayer("heatw"))map.setLayoutProperty("heatw","visibility",cur&&PI===1?"visible":"none");
  if(!cur)return;const src=map.getSource(PI?"heatw":"heat");if(!src)return;src.play();map.triggerRepaint();map.once("render",()=>requestAnimationFrame(()=>{try{src.pause();}catch(e){}}));}
function fallbackStyle(){const f=D.fallback,wf=D.fallbackWorld,fc=k=>({type:"FeatureCollection",features:[{type:"Feature",properties:{},geometry:f[k]}].concat(wf?[{type:"Feature",properties:{},geometry:wf[k]}]:[])});return{version:8,sources:{land:{type:"geojson",data:fc("land"),attribution:"Outlines: Natural Earth (map tiles unavailable)"},lines:{type:"geojson",data:fc("lines")}},
  layers:[{id:"bg",type:"background",paint:{"background-color":MC().ocean}},{id:"land",type:"fill",source:"land",paint:{"fill-color":MC().land}},
    {id:"admin",type:"line",source:"lines",paint:{"line-color":MC().line,"line-width":0.7}},{id:"coast",type:"line",source:"land",paint:{"line-color":MC().line2,"line-width":0.8}}]};}
let usingFallback=false,styleTimer=null;
function isDark(){return S.darkMap;}
function MC(){return S.darkMap?{ink:"#e7ecef",halo:"#172028",dot:"#f1f4f6",rim:"#172028",casing:"rgba(8,12,16,.9)",acc:"#ff6b4a",ocean:"#0e1920",land:"#26313a",line:"#56626c",line2:"#8894a0"}:{ink:"#1d2730",halo:"#ffffff",dot:"#1d2730",rim:"#ffffff",casing:"rgba(29,39,48,.55)",acc:"#d6412c",ocean:"#c7d5de",land:"#eef0ea",line:"#9aa3aa",line2:"#6b757d"};}
function setAttrib(){const el=document.getElementById("attrib");el.classList.toggle("dark",S.darkMap);
  const ml=`<a href="methods.html" target="_blank" rel="noopener">Methods &amp; Sources</a> · `;
  el.innerHTML=ml+(usingFallback?`Outlines © <a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener">Natural Earth</a>`
    :`© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener" title="Map data © OpenStreetMap contributors. Tiles: OpenFreeMap, OpenMapTiles">OpenStreetMap</a>`);
  if(typeof D!=="undefined"&&D)legend();}
function setBaseStyle(){mapReady=false;setAttrib();if(usingFallback){map.setStyle(fallbackStyle(),{diff:false});return;}
  map.setStyle(STYLES.light,{diff:false});clearTimeout(styleTimer);
  styleTimer=setTimeout(()=>{if(!map.isStyleLoaded()||!map.getStyle().layers.length){usingFallback=true;setBaseStyle();}},8000);}
function makeMap(){

  map=new maplibregl.Map({container:"map",style:STYLES.light,bounds:[[-124.8,24.4],[-66.9,49.4]],fitBoundsOptions:{padding:24},
    minZoom:innerWidth<600?0.8:1.5,maxZoom:10,dragRotate:false,pitchWithRotate:false,touchPitch:false,attributionControl:false});
  map.touchZoomRotate.disableRotation();
  if(SHEET.on){SHEET.set("peek");map.fitBounds([[-124.8,24.4],[-66.9,49.4]],{padding:24,animate:false});}
  else{deskPad();map.fitBounds([[-124.8,24.4],[-66.9,49.4]],{padding:24,animate:false});}
  map.addControl(new maplibregl.NavigationControl({showCompass:false}),"top-right");
  styleTimer=setTimeout(()=>{if(!mapReady){usingFallback=true;setBaseStyle();}},8000);
  setAttrib();
  map.on("style.load",()=>{clearTimeout(styleTimer);baseOrig=null;setAttrib();if(S.darkMap)paintBase();stateLines();addOverlays();draw();});
  map.on("error",e=>{const u=(e&&e.error&&String(e.error.message||e.error))||"";if(!mapReady&&!usingFallback&&/style|openfreemap|Failed to fetch|NetworkError/i.test(u)){usingFallback=true;setBaseStyle();}});
  map.on("render",draw);
  map.on("zoomend",()=>{if(!cur)legend();});
  map.on("mousemove",e=>hover(e.point.x,e.point.y));
  // the map suppresses mousemove while dragging, so track the real cursor on the container for the post-drag snap
  wrap.addEventListener("mousemove",e=>{if(e.target.closest("button,#legend,#attrib")){lastMouse=null;return;}const r=wrap.getBoundingClientRect();lastMouse=[e.clientX-r.left,e.clientY-r.top];},true);
  map.on("mouseout",()=>{lastMouse=null;map.getCanvas().style.cursor="";if(!touchMode)hideTip();});
  map.on("dragstart",()=>{dragging=true;});
  map.on("dragend",()=>{dragging=false;});
  map.on("moveend",()=>{if(!touchMode&&!dragging&&lastMouse)hover(lastMouse[0],lastMouse[1]);});
  map.getCanvasContainer().addEventListener("pointerdown",e=>{touchMode=e.pointerType!=="mouse";},true);
  map.on("click",e=>click(e.point.x,e.point.y));
}
function nearestTarget(x,y,maxpx){let b=-1,bd=maxpx;for(let t=0;t<NT;t++){const tt=D.targets[t];const[a,c]=toScr(tt.lon,tt.lat);const d=Math.hypot(a-x,c-y);if(d<bd){bd=d;b=t;}}return b;}
function cellAt(x,y){const ll=map.unproject([x,y]);if(PI===1){const P=POOLS[1];const lon=((ll.lng+180)%360+360)%360-180,r=Math.floor((90-ll.lat)/P.res),c=Math.floor((lon+180)/P.res);if(r<0||r>=P.ny||c<0||c>=P.nx)return -1;return gridToCellW[r*P.nx+c];}const[X,Y]=laeaFwd(ll.lng,ll.lat);const c=Math.floor((X-D.x0)/D.cell_m),r=Math.floor((D.y0-Y)/D.cell_m);if(c<0||r<0||c>=D.nx||r>=D.ny)return -1;return gridToCell[r*D.nx+c];}
// Tooltip: anchored to the map location it describes, so it moves with the map instead of sticking to the screen.
// Desktop: follows the cursor, but not while dragging; snaps to the cursor when the drag or zoom ends.
// Touch: shown by a tap, stays with its spot while panning, cleared by tapping elsewhere.
let TIP=null,dragging=false,touchMode=false,lastMouse=null;
function setTip(html,x,y){const ll=map.unproject([x,y]);TIP={html,lng:ll.lng,lat:ll.lat};const tip=document.getElementById("tip");tip.innerHTML=html;posTip();}
function hideTip(){TIP=null;document.getElementById("tip").style.display="none";}
function posTip(){if(!TIP||!map)return;const tip=document.getElementById("tip"),p=map.project([TIP.lng,TIP.lat]),r=wrap.getBoundingClientRect();
  if(p.x<0||p.y<0||p.x>r.width||p.y>r.height){tip.style.display="none";return;}place(tip,p.x,p.y);}
function tipFor(x,y,near){const t=nearestTarget(x,y,near);if(t>=0)return{t,html:esc(D.targets[t].n)};
  if(cur){const c=cellAt(x,y);if(c>=0)return{c,html:`${esc(describeCell(c))}<br><strong>${cur.sig[c]>=10?"over 10":cur.sig[c].toFixed(2)}σ</strong> <span class="muted">from ${esc(D.targets[cur.t].n)} ${PL()}</span>`};}
  return null;}
const ZONE_SIGMA=2,ZONE_KM=700;   // frame the connected patch under ZONE_SIGMA (1 = yellow only), only the part within ZONE_KM of the match
// Connected patch of cells under ZONE_SIGMA containing the best match -> [minLon,minLat,maxLon,maxLat], longitudes
// unwrapped around the match. null if the best match itself is not under ZONE_SIGMA (a partial match).
function matchZone(){const b=cur.best;if(cur.sig[b]>=ZONE_SIGMA)return null;
  const world=PI===1,P=POOLS[PI],nx=world?P.nx:D.nx,ny=world?P.ny:D.ny,g2c=world?gridToCellW:gridToCell;
  const seen=new Uint8Array(NP),stack=[b];seen[b]=1;const lo0=plon[b];let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  const half=world?P.res/2:0.07;                                          // pad by about half a cell
  while(stack.length){const p=stack.pop(),lon=wrapLon(plon[p],lo0),lat=plat[p];
    if(hav(lat,lon,plat[b],lo0)<=ZONE_KM){if(lon<x0)x0=lon;if(lon>x1)x1=lon;if(lat<y0)y0=lat;if(lat>y1)y1=lat;}
    const g=cellRC[p],r=Math.floor(g/nx),c=g%nx;
    for(const[dr,dc]of[[1,0],[-1,0],[0,1],[0,-1]]){const rr=r+dr;if(rr<0||rr>=ny)continue;let cc=c+dc;
      if(world)cc=(cc+nx)%nx;else if(cc<0||cc>=nx)continue;
      const q=g2c[rr*nx+cc];if(q>=0&&!seen[q]&&cur.sig[q]<ZONE_SIGMA){seen[q]=1;stack.push(q);}}}
  return[x0-half,y0-half,x1+half,y1+half];}
// Tap/click a place: if its match is off-screen, centre on the match and zoom to its outlined patch.
function revealMatch(){if(!cur||!map)return;const tt=D.targets[cur.t],c=cur.best;
  if(hav(tt.lat,tt.lon,plat[c],plon[c])<60)return;                      // no-match ring at the place itself
  const lon=wrapLon(plon[c],tt.lon),lat=plat[c],r=wrap.getBoundingClientRect(),mob=r.width<600;
  const m=mob?{top:60,bottom:70,left:30,right:62}:{top:50,bottom:50,left:40,right:70};
  const [x,y]=toScr(lon,lat);
  if(x>=m.left&&x<=r.width-m.right&&y>=m.top&&y<=r.height-m.bottom)return;     // match already visible
  const z=matchZone();
  if(!z){const[a,b]=[tt.lon,tt.lat];                                      // partial match: frame both ends
    map.fitBounds([[Math.min(lon,a),Math.min(lat,b)],[Math.max(lon,a),Math.max(lat,b)]],{padding:m,maxZoom:Math.max(map.getZoom(),3),duration:RM?0:800});return;}
  const lonM=plon[c];                                                     // symmetric box around the match
  const dx=Math.max(lonM-z[0],z[2]-lonM,0.4),dy=Math.max(lat-z[1],z[3]-lat,0.3);
  const cam=map.cameraForBounds([[lonM-dx,Math.max(-84,lat-dy)],[lonM+dx,Math.min(84,lat+dy)]],{padding:m,maxZoom:7});
  map.easeTo({center:[lonM,lat],zoom:cam?cam.zoom:map.getZoom(),duration:RM?0:900});}
function click(x,y){const t=nearestTarget(x,y,14);if(t>=0){hideTip();select(t,true);return;}
  const h=tipFor(x,y,0);if(h)setTip(h.html,x,y);else hideTip();}
function hover(x,y){if(touchMode||dragging)return;const h=tipFor(x,y,10);map.getCanvas().style.cursor=h&&h.t!==undefined?"default":"";
  if(h)setTip(h.html,x,y);else hideTip();}
function place(tip,x,y){tip.style.display="block";const r=wrap.getBoundingClientRect();const w=tip.offsetWidth;tip.style.left=Math.max(4,Math.min(r.width-w-6,x+12))+"px";tip.style.top=Math.min(r.height-tip.offsetHeight-4,y+14)+"px";}
window.addEventListener("resize",resize);
document.getElementById("legend").addEventListener("click",()=>document.getElementById("legend").classList.toggle("open"));
if(window.ResizeObserver)new ResizeObserver(()=>resize()).observe(wrap);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)resize();});
window.addEventListener("error",e=>{const l=document.getElementById("loading");if(l)l.textContent="Something went wrong loading the map: "+e.message;});

load().then(d=>{
  if(typeof maplibregl==="undefined")throw new Error("the map library did not load");
  init(d);segs();makeMap();sizeOv();document.getElementById("loading").remove();legend();
  const r=wrap.getBoundingClientRect();if(r.width>=20&&r.height>=20)fitted=true;
  const h=decodeURIComponent(location.hash.slice(1));if(h==="feedback"){history.replaceState(null,"",location.pathname+location.search);openFeedback("");}
  const i=h&&h!=="feedback"?D.targets.findIndex(t=>t.n===h):-1;if(i>=0)select(i,true);
  {const c=navigator.connection||{};if(!c.saveData&&(!c.effectiveType||c.effectiveType==="4g"))setTimeout(()=>{if(!worldP)ensureWorld().catch(()=>{});},4000);}   // world pool: quiet prefetch, not on slow or data-saving connections
}).catch(err=>{const l=document.getElementById("loading");if(l)l.textContent="The map could not start: "+err.message+". It needs a current browser with WebGL.";});
