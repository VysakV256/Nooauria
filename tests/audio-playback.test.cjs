// Run with: node --test tests/audio-playback.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const html = process.env.NOOAURIA_TEST_REF
  ? execFileSync('git', ['show', `${process.env.NOOAURIA_TEST_REF}:app/src/main/assets/web/index.html`], { cwd: root, encoding: 'utf8' })
  : fs.readFileSync(path.join(root, 'app/src/main/assets/web/index.html'), 'utf8');
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const pitchedProductionVoices = ['playProductionVoice', 'playPhaseweaveThread', 'playMetamorphicLiquidTone', 'playViridionWave', 'playViridianChime', 'playViridianSub'];

function habitat({ scoreOnly = false, trackAutomation = false, random } = {}) {
  const contexts = [], intervals = new Map(), elements = new Map(), groups = new Map(), errors = [];
  let nextTimer = 1;
  class Events {
    constructor() { this.listeners = new Map(); }
    addEventListener(name, fn) {
      if (!this.listeners.has(name)) this.listeners.set(name, []);
      this.listeners.get(name).push(fn);
    }
    emit(name) { for (const fn of this.listeners.get(name) || []) fn({ target: this, type: name }); }
  }
  class Param {
    constructor() { this.value = 0; this.automation = trackAutomation ? [] : null; }
    setValueAtTime(v, time) { this.set(v, time, 'set'); }
    linearRampToValueAtTime(v, time) { this.set(v, time, 'linearRamp'); }
    exponentialRampToValueAtTime(v, time) { assert.ok(v > 0); this.set(v, time, 'exponentialRamp'); }
    setTargetAtTime(v, time) { this.set(v, time, 'target'); }
    set(value, time, type) {
      assert.ok(Number.isFinite(value));
      this.value = value;
      this.automation?.push({ value, time, type });
    }
    cancelScheduledValues() {}
  }
  class Node extends Events {
    constructor(context, source = false) {
      super(); this.context = context; this.connections = []; this.source = source;
      for (const p of ['gain','frequency','detune','Q','pan','delayTime','threshold','knee','ratio','attack','release','playbackRate']) this[p] = new Param();
      context.nodes.push(this);
    }
    connect(node) { this.connections.push(node); }
    disconnect() { this.connections = []; }
    start(at = this.context.currentTime) { this.started = true; this.startAt = at; this.context.starts++; }
    stop(at = this.context.currentTime) { if (this.scheduledStopAt === undefined) this.scheduledStopAt = at; this.stopAt = at; }
    setPeriodicWave(wave) {
      assert.equal(wave.context, this.context, 'A cached waveform must belong to the current context');
      this.wave = wave;
    }
    getByteFrequencyData(data) { data.fill(24); }
    finish() { if (!this.ended) { this.ended = true; this.emit('ended'); if (this.onended) this.onended(); } }
  }
  class Context extends Events {
    constructor() {
      super(); this.state = 'suspended'; this.currentTime = 0; this.sampleRate = 48000;
      this.nodes = []; this.starts = 0; this.pending = []; this.manual = false;
      this.destination = {}; contexts.push(this);
    }
    createOscillator() { return new Node(this, true); }
    createBufferSource() { return new Node(this, true); }
    createGain() { return new Node(this); }
    createBiquadFilter() { return new Node(this); }
    createStereoPanner() { return new Node(this); }
    createWaveShaper() { return new Node(this); }
    createDelay() { return new Node(this); }
    createDynamicsCompressor() { return new Node(this); }
    createAnalyser() { const n = new Node(this); n.frequencyBinCount = 64; return n; }
    createBuffer(channels, size, sampleRate) {
      const data = Array.from({length:channels}, () => new Float32Array(size));
      return { length:size, duration:size / sampleRate, getChannelData: channel => data[channel] };
    }
    createPeriodicWave() { return { context: this }; }
    change(state) { this.state = state; this.emit('statechange'); }
    transition(kind) {
      if (this.state === 'closed') return Promise.reject(new Error('Context closed'));
      if (this.failNextResume && kind === 'resume') { this.failNextResume = false; return Promise.reject(new Error('User gesture required')); }
      if (this.manual) return new Promise((resolve, reject) => this.pending.push({ kind, resolve, reject }));
      return Promise.resolve().then(() => this.change(kind === 'resume' ? 'running' : 'suspended'));
    }
    resume() { return this.transition('resume'); }
    suspend() { return this.transition('suspend'); }
    finishTransition(kind) {
      const i = this.pending.findIndex(p => p.kind === kind);
      assert.ok(i >= 0, `Expected a pending ${kind}`);
      const p = this.pending.splice(i, 1)[0];
      this.change(kind === 'resume' ? 'running' : 'suspended'); p.resolve();
    }
    advance(seconds) {
      if (this.state !== 'running') return;
      this.currentTime += seconds;
      for (const n of this.nodes) if (n.source && n.started && n.stopAt <= this.currentTime) n.finish();
    }
  }
  const document = new Events();
  document.hidden = false;
  function element(id) {
    if (!elements.has(id)) {
      const e = new Events(); e.id = id; e.dataset = {}; e.value = 50; e.textContent = '';
      e.classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
      e.attributes = new Map();
      e.setAttribute = (name, value) => e.attributes.set(name, String(value));
      e.getAttribute = name => e.attributes.get(name);
      e.getContext = () => new Proxy({}, { get: () => () => {} });
      e.click = () => { e.emit('click'); document.emit('click'); };
      elements.set(id, e);
    }
    return elements.get(id);
  }
  for (const attribute of ['amplifier','lifeway','spectrum','geometry','track-mode']) {
    const list = [...html.matchAll(new RegExp(`data-${attribute}="([^"]+)"`, 'g'))].map(m => {
      const e = element(`${attribute}:${m[1]}`); e.dataset[attribute === 'track-mode' ? 'trackMode' : attribute] = m[1]; e.checked = true; return e;
    });
    groups.set(`[data-${attribute}]`, list);
  }
  document.getElementById = element;
  document.querySelectorAll = s => groups.get(s) || [];
  document.body = element('body'); document.documentElement = element('html');
  const window = new Events(); window.AudioContext = Context; window.innerWidth = 1200; window.innerHeight = 800;
  const sandbox = { window, document, performance: { now: () => 0 },
    requestAnimationFrame: () => {}, console: { log() {}, warn: (...a) => errors.push(a), error: (...a) => errors.push(a) },
    setInterval: fn => { const id = nextTimer++; intervals.set(id, fn); return id; },
    clearInterval: id => intervals.delete(id), setTimeout: () => nextTimer++, clearTimeout() {} };
  if (random) sandbox.Math = Object.assign(Object.create(Math), { random });
  vm.createContext(sandbox);
  vm.runInContext(script + `\nthis.inspectAudio = () => ({ context: audioCtx, step: stepIndex, playing: state.isPlaying, voiceCount: typeof activeVoices === 'undefined' ? activeVoiceCount : activeVoices.size, wave: crystalLeadWave, master: masterGain });`, sandbox);
  vm.runInContext(`
    this.inspectArrangement = () => ({ elapsed: arrangementTime(), ...arrangementAt(arrangementTime()), bpm: state.bpm });
    this.inspectTrack = () => generatedTrack;
    this.inspectScoreGraph = () => ({ gate: typeof scoreGate === 'undefined' ? null : scoreGate, echo: crystalEcho, delay: delayNode, delayReturn: delayReturnGain,
      cognitive: typeof cognitiveOutput === 'undefined' ? null : cognitiveOutput });
    this.inspectAtmosphere = () => ({ carrier:binauralGain?.gain.value, beacon:solfeggioGain?.gain.value });
    this.scoreEvents = [];
  `, sandbox);
  if (scoreOnly) vm.runInContext(`
    for (const name of ['playKick','playSnare','playHiHat','playGhostSnare','playBass','playMysticalSub','playSynthLead','playSurgeSpark',...${JSON.stringify(pitchedProductionVoices)},'playCyberSample','playSoundSlab','playExursivePercussion','playLensVoice','playViridianBeat']) {
      const record = (...args) => scoreEvents.push({ instrument:name, section:generatedTrack?.section, step:stepIndex, time:args[0], args:args.slice(1) });
      eval(name + ' = record');
    }
  `, sandbox);
  return { contexts, intervals, groups, element, document, window, errors, inspect: sandbox.inspectAudio,
    atmosphere: sandbox.inspectAtmosphere, track: sandbox.inspectTrack, scoreGraph: sandbox.inspectScoreGraph, arrangement: sandbox.inspectArrangement, scoreEvents: sandbox.scoreEvents, spark: sandbox.playSurgeSpark, trinary: sandbox.playTrinaryChime, binaryBurst: sandbox.playBinaryBurst,
    viridianChime: sandbox.playViridianChime,
    click: (kind, name) => element(`${kind}:${name}`).click(),
    advance(seconds) { const ctx = sandbox.inspectAudio().context; ctx.advance(seconds); for (const fn of [...intervals.values()]) fn(); } };
}

