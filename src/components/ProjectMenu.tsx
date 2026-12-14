import { BookOpen, Check, ChevronDown, Code2, Copy, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { Language } from '@/lib/project';
import { byName, type ProjectMeta } from '@/lib/projects';
import { cn } from '@/lib/utils';

type Example = { id: string; name: string; description: string };

type Props = {
  /** The open project's name. */
  name: string;
  currentId: string | null;
  projects: ProjectMeta[];
  examples: Example[];
  /** The name is being typed over, in place of the menu button. */
  renaming: boolean;
  setRenaming: (on: boolean) => void;
  onOpen: (id: string) => void;
  /** How the open project is written. */
  language: Language;
  onNew: () => void;
  /** The open blocks project's code as a new C++ project. */
  onOpenAsCpp: () => void;
  onExample: (id: string) => void;
  onRename: (name: string) => void;
  /** A copy of the open project, opened next to it. */
  onDuplicate: () => void;
  onDelete: () => void;
};

/** The name's box, as wide as the name: a list button, and the text box for renaming. */
const BOX = 'h-7 max-w-72 min-w-0 shrink rounded-md text-[13px] font-medium';

/**
 * The project switcher at the top: the open project's name, and under it every
 * project there is. There is no Save or Open; projects save themselves.
 */
export function ProjectMenu({ name, currentId, projects, examples, renaming, setRenaming, language, onOpen, onNew, onOpenAsCpp, onExample, onRename, onDuplicate, onDelete }: Props) {
  if (renaming) return <NameBox name={name} onDone={(next) => (next === null ? setRenaming(false) : onRename(next))} />;
  const sorted = [...projects].sort(byName);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          aria-label="Project"
          // No outline of its own: it shows as a box only under the pointer and while its list is open.
          className={cn(BOX, 'flex items-center gap-1.5 pr-1.5 pl-2.5 hover:bg-muted data-[state=open]:bg-muted')}
        >
          <span className="truncate">{name}</span>
          {language === 'cpp' && <CppTag />}
          {/* The same arrow as the device picker's. */}
          <ChevronDown className="size-3 shrink-0 text-muted-foreground opacity-60" />
        </button>
      </DropdownMenuTrigger>
      {/* Focus stays off the button when the menu closes, so Rename's text box can take it. */}
      <DropdownMenuContent align="center" className="w-64" onCloseAutoFocus={(e) => e.preventDefault()}>
        <DropdownMenuLabel>Projects</DropdownMenuLabel>
        <div className="relative max-h-64 overflow-y-auto" role="group" aria-label="Projects">
          {sorted.map((p) => (
            <DropdownMenuItem
              key={p.id}
              ref={p.id === currentId ? centerInList : undefined}
              onPointerLeave={leaveWithoutScrolling}
              onSelect={() => onOpen(p.id)}
              aria-current={p.id === currentId || undefined}
            >
              <Check className={cn('size-3.5 shrink-0', p.id !== currentId && 'invisible')} />
              <span className="truncate">{p.id === currentId ? name : p.name}</span>
              {(p.id === currentId ? language : p.language) === 'cpp' && <CppTag />}
            </DropdownMenuItem>
          ))}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onNew}>
          <Plus className="size-3.5 shrink-0" /> New blank project
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <BookOpen className="size-3.5 shrink-0" /> New from an example
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-[70vh] w-72 overflow-y-auto">
            {examples.map((ex) => (
              <DropdownMenuItem key={ex.id} onSelect={() => onExample(ex.id)}>
                <span className="flex flex-col gap-0.5 py-0.5">
                  <span className="font-medium">{ex.name}</span>
                  <span className="text-xs text-muted-foreground">{ex.description}</span>
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem onSelect={onDuplicate}>
          <Copy className="size-3.5 shrink-0" /> Clone this project
        </DropdownMenuItem>
        {language === 'blocks' && (
          <DropdownMenuItem onSelect={onOpenAsCpp}>
            <Code2 className="size-3.5 shrink-0" /> Clone as C++ project
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => setRenaming(true)}>
          <Pencil className="size-3.5 shrink-0" /> Rename
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onDelete}>
          <Trash2 className="size-3.5 shrink-0" /> Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** After a C++ project's name, in place of "C++" in the name itself: quieter than the name. */
function CppTag() {
  return <span className="shrink-0 font-normal text-muted-foreground">C++</span>;
}

/** The name as a text box: Enter or clicking away keeps it, Escape puts the old one back. */
function NameBox({ name, onDone }: { name: string; onDone: (name: string | null) => void }) {
  const [text, setText] = useState(name);
  const box = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  useEffect(() => {
    // After the menu has closed and let go of the focus.
    const id = setTimeout(() => {
      box.current?.focus();
      box.current?.select();
    }, 30);
    return () => clearTimeout(id);
  }, []);
  const finish = (keep: boolean) => {
    if (finished.current) return;
    finished.current = true;
    onDone(keep ? text : null);
  };
  return (
    <input
      ref={box}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(true);
        else if (e.key === 'Escape') finish(false);
      }}
      maxLength={60}
      // Grows with what is typed; its text starts where the name did.
      style={{ width: `${Math.max(text.length, 8) + 3}ch` }}
      className={cn(BOX, 'border border-ring bg-background px-[9px]')}
      aria-label="Project name"
    />
  );
}

/** The open project, when the list opens: scrolled to the middle of the list, so a long list shows it. */
function centerInList(item: HTMLElement | null) {
  const list = item?.parentElement;
  // Once per opening: the list is not pulled back while it's being scrolled.
  if (!item || !list || centered.has(item)) return;
  centered.add(item);
  list.scrollTop = item.offsetTop - (list.clientHeight - item.offsetHeight) / 2;
}
const centered = new WeakSet<HTMLElement>();

/**
 * The pointer left a project in the list. Radix then moves focus to the whole menu
 * with a plain focus(), which in Safari's engine (the Mac app's) scrolls the list.
 * Same thing, without the scroll.
 */
function leaveWithoutScrolling(e: React.PointerEvent<HTMLElement>) {
  if (e.pointerType !== 'mouse') return;
  e.preventDefault();
  e.currentTarget.closest<HTMLElement>('[role="menu"]')?.focus({ preventScroll: true });
}
