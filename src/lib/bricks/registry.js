// Brick model registry: one entry per generation of programmable LEGO brick
// (NXT now; EV3, SPIKE… later). Everything in the UI that only works on some
// models is gated by what the model declares here, so a model never shows a
// tab, button, block, sensor or port it doesn't have.
//
// registerBrick(id, {
//   title: string,                       // i18n key or plain text
//   transports: { [kind]: TransportClass }, // kinds: serial | usb | ble | sim …
//   create(transport): client,           // the driver (see CLIENT CONTRACT)
//   motorPorts: ['A', 'B', 'C'],         // index in this array = motor port number
//   sensorPorts: 4,
//   sensors: ['touch', …],               // sensor driver ids from lib/sensors.js
//   features: ['files', …],              // capabilities, see FEATURES
//   diagram?: 'nxt',                     // wiring picture for the wizard, if there is one
//   sensorDrivers?: { id: driver },      // the model's own sensor drivers (lib/sensors.js format)
//   programExt?: ['rxe', …],             // program files the Files tab can start
//   beta?: true,                         // not yet tested on real hardware: marked in the UI
// })
//
// CLIENT CONTRACT — what the app calls on conn.nxt (the connected client):
//   always:     connect(), disconnect(), ondisconnect, onunsolicited,
//               getDeviceInfo() → { name, btAddress?, freeFlash? }, getFirmwareVersion?(),
//               stopAllMotors()
//   motors:     setMotor(port, power)           (power -100..100)
//   tacho:      setMotor(port, power, degrees), getOutputState(port) →
//               { power, runState, rotationCount }, resetMotorPosition(port, relative)
//   tone:       playTone(hz, ms), stopSound()
//   sensors:    whatever the model's sensor drivers use (configure/read)
//   + one group per feature below.
//
// FEATURES
//   motors      motor ports, driving, Motors tab
//   tacho       motors with rotation sensors: turn by degrees, angle readout
//   sensors     sensor ports, Sensors tab
//   tone        beep / notes, Sound tab
//   battery     battery voltage
//   soundFiles  playSoundFile(name, loop) — sound files stored on the brick
//   files       listFiles, uploadFile, downloadFile, deleteFile — Files tab
//   programs    startProgram, stopProgram, getCurrentProgramName
//   mailbox     messageWrite, messageRead — Mailbox tab and blocks
//   rename      setBrickName(name)
//   lejos       leJOS MINDdroid program on the brick (sendAction, SAY_TEXT…)
//   i2cDetect   detectI2c(port) — finds the ultrasonic sensor
//   sensorDetect detectSensor(port) → sensor ids that fit what is plugged in
//   sounds      playSound(n) — built-in sounds by number, 1..client.soundCount
//   volume      setVolume(0..100 %)
//   balance     setBalancing(on) — self-balancing robot mode
//   packetLog   client.traffic: last packets [{ dir: 'tx'|'rx', hex, at }] (new protocols, debugging)
//
// `need` in can()/brickHas(): a feature, 'sensor:<id>', 'a|b' (any of them) or an array (all).

/** Client methods each feature requires (checked by tests for every model). */
export const CONTRACT = {
  always: ['connect', 'disconnect', 'getDeviceInfo', 'stopAllMotors'],
  motors: ['setMotor'],
  tacho: ['getOutputState', 'resetMotorPosition'],
  tone: ['playTone', 'stopSound'],
  battery: ['getBatteryMv'],
  soundFiles: ['playSoundFile'],
  files: ['listFiles', 'uploadFile', 'downloadFile', 'deleteFile'],
  programs: ['startProgram', 'stopProgram', 'getCurrentProgramName'],
  mailbox: ['messageWrite', 'messageRead'],
  rename: ['setBrickName'],
  lejos: ['sendAction'],
  i2cDetect: ['detectI2c'],
  sensorDetect: ['detectSensor'],
  sounds: ['playSound'],
  volume: ['setVolume'],
  balance: ['setBalancing'],
  packetLog: [],
};

export const BRICKS = {};

export function registerBrick(id, def) {
  BRICKS[id] = { id, motorPorts: [], sensorPorts: 0, sensors: [], features: [], ...def };
  BRICKS[id].features = new Set(BRICKS[id].features);
}

export const brickIds = () => Object.keys(BRICKS);

/** Does `brick` support `need`? need: feature name, 'sensor:<id>', 'a|b' (any) or an array (all). */
export function brickHas(brick, need) {
  if (!need) return true;
  if (!brick) return false;
  if (Array.isArray(need)) return need.every((n) => brickHas(brick, n));
  if (need.includes('|')) return need.split('|').some((n) => brickHas(brick, n));
  if (need.startsWith('sensor:')) return brick.sensors.includes(need.slice(7));
  return brick.features.has(need);
}

