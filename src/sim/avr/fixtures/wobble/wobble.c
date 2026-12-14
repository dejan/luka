// A high note (C7) the way tone() plays it: timer 2 flips pin 8 in an interrupt, while timer 0
// counts milliseconds in another one, which now and then makes the flip a few cycles late.
#include <avr/io.h>
#include <avr/interrupt.h>
volatile unsigned long ms_count; volatile unsigned char frac;
ISR(TIMER0_OVF_vect) { unsigned long m = ms_count; unsigned char f = frac; m += 1; f += 3; if (f >= 125) { f -= 125; m++; } frac = f; ms_count = m; }
ISR(TIMER2_COMPA_vect) { PINB = 1; }
int main(void) {
  TCCR0A = 3; TCCR0B = 3; TIMSK0 = 1;           // fast PWM, /64, overflow interrupt (Arduino's millis)
  DDRB |= 1;
  TCCR2A = 2; TCCR2B = 3; OCR2A = 118; TIMSK2 = 2; // CTC, /32, 2093 Hz
  sei();
  volatile unsigned long x = 0;
  for (;;) { x++; }
}
