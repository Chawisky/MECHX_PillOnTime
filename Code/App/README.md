# Pill on time : application web (guide en français)

Distributeur de pilules à 3 réservoirs (A, B, C) piloté par une application web.

- **Matériel** : un ESP32 fait tourner les moteurs pas à pas (DRV8825), un par réservoir. Un Arduino Uno avec écran LCD 16x2 et encodeur rotatif sert de menu local.
- **Logiciel** : une application web qui remplace et enrichit le menu LCD. Elle gère l'agenda des prises (avec répétitions), les rappels, la distribution, le stock des réservoirs et l'historique.

L'application fonctionne avec un **ESP32 simulé** : on peut tout tester sans le matériel.

---

## Installation

Il faut **Node.js 20 ou plus récent** (22 recommandé). Vérifie avec `node -v`.

```bash
cd Code/App
npm install                                   # installe tout le projet (shared, backend, frontend)
copy backend\.env.example backend\.env        # Windows   (macOS / Linux : cp backend/.env.example backend/.env)
```

Le fichier `backend/.env` contient la configuration locale. Il n'est jamais commité (voir [Configuration](#configuration)).

## Commandes

Toutes les commandes se lancent à la racine, dans le dossier `distributeur/`.

| Commande | Rôle |
|---|---|
| `npm run dev` | **Développement**. Backend (port 3000) + interface Vite (port 5173), rechargés à chaque modification. Ouvre http://localhost:5173 |
| `npm test` | Tests automatiques (Vitest) de `shared/` et `backend/` |
| `npm run build` | Compile l'interface dans `frontend/dist/` |
| `npm start` | **Production**. Un seul serveur sur le port 3000 qui sert l'interface compilée, l'API et les WebSockets. Ouvre http://localhost:3000 |

Pour la version de production : `npm run build` une fois, puis `npm start`. Relance `npm run build` après chaque modification de l'interface.

Pour arrêter un serveur : `Ctrl+C` dans le terminal.

## Utiliser l'application depuis le téléphone

Le téléphone doit être **sur le même réseau Wi-Fi** que le PC.

1. Lance `npm start` (ou `npm run dev`). Le terminal affiche l'adresse à utiliser :
   ```
   Distributeur : application prête sur http://localhost:3000
     depuis le téléphone (même Wi-Fi) : http://192.168.1.23:3000
   ```
   En développement, c'est Vite qui affiche l'adresse (`Network: http://192.168.1.23:5173`).
2. Ouvre cette adresse dans le navigateur du téléphone.

Si la page ne s'ouvre pas sur le téléphone :

- **Pare-feu Windows.** Au premier lancement, Windows demande s'il faut autoriser Node.js. Accepte pour les **réseaux privés**. Si tu as refusé, va dans *Paramètres → Confidentialité et sécurité → Sécurité Windows → Pare-feu → Autoriser une application* et coche « Node.js » pour *Privé*. Autre solution, dans un terminal **administrateur** :
  ```
  netsh advfirewall firewall add rule name="Distributeur 3000" dir=in action=allow protocol=TCP localport=3000 profile=private
  ```
- **Profil du réseau.** Dans Windows, le Wi-Fi doit être en profil **Privé** et non *Public* : *Paramètres → Réseau et Internet → Wi-Fi → (ton réseau)*.
- **Réseau d'école ou eduroam.** Ces réseaux empêchent souvent deux appareils de se parler. Utilise alors le partage de connexion du téléphone et connecte le PC dessus.

Les données sont sur le serveur : tout ce qui est fait sur le téléphone apparaît immédiatement sur le PC, et inversement.

## Configuration

Fichier `backend/.env`, créé à partir de `backend/.env.example` :

| Variable | Valeur par défaut | Rôle |
|---|---|---|
| `PORT` | `3000` | Port du serveur |
| `TZ` | `Europe/Paris` | Fuseau horaire de l'agenda |
| `STORE` | `json` | Stockage des données (Supabase prévu plus tard) |
| `DATA_FILE` | `data/db.json` | Fichier de données, relatif à `backend/` |
| `DEVICE_MODE` | `sim` | `sim` : ESP32 simulé · `ws` : vrai ESP32 connecté en WebSocket |
| `DEVICE_TOKEN` | `change-moi` | Jeton que l'ESP32 doit fournir. **Change-le** avant d'utiliser le vrai ESP32 |
| `APP_PASSWORD` | *(vide)* | Mot de passe pour ouvrir l'app. Vide = accès libre (réseau local). **Obligatoire en ligne** |
| `SESSION_SECRET` | *(dérivé du mot de passe)* | Secret qui signe les sessions de connexion |
| `TRUST_PROXY` | *(non)* | `1` derrière le proxy HTTPS d'un hébergeur |

