# Compiled sketches for the simulator's tests

Each folder has a sketch and the `.hex` it compiles to for an Arduino Uno. The tests in
`../avr.test.ts` run the `.hex` on the emulated chip, so they need no compiler.

After changing a sketch, compile it again and keep the new `.hex` next to it:

```sh
arduino-cli compile --fqbn arduino:avr:uno --output-dir /tmp/out src/sim/avr/fixtures/lcd
cp /tmp/out/lcd.ino.hex src/sim/avr/fixtures/lcd/lcd.hex
```

The ones here were built with avr-gcc 7.3.0, Arduino AVR core 1.8.6, Servo 1.2.2,
LiquidCrystal 1.0.7 and IRremote 4.4.1.

`distance` uses only the core, so it was built without arduino-cli: the same avr-gcc 7.3.0
on the sketch (with `#include <Arduino.h>` put first) and the core's own sources
(`cores/arduino` and `variants/standard` of ArduinoCore-avr 1.8.6), with arduino-cli's
flags for the Uno (`-Os -flto -mmcu=atmega328p -DF_CPU=16000000L -DARDUINO_AVR_UNO`).
`arduino-cli compile` as above makes a `.hex` that behaves the same.

`wobble` is plain C rather than a sketch, compiled with avr-gcc alone:

```sh
avr-gcc -mmcu=atmega328p -Os -o /tmp/wobble.elf src/sim/avr/fixtures/wobble/wobble.c
avr-objcopy -O ihex /tmp/wobble.elf src/sim/avr/fixtures/wobble/wobble.hex
```
