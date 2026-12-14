import { useEffect, useRef } from 'react';
import type { SimBoard } from './board';

/** The loudest the buzzer gets, at 100%. 50% (the default) is the gentle level it always had. */
const MAX_GAIN = 0.24;

/**
 * How the buzzer sounds. A real piezo buzzer driven by tone() plays a square wave; the others
 * are gentler on the ears.
 */
export type Wave = 'square' | 'triangle' | 'sine';
export const WAVES: Wave[] = ['square', 'triangle', 'sine'];
/** Rounder waves sound quieter at the same gain, so they get more to match. */
const LOUDNESS: Record<Wave, number> = { square: 1, triangle: 2, sine: 2.5 };

/** 0–100 to a gain, on a curve so the slider's low end isn't all bunched up. */
const gainFor = (volume: number, wave: Wave) => MAX_GAIN * LOUDNESS[wave] * (Math.max(0, Math.min(100, volume)) / 100) ** 2;

/** Plays the simulator's buzzer through the computer speakers, at `volume` (0–100). */
export function useSimSound(board: SimBoard, enabled: boolean, volume = 50, wave: Wave = 'square') {
  const level = useRef(gainFor(volume, wave));
  const shape = useRef(wave);
  /** Changes the playing note to the current volume and wave; replaced while the sound is on. */
  const apply = useRef<() => void>(() => {});
  useEffect(() => {
    level.current = gainFor(volume, wave);
    shape.current = wave;
    apply.current();
  }, [volume, wave]);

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
      osc.type = shape.current;
      osc.frequency.value = Math.min(20000, tone.hz);
      osc.connect(gain);
      osc.start();
    };
    apply.current = () => {
      if (!osc || !ctx || !gain) return;
      gain.gain.setTargetAtTime(level.current, ctx.currentTime, 0.02);
      osc.type = shape.current;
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

/** A short two-note beep at this volume and wave, for trying them out in Settings. */
export function playTestBeep(volume: number, wave: Wave) {
  const ctx = new AudioContext();
  const gain = ctx.createGain();
  gain.gain.value = gainFor(volume, wave);
  gain.connect(ctx.destination);
  const osc = ctx.createOscillator();
  osc.type = wave;
  osc.frequency.setValueAtTime(880, ctx.currentTime); // A5
  osc.frequency.setValueAtTime(1319, ctx.currentTime + 0.12); // E6
  gain.gain.setTargetAtTime(0, ctx.currentTime + 0.26, 0.01);
  osc.connect(gain);
  osc.start();
  osc.stop(ctx.currentTime + 0.32);
  osc.onended = () => void ctx.close();
}
