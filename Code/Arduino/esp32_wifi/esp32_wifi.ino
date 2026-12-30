// ===== DISTRIBUTEUR — ESP32 : le « cerveau » =====
//
// L'ESP32 fait tout ce qui touche à la distribution, avec ou sans serveur :
//   - fait tomber les pilules (moteurs pas à pas) et vérifie chacune (capteur IR de la rampe) ;
//   - recommence quand rien ne tombe, débloque le réservoir, abandonne s'il est vide ;
//   - tient le stock (gardé en mémoire flash : il survit à une coupure de courant) ;
//   - répond au boîtier (Uno + LCD) : prochaine prise, distribution manuelle, stock.
// Le serveur garde l'agenda (il envoie l'heure et la prochaine prise) et l'historique.
// Messages texte d'une ligne (voir shared/src/protocol.js).
//
// SERVEUR (WebSocket /ws/device?token=..., quand il est joignable)
//   reçoit  : CMD:a,b,c (distribution demandée dans l'app), TIME, NEXT, STK:A,n (recharge faite dans l'app)
//   envoie  : READY, STOCK:a,b,c (à la connexion et à chaque changement),
//             START:a,b,c[,clé] (distribution lancée sur le boîtier), puis la progression :
//             ACK, PROG, MISS, JAM, EMPTY, SKIP, DONE / ERR
//             OFF:a,b,c,s[,clé] : distributions faites hors ligne, envoyées à la reconnexion
// UNO (liaison série)
//   reçoit  : NET, TIME, NEXT, STOCK (état, toutes les 5 s), la progression, NAK:CODE (refus)
//   envoie  : SYNC, REQ:NEXT, REQ:a,b,c, STK:A,n, CAL:A (calibration), STOP (arrêt de la calibration)
//             WIFI? (état Wi-Fi) · WIFI?k (nom du réseau k) · WIFI:k (choix : 0 Auto, 1..n réseau, n+1 hors ligne)
//   Wi-Fi   -> répond WIFI:choix,n,état (état : nom du réseau, searching ou off) · WNAME:k,nom
//   calibration -> répond CAL:A,OK · CAL:A,FAIL (aucune pilule en un tour) · CAL:A,STOP · CAL:A,NOMOTOR · CAL:A,NOSENSOR
//
// Vérification des pilules : après chaque rotation, le capteur doit voir passer une pilule.
//   Sinon MISS:A,k,max et nouvel essai (max = 3 essais, 6 si le stock est sous 3 : il reste peut-être
//   une pilule coincée). Après max essais ratés : JAM:A, déblocage (recul de 60° + secousse)
//   et un essai normal. Toujours rien : un dernier essai de 60° « en mode calibration » (très lent, recale
//   le disque dès que la pilule tombe). Toujours rien : EMPTY:A, on passe au réservoir suivant.
//
// Calibration (menu Calibrate de l'Uno) : position de repos = partie tournante un peu après le trou.
//   Le moteur avance très lentement, pas à pas, jusqu'à ce que le capteur voie tomber une pilule,
//   puis avance encore de `decalageDeg` (réglable pour chaque moteur) et s'arrête. Utile après un blocage.
//   Attention : si un capteur est mal réglé, chaque essai « raté » peut en réalité faire tomber une pilule.
//
// Câblage : Uno broche 10 <- GPIO17 (TX) · Uno broche 11 -> pont 1k/2k -> GPIO4 (RX) · GND communs
//           DRV8825 en 1/16 pas (M2 = 3V3, M1 = M0 = GND, SLP + RST = 3V3)
//           Capteurs IR : sortie LOW quand le faisceau est coupé, sur GPIO 32 à 39 obligatoirement
// LED (GPIO2) : allumée = connecté au serveur · clignote = hors ligne
// Bibliothèque : « WebSockets » de Markus Sattler. Configuration : secrets.h (voir secrets.example.h)

#include <WiFi.h>
#include <WebSocketsClient.h>
#include <Preferences.h>   // mémoire flash (NVS) : stock et journal hors ligne
#include "soc/soc.h"       // REG_READ
#include "soc/gpio_reg.h"  // GPIO_IN1_REG : état des broches 32 à 39

// Un réseau Wi-Fi connu, et l'adresse du serveur (le PC) sur ce réseau.
// La liste RESEAUX[] est écrite dans secrets.h (voir secrets.example.h).
struct ReseauWifi {
  const char *ssid;
  const char *motDePasse;
  const char *serveur;  // adresse IP du PC sur ce réseau (ignorée si SERVEUR_EN_LIGNE est défini)
  uint16_t port;
};

#include "secrets.h"
// Si secrets.h définit SERVEUR_EN_LIGNE (nom de domaine), l'ESP32 s'y connecte en wss:// (port 443)
// quel que soit le réseau Wi-Fi : les adresses locales de RESEAUX[] ne servent plus.

// ===================================================================
// Réglages
// ===================================================================

struct Reservoir {
  char nom;
  int stepPin, dirPin;  // DRV8825
  int irPin;            // capteur de la rampe (GPIO 32 à 39)
  bool moteur;          // false : moteur non branché (réponse SKIP)
  bool capteur;         // false : pas de vérification, chaque rotation compte pour une pilule
  float decalageDeg;    // calibration : avance après la chute de la pilule (position de repos), en degrés
};

Reservoir res[3] = {
  // nom, STEP, DIR, capteur IR, moteur branché, capteur branché, décalage de calibration (°)
  {'A', 26, 25, 34, true, true, 12},
  {'B', 18, 19, 35, true, true, 12},
  {'C', 21, 22, 36, true, true, 12},
};

