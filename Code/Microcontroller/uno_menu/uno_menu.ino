// ===== DISTRIBUTEUR — MENU (Arduino Uno + LCD 16x2 I2C + encodeur rotatif) =====
//
// L'Uno n'est qu'une interface : il affiche le menu et transmet les choix à l'ESP32 (programme
// esp32_wifi), le « cerveau », qui distribue, vérifie chaque pilule et tient le stock.
// L'Uno fonctionne donc pareil en ligne et hors ligne.
//
// Menu (tourner = choisir, appuyer = valider) :
//   Next dose    prochaine prise de l'agenda -> DROP
//   Manual drop  pilule A, B ou C -> quantité -> DROP
//   Stock        stock des 3 réservoirs, modifiable
//   Calibrate    moteur A, B ou C : avance lentement jusqu'à la chute d'une pilule, puis se place
//                juste après le trou (position de repos). Appuyer pendant la calibration l'arrête.
//   Wi-Fi        ligne 1 : réseau connecté (✓ = serveur joint) · ligne 2 : choix, * = choix actuel
//                Auto (le réseau connu qui capte le mieux) · un réseau précis · Offline (Wi-Fi éteint)
//
// Messages (une ligne de texte chacun) :
//   Uno -> ESP32 : SYNC (démarrage) · REQ:NEXT · REQ:a,b,c · STK:A,25 · CAL:A · STOP
//                  WIFI? (état, toutes les 2 s dans le menu Wi-Fi) · WIFI?k (nom du réseau k) · WIFI:k (choix)
//   ESP32 -> Uno : état, toutes les 5 s : NET:1|0 · TIME:HH:MM · NEXT:HH:MM,a,b,c|NONE · STOCK:a,b,c
//                  refus : NAK:NONE|NOTHING|QTY
//                  distribution : ACK:a,b,c · PROG:A,k,n (pilule vue) · MISS:A,k,max (rien vu, nouvel essai)
//                                 JAM:A (déblocage) · EMPTY:A · SKIP:A · DONE · ERR:...
//                  calibration : CAL:A,OK|FAIL|STOP|NOMOTOR|NOSENSOR
//                  Wi-Fi : WIFI:choix,n,état (0 = Auto, 1..n = réseau, n+1 = Offline) · WNAME:k,nom
//   Une distribution lancée depuis l'application web s'affiche aussi (ACK reçu sans demande).
//
// Écran pendant une distribution :
//   ligne 1 : progression par réservoir, ex. "A2/2✓ B0/1✗ C1/3"
//   ligne 2 : dernier événement, ex. "A✓ pill 2/3" · "A✗ retry 2/6" · "A: unjamming..." · "A✗ empty/jammed"
//
// Câblage : LCD I2C SDA -> A4, SCL -> A5 · Encodeur CLK -> 2, DT -> 3, SW -> 4
//           Liaison ESP32 : broche 10 <- GPIO17 · broche 11 -> pont 1k/2k -> GPIO4 · GND communs

#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <SoftwareSerial.h>

LiquidCrystal_I2C lcd(0x27, 16, 2);
SoftwareSerial esp(10, 11);  // RX, TX

const int PIN_CLK = 2, PIN_DT = 3, PIN_SW = 4;
const unsigned long DELAI_ESP_MS = 6000;  // distribution : sans nouvelle de l'ESP32 pendant 6 s -> erreur
const unsigned long DELAI_CAL_MS = 30000; // calibration : 1 tour lent (~18 s) au plus

