import { onSerialBytes, serialClose, serialOpenBinary, serialWriteBytes } from '@/lib/backend';
import { Firmata } from './firmata';

/** StandardFirmata talks at this speed. */
const FIRMATA_BAUD = 57600;

/** Thrown when the board doesn't answer, which usually means Firmata isn't on it yet. */
export class NeedsFirmata extends Error {}

export class LiveSession {
  private constructor(
    readonly firmata: Firmata,
    private unlisten: () => void,
  ) {}

  static async connect(port: string, fqbn: string): Promise<LiveSession> {
    const firmata = new Firmata({ write: (bytes) => serialWriteBytes(bytes) }, fqbn);
    const unlisten = await onSerialBytes((bytes) => firmata.receive(bytes));
    try {
      await serialOpenBinary(port, FIRMATA_BAUD);
      // Opening the port restarts an Uno, which then takes ~2 s to boot.
      await firmata.ready(5000);
      return new LiveSession(firmata, unlisten);
    } catch (e) {
      unlisten();
      await serialClose().catch(() => {});
      if (e instanceof Error && e.message.startsWith('No answer')) throw new NeedsFirmata(e.message);
      throw e;
    }
  }

  /** Puts every pin back to its starting state (LEDs off, servos released). */
  async resetPins() {
    await this.firmata.reset().catch(() => {});
  }

  async disconnect() {
    await this.resetPins();
    this.unlisten();
    await serialClose().catch(() => {});
  }
}