const int SENS_ROTATION = HIGH;
const int PAS_60_DEG = 533;                // en mode 1/16 pas
const int PAS_10_DEG = 89;
const int PAS_PAR_TOUR = 3200;             // 200 pas x 16 (1/16 pas)
const int DELAI_LENT_US = 800;             // rotation douce (60°)
const int DELAI_RAPIDE_US = 250;           // secousses
const int SECOUSSES_DEBLOCAGE = 6;         // allers-retours de 10° pendant un déblocage
const unsigned long CAL_PAUSE_MS = 4;      // calibration : pause après chaque pas (lent : ~18 s par tour)
const int CAL_TOURS_MAX = 1;               // calibration : abandon si aucune pilule en 1 tour
const unsigned long PAUSE_MS = 500;        // attente minimale après chaque rotation
const unsigned long ATTENTE_MAX_MS = 1500; // attente max de la pilule devant le capteur
const int ESSAIS = 3;                      // essais ratés de suite avant un déblocage...
const int ESSAIS_STOCK_BAS = 6;            // ... ou s'il reste moins de STOCK_BAS pilules
const int STOCK_BAS = 3;
const int QTE_MAX = 10;

// Filtre des capteurs : une pilule coupe le faisceau au moins 1 ms, après 20 ms de faisceau libre
const unsigned long COUPURE_MIN_US = 1000;
const unsigned long LIBRE_MIN_US = 20000; 

const int RX_UNO = 4, TX_UNO = 17;         // GPIO16 ne recevait rien sur notre carte
const long BAUD_UNO = 9600;
const int LED = 2;
const unsigned long ETAT_MS = 5000;        // envoi périodique de l'état à l'Uno
const unsigned long RELANCE_WIFI_MS = 45000; // Wi-Fi « connecté » mais serveur injoignable si longtemps : on relance le Wi-Fi
const unsigned long ESSAI_WIFI_MS = 15000;   // sans Wi-Fi : nouvelle recherche des réseaux toutes les 15 s
const int NB_RESEAUX = sizeof(RESEAUX) / sizeof(RESEAUX[0]);

// ===================================================================
// État
// ===================================================================

WebSocketsClient ws;
Preferences nvs;
bool enLigne = false;        // connecté au serveur
bool occupe = false;         // distribution en cours
char cmdRecue[24] = "";      // CMD reçue du serveur, exécutée dans loop()

int stock[3] = {-1, -1, -1}; // -1 = inconnu (le serveur le donne à la 1re connexion). Gardé en flash.
char prochaine[48] = "";     // "HH:MM,a,b,c,clé" de la prochaine prise, "" = aucune
bool prochaineConnue = false;// NEXT reçu au moins une fois
int heureMin = -1;           // heure reçue du serveur, en minutes depuis minuit (-1 = inconnue)
unsigned long heureRecue = 0;// millis() à la réception

// Distributions faites hors ligne, envoyées au serveur à la reconnexion. Gardées en flash.
struct Action {
  int q[3];               // pilules tombées
  unsigned long t;        // millis() au moment de la distribution
  bool heureSure;         // false si l'ESP32 a redémarré depuis (millis() repart de 0)
  char cle[40];           // prise de l'agenda ("" = manuelle)
};
const int JOURNAL_MAX = 20;
Action journal[JOURNAL_MAX];
int nbActions = 0;

// Capteurs (modifiés dans l'interruption)
volatile uint32_t irPilules[3] = {0, 0, 0};  // pilules vues depuis le démarrage
volatile bool irCoupe[3] = {false, false, false};
volatile uint32_t irDebut[3] = {0, 0, 0}, irFin[3] = {0, 0, 0};

// ===================================================================
// Messages
// ===================================================================

// Assemble les caractères reçus en lignes terminées par '\n'
struct Lecteur {
  char buf[96];
  int n = 0;
  // Ajoute un caractère. Renvoie true quand une ligne non vide est complète (dans buf).
  bool ajouter(char c) {
    if (c == '\r') return false;
    if (c != '\n') {
      if (n < (int)sizeof buf - 1) buf[n++] = c;
      return false;
    }
    buf[n] = '\0';
    bool complete = n > 0;
    n = 0;
    return complete;
  }
};
Lecteur lecteurUno;

// Oublie ce que l'Uno a envoyé pendant une distribution ou une calibration
void viderUno() {
  while (Serial2.available()) Serial2.read();
  lecteurUno.n = 0;
}

void versServeur(const char *l) {
  if (!enLigne) return;
  String s = String(l) + '\n';  // sendTXT demande une variable String
  ws.sendTXT(s);
}

void versUno(const char *l) {
  Serial2.println(l);
}

// Progression d'une distribution : au serveur, à l'Uno (écran) et au moniteur série
void envoyer(const char *l) {
  Serial.println(l);
  versServeur(l);
  versUno(l);
}

// "STOCK:a,b,c"
void ligneStock(char msg[32]) {
  snprintf(msg, 32, "STOCK:%d,%d,%d", stock[0], stock[1], stock[2]);
}

