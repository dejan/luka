import { cn } from '@/lib/utils';

/** The bar at the top of the device panel's bottom half: tabs on the left, the open tab's actions on the right. */
export function PanelBar({ children }: { children: React.ReactNode }) {
  return <div className="@container flex h-9 shrink-0 items-center gap-0.5 border-b pr-1.5 pl-3">{children}</div>;
}

export type PanelTab<T extends string> = { id: T; label: string; /** A small dot: something here wants a look. */ dot?: boolean };

/** Underlined text tabs, so they don't read as one more row of buttons. */
export function PanelTabs<T extends string>({ tabs, value, onChange }: { tabs: PanelTab<T>[]; value: T; onChange: (tab: T) => void }) {
  return (
    <div role="tablist" aria-label="Device panel" className="flex gap-4 self-stretch">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cn(
            'relative flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:text-foreground',
            'after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full',
            value === t.id && 'text-foreground after:bg-foreground',
          )}
        >
          {t.label}
          {t.dot && <span className="size-1.5 rounded-full bg-amber-500" aria-label="has hints" />}
        </button>
      ))}
    </div>
  );
}
