// A dimmed LED, a button that lights pin 13, a knob read on A0 and a buzzer on pin 8.
void setup() {
  pinMode(13, OUTPUT);
  pinMode(2, INPUT_PULLUP);
  Serial.begin(9600);
  analogWrite(6, 64);
  tone(8, 440);
}

void loop() {
  digitalWrite(13, digitalRead(2) == LOW ? HIGH : LOW);
  Serial.println(analogRead(A0));
  delay(20);
}
