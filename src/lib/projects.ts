/**
 * Where projects are kept. There is no Save or Open: every project lives in
 * the app's own folder (the desktop app) or in the browser's storage
 * (`bun run dev`), and the open one is written as it changes.
 */
import { isDesktop } from './backend';
import type { Language } from './project';

export type ProjectMeta = {
  /** The file's name without `.diagram`: lowercase letters, digits and dashes. */
  id: string;
  name: string;
  /** When it last changed, in milliseconds since 1970. */
  updated: number;
  /** How its program is written. Blocks when not said. */
  language?: Language;
};

export type ProjectStore = {
  list(): Promise<ProjectMeta[]>;
  /** The project file's text, or null when there is no such project. */
  read(id: string): Promise<string | null>;
  write(id: string, contents: string): Promise<void>;
  remove(id: string): Promise<void>;
};

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

/** `<app data>/projects/<id>.diagram`, through the Rust side. */
const desktopStore: ProjectStore = {
  list: () => invoke<ProjectMeta[]>('list_projects'),
  read: (id) => invoke<string>('read_project', { id }).catch(() => null),
  write: (id, contents) => invoke('write_project', { id, contents }),
  remove: (id) => invoke('delete_project', { id }),
};

const PREFIX = 'diagrammatic.project.';

/** Projects in a Storage (the browser's localStorage), one entry each. */
export function storageStore(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>): ProjectStore {
  type Entry = { updated: number; contents: string };
  const entry = (id: string): Entry | null => {
    try {
      const text = storage.getItem(PREFIX + id);
      return text ? (JSON.parse(text) as Entry) : null;
    } catch {
      return null;
    }
  };
  return {
    async list() {
      const found: ProjectMeta[] = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (!key?.startsWith(PREFIX)) continue;
        const id = key.slice(PREFIX.length);
        const e = entry(id);
        if (!e) continue;
        let name = id;
        let language: Language = 'blocks';
        try {
          const file = JSON.parse(e.contents);
          name = String(file.name ?? id);
          if (file.language === 'cpp') language = 'cpp';
        } catch {
          /* keep the id as the name */
        }
        found.push({ id, name, updated: e.updated, language });
      }
      return found;
    },
    async read(id) {
      return entry(id)?.contents ?? null;
    },
    async write(id, contents) {
      storage.setItem(PREFIX + id, JSON.stringify({ updated: Date.now(), contents } satisfies Entry));
    },
    async remove(id) {
      storage.removeItem(PREFIX + id);
    },
  };
}

export const projectStore: ProjectStore = isDesktop ? desktopStore : storageStore(typeof localStorage === 'undefined' ? memoryStorage() : localStorage);

/** A Storage that only lives in memory: for tests, and where there is no localStorage. */
export function memoryStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'> {
  const items = new Map<string, string>();
  return {
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => void items.set(k, v),
    removeItem: (k) => void items.delete(k),
    key: (i) => [...items.keys()][i] ?? null,
    get length() {
      return items.size;
    },
  };
}

/** "Traffic light" when it's free, else "Traffic light 2", "Traffic light 3"… */
export function uniqueName(name: string, taken: string[]): string {
  const base = name.trim() || 'My project';
  const used = new Set(taken.map((n) => n.trim().toLowerCase()));
  if (!used.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const next = `${base} ${n}`;
    if (!used.has(next.toLowerCase())) return next;
  }
}

/** A file name for a new project, made from its name: "Traffic light" gives "traffic-light". */
export function newProjectId(name: string, taken: string[]): string {
  const slug =
    name
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '') // accents, split off by the line above
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
      .replace(/-+$/, '') || 'project';
  if (!taken.includes(slug)) return slug;
  for (let n = 2; ; n++) {
    const next = `${slug}-${n}`;
    if (!taken.includes(next)) return next;
  }
}

/** The order of the project list: by name, the way a person would sort it. */
export const byName = (a: ProjectMeta, b: ProjectMeta) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
