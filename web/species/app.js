"use strict";
/* Climate Twins: species page. Data: <data base>/index.json at start; a species' info + CTS files on demand; places.json when the place list is opened.
   The data base is the content of <meta name="species-data-base"> (relative to the page, or an absolute URL such as an R2 domain), so a move
   to another host is a one-line change in species.html. Files are fetched whole (no Range requests needed on the host). */
const $ = id => document.getElementById(id);
const BS = 256, NX = 8640, NY = 4320, LEVELS = [8, 4, 2, 1];
const MIN = "−", MODES = ["unlimited", "limited", "none"];
const meta = n => { const m = document.querySelector(`meta[name="${n}"]`); return m ? m.content : ""; };
const DATA = new URL(meta("species-data-base") || "species/data/", location.href).href.replace(/\/?$/, "/");
const LAND_URL = new URL(meta("species-land") || "species/land.cts", location.href).href;
const STYLES = { light: "https://tiles.openfreemap.org/styles/positron", dark: "https://tiles.openfreemap.org/styles/dark" };
const BLANK = { version: 8, sources: {}, layers: [{ id: "bg", type: "background", paint: { "background-color": "#c7d5de" } }] };
const GROUPS = { tree: "Trees", wild_plant: "Wild plants", bird: "Birds", mammal: "Mammals", insect_arachnid: "Insects and ticks", crop: "Crops", reptile: "Reptiles and amphibians", amphibian: "Reptiles and amphibians", reptile_amphibian: "Reptiles and amphibians", fish: "Fish" };
const gname = g => GROUPS[g] || (g ? g[0].toUpperCase() + g.slice(1).replace(/_/g, " ") : "");
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const phone = () => matchMedia("(max-width:820px) and (orientation:portrait)").matches;
let ST = null, INFO = {}, PL = null, map = null, gl = null, glr = null, useLand = false, COL = null;
const S = { sp: null, ssp: "ssp245", per: "2100", view: "change", disp: "unlimited", agree: false, novel: false, focus: "", q: "", figview: "abs", place: 0 };
const SHOWN = { sp: null, ssp: null };
const T = {};                                   // timings for tests and the page-load report
const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/* ------------------------------------------------------------ CTS files, fetched whole */
class CTS {
  constructor(url, size) { this.url = url; this.size = size || 0; this.loaded = 0; this.ready = this.init(); }
  async init() {
    const r = await fetch(this.url);
    if (!r.ok) throw new Error(this.url + " " + r.status);
    const rd = r.body && r.body.getReader ? r.body.getReader() : null, parts = [];       // read in chunks so the page can show progress
    if (rd) { for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); this.loaded += value.length; } this.buf = new Uint8Array(this.loaded); let o = 0; for (const c of parts) { this.buf.set(c, o); o += c.length; } }
    else this.buf = new Uint8Array(await r.arrayBuffer());
    this.bytes = this.buf.length;
    const dv = new DataView(this.buf.buffer), n = dv.getUint32(4, true);
    this.H = JSON.parse(new TextDecoder().decode(this.buf.subarray(8, 8 + n)));
    let pos = 8 + n; this.idx = [];
    for (const lv of this.H.levels) { const e = []; for (let i = 0; i < lv.bx * lv.by; i++) { e.push([dv.getUint32(pos, true), dv.getUint32(pos + 4, true)]); pos += 8; } this.idx.push(e); }
  }
  level(f) { return this.H.levels.findIndex(l => l.f === f); }
  async block(f, bx, by) {
    await this.ready;
    const L = this.level(f), lv = this.H.levels[L];
    if (bx < 0 || by < 0 || bx >= lv.bx || by >= lv.by) return null;
    const [off, len] = this.idx[L][by * lv.bx + bx];
    if (!len) return null;
    const inf = new Uint8Array(await new Response(new Blob([this.buf.subarray(off, off + len)]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
    const nb = this.H.bands.length, out = new Uint8Array(BS * BS * 4);
    for (let k = 0; k < nb; k++) for (let r = 0; r < BS; r++) { let acc = 0; const o = k * BS * BS + r * BS; for (let q = 0; q < BS; q++) { acc = (acc + inf[o + q]) & 255; out[(r * BS + q) * 4 + k] = acc; } }
    return out;
  }
}
const files = {};
const file = (url, size) => files[url] || (files[url] = new CTS(url, size));
const rec = id => ST.byId[id];
const sceneFiles = (sp, ssp) => ({ land: useLand ? file(LAND_URL) : null, base: file(DATA + rec(sp).files.base[0], rec(sp).files.base[1]), scen: file(DATA + rec(sp).files[ssp][0], rec(sp).files[ssp][1]) });

/* ------------------------------------------------------------ GPU */
const cache = new Map();
let zeroTex = null;
const hex = c => { c = c.trim(); return [parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255]; };
function entry(f, level, bx, by) {
  const k = f.url + "|" + level + "|" + bx + "|" + by; let e = cache.get(k);
  if (e) { cache.delete(k); cache.set(k, e); return e; }
  e = { st: 0, tex: null }; cache.set(k, e);
  e.p = f.block(level, bx, by).then(d => { if (d && gl) { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, BS, BS, 0, gl.RGBA, gl.UNSIGNED_BYTE, d); e.tex = t; } e.st = 1; map && map.triggerRepaint(); }).catch(() => { e.st = 1; });
  if (cache.size > 360) { let n = 0; for (const [kk, v] of cache) { if (n++ > 60) break; if (v.tex) gl.deleteTexture(v.tex); cache.delete(kk); } }
  return e;
}
function levelFor() { const wpx = 512 * Math.pow(2, map.getZoom()); for (const f of LEVELS) if (NX / f >= wpx) return f; return 1; }
function visible(f, wl, el) {          // blocks inside the view; wl/el: west and east longitude (default: the map's own, which can run past +-180 on a repeated world)
  const b = map.getBounds(), cells = NX / f, rows = NY / f, out = [], W = wl == null ? b.getWest() : wl, E = el == null ? b.getEast() : el;
  const x0 = Math.max(0, Math.floor((W + 180) / 360 * cells / BS)), x1 = Math.min(Math.ceil(cells / BS) - 1, Math.floor((Math.min(180, E) + 180) / 360 * cells / BS));
  const y0 = Math.max(0, Math.floor((90 - Math.min(85, b.getNorth())) / 180 * rows / BS)), y1 = Math.min(Math.ceil(rows / BS) - 1, Math.floor((90 - Math.max(-85, b.getSouth())) / 180 * rows / BS));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push([x, y]);
  return out;
}
function worldCopies() {              // the repeated worlds in view: [k, west, east] with the longitudes shifted into world 0
  const b = map.getBounds(), W = b.getWest(), E = b.getEast(), out = [];
  for (let k = Math.floor((W + 180) / 360); k <= Math.floor((E + 180) / 360); k++) out.push([k, W - 360 * k, E - 360 * k]);
  return out;
}
function visibleAll(f) {
  const seen = new Set(), out = [];
  for (const [, w, e] of worldCopies()) for (const [x, y] of visible(f, w, e)) { const q = x + "," + y; if (!seen.has(q)) { seen.add(q); out.push([x, y]); } }
  return out;
}
const merc = lat => 0.5 - Math.log(Math.tan(Math.PI / 4 + Math.max(-85.05, Math.min(85.05, lat)) * Math.PI / 360)) / (2 * Math.PI);
const VS = `#version 300 es
in vec2 a; uniform mat4 uM; uniform float uOff; out vec2 vm; void main(){ vm=a; gl_Position=uM*vec4(a.x+uOff,a.y,0.0,1.0); }`;
/* kinds: 0 land mask, 1 species (T0 = scenario file: S1 r, S2 g, agreement b, novel a; T1 = base file: now r), 2 novel-climate lines (T0 = scenario file) */
const FS = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D uT0,uT1; uniform vec4 uBlk; uniform int uKind,uView,uPer,uDisp,uAgree,uPat; uniform float uDpr;
uniform vec3 uLand,uLost,uKept,uGain,uR1,uR2,uR3,uNov,uDot;
in vec2 vm; out vec4 o;
void main(){
  float lat=degrees(atan(sinh(3.14159265*(1.0-2.0*vm.y))));
  vec2 uv=vec2((vm.x-uBlk.x)/(uBlk.y-uBlk.x),(uBlk.z-lat)/uBlk.w);
  vec2 px=gl_FragCoord.xy/uDpr;
  ivec4 s=ivec4(floor(texture(uT0,uv)*255.0+0.5));
  if(uKind==0){ if(s.r>0) o=vec4(uLand,1.0); else o=vec4(0.0); return; }
  if(uKind==2){ int bit=(s.a>>uPer)&1; if(bit==1){ bool ln=mod(px.x-px.y,7.0)<1.6; o=ln?vec4(uNov*0.8,0.8):vec4(0.0);} else o=vec4(0.0); return; }
  int b=int(floor(texture(uT1,uv).r*255.0+0.5))&127;
  int fs=(uPer==0)?s.r:s.g; int cf=fs&127; bool reach=(fs>>7)==1;
  int ag=(uPer==0)?(s.b>>4):(s.b&15);
  bool nowB=b>=1, frB=cf>=1;
  bool fut=(uDisp==0)?frB:((uDisp==1)?(frB&&(nowB||reach)):(frB&&nowB));
  int fc=fut?max(cf,1):0;
  vec3 col=vec3(0.0); float al=0.0;
  bool stripe=mod(px.x+px.y,6.0)<2.4;
  bool dots=length(mod(px,6.0)-vec2(3.0))<1.5;
  if(uView==2){
    if(nowB&&!fut){ col=uLost; al=(uPat==1&&!stripe)?0.4:0.95; }
    else if(nowB&&fut){ col=uKept; al=0.85; }
    else if(!nowB&&fut){ col=uGain; al=(uPat==1&&!dots)?0.62:0.95; }
  } else {
    int c=(uView==0)?b:fc;
    if(c>=1){ col=(c==1)?uR1:((c==2)?uR2:uR3); al=0.92; }
  }
  if(al>0.0 && uAgree==1 && uView!=0 && fut && ag<11){ if(mod(floor(px.x/3.0)+floor(px.y/3.0),2.0)<1.0){ col=mix(col,uDot,0.7); } }
  o=vec4(col*al,al);
}`;
function initGL(g) {
  gl = g; if (glr) return;
  const mk = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
  const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  glr = { p, buf: gl.createBuffer(), u: {} };
  for (const n of ["uM", "uOff", "uT0", "uT1", "uBlk", "uKind", "uView", "uPer", "uDisp", "uAgree", "uPat", "uDpr", "uLand", "uLost", "uKept", "uGain", "uR1", "uR2", "uR3", "uNov", "uDot"]) glr.u[n] = gl.getUniformLocation(p, n);
  glr.a = gl.getAttribLocation(p, "a");
  zeroTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, zeroTex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
}
const tex = e => e && e.tex ? e.tex : zeroTex;
function setTex(unit, t) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); }
function colours() { const cs = getComputedStyle(document.documentElement), g = n => hex(cs.getPropertyValue(n)); return { uLand: g("--land"), uLost: g("--lost"), uKept: g("--kept"), uGain: g("--gained"), uR1: g("--r1"), uR2: g("--r2"), uR3: g("--r3"), uNov: g("--nov"), uDot: g("--dot") }; }
function leaves(fs, f, bx, by, o, out) {       // o = the block at the wanted level this draw stands in for: a coarser fallback is clipped to it, so nothing overlaps
  const need = fs.map(x => entry(x, f, bx, by));
  if (need.every(e => e.st === 1) || f === 8) { out.push([f, bx, by, need, o]); return; }
  leaves(fs, f * 2, bx >> 1, by >> 1, o, out);
}
function drawPass(kind, fs, f, blocks) {
  const u = glr.u, out = [];
  for (const [bx, by] of blocks) leaves(fs, f, bx, by, [bx, by], out);
  for (const [lf, bx, by, es, o] of out) {
    if (es.every(e => !e.tex)) continue;
    const dl = lf * 360 / NX, dla = lf * 180 / NY, lon0 = -180 + bx * BS * dl, latT = 90 - by * BS * dla, span = BS * dla;
    const gl0 = f * 360 / NX, gla0 = f * 180 / NY, ox0 = -180 + o[0] * BS * gl0, oT = 90 - o[1] * BS * gla0, osp = BS * gla0;
    const x0 = (ox0 + 180) / 360, x1 = x0 + BS * gl0 / 360, y0 = merc(oT), y1 = merc(oT - osp);
    const bx0 = (lon0 + 180) / 360, bx1 = bx0 + BS * dl / 360;
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([x0, y0, x1, y0, x0, y1, x1, y1]), gl.DYNAMIC_DRAW);
    gl.vertexAttribPointer(glr.a, 2, gl.FLOAT, false, 0, 0);
    setTex(0, tex(es[0])); setTex(1, es[1] ? tex(es[1]) : zeroTex);
    gl.uniform4f(u.uBlk, bx0, bx1, latT, span); gl.uniform1i(u.uKind, kind);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
const showNovel = () => S.novel || isWithheld();
function render(g, args) {
  if (!glr || !COL) return;
  const mat = args.defaultProjectionData.mainMatrix, u = glr.u;
  gl.useProgram(glr.p); gl.bindBuffer(gl.ARRAY_BUFFER, glr.buf); gl.enableVertexAttribArray(glr.a);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST);
  gl.uniformMatrix4fv(u.uM, false, mat); gl.uniform1i(u.uT0, 0); gl.uniform1i(u.uT1, 1); gl.uniform1f(u.uDpr, devicePixelRatio);
  for (const k in COL) gl.uniform3fv(u[k], COL[k]);
  gl.uniform1i(u.uView, { now: 0, future: 1, change: 2 }[S.view]); gl.uniform1i(u.uPer, S.per === "2050" ? 0 : 1); gl.uniform1i(u.uDisp, MODES.indexOf(S.disp));
  gl.uniform1i(u.uAgree, S.agree ? 1 : 0); gl.uniform1i(u.uPat, map.getZoom() >= 3.2 ? 1 : 0);
  if (!SHOWN.sp && !useLand) return;
  const f = levelFor(), sc = sceneFiles(SHOWN.sp || S.sp, SHOWN.ssp || S.ssp);
  for (const [k, w, e] of worldCopies()) {
    gl.uniform1f(u.uOff, k); const vis = visible(f, w, e);
    if (useLand) drawPass(0, [sc.land], f, vis);
    if (SHOWN.sp) { drawPass(1, [sc.scen, sc.base], f, vis); if (showNovel()) drawPass(2, [sc.scen], f, vis); }
  }
  window.__drawn = (window.__drawn || 0) + 1;
}
let swapToken = 0;
async function loadScene(sp, ssp) {
  const tok = ++swapToken; $("busy").hidden = false; map.getContainer().setAttribute("aria-busy", "true");
  const t0 = performance.now(), sc = sceneFiles(sp, ssp), f = levelFor(), ps = [], fl = [sc.scen, sc.base], tot = fl.reduce((a, x) => a + (x.size || 0), 0);
  const mb = n => (n / 1e6).toFixed(1) + " MB";
  let last = "", told = false;
  const tick = () => {                                                      // visible while loading; the slow-link message appears after about 2 s
    const got = fl.reduce((a, x) => a + (x.loaded || 0), 0), pc = tot ? Math.min(99, Math.floor(got / tot * 10) * 10) : 0, slow = performance.now() - t0 > 2000;
    const msg = slow ? `Still loading ${esc(rec(sp).name)}: ${mb(tot)} of map data${tot ? ` (${Math.min(99, Math.round(got / tot * 100))}%)` : ""}. This is a large file or a slow connection; please wait.` : `Loading map data${tot ? `, ${mb(tot)}` : ""}\u2026`;
    const k = slow ? msg.replace(/\(\d+%\)/, "(" + pc + "%)") : msg;
    if (k !== last) { last = k; $("busy").innerHTML = msg; }
    if (slow && !told) { told = true; $("live").textContent = `Loading the map data for ${rec(sp).name} is taking a while: ${mb(tot)}.`; }
  };
  tick(); const timer = setInterval(tick, 400);
  try {
    for (const fs of [sc.scen, sc.base]) { await fs.ready; for (const [bx, by] of visibleAll(f)) ps.push(entry(fs, f, bx, by).p); const lv = fs.H.levels[fs.level(8)]; for (let y = 0; y < lv.by; y++) for (let x = 0; x < lv.bx; x++) ps.push(entry(fs, 8, x, y).p); }
    await Promise.race([Promise.all(ps), new Promise(r => setTimeout(r, 8000))]);
  } catch (e) { clearInterval(timer); if (tok === swapToken) { $("busy").hidden = true; $("live").textContent = "The map files for this organism could not be loaded."; $("sp-err").hidden = false; } return; }
  clearInterval(timer);
  if (tok !== swapToken) return;
  $("sp-err").hidden = true;
  SHOWN.sp = sp; SHOWN.ssp = ssp; $("busy").hidden = true; map.getContainer().removeAttribute("aria-busy"); map.triggerRepaint();
  T.scene = Math.round(performance.now() - t0); T.sceneBytes = sc.scen.bytes + sc.base.bytes; window.__sceneReady = (window.__sceneReady || 0) + 1;
}

/* ------------------------------------------------------------ text and numbers */
const key = (d = S.disp, per = S.per, ssp = S.ssp) => `${ssp}|${per}|${d}`;
const I = () => INFO[S.sp];
const cur = () => I().by[key()];
const isWithheld = () => !!(S.sp && INFO[S.sp] && INFO[S.sp].withheld[S.ssp + "|" + S.per]);
const fmtA = k => k >= 1e6 ? (k / 1e6).toFixed(k >= 1e7 ? 0 : 1) + " M km²" : k >= 1e3 ? Math.round(k / 1e3) + " k km²" : Math.round(k) + " km²";
const pct = (a, b) => b > 0 ? Math.round((a - b) / b * 100) : null;
const sgn = n => (n > 0 ? "+" : n < 0 ? MIN : "") + Math.abs(n);
const compass = b => ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"][Math.round(b / 45) % 8];
const PERLAB = () => "around " + S.per;
const PERFULL = () => `around ${S.per} (${ST.periods[S.per]})`;
const SSPN = { ssp126: "Low", ssp245: "Middle", ssp370: "High", ssp585: "Very high" };
// Same wording as the Places page (web/assets/places.js SSP_DESC); warming is the IPCC AR6 best estimate for 2081–2100.
const SSPD = { ssp126: "emissions fall quickly. About 1.8 \u00B0C of global warming by 2100.", ssp245: "a middle road: emissions peak mid-century, then fall. About 2.7 \u00B0C by 2100.", ssp370: "emissions keep rising. About 3.6 \u00B0C by 2100.", ssp585: "emissions keep rising fast. About 4.4 \u00B0C by 2100; now widely considered unlikely." };
const sspLabel = () => ST.ssps[S.ssp];
const FLAG = "Climate suitability, not a forecast.";
const KINDS = { bbs: "the North American Breeding Bird Survey", fia: "US Forest Inventory plots" };
const CVK = { presence_background: "presence records against a sample of background locations", presence_absence: "presence and absence records" };

function arrowSvg(b) { return `<svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="20" fill="none" stroke="var(--rule)" stroke-width="2"/><g transform="rotate(${b} 22 22)"><path d="M22 6v28M22 6l-7 9M22 6l7 9" fill="none" stroke="var(--ink)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`; }
function seg(id, items, get, set) {
  const el = $(id); el.innerHTML = "";
  items.forEach(([v, t]) => { const b = document.createElement("button"); b.type = "button"; b.textContent = t; b.setAttribute("aria-pressed", String(get() === v)); b.addEventListener("click", () => set(v)); el.appendChild(b); });
}
function dispText() {
  const i = I(), r = i.dispersal.reach_km, g = gname(i.group).toLowerCase();
  if (S.disp === "unlimited") return "Any climatically suitable area can be reached, however far.";
  if (S.disp === "none") return "No spreading: only the part of today's range that stays suitable is kept.";
  return `New range counts only within about ${Math.round(r["2041-2060"])} km (2041–2060) or ${Math.round(r["2081-2100"])} km (2081–2100) of today's range. The distance is a rule of thumb for ${g}${i.dispersal.calibrated ? "" : ", uncalibrated and probably uncertain by a factor of about 10"}.`;
}
function renderControls() {
  seg("view", [["now", "Now"], ["future", "Future"], ["change", "Change"]], () => S.view, v => { S.view = v; update(); });
  const i = INFO[S.sp];
  seg("ssp", Object.entries(ST.ssps).filter(([k]) => !i || i.ssps.includes(k)).map(([k, v]) => [k, SSPN[k] || v]), () => S.ssp, v => { S.ssp = v; update(true); });
  seg("per", Object.keys(ST.periods).map(k => [k, "Around " + k]), () => S.per, v => { S.per = v; update(); });
  seg("disp", [["unlimited", "Unlimited"], ["limited", "Limited"], ["none", "None"]], () => S.disp, v => { S.disp = v; update(); });
  $("disp-d").textContent = i ? dispText() : "";
  $("ssp-d").textContent = `${SSPN[S.ssp] || ""} emissions (${ST.ssps[S.ssp] || S.ssp}): ${SSPD[S.ssp] || ""}`;
  $("o-agree").checked = S.agree; $("o-novel").checked = S.novel;
}
/* ---- taxonomic tree: kingdom > phylum > class > order > family > genus > species, drawn as a left-to-right dendrogram that fits the space it is given.
   Tap a branch to zoom into it (its subtree is laid out again to fill the panel), tap the first box to go back up, tap a species to pick it. */
const TLEVELS = ["kingdom", "phylum", "cls", "order", "family", "genus"], RANK = { kingdom: "kingdom", phylum: "phylum", cls: "class", order: "order", family: "family", genus: "genus" };
const HUES = { bird: 42, mammal: 14, reptile: 100, amphibian: 172, insect_arachnid: 268, wild_plant: 135, tree: 152, crop: 30 };
const FRIEND = { Animalia: "Animals", Plantae: "Plants", Fungi: "Fungi", Chordata: "Vertebrates", Arthropoda: "Arthropods", Tracheophyta: "Vascular plants", Mammalia: "Mammals", Aves: "Birds", Reptilia: "Reptiles", Amphibia: "Amphibians",
  Insecta: "Insects", Arachnida: "Arachnids", Magnoliopsida: "Flowering plants (dicots)", Liliopsida: "Flowering plants (monocots)", Pinopsida: "Conifers", Polypodiopsida: "Ferns", Equisetopsida: "Horsetails and relatives", Cycadopsida: "Cycads", Ginkgoopsida: "Ginkgo",
  Carnivora: "Carnivores", Rodentia: "Rodents", Passeriformes: "Perching birds", Lepidoptera: "Butterflies and moths", Odonata: "Dragonflies", Squamata: "Lizards and snakes", Anura: "Frogs and toads", Caudata: "Salamanders", Primates: "Primates", Artiodactyla: "Even-toed hoofed mammals",
  Perissodactyla: "Odd-toed hoofed mammals", Chiroptera: "Bats", Hymenoptera: "Bees, wasps, ants", Coleoptera: "Beetles", Orthoptera: "Grasshoppers and crickets", Diptera: "Flies", Hemiptera: "True bugs", Testudines: "Turtles", Crocodylia: "Crocodiles", Lagomorpha: "Hares and rabbits",
  Eulipotyphla: "Hedgehogs and moles", Proboscidea: "Elephants", Araneae: "Spiders", Accipitriformes: "Hawks and eagles", Columbiformes: "Pigeons and doves", Strigiformes: "Owls", Piciformes: "Woodpeckers", Fagales: "Oaks, beeches, birches", Rosales: "Roses and relatives", Poales: "Grasses and sedges",
  Fabales: "Legumes", Sapindales: "Maples and soapberries", Lamiales: "Mints and olives", Asterales: "Daisies and relatives", Pinales: "Pines and firs", Myrtales: "Eucalypts and myrtles", Arecales: "Palms" };
const REPTILE_CLASSES = new Set(["Squamata", "Testudines", "Crocodylia", "Sphenodontia", "Reptilia"]);
const fname = n => FRIEND[n] || n;
let TREE = null, tmeasure = null;
function buildTree() {
  const root = { key: "", name: "Life", rank: "root", kids: [], depth: 0, species: [] };
  ST.species.forEach(sp => {
    let node = root; node.species.push(sp);
    let cls = sp.cls || "", ord = sp.order || "";
    if (REPTILE_CLASSES.has(cls)) { ord = ord || cls; cls = "Reptilia"; }                   // GBIF has no class Reptilia: its lizards, turtles and crocodiles are classes of their own
    const vals = TLEVELS.map(lv => lv === "genus" ? sp.sci.split(" ")[0] : lv === "cls" ? cls : lv === "order" ? ord : (sp[lv] || ""));
    vals.forEach((v, i) => {
      if (!v) return;
      let c = node.kids.find(k => k.name === v && k.rank === TLEVELS[i]);
      if (!c) { c = { key: node.key + "/" + v, name: v, rank: TLEVELS[i], kids: [], species: [], parent: node }; node.kids.push(c); }
      c.species.push(sp); node = c;
    });
    node.kids.push({ key: node.key + "/" + sp.id, name: sp.name, sci: sp.sci, rank: "species", id: sp.id, kids: [], species: [sp], parent: node, leaf: true });
  });
  const squash = n => {                                   // a branch with a single child adds nothing: join the two, keeping the more specific name
    n.kids = n.kids.map(squash);
    if (n.kids.length === 1 && !n.kids[0].leaf && n.rank !== "root") { const c = n.kids[0]; c.via = [n.name, ...(n.via || [])]; c.parent = n.parent;
      if (FRIEND[n.name] && !FRIEND[c.name]) { c.name = n.name; c.rank = n.rank; }          // keep the familiar name of the chain ("Crocodiles", not the one genus inside)
      return c; }
    n.kids.forEach(k => k.parent = n);
    return n;
  };
  squash(root);
  const byId = {}; (function w(n) { if (n.leaf) byId[n.id] = n; n.kids.forEach(w); })(root);
  const order = (n, d = 0) => { n.d = d; n.kids.sort((a, b) => b.species.length - a.species.length || a.name.localeCompare(b.name)); n.kids.forEach(k => order(k, d + 1)); n.n = n.species.length; };
  order(root);
  const find = (n, key) => n.key === key ? n : n.kids.reduce((r, k) => r || (key.startsWith(k.key) ? find(k, key) : null), null);
  TREE = { root, find, byId };
  return TREE;
}
const hueOf = n => { const g = new Set(n.species.map(s => s.group)); return g.size === 1 ? HUES[[...g][0]] : null; };
const focusNode = () => (TREE && S.focus && TREE.find(TREE.root, S.focus)) || (TREE && TREE.root);
const inScope = () => (TREE ? focusNode().species : ST.species);
function textW(str, font) {
  tmeasure = tmeasure || document.createElement("canvas").getContext("2d");
  tmeasure.font = font; return tmeasure.measureText(str).width;
}
function layout(focus, W, H) {
  const FONT = "600 12px system-ui, sans-serif", PAD = 6, ROW = 30;
  const maxRows = Math.max(10, Math.floor(H / 26));
  const open = new Set([focus]), stuck = new Set();
  const visible = () => { const out = []; (function walk(n) { out.push(n); if (open.has(n)) n.kids.forEach(walk); })(focus); return out; };
  let rows = visible();
  for (;;) {                                               // open one branch at a time, shallowest and biggest first, until the rows are used up
    const cand = rows.filter(n => n.kids.length && !open.has(n) && !stuck.has(n)).sort((a, b) => (a.d || 0) - (b.d || 0) || b.n - a.n);
    if (!cand.length) break;
    const n = cand[0];
    if (rows.length + n.kids.length <= maxRows) { open.add(n); rows = visible(); } else stuck.add(n);
  }
  const depth = new Map(); (function walk(n, d) { depth.set(n, d); if (open.has(n)) n.kids.forEach(k => walk(k, d + 1)); })(focus, 0);
  const maxD = Math.max(...depth.values());
  const indent = Math.max(12, Math.min(26, (W - 170) / Math.max(1, maxD)));          // the staircase narrows on small screens instead of overflowing
  const rowH = Math.max(26, Math.min(ROW + 6, H / rows.length)), nodes = [];
  rows.forEach((n, i) => {
    const d = depth.get(n), x = PAD + d * indent, lab = n.leaf ? n.name : fname(n.name) + (open.has(n) ? "" : "\u2002" + n.n);   // the count is drawn quieter (see treeSvg)
    const w = Math.min(W - x - PAD, textW(lab, FONT) + 24);
    nodes.push({ n, x, y: 4 + (i + .5) * rowH, w, d, lab, collapsed: !!n.kids.length && !open.has(n) });
  });
  const byN = new Map(nodes.map(o => [o.n, o])), links = [];
  nodes.forEach(o => { if (open.has(o.n)) o.n.kids.forEach(k => links.push([o, byN.get(k)])); });
  return { nodes, links, height: rows.length * rowH + 8, width: W, rowH, indent };
}
function treeSvg(focus, W, H) {
  const L = layout(focus, W, H), ph = Math.min(24, L.rowH - 5), FONT = "600 12px system-ui, sans-serif";
  const col = n => hueOf(n);
  let svg = `<svg class="tree" width="${Math.round(L.width)}" height="${Math.round(L.height)}" viewBox="0 0 ${Math.round(L.width)} ${Math.round(L.height)}" role="tree" aria-label="Tree of life: choose a branch to zoom in, or a species to pick it">`;
  L.links.forEach(([a, b]) => { const tx = a.x + L.indent / 2, h = col(b.n); svg += `<path class="lk" d="M${tx} ${a.y + ph / 2}V${b.y}H${b.x}" stroke="${h == null ? "var(--line)" : `hsl(${h} 45% 55%)`}"/>`; });
  L.nodes.forEach((o, i) => {
    const h = col(o.n), leaf = !!o.n.leaf, sel = leaf && o.n.id === S.sp, isFocus = o.n === focus;
    const fill = h == null ? "var(--chip)" : `hsl(${h} ${leaf ? 62 : 56}% ${leaf ? 72 : 62}%)`, stroke = sel ? "var(--ink)" : h == null ? "var(--line)" : `hsl(${h} 45% 45%)`;
    const txt = (o.lab.length > 3 && textW(o.lab, FONT) > o.w - 14) ? o.lab.slice(0, Math.max(3, Math.floor((o.w - 22) / 6.6))) + "…" : o.lab;
    const attr = leaf ? `data-sp="${esc(o.n.id)}"` : `data-focus="${esc(o.n.key)}"`;
    const tip = leaf ? `${o.n.name} (${o.n.sci})` : `${fname(o.n.name)} ${o.n.n} organisms, ${(RANK[o.n.rank] || "").toLowerCase()}${FRIEND[o.n.name] ? ", " + o.n.name : ""}`;   // starts with the words on the button
    svg += `<g class="nd${leaf ? " lf" : ""}${sel ? " sel" : ""}${isFocus ? " fc" : ""}${h == null ? " neu" : ""}" ${attr} role="treeitem" tabindex="0" aria-label="${esc(tip)}" style="--d:${Math.min(i * 16, 300)}ms"><title>${esc(tip)}</title>
      <rect x="${o.x}" y="${o.y - ph / 2}" width="${o.w}" height="${ph}" rx="${ph / 2}" fill="${fill}" stroke="${stroke}" stroke-width="${sel ? 2 : 1}"/>
      <text x="${o.x + 12}" y="${o.y}" dominant-baseline="central">${txt.includes("\u2002") ? esc(txt.split("\u2002")[0]) + `<tspan class="ct">\u2002${esc(txt.split("\u2002")[1])}</tspan>` : esc(txt)}</text></g>`;
  });
  return svg + "</svg>";
}
function renderBrowse(scope) {
  const br = $("browse"); if (S.q.trim() || !TREE) { br.innerHTML = ""; return; }
  const focus = focusNode(), chain = []; for (let n = focus; n; n = n.parent) chain.unshift(n);
  const crumbs = chain.map((n, i) => `${i ? '<span aria-hidden="true">›</span>' : ""}<button type="button" class="crumb" data-k="${esc(n.key)}">${esc(i ? fname(n.name) : "All organisms")}</button>`).join("");
  const W = Math.max(240, br.clientWidth || br.parentElement.clientWidth || 320), H = Math.max(260, Math.min(560, Math.round(innerHeight * (phone() ? 0.42 : 0.5))));
  br.innerHTML = `<div class="crumbs" aria-label="Where you are in the tree of life">${crumbs}</div><div class="treewrap">${treeSvg(focus, W - 4, H)}</div>`;
  const go = key => { S.focus = key; renderResults(); };
  br.querySelectorAll(".crumb").forEach(b => b.addEventListener("click", () => go(b.dataset.k)));
  br.querySelectorAll("[data-focus]").forEach(g => { const act = () => { const n = TREE.find(TREE.root, g.dataset.focus); go(n === focus ? (n.parent ? n.parent.key : "") : n.key); }; g.addEventListener("click", act); g.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); act(); } }); });
  br.querySelectorAll("[data-sp]").forEach(g => { const act = () => { pick(g.dataset.sp); const pd = $("pickdet"); if (pd) pd.open = false; }; g.addEventListener("click", act); g.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); act(); } }); });
}
function renderResults() {
  const q = S.q.trim().toLowerCase(), ul = $("results"); ul.innerHTML = "";
  const scope = inScope();
  const list = (q ? ST.species.filter(s => (s.name + " " + s.sci + " " + gname(s.group) + " " + (s.family || "") + " " + (s.order || "")).toLowerCase().includes(q)) : scope)
    .slice().sort((a, b) => a.name.localeCompare(b.name));
  renderBrowse(scope);
  ul.hidden = !q && !S.focus; $("search").setAttribute("aria-expanded", String(!ul.hidden));
  const prev = S.sp;
  list.forEach(s => { const li = document.createElement("li"); li.setAttribute("role", "option"); li.id = "opt-" + s.id; li.tabIndex = -1; li.dataset.id = s.id; li.setAttribute("aria-selected", String(s.id === S.sp));
    li.innerHTML = `<span class="nm">${esc(s.name)}</span><span class="sci">${esc(s.sci)}</span><span class="tg">${esc(s.family || gname(s.group))}</span>`; li.addEventListener("click", () => { pick(s.id); const pd = $("pickdet"); if (pd && s.id !== prev) pd.open = false; }); ul.appendChild(li); });
  if (!list.length) ul.innerHTML = '<li role="option" aria-selected="false" class="muted">No organisms match.</li>';
  const sel = ul.querySelector('[aria-selected="true"]'); if (sel) ul.scrollTop = Math.max(0, sel.offsetTop - ul.offsetTop - 40);     // the selected organism is in view in the list
}
const isFut = f => /check model disagrees/.test(f);       // the engine's soft flags: this one is about the size of the future change, the others about today's map
function todayCheck(i) {
  const v = i.validation, own = i.soft_flags.filter(f => !isFut(f));
  if (i.tier === "A") return { cls: "q-good", ic: "\u25CF", short: "Today's map: checked", long: tierText(i) };
  const bo = i.skill.boyce, wide = own.length && own.every(f => /lower discrimination/.test(f)) && bo != null && bo >= 0.8;
  if (wide) return { cls: "q-ok", ic: "\u25CB", short: "Today's map: fits the records", long: `Fits the recorded locations well (Boyce index ${bo.toFixed(2)}). This is a wide-ranging organism: its records resemble much of the background, so the separation score is modest (AUC ${i.skill.auc.toFixed(2)}) however good the model. No independent survey was available to check it against.` };
  if (i.confidence === "low" && own.length) return { cls: "q-partial", ic: "\u25D0", short: "Today's map: looser fit", long: `Fits the records only loosely: ${own.map(flagText).join("; and ")}. No independent survey was available to check it against.` };
  return { cls: "q-ok", ic: "\u25CB", short: "Today's map: fits the records", long: `Fits the recorded locations well in cross-validation${i.skill.auc != null ? ` (AUC ${i.skill.auc.toFixed(2)})` : ""}. No independent survey was available to check it against.` };
}
function futureCheck(i) {
  const fl = i.soft_flags.filter(isFut).map(flagText), extra = fl.length ? ` Also, ${fl.join("; and ")}.` : "";
  if (isWithheld()) return { cls: "q-partial", ic: "\u25D0", short: "Future map: numbers withheld", long: shiftsText(i) + extra };
  if (i.range_shifts === "pass") return { cls: "q-good", ic: "\u25CF", short: "Future map: change tested \u2713", long: shiftsText(i) + extra };
  if (i.range_shifts === "fail") return { cls: "q-partial", ic: "\u25D0", short: "Future map: direction unreliable", long: shiftsText(i) + extra };
  return { cls: "q-ok", ic: "\u25CB", short: "Future map: change untested", long: shiftsText(i) + extra };
}
const chip = c => `<span class="badge ${c.cls}"><span aria-hidden="true">${c.ic}</span> ${esc(c.short)}</span>`;
function overall(T, F) {                       // one plain-language grade for the header; the two checks are spelled out under "How reliable is it?"
  if (isWithheld()) return { cls: "q-partial", ic: "\u25D0", short: "Future numbers withheld" };
  if (T.cls === "q-good" && F.cls === "q-good") return { cls: "q-good", ic: "\u25CF", short: "Reliability: good" };
  if (T.cls === "q-partial" || F.cls === "q-partial") return { cls: "q-partial", ic: "\u25D0", short: "Reliability: limited" };
  return { cls: "q-ok", ic: "\u25CB", short: "Reliability: fair" };
}
function tierText(i) {
  const v = i.validation;
  if (i.tier === "A") return `Checked against an independent survey (${KINDS[v && v.kind] || "an independent survey"}${v && v.auc != null ? `; AUC ${v.auc.toFixed(2)}, TSS ${v.tss == null ? "n/a" : v.tss.toFixed(2)}${v.n_presence ? `, ${v.n_presence} presence and ${v.n_absence} absence sites` : ""}` : ""}).`;
  return "Skill checked by spatial cross-validation only; no independent survey was available to check it against.";
}
function shiftsText(i) {
  if (i.range_shifts === "fail") return "We tested whether models like this one, fitted to earlier decades, could predict where these organisms actually moved by recent decades, and they could not do so reliably. So read the future map as where the climate may suit the organism, not where it will be found.";
  if (i.range_shifts === "pass") return "Models like this one reproduced the range changes observed in our test, so the direction of change shown here is better supported.";
  return "We could not test this against real range changes (not enough survey data), so read the future map as where the climate may suit the organism, not where it will be found.";
}
function flagText(f) {                          // plain words for the engine's soft flags
  let m;
  if ((m = /lower discrimination: CV AUC ([0-9.]+)/.exec(f))) return `the model separates recorded places from background places only weakly in cross-validation (AUC ${m[1]}, below 0.7)`;
  if ((m = /check model disagrees on area change by up to ([0-9.]+) points/.exec(f))) return `a second, simpler model disagrees on the area change by up to ${Math.round(m[1])} percentage points, so the size of the change is uncertain`;
  if ((m = /^([0-9.]+)% of the predicted area is more than ([0-9]+) km from any record/.exec(f))) return `${Math.round(m[1])}% of the suitable area lies more than ${m[2]} km from any record`;
  return f;
}
function head() {
  const i = I();
  const wh = isWithheld();
  const T = todayCheck(i), F = futureCheck(i), O = overall(T, F), bd = `<button type="button" class="relbtn" title="${esc(T.short + "; " + F.short)}">${chip(O)}<span class="why">Why?</span></button>`;
  $("sh-badges").innerHTML = bd;                                              // always visible in the phone sheet header
  const leaf = TREE && TREE.byId[i.id], chain = []; for (let n = leaf && leaf.parent; n && n.rank !== "root"; n = n.parent) chain.unshift(n);
  const lineage = leaf ? `<nav class="lineage" aria-label="Where this organism sits in the tree of life"><button type="button" class="lg" data-k="">Tree of life</button>${chain.map(n => `<span aria-hidden="true">\u203A</span><button type="button" class="lg" data-k="${esc(n.key)}" title="${esc(n.name + " \u00B7 " + (RANK[n.rank] || ""))}">${esc(fname(n.name))}</button>`).join("")}</nav>` : "";
  const im = i.image, photo = im ? `<figure class="photo"><button type="button" class="zoom" data-photo="${esc(im.file)}" aria-label="Enlarge the photo of ${esc(i.name)}"><img src="https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(im.file)}?width=500" alt="${esc(i.name)}" loading="lazy" decoding="async" referrerpolicy="no-referrer"></button><figcaption>Photo: ${esc(artistName(im.artist))}, <a href="${esc(im.licence_url || im.page)}" rel="noopener">${esc(im.licence)}</a>, via <a href="${esc(im.page)}" rel="noopener">Wikimedia Commons</a></figcaption></figure>` : "";
  $("sp-head").innerHTML = `${photo}<h2>${esc(i.name)}</h2><p class="small" style="margin:0 0 4px"><i>${esc(i.sci)}</i>${i.kind === "crop" ? ", a crop" : ""}${i.season ? ". Mapped from breeding-season records" : ""}</p>
  <p class="badges">${bd}</p>`;
  $("lineage-slot").innerHTML = lineage ? `<h3>Where it sits in the tree of life</h3>${lineage}` : "";
  $("reliab").innerHTML = `<dl class="checks"><dt>${esc(T.short.split(": ")[0])}</dt><dd>${esc(T.long)}</dd><dt>Future map</dt><dd>${esc(F.long)}</dd><dt>Records used</dt><dd>${esc(i.kind === "crop" ? "Places where the crop is recorded." : i.range_basis === "native" ? "Records inside the organism\u2019s known native range." : "Every recorded location, including places it has been introduced to.")}</dd></dl><p class="small">${esc(i.wording[0].toUpperCase() + i.wording.slice(1))}.</p>`;
  $("sh-title").textContent = i.name;
  $("sp-head").querySelectorAll(".photo img").forEach(img => img.addEventListener("error", () => { if (!img.dataset.retry) { img.dataset.retry = "1"; setTimeout(() => { img.src += "&try=2"; }, 2500); } else { const f = img.closest("figure"); if (f) f.remove(); } }));   // Wikimedia can answer 429: try once more, then show no empty frame
  $("sp-head").querySelectorAll(".zoom").forEach(b => b.addEventListener("click", () => openPhoto(i, im)));
  document.querySelectorAll(".relbtn").forEach(b => b.addEventListener("click", () => { const d = $("learn-det"); d.open = true; if (SHEETAPI && SHEETAPI.on && SHEETAPI.state !== "full") SHEETAPI.set("full"); setTimeout(() => $("reliab").scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" }), 60); }));
  $("lineage-slot").querySelectorAll(".lineage .lg").forEach(b => b.addEventListener("click", () => { S.focus = b.dataset.k; const pd = $("pickdet"); if (pd) pd.open = true; renderResults(); if (pd) pd.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" }); }));
  const dl = i.dois.map(d => `<a href="${esc(d)}" rel="noopener">${esc(d.replace("https://doi.org/", "doi:"))}</a>`).join(", ") || "none recorded";
  $("about").innerHTML = `<dl class="facts"><dt>Internal grade</dt><dd>Tier ${i.tier}, ${esc(i.confidence)} confidence</dd><dt>Cross-validation</dt><dd>${esc(CVK[i.cv_kind] || i.cv_kind || "n/a")}</dd>
    <dt>Cross-validation AUC</dt><dd>${i.skill.auc == null ? "n/a" : i.skill.auc.toFixed(2)}</dd><dt>Records (grid cells)</dt><dd>${i.records.cells == null ? "n/a" : i.records.cells.toLocaleString("en")}</dd>
    <dt>Climate variables used</dt><dd>${esc(i.predictors.join(", "))}</dd><dt>Climate models</dt><dd>${i.n_models}</dd><dt>Range-shift test</dt><dd>${esc(i.range_shifts)}</dd></dl>
    <p class="small">${esc(shiftsText(i))}</p>
    <p class="small">Records: GBIF occurrence download ${dl} (CC0, CC-BY and CC BY-NC records; the site is non-commercial).${i.season ? " Only records from the breeding months (May to July) are used, because the organism migrates." : ""}
    Many of the records are research-grade iNaturalist observations, shared through GBIF; thank you to the people who make them. <a href="https://www.inaturalist.org/observations?taxon_name=${encodeURIComponent(i.sci)}&amp;verifiable=true" rel="noopener">See ${esc(i.name)} on iNaturalist</a>.</p>
    <p class="small"><a href="methods.html#o-tiers">What the tiers mean</a>, <a href="methods.html#limits-organisms">limitations</a> and <a href="methods.html#credits-organisms">credits</a>.</p>`;
}
function bars(rows, max, signed) {
  return rows.map(([lab, v, col, txt]) => {
    const w = max > 0 ? Math.abs(v) / max * (signed ? 44 : 66) : 0;
    const pos = signed ? (v >= 0 ? `left:50%;width:${w}%` : `right:50%;width:${w}%`) : `left:0;width:${w}%`;
    return `<div class="crow"><div class="lab">${esc(lab)}</div><div class="trk">${signed ? '<span class="zero" style="left:50%"></span>' : ""}<span class="bar ${signed && v < 0 ? "end" : ""}" style="${pos};--c:${col}"><b>${esc(txt)}</b></span></div></div>`;
  }).join("");
}
function withheldWhy(i, c) {
  const nv = c && c.novel != null ? Math.round(c.novel * 100) : null;
  return `${nv ? "About " + nv + "% of the area" : "Much of the area"} where this organism could live by ${PERLAB()} would have a climate unlike anything in its records, so any number would be a guess. The hatched areas on the map show where.`;
}
const artistName = a => String(a || "").replace(/^\s*photo(graph)?\s*(by)?\s*:?\s*/i, "") || "unknown";   // some credits already start "Photo by:"
function hero(lead, big, tail, colour) {        // the answer as one sentence with its key phrase set large (same pattern as Places)
  $("sp-answer").innerHTML = `<div class="twin" style="--q:${colour}"><p class="tw-lead">${lead}</p><p class="tw-name">${big}</p>${tail ? `<p class="tw-tail">${tail}</p>` : ""}</div>`;
}
function summary() {
  const i = I(), c = cur(), per = PERLAB(), el = $("summary");
  el.dataset.view = S.figview;
  const when = `${per[0].toUpperCase() + per.slice(1)}, with ${(SSPN[S.ssp] || "").toLowerCase()} emissions`;
  if (!c || c.withheld) {
    const why = i.withheld[S.ssp + "|" + S.per] || "high share of novel climate";
    hero(`${when}, how much land would suit ${esc(i.name)}?`, "No estimate", "Too much of that future area has a climate unlike anything in its records, so any number would be a guess. The hatched areas on the map show where.", "var(--muted)");
    el.innerHTML = `<div class="stats"><div class="st s-now"><div class="k">Suitable now</div><div class="v">${fmtA(i.area_now_km2)}</div><div class="d">1991–2020</div></div>
      <div class="st s-fut"><div class="k">Suitable by ${per}</div><div class="v">Withheld</div><div class="d">${esc(sspLabel())}</div></div>
      <div class="st s-mat"><div class="k">Change</div><div class="v">Withheld</div><div class="d">&nbsp;</div></div></div>
      <p class="note withheld"><strong>Numbers withheld.</strong> ${withheldWhy(i, c)}</p>`;
    const txt = `${i.name}: suitable climate now covers ${fmtA(i.area_now_km2)}. The numbers for ${per} under ${sspLabel()} are withheld: ${why}. ${FLAG}`;
    $("textdesc").textContent = txt; $("live").textContent = txt; return;
  }
  const ch = pct(c.fut, c.now);
  let shift = "";
  if (c.fut <= 0) shift = `<p class="answer">No suitable climate remains under this scenario${S.disp === "none" ? "" : ", even with spreading allowed"}.</p>`;
  else if (c.cok === false) shift = `<p class="small muted">No centre of range is shown: the suitable climate is spread over several regions, so its average position would fall outside all of them.</p>`;
  else if (c.shift_km < 40) shift = `<div class="shift"><div><strong>The centre of the range hardly moves</strong> (${Math.round(c.shift_km)} km).</div></div>`;
  else shift = `<div class="shift">${arrowSvg(c.bearing)}<div><strong class="headline">Centre of the range moves about ${Math.round(c.shift_km / 10) * 10} km ${compass(c.bearing)}.</strong><p class="kicker">On the map: the white dot is the centre now, the black dot is the centre ${PERFULL()}. From ${c.c0[0].toFixed(1)}°, ${c.c0[1].toFixed(1)}° to ${c.c1[0].toFixed(1)}°, ${c.c1[1].toFixed(1)}° (area-weighted centre of the suitable climate).</p></div></div>`;
  const maxA = Math.max(c.now, c.fut, 1), maxC = Math.max(c.lost, c.gained, 1);
  const nm = i.name;
  if (c.fut <= 0) hero(`${when}, the climate that suits ${esc(nm)} is projected to cover`, "no land at all", S.disp === "none" ? "" : "even if it could spread anywhere", "var(--lost)");
  else if (ch == null) hero(`${when}, the climate that suits ${esc(nm)} is projected to cover`, fmtA(c.fut), "", "var(--kept)");
  else hero(`${when}, the climate that suits ${esc(nm)} is projected to cover`, ch >= 5 ? `${ch}% more land` : ch <= -5 ? `${-ch}% less land` : "about the same area", ch >= 5 || ch <= -5 ? "than it does today" : "as it does today", ch >= 5 ? "var(--gained)" : ch <= -5 ? "var(--lost)" : "var(--kept)");
  el.innerHTML = `<div class="stats">
      <div class="st s-now"><div class="k">Suitable now</div><div class="v">${fmtA(c.now)}</div><div class="d">1991–2020</div></div>
      <div class="st s-fut"><div class="k">Suitable by ${per}</div><div class="v">${fmtA(c.fut)}</div><div class="d">${esc(sspLabel())}</div></div>
      <div class="st s-mat"><div class="k">Change</div><div class="v">${ch == null ? "n/a" : sgn(ch) + "%"}</div><div class="d">${ch == null ? "" : (c.fut >= c.now ? "+" : "\u2212") + fmtA(Math.abs(c.fut - c.now))}</div></div></div>
    ${shift}
    <div class="figbar"><h4>Where the suitable climate changes</h4><div class="vt" role="group" aria-label="Figure view"><button type="button" data-v="abs" aria-pressed="${S.figview === "abs"}">Values</button><button type="button" data-v="chg" aria-pressed="${S.figview === "chg"}">Change</button></div></div>
    <div class="v-abs" role="group" aria-label="Suitable area now and by ${per}">${bars([["Now", c.now, "var(--kept)", fmtA(c.now)], [per, c.fut, "var(--ink)", fmtA(c.fut)]], maxA, false)}</div>
    <div class="v-chg" role="group" aria-label="Area lost and gained by ${per}">${bars([["Lost", -c.lost, "var(--lost)", MIN + fmtA(c.lost)], ["Gained", c.gained, "var(--gained)", "+" + fmtA(c.gained)], ["Net", c.gained - c.lost, "var(--ink)", (c.gained >= c.lost ? "+" : MIN) + fmtA(Math.abs(c.gained - c.lost))]], maxC, true)}</div>
    <dl class="facts"><dt>Lost (suitable now, not later)</dt><dd>${fmtA(c.lost)}</dd><dt>Kept</dt><dd>${fmtA(c.kept)}</dd><dt>Gained</dt><dd>${fmtA(c.gained)}</dd>
      <dt>Climate models agreeing on the future area</dt><dd>${c.agree == null ? "n/a" : Math.round(c.agree * 100) + "%"}</dd><dt>Area with novel climate</dt><dd>${c.novel == null ? "n/a" : (c.novel * 100 < 1 ? "<1" : Math.round(c.novel * 100)) + "%"}</dd></dl>`;
  el.querySelectorAll(".vt button").forEach(b => b.addEventListener("click", () => { S.figview = b.dataset.v; summary(); }));
  const txt = `${i.name}: suitable climate now covers ${fmtA(c.now)}. By ${per} under ${sspLabel()} with ${S.disp} dispersal it covers ${fmtA(c.fut)} (${ch == null ? "n/a" : sgn(ch) + "%"}): ${fmtA(c.lost)} lost, ${fmtA(c.kept)} kept, ${fmtA(c.gained)} gained. ` +
    (c.fut > 0 ? (c.cok === false ? "The centre of the range is not meaningful for a range spread over several regions. " : `The centre moves ${Math.round(c.shift_km)} km ${compass(c.bearing)}. `) : "") + FLAG;
  $("textdesc").textContent = txt; $("live").textContent = txt;
}
/* place list */
const ICON = {
  lose: `<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M2 4h14L9 16z" fill="var(--lost)"/></svg>`,
  gain: `<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M2 14h14L9 2z" fill="var(--gained)"/></svg>`,
  keep: `<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><rect x="3" y="3" width="12" height="12" rx="2" fill="var(--kept)"/></svg>`
};
async function placeCard() {
  const box = $("place-body");
  if (!$("place-det").open) return;
  if (!PL) { box.innerHTML = '<p class="small">Loading the place table…</p>'; try { PL = await (await fetch(DATA + ST.places[0])).json(); } catch (e) { box.innerHTML = '<p class="small" role="alert">The place table could not be loaded.</p>'; return; } }
  const k = key(), per = PERLAB(), P = PL.places[S.place];
  const rows = ST.species.map(s => ({ s, c: (PL.sp[s.id][k] || "")[S.place] || "0" }));
  const lose = rows.filter(r => r.c === "1"), gain = rows.filter(r => r.c === "3"), keep = rows.filter(r => r.c === "2"), wh = rows.filter(r => r.c === "9");
  const li = (r, kind, word) => `<li>${ICON[kind]}<span><button class="linkbtn" data-sp="${r.s.id}">${esc(r.s.name)}</button> </span><span class="w">${word}</span></li>`;
  const list = [...lose.map(r => li(r, "lose", "loses")), ...gain.map(r => li(r, "gain", "gains")), ...keep.map(r => li(r, "keep", "keeps"))];
  box.innerHTML = `<label class="small" for="place">City</label><select id="place">${PL.places.map((p, i) => `<option value="${i}"${i === S.place ? " selected" : ""}>${esc(p[0])}</option>`).join("")}</select>
    <p class="answer"><strong>${lose.length}</strong> of ${rows.length} modelled organisms are projected to lose suitable climate at ${esc(P[0])} by ${per}, and <strong>${gain.length}</strong> to gain it. <span class="small">${keep.length} keep it${wh.length ? `; ${wh.length} not shown because their numbers are withheld for this scenario` : ""}. ${esc(sspLabel())}, ${S.disp} dispersal. Read from the map cell at the city centre (and its neighbours); this is climate suitability, not a forecast.</span></p>
    <ul class="pl">${list.join("") || '<li class="muted" style="grid-template-columns:1fr">No modelled organism has suitable climate here now or later.</li>'}</ul>`;
  $("place").addEventListener("change", e => { S.place = +e.target.value; placeCard(); placeMarker(); frameCity(); });
  box.querySelectorAll("[data-sp]").forEach(b => b.addEventListener("click", () => pick(b.dataset.sp)));
}
function frameCity() {                  // fly to the chosen city and keep it clear of the bottom sheet, as the places map does for a place
  if (!map || !PL) return;
  const P = PL.places[S.place];
  map.easeTo({ center: [P[2], P[1]], zoom: Math.max(map.getZoom(), 4.5), padding: padFor(), duration: reduced ? 0 : 900 });
}
const hav = (a, b, c, d) => { const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };
async function mapClick(e) {            // click the map: the nearest listed city (within 800 km) opens its card and the map frames it
  if (!ST) return;
  if (!PL) { try { PL = await (await fetch(DATA + ST.places[0])).json(); } catch (err) { return; } }
  const lat = e.lngLat.lat, lon = ((e.lngLat.lng + 180) % 360 + 360) % 360 - 180;
  let bi = -1, bd = 800; PL.places.forEach((p, i) => { const d = hav(lat, lon, p[1], p[2]); if (d < bd) { bd = d; bi = i; } });
  if (bi < 0) return;
  S.place = bi; const det = $("place-det"); if (!det.open) det.open = true; else { placeCard(); placeMarker(); }
  frameCity();
}
let pm = null;
function placeMarker() {
  if (!map || !PL || !$("place-det").open) { if (pm) { pm.remove(); pm = null; } return; }
  const P = PL.places[S.place];
  if (!pm) { const el = document.createElement("div"); el.className = "pmark"; el.setAttribute("aria-hidden", "true"); pm = new maplibregl.Marker({ element: el }); pm.setLngLat([P[2], P[1]]).addTo(map); } else pm.setLngLat([P[2], P[1]]);
  pm.getElement().title = P[0]; pm.getElement().removeAttribute("aria-hidden");
}
const SW = {
  lost: `<svg width="28" height="14" aria-hidden="true"><defs><pattern id="pl" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="2.4" height="6" fill="var(--lost)"/></pattern></defs><rect width="28" height="14" rx="2" fill="url(#pl)" stroke="var(--lost)"/></svg>`,
  kept: `<svg width="28" height="14" aria-hidden="true"><rect width="28" height="14" rx="2" fill="var(--kept)"/></svg>`,
  gain: `<svg width="28" height="14" aria-hidden="true"><defs><pattern id="pg" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1.5" fill="var(--gained)"/></pattern></defs><rect width="28" height="14" rx="2" fill="url(#pg)" stroke="var(--gained)"/></svg>`,
  ramp: `<svg width="28" height="14" aria-hidden="true"><rect width="9.4" height="14" fill="var(--r1)"/><rect x="9.4" width="9.4" height="14" fill="var(--r2)"/><rect x="18.8" width="9.2" height="14" fill="var(--r3)"/></svg>`,
  agree: `<svg width="28" height="14" aria-hidden="true"><defs><pattern id="pa" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="3" height="3" fill="var(--dot)"/><rect x="3" y="3" width="3" height="3" fill="var(--dot)"/></pattern></defs><rect width="28" height="14" rx="2" fill="var(--kept)"/><rect width="28" height="14" rx="2" fill="url(#pa)" opacity=".7"/></svg>`,
  nov: `<svg width="28" height="14" aria-hidden="true"><defs><pattern id="pn" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><rect width="1.6" height="7" fill="var(--nov)"/></pattern></defs><rect width="28" height="14" rx="2" fill="var(--land)" stroke="var(--line)"/><rect width="28" height="14" rx="2" fill="url(#pn)"/></svg>`,
  ctr: `<svg width="28" height="14" aria-hidden="true"><circle cx="5" cy="7" r="4" fill="none" stroke="var(--ink)" stroke-width="2"/><path d="M10 7h8" stroke="var(--ink)" stroke-width="2"/><circle cx="23" cy="7" r="4" fill="var(--ink)"/></svg>`
};
function legend() {
  if (!legend.init) { legend.init = 1; $("legend").open = !phone() && innerHeight > 520; }   // folded on phones and short screens
  const per = PERFULL(), k = [];
  if (S.view === "change") k.push([SW.lost, `Lost: suitable now, not by ${per}`], [SW.kept, "Kept: suitable now and later"], [SW.gain, `Gained: suitable by ${per} only`]);
  else k.push([SW.ramp, `${S.view === "now" ? "Now" : "By " + per}: suitability, lower to higher (3 classes)`]);
  if (S.agree && S.view !== "now") k.push([SW.agree, `Dotted: fewer than 3 in 4 of the ${S.sp ? I().n_models : 14} climate models agree`]);
  if (showNovel()) k.push([SW.nov, `Diagonal lines: climate with no present-day match by ${per}`]);
  if (S.view !== "now") k.push([SW.ctr, "Centre of range, now to later"]);
  $("lg").innerHTML = `<div class="key">${k.map(([s, t]) => `${s}<span>${esc(t)}</span>`).join("")}</div><div class="small" style="margin-top:6px">${FLAG}</div>`;
}
function shiftLayer() {
  const src = map && map.getSource("shift"); if (!src || !S.sp || !INFO[S.sp]) return;
  const c = cur(), f = [];
  if (c && !c.withheld && c.cok !== false && S.view !== "now" && c.fut > 0 && c.shift_km > 40) {
    f.push({ type: "Feature", properties: { k: "l" }, geometry: { type: "LineString", coordinates: [[c.c0[1], c.c0[0]], [c.c1[1], c.c1[0]]] } },
      { type: "Feature", properties: { k: "a" }, geometry: { type: "Point", coordinates: [c.c0[1], c.c0[0]] } }, { type: "Feature", properties: { k: "b" }, geometry: { type: "Point", coordinates: [c.c1[1], c.c1[0]] } });
  }
  src.setData({ type: "FeatureCollection", features: f });
  shiftLabels(f.length ? c : null);
}
// "Now" / "around 2100" tags beside the two centre dots, so the line explains itself without opening the legend.
let SL = [];
function shiftLabels(c) {
  SL.forEach(m => m.remove()); SL = [];
  if (!c) return;
  [["Now", c.c0], [`Around ${S.per}`, c.c1]].forEach(([t, p], i) => {
    const el = document.createElement("div"); el.className = "ctag " + (i ? "later" : "now"); el.textContent = t; el.setAttribute("aria-hidden", "true");
    SL.push(new maplibregl.Marker({ element: el, anchor: "bottom", offset: [0, -11] }).setLngLat([p[1], p[0]]).addTo(map));
  });
}
function shiftTips() {
  const tip = (id, txt) => {
    map.on("mouseenter", id, () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", id, () => { map.getCanvas().style.cursor = ""; });
    map.on("click", id, e => new maplibregl.Popup({ closeButton: false, offset: 12 }).setLngLat(e.lngLat).setText(txt()).addTo(map));
  };
  tip("shift-a", () => "Centre of the suitable climate now (1991–2020)");
  tip("shift-b", () => `Centre of the suitable climate ${PERFULL()}`);
}
function styleShift() {
  if (!map.getLayer("shift-case")) return;
  const cs = getComputedStyle(document.documentElement), ink = cs.getPropertyValue("--ink").trim(), pan = cs.getPropertyValue("--panel").trim();
  map.setPaintProperty("shift-case", "line-color", pan); map.setPaintProperty("shift-line", "line-color", ink);
  map.setPaintProperty("shift-a", "circle-stroke-color", ink); map.setPaintProperty("shift-a", "circle-color", pan); map.setPaintProperty("shift-b", "circle-color", ink); map.setPaintProperty("shift-b", "circle-stroke-color", pan);
}
const padFor = () => phone() ? { top: 64, left: 16, right: 16, bottom: Math.round(parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--sheet-h")) || 300) + 24 } : { top: 76, left: Math.round((($("panel") || {}).getBoundingClientRect ? $("panel").getBoundingClientRect().right : 0) + 32), right: 70, bottom: 40 };   // the glass panel floats over the left of the map, the dock over the top
function update(reload, refit) {
  if (!S.sp || !INFO[S.sp]) return;
  if (!I().ssps.includes(S.ssp)) S.ssp = I().ssps[0];
  renderControls(); head(); summary(); placeCard(); legend(); placeMarker();
  const wh = isWithheld(); $("o-novel").disabled = wh; if (wh) $("o-novel").checked = true;
  if (map && map.loaded !== undefined) {
    if (reload) {
      if (refit) { const b = rec(S.sp).bbox; map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: padFor(), duration: reduced ? 0 : 500, maxZoom: 5 }); }
      loadScene(S.sp, S.ssp);
    }
    shiftLayer(); map.triggerRepaint();
  }
  writeHash();
}
async function loadInfo(id) {
  if (INFO[id]) return INFO[id];
  const t0 = performance.now(), r = await fetch(DATA + rec(id).info[0]);
  if (!r.ok) throw new Error("info " + r.status);
  INFO[id] = await r.json(); T.info = Math.round(performance.now() - t0); return INFO[id];
}
function hashStr() { return "#" + S.sp + "&ssp=" + S.ssp + "&per=" + S.per + "&view=" + S.view + "&disp=" + S.disp; }
function writeHash() { try { history.replaceState(null, "", hashStr()); } catch (e) { } }
function parseHash() {
  const [id, ...kv] = decodeURIComponent(location.hash.slice(1)).split("&"), o = { id };
  kv.forEach(x => { const [k, v] = x.split("="); o[k] = v; });
  return o;
}
function applyHash(o) {
  if (o.ssp && ST.ssps[o.ssp]) S.ssp = o.ssp;
  if (o.per && ST.periods[o.per]) S.per = o.per;
  if (["now", "future", "change"].includes(o.view)) S.view = o.view;
  if (["unlimited", "limited", "none"].includes(o.disp)) S.disp = o.disp;
}
document.addEventListener("click", e => {
  if (e.target.id !== "copylink") return;
  const url = location.origin + location.pathname + hashStr(), done = () => { $("copied").textContent = "Link copied."; setTimeout(() => { const c = $("copied"); if (c) c.textContent = ""; }, 2500); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, () => prompt("Copy this link:", url)); else prompt("Copy this link:", url);
});
async function pick(id) {
  if (!ST.byId[id]) return;
  if (TREE && TREE.byId[id]) S.focus = TREE.byId[id].parent.key;
  S.sp = id; $("panel").classList.add("picked"); const pc = $("pick-cur"); if (pc) pc.textContent = rec(id).name; renderResults(); $("sp-head").setAttribute("aria-busy", "true");
  if (!INFO[id]) $("sp-head").innerHTML = `<h2>${esc(rec(id).name)}</h2><p class="small" role="status">Loading\u2026</p>`;
  writeHash();
  try { await loadInfo(id); } catch (e) { $("sp-head").innerHTML = '<p role="alert">This organism could not be loaded. Check your connection and try again.</p>'; return; }
  $("sp-head").removeAttribute("aria-busy");
  if (!INFO[id].ssps.includes(S.ssp)) S.ssp = INFO[id].ssps[0];
  update(true, true);
}

/* ------------------------------------------------------------ bottom sheet (phone), as on the main page */
// The period / emissions / view switches float over the map in a glass dock on wide screens and sit in the sheet on phones.
function placeDock() { const d = $("dock"), slot = $("dock-slot"), wrap = $("mapwrap"); if (!d || !slot || !wrap) return; if (phone()) { if (d.parentNode !== slot) slot.appendChild(d); } else if (d.parentNode !== wrap) wrap.insertBefore(d, $("legend")); }
const sheet = (() => {
  const mq = matchMedia("(max-width:820px) and (orientation:portrait)"), as = $("panel"), head = $("sheethead"), root = document.documentElement;
  const H = () => ({ peek: 64, half: Math.round(innerHeight * .46), full: Math.round(innerHeight * .88) });
  let st = "half", drag = null;
  function set(s) { placeDock(); if (!mq.matches) { root.style.removeProperty("--sheet-h"); as.classList.remove("collapsed", "full"); return; } st = s; root.style.setProperty("--sheet-h", H()[s] + "px"); as.classList.toggle("collapsed", s === "peek"); as.classList.toggle("full", s === "full"); $("sh-tog").setAttribute("aria-expanded", String(s !== "peek")); }
  $("sh-tog").addEventListener("click", () => set(st === "peek" ? "half" : "peek"));
  $("grab").addEventListener("click", () => { if (drag && drag.moved) return; set(st === "peek" ? "half" : st === "half" ? "full" : "half"); });
  $("grab").addEventListener("keydown", e => { if (e.key === "ArrowUp") { set(st === "peek" ? "half" : "full"); e.preventDefault(); } if (e.key === "ArrowDown") { set(st === "full" ? "half" : "peek"); e.preventDefault(); } });
  head.addEventListener("pointerdown", e => { if (!mq.matches || e.target.closest("#sh-tog")) return; drag = { y: e.clientY, h: as.getBoundingClientRect().height, moved: false }; head.setPointerCapture(e.pointerId); as.classList.add("dragging"); });
  head.addEventListener("pointermove", e => { if (!drag) return; const dy = drag.y - e.clientY; if (Math.abs(dy) > 4) drag.moved = true; if (drag.moved) root.style.setProperty("--sheet-h", Math.max(64, Math.min(H().full, drag.h + dy)) + "px"); });
  const end = () => { if (!drag) return; as.classList.remove("dragging"); if (drag.moved) { const h = parseFloat(root.style.getPropertyValue("--sheet-h")), o = H(); set(Object.keys(o).sort((a, b) => Math.abs(o[a] - h) - Math.abs(o[b] - h))[0]); } setTimeout(() => drag = null, 0); };
  head.addEventListener("pointerup", end); head.addEventListener("pointercancel", end);
  mq.addEventListener("change", () => { set(st); map && map.resize(); }); addEventListener("resize", () => { if (mq.matches) set(st); });
  set("half");
  return { set, get on() { return mq.matches; }, get state() { return st; } };
})();
const SHEETAPI = sheet;

/* ------------------------------------------------------------ boot */
const SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5"/></svg>';
const MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>';
const sysDark = matchMedia("(prefers-color-scheme: dark)");
const isDark = () => { const t = document.documentElement.getAttribute("data-theme"); return t ? t === "dark" : sysDark.matches; };
function baseStyle() { return useLand ? BLANK : STYLES.light; }
function paintBasemap(force) {              // the places map's basemap: Positron, recoloured for dark mode, state lines
  if (!map) return;
  if (useLand) { try { map.setPaintProperty("bg", "background-color", getComputedStyle(document.documentElement).getPropertyValue("--ocean").trim()); } catch (e) { } return; }
  if (!force && !map.isStyleLoaded()) return;
  CTBASE.paint(map, isDark()); CTBASE.stateLines(map, isDark());
}
function applyTheme(restyle) {
  $("themebtn").innerHTML = isDark() ? SUN : MOON; $("themebtn").setAttribute("aria-pressed", String(isDark())); COL = colours();
  if (map) { paintBasemap(); styleShift(); map.triggerRepaint(); }
  if (S.sp && INFO[S.sp]) legend();
}
$("themebtn").addEventListener("click", () => { const t = isDark() ? "light" : "dark"; document.documentElement.setAttribute("data-theme", t); try { localStorage.setItem("ct-theme", t); } catch (e) { } applyTheme(true); });
sysDark.addEventListener("change", () => { if (!document.documentElement.getAttribute("data-theme")) applyTheme(true); });
$("o-agree").addEventListener("change", e => { S.agree = e.target.checked; update(); });
$("o-novel").addEventListener("change", e => { S.novel = e.target.checked; legend(); map && map.triggerRepaint(); });
$("place-det").addEventListener("toggle", () => { placeCard(); placeMarker(); });
$("search").addEventListener("input", e => { S.q = e.target.value; renderResults(); });
addEventListener("hashchange", () => { const o = parseHash(); if (ST && ST.byId[o.id]) { applyHash(o); if (o.id !== S.sp) pick(o.id); else update(true); } });
$("retry").addEventListener("click", () => location.reload());
let rzT; addEventListener("resize", () => { clearTimeout(rzT); rzT = setTimeout(() => { if (TREE && $("pickdet") && $("pickdet").open) renderBrowse(inScope()); }, 150); });
$("pickdet").addEventListener("toggle", () => { if ($("pickdet").open && TREE) renderBrowse(inScope()); });
$("search").addEventListener("keydown", e => {
  const opts = [...$("results").querySelectorAll("[data-id]")]; if (!opts.length) return; let i = opts.findIndex(o => o.getAttribute("aria-selected") === "true");
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { i = (i + (e.key === "ArrowDown" ? 1 : -1) + opts.length) % opts.length; opts.forEach(o => o.setAttribute("aria-selected", "false")); opts[i].setAttribute("aria-selected", "true"); opts[i].scrollIntoView({ block: "nearest" }); $("search").setAttribute("aria-activedescendant", opts[i].id); e.preventDefault(); }
  if (e.key === "Enter" && i >= 0) { pick(opts[i].dataset.id); $("pickdet").open = false; e.preventDefault(); }
});
function addLayers() {
  if (!map.getSource("shift")) {
    map.addSource("shift", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  }
  const first = (map.getStyle().layers.find(l => l.type === "symbol") || {}).id;                    // species colours sit under the labels
  if (!map.getLayer("species")) map.addLayer({ id: "species", type: "custom", renderingMode: "2d", onAdd: (m, g) => initGL(g), render }, first);
  const add = (l) => { if (!map.getLayer(l.id)) map.addLayer(l); };
  add({ id: "shift-case", type: "line", source: "shift", filter: ["==", "k", "l"], paint: { "line-width": 7, "line-color": "#fff" }, layout: { "line-cap": "round" } });
  add({ id: "shift-line", type: "line", source: "shift", filter: ["==", "k", "l"], paint: { "line-width": 3, "line-color": "#000" }, layout: { "line-cap": "round" } });
  add({ id: "shift-a", type: "circle", source: "shift", filter: ["==", "k", "a"], paint: { "circle-radius": 7, "circle-stroke-width": 3, "circle-color": "#fff", "circle-stroke-color": "#000" } });
  add({ id: "shift-b", type: "circle", source: "shift", filter: ["==", "k", "b"], paint: { "circle-radius": 7, "circle-stroke-width": 2, "circle-color": "#000", "circle-stroke-color": "#fff" } });
  if (!shiftTipsOn) { shiftTipsOn = true; shiftTips(); }
  styleShift(); shiftLayer();
}
let shiftTipsOn = false;
let styleOk = false, started = false;
function tryStart() { if (started || !styleOk || !S.sp || !INFO[S.sp]) return; started = true; if (!INFO[S.sp].ssps.includes(S.ssp)) S.ssp = INFO[S.sp].ssps[0]; update(true, false); }
function startMap() {
  map = new maplibregl.Map({ container: "map", style: baseStyle(), center: [-30, 30], zoom: 1.2, attributionControl: false, maxZoom: 10, minZoom: innerWidth < 600 ? 0.8 : 1.5, dragRotate: false, pitchWithRotate: false, touchPitch: false });
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
  window.__map = map;
  let styled = false;
  map.on("error", e => { const u = String((e && e.error && (e.error.message || e.error)) || ""); if (!styled && !useLand && /style|openfreemap|Failed to fetch|NetworkError|tiles/i.test(u)) { useLand = true; map.setStyle(BLANK); } });
  map.on("style.load", () => {
    styled = true; CTBASE.reset(); paintBasemap(true);
    addLayers(); window.__styleReady = (window.__styleReady || 0) + 1;
    styleOk = true;
    if (!started) tryStart(); else if (S.sp && INFO[S.sp]) loadScene(S.sp, S.ssp);
  });
  map.on("moveend", () => { if (!S.sp || !SHOWN.sp) return; const sc = sceneFiles(SHOWN.sp, SHOWN.ssp), f = levelFor(); for (const x of [useLand ? sc.land : null, sc.base, sc.scen]) if (x) visibleAll(f).forEach(([bx, by]) => entry(x, f, bx, by)); });
}
async function boot() {
  const t0 = performance.now();
  const r = await fetch(DATA + "index.json"); if (!r.ok) throw new Error("index " + r.status);
  ST = await r.json(); ST.byId = Object.fromEntries(ST.species.map(s => [s.id, s])); T.index = Math.round(performance.now() - t0);
  $("count").textContent = ST.species.length; buildTree();
  applyTheme(false); renderResults(); renderControls();
  startMap();
  const ho = parseHash(), h = ho.id, id = ST.byId[h] ? h : (ST.byId.acer_saccharum ? "acer_saccharum" : ST.species[0].id);
  const b = rec(id).bbox; map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: padFor(), duration: 0, maxZoom: 5 });
  if (ST.byId[h]) applyHash(ho);
  S.sp = id; $("pick-cur").textContent = rec(id).name;
  if (ST.byId[h]) { if (TREE && TREE.byId[id]) S.focus = TREE.byId[id].parent.key; $("pickdet").open = false; $("panel").classList.add("picked"); }
  renderResults();
  await loadInfo(id);
  window.__S = S; window.__T = T;
  tryStart();
}
boot().catch(e => { $("fatal").hidden = false; $("fatal-msg").textContent = e.message; console.error(e); });

// ---- feedback: the same private note form as the Places page (POST /api/feedback, emailed to the site's author)
let fbOpened = 0;
function fbContext() {
  const p = ["Page: Organisms"];
  if (S.sp && ST.byId[S.sp]) {
    const r = ST.byId[S.sp]; p.push(`Organism: ${r.name} (${r.sci})`, `Scenario: ${SSPN[S.ssp] || S.ssp}`, `Period: ${PERFULL()}`, `View: ${S.view}`);
  } else p.push("No organism selected");
  p.push(`Screen: ${innerWidth < 900 ? "small screen" : "desktop"}`, `Data version: ${ST.v || "?"}`);
  return p.join("\n");
}
function openFeedback(kind) {
  const d = $("fbdlg"), f = $("fbform"), m = $("fbmsg"), b = $("fbsend");
  f.reset(); m.textContent = ""; m.className = "small"; b.disabled = false; b.textContent = "Send";
  f.querySelector(`input[name=kind][value="${kind || "other"}"]`).checked = true;
  $("fbctxview").textContent = fbContext(); fbOpened = Date.now(); d.showModal(); f.message.focus();
}
async function sendFeedback(e) {
  e.preventDefault(); const f = $("fbform"), m = $("fbmsg"), b = $("fbsend"), msg = f.message.value.trim();
  if (msg.length < 3) { m.textContent = "Please write a few words."; m.className = "small err"; f.message.focus(); return; }
  b.disabled = true; m.className = "small"; m.textContent = "Sending…";
  try {
    const r = await fetch("/api/feedback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: f.kind.value, message: msg, email: f.email.value.trim(), context: f.ctx.checked ? fbContext() : "", website: f.website.value, elapsed: Date.now() - fbOpened }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.ok) { m.className = "small ok"; m.textContent = f.email.value.trim() ? "Thank you! Your note is on its way, and you may hear back." : "Thank you! Your note is on its way."; b.textContent = "Sent"; setTimeout(() => $("fbdlg").close(), 2400); }
    else { m.className = "small err"; m.innerHTML = esc(j.error || "Feedback isn't available on this copy of the site.") + (j.alt ? ` You can also <a href="${esc(j.alt)}" target="_blank" rel="noopener">open an issue on GitHub</a>.` : ""); b.disabled = false; }
  } catch (err) { m.className = "small err"; m.textContent = "Couldn't reach the server. Please try again later."; b.disabled = false; }
}
document.addEventListener("click", e => { const b = e.target.closest("[data-fb]"); if (b) { e.preventDefault(); openFeedback(b.dataset.fb); } });
$("fbform").addEventListener("submit", sendFeedback); $("fbcancel").onclick = () => $("fbdlg").close();

// ---- photo: tap the picture to see it larger, tap again (or Esc) to put it back
function openPhoto(i, im) {
  const d = $("photodlg"), img = $("photoimg");
  img.alt = i.name; img.src = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(im.file)}?width=1280`;
  $("photocap").innerHTML = `${esc(i.name)}. Photo: ${esc(artistName(im.artist))}, <a href="${esc(im.licence_url || im.page)}" rel="noopener">${esc(im.licence)}</a>, via <a href="${esc(im.page)}" rel="noopener">Wikimedia Commons</a>`;
  d.showModal(); d.tabIndex = -1; d.focus({ preventScroll: true });
}
$("photodlg").addEventListener("click", e => { if (!e.target.closest("a")) $("photodlg").close(); });
$("photodlg").addEventListener("close", () => { $("photoimg").removeAttribute("src"); });
