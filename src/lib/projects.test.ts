import { describe, expect, test } from 'bun:test';
import { byName, memoryStorage, newProjectId, storageStore, uniqueName } from './projects';
import { parseProject, serializeProject } from './project';

describe('projects', () => {
  test('a new project gets a name nobody has', () => {
    expect(uniqueName('My project', [])).toBe('My project');
    expect(uniqueName('My project', ['My project'])).toBe('My project 2');
    expect(uniqueName('my project', ['My Project', 'My project 2'])).toBe('my project 3');
    expect(uniqueName('   ', [])).toBe('My project');
  });

  test('ids are plain file names made from the name', () => {
    expect(newProjectId('Traffic light', [])).toBe('traffic-light');
    expect(newProjectId('Traffic light', ['traffic-light', 'traffic-light-2'])).toBe('traffic-light-3');
    expect(newProjectId('Čaj & kafa!', [])).toBe('caj-kafa');
    expect(newProjectId('../../etc', [])).toBe('etc');
    expect(newProjectId('日本', [])).toBe('project');
    expect(newProjectId('x'.repeat(100), [])).toHaveLength(40);
    for (const name of ['Traffic light', '../x', 'a.b', 'UPPER']) expect(newProjectId(name, [])).toMatch(/^[a-z0-9-]+$/);
  });

  test('the store keeps projects apart and lists them by name', async () => {
    const storage = memoryStorage();
    storage.setItem('luka.theme', 'dark'); // someone else's key
    const store = storageStore(storage);
    expect(await store.list()).toEqual([]);
    await store.write('b', serializeProject('Blink 10', 'arduino:avr:uno', { language: 'blocks', workspace: { blocks: {} } }));
    await store.write('a', serializeProject('blink 2', 'arduino:avr:uno', { language: 'blocks', workspace: { blocks: {} } }));
    const list = (await store.list()).sort(byName);
    expect(list.map((p) => [p.id, p.name])).toEqual([
      ['a', 'blink 2'],
      ['b', 'Blink 10'],
    ]);
    expect(JSON.parse((await store.read('a'))!).name).toBe('blink 2');
    expect(await store.read('nope')).toBeNull();
    await store.remove('a');
    expect((await store.list()).map((p) => p.id)).toEqual(['b']);
    expect(storage.getItem('luka.theme')).toBe('dark');
  });
});

describe('project files', () => {
  test('are written as Luka projects', () => {
    const text = serializeProject('Blink', 'arduino:avr:uno', { language: 'blocks', workspace: { blocks: {} } });
    expect(JSON.parse(text).app).toBe('luka');
    expect(parseProject(text).name).toBe('Blink');
  });


  test('from another app are refused', () => {
    expect(() => parseProject(JSON.stringify({ app: 'other', workspace: {} }))).toThrow('not a Luka project');
  });
});
