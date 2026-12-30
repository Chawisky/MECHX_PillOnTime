// Protocole texte entre le serveur et l'ESP32 : une ligne par message, terminée par '\n'.
//
// L'ESP32 est le « cerveau » de la distribution : il fait les essais, débloque, abandonne et tient
// le stock (il fonctionne aussi hors ligne). Le serveur gère l'agenda et enregistre l'historique.
//
// serveur -> ESP32
//   CMD:a,b,c              distribuer a pilules A, b pilules B, c pilules C (demande de l'app)
//   TIME:HH:MM             heure
//   NEXT:HH:MM,a,b,c,clé   prochaine prise du jour (ou NEXT:NONE)
//   STOCK:a,b,c            stock connu du serveur, à la connexion (sert si l'ESP32 ne connaît pas le sien)
//   STK:A,30               stock du réservoir A modifié dans l'app (recharge)
//
// ESP32 -> serveur
//   READY                  connexion
//   ACK:a,b,c              commande CMD acceptée
//   START:a,b,c[,clé]      distribution lancée sur le boîtier (clé = prise de l'agenda)
//   PROG:A,2,3             2e pilule de A sur 3, VUE par le capteur
//   MISS:A,2,6             2e essai raté de suite sur 6 pour A (aucune pilule vue) : nouvel essai
//   JAM:A                  trop d'essais ratés : déblocage (recul de 60° + secousse), puis un dernier essai
//   EMPTY:A                toujours rien après le déblocage : réservoir A vide ou bloqué, on passe au suivant
//   SKIP:B                 réservoir B demandé mais moteur non branché
//   DONE                   fin de la distribution
//   ERR:FORMAT / ERR:QTY / ERR:BUSY   commande refusée
//   STOCK:a,b,c            stock réel, après chaque changement (-1 = inconnu)
//   OFF:a,b,c,s[,clé]      distribution faite HORS LIGNE il y a s secondes (envoyée à la reconnexion)

export const LETTRES = 'ABC';
export const QTE_MAX = 10; // comme QTE_MAX côté ESP32
export const ESP_TIMEOUT_MS = 6000; // délai max sans message de l'ESP32 pendant une distribution

/** Messages d'erreur d'une distribution (repris de ERR_TXT dans le prototype). */
export const DISPENSE_ERRORS = {
  'ERR:QTY': 'L’ESP32 a refusé la quantité demandée (ERR:QTY).',
  'ERR:FORMAT': 'L’ESP32 n’a pas compris la commande (ERR:FORMAT).',
  TIMEOUT: 'L’ESP32 ne répond plus depuis 6 s pendant la distribution (Timeout).',
  NO_RESPONSE: 'Aucune réponse de l’ESP32. Vérifie l’alimentation et le câblage TX/RX (No response).',
  'ERR:BUSY': 'L’ESP32 était déjà en train de distribuer (lancé depuis le boîtier).',
  OFFLINE: 'L’ESP32 n’est pas connecté. Vérifie qu’il est allumé et sur le même réseau Wi-Fi.',
};

const isQty = (n) => Number.isInteger(n) && n >= 0 && n <= QTE_MAX;
const isTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const pad2 = (n) => String(n).padStart(2, '0');

// ---------- Construction des messages ----------

/** [a, b, c] -> 'CMD:a,b,c'. Lève une erreur si les quantités sont invalides. */
export function buildCmd(qty) {
  if (!Array.isArray(qty) || qty.length !== 3 || !qty.every(isQty)) {
    throw new RangeError(`Quantités invalides : ${JSON.stringify(qty)} (3 entiers de 0 à ${QTE_MAX})`);
  }
  return `CMD:${qty.join(',')}`;
}

/** 'TIME:HH:MM' (heure locale du serveur) */
export const buildTime = (date) => `TIME:${pad2(date.getHours())}:${pad2(date.getMinutes())}`;

/** 'NEXT:HH:MM,a,b,c,clé' pour la prochaine prise, ou 'NEXT:NONE' */
export const buildNext = (occ) => (occ ? `NEXT:${occ.time},${occ.qty.join(',')},${occ.key}` : 'NEXT:NONE');

/** 'STOCK:a,b,c' (stock des 3 réservoirs) */
export const buildStock = (reservoirs) => `STOCK:${reservoirs.map((r) => r.stock).join(',')}`;

/** 'STK:A,30' (stock d'un réservoir modifié dans l'app) */
export const buildStk = (index, stock) => `STK:${LETTRES[index]},${stock}`;

// ---------- Analyse des messages ----------

// "a,b,c" -> [a, b, c] (entiers, signe autorisé), ou null si le format est faux.
function parseTriple(parts) {
  if (parts.length !== 3 || !parts.every((x) => /^-?\d+$/.test(x.trim()))) return null;  // (signe : STOCK:-1 = inconnu)
  return parts.map((x) => parseInt(x, 10));
}

