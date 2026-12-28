// Which robot a piece of the Drive tab works with, and where its input goes.
// DrivePanel shows one robot (the target, or robot 1 for "all") or, per player, one cell per
// robot; it provides the robot's slot, and the joystick, buttons and bars below use it.
import { inject, provide } from 'vue';
import { useDriveStore } from '@/stores/drive.js';
import { useConnectionStore } from '@/stores/connection.js';
import { useFleetStore } from '@/stores/fleet.js';
import { beep } from '@/lib/robots.js';

const ROBOT_SLOT = Symbol('robotSlot');

/** Give the components inside this one robot `slot`. */
export const provideRobot = (slot) => provide(ROBOT_SLOT, slot);

export function useRobot() {
  const slot = inject(ROBOT_SLOT, 1);
  const fleet = useFleetStore();
  const drive = useDriveStore(slot);
  const conn = useConnectionStore(slot);
  // per player: this robot only; otherwise the robots the Drive tab drives (this one, or all)
  const own = () => fleet.settings.perPlayer;
  return {
    slot,
    fleet,
    drive,
    conn,
    input: (source, x, y, side = 0) => (own() ? fleet.inputTo(slot, source, x, y, side) : fleet.input(source, x, y, side)),
    action: (long = false) => fleet.action(long, own() ? slot : null),
    stop: () => (own() || fleet.targets.length < 2 ? drive.stopAll() : fleet.stopAll()),
    horn: () => fleet.runOnTargets((n) => beep(n), own() ? slot : null),
  };
}
