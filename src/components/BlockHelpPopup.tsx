import { X } from 'lucide-react';
import { Fragment, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { blockHelp, onBlockHelp, type HelpRequest } from '@/blockly';

/**
 * What a block does and how to use it, opened by "Help" on the block's
 * right-click menu. Escape, the close button or a click outside closes it.
 */
export function BlockHelpPopup() {
  const [request, setRequest] = useState<HelpRequest | null>(null);
  useEffect(() => onBlockHelp(setRequest), []);

  useEffect(() => {
    if (!request) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), setRequest(null));
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [request]);

  const help = request && blockHelp(request.type);
  if (!request || !help) return null;
  const close = () => setRequest(null);

  // On the page itself, so it covers the whole window and not just the blocks.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 p-6 dark:bg-black/45" onPointerDown={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Help: ${help.title}`}
        onPointerDown={(e) => e.stopPropagation()}
        className="flex max-h-full w-full max-w-[460px] flex-col overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-2xl"
      >
        <div className="flex items-start gap-3 px-5 pt-5 pb-3">
          {/* The block's name on the block's colour, so it reads as the block itself. */}
          <div
            className="min-w-0 rounded-full px-3.5 py-1.5 text-[13px] font-medium text-white"
            style={{ background: request.colour }}
          >
            {help.title}
          </div>
          <button
            onClick={close}
            aria-label="Close"
            autoFocus
            className="ml-auto flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:bg-muted [&_svg]:size-4"
          >
            <X />
          </button>
        </div>
        <div className="min-h-0 space-y-4 overflow-y-auto px-5 pb-5 text-[13px] leading-relaxed">
          <p className="text-[14px]">
            <Rich text={help.about} />
          </p>
          {help.how && (
            <Section title="How to use it">
              <ul className="space-y-1.5">
                {help.how.map((line, i) => (
                  <li key={i} className="relative pl-3.5 text-muted-foreground before:absolute before:top-[0.6em] before:left-0 before:size-1 before:rounded-full before:bg-current">
                    <Rich text={line} />
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {help.example && (
            <Section title="Example">
              <p className="text-muted-foreground">
                <Rich text={help.example} />
              </p>
            </Section>
          )}
          {help.code && (
            <Section title="In Arduino code">
              <pre className="overflow-x-auto rounded-lg bg-muted px-3 py-2.5 font-mono text-[12px] leading-normal">{help.code}</pre>
            </Section>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{title}</h3>
      {children}
    </section>
  );
}

/** Help text: "quoted words" name a block, `backticks` are code. */
function Rich({ text }: { text: string }) {
  return text.split(/("[^"]+"|`[^`]+`)/).map((part, i) => {
    if (part.startsWith('"') && part.endsWith('"') && part.length > 2)
      return (
        <span key={i} className="font-medium text-foreground">
          {part.slice(1, -1)}
        </span>
      );
    if (part.startsWith('`') && part.endsWith('`'))
      return (
        <code key={i} className="rounded bg-muted px-1 font-mono text-[12px]">
          {part.slice(1, -1)}
        </code>
      );
    return <Fragment key={i}>{part}</Fragment>;
  });
}
