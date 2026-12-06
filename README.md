# Diagrammatic

Program an Arduino with blocks. Diagrammatic is a desktop app for kids: snap
blocks together, see the Arduino C++ they make, and upload to the board over USB.
It works fully offline, because arduino-cli, the AVR core and the libraries are
bundled with the app.

- **Blocks** on the left (Google Blockly), **real Arduino code** on the right.
- **Upload** button with board and USB port pickers. Uno, Nano, Mega and
  Leonardo boards are recognised automatically.
- **Live mode**: click any block and it runs on the Arduino right away, or
  press Run to run the whole program from the computer, with the running block
  lit up. Diagrammatic puts StandardFirmata on the board the first time (one
  click) and drives the pins over USB. Lights, pins, buttons, sensors, servo,
  wait, loops, logic, math and variables work live; the LCD, IR remote and
  sound blocks need Upload mode.
- **Simulator**: no Arduino or parts at hand? Switch to Simulator. A 3D
  Arduino Uno and breadboard (three.js) run the blocks.
  - **Build circuit**: take LEDs, resistors, a button, knob, light and
    temperature sensors, a buzzer, IR receiver, servo or LCD screen from the
    tray, push them into breadboard holes, and run wires between holes, Arduino
    pins and pads. Move, turn and remove them as you like. The circuit is
    saved with the project.
  - **The simulator follows the wiring**: an LED lights only if it goes from a
    pin to GND, a button only reads if it's wired to its pin, and so on.
    Mistakes get a hint in plain words ("the LED is the wrong way round",
    "add a 220 Ω resistor", "nothing is plugged into pin 4").
  - **Wire it for me** builds a correct circuit from the blocks, laid out the
    way the kit book does it, so it can be copied onto a real breadboard.
    Examples start with one.
  - **Play**: click the buttons and turn the knob in 3D, or use the sliders
    and the on-screen remote. Every block works here, including the LCD, sound
    and IR remote, and it runs in the browser too (`bun run dev`).
- **Serial Monitor** to read what the Arduino sends back.
- **Save and open** projects as `.diagram` files (JSON). The current project is
  also autosaved.
- **Examples** for the starter kit: Blink, Traffic light, Fade an LED, Button and LED,
  Knob turns servo, LCD counter, Remote control LED, Find my remote's codes.

## Blocks

| Category | Blocks |
| --- | --- |
| Start | when Arduino starts, forever |
| Lights | turn LED on/off, LED brightness |
| Wait | wait seconds/milliseconds, milliseconds since start |
| Buttons & Sensors | button pressed (wired to 5V or GND), knob, light sensor, TMP36 temperature |
| Servo | turn servo to angle |
| LCD Screen | write, go to column/row, clear, wiring (defaults to the kit's 12, 11, 5, 4, 3, 2) |
| IR Remote | 17-button mini remote button pressed (HX1838 / KY-022 kits: 1–9, *, 0, #, arrows, OK), 21-button kit remote button pressed, any button pressed, last remote code, button with code (any remote), receiver pin (defaults to 11) |
| Sound | play note, stop sound |
| Pins | digital write/read, PWM write, analog read |
| Loops, Logic, Math, Text, Variables | the usual Blockly blocks, plus map and send to computer |

## Stack

Tauri 2 (Rust) · React 19 · shadcn/ui · Tailwind 4 · Motion · Blockly · Bun · arduino-cli

## Develop

### macOS, step by step

```bash
# 1. One-time tools
xcode-select --install                                           # Apple's compilers (skip if already installed)
curl -fsSL https://bun.sh/install | bash                         # Bun
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh   # Rust
# open a new terminal so bun and cargo are on your PATH

# 2. Get the code
git clone https://github.com/dejan/diagrammatic.git
cd diagrammatic
bun install

# 3. Download arduino-cli, the AVR core, Servo and LiquidCrystal (~200 MB, once)
bun run setup:arduino

# 4. Run the app (hot-reloads when you edit files in src/)
bun tauri dev
```

The first `bun tauri dev` compiles the Rust side and takes a few minutes;
after that it starts in seconds. Changes in `src/` reload instantly, and changes
in `src-tauri/` rebuild and restart the app.

### Windows

Install the [Tauri prerequisites](https://tauri.app/start/prerequisites/)
(Microsoft C++ Build Tools and WebView2), [Bun](https://bun.sh) and
[Rust](https://rustup.rs), then run steps 2 to 4 above.

`bun run dev` runs only the web UI in a browser, which is handy for working on
blocks and layout; uploading, Live mode and the Serial Monitor need the desktop app, but the
Simulator works in the browser.

```bash
bun test                       # code generator, Live mode and simulator tests
bun run setup:arduino --verify # also compiles every example and every block with arduino-cli
bun tauri build                # build the installer for this OS (.dmg on macOS, .exe on Windows)
```

The Arduino toolchain is platform specific, so build each installer on its own
OS. GitHub Actions does this for Windows, Apple Silicon Macs and Intel Macs on
every push; the installers are attached to each workflow run.

## How it fits together

```
src/blockly/blocks.ts      custom block definitions
src/blockly/generator.ts   Blockly → Arduino C++
src/blockly/toolbox.ts     toolbox categories
src/blockly/examples.ts    starter projects
src/App.tsx                main screen
src/lib/backend.ts         calls into Rust (falls back gracefully in a browser)
src-tauri/src/arduino.rs   port detection, compile + upload via the arduino-cli sidecar
src/live/firmata.ts        Firmata protocol client (Live mode)
src/live/interpreter.ts    runs blocks directly against the board (Live mode and Simulator)
src/live/board.ts          what the interpreter needs from a board, real or simulated
src/sim/board.ts           the pretend Uno: pins, servo, LCD, buzzer, IR remote
src/sim/circuit.ts         the circuit the user builds: parts in holes, wires
src/sim/electrics.ts       what the circuit does: nets, LEDs, pin reads, hints
src/sim/parts.ts           works out which parts a program uses and their pins
src/sim/autowire.ts        "Wire it for me": a correct circuit for those parts
src/sim/scene.ts           the three.js scene, and building the circuit in 3D
src/sim/SimulatorPanel.tsx the Simulator tab: Play/Build, part tray, hints, remote
src-tauri/src/serial.rs    serial monitor and the Live mode USB link
scripts/setup-arduino.ts   fetches and installs the bundled Arduino tools
```
