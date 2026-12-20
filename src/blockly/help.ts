/**
 * What each block is for and how to use it, shown in a popup by "Help" on the
 * block's right-click menu. In the text, "quoted words" name another block and
 * `backticks` mark Arduino code.
 */
export type BlockHelp = {
  /** What the block says, roughly. */
  title: string;
  /** One or two sentences: what it does. */
  about: string;
  /** How to use it: tips, ranges, common mistakes. One paragraph each. */
  how?: string[];
  /** A small program that uses it, in words. */
  example?: string;
  /** The Arduino code the block turns into. */
  code?: string;
};

const MILLIS_EXAMPLE =
  'Blink an LED without stopping the rest of the program: make a variable "last blink". In "forever", ' +
  'if "milliseconds since start" − "last blink" > 500, switch the LED and set "last blink" to "milliseconds since start". ' +
  'The program keeps reading buttons and sensors the whole time, because nothing waits.';

export const BLOCK_HELP: Record<string, BlockHelp> = {
  // ── Start ───────────────────────────────────────────────────────────
  arduino_setup: {
    title: 'when Arduino starts',
    about: 'The blocks inside run once, right after the Arduino turns on or is reset, or a new program is uploaded.',
    how: [
      'Use it to get things ready: turn an LED off, put a first message on the LCD, set a variable to its starting value.',
      'There can only be one. Blocks that aren\'t inside "when Arduino starts" or "forever" are greyed out and don\'t run.',
    ],
    example: 'Put "LCD write Hello!" in here, and the screen says Hello! once when the Arduino starts.',
    code: 'void setup() {\n  // runs once\n}',
  },
  arduino_loop: {
    title: 'forever',
    about: 'The blocks inside run from top to bottom, and then again from the top, over and over, as long as the Arduino has power.',
    how: [
      'This is where most of a program goes: check buttons and sensors, then decide what lights, sounds and motors should do.',
      'It starts after "when Arduino starts" has finished. Each round is very fast, thousands a second, unless a "wait" slows it down.',
    ],
    example: 'Turn the LED on, wait 1 second, turn it off, wait 1 second. In "forever" that is a blinking light.',
    code: 'void loop() {\n  // runs again and again\n}',
  },

  // ── Lights ──────────────────────────────────────────────────────────
  led_set: {
    title: 'turn LED on pin … ON / OFF',
    about: 'Switches an LED on or off.',
    how: [
      'Pick the pin the LED\'s long leg is wired to (through a resistor of about 220 Ω). The short leg goes to GND.',
      'Pin 13 is special: it also has a tiny LED on the board itself, marked L, so it works with nothing wired at all.',
      'The LED stays the way you left it until another block changes it. To blink, add a "wait" after each change.',
    ],
    example: 'In "forever": turn LED on pin 13 ON, wait 1 second, turn LED on pin 13 OFF, wait 1 second.',
    code: 'pinMode(13, OUTPUT);     // in setup\ndigitalWrite(13, HIGH);  // ON\ndigitalWrite(13, LOW);   // OFF',
  },
  led_brightness: {
    title: 'set LED on pin … brightness … %',
    about: 'Makes an LED glow dimmer or brighter: 0% is off, 100% is fully on.',
    how: [
      'Only pins 3, 5, 6, 9, 10 and 11 can do this. They are the ones with a ~ next to the number on the board.',
      'The LED is really flickering on and off very fast (PWM). The longer it is on each time, the brighter it looks.',
      'Plug in a number, or a sensor: "map" a knob\'s 0–1023 to 0–100 and the knob dims the light.',
    ],
    example: 'Fade in: "count with i from 0 to 100 by 5" with "set LED on pin 9 brightness i %" and "wait 30 milliseconds" inside.',
    code: 'analogWrite(9, map(50, 0, 100, 0, 255));',
  },

  rgb_set: {
    title: 'RGB LED on pins R … G … B … set to …',
    about: 'Lights an RGB LED in a color. Inside it are three tiny LEDs, red, green and blue, and mixing their light makes any color.',
    how: [
      'The LED has four legs. The longest one goes to GND. The other three are red, green and blue: wire each to its own pin through a 220 Ω resistor. Seen with the longest leg second from the left, they are red, GND, green, blue.',
      'Use pins with a ~ (3, 5, 6, 9, 10, 11), so each color can be dimmed. The block says which pin is which color.',
      'Pick a color from the list, or mix your own with "color red … green … blue …", each from 0 to 255. "off" turns the LED off.',
      'This is for the kind where the legs share GND (common cathode), which is what starter kits have.',
    ],
    example: 'In "forever": set the RGB LED to red, wait 1 second, to green, wait 1 second, to blue, wait 1 second.',
    code: 'analogWrite(9, 255);   // red\nanalogWrite(10, 96);   // green\nanalogWrite(11, 0);    // blue: together, orange',
  },

  // ── Wait ────────────────────────────────────────────────────────────
  time_wait: {
    title: 'wait … seconds / milliseconds',
    about: 'Pauses the program for a while before it goes on to the next block.',
    how: [
      '1 second is 1000 milliseconds. Half a second is 0.5 seconds or 500 milliseconds.',
      'While it waits, the Arduino does nothing else: a button pressed during the wait isn\'t noticed. To time something and keep checking buttons, use "milliseconds since start" instead.',
    ],
    example: 'Turn an LED on, wait 2 seconds, turn it off: the light stays on for 2 seconds.',
    code: 'delay(1000);  // 1000 ms = 1 second',
  },
  time_millis: {
    title: 'milliseconds since start',
    about: 'A stopwatch that starts at 0 when the Arduino turns on and counts up by 1000 every second. It never stops.',
    how: [
      'Drop it into any round slot that takes a number.',
      'Its main use is timing things without "wait", which pauses everything. Save it in a variable when something happens, then check how far it has gone since: "milliseconds since start" − that variable > 1000 means one second has passed.',
      'It is also handy for showing how long the Arduino has been on, on the LCD or the computer. Divide by 1000 for seconds.',
    ],
    example: MILLIS_EXAMPLE,
    code: 'millis()\n\n// one second since lastBlink?\nif (millis() - lastBlink > 1000) { ... }',
  },

  // ── Buttons & sensors ───────────────────────────────────────────────
  button_pressed: {
    title: 'button on pin … is pressed',
    about: 'True while the button is held down, false when it isn\'t. Use it in "if" or "repeat while".',
    how: [
      'Pick how the button is wired. "Wired to 5V": one side to 5V, the other to the pin and through a 10 kΩ resistor to GND. That is how the starter kit projects do it.',
      '"Wired to GND": one side to GND, the other straight to the pin, no resistor needed. The Arduino\'s own resistor inside does the job.',
      'It is true the whole time the button is down, many times a second. To count presses, wait for the button to be let go before counting the next one.',
    ],
    example: 'In "forever": if button on pin 2 is pressed, turn LED on pin 13 ON, else turn it OFF. The LED is lit while you hold the button.',
    code: 'digitalRead(2) == HIGH  // wired to 5V\ndigitalRead(2) == LOW   // wired to GND (INPUT_PULLUP)',
  },
  sensor_read: {
    title: 'read knob / light sensor / temperature on pin …',
    about: 'Reads a sensor wired to one of the analog pins, A0 to A5.',
    how: [
      'Knob (potentiometer): outer legs to 5V and GND, middle leg to the pin. Gives 0 turned all the way one way, 1023 the other.',
      'Light sensor (photoresistor): one leg to 5V, the other to the pin and through a 10 kΩ resistor to GND. Brighter light gives a bigger number, 0 to 1023.',
      'Temperature (TMP36): flat side facing you, left leg to 5V, middle to the pin, right to GND. Gives degrees Celsius.',
      'Use "map" to turn 0–1023 into the range you need, like 0–180 for a servo.',
    ],
    example: 'In "forever": send to computer "read temperature on pin A0", wait 1 second. The Serial Monitor shows the room temperature each second.',
    code: 'analogRead(A0)  // 0 to 1023',
  },

  tilt_tilted: {
    title: 'tilt switch on pin … is tilted',
    about: 'True while the tilt switch is tipped over, false while it stands upright. Use it in "if" to notice when something is tipped, shaken or turned upside down.',
    how: [
      'Inside the little can is a metal ball. Standing up, the ball rests on both legs and joins them, like a held button. Tipped over, it rolls away and lets go.',
      'It is wired like a button. "Wired to 5V": one leg to 5V, the other to the pin and through a 10 kΩ resistor to GND. "Wired to GND": one leg to GND, the other straight to the pin.',
      'The ball bounces as it rolls, so the switch flickers for a moment when it tips. A short "wait" after it changes skips the flicker.',
      'On the virtual Arduino, click the switch to tip it over and again to stand it up, or use the Controls tab.',
    ],
    example: 'In "forever": if tilt switch on pin 2 is tilted, play note 880 Hz on pin 8 for 200 ms. Now it beeps for as long as it is knocked over.',
    code: 'digitalRead(2) == LOW   // wired to 5V\ndigitalRead(2) == HIGH  // wired to GND (INPUT_PULLUP)',
  },
  distance_read: {
    title: 'distance in cm (Trig pin … Echo pin …)',
    about: 'How far away the nearest thing in front of an ultrasonic distance sensor (HC-SR04) is, in centimetres.',
    how: [
      'The sensor works like a bat: one "eye" sends a click too high to hear, the other listens for it to bounce back. The longer the echo takes, the further away the thing is.',
      'It has four pins: VCC to 5V, GND to GND, Trig and Echo to two pins of your choice. Pick the same two pins on the block.',
      'It measures from about 2 cm to 4 m. When nothing is in range, the block gives 0.',
      'Soft things (a sweater, a curtain) and things at a slant can swallow or turn away the sound, so the number may jump. Reading a few times a second is plenty: put a short "wait" in the loop.',
      'On the virtual Arduino, set the distance with the slider in the Controls tab.',
    ],
    example: 'A parking sensor. In "forever": if distance in cm < 20, turn LED on pin 13 ON, else turn it OFF. Then wait 100 milliseconds.',
    code:
      'long readDistance(int trigPin, int echoPin) {\n  digitalWrite(trigPin, LOW);\n  delayMicroseconds(2);\n  digitalWrite(trigPin, HIGH);  // send a ping\n  delayMicroseconds(10);\n  digitalWrite(trigPin, LOW);\n' +
      '  return pulseIn(echoPin, HIGH, 30000) / 58;  // time the echo\n}\n\nreadDistance(7, 12)',
  },

  // ── Motors ──────────────────────────────────────────────────────────
  servo_write: {
    title: 'turn servo on pin … to angle … °',
    about: 'Turns a servo motor\'s arm to an angle from 0 to 180 degrees, and holds it there.',
    how: [
      'Wire the servo\'s brown or black wire to GND, red to 5V, and orange or yellow to the pin.',
      'The servo needs a moment to get there, up to about half a second for a big turn. Add a "wait" before turning it again.',
      'Numbers below 0 count as 0 and above 180 as 180.',
    ],
    example: 'In "forever": turn servo on pin 9 to angle "map read knob on pin A0 from 0–1023 to 0–180". The arm follows the knob.',
    code: '#include <Servo.h>\nServo servo_9;\nservo_9.attach(9);  // in setup\nservo_9.write(90);',
  },

  motor_spin: {
    title: 'spin motor forward / backward at speed … %',
    about: 'Spins a small DC motor, the kind that turns a fan or a wheel, forward or backward, from 0% (stopped) to 100% (full speed).',
    how: [
      'A motor needs more power than a pin can give, so it is wired through a motor driver: a chip or small board (L293D, L298N, TB6612) that switches the motor\'s power when the Arduino tells it to. Never wire a motor straight to a pin.',
      'The driver has three wires to the Arduino. EN sets the speed and goes to a pin with a ~. IN1 and IN2 set the direction. Without a "motor driver pins" block, they are pins 5, 3 and 4.',
      'The motor keeps spinning until a "spin motor" block changes it or "stop motor" stops it. Add a "wait" to say for how long.',
      'Below about 30% a real motor may only hum without turning. Give it a push or more speed.',
      'A real motor is best powered from its own batteries, wired to the driver, with the batteries\' − joined to the Arduino\'s GND.',
    ],
    example: 'In "forever": spin motor forward at speed 100 %, wait 2 seconds, stop motor, wait 1 second, spin motor backward at speed 50 %, wait 2 seconds.',
    code: 'digitalWrite(3, HIGH);  // IN1 and IN2: which way\ndigitalWrite(4, LOW);\nanalogWrite(5, map(50, 0, 100, 0, 255));  // EN: how fast',
  },
  motor_stop: {
    title: 'stop motor',
    about: 'Stops the motor.',
    how: ['The motor coasts to a stop: a fan or a wheel takes a moment to slow down.', 'To turn it the other way, there is no need to stop first: use "spin motor backward".'],
    example: 'If button on pin 2 is pressed, spin motor forward at speed 80 %, else stop motor. The fan runs while you hold the button.',
    code: 'analogWrite(5, 0);\ndigitalWrite(3, LOW);\ndigitalWrite(4, LOW);',
  },
  motor_setup: {
    title: 'motor driver pins EN … IN1 … IN2 …',
    about: 'Tells the Arduino which pins the motor driver is wired to. Only needed when they aren\'t the usual 5, 3 and 4.',
    how: [
      'Put it in "when Arduino starts". It doesn\'t do anything by itself: it tells the "spin motor" and "stop motor" blocks where to send their signals.',
      'EN (sometimes ENA, EN1 or PWMA on the board) sets the speed, so it needs a pin with a ~: 3, 5, 6, 9, 10 or 11.',
      'IN1 and IN2 (sometimes 1A and 2A, or AIN1 and AIN2) set the direction and can be any pins. If the motor turns the wrong way, swap them here, or swap the motor\'s two wires.',
    ],
    example: 'A servo already uses pin 9 and an LCD uses 5, 4, 3 and 2? Use "motor driver pins EN 6 IN1 7 IN2 8".',
    code: 'pinMode(5, OUTPUT);  // EN\npinMode(3, OUTPUT);  // IN1\npinMode(4, OUTPUT);  // IN2',
  },

  // ── Color LEDs ──────────────────────────────────────────────────────
  pixels_setup: {
    title: 'color LEDs on pin … : … LEDs in all',
    about: 'Says how many color LEDs are on the pin, for a strip, or for rings, sticks and strips chained together. Without it, the pin has 8 LEDs: one stick or ring.',
    how: [
      'Put it in "when Arduino starts", before the other color LED blocks.',
      'To chain them, wire the DOUT (data out, sometimes DO) pad of the first to the DIN pad of the next. Count every LED in the chain: two 8-LED rings make 16, and an 8-LED ring and a 30-LED strip make 38.',
      'The LEDs are numbered along the chain: 1 to 8 on the ring, then 9 to 38 on the strip.',
      'A long strip needs more power than the Arduino gives. Up to about 30 LEDs is fine at low brightness; for more, use a separate 5V supply and join its GND to the Arduino\'s GND.',
    ],
    example: '"when Arduino starts": color LEDs on pin 6: 38 LEDs in all. "forever": "count with i from 1 to 38": set LED i to blue, wait 30 milliseconds. Blue runs round the ring and on along the strip.',
    code: 'Adafruit_NeoPixel pixels_6(38, 6, NEO_GRB + NEO_KHZ800);',
  },
  pixels_set: {
    title: 'color LEDs on pin … set LED … to …',
    about: 'Lights one LED of an 8-LED stick or ring (WS2812, also called NeoPixel) in a color. Each LED can be any color, and only one pin is needed for all eight.',
    how: [
      'Wire GND to GND, 5V to 5V, and DIN (data in, sometimes just IN) to the pin. Some boards say VCC or 4-7VDC instead of 5V. A ring with a 3-wire cable is usually black GND, red 5V and the third wire DIN, but check the label on the back.',
      'The LEDs are numbered 1 to 8: on a stick from the end with the DIN pad, on a ring around the circle. Numbers outside 1 to 8 do nothing.',
      'For a strip, or a ring and a strip chained together, say how many LEDs there are with "color LEDs on pin … : … LEDs in all".',
      'An LED keeps its color until you change it. To turn one off, set it to the "off" color.',
      'Plug in a color block, or "color red green blue" to mix your own.',
    ],
    example: '"count with i from 1 to 8": set LED i to red, wait 100 milliseconds, set LED i to off. A red dot runs along the stick, or round the ring.',
    code: '#include <Adafruit_NeoPixel.h>\nAdafruit_NeoPixel pixels_6(8, 6, NEO_GRB + NEO_KHZ800);\npixels_6.begin();  // in setup\npixels_6.setPixelColor(0, 0xFF0000);  // LED 1\npixels_6.show();',
  },
  pixels_fill: {
    title: 'color LEDs on pin … set all to …',
    about: 'Lights all the LEDs on the pin in the same color: the stick or ring, or the whole chain.',
    how: ['Use the "off" color, or "color LEDs all off", to turn them all off.'],
    example: 'In "forever": set all LEDs to red, wait 1 second, set all LEDs to blue, wait 1 second. A police light!',
    code: 'pixels_6.fill(0x0000FF);\npixels_6.show();',
  },
  pixels_fill_range: {
    title: 'color LEDs on pin … set LEDs … through … to …',
    about: 'Lights a run of LEDs in one color, from the first number to the second. With rings or sticks chained on one pin, it colors one of them and leaves the others as they are.',
    how: [
      'The LEDs are counted from 1 along the chain, 8 to a ring or stick: 1 to 8 is the first ring, 9 to 16 the second, 17 to 24 the third.',
      'Say how many LEDs the pin has with "color LEDs on pin … : … LEDs in all". LEDs past the end are left alone.',
    ],
    example: 'Two rings on pin 6: "when Arduino starts": color LEDs on pin 6: 16 LEDs in all. "forever": set LEDs 1 through 8 to red, set LEDs 9 through 16 to purple.',
    code: 'fillLeds(pixels_6, 9, 16, 0x8000FF);  // LEDs 9 to 16, the second ring',
  },
  pixels_clear: {
    title: 'color LEDs on pin … all off',
    about: 'Turns off all eight LEDs of the stick or ring.',
    code: 'pixels_6.clear();\npixels_6.show();',
  },
  pixels_brightness: {
    title: 'color LEDs on pin … brightness … %',
    about: 'Sets how bright the whole stick or ring is, from 0 to 100 %. Colors set before and after are both dimmed.',
    how: [
      'These LEDs are very bright, and eight of them in white take a lot of power from the USB port. 10 to 30 % is plenty on a desk.',
      'Put it in "when Arduino starts". Turning the brightness up and down a lot makes colors less exact, because dimming rounds them off.',
    ],
    example: 'In "when Arduino starts": brightness 20 %. Then the rest of the program uses colors as usual.',
    code: 'pixels_6.setBrightness(51);  // 20 % of 255\npixels_6.show();',
  },
  pixels_color: {
    title: 'color',
    about: 'A color for the color LEDs: pick one from the list. "off" is no light at all.',
    how: ['Store a color in a variable to use it in many places, or pass it from one block to another.'],
    code: '0xFF0000  // red: red, green and blue, two hex digits each',
  },
  pixels_rgb: {
    title: 'color red … green … blue …',
    about: 'Mixes a color from red, green and blue light, each from 0 (none) to 255 (full).',
    how: [
      'Light mixes differently from paint: red and green make yellow, red and blue make purple, all three make white.',
      'Plug in a knob or a sensor (with "map" to turn 0–1023 into 0–255) to change the color by hand.',
    ],
    example: 'set all LEDs to color red "map read knob on pin A0 from 0–1023 to 0–255" green 0 blue 255. The knob fades the LEDs from blue to purple.',
    code: 'Adafruit_NeoPixel::Color(255, 128, 0)  // orange',
  },

  // ── LCD ─────────────────────────────────────────────────────────────
  lcd_print: {
    title: 'LCD write …',
    about: 'Writes text or a number on the 16×2 LCD screen, starting where the cursor is.',
    how: [
      'The cursor moves along as you write. Writing again adds to the end instead of starting over. Use "LCD go to column row" to choose where, or "LCD clear" to start fresh.',
      'Each row has room for 16 letters. Text that is longer doesn\'t wrap to the next row.',
      'A shorter number written over a longer one leaves the old digits behind (9 over 10 shows 90). Write a few spaces after it to wipe them.',
    ],
    example: '"LCD go to column 0 row 1", then "LCD write" "milliseconds since start" ÷ 1000: the bottom row counts the seconds.',
    code: 'lcd.print("Hello!");',
  },
  lcd_set_cursor: {
    title: 'LCD go to column … row …',
    about: 'Moves the cursor: the next "LCD write" starts there.',
    how: [
      'Columns are numbered 0 to 15 from the left. Rows are 0 (top) and 1 (bottom).',
      'Use it to update one part of the screen without clearing the rest, which also stops the screen from flickering.',
    ],
    example: 'Write "Score:" once in "when Arduino starts". In "forever", go to column 7 row 0 and write the score variable.',
    code: 'lcd.setCursor(0, 1);  // column 0, bottom row',
  },
  lcd_clear: {
    title: 'LCD clear',
    about: 'Wipes everything off the screen and puts the cursor back at the top left.',
    how: [
      'Clearing and writing again many times a second makes the screen flicker. Clear only when the text really changes, or overwrite with "LCD go to column row" instead.',
    ],
    code: 'lcd.clear();',
  },
  lcd_setup: {
    title: 'LCD screen pins',
    about: 'Tells the Arduino which pins the LCD screen is wired to.',
    how: [
      'You only need it if your wiring is different from the starter kit\'s: RS 12, E 11, D4 5, D5 4, D6 3, D7 2. Without this block, that wiring is used.',
      'Put it in "when Arduino starts".',
    ],
    code: '#include <LiquidCrystal.h>\nLiquidCrystal lcd(12, 11, 5, 4, 3, 2);\nlcd.begin(16, 2);  // in setup',
  },

  // ── IR remote ───────────────────────────────────────────────────────
  ir_button: {
    title: 'remote button … pressed',
    about: 'True once each time this button is pressed on the small 17-button remote (the one with 1–9, *, 0, #, arrows and OK).',
    how: [
      'It is true once per press, not the whole time the button is held, so it is good for counting or switching things on and off.',
      'The IR receiver goes on pin 11 unless an "IR receiver on pin" block says otherwise. Point the remote at it.',
      'Different remote? Try "21-button remote", or find your remote\'s codes with "any remote button pressed" and "last remote code", then use "remote button with code".',
    ],
    example: 'In "forever": if remote button OK pressed, change "count" by 1 and LCD write "count".',
    code: 'irPressed(28)  // 28 is the OK button\'s code',
  },
  ir_button_21: {
    title: '21-button remote … pressed',
    about: 'True once each time this button is pressed on the 21-button remote in many starter kits (the one with VOL, CH, EQ and play buttons).',
    how: [
      'Works like "remote button pressed": once per press, receiver on pin 11 unless "IR receiver on pin" says otherwise.',
    ],
    code: 'irPressed(12)  // 12 is button 1\'s code',
  },
  ir_code_pressed: {
    title: 'remote button with code … pressed',
    about: 'For any remote: true once each time the button with this code is pressed.',
    how: [
      'To find a button\'s code: in "forever", if "any remote button pressed", send to computer "last remote code". Open the Serial Monitor and press the button.',
    ],
    code: 'irPressed(69)',
  },
  ir_any: {
    title: 'any remote button pressed',
    about: 'True once each time any button on any remote is pressed. Then "last remote code" says which one.',
    example: 'In "forever": if any remote button pressed, send to computer "last remote code". Now every press shows its code.',
    code: 'irAnyPressed()',
  },
  ir_last_code: {
    title: 'last remote code',
    about: 'The code of the last remote button that was pressed, a number. Before any press it is −1.',
    how: ['Use it right after "any remote button pressed" to find out which button it was.'],
    code: 'irCode',
  },
  ir_setup: {
    title: 'IR receiver on pin …',
    about: 'Tells the Arduino which pin the IR receiver\'s signal leg (S) is on.',
    how: [
      'You only need it if the receiver isn\'t on pin 11. Put it in "when Arduino starts".',
      'The receiver\'s other legs go to 5V (middle) and GND (−).',
    ],
    code: '#include <IRremote.hpp>\nIrReceiver.begin(11, DISABLE_LED_FEEDBACK);  // in setup',
  },

  // ── Sound ───────────────────────────────────────────────────────────
  tone_play: {
    title: 'play note … Hz on pin … for … ms',
    about: 'Plays one note on a piezo buzzer, and waits until it has finished.',
    how: [
      'Hz is how high the note is: 262 is middle C, 440 is A. Bigger numbers are higher.',
      'Wire the buzzer\'s + leg (the longer one) to the pin and the other to GND.',
      'The program waits while the note plays, so several in a row make a tune.',
    ],
    example: 'Play 262 for 300 ms, 330 for 300 ms, 392 for 600 ms: three notes going up.',
    code: 'tone(8, 440, 500);\ndelay(500);',
  },
  tone_melody: {
    title: 'play melody … on pin … at tempo …',
    about: 'Plays a whole tune, written as note letters, on a piezo buzzer.',
    how: [
      'Notes are the letters C D E F G A B, from middle C up, and R is a rest (silence). Put spaces between them; commas and bar lines (|) work too. Small letters mean the same.',
      'After the letter, # makes a note sharp and b flat: F#, Bb.',
      'Then + moves it an octave up and - an octave down: C+, G-. More marks move it further: C++.',
      'Last comes how many beats the note lasts, 1 if left out: E2 is two beats, E0.5 or E/2 half a beat, E3/2 one and a half. A number is always a length, so C5 is a C five beats long, not a higher C.',
      'The tempo is beats a minute: 120 is a normal pace, bigger is faster. A knob can go in the tempo slot to change it while the tune plays.',
      'If part of the text isn\'t a note, the block shows a warning and that part is skipped.',
    ],
    example: 'Jingle Bells: E E E2 E E E2 E G C D E4.',
    code: '// the notes are kept in two lists, then:\nfor (...) {\n  tone(8, melodyPitch, melodyMs * 9 / 10);\n  delay(melodyMs);\n}',
  },
  tone_melody_each: {
    title: 'play melody … on each note',
    about: 'Plays a tune like "play melody", and runs the blocks inside at the start of every note.',
    how: [
      'Use it to make lights or a servo move with the music. "melody note" inside tells you which note is playing, or how high it is.',
      'Keep the blocks inside quick: a "wait" in there holds up the music.',
      '"break out of loop" inside stops the tune there.',
    ],
    example: 'Inside: if "melody note" pitch > 400, turn LED on pin 13 ON, else OFF. The light flashes on the high notes.',
  },
  melody_note: {
    title: 'melody note number / pitch',
    about: 'About the note a melody is playing right now: its number (1 for the first note) or its pitch in Hz.',
    how: ['Use it inside "play melody … on each note". Rests are skipped: they have no number.'],
    code: 'melodyNote   // number\nmelodyPitch  // pitch in Hz',
  },
  tone_stop: {
    title: 'stop sound on pin …',
    about: 'Silences the buzzer on that pin straight away.',
    code: 'noTone(8);',
  },

  // ── Pins ────────────────────────────────────────────────────────────
  pin_digital_write: {
    title: 'set digital pin … to HIGH / LOW',
    about: 'Turns a pin on (HIGH, 5 volts) or off (LOW, 0 volts).',
    how: [
      'It does the same as "turn LED on pin", for anything that is just on or off: an LED, a buzzer that beeps on its own, a relay.',
      'A pin can only give a little power (about 20 mA). Motors need a transistor or a motor driver in between.',
    ],
    code: 'pinMode(7, OUTPUT);  // in setup\ndigitalWrite(7, HIGH);',
  },
  pin_digital_read: {
    title: 'digital pin … is HIGH',
    about: 'True when the pin has 5 volts on it, false when it has 0.',
    how: [
      'For buttons, "button on pin is pressed" is easier: it knows how the button is wired.',
      'A pin wired to nothing gives random answers. Wire it to GND or 5V through a resistor so it always has a clear value.',
    ],
    code: 'digitalRead(2) == HIGH',
  },
  pin_analog_write: {
    title: 'set PWM pin … to …',
    about: 'Sends a value from 0 to 255 to a pin marked ~ (3, 5, 6, 9, 10, 11): 0 is always off, 255 always on, and in between it flickers fast.',
    how: ['For LEDs, "set LED brightness" does the same with 0–100%.'],
    code: 'analogWrite(9, 128);  // about half',
  },
  pin_analog_read: {
    title: 'read analog pin …',
    about: 'Reads the voltage on A0 to A5 as a number: 0 for 0 volts, 1023 for 5 volts.',
    how: ['For knobs, light sensors and the TMP36, "read knob / light sensor / temperature" says what to wire where.'],
    code: 'analogRead(A0)',
  },

  // ── Loops ───────────────────────────────────────────────────────────
  controls_repeat_ext: {
    title: 'repeat … times',
    about: 'Runs the blocks inside a set number of times, then goes on to the next block.',
    example: 'repeat 3 times: turn LED on, wait 0.2 seconds, turn LED off, wait 0.2 seconds. Three quick blinks.',
    code: 'for (long i = 0; i < 10; i++) {\n  ...\n}',
  },
  controls_whileUntil: {
    title: 'repeat while / until …',
    about: '"while" runs the blocks inside again and again as long as the condition is true. "until" runs them until it becomes true.',
    how: [
      'The condition is checked before each round. If nothing inside can change it, the loop never ends and the rest of the program stops.',
      'An empty "repeat until button is pressed" is a simple way to wait for a button.',
    ],
    code: 'while (digitalRead(2) == LOW) {\n  ...\n}',
  },
  controls_for: {
    title: 'count with … from … to … by …',
    about: 'Repeats the blocks inside once for each number from the first to the last, and puts that number in the variable each time.',
    how: [
      'The variable (i at first) can be used inside, from the Variables section.',
      'It counts down if the first number is bigger than the last.',
    ],
    example: 'count with i from 0 to 180 by 10: turn servo to angle i, wait 100 milliseconds. The servo sweeps across slowly.',
    code: 'for (i = 1; i <= 10; i += 1) {\n  ...\n}',
  },
  controls_flow_statements: {
    title: 'break out of / continue with next loop',
    about: '"break out" leaves the loop it is in straight away. "continue with next" skips the rest of this round and starts the next one.',
    how: ['It only works inside a "repeat" or "count with" (or "on each note", where break stops the melody).'],
    code: 'break;\ncontinue;',
  },

  // ── Logic ───────────────────────────────────────────────────────────
  controls_if: {
    title: 'if … do',
    about: 'Runs the blocks inside only when the condition is true. Otherwise it skips them.',
    how: [
      'Conditions are the six-sided blocks: comparisons like "=" and "<", "button is pressed", "and", "or", "not".',
      'Click the gear to add "else if" and "else" parts.',
    ],
    example: 'if "read light sensor" < 300, turn LED ON: a night light.',
    code: 'if (condition) {\n  ...\n}',
  },
  controls_ifelse: {
    title: 'if … do … else',
    about: 'Runs the first group of blocks when the condition is true, and the second group (else) when it is false.',
    example: 'if button is pressed, turn LED ON, else turn LED OFF.',
    code: 'if (condition) {\n  ...\n} else {\n  ...\n}',
  },
  logic_compare: {
    title: '… = … (compare)',
    about: 'Compares two numbers: true or false. Pick =, ≠, <, ≤, > or ≥.',
    how: ['Sensor numbers jitter a little, so "<" and ">" usually work better than "=" with them.'],
    example: 'if "read temperature" > 25, turn the fan on.',
    code: 'a == b   a != b   a < b   a <= b   a > b   a >= b',
  },
  logic_operation: {
    title: '… and / or …',
    about: '"and" is true only when both sides are true. "or" is true when at least one side is.',
    example: 'if button on pin 2 is pressed and button on pin 3 is pressed: both buttons at once.',
    code: 'a && b\na || b',
  },
  logic_negate: {
    title: 'not …',
    about: 'Flips true to false and false to true.',
    example: 'repeat while not button is pressed: wait until the button is pressed.',
    code: '!a',
  },
  logic_boolean: {
    title: 'true / false',
    about: 'Always true, or always false.',
    how: ['"repeat while true" repeats forever.'],
    code: 'true\nfalse',
  },

  // ── Math ────────────────────────────────────────────────────────────
  math_number: {
    title: 'number',
    about: 'A number you type in.',
    how: ['Variables only hold whole numbers, so 7 ÷ 2 gives 3, not 3.5.'],
    code: '42',
  },
  math_arithmetic: {
    title: '… + − × ÷ ^ …',
    about: 'Adds, subtracts, multiplies, divides or raises to a power.',
    how: [
      'Division throws away what is after the decimal point: 7 ÷ 2 is 3. "remainder of" gives what is left over (1).',
      'Numbers can go up to about 2 billion, either way.',
    ],
    code: 'a + b   a - b   a * b   a / b   pow(a, b)',
  },
  math_random_int: {
    title: 'random integer from … to …',
    about: 'A whole number picked by chance, anywhere from the first number to the second, both included.',
    example: 'random integer from 1 to 6: a dice. Show it on the LCD each time a button is pressed.',
    code: 'random(1, 6 + 1)',
  },
  math_modulo: {
    title: 'remainder of … ÷ …',
    about: 'What is left over after dividing: the remainder of 10 ÷ 3 is 1.',
    how: [
      'Useful for things that go round: the remainder of "count" ÷ 2 is 0, 1, 0, 1… so it can switch a light every other press.',
    ],
    code: '10 % 3',
  },
  math_map: {
    title: 'map … from … – … to … – …',
    about: 'Changes a number from one range to another, keeping it in the same place along the way.',
    how: [
      'Map 512 from 0–1023 to 0–180 gives 90: halfway along the first range is halfway along the second.',
      'Most used to turn a sensor\'s 0–1023 into what something else needs: 0–180 for a servo, 0–100 for LED brightness.',
      'Make the second range go backwards (100–0) to turn it around.',
    ],
    example: 'set LED on pin 9 brightness "map read knob on pin A0 from 0–1023 to 0–100" %: the knob dims the LED.',
    code: 'map(analogRead(A0), 0, 1023, 0, 180)',
  },

  // ── Text ────────────────────────────────────────────────────────────
  text: {
    title: 'text',
    about: 'A word, a letter or a sentence that you type in.',
    how: ['Use it in "LCD write" or "send to computer". Spaces count, so leave one where words meet.'],
    code: '"Hello!"',
  },
  text_join: {
    title: 'create text with …',
    about: 'Joins several pieces of text and numbers into one.',
    how: ['Click the gear to add more slots.'],
    example: 'create text with "Temp: ", "read temperature", " C" shows Temp: 21 C.',
    code: 'String("Temp: ") + String(t) + String(" C")',
  },
  serial_print: {
    title: 'send to computer …',
    about: 'Sends a line of text or a number to the computer, over the USB cable. It shows up in the Serial Monitor.',
    how: [
      'Great for finding out what a sensor reads, or which part of the program is running.',
      'Each send is a new line. Add a "wait" in "forever" so the lines don\'t come too fast to read.',
    ],
    example: 'In "forever": send to computer "read knob on pin A0", wait 0.2 seconds. Turn the knob and watch the numbers change.',
    code: 'Serial.begin(9600);  // in setup\nSerial.println("Hello!");',
  },
  serial_received: {
    title: 'message from computer arrived',
    about: 'True once each time a message is typed and sent in the Serial Monitor\'s message box. Then "message from computer" is what was typed.',
    example: 'In "forever": if message from computer arrived, LCD clear and LCD write "message from computer".',
    code: 'serialReceived()',
  },
  serial_message: {
    title: 'message from computer',
    about: 'The text of the last message sent from the computer, without the Enter at the end.',
    how: ['Compare it with "=" to react to commands, like on or off.'],
    code: 'serialMessage',
  },

  // ── Variables ───────────────────────────────────────────────────────
  variables_set: {
    title: 'set … to …',
    about: 'Puts a number into a variable. A variable is a named box that remembers a number until you change it.',
    how: [
      'Pick the variable from the dropdown, or choose "New variable…" to make one and type its name.',
      'Set starting values in "when Arduino starts". Every variable starts at 0.',
    ],
    example: 'set "last press" to "milliseconds since start", to remember when the button was pressed.',
    code: 'count = 0;',
  },
  variables_get: {
    title: 'variable',
    about: 'The number a variable is holding right now. Drop it into any round slot.',
    code: 'count',
  },
  math_change: {
    title: 'change … by …',
    about: 'Adds a number to a variable. Change by −1 to take one away.',
    example: 'if remote button OK pressed, change "count" by 1: counts the presses.',
    code: 'count += 1;',
  },
};

/** The help for a block, if there is any. */
export const blockHelp = (type: string): BlockHelp | undefined => BLOCK_HELP[type];

// ── Showing it ───────────────────────────────────────────────────────

/** A block's colour, so the popup can match it. */
export type HelpRequest = { type: string; colour: string };

const listeners = new Set<(request: HelpRequest) => void>();

/** Called by the block menu's "Help". */
export function showBlockHelp(request: HelpRequest) {
  for (const listener of listeners) listener(request);
}

/** For the popup: called whenever "Help" is chosen on a block. Returns a function that stops it. */
export function onBlockHelp(listener: (request: HelpRequest) => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