// ---------- État reçu de l'ESP32 ----------
bool enLigne = false;
char heure[6] = "--:--";         // l'ESP32 tient l'heure, même hors ligne
char nextHeure[6] = "";          // heure de la prochaine prise ("" = aucune)
int nextQty[3] = {0, 0, 0};
int stock[3] = {-1, -1, -1};     // -1 = inconnu
bool infoChangee = false;        // une info affichée a changé : l'écran est à redessiner
// Wi-Fi (menu Wi-Fi) : options 0 = Auto, 1..wifiNb = réseaux de l'ESP32, wifiNb+1 = Offline, wifiNb+2 = Back
int wifiChoix = 0;               // choix actuel de l'ESP32
int wifiNb = 0;                  // nombre de réseaux connus
char wifiEtat[17] = "";          // nom du réseau connecté, "searching" ou "off"
char nomReseau[17] = "";         // nom du réseau affiché sur la ligne 2 (demandé à l'ESP32)
bool wifiRecu = false;

// ---------- Écrans ----------
enum Ecran { MENU, PROCHAINE, CHOIX_PILULE, QUANTITE, CONFIRMATION, STOCK, STOCK_MODIF, CALIBRATION, WIFI };
Ecran ecran = MENU;
int choix = 0;    // option sélectionnée
int pilule = 0;   // réservoir choisi (0 = A, 1 = B, 2 = C)
int valeur = 1;   // nombre réglé (quantité ou stock)

const char *const OPTIONS_MENU[] = {"Next dose", "Manual drop", "Stock", "Calibrate", "Wi-Fi"};
const Ecran SOUS_MENUS[] = {PROCHAINE, CHOIX_PILULE, STOCK, CALIBRATION, WIFI};  // dans le même ordre
const int NB_OPTIONS = 5;

char ligne[40];   // dernière ligne reçue de l'ESP32
byte nLigne = 0;

// Caractères dessinés pour l'écran (5 x 8 points) : ✓ et ✗
const byte COCHE = 1, CROIX = 2;
byte motifCoche[8] = {0b00000, 0b00001, 0b00011, 0b10110, 0b11100, 0b01000, 0b00000, 0b00000};
byte motifCroix[8] = {0b00000, 0b11011, 0b01110, 0b00100, 0b01110, 0b11011, 0b00000, 0b00000};

// ===================================================================
// Affichage
// ===================================================================

// Écrit une ligne entière (complétée par des espaces, coupée à 16 caractères).
// Les codes COCHE et CROIX dans le texte affichent les caractères dessinés.
void ecrireLigne(byte rangee, const char *txt) {
  lcd.setCursor(0, rangee);
  byte n = 0;
  for (; txt[n] && n < 16; n++) lcd.write((uint8_t)txt[n]);
  for (; n < 16; n++) lcd.write(' ');
}

// Prochaine prise, ex. "12:00 A1 C2"
void afficherProchaine() {
  if (!nextHeure[0]) {
    lcd.print(F("No dose today"));
    return;
  }
  lcd.print(nextHeure);
  for (int i = 0; i < 3; i++) {
    if (nextQty[i] == 0) continue;
    lcd.print(' ');
    lcd.print((char)('A' + i));
    lcd.print(nextQty[i]);
  }
}

// Deux boutons sur la 2e ligne : "> BACK     DROP"
void afficherDeuxChoix(const __FlashStringHelper *a, const __FlashStringHelper *b) {
  lcd.setCursor(0, 1);
  lcd.print(choix == 0 ? '>' : ' ');
  lcd.print(a);
  lcd.setCursor(9, 1);
  lcd.print(choix == 1 ? '>' : ' ');
  lcd.print(b);
}

// Option d'une liste A / B / C / Back sur la 2e ligne : "< Pill A >"
void afficherListe(const __FlashStringHelper *mot) {
  lcd.setCursor(0, 1);
  lcd.print(F("< "));
  if (choix == 3) lcd.print(F("Back"));
  else {
    lcd.print(mot);
    lcd.print((char)('A' + choix));
  }
  lcd.print(F(" >"));
}

// Réglage d'un nombre : "Pill A quantity:" / "      <3>"
void afficherReglage(const __FlashStringHelper *avant, const __FlashStringHelper *apres) {
  lcd.print(avant);
  lcd.print((char)('A' + pilule));
  lcd.print(apres);
  lcd.setCursor(6, 1);
  lcd.print('<');
  lcd.print(valeur);
  lcd.print('>');
}