Ne mets jamais de mot de passe ou de clé dans le code, seulement dans `.env`.

## Données

- Tout est enregistré dans `backend/data/db.json` (ignoré par git) : réservoirs, agenda, historique et réglages.
- Si le fichier n'existe pas, le serveur le crée avec des **données d'exemple**. Ce sont trois prises par jour, reprises du menu LCD : 08:00, 12:00 et 20:00.
- Pour sauvegarder, il suffit de copier ce fichier. Pour repartir de zéro, utilise *Réglages → Tout réinitialiser*, ou arrête le serveur et supprime le fichier.

## Simuler des pannes

En mode `sim`, *Réglages → Simuler une panne* reproduit les erreurs possibles de l'ESP32 :

| Panne | Résultat |
|---|---|
| ESP32 muet | Aucune réponse : erreur **No response** après 6 s |
| Blocage en cours de distribution | L'ESP32 se fige après la 1re pilule : erreur **Timeout** après 6 s |
| Commande refusée | Erreur **ERR:QTY** |

Dans *Réservoirs → Modifier*, décocher « Moteur branché » fait répondre `SKIP` au simulateur, comme un moteur non câblé (`branche = false` dans le code ESP32).

---

## Architecture

```
 Navigateur (PC, téléphone)             Serveur Node.js (backend)                Distributeur
┌───────────────────────┐ REST /api  ┌──────────────────────────┐ WebSocket ┌─────────────────────────┐
│ Interface React       │ ─────────▶ │ API Express, validation  │ /ws/device│ ESP32 (« cerveau »)     │
│ agenda, distribution, │            │ agenda, historique       │ ◀───────▶ │ moteurs DRV8825         │
│ stock, historique     │ ◀───────── │ (data/db.json)           │ CMD, NEXT │ capteurs IR, stock      │
│                       │ WebSocket  │ planificateur (rappels)  │ START,PROG│ (flash), mode hors ligne│
└───────────────────────┘ /ws/app    │ ESP32 simulé (mode sim)  │ STOCK, OFF└────────────┬────────────┘
                                     └──────────────────────────┘                        │ série 9600 bauds
                                                                          ┌──────────────┴────────────┐
                                                                          │ Arduino Uno : menu local  │
                                                                          │ LCD 16x2 + encodeur       │
                                                                          └───────────────────────────┘
```

Qui fait quoi :