// Envoie à l'Uno tout ce qu'il affiche : connexion, heure, prochaine prise, stock
void envoyerEtatUno() {
  if (occupe) return;  // pendant une distribution, l'Uno ne reçoit que la progression
  char msg[32];
  versUno(enLigne ? "NET:1" : "NET:0");
  if (heureMin >= 0) {
    int m = (heureMin + (millis() - heureRecue) / 60000) % 1440;
    snprintf(msg, sizeof msg, "TIME:%02d:%02d", m / 60, m % 60);
    versUno(msg);
  }
  if (prochaineConnue) {
    // "NEXT:HH:MM,a,b,c" : on coupe avant la clé (4e virgule), inutile pour l'écran
    snprintf(msg, sizeof msg, "NEXT:%s", prochaine[0] ? prochaine : "NONE");
    char *p = msg;
    for (int virgules = 0; *p; p++)
      if (*p == ',' && ++virgules == 4) *p = '\0';
    versUno(msg);
  }
  ligneStock(msg);
  versUno(msg);
}

// ===================================================================
// Mémoire flash : stock et journal hors ligne
// ===================================================================

void sauverStock() {
  nvs.putBytes("stock", stock, sizeof stock);
}

void sauverJournal() {
  nvs.putBytes("journal", journal, nbActions * sizeof(Action));
}

void chargerMemoire() {
  nvs.begin("distrib", false);
  if (nvs.getBytesLength("stock") == sizeof stock) nvs.getBytes("stock", stock, sizeof stock);
  nbActions = nvs.getBytes("journal", journal, sizeof journal) / sizeof(Action);
  for (int k = 0; k < nbActions; k++) journal[k].heureSure = false;  // millis() est reparti de 0
  Serial.printf("Stock en memoire : %d, %d, %d · %d distribution(s) hors ligne a envoyer\n",
                stock[0], stock[1], stock[2], nbActions);
}

// Stock changé : gardé en flash, envoyé au serveur (et à l'Uno hors distribution)
void stockChange() {
  char msg[32];
  sauverStock();
  ligneStock(msg);
  versServeur(msg);
  envoyerEtatUno();
}

// "STK:A,25" (du serveur ou de l'Uno) : stock de A = 25. Renvoie false si le message est faux.
bool appliquerStk(const char *l) {
  char r;
  int n;
  if (sscanf(l, "STK:%c,%d", &r, &n) != 2 || r < 'A' || r > 'C' || n < 0) return false;
  stock[r - 'A'] = n;
  return true;
}

// ===================================================================
// Capteurs IR (interruptions)
// ===================================================================

// Le faisceau du capteur i a changé d'état. Lecture directe du registre (et pas digitalRead) :
// une interruption doit fonctionner même pendant une écriture en mémoire flash.
void IRAM_ATTR irChangement(int i) {
  bool coupe = ((REG_READ(GPIO_IN1_REG) >> (res[i].irPin - 32)) & 1) == 0;
  uint32_t t = micros();
  if (coupe && !irCoupe[i]) {          // début de coupure
    irCoupe[i] = true;
    irDebut[i] = t;
  } else if (!coupe && irCoupe[i]) {   // fin de coupure : pilule ou parasite ?
    irCoupe[i] = false;
    if (t - irDebut[i] < COUPURE_MIN_US) return;  // trop court : parasite
    if (irDebut[i] - irFin[i] >= LIBRE_MIN_US) irPilules[i]++;
    irFin[i] = t;
  }
}
void IRAM_ATTR irA() { irChangement(0); }
void IRAM_ATTR irB() { irChangement(1); }
void IRAM_ATTR irC() { irChangement(2); }

// ===================================================================
// Moteurs
// ===================================================================

void pas(const Reservoir &r, int sens, int nb, int delaiUs) {
  digitalWrite(r.dirPin, sens);
  delayMicroseconds(5);  // le DRV8825 prend en compte le sens
  for (int i = 0; i < nb; i++) {
    digitalWrite(r.stepPin, HIGH);
    delayMicroseconds(delaiUs);
    digitalWrite(r.stepPin, LOW);
    delayMicroseconds(delaiUs);
  }
}

// Pause qui garde la connexion vivante
void attendre(unsigned long ms) {
  unsigned long t0 = millis();
  while (millis() - t0 < ms) {
    serveurLoop();
    delay(1);
  }
}

// Une rotation de 60° + petite secousse, puis attente de la pilule. Renvoie le nombre de pilules vues.
int unEssai(int i) {
  const Reservoir &r = res[i];
  uint32_t avant = irPilules[i];
  pas(r, SENS_ROTATION, PAS_60_DEG, DELAI_LENT_US);
  pas(r, SENS_ROTATION, PAS_10_DEG, DELAI_RAPIDE_US);
  pas(r, !SENS_ROTATION, PAS_10_DEG, DELAI_RAPIDE_US);

  if (!r.capteur) {
    attendre(PAUSE_MS);
    return 1;
  }
  // Au moins PAUSE_MS, au plus ATTENTE_MAX_MS : on s'arrête dès que la pilule est passée
  unsigned long t0 = millis();
  while (millis() - t0 < ATTENTE_MAX_MS && !(millis() - t0 >= PAUSE_MS && irPilules[i] > avant)) {
    serveurLoop();
    delay(1);
  }
  return irPilules[i] - avant;
}

// Attend qu'une pilule passe devant le capteur, ms au plus. comptees : valeur de irPilules[i] déjà prise en compte.
void attendrePilule(int i, uint32_t comptees, unsigned long ms) {
  unsigned long t0 = millis();
  while (irPilules[i] == comptees && millis() - t0 < ms) attendre(1);
}