// Menu Wi-Fi. Ligne 1 : "The Firm       ✓" · "Searching Wi-Fi" · "Wi-Fi off"
//             Ligne 2 : "< *Auto        >" (* = choix actuel)
void afficherWifi() {
  char buf[20], nom[17];
  if (strcmp(wifiEtat, "off") == 0) strcpy_P(buf, PSTR("Wi-Fi off"));
  else if (strcmp(wifiEtat, "searching") == 0) strcpy_P(buf, PSTR("Searching Wi-Fi"));
  else snprintf_P(buf, sizeof buf, PSTR("%-15.15s%c"), wifiEtat, enLigne ? COCHE : ' ');
  ecrireLigne(0, buf);
  if (choix == 0) strcpy_P(nom, PSTR("Auto"));
  else if (choix == wifiNb + 1) strcpy_P(nom, PSTR("Offline"));
  else if (choix == wifiNb + 2) strcpy_P(nom, PSTR("Back"));
  else strcpy(nom, nomReseau);
  snprintf_P(buf, sizeof buf, PSTR("<%c%-12.12s >"), choix == wifiChoix ? '*' : ' ', nom);
  ecrireLigne(1, buf);
}

void afficher() {
  lcd.clear();
  switch (ecran) {
    case MENU:
      lcd.print(heure);
      lcd.setCursor(enLigne ? 10 : 9, 0);
      lcd.print(enLigne ? F("Online") : F("Offline"));
      lcd.setCursor(0, 1);
      lcd.print(F("> "));
      lcd.print(OPTIONS_MENU[choix]);
      break;
    case PROCHAINE:
      afficherProchaine();
      afficherDeuxChoix(F("BACK"), F("DROP"));
      break;
    case CHOIX_PILULE:
      lcd.print(F("Manual drop"));
      afficherListe(F("Pill "));
      break;
    case QUANTITE:
      afficherReglage(F("Pill "), F(" quantity:"));
      break;
    case CONFIRMATION:
      lcd.print(F("Drop "));
      lcd.print(valeur);
      lcd.print(F(" pills "));
      lcd.print((char)('A' + pilule));
      lcd.print('?');
      afficherDeuxChoix(F("CANCEL"), F("DROP"));
      break;
    case STOCK:
      for (int i = 0; i < 3; i++) {
        lcd.print((char)('A' + i));
        lcd.print(':');
        if (stock[i] < 0) lcd.print('?');
        else lcd.print(stock[i]);
        lcd.print(' ');
      }
      afficherListe(F("Edit "));
      break;
    case STOCK_MODIF:
      afficherReglage(F("Stock "), F(":"));
      break;
    case CALIBRATION:
      lcd.print(F("Calibrate"));
      afficherListe(F("Motor "));
      break;
    case WIFI:
      afficherWifi();
      break;
  }
}

void aller(Ecran e, int c) {
  ecran = e;
  choix = c;
  afficher();
}

// ===================================================================
// Liaison ESP32
// ===================================================================

// Lecture non bloquante d'une ligne terminée par '\n' (dans `ligne`). Renvoie true si une ligne est complète.
bool lireLigne() {
  while (esp.available()) {
    char c = esp.read();
    if (c == '\r') continue;
    if (c != '\n') {
      if (nLigne < sizeof ligne - 1) ligne[nLigne++] = c;
      continue;
    }
    ligne[nLigne] = '\0';
    bool ok = nLigne > 0;
    nLigne = 0;
    if (ok) Serial.println(ligne);  // moniteur série : tout ce que dit l'ESP32
    return ok;
  }
  return false;
}

