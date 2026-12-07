{
const $ = id => document.getElementById(id);
// 版本號統一寫在 changelog.js 的 APP_VERSION（同步改 version.json、sw.js 第一行）
const APP_V = window.APP_VERSION || "0.0.0";
const verCmp = (x, y) => { const p = s => String(typeof s === "number" ? "0.0." + s : (s || "0")).split(".").map(n => parseInt(n, 10) || 0);
  const A = p(x), B = p(y); for (let i = 0; i < 3; i++) { if ((A[i]||0) !== (B[i]||0)) return (A[i]||0) - (B[i]||0); } return 0; };
const MAX = 6, ROUNDS = 6, CHOOSE_MS = 15000, REVEAL_MS = 5000;
const COLORS = ["#000000","#6b6b6b","#bdbdbd","#ffffff","#e63946","#ff8fab","#ff9f1c","#ffd23f",
                "#f5c9a6","#c68642","#8d5524","#8ac926","#2a9d3f","#1b5e20","#8ecae6","#3a86ff","#1d3557","#8338ec"];
const SIZES = [4, 10, 22];
// 題庫：種類 → 詞
const CATOF = new Map();
Object.entries(window.WORD_CATS || {}).forEach(([cat, str]) => String(str).split(/\s+/).forEach(w => { if (w && !CATOF.has(w)) CATOF.set(w, cat); }));
const WORDS = [...CATOF.keys()];
const ls = { get(k){ try{return localStorage.getItem(k)}catch(e){return null} }, set(k,v){ try{localStorage.setItem(k,v)}catch(e){} } };
// 每支手機記住看過的答案（16384 位元的雜湊表，約 2 KB），出題時排除全房間的人看過的
const SEEN_BITS = 16384;
const wordHash = w => { let h = 2166136261; for (const ch of String(w)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) % SEEN_BITS; };
const b64ToBytes = s => { try { const bin = atob(s || ""); const u = new Uint8Array(SEEN_BITS / 8); for (let i = 0; i < Math.min(bin.length, u.length); i++) u[i] = bin.charCodeAt(i); return u; } catch (e) { return new Uint8Array(SEEN_BITS / 8); } };
const bytesToB64 = u => { let s = ""; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); };
let mySeen = b64ToBytes(ls.get("dg_seen"));
const seenHas = (u, w) => { const i = wordHash(w); return (u[i >> 3] >> (i & 7)) & 1; };
let seenUpT = 0;
function markSeen(w){
  if (!w || seenHas(mySeen, w)) return;
  const i = wordHash(w); mySeen[i >> 3] |= 1 << (i & 7);
  const s = bytesToB64(mySeen); ls.set("dg_seen", s);
  clearTimeout(seenUpT); seenUpT = setTimeout(() => { if (R) R.child("players/"+pid+"/seen").set(s); if (typeof xferSync === "function") xferSync(); }, 800);
}
const hitWord = (x, w) => String(x).trim().toLowerCase() === String(w).trim().toLowerCase();

const newPid = () => { const a = "abcdefghijklmnopqrstuvwxyz0123456789", r = new Uint8Array(8); (window.crypto||{getRandomValues:x=>x.map(()=>Math.random()*256)}).getRandomValues(r); return "p" + [...r].map(x => a[x % 36]).join(""); };
let pid = ls.get("dg_pid");
if (!pid || !/^p[a-z0-9]{6,12}$/.test(pid)) { pid = newPid(); ls.set("dg_pid", pid); }

function toast(t){ const el=$("toast"); el.textContent=t; el.style.opacity=1; clearTimeout(toast.h); toast.h=setTimeout(()=>el.style.opacity=0,2200); }
function el(tag, cls, text){ const e=document.createElement(tag); if(cls) e.className=cls; if(text!=null) e.textContent=text; return e; }
const norm = s => String(s||"").replace(/[\s,.!?，。！？、~～「」"'`]/g,"").toLowerCase();

// ---------- Firebase ----------
const cfg = window.FIREBASE_CONFIG || {};
if (!cfg.databaseURL || /YOUR_/.test(cfg.databaseURL)) {
  $("homeErr").textContent = "尚未設定 Firebase：請編輯 firebase-config.js（見 README）";
  $("btnCreate").disabled = $("btnQuick").disabled = true;
}
let db = null, offset = 0;
try {
  firebase.initializeApp(cfg);
  db = firebase.database();
  db.ref(".info/serverTimeOffset").on("value", s => offset = s.val() || 0);
} catch (e) { console.error(e); }
const now = () => Date.now() + offset;

// ---------- state ----------
let R = null, code = "";
let meta = null, players = {}, game = null, strokes = {}, live = null, chat = [];
let lastSent = "", knownWord = "", knownTurn = -1;   // 猜對的人自己知道答案（就是他剛剛打的）
let chatQ = null, fxQ = null, used = new Set(), isHost = false, hostOff = [], lockKey = "";
let tool = { c: COLORS[0], w: SIZES[1], erase: false };

// ---------- home ----------
$("name").value = ls.get("dg_name") || "";
const qp = new URLSearchParams(location.search).get("r");
let isPub = ls.get("dg_pub") !== "0";
let busy = false;
let invite = (qp && /^\d{4}$/.test(qp)) ? qp : "";

function getName(){
  const n = $("name").value.trim().slice(0,10);
  if (!n) { $("homeErr").textContent = "請先輸入暱稱"; $("name").focus(); return null; }
  if (ls.get("dg_name") !== n) { ls.set("dg_name", n); xferSync(); }
  return n;
}
// ---------- 頭像 ----------
const AVS = ["🐱","🐶","🐰","🐼","🦊","🐸","🐯","🐷","🐵","🐧","🦄","🐻","🐨","🐹","🐮","🐔","🐙","🦖","🐳","🦉","👻","🤖","👽","🎃"];
let myAv = ls.get("dg_av");
if (!myAv) { myAv = "e:" + AVS[Math.floor(Math.random()*AVS.length)]; ls.set("dg_av", myAv); }
function avEl(av){
  const sp = el("span","av");
  if (typeof av === "string" && av.startsWith("data:image/")) { const im = document.createElement("img"); im.src = av; im.alt = ""; sp.appendChild(im); }
  else sp.textContent = (typeof av === "string" && av.startsWith("e:")) ? av.slice(2) : "🙂";
  return sp;
}
function paintMe(){ const b = $("avMe"); const n = avEl(myAv); b.replaceWith(n); n.id = "avMe"; }
function setAv(v){
  myAv = v; ls.set("dg_av", v); paintMe(); paintGrid(); xferSync();
  if (R) R.child("players/"+pid+"/av").set(v);
}
function paintGrid(){
  const g = $("avGrid"); g.textContent = "";
  AVS.forEach(e => { const b = el("button", myAv === "e:"+e ? "on" : null, e); b.type = "button"; b.setAttribute("aria-label","頭像 "+e); b.onclick = () => setAv("e:"+e); g.appendChild(b); });
}
$("avBtn").onclick = () => { paintGrid(); $("avPick").classList.remove("hide"); };
$("avClose").onclick = () => $("avPick").classList.add("hide");
$("avPick").onclick = e => { if (e.target === $("avPick")) $("avPick").classList.add("hide"); };
$("avFile").onchange = e => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  const url = URL.createObjectURL(f), im = new Image();
  im.onload = () => {
    const S = 96, c = document.createElement("canvas"); c.width = c.height = S;
    const k = Math.min(im.width, im.height), cx = c.getContext("2d");
    cx.drawImage(im, (im.width-k)/2, (im.height-k)/2, k, k, 0, 0, S, S);
    URL.revokeObjectURL(url);
    setAv(c.toDataURL("image/jpeg", 0.75));
    $("avPick").classList.add("hide"); toast("頭像已更新");
  };
  im.onerror = () => { URL.revokeObjectURL(url); toast("這張圖片讀不到，換一張試試"); };
  im.src = url;
};
paintMe();

// ---------- 戰績 ----------
let stats = (() => { try { return Object.assign({ g:0, w:0, s:0, c:0, d:0 }, JSON.parse(ls.get("dg_stats") || "{}")); } catch (e) { return { g:0, w:0, s:0, c:0, d:0 }; } })();
function paintStats(){
  $("stats").textContent = stats.g ? `戰績：${stats.g} 局・${stats.w} 勝・累積 ${stats.s} 分・猜對 ${stats.c} 題` : "戰績：還沒玩過";
}
function addStat(k, v){ stats[k] = (stats[k] || 0) + v; ls.set("dg_stats", JSON.stringify(stats)); paintStats(); xferSync(); }
paintStats();

// ---------- 引繼碼（換手機） ----------
const XA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
let myCode = ls.get("dg_xcode") || "";
const fmtCode = c => c.slice(0,4) + "-" + c.slice(4);
const cleanCode = s => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
async function sha(s){
  try { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2,"0")).join(""); }
  catch (e) { let h = 5381; for (const ch of s) h = (h * 33 ^ ch.charCodeAt(0)) >>> 0; return "x" + h.toString(16); }
}
const profile = () => ({ pid, name: ls.get("dg_name") || "", av: myAv, seen: bytesToB64(mySeen), stats, friends, fout: fOut });
let xferT = 0;
function xferSync(){
  if (!myCode || !db) return;
  clearTimeout(xferT);
  xferT = setTimeout(async () => {
    try {
      const ref = db.ref("xfer/" + myCode), s = await ref.child("pin").get();
      if (!s.exists()) return moved();            // 已經被新手機用掉 → 這支換新身分
      ref.child("data").set(profile());
    } catch (e) {}
  }, 1500);
}
function moved(){
  myCode = ""; ls.set("dg_xcode", "");
  if (ls.get("dg_moved_from") === pid) return;
  // 舊手機：換成全新身分，避免兩支手機同一個身分
  pid = newPid(); ls.set("dg_pid", pid);
  stats = { g:0, w:0, s:0, c:0, d:0 }; ls.set("dg_stats", "{}"); friends = {}; ls.set("dg_friends", "{}"); fOut = {}; ls.set("dg_fout", "{}"); fIn = {}; renderFriends(); mySeen = new Uint8Array(SEEN_BITS / 8); ls.set("dg_seen", "");
  paintStats(); toast("你的資料已經搬到其他手機，這支手機改用新身分");
  $("myFc").textContent = myFc(); listenInvites(); listenRequests();
}
const xErr = t => { $("xErr").textContent = t || ""; };
function xTab(tab){
  document.querySelectorAll(".xtabs button").forEach(b => b.classList.toggle("on", b.dataset.t === tab));
  $("xMake").classList.toggle("hide", tab !== "make"); $("xUse").classList.toggle("hide", tab !== "use"); xErr();
}
document.querySelectorAll(".xtabs button").forEach(b => b.onclick = () => xTab(b.dataset.t));
$("btnXfer").onclick = () => {
  xTab("make"); $("xfer").classList.remove("hide");
  if (myCode) { $("xCode").textContent = fmtCode(myCode); $("xShow").classList.remove("hide"); $("xGen").textContent = "改用新密碼重新產生"; }
  else { $("xShow").classList.add("hide"); $("xGen").textContent = "產生引繼碼"; }
};
$("xClose").onclick = () => $("xfer").classList.add("hide");
$("xfer").onclick = e => { if (e.target === $("xfer")) $("xfer").classList.add("hide"); };
$("xGen").onclick = async () => {
  const pin = $("xPin1").value.trim();
  if (!/^\d{4}$/.test(pin)) return xErr("密碼要 4 位數字");
  if (!db) return xErr("尚未連線");
  xErr(); $("xGen").disabled = true;
  try {
    if (myCode) await db.ref("xfer/" + myCode).remove();   // 舊碼作廢
    let c = "";
    for (let i = 0; i < 6; i++) {
      c = Array.from(crypto.getRandomValues(new Uint8Array(8)), x => XA[x % XA.length]).join("");
      if (!(await db.ref("xfer/" + c + "/pin").get()).exists()) break;
    }
    await db.ref("xfer/" + c).set({ pin: await sha(c + ":" + pin), data: profile(), t: firebase.database.ServerValue.TIMESTAMP });
    myCode = c; ls.set("dg_xcode", c);
    $("xCode").textContent = fmtCode(c); $("xShow").classList.remove("hide"); $("xGen").textContent = "改用新密碼重新產生"; $("xPin1").value = "";
  } catch (e) { console.error(e); xErr("產生失敗，請檢查網路"); }
  $("xGen").disabled = false;
};
$("xCopy").onclick = async () => { try { await navigator.clipboard.writeText("你畫我猜引繼碼 " + $("xCode").textContent); toast("已複製"); } catch (e) { toast("請長按引繼碼自己複製"); } };
let xTries = 0;
$("xLoad").onclick = async () => {
  const c = cleanCode($("xCodeIn").value), pin = $("xPin2").value.trim();
  if (c.length !== 8) return xErr("引繼碼是 8 個英數字");
  if (!/^\d{4}$/.test(pin)) return xErr("密碼要 4 位數字");
  if (xTries >= 5) return xErr("錯太多次了，請稍後再試");
  if (!db) return xErr("尚未連線");
  xErr(); $("xLoad").disabled = true;
  try {
    const s = await db.ref("xfer/" + c).get();
    if (!s.exists()) { xErr("找不到這組引繼碼，可能打錯或已經用過"); }
    else if (s.val().pin !== await sha(c + ":" + pin)) { xTries++; xErr("密碼錯誤"); }
    else {
      const d = s.val().data || {};
      await db.ref("xfer/" + c).remove();                  // 用過就失效
      if (d.pid) { ls.set("dg_pid", d.pid); ls.set("dg_moved_from", ""); }
      if (d.name) ls.set("dg_name", d.name);
      if (d.av) ls.set("dg_av", d.av);
      if (d.seen) ls.set("dg_seen", d.seen);
      if (d.stats) ls.set("dg_stats", JSON.stringify(d.stats));
      if (d.friends) ls.set("dg_friends", JSON.stringify(d.friends));
      if (d.fout) ls.set("dg_fout", JSON.stringify(d.fout));
      ls.set("dg_xcode", "");
      toast("搬家完成！");
      setTimeout(() => location.reload(), 700);
    }
  } catch (e) { console.error(e); xErr("讀取失敗，請檢查網路"); }
  $("xLoad").disabled = false;
};
// 這支手機如果之前產生過引繼碼，打開時確認還有沒有效
setTimeout(xferSync, 2000);

