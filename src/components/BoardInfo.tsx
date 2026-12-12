import { boardSpec, type MemoryUse, type Used } from '@/lib/boards';
import { cn } from '@/lib/utils';

type Props = {
  name: string;
  fqbn: string;
  /** What the program takes: the last upload to a real board, the program on screen for the virtual one. */
  usage?: MemoryUse | null;
  /** A line under the memory, saying where its numbers come from. */
  note?: string;
};

const bytes = (n: number) => `${n.toLocaleString('en-US')} bytes`;

/** The Board tab: what the chosen Arduino has, and how much of it the program takes. */
export function BoardInfo({ name, fqbn, usage, note }: Props) {
  const spec = boardSpec(fqbn);
  if (!spec) return null;
  return (
    <div className="space-y-4 p-3 text-xs">
      <div>
        <div className="text-[13px] font-medium">{name}</div>
        <div className="mt-0.5 text-muted-foreground">
          {spec.chip} chip · {spec.mhz} MHz · {spec.volts} V
        </div>
      </div>
      <Section name="Memory">
        <Memory name="Program" term="flash" size={spec.program} used={usage?.program} />
        <Memory name="Variables" term="RAM" size={spec.variables} used={usage?.variables} />
        <Memory name="Storage" term="EEPROM" size={spec.eeprom} />
      </Section>
      {note && (
        <p className="-mt-2 text-muted-foreground" role="status">
          {note}
        </p>
      )}
      <Section name="Pins">
        <Fact name="Digital">
          <span>
            {spec.digital.count} <Dim>· {spec.digital.range}</Dim>
          </span>
        </Fact>
        <Fact name="PWM (~)">
          <span>
            {spec.pwm.count} <Dim>· {spec.pwm.pins}</Dim>
          </span>
        </Fact>
        <Fact name="Analog in">
          <span>
            {spec.analog.count} <Dim>· {spec.analog.range}</Dim>
          </span>
        </Fact>
        <Fact name="Built-in LED">pin {spec.led}</Fact>
      </Section>
    </div>
  );
}

function Section({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-1 text-[11px] leading-none font-medium text-muted-foreground">{name}</h3>
      <dl className="grid grid-cols-[9rem_1fr] [&>*]:border-b [&>*]:py-2 [&>*:nth-last-child(-n+2)]:border-b-0">{children}</dl>
    </section>
  );
}

function Fact({ name, term, children }: { name: string; term?: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="flex items-center gap-1.5 pr-4 font-medium whitespace-nowrap">
        {name}
        {term && <span className="font-normal text-muted-foreground">{term}</span>}
      </dt>
      <dd className="flex min-w-0 items-center gap-3">{children}</dd>
    </>
  );
}

const Dim = ({ children }: { children: React.ReactNode }) => <span className="text-muted-foreground">{children}</span>;

/** One kind of memory: how big it is and, once a program has been compiled, how full. */
function Memory({ name, term, size, used }: { name: string; term: string; size: number; used?: Used }) {
  if (!used) {
    return (
      <Fact name={name} term={term}>
        {bytes(size)}
      </Fact>
    );
  }
  const share = Math.min(1, used.used / used.max);
  return (
    <Fact name={name} term={term}>
      <div
        role="meter"
        aria-label={`${name} memory used`}
        aria-valuemin={0}
        aria-valuemax={used.max}
        aria-valuenow={used.used}
        className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-foreground/10"
      >
        <div
          className={cn('h-full rounded-full', share > 0.9 ? 'bg-destructive' : share > 0.75 ? 'bg-amber-500' : 'bg-foreground')}
          // a sliver even for a tiny program, so the bar reads as a bar
          style={{ width: `${Math.max(share * 100, 1.5)}%` }}
        />
      </div>
      <span className="shrink-0 whitespace-nowrap">
        {used.used.toLocaleString('en-US')} <Dim>of {bytes(used.max)}</Dim>
      </span>
    </Fact>
  );
}
