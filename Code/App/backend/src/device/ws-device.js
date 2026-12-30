// Vrai ESP32, connecté au serveur en WebSocket sur /ws/device?token=DEVICE_TOKEN.
// C'est l'ESP32 qui se connecte (pour que ça marche aussi une fois le serveur en ligne).
//
// Même protocole texte que la liaison série : une ligne par message, terminée par '\n'.
// Un seul ESP32 à la fois : une nouvelle connexion remplace l'ancienne.

import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';
import { DeviceLink } from './device-link.js';

// Ping régulier pour détecter un ESP32 parti sans prévenir (courant coupé, Wi-Fi perdu) :
// sans réponse au ping suivant, il est déclaré déconnecté, soit en 5 à 10 s.
const HEARTBEAT_MS = 5000;

/** Compare deux textes en temps constant (évite de deviner le jeton caractère par caractère). */
function sameToken(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export class WsDevice extends DeviceLink {
  /**
   * @param {object} opts
   * @param {string} opts.token          jeton attendu (DEVICE_TOKEN)
   * @param {number} [opts.heartbeatMs]
   */
  constructor({ token, heartbeatMs = HEARTBEAT_MS }) {
    super('ws');
    if (!token) throw new Error('DEVICE_TOKEN est obligatoire en mode ws');
    this.token = token;
    this.heartbeatMs = heartbeatMs;
    this.wss = new WebSocketServer({ noServer: true });
    this.ws = null;
    this.buf = '';
  }

  start() {
    this.log('En attente de l’ESP32 sur /ws/device');
  }

  stop() {
    clearInterval(this.heartbeat);
    if (this.ws) this.ws.terminate();
    this.wss.close();
    this.setConnected(false);
  }

  /** Appelé par le serveur HTTP pour une requête d'upgrade vers /ws/device. */
  handleUpgrade(req, socket, head, url) {
    if (!sameToken(url.searchParams.get('token') ?? '', this.token)) {
      this.log(`Connexion refusée (jeton invalide) depuis ${req.socket.remoteAddress}`);
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      return;
    }
    this.wss.handleUpgrade(req, socket, head, (ws) => this.attach(ws, req.socket.remoteAddress));
  }

  attach(ws, address) {
    if (this.ws) {
      // On remplace sans repasser par "déconnecté" (pas de clignotement de l'état).
      this.log('Nouvelle connexion de l’ESP32 : l’ancienne est fermée');
      const old = this.ws;
      this.ws = null; // son événement 'close' sera ignoré
      clearInterval(this.heartbeat);
      old.terminate();
    }
    this.ws = ws;
    this.buf = '';
    ws.isAlive = true;
    ws.on('pong', () => (ws.isAlive = true));
    ws.on('message', (data) => this.onData(String(data)));
    ws.on('close', () => {
      if (this.ws !== ws) return; // déjà remplacée
      this.detach(ws);
      this.log('ESP32 déconnecté');
    });
    ws.on('error', (e) => this.log('Erreur WebSocket ESP32 : ' + e.message));

    clearInterval(this.heartbeat);
    this.heartbeat = setInterval(() => {
      if (!ws.isAlive) {
        this.log('ESP32 muet depuis trop longtemps : connexion coupée');
        return ws.terminate();
      }
      ws.isAlive = false;
      ws.ping();
    }, this.heartbeatMs);

    this.log(`ESP32 connecté (${address})`);
    this.setConnected(true);
  }

  detach(ws) {
    if (this.ws !== ws) return;
    clearInterval(this.heartbeat);
    this.ws = null;
    this.setConnected(false);
  }

  /** Découpe le texte reçu en lignes (un message peut contenir plusieurs lignes, ou un morceau). */
  onData(txt) {
    if (!txt.includes('\n')) {
      // Message sans fin de ligne : on le considère comme une ligne complète (comme le prototype).
      const line = (this.buf + txt).trim();
      this.buf = '';
      if (line) this.receiveLine(line);
      return;
    }
    this.buf += txt;
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).replace(/\r$/, '').trim();
      this.buf = this.buf.slice(i + 1);
      if (line) this.receiveLine(line);
    }
  }

  transmit(line) {
    this.ws.send(line + '\n');
  }
}