test('Noetic Surge has electronic twinkles and dynamic waves above a straight trance pulse', async () => {
  const h = habitat({ scoreOnly:true });
  h.click('amplifier','NOETIC_SURGE'); await settle();
  const levels = [];
  const stepSeconds = 15 / h.arrangement().bpm;
  for (let tick=0; tick<150; tick++) { h.advance(stepSeconds); levels.push(h.arrangement().leadLevel); }
  const sparks = h.scoreEvents.filter(e => e.instrument === 'playSurgeSpark');
  assert.equal(h.scoreEvents.filter(e => e.instrument === 'playHiHat').length, 0, 'Surge must not schedule cymbals');
  assert.ok(sparks.every(e => e.args[2] >= .27), 'Electronic sparkles should sit forward in the mix');
  assert.ok(sparks.length > 140, 'The surge needs rapid pitched bursts, not just more hats');
  assert.ok(new Set(sparks.map(e => e.args[0])).size >= 15, 'Twinkles should develop across pitches and harmonic changes');
  assert.ok(Math.min(...sparks.map(e => e.args[3])) < -.5 && Math.max(...sparks.map(e => e.args[3])) > .5);
  assert.ok(Math.max(...levels) / Math.min(...levels) > 3, 'Pressure waves need audible dynamic contrast');
  assert.ok(sparks.some((e,i) => i && e.step === sparks[i-1].step && e.time > sparks[i-1].time), 'Bursts must subdivide the sixteenth-note grid');
  assert.ok(h.scoreEvents.some(e => e.instrument === 'playProductionVoice' && e.args[2] === 'sub'));
  assert.equal(h.scoreEvents.filter(e => e.instrument === 'playMysticalSub').length, 0);
  const firstBarKicks = h.scoreEvents.filter(e => e.instrument === 'playKick' && e.step < 16).map(e => e.step);
  assert.deepEqual(Array.from(firstBarKicks), [0,4,8,12], 'Surge must use a straight electronic pulse, not D&B breaks');
  assert.ok(h.scoreEvents.some(e => e.instrument === 'playProductionVoice' && e.args[2] === 'glass'));
  assert.ok(h.scoreEvents.some(e => e.instrument === 'playProductionVoice' && e.args[2] === 'fm'));
  for (const mode of h.groups.get('[data-amplifier]')) {
    if (['NOETIC_SURGE','HYPERFOCUS_LENS','RTADAOLUAN'].includes(mode.dataset.amplifier)) continue;
    h.scoreEvents.length = 0; mode.click(); await settle();
    for (let tick=0; tick<32; tick++) h.advance(.125);
    if (mode.dataset.amplifier !== 'VIRIDION') {
      assert.equal(h.scoreEvents.filter(e => e.instrument === 'playSurgeSpark').length, 0, 'Surge bursts must not leak into unrelated biodynamics');
    }
    assert.equal(h.arrangement().surgeEnergy, undefined);
  }
});

test('Surge spark voices are bounded, sharply gated and released on rest', async () => {
  const h = habitat(); h.click('amplifier','NOETIC_SURGE'); await settle();
  h.inspect().context.advance(1);
  for (const spectrum of ['LIQUID','CRYSTAL']) {
    h.click('spectrum',spectrum); await settle();
    const context = h.inspect().context;
    const before = context.nodes.length;
    h.spark(context.currentTime + .02, 12000, .05, .1, -.7);
    const added = context.nodes.slice(before);
    const sources = added.filter(n => n.source);
    assert.equal(sources.length, 2);
    assert.ok(sources[0].frequency.value >= 1200 && sources[0].frequency.value <= 5200);
    const maxLength = spectrum === 'CRYSTAL' ? .026 : .045;
    for (const source of sources) assert.ok(source.stopAt - source.startAt <= maxLength + 1e-8);
    h.element('awaken').click(); await settle();
    assert.equal(h.inspect().voiceCount, 0);
    for (const node of added) assert.equal(node.connections.length, 0);
    h.element('awaken').click(); await settle(); context.advance(1);
  }
  assert.equal(h.errors.length, 0);
});

test('every biodynamic develops for 42 audio seconds without a short arrangement loop', async () => {
  const h = habitat({ scoreOnly:true });
  const harmonyPaths = new Set();
  const modes = h.groups.get('[data-amplifier]');
  for (const mode of modes) {
    h.scoreEvents.length = 0;
    mode.click(); await settle();
    const first = h.arrangement();
    assert.equal(first.elapsed, 0);
    harmonyPaths.add(JSON.stringify(first.score.harmony));
    const chapters = new Set([first.chapter]);
    const stepSeconds = 15 / first.bpm;
    while (h.arrangement().elapsed + stepSeconds < 42) {
      h.advance(stepSeconds);
      const a = h.arrangement();
      assert.equal(a.cycle, 0, mode.dataset.amplifier + ' must not restart before 42 seconds');
      chapters.add(a.chapter);
    }
    assert.equal(chapters.size, 6);
    const signatures = [];
    for (let start = 0; start + 32 < h.inspect().step; start += 32) {
      const phrase = h.scoreEvents.filter(e => ['playSynthLead',...pitchedProductionVoices,'playCyberSample','playSoundSlab','playExursivePercussion','playLensVoice'].includes(e.instrument) && e.step >= start && e.step < start + 32)
        .map(e => [e.step - start, ...e.args]);
      signatures.push(JSON.stringify(phrase));
    }
    assert.equal(new Set(signatures).size, signatures.length, mode.dataset.amplifier + ': repeated two-bar melody');
    h.advance(42 - h.arrangement().elapsed + .00001);
    assert.equal(h.arrangement().cycle, 1);
    assert.ok(h.arrangement().position < .001);
    assert.equal(h.inspect().context.state, 'running');
    assert.equal(h.intervals.size, 1);
  }
  assert.equal(harmonyPaths.size, modes.length - 1, 'Only Hyperfocus Lens and Rtadaoluan share a harmonic journey');
  assert.equal(h.errors.length, 0);
});

test('42-second audio clock survives rest, tempo changes and context reconstruction', async () => {
  const h = habitat(); h.click('amplifier','VIRIDION'); await settle();
  h.advance(12.5);
  h.element('awaken').click(); await settle();
  h.advance(50);
  assert.equal(h.arrangement().elapsed, 12.5, 'Rest must freeze the composition');
  h.element('awaken').click(); await settle();
  for (const bpm of [80, 190]) {
    h.element('tempo').value = bpm; h.element('tempo').emit('input'); await settle();
    assert.equal(h.arrangement().elapsed, 12.5);
    assert.equal(h.intervals.size, 1);
  }
  h.advance(9);
  h.inspect().context.change('closed'); await settle();
  assert.equal(h.arrangement().elapsed, 21.5);
  h.advance(20.499);
  assert.equal(h.arrangement().cycle, 0);
  h.advance(.002);
  assert.equal(h.arrangement().cycle, 1);
  assert.ok(Math.abs(h.arrangement().position - .001) < 1e-8);
  h.click('amplifier','AETHERFLUX'); await settle();
  assert.equal(h.arrangement().elapsed, 0, 'Selecting a new biodynamic starts its full arrangement');
  h.advance(8);
  h.click('lifeway','CHLOROPHYLL_MIND'); await settle();
  assert.equal(h.arrangement().elapsed, 0);
  assert.equal(h.errors.length, 0);
});