// ---------- 好友 ----------
var friends = (() => { try { return JSON.parse(ls.get("dg_friends") || "{}") || {}; } catch (e) { return {}; } })();
const fOnline = {}, fSubs = {};
const myFc = () => pid.slice(1).toUpperCase();
const fcToPid = s => "p" + String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
function saveFriends(){ ls.set("dg_friends", JSON.stringify(friends)); xferSync(); subFriends(); renderFriends(); }
function addFriend(fp, name, av){
  if (!fp || fp === pid) return false;
  const had = !!friends[fp];
  friends[fp] = { n: name || (friends[fp] && friends[fp].n) || "好友", a: av || (friends[fp] && friends[fp].a) || "" };
  saveFriends(); return !had;
}
// 好友邀請：送出後對方同意才成為好友；對方不在線也會保留，下次打開就看得到
var fOut = (() => { try { return JSON.parse(ls.get("dg_fout") || "{}") || {}; } catch (e) { return {}; } })();
let fIn = {};
const myEmo = () => (typeof myAv === "string" && myAv.startsWith("e:")) ? myAv.slice(2) : "";
const meCard = () => ({ n: ls.get("dg_name") || "", a: myEmo(), t: now() });
function saveOut(){ ls.set("dg_fout", JSON.stringify(fOut)); xferSync(); renderFriends(); }
async function requestFriend(fp, name, av){
  if (!fp || fp === pid || !db) return "";
  if (friends[fp]) return "「" + (friends[fp].n || name || "") + "」已經是好友了";
  if (fIn[fp]) { acceptFriend(fp); return "你們成為好友了！"; }          // 對方也邀請過你 → 直接成為好友
  await db.ref("freq/"+fp+"/"+pid).set(meCard());
  fOut[fp] = { n: name || "", a: av || "", t: Date.now() }; saveOut();
  return "已送出好友邀請" + (name ? "給「" + name + "」" : "") + "，等對方接受";
}
function acceptFriend(fp){
  const v = fIn[fp] || {};
  addFriend(fp, v.n, v.a);
  db.ref("freq/"+pid+"/"+fp).remove();
  db.ref("facc/"+fp+"/"+pid).set(meCard());
  delete fOut[fp]; saveOut();
}
function rejectFriend(fp){ db.ref("freq/"+pid+"/"+fp).remove(); }
function cancelRequest(fp){ db.ref("freq/"+fp+"/"+pid).remove(); delete fOut[fp]; saveOut(); }
let reqRefs = [];
function listenRequests(){
  if (!db) return;
  reqRefs.forEach(r => r.off()); reqRefs = [];
  const inRef = db.ref("freq/"+pid), accRef = db.ref("facc/"+pid);
  let first = true;
  inRef.on("value", s => {
    const v = s.val() || {}, before = Object.keys(fIn).length;
    fIn = v;
    // 對方把你刪了又重加：你這邊本來就是好友 → 自動接受
    Object.keys(v).forEach(k => { if (friends[k]) { acceptFriend(k); delete v[k]; } });
    renderFriends();
    if (!first && Object.keys(v).length > before) { sfx.join(); toast("收到新的好友邀請"); }
    first = false;
  });
  accRef.on("child_added", s => {
    const v = s.val() || {}, fp = s.key;
    addFriend(fp, v.n, v.a); delete fOut[fp]; saveOut(); s.ref.remove();
    toast("「" + (v.n || "好友") + "」接受了你的好友邀請"); sfx.ding();
  });
  reqRefs = [inRef, accRef];
}
setTimeout(listenRequests, 900);

function subFriends(){
  if (!db) return;
  Object.keys(fSubs).forEach(fp => { if (!friends[fp]) { db.ref("online/"+fp).off("value", fSubs[fp]); delete fSubs[fp]; delete fOnline[fp]; } });
  Object.keys(friends).forEach(fp => {
    if (fSubs[fp]) return;
    fSubs[fp] = db.ref("online/"+fp).on("value", s => {
      const v = s.val(); fOnline[fp] = v;
      if (v && v.n && friends[fp] && (friends[fp].n !== v.n || friends[fp].a !== v.a)) { friends[fp].n = v.n; friends[fp].a = v.a || ""; ls.set("dg_friends", JSON.stringify(friends)); }
      renderFriends();
    });
  });
}
function renderFriends(){
  const box = $("fList"); if (!box) return; box.textContent = "";
  const t = now(), ids = Object.keys(friends);
  const inIds = Object.keys(fIn || {}).filter(fp => !friends[fp]);
  const outIds = Object.keys(fOut || {}).filter(fp => !friends[fp]);
  $("fTitle").textContent = inIds.length ? "好友（" + inIds.length + " 個邀請）" : "好友";
  inIds.forEach(fp => {
    const v = fIn[fp] || {}, row = el("div","friend req");
    row.appendChild(avEl(v.a ? "e:" + v.a : ""));
    const info = el("div","fi"); info.appendChild(el("b", null, v.n || "玩家")); info.appendChild(el("small", null, "想加你好友")); row.appendChild(info);
    const ok = el("button","alt","接受"); ok.onclick = () => { acceptFriend(fp); toast("你和「" + (v.n || "") + "」成為好友了"); };
    const no = el("button", null, "拒絕"); no.onclick = () => rejectFriend(fp);
    row.appendChild(ok); row.appendChild(no); box.appendChild(row);
  });
  outIds.forEach(fp => {
    const v = fOut[fp] || {}, row = el("div","friend wait");
    row.appendChild(avEl(v.a ? "e:" + v.a : ""));
    const info = el("div","fi"); info.appendChild(el("b", null, v.n || "好友碼 " + fp.slice(1).toUpperCase())); info.appendChild(el("small", null, "等待對方接受")); row.appendChild(info);
    const c = el("button","fx","取消"); c.onclick = () => cancelRequest(fp); row.appendChild(c);
    box.appendChild(row);
  });
  if (!ids.length) { if (!inIds.length && !outIds.length) box.appendChild(el("p","empty","還沒有好友。在房間裡點別人的名字，或輸入好友碼送出邀請")); return; }
  const live = fp => { const o = fOnline[fp]; return o && t - (o.t || 0) < 45000 ? o : null; };
  ids.sort((x, y) => (live(y) ? 1 : 0) - (live(x) ? 1 : 0) || String(friends[x].n).localeCompare(String(friends[y].n)));
  ids.forEach(fp => {
    const f = friends[fp], o = live(fp), row = el("div","friend");
    const dot = el("i","dot"+(o ? " on" : "")); row.appendChild(dot);
    row.appendChild(avEl(f.a ? "e:" + f.a : ""));
    const info = el("div","fi"); info.appendChild(el("b", null, f.n || "好友"));
    info.appendChild(el("small", null, !o ? "離線" : o.r ? "在房間 " + o.r + "・" + (o.ph === "lobby" ? "等待中" : "遊戲中") + "・" + (o.c || 1) + "/" + MAX : "在線上"));
    row.appendChild(info);
    if (o && o.r) {
      const b = el("button", (o.c || 1) >= MAX ? null : "alt", (o.c || 1) >= MAX ? "已滿" : "一起玩");
      b.disabled = (o.c || 1) >= MAX || (R && code === o.r);
      b.onclick = async () => { const n = getName(); if (!n || busy) return; setBusy(true); $("homeErr").textContent = "";
        try { await joinCode(o.r, n); } catch (e) { $("homeErr").textContent = "加入失敗，請檢查網路"; } setBusy(false); };
      row.appendChild(b);
    }
    const x = el("button","fx","✕"); x.setAttribute("aria-label","刪除好友 " + (f.n || ""));
    x.onclick = () => { if (x.dataset.sure) { delete friends[fp]; saveFriends(); } else { x.dataset.sure = 1; x.textContent = "刪除?"; setTimeout(() => { delete x.dataset.sure; x.textContent = "✕"; }, 2500); } };
    row.appendChild(x);
    box.appendChild(row);
  });
}
$("myFc").textContent = myFc();
$("fcCopy").onclick = async () => { try { await navigator.clipboard.writeText("加我好友！你畫我猜好友碼 " + myFc()); toast("已複製好友碼"); } catch (e) { toast("好友碼：" + myFc()); } };
$("fcAdd").onclick = async () => {
  const fp = fcToPid($("fcIn").value);
  if (fp.length < 6) return toast("好友碼格式不對");
  if (fp === pid) return toast("這是你自己的好友碼");
  try {
    const s = db ? await db.ref("online/"+fp).get() : null, v = s && s.val();
    toast(await requestFriend(fp, v && v.n, v && v.a)); $("fcIn").value = "";
  } catch (e) { toast("送出失敗，請檢查網路"); }
};
// ---------- 邀請好友一起玩 ----------
const invSentAt = {};
function renderInvite(){
  const box = $("invList"); box.textContent = "";
  const t = now(), ids = Object.keys(friends);
  if (!ids.length) { box.appendChild(el("p","empty","還沒有好友。點房間裡別人的名字，或在首頁輸入好友碼就能加")); return; }
  const live = fp => { const o = fOnline[fp]; return o && t - (o.t || 0) < 45000 ? o : null; };
  ids.sort((x, y) => (live(y) ? 1 : 0) - (live(x) ? 1 : 0));
  ids.forEach(fp => {
    const f = friends[fp], o = live(fp), row = el("div","friend");
    row.appendChild(el("i","dot"+(o ? " on" : ""))); row.appendChild(avEl(f.a ? "e:" + f.a : ""));
    const info = el("div","fi"); info.appendChild(el("b", null, f.n || "好友"));
    const here = o && o.r === code;
    info.appendChild(el("small", null, !o ? "離線" : here ? "已經在這個房間" : o.r ? "在其他房間（" + o.r + "）" : "在線上"));
    row.appendChild(info);
    const recent = Date.now() - (invSentAt[fp] || 0) < 15000;
    const b = el("button", !here && !recent ? "alt" : null, recent ? "已邀請" : "邀請");
    b.disabled = here || recent || Object.keys(players).length >= MAX;
    b.onclick = () => {
      if (!db || !R) return;
      const emo = typeof myAv === "string" && myAv.startsWith("e:") ? myAv.slice(2) : "";
      db.ref("finv/"+fp+"/"+pid).set({ n: ls.get("dg_name") || "", a: emo, r: code, t: now() });
      invSentAt[fp] = Date.now(); toast("已邀請「" + (f.n || "") + "」"); renderInvite();
      setTimeout(renderInvite, 15100);
    };
    row.appendChild(b); box.appendChild(row);
  });
}
// 收到邀請
let invNow = null, invHideT = 0;
async function showInvite(from, v){
  if (!v || !v.r || now() - (v.t || 0) > 10*60000 || (R && code === v.r)) { if (db) db.ref("finv/"+pid+"/"+from).remove(); return; }
  try {   // 房間還在、還有空位才顯示
    const pl = (await db.ref("rooms/"+v.r+"/players").get()).val();
    if (!pl || Object.keys(pl).length >= MAX) { db.ref("finv/"+pid+"/"+from).remove(); return; }
  } catch (e) {}
  invNow = { from, r: v.r, n: v.n };
  const av = $("invAv"); av.textContent = ""; av.appendChild(avEl(v.a ? "e:" + v.a : ""));
  $("invTitle").textContent = (v.n || "好友") + " 邀請你一起玩";
  $("invSub").textContent = "房間 " + v.r + (R ? "・會離開目前的房間" : "");
  $("invCard").classList.remove("hide"); sfx.join();
  clearTimeout(invHideT); invHideT = setTimeout(() => closeInvite(), 30000);
}
function closeInvite(){ $("invCard").classList.add("hide"); if (invNow && db) db.ref("finv/"+pid+"/"+invNow.from).remove(); invNow = null; }
$("invNo").onclick = closeInvite;
$("invGo").onclick = async () => {
  if (!invNow) return;
  const r = invNow.r; closeInvite();
  if (R) leave();
  const n = ls.get("dg_name") || $("name").value.trim();
  if (!n) { $("code").value = r; toast("先輸入暱稱，再按「加入房間」"); invite = r; setBusy(false); $("name").focus(); return; }
  setBusy(true); $("homeErr").textContent = "";
  try { await joinCode(r, n); } catch (e) { $("homeErr").textContent = "加入失敗，請檢查網路"; }
  setBusy(false);
};
let invRef = null;
function listenInvites(){
  if (!db) return;
  if (invRef) invRef.off();
  invRef = db.ref("finv/"+pid);
  invRef.on("child_added", s => showInvite(s.key, s.val()));
  invRef.on("child_changed", s => showInvite(s.key, s.val()));
}
setTimeout(listenInvites, 900);

