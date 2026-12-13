# Diagrammatic

Program an Arduino with blocks. Diagrammatic is a desktop app for kids: snap
blocks together, see the Arduino C++ they make, and upload to the board over USB.
It works fully offline, because arduino-cli, the AVR core and the libraries are
bundled with the app.

- **Blocks or C++**: a project is written with blocks, or as Arduino C++ typed by
  hand. "New blocks project" and "New C++ project" are both in the project list.
  A C++ project has an editor in place of the blocks, with colours, completions
  for the Arduino functions (and what goes after `Serial.`, a `Servo` or a
  `LiquidCrystal`), and the compiler's mistakes underlined where they are, with
  the first one said under the code. "Open as C++" in the project list copies
  the code a blocks project makes, and its circuit, into a new C++ project to
  carry on by hand. That goes one way: C++ can't be turned back into blocks.
- **Blocks** (Google Blockly) and the **real Arduino code** they make: the
  icons down the left edge switch between them. The third icon opens the
  **Settings**.
- **Device panel** on the right: the board you're sending to (the virtual Arduino, or your USB board with its cable plugged in or not), and below it the messages it sends, with a box to send it a message (read them with the "message from computer" blocks; this works on the virtual Arduino too).
- **One Upload button**: it checks the program and puts it on the board in one
  click. The board and USB port are found when you plug in, with no list of
  boards to pick from. A genuine Uno, Mega or Leonardo says what it is over
  USB. A clone only shows its USB chip (CH340, FTDI, CP210x), the same chip on
  an Uno clone, an old Nano and some Megas, so the first upload tries those in
  turn until the board answers, and the app remembers which it was. If that
  ever fails, Settings has a board type to choose by hand. With nothing
  plugged in, Upload just checks the program.
- **Board info**: the **Board** tab under the device shows what the chosen
  board has: its chip, its memory (program, variables, EEPROM) and its pins.
  It also shows how much of the program and variable memory your program
  takes: after an upload for a real board, and kept up to date for the virtual
  Arduino (the program is compiled in the background while the tab is open).
- **Virtual Arduino**: pick "Virtual Arduino Uno" in the device menu and a 2D
  Uno with a breadboard opens next to the blocks. Build the circuit yourself
  (parts, resistors and wires) or press "Wire it for me". There is
  nothing to upload: while its power switch is on, the virtual board runs the
  blocks live and starts again whenever you change them. Under the board, the **Parts** tab has the tools and the
  parts in groups, **Controls** is where you press buttons, turn knobs and
  use the remote, and **Serial** shows what the board sends; hints explain
  wiring mistakes. The circuit is saved in the project file. The same circuit
  can be shown from above (2D, the board standing upright) or in isometric 3D;
  both can be edited. The button with axes in the corner of the board view
  switches between them. The buzzer's sound and the power switch are at the
  top right of the device panel.
  Double-click the empty desk to bring the whole board back into view.
