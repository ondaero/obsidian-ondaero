export type List = { id: string; space_id: string; name: string; space_name: string; role: string };
export type Step = { id: string; title: string; done: boolean; position: number };
export type Task = {
  id: string; list_id: string; space_id: string; version: number; title: string;
  status: 'open' | 'done'; due: { date: string; time: string | null } | null;
  tags: string[]; subtasks: Step[]; work: { priority: string | null }; my_day: string | null;
};
export type Scope = { list: string; space: string; folder: string };
export type Draft = {
  title: string; tags: string[]; due_date?: string; due_time?: string; subtasks: Step[];
};
export type Transport = (url: string, method: string, headers: Record<string, string>, body?: string) => Promise<unknown>;

export function origin(value: string) {
  const url = new URL(value.trim());
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/' ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' &&
        ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)))) throw Error('origin');
  return url.origin;
}

export function checkScope(scope: Scope, task: Task) {
  if (task.list_id !== scope.list || task.space_id !== scope.space) throw Error('scope');
}

export class Hub {
  constructor(readonly base: string, private token: string, private transport: Transport) {
    this.base = origin(base);
  }

  private async call<T>(path: string, method = 'GET', data?: unknown, headers = {}): Promise<T> {
    return await this.transport(this.base + '/api/v1/' + path, method,
      { Authorization: 'Bearer ' + this.token, 'Content-Type': 'application/json', ...headers },
      JSON.stringify(data)) as T;
  }

  async catalog() {
    const me = await this.call<{ user: { id: string }; scopes: string[] }>('me');
    const result = await this.call<{ lists: List[]; today: { date: string } }>('lists');
    return { ...result, user: me.user.id, write: me.scopes.includes('tasks:write') };
  }

  async tasks(scope: Scope) {
    const tasks: Task[] = [];
    let cursor = '';
    do {
      const query = new URLSearchParams({ list_id: scope.list, status: 'all', limit: '200' });
      if (cursor) query.set('cursor', cursor);
      const page = await this.call<{ tasks: Task[]; next_cursor: string }>('tasks?' + query);
      for (const task of page.tasks) {
        checkScope(scope, task);
        tasks.push(task);
      }
      cursor = page.next_cursor;
    } while (cursor);
    return tasks;
  }

  async current(scope: Scope, id: string) {
    const task = await this.call<Task>('tasks/' + encodeURIComponent(id));
    checkScope(scope, task);
    if (task.id !== id) throw Error('scope');
    return task;
  }

  async create(scope: Scope, draft: Draft, key: string) {
    const result = await this.call<{ task: Task }>('tasks', 'POST',
      { ...draft, list_id: scope.list }, { 'Idempotency-Key': key });
    checkScope(scope, result.task);
    return result.task;
  }

  async change(scope: Scope, before: Task, done: boolean, steps: Step[], priority?: string) {
    let task = await this.current(scope, before.id);
    if (before.version !== task.version) throw Error('changed');
    const path = 'tasks/' + encodeURIComponent(task.id);
    if (steps.some((s, i) => s.done !== task.subtasks[i]?.done)) {
      const result = await this.call<{ task: Task }>(path, 'PATCH', { subtasks: steps },
        { 'If-Match': '"' + task.version + '"' });
      task = result.task;
      checkScope(scope, task);
    }
    if (priority && !task.work?.priority) {
      await this.call(path + '/work', 'PATCH', { priority });
    }
    if (done !== (task.status === 'done')) {
      const fresh = await this.current(scope, task.id);
      if (fresh.version !== task.version) throw Error('changed');
      await this.call(path + (done ? '/complete' : '/reopen'), 'POST');
    }
    return this.current(scope, task.id);
  }
}
