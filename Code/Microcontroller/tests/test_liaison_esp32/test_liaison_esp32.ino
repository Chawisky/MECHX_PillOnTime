// ===== TEST LIAISON SÉRIE — côté ESP32 =====
// À utiliser avec test_liaison_uno.ino sur l'Arduino Uno. Pas de Wi-Fi, pas de serveur.
//
//   ESP32 -> Uno : PING:n toutes les secondes        (teste le fil GPIO17 -> Uno broche 10)
//   Uno -> ESP32 : HELLO:n à chaque appui encodeur   (teste le fil Uno broche 11 -> pont -> GPIO4)
//   ESP32 -> Uno : ECHO:<ligne reçue>                (réponse : l'Uno affiche « Echo OK »)
//
// Câblage : ESP32 GPIO17 (TX2) -> Uno broche 10
//           Uno broche 11 -> pont diviseur 1k/2k -> ESP32 GPIO4 (RX2)
//           GND ESP32 <-> GND Uno   (indispensable)
// Moniteur série (facultatif) : 115200 bauds.
//
// Test de la réception seule (sans l'Uno) : relier GPIO17 directement à GPIO4 avec un fil.
// L'ESP32 reçoit alors ses propres PING : « <- Uno : PING:n » doit s'afficher.
// LED intégrée (GPIO2) : flash à chaque ligne reçue de l'Uno.

const int RXD2 = 16;   // GPIO16 ne recevait rien sur notre carte : réception sur GPIO4
const int TXD2 = 17;
const long BAUD_LIAISON = 9600;  // Identique côté Uno
const int LED_PIN = 2;

unsigned long n = 0;
unsigned long dernierPing = 0;
unsigned long ledOff = 0;

char ligne[40];
int idx = 0;

void setup() {
  pinMode(LED_PIN, OUTPUT);
  Serial.begin(115200);
  Serial2.begin(BAUD_LIAISON, SERIAL_8N1, RXD2, TXD2);
  Serial.println();
  Serial.println("=== TEST LIAISON ESP32 <-> UNO (cote ESP32) ===");
  Serial.println("Envoi de PING chaque seconde ; appuie sur l'encodeur de l'Uno pour envoyer HELLO");
}

void loop() {
  // PING toutes les secondes
  if (millis() - dernierPing >= 1000) {
    dernierPing = millis();
    n++;
    Serial2.print("PING:");
    Serial2.println(n);
    Serial.printf("-> Uno : PING:%lu\n", n);
  }

  // Lignes reçues de l'Uno : affichage + réponse ECHO
  while (Serial2.available()) {
    char c = Serial2.read();
    if (c == '\r') continue;
    if (c == '\n') {
      ligne[idx] = '\0';
      if (idx > 0) {
        Serial.printf("<- Uno : %s\n", ligne);
        // Pas de réponse à un ECHO (évite une boucle sans fin lors du test GPIO17 -> GPIO4)
        if (strncmp(ligne, "ECHO:", 5) != 0) {
          Serial2.print("ECHO:");
          Serial2.println(ligne);
        }
        digitalWrite(LED_PIN, HIGH);
        ledOff = millis() + 150;
      }
      idx = 0;
    } else if (idx < (int)sizeof(ligne) - 1) {
      ligne[idx++] = c;
    }
  }

  if (ledOff && millis() > ledOff) {
    digitalWrite(LED_PIN, LOW);
    ledOff = 0;
  }
}
