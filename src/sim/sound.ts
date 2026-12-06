import { useEffect } from 'react';
import type { SimBoard } from './board';

/** Plays the simulator's buzzer through the computer speakers. */
export function useSimSound(board: SimBoard, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let ctx: AudioContext | null = null;
    let osc: OscillatorNode | null = null;
    let gain: GainNode | null = null;
    let playing: unknown = null;

    const stop = () => {
      if (osc && ctx && gain) {
        gain.gain.setTargetAtTime(0, ctx.currentTime, 0.01);
        osc.stop(ctx.currentTime + 0.05);
      }
      osc = null;
    };
    const sync = () => {
      const snap = board.snapshot();
      // Only when a buzzer is really wired to the pin that's playing.
      const tone = snap.electrics.buzzing.size > 0 ? snap.tone : null;
      if (tone === playing) return;
      playing = tone;
      stop();
      if (!tone || tone.hz <= 0) return;
      ctx ??= new AudioContext();
      void ctx.resume();
      gain = ctx.createGain();
      gain.gain.value = 0.06; // a piezo is loud; keep it gentle
      gain.connect(ctx.destination);
      osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.value = Math.min(20000, tone.hz);
      osc.connect(gain);
      osc.start();
    };
    const unsubscribe = board.subscribe(sync);
    return () => {
      unsubscribe();
      stop();
      void ctx?.close();
    };
  }, [board, enabled]);
}
