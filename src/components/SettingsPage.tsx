import { Bot, Check, Copy, Cpu, Folder, FolderOpen, Info, MonitorPlay, Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { arduinoVersion, BOARDS, isDesktop } from '@/lib/backend';
import { type AppSettings, claudeCodeCommand, claudeDesktopConfig, getSettings, pickFolder, setMcpEnabled, showProjectsFolder } from '@/lib/settings';
import { cn } from '@/lib/utils';
import { playTestBeep, type Wave } from '@/sim/sound';

type Props = {
  /** The board type chosen by hand (an fqbn), or null while the app finds the board itself. */
  board: string | null;
  onBoard: (fqbn: string | null) => void;
  /** Moves the app to another projects folder (null: the app's own) and opens what is there. */
  onProjectsDir: (path: string | null) => Promise<AppSettings>;
  /** The virtual Arduino's settings. */
  sim: SimSettings;
};

export type SimSettings = {
  /** The buzzer's mute switch, the speaker icon in the device panel. */
  sound: boolean;
  setSound: (on: boolean) => void;
  /** 0–100. */
  volume: number;
  setVolume: (volume: number) => void;
  wave: Wave;
  setWave: (wave: Wave) => void;
  mode3d: boolean;
  setMode3d: (on: boolean) => void;
};

const WAVE_NAMES: Record<Wave, string> = { square: 'Buzzer (like the real one)', triangle: 'Soft', sine: 'Smooth' };

/** The Board type choice that leaves it to the app. */
const AUTO = 'auto';
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const platform = typeof navigator === 'undefined' ? '' : navigator.userAgent;
const SHOW_FOLDER = platform.includes('Mac') ? 'Show in Finder' : platform.includes('Windows') ? 'Show in Explorer' : 'Open folder';

type SectionId = 'projects' | 'board' | 'virtual' | 'agents' | 'about';
/** The sections, in the order of the list down the page's left side. About is the desktop app's. */
const SECTIONS: { id: SectionId; name: string; icon: React.ReactNode }[] = [
  { id: 'projects', name: 'Projects', icon: <Folder /> },
  { id: 'board', name: 'Board', icon: <Cpu /> },
  { id: 'virtual', name: 'Virtual device', icon: <MonitorPlay /> },
  { id: 'agents', name: 'AI agents (MCP)', icon: <Bot /> },
  ...(isDesktop ? [{ id: 'about' as const, name: 'About', icon: <Info /> }] : []),
];

/**
 * The Settings view: where projects are kept, which board to upload as when the app can't
 * tell, how the virtual Arduino sounds and looks, and whether AI agents may drive the app.
 * Its sections are listed down the left side, one shown at a time; its name is in the top bar.
 */
export function SettingsPage({ board, onBoard, onProjectsDir, sim }: Props) {
  const [section, setSection] = useState<SectionId>('projects');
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
    <div className="flex h-full text-[13px]">
      <div role="tablist" aria-label="Settings" aria-orientation="vertical" className="flex w-56 shrink-0 flex-col gap-0.5 border-r p-2">
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            role="tab"
            aria-selected={section === s.id}
            onClick={() => setSection(s.id)}
            className={cn(
              'flex h-8 items-center gap-2 rounded-md px-2 text-left font-medium text-muted-foreground outline-none hover:text-foreground [&_svg]:size-4 [&_svg]:shrink-0',
              section === s.id ? 'bg-foreground/[0.07] text-foreground' : 'hover:bg-foreground/[0.04]',
            )}
          >
            {s.icon}
            <span className="truncate">{s.name}</span>
          </button>
        ))}
      </div>

      <div className="min-w-0 flex-1 overflow-y-auto">
        <div role="tabpanel" aria-label={SECTIONS.find((s) => s.id === section)?.name} className="max-w-2xl px-8 pt-6 pb-12">
          <h2 className="text-base font-semibold">{SECTIONS.find((s) => s.id === section)?.name}</h2>
          {error && (
            <p role="alert" className="mt-3 rounded-md bg-destructive/10 px-3 py-2 text-destructive select-text">
              {error}
            </p>
          )}

          {section === 'projects' &&
            (!isDesktop ? (
              <Note>Projects are kept in this browser. The desktop app keeps them as files in a folder you can choose.</Note>
            ) : (
              <div className="py-3">
                <div className="font-medium">Projects folder</div>
                <p className="mt-0.5 text-muted-foreground">
                  Every project is one <code className="font-mono text-xs">.diagram</code> file in this folder, saved as you work.
                </p>
                <div aria-label="Projects folder" className="mt-2.5 rounded-md border bg-muted/40 px-2.5 py-1.5 font-mono text-xs break-all select-text">
                  {settings?.projectsDir ?? '\u00a0'}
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
            ))}

          {section === 'board' &&
            (!isDesktop ? (
              <Note>Uploading to a real Arduino needs the desktop app. This is the browser version.</Note>
            ) : (
              <Row
                name="Board type"
                about="Luka works out which Arduino is plugged in: a genuine board says what it is, and for a clone the first upload tries the likely boards until one answers. Choose a board here only if uploads keep failing."
              >
                <Select value={board ?? AUTO} onValueChange={(v) => onBoard(v === AUTO ? null : v)}>
                  <SelectTrigger aria-label="Board type" className="shrink-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent align="end">
                    <SelectItem value={AUTO}>Find automatically</SelectItem>
                    {BOARDS.map((b) => (
                      <SelectItem key={b.fqbn} value={b.fqbn}>
                        {b.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Row>
            ))}

          {section === 'virtual' && (
            <div className="divide-y">
              <Row name="Buzzer sound" about="Play the buzzer through your speakers. The speaker icon above the virtual Arduino does the same.">
                <Switch label="Buzzer sound" checked={sim.sound} onChange={sim.setSound} />
              </Row>
              <Row name="Volume" about="How loud the buzzer plays.">
                <div className={cn('flex shrink-0 items-center gap-2', !sim.sound && 'opacity-50')}>
                  <input
                    type="range"
                    aria-label="Volume"
                    className="w-40 accent-[var(--primary)]"
                    min={0}
                    max={100}
                    step={5}
                    value={sim.volume}
                    disabled={!sim.sound}
                    onChange={(e) => sim.setVolume(Number(e.target.value))}
                  />
                  <span className="w-9 text-right font-mono text-xs text-muted-foreground">{sim.volume}%</span>
                </div>
              </Row>
              <Row name="Sound" about="A real Arduino buzzer plays a sharp, buzzy tone. The others are easier on the ears for long tunes.">
                <div className="flex shrink-0 items-center gap-1">
                  <Select value={sim.wave} onValueChange={(v) => sim.setWave(v as Wave)}>
                    <SelectTrigger aria-label="Sound" className="shrink-0">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent align="end">
                      {(Object.keys(WAVE_NAMES) as Wave[]).map((w) => (
                        <SelectItem key={w} value={w}>
                          {WAVE_NAMES[w]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button variant="ghost" size="icon" aria-label="Play a test sound" title="Play a test sound" disabled={!sim.sound} onClick={() => playTestBeep(sim.volume, sim.wave)}>
                    <Play />
                  </Button>
                </div>
              </Row>
              <Row name="Board view" about="Show the virtual Arduino and its parts flat from above, or in 3D. You can also switch from the view's own button.">
                <Select value={sim.mode3d ? '3d' : '2d'} onValueChange={(v) => sim.setMode3d(v === '3d')}>
                  <SelectTrigger aria-label="Board view" className="shrink-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent align="end">
                    <SelectItem value="2d">Flat (2D)</SelectItem>
                    <SelectItem value="3d">3D</SelectItem>
                  </SelectContent>
                </Select>
              </Row>
            </div>
          )}

          {section === 'agents' &&
            (!isDesktop ? (
              <Note>Claude and other AI agents can connect to the desktop app. This is the browser version.</Note>
            ) : (
              <div className="divide-y">
                <Row
                  name="Let AI agents control Luka"
                  about="Claude and other MCP clients can read and change the blocks, upload, and work the virtual Arduino while you watch. Only programs on this computer can connect."
                >
                  <Switch
                    label="Let AI agents control Luka"
                    checked={settings?.mcpEnabled ?? false}
                    disabled={busy || !settings}
                    onChange={(on) => change(() => setMcpEnabled(on))}
                  />
                </Row>
                {settings && <McpStatus settings={settings} />}
                {settings?.mcpEnabled && settings.mcpListening && (
                  <Snippet name="Connect Claude Code" about="Run this once in a terminal." text={claudeCodeCommand(settings.mcpUrl)} />
                )}
                {settings?.mcpEnabled && settings.mcpListening && (
                  <Snippet
                    name="Connect Claude Desktop"
                    about="In Claude, open Settings, Developer, Edit Config, add this to claude_desktop_config.json, then restart Claude."
                    text={claudeDesktopConfig(settings.mcpCommand)}
                  />
                )}
              </div>
            ))}

          {section === 'about' && settings && (
            <dl className="grid grid-cols-[9rem_1fr] gap-y-1.5 py-3 select-text">
              <dt className="text-muted-foreground">Luka</dt>
              <dd>{settings.version}</dd>
              <dt className="text-muted-foreground">arduino-cli</dt>
              <dd>{cli ?? 'not found'}</dd>
            </dl>
          )}
        </div>
      </div>
    </div>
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
          Port {port} was already in use when Luka started, often by a second Luka window. Close the other one and start Luka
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
