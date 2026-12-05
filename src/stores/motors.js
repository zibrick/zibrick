import { defineStore } from 'pinia';
import { reactive, ref, watch as vueWatch } from 'vue';
import { useConnectionStore } from './connection.js';
import { useDriveStore } from './drive.js';

export const useMotorsStore = defineStore('motors', () => {
  const conn = useConnectionStore();
  const drive = useDriveStore();

  // one entry per motor port of the selected brick model (A, B, C… — index = port number)
  const motors = reactive([]);
  vueWatch(
    () => conn.brick.motorPorts,
    (ports) => motors.splice(0, motors.length, ...ports.map((name, port) => ({ name, port, power: 0, state: null }))),
    { immediate: true },
  );
  const watchers = ref(0);

  conn.addPoller({
    id: 'motors',
    interval: 200,
    enabled: () => watchers.value > 0 && conn.can('tacho'),
    async run(n) {
      for (const m of motors) m.state = await n.getOutputState(m.port);
    },
  });
  conn.onDisconnected(() => motors.forEach((m) => ((m.power = 0), (m.state = null))));
  drive.onStop(() => motors.forEach((m) => (m.power = 0)));

  const setPower = (i, power) => {
    motors[i].power = power;
    return conn.run((n) => n.setMotor(motors[i].port, power));
  };
  const rotate = (i, degrees, power) =>
    conn.run((n) => n.setMotor(motors[i].port, Math.abs(power) * (Math.sign(degrees) || 1), Math.abs(degrees)));
  const resetTacho = (i) => conn.run((n) => n.resetMotorPosition(motors[i].port));

  /** Enable tacho polling while a view needs it; returns stop(). */
  function watch() {
    watchers.value++;
    return () => watchers.value--;
  }

  return { motors, setPower, rotate, resetTacho, watch };
});