// Déblocage : recul de 60° puis secousse (allers-retours de 10°) pour replacer les pilules.
// S'arrête dès qu'une pilule est vue (après un mouvement complet, pour que le disque reste aligné).
void debloquer(int i, uint32_t comptees) {
  const Reservoir &r = res[i];
  pas(r, !SENS_ROTATION, PAS_60_DEG, DELAI_LENT_US);
  attendre(100);
  for (int k = 0; k < SECOUSSES_DEBLOCAGE && irPilules[i] == comptees; k++) {
    pas(r, SENS_ROTATION, PAS_10_DEG, DELAI_RAPIDE_US);
    pas(r, !SENS_ROTATION, PAS_10_DEG, DELAI_RAPIDE_US);
    serveurLoop();
  }
  attendrePilule(i, comptees, PAUSE_MS);  // le temps qu'une pilule décoincée arrive au capteur
}

// Nombre d'essais ratés de suite permis : plus si le stock est bas (il reste peut-être une pilule coincée)
int essaisMax(int i) {
  return (stock[i] >= 0 && stock[i] < STOCK_BAS) ? ESSAIS_STOCK_BAS : ESSAIS;
}

// ===================================================================
// Calibration
// ===================================================================

int degresEnPas(float deg) {
  return (int)(deg * PAS_PAR_TOUR / 360 + 0.5);
}

// L'Uno a-t-il envoyé STOP (bouton appuyé pendant la calibration) ?
bool arretDemande() {
  while (Serial2.available())
    if (lecteurUno.ajouter(Serial2.read()) && strcmp(lecteurUno.buf, "STOP") == 0) return true;
  return false;
}

// Avance très lentement jusqu'à la chute d'une pilule, puis de decalageDeg : c'est la position de repos.
void calibrer(int i) {
  const Reservoir &r = res[i];
  char msg[24];
  if (!r.moteur || !r.capteur) {
    snprintf(msg, sizeof msg, "CAL:%c,%s", r.nom, r.moteur ? "NOSENSOR" : "NOMOTOR");
    versUno(msg);
    return;
  }
  occupe = true;  // une CMD du serveur reçoit ERR:BUSY pendant ce temps
  Serial.printf("Calibration du moteur %c\n", r.nom);
  const char *resultat = "FAIL";
  uint32_t avant = irPilules[i];
  for (long k = 0; k < (long)CAL_TOURS_MAX * PAS_PAR_TOUR; k++) {
    pas(r, SENS_ROTATION, 1, DELAI_LENT_US);
    attendre(CAL_PAUSE_MS);
    if (irPilules[i] > avant) {  // une pilule est tombée : on se place juste après le trou
      pas(r, SENS_ROTATION, degresEnPas(r.decalageDeg), DELAI_LENT_US);
      if (stock[i] >= 0) {
        stock[i] = max(0, stock[i] - (int)(irPilules[i] - avant));
        stockChange();
      }
      resultat = "OK";
      break;
    }
    if (arretDemande()) {
      resultat = "STOP";
      break;
    }
  }
  snprintf(msg, sizeof msg, "CAL:%c,%s", r.nom, resultat);
  Serial.println(msg);
  versUno(msg);
  occupe = false;
  viderUno();
  envoyerEtatUno();
}

// ===================================================================
// Distribution
// ===================================================================

// Dernier essai après un déblocage : 60° vers l'avant, aussi lentement qu'une calibration. Dès que la pilule
// tombe, avance de decalageDeg : le disque est de nouveau bien placé.
void essaiCalibration(int i, uint32_t comptees) {
  const Reservoir &r = res[i];
  if (irPilules[i] != comptees) return;  // pilule arrivée juste avant : ne plus bouger
  for (int k = 0; k < PAS_60_DEG && irPilules[i] == comptees; k++) {
    pas(r, SENS_ROTATION, 1, DELAI_LENT_US);
    attendre(CAL_PAUSE_MS);
  }
  attendrePilule(i, comptees, ATTENTE_MAX_MS);  // pilule tombée à la toute fin : le temps d'atteindre le capteur
  if (irPilules[i] != comptees) pas(r, SENS_ROTATION, degresEnPas(r.decalageDeg), DELAI_LENT_US);
}

// Fait tomber q pilules du réservoir i (en vérifiant chacune). Renvoie le nombre de pilules vues.
int distribuerReservoir(int i, int q) {
  char msg[24];
  const char nom = res[i].nom;
  if (!res[i].moteur) {
    snprintf(msg, sizeof msg, "SKIP:%c", nom);
    envoyer(msg);
    return 0;
  }
  int livrees = 0, rates = 0;
  bool debloque = false;  // déblocage fait : il reste un essai normal, puis un en mode calibration
  // Toute pilule vue depuis le début compte, quel que soit le mouvement en cours (essai, recul, secousse,
  // calibration) : dès qu'il y en a une, le déblocage s'arrête et on passe à la suite.
  uint32_t comptees = irPilules[i];
  while (livrees < q) {
    int vues = irPilules[i] - comptees;  // pilule tombée pendant le déblocage, ou arrivée en retard ?
    if (vues == 0) {
      vues = unEssai(i);
      if (res[i].capteur) vues = irPilules[i] - comptees;
    }
    if (vues == 0 && debloque) {  // raté aussi après le déblocage : le disque s'est sûrement décalé
      int limite = essaisMax(i);
      snprintf(msg, sizeof msg, "MISS:%c,%d,%d", nom, limite, limite);
      envoyer(msg);  // (montre aussi au serveur et à l'Uno que l'ESP32 travaille : délai de 6 s)
      essaiCalibration(i, comptees);
      vues = irPilules[i] - comptees;
    }
    if (vues > 0) {
      if (res[i].capteur) comptees += vues;
      vues = min(vues, q - livrees);  // deux pilules à la fois : on ne dépasse pas l'affichage
      livrees += vues;
      rates = 0;
      debloque = false;
      snprintf(msg, sizeof msg, "PROG:%c,%d,%d", nom, livrees, q);
      envoyer(msg);
      if (stock[i] >= 0) {
        stock[i] = max(0, stock[i] - vues);
        stockChange();  // pendant la distribution : flash + serveur (pas l'Uno, il est occupé)
      }
      continue;
    }
    if (debloque) {  // les deux essais après le déblocage ont raté
      snprintf(msg, sizeof msg, "EMPTY:%c", nom);
      envoyer(msg);
      break;
    }
    int limite = essaisMax(i);
    snprintf(msg, sizeof msg, "MISS:%c,%d,%d", nom, ++rates, limite);
    envoyer(msg);
    if (rates < limite) continue;
    snprintf(msg, sizeof msg, "JAM:%c", nom);
    envoyer(msg);
    debloquer(i, comptees);
    debloque = true;
  }
  return livrees;
}

