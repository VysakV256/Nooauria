/* Original real-time stereo fragment repetition and sample reduction. */
class NooauriaGlitch extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [
    {name:"glitch",defaultValue:0,minValue:0,maxValue:1},
    {name:"grain",defaultValue:90,minValue:30,maxValue:240},
    {name:"crush",defaultValue:0,minValue:0,maxValue:1}
  ]; }
  constructor() {
    super();
    this.capacity=Math.ceil(sampleRate*.6);
    this.ring=[new Float32Array(this.capacity),new Float32Array(this.capacity)];
    this.held=[0,0];this.reset();
    this.port.onmessage=e=>{if(e.data==="reset")this.reset();};
  }
  reset(){this.write=0;this.phase=0;this.anchor=0;this.crushPhase=0;this.grainSize=Math.round(sampleRate*.09);this.ring.forEach(r=>r.fill(0));this.held.fill(0);}
  process(inputs,outputs,params) {
    const input=inputs[0]||[],out=outputs[0];if(!out?.length)return true;
    const at=(p,i)=>p.length===1?p[0]:p[i];
    for(let i=0;i<out[0].length;i++){
      const glitch=at(params.glitch,i),crush=at(params.crush,i);
      if(this.phase===0){this.grainSize=Math.max(1,Math.round(at(params.grain,i)*sampleRate/1000));this.anchor=(this.write-this.grainSize+this.capacity)%this.capacity;}
      const repeatIndex=(this.anchor+(this.phase%this.grainSize))%this.capacity;
      const edge=Math.min(1,this.phase/(sampleRate*.007),(this.grainSize*2-this.phase)/(sampleRate*.007));
      const mix=glitch*Math.max(0,edge);
      const holdLength=1+Math.round(crush*27);
      const steps=2**Math.round(16-12*crush);
      const update=this.crushPhase<=0||crush<.001;
      for(let ch=0;ch<out.length;ch++){
        const c=ch%2, inSample=(input[ch]||input[0])?.[i]||0;
        const repeated=this.ring[c][repeatIndex], mixed=inSample*(1-mix)+repeated*mix;
        this.ring[c][this.write]=inSample;
        if(update)this.held[c]=Math.round(mixed*steps)/steps;
        out[ch][i]=mixed*(1-crush)+this.held[c]*crush;
      }
      this.write=(this.write+1)%this.capacity;this.phase=(this.phase+1)%(this.grainSize*2);
      this.crushPhase=update?holdLength-1:this.crushPhase-1;
    }
    return true;
  }
}
registerProcessor("nooauria-glitch",NooauriaGlitch);
