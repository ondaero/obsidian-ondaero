import { describe, expect, it, vi } from 'vitest';
import { Hub, origin, type Task } from '../obsidian/hub';
import { blocks, draft, render, url } from '../obsidian/markdown';
import { emptyMemory, preview, type Config, type Files } from '../obsidian/sync';

const scope = { space: 'team', list: 'one', folder: 'Work' };
const config: Config = { scopes: [scope], secret: 'test', user: 'user', api: 'https://hub.test',
  web: 'https://web.test', daily: 'Daily', noteTemplate: '# {title}', reportTemplate: '## {date} · {done}/{count}' };
const task: Task = { id: 'a', list_id: 'one', space_id: 'team', title: 'Запуск', status: 'open',
  version: 1, my_day: null, tags: ['work'], due: { date: '2026-12-20', time: null }, work: { priority: 'P0' },
  subtasks: [{ id: 's', title: 'Test', position: 0, done: false }] };
const href = url(config.web, scope, task.id);
const path = 'Work/Ondaero-a.md';
const markdown = render(task, href, config.noteTemplate);

function fixture() {
  const notes: Record<string, string> = { 'Private/index.md': '- [ ] Never send', 'Work/Nested/test.md': '- [ ] Hidden' };
  const files: Files = {
    notes: folder => Object.keys(notes).filter(p => p.slice(0, p.lastIndexOf('/')) === folder),
    read: vi.fn(async p => notes[p] ?? null),
    async replace(p, before, after) {
      if ((notes[p] ?? null) !== before) throw Error('changed');
      notes[p] = after;
    },
  };
  const memory = emptyMemory();
  const hub = new Hub(config.api, '', async () => { throw Error('offline'); });
  const catalog = { user: 'user', write: true, lists: [{ id: 'one', space_id: 'team', name: 'List',
    space_name: 'Team', role: 'editor' }], today: { date: '2026-12-19' } };
  vi.spyOn(hub, 'catalog').mockResolvedValue(catalog);
  vi.spyOn(hub, 'tasks').mockResolvedValue([task]);
  vi.spyOn(hub, 'current').mockResolvedValue(task);
  vi.spyOn(hub, 'create').mockResolvedValue({ ...task, id: 'new' });
  vi.spyOn(hub, 'change').mockResolvedValue({ ...task, status: 'done', version: 2 });
  return { hub, notes, files, catalog, memory, run: () => preview(hub, config, files, memory, () => {}) };
}