// État envoyé par l'ESP32 (NET, TIME, NEXT, STOCK) : le garde et met infoChangee à true
// si une valeur a changé (il est renvoyé toutes les 5 s : on ne redessine que si c'est utile).
// Renvoie false si la ligne n'est pas une info d'état.
bool lireInfo(const char *l) {
  int h, m, q[3];
  char t[17];
  bool change;
  if (strncmp(l, "NET:", 4) == 0) {
    bool v = l[4] == '1';
    change = v != enLigne;
    enLigne = v;
  } else if (strncmp(l, "TIME:", 5) == 0 && strlen(l) == 10) {
    change = strcmp(heure, l + 5) != 0;
    strcpy(heure, l + 5);
  } else if (strcmp(l, "NEXT:NONE") == 0) {
    change = nextHeure[0] != '\0';
    nextHeure[0] = '\0';
  } else if (sscanf(l, "NEXT:%d:%d,%d,%d,%d", &h, &m, &q[0], &q[1], &q[2]) == 5) {
    char t[6];
    snprintf(t, sizeof t, "%02d:%02d", h, m);
    change = strcmp(t, nextHeure) != 0 || memcmp(q, nextQty, sizeof q) != 0;
    strcpy(nextHeure, t);
    memcpy(nextQty, q, sizeof q);
  } else if (sscanf(l, "STOCK:%d,%d,%d", &q[0], &q[1], &q[2]) == 3) {
    change = memcmp(q, stock, sizeof q) != 0;
    memcpy(stock, q, sizeof q);
  } else if (strncmp(l, "WIFI:", 5) == 0 && sscanf(l + 5, "%d,%d,%16[^\n]", &h, &m, t) == 3) {
    change = h != wifiChoix || m != wifiNb || strcmp(t, wifiEtat) != 0;
    wifiChoix = h;
    wifiNb = m;
    strcpy(wifiEtat, t);
    wifiRecu = true;
  } else if (sscanf(l, "WNAME:%d,%16[^\n]", &h, t) == 2) {
    change = ecran == WIFI && h == choix;  // nom de l'option affichée (sinon : réponse trop tardive)
    if (change) strcpy(nomReseau, t);
  } else {
    return false;
  }
  if (change) infoChangee = true;
  return true;
}

// Lit l'ESP32. Renvoie true quand un message autre qu'une info d'état est arrivé (dans `ligne`).
bool lireMessage() {
  return lireLigne() && !lireInfo(ligne);
}

// Attente qui continue de lire l'ESP32 (un delay() ferait déborder la réception de l'Uno)
void pause(unsigned long ms) {
  unsigned long t0 = millis();
  while (millis() - t0 < ms) lireMessage();
}

// Message sur 2 lignes pendant 3 s (résultat, erreur ou refus)
void message(const __FlashStringHelper *titre, const __FlashStringHelper *texte) {
  lcd.clear();
  lcd.print(titre);
  lcd.setCursor(0, 1);
  lcd.print(texte);
  pause(3000);
}

// Erreur de l'ESP32 : le texte vient de la ligne reçue (en RAM)
void erreurEsp(const char *texte) {
  lcd.clear();
  lcd.print(F("  ESP32 ERROR"));
  lcd.setCursor(0, 1);
  lcd.print(texte);
  pause(3000);
}

void refus(const char *code) {
  if (strcmp(code, "NONE") == 0) message(F(" NOT POSSIBLE"), F("No dose to take"));
  else if (strcmp(code, "NOTHING") == 0) message(F(" NOT POSSIBLE"), F("Nothing to drop"));
  else message(F(" NOT POSSIBLE"), F("Bad quantity"));
}

// ===================================================================
// Distribution
// ===================================================================

int qte[3] = {0, 0, 0};  // pilules demandées (reçues dans ACK)
int liv[3] = {0, 0, 0};  // pilules vues par le capteur
char fin[3];             // 0 = en cours ou fini normalement · 'V' = vide ou bloqué · 'S' = pas de moteur