// 自己的在線狀態：好友看得到你在不在線、在哪個房間
function pushOnline(){
  if (!db || document.hidden) return;
  const emo = typeof myAv === "string" && myAv.startsWith("e:") ? myAv.slice(2) : "";
  const ref = db.ref("online/"+pid);
  ref.set({ n: ls.get("dg_name") || "", a: emo, r: R ? code : "", ph: game ? game.phase : "", c: Object.keys(players || {}).length, t: now() });
  ref.onDisconnect().remove();
}
setInterval(pushOnline, 15000);
setTimeout(() => { subFriends(); renderFriends(); pushOnline(); }, 800);
setInterval(renderFriends, 15000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) pushOnline(); else if (db) db.ref("online/"+pid).remove(); });

function setBusy(on, label){
  busy = on;
  ["btnQuick","btnCreate"].forEach(id => $(id).disabled = on);
  $("btnQuick").textContent = on && label ? label : invite ? "加入房間 " + invite : "快速配對";
}

// 公開／私人
function paintSeg(){ document.querySelectorAll("#pubSeg button").forEach(b => b.classList.toggle("on", (b.dataset.v==="1") === isPub)); }
document.querySelectorAll("#pubSeg button").forEach(b => b.onclick = () => { isPub = b.dataset.v === "1"; ls.set("dg_pub", isPub?"1":"0"); paintSeg(); });
paintSeg();

async function createRoom(n, pub){
  let c = null;
  for (let i = 0; i < 20 && !c; i++) {
    const t = String(Math.floor(1000 + Math.random()*9000));
    const [pl, mt] = await Promise.all([db.ref("rooms/"+t+"/players").get(), db.ref("rooms/"+t+"/meta").get()]);
    const m = mt.val();
    // 有人在、或房主最近還有心跳（可能剛好全員短暫斷線）→ 換一個號碼
    if (pl.exists() || (m && now() - (m.hb || m.created || 0) < 120000)) continue;
    c = t;
  }
  if (!c) { $("homeErr").textContent = "房間太多了，請稍後再試"; return false; }
  await db.ref("rooms/"+c).set({ meta:{ host:pid, pub, drawTime:30, v: APP_V, created:firebase.database.ServerValue.TIMESTAMP }, game:{ phase:"lobby", turn:0 } });
  return enter(c, n);
}
async function joinCode(c, n, quiet){
  const m = await db.ref("rooms/"+c+"/meta").get();
  if (m.exists() && verCmp(m.val().v, APP_V) > 0) { updateNow(c); return false; }   // 房間是新版開的 → 先更新再進
  if (!m.exists()) { if (!quiet) $("homeErr").textContent = "找不到房號 " + c; return false; }
  return enter(c, n, quiet);
}

$("btnCreate").onclick = async () => {
  const n = getName(); if (!n || !db || busy) return;
  setBusy(true); $("homeErr").textContent = "";
  try { await createRoom(n, isPub); } catch (e) { console.error(e); $("homeErr").textContent = "建立失敗，請檢查網路"; }
  setBusy(false);
};

// 快速配對：找有空位的公開房間，優先「等待中」、人多的；都沒有就自動開一間公開房
$("btnQuick").onclick = async () => {
  const n = getName(); if (!n || !db || busy) return;
  if (invite) {
    const c = invite; invite = "";
    setBusy(true, "加入中…"); $("homeErr").textContent = "";
    try { await joinCode(c, n); } catch (e) { console.error(e); $("homeErr").textContent = "加入失敗，請檢查網路"; }
    setBusy(false); return;
  }
  setBusy(true, "配對中…"); $("homeErr").textContent = "";
  try {
    const list = roomsFrom((await db.ref("lobby").get()).val()).filter(r => r.n < MAX);
    for (const r of list.slice(0, 4)) { if (await joinCode(r.code, n, true)) { setBusy(false); return; } }
    await createRoom(n, true);
    toast("目前沒人，已幫你開新房間，等其他人加入");
  } catch (e) { console.error(e); $("homeErr").textContent = "配對失敗，請檢查網路"; }
  setBusy(false);
};

// 房號 4 格輸入，打滿自動加入
const codeIn = $("code"), boxes = [...document.querySelectorAll("#pin .box")];
function paintPin(){
  const v = codeIn.value, focus = document.activeElement === codeIn;
  boxes.forEach((b, i) => { b.textContent = v[i] || ""; b.classList.toggle("cur", focus && i === Math.min(v.length, 3)); });
}
codeIn.addEventListener("input", async () => {
  codeIn.value = codeIn.value.replace(/\D/g, "").slice(0, 4); paintPin();
  $("homeErr").textContent = "";
  if (codeIn.value.length === 4) {
    const n = getName(); if (!n || !db || busy) return;
    codeIn.blur(); setBusy(true);
    try { if (!(await joinCode(codeIn.value, n))) { codeIn.value = ""; paintPin(); } }
    catch (e) { console.error(e); $("homeErr").textContent = "加入失敗，請檢查網路"; }
    setBusy(false);
  }
});
codeIn.addEventListener("focus", paintPin); codeIn.addEventListener("blur", paintPin);
if (invite) setBusy(false);
$("ver").textContent = "版本 v" + APP_V + "・更新日誌";
$("ver").onclick = () => {
  const box = $("logBody"); box.textContent = "";
  (window.CHANGELOG || []).forEach(r => {
    const sec = el("section","logv");
    sec.appendChild(el("h3", null, "v" + r.v));
    sec.appendChild(el("small", null, r.d || ""));
    const ul = el("ul"); (r.notes || []).forEach(x => ul.appendChild(el("li", null, x))); sec.appendChild(ul);
    box.appendChild(sec);
  });
  $("logSheet").classList.remove("hide");
};
$("logClose").onclick = () => $("logSheet").classList.add("hide");
$("logSheet").onclick = e => { if (e.target === $("logSheet")) $("logSheet").classList.add("hide"); };

// ---------- 自動更新：不用停機，大家最多一分鐘內換成新版 ----------
let updating = false;
function updateNow(joinCode_){
  // 防止迴圈：剛更新過 2 分鐘內不再重整
  const last = Number(ls.get("dg_upd_at") || 0);
  if (Date.now() - last < 120000) return;
  ls.set("dg_upd_at", String(Date.now()));
  updating = true;
  if (joinCode_) ls.set("dg_autojoin", JSON.stringify({ c: joinCode_, t: Date.now() }));
  toast("更新到新版本…");
  setTimeout(async () => {
    try { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.map(r => r.update())); } catch (e) {}
    location.reload();
  }, 600);
}
let newerV = 0;
async function checkVersion(){
  try {
    const r = await fetch("version.json?t=" + Date.now(), { cache: "no-store" });
    if (!r.ok) return;
    const v = (await r.json()).version;
    if (v && verCmp(v, APP_V) > 0) newerV = v;
  } catch (e) {}
  maybeUpdate();
}
function maybeUpdate(){
  if (!newerV) return;
  if (!R) return updateNow("");                                         // 在首頁：直接更新
  if (game && (game.phase === "lobby" || game.phase === "end")) {       // 在房間：等回到大廳或這局結束
    const c = code; leaveForUpdate(); updateNow(c);
  }
}
function leaveForUpdate(){ /* 不主動離開：重新整理後幾秒內自動回來，分數保留，不會被說離開 */ }
setInterval(checkVersion, 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkVersion(); });
setTimeout(checkVersion, 3000);
// 更新完自動回到原本的房間
(() => {
  let aj = null; try { aj = JSON.parse(ls.get("dg_autojoin") || "null"); } catch (e) {}
  ls.set("dg_autojoin", "");
  if (!aj || !aj.c || Date.now() - aj.t > 60000) return;
  const n = ls.get("dg_name"); if (!n) return;
  setTimeout(async () => { try { await joinCode(aj.c, n, true); } catch (e) {} }, 1200);
})();

