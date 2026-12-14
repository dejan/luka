import { Volume1, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

/**
 * The virtual Arduino's buzzer volume: a speaker icon that opens a slider to its left.
 * 0 is muted. The slider closes on a click elsewhere or Escape.
 */
export function VolumeControl({
  volume,
  onChange,
  className,
  offClassName,
}: {
  /** 0–100. */
  volume: number;
  onChange: (volume: number) => void;
  className?: string;
  /** Classes for the icon while muted. */
  offClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const slider = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    slider.current?.focus();
    const away = (e: PointerEvent) => {
      if (!host.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const Icon = volume === 0 ? VolumeX : volume < 50 ? Volume1 : Volume2;
  const label = volume === 0 ? 'Buzzer muted' : `Buzzer volume ${volume}%`;

  return (
    <div ref={host} className="relative flex items-center">
      {open && (
        <div className="absolute top-1/2 right-full z-30 mr-1 flex -translate-y-1/2 items-center gap-2 rounded-lg border bg-popover py-1.5 pr-2 pl-3 text-popover-foreground shadow-lg">
          <input
            ref={slider}
            type="range"
            aria-label="Buzzer volume"
            className="w-28 accent-[var(--primary)]"
            min={0}
            max={100}
            step={1}
            value={volume}
            onChange={(e) => onChange(Number(e.target.value))}
          />
          <span className="w-8 text-right font-mono text-[11px] text-muted-foreground">{volume}%</span>
        </div>
      )}
      {/* No tooltip while the slider is out: it would sit on top of it. */}
      <Tooltip open={open ? false : undefined}>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Volume"
            aria-expanded={open}
            className={cn(className, volume === 0 && offClassName, open && 'bg-muted')}
            onClick={() => setOpen(!open)}
          >
            <Icon />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">{label}</TooltipContent>
      </Tooltip>
    </div>
  );
}
