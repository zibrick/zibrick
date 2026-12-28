// Brick model registry: one entry per kind of brick, hub or controller (LEGO, Xiaomi, Sphero,
// micro:bit cars…; the list: lib/bricks/index.js). Everything in the UI that only works on some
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
//   soundExt?: 'rso' | 'rsf',            // sound files on the brick (feature soundFiles; lib/rsound.js)
//   kindLabels?: { usb: { icon, label, hint } }, // how the Connect menu names a way of connecting (default by kind)
//   beta?: true,                         // not yet tested on real hardware: marked in the UI
//   family: 'spike',                     // group in the model menu, see FAMILIES
//   nameMax?: 15,                        // longest brick name for 'rename'
//   batteryLevels?: { low, ok },         // 'battery': mV below which it is empty / getting low (default 6×AA)
//   portNames?: ['A', …],                // names of the sensor ports (default 1, 2, 3…)
//   programFeatures?: ['motors', …],     // hubPrograms: what a program on the brick can do
//                                        // beyond `features` (decides which blocks appear)
//   hub?: { matrix, speaker },           // hubPrograms: what the brick has, for the MicroPython compiler
// })
//
// CLIENT CONTRACT — what the app calls on conn.nxt (the connected client):
//   always:     connect(), disconnect(), ondisconnect, onunsolicited,
//               getDeviceInfo() → { name, btAddress?, freeFlash? }, getFirmwareVersion?(),
//               stopAllMotors()
//   motors:     setMotor(port, power)           (power -100..100)
//   tacho:      setMotor(port, power, degrees), getOutputState(port) →
//               { power, runState, rotationCount }, resetMotorPosition(port, relative)
//               (setMotor may take a 4th argument { hold }: keep the position after turning; optional)
//   tone:       playTone(hz, ms), stopSound()
//   sensors:    whatever the model's sensor drivers use (configure/read)
//   + one group per feature below.
//
// FEATURES
//   motors      motor ports, driving, Motors tab
//   turn        (automatic with motors, unless straightOnly: true) turning — blocks, tiles, the joystick's x
//   remote      (automatic with motors, unless hubPrograms) programs can read "My remote" values
//   phone       (automatic unless hubPrograms) programs can use the phone itself (a recorded sound)
//   stall       (automatic: tacho, not hubPrograms) "turn a motor until it stops" in programs
//   imu         the hub's own tilt sensor: client.tilt → { yaw, pitch, roll } (gyro assist)
//   tacho       motors with rotation sensors: turn by degrees, angle readout
//   sensors     sensor ports, Sensors tab
//   tone        beep / notes, Sound tab
//   battery     battery voltage
//   batteryPct  battery charge in %, getBatteryPct() (SPIKE)
//   soundFiles  playSoundFile(name, loop) — sound files stored on the brick
//   files       listFiles, uploadFile, downloadFile, deleteFile — Files tab
//   programs    startProgram, stopProgram, getCurrentProgramName
//   rxePrograms / rbfPrograms  "Write to brick": block programs compiled to an NXT .rxe / EV3 .rbf file
//   mailbox     messageWrite, messageRead — Mailbox tab and blocks
//   rename      setBrickName(name)
//   lejos       leJOS MINDdroid program on the brick (sendAction, SAY_TEXT…)
//   i2cDetect   detectI2c(port) — finds the ultrasonic sensor
//   sensorDetect detectSensor(port) → sensor ids that fit what is plugged in
//   sounds      playSound(n) — built-in sounds by number, 1..client.soundCount
//   volume      setVolume(0..100 %)
//   balance     setBalancing(on) — self-balancing robot mode
//   hubPrograms block programs are compiled to MicroPython and run on the brick:
//               runPython(code), stopHubProgram(), waitProgramEnd(signal), programRunning,
//               onconsole(text), onprogram(running); runsBlocksLocally: simulator runs them here
//   microbitHex the car's program for the micro:bit (public/microbit/zibrick-car.hex): a download on the Brick tab
//   firmware    firmware update over USB (lib/samba.js); bootSamba() reboots into update mode over USB
//   screen      the brick's screen live on the Brick tab, its buttons pressed from there:
//               getScreen() → 800 bytes (lib/lcd.js), pressButton('left'|'enter'|'right'|'exit')
//   display     pictures and lines on the brick's screen from programs: drawShapes(shapes, clear),
//               shapes in logical 100 × 64 dots (lib/lcd.js)
//   matrix      the hub's 5 × 5 light matrix: showMatrix(bits), 25 bits, bit 0 top left, row by row
//   rcxTools    RCX: infrared range, switch-off time, programs 1–5 kept on it, messages, its datalog
//   ev3Firmware EV3: firmware update over USB (lib/ev3fw.js); enterFirmwareUpdate() reboots into update mode
//   rcxFirmware RCX: write a firmware file (.lgo) through the tower, uploadFirmware(text, onprogress);
//               client.needsFirmware after connect: the brick has none (new batteries)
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
  batteryPct: ['getBatteryPct'],
  hubPrograms: ['runPython', 'stopHubProgram', 'waitProgramEnd'],
  rxePrograms: ['uploadFile', 'deleteFile', 'startProgram'], // NXT: block programs compiled to .rxe (features/blocks/nxtcode.js)
  rbfPrograms: ['uploadFile', 'deleteFile', 'startProgram'], // EV3: block programs compiled to .rbf (features/blocks/ev3code.js)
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
  firmware: ['bootSamba'],
  ev3Firmware: ['enterFirmwareUpdate'],
  rcxFirmware: ['uploadFirmware'],
  rcxTools: ['setRange', 'setPowerDown', 'runProgram', 'stopPrograms', 'sendMessage', 'readDatalog'],
  screen: ['getScreen', 'pressButton'],
  display: ['drawShapes'],
  matrix: ['showMatrix'],
  microbitHex: ['setChassis'],
  turn: [],
  remote: [],
  imu: [],
  phone: [],
  stall: [],
};

