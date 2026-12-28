// Robot model registry. Add a model with registerRobot(); it shows up in the UI.
// Motor ports follow the LEGO building instructions of each model.
//
// A robot definition:
// {
//   title: string,
//   brick: 'nxt' — brick model it is built from (default 'nxt'; null = any model),
//   left, right, actionMotor: motor ports (MOTOR.A/B/C; actionMotor null = none),
//   dirLeft, dirRight, dirAction: 1 | -1 (flip if a motor is mounted backwards),
//   swapWhenReversing: boolean,
//   wheel, axle: wheel diameter and the distance between the wheels, cm (for turns
//     by angle; approximate, can be corrected on the Programs tab)
//   action(nxt, { long, robot }): Promise — what the Action button does
//   setup?(client): Promise — run on connect and when this robot is chosen
//     (e.g. turn the Mi controller's balancing on or off)
//   steerMotor: port of a steering motor (null = none). With it the robot is a car: the
//     drive motors on left and right turn together, the steering motor turns the front
//     wheels to an angle (needs rotation sensors; stores/drive.js finds the end stops on connect)
//   dirSteer: 1 | -1 (flip if positive power turns the wheels to the left),
//   steerRange: motor degrees each side of the centre, used when no end stops are found,
//   turnRadius: cm, the smallest circle the car drives (for turns by angle)
//   train: true — forward and back only; trackSensor: false — a train without a color sensor below
//   leftRear, rightRear: ports of the rear wheels of a robot on mecanum wheels (left/right are then
//     the front ones; the rear motors take dirLeft/dirRight of their side). It also drives sideways.
// }

import { MOTOR } from './nxt.js';

export const ROBOTS = {};

export function registerRobot(id, def) {
  ROBOTS[id] = { brick: 'nxt', dirLeft: 1, dirRight: 1, dirAction: 1, actionMotor: null, steerMotor: null, dirSteer: 1, steerRange: 90, turnRadius: 40, swapWhenReversing: false, action: defaultAction, wheel: 5.6, axle: 11.5, ...def };
}

