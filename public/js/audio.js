class CrimsonAudio {
  constructor() {
    this.context = null;
    this.master = null;
    this.masterConnected = false;
    this.enabled = false;
    this.loopTimer = null;
    this.suspendTimer = null;
    this.phrase = 0;
  }

  ensureContext() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return false;
    this.context ||= new AudioContextClass();
    if (!this.master) {
      this.master = this.context.createGain();
      this.master.gain.value = 0;
      this.master.connect(this.context.destination);
      this.masterConnected = true;
    }
    return true;
  }

  startDefault() {
    if (!this.ensureContext()) return false;
    this.enabled = true;
    this.master.gain.setValueAtTime(0.34, this.context.currentTime);
    if (this.context.state === 'running') this.playPhrase();

    const unlock = () => {
      window.removeEventListener('keydown', unlock);
      if (!this.enabled || this.loopTimer) return;
      const resume = this.context?.state === 'suspended' ? this.context.resume() : Promise.resolve();
      resume.then(() => {
        if (this.enabled && !this.loopTimer) this.playPhrase();
      }).catch(() => {});
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return true;
  }

  async toggle() {
    if (this.enabled) {
      this.enabled = false;
      this.master?.gain.setTargetAtTime(0, this.context.currentTime, 0.18);
      clearTimeout(this.loopTimer);
      clearTimeout(this.suspendTimer);
      this.suspendTimer = setTimeout(() => {
        if (!this.enabled && this.context?.state === 'running') this.context.suspend();
      }, 800);
      return false;
    }

    if (!this.ensureContext()) return false;
    clearTimeout(this.suspendTimer);
    await this.context.resume();
    this.enabled = true;
    this.master.gain.setTargetAtTime(0.34, this.context.currentTime, 0.7);
    this.phrase = 0;
    this.playPhrase();
    this.notify();
    return true;
  }

  playPhrase() {
    if (!this.enabled || !this.context || !this.master) return;
    const ctx = this.context;
    const start = ctx.currentTime + 0.06;
    const duration = 12;
    const chords = [
      [146.83, 174.61, 220.0],
      [116.54, 146.83, 174.61],
      [130.81, 164.81, 196.0],
      [98.0, 130.81, 155.56],
    ];
    const notes = chords[this.phrase % chords.length];

    notes.forEach((frequency, index) => {
      const oscillator = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      oscillator.type = index === 1 ? 'sine' : 'triangle';
      oscillator.frequency.value = frequency;
      oscillator.detune.value = index === 2 ? -4 : 3;
      filter.type = 'lowpass';
      filter.frequency.value = 760;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.032, start + 2.2);
      gain.gain.setValueAtTime(0.032, start + 8.4);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      oscillator.connect(filter).connect(gain).connect(this.master);
      oscillator.start(start);
      oscillator.stop(start + duration + 0.1);
    });

    const bellNotes = [523.25, 392.0, 466.16, 349.23];
    const bell = ctx.createOscillator();
    const bellGain = ctx.createGain();
    bell.type = 'sine';
    bell.frequency.value = bellNotes[this.phrase % bellNotes.length];
    bellGain.gain.setValueAtTime(0.0001, start + 3.2);
    bellGain.gain.linearRampToValueAtTime(0.055, start + 3.35);
    bellGain.gain.exponentialRampToValueAtTime(0.0001, start + 6.8);
    bell.connect(bellGain).connect(this.master);
    bell.start(start + 3.2);
    bell.stop(start + 7);

    this.phrase++;
    this.loopTimer = setTimeout(() => this.playPhrase(), duration * 1000 - 250);
  }

  notify() {
    if (!this.enabled || !this.context || !this.master) return;
    const ctx = this.context;
    const start = ctx.currentTime + 0.015;
    [659.25, 880].forEach((frequency, index) => {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      const at = start + index * 0.12;
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(frequency, at);
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.linearRampToValueAtTime(0.12, at + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
      oscillator.connect(gain).connect(this.master);
      oscillator.start(at);
      oscillator.stop(at + 0.24);
    });
  }
}

export const gameAudio = new CrimsonAudio();
