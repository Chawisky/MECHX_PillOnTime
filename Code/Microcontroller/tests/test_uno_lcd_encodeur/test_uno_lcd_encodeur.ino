// ===== TEST — Arduino Uno + écran LCD 16x2 (I2C) + encodeur rotatif =====
//
// Programme de test autonome (pas besoin de l'ESP32 ni du serveur).
// Ouvre le moniteur série à 9600 bauds pour suivre le test.
//
//  1. Arduino : la LED intégrée (broche 13) clignote lentement = le programme tourne.
//  2. Écran   : recherche automatique de l'adresse I2C (souvent 0x27 ou 0x3F), puis affichage.
//               Écran introuvable : la LED clignote vite et le moniteur série l'indique.
//  3. Encodeur: chaque cran fait varier « Pos », chaque appui augmente « Btn ».
//               Même lecture que dans uno_menu.ino : si ça marche ici, ça marchera dans le menu.
//
// Câblage :
//   LCD (module I2C) : SDA -> A4, SCL -> A5, VCC -> 5V, GND -> GND
//   Encodeur         : CLK / Out A -> 2, DT / Out B -> 3, SW -> 4, GND -> GND
//                      (+ -> 5V seulement pour un module KY-040 ; encodeur nu : pas de 5V)

#include <Wire.h>
#include <LiquidCrystal_I2C.h>

const int pinCLK = 2;
const int pinDT  = 3;
const int pinSW  = 4;
const int LED_PIN = 13;

LiquidCrystal_I2C* lcd = NULL;  // créé une fois l'adresse trouvée
byte adresseLcd = 0;

long position = 0;        // crans comptés (+1 dans un sens, -1 dans l'autre)
int appuis = 0;           // appuis sur le bouton
int lastCLKState;
bool boutonAppuye = false;
unsigned long lastButtonPress = 0;
unsigned long dernierClignotement = 0;

// ---------- Étape 2 : recherche de l'écran sur le bus I2C ----------
byte chercherLcd() {
  Serial.println(F("Recherche des appareils I2C..."));
  byte trouve = 0;
  for (byte adr = 1; adr < 127; adr++) {
    Wire.beginTransmission(adr);
    if (Wire.endTransmission() == 0) {
      Serial.print(F("  appareil trouve a l'adresse 0x"));
      if (adr < 16) Serial.print('0');
      Serial.println(adr, HEX);
      if (trouve == 0) trouve = adr;  // on prend le premier
    }
  }
  return trouve;
}

// Réaffiche les compteurs sur la 2e ligne
void afficherCompteurs(const char* sens) {
  if (!lcd) return;
  lcd->setCursor(0, 1);
  lcd->print(F("Pos:"));
  lcd->print(position);
  lcd->print(' ');
  lcd->print(sens);
  lcd->print(F(" Btn:"));
  lcd->print(appuis);
  lcd->print(F("    "));  // efface la fin de ligne
}

void setup() {
  pinMode(LED_PIN, OUTPUT);
  pinMode(pinCLK, INPUT_PULLUP);
  pinMode(pinDT, INPUT_PULLUP);
  pinMode(pinSW, INPUT_PULLUP);

  Serial.begin(9600);
  Serial.println();
  Serial.println(F("=== TEST UNO + LCD + ENCODEUR ==="));
  Serial.println(F("1. Arduino OK (ce message s'affiche, la LED 13 clignote)"));

  Wire.begin();
  adresseLcd = chercherLcd();
  if (adresseLcd == 0) {
    Serial.println(F("2. ECRAN INTROUVABLE : verifie SDA -> A4, SCL -> A5, VCC -> 5V, GND"));
  } else {
    lcd = new LiquidCrystal_I2C(adresseLcd, 16, 2);
    lcd->init();
    lcd->backlight();
    lcd->setCursor(0, 0);
    lcd->print(F("Test LCD 0x"));
    lcd->print(adresseLcd, HEX);
    lcd->print(F(" OK"));
    afficherCompteurs(" ");
    Serial.print(F("2. Ecran initialise a l'adresse 0x"));
    Serial.println(adresseLcd, HEX);
    Serial.println(F("   Retroeclairage allume mais pas de texte ? Tourne le potentiometre bleu au dos (contraste)."));
  }

  // État de départ des broches de l'encodeur (au repos : 1 = HIGH grâce au pull-up)
  lastCLKState = digitalRead(pinCLK);
  Serial.print(F("3. Encodeur au repos : CLK="));
  Serial.print(digitalRead(pinCLK));
  Serial.print(F(" DT="));
  Serial.print(digitalRead(pinDT));
  Serial.print(F(" SW="));
  Serial.print(digitalRead(pinSW));
  Serial.println(F("  (SW doit valoir 1 quand le bouton est relache)"));
  Serial.println(F("   Tourne l'encodeur et appuie dessus..."));
}

void loop() {
  // LED : lente si tout va bien, rapide si l'écran est introuvable
  unsigned long periode = adresseLcd ? 500 : 100;
  if (millis() - dernierClignotement > periode) {
    dernierClignotement = millis();
    digitalWrite(LED_PIN, !digitalRead(LED_PIN));
  }

  // Rotation : même méthode que uno_menu.ino (front descendant de CLK, sens donné par DT)
  int currentCLKState = digitalRead(pinCLK);
  if (currentCLKState != lastCLKState && currentCLKState == LOW) {
    bool horaire = digitalRead(pinDT) != currentCLKState;
    position += horaire ? 1 : -1;
    Serial.print(F("Cran "));
    Serial.print(horaire ? F("+ (sens horaire)") : F("- (sens anti-horaire)"));
    Serial.print(F("  Pos = "));
    Serial.println(position);
    afficherCompteurs(horaire ? ">" : "<");
  }
  lastCLKState = currentCLKState;

  // Bouton : un appui compté au moment où on enfonce (anti-rebond 300 ms, comme le menu)
  bool appuye = digitalRead(pinSW) == LOW;
  if (appuye && !boutonAppuye && millis() - lastButtonPress > 300) {
    lastButtonPress = millis();
    appuis++;
    Serial.print(F("Bouton appuye  Btn = "));
    Serial.println(appuis);
    afficherCompteurs(" ");
  }
  boutonAppuye = appuye;
}