// Distribue q[i] pilules par réservoir ; livrees[i] reçoit le nombre de pilules vues.
// cle : prise de l'agenda ("" = manuelle). depuisUno : demande du boîtier (sinon CMD du serveur).
void distribuer(const int q[3], const char *cle, bool depuisUno, int livrees[3]) {
  char msg[72];
  occupe = true;
  if (depuisUno) {
    // Le serveur n'a rien demandé : START le prévient (il suivra la distribution comme une des siennes),
    // et ACK n'est que pour l'écran
    snprintf(msg, sizeof msg, "START:%d,%d,%d%s%s", q[0], q[1], q[2], cle[0] ? "," : "", cle);
    versServeur(msg);
    snprintf(msg, sizeof msg, "ACK:%d,%d,%d", q[0], q[1], q[2]);
    versUno(msg);
  } else {
    snprintf(msg, sizeof msg, "ACK:%d,%d,%d", q[0], q[1], q[2]);
    envoyer(msg);
  }

  for (int i = 0; i < 3; i++) livrees[i] = q[i] > 0 ? distribuerReservoir(i, q[i]) : 0;

  envoyer("DONE");
  occupe = false;
  viderUno();
}

// Lit "a,b,c" en 3 quantités valides. Renvoie false si le format ou les quantités sont faux.
bool lireQuantites(const char *txt, int q[3], bool *formatOk) {
  char fin;
  *formatOk = sscanf(txt, "%d,%d,%d%c", &q[0], &q[1], &q[2], &fin) == 3;
  if (!*formatOk) return false;
  for (int i = 0; i < 3; i++)
    if (q[i] < 0 || q[i] > QTE_MAX) return false;
  return true;
}

// ===================================================================
// Journal hors ligne
// ===================================================================

void noter(const int q[3], const char *cle) {
  if (nbActions >= JOURNAL_MAX) {
    Serial.println("Journal hors ligne plein : distribution non notee");
    return;
  }
  Action &x = journal[nbActions++];
  for (int i = 0; i < 3; i++) x.q[i] = q[i];
  x.t = millis();
  x.heureSure = true;
  strncpy(x.cle, cle, sizeof x.cle - 1);
  x.cle[sizeof x.cle - 1] = '\0';
  sauverJournal();
}

// À la reconnexion : envoie les distributions faites hors ligne, dans l'ordre.
// Après un redémarrage, l'heure est perdue : elles sont envoyées comme faites « à l'instant » (0 s).
void envoyerJournal() {
  char msg[80];
  for (int k = 0; k < nbActions; k++) {
    Action &x = journal[k];
    unsigned long ilya = x.heureSure ? (millis() - x.t) / 1000 : 0;
    snprintf(msg, sizeof msg, "OFF:%d,%d,%d,%lu%s%s", x.q[0], x.q[1], x.q[2], ilya, x.cle[0] ? "," : "", x.cle);
    Serial.print("Journal -> ");
    Serial.println(msg);
    versServeur(msg);
  }
  nbActions = 0;
  sauverJournal();
}

// ===================================================================
// Demandes du boîtier (Uno) : traitées ici, avec ou sans serveur
// ===================================================================

// Lance une distribution demandée sur le boîtier
void distribuerPourUno(const int q[3], const char *cle) {
  int liv[3];
  bool etaitEnLigne = enLigne;
  distribuer(q, cle, true, liv);
  // Hors ligne (ou connexion perdue en route) : le serveur ne l'a pas vue, on la note pour plus tard
  if ((!etaitEnLigne || !enLigne) && liv[0] + liv[1] + liv[2] > 0) noter(liv, cle);
  envoyerEtatUno();
}

