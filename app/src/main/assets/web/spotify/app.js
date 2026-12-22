"use strict";
const $ = id => document.getElementById(id);
const API = "https://api.spotify.com/v1";
const ACCOUNTS = "https://accounts.spotify.com";
const REDIRECT = location.origin + location.pathname;
const storage = {
  get(key, fallback = null) { try { return JSON.parse(sessionStorage.getItem("nooauria." + key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { sessionStorage.setItem("nooauria." + key, JSON.stringify(value)); },
  remove(key) { sessionStorage.removeItem("nooauria." + key); }
};
let token = storage.get("spotify.token"), loaded = null, saved = storage.get("spotify.saved", []);
let searchGeneration = 0, currentMode = "spotify", lastQuery = "";
function element(tag, text, cls) { const el = document.createElement(tag); if (text != null) el.textContent = text; if (cls) el.className = cls; return el; }
function parseSpotify(value) {
  const raw = String(value || "").trim();
  const uri = raw.match(/^spotify:(playlist|album|track):([A-Za-z0-9]{22})$/);
  if (uri) return {type:uri[1],id:uri[2]};
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.hostname !== "open.spotify.com" || url.port || url.username || url.password) return null;
    const match = url.pathname.match(/^\/(?:intl-[A-Za-z-]+\/)?(?:embed\/)?(playlist|album|track)\/([A-Za-z0-9]{22})\/?$/);
    return match ? {type:match[1],id:match[2]} : null;
  } catch { return null; }
}
function spotifyUrl(item) { return "https://open.spotify.com/" + item.type + "/" + item.id; }
function searchUrl(q) { return "https://open.spotify.com/search/" + encodeURIComponent(q); }
function external(url, label) { const a = element("a",label); a.href=url; a.target="_blank"; a.rel="noopener noreferrer"; return a; }
function playerEmpty() {
  const slot = $("embed-slot"); slot.replaceChildren(element("span",null,"disc"),element("p","Choose a playlist or paste a Spotify link."));
  slot.className="empty"; $("unload-spotify").hidden = $("open-spotify").hidden = true;
  $("save-link").disabled = true; loaded = null;
}
function loadSpotify(item, title) {
  if (!item || !["playlist","album","track"].includes(item.type) || !/^[A-Za-z0-9]{22}$/.test(item.id)) return false;
  if (currentMode !== "spotify") setMode("spotify");
  stopAudio();
  const slot = $("embed-slot"), frame = element("iframe");
  frame.src = "https://open.spotify.com/embed/" + item.type + "/" + item.id;
  frame.title = "Spotify " + item.type + " player"; frame.loading = "eager";
  frame.allow = "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture";
  frame.setAttribute("allowfullscreen","");
  slot.className = ""; slot.replaceChildren(frame);
  loaded = {...item,title:title || item.type[0].toUpperCase()+item.type.slice(1)+" "+item.id.slice(0,8)};
  $("playlist-url").value = spotifyUrl(item);
  $("open-spotify").href = spotifyUrl(item);
  $("open-spotify").hidden = $("unload-spotify").hidden = false;
  $("save-link").disabled = saved.some(x => x.id === item.id && x.type === item.type);
  return true;
}
function renderSaved() {
  const box = $("saved-list"); box.replaceChildren();
  if (!saved.length) { box.append(element("p","No saved links yet.","muted")); return; }
  saved.forEach((item,i) => {
    const row = element("div",null,"result"), meta = element("div",null,"meta");
    meta.append(element("b",item.title),element("small",item.type));
    const open = element("button","Load"), remove = element("button","Remove","quiet");
    open.onclick = () => loadSpotify(item,item.title);
    remove.onclick = () => { saved.splice(i,1); storage.set("spotify.saved",saved); renderSaved(); if(loaded) $("save-link").disabled=saved.some(x=>x.id===loaded.id && x.type===loaded.type); };
    row.append(meta,open,remove); box.append(row);
  });
}
$("embed-form").onsubmit = e => { e.preventDefault(); const item = parseSpotify($("playlist-url").value); if(!item){ $("playlist-url").setCustomValidity("Enter a Spotify playlist, album or track link or URI."); $("playlist-url").reportValidity(); return; } loadSpotify(item); };
$("playlist-url").oninput = () => $("playlist-url").setCustomValidity("");
$("unload-spotify").onclick = playerEmpty;
$("save-link").onclick = () => { if(!loaded || saved.some(x=>x.id===loaded.id && x.type===loaded.type)) return; saved.push(loaded); storage.set("spotify.saved",saved); renderSaved(); $("save-link").disabled=true; };
renderSaved();
$("redirect-uri").textContent = REDIRECT;
$("client-id").value = storage.get("spotify.client","");
function authStatus(message) {
  $("auth-indicator").textContent = token ? "Connected" : "Not connected";
  $("disconnect").hidden = !token;
  $("auth-status").textContent = message || (token ? "Use playlist chat to search Spotify and list your library." : "No setup is required for embeddings or search links.");
}
function randomString(size=48) { return Array.from(crypto.getRandomValues(new Uint8Array(size)), n=>n.toString(16).padStart(2,"0")).join(""); }
function base64url(bytes) { return btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,""); }
async function connect() {
  const client = $("client-id").value.trim();
  if (!/^[0-9a-f]{32}$/i.test(client)) { authStatus("Enter the 32-character client ID from your Spotify app."); return; }
  if (!crypto.subtle || location.protocol !== "https:") { authStatus("Spotify sign-in requires this applet to be hosted over HTTPS."); return; }
  try {
    const verifier = randomString(), state = randomString(24), challenge = base64url(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verifier))));
    storage.set("spotify.client",client);
    storage.set("spotify.pending",{verifier,state,redirect:REDIRECT,client,created:Date.now()});
    location.assign(ACCOUNTS+"/authorize?"+new URLSearchParams({client_id:client,response_type:"code",redirect_uri:REDIRECT,scope:"playlist-read-private playlist-read-collaborative",code_challenge_method:"S256",code_challenge:challenge,state}));
  } catch(err) { authStatus("Could not start sign-in: "+err.message); }
}
async function requestToken(params) {
  const r=await fetch(ACCOUNTS+"/api/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(params)});
  const data=await r.json();
  if(!r.ok || !data.access_token) throw new Error(data.error_description || data.error || "Token exchange failed");
  return data;
}
function rememberToken(data, client, refresh) {
  token={access:data.access_token,refresh:data.refresh_token || refresh,expires:Date.now()+Number(data.expires_in)*1000,client};
  storage.set("spotify.token",token);
}
async function finishAuth() {
  const params=new URLSearchParams(location.search);
  if(!params.has("code") && !params.has("error")) return authStatus();
  $("auth").open=true;
  const pending=storage.get("spotify.pending");
  storage.remove("spotify.pending");
  history.replaceState({}, "", location.pathname);
  if(!pending || params.get("state")!==pending.state || Date.now()-pending.created>10*60*1000){ authStatus("Sign-in state expired or did not match. Connect again."); return; }
  if(params.has("error")) { authStatus("Spotify sign-in was not completed."); return; }
  try {
    const data=await requestToken({client_id:pending.client,grant_type:"authorization_code",code:params.get("code"),redirect_uri:pending.redirect,code_verifier:pending.verifier});
    rememberToken(data,pending.client); authStatus("Connected. Ask for a playlist in chat.");
  } catch(err) { authStatus("Spotify connection failed: "+err.message); }
}
let refreshing=null;
async function accessToken() {
  if(!token) throw new Error("Spotify is not connected.");
  if(token.expires>Date.now()+15000) return token.access;
  if(!token.refresh) throw new Error("Session expired. Connect again.");
  if(!refreshing) {
    const old=token;
    refreshing=requestToken({client_id:old.client,grant_type:"refresh_token",refresh_token:old.refresh}).then(data=>{
      if(token!==old) throw new Error("Spotify disconnected.");
      rememberToken(data,old.client,old.refresh); return token.access;
    }).finally(()=>refreshing=null);
  }
  return refreshing;
}
async function apiGet(path) {
  const access=await accessToken();
  const res=await fetch(API+path,{headers:{Authorization:"Bearer "+access}});
  if(res.status===401) throw new Error("Spotify session expired. Reconnect in the account settings.");
  if(res.status===403) throw new Error("Spotify denied access. Check developer tier, user permissions and authorized test accounts.");
  if(res.status===429) throw new Error("Spotify rate limit reached. Try again later.");
  if(!res.ok) throw new Error("Spotify returned HTTP "+res.status+".");
  return res.json();
}
$("connect").onclick=connect;
$("disconnect").onclick=()=>{ token=null; searchGeneration++; storage.remove("spotify.token"); storage.remove("spotify.pending"); authStatus("Disconnected. Embedded playback and search links remain available."); $("send").disabled=false; };
finishAuth();

function message(role,text) {
  const bubble=element("div",null,"message "+role);
  bubble.append(element("strong",role==="user"?"You":"Nooauria"),element("p",text));
  $("messages").append(bubble); $("messages").scrollTop=$("messages").scrollHeight; return bubble;
}
function queryFromPrompt(prompt,previous="") {
  let q=prompt.trim().replace(/^[\s"“]+|[\s"”?.!]+$/g,"");
  if(/^more\b/i.test(q) && previous) q=previous+" "+q.replace(/^more\s*/i,"");
  q=q.replace(/^(?:please\s+)?(?:can you\s+|could you\s+)?(?:find|show|recommend|suggest|search(?: for)?|give me|i want|i need|i(?:'|’)d like|play)\s+(?:me\s+)?(?:some\s+|a\s+)?/i,"")
    .replace(/\b(?:a\s+)?playlists?\b/gi," ").replace(/\s+(?:on spotify|please)$/i,"").replace(/\s+/g," ").trim();
  return q || prompt.trim();
}
function addResults(bubble, playlists) {
  if(!playlists.length){ bubble.append(element("p","No playlists returned.")); return; }
  const box=element("div",null,"results");
  playlists.forEach(p=>{
    const item=parseSpotify(p.external_urls?.spotify || "spotify:playlist:"+p.id);
    if(!item || item.type!=="playlist") return;
    const row=element("div",null,"result"), meta=element("div",null,"meta");
    meta.append(element("b",p.name || "Playlist"),element("small",p.owner?.display_name || "Spotify playlist"));
    const button=element("button","Load"); button.onclick=()=>loadSpotify(item,p.name);
    row.append(meta,button,external(spotifyUrl(item),"Spotify")); box.append(row);
  });
  if(!box.children.length) box.append(element("p","No accessible playlist links were returned."));
  bubble.append(box); $("messages").scrollTop=$("messages").scrollHeight;
}
function initializeChat() {
  $("messages").replaceChildren();
  message("assistant","What would you like to listen to? Describe a mood, genre, artist, or activity. I can look up playlists, open your library when connected, or load any Spotify link you paste.");
}
async function sendChat(prompt) {
  prompt=String(prompt).trim().slice(0,240); if(!prompt) return;
  const generation=++searchGeneration;
  message("user",prompt);
  if(parseSpotify(prompt)) { loadSpotify(parseSpotify(prompt)); message("assistant","Loaded your Spotify link in the player."); return; }
  const mine=/\b(my|mine|saved|personal)\b.*\b(playlists?|library)\b|^my library$/i.test(prompt);
  const q=queryFromPrompt(prompt,lastQuery);
  if(!mine) lastQuery=q;
  if(!token) {
    const bubble=message("assistant",mine?"Connect Spotify to list your library here, or open your library in Spotify.":"I can search for “"+q+"” on Spotify. Connect your Spotify developer app to see live playlist results here.");
    bubble.append(external(mine?"https://open.spotify.com/collection/playlists":searchUrl(q),mine?"Open Spotify library":"Search Spotify"));
    return;
  }
  const bubble=message("assistant",mine?"Reading your playlists…":"Searching Spotify for “"+q+"”…");
  $("send").disabled=true;
  try {
    const path=mine?"/me/playlists?limit=20":"/search?"+new URLSearchParams({q,type:"playlist",limit:"10"});
    const data=await apiGet(path);
    if(generation!==searchGeneration) return;
    const list=(mine?data.items:data.playlists?.items)||[];
    bubble.querySelector("p").textContent=mine?"Playlists from your Spotify library (first 20).":"Playlist matches from Spotify.";
    addResults(bubble,list.filter(Boolean));
    if(!mine) bubble.append(external(searchUrl(q),"View more in Spotify"));
  } catch(err) {
    if(generation!==searchGeneration) return;
    bubble.querySelector("p").textContent=err.message+" You can still open Spotify directly.";
    bubble.append(external(mine?"https://open.spotify.com/collection/playlists":searchUrl(q),"Open Spotify"));
  } finally { if(generation===searchGeneration) $("send").disabled=false; }
}
$("chat-form").onsubmit=e=>{ e.preventDefault(); if($("send").disabled)return; const p=$("chat-input").value; $("chat-input").value=""; sendChat(p); };
document.querySelectorAll("[data-prompt]").forEach(b=>b.onclick=()=>{if(!$("send").disabled)sendChat(b.dataset.prompt);});
$("clear-chat").onclick=()=>{searchGeneration++;lastQuery="";$("send").disabled=false;initializeChat();};
initializeChat();

const knobSpecs = [
 ["glitch","Glitch mix",0,100,0,"%","Repeats short buffered fragments."],
 ["grain","Fragment duration",30,240,90," ms","Length of repeated audio fragments."],
 ["crush","Bit reduction",0,100,0,"%","Quantization and sample-rate reduction."],
 ["tremolo","Amplitude modulation",0,100,0,"%","Depth of a smooth pulse envelope."],
 ["rate","Modulation rate",0.5,20,4," Hz","Rate of the pulse and spatial movement."],
 ["space","Spatial movement",0,100,0,"%","Stereo position oscillation."],
 ["filter","Low-pass cutoff",200,18000,18000," Hz","Controls high-frequency content."],
 ["echo","Echo level",0,60,0,"%","Adds a quiet delayed copy."],
 ["volume","Output level",0,60,20,"%","Independent output level; start low."]
];
const initial=Object.fromEntries(knobSpecs.map(x=>[x[0],x[4]]));
const settings={...initial};
knobSpecs.forEach(([id,name,min,max,val,units,description])=>{
  const k=element("div",null,"knob"), label=element("label",name), slider=element("input"), out=element("output",val+units);
  label.htmlFor="k-"+id; slider.id="k-"+id; slider.type="range"; slider.min=min; slider.max=max; slider.step=id==="rate"?0.5:1; slider.value=val;
  out.setAttribute("for",slider.id); label.append(out); slider.oninput=()=>{settings[id]=Number(slider.value);out.value=slider.value+units;applySettings();};
  k.append(label,slider,element("p",description)); $("knobs").append(k);
});
function setSettings(preset) {
  Object.assign(settings,initial,preset);
  knobSpecs.forEach(([id,,,,,units])=>{const slider=$("k-"+id);slider.value=settings[id];slider.previousElementSibling.querySelector("output").value=settings[id]+units;});
  applySettings();
}
const presets={clean:{},glitch:{glitch:62,grain:75,crush:45,filter:10000,echo:18},space:{space:72,rate:0.5,echo:30,filter:12000},pulse:{tremolo:48,rate:6,space:25,echo:12}};
document.querySelectorAll("[data-preset]").forEach(b=>b.onclick=()=>{ $("bypass").checked=false; const volume=settings.volume; setSettings({...presets[b.dataset.preset],volume});});
$("reset").onclick=()=>{$("bypass").checked=false;setSettings({...initial,volume:settings.volume});};
$("bypass").onchange=applySettings;
let ctx=null,graph=null,initializing=null,buffer=null,source=null,offset=0,started=0,playing=false,loadGeneration=0,transportGeneration=0;
let waveform=new Uint8Array(1024);
function audioStatus(msg,state) { $("audio-status").textContent=msg; if(state)$("audio-state").textContent=state; }
async function ensureAudio() {
  if(graph && ctx.state!=="closed") { await ctx.resume(); return; }
  if(initializing) return initializing;
  initializing=(async()=>{
    const AudioContext=window.AudioContext||window.webkitAudioContext;
    if(!AudioContext)throw new Error("Web Audio is not supported by this browser.");
    ctx=new AudioContext({latencyHint:"interactive"});
    try {
      await ctx.resume();
      if(!ctx.audioWorklet)throw new Error("AudioWorklet requires a supported browser and HTTPS.");
      await ctx.audioWorklet.addModule("glitch-worklet.js");
      const worklet=new AudioWorkletNode(ctx,"nooauria-glitch",{outputChannelCount:[2]});
      const filter=ctx.createBiquadFilter();filter.type="lowpass";filter.Q.value=.2;
      const amp=ctx.createGain(),pan=ctx.createStereoPanner(),delay=ctx.createDelay(1),wet=ctx.createGain(),sum=ctx.createGain(),gain=ctx.createGain(),comp=ctx.createDynamicsCompressor(),analyser=ctx.createAnalyser();
      const pulse=ctx.createOscillator(),spin=ctx.createOscillator(),pulseDepth=ctx.createGain(),spinDepth=ctx.createGain();
      pulse.connect(pulseDepth).connect(amp.gain);spin.connect(spinDepth).connect(pan.pan);pulse.start();spin.start();
      delay.delayTime.value=.23; worklet.connect(filter).connect(amp).connect(pan);pan.connect(sum);pan.connect(delay).connect(wet).connect(sum);sum.connect(gain).connect(comp).connect(analyser).connect(ctx.destination);
      comp.threshold.value=-14;comp.knee.value=8;comp.ratio.value=12;comp.attack.value=.003;comp.release.value=.15;
      analyser.fftSize=1024; graph={worklet,filter,amp,pan,wet,gain,pulse,spin,pulseDepth,spinDepth,analyser};
      applySettings();
    } catch(e){await ctx.close().catch(()=>{});ctx=null;graph=null;throw e;}
  })().finally(()=>initializing=null);
  return initializing;
}
function applySettings() {
  if(!graph || !ctx)return;
  const b=$("bypass").checked, v=settings, t=ctx.currentTime;
  const ramp=(p,x)=>p.setTargetAtTime(x,t,.03);
  for(const name of ["glitch","grain","crush"]) ramp(graph.worklet.parameters.get(name),name==="grain"?v[name]:b?0:v[name]/100);
  ramp(graph.filter.frequency,b?Math.min(ctx.sampleRate/2-1,20000):Math.min(ctx.sampleRate/2-1,v.filter));
  const depth=b?0:v.tremolo/100; ramp(graph.amp.gain,1-depth/2);ramp(graph.pulseDepth.gain,depth/2);
  ramp(graph.pulse.frequency,v.rate);ramp(graph.spin.frequency,v.rate/3);ramp(graph.spinDepth.gain,b?0:v.space/100);
  ramp(graph.wet.gain,b?0:v.echo/100*.5);ramp(graph.gain.gain,playing?v.volume/100*.5:0);
}
function position(looping=$("loop").checked) {
  if(!buffer)return 0;
  let p=offset+(playing && ctx?ctx.currentTime-started:0);
  if(looping) p%=buffer.duration;
  return Math.max(0,Math.min(p,buffer.duration));
}
function updateTransport() {
  $("play").disabled=!buffer; $("stop").disabled=!buffer;
  $("play").textContent=playing?"Pause":"Play";
  const p=position(),d=buffer?.duration||0, fmt=x=>Math.floor(x/60)+":"+String(Math.floor(x%60)).padStart(2,"0");
  $("time").textContent=fmt(p)+" / "+fmt(d); $("progress").value=d?p/d:0;
}
function stopAudio(reset=true) {
  transportGeneration++;
  if(source){const old=source;source=null;old.onended=null;try{old.stop();}catch{} old.disconnect();}
  playing=false; if(reset)offset=0;
  if(graph) { graph.worklet.port.postMessage("reset"); graph.gain.gain.cancelScheduledValues(ctx.currentTime); graph.gain.gain.setValueAtTime(0,ctx.currentTime); }
  updateTransport(); if(buffer)audioStatus("Playback stopped.","Ready");
}
async function playAudio() {
  if(!buffer || currentMode!=="lab")return;
  if(playing){offset=position();stopAudio(false);audioStatus("Playback paused.","Paused");return;}
  const gen=++transportGeneration;
  try{
    const activeBuffer=buffer; await ensureAudio();
    if(gen!==transportGeneration || activeBuffer!==buffer || currentMode!=="lab")return;
    if(ctx.state!=="running")throw new Error("Audio could not start. Try pressing Play again.");
    if(offset>=buffer.duration)offset=0;
    source=ctx.createBufferSource(); source.buffer=buffer;source.loop=$("loop").checked;source.connect(graph.worklet);
    const current=source; current.onended=()=>{if(source===current){source=null;playing=false;offset=0;current.disconnect();updateTransport();audioStatus("Playback ended.","Ready");}};
    started=ctx.currentTime;playing=true;applySettings();source.start(0,offset);updateTransport();audioStatus("Processing independent audio in real time.","Live");
  }catch(err){if(gen===transportGeneration)audioStatus(err.message,"Error");}
}
function setBuffer(next,title) {stopAudio();buffer=next;offset=0;$("source-title").textContent=title;updateTransport();audioStatus("Loaded. Press Play to listen.","Ready");}
function demoBuffer() {
  const seconds=12, sr=ctx.sampleRate, b=ctx.createBuffer(2,Math.floor(sr*seconds),sr),notes=[55,65.406,73.416,82.407,55,65.406,48.999,73.416];
  for(let ch=0;ch<2;ch++){const d=b.getChannelData(ch);for(let i=0;i<d.length;i++){const t=i/sr, beat=Math.floor(t*4), u=(t*4)%1, f=notes[beat%notes.length], a=Math.min(1,t*10,(seconds-t)*10), env=Math.sin(Math.PI*u)**2;
    d[i]=a*(.14*Math.sin(2*Math.PI*f*t)*env+.055*Math.sin(2*Math.PI*f*2*t+ch*.4)*env+.045*Math.sin(2*Math.PI*110*t+ch*.3)*(.7+.3*Math.sin(2*Math.PI*.25*t))+.035*Math.sin(2*Math.PI*440*t)*Math.exp(-u*7)*Math.min(1,u*20));
  }}return b;
}
$("demo").onclick=async()=>{const gen=++loadGeneration;try{await ensureAudio();if(gen===loadGeneration&&currentMode==="lab")setBuffer(demoBuffer(),"Original demo · Mycelial pulse");}catch(e){if(gen===loadGeneration)audioStatus(e.message,"Error");}};
$("audio-file").onchange=async()=>{const file=$("audio-file").files?.[0];$("audio-file").value="";if(!file)return;const gen=++loadGeneration; if(file.size>100*1024*1024){audioStatus("Choose an audio file under 100 MB.","Error");return;}
  audioStatus("Decoding locally…","Loading");try{await ensureAudio();const decoded=await ctx.decodeAudioData(await file.arrayBuffer());if(gen===loadGeneration&&currentMode==="lab")setBuffer(decoded,file.name);}catch(e){if(gen===loadGeneration)audioStatus("Cannot load audio: "+e.message,"Error");}};
$("play").onclick=playAudio; $("stop").onclick=()=>stopAudio();
$("loop").onchange=()=>{if(source){const p=position(source.loop);source.loop=$("loop").checked;offset=p;started=ctx.currentTime;}};
function setMode(mode) {
  if(mode===currentMode)return;
  if(mode==="lab") playerEmpty();
  else {loadGeneration++;stopAudio();}
  currentMode=mode;
  $("spotify-panel").hidden=mode!=="spotify";$("lab-panel").hidden=mode!=="lab";
  $("spotify-mode").setAttribute("aria-pressed",mode==="spotify");$("lab-mode").setAttribute("aria-pressed",mode==="lab");
}
$("spotify-mode").onclick=()=>setMode("spotify");$("lab-mode").onclick=()=>setMode("lab");
const canvas=$("scope"),draw=canvas.getContext("2d");
function animate() {
  requestAnimationFrame(animate);
  if(currentMode!=="lab")return;
  updateTransport();
  if(!draw)return;
  const w=canvas.width,h=canvas.height;
  draw.fillStyle="#07130d";draw.fillRect(0,0,w,h);
  draw.strokeStyle="#1d3529";draw.lineWidth=1;
  for(let x=0;x<w;x+=36){draw.beginPath();draw.moveTo(x,0);draw.lineTo(x,h);draw.stroke();}
  for(let y=0;y<h;y+=30){draw.beginPath();draw.moveTo(0,y);draw.lineTo(w,y);draw.stroke();}
  if(playing&&graph)graph.analyser.getByteTimeDomainData(waveform);else waveform.fill(128);
  draw.strokeStyle="#69e4bb";draw.lineWidth=2;draw.beginPath();
  waveform.forEach((v,i)=>{const x=i/(waveform.length-1)*w,y=(v/255)*h;i?draw.lineTo(x,y):draw.moveTo(x,y);});draw.stroke();
}
animate();
window.addEventListener("pagehide",()=>{loadGeneration++;stopAudio();playerEmpty();if(ctx)ctx.suspend().catch(()=>{});});
