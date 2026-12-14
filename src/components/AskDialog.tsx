import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Blockly } from '@/blockly';
import { Button } from '@/components/ui/button';

/**
 * The app's own prompt / confirm / alert box. Blockly asks with the browser's
 * window.prompt by default, which in the desktop app is a bare white box with
 * no styling. Blockly's questions (new variable, rename, delete) come here instead.
 */

type Ask = {
  kind: 'prompt' | 'confirm' | 'alert';
  title: string;
  /** A line under the title that says what this is for. */
  hint?: string;
  defaultValue?: string;
  placeholder?: string;
  okLabel?: string;
  /** null when the person backs out. */
  done: (value: string | boolean | null) => void;
};

let current: Ask | null = null;
const listeners = new Set<() => void>();
function show(ask: Ask | null) {
  current = ask;
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Blockly's own wording, turned into a title and a line that explains it. */
function describePrompt(message: string): Pick<Ask, 'title' | 'hint' | 'placeholder' | 'okLabel'> {
  const Msg = Blockly.Msg;
  if (message === Msg.NEW_VARIABLE_TITLE)
    return {
      title: 'New variable',
      hint: 'A variable is a named box that remembers a number, like a score or a counter. Give it a short name, then use the "set" and "change" blocks to put numbers in it.',
      placeholder: 'e.g. score',
      okLabel: 'Create',
    };
  const rename = Msg.RENAME_VARIABLE_TITLE?.split('%1');
  if (rename && rename.length === 2 && message.startsWith(rename[0]) && message.endsWith(rename[1]))
    return {
      title: 'Rename variable',
      hint: `Every block that uses "${message.slice(rename[0].length, message.length - rename[1].length)}" will use the new name.`,
      okLabel: 'Rename',
    };
  return { title: message.replace(/:\s*$/, '') };
}

/** Send Blockly's questions to the dialog below. Call once at start-up. */
export function registerBlocklyDialogs() {
  Blockly.dialog.setPrompt((message, defaultValue, callback) =>
    show({ kind: 'prompt', ...describePrompt(message), defaultValue, done: (v) => callback(v as string | null) }),
  );
  Blockly.dialog.setConfirm((message, callback) =>
    show({ kind: 'confirm', title: message, okLabel: 'OK', done: (v) => callback(v === true) }),
  );
  Blockly.dialog.setAlert((message, callback) => show({ kind: 'alert', title: message, done: () => callback?.() }));
}

export function AskDialog() {
  const ask = useSyncExternalStore(subscribe, () => current);
  const [value, setValue] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const ok = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!ask) return;
    setValue(ask.defaultValue ?? '');
    // Focus after paint so the input is there and the keypress that opened us is over.
    const id = requestAnimationFrame(() => {
      if (input.current) {
        input.current.focus();
        input.current.select();
      } else ok.current?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [ask]);

  if (!ask) return null;

  const close = (result: string | boolean | null) => {
    show(null);
    ask.done(result);
  };
  const cancel = () => close(ask.kind === 'confirm' ? false : null);
  const submit = () => {
    if (ask.kind === 'prompt') {
      if (!value.trim()) return;
      close(value);
    } else close(true);
  };

  // On <body>, so it covers the whole window and not just the editor's own layer.
  return createPortal(
    <div
      className="fixed inset-0 z-[1000] flex items-start justify-center bg-black/25 pt-[18vh] backdrop-blur-[1px] dark:bg-black/50"
      onPointerDown={(e) => e.target === e.currentTarget && cancel()}
      onKeyDown={(e) => {
        e.stopPropagation(); // keep Blockly's shortcuts (delete, undo) away while typing
        if (e.key === 'Escape') cancel();
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="ask-title"
        className="w-[380px] max-w-[calc(100vw-2rem)] rounded-xl border bg-popover p-5 text-popover-foreground shadow-2xl"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <h2 id="ask-title" className="text-[15px] font-semibold leading-snug">
          {ask.title}
        </h2>
        {ask.hint && <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{ask.hint}</p>}
        {ask.kind === 'prompt' && (
          <input
            ref={input}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={ask.placeholder}
            spellCheck={false}
            autoComplete="off"
            className="mt-4 h-9 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none placeholder:text-muted-foreground/70 focus:border-ring focus:ring-3 focus:ring-ring/25 dark:bg-input/30"
          />
        )}
        <div className="mt-5 flex justify-end gap-2">
          {ask.kind !== 'alert' && (
            <Button type="button" variant="ghost" onClick={cancel}>
              Cancel
            </Button>
          )}
          <Button ref={ok} type="submit" disabled={ask.kind === 'prompt' && !value.trim()}>
            {ask.okLabel ?? 'OK'}
          </Button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
