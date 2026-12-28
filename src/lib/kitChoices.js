// The first step of the connect wizard: "What do you have?" — one card per kit you can recognise by its
// brick (drawing from lib/kitArt.js, made from the site's drawings), each with the models it can be.
// A model in no card lands in "Other", so a new model always shows up.

export const KIT_CHOICES = [
  { id: 'nxt', art: 'nxt', title: 'MINDSTORMS NXT', models: ['nxt'] },
  { id: 'ev3', art: 'ev3', title: 'MINDSTORMS EV3', models: ['ev3'] },
  { id: 'spike', art: 'spike', title: 'SPIKE / Robot Inventor', models: ['spike', 'spikeEssential', 'pybricksPrime', 'pybricksEssential'] },
  { id: 'pup', art: 'technichub', title: 'Technic Hub · BOOST · City', models: ['technichub', 'boost', 'cityhub', 'pybricksTechnic', 'pybricksMove', 'pybricksCity'] },
  { id: 'move', art: 'technicmove', title: 'Technic Move Hub', models: ['technicmove'] },
  { id: 'duplo', art: 'duplo', title: 'DUPLO Train', models: ['duplotrain'] },
  { id: 'mi', art: 'mirobot', title: 'Mi Robot Builder', models: ['mirobot'] },
  { id: 'wedo', art: 'wedo2', title: 'WeDo 2.0 / 1.0', models: ['wedo2', 'wedo1'] },
  { id: 'coral', art: 'coral', title: 'LEGO Education Science', models: ['coralDouble', 'coralSingle'] },
  { id: 'sphero', art: 'sphero', title: 'Sphero', models: ['spheroMini', 'spheroBolt', 'spheroSprk', 'spheroClassic', 'spheroOllie', 'spheroRvr', 'spheroBb8', 'spheroBb9e', 'spheroR2d2', 'spheroR2q5'] },
  { id: 'microbit', art: 'microbit', title: 'micro:bit', models: ['microbitCar'] },
  { id: 'buwizz', art: 'buwizz', title: 'BuWizz', models: ['buwizz3', 'buwizz2'] },
  { id: 'sbrick', art: 'sbrick', title: 'SBrick', models: ['sbrick'] },
  { id: 'cubes', art: 'cubes', title: 'Circuit Cubes', models: ['circuitCubes'] },
  { id: 'robotis', art: 'robotis', title: 'ROBOTIS DREAM', models: ['robotisDream'] },
  { id: 'clementoni', art: 'clementoni', title: 'Clementoni', models: ['robomaker', 'evolutionRobot', 'cyberRobot'] },
  { id: 'tower', icon: 'settings_remote', title: 'RCX · Micro Scout · Power Functions', models: ['rcx', 'microScout', 'pfIr'] },
];

/** The cards for these models (in KIT_CHOICES order; cards with none of them left out; the rest in "other"). */
export function kitCards(models) {
  const ids = new Set(models.map((m) => m.id));
  const cards = KIT_CHOICES.map((c) => ({ ...c, models: c.models.filter((id) => ids.has(id)) })).filter((c) => c.models.length);
  const known = new Set(cards.flatMap((c) => c.models));
  const rest = models.filter((m) => !known.has(m.id)).map((m) => m.id);
  if (rest.length) cards.push({ id: 'other', icon: 'extension', title: null, models: rest });
  return cards;
}

/** The card a model belongs to (its drawing in the menus). */
export const cardOf = (id) => KIT_CHOICES.find((c) => c.models.includes(id)) ?? null;
