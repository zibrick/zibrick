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

// LEGO MINDSTORMS Robotics Invention System 2.0 (3804; 1.0 / 1.5: 9719, 9747): touch ×2, light.
// Ports as in the Constructopedia's Roverbot: touch on 1 and 3, light on 2.
registerKit('rcx3804', {
  title: 'kits.rcx3804',
  brick: 'rcx',
  sensors: ['touch', 'lightActive', 'touch'],
  robot: 'rcxRoverbot',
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

// LEGO SPIKE Prime (45678): force, distance and color sensor, three motors. Every
// port takes a motor or a sensor and the hub tells which, so the ports follow what
// is plugged in; these are the simulator's places (wheels on A and B).
registerKit('spike45678', {
  title: 'kits.spike45678',
  brick: 'spike',
  sensors: ['none', 'none', 'ultrasonic', 'colorFull', 'touch', 'none'],
  color: true,
  robot: 'spikebase',
});

// LEGO MINDSTORMS Robot Inventor (51515): distance and color sensor, four motors, no force sensor.
registerKit('ri51515', {
  title: 'kits.ri51515',
  brick: 'spike',
  sensors: ['none', 'none', 'ultrasonic', 'colorFull', 'none', 'none'],
  color: true,
  robot: 'spikebase',
});

// LEGO SPIKE Essential (45345): small hub with 2 ports, two small motors, color sensor, 3×3 light.
registerKit('spike45345', {
  title: 'kits.spike45345',
  brick: 'spikeEssential',
  sensors: ['none', 'none'],
  color: true,
  robot: 'spikeessbase',
});

// LEGO BOOST Creative Toolbox (17101): Move Hub, Interactive Motor (D), Color & Distance sensor (C).
registerKit('boost17101', {
  title: 'kits.boost17101',
  brick: 'boost',
  sensors: ['colorFull', 'none'],
  color: true,
  robot: 'boostbase',
});

// LEGO Technic Audi RS Q e-tron (42160): Technic Hub, two drive motors and a steering motor, no sensors.
registerKit('technic42160', {
  title: 'kits.technic42160',
  brick: 'technichub',
  sensors: ['none', 'none', 'none', 'none'],
  robot: 'audi42160',
});

// More Technic CONTROL+ sets (robots.js: ports from the building instructions, unchecked)
for (const [id, robot] of [['42099', 'offroad42099'], ['42109', 'rally42109'], ['42124', 'buggy42124'], ['42129', 'zetros42129'], ['42140', 'transform42140']]) {
  registerKit('technic' + id, { title: 'kits.technic' + id, brick: 'technichub', sensors: ['none', 'none', 'none', 'none'], robot });
}

// The SPIKE sets again, for the hubs with the Pybricks firmware.
registerKit('pybricks45678', { ...KITS.spike45678, brick: 'pybricksPrime', robot: 'pybricksbase' });
registerKit('pybricks51515', { ...KITS.ri51515, brick: 'pybricksPrime', robot: 'pybricksbase' });
registerKit('pybricks45345', { ...KITS.spike45345, brick: 'pybricksEssential', robot: 'pybricksessbase' });

// LEGO Education WeDo 2.0 Core Set (45300): one motor, motion sensor, tilt sensor; two ports.
registerKit('wedo45300', {
  title: 'kits.wedo45300',
  brick: 'wedo2',
  sensors: ['none', 'ultrasonic'],
  robot: 'wedobase',
});

// LEGO Education WeDo Construction Set (9580): USB hub, one motor, motion sensor, tilt sensor.
registerKit('wedo9580', {
  title: 'kits.wedo9580',
  brick: 'wedo1',
  sensors: ['none', 'ultrasonic'],
  robot: 'wedo1base',
});

// Technic sets with the Move Hub (42176, 42214, 42239): no sensors.
registerKit('technicmove42176', {
  title: 'Technic Porsche GT4 e-Performance (42176)',
  brick: 'technicmove',
  sensors: [],
  robot: 'porsche42176',
});

// Anything else: every sensor and block available, ports set by hand.
registerKit('other', {
  title: 'kits.other',
  brick: null,
  sensors: null,
  color: true,
  robot: null,
});

// LEGO DUPLO trains with Bluetooth (10874 Steam Train, 10875 Cargo Train, 10427, 10428):
// the color sensor under the train sees the action bricks on the track.
registerKit('duplo10874', {
  title: 'kits.duplo10874',
  brick: 'duplotrain',
  sensors: ['colorFull'],
  robot: 'duplotrain',
});

// micro:bit robot cars: each car has an ultrasonic sensor in front and two line sensors below
for (const [id, robot] of [['microbitCutebot', 'cutebot'], ['microbitMaqueen', 'maqueen'], ['microbitMaqueenPlus', 'maqueenPlus'], ['microbitTinybit', 'tinybit']]) {
  registerKit(id, { title: `kits.${id}`, brick: 'microbitCar', sensors: ['ultrasonic', 'lightActive', 'lineRight'], robot });
}

// The same Powered Up sets with the Pybricks firmware on their hub
registerKit('pybricks42160', { ...KITS.technic42160, brick: 'pybricksTechnic', robot: 'pybricksAudi' });
registerKit('pybricks17101', { ...KITS.boost17101, brick: 'pybricksMove', sensors: ['none', 'none', 'colorFull', 'none'], robot: 'pybricksBoostBase' });