// 公開房間列表
const PH = { lobby:"等待中", choose:"遊戲中", draw:"遊戲中", reveal:"遊戲中", end:"結算中" };
function roomsFrom(v){
  const t = now();
  return Object.entries(v || {}).map(([code, r]) => Object.assign({ code }, r))
    .filter(r => /^\d{4}$/.test(r.code) && r.pub !== false && r.n > 0 && t - (r.t||0) < 90000)
    .sort((x, y) => ((x.ph==="lobby")?0:1) - ((y.ph==="lobby")?0:1) || y.n - x.n);
}
function renderRooms(v){
  const list = roomsFrom(v), box = $("roomList");
  $("roomCount").textContent = list.length ? list.length + " 間" : "";
  box.textContent = "";
  if (!list.length) { box.appendChild(el("p","empty","目前沒有公開房間，按「快速配對」開一間吧")); return; }
  list.slice(0, 20).forEach(r => {
    const row = el("div","room"), info = el("div","rm");
    info.appendChild(el("b", null, (r.h || "玩家") + " 的房間"));
    const sm = el("small", null, "房號 " + r.code + "・" + (PH[r.ph] || "等待中") + "・");
    sm.appendChild(el("span","dots","●".repeat(r.n) + "○".repeat(Math.max(0, MAX - r.n))));
    info.appendChild(sm);
    const full = r.n >= MAX, b = el("button", full ? null : "alt", full ? "已滿" : "加入");
    b.disabled = full;
    b.onclick = async () => {
      const n = getName(); if (!n || busy) return;
      setBusy(true); $("homeErr").textContent = "";
      try { await joinCode(r.code, n); } catch (e) { console.error(e); $("homeErr").textContent = "加入失敗，請檢查網路"; }
      setBusy(false);
    };
    row.appendChild(info); row.appendChild(b); box.appendChild(row);
  });
}
let lobbyVal = null, lastSweep = 0;
async function sweep(v){
  if (!db || Date.now() - lastSweep < 60000) return;
  lastSweep = Date.now();
  const t = now();
  for (const [c, r] of Object.entries(v || {}).slice(0, 200)) {
    if (!/^\d{4}$/.test(c) || t - ((r && r.t) || 0) < 15*60000) continue;
    try {
      const pl = await db.ref("rooms/"+c+"/players").get();
      if (!pl.exists()) { db.ref("rooms/"+c).remove(); db.ref("lobby/"+c).remove(); }
    } catch (e) {}
  }
}
if (db) db.ref("lobby").on("value", s => { lobbyVal = s.val(); renderRooms(lobbyVal); sweep(lobbyVal); });
setInterval(() => { if (!R) renderRooms(lobbyVal); }, 15000);

async function enter(c, n, quiet){
  const ref = db.ref("rooms/"+c);
  let why = "";
  const same = x => String(x || "").trim().toLowerCase() === n.trim().toLowerCase();
  const res = await ref.child("players").transaction(pl => {
    pl = pl || {}; why = "";
    if (Object.entries(pl).some(([k, v]) => k !== pid && v && same(v.name))) { why = "name"; return; }   // 同房間名字不能重複
    if (pl[pid]) { pl[pid].name = n; pl[pid].av = myAv; pl[pid].seen = bytesToB64(mySeen); return pl; }
    if (Object.keys(pl).length >= MAX) { why = "full"; return; }          // 房間已滿 → 中止
    pl[pid] = { name:n, av: myAv, joined: now(), hb: now(), score: Number(ls.get("dg_sc_"+c)||0), seen: bytesToB64(mySeen) };
    return pl;
  });
  if (!res.committed) {
    if (!quiet) $("homeErr").textContent = why === "name" ? "這個房間已經有人叫「" + n + "」，換個暱稱吧" : "房間已滿（最多 "+MAX+" 人）";
    return false;
  }
  ref.child("players/"+pid).onDisconnect().remove();
  R = ref; code = c;
  history.replaceState(null, "", "?r="+c);
  $("home").classList.add("hide"); $("game").classList.remove("hide");
  $("inst").classList.add("hide");
  $("gCode").textContent = c;
  listen();
  setTimeout(pushOnline, 500);
  return true;
}

function leave(){
  const ref = R, wasHost = isHost, c0 = code; R = null;
  setHost(false);
  const last = Object.keys(players).filter(p => p !== pid).length === 0;
  lobbyLast = "";
  if (c0) ls.set("dg_sc_"+c0, "0");   // 自己按離開 → 不保留分數
  if (ref) {
    ["meta","players","game","strokes","live","chat","used","inbox","bye"].forEach(k=>ref.child(k).off());
    if (chatQ) chatQ.off(); chatQ = null;
    if (fxQ) fxQ.off(); fxQ = null;
    ref.child("players/"+pid).onDisconnect().cancel();
    if (last) { ref.remove(); db.ref("lobby/"+c0).remove(); }   // 最後一個人離開 → 整間房清掉
    else if (players[pid]) { ref.update({ ["players/"+pid]: null, ["bye/"+pid]: true }); ref.child("chat").push({ k:"sys", x:(ls.get("dg_name") || "玩家") + " 離開了房間", t: now() }); }
  }
  meta=null; players={}; game=null; strokes={}; live=null; chat=[];
  history.replaceState(null, "", location.pathname);
  setTimeout(pushOnline, 300);
  $("game").classList.add("hide"); $("home").classList.remove("hide");
}
$("btnLeave").onclick = () => { if (confirmLeave()) leave(); };
function confirmLeave(){ if (!game || game.phase==="lobby" || game.phase==="end") return true; if ($("btnLeave").dataset.sure) return true; $("btnLeave").dataset.sure=1; $("btnLeave").textContent="確定?"; setTimeout(()=>{delete $("btnLeave").dataset.sure;$("btnLeave").textContent="離開"},2500); return false; }
$("btnShare").onclick = () => { renderInvite(); $("invSheet").classList.remove("hide"); };
$("invClose").onclick = () => $("invSheet").classList.add("hide");
$("invSheet").onclick = e => { if (e.target === $("invSheet")) $("invSheet").classList.add("hide"); };
const roomUrl = () => location.origin + location.pathname + "?r=" + code + "&openExternalBrowser=1";
$("invCopy").onclick = async () => {
  try { await navigator.clipboard.writeText("來玩你畫我猜！房號 " + code + " " + roomUrl()); toast("連結已複製，貼給朋友就好"); }
  catch (e) { toast("房號：" + code); }
};
$("invLink").onclick = async () => {
  const url = roomUrl();
  const text = "來玩你畫我猜！房號 " + code;
  try { if (navigator.share) { await navigator.share({ title:"你畫我猜", text, url }); return; } } catch(e){ return; }
  try { await navigator.clipboard.writeText(text + " " + url); toast("邀請連結已複製"); } catch(e){ toast("房號：" + code); }
};

// ---------- listeners ----------
let soundReady = false, lastCount = 0, endCounted = "", sawPlay = "";
function listen(){
  soundReady = false; setTimeout(() => { soundReady = true; }, 1500);
  R.child("meta").on("value", s => { meta = s.val(); if (!meta) { toast("房間已關閉"); leave(); return; } checkHost(); render(); });
  R.child("players").on("value", s => {
    players = s.val() || {};
    if (players[pid]) { lastInRoomAt = Date.now(); myJoined = players[pid].joined; ls.set("dg_sc_"+code, String(players[pid].score||0)); }
    if (R && !players[pid] && game && (document.hidden || awayTooLong())) { if (!document.hidden) kickHome(); return; }
    if (R && !players[pid] && game) { // 短暫斷線被移除，馬上加回並保留分數與順序
      R.child("players/"+pid).set({ name: ls.get("dg_name")||"玩家", av: myAv, joined: myJoined || now(), hb: now(), score: Number(ls.get("dg_sc_"+code)||0), seen: bytesToB64(mySeen) });
      R.child("players/"+pid).onDisconnect().remove();
    }
    const cnt = Object.keys(players).length; if (soundReady && cnt > lastCount) sfx.join(); lastCount = cnt;
    checkHost(); render();
  });
  R.child("game").on("value", s => {
    const prev = game && (game.phase + ":" + game.turn + ":" + game.drawer);
    game = s.val() || { phase:"lobby" };
    if (prev !== game.phase + ":" + game.turn + ":" + game.drawer) {
      processInbox(); drawerDuty();
      if (game.phase !== "reveal") clearSplats();
      if (game.phase === "lobby" || game.phase === "end") setTimeout(maybeUpdate, 1500);
      if (soundReady) {
        if (game.phase === "choose" && game.drawer === pid) sfx.turn();
        else if (game.phase === "draw") sfx.go();
        else if (game.phase === "reveal") sfx.reveal();
        else if (game.phase === "end") sfx.fanfare();
      }
      if (game.phase === "draw") sawPlay = code;
      if (game.phase === "end" && players[pid] && sawPlay === code && endCounted !== code + ":" + game.turn) {
        endCounted = code + ":" + game.turn; sawPlay = "";
        const my = players[pid].score || 0, top = Math.max(...Object.values(players).map(v => (v && v.score) || 0));
        stats.g++; stats.s += my; if (my > 0 && my === top) stats.w++;
        ls.set("dg_stats", JSON.stringify(stats)); paintStats(); xferSync();
      }
    }
    render();
  });
  R.child("inbox").on("child_added", s => processOne(s.key, s.val()));
  R.child("bye").on("value", s => { byes = s.val() || {}; });
  lastInRoomAt = Date.now(); hiddenAt = 0;
  R.child("used").on("value", s => { used = new Set(Object.keys(s.val() || {})); });
  const sr = R.child("strokes");
  sr.on("child_added", s => { strokes[s.key] = s.val(); draw(); });
  sr.on("child_removed", s => { delete strokes[s.key]; draw(); });
  R.child("live").on("value", s => { live = s.val(); draw(); });
  fxQ = R.child("fx").limitToLast(12);
  fxQ.on("child_added", s => { const f = s.val(); if (f && Math.abs(now() - (f.t||0)) < 4000) splat(f); });
  const cq = chatQ = R.child("chat").limitToLast(60);
  cq.on("child_added", s => { const m = Object.assign({ key:s.key }, s.val()); chat.push(m); renderChat();
    if (!soundReady) return;
    if (m.k === "ok" && m.p === pid) addStat("c", 1);
    if (m.k === "ok") (m.p === pid ? sfx.win() : sfx.ding()); else if ((m.k === "m" || m.k === "g") && m.p !== pid) sfx.pop(); });
  cq.on("child_removed", s => { chat = chat.filter(m=>m.key!==s.key); renderChat(); });
}

const sorted = () => Object.keys(players).sort((a,b)=>(players[a].joined||0)-(players[b].joined||0));

function checkHost(){
  if (!meta || !R) return;
  const list = sorted();
  if (list.length && !players[meta.host] && list[0] === pid) {
    R.child("meta/host").transaction(h => (h && players[h]) ? undefined : pid);
  }
  setHost(meta.host === pid);
}

