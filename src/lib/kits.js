// Kit registry (per brick model, `brick`): which sensors a set has and where its instructions plug them in.
// Choosing a kit configures the sensor ports, the default robot model and hides
// what the set doesn't have (e.g. the color sensor in the NXT Education set).
// Add a kit with registerKit(); `title` is an i18n key or plain text.
export const KITS = {};

export function registerKit(id, def) {
  KITS[id] = { brick: 'nxt', color: false, robot: 'tribot', ...def };
}

/** Kit ids for a brick model (`brick: null` = any model). */
export const kitsFor = (brickId) => Object.keys(KITS).filter((id) => KITS[id].brick == null || KITS[id].brick === brickId);

// LEGO MINDSTORMS Education NXT Base Set: touch ×2, sound, light, ultrasonic.
// Ports follow the Education convention used by NXT-G and its tutorials.
registerKit('edu9797', {
  title: 'kits.edu9797',
  sensors: ['touch', 'soundDb', 'lightActive', 'ultrasonic'],
  robot: 'educator',
});

// LEGO MINDSTORMS NXT (8527, retail 1.0): same sensors as the Education set.
registerKit('nxt8527', {
  title: 'kits.nxt8527',
  sensors: ['touch', 'soundDb', 'lightActive', 'ultrasonic'],
  robot: 'tribot',
});

// LEGO MINDSTORMS NXT 2.0 (8547): touch ×2, color, ultrasonic.
registerKit('nxt8547', {
  title: 'kits.nxt8547',
  sensors: ['touch', 'touch', 'colorFull', 'ultrasonic'],
  color: true,
  robot: 'shooterbot',
});

// LEGO MINDSTORMS EV3 Education Core Set (45544): touch ×2, gyro, color, ultrasonic.
// Ports as in the Robot Educator lessons.
registerKit('ev3edu45544', {
  title: 'kits.ev3edu45544',
  brick: 'ev3',
  sensors: ['touch', 'gyro', 'colorFull', 'ultrasonic'],
  color: true,
  robot: 'ev3educator',
});

// LEGO MINDSTORMS EV3 Home Edition (31313): touch, color, infrared (+ beacon).
registerKit('ev3home31313', {
  title: 'kits.ev3home31313',
  brick: 'ev3',
  sensors: ['touch', 'none', 'colorFull', 'infrared'],
  color: true,
  robot: 'track3r',
});

// Anything else: every sensor and block available, ports set by hand.
registerKit('other', {
  title: 'kits.other',
  brick: null,
  sensors: null,
  color: true,
  robot: null,
});