test('all audio graphs remain playable across a full arrangement and its boundary', async () => {
  for (const spectrum of ['LIQUID', 'CRYSTAL']) {
    const h = habitat(); h.click('spectrum', spectrum);
    for (const mode of h.groups.get('[data-amplifier]')) {
      mode.click(); await settle();
      const context = h.inspect().context;
      const stepSeconds = 15 / h.arrangement().bpm;
      let previousStarts = context.starts;
      for (let tick = 0; tick < Math.ceil(44 / stepSeconds); tick++) {
        h.advance(stepSeconds);
        assert.equal(context.state, 'running');
        assert.ok(h.inspect().voiceCount <= 22);
        if (tick % 16 === 15) {
          assert.ok(context.starts > previousStarts, mode.dataset.amplifier + ': audio graph stopped producing notes');
          previousStarts = context.starts;
        }
      }
      assert.equal(h.arrangement().cycle, 1);
      h.element('awaken').click(); await settle();
      assert.equal(h.inspect().voiceCount, 0);
      // Discard finished mock-node history; the real engine already disconnects these nodes.
      context.nodes = context.nodes.filter(n => !n.ended && n.stopAt === undefined);
    }
    assert.equal(h.errors.length, 0);
  }
});

test('Emerge | Rest starts and rests the biodynamic repeatedly', async () => {
  assert.match(html, /id="awaken"[^>]*aria-label="Emerge \| Rest"[^>]*aria-pressed="false"/);
  const h = habitat();
  const button = h.element('awaken');
  assert.equal(h.inspect().playing, false);
  for (let cycle = 0; cycle < 6; cycle++) {
    button.click(); await settle();
    assert.equal(button.getAttribute('aria-pressed'), 'true');
    assert.equal(button.getAttribute('title'), 'Rest: pause the selected biodynamic');
    assert.equal(h.inspect().context.state, 'running');
    assert.equal(h.intervals.size, 1);
    assert.ok(h.inspect().voiceCount > 0);
    button.click(); await settle();
    assert.equal(button.getAttribute('aria-pressed'), 'false');
    assert.equal(button.getAttribute('title'), 'Emerge: start the selected biodynamic');
    assert.equal(h.inspect().playing, false);
    assert.equal(h.inspect().context.state, 'suspended');
    assert.equal(h.inspect().voiceCount, 0);
    assert.equal(h.intervals.size, 0);
  }
  assert.equal(h.contexts.length, 1);
  assert.equal(h.errors.length, 0);
});

test('all biodynamics remain playable through repeated mode switches with one context and one clock', async () => {
  const h = habitat();
  const modes = h.groups.get('[data-amplifier]');
  for (let pass = 0; pass < 4; pass++) for (const spectrum of h.groups.get('[data-spectrum]')) for (const mode of modes) {
    spectrum.click(); mode.click(); await settle();
    const a = h.inspect();
    assert.equal(a.context.state, 'running'); assert.equal(h.intervals.size, 1);
    assert.ok(a.step > 0, 'The new mode should sound immediately');
    assert.ok(a.voiceCount > 0 && a.voiceCount <= 22);
    h.advance(.25);
  }
  assert.equal(h.contexts.length, 1); assert.equal(h.errors.length, 0);
  h.element('awaken').click(); await settle();
  assert.equal(h.inspect().voiceCount, 0); assert.equal(h.intervals.size, 0);
});

test('play wins when a previous pause finishes after its resume', async () => {
  const h = habitat(); h.click('amplifier','NOETIC_SURGE'); await settle();
  const ctx = h.inspect().context; ctx.manual = true;
  h.element('awaken').click();
  h.click('amplifier','POLYATTENTION');
  ctx.finishTransition('resume'); await settle();
  ctx.finishTransition('suspend'); await settle();
  ctx.finishTransition('resume'); await settle();
  assert.equal(ctx.state, 'running'); assert.equal(h.intervals.size, 1); assert.ok(h.inspect().step > 0);
});

test('pause wins when an earlier resume completes late', async () => {
  const h = habitat(); h.click('amplifier','NOETIC_SURGE'); await settle();
  h.element('awaken').click(); await settle();
  const ctx = h.inspect().context; ctx.manual = true;
  h.click('amplifier','AETHERFLUX'); h.element('awaken').click();
  ctx.finishTransition('suspend'); await settle();
  ctx.finishTransition('resume'); await settle();
  ctx.finishTransition('suspend'); await settle();
  assert.equal(ctx.state, 'suspended'); assert.equal(h.inspect().playing, false); assert.equal(h.intervals.size, 0);
});

test('closed context is rebuilt with a fresh Crystal waveform', async () => {
  const h = habitat(); h.click('spectrum','CRYSTAL'); h.click('amplifier','NOETIC_SURGE'); await settle();
  h.advance(.2);
  const before = h.inspect(); assert.ok(before.wave);
  before.context.change('closed'); await settle();
  h.click('amplifier','VIRIDION'); await settle();
  const after = h.inspect();
  assert.notEqual(before.context, after.context); assert.notEqual(before.wave, after.wave);
  assert.equal(after.context.state, 'running'); assert.equal(h.intervals.size, 1); assert.equal(h.errors.length, 0);
});

test('interrupted or rejected playback can recover on a subsequent gesture', async () => {
  const h = habitat(); h.click('amplifier','PHASEWEAVE'); await settle();
  const ctx = h.inspect().context; ctx.failNextResume = true; ctx.change('interrupted'); await settle();
  assert.match(h.element('pulse-readout').textContent, /resume/);
  h.click('amplifier','HYPERASTRA'); await settle();
  assert.equal(ctx.state, 'running'); assert.equal(h.intervals.size, 1);
  h.element('awaken').click(); await settle(); h.window.emit('focus'); await settle();
  assert.equal(ctx.state, 'suspended'); assert.equal(h.intervals.size, 0);
});

test('a fresh gesture retries a browser-blocked resume that never settled', async () => {
  const h = habitat(); h.click('amplifier','NOETIC_SURGE'); await settle();
  const ctx = h.inspect().context; ctx.manual = true;
  ctx.change('interrupted'); await settle();
  assert.equal(ctx.pending.length, 1);
  h.click('amplifier','EXURSIVE_FLOW');
  assert.ok(ctx.pending.length > 1, 'Gesture must issue another resume instead of waiting forever');
  const retry = ctx.pending.pop(); ctx.change('running'); retry.resolve(); await settle();
  assert.equal(ctx.state, 'running'); assert.equal(h.intervals.size, 1);
  assert.ok(h.inspect().step > 0);
});

test('voices disconnect on ended, and late ended events cannot consume new voice slots', async () => {
  const h = habitat(); h.click('amplifier','AETHERFLUX'); await settle();
  h.advance(.2);
  const ctx = h.inspect().context; const old = ctx.nodes.filter(n => n.source && Number.isFinite(n.stopAt));
  assert.ok(old.length > 0);
  h.click('amplifier','NOETIC_SURGE'); await settle();
  const count = h.inspect().voiceCount;
  for (const n of old) { n.finish(); assert.equal(n.connections.length, 0); }
  assert.equal(h.inspect().voiceCount, count);
  ctx.advance(2); assert.equal(h.inspect().voiceCount, 0);
  for (const n of ctx.nodes.filter(n => n.ended)) assert.equal(n.connections.length, 0);
});

test('lifeway switching and rapid repeated rest/start remain playable', async () => {
  const h = habitat();
  for (let i=0;i<3;i++) for (const lifeway of h.groups.get('[data-lifeway]')) {
    lifeway.click(); await settle();
    h.element('awaken').click(); lifeway.click(); await settle();
    assert.equal(h.inspect().context.state, 'running'); assert.equal(h.intervals.size, 1);
    h.advance(.3);
  }
  assert.equal(h.errors.length, 0); assert.equal(h.contexts.length, 1);
});


test('stochastic tracks give one selected mode to each emergence and finish on the audio clock', async () => {
  const h = habitat();
  const tempos = { NOETIC_SURGE:144, PHASEWEAVE:132, AETHERFLUX:92 };
  for (const input of h.groups.get('[data-track-mode]')) input.checked = input.dataset.trackMode in tempos;
  h.element('track-length').value = '126';
  h.element('generate-track').click(); await settle();
  const track = h.track();
  assert.equal(track.sections.length, 42);
  assert.equal(track.interval, 3);
  for (const [i, section] of track.sections.entries()) {
    assert.ok(section.mode in tempos);
    assert.equal(section.layers, undefined);
    if (i) assert.notEqual(section.mode, track.sections[i-1].mode);
  }
  assert.equal(h.arrangement().bpm, tempos[track.sections[0].mode]);
  for (let tick=0; tick<31; tick++) h.advance(.1);
  assert.equal(h.track().section, 1);
  assert.equal(h.arrangement().bpm, tempos[track.sections[1].mode]);
  assert.equal(h.intervals.size, 1);
  h.element('awaken').click(); await settle();
  const elapsed = h.arrangement().elapsed;
  h.advance(20); assert.equal(h.arrangement().elapsed, elapsed);
  h.element('awaken').click(); await settle();
  for (let tick=0; tick<1230; tick++) h.advance(.1);
  await settle();
  assert.equal(h.track(), null); assert.equal(h.inspect().playing, false);
  assert.equal(h.intervals.size, 0); assert.equal(h.inspect().voiceCount, 0);
  assert.match(h.element('track-status').textContent, /complete/);
  assert.equal(h.errors.length, 0);
});