void ligneUno(const char *l) {
  if (occupe) return;
  if (strcmp(l, "WIFI?") != 0) {  // (demandé toutes les 2 s par le menu Wi-Fi : pas affiché)
    Serial.print("Uno : ");
    Serial.println(l);
  }
  int q[3];
  bool formatOk;

  if (strcmp(l, "SYNC") == 0) {  // l'Uno vient de démarrer
    envoyerEtatUno();
  } else if (strcmp(l, "REQ:NEXT") == 0) {
    char cle[40] = "";
    if (!prochaine[0] || sscanf(prochaine, "%*d:%*d,%d,%d,%d,%39s", &q[0], &q[1], &q[2], cle) < 3) {
      versUno("NAK:NONE");
      return;
    }
    prochaine[0] = '\0';  // prise faite : on ne la redonne pas (le serveur enverra la suivante)
    distribuerPourUno(q, cle);
  } else if (strncmp(l, "REQ:", 4) == 0) {
    if (!lireQuantites(l + 4, q, &formatOk)) versUno("NAK:QTY");
    else if (q[0] + q[1] + q[2] == 0) versUno("NAK:NOTHING");
    else distribuerPourUno(q, "");
  } else if (strncmp(l, "CAL:", 4) == 0) {  // calibration d'un moteur
    int i = l[4] - 'A';
    if (i >= 0 && i <= 2) calibrer(i);
  } else if (strcmp(l, "WIFI?") == 0) {  // menu Wi-Fi : état et choix actuel
    envoyerWifiUno();
  } else if (strncmp(l, "WIFI?", 5) == 0) {  // nom d'un réseau : WIFI?2
    envoyerNomReseauUno(atoi(l + 5));
  } else if (strncmp(l, "WIFI:", 5) == 0) {  // nouveau choix : WIFI:0 (Auto) … WIFI:n (hors ligne)
    choisirWifi(atoi(l + 5));
    envoyerWifiUno();
  } else if (appliquerStk(l)) {  // stock corrigé sur le boîtier
    stockChange();
  }
}

// ===================================================================
// Lignes du serveur
// ===================================================================

void ligneServeur(const char *l) {
  if (strncmp(l, "CMD:", 4) == 0) {
    if (occupe || cmdRecue[0]) {  // déjà une distribution (lancée sur le boîtier)
      versServeur("ERR:BUSY");
      return;
    }
    strncpy(cmdRecue, l, sizeof cmdRecue - 1);  // exécutée dans loop(), pas dans ce callback
  } else if (appliquerStk(l)) {  // recharge faite dans l'app (pas besoin de la renvoyer au serveur)
    sauverStock();
    envoyerEtatUno();
  } else if (strncmp(l, "NEXT:", 5) == 0) {
    strncpy(prochaine, strcmp(l, "NEXT:NONE") == 0 ? "" : l + 5, sizeof prochaine - 1);
    prochaineConnue = true;
    envoyerEtatUno();
  } else if (strncmp(l, "TIME:", 5) == 0) {
    int h, m;
    if (sscanf(l + 5, "%d:%d", &h, &m) == 2) {
      heureMin = h * 60 + m;
      heureRecue = millis();
      envoyerEtatUno();
    }
  }
}

// Commande CMD:a,b,c du serveur (demande de l'app)
void executerCommande(const char *l) {
  int q[3], liv[3];
  bool formatOk;
  if (lireQuantites(l + 4, q, &formatOk)) distribuer(q, "", false, liv);
  else envoyer(formatOk ? "ERR:QTY" : "ERR:FORMAT");
  envoyerEtatUno();
}

void onWebSocket(WStype_t type, uint8_t *payload, size_t length) {
  if (type == WStype_CONNECTED) {
    enLigne = true;
    Serial.println("Connecte au serveur");
    versServeur("READY");
    envoyerJournal();
    char msg[32];
    ligneStock(msg);
    versServeur(msg);  // le serveur répond STK pour ce qui a été rechargé dans l'app entre-temps
    envoyerEtatUno();
  } else if (type == WStype_DISCONNECTED) {
    if (enLigne) Serial.println("Serveur perdu : mode hors ligne");
    enLigne = false;
    envoyerEtatUno();
  } else if (type == WStype_ERROR) {
    Serial.printf("Erreur WebSocket : %.*s\n", (int)length, (const char *)payload);
  } else if (type == WStype_TEXT) {
    // Un message peut contenir plusieurs lignes ; la dernière peut ne pas finir par '\n'
    Lecteur lecteur;
    for (size_t i = 0; i <= length; i++)
      if (lecteur.ajouter(i < length ? (char)payload[i] : '\n')) ligneServeur(lecteur.buf);
  }
}

// ===================================================================
// Wi-Fi : réseau choisi sur le boîtier (menu « Wi-Fi » de l'Uno)
// ===================================================================
// Choix possibles, gardés en flash (le choix survit à un redémarrage) :
//   0 (WIFI_AUTO)          l'ESP32 cherche les réseaux autour de lui, en arrière-plan,
//                          et prend le réseau connu qui capte le mieux
//   1 à NB_RESEAUX         toujours ce réseau de RESEAUX[] : connexion directe, sans recherche
//                          (plus rapide, et marche aussi pour un réseau masqué)
//   WIFI_HORS_LIGNE        Wi-Fi éteint : le boîtier fonctionne seul
// Une fois le Wi-Fi connecté, l'ESP32 se connecte au serveur dont l'adresse correspond à ce réseau.
// Rien ici ne bloque : loop() tourne sans arrêt et le boîtier reste utilisable.

const int WIFI_AUTO = 0, WIFI_HORS_LIGNE = NB_RESEAUX + 1;

String cheminWs;                   // /ws/device?token=… (rempli dans setup)
int choixWifi = WIFI_AUTO;
int reseauActif = -1;              // index dans RESEAUX[] du réseau connecté, -1 = aucun
int serveurConfigure = -1;         // réseau pour lequel ws.begin() a été appelé (évite de le refaire)
bool recherche = false;            // recherche des réseaux en cours (mode Auto)
bool essaiImmediat = true;         // prochaine tentative sans attendre les 15 s
unsigned long dernierEssai = 0;    // dernière tentative de connexion Wi-Fi
unsigned long dernierContact = 0;  // dernier moment où le serveur était joignable

