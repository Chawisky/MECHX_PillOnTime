# Mise en ligne

Objectif : l'application accessible partout en HTTPS (`https://mon-distributeur…`), et l'ESP32 connecté
au serveur en ligne plutôt qu'au PC.

Tout est prêt dans le code : il reste à choisir un hébergeur, créer le service et remplir les variables.

## Ce dont le serveur a besoin

| Besoin | Pourquoi |
|---|---|
| Un serveur Node **toujours allumé** | L'ESP32 reste connecté en WebSocket, et le planificateur vérifie les prises toutes les 30 s. Les hébergeurs « serverless » (Vercel, Netlify) ne conviennent pas. |
| Un **disque persistant** monté sur `/data` | Les données sont dans `/data/db.json`. Sans disque persistant, elles sont perdues à chaque redémarrage ou mise à jour. |
| **Une seule instance** | Les données et la distribution en cours sont en mémoire : ne jamais lancer 2 copies du serveur. |

Le `Dockerfile` à la racine construit l'interface et lance le serveur. La plupart des hébergeurs savent l'utiliser tel quel.

## Variables d'environnement

À saisir dans le tableau de bord de l'hébergeur (jamais dans le code ni dans Git) :

| Variable | Valeur |
|---|---|
| `APP_PASSWORD` | Mot de passe pour ouvrir l'application. **Obligatoire en ligne**, sinon n'importe qui peut distribuer. |
| `SESSION_SECRET` | Longue chaîne aléatoire (voir ci-dessous). Signe les sessions ; la changer déconnecte tout le monde. |
| `DEVICE_TOKEN` | Jeton de l'ESP32, long et aléatoire. Le même que dans `secrets.h`. |

Déjà réglées par le `Dockerfile` (à ne changer que si besoin) : `NODE_ENV=production`, `PORT=3000`,
`TZ=Europe/Paris`, `DEVICE_MODE=ws`, `TRUST_PROXY=1`, `DATA_FILE=/data/db.json`.

Pour générer une valeur aléatoire (à faire deux fois : `SESSION_SECRET` et `DEVICE_TOKEN`) :

```bash
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
```

## Hébergeur conseillé : Railway

Simple, accepte le `Dockerfile`, les WebSockets et les disques persistants (environ 5 $ par mois).

1. Mettre le projet sur GitHub, dans un dépôt **privé**. `.env`, `secrets.h` et `backend/data/` sont exclus par `.gitignore`.
2. Sur [railway.com](https://railway.com) : *New Project* → *Deploy from GitHub repo* → choisir le dépôt. Dans *Settings* → *Root Directory*, indiquer `Code/App` : Railway y trouve le `Dockerfile` et `railway.json`.
3. Onglet *Variables* : ajouter `APP_PASSWORD`, `SESSION_SECRET` et `DEVICE_TOKEN`.
4. Clic droit sur le service → *Attach volume* → point de montage **`/data`**.
5. *Settings* → *Networking* → *Generate Domain* : on obtient `https://xxx.up.railway.app`.
   Le contrôle de santé (`/api/health`) et le redémarrage automatique sont déjà réglés par `railway.json`.
   Ne pas augmenter le nombre de *replicas* : une seule copie du serveur.
6. Ouvrir l'adresse : l'écran de connexion s'affiche. Le journal de démarrage doit indiquer « accès protégé par mot de passe ».

Autres hébergeurs qui conviennent, avec les mêmes étapes : **Render** (offre payante, à cause du disque ;
l'offre gratuite s'endort après 15 min et n'a pas de disque) et **Fly.io** (avec un volume).

## Connecter l'ESP32 au serveur en ligne

Dans `Code/Microcontroller/esp32_wifi/secrets.h`, décommenter la ligne `SERVEUR_EN_LIGNE` et y mettre le domaine :

```c
#define SERVEUR_EN_LIGNE "xxx.up.railway.app"   // le domaine, sans https:// ni / à la fin
#define DEVICE_TOKEN "le-même-que-sur-railway"
```

La connexion est alors chiffrée (wss://, port 443). La liste `RESEAUX[]` reste utile pour les noms et
mots de passe Wi-Fi ; les adresses IP qu'elle contient sont ignorées.

Téléverser, puis vérifier dans le moniteur série (115200 bauds) :
`Wi-Fi "…" connecte, IP … -> serveur wss://xxx.up.railway.app` puis `Connecte au serveur`.
Dans l'app, la pastille de l'en-tête passe à « ESP32 connecté ».

L'ESP32 n'a plus besoin d'être sur le même réseau que le PC : n'importe quel Wi-Fi de la liste `RESEAUX[]`, avec accès à Internet, convient.

## Revenir en local

Recommenter la ligne `SERVEUR_EN_LIGNE` dans `secrets.h` (l'ESP32 reprend alors l'adresse IP du PC indiquée pour chaque réseau), téléverser, puis lancer `npm run dev` ou `npm start`.

## Sécurité : ce qui est fait, ce qui reste

- Fait : HTTPS de bout en bout, mot de passe pour l'app (cookie de session signé, `HttpOnly`, `Secure`),
  jeton pour l'ESP32, essais de mot de passe ralentis (1 s par erreur).
- Limite connue : l'ESP32 chiffre la connexion mais ne vérifie pas le certificat du serveur
  (il faudrait y embarquer le certificat racine de l'hébergeur). Suffisant pour un projet étudiant.
- Plus tard : comptes utilisateurs et stockage Supabase.

## Option gratuite : garder le serveur à la maison

Un PC ou un Raspberry Pi toujours allumé fait tourner `npm start`, et un **Cloudflare Tunnel** le rend
accessible en HTTPS sans ouvrir de port sur la box (gratuit, mais il faut un nom de domaine géré par Cloudflare).
Mêmes variables `APP_PASSWORD` et `SESSION_SECRET` dans `backend/.env`, avec `TRUST_PROXY=1`.