test('composer emergences restart their beat and schedule only the selected mode', async () => {
  const h = habitat({ scoreOnly:true });
  for (const input of h.groups.get('[data-track-mode]')) input.checked = ['NOETIC_SURGE', 'POLYATTENTION'].includes(input.dataset.trackMode);
  h.element('track-interval').value = '1.5';
  h.element('generate-track').click(); await settle();
  for (let tick = 0; tick < 121; tick++) h.advance(.05);
  assert.equal(h.track().section, 4);
  for (let index = 0; index < 4; index++) {
    const events = h.scoreEvents.filter(event => event.section === index);
    assert.ok(events.length > 0, 'Every emergence should schedule an audible score');
    assert.equal(events[0].step, 0, 'Every mode should start on its first step');
    if (h.track().sections[index].mode === 'POLYATTENTION') {
      assert.ok(events.every(event => event.instrument === 'playCyberSample'), 'Polyattention must remain a sample-only emergence');
    } else {
      assert.ok(events.some(event => event.instrument === 'playSurgeSpark'));
      assert.ok(events.some(event => event.instrument === 'playKick' && event.step === 0));
      assert.ok(events.every(event => event.instrument !== 'playCyberSample'), 'Polyattention must not leak beneath Noetic Surge');
    }
  }
  assert.equal(h.errors.length, 0);
});

test('composer boundaries gate old tails and disconnect its outgoing voices and delay paths', async () => {
  const h = habitat({ trackAutomation:true });
  for (const input of h.groups.get('[data-track-mode]')) input.checked = ['EXURSIVE_FLOW', 'POLYATTENTION'].includes(input.dataset.trackMode);
  h.element('track-interval').value = '.5';
  h.element('generate-track').click(); await settle();
  const ctx = h.inspect().context;
  const outgoing = h.track().sections.findIndex(section => section.mode === 'EXURSIVE_FLOW');
  for (let tick = 0; tick < 27 && h.track().section < outgoing; tick++) h.advance(.02);
  assert.equal(h.track().section, outgoing);
  const boundary = (outgoing + 1) * h.track().interval;
  h.advance(.02);
  const oldGraph = h.scoreGraph();
  assert.ok(oldGraph.gate.gain.automation.some(event => ['set', 'linearRamp'].includes(event.type) &&
    event.value === 0 && Math.abs(event.time - boundary) < .0001),
    'The score output must reach silence at the exact audio-time boundary');

  function reachesOutput(node, seen = new Set()) {
    if (node === ctx.destination) return true;
    if (seen.has(node)) return false;
    seen.add(node);
    return node.connections?.some(target => reachesOutput(target, seen)) ?? false;
  }

  const oldVoices = ctx.nodes.filter(node => node.source && node.started && node.scheduledStopAt > boundary && reachesOutput(node));
  assert.ok(oldVoices.length > 0, 'The outgoing Exursive slab must still have a tail to test');
  for (let tick = 0; tick < 27 && h.track().section === outgoing; tick++) h.advance(.02);
  assert.equal(h.track().section, outgoing + 1);
  assert.equal(h.contexts.length, 1);
  assert.equal(h.intervals.size, 1);
  for (const source of oldVoices) {
    assert.ok(source.stopAt <= ctx.currentTime);
    assert.equal(source.connections.length, 0, 'Outgoing sources cannot stay connected through the switch');
  }
  for (const node of [oldGraph.gate, oldGraph.echo, oldGraph.delay]) {
    assert.ok(!reachesOutput(node), 'Old delay and output paths cannot play into the next emergence');
  }
  const newGraph = h.scoreGraph();
  assert.notEqual(newGraph.gate, oldGraph.gate);
  assert.ok(reachesOutput(newGraph.gate), 'The incoming emergence needs an audible output path');
  assert.ok(h.inspect().voiceCount > 0);
  assert.equal(h.errors.length, 0);
});

test('composer validates the pool and manual selection exits a generated track', async () => {
  const h = habitat();
  for (const input of h.groups.get('[data-track-mode]')) input.checked = false;
  h.element('generate-track').click(); await settle();
  assert.equal(h.track(), null); assert.equal(h.contexts.length, 0);
  assert.match(h.element('track-status').textContent, /choose|select/i);
  h.click('lifeway', 'CHLOROPHYLL_MIND'); await settle();
  assert.equal(h.scoreGraph().cognitive.gain.value, 1);
  for (const input of h.groups.get('[data-track-mode]')) input.checked = input.dataset.trackMode === 'PHASEWEAVE';
  h.element('generate-track').click(); await settle();
  assert.ok(h.track());
  assert.ok(h.track().sections.every(section => section.mode === 'PHASEWEAVE'));
  assert.equal(h.scoreGraph().cognitive.gain.value, 0, 'Previous lifeway tones cannot run under a generated emergence');
  h.element('generate-track').click(); await settle();
  assert.equal(h.intervals.size, 1); assert.equal(h.contexts.length, 1);
  h.click('amplifier','VIRIDION'); await settle();
  assert.equal(h.track(), null); assert.equal(h.inspect().playing, true);
  assert.equal(h.scoreGraph().cognitive.gain.value, 1, 'Manual playback regains its normal audio path');
});


test('hyperdynamic interval controls transitions independently of tempo', async () => {
  const h = habitat();
  h.element('track-interval').value = '1.5';
  h.element('generate-track').click(); await settle();
  assert.equal(h.track().interval, 1.5);
  h.advance(1.4); assert.equal(h.track().section, 0);
  h.advance(.2); assert.equal(h.track().section, 1);
  h.element('track-interval').value = '-1';
  h.element('generate-track').click(); await settle();
  assert.equal(h.track().interval, 3);
  assert.equal(h.intervals.size, 1);
});


test('production grooves have distinct kick patterns and a composer emergence has one bass lane', async () => {
  const h = habitat({ scoreOnly:true });
  const signatures = new Set();
  for (const mode of ['EXURSIVE_FLOW','HYPERFOCUS_LENS','RTADAOLUAN','DIVERGENCE_ENGINE','PHASEWEAVE','AETHERFLUX','METAMORPHIC_PULSE','VIRIDION','VIRIDIAN','HYPERASTRA','PRISM_BREAKS','VELVET_CIRCUIT','AXIOM_BLOOM']) {
    h.scoreEvents.length = 0;
    h.click('amplifier',mode); await settle();
    for (let i=0;i<15;i++) h.advance(15 / h.arrangement().bpm);
    signatures.add(JSON.stringify(h.scoreEvents.filter(e => e.instrument === 'playKick').map(e => e.step)));
    assert.ok(h.scoreEvents.some(e => pitchedProductionVoices.includes(e.instrument)), mode + ' must have pitched production voices');
  }
  assert.ok(signatures.size >= 8, 'Genres need rhythmically distinct foundations');
  for (const input of h.groups.get('[data-track-mode]')) input.checked = ['VELVET_CIRCUIT','PRISM_BREAKS','AXIOM_BLOOM'].includes(input.dataset.trackMode);
  h.element('generate-track').click(); await settle();
  h.scoreEvents.length = 0;
  for (let i=0;i<16;i++) h.advance(15 / h.arrangement().bpm);
  assert.equal(h.scoreEvents.filter(e => e.instrument === 'playBass' || e.instrument === 'playMysticalSub').length, 0);
  assert.ok(h.scoreEvents.filter(e => e.instrument === 'playProductionVoice' && e.args[2] === 'sub').length <= 5);
  assert.equal(h.errors.length, 0);
});