// La liaison serveur ne tourne qu'avec du Wi-Fi : sans lui, chaque essai de connexion échouerait pour rien
void serveurLoop() {
  if (WiFi.isConnected()) ws.loop();
}

void connecterServeur(int r) {
#ifdef SERVEUR_EN_LIGNE
  if (serveurConfigure >= 0) return;  // même adresse pour tous les réseaux : configurée une seule fois
  // wss:// : connexion chiffrée (le jeton ne circule pas en clair). Le certificat du serveur
  // n'est pas vérifié (il faudrait y mettre le certificat racine de l'hébergeur).
  ws.beginSSL(SERVEUR_EN_LIGNE, 443, cheminWs.c_str());
#else
  if (serveurConfigure == r) return;  // même réseau qu'avant : la bibliothèque se reconnecte seule
  ws.begin(RESEAUX[r].serveur, RESEAUX[r].port, cheminWs.c_str());  // ws:// : réseau local
#endif
  serveurConfigure = r;
  ws.setReconnectInterval(3000);       // nouvel essai toutes les 3 s
  ws.enableHeartbeat(15000, 3000, 2);  // ping toutes les 15 s, coupe après 2 pings sans réponse
}

void connecterWifi(int r) {
  Serial.printf("Connexion au Wi-Fi \"%s\"...\n", RESEAUX[r].ssid);
  WiFi.disconnect();
  WiFi.begin(RESEAUX[r].ssid, RESEAUX[r].motDePasse);
  dernierEssai = millis();  // 15 s pour se connecter, sinon nouvelle tentative
}

// Résultat de la recherche : le réseau connu avec le meilleur signal, ou -1
int meilleurReseau(int nbVus) {
  int choix = -1;
  long meilleurSignal = -1000;
  for (int v = 0; v < nbVus; v++)
    for (int r = 0; r < NB_RESEAUX; r++)
      if (WiFi.SSID(v) == RESEAUX[r].ssid && WiFi.RSSI(v) > meilleurSignal) {
        choix = r;
        meilleurSignal = WiFi.RSSI(v);
      }
  return choix;
}

// --- Choix du réseau (menu de l'Uno), gardé en flash sous la forme "auto", "off" ou "=nom" ---

void chargerChoixWifi() {
  if (!nvs.isKey("wifi")) return;
  String c = nvs.getString("wifi");
  if (c == "off") choixWifi = WIFI_HORS_LIGNE;
  for (int r = 0; r < NB_RESEAUX; r++)
    if (c == String("=") + RESEAUX[r].ssid) choixWifi = r + 1;
  // un réseau retiré de secrets.h depuis : on reste en Auto
}

void choisirWifi(int k) {
  if (k == choixWifi || k < 0 || k > WIFI_HORS_LIGNE) return;
  choixWifi = k;
  if (k == WIFI_AUTO) nvs.putString("wifi", "auto");
  else if (k == WIFI_HORS_LIGNE) nvs.putString("wifi", "off");
  else nvs.putString("wifi", String("=") + RESEAUX[k - 1].ssid);
  Serial.printf("Wi-Fi choisi sur le boitier : %s\n",
                k == WIFI_AUTO ? "Auto" : k == WIFI_HORS_LIGNE ? "hors ligne" : RESEAUX[k - 1].ssid);
  // On coupe la connexion actuelle : gererWifi() applique le nouveau choix tout de suite
  if (WiFi.getMode() != WIFI_OFF) {
    ws.disconnect();  // fermeture propre : le serveur (et donc l'app) le voit tout de suite
    delay(100);       // laisse partir le message de fermeture avant de couper le Wi-Fi
    WiFi.disconnect();
  }
  essaiImmediat = true;
}

// "WIFI:choix,nombre de réseaux,état" pour le menu de l'Uno (état : nom du réseau, searching ou off)
void envoyerWifiUno() {
  char msg[40];
  const char *etat = choixWifi == WIFI_HORS_LIGNE ? "off"
                   : reseauActif >= 0             ? RESEAUX[reseauActif].ssid
                                                  : "searching";
  snprintf(msg, sizeof msg, "WIFI:%d,%d,%.16s", choixWifi, NB_RESEAUX, etat);
  versUno(msg);
}

// "WNAME:k,nom" : nom du réseau k (1 à NB_RESEAUX), demandé par l'Uno quand il l'affiche
void envoyerNomReseauUno(int k) {
  if (k < 1 || k > NB_RESEAUX) return;
  char msg[40];
  snprintf(msg, sizeof msg, "WNAME:%d,%.16s", k, RESEAUX[k - 1].ssid);
  versUno(msg);
}

