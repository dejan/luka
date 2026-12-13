#include <IRremote.hpp>

void setup() {
  Serial.begin(9600);
  IrReceiver.begin(11, DISABLE_LED_FEEDBACK);
}

void loop() {
  if (IrReceiver.decode()) {
    Serial.print("code ");
    Serial.println(IrReceiver.decodedIRData.command);
    IrReceiver.resume();
  }
}