test('FM production voices retain centered bass, stereo layers and bounded voice cleanup', async () => {
  const h = habitat(); h.click('amplifier','VELVET_CIRCUIT'); await settle();
  for (let i=0;i<80;i++) h.advance(.12);
  const ctx = h.inspect().context;
  assert.ok(ctx.nodes.some(n => n.pan.value < -.2));
  assert.ok(ctx.nodes.some(n => n.pan.value > .2));
  assert.ok(h.inspect().voiceCount <= 22);
  h.element('awaken').click(); await settle();
  assert.equal(h.inspect().voiceCount, 0);
  assert.equal(h.intervals.size, 0);
  assert.equal(h.errors.length, 0);
});

test('Phaseweave crosses centered sub-bass and soft stereo strands, even in the shortest Chaosflux emergence', async () => {
  const h = habitat({ scoreOnly:true });
  h.click('amplifier', 'PHASEWEAVE'); await settle();
  const sixteenth = 15 / h.arrangement().bpm;
  for (let i = 0; i < 35; i++) h.advance(sixteenth);
  const threads = layer => h.scoreEvents.filter(e => e.instrument === 'playPhaseweaveThread' && e.args[2] === layer);
  const sub = threads('sub');
  const bright = threads('bright');
  assert.deepEqual(Array.from(sub, e => e.step), [0, 7, 14, 21, 28, 35]);
  assert.deepEqual(Array.from(new Set(bright.map(e => e.step))), [1, 6, 11, 16, 21, 26, 31]);
  assert.ok(sub.every(e => e.args[0] < 80 && e.args[4] === 0));
  assert.ok(bright.every(e => e.args[0] > 200));
  assert.ok(bright.some(e => e.args[4] > .5) && bright.some(e => e.args[4] < -.5));
  assert.ok(bright[0].time < sub[0].time + sub[0].args[1]);
  assert.ok(h.scoreEvents.every(e => ['playPhaseweaveThread', 'playKick'].includes(e.instrument)));

  for (let tick = 36; tick < Math.floor(42 / sixteenth); tick++) h.advance(sixteenth);
  const degreesBetween = (root, start, end) => new Set(threads('bright')
    .filter(e => e.time >= start && e.time < end)
    .map(e => Math.round(12 * Math.log2(e.args[0] / (root * 4)))));
  assert.deepEqual(degreesBetween(55, 0, .49), new Set([7, 14]), 'Open with a fifth and ninth');
  const ascent = degreesBetween(55 * Math.pow(2, 5 / 12), 28.3, 34.8);
  assert.ok(ascent.has(16) && ascent.has(18), 'D major third and Lydian raised fourth');
  assert.ok(degreesBetween(55, 35.3, 39.9).has(16), 'Resolve in A major');
  const returnTones = degreesBetween(55, 40.3, 42);
  assert.ok(returnTones.size > 0 && [...returnTones].every(degree => [12, 14, 19].includes(degree)));

  for (const input of h.groups.get('[data-track-mode]')) input.checked = input.dataset.trackMode === 'PHASEWEAVE';
  h.element('track-interval').value = '.5';
  h.scoreEvents.length = 0;
  h.element('generate-track').click(); await settle();
  for (let tick = 0; tick < 38; tick++) h.advance(sixteenth / 4);
  for (const section of [0, 1]) {
    assert.ok(threads('sub').some(e => e.section === section && e.step === 0));
    assert.ok(threads('bright').some(e => e.section === section && e.step === 1));
  }
  assert.equal(h.errors.length, 0);
});

test('Phaseweave bends and filters its tones and releases all voices on rest', async () => {
  const h = habitat({ trackAutomation:true });
  h.click('amplifier', 'PHASEWEAVE'); await settle();
  for (let tick = 0; tick < 28; tick++) h.advance(15 / h.arrangement().bpm);
  const { nodes } = h.inspect().context;
  const detuneCurves = nodes.map(n => n.detune.automation.map(point => point.value).join(','));
  assert.ok(detuneCurves.includes('140,-18,0'));
  assert.ok(detuneCurves.includes('-170,28,0'));
  assert.ok(nodes.some(n => n.type === 'lowpass' && n.frequency.automation.map(point => point.value).join(',') === '135,340,115'));
  assert.ok(nodes.some(n => n.pan.automation.map(point => point.value).join(',') === '-0.64,0.64'));
  h.element('awaken').click(); await settle();
  assert.equal(h.inspect().voiceCount, 0);
  assert.equal(h.intervals.size, 0);
  assert.equal(h.errors.length, 0);
});

test('Metamorphic Pulse interlocks gliding tones and chimes in direct play and Chaosflux', async () => {
  const h = habitat({ scoreOnly:true });
  h.click('amplifier', 'METAMORPHIC_PULSE'); await settle();
  const sixteenth = 15 / h.arrangement().bpm;
  for (let i = 0; i < 15; i++) h.advance(sixteenth);
  const liquids = () => h.scoreEvents.filter(e => e.instrument === 'playMetamorphicLiquidTone');
  const chimes = () => h.scoreEvents.filter(e => e.instrument === 'playProductionVoice' && e.args[2] === 'glass');
  assert.deepEqual(Array.from(liquids(), e => e.step), [0, 4, 7, 11, 14]);
  assert.deepEqual(Array.from(new Set(chimes().map(e => e.step))), [1, 4, 6, 9, 12, 14]);
  assert.ok(liquids()[0].time + liquids()[0].args[1] > chimes()[0].time);
  assert.ok(chimes().some(e => e.args[4] < -.45) && chimes().some(e => e.args[4] > .45));
  assert.equal(h.scoreEvents.length, liquids().length + chimes().length);

  for (const input of h.groups.get('[data-track-mode]')) input.checked = input.dataset.trackMode === 'METAMORPHIC_PULSE';
  h.element('track-interval').value = '.5';
  h.scoreEvents.length = 0;
  h.element('generate-track').click(); await settle();
  for (let tick = 0; tick < 42; tick++) h.advance(sixteenth / 4);
  for (const section of [0, 1]) {
    assert.ok(liquids().some(e => e.section === section && e.step === 0));
    assert.ok(chimes().some(e => e.section === section && e.step === 1));
  }
  assert.equal(h.errors.length, 0);
});

test('Viridion layers Surge spark chimes and their stereo replies over slow forest waves', async () => {
  const h = habitat({ scoreOnly:true });
  h.click('amplifier', 'VIRIDION'); await settle();
  const sixteenth = 15 / h.arrangement().bpm;
  for (let i = 0; i < 23; i++) h.advance(sixteenth);
  const waves = () => h.scoreEvents.filter(e => e.instrument === 'playViridionWave');
  const sparks = () => h.scoreEvents.filter(e => e.instrument === 'playSurgeSpark');
  const chimes = () => h.scoreEvents.filter(e => e.instrument === 'playProductionVoice' && e.args[2] === 'glass');
  assert.deepEqual(Array.from(waves(), e => e.step), [0, 7, 12, 19]);
  assert.deepEqual(Array.from(chimes().slice(0, 3), e => e.step), [1, 3, 5]);
  const firstChime = sparks().filter(e => e.step === 1);
  assert.equal(firstChime.length, 3);
  assert.ok(firstChime.every(e => e.args[0] === chimes()[0].args[0]));
  assert.ok(firstChime[0].time < firstChime[1].time && firstChime[1].time < firstChime[2].time);
  assert.ok(sparks().some(e => e.step === 0) && sparks().some(e => e.args[3] < -.55) && sparks().some(e => e.args[3] > .55));
  assert.ok(waves()[0].time + waves()[0].args[1] > chimes()[2].time);
  assert.ok(!h.scoreEvents.some(e => ['playHiHat', 'playSnare', 'playGhostSnare'].includes(e.instrument)));

  for (const input of h.groups.get('[data-track-mode]')) input.checked = input.dataset.trackMode === 'VIRIDION';
  h.element('track-interval').value = '.5';
  h.scoreEvents.length = 0;
  h.element('generate-track').click(); await settle();
  for (let tick = 0; tick < 34; tick++) h.advance(sixteenth / 4);
  for (const section of [0, 1]) {
    assert.ok(waves().some(e => e.section === section && e.step === 0));
    assert.ok(chimes().some(e => e.section === section && e.step === 1));
  }
  assert.equal(h.errors.length, 0);
});