// Appelée à chaque tour de loop()
void gererWifi() {
  // 1. Fin d'une recherche (mode Auto)
  if (recherche) {
    int nbVus = WiFi.scanComplete();
    if (nbVus == WIFI_SCAN_RUNNING) return;  // pas encore fini : on repassera
    recherche = false;
    int r = nbVus > 0 ? meilleurReseau(nbVus) : -1;
    WiFi.scanDelete();
    if (choixWifi != WIFI_AUTO) return;  // choix changé pendant la recherche
    if (r >= 0) connecterWifi(r);
    else if (nbVus >= 0) Serial.printf("Aucun reseau connu parmi les %d reseaux vus\n", nbVus);
    return;
  }

  // 2. Mode hors ligne : radio éteinte
  if (choixWifi == WIFI_HORS_LIGNE) {
    if (WiFi.getMode() != WIFI_OFF) {
      Serial.println("Wi-Fi eteint (mode hors ligne)");
      WiFi.disconnect(true);  // true = éteint aussi la radio
      WiFi.mode(WIFI_OFF);
      reseauActif = -1;
    }
    return;
  }

  // 3. Connecté au Wi-Fi
  if (WiFi.isConnected()) {
    if (reseauActif < 0) {  // vient de se connecter
      reseauActif = 0;
      for (int r = 0; r < NB_RESEAUX; r++)
        if (WiFi.SSID() == RESEAUX[r].ssid) reseauActif = r;
#ifdef SERVEUR_EN_LIGNE
      Serial.printf("Wi-Fi \"%s\" connecte, IP %s -> serveur wss://%s\n", RESEAUX[reseauActif].ssid,
                    WiFi.localIP().toString().c_str(), SERVEUR_EN_LIGNE);
#else
      Serial.printf("Wi-Fi \"%s\" connecte, IP %s -> serveur ws://%s:%d\n", RESEAUX[reseauActif].ssid,
                    WiFi.localIP().toString().c_str(), RESEAUX[reseauActif].serveur, RESEAUX[reseauActif].port);
#endif
      connecterServeur(reseauActif);
      dernierContact = millis();
    }
    // Wi-Fi « connecté » mais serveur injoignable depuis longtemps : on coupe et on recommence
    // (lien Wi-Fi bloqué, fréquent avec les réseaux maillés, ou PC sur un autre réseau)
    if (enLigne || occupe) {
      dernierContact = millis();
      return;
    }
    static unsigned long dernierMessage = 0;
    unsigned long sans = millis() - dernierContact;
    if (millis() - dernierMessage >= 10000) {
      dernierMessage = millis();
      Serial.printf("Serveur injoignable depuis %lu s\n", sans / 1000);
    }
    if (sans >= RELANCE_WIFI_MS) {
      Serial.println("Relance du Wi-Fi");
      WiFi.disconnect();
      dernierContact = millis();
      essaiImmediat = true;
    }
    return;
  }

  // 4. Pas de Wi-Fi : nouvelle tentative toutes les 15 s (pas pendant une distribution)
  if (reseauActif >= 0) {  // vient de perdre le Wi-Fi
    Serial.println("Wi-Fi deconnecte");
    reseauActif = -1;
    ws.disconnect();
  }
  if (occupe || (!essaiImmediat && millis() - dernierEssai < ESSAI_WIFI_MS)) return;
  essaiImmediat = false;
  dernierEssai = millis();
  if (WiFi.getMode() != WIFI_STA) {  // au démarrage, ou en sortant du mode hors ligne
    WiFi.mode(WIFI_STA);
    WiFi.setSleep(false);  // pas de mise en veille du Wi-Fi : l'ESP32 reste joignable (réseaux maillés)
  }
  if (choixWifi == WIFI_AUTO) {
    WiFi.disconnect();        // arrête une tentative en cours, sinon la recherche échoue
    WiFi.scanNetworks(true);  // true = en arrière-plan, sans bloquer loop()
    recherche = true;
  } else {
    connecterWifi(choixWifi - 1);
  }
}

// ===================================================================

void setup() {
  Serial.begin(115200);
  Serial2.begin(BAUD_UNO, SERIAL_8N1, RX_UNO, TX_UNO);
  pinMode(LED, OUTPUT);
  for (int i = 0; i < 3; i++) {
    pinMode(res[i].stepPin, OUTPUT);
    pinMode(res[i].dirPin, OUTPUT);
    pinMode(res[i].irPin, INPUT);  // GPIO 34-39 : pas de pull-up interne, le module capteur fournit le signal
  }
  attachInterrupt(digitalPinToInterrupt(res[0].irPin), irA, CHANGE);
  attachInterrupt(digitalPinToInterrupt(res[1].irPin), irB, CHANGE);
  attachInterrupt(digitalPinToInterrupt(res[2].irPin), irC, CHANGE);
  Serial.println("DISTRIBUTEUR ESP32 - demarrage");
  chargerMemoire();

  chargerChoixWifi();
  WiFi.persistent(false);        // n'écrit pas les identifiants en flash à chaque démarrage
  WiFi.setAutoReconnect(false);  // c'est gererWifi() qui choisit le réseau et se reconnecte
  cheminWs = String("/ws/device?token=") + DEVICE_TOKEN;
  ws.onEvent(onWebSocket);       // la connexion au serveur est lancée par gererWifi()

  envoyerEtatUno();
}

void loop() {
  serveurLoop();

  if (cmdRecue[0]) {
    char cmd[24];
    strcpy(cmd, cmdRecue);
    cmdRecue[0] = '\0';
    executerCommande(cmd);
  }

  // Lignes de l'Uno, lues caractère par caractère
  while (Serial2.available())
    if (lecteurUno.ajouter(Serial2.read())) ligneUno(lecteurUno.buf);

  // État de l'Uno rafraîchi régulièrement (rattrape un message perdu ou un redémarrage de l'Uno)
  static unsigned long dernierEtat = 0;
  if (millis() - dernierEtat >= ETAT_MS) {
    dernierEtat = millis();
    envoyerEtatUno();
  }

  gererWifi();
  digitalWrite(LED, enLigne || (millis() / 500) % 2);
}
