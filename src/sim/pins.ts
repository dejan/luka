/** What the block runner needs from a board. The virtual Arduino provides it. */
export interface SimPins {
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
  /** Messages typed on the computer, like Serial input on a real board. */
  serialIn?: {
    /** True once per message, like the uploaded program's serialReceived(). */
    received(): boolean;
    message(): string;
  };
  /** LED sticks (WS2812 "NeoPixels"), by the pin their DIN is on. Colours are 0xRRGGBB, LEDs counted from 0. */
  pixels?: {
    /** How many LEDs are chained on the pin (8 until told otherwise), like the library's constructor. */
    setup(pin: number, count: number): void;
    set(pin: number, index: number, color: number): void;
    fill(pin: number, color: number): void;
    /** LEDs `first` to `last` (from 0) in one color, like the uploaded program's fillLeds. */
    fillRange(pin: number, first: number, last: number, color: number): void;
    /** 0–255, like the Adafruit library's setBrightness. */
    brightness(pin: number, level: number): void;
  };
  /** An ultrasonic distance sensor (HC-SR04), by the pins its Trig and Echo are on. */
  sonar?: {
    /** The distance in cm, like the uploaded program's readDistance(); 0 when no echo comes back. */
    read(trig: number, echo: number): number;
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