// Ligne 1 : "A2/2✓ B0/1✗ C1/3" (seulement les réservoirs demandés)
void afficherProgression() {
  char buf[32];
  byte n = 0;
  for (int i = 0; i < 3; i++) {
    if (qte[i] == 0) continue;
    if (n) buf[n++] = ' ';
    n += snprintf_P(buf + n, sizeof buf - n, PSTR("%c%d/%d"), 'A' + i, liv[i], qte[i]);
    if (fin[i]) buf[n++] = CROIX;
    else if (liv[i] >= qte[i]) buf[n++] = COCHE;
  }
  buf[n] = '\0';
  ecrireLigne(0, buf);
}

// Ligne 2 : ce que vient de dire l'ESP32. Renvoie false si la ligne n'est pas un message de progression.
bool afficherEvenement(const char *l) {
  char buf[24], r;
  int k, n;
  if (sscanf(l, "ACK:%d,%d,%d", &qte[0], &qte[1], &qte[2]) == 3) {
    memset(liv, 0, sizeof liv);
    memset(fin, 0, sizeof fin);
    strcpy_P(buf, PSTR("Dropping..."));
  } else if (sscanf(l, "PROG:%c,%d,%d", &r, &k, &n) == 3 && r >= 'A' && r <= 'C') {
    liv[r - 'A'] = k;
    snprintf_P(buf, sizeof buf, PSTR("%c%c pill %d/%d"), r, COCHE, k, n);
  } else if (sscanf(l, "MISS:%c,%d,%d", &r, &k, &n) == 3) {
    snprintf_P(buf, sizeof buf, PSTR("%c%c retry %d/%d"), r, CROIX, k, n);
  } else if (sscanf(l, "JAM:%c", &r) == 1) {
    snprintf_P(buf, sizeof buf, PSTR("%c: unjamming..."), r);
  } else if (sscanf(l, "EMPTY:%c", &r) == 1 && r >= 'A' && r <= 'C') {
    fin[r - 'A'] = 'V';
    snprintf_P(buf, sizeof buf, PSTR("%c%c empty/jammed"), r, CROIX);
  } else if (sscanf(l, "SKIP:%c", &r) == 1 && r >= 'A' && r <= 'C') {
    fin[r - 'A'] = 'S';
    snprintf_P(buf, sizeof buf, PSTR("%c: no motor"), r);
  } else {
    return false;
  }
  afficherProgression();
  ecrireLigne(1, buf);
  return true;
}

// Résumé final : la progression reste sur la ligne 1
void afficherResume() {
  char buf[24], vides[4] = "";
  for (int i = 0; i < 3; i++)
    if (fin[i] == 'V') strncat(vides, "ABC" + i, 1);
  if (vides[0]) snprintf_P(buf, sizeof buf, PSTR("DONE  Empty: %s"), vides);
  else if (liv[0] + liv[1] + liv[2] == 0) strcpy_P(buf, PSTR("Nothing dropped"));
  else strcpy_P(buf, PSTR("DONE! Take pills"));
  afficherProgression();
  ecrireLigne(1, buf);
  pause(4000);
}

// Envoie la demande puis suit la progression sur l'écran.
// demande = NULL : distribution lancée depuis l'application web (son ACK est déjà dans `ligne`).
void distribuer(const char *demande) {
  lcd.clear();
  if (demande) {
    esp.println(demande);
    lcd.print(F(" DISPENSING ..."));
    lcd.setCursor(0, 1);
    lcd.print(F(" Please wait..."));
  } else {
    afficherEvenement(ligne);
  }

  bool ack = (demande == NULL);
  unsigned long dernier = millis();
  while (millis() - dernier < DELAI_ESP_MS) {
    // Les infos d'état (toutes les 5 s) ne relancent pas le délai : seuls les messages
    // de distribution prouvent que l'ESP32 travaille
    if (!lireMessage()) continue;
    dernier = millis();
    if (afficherEvenement(ligne)) {
      if (strncmp(ligne, "ACK:", 4) == 0) ack = true;
    } else if (strcmp(ligne, "DONE") == 0) {
      afficherResume();
      return aller(MENU, 0);
    } else if (strncmp(ligne, "NAK:", 4) == 0) {
      refus(ligne + 4);
      return aller(MENU, 0);
    } else if (strncmp(ligne, "ERR", 3) == 0) {
      erreurEsp(ligne);
      return aller(MENU, 0);
    }
  }
  erreurEsp(ack ? "  Timeout" : "  No response");
  aller(MENU, 0);
}