test('Viridian builds bass motion while chimes and dry beats vary across passes and in Chaosflux', async () => {
  let seed = 0x892751ca;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const h = habitat({ scoreOnly:true, random });
  h.click('amplifier', 'VIRIDIAN'); await settle();
  assert.equal(h.element('amplifier-title').textContent, 'Viridian');
  assert.equal(h.arrangement().bpm, 172);
  const sixteenth = 15 / h.arrangement().bpm;
  const ticksPerPass = Math.ceil(42 / sixteenth);
  for (let i = 0; i < ticksPerPass * 2 - 1; i++) h.advance(sixteenth);
  const chimes = h.scoreEvents.filter(e => e.instrument === 'playViridianChime');
  const strikes = chimes.filter(e => e.args[4] === 'strike' || e.args[4] === 'trill');
  const fingerprint = start => {
    const counts = Array(ticksPerPass).fill(0);
    for (const e of strikes) if (e.step >= start && e.step < start + ticksPerPass) counts[e.step - start]++;
    return counts;
  };
  const first = fingerprint(0);
  const next = fingerprint(ticksPerPass);
  assert.ok(first.filter(Boolean).length > ticksPerPass * .35 && first.filter(Boolean).length < ticksPerPass * .85);
  assert.ok(new Set(first).size >= 5 && first.some((n, i) => !n && first[i + 1] === 0));
  assert.ok(first.filter((n, i) => n !== next[i]).length > ticksPerPass * .35, 'The next pass has different rhythms');
  assert.ok(new Set(chimes.map(e => Math.round(e.args[0]))).size >= 30);
  assert.ok(chimes.some(e => e.args[3] > .75) && chimes.some(e => e.args[3] < -.75));
  const trillStep = chimes.find(e => e.args[4] === 'trill').step;
  const trill = chimes.filter(e => e.step === trillStep && e.args[4] === 'trill');
  assert.equal(new Set(trill.map(e => e.args[0])).size, trill.length);
  assert.ok(trill[1].time > trill[0].time);
  const avalanche = chimes.filter(e => e.step === 0 && e.args[4] === 'cascade');
  assert.ok(avalanche.length >= 5 && avalanche.length <= 8);
  assert.ok(avalanche.every((e, i) => i === 0 || (e.args[0] < avalanche[i - 1].args[0] && e.time > avalanche[i - 1].time)));
  const sub = h.scoreEvents.filter(e => e.instrument === 'playViridianSub');
  assert.ok(sub[0].step === 0 && sub.every(e => e.args[0] >= 40 && e.args[0] < 81));
  const earlyBass = sub.filter(e => e.step < 90);
  const lateBass = sub.filter(e => e.step >= ticksPerPass - 90 && e.step < ticksPerPass);
  const meanLevel = notes => notes.reduce((sum, e) => sum + e.args[2], 0) / notes.length;
  assert.ok(lateBass.length > earlyBass.length * 1.5, 'The rainforest pulse drives faster as the score opens up');
  assert.ok(meanLevel(lateBass) > meanLevel(earlyBass) * 1.05);
  const answer = chimes.filter(e => e.step === 1 && e.args[4] === 'answer');
  assert.ok(answer.length >= 2 && answer.length <= 4);
  assert.equal(new Set(answer.map(e => e.args[0])).size, answer.length);
  assert.ok(chimes.some(e => e.args[4] === 'glint'));
  assert.ok(chimes.every(e => Number.isFinite(e.args[0]) && e.args[1] <= .032));
  const beats = h.scoreEvents.filter(e => e.instrument === 'playViridianBeat');
  assert.equal(beats[0].step, 0);
  assert.ok(beats.some(e => e.args[0] < 85) && beats.some(e => e.args[0] > 210));
  assert.ok(beats.every(e => e.args[1] <= .1671));
  assert.ok(new Set(beats.slice(1).map((e, i) => e.step - beats[i].step)).size > 5);
  const beatSteps = start => new Set(beats.filter(e => e.step >= start && e.step < start + ticksPerPass).map(e => e.step - start));
  const openingBeats = beatSteps(0);
  const nextBeats = beatSteps(ticksPerPass);
  assert.ok([...nextBeats].filter(step => !openingBeats.has(step)).length > 50);
  assert.ok(chimes.some(e => e.args[4] === 'chord'));
  assert.ok(h.scoreEvents.every(e => ['playViridianChime', 'playViridianSub', 'playViridianBeat'].includes(e.instrument)));

  h.scoreEvents.length = 0;
  h.click('amplifier', 'VIRIDIAN'); await settle();
  for (let i = 0; i < 95; i++) h.advance(sixteenth);
  const replay = Array(96).fill(0);
  for (const e of h.scoreEvents.filter(e => e.instrument === 'playViridianChime' && ['strike', 'trill'].includes(e.args[4]))) replay[e.step]++;
  assert.ok(replay.filter((n, i) => n !== first[i]).length > 25, 'Reselecting Viridian gives it a fresh score');

  const forestModes = ['VIRIDION', 'VIRIDIAN'];
  for (const input of h.groups.get('[data-track-mode]')) input.checked = forestModes.includes(input.dataset.trackMode);
  h.element('track-interval').value = '.5';
  h.scoreEvents.length = 0;
  h.element('generate-track').click(); await settle();
  for (let tick = 0; tick < 45; tick++) h.advance(.02);
  const sections = h.track().sections.slice(0, 2);
  assert.deepEqual(new Set(Array.from(sections, section => section.mode)), new Set(forestModes));
  for (const [index, section] of sections.entries()) {
    const score = h.scoreEvents.filter(e => e.section === index);
    assert.equal(score.some(e => e.instrument === 'playViridianChime' && e.step === 0), section.mode === 'VIRIDIAN');
    assert.equal(score.some(e => e.instrument === 'playViridianBeat' && e.step === 0), section.mode === 'VIRIDIAN');
    assert.equal(score.some(e => e.instrument === 'playViridianSub' && e.step === 0), section.mode === 'VIRIDIAN');
    assert.equal(score.some(e => e.instrument === 'playViridionWave' && e.step === 0), section.mode === 'VIRIDION');
  }
  assert.equal(h.errors.length, 0);
});

test('Viridian shares the Hyperflux Crystal waveform and cuts off dry in Liquid', async () => {
  const h = habitat({ trackAutomation:true });
  h.click('spectrum', 'CRYSTAL');
  h.click('amplifier', 'NOETIC_HYPERFLUX'); await settle();
  const reference = h.inspect().wave;
  assert.ok(reference);
  h.click('spectrum', 'LIQUID');
  assert.equal(h.scoreGraph().delayReturn.gain.value, 1);
  const context = h.inspect().context;
  const beforeViridian = context.nodes.length;
  h.click('amplifier', 'VIRIDIAN'); await settle();
  assert.equal(h.scoreGraph().delayReturn.gain.value, 0);
  assert.equal(h.scoreGraph().cognitive.gain.value, 0);
  const before = context.nodes.length;
  const onset = context.currentTime + .02;
  h.viridianChime(onset, 1850, .15, .6, -.7);
  const [oscillator, envelope, stereo] = context.nodes.slice(before);
  assert.equal(oscillator.wave, reference);
  assert.deepEqual(oscillator.frequency.automation.map(point => point.value), [1850]);
  const [silent, attack, sustain, release] = envelope.gain.automation;
  assert.equal(silent.value, 0);
  assert.ok(attack.time - onset <= .000601 && attack.value === sustain.value);
  assert.ok(release.time - onset <= .032001 && release.value === 0);
  assert.equal(release.time, oscillator.scheduledStopAt);
  assert.equal(stereo.connections.length, 1);
  assert.notEqual(stereo.connections[0], h.scoreGraph().echo);
  const tick = 15 / h.arrangement().bpm;
  for (let i = 0; i < Math.ceil(42 / tick); i++) h.advance(tick);
  assert.ok(context.nodes.slice(beforeViridian).every(n => !n.buffer), 'Viridian starts only oscillator voices');
  h.click('amplifier', 'VIRIDION'); await settle();
  assert.equal(h.scoreGraph().delayReturn.gain.value, 1);
  assert.equal(h.scoreGraph().cognitive.gain.value, 1);
  assert.equal(h.errors.length, 0);
});


test('Noetic Hyperflux retains its D&B kick pattern', async () => {
  const h = habitat({ scoreOnly:true });
  h.click('amplifier','NOETIC_HYPERFLUX'); await settle();
  for (let i=0;i<15;i++) h.advance(15 / h.arrangement().bpm);
  assert.deepEqual(Array.from(h.scoreEvents.filter(e => e.instrument === 'playKick'), e => e.step), [0,3,8,11,14]);
  assert.equal(h.arrangement().bpm, 174);
});


