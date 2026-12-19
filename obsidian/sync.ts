import type { Hub, Scope, Task } from './hub';
import { baseline, blocks, checked, differences, draft, linked, render, report, url, type Baseline } from './markdown';

export type Config = {
  user: string; web: string; api: string; secret: string; scopes: Scope[];
  daily: string; noteTemplate: string; reportTemplate: string;
};
export type Memory = {
  seen: Record<string, Baseline>;
  pending: Record<string, { key: string; time: number; id?: string }>;
  reports: Record<string, string>;
};
export const emptyMemory = (): Memory => ({ seen: {}, pending: {}, reports: {} });
export interface Files {
  notes(folder: string): string[];
  read(path: string): Promise<string | null>;
  replace(path: string, before: string | null, after: string): Promise<void>;
}
export type Action = 'export' | 'import' | 'pull' | 'push' | 'daily';
export type Change = {
  path: string; detail: string; list: string; warning?: 'conflict' | 'duplicate' | 'edited' | 'readOnly' | 'missing';
  actions: Partial<Record<Action, () => Promise<void>>>;
};

function assertUnchanged(actual: unknown, expected: unknown) {
  if (actual !== expected) throw Error('changed');
}

export async function preview(hub: Hub, config: Config, files: Files, memory: Memory, save: () => void) {
  const catalog = await hub.catalog();
  assertUnchanged(catalog.user, config.user);
  const changes: Change[] = [];
  const seen: Memory['seen'] = {};
  const date = catalog.today.date;
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) throw Error('date');
  for (const scope of config.scopes) {
    const list = catalog.lists.find(l => l.id === scope.list && l.space_id === scope.space);
    if (!list) throw Error('scope');
    const name = list.space_name + ' › ' + list.name;
    const writable = catalog.write && ['editor', 'owner'].includes(list.role);
    const tasks = await hub.tasks(scope);
    const byLink = new Map(tasks.map(task => ['[Ondaero](' + url(config.web, scope, task.id) + ')', task]));
    const found = new Set<string>();
    const duplicates = new Set<string>();
    const notes = [];
    const paths = files.notes(scope.folder);
    const existing = new Set(paths);
    for (const path of paths) {
      const source = await files.read(path);
      if (source === null) throw Error('changed');
      for (const block of blocks(source)) {
        const ref = block.text.match(/\[Ondaero\]\([^)]+\)/)?.[0];
        const task = ref ? byLink.get(ref) : undefined;
        if (task) {
          if (found.has(task.id)) duplicates.add(task.id);
          found.add(task.id);
        }
        notes.push({ path, source, block, task });
      }
    }

    const remember = (task: Task) => {
      memory.seen[task.id] = baseline(task);
      save();
    };
    const verify = async (task: Task) => {
      const fresh = await hub.current(scope, task.id);
      assertUnchanged(fresh.version, task.version);
      assertUnchanged(fresh.work.priority, task.work.priority);
    };

    for (const { path, source, block, task } of notes) {
      const change: Change = { path, list: name, detail: block.text, actions: {} };
      if (!task) {
        const input = draft(block);
        if (!input || !writable) continue;
        const { data, priority } = input;
        change.detail = [block, ...block.children].map(r => (r.done ? '☑ ' : '☐ ') + r.text).join('\n');
        change.actions.import = async () => {
          const fresh = await hub.catalog();
          if (fresh.user !== config.user || !fresh.write || !fresh.lists.some(l =>
            l.id === scope.list && l.space_id === scope.space && ['owner', 'editor'].includes(l.role))) {
            throw Error('scope');
          }
          assertUnchanged(await files.read(path), source);
          // Persist a retry key before POST. Never replay an ambiguous create after Hub's 24 h window.
          const slot = JSON.stringify([scope.list, path, block.line, data, priority, block.done]);
          const pending = memory.pending[slot] ??= { key: crypto.randomUUID(), time: Date.now() };
          save();
          if (!pending.id && Date.now() - pending.time >= 23 * 3600000) throw Error('expired');
          let made = pending.id ? await hub.current(scope, pending.id) : await hub.create(scope, data, pending.key);
          pending.id = made.id;
          save();
          if (found.has(made.id)) throw Error('changed');
          if (block.done || priority) {
            made = await hub.change(scope, made, block.done, made.subtasks, priority);
          }
          const href = url(config.web, scope, made.id);
          await files.replace(path, source, linked(source, block, href, data.subtasks));
          delete memory.pending[slot];
          remember(made);
        };
      } else if (duplicates.has(task.id)) {
        change.warning = 'duplicate';
      } else {
        const href = url(config.web, scope, task.id);
        const diff = differences(block, href, task, memory.seen[task.id]);
        if (!diff.changes.length) {
          seen[task.id] = baseline(task);
          continue;
        }
        change.detail = diff.changes.map(c => 'Obsidian ' + (c.row.done ? '☑' : '☐') +
          ' · Ondaero ' + (c.remote ? '☑' : '☐') + ' · ' +
          (c.step ? task.subtasks.find(s => s.id === c.step)?.title : task.title)).join('\n');
        if (diff.conflict) change.warning = 'conflict';
        if (diff.push && !writable) change.warning = 'readOnly';
        if (diff.conflict || !diff.push || !writable) {
          change.actions.pull = async () => {
            await verify(task);
            await files.replace(path, source, checked(source, diff.changes));
            remember(task);
          };
        }
        if (writable && (diff.push || diff.conflict)) {
          change.actions.push = async () => {
            assertUnchanged(await files.read(path), source);
            const steps = task.subtasks.map(s => {
              const match = diff.changes.find(c => c.step === s.id);
              return match ? { ...s, done: match.row.done } : s;
            });
            remember(await hub.change(scope, task, block.done, steps));
          };
        }
      }
      changes.push(change);
    }

    for (const task of tasks) {
      if (found.has(task.id) || !/^[a-zA-Z0-9_-]+$/.test(task.id)) continue;
      const path = scope.folder + '/Ondaero-' + task.id + '.md';
      const content = render(task, url(config.web, scope, task.id), config.noteTemplate);
      const change: Change = { path, list: name, detail: content, actions: {} };
      if (existing.has(path) || Object.values(memory.pending).some(p => p.id === task.id)) change.warning = 'edited';
      else {
        if (memory.seen[task.id]) change.warning = 'missing';
        change.actions.export = async () => {
          await verify(task);
          await files.replace(path, null, content);
          remember(task);
        };
      }
      changes.push(change);
    }

    if (config.daily && tasks.some(t => t.my_day === date)) {
      const path = config.daily + '/' + date + '.md';
      const previous = await files.read(path);
      const marker = '<!-- ondaero:' + encodeURIComponent(scope.list) + ':' + date + ' -->';
      const body = marker + '\n' + report(tasks, config.web, scope, date, config.reportTemplate) + '\n<!-- /ondaero -->';
      const old = memory.reports[marker];
      if (previous?.includes(body)) continue;
      const change: Change = { path, list: name, detail: body, actions: {} };
      if (previous?.includes(marker) && (!old || !previous.includes(old) ||
          previous.indexOf(marker) !== previous.lastIndexOf(marker))) change.warning = 'edited';
      else {
        change.actions.daily = async () => {
          const fresh = await hub.tasks(scope);
          assertUnchanged(report(fresh, config.web, scope, date, config.reportTemplate),
            report(tasks, config.web, scope, date, config.reportTemplate));
          const next = previous && old && previous.includes(old)
            ? previous.replace(old, () => body)
            : (previous ? previous + '\n\n' : '') + body + '\n';
          await files.replace(path, previous, next);
          memory.reports[marker] = body;
          save();
        };
      }
      changes.push(change);
    }
  }
  Object.assign(memory.seen, seen);
  save();
  return changes;
}
