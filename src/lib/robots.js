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
//   action(nxt, { long, robot }): Promise — what the Action button does
//   setup?(client): Promise — run on connect and when this robot is chosen
//     (e.g. turn the Mi controller's balancing on or off)
// }

import { MOTOR } from './nxt.js';

export const ROBOTS = {};

export function registerRobot(id, def) {
  ROBOTS[id] = { brick: 'nxt', dirLeft: 1, dirRight: 1, dirAction: 1, actionMotor: null, swapWhenReversing: false, action: defaultAction, ...def };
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