- **Le serveur garde l'agenda et l'historique.** Il envoie à l'ESP32 l'heure et la prochaine prise, envoie les rappels, et note les prises manquées.
- **L'ESP32 fait la distribution et tient le stock.** Il vérifie chaque pilule, recommence, débloque, et continue de fonctionner sans Wi-Fi ; il rend compte au serveur dès qu'il le peut.
- **L'Uno n'est qu'une interface** : il affiche et transmet les choix à l'ESP32.
- **Le navigateur ne parle jamais à l'ESP32.** Il appelle `POST /api/dispense` ; le serveur relaie et renvoie la progression en temps réel par `/ws/app`.
- **C'est l'ESP32 qui se connecte au serveur**, et pas l'inverse : ça marchera aussi une fois le serveur en ligne.
- **Aucune distribution sans action explicite** (bouton de l'app ou du boîtier). Le serveur rappelle mais ne distribue jamais tout seul.

### Organisation du code

```
distributeur/
├── shared/      logique pure, commune au navigateur et au serveur (testée)
│   └── src/     dates.js · recurrence.js (répétitions, modifications) · status.js · protocol.js
├── backend/     Node.js, Express, ws
│   └── src/
│       ├── server.js, create-server.js, app.js, config.js
│       ├── store/        stockage (json-store.js ; Supabase plus tard, même interface)
│       ├── routes/       API REST
│       ├── device/       ESP32 simulé (sim-device.js) et réel (ws-device.js)
│       ├── device-sync.js synchro avec l'ESP32 (stock, distributions du boîtier, heure, prochaine prise)
│       ├── dispenser.js  suivi d'une distribution (une à la fois, délai 6 s), historique
│       ├── scheduler.js  toutes les 30 s : prises manquées et rappels
│       └── app-socket.js temps réel vers les navigateurs (/ws/app)
├── frontend/    React 18 + Vite
│   └── src/     views/ (écrans) · modals/ (fenêtres) · components/ · state/ · api/ · styles/
└── ../Microcontroller/  esp32_wifi/ (ESP32) · uno_menu/ (Uno + LCD) · tests/ (tests du matériel)
```

### Protocole avec l'ESP32

Ce sont des lignes de texte terminées par `\n`, au même format sur la liaison série Uno ↔ ESP32. Référence complète : [shared/src/protocol.js](shared/src/protocol.js).

**L'ESP32 est le « cerveau » de la distribution.** Il fait tomber les pilules, vérifie chacune avec le capteur, recommence, débloque, abandonne un réservoir vide, et tient le stock (gardé en mémoire flash). Tout cela marche aussi sans serveur. Le serveur garde l'agenda et l'historique ; l'app affiche ce que fait l'ESP32.

| Sens | Message | Signification |
|---|---|---|
| serveur → ESP32 | `CMD:a,b,c` | distribuer a pilules A, b pilules B, c pilules C (0 à 10 chacune), demandé dans l'app |
| | `STK:A,30` | stock de A modifié dans l'app (recharge) |
| | `TIME:HH:MM` · `NEXT:HH:MM,a,b,c,clé` / `NEXT:NONE` | heure, prochaine prise du jour |
| ESP32 → serveur | `READY` puis `STOCK:a,b,c` | connexion ; `STOCK` aussi à chaque changement (-1 = inconnu) |
| | `START:a,b,c[,clé]` | distribution lancée sur le boîtier (clé = prise de l'agenda) |
| | `ACK:a,b,c` | commande `CMD` acceptée |
| | `PROG:A,2,3` | réservoir A : 2e pilule sur 3, **vue par le capteur** de la rampe |
| | `MISS:A,2,6` | 2e essai raté de suite sur 6 (aucune pilule vue) : l'ESP32 recommence |
| | `JAM:A` | trop d'essais ratés : déblocage (recul de 60° puis secousse de ±10°), puis un dernier essai |
| | `EMPTY:A` | toujours rien après le déblocage : réservoir A vide ou bloqué, on passe au suivant |
| | `SKIP:B` | réservoir B demandé mais moteur non branché |
| | `DONE` | fin de la distribution |
| | `ERR:FORMAT` / `ERR:QTY` / `ERR:BUSY` | commande refusée (`BUSY` : distribution en cours sur le boîtier) |
| | `OFF:a,b,c,s[,clé]` | distribution faite **hors ligne** il y a s secondes (envoyée à la reconnexion) |

Nombre d'essais : 3 essais ratés de suite avant le déblocage, 6 si le stock du réservoir est sous 3 (il reste peut-être une pilule coincée). Attention : si un capteur est mal réglé, chaque essai « raté » peut en réalité faire tomber une pilule.

**Stock.** L'ESP32 le décompte à chaque pilule vue et l'envoie (`STOCK`). Une recharge saisie dans l'app lui est envoyée (`STK`) ; s'il était hors ligne, elle l'emporte à sa reconnexion. Le simulateur (`DEVICE_MODE=sim`) se comporte de la même façon.

L'ESP32 se connecte en WebSocket à `ws://<adresse-du-serveur>:3000/ws/device?token=<DEVICE_TOKEN>`, avec `DEVICE_MODE=ws`.

**Menu du boîtier** (Uno + LCD, 3 options : *Next dose*, *Manual drop*, *Stock*). L'ESP32 traite lui-même les demandes, en ligne comme hors ligne, et prévient le serveur (`START`) :

| Sens | Message | Signification |
|---|---|---|
| Uno → ESP32 | `REQ:a,b,c` · `REQ:NEXT` | distribution manuelle · prochaine prise de l'agenda |
| | `STK:A,25` | stock du réservoir A corrigé sur le boîtier |
| | `SYNC` | l'Uno vient de démarrer : l'ESP32 renvoie l'état tout de suite |
| | `CAL:A` · `STOP` | calibration du moteur A · arrêt de la calibration (bouton) |
| ESP32 → Uno | `CAL:A,OK` / `FAIL` / `STOP` / `NOMOTOR` / `NOSENSOR` | résultat de la calibration |
| ESP32 → Uno | `NAK:CODE` | demande refusée (`NONE`, `NOTHING`, `QTY`) |
| | `NET:1` / `NET:0` | connecté au serveur / mode hors ligne |
| | état complet toutes les 5 s | `NET`, `TIME` (l'ESP32 tient l'heure, même hors ligne), `NEXT` (sans la clé), `STOCK` |
| | `ACK`, `PROG`, `MISS`, `JAM`, `EMPTY`, `SKIP`, `DONE` | progression, affichée comme dans l'app |

Pendant une distribution (même lancée depuis l'app), l'écran montre la progression de chaque réservoir sur la 1re ligne (`A2/2✓ B0/1✗`) et le dernier événement sur la 2e (`A✓ pill 2/3`, `A✗ retry 2/6`, `A: unjamming...`, `A✗ empty/jammed`).

**Calibration** (menu *Calibrate*, moteur A, B ou C). La position de repos doit être la partie tournante un peu après le trou. Le moteur avance très lentement, pas à pas, jusqu'à ce que le capteur voie tomber une pilule, puis avance encore de `decalageDeg` (5° par défaut, réglable pour chaque moteur dans `res[]` de `esp32_wifi.ino`). Sans pilule en un tour : `FAIL`. Utile après un blocage. La pilule tombée est décomptée du stock.

**Wi-Fi** (menu *Wi-Fi*). Ligne 1 : le réseau connecté, avec ✓ quand le serveur est joint (*Searching Wi-Fi* pendant la recherche, *Wi-Fi off* hors ligne). Ligne 2 : les choix, l'astérisque marque le choix actuel. Le choix est gardé en mémoire flash.

| Choix | Effet |
|---|---|
| *Auto* | L'ESP32 cherche les réseaux en arrière-plan et prend le réseau connu (`RESEAUX[]`) qui capte le mieux |
| un réseau | Toujours ce réseau : connexion directe, sans recherche (marche aussi pour un réseau masqué) |
| *Offline* | Wi-Fi éteint : le boîtier fonctionne seul (distribution, stock, calibration) et envoie son journal au serveur quand on repasse en ligne |

**Mode hors ligne.** Sans Wi-Fi ou sans serveur, l'ESP32 continue : il distribue la dernière prochaine prise connue ou les pilules demandées, et tient le stock. Chaque distribution est notée en mémoire flash et envoyée au serveur dès la reconnexion (`OFF`) : l'historique se met à jour, et une prise distribuée hors ligne reste « prise » même si le serveur l'avait entre-temps notée « manquée ». Si l'ESP32 a redémarré entre-temps, l'heure exacte est perdue : la distribution est notée à l'heure de la reconnexion.

## Connecter le vrai ESP32

Programmes : [Code/Microcontroller/esp32_wifi/](../Microcontroller/esp32_wifi/) pour l'ESP32, [Code/Microcontroller/uno_menu/](../Microcontroller/uno_menu/) pour l'Uno.

Programmes de test du matériel ([Code/Microcontroller/tests/](../Microcontroller/tests/)), à utiliser un par un en cas de doute : `test_uno_lcd_encodeur` (Uno, écran, encodeur), `test_liaison_esp32` + `test_liaison_uno` (liaison série dans les deux sens), `test_tension_gpio4` (tension du pont diviseur, mesurée par l'ESP32).

1. **Serveur.** Dans `backend/.env` : `DEVICE_MODE=ws` et un `DEVICE_TOKEN` choisi (lettres et chiffres). Lance `npm start` (ou `npm run dev`) et note l'adresse IP affichée (`depuis le téléphone : http://192.168.x.x:3000`).
2. **Pare-feu.** Le port 3000 doit être ouvert sur le réseau privé (voir [Utiliser l'application depuis le téléphone](#utiliser-lapplication-depuis-le-téléphone)). Si le téléphone ouvre l'app, l'ESP32 pourra aussi joindre le serveur.
3. **Arduino IDE.** Installe le support ESP32 (*Gestionnaire de cartes* → « esp32 » d'Espressif) et la bibliothèque **WebSockets** de Markus Sattler (*Gestionnaire de bibliothèques*).
4. **Identifiants.** Copie `Code/Microcontroller/esp32_wifi/secrets.example.h` en `secrets.h` dans le même dossier. Remplis la liste `RESEAUX[]` : un réseau Wi-Fi (**2,4 GHz**) par ligne, avec son mot de passe, l'IP du PC **sur ce réseau** et le port. Le menu *Wi-Fi* du boîtier choisit ensuite le réseau (ou *Auto*, ou *Offline*). Mets aussi le même `DEVICE_TOKEN` que dans `.env`. Ce fichier n'est jamais commité.
5. **Téléversement.** Téléverse `esp32_wifi.ino` sur l'ESP32 (carte « ESP32 Dev Module »), puis `uno_menu.ino` sur l'Uno.
6. **Vérification.** Moniteur série de l'ESP32 à 115200 bauds : `Wi-Fi "…" connecte, IP …`, puis `Connecte au serveur`. La LED bleue reste allumée (elle clignote tant que la connexion n'est pas établie). Dans l'en-tête de l'app, l'indicateur affiche « ESP32 connecté ». Le LCD affiche l'heure et la prochaine prise.

| Problème | Solution |
|---|---|
| La LED clignote, pas de `Wi-Fi connecte` | `Aucun reseau connu` : nom mal écrit (majuscules, espaces) ou réseau 5 GHz. Sinon, mauvais mot de passe. Les réseaux d'école (eduroam) ne marchent pas : utilise le partage de connexion du téléphone, pour le PC **et** l'ESP32 |
| Wi-Fi connecté, mais jamais `Connecte au serveur` | Vérifie l'IP du PC indiquée pour ce réseau dans `RESEAUX[]` (elle change d'un réseau à l'autre, et parfois d'un jour à l'autre), que le serveur tourne, `DEVICE_MODE=ws` et le pare-feu |
| Journal série de l'app : « Connexion refusée (jeton invalide) » | `DEVICE_TOKEN` différent entre `secrets.h` et `.env` |
| LCD : « Server offline » | L'ESP32 n'est pas connecté au serveur, ou l'Uno ne reçoit rien (câblage RX/TX) |

### API REST

| Requête | Rôle |
|---|---|
| `GET /api/state` | état complet : réservoirs, réglages, agenda, appareil, distribution en cours |
| `GET /api/occurrences?from=AAAA-MM-JJ&to=AAAA-MM-JJ` | prises de la période, avec leur statut |
| `POST /api/series` | nouvelle prise (éventuellement répétée) |
| `PATCH /api/occurrences/:clé` `{ scope, data }` | modifier une prise (`one`, `following` ou `all`) |
| `DELETE /api/occurrences/:clé?scope=…` | supprimer une prise |
| `POST /api/occurrences/:clé/skip` · `/snooze` | sauter une prise · reporter le rappel |
| `PUT /api/reservoirs/:index` · `PUT /api/settings` | modifier un réservoir · les réglages |
| `GET /api/history` · `DELETE /api/history` | historique · l'effacer |
| `POST /api/dispense` `{ qty }` ou `{ key }` | lancer une distribution (réponse 202, progression via `/ws/app`) |
| `POST /api/reset` | revenir aux données d'exemple |

Les erreurs sont renvoyées en JSON `{ "error": "message en français" }`.

---

## Tests

```bash
npm test
```

- `shared/` : règles de répétition, modifications avec portée, statuts, protocole.
- `backend/` : API, stockage, simulateur, distribution de bout en bout (pannes comprises), ESP32 réel simulé par le test, planificateur, service de l'interface.

## Dépannage

| Problème | Solution |
|---|---|
| `Le port 3000 est déjà utilisé` | Un autre serveur tourne déjà (souvent un `npm run dev` oublié dans un autre terminal). Ferme-le, ou change `PORT` dans `backend/.env` |
| « Serveur injoignable » dans l'en-tête | Le backend est arrêté. Relance `npm run dev` ou `npm start` |
| Page « L’interface n’est pas encore compilée » sur le port 3000 | Lance `npm run build`, puis recharge la page |
| Page « Mode développement » sur le port 3000 | Normal avec `npm run dev`. Ouvre http://localhost:5173 |
| `npm install` échoue avec `Cannot read properties of null (reading 'edgesOut')` | Bug connu de npm 10 avec Vite 8. Le projet fixe Vite en version 7 (champ `overrides` du `package.json`). Ne retire pas ce champ |
| Pas de son pour les rappels | Les navigateurs n'autorisent le son qu'après un premier clic sur la page |

## Mise en ligne

Tout est prêt (mot de passe, HTTPS, `Dockerfile`, ESP32 en `wss://`). Marche à suivre : [DEPLOIEMENT.md](DEPLOIEMENT.md).
