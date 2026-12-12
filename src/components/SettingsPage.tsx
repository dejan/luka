import { Check, Copy, FolderOpen, Monitor, Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { ThemeChoice } from '@/hooks';
import { arduinoVersion, isDesktop } from '@/lib/backend';
import { type AppSettings, claudeCodeCommand, claudeDesktopConfig, getSettings, pickFolder, setMcpEnabled, showProjectsFolder } from '@/lib/settings';
import { cn } from '@/lib/utils';

type Props = {
  theme: ThemeChoice;
  onTheme: (theme: ThemeChoice) => void;
  /** Moves the app to another projects folder (null: the app's own) and opens what is there. */
  onProjectsDir: (path: string | null) => Promise<AppSettings>;
};

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const platform = typeof navigator === 'undefined' ? '' : navigator.userAgent;
const SHOW_FOLDER = platform.includes('Mac') ? 'Show in Finder' : platform.includes('Windows') ? 'Show in Explorer' : 'Open folder';

/** The Settings view: how the app looks, where projects are kept, and who may drive it. */
export function SettingsPage({ theme, onTheme, onProjectsDir }: Props) {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [cli, setCli] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isDesktop) return;
    getSettings().then(setSettings, (e) => setError(message(e)));
    arduinoVersion().then(setCli);
  }, []);

  /** One change at a time; what went wrong is shown at the top of the page. */
  async function change(work: () => Promise<AppSettings | void>) {
    setBusy(true);
    setError(null);
    try {
      const next = await work();
      if (next) setSettings(next);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  async function chooseFolder() {
    const picked = await pickFolder(settings?.projectsDir);
    if (picked && picked !== settings?.projectsDir) await change(() => onProjectsDir(picked));
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-2xl px-8 pt-7 pb-12 text-[13px]">
        <h1 className="text-lg font-semibold">Settings</h1>
        {error && (
          <p role="alert" className="mt-3 rounded-md bg-destructive/10 px-3 py-2 text-destructive select-text">
            {error}
          </p>
        )}

        <Section name="Appearance">
          <Row name="Theme" about="System follows your computer's light or dark mode.">
            <Choice
              label="Theme"
              value={theme}
              onChange={onTheme}
              options={[
                ['system', 'System', <Monitor key="i" />],
                ['light', 'Light', <Sun key="i" />],
                ['dark', 'Dark', <Moon key="i" />],
              ]}
            />
          </Row>
        </Section>

        <Section name="Projects">
          {!isDesktop ? (
            <Note>Projects are kept in this browser. The desktop app keeps them as files in a folder you can choose.</Note>
          ) : (
            <div className="py-3">
              <div className="font-medium">Projects folder</div>
              <p className="mt-0.5 text-muted-foreground">
                Every project is one <code className="font-mono text-xs">.diagram</code> file in this folder, saved as you work.
              </p>
              <div aria-label="Projects folder" className="mt-2.5 rounded-md border bg-muted/40 px-2.5 py-1.5 font-mono text-xs break-all select-text">
                {settings?.projectsDir ?? ' '}
              </div>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <Button variant="outline" size="sm" disabled={busy || !settings} onClick={chooseFolder}>
                  Change…
                </Button>
                <Button variant="outline" size="sm" disabled={!settings} onClick={() => change(showProjectsFolder)}>
                  <FolderOpen />
                  {SHOW_FOLDER}
                </Button>
                {settings?.projectsDirChosen && (
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => change(() => onProjectsDir(null))}>
                    Use the default folder
                  </Button>
                )}
              </div>
              <p className="mt-2.5 text-muted-foreground">
                Changing the folder shows the projects in the new one. Projects you already have stay in the old folder.
              </p>
            </div>
          )}
        </Section>

        <Section name="AI agents (MCP)">
          {!isDesktop ? (
            <Note>Claude and other AI agents can connect to the desktop app. This is the browser version.</Note>
          ) : (
            <>
              <Row
                name="Let AI agents control Diagrammatic"
                about="Claude and other MCP clients can read and change the blocks, upload, and work the virtual Arduino while you watch. Only programs on this computer can connect."
              >
                <Switch
                  label="Let AI agents control Diagrammatic"
                  checked={settings?.mcpEnabled ?? false}
                  disabled={busy || !settings}
                  onChange={(on) => change(() => setMcpEnabled(on))}
                />
              </Row>
              {settings && <McpStatus settings={settings} />}
              {settings?.mcpEnabled && settings.mcpListening && (
                <>
                  <Snippet name="Connect Claude Code" about="Run this once in a terminal." text={claudeCodeCommand(settings.mcpUrl)} />
                  <Snippet
                    name="Connect Claude Desktop"
                    about="In Claude, open Settings, Developer, Edit Config, add this to claude_desktop_config.json, then restart Claude."
                    text={claudeDesktopConfig(settings.mcpCommand)}
                  />
                </>
              )}
            </>
          )}
        </Section>

        {isDesktop && settings && (
          <Section name="About">
            <dl className="grid grid-cols-[9rem_1fr] gap-y-1.5 py-3 select-text">
              <dt className="text-muted-foreground">Diagrammatic</dt>
              <dd>{settings.version}</dd>
              <dt className="text-muted-foreground">arduino-cli</dt>
              <dd>{cli ?? 'not found'}</dd>
            </dl>
          </Section>
        )}
      </div>
    </div>
  );
}