- **C++ on the virtual Arduino** runs for real. The sketch is compiled exactly as
  for an Uno, and the machine code runs on an emulated ATmega328P
  ([avr8js](https://github.com/wokwi/avr8js)), so anything that compiles runs:
  your own classes, interrupts, timers, the bundled libraries. The parts read the
  chip's pins the way real ones do. An LED looks at its pin (and at the PWM
  timers for `analogWrite`), a servo measures its pulses, the buzzer plays at
  the rate its pin flips, the LCD decodes the HD44780 signals on whatever pins
  it is wired to, the remote sends NEC pulses to the IR receiver's pin, and
  Serial goes through the chip's UART. It starts again a moment after you stop
  typing. Blocks projects keep their own runner, which acts the blocks out one
  by one. (`src/sim/avr`; under `bun run dev` the dev server compiles with the
  arduino-cli from `bun run setup:arduino`, or the one named by `$ARDUINO_CLI`.)
- The **block list** on the left shows every category with its blocks under
  its name. Each category has an icon in the colour of its blocks; click a
  name to fold its blocks away. The search box above filters the blocks. The
  list can be dragged wider, or narrower: its blocks then shrink to fit
  (double-click its edge to go back to the usual size). Drag a block back onto
  the list to delete it.
- **Projects** save themselves: there is no Save or Open. The name at the top
  is a list of all your projects; pick one to switch to it, or make a new one,
  rename or delete the open one from the same list. They are kept as `.diagram`
  files (JSON) in one folder. Unless you pick another in Settings, that is the
  app's own: `projects` inside the app data folder
  (`~/Library/Application Support/com.dejan.diagrammatic` on macOS,
  `%APPDATA%\com.dejan.diagrammatic` on Windows).
- **Settings** (the gear under Blocks and Code) has the window to itself: the
  project list and the device panel are out of the way while it is open, and
  its sections (Projects, Board, AI agents, About) are listed down its left side.
  Projects has the projects folder, with buttons to change it, open it, or go back to
  the default (changing it shows the projects in the new folder; the ones you
  already have stay where they are); Board has the board type, for when the app can't find it; AI agents has whether they may control the
  app, with the lines to copy to connect Claude. The desktop app keeps these
  in `settings.json` in the app data folder. Light or dark is the button at
  the bottom of the left edge.
- **Examples** (under "New from an example" in the project list) for the starter kit: Blink, Traffic light, Fade an LED, Button and LED,
  Knob turns servo, LCD counter, Remote control LED, Find my remote's codes.
  An example opens with its circuit already built on the virtual Arduino, so
  it runs as it is. The circuit is part of the project and is saved with it.

## Control it from Claude (MCP)

The desktop app has an [MCP](https://modelcontextprotocol.io) server built in,
so an AI agent such as Claude can drive it while you watch: read and write the
blocks, open examples, pick the board, upload, read and send serial messages,
build the virtual Arduino's circuit, and press its buttons, turn its knobs and
look at its LEDs and screen. Everything the agent does shows up in the app.

It listens on `http://127.0.0.1:7457/mcp` (only this computer can reach it)
whenever the app is open. Set `DIAGRAMMATIC_MCP_PORT` to use another port.
"Let AI agents control Diagrammatic" in Settings turns it off: an agent that
tries is then told so. The Settings page also has both snippets below ready
to copy, with the path of your own copy of the app filled in.

**Claude Code:**

```bash
claude mcp add --transport http diagrammatic http://127.0.0.1:7457/mcp
```

**Claude Desktop** (and other clients that start a command): the app's own
program, run with `--mcp`, passes messages on to the open app, and opens the
app first if it isn't running. Add this to `claude_desktop_config.json`
(Settings → Developer → Edit Config):

```json
{
  "mcpServers": {
    "diagrammatic": {
      "command": "/Applications/Diagrammatic.app/Contents/MacOS/Diagrammatic",
      "args": ["--mcp"]
    }
  }
}
```

On macOS the program is the one file in `Diagrammatic.app/Contents/MacOS/`;
on Windows use the installed `.exe` (by default under
`%LOCALAPPDATA%\Diagrammatic\`). While developing, use
`src-tauri/target/debug/diagrammatic`.

| Tool | What it does |
| --- | --- |
| `get_project`, `get_code` | The project, its blocks (Blockly JSON) and the Arduino C++ |
| `list_blocks` | Every block type: fields, dropdown values, inputs, a JSON example, and the format |
| `set_blocks` | Replace the program with new blocks (checked first; returns the C++) |
| `new_project` | A new blocks or C++ project next to the others |
| `set_code` | Replace a C++ project's sketch (compiled first; returns the errors by line) |
| `compile` | Check the program without uploading: the compiler's errors and warnings by line |
| `open_as_cpp` | The blocks project's code as a new C++ project |
| `list_examples`, `load_example` | The starter examples |
| `list_devices`, `select_device` | The virtual Arduino or a USB board, board type and port |
| `upload` | Press Upload: run on the virtual Arduino, or compile and upload to the board |
| `stop` | Stop the virtual Arduino |
| `read_serial`, `send_serial` | What the board sends, and messages to it |
| `get_circuit`, `set_circuit`, `wire_for_me` | The virtual Arduino's breadboard |
| `get_board_state` | Pins, lit LEDs, servo angles, LCD text, sound, wiring problems |
| `press_button`, `set_sensor`, `press_remote` | Work the virtual Arduino's controls |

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
| Sound | play note, play melody (with or without an "on each note" slot), melody note number / pitch, stop sound |
| Pins | digital write/read, PWM write, analog read |
| Loops, Logic, Math, Text, Variables | the usual Blockly blocks, plus map and send to computer |

### Melodies

"play melody" plays a whole tune written as text, for example `E E E2 E E E2 E G C D E4`:

| Write | Means |
| --- | --- |
| `C D E F G A B` | a note, from middle C up (capital or small letters) |
| `R` | a rest |
| `F#`, `Bb` | sharp, flat |
| `C+`, `G-`, `C++` | an octave up, an octave down, two octaves up |
| `E2`, `E0.5`, `E/2`, `E3/2` | how many beats the note lasts (1 when left out) |

The parts of a note go in that order (`F#+2`). Notes are set apart by spaces, commas or `|`.
A number is always the length, never the octave: `C5` is a C for five beats. The tempo is in
beats a minute, and the program waits until the tune is over.

The second "play melody" block has an "on each note" slot: the blocks in it run as each note
starts (not for rests), so lights can follow the tune. In there, "melody note number" is 1 for
the first note, 2 for the second and so on, "melody note pitch" is how high the note is in Hz,
and "break out of loop" ends the tune early. The uploaded program keeps the notes in program
memory, not in the Uno's 2 KB of RAM, and the virtual Arduino plays the same notes for the same
lengths.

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
blocks and layout; uploading and the Serial Monitor need the desktop app.

```bash
bun test                       # code generator tests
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
src-tauri/src/serial.rs    serial monitor
scripts/setup-arduino.ts   fetches and installs the bundled Arduino tools
```
