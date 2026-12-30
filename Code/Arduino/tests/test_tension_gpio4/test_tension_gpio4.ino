// ===== TEST — tension au point milieu du pont diviseur, mesurée par l'ESP32 =====
// Remplace un multimètre pour vérifier le pont Uno broche 11 -> 1k -> (GPIO4) -> 2k -> GND.
//
// Montage : garder le câblage de la liaison (point milieu du pont sur GPIO4, GND communs)
//           et laisser test_liaison_uno.ino tourner sur l'Uno (au repos, sa broche 11 est à 5 V).
// Moniteur série : 115200 bauds.
//
// Attendu : ≈ 3,1 V affichés (l'ADC de l'ESP32 plafonne vers 3,1 V : 3,3 V réels s'affichent ~3,1 V).
//   ≈ 2,5 V : deux résistances égales · ≈ 1,7 V : résistances inversées · ≈ 0 V : résistance
//   en court-circuit (pattes dans la même rangée), fil hors du point milieu, ou broche 11 à 0 V.
// Pas de Wi-Fi ici : GPIO4 (ADC2) peut être lue.

const int PIN_MESURE = 4;

void setup() {
  Serial.begin(115200);
  pinMode(PIN_MESURE, INPUT);
  Serial.println();
  Serial.println("=== MESURE DE TENSION SUR GPIO4 ===");
}

void loop() {
  int mv = analogReadMilliVolts(PIN_MESURE);
  Serial.printf("GPIO4 : %.2f V  ", mv / 1000.0);
  if (mv > 2800)      Serial.println("-> OK (pont correct)");
  else if (mv > 2200) Serial.println("-> trop juste (resistances egales ?)");
  else if (mv > 1200) Serial.println("-> trop faible (resistances inversees ?)");
  else if (mv > 200)  Serial.println("-> anormal");
  else                Serial.println("-> 0 V (court-circuit, fil mal place, ou broche 11 a 0 V)");
  delay(500);
}