test('Polyattention uses only fluid crystal samples with stochastic, non-melodic variation', async () => {
  const h = habitat({ scoreOnly:true }); h.click('amplifier','POLYATTENTION'); await settle();
  for (let i=0;i<160;i++) h.advance(15 / h.arrangement().bpm);
  const samples = h.scoreEvents.filter(e => e.instrument === 'playCyberSample');
  assert.ok(samples.length > 160);
  assert.equal(new Set(samples.map(e => e.step)).size, 161, 'Every sequencer tick must carry a chime, without random silent gaps');
  assert.equal(h.scoreEvents.length, samples.length, 'No drums, percussion, bass oscillator or sustained synth voices');
  const patterns = [];
  for (let bar=0;bar<4;bar++) patterns.push(JSON.stringify(Array.from(samples.filter(e => Math.floor(e.step / 16) === bar), e => e.step % 16)));
  assert.equal(new Set(patterns).size, 4);
  assert.ok(new Set(samples.map(e => e.args[0])).size === 4);
  assert.ok(new Set(samples.map(e => e.args[3])).size > 50, 'Sample tuning must vary continuously rather than follow scale degrees');
  assert.ok(samples.some(e => Math.abs(e.args[3] / 100 - Math.round(e.args[3] / 100)) > .1));
  assert.ok(samples.some(e => e.args[2] < -.5) && samples.some(e => e.args[2] > .5));
  assert.ok(samples.some((e,i) => i && e.step === samples[i-1].step && e.time > samples[i-1].time));
  assert.equal(h.errors.length, 0);
});


test('Exursive Flow produces broad stereo slabs and clears their voices on rest', async () => {
  const score = habitat({ scoreOnly:true }); score.click('amplifier','EXURSIVE_FLOW'); await settle();
  for (let i=0;i<64;i++) score.advance(15 / score.arrangement().bpm);
  const slabs = score.scoreEvents.filter(e => e.instrument === 'playSoundSlab');
  assert.ok(slabs.length >= 6);
  assert.ok(slabs.some(e => e.args[1] > .8));
  assert.ok(slabs.some(e => e.step % 16 === 10));
  const h = habitat(); h.click('amplifier','EXURSIVE_FLOW'); await settle();
  assert.ok(h.inspect().context.nodes.some(n => n.pan.value === -.65));
  assert.ok(h.inspect().context.nodes.some(n => n.pan.value === .65));
  h.element('awaken').click(); await settle();
  assert.equal(h.inspect().voiceCount, 0);
  assert.equal(h.errors.length, 0);
});


test('Exursive Flow escalates burst density and slab pressure across four bars', async () => {
  const h = habitat({ scoreOnly:true }); h.click('amplifier','EXURSIVE_FLOW'); await settle();
  for (let i=0;i<63;i++) h.advance(15 / h.arrangement().bpm);
  const bursts = h.scoreEvents.filter(e => e.instrument === 'playProductionVoice' && e.args[2] === 'burst');
  const counts = [0,1,2,3].map(bar => bursts.filter(e => Math.floor(e.step / 16) === bar).length);
  assert.deepEqual(counts, [1,2,3,8]);
  const slabs = h.scoreEvents.filter(e => e.instrument === 'playSoundSlab' && e.step % 16 === 0);
  assert.ok(slabs[3].args[2] > slabs[0].args[2]);
  assert.ok(slabs[3].args[1] > slabs[0].args[1]);
  assert.ok(bursts.some((e,i) => i && e.step === bursts[i-1].step && e.time > bursts[i-1].time));
});


test('Exursive backbeat surges through static ratchets without generic cymbal layers', async () => {
  const h = habitat({ scoreOnly:true }); h.click('amplifier','EXURSIVE_FLOW'); await settle();
  for (let i=0;i<63;i++) h.advance(15 / h.arrangement().bpm);
  const events = h.scoreEvents.filter(e => e.instrument === 'playExursivePercussion');
  assert.ok(events.some(e => e.args[0] === 'surge'));
  const counts = [0,1,2,3].map(bar => events.filter(e => e.args[0] === 'static' && Math.floor(e.step / 16) === bar).length);
  assert.ok(counts.every((count,i) => !i || count > counts[i-1]));
  for (let bar=0;bar<4;bar++) for (const anchor of [4,12]) {
    assert.ok(events.some(e => e.step === bar * 16 + anchor && e.args[0] === 'body'));
  }
  assert.equal(h.scoreEvents.filter(e => ['playSnare','playHiHat','playGhostSnare'].includes(e.instrument)).length, 0);
  assert.ok(events.some((e,i) => i && e.step === events[i-1].step && e.time > events[i-1].time));
  assert.ok(events.some(e => e.args[2] < -.5) && events.some(e => e.args[2] > .5));
});

test('Exursive static sources are short, bounded and fully released on mode changes', async () => {
  const h = habitat(); h.click('amplifier','EXURSIVE_FLOW'); await settle();
  for (let i=0;i<80;i++) { h.advance(15 / h.arrangement().bpm); assert.ok(h.inspect().voiceCount <= 22); }
  const sources = h.inspect().context.nodes.filter(n => n.source && n.buffer);
  assert.ok(sources.length > 20);
  assert.ok(sources.every(n => n.scheduledStopAt - n.startAt < .17));
  h.click('amplifier','POLYATTENTION'); await settle();
  for (const n of sources) assert.equal(n.connections.length, 0);
  h.element('awaken').click(); await settle();
  assert.equal(h.inspect().voiceCount, 0);
  assert.equal(h.errors.length, 0);
});


test('Exursive keeps its motor pulse through breakdowns beneath overlapping saturated walls', async () => {
  const h = habitat({ scoreOnly:true }); h.click('amplifier','EXURSIVE_FLOW'); await settle();
  const tick = 15 / h.arrangement().bpm;
  for (let i=0;i<400;i++) h.advance(tick);
  const pulse = h.scoreEvents.filter(e => e.instrument === 'playProductionVoice' && e.args[2] === 'drive');
  const kicks = h.scoreEvents.filter(e => e.instrument === 'playKick');
  assert.equal(pulse.length, 201);
  assert.equal(kicks.length, 101);
  const slabs = h.scoreEvents.filter(e => e.instrument === 'playSoundSlab' && e.step % 16 === 0);
  assert.ok(slabs.every(e => e.args[1] > 16 * tick));
  const real = habitat(); real.click('amplifier','EXURSIVE_FLOW'); await settle();
  assert.ok(real.inspect().context.nodes.some(n => n.curve?.length === 1024));
  for (let i=0;i<150;i++) { real.advance(tick); assert.ok(real.inspect().voiceCount <= 22); }
  real.element('awaken').click(); await settle();
  assert.equal(real.inspect().voiceCount, 0);
  assert.equal(real.errors.length, 0);
});


test('Exursive surges sit above its pulse and continuous tone bed', async () => {
  const h = habitat({ scoreOnly:true }); h.click('amplifier','EXURSIVE_FLOW'); await settle();
  for (let i=0;i<64;i++) h.advance(15 / h.arrangement().bpm);
  const pulses = h.scoreEvents.filter(e => e.instrument === 'playProductionVoice' && e.args[2] === 'drive');
  const bursts = h.scoreEvents.filter(e => e.instrument === 'playProductionVoice' && e.args[2] === 'burst');
  assert.ok(Math.min(...bursts.map(e => e.args[3])) > Math.max(...pulses.map(e => e.args[3])) * 3);
  const bed = h.atmosphere();
  h.click('amplifier','AETHERFLUX'); await settle();
  assert.ok(h.atmosphere().carrier > bed.carrier * 4);
  assert.ok(h.atmosphere().beacon > bed.beacon * 4);
  assert.equal(h.errors.length, 0);
});