describe('Obsidian', () => {
  it('requires a trusted origin and validates each page against the selected space and list', async () => {
    expect(origin('http://localhost:47803/')).toBe('http://localhost:47803');
    for (const v of ['https://me@host', 'http://remote', 'https://host/file', 'file:///']) expect(() => origin(v)).toThrow();
    const transport = vi.fn().mockResolvedValueOnce({ tasks: [task], next_cursor: 'a&b' })
      .mockResolvedValueOnce({ tasks: [{ ...task, space_id: 'private' }] });
    await expect(new Hub(config.api, '', transport).tasks(scope)).rejects.toThrow('scope');
    expect(transport.mock.calls[1]![0]).toContain('list_id=one&status=all&limit=200&cursor=a%26b');
  });

  it('uses Tasks emoji metadata and excludes examples and unsupported recurrence', () => {
    const source = '---\n- [ ] Skip\n---\n~~~md\n- [ ] Code\n~~~\n- [ ] Run #тест/a ⏫ 📅 2026-12-20 14:30\n    - [x] Child';
    const result = blocks(source);
    expect(result).toHaveLength(1);
    expect(draft(result[0]!)).toMatchObject({ priority: 'P1', data: { title: 'Run', tags: ['тест/a'],
      due_date: '2026-12-20', due_time: '14:30', subtasks: [{ title: 'Child', done: true }] } });
    expect(draft(blocks('- [ ] Repeat 🔁 weekly')[0]!)).toBeUndefined();
    expect(markdown).toContain('#work 🔺 📅 2026-12-20');
    expect(render({ ...task, title: '![spy](url)\n- [ ]' }, href, '')).not.toContain('![spy]');
  });

  it('does nothing until confirmed, exports once, and preserves a deleted task’s note', async () => {
    const { run, hub, notes, files } = fixture();
    const changes = await run();
    expect(changes).toHaveLength(1);
    expect(notes[path]).toBeUndefined();
    await changes[0]!.actions.export!();
    expect(notes[path]).toBe(markdown);
    expect(await run()).toEqual([]);
    vi.mocked(hub.tasks).mockResolvedValue([]);
    expect(await run()).toEqual([]);
    expect(notes[path]).toBe(markdown);
    expect(files.read).not.toHaveBeenCalledWith('Private/index.md');
    expect(files.read).not.toHaveBeenCalledWith('Work/Nested/test.md');
  });

  it('imports only the chosen block, keeps CRLF, and resumes after a lost response', async () => {
    const { run, notes, hub } = fixture();
    const original = 'Private prose\r\n- [ ] Buy #work\r\n  - [x] Bread\r\n- [ ] Ignore';
    notes['Work/a.md'] = original;
    vi.mocked(hub.create).mockRejectedValueOnce(Error('offline'));
    await expect((await run())[0]!.actions.import!()).rejects.toThrow('offline');
    expect(notes['Work/a.md']).toBe(original);
    await (await run())[0]!.actions.import!();
    const calls = vi.mocked(hub.create).mock.calls;
    expect(calls[0]).toEqual(calls[1]);
    expect(JSON.stringify(calls)).not.toMatch(/Private|Ignore|a\.md/);
    expect(notes['Work/a.md']).toContain('Private prose\r\n- [ ] [Ondaero]');
    expect(notes['Work/a.md']).toContain('#step-step-0) Bread\r\n- [ ] Ignore');
  });

  it('pushes offline edits and pulls remote changes without rewriting prose', async () => {
    const { run, notes, hub } = fixture();
    notes[path] = markdown;
    await run();
    notes[path] = markdown.replaceAll('[ ]', '[x]') + 'Private';
    vi.mocked(hub.tasks).mockRejectedValueOnce(Error('offline'));
    await expect(run()).rejects.toThrow('offline');
    await (await run())[0]!.actions.push!();
    expect(hub.change).toHaveBeenCalledWith(scope, task, true, [{ ...task.subtasks[0], done: true }]);
    await (await run())[0]!.actions.pull!();
    expect(notes[path]).toBe(markdown + 'Private');
  });

  it('rechecks the account before import and resumes a partial success without another POST', async () => {
    const { run, notes, hub, files, catalog } = fixture();
    notes['Work/a.md'] = '- [ ] Buy';
    const change = (await run())[0]!;
    catalog.user = 'someone else';
    await expect(change.actions.import!()).rejects.toThrow('scope');
    expect(hub.create).not.toHaveBeenCalled();
    catalog.user = 'user';
    vi.spyOn(files, 'replace').mockRejectedValueOnce(Error('changed'));
    await expect(change.actions.import!()).rejects.toThrow('changed');
    vi.mocked(hub.current).mockResolvedValue({ ...task, id: 'new' });
    await (await run())[0]!.actions.import!();
    expect(hub.create).toHaveBeenCalledTimes(1);
    expect(notes['Work/a.md']).toContain('?task=new)');
  });

  it('does not retry an uncertain create after the Hub retention window', async () => {
    const { run, notes, hub, memory } = fixture();
    notes['Work/a.md'] = '- [ ] Buy';
    vi.mocked(hub.create).mockRejectedValueOnce(Error('offline'));
    await expect((await run())[0]!.actions.import!()).rejects.toThrow('offline');
    Object.values(memory.pending)[0]!.time -= 86400000;
    await expect((await run())[0]!.actions.import!()).rejects.toThrow('expired');
    expect(hub.create).toHaveBeenCalledTimes(1);
  });

  it('requires conflict resolution and refuses stale writes, duplicates and read-only imports', async () => {
    const { run, notes, catalog, hub } = fixture();
    notes[path] = markdown.replace('[ ]', '[x]');
    const change = (await run())[0]!;
    expect(change.warning).toBe('conflict');
    expect(Object.keys(change.actions)).toEqual(['pull', 'push']);
    notes[path] += 'Edit';
    await expect(change.actions.pull!()).rejects.toThrow('changed');
    await expect(change.actions.push!()).rejects.toThrow('changed');
    notes['Work/copy.md'] = markdown;
    expect((await run()).every(c => c.warning === 'duplicate')).toBe(true);
    notes['Work/copy.md'] = '- [ ] Import';
    catalog.write = false;
    expect((await run()).map(c => Object.keys(c.actions))).toEqual([['pull']]);
    catalog.lists = [];
    await expect(run()).rejects.toThrow('scope');
    expect(hub.change).not.toHaveBeenCalled();
  });

  it('appends one My Day report and protects user edits', async () => {
    const { run, notes, hub } = fixture();
    const daily = 'Daily/2026-12-19.md';
    notes[daily] = 'Journal';
    notes[path] = markdown;
    vi.mocked(hub.tasks).mockResolvedValue([{ ...task, my_day: '2026-12-19' }]);
    await (await run())[0]!.actions.daily!();
    expect(notes[daily]).toContain('Journal\n\n<!-- ondaero:one:2026-12-19 -->\n## 2026-12-19 · 0/1');
    expect(await run()).toEqual([]);
    notes[daily] = notes[daily]!.replace('0/1', 'Edited');
    expect((await run())[0]!.warning).toBe('edited');
  });
});
