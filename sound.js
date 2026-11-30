"use strict";

class GameSound {
  muted = false;
  audio = null;
  beat = 0;
  nextBeat = 0;

  start() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    if (!this.audio) {
      this.audio = new Audio();
      this.output = this.audio.createGain();
      this.output.gain.value = this.muted ? 0 : 0.7;
      this.output.connect(this.audio.destination);

      this.music = this.audio.createGain();
      this.music.gain.value = 0.19;
      this.music.connect(this.output);

      this.noise = this.audio.createBuffer(1, Math.ceil(this.audio.sampleRate * 0.35), this.audio.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    }
    if (this.audio.state === "suspended") this.audio.resume().catch(() => {});
  }

  toggle() {
    this.muted = !this.muted;
    if (this.audio) this.output.gain.setTargetAtTime(this.muted ? 0 : 0.7, this.audio.currentTime, 0.025);
    return this.muted;
  }

  tone(hz, endHz, duration, volume, type = "sine", delay = 0, output = this.output) {
    const time = this.audio.currentTime + delay;
    const source = this.audio.createOscillator();
    const gain = this.audio.createGain();
    source.type = type;
    source.frequency.setValueAtTime(hz, time);
    source.frequency.exponentialRampToValueAtTime(endHz, time + duration);
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(volume, time + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, time + duration);
    source.connect(gain).connect(output);
    source.start(time);
    source.stop(time + duration);
  }

  burst(frequency, duration, volume, output = this.output) {
    const time = this.audio.currentTime;
    const source = this.audio.createBufferSource();
    const filter = this.audio.createBiquadFilter();
    const gain = this.audio.createGain();
    source.buffer = this.noise;
    filter.type = "bandpass";
    filter.frequency.value = frequency;
    gain.gain.setValueAtTime(volume, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + duration);
    source.connect(filter).connect(gain).connect(output);
    source.start(time);
    source.stop(time + duration);
  }

  play(kind, power = 0) {
    if (!this.audio || this.muted) return;
    switch (kind) {
      case "power":
        this.tone(405 + 52 * power, 138 - 50 * power, 0.10 + 0.075 * power, 0.25 + 0.16 * power, "triangle");
        this.tone(1420 + 470 * power, 580, 0.07 + 0.035 * power, 0.055 + 0.07 * power);
        this.burst(2450 + 750 * power, 0.052 + 0.055 * power, 0.20 + 0.09 * power);
        this.tone(132, 60 - 11 * power, 0.12 + 0.065 * power, 0.12 + 0.11 * power, "sine", 0.008);
        break;
      case "serve":
        this.tone(330, 102, 0.128, 0.32, "triangle");
        this.tone(119, 52, 0.176, 0.22);
        this.burst(2260, 0.065, 0.23);
        break;
      case "lob":
        this.tone(286, 540, 0.12, 0.14);
        this.tone(145, 64, 0.145, 0.19, "triangle");
        this.burst(1900, 0.061, 0.18);
        break;
      case "sweet":
        this.tone(386, 124, 0.115, 0.34, "triangle");
        this.tone(145, 64, 0.15, 0.19);
        this.tone(1430, 645, 0.07, 0.10);
        this.burst(2870, 0.074, 0.26);
        break;
      case "hit":
        this.tone(345, 123, 0.102, 0.24, "triangle");
        this.tone(133, 65, 0.126, 0.16);
        this.burst(2190, 0.051, 0.21);
        break;
      case "wall":
        this.tone(175, 76, 0.15, 0.23, "triangle");
        this.burst(720, 0.105, 0.16);
        break;
      case "floor":
        this.tone(260, 115, 0.055, 0.14);
        break;
      case "miss":
        this.burst(1050, 0.14, 0.13);
        break;
      case "point":
        this.tone(587, 587, 0.19, 0.16, "triangle");
        this.tone(784, 784, 0.22, 0.13, "triangle", 0.085);
        break;
      case "lost-point":
        this.tone(349, 233, 0.15, 0.13, "triangle");
        break;
      case "win":
        [523, 659, 784, 1047].forEach((note, index) => {
          this.tone(note, note, index === 3 ? 0.44 : 0.2, 0.16, "triangle", index * 0.09);
        });
        break;
    }
  }

  update(active) {
    if (!this.audio || this.audio.state !== "running" || this.muted || !active) return;
    const time = this.audio.currentTime;
    if (time < this.nextBeat) return;
    const beat = this.beat % 8;
    if (beat % 2 === 0) {
      const note = [98, 98, 116.5, 130.8][beat / 2];
      this.tone(note, note, 0.18, 0.17, "triangle", 0, this.music);
    } else {
      this.burst(6800, 0.055, 0.13, this.music);
    }
    this.beat += 1;
    this.nextBeat = time + 0.29;
  }
}