/** Robot ids that can be built from the given brick model; the model's own robots first. */
export const robotsFor = (brickId) => [
  ...Object.keys(ROBOTS).filter((id) => ROBOTS[id].brick === brickId),
  ...Object.keys(ROBOTS).filter((id) => ROBOTS[id].brick == null),
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Action button tunes: [hz, ms, startAt ms]. Rising = short press, falling = long press.
const TUNE_SHORT = [[523, 120, 0], [659, 120, 150], [784, 120, 300], [1047, 250, 450]];
const TUNE_LONG = [[784, 120, 0], [659, 120, 150], [523, 250, 300]];

/** Play [hz, ms, startAt] notes, each one scheduled from the start. */
export function playScheduled(nxt, melody) {
  return Promise.all(melody.map(([f, d, at]) => sleep(at).then(() => nxt.playTone(f, d))));
}

/** Wave the attachment: forward then back (reversed on a long press), with a tune. */
export async function defaultAction(nxt, { long, robot }) {
  const m = robot.actionMotor;
  if (m == null) return beep(nxt, long); // no attachment motor (e.g. the wiring wizard found none)
  const dir = robot.dirAction * (long ? -1 : 1);
  const swing = async () => {
    await nxt.setMotor(m, 70 * dir);
    await sleep(450);
    await nxt.setMotor(m, -70 * dir);
    await sleep(450);
    await nxt.setMotor(m, 0);
  };
  await Promise.all([playScheduled(nxt, long ? TUNE_LONG : TUNE_SHORT), swing()]);
}

// Base model from the LEGO MINDSTORMS Education NXT set (9797) building guide:
// wheels on B and C, attachments (arm, gripper) on A.
registerRobot('educator', {
  title: 'Robot Educator (9797)',
  left: MOTOR.B, right: MOTOR.C, actionMotor: MOTOR.A,
});

registerRobot('shooterbot', {
  title: 'Shooterbot',
  left: MOTOR.B, right: MOTOR.C, actionMotor: MOTOR.A,
  swapWhenReversing: true,
});

registerRobot('tribot', {
  title: 'Tribot',
  left: MOTOR.B, right: MOTOR.C, actionMotor: MOTOR.A,
});

registerRobot('robogator', {
  title: 'Robogator',
  left: MOTOR.C, dirLeft: -1,
  right: MOTOR.B, dirRight: -1,
  actionMotor: MOTOR.A,
  // the jaw snaps: a short press bites twice, a long press four times
  async action(nxt, { long, robot }) {
    const m = robot.actionMotor;
    const tune = playScheduled(nxt, long ? TUNE_LONG : TUNE_SHORT);
    for (let i = 0; i < (long ? 4 : 2); i++) {
      await nxt.setMotor(m, 80 * robot.dirAction);
      await sleep(180);
      await nxt.setMotor(m, -80 * robot.dirAction);
      await sleep(180);
    }
    await nxt.setMotor(m, 0);
    await tune;
  },
});

registerRobot('lejos', {
  title: 'leJOS NXJ model',
  left: MOTOR.B, right: MOTOR.C, actionMotor: MOTOR.A,
  swapWhenReversing: true,
  // the leJOS MINDdroid program on the brick decides what to do
  action: (nxt, { long }) => nxt.sendAction(long ? 1 : 0),
});

// EV3: large motors drive on B and C, the medium motor (attachment) on A —
// as in the 45544 Robot Educator and the 31313 TRACK3R / EV3RSTORM instructions.
registerRobot('ev3educator', {
  title: 'Robot Educator (EV3 45544)',
  brick: 'ev3',
  left: MOTOR.B, right: MOTOR.C, actionMotor: MOTOR.A,
});

registerRobot('track3r', {
  title: 'TRACK3R (EV3 31313)',
  brick: 'ev3',
  left: MOTOR.B, right: MOTOR.C, actionMotor: MOTOR.A,
  wheel: 3.0, axle: 14, // tracks slip when turning: a rough guess, correct it on the Programs tab
});

// mecanum wheels on four motors: front A (left) and B (right), rear C (left) and D (right)
registerRobot('ev3Mecanum', {
  title: 'robots.mecanum',
  brick: 'ev3',
  left: 0, right: 1, leftRear: 2, rightRear: 3, // A, B, C, D
  wheel: 6.0, axle: 15,
});

registerRobot('ev3rstorm', {
  title: 'EV3RSTORM (EV3 31313)',
  brick: 'ev3',
  left: MOTOR.B, right: MOTOR.C, actionMotor: MOTOR.A,
});

/** A short signal on any model: a tone, or a built-in sound where there are no tones. */
export const beep = (client, long = false) =>
  client.playTone ? client.playTone(long ? 440 : 880, 200) : client.playSound?.(long ? 2 : 1);

registerRobot('custom', {
  title: 'robots.custom', // i18n key; plain text works too
  brick: null, // any model: first motor ports
  left: MOTOR.B, right: MOTOR.C, actionMotor: MOTOR.A,
  action: (nxt, { long }) => beep(nxt, long),
});

// Xiaomi Mi Robot Builder: wheels on A (left) and B (right), no attachment motor.
// The Action button plays one of the controller's sounds.
const miAction = (client, { long }) => client.playSound(long ? 2 : 1);

registerRobot('mirover', {
  title: 'robots.mirover',
  brick: 'mirobot',
  left: 0, right: 1,
  action: miAction,
  setup: (client) => client.setBalancing(false),
});

registerRobot('mibalance', {
  title: 'robots.mibalance',
  brick: 'mirobot',
  left: 0, right: 1,
  action: miAction,
  setup: (client) => client.setBalancing(true),
});

// LEGO SPIKE Prime / Robot Inventor: a driving base with the wheel motors on A
// (left) and B (right), the default "movement motors" of the SPIKE App. Other
// ports can be chosen on the Programs tab. Programs run on the hub
// (features/blocks/python.js); in the simulator they drive the field robot.
registerRobot('spikebase', {
  title: 'robots.spikebase',
  brick: 'spike',
  left: 0, right: 1,
  wheel: 5.6, axle: 11.2, // the SPIKE Prime driving base
  action: (client, { long }) => beep(client, long),
});

// SPIKE Essential: both ports drive (small motors on A left, B right).
registerRobot('spikeessbase', {
  title: 'robots.spikebase',
  brick: 'spikeEssential',
  left: 0, right: 1,
  wheel: 3.6, axle: 8.8, // small wheels; a guess until checked on a real hub
  action: (client, { long }) => beep(client, long),
});

// LEGO Powered Up hubs (lib/bricks/poweredup.js): wheels or tracks on A (left) and B (right).
// BOOST: the Move Hub's own motors drive (Vernie, M.T.R.4), the Interactive Motor on D
// moves the attachment. Wheel sizes are guesses until checked on a real robot.
registerRobot('boostbase', {
  title: 'robots.boostbase',
  brick: 'boost',
  left: 0, right: 1, actionMotor: 3,
  wheel: 3.5, axle: 9.5,
});

registerRobot('technicbase', {
  title: 'robots.technicbase',
  brick: 'technichub',
  left: 0, right: 1,
  action: (client, { long }) => beep(client, long),
});

registerRobot('citybase', {
  title: 'robots.citybase',
  brick: 'cityhub',
  left: 0, right: 1,
  action: (client, { long }) => beep(client, long),
});

// A LEGO City train: the train motor on A, the Color & Distance sensor (88007) on B looking
// down at the track: colors on the sleepers make it stop, slow down, blow the horn (lib/trackActions.js).
registerRobot('citytrain', {
  title: 'robots.citytrain',
  brick: 'cityhub',
  left: 0, right: 0, train: true,
  action: (client, { long }) => beep(client, long),
});

// The same SPIKE driving bases with the Pybricks firmware (lib/bricks/pybricks.js).
registerRobot('pybricksbase', { ...ROBOTS.spikebase, brick: 'pybricksPrime' });
registerRobot('pybricksessbase', { ...ROBOTS.spikeessbase, brick: 'pybricksEssential' });

// WeDo 2.0 (lib/bricks/wedo2.js): the set has one motor, a second one (45303) makes a
// two-wheel base: A left, B right. With one motor on A the robot only drives straight.
registerRobot('wedobase', {
  title: 'robots.wedobase',
  brick: 'wedo2',
  left: 0, right: 1,
  wheel: 3.0, axle: 8.0, // not used: no rotation sensors, turns go by time
  action: (client, { long }) => beep(client, long),
});

// RCX (lib/bricks/rcx.js): the Roverbot of the RIS Constructopedia, motors on A (left) and C (right).
registerRobot('rcxRoverbot', {
  title: 'robots.rcxRoverbot',
  brick: 'rcx',
  left: 0, right: 2, actionMotor: 1,
  wheel: 4.3, axle: 11, // a guess: no rotation sensors, turns go by time
});

// WeDo 1.0 (lib/bricks/wedo1.js): the set has one motor, a second one makes a two-wheel base.
registerRobot('wedo1base', {
  title: 'robots.wedo1base',
  brick: 'wedo1',
  left: 0, right: 1,
  wheel: 3.0, axle: 8.0, // not used: no rotation sensors, turns go by time
  action: (client, { long }) => beep(client, long),
});

// Sphero balls (lib/bricks/sphero.js): the two wheels inside are the left and right motors.
// The Action button changes the ball's color (a long press turns it white).
const COLORS = [[255, 0, 0], [0, 255, 0], [0, 80, 255], [255, 200, 0], [255, 0, 255], [0, 255, 255]];
let colorIndex = 0;
const spheroAction = (client, { long }) => client.setColor(...(long ? [255, 255, 255] : COLORS[colorIndex++ % COLORS.length]));
for (const [id, brick] of [['spheroMiniBall', 'spheroMini'], ['spheroBoltBall', 'spheroBolt'], ['spheroSprkBall', 'spheroSprk'], ['spheroClassicBall', 'spheroClassic']]) {
  registerRobot(id, { title: 'robots.spheroBall', brick, left: 0, right: 1, wheel: 4.0, axle: 3.0, action: spheroAction });
}
// Star Wars droids: BB-8 changes color like the balls; BB-9E, R2-D2 and R2-Q5 play their animations
// (a long press changes the color). R2-D2 rolls on its legs' wheels, so it gets a wider axle.
registerRobot('spheroBb8Droid', { title: 'robots.spheroDroid', brick: 'spheroBb8', left: 0, right: 1, wheel: 4.0, axle: 3.0, action: spheroAction });
const droidAction = (client, { long }) => (long ? spheroAction(client, { long: false }) : client.playAnimation());
for (const [id, brick, axle] of [['spheroBb9eDroid', 'spheroBb9e', 3.0], ['spheroR2d2Droid', 'spheroR2d2', 8.0], ['spheroR2q5Droid', 'spheroR2q5', 8.0]]) {
  registerRobot(id, { title: 'robots.spheroDroid', brick, left: 0, right: 1, wheel: 4.0, axle, action: droidAction });
}

// Ollie: two big wheels; RVR: tracks (sizes not published: guesses, turns by angle go by its own heading)
registerRobot('spheroOllieRoller', { title: 'robots.spheroOllie', brick: 'spheroOllie', left: 0, right: 1, wheel: 5.5, axle: 8.0, action: spheroAction });
registerRobot('spheroRvrTracks', { title: 'robots.spheroRvr', brick: 'spheroRvr', left: 0, right: 1, wheel: 6.0, axle: 16.0, action: spheroAction });

// Clementoni RoboMaker START (lib/bricks/robomaker.js): motor 1 left, motor 2 right (a guess:
// the wiring wizard fixes it). Wheel sizes are guesses too. Action: the eyes on / off.
registerRobot('robomakerbase', {
  title: 'robots.robomakerbase',
  brick: 'robomaker',
  left: 0, right: 1,
  wheel: 4.5, axle: 10,
  action: (client) => client.setEyes(client.eyes === 0x13 ? 0x10 : 0x13),
});

// Clementoni Evolution Robot and Cyber Robot (lib/clementoni.js): the robot itself, driven by
// direction. Action: the next eye / light pattern. Sizes are guesses (only time-based moves anyway).
registerRobot('evolutionRobot', { title: 'robots.clementoniRobot', brick: 'evolutionRobot', left: 0, right: 1, wheel: 4, axle: 10, action: (c) => c.nextEyes() });
registerRobot('cyberRobot', { title: 'robots.clementoniRobot', brick: 'cyberRobot', left: 0, right: 1, wheel: 4, axle: 10, action: (c) => c.nextLight() });

// ROBOTIS DREAM II (lib/bricks/robotis.js): geared motors on ports 1 (left) and 2 (right).
// The right one usually faces the other way on a two-wheel base: the wiring wizard fixes it.
registerRobot('dreambase', {
  title: 'robots.dreambase',
  brick: 'robotisDream',
  left: 0, right: 1, dirRight: -1,
  wheel: 5.0, axle: 12.0, // not used: no rotation sensors, turns go by time
  action: (client, { long }) => beep(client, long),
});

// LEGO Education Science (lib/bricks/coral.js): the Double Motor drives on its own two wheels;
// the Single Motor turns one thing (forward and back, like a train). Action: the next light color.
// Sizes are guesses: no device to measure.
const coralLight = (client) => client.nextLight();
registerRobot('coralCar', {
  title: 'robots.coralCar',
  brick: 'coralDouble',
  left: 0, right: 1, dirLeft: -1,
  wheel: 4.4, axle: 8.0,
  action: coralLight,
});
registerRobot('coralSingleMotor', {
  title: 'robots.coralSingleMotor',
  brick: 'coralSingle',
  left: 0, right: 0, train: true, trackSensor: false, // no color sensor looking at the floor
  wheel: 4.4,
  action: coralLight,
});

// BuWizz: ports 1 and 2 drive; a tank base, or a car with the steering motor on port 3 (a Powered
// Up motor with a rotation sensor, found by the end stops like on a Technic Hub). Action: a turn
// of the motor on port 4 (back with a long press). Not tried on a real BuWizz; sizes are guesses.
const turnMotor = (client, { long, robot }) => robot.actionMotor != null && client.setMotor(robot.actionMotor, long ? -80 : 80, 180);
registerRobot('buwizzbase', {
  title: 'robots.buwizzbase',
  brick: 'buwizz3',
  left: 0, right: 1, actionMotor: 3,
  wheel: 6.0,
  action: turnMotor,
});
registerRobot('buwizzcar', {
  title: 'robots.buwizzcar',
  brick: 'buwizz3',
  left: 0, right: 1, steerMotor: 2, actionMotor: 3,
  wheel: 8.0, turnRadius: 60,
  action: turnMotor,
});
registerRobot('buwizz2base', {
  title: 'robots.buwizzbase',
  brick: 'buwizz2',
  left: 0, right: 1, actionMotor: 2,
  action: (client, { long, robot }) => client.setMotor(robot.actionMotor, long ? -80 : 80, 180),
});

// micro:bit cars (lib/bricks/microbitcar.js): the robot model is the chassis, it tells the program on the
// micro:bit which motor driver and pins to use. Action: the lights change color. Sizes from the makers' pages (rounded).
const CAR_COLORS = [[255, 0, 0], [0, 255, 0], [0, 80, 255], [255, 255, 255], [0, 0, 0]];
let carColor = 0;
const carLights = (client) => client.setLights(...CAR_COLORS[carColor++ % CAR_COLORS.length]);
for (const [id, chassis, wheel, axle] of [['cutebot', 1, 4.3, 8.0], ['maqueen', 2, 4.3, 7.5], ['maqueenPlus', 3, 4.3, 9.0], ['tinybit', 4, 4.3, 8.0]]) {
  registerRobot(id, {
    title: `robots.${id}`,
    brick: 'microbitCar',
    left: 0, right: 1,
    wheel, axle,
    setup: (client) => client.setChassis(chassis),
    action: carLights,
  });
}

// SBrick: Power Functions motors on A (left) and B (right), Action turns the motor on C for a moment.
// Circuit Cubes: a (left) and b (right), Action on c. No rotation sensors: turns by angle go by time.
const pulse = (client, port, long) => client.setMotor(port, long ? -80 : 80).then(() => sleep(600)).then(() => client.setMotor(port, 0));
registerRobot('sbrickbase', {
  title: 'robots.sbrickbase',
  brick: 'sbrick',
  left: 0, right: 1, actionMotor: 2,
  action: (client, { long, robot }) => pulse(client, robot.actionMotor, long),
});
registerRobot('cubesbase', {
  title: 'robots.cubesbase',
  brick: 'circuitCubes',
  left: 0, right: 1, actionMotor: 2,
  wheel: 4.0, axle: 9.0,
  action: (client, { long, robot }) => pulse(client, robot.actionMotor, long),
});

// Cars with steering (Technic CONTROL+ sets): the drive motors turn together, the steering
// motor turns the front wheels; the wiring wizard sets other ports. The Audi's ports (A, B
// drive, D steering) were checked on a real 42160; the wheel size and turning radius are guesses.
registerRobot('technicMecanum', {
  title: 'robots.mecanum',
  brick: 'technichub',
  left: 0, right: 1, leftRear: 2, rightRear: 3,
  wheel: 6.0, axle: 15,
  action: (client, { long }) => beep(client, long),
});

registerRobot('audi42160', {
  title: 'Audi RS Q e-tron (42160)',
  brick: 'technichub',
  left: 0, right: 1, steerMotor: 3,
  wheel: 8.0, turnRadius: 45,
  action: (client, { long }) => beep(client, long),
});

registerRobot('technicCar', {
  title: 'robots.technicCar',
  brick: 'technichub',
  left: 0, right: 1, steerMotor: 3,
  wheel: 6.0, turnRadius: 40,
  action: (client, { long }) => beep(client, long),
});

// Technic sets with the Technic Move Hub: A and B drive (A is mounted the other way round, as
// in the community's notes on 42176), C steers. Not tried on a real car; sizes are guesses.
registerRobot('porsche42176', {
  title: 'Porsche GT4 e-Performance (42176)',
  brick: 'technicmove',
  left: 0, right: 1, dirLeft: -1, steerMotor: 2,
  wheel: 6.0, turnRadius: 50,
  action: (client, { long }) => (client.setLights ? client.setLights(long) : beep(client, long)),
});

registerRobot('technicMoveCar', {
  title: 'robots.technicMoveCar',
  brick: 'technicmove',
  left: 0, right: 1, dirLeft: -1, steerMotor: 2,
  wheel: 6.0, turnRadius: 50,
  action: (client, { long }) => beep(client, long),
});

// More Technic CONTROL+ sets with the Technic Hub. The ports follow the building instructions
// as far as known; none of these was checked on a real model, so the wiring wizard
// ("What goes where?") is the way to fix them. Sizes are rough guesses.
registerRobot('offroad42099', {
  title: '4X4 X-treme Off-Roader (42099)',
  brick: 'technichub',
  left: 0, right: 1, steerMotor: 2, // two XL motors drive, the L motor on C steers
  wheel: 9.5, turnRadius: 60,
  action: (client, { long }) => beep(client, long),
});

registerRobot('rally42109', {
  title: 'Top Gear Rally Car (42109)',
  brick: 'technichub',
  left: 0, right: 0, steerMotor: 1, // one motor drives, the other steers
  wheel: 6.5, turnRadius: 50,
  action: (client, { long }) => beep(client, long),
});

registerRobot('buggy42124', {
  title: 'Off-Road Buggy (42124)',
  brick: 'technichub',
  left: 0, right: 0, steerMotor: 1,
  wheel: 7.0, turnRadius: 45,
  action: (client, { long }) => beep(client, long),
});

registerRobot('zetros42129', {
  title: 'Mercedes-Benz Zetros (42129)',
  brick: 'technichub',
  left: 0, right: 1, steerMotor: 3,
  wheel: 9.0, turnRadius: 80,
  action: (client, { long }) => beep(client, long),
});

// a tank-steered car: no steering motor, the sides turn it like a tracked robot
registerRobot('transform42140', {
  title: 'Transformation Vehicle (42140)',
  brick: 'technichub',
  left: 0, right: 1, dirRight: -1,
  wheel: 6.5, axle: 15,
  action: (client, { long }) => beep(client, long),
});

// DUPLO train: one motor, forward and back (train: the joystick's x does nothing). The Action
// button blows the horn.
registerRobot('duplotrain', {
  title: 'robots.duplotrain',
  brick: 'duplotrain',
  left: 0, right: 0, train: true,
  wheel: 3.0,
  action: (client, { long }) => client.playSound(long ? 5 : 4),
});

// Powered Up robots with the Pybricks firmware on their hub
registerRobot('pybricksTechnicBase', { ...ROBOTS.technicbase, brick: 'pybricksTechnic' });
registerRobot('pybricksAudi', { ...ROBOTS.audi42160, brick: 'pybricksTechnic' });
registerRobot('pybricksMecanum', { ...ROBOTS.technicMecanum, brick: 'pybricksTechnic' });
registerRobot('pybricksCityBase', { ...ROBOTS.citybase, brick: 'pybricksCity' });
registerRobot('pybricksCityTrain', { ...ROBOTS.citytrain, brick: 'pybricksCity' });
registerRobot('pybricksBoostBase', { ...ROBOTS.boostbase, brick: 'pybricksMove' });

// Power Functions over infrared: channel 1, red output = left, blue = right; Action on channel 2 red.
// The train: its motor on channel 1 red, lights on channel 1 blue.
registerRobot('pfIrBase', {
  title: 'robots.pfIrBase',
  brick: 'pfIr',
  left: 0, right: 1, actionMotor: 2,
  action: (client, { long, robot }) => pulse(client, robot.actionMotor, long),
});
registerRobot('pfIrTrain', {
  title: 'robots.pfIrTrain',
  brick: 'pfIr',
  left: 0, right: 0, train: true,
  // the train's lights go on the blue output of channel 1: Action switches them on and off
  action: (client) => client.setMotor(1, client.power?.[1] ? 0 : 100),
});

// The Micro Scout droid: its one motor drives forward and back (turns come from the gears of the model)
registerRobot('microScoutDroid', {
  title: 'robots.microScoutDroid',
  brick: 'microScout',
  left: 0, right: 0, train: true,
  action: (client, { long }) => client.playSound(long ? 5 : 1),
});
