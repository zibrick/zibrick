// "How to connect" for each model: which browsers, then one section per way of connecting
// the model offers (its transports), with the steps for that kit. HelpDialog.vue shows it.
//   helpFor(brick) → { platforms, sections: [{ title?, steps?: [key…], note?, code?, after? }], beta, footer? }
//   a section shows: numbered steps, a note, a shell snippet (Linux), a closing line
// Keys are i18n keys under help.*; every step is translated with { name } = the model's name.

const UDEV = (product, subsystem = 'usb') =>
  subsystem === 'usb'
    ? `echo 'SUBSYSTEM=="usb", ATTRS{idVendor}=="0694", ATTRS{idProduct}=="${product}", MODE="0666"' | \\\n  sudo tee /etc/udev/rules.d/70-lego-${product}.rules\nsudo udevadm control --reload-rules`
    : `echo 'KERNEL=="hidraw*", ATTRS{idVendor}=="0694", ATTRS{idProduct}=="${product}", MODE="0666"' | \\\n  sudo tee /etc/udev/rules.d/70-lego-${product}.rules\nsudo udevadm control --reload-rules`;
// the address starts with the maker's prefix: LEGO 00:16:53, Sphero's RN-42 module 00:06:66
const RFCOMM = (oui) => `sudo rfcomm bind 0 ${oui}:XX:XX:XX 1\nsudo usermod -aG dialout $USER   # {relogin}`;

// how to switch a Bluetooth LE robot on and make it visible, by model (else by family)
const WAKE = {
  mirobot: 'help.wakeMi',
  spike: 'help.wakeSpike',
  spikeEssential: 'help.wakeEssential',
  pybricksPrime: 'help.wakePybricks',
  pybricksEssential: 'help.wakePybricks',
  pybricksTechnic: 'help.wakePybricks',
  pybricksCity: 'help.wakePybricks',
  pybricksMove: 'help.wakePybricks',
  duplotrain: 'help.wakeTrain',
  spheroMini: 'help.wakeSphero',
  spheroBolt: 'help.wakeSphero',
  spheroSprk: 'help.wakeSphero',
  spheroBb8: 'help.wakeSphero',
  spheroBb9e: 'help.wakeSphero',
  spheroR2d2: 'help.wakeSphero',
  spheroR2q5: 'help.wakeSphero',
  spheroOllie: 'help.wakeSphero',
  spheroRvr: 'help.wakeRvr',
  coralDouble: 'help.wakeCoral',
  coralSingle: 'help.wakeCoral',
  buwizz3: 'help.wakeBuwizz',
  buwizz2: 'help.wakeBuwizz',
  sbrick: 'help.wakeSbrick',
  microbitCar: 'help.wakeMicrobitCar',
  circuitCubes: 'help.wakeCubes',
  robomaker: 'help.wakeRobomaker',
  evolutionRobot: 'help.wakeRobomaker',
  cyberRobot: 'help.wakeRobomaker',
};

const SERIAL = {
  nxt: { title: 'Bluetooth', steps: ['help.bt1', 'help.bt2', 'help.btPick'], note: 'help.rfcomm', code: RFCOMM('00:16:53') },
  ev3: { title: 'Bluetooth', steps: ['help.ev3bt1', 'help.ev3bt2', 'help.btPick'], note: 'help.rfcomm', code: RFCOMM('00:16:53') },
  spheroClassic: { title: 'Bluetooth', steps: ['help.sphero2bt1', 'help.sphero2bt2', 'help.btPick'], note: 'help.rfcomm', code: RFCOMM('00:06:66') },
  robotisDream: { title: 'help.cableOrBt', steps: ['help.robotisOn', 'help.robotisUsb', 'help.robotisBt'] },
  rcx: { title: 'help.rcxSerialTitle', steps: ['help.rcxSerial1', 'help.rcxAim', 'help.rcxSerial2'] },
  pfIr: { title: 'help.rcxSerialTitle', steps: ['help.rcxSerial1', 'help.pfChannel', 'help.pfAim', 'help.rcxSerial2'] },
};
// the USB tower: Linux gives it to its own driver (legousbtower) unless told not to
const RCX_LINUX = `${UDEV('0001')}\necho 'blacklist legousbtower' | sudo tee /etc/modprobe.d/lego-usb-tower.conf\nsudo modprobe -r legousbtower`;

const USB = {
  nxt: { title: 'USB', note: 'help.usb', code: UDEV('0002'), after: 'help.windows' },
  ev3: { title: 'USB', note: 'help.ev3usb', code: UDEV('0005', 'hidraw') },
  wedo1: { title: 'USB', note: 'help.wedo1usb', code: UDEV('0003', 'hidraw') },
  rcx: { title: 'help.rcxUsbTitle', steps: ['help.rcxUsb1', 'help.rcxAim', 'help.rcxUsb2'], note: 'help.rcxLinux', code: RCX_LINUX, after: 'help.rcxWindows' },
  microScout: { title: 'help.rcxUsbTitle', steps: ['help.vllTower1', 'help.rcxUsb2'], note: 'help.rcxLinux', code: RCX_LINUX, after: 'help.rcxWindows' },
};

export function helpFor(brick) {
  const kinds = Object.keys(brick?.transports ?? {});
  const sections = [];
  if (kinds.includes('serial') && SERIAL[brick.id]) sections.push(SERIAL[brick.id]);
  if (kinds.includes('usb') && USB[brick.id]) sections.push(USB[brick.id]);
  if (kinds.includes('ble')) {
    const steps = [WAKE[brick.id] ?? 'help.wakeHub', 'help.bleNoPair', brick.id === 'mirobot' ? 'help.mi3' : 'help.blePick'];
    sections.push({ steps });
  }
  const platforms = brick?.id === 'pfIr' ? 'help.platformsPf' : brick?.id === 'rcx' ? 'help.platformsRcx' : kinds.includes('screen') ? 'help.platformsVll' : kinds.includes('ble') ? 'help.platformsBle' : kinds.includes('serial') ? 'help.platformsSerial' : 'help.platformsHid';
  if (brick?.id === 'rcx') sections.push({ note: 'help.rcxFirmware' });
  if (kinds.includes('screen')) sections.push({ steps: ['help.vll1', 'help.vll2', 'help.vll3'] });
  return { platforms, sections, beta: !!brick?.beta, footer: brick?.id === 'nxt' ? 'help.footer' : null };
}