// Message de la forme 'TYPE:A' -> { letter, index }
function parseLetter(raw, type) {
  const m = new RegExp(`^${type}:([ABC])$`).exec(raw);
  return m && { type, letter: m[1], index: LETTRES.indexOf(m[1]), raw };
}

/**
 * Analyse une ligne du protocole. Tous les résultats contiennent `raw` (la ligne nettoyée).
 *
 *   READY, DONE          -> { type }
 *   ERR:QTY              -> { type: 'ERR', code: 'QTY' }
 *   ACK:2,0,1            -> { type: 'ACK', qty: [2, 0, 1] }
 *   PROG:A,2,3           -> { type: 'PROG', letter: 'A', index: 0, current: 2, total: 3 }
 *   START:1,0,2,clé      -> { type: 'START', qty: [1, 0, 2], key: 'clé' }   (key: null si absente)
 *   PROG:A,2,3           -> { type: 'PROG', letter: 'A', index: 0, current: 2, total: 3 }
 *   MISS:A,2,6           -> { type: 'MISS', letter: 'A', index: 0, attempt: 2, max: 6 }
 *   JAM:A, EMPTY:A, SKIP:A  -> { type, letter: 'A', index: 0 }
 *   CMD:1,2,3            -> { type: 'CMD', qty: [1, 2, 3] }   (qty: null si le format est faux)
 *   STK:A,25             -> { type: 'STK', index: 0, stock: 25 }
 *   OFF:1,0,0,90,clé     -> { type: 'OFF', qty: [1, 0, 0], ago: 90, key: 'clé' }   (key: null si absente)
 *   TIME:08:30           -> { type: 'TIME', time: '08:30' }
 *   NEXT:12:00,1,0,0,clé -> { type: 'NEXT', time: '12:00', qty: [1, 0, 0], key: 'clé' }   (NEXT:NONE -> time: null)
 *   STOCK:12,-1,0        -> { type: 'STOCK', stock: [12, -1, 0] }   (-1 = inconnu)
 *   autre chose          -> { type: 'UNKNOWN' }
 *
 * Pour CMD, les quantités hors bornes sont renvoyées telles quelles : c'est à
 * l'appareil (ou au simulateur) de répondre ERR:QTY.
 */
export function parseLine(line) {
  const raw = String(line ?? '').trim();
  const unknown = { type: 'UNKNOWN', raw };
  if (raw === 'READY' || raw === 'DONE') return { type: raw, raw };

  const sep = raw.indexOf(':');
  if (sep < 0) return unknown;
  const type = raw.slice(0, sep);
  const body = raw.slice(sep + 1);
  const parts = body.split(',');

  switch (type) {
    case 'ERR':
      return body ? { type, code: body, raw } : unknown;

    case 'ACK': {
      const qty = parseTriple(parts);
      return qty ? { type, qty, raw } : unknown;
    }

    case 'PROG': {
      const m = /^PROG:([ABC]),(\d+),(\d+)$/.exec(raw);
      return m ? { type, letter: m[1], index: LETTRES.indexOf(m[1]), current: +m[2], total: +m[3], raw } : unknown;
    }

    case 'START': {
      const qty = parseTriple(parts.slice(0, 3));
      return qty && parts.length <= 4 ? { type, qty, key: parts[3] || null, raw } : unknown;
    }

    case 'MISS': {
      const m = /^MISS:([ABC]),(\d+),(\d+)$/.exec(raw);
      return m ? { type, letter: m[1], index: LETTRES.indexOf(m[1]), attempt: +m[2], max: +m[3], raw } : unknown;
    }

    case 'JAM':
    case 'EMPTY':
    case 'SKIP':
      return parseLetter(raw, type) || unknown;

    case 'CMD':
      return { type, qty: parseTriple(parts), raw };

    case 'STK': {
      const m = /^STK:([ABC]),(\d+)$/.exec(raw);
      return m ? { type, letter: m[1], index: LETTRES.indexOf(m[1]), stock: +m[2], raw } : unknown;
    }

    case 'OFF': {
      const qty = parseTriple(parts.slice(0, 3));
      const ago = /^\d+$/.test(parts[3] ?? '') ? +parts[3] : null;
      return qty && ago !== null && parts.length <= 5 ? { type, qty, ago, key: parts[4] || null, raw } : unknown;
    }

    case 'TIME':
      return isTime(body) ? { type, time: body, raw } : unknown;

    case 'NEXT': {
      if (body === 'NONE') return { type, time: null, qty: null, key: null, raw };
      const qty = parseTriple(parts.slice(1, 4));
      return isTime(parts[0]) && qty && parts.length <= 5 ? { type, time: parts[0], qty, key: parts[4] || null, raw } : unknown;
    }

    case 'STOCK': {
      const stock = parseTriple(parts);
      return stock ? { type, stock, raw } : unknown;
    }

    default:
      return unknown;
  }
}
