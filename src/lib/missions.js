// Missions on the simulator field: short picture tasks for children — collect the stars,
// drive around the crates, park in the box. They work with the joystick and with programs.
// Field: 300 × 200 cm (simulator.js FIELD), heading 0 = to the right, π/2 = down.
//   start         where the robot stands
//   stars         [{ x, y }] — drive over each one
//   obstacles     crates [{ x, y, w, h }] the robot can't pass
//   park          { x, y, w, h } — stop inside it (after the stars)
//   par           seconds for three stars

export const STAR_R = 12; // how close counts as "over the star", cm

export const MISSIONS = [
  { id: 'star', start: { x: 60, y: 100, heading: 0 }, stars: [{ x: 200, y: 100 }], par: 6 },
  { id: 'turn', start: { x: 60, y: 140, heading: 0 }, stars: [{ x: 60, y: 45 }], par: 8 },
  { id: 'two', start: { x: 50, y: 100, heading: 0 }, stars: [{ x: 150, y: 50 }, { x: 245, y: 150 }], par: 15 },
  { id: 'around', start: { x: 50, y: 100, heading: 0 }, stars: [{ x: 240, y: 100 }], obstacles: [{ x: 130, y: 60, w: 30, h: 80 }], par: 14 },
  { id: 'park', start: { x: 50, y: 150, heading: 0 }, stars: [], park: { x: 225, y: 25, w: 45, h: 35 }, par: 14 },
  { id: 'snake', start: { x: 40, y: 100, heading: 0 }, stars: [{ x: 100, y: 45 }, { x: 155, y: 155 }, { x: 210, y: 45 }, { x: 265, y: 155 }], par: 28 },
  {
    id: 'maze', start: { x: 40, y: 40, heading: 0 }, stars: [{ x: 255, y: 160 }],
    obstacles: [{ x: 90, y: 0, w: 20, h: 130 }, { x: 185, y: 70, w: 20, h: 130 }], par: 25,
  },
];

export const missionById = (id) => MISSIONS.find((m) => m.id === id);

/** 1–3 stars for the time */
export const rating = (mission, seconds) => (seconds <= mission.par ? 3 : seconds <= mission.par * 2 ? 2 : 1);

/**
 * One check of a running mission.
 * state: { got: Set of star indexes, stillMs } — mutated; robot: { x, y }; moving: bool; dt ms.
 * → 'won' when all stars are collected and (if there is a parking box) the robot stands in it.
 */
export function checkMission(mission, state, robot, moving, dt) {
  mission.stars.forEach((s, i) => {
    if (!state.got.has(i) && Math.hypot(s.x - robot.x, s.y - robot.y) <= STAR_R) state.got.add(i);
  });
  if (state.got.size < mission.stars.length) return null;
  if (!mission.park) return 'won';
  const p = mission.park;
  const inside = robot.x > p.x && robot.x < p.x + p.w && robot.y > p.y && robot.y < p.y + p.h;
  state.stillMs = inside && !moving ? (state.stillMs ?? 0) + dt : 0;
  return state.stillMs >= 700 ? 'won' : null;
}
