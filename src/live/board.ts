/**
 * What the Live runner needs from a board. A real Arduino running Firmata
 * (Live mode) and the 3D simulator both provide it.
 */
export interface LiveBoard {
  /** Converts "A0" or "13" to a digital pin number. */
  pinNumber(pin: string | number): number;
  digitalWrite(pin: number, high: boolean): Promise<void>;
  analogWrite(pin: number, value: number): Promise<void>;
  servoWrite(pin: number, angle: number): Promise<void>;
  digitalRead(pin: number, pullup?: boolean): Promise<boolean>;
  analogRead(pin: number): Promise<number>;

  /** Parts only the simulator can drive from the computer. */
  lcd?: {
    setup(pins: { RS: number; EN: number; D4: number; D5: number; D6: number; D7: number }): void;
    print(text: string): void;
    setCursor(col: number, row: number): void;
    clear(): void;
  };
  sound?: {
    play(pin: number, hz: number, ms: number): void;
    stop(pin: number): void;
  };
  ir?: {
    setup(pin: number): void;
    /** True once per press, like the uploaded program's irAnyPressed(). */
    anyPressed(): boolean;
    /** True once per press of this button, like irPressed(code). */
    pressed(code: number): boolean;
    lastCode(): number;
  };
}
