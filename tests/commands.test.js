import { describe, it, expect } from 'vitest';
import { searchCommands } from '../src/lib/commandSearch.js';
import { sendToBlocks, onBlocksCommand } from '../src/lib/commandBus.js';

const cmds = [
  { id: 'go:drive', title: 'Перейти: Езда', group: 'Перейти' },
  { id: 'run', title: 'Запустить программу', group: 'Программы' },
  { id: 'open:a', title: 'Открыть программу: Ёлка', group: 'Программы' },
  { id: 'stop', title: 'Стоп всё', group: 'Робот', keywords: 'esc остановить' },
];

describe('command palette', () => {
  it('finds by words in any order, ё = е, keywords; prefix first', () => {
    expect(searchCommands(cmds, 'прог').map((c) => c.id)).toEqual(['run', 'open:a']);
    expect(searchCommands(cmds, 'елка').map((c) => c.id)).toEqual(['open:a']);
    expect(searchCommands(cmds, 'esc').map((c) => c.id)).toEqual(['stop']);
    expect(searchCommands(cmds, 'запус')[0].id).toBe('run');
    expect(searchCommands(cmds, 'xyz')).toEqual([]);
  });
  it('empty query: recent first', () => {
    expect(searchCommands(cmds, '', ['stop', 'gone']).map((c) => c.id)).toEqual(['stop', 'go:drive', 'run', 'open:a']);
  });
  it('commands for the Programs tab wait until it listens', () => {
    sendToBlocks('run');
    const got = [];
    const off = onBlocksCommand((a, x) => got.push([a, x]));
    sendToBlocks('open', 'X');
    off();
    expect(got).toEqual([['run', undefined], ['open', 'X']]);
  });
});
