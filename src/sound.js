export function createSound() {
  const context = new AudioContext();
  const output = context.createGain();
  output.gain.value = .2;
  output.connect(context.destination);
  const noise = context.createBuffer(1,context.sampleRate * 3,context.sampleRate);
  const data = noise.getChannelData(0);
  let filtered = 0;
  for (let i = 0; i < data.length; i++) {
    filtered = .94 * filtered + .06 * (Math.random() * 2 - 1);
    data[i] = filtered;
  }
  const bed = context.createBufferSource();
  bed.buffer = noise;
  bed.loop = true;
  const low = context.createBiquadFilter();
  low.type = 'lowpass';
  low.frequency.value = 180;
  bed.connect(low).connect(output);
  bed.start();
  let timer = 0;
  let burning = false;
  let level = 0;

  function pop(strength) {
    const now = context.currentTime;
    const source = context.createBufferSource();
    source.buffer = noise;
    const tone = context.createBiquadFilter();
    tone.type = 'highpass';
    tone.frequency.value = 600 + Math.random() * 1800;
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(strength,now);
    envelope.gain.exponentialRampToValueAtTime(.002,now + .12);
    source.connect(tone).connect(envelope).connect(output);
    source.start(now,Math.random() * 2.5,.15);
    source.onended = () => {source.disconnect();tone.disconnect();envelope.disconnect();};
  }

  function schedule() {
    clearTimeout(timer);
    if (context.state !== 'running') return;
    timer = setTimeout(() => {
      if (burning || level > 0) pop(.16 + Math.random() * (burning ? .5 : .15));
      schedule();
    },350 + Math.random() * (burning ? 1650 : 3400));
  }

  return {
    async resume() { await context.resume(); schedule(); },
    async pause() { clearTimeout(timer); if (context.state === 'running') await context.suspend(); },
    setFlame(active,tier) {
      burning = active;
      level = tier;
      output.gain.setTargetAtTime(active ? .16 + tier * .045 : .055 + tier * .027,context.currentTime,.12);
    },
    spark() { if (context.state === 'running') pop(.65); },
  };
}
