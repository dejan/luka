import { useEffect } from 'react';
import type { SimBoard } from './board';

/** How loud the buzzer plays: a piezo is loud, so this keeps it gentle. */
const LEVEL = 0.06;

/**
 * Plays the simulator's buzzer through the computer speakers.
 *
 * Like the real buzzer, one sound keeps going while the pin keeps flipping: when only the pitch
 * changes, the same oscillator moves to the new pitch instead of stopping and starting again,
 * which would leave a click and a short gap.
 */
export function useSimSound(board: SimBoard, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let ctx: AudioContext | null = null;
    let osc: OscillatorNode | null = null;
    let gain: GainNode | null = null;
    let oscPin = -1;
    let playing: unknown = null;

    // A browser (Safari and the desktop app's WebKit above all) only lets sound start from a
    // click or a key press. The first note usually comes from a running program instead, so the
    // sound is switched on at the first click or key press, ready for it.
    const unlock = () => {
      ctx ??= new AudioContext();
      if (ctx.state === 'suspended') void ctx.resume();
    };
    const gestures = ['pointerdown', 'keydown'] as const;
    for (const g of gestures) window.addEventListener(g, unlock, true);

    const stop = () => {
      if (osc && ctx && gain) {
        gain.gain.cancelScheduledValues(ctx.currentTime);
        gain.gain.setTargetAtTime(0, ctx.currentTime, 0.005);
        osc.stop(ctx.currentTime + 0.03);
      }
      osc = null;
      gain = null;
    };
    const sync = () => {
      const snap = board.snapshot();
      // Only when a buzzer is really wired to the pin that's playing.
      const tone = snap.electrics.buzzing.size > 0 ? snap.tone : null;
      if (tone === playing) return;
      playing = tone;
      if (!tone || tone.hz <= 0) return stop();
      const hz = Math.min(20000, tone.hz);
      unlock();
      const c = ctx!;
      if (osc && oscPin === tone.pin) {
        osc.frequency.setValueAtTime(hz, c.currentTime);
        return;
      }
      stop();
      gain = c.createGain();
      // A couple of milliseconds to come up to full, so the note starts without a click.
      gain.gain.setValueAtTime(0, c.currentTime);
      gain.gain.linearRampToValueAtTime(LEVEL, c.currentTime + 0.003);
      gain.connect(c.destination);
      osc = c.createOscillator();
      osc.type = 'square';
      osc.frequency.value = hz;
      osc.connect(gain);
      osc.start();
      oscPin = tone.pin;
    };
    const unsubscribe = board.subscribe(sync);
    return () => {
      unsubscribe();
      for (const g of gestures) window.removeEventListener(g, unlock, true);
      stop();
      void ctx?.close();
    };
  }, [board, enabled]);
}
