import { useEffect, useState } from 'react';
import { measureSketch } from '@/lib/backend';
import { type MemoryUse, parseMemoryUse } from '@/lib/boards';

/** How long the program has to stay unchanged before it is measured, in milliseconds. */
const SETTLE = 600;

export type MeasuredMemory = {
  /** What the last measured program takes (the one before, while a newer one is being measured). */
  use: MemoryUse | null;
  /** The program on screen is waiting to be measured, or is being measured now. */
  measuring: boolean;
  /** The program on screen could not be compiled, so there is nothing to show for it. */
  failed: boolean;
};

/**
 * How much of a board's memory the program takes, kept up to date while `active`:
 * the sketch is compiled in the background a moment after each change. Nothing is
 * uploaded. Used for the virtual Arduino, which never goes through Upload.
 */
export function useMemoryUse(code: string, fqbn: string, active: boolean): MeasuredMemory {
  const [measured, setMeasured] = useState<{ key: string; use: MemoryUse | null } | null>(null);
  const key = `${fqbn}\n${code}`;
  const current = measured?.key === key;
  const wanted = active && !!code && !current;

  useEffect(() => {
    if (!wanted) return;
    let dropped = false;
    const timer = setTimeout(() => {
      measureSketch(code, fqbn)
        .then((result) => (result.success ? parseMemoryUse(result.output) : null))
        .catch(() => null)
        .then((use) => {
          if (!dropped) setMeasured({ key, use });
        });
    }, SETTLE);
    return () => {
      dropped = true;
      clearTimeout(timer);
    };
  }, [wanted, key, code, fqbn]);

  return { use: measured?.use ?? null, measuring: wanted, failed: current && !measured.use };
}
