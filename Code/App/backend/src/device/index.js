// Choix de la liaison selon DEVICE_MODE : sim (ESP32 simulé) ou ws (vrai ESP32).

import { SimDevice } from './sim-device.js';
import { WsDevice } from './ws-device.js';

export function createDevice(config, { store, simTiming } = {}) {
  if (config.deviceMode === 'ws') return new WsDevice({ token: config.deviceToken });
  return new SimDevice({ store, timing: simTiming });
}
