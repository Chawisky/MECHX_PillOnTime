// Modèle de configuration. COPIE ce fichier en « secrets.h » (dans le même dossier)
// et remplis tes valeurs. secrets.h n'est jamais commité (voir .gitignore).

#pragma once

// Réseaux Wi-Fi connus (2,4 GHz uniquement : l'ESP32 ne voit pas les réseaux 5 GHz).
// L'ESP32 se connecte à celui qui capte le mieux. Un réseau par ligne :
//   { "nom du Wi-Fi", "mot de passe", "adresse IP du PC sur CE réseau", port }
// L'adresse du PC change d'un réseau à l'autre : sur chaque réseau, lance « npm start »
// et recopie l'adresse de la ligne « depuis le téléphone : http://192.168.x.x:3000 ».
// (Partage de connexion iPhone : souvent 172.20.10.x · Android : souvent 192.168.43.x ou 10.x.x.x)
const ReseauWifi RESEAUX[] = {
  { "nom-du-wifi",     "mot-de-passe-du-wifi", "192.168.1.23", 3000 },
  // { "Partage iPhone", "mot-de-passe",         "172.20.10.2",  3000 },
};

// Serveur EN LIGNE (voir Code/App/DEPLOIEMENT.md) : décommente et mets le nom de domaine,
// sans https:// ni / final. L'ESP32 s'y connecte alors en wss:// (port 443) depuis n'importe
// quel réseau de la liste, et les adresses IP ci-dessus ne servent plus.
// #define SERVEUR_EN_LIGNE "mon-distributeur.up.railway.app"

// Doit être identique à DEVICE_TOKEN dans backend/.env (lettres et chiffres uniquement)
#define DEVICE_TOKEN "change-moi"