test('Hyperfocus multiplexes hopeful binary tones and trinary chimes in a closely woven 2:3 cycle', async () => {
  const h = habitat({ scoreOnly:true }); h.click('amplifier','HYPERFOCUS_LENS'); await settle();
  assert.equal(h.arrangement().bpm, 156);
  for (let i=0;i<11;i++) h.advance(15 / h.arrangement().bpm);
  const voices = h.scoreEvents.filter(e => e.instrument === 'playLensVoice');
  const binary = voices.filter(e => e.args[5] === 'binary');
  const trinary = voices.filter(e => e.args[5] === 'trinary');
  assert.deepEqual(Array.from(binary, e => e.step), [0,3,6,9]);
  assert.deepEqual(Array.from(binary, e => e.args[6]), [0,1,0,1]);
  assert.ok(voices.some(e => e.args[5] === 'binary-detail'), 'Digital detail packets should articulate the gaps between primary pulses');
  assert.ok(trinary.every(e => e.args[2] > .22), 'The spectral chimes should remain prominent');
  assert.deepEqual(Array.from(trinary, e => e.step), [0,2,4,6,8,10]);
  assert.deepEqual(Array.from(trinary, e => Math.round(e.args[0])), [2093,3139,4186,2093,3139,4186]);
  const background = h.scoreEvents.filter(e => e.instrument === 'playProductionVoice' && e.args[2] === 'drive');
  assert.ok(Math.min(...voices.map(e => e.args[2])) > Math.max(...background.map(e => e.args[3])) * 4);
  assert.ok(binary.every(e => e.args[1] < 2 * 15 / h.arrangement().bpm));
  assert.ok(trinary.every(e => e.args[1] < 4 * 15 / h.arrangement().bpm));
  assert.equal(h.scoreEvents.filter(e => ['playKick','playSnare','playHiHat','playSoundSlab','playExursivePercussion'].includes(e.instrument)).length, 0);
  assert.equal(h.element('focus-lens').hidden, false);
});

test('Hyperfocus phase tension resolves, its controls work, and it shares the Exursive background', async () => {
  const h = habitat({ scoreOnly:true }); h.click('amplifier','EXURSIVE_FLOW'); await settle();
  const background = h.atmosphere();
  h.click('amplifier','HYPERFOCUS_LENS'); await settle();
  assert.deepEqual(h.atmosphere(), background);
  for (let i=0;i<100;i++) h.advance(.125);
  let voices = h.scoreEvents.filter(e => e.instrument === 'playLensVoice');
  assert.ok(voices.some(e => e.args[4] > .55));
  assert.ok(voices.some(e => e.step >= 96 && e.args[4] < .01));
  h.element('lens-coupling').value = '0'; h.element('lens-coupling').emit('input');
  h.scoreEvents.length = 0;
  for (let i=0;i<24;i++) h.advance(.125);
  voices = h.scoreEvents.filter(e => e.instrument === 'playLensVoice');
  assert.ok(voices.length > 0 && voices.every(e => e.args[4] === 0));
  h.click('amplifier','VIRIDION'); await settle();
  assert.equal(h.element('focus-lens').hidden, true);
  assert.equal(h.errors.length, 0);
});

test('Hyperfocus FM harmony remains bounded through rest and context reconstruction', async () => {
  const h = habitat(); h.click('amplifier','HYPERFOCUS_LENS'); await settle();
  for (let i=0;i<400;i++) { h.advance(.125); assert.ok(h.inspect().voiceCount <= 22); }
  h.element('awaken').click(); await settle();
  assert.equal(h.inspect().voiceCount, 0);
  const previous = h.inspect().context;
  previous.change('closed');
  h.element('awaken').click(); await settle();
  assert.notEqual(h.inspect().context, previous);
  assert.equal(h.inspect().context.state, 'running');
  h.click('amplifier','POLYATTENTION'); await settle();
  assert.equal(h.element('focus-lens').hidden, true);
  assert.equal(h.errors.length, 0);
});


test('Trinary harmony uses Surge spectral spark synthesis with clear high-register pitches', async () => {
  const h = habitat(); h.click('amplifier','HYPERFOCUS_LENS'); await settle();
  const ctx = h.inspect().context; ctx.advance(5);
  for (const pitch of [2093,3139,4186]) {
    const before = ctx.nodes.length;
    h.trinary(ctx.currentTime, pitch, .25, .14, .5);
    const added = ctx.nodes.slice(before);
    const sources = added.filter(n => n.source);
    assert.equal(sources.length, 8, 'Three two-oscillator sparks plus the actual Surge glass voice');
    for (let i=0;i<6;i+=2) {
      assert.equal(sources[i].frequency.value, pitch);
      assert.equal(sources[i+1].frequency.value, pitch * 1.5);
      assert.ok(sources[i].scheduledStopAt - sources[i].startAt <= .026001);
    }
    assert.ok(sources[2].startAt > sources[0].startAt && sources[4].startAt > sources[2].startAt);
    ctx.advance(1);
    for (const node of sources) assert.equal(node.connections.length, 0);
  }
  h.element('awaken').click(); await settle();
  assert.equal(h.inspect().voiceCount, 0);
  assert.equal(h.errors.length, 0);
});


test('Binary point tones use only clear sine oscillators with short click-free envelopes', async () => {
  const h = habitat(); h.click('amplifier','HYPERFOCUS_LENS'); await settle();
  const ctx = h.inspect().context; ctx.advance(2);
  const pitches = [];
  for (const variant of [0,1]) {
    const before = ctx.nodes.length;
    h.binaryBurst(ctx.currentTime, 130, .5, variant ? .3 : -.3, .6, variant);
    const nodes = ctx.nodes.slice(before), sources = nodes.filter(n => n.source);
    assert.equal(sources.length, 1);
    const source = sources[0];
    assert.equal(source.type, 'sine');
    assert.equal(source.buffer, undefined, 'No static or sample noise');
    assert.ok(source.scheduledStopAt - source.startAt < .1);
    assert.equal(source.connections[0].gain.value, 0, 'Each point ends at zero gain');
    assert.ok(nodes.every(n => !n.curve && !['highpass','bandpass'].includes(n.type)));
    const bank = (variant ? [2.25,2.5,3] : [1,1.125,1.25]).map(ratio => ratio * 1046.496);
    assert.ok(bank.includes(source.frequency.value), 'Pure point tones should use the shared consonant dawn palette');
    pitches.push(source.frequency.value);
    ctx.advance(.2); assert.equal(source.connections.length, 0);
  }
  assert.ok(pitches[1] > pitches[0] * 1.7);
  const before = ctx.nodes.length;
  h.binaryBurst(ctx.currentTime, 130, 0, 0, 0, 0);
  assert.equal(ctx.nodes.length, before);
  h.element('awaken').click(); await settle();
  assert.equal(h.inspect().voiceCount, 0); assert.equal(h.errors.length, 0);
});


test('Rtadaoluan chip recalls the binary-trinary biocyberdynamic and is available to the composer', async () => {
  assert.match(html, /Choose a biocyberdynamic/);
  assert.ok(!html.includes('Choose an evolutionary state'));
  const h = habitat({ scoreOnly:true });
  assert.ok(h.groups.get('[data-track-mode]').some(e => e.dataset.trackMode === 'RTADAOLUAN'));
  h.click('amplifier','RTADAOLUAN'); await settle();
  assert.equal(h.element('amplifier-title').textContent, 'Rtadaoluan');
  assert.equal(h.arrangement().bpm, 156);
  assert.equal(h.element('focus-lens').hidden, false);
  for (let i=0;i<6;i++) h.advance(15 / h.arrangement().bpm);
  const voices = h.scoreEvents.filter(e => e.instrument === 'playLensVoice');
  assert.ok(voices.some(e => e.args[5] === 'binary'));
  assert.ok(voices.some(e => e.args[5] === 'trinary'));
  assert.equal(h.element('lens-binary').value, 75);
  assert.equal(h.element('lens-trinary').value, 80);
  const background = h.atmosphere();
  h.click('amplifier','EXURSIVE_FLOW'); await settle();
  assert.deepEqual(h.atmosphere(), background);
  assert.equal(h.element('focus-lens').hidden, true);
  assert.equal(h.errors.length, 0);
});


test('composer selects the Rtadaoluan and Hyperfocus lens modes for separate emergences', async () => {
  const h = habitat();
  for (const input of h.groups.get('[data-track-mode]')) input.checked = ['RTADAOLUAN','HYPERFOCUS_LENS'].includes(input.dataset.trackMode);
  h.element('generate-track').click(); await settle();
  assert.deepEqual(new Set(Array.from(h.track().sections, section => section.mode)), new Set(['RTADAOLUAN', 'HYPERFOCUS_LENS']));
  assert.ok(h.track().sections.every(section => section.layers === undefined));
  assert.equal(h.errors.length, 0);
});
