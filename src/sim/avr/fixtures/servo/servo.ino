#include <Servo.h>

Servo arm;

void setup() {
  arm.attach(9);
  arm.write(45);
}

void loop() {
  delay(1000);
  arm.write(135);
}
