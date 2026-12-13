// Short, locally synthesized bell tones. The audio context is only created
// after the player explicitly enables sound from a user gesture.
export class Bells {
  private context?: AudioContext
  private master?: GainNode
  enabled = false

  toggle() {
    if (!this.context) {
      this.context = new AudioContext()
      this.master = this.context.createGain()
      this.master.connect(this.context.destination)
    }
    this.enabled = !this.enabled
    if (this.enabled) void this.context.resume().catch(() => {})
    this.mute(false)
    if (this.enabled) this.chord([0, 7, 12], .069)
  }

  mute(hidden: boolean) {
    if (this.context && this.master) this.master.gain.setTargetAtTime(this.enabled && !hidden ? .075 : 0,
      this.context.currentTime, .022)
  }

  chord(steps: number[], spacing = .105, duration = .78) {
    if (!this.enabled || !this.context || !this.master) return
    const ctx = this.context
    const notes = this.master
    for (const [i, semitone] of steps.entries()) {
      const t = ctx.currentTime + spacing * i
      for (const [factor, volume] of [[1, .56], [2.006, .19], [3.987, .065]]) {
        const env = ctx.createGain(), oscillator = ctx.createOscillator()
        oscillator.frequency.value = factor * 392 * 2 ** (semitone / 12)
        env.gain.setValueAtTime(.0001, t)
        env.gain.exponentialRampToValueAtTime(volume, t + .014)
        env.gain.exponentialRampToValueAtTime(.0001, t + duration)
        oscillator.connect(env).connect(notes)
        oscillator.start(t)
        oscillator.stop(t + duration + .01)
      }
    }
  }

  dispose() {
    if (this.context) void this.context.close().catch(() => {})
  }
}