// ===================================================================
// Calibration
// ===================================================================

// L'ESP32 avance lentement le moteur i jusqu'à la chute d'une pilule. Un appui sur le bouton envoie STOP.
void calibrer(int i) {
  char demande[8];
  snprintf_P(demande, sizeof demande, PSTR("CAL:%c"), 'A' + i);
  esp.println(demande);
  lcd.clear();
  lcd.print(F("Calibrating "));
  lcd.print((char)('A' + i));
  lcd.setCursor(0, 1);
  lcd.print(F("Press to stop"));

  bool relache = false, arret = false;
  unsigned long t0 = millis();
  while (millis() - t0 < DELAI_CAL_MS) {
    if (lireMessage() && strncmp(ligne, "CAL:", 4) == 0) {
      const char *r = ligne + 6;  // "CAL:A,OK" -> "OK"
      if (strcmp(r, "OK") == 0) message(F("  CALIBRATED"), F(" Remove the pill"));
      else if (strcmp(r, "FAIL") == 0) message(F(" NO PILL SEEN"), F("Check reservoir"));
      else if (strcmp(r, "STOP") == 0) message(F("   STOPPED"), F(""));
      else if (strcmp(r, "NOMOTOR") == 0) message(F(" NOT POSSIBLE"), F("No motor"));
      else message(F(" NOT POSSIBLE"), F("No sensor"));
      return aller(CALIBRATION, i);
    }
    // Bouton : il faut d'abord relâcher l'appui qui a lancé la calibration
    bool bas = digitalRead(PIN_SW) == LOW;
    if (!bas && millis() - t0 > 300) relache = true;
    else if (bas && relache && !arret) {
      arret = true;
      esp.println(F("STOP"));
      ecrireLigne(1, "Stopping...");
    }
  }
  erreurEsp("  No response");
  aller(CALIBRATION, i);
}

// ===================================================================
// Wi-Fi
// ===================================================================

// Demande le nom du réseau affiché (l'Uno ne garde pas toute la liste : peu de mémoire)
void demanderNomReseau() {
  if (choix < 1 || choix > wifiNb) return;
  char demande[10];
  snprintf_P(demande, sizeof demande, PSTR("WIFI?%d"), choix);
  esp.println(demande);
  strcpy_P(nomReseau, PSTR("..."));
}

void ouvrirWifi() {
  wifiRecu = false;
  esp.println(F("WIFI?"));
  unsigned long t0 = millis();
  while (!wifiRecu && millis() - t0 < 1000) lireMessage();
  if (!wifiRecu) {
    erreurEsp("  No response");
    return aller(MENU, 4);
  }
  ecran = WIFI;
  choix = wifiChoix;
  demanderNomReseau();
  afficher();
}

// ===================================================================
// Encodeur
// ===================================================================

int nbChoix() {
  switch (ecran) {
    case MENU: return NB_OPTIONS;
    case PROCHAINE:
    case CONFIRMATION: return 2;    // 2 boutons
    case WIFI: return wifiNb + 3;   // Auto, réseaux, Offline, Back
    default: return 4;              // A, B, C, Back
  }
}

void tourner(int sens) {
  if (ecran == QUANTITE) valeur = constrain(valeur + sens, 1, 10);
  else if (ecran == STOCK_MODIF) valeur = constrain(valeur + sens, 0, 99);
  else {
    int n = nbChoix();
    choix = (choix + sens + n) % n;
    if (ecran == WIFI) demanderNomReseau();
  }
  afficher();
}

