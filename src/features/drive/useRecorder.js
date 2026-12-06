// "Repeat after me" on the Drive tab: records the drive (lib/recorder.js) and saves it as
// a new program of tiles, opened on the Programs tab.
import { ref, computed } from 'vue';
import { useDriveStore } from '@/stores/drive.js';
import { useProgramStore } from '@/stores/program.js';
import { useConnectionStore } from '@/stores/connection.js';
import { recordingToTiles } from '@/lib/recorder.js';
import { makeTile, tilesFor, tilesProject } from '@/features/blocks/tiles.js';

const recording = ref(false);
const started = ref(0);
const now = ref(0);
let samples = [];
let timer = null;
let offAction = null;

export function useRecorder() {
  const drive = useDriveStore();
  const program = useProgramStore();
  const conn = useConnectionStore();

  const available = computed(() => conn.canProgram('motors'));
  const seconds = computed(() => Math.floor((now.value - started.value) / 1000));

  function start() {
    samples = [];
    started.value = now.value = Date.now();
    recording.value = true;
    timer = setInterval(() => {
      now.value = Date.now();
      samples.push({ t: now.value - started.value, left: drive.out.left, right: drive.out.right });
    }, 100);
    offAction = drive.onCommand((c) => c.type === 'action' && samples.push({ t: Date.now() - started.value, event: 'action' }));
  }

  /** Stops; returns { name, count } of the saved program, or null if nothing was driven. */
  function stop(nameFor) {
    clearInterval(timer);
    offAction?.();
    recording.value = false;
    const allowed = new Set(tilesFor((need) => conn.canProgram(need)));
    const row = recordingToTiles(samples, { robot: drive.robot, isCar: drive.isCar })
      .filter((t) => allowed.has(t.type))
      .map((t) => ({ ...makeTile(t.type), ...t }));
    if (!row.length) return null;
    let n = 1;
    while (program.projects[nameFor(n)]) n++;
    const name = nameFor(n);
    program.projects[name] = tilesProject({ rows: [row] });
    program.current = name;
    program.settings.editor = 'tiles';
    return { name, count: row.length };
  }

  return { recording, seconds, available, start, stop };
}
