import { useEffect, useRef } from 'react';
import type { SimBoard } from './board';

/** The loudest the buzzer gets, at 100%. A square wave is harsh, so this stays well under 1. */
const MAX_GAIN = 0.15;

/** 0–100 to a gain, on a curve so the slider's low end isn't all bunched up. */
const gainFor = (volume: number) => MAX_GAIN * (Math.max(0, Math.min(100, volume)) / 100) ** 2;

/** Plays the simulator's buzzer through the computer speakers, at `volume` (0–100). */
export function useSimSound(board: SimBoard, enabled: boolean, volume = 60) {
  const level = useRef(gainFor(volume));
  /** Sets the playing note's volume; replaced while the sound is on. */
  const apply = useRef<() => void>(() => {});
  useEffect(() => {
    level.current = gainFor(volume);
    apply.current();
  }, [volume]);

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
      gain.gain.value = level.current;
      gain.connect(ctx.destination);
      osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.value = Math.min(20000, tone.hz);
      osc.connect(gain);
      osc.start();
    };
    apply.current = () => {
      if (osc && ctx && gain) gain.gain.setTargetAtTime(level.current, ctx.currentTime, 0.02);
    };
    const unsubscribe = board.subscribe(sync);
    return () => {
      apply.current = () => {};
      unsubscribe();
      stop();
      void ctx?.close();
    };
  }, [board, enabled]);
}