void appuyer() {
  char demande[20];
  int q[3] = {0, 0, 0};
  switch (ecran) {
    case MENU:
      if (SOUS_MENUS[choix] == WIFI) ouvrirWifi();
      else aller(SOUS_MENUS[choix], 0);
      break;
    case PROCHAINE:
      if (choix == 1) distribuer("REQ:NEXT");  // l'ESP32 connaît les quantités
      else aller(MENU, 0);
      break;
    case CHOIX_PILULE:
      if (choix == 3) aller(MENU, 1);
      else {
        pilule = choix;
        valeur = 1;
        aller(QUANTITE, 0);
      }
      break;
    case QUANTITE:
      aller(CONFIRMATION, 0);
      break;
    case CONFIRMATION:
      if (choix == 0) return aller(MENU, 1);
      q[pilule] = valeur;
      snprintf(demande, sizeof demande, "REQ:%d,%d,%d", q[0], q[1], q[2]);
      distribuer(demande);
      break;
    case STOCK:
      if (choix == 3) aller(MENU, 2);
      else {
        pilule = choix;
        valeur = max(stock[pilule], 0);
        aller(STOCK_MODIF, 0);
      }
      break;
    case STOCK_MODIF:
      snprintf(demande, sizeof demande, "STK:%c,%d", 'A' + pilule, valeur);
      esp.println(demande);
      stock[pilule] = valeur;  // affiché tout de suite, confirmé ensuite par STOCK
      aller(STOCK, pilule);
      break;
    case CALIBRATION:
      if (choix == 3) aller(MENU, 3);
      else calibrer(choix);
      break;
    case WIFI:
      if (choix == wifiNb + 2) aller(MENU, 4);
      else {
        snprintf_P(demande, sizeof demande, PSTR("WIFI:%d"), choix);
        esp.println(demande);  // l'ESP32 répond WIFI:… : l'astérisque passe sur ce choix
      }
      break;
  }
}

// ===================================================================

void setup() {
  pinMode(PIN_CLK, INPUT_PULLUP);
  pinMode(PIN_DT, INPUT_PULLUP);
  pinMode(PIN_SW, INPUT_PULLUP);
  Serial.begin(9600);  // moniteur série : messages reçus de l'ESP32
  esp.begin(9600);     // même débit que l'ESP32
  lcd.init();
  lcd.backlight();
  lcd.createChar(COCHE, motifCoche);
  lcd.createChar(CROIX, motifCroix);
  afficher();
  esp.println(F("SYNC"));  // demande l'état tout de suite (sinon : au plus 5 s d'attente)
}

void loop() {
  // Messages de l'ESP32 : une distribution lancée depuis l'app commence par ACK
  if (lireMessage() && strncmp(ligne, "ACK:", 4) == 0) distribuer(NULL);
  if (infoChangee) {
    infoChangee = false;
    if (ecran == MENU || ecran == PROCHAINE || ecran == STOCK || ecran == WIFI) afficher();
  }

  // Menu Wi-Fi : état redemandé toutes les 2 s (recherche, connexion, serveur)
  static unsigned long dernierWifi = 0;
  if (ecran == WIFI && millis() - dernierWifi >= 2000) {
    dernierWifi = millis();
    esp.println(F("WIFI?"));
  }

  // Rotation : front descendant de CLK, sens donné par DT
  static int dernierCLK = HIGH;
  int clk = digitalRead(PIN_CLK);
  if (clk != dernierCLK && clk == LOW) tourner(digitalRead(PIN_DT) != clk ? 1 : -1);
  dernierCLK = clk;

  // Bouton : une action par appui (il faut relâcher entre deux), anti-rebond 300 ms
  static bool enfonce = false;
  static unsigned long dernierAppui = 0;
  bool bas = digitalRead(PIN_SW) == LOW;
  if (bas && !enfonce && millis() - dernierAppui > 300) {
    dernierAppui = millis();
    appuyer();
  }
  enfonce = bas;
}
