// Backup of all block programs in one .zibrick file.
// A single program is saved as plain Blockly JSON; a backup is recognised by its `zibrick` field.
import { safeName } from './names.js';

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
  for (const [name, json] of Object.entries(backup.projects ?? {})) {
    if (!json || typeof json !== 'object' || Array.isArray(json)) continue; // not a program
    const same = (n) => JSON.stringify(projects[n]) === JSON.stringify(json);
    if (Object.keys(projects).some(same)) {
      skipped++;
      continue;
    }
    // names from a file: trimmed and never a prototype key, as names typed in (lib/names.js)
    const base = safeName(name) || 'backup';
    let target = base;
    for (let i = 2; Object.hasOwn(projects, target); i++) target = `${base} ${i}`;
    projects[target] = json;
    added.push(target);
  }
  return { added, skipped };
}

// ---- reminder: programs live only in this browser, so now and then suggest a backup file ----

const DAY = 24 * 3600 * 1000;
export const REMIND_FIRST_DAYS = 3; // the first reminder: programs kept for 3 days without a backup
export const REMIND_EVERY_DAYS = 14; // then: changed since the last backup and 14 days passed
export const SNOOZE_DAYS = 7; // "Later"

/** A short fingerprint of all programs: tells whether anything changed since the last backup. */
export function projectsHash(projects) {
  const text = JSON.stringify(projects ?? {});
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 31) + text.charCodeAt(i)) | 0;
  return `${text.length}:${h >>> 0}`;
}

/**
 * Whether to show the backup reminder.
 * state: { first, last, lastHash, snooze } — ms timestamps (last/snooze may be 0 or null).
 */
export function backupDue(projects, state, now = Date.now()) {
  const names = Object.keys(projects ?? {});
  if (!names.length) return false;
  if (state.snooze && now < state.snooze) return false;
  if (state.lastHash && state.lastHash === projectsHash(projects)) return false; // nothing new
  if (!state.last) return now - (state.first ?? now) >= REMIND_FIRST_DAYS * DAY;
  return now - state.last >= REMIND_EVERY_DAYS * DAY;
}