// 離開畫面太久（超過 15 秒）→ 回來時直接回首頁，不再自動加回房間
let hiddenAt = 0, lastInRoomAt = Date.now();
const awayTooLong = () => (hiddenAt && Date.now() - hiddenAt > PLAYER_TIMEOUT) || Date.now() - lastInRoomAt > PLAYER_TIMEOUT;
function rejoin(){
  if (!R) return;
  R.child("players/"+pid).set({ name: ls.get("dg_name")||"玩家", av: myAv, joined: myJoined || now(), hb: now(), score: Number(ls.get("dg_sc_"+code)||0), seen: bytesToB64(mySeen) });
  R.child("players/"+pid).onDisconnect().remove();
  R.child("bye/"+pid).remove();
}
function kickHome(){ if (!R) return; leave(); toast("你離開太久，已退出房間"); }
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (R && awayTooLong()) kickHome();
  else if (R && game && !players[pid]) rejoin();
  hiddenAt = 0;
});
// 房主：有人消失超過 10 秒還沒回來（而且不是自己按離開或逾時被移出的），就在聊天室說他離開了
const roster = {}, rosterGone = {};
let byes = {};
setInterval(() => {
  if (!R || !isHost) return;
  Object.entries(players).forEach(([p, v]) => { roster[p] = (v && v.name) || roster[p] || "玩家"; delete rosterGone[p]; });
  Object.keys(roster).forEach(p => {
    if (players[p]) return;
    if (byes[p]) { delete roster[p]; delete rosterGone[p]; R.child("bye/"+p).remove(); return; }
    rosterGone[p] = rosterGone[p] || Date.now();
    if (Date.now() - rosterGone[p] > GRACE) { sys(roster[p] + " 離開了房間"); delete roster[p]; delete rosterGone[p]; }
  });
}, 1000);

// 每個玩家每 5 秒回報「我還在」；房主把超過 15 秒沒回報的人移出（關掉網頁但伺服器還沒發現的情況）
const PLAYER_TIMEOUT = 15000;
setInterval(() => { if (R && players[pid]) R.child("players/"+pid+"/hb").set(now()); }, 5000);
setInterval(() => {
  if (!R || !isHost) return;
  const t = now();
  Object.entries(players).forEach(([p, v]) => {
    if (p === pid || !v) return;
    const last = Math.max(v.hb || 0, v.joined || 0);
    if (last && t - last > PLAYER_TIMEOUT) { R.update({ ["players/"+p]: null, ["bye/"+p]: true }); sys((v.name || "玩家") + " 離開了房間"); }
  });
}, 3000);
// 關掉網頁或離開頁面時，先把自己移出房間（分數保留在手機，回來還在）
window.addEventListener("pagehide", () => {
  if (updating) return;                            // 自動更新的重新整理，不算離開
  if (db) db.ref("online/"+pid).remove();          // 關掉 App → 好友馬上看到你離線
  if (!R) return;
  const others = Object.keys(players).filter(p => p !== pid).length;
  if (others === 0) { R.remove(); db.ref("lobby/"+code).remove(); }
  else { R.update({ ["players/"+pid]: null, ["bye/"+pid]: true }); sys((ls.get("dg_name") || "玩家") + " 離開了房間"); }
});
window.addEventListener("pageshow", e => { if (e.persisted && R && awayTooLong()) return kickHome(); if (e.persisted && R && game && !players[pid]) R.child("players/"+pid).set({ name: ls.get("dg_name")||"玩家", av: myAv, joined: myJoined || now(), hb: now(), score: Number(ls.get("dg_sc_"+code)||0), seen: bytesToB64(mySeen) }); });

// 房主手機每 4 秒回報「我還在」；超過 12 秒沒回報（例如鎖屏），其他人依加入順序自動接手
setInterval(() => {
  if (!R || !meta) return;
  if (isHost) { R.child("meta/hb").set(now()); return; }
  const hb = meta.hb || 0; if (!hb) return;
  const others = sorted().filter(p => p !== meta.host), i = others.indexOf(pid);
  if (i < 0) return;
  if (now() - hb > 12000 + i * 4000) {
    const stale = meta.host;
    R.child("meta").transaction(m => {
      if (!m || m.host !== stale || now() - (m.hb||0) < 12000) return;   // 已經有人接手或房主回來了
      m.host = pid; m.hb = now(); return m;
    });
  }
}, 4000);

// ---------- host logic ----------
function setHost(on){
  if (on === isHost) return;
  isHost = on;
  hostOff.forEach(f=>f()); hostOff = [];
  if (!on || !R) return;
  const pk = R.child("pick");
  const h2 = pk.on("value", s => { const p=s.val(); if (p && game && game.phase==="choose" && p.turn===game.turn && p.by===game.drawer) startDraw(p); });
  const t = setInterval(hostTick, 400);
  hostOff.push(()=>pk.off("value",h2), ()=>clearInterval(t));
  processInbox();
}

function once(key, fn){ if (lockKey === key) return; lockKey = key; fn(); }
function sys(x){ R.child("chat").push({ k:"sys", x, t: now() }); }

// 斷線寬限：人不見了先等 10 秒，短暫切出 App 回來就不算離開
const GRACE = 10000, goneAt = {};
function gone(p){ if (players[p]) { delete goneAt[p]; return false; } goneAt[p] = goneAt[p] || Date.now(); return Date.now() - goneAt[p] > GRACE; }
let fewAt = 0;
function tooFew(){ if (sorted().length >= 2) { fewAt = 0; return false; } fewAt = fewAt || Date.now(); return Date.now() - fewAt > GRACE; }
function hostTick(){
  if (!game || !meta || meta.host !== pid) return;
  if (verCmp(meta.v, APP_V) < 0) R.child("meta/v").set(APP_V);
  const g = game, t = now(), k = g.phase+":"+g.turn;
  if (g.phase === "choose") {
    if (gone(g.drawer)) return once(k+":gone", ()=>{ sys("出題者離開了，換下一位"); nextTurn(); });
    if (!players[g.drawer]) return;
    if (t > g.endsAt + 4000) once(k+":skip", ()=>{ sys("出題者沒有回應，換下一位"); nextTurn(); });
  } else if (g.phase === "draw") {
    if (gone(g.drawer)) return once(k+":gone", ()=>{ sys("出題者離開了"); reveal(); });
    if (t > g.endsAt) return once(k+":end", reveal);
    const others = Object.keys(players).filter(p=>p!==g.drawer);
    if (others.length && others.every(p=>g.guessed && g.guessed[p])) return once(k+":all", reveal);
  } else if (g.phase === "reveal") {
    if (t > g.endsAt) { if (sorted().length < 2 && !tooFew()) return; once(k+":next", nextTurn); }
  }
}

function startGame(){
  const ups = {};
  Object.keys(players).forEach(p => ups["players/"+p+"/score"] = 0);
  ups.chat = null; ups.inbox = null;
  R.update(ups).then(()=>{ sys("遊戲開始！共 "+ROUNDS+" 輪"); nextTurn({ round:1, drawn:{}, turn:game.turn||0 }); });
}

function nextTurn(base){
  const g = base || game || {};
  const list = sorted();
  if (list.length < 2) { R.update({ game:{ phase:"lobby", turn:(g.turn||0)+1 }, strokes:null, live:null }); sys("人數不足，回到大廳"); return; }
  let drawn = Object.assign({}, g.drawn||{}), round = g.round||1;
  let next = list.find(p=>!drawn[p]);
  if (!next) { round++; drawn = {}; next = list[0]; }
  if (round > ROUNDS) { R.update({ game:{ phase:"end", turn:(g.turn||0)+1 }, live:null }); return; }
  drawn[next] = true;
  // 題目由出題者的手機自己抽、自己保管，不寫進資料庫
  R.update({
    game:{ phase:"choose", round, drawn, turn:(g.turn||0)+1, drawer:next, endsAt: now()+CHOOSE_MS },
    strokes:null, live:null, pick:null, fx:null
  });
}

function startDraw(p){
  const g = game; if (!g || g.phase!=="choose") return;
  const len = Math.max(1, Math.min(20, Number(p.len)||1));
  R.update({
    game:{ phase:"draw", round:g.round, drawn:g.drawn, turn:g.turn, drawer:g.drawer, len, cat: String(p.cat||"").slice(0,10), hint:"＿".repeat(len), hintN:0, endsAt: now()+meta.drawTime*1000 }
  });
}

function reveal(){
  R.child("game").update({ phase:"reveal", endsAt: now()+REVEAL_MS });
  R.child("live").remove();
}

// ---------- 出題者手機：抽題、保管答案、提示、判斷答案、公布答案 ----------
let myChoices = [], myChoiceTurn = -1, myWord = "", myWordTurn = -1, drawerLock = "";
function loadMyWord(){
  try { const o = JSON.parse(ls.get("dg_word_"+code) || "null"); if (o && game && o.turn === game.turn) { myWord = o.w; myWordTurn = o.turn; } } catch (e) {}
}
function pickWord(w){
  const g = game; if (!g || g.phase !== "choose" || g.drawer !== pid) return;
  myWord = w; myWordTurn = g.turn; ls.set("dg_word_"+code, JSON.stringify({ turn:g.turn, w }));
  R.child("pick").set({ turn:g.turn, by:pid, len:[...w].length, cat: CATOF.get(w)||"" });
}
function drawerDuty(){
  const g = game; if (!R || !g || g.drawer !== pid) return;
  const t = now(), k = g.phase + ":" + g.turn;
  if (g.phase === "choose") {
    if (myChoiceTurn !== g.turn) {
      myChoiceTurn = g.turn;
      const seens = [mySeen, ...Object.entries(players).filter(([p]) => p !== pid).map(([, v]) => b64ToBytes(v && v.seen))];
      let pool = WORDS.filter(w => !used.has(w) && !seens.some(u => seenHas(u, w)));
      if (pool.length < 2) pool = WORDS.filter(w => !used.has(w));
      if (pool.length < 2) pool = WORDS.slice();
      const a = pool[Math.floor(Math.random()*pool.length)];
      const other = pool.filter(w => CATOF.get(w) !== CATOF.get(a));
      const bp = other.length ? other : pool.filter(w => w !== a);
      myChoices = [a, bp[Math.floor(Math.random()*bp.length)]];
      renderOverlay();
    }
    if (t > g.endsAt - 500 && myWordTurn !== g.turn && drawerLock !== k+":auto") { drawerLock = k+":auto"; pickWord(myChoices[Math.floor(Math.random()*2)]); }
  } else if (g.phase === "draw") {
    if (myWordTurn !== g.turn) loadMyWord();
    if (myWordTurn !== g.turn) return;
    const total = meta.drawTime*1000, left = g.endsAt - t;
    const want = left < total*0.25 ? 2 : left < total*0.5 ? 1 : 0;
    if (want > (g.hintN||0) && drawerLock !== k+":h"+want && [...myWord].length > 1) {
      drawerLock = k+":h"+want;
      const chars = [...myWord], cur = [...(g.hint||"")];
      const hidden = cur.map((c,i)=>c==="＿"?i:-1).filter(i=>i>=0);
      if (hidden.length <= 1) R.child("game/hintN").set(want);
      else { const i = hidden[Math.floor(Math.random()*hidden.length)]; cur[i] = chars[i]; R.child("game").update({ hint: cur.join(""), hintN: want }); }
    }
  } else if (g.phase === "reveal" && !g.answer && drawerLock !== k+":ans") {
    if (myWordTurn !== g.turn) loadMyWord();
    if (myWordTurn !== g.turn) return;
    drawerLock = k+":ans";
    R.update({ "game/answer": myWord, ["used/"+myWord]: true });
    addStat("d", 1);
    sys("答案是「"+myWord+"」，"+Object.keys(g.guessed||{}).length+" 人猜對");
  }
}
setInterval(drawerDuty, 300);

