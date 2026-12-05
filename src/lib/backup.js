// Backup of all block programs in one .zibrick file.
// A single program is saved as plain Blockly JSON; a backup is recognised by its `zibrick` field.

export const BACKUP_KIND = 'backup';

/** { name: blocklyJson } → backup object */
export function makeBackup(projects, now = new Date()) {
  return { zibrick: BACKUP_KIND, version: 1, created: now.toISOString(), projects: { ...projects } };
}

export function isBackup(data) {
  return !!data && typeof data === 'object' && data.zibrick === BACKUP_KIND && !!data.projects && typeof data.projects === 'object';
}

export function backupFileName(now = new Date()) {
  return `zibrick-backup-${now.toISOString().slice(0, 10)}.zibrick`;
}

/**
 * Adds the backup's programs to `projects` (mutated) without overwriting anything:
 * an identical program is skipped, a different one with a taken name gets "name 2", "name 3"…
 * Returns { added: [names], skipped: n }.
 */
export function mergeBackup(projects, backup) {
  const added = [];
  let skipped = 0;
  for (const [name, json] of Object.entries(backup.projects)) {
    const same = (n) => JSON.stringify(projects[n]) === JSON.stringify(json);
    if (Object.keys(projects).some(same)) {
      skipped++;
      continue;
    }
    let target = name;
    for (let i = 2; target in projects; i++) target = `${name} ${i}`;
    projects[target] = json;
    added.push(target);
  }
  return { added, skipped };
}
