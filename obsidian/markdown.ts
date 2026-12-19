import type { Draft, Scope, Step, Task } from './hub';

const marks = ['🔺', '⏫', '🔼', '🔽'];
const checkbox = /^( *)([-*+] \[)([ xX])\]\s+(.+)$/;
export type Row = { line: number; done: boolean; text: string };
export type Block = Row & { children: Row[] };

function row(line: number, match: RegExpMatchArray): Row {
  return { line, done: match[3] !== ' ', text: match[4]!.trim() };
}

// Only top-level checkboxes and their immediate steps. Never interpret examples in fenced code.
export function blocks(source: string) {
  const lines = source.split(/\r?\n/);
  const result: Block[] = [];
  let fence = '';
  let frontMatter = lines[0] === '---';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (frontMatter) {
      if (i && /^(---|\.\.\.)\s*$/.test(line)) frontMatter = false;
      continue;
    }
    if (fence) {
      if (line.trim().startsWith(fence) && !line.trim().split(fence[0]!).join('')) fence = '';
      continue;
    }
    const delimiter = line.match(/^\s*(`{3,}|~{3,})/);
    if (delimiter) { fence = delimiter[1]!; continue; }
    const match = line.match(checkbox);
    if (!match || match[1]) continue;
    const block = { ...row(i, match), children: [] as Row[] };
    let indent = '';
    while (i + 1 < lines.length) {
      const child = lines[i + 1]!.match(checkbox);
      if (!child || !/^ {2,4}$/.test(child[1]!) || (indent && child[1] !== indent)) break;
      indent = child[1]!;
      block.children.push(row(++i, child));
    }
    result.push(block);
  }
  return result;
}

export function draft(block: Block) {
  if ([block, ...block.children].some(r => /\[Ondaero\]\(|\/app\/lists\/.*\?task=|🔁|🛫|⏳|🆔|⛔|<!--/.test(r.text))) return;
  const tags: string[] = [];
  const mark = marks.find(m => block.text.includes(m));
  const due = block.text.match(/📅\s*(\d{4}-\d\d-\d\d)(?:\s+(\d\d:\d\d))?/);
  const title = block.text.replace(/(?:^|\s)#([\p{L}\p{N}_/-]+)/gu, (_, tag) => {
    tags.push(tag); return '';
  }).replace(due?.[0] ?? '', '').replace(mark ?? '', '')
    .replace(/✅\s*\d{4}-\d\d-\d\d/g, '').trim();
  if (!title || title.length > 500 || tags.length > 20 || tags.some(t => t.length > 32)
    || block.children.length > 100 || block.children.some(c => !c.text || c.text.length > 500)) return;
  const data: Draft = {
    title, tags, due_date: due?.[1], due_time: due?.[2],
    subtasks: block.children.map((c, position) => ({
      id: 'step-' + position, title: c.text, position, done: c.done,
    })),
  };
  return { data, priority: mark ? 'P' + marks.indexOf(mark) : undefined };
}

export function url(web: string, scope: Scope, id: string) {
  return web + '/app/lists/' + encodeURIComponent(scope.list) + '?task=' + encodeURIComponent(id);
}

function link(href: string, step?: string) {
  return '[Ondaero](' + href + (step ? '#step-' + encodeURIComponent(step).replaceAll(')', '%29') : '') + ')';
}

export function linked(source: string, block: Block, href: string, steps: Step[]) {
  const lines = source.split('\n');
  [block, ...block.children].forEach((r, i) => {
    lines[r.line] = lines[r.line]!.replace(/(\[[ xX]\]\s+)/,
      '$1' + link(href, i ? steps[i - 1]!.id : undefined) + ' ');
  });
  return lines.join('\n');
}

// Hub text is untrusted Markdown. In particular, don't load remote images or transclude local notes.
function literal(text: string) {
  return text.replace(/[\r\n\u2028\u2029]/g, ' ').replace(/[\\`*_{}[\]()<>!#|~$%&^]/g, '\\$&');
}

export function render(task: Task, href: string, template: string) {
  const title = literal(task.title);
  const header = template.replaceAll('{title}', () => title);
  const fields = [
    ...task.tags.map(t => /^[\p{L}\p{N}_/-]+$/u.test(t) ? '#' + t : literal('#' + t)),
    marks[Number(task.work.priority?.slice(1))],
    task.due && '📅 ' + task.due.date + (task.due.time ? ' ' + task.due.time : ''),
  ].filter(Boolean);
  return [
    header, '', ['- [' + (task.status === 'done' ? 'x' : ' ') + ']', link(href), title, ...fields].join(' '),
    ...task.subtasks.map(s => '    - [' + (s.done ? 'x' : ' ') + '] ' + link(href, s.id) + ' ' + literal(s.title)),
    '',
  ].join('\n');
}

export type Baseline = { version: number; done: boolean; steps: Record<string, boolean> };
export function baseline(task: Task): Baseline {
  return { version: task.version, done: task.status === 'done',
    steps: Object.fromEntries(task.subtasks.map(s => [s.id, s.done])) };
}

export function differences(block: Block, href: string, task: Task, base?: Baseline) {
  const pairs: { row: Row; remote: boolean; previous?: boolean; step?: string }[] = [
    { row: block, remote: task.status === 'done', previous: base?.done },
  ];
  for (const step of task.subtasks) {
    const matches = block.children.filter(child => child.text.includes(link(href, step.id)));
    if (matches.length === 1) pairs.push({ row: matches[0]!, remote: step.done, previous: base?.steps[step.id], step: step.id });
  }
  const changes = pairs.filter(p => p.remote !== p.row.done);
  const push = changes.some(p => p.previous === p.remote);
  const pull = changes.some(p => p.previous === p.row.done);
  const conflict = changes.some(p => p.previous === undefined) || (push && (pull || base?.version !== task.version));
  return { changes, conflict, push };
}

export function checked(source: string, changes: ReturnType<typeof differences>['changes']) {
  const lines = source.split('\n');
  for (const { row, remote } of changes) {
    lines[row.line] = lines[row.line]!.replace(/^( *[-*+] \[)[ xX]\]/, '$1' + (remote ? 'x' : ' ') + ']');
    if (!remote) lines[row.line] = lines[row.line]!.replace(/ +✅\s*\d{4}-\d\d-\d\d(?=\s*$)/, '');
  }
  return lines.join('\n');
}

export function report(tasks: Task[], web: string, scope: Scope, date: string, template: string) {
  const today = tasks.filter(t => t.my_day === date);
  const title = template.replaceAll('{date}', date).replaceAll('{count}', String(today.length))
    .replaceAll('{done}', String(today.filter(t => t.status === 'done').length));
  return [title, ...today.map(t => '- ' + (t.status === 'done' ? '✓' : '○') +
    ' [' + literal(t.title) + '](' + url(web, scope, t.id) + ')')].join('\n');
}