// 猜的訊息：作畫時由出題者判斷（只有他知道答案），其他時候由房主轉發
const doneMsgs = new Set();
function amProcessor(){ return game && (game.phase === "draw" ? game.drawer === pid : isHost); }
function processOne(key, m){
  if (!R || doneMsgs.has(key) || !amProcessor()) return;
  if (game.phase === "draw" && myWordTurn !== game.turn) loadMyWord();
  doneMsgs.add(key); handleGuess(m); R.child("inbox/"+key).remove();
}
async function processInbox(){
  if (!R || !amProcessor()) return;
  try { const v = (await R.child("inbox").get()).val() || {}; Object.keys(v).sort().forEach(k => processOne(k, v[k])); } catch (e) {}
}

function addScore(p, v){ R.child("players/"+p).transaction(x => x ? Object.assign(x, { score:(x.score||0)+v }) : undefined); }
const hostGuessed = new Set();
function handleGuess(m){
  if (!m || !players[m.pid] || !game) return;
  const name = players[m.pid].name, x = String(m.x||"").slice(0,30), g = game;
  if (!x.trim()) return;
  const secret = (g.phase === "draw" && myWordTurn === g.turn) ? myWord : "";
  if (g.phase === "draw" && secret) {
    const isDrawer = m.pid === g.drawer, done = g.guessed && g.guessed[m.pid];
    const hit = hitWord(x, secret);
    if (isDrawer) {
      if (hit) return R.child("chat").push({ k:"cl", to:m.pid, x:"出題者不能說出答案喔！", t:now() });
      return R.child("chat").push({ k:"m", n:name, p:m.pid, x, t:now() });
    }
    if (done && String(x).includes(secret)) return R.child("chat").push({ k:"cl", to:m.pid, x:"答對了就別說出答案喔", t:now() });
    if (done) return R.child("chat").push({ k:"g", n:name, p:m.pid, x, turn:g.turn, t:now() });
    if (hit) {
      if (hostGuessed.has(g.turn+":"+m.pid)) return;
      hostGuessed.add(g.turn+":"+m.pid);
      const total = meta.drawTime*1000, left = Math.max(0, g.endsAt - now());
      const pts = Math.round(30 + 70 * left / total);
      R.child("game/guessed/"+m.pid).set(true);
      addScore(m.pid, pts);
      addScore(g.drawer, 15);
      return R.child("chat").push({ k:"ok", n:name, p:m.pid, x:"猜對了！ +"+pts, t:now() });
    }
    const a=[...norm(x)], b=[...norm(secret)];
    if (a.length === b.length && b.length >= 2 && a.filter((c,i)=>c!==b[i]).length === 1)
      R.child("chat").push({ k:"cl", to:m.pid, x:"「"+x+"」很接近了！", t:now() });
  }
  R.child("chat").push({ k:"m", n:name, p:m.pid, x, t:now() });
}

// ---------- chat ----------
$("form").onsubmit = e => {
  e.preventDefault();
  const x = $("msg").value; if (!x.trim() || !R) return;
  $("msg").value = "";
  lastSent = x.slice(0,30).trim();
  R.child("inbox").push({ pid, x: x.slice(0,30), t: now() });
};
function renderChat(){
  const box = $("chat"), atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  box.textContent = "";
  const canSee = game && (game.drawer===pid || (game.guessed && game.guessed[pid]));
  chat.forEach(m => {
    if (m.to && m.to !== pid) return;
    if (m.k === "g" && game && game.phase==="draw" && m.turn===game.turn && !canSee) return;
    const d = el("div");
    if (m.k === "sys") { d.className="sys"; d.textContent = m.x; }
    else if (m.k === "cl") { d.className="cl"; d.textContent = m.x; }
    else {
      if (m.p) d.appendChild(avEl((players[m.p]||{}).av));
      d.appendChild(el("span","n",m.n));
      d.appendChild(el("span", m.k==="ok"?"ok":m.k==="g"?"g":"", m.x));
    }
    box.appendChild(d);
  });
  if (atBottom) box.scrollTop = box.scrollHeight;
}

// ---------- canvas ----------
const cv = $("cv"), ctx = cv.getContext("2d");
function fitCanvas(){
  const r = cv.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio||1, 2);
  const w = Math.round(r.width*dpr), h = Math.round(r.height*dpr);
  if (w && (cv.width!==w || cv.height!==h)) { cv.width=w; cv.height=h; draw(); }
}
new ResizeObserver(fitCanvas).observe(cv);
function stroke(s){
  if (!s || !s.p || s.p.length < 2) return;
  const k = cv.width/800, p = s.p;
  ctx.strokeStyle = ctx.fillStyle = s.c; ctx.lineWidth = s.w*k; ctx.lineCap = ctx.lineJoin = "round";
  if (p.length === 2) { ctx.beginPath(); ctx.arc(p[0]*k, p[1]*k, s.w*k/2, 0, 7); ctx.fill(); return; }
  ctx.beginPath(); ctx.moveTo(p[0]*k, p[1]*k);
  for (let i=2;i<p.length;i+=2) ctx.lineTo(p[i]*k, p[i+1]*k);
  ctx.stroke();
}
let raf = 0;
function draw(){ if (raf) return; raf = requestAnimationFrame(()=>{ raf=0;
  ctx.fillStyle="#fff"; ctx.fillRect(0,0,cv.width,cv.height);
  Object.keys(strokes).sort().forEach(k=>stroke(strokes[k]));
  if (cur) stroke(cur); else if (live && !(game && game.drawer===pid)) stroke(live);
}); }

let cur = null, lastLive = 0;
const canDraw = () => game && game.phase==="draw" && game.drawer===pid;
function pos(e){ const r=cv.getBoundingClientRect(); return [Math.round((e.clientX-r.left)/r.width*800), Math.round((e.clientY-r.top)/r.height*600)]; }
cv.addEventListener("pointerdown", e => {
  if (!canDraw()) return;
  cv.setPointerCapture(e.pointerId);
  cur = { c: tool.erase ? "#ffffff" : tool.c, w: tool.erase ? tool.w*2 : tool.w, p: pos(e) };
  draw();
});
cv.addEventListener("pointermove", e => {
  if (!cur) return;
  if (!canDraw()) { cur = null; draw(); return; }
  const [x,y] = pos(e), p = cur.p;
  if (Math.hypot(x-p[p.length-2], y-p[p.length-1]) < 3) return;
  p.push(x,y); draw();
  if (Date.now()-lastLive > 70 && p.length < 1600) { lastLive = Date.now(); R.child("live").set(cur); }
});
const end = () => { if (!cur) return; const s = cur; cur = null; if (!R || !canDraw()) { draw(); return; } R.child("strokes").push(s); R.child("live").remove(); };
cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);

function buildTools(){
  const t = $("tools"); t.textContent = "";
  const r1 = el("div","trow colors"), r2 = el("div","trow");
  COLORS.forEach(c => {
    const b = el("button","sw"+(!tool.erase&&tool.c===c?" on":""));
    b.style.background = c; b.setAttribute("aria-label","顏色 "+c);
    b.onclick = () => { tool.c = c; tool.erase = false; buildTools(); };
    r1.appendChild(b);
  });
  const cw = el("label","sw custom"+(!tool.erase&&!COLORS.includes(tool.c)?" on":""));
  cw.title = "自訂顏色"; cw.style.setProperty("--c", tool.c);
  const ci = document.createElement("input"); ci.type = "color"; ci.value = tool.c; ci.setAttribute("aria-label","自訂顏色");
  ci.oninput = () => { tool.c = ci.value; tool.erase = false; cw.style.setProperty("--c", ci.value); r1.querySelectorAll(".sw").forEach(x=>x.classList.remove("on")); cw.classList.add("on"); };
  ci.onchange = buildTools;
  cw.appendChild(ci); r1.appendChild(cw);
  SIZES.forEach((w,i) => { const b = el("button","tb"+(tool.w===w?" on":""), ["細","中","粗"][i]); b.onclick=()=>{tool.w=w;buildTools();}; r2.appendChild(b); });
  const er = el("button","tb"+(tool.erase?" on":""),"橡皮擦"); er.onclick=()=>{tool.erase=!tool.erase;buildTools();}; r2.appendChild(er);
  const un = el("button","tb","復原"); un.onclick=()=>{ const ks=Object.keys(strokes).sort(); if(ks.length) R.child("strokes/"+ks[ks.length-1]).remove(); }; r2.appendChild(un);
  const cl = el("button","tb","清空"); cl.onclick=()=>R.child("strokes").remove(); r2.appendChild(cl);
  t.appendChild(r1); t.appendChild(r2);
}
buildTools();

// ---------- render ----------
let toolTurn = -1, myJoined = 0;
function render(){
  if (!R || !game || !meta) return;
  if (game.drawer === pid && game.turn !== toolTurn) { toolTurn = game.turn; tool = { c: COLORS[0], w: SIZES[1], erase: false }; buildTools(); }
  const g = game, ph = g.phase, me = pid, drawerName = (players[g.drawer]||{}).name || "?";
  $("gRound").textContent = (ph==="choose"||ph==="draw"||ph==="reveal") ? g.round+"/"+ROUNDS+" 輪" : "";
  // word bar
  const w = $("gWord"); w.textContent = "";
  if (ph === "draw") {
    if (g.guessed && g.guessed[me] && knownTurn !== g.turn) { knownTurn = g.turn; knownWord = lastSent; }
    if (g.drawer === me && myWordTurn !== g.turn) loadMyWord();
    if (g.drawer === me || (g.guessed && g.guessed[me])) { w.textContent = g.drawer === me ? myWord : knownWord; w.appendChild(el("small",null, g.drawer===me?"（你來畫）":"（答對了）")); }
    else { w.textContent = g.hint || ""; w.appendChild(el("small",null, (g.cat ? g.cat + "・" : "") + g.len + " 個字")); }
  } else if (ph === "reveal") {
    const ans = g.answer || (g.drawer === me && myWordTurn === g.turn ? myWord : "");
    if (ans) markSeen(ans);
    if (ans) { w.appendChild(el("small",null,"答案")); w.appendChild(el("span","answ",ans)); }
    else if (!players[g.drawer]) w.appendChild(el("small",null,"出題者斷線，這題跳過"));
  }
  // tools vs players
  $("tools").classList.toggle("hide", !canDraw());
  $("fruits").classList.toggle("hide", !(ph === "reveal" && g.drawer !== me));
  cv.style.cursor = canDraw() ? "crosshair" : "default";
  $("msg").placeholder = canDraw() ? "你在畫，可以聊天但不能說答案" : ph==="draw" ? "輸入你的答案" : "聊天";
  const pl = $("players"); pl.textContent = "";
  sorted().sort((a,b)=>(players[b].score||0)-(players[a].score||0)).forEach(p => {
    const d = el("div","pl"+(p===me?" me":"")+(p===g.drawer&&ph!=="lobby"&&ph!=="end"?" dr":"")+(g.guessed&&g.guessed[p]&&ph==="draw"?" ok":""));
    if (p !== me) { d.title = friends[p] ? "好友" : "點一下送出好友邀請"; d.onclick = () => { const v = players[p] || {}; const emo = typeof v.av === "string" && v.av.startsWith("e:") ? v.av.slice(2) : ""; requestFriend(p, v.name, emo).then(m => { if (m) toast(m); render(); }); }; }
    if (p !== me && friends[p]) d.classList.add("fr");
    d.appendChild(avEl(players[p].av));
    const tx = el("div");
    tx.appendChild(el("b",null,(meta.host===p?"★ ":"")+(p===g.drawer&&(ph==="draw"||ph==="choose")?"✎ ":"")+players[p].name));
    tx.appendChild(document.createTextNode((players[p].score||0)+" 分"));
    d.appendChild(tx);
    pl.appendChild(d);
  });
  renderOverlay();
  renderChat();
  draw();
  syncLobby();
}

