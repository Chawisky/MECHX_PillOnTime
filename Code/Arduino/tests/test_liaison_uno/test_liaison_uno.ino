// ===== TEST LIAISON SÉRIE — côté Arduino Uno =====
// À utiliser avec test_liaison_esp32.ino sur l'ESP32. Pas de Wi-Fi, pas de serveur.
//
// Écran LCD :
//   ligne 1 : dernier message reçu de l'ESP32 (PING:n chaque seconde), ou « ESP: no signal »
//             -> si les PING défilent, le sens ESP32 -> Uno fonctionne
//   ligne 2 : appui sur l'encodeur = envoi de HELLO:n à l'ESP32, qui répond ECHO:HELLO:n
//             -> « Echo OK n » : le sens Uno -> ESP32 fonctionne aussi
//
// Câblage : Uno broche 10 (RX) <- ESP32 GPIO17 (TX2)
//           Uno broche 11 (TX) -> pont diviseur 1k/2k -> ESP32 GPIO4 (RX2)
//           GND Uno <-> GND ESP32   (indispensable)
//           LCD I2C : SDA A4, SCL A5 · Encodeur : bouton (SW) sur la broche 4
// Moniteur série (facultatif) : 9600 bauds.

#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <SoftwareSerial.h>

SoftwareSerial espSerial(10, 11);  // RX, TX
const long BAUD_LIAISON = 9600;    // Identique côté ESP32
const int pinSW = 4;
const unsigned long SILENCE_MAX_MS = 3000;  // plus de PING depuis 3 s : « no signal »

LiquidCrystal_I2C* lcd = NULL;

char ligne[32];
byte idx = 0;
unsigned long dernierRecu = 0;
bool signalPerdu = true;

int envoyes = 0;      // HELLO envoyés
int echosOk = 0;      // ECHO corrects reçus
bool boutonAppuye = false;
unsigned long lastButtonPress = 0;

// Écran : premier appareil trouvé sur le bus I2C (comme dans test_uno_lcd_encodeur)
void initLcd() {
  Wire.begin();
  for (byte adr = 1; adr < 127; adr++) {
    Wire.beginTransmission(adr);
    if (Wire.endTransmission() == 0) {
      lcd = new LiquidCrystal_I2C(adr, 16, 2);
      lcd->init();
      lcd->backlight();
      return;
    }
  }
  Serial.println(F("Ecran introuvable (voir test_uno_lcd_encodeur)"));
}

// Écrit un texte sur une ligne de l'écran et efface le reste de la ligne
void ecrireLigne(byte row, const char* txt) {
  if (!lcd) return;
  char buf[17];
  snprintf(buf, sizeof buf, "%-16s", txt);
  lcd->setCursor(0, row);
  lcd->print(buf);
}

void traiterLigne(const char* l) {
  Serial.print(F("ESP32 -> "));
  Serial.println(l);
  dernierRecu = millis();
  signalPerdu = false;

  if (strncmp(l, "ECHO:", 5) == 0) {
    // Réponse à notre HELLO : le message a fait l'aller-retour
    echosOk++;
    char buf[17];
    snprintf(buf, sizeof buf, "Echo OK %d/%d", echosOk, envoyes);
    ecrireLigne(1, buf);
  } else {
    char buf[17];
    snprintf(buf, sizeof buf, "ESP: %s", l);
    ecrireLigne(0, buf);
  }
}

void setup() {
  pinMode(pinSW, INPUT_PULLUP);
  Serial.begin(9600);
  espSerial.begin(BAUD_LIAISON);
  initLcd();
  Serial.println(F("=== TEST LIAISON ESP32 <-> UNO (cote Uno) ==="));
  ecrireLigne(0, "ESP: waiting...");
  ecrireLigne(1, "Push = send");
}

void loop() {
  // Réception non bloquante, ligne par ligne
  while (espSerial.available()) {
    char c = espSerial.read();
    if (c == '\r') continue;
    if (c == '\n') {
      ligne[idx] = '\0';
      if (idx > 0) traiterLigne(ligne);
      idx = 0;
    } else if (idx < sizeof(ligne) - 1) {
      ligne[idx++] = c;
    }
  }

  // Plus rien de l'ESP32 depuis un moment
  if (!signalPerdu && millis() - dernierRecu > SILENCE_MAX_MS) {
    signalPerdu = true;
    ecrireLigne(0, "ESP: no signal");
    Serial.println(F("Plus de message de l'ESP32"));
  }

  // Appui sur l'encodeur : envoi de HELLO:n
  bool appuye = digitalRead(pinSW) == LOW;
  if (appuye && !boutonAppuye && millis() - lastButtonPress > 300) {
    lastButtonPress = millis();
    envoyes++;
    espSerial.print(F("HELLO:"));
    espSerial.println(envoyes);
    Serial.print(F("Uno -> HELLO:"));
    Serial.println(envoyes);
    char buf[17];
    snprintf(buf, sizeof buf, "Sent HELLO:%d", envoyes);
    ecrireLigne(1, buf);
  }
  boutonAppuye = appuye;
}