function Section({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <section aria-label={name} className="mt-7">
      <h2 className="border-b pb-1.5 text-[11px] font-medium text-muted-foreground">{name}</h2>
      <div className="divide-y">{children}</div>
    </section>
  );
}

/** One setting: what it is on the left, its control on the right. */
function Row({ name, about, children }: { name: string; about?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-6 py-3">
      <div className="min-w-0 flex-1">
        <div className="font-medium">{name}</div>
        {about && <p className="mt-0.5 text-muted-foreground">{about}</p>}
      </div>
      {children}
    </div>
  );
}

const Note = ({ children }: { children: React.ReactNode }) => <p className="py-3 text-muted-foreground">{children}</p>;

/** A few choices side by side, one of them picked. */
function Choice<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly (readonly [T, string, React.ReactNode])[];
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex shrink-0 gap-0.5 rounded-lg border p-0.5">
      {options.map(([id, name, icon]) => (
        <button
          key={id}
          role="radio"
          aria-checked={value === id}
          onClick={() => onChange(id)}
          className={cn(
            'flex h-6 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground outline-none hover:text-foreground [&_svg]:size-3.5',
            value === id && 'bg-muted text-foreground',
          )}
        >
          {icon}
          {name}
        </button>
      ))}
    </div>
  );
}

function Switch({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn('relative h-5 w-9 shrink-0 rounded-full transition-colors outline-none disabled:opacity-50', checked ? 'bg-primary' : 'bg-input')}
    >
      <span className={cn('absolute top-0.5 left-0.5 size-4 rounded-full bg-background shadow-sm transition-transform', checked && 'translate-x-4')} />
    </button>
  );
}

/** Whether an agent can reach the app right now, and where. */
function McpStatus({ settings }: { settings: AppSettings }) {
  const port = settings.mcpUrl.match(/:(\d+)\//)?.[1] ?? '';
  const on = settings.mcpEnabled && settings.mcpListening;
  return (
    <div role="status" className="flex items-start gap-2 py-3">
      <span className={cn('mt-[5px] size-2 shrink-0 rounded-full', on ? 'bg-success' : settings.mcpEnabled ? 'bg-amber-500' : 'bg-muted-foreground/40')} />
      {!settings.mcpEnabled ? (
        <span className="text-muted-foreground">Off. Agents that try to connect are told it is turned off here.</span>
      ) : settings.mcpListening ? (
        <span>
          Ready at <code className="font-mono text-xs select-text">{settings.mcpUrl}</code>
        </span>
      ) : (
        <span>
          Port {port} was already in use when Diagrammatic started, often by a second Diagrammatic window. Close the other one and start Diagrammatic
          again.
        </span>
      )}
    </div>
  );
}

/** A piece of text to copy somewhere else: a command, or a bit of a config file. */
function Snippet({ name, about, text }: { name: string; about: string; text: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  return (
    <div className="py-3">
      <div className="flex items-end gap-6">
        <div className="min-w-0 flex-1">
          <div className="font-medium">{name}</div>
          <p className="mt-0.5 text-muted-foreground">{about}</p>
        </div>
        <Button variant="ghost" size="sm" aria-label={`Copy: ${name}`} onClick={copy}>
          {copied ? <Check /> : <Copy />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <pre className="mt-2 overflow-x-auto rounded-md border bg-muted/40 px-2.5 py-2 font-mono text-xs leading-relaxed select-text">{text}</pre>
    </div>
  );
}