// 房主負責維護公開房間列表上的資料
let lobbyLast = "", lobbyAt = 0;
function syncLobby(force){
  if (!isHost || !R || !meta || !game) return;
  const L = db.ref("lobby/"+code), n = Object.keys(players).length;
  if (n === 0) return;
  const pub = meta.pub !== false;
  const h = (players[pid]||{}).name || "", key = n + "|" + game.phase + "|" + h + "|" + pub;
  if (!force && key === lobbyLast && Date.now() - lobbyAt < 30000) return;
  lobbyLast = key; lobbyAt = Date.now();
  L.set({ n, ph: game.phase, h, pub, t: now() });
}
setInterval(() => syncLobby(), 10000);

function renderOverlay(){
  const o = $("ov"), g = game, ph = g.phase, n = Object.keys(players).length;
  o.textContent = ""; o.classList.toggle("hide", ph==="draw"); o.classList.toggle("banner", ph==="reveal");
  if (ph === "lobby") {
    o.appendChild(el("h2",null,"等待玩家加入（"+n+"/"+MAX+"）"));
    o.appendChild(el("p","muted","把房號 "+code+" 給朋友，或按右上「邀請」"));
    if (isHost) {
      o.appendChild(setRow("房間", ["公開","私人"], meta.pub===false?"私人":"公開", v=>R.child("meta/pub").set(v==="公開"), ""));
      o.appendChild(setRow("每題", [30,45,60], meta.drawTime, v=>R.child("meta/drawTime").set(v), "秒"));
      const b = el("button","pri", n<2 ? "至少 2 人才能開始" : "開始遊戲"); b.disabled = n<2; b.onclick = startGame; o.appendChild(b);
    } else o.appendChild(el("p","muted","等待房主（★）開始遊戲… 共 "+ROUNDS+" 輪，每題 "+meta.drawTime+" 秒"));
  } else if (ph === "choose") {
    if (g.drawer === pid) {
      o.appendChild(el("h2",null,"輪到你畫！二選一"));
      const c = el("div","choices");
      if (myChoiceTurn !== g.turn) drawerDuty();
      const picked = myWordTurn === g.turn;
      myChoices.forEach((wd,i) => {
        const b = el("button", null);
        b.appendChild(el("span", null, wd));
        b.appendChild(el("small", null, (CATOF.get(wd) || "") + "・" + [...wd].length + " 個字"));
        b.disabled = picked;
        b.onclick = () => { pickWord(wd); renderOverlay(); };
        c.appendChild(b);
      });
      o.appendChild(c); o.appendChild(el("p","muted", picked ? "準備開始…" : "15 秒內沒選會自動抽一題"));
    } else { o.appendChild(el("h2",null,((players[g.drawer]||{}).name||"?")+" 正在選題目…")); o.appendChild(el("p","muted","準備好開始猜！")); }
  } else if (ph === "reveal") {
    o.appendChild(el("p","muted",Object.keys(g.guessed||{}).length+" 人猜對・"+(g.drawer===pid?"等著被丟水果吧 😅":"畫太爛？用下面的水果丟他！")));
  } else if (ph === "end") {
    o.appendChild(el("h2",null,"遊戲結束！"));
    const ul = el("ol","rank");
    sorted().sort((a,b)=>(players[b].score||0)-(players[a].score||0)).forEach((p,i)=>{ const li=el("li"); const nm=el("span"); nm.appendChild(avEl(players[p].av)); nm.appendChild(el("span",null,["🥇","🥈","🥉"][i]?["🥇","🥈","🥉"][i]+" "+players[p].name:(i+1)+". "+players[p].name)); li.appendChild(nm); li.appendChild(el("span",null,(players[p].score||0)+" 分")); ul.appendChild(li); });
    o.appendChild(ul);
    if (isHost) { const b = el("button","pri","回大廳再玩一次"); b.onclick=()=>R.update({ game:{ phase:"lobby", turn:(g.turn||0)+1 }, strokes:null }); o.appendChild(b); }
    else o.appendChild(el("p","muted","等待房主開新局"));
  }
}
function setRow(label, opts, val, fn, unit){
  const r = el("div","set"); r.appendChild(el("span",null,label));
  opts.forEach(v => { const b = el("button", v===val?"on":"", v+unit); b.onclick=()=>fn(v); r.appendChild(b); });
  return r;
}

// ---------- 音效（Web Audio 即時合成，不用音檔） ----------
const sfx = (() => {
  let ac = null, mode = Number(ls.get("dg_snd") ?? "0");   // 0 音樂+音效  1 只有音效  2 全部靜音
  let muted = mode === 2;
  const ctx = () => { if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} } if (ac && ac.state === "suspended") ac.resume(); return ac; };
  ["pointerdown","touchend","keydown"].forEach(ev => window.addEventListener(ev, ctx, { passive:true }));
  function tone(f, d, type="sine", v=.2, f2=null, delay=0){
    const c = ctx(); if (!c || muted) return; const t = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + .01); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + d + .02);
  }
  function noise(d, ftype, f1, f2, v=.3, delay=0, q=1){
    const c = ctx(); if (!c || muted) return; const t = c.currentTime + delay;
    const len = Math.floor(c.sampleRate * d), buf = c.createBuffer(1, len, c.sampleRate), ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = (Math.random()*2 - 1) * (1 - i/len);
    const s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain();
    s.buffer = buf; fl.type = ftype; fl.Q.value = q; fl.frequency.setValueAtTime(f1, t); fl.frequency.exponentialRampToValueAtTime(f2, t + d);
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    s.connect(fl).connect(g).connect(c.destination); s.start(t);
  }
  return {
    get mode(){ return mode; },
    cycle(){ mode = (mode + 1) % 3; muted = mode === 2; ls.set("dg_snd", String(mode)); if (mode === 0) music.start(); else music.stop(); if (!muted) this.click(); return mode; },
    win(){ [784, 988, 1175, 1568].forEach((f,i) => tone(f, i===3 ? .45 : .12, "triangle", .22, null, i*.08)); noise(.3, "highpass", 6000, 3000, .08, .3); },
    click(){ tone(1200, .04, "triangle", .06); },
    pop(){ tone(520, .08, "sine", .12, 880); },
    join(){ tone(330, .12, "sine", .15, 660); tone(660, .12, "sine", .12, 990, .1); },
    ding(){ tone(988, .16, "triangle", .2); tone(1319, .28, "triangle", .2, null, .12); },
    turn(){ [523, 659, 784, 1047].forEach((f,i) => tone(f, .18, "triangle", .18, null, i*.09)); },
    go(){ tone(392, .1, "square", .08); tone(784, .2, "square", .08, null, .1); },
    tick(last){ tone(last ? 1400 : 1000, .05, "square", .07); },
    reveal(){ tone(110, .35, "sine", .4, 45); noise(.18, "lowpass", 2000, 300, .25); tone(523, .25, "triangle", .12, null, .2); tone(659, .35, "triangle", .12, null, .32); },
    fanfare(){ [523, 659, 784, 1047, 784, 1047].forEach((f,i) => tone(f, i===5 ? .5 : .16, "triangle", .2, null, i*.14)); },
    whoosh(){ noise(.38, "bandpass", 350, 2400, .22, 0, 2.5); },
    splat(){ noise(.28, "lowpass", 1400, 160, .7); tone(140, .18, "sine", .45, 45); noise(.12, "highpass", 3000, 1200, .15, .03); }
  };
})();
document.addEventListener("click", e => { if (e.target.closest("button") && !e.target.closest(".fruits")) sfx.click(); }, true);

// ---------- 背景音樂（即時合成的輕快循環） ----------
const music = (() => {
  let ac = null, master = null, timer = null, step = 0, nextT = 0, on = false, fast = false;
  const BPM = 112, S16 = 60 / BPM / 4;
  const N = n => 440 * Math.pow(2, (n - 69) / 12);
  // C – Am – F – G，每小節 16 格
  const CH = [[60,64,67],[57,60,64],[53,57,60],[55,59,62]];
  const BASS = [36, 33, 29, 31];
  const MEL = [[72,null,76,null,79,null,76,null,74,null,72,null,74,76,null,null],
               [72,null,69,null,72,null,76,null,74,null,72,null,69,null,null,null],
               [69,null,72,null,77,null,76,null,74,null,72,null,72,74,null,null],
               [71,null,74,null,79,null,77,null,76,null,74,null,71,null,74,null]];
  function ensure(){
    if (ac) return ac;
    try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; }
    master = ac.createGain(); master.gain.value = .11; master.connect(ac.destination); return ac;
  }
  function note(f, t, d, type, v){ const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + .015); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g).connect(master); o.start(t); o.stop(t + d + .03); }
  function hat(t, v){ const len = Math.floor(ac.sampleRate * .04), b = ac.createBuffer(1, len, ac.sampleRate), ch = b.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = (Math.random()*2-1) * (1 - i/len);
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = b; f.type = "highpass"; f.frequency.value = 7000; g.gain.value = v;
    s.connect(f).connect(g).connect(master); s.start(t); }
  function kick(t){ const o = ac.createOscillator(), g = ac.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + .12);
    g.gain.setValueAtTime(.7, t); g.gain.exponentialRampToValueAtTime(0.0001, t + .16); o.connect(g).connect(master); o.start(t); o.stop(t + .2); }
  function schedule(){
    const sp = fast ? S16 * .8 : S16;
    while (nextT < ac.currentTime + .15) {
      const bar = Math.floor(step / 16) % 4, s = step % 16, t = nextT;
      if (s % 4 === 0) kick(t);
      if (s % 2 === 0) hat(t, s % 4 === 2 ? .12 : .06);
      if (s % 8 === 0 || s === 10) note(N(BASS[bar]), t, sp * 3, "triangle", .5);
      if (s % 4 === 2) CH[bar].forEach(n => note(N(n), t, sp * 1.5, "sine", .07));
      const m = MEL[bar][s]; if (m) note(N(m), t, sp * 1.8, "triangle", .16);
      nextT += sp; step++;
    }
  }
  return {
    start(){ if (on || sfx.mode !== 0 || document.hidden) return; if (!ensure()) return; if (ac.state === "suspended") ac.resume();
      on = true; nextT = ac.currentTime + .05; timer = setInterval(schedule, 50); },
    stop(){ on = false; clearInterval(timer); timer = null; },
    fast(v){ fast = !!v; },
    vol(v){ if (master) master.gain.setTargetAtTime(v, ac.currentTime, .3); }
  };
})();
// 瀏覽器要求先有點擊才能播音樂
["pointerdown","touchend","keydown"].forEach(ev => window.addEventListener(ev, () => music.start(), { passive:true }));
document.addEventListener("visibilitychange", () => { if (document.hidden) music.stop(); else music.start(); });
const SND_ICON = ["🎵", "🔊", "🔇"], SND_TXT = ["音樂＋音效", "只有音效", "全部靜音"];
$("btnSnd").textContent = SND_ICON[sfx.mode];
$("btnSnd").onclick = () => { const m = sfx.cycle(); $("btnSnd").textContent = SND_ICON[m]; toast(SND_TXT[m]); };


