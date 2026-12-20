// The code the "distance in cm" block makes: ping on Trig (pin 7), time the echo
// on Echo (pin 12), and send what it measures to the computer.
long readDistance(int trigPin, int echoPin) {
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);
  return pulseIn(echoPin, HIGH, 30000) / 58;
}

void setup() {
  pinMode(7, OUTPUT);
  pinMode(12, INPUT);
  Serial.begin(9600);
}

void loop() {
  Serial.println(readDistance(7, 12));
  delay(60);
}
