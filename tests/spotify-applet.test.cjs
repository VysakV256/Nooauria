// Run with: node --test tests/spotify-applet.test.cjs
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const root=path.join(__dirname,"../app/src/main/assets/web");
const app=fs.readFileSync(path.join(root,"spotify/app.js"),"utf8");
const html=fs.readFileSync(path.join(root,"spotify/index.html"),"utf8");
const habitat=fs.readFileSync(path.join(root,"index.html"),"utf8");
function pureFunctions(){
  const context=vm.createContext({URL});vm.runInContext(app.slice(app.indexOf("function parseSpotify"),app.indexOf("function external"))+app.slice(app.indexOf("function queryFromPrompt"),app.indexOf("function addResults")),context);
  return context;
}
test("applet links from the original habitat and every referenced ID exists",()=>{
  assert.match(habitat,/id="spotify-link" href="\.\/spotify\/"/);
  for(const [,id] of app.matchAll(/\$\("([^"]+)"\)/g)) assert.ok(html.includes('id="'+id+'"'),id);
  assert.match(html,/src="app\.js"/);assert.match(html,/href="style\.css"/);
});
test("valid Spotify URLs and URIs normalize; foreign, invalid or credentialed URLs are rejected",()=>{
  const c=pureFunctions(),id="37i9dQZF1DX4sWSpwq3LiO";
  for(const input of ["spotify:playlist:"+id,"https://open.spotify.com/playlist/"+id+"?si=x","https://open.spotify.com/intl-en/embed/playlist/"+id]){
    const item=c.parseSpotify(input);assert.equal(item?.type,"playlist");assert.equal(item?.id,id);assert.equal(c.spotifyUrl(item),"https://open.spotify.com/playlist/"+id);
  }
  for(const input of ["https://evil.example/playlist/"+id,"https://open.spotify.com.evil.example/playlist/"+id,"http://open.spotify.com/playlist/"+id,"https://evil@open.spotify.com/playlist/"+id,"https://open.spotify.com:8888/playlist/"+id,"spotify:playlist:bad","javascript:alert(1)","https://open.spotify.com/playlist/"+id+"/extra"])assert.equal(c.parseSpotify(input),null,input);
});
test("conversational search normalizes queries and encodes search URLs",()=>{
  const c=pureFunctions();
  assert.equal(c.queryFromPrompt("Find me some glitch IDM playlists"),"glitch IDM");
  assert.equal(c.queryFromPrompt("More dark","ambient"),"ambient dark");
  assert.equal(c.searchUrl("glitch & IDM"),"https://open.spotify.com/search/glitch%20%26%20IDM");
});
function worklet(){
  let Processor;
  const context=vm.createContext({sampleRate:48000,Float32Array,AudioWorkletProcessor:class{constructor(){this.port={};}},registerProcessor(name,cls){assert.equal(name,"nooauria-glitch");Processor=cls;}});
  vm.runInContext(fs.readFileSync(path.join(root,"spotify/glitch-worklet.js"),"utf8"),context);
  return new Processor();
}
function run(proc,glitch,crush){
  const n=128, left=new Float32Array(n).map((_,i)=>Math.sin(i*.21)*.5),right=new Float32Array(n).map((_,i)=>Math.cos(i*.13)*.5),out=[new Float32Array(n),new Float32Array(n)];
  proc.process([[left,right]],[out],{glitch:new Float32Array([glitch]),grain:new Float32Array([30]),crush:new Float32Array([crush])});return {left,right,out};
}
test("clean worklet passes through stereo samples unchanged",()=>{
  const {left,right,out}=run(worklet(),0,0);assert.deepEqual(out[0],left);assert.deepEqual(out[1],right);
});
test("mutated signal stays finite, bounded and actually changes samples; reset clears state",()=>{
  const proc=worklet();let changed=false;
  for(let j=0;j<80;j++){const {left,out}=run(proc,.7,.6);for(let i=0;i<left.length;i++){assert.ok(Number.isFinite(out[0][i])&&Math.abs(out[0][i])<=1);changed ||= Math.abs(out[0][i]-left[i])>.001;}}
  assert.equal(changed,true);proc.port.onmessage({data:"reset"});assert.equal(proc.phase,0);assert.equal(proc.write,0);assert.ok(proc.ring[0].every(x=>x===0));
});
test("Spotify mode unloads the embed before local DSP mode; only local buffers enter the worklet",()=>{
  assert.match(app,/if\(mode==="lab"\) playerEmpty\(\)/);
  assert.match(app,/source\.buffer=buffer;source\.loop=.*?source\.connect\(graph\.worklet\)/);
  assert.doesNotMatch(app,/getDisplayMedia|captureStream|MediaElementAudioSource|createMediaElementSource/);
});