export const BRICKS = {};

/** Families of models, in menu order: name shown as the group header (brand names, not translated). */
export const FAMILIES = {
  mindstorms: 'LEGO MINDSTORMS',
  spike: 'LEGO SPIKE',
  poweredup: 'LEGO Powered Up',
  wedo: 'LEGO Education WeDo',
  microbit: 'micro:bit',
  coral: 'LEGO Education Science',
  xiaomi: 'Xiaomi',
  sphero: 'Sphero',
  robotis: 'ROBOTIS',
  buwizz: 'BuWizz',
  sbrick: 'SBrick',
  circuitCubes: 'Circuit Cubes',
  pfir: 'LEGO Power Functions',
  clementoni: 'Clementoni',
};

export function registerBrick(id, def) {
  BRICKS[id] = { id, family: 'other', motorPorts: [], sensorPorts: 0, sensors: [], features: [], batteryLevels: { low: 6500, ok: 7300 }, ...def };
  // 'turn': a robot with motors can turn (two drive sides or steering) — except trains (straightOnly)
  const turn = (list) => (!def.straightOnly && list.includes('motors') ? [...list, 'turn'] : list);
  // 'remote': a program running in the app can read "My remote" (its tab needs motors; programs
  // that run on the hub itself can't see it)
  const remote = (list) => (list.includes('motors') && !list.includes('hubPrograms') ? [...list, 'remote'] : list);
  // 'phone': the program runs in the app, so it can use the phone itself (play a recorded sound)
  const phone = (list) => (!list.includes('hubPrograms') ? [...list, 'phone'] : list);
  // 'stall': "turn a motor until it stops" — the app watches the motor's position while it turns
  const stall = (list) => (list.includes('tacho') && !list.includes('hubPrograms') ? [...list, 'stall'] : list);
  BRICKS[id].features = new Set(stall(phone(remote(turn([...BRICKS[id].features])))));
  if (def.programFeatures) BRICKS[id].programFeatures = turn(def.programFeatures);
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

/** Can a block program do `need` on this model (on the brick itself for hubPrograms)? */
export function brickCanProgram(brick, need) {
  if (brickHas(brick, need)) return true;
  if (!brick?.programFeatures || !need) return false;
  const withProgram = { ...brick, features: new Set([...brick.features, ...brick.programFeatures]) };
  return brickHas(withProgram, need);
}

/** Display name of sensor port `i` (0-based). */
export const portName = (brick, i) => brick?.portNames?.[i] ?? String(i + 1);

