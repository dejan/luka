// Blinks the L LED and echoes what it is sent.
void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.begin(9600);
  Serial.println("Hello from C++");
}

void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(100);
  digitalWrite(LED_BUILTIN, LOW);
  delay(100);
  if (Serial.available()) {
    String line = Serial.readStringUntil('\n');
    Serial.print("You said: ");
    Serial.println(line);
  }
}
