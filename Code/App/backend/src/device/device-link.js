// Interface commune aux deux liaisons avec le distributeur (simulé ou réel).
//
//   link.send(line, opts)  envoie une ligne au distributeur (ex. 'CMD:2,0,1'). Renvoie false si hors ligne.
//                          opts.quiet : ne pas l'écrire dans le journal série
//   link.state()           { mode: 'sim'|'ws', connected: bool, since: timestamp|null }
//   link.start() / stop()  démarrage / arrêt
//
// Événements (link.on(...)) :
//   'line'    (line)             ligne reçue du distributeur (ex. 'PROG:A,1,2')
//   'state'   (state)            changement de connexion
//   'serial'  ({ dir, txt })     tout ce qui passe, pour le journal série (dir = in | out | sys)

import { EventEmitter } from 'node:events';

export class DeviceLink extends EventEmitter {
  constructor(mode) {
    super();
    this.setMaxListeners(0);
    this.mode = mode;
    this.connected = false;
    this.since = null;
  }

  state() {
    return { mode: this.mode, connected: this.connected, since: this.since };
  }

  /** À appeler par les sous-classes quand la connexion change. */
  setConnected(connected, now = Date.now()) {
    if (connected === this.connected) return;
    this.connected = connected;
    this.since = connected ? now : null;
    this.emit('state', this.state());
  }

  /** Ligne reçue du distributeur : journal + événement 'line'. */
  receiveLine(line) {
    this.emit('serial', { dir: 'in', txt: line });
    this.emit('line', line);
  }

  /** Message d'information pour le journal (connexion, erreurs…). */
  log(txt) {
    this.emit('serial', { dir: 'sys', txt });
  }

  /** Envoi d'une ligne : à compléter par les sous-classes (transmit). */
  send(line, { quiet = false } = {}) {
    if (!this.connected) {
      if (!quiet) this.log(`Non envoyé (hors ligne) : ${line}`);
      return false;
    }
    // quiet : messages d'information répétés (TIME, NEXT) qu'on ne met pas dans le journal
    if (!quiet) this.emit('serial', { dir: 'out', txt: line });
    this.transmit(line);
    return true;
  }

  // eslint-disable-next-line no-unused-vars
  transmit(line) {
    throw new Error('transmit() non implémenté');
  }

  start() {}
  stop() {}
}