// ---------- 丟水果 ----------
const FRUITS = [
  { e:"🍅", c:"#e63946", c2:"#ff8a80", seed:"#ffd166", label:"番茄" },
  { e:"🍌", c:"#f6d365", c2:"#fff3b0", seed:"#8d6e00", label:"香蕉" },
  { e:"🍉", c:"#ff4d6d", c2:"#ff8fa3", seed:"#1d1a2f", rind:"#2a9d3f", label:"西瓜" },
  { e:"🥚", c:"#fffdf2", c2:"#ffffff", yolk:"#ffb703", seed:"#f1e4c8", label:"雞蛋" },
  { e:"🍓", c:"#c1121f", c2:"#ff6b6b", seed:"#ffd60a", label:"草莓" }
];
let lastThrow = 0;
FRUITS.forEach(fr => {
  const b = el("button", null, fr.e); b.setAttribute("aria-label", "丟" + fr.label);
  b.onclick = () => {
    if (!R || !game || game.phase !== "reveal" || game.drawer === pid) return;
    if (Date.now() - lastThrow < 900) return;
    lastThrow = Date.now();
    document.querySelectorAll(".fruits button").forEach(x => x.classList.add("cd"));
    setTimeout(() => document.querySelectorAll(".fruits button").forEach(x => x.classList.remove("cd")), 900);
    R.child("fx").push({ e: fr.e, x: 80 + Math.round(Math.random()*640), y: 50 + Math.round(Math.random()*380), n: (players[pid]||{}).name || "", t: now() });
  };
  $("fruits").appendChild(b);
});
const rnd = (a, b) => a + Math.random() * (b - a);
function blobPath(r, n){
  const pts = []; for (let i = 0; i < n; i++) { const ang = i / n * Math.PI * 2, rr = r * rnd(.62, 1.18); pts.push([Math.cos(ang) * rr, Math.sin(ang) * rr]); }
  let d = ""; for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n], m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; d += (i ? "" : "M" + ((pts[n-1][0] + p[0]) / 2).toFixed(1) + " " + ((pts[n-1][1] + p[1]) / 2).toFixed(1)) + "Q" + p[0].toFixed(1) + " " + p[1].toFixed(1) + " " + m[0].toFixed(1) + " " + m[1].toFixed(1); }
  return d + "Z";
}
const SVGNS = "http://www.w3.org/2000/svg";
function svgEl(tag, attrs){ const n = document.createElementNS(SVGNS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); return n; }
function splat(f){
  const fr = FRUITS.find(x => x.e === f.e); if (!fr) return;
  const layer = $("fxl"), W = layer.clientWidth, H = layer.clientHeight; if (!W) return;
  const tx = (f.x / 800) * W, ty = (f.y / 600) * H;
  const sx = W * rnd(.15, .85), sy = H + 40, peak = Math.min(ty, H * .5) - H * rnd(.25, .4);
  const cx = (sx + tx) / 2, spin = rnd(540, 900) * (Math.random() < .5 ? -1 : 1);
  sfx.whoosh();
  // 1) 飛行：拋物線、越飛越大（朝鏡頭飛過來）、旋轉、底下有影子
  const fly = el("span", "fly", fr.e); layer.appendChild(fly);
  const frames = []; for (let i = 0; i <= 12; i++) { const t = i / 12, u = 1 - t;
    const x = u*u*sx + 2*u*t*cx + t*t*tx, y = u*u*sy + 2*u*t*peak + t*t*ty;
    frames.push({ transform: `translate(${x - 20}px, ${y - 20}px) rotate(${spin * t}deg) scale(${.55 + t * 1.15})`, offset: t }); }
  const dur = 560, anim = fly.animate(frames, { duration: dur, easing: "linear", fill: "forwards" });
  anim.onfinish = () => { fly.remove(); impact(); };
  function impact(){
    sfx.splat();
    const box = el("div", "splatbox"); box.style.left = tx + "px"; box.style.top = ty + "px"; layer.appendChild(box);
    const S = 150, svg = svgEl("svg", { width:S, height:S, viewBox:`${-S/2} ${-S/2} ${S} ${S}`, class:"splatsvg" });
    // 主汁液＋亮部＋小噴點
    svg.appendChild(svgEl("path", { d: blobPath(40, 14), fill: fr.c }));
    for (let i = 0; i < 7; i++) { const ang = rnd(0, 6.28), dd = rnd(42, 62); svg.appendChild(svgEl("path", { d: blobPath(rnd(5, 11), 7), fill: fr.c, transform:`translate(${(Math.cos(ang)*dd).toFixed(1)} ${(Math.sin(ang)*dd).toFixed(1)})` })); }
    svg.appendChild(svgEl("path", { d: blobPath(18, 9), fill: fr.c2, opacity: .55, transform:"translate(-10 -12)" }));
    if (fr.yolk) svg.appendChild(svgEl("circle", { r: 17, cx: rnd(-6, 6), cy: rnd(-6, 6), fill: fr.yolk, stroke:"#e09400", "stroke-width": 2 }));
    for (let i = 0; i < (fr.yolk ? 4 : 9); i++) { const ang = rnd(0, 6.28), dd = rnd(6, 30);
      svg.appendChild(svgEl("ellipse", { cx:(Math.cos(ang)*dd).toFixed(1), cy:(Math.sin(ang)*dd).toFixed(1), rx: fr.yolk ? 7 : 2.4, ry: fr.yolk ? 4 : 3.6, fill: fr.seed, transform:`rotate(${rnd(0,180).toFixed(0)} ${(Math.cos(ang)*dd).toFixed(1)} ${(Math.sin(ang)*dd).toFixed(1)})` })); }
    if (fr.rind) for (let i = 0; i < 3; i++) { const ang = rnd(0, 6.28), dd = rnd(30, 48);
      svg.appendChild(svgEl("path", { d:"M-12 0 Q0 -9 12 0 L9 4 Q0 -3 -9 4Z", fill: fr.rind, transform:`translate(${(Math.cos(ang)*dd).toFixed(1)} ${(Math.sin(ang)*dd).toFixed(1)}) rotate(${rnd(0,360).toFixed(0)})` })); }
    box.appendChild(svg);
    svg.animate([{ transform:"scale(.15)", opacity:.4 }, { transform:"scale(1.18,0.9)", opacity:1, offset:.45 }, { transform:"scale(.96,1.04)", offset:.75 }, { transform:"scale(1)" }], { duration: 320, easing:"ease-out" });
    // 壓扁黏在畫上的水果
    const stuck = el("span", "stuck", fr.e); box.appendChild(stuck);
    stuck.animate([{ transform:"translate(-50%,-50%) scale(1.6,.4) rotate(0deg)" }, { transform:`translate(-50%,-50%) scale(1.05,.8) rotate(${rnd(-25,25).toFixed(0)}deg)` }], { duration: 260, easing:"ease-out", fill:"forwards" });
    // 往下流的汁
    for (let i = 0; i < 3; i++) { const d = el("i", "drip"); d.style.background = fr.c; d.style.left = rnd(-28, 22).toFixed(0) + "px"; d.style.top = rnd(14, 28).toFixed(0) + "px"; d.style.width = rnd(5, 9).toFixed(0) + "px"; box.appendChild(d);
      d.animate([{ height:"0px" }, { height: rnd(26, 70).toFixed(0) + "px" }], { duration: rnd(1400, 2600), delay: rnd(150, 500), easing:"cubic-bezier(.4,0,.9,.6)", fill:"forwards" }); }
    // 噴出去的汁滴（有重力）
    for (let i = 0; i < 14; i++) { const p = el("i", "drop"); const s = rnd(4, 11); p.style.width = p.style.height = s + "px"; p.style.background = Math.random() < .25 ? fr.seed : fr.c; box.appendChild(p);
      const ang = rnd(0, 6.28), v = rnd(50, 125), dx = Math.cos(ang) * v, dy = Math.sin(ang) * v;
      p.animate([{ transform:"translate(-50%,-50%) scale(1)", opacity:1 }, { transform:`translate(calc(-50% + ${(dx*.7).toFixed(0)}px), calc(-50% + ${(dy*.7 - 18).toFixed(0)}px)) scale(1)`, offset:.45 }, { transform:`translate(calc(-50% + ${dx.toFixed(0)}px), calc(-50% + ${(dy + 30).toFixed(0)}px)) scale(.6)`, opacity: .85 }], { duration: rnd(420, 700), easing:"cubic-bezier(.2,.7,.4,1)", fill:"forwards" }); }
    if (f.n) { const tag = el("b", "who", f.n + " 丟的"); box.appendChild(tag); tag.animate([{ opacity:0, transform:"translate(-50%,6px)" }, { opacity:1, transform:"translate(-50%,0)" }], { duration: 250, delay: 200, fill:"forwards" }); }
    const st = document.querySelector(".stage"); st.classList.remove("hit"); void st.offsetWidth; st.classList.add("hit");
  }
}
function clearSplats(){ const l = $("fxl"); [...l.children].forEach(c => { c.style.transition = "opacity .4s"; c.style.opacity = 0; setTimeout(() => c.remove(), 450); }); }

// timer
let lastTickS = -1;
setInterval(() => {
  const t = $("gTimer");
  if (!game || !(game.phase==="draw"||game.phase==="choose")) { t.classList.add("hide"); music.fast(false); return; }
  const s = Math.max(0, Math.ceil((game.endsAt - now())/1000));
  if (game.phase === "draw" && s <= 5 && s > 0 && s !== lastTickS) sfx.tick(s === 1);
  music.fast(game.phase === "draw" && s <= 10);
  lastTickS = s;
  t.classList.remove("hide"); t.textContent = s; t.classList.toggle("low", game.phase==="draw" && s<=10);
}, 250);

// 回到前景時重新建立斷線移除
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState==="visible" && R) R.child("players/"+pid).onDisconnect().remove();
});

if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(()=>{});

// ---------- 安裝到手機 ----------
{
  const ua = navigator.userAgent;
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const inApp = /Line\/|FBAN|FBAV|Instagram|MicroMessenger/i.test(ua);
  const snoozed = Date.now() - Number(ls.get("dg_inst_x") || 0) < 3*24*3600*1000;
  let deferred = null;
  const show = (txt, btn) => {
    if (standalone || snoozed || !$("game").classList.contains("hide")) return;
    if (txt) $("instTxt").replaceChildren(...txt);
    $("instBtn").classList.toggle("hide", !btn);
    $("inst").classList.remove("hide");
  };
  $("instX").onclick = () => { $("inst").classList.add("hide"); ls.set("dg_inst_x", String(Date.now())); };
  window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); deferred = e; show(null, true); });
  $("instBtn").onclick = async () => {
    if (!deferred) return;
    deferred.prompt();
    try { await deferred.userChoice; } catch (e) {}
    deferred = null; $("inst").classList.add("hide");
  };
  window.addEventListener("appinstalled", () => { $("inst").classList.add("hide"); toast("安裝完成！到主畫面找「你畫我猜」"); });
  if (!standalone && inApp) {
    if (/Line\//i.test(ua) && !/openExternalBrowser=1/.test(location.search)) {
      const u = new URL(location.href); u.searchParams.set("openExternalBrowser", "1"); location.replace(u.toString());
    } else setTimeout(() => show([document.createTextNode("請點右上角選單，選「用瀏覽器開啟」才能安裝")], false), 800);
  } else if (!standalone && isIOS) {
    const sh = el("span","ios","⬆");
    setTimeout(() => show([document.createTextNode("點下方分享 "), sh, document.createTextNode(" →「加入主畫面」")], false), 1200);
  }
}
}
