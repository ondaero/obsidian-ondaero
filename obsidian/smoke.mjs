// Run after vite build. Load the actual ZIP in a small in-memory Obsidian API double.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { strFromU8, unzipSync } from 'fflate';

const archive = unzipSync(readFileSync('dist/ondaero-obsidian.zip'));
const manifest = JSON.parse(strFromU8(archive['ondaero/manifest.json']));
assert.equal(manifest.id, 'ondaero');
assert.equal(manifest.isDesktopOnly, false);
assert.ok(archive['ondaero/styles.css'] && archive['ondaero/README.md']);

const local = new Map(), secrets = new Map(), commands = new Map(), protocols = new Map();
const files = new Map(), opened = [], calls = [], notices = [];
const task = { id: 'a', list_id: 'l', space_id: 's', version: 1, status: 'open', title: 'Example',
  tags: [], work: { priority: null }, subtasks: [] };
class TFile {
  constructor(path, parent, text) {
    Object.assign(this, { path, parent, text, extension: 'md' });
  }
}
const folder = { path: 'Work', isRoot: () => false, children: [] };
const app = {
  loadLocalStorage: k => structuredClone(local.get(k)),
  saveLocalStorage: (k, v) => local.set(k, structuredClone(v)),
  secretStorage: { getSecret: id => secrets.get(id), setSecret: (id, s) => secrets.set(id, s) },
  vault: {
    getName: () => 'Test vault', getAllFolders: () => [folder],
    getFolderByPath: path => path === folder.path ? folder : null,
    getAbstractFileByPath: path => files.get(path) ?? null,
    getFileByPath: path => files.get(path),
    read: f => f.text,
    create(path, text) {
      assert(!files.has(path));
      const file = new TFile(path, folder, text);
      files.set(path, file);
      folder.children.push(file);
    },
    process(file, transform) { file.text = transform(file.text); },
  },
  workspace: { getLeaf: () => ({ openFile: f => opened.push(f.path) }) },
};
class Container {
  buttons = new Map();
  fields = [];
  empty() { this.buttons.clear(); this.fields = []; }
  addClass() {}
  createEl() {}
  createDiv() {}
}
let modal;
class Modal {
  contentEl = new Container();
  constructor(app) { this.app = app; }
  open() { modal = this; this.onOpen(); }
  close() { modal = undefined; }
  setTitle() {}
}
class Setting {
  constructor(el) { this.el = this.descEl = el; }
  setName() { return this; }
  setDesc() { return this; }
  addButton(fn) {
    const control = {
      setButtonText(text) { this.text = text; return this; },
      setCta() { return this; }, setDisabled() {},
      onClick: handler => this.el.buttons.set(control.text, handler),
    };
    fn(control);
    return this;
  }
  addText(fn) {
    fn({ inputEl: {}, addOption() {}, setValue() { return this; }, onChange: f => this.el.fields.push(f) });
    return this;
  }
  addDropdown(fn) { return this.addText(fn); }
}
class Plugin {
  app = app;
  addCommand(c) { commands.set(c.id, c.callback); }
  addSettingTab(tab) { this.settingsTab = tab; }
  registerObsidianProtocolHandler(id, fn) { protocols.set(id, fn); }
}
const api = {
  TFile, Plugin, Modal, Setting, getLanguage: () => 'en',
  PluginSettingTab: class { containerEl = new Container(); constructor(app) { this.app = app; } },
  Notice: class { constructor(text) { notices.push(text); } },
  async requestUrl({ url, method, headers }) {
    calls.push(url);
    assert.equal(method, 'GET');
    assert.ok(headers.Authorization);
    const path = new URL(url).pathname;
    const json = {
      '/api/v1/me': { user: { id: 'me' }, scopes: ['tasks:read'] },
      '/api/v1/lists': { today: { date: '2026-12-19' }, lists: [
        { id: 'l', name: 'List', space_name: 'Team', space_id: 's', role: 'viewer' },
      ] },
      '/api/v1/tasks': { tasks: [task] }, '/api/v1/tasks/a': task,
    }[path];
    assert.ok(json);
    return { status: 200, json };
  },
};
const module = {};
runInNewContext(strFromU8(archive['ondaero/main.js']), {
  module, URL, URLSearchParams, crypto, require: id => { assert.equal(id, 'obsidian'); return api; },
});
const plugin = new module.exports();
plugin.onload();
commands.get('configure')();
const form = modal.contentEl;
form.fields[2](crypto.randomUUID());
await form.buttons.get('Load lists')();
form.fields[0]('Work');
form.buttons.get('Save selection')();
while (plugin.busy) await new Promise(resolve => setTimeout(resolve, 1));
assert.equal(files.size, 0);
await modal.contentEl.buttons.get('Create note')();
const path = 'Work/Ondaero-a.md';
assert.ok(files.get(path).text.includes('?task=a'));
const data = { user: 'me', task: 'a', list: 'l', web: 'https://app.ondaero.com' };
const count = calls.length;
await protocols.get('ondaero')({ ...data, list: 'other' });
assert.equal(opened.length, 0);
await protocols.get('ondaero')(data);
assert.deepEqual(opened, [path]);
assert.equal(count, calls.length);
plugin.settingsTab.display();
plugin.settingsTab.containerEl.buttons.get('Disconnect locally')();
assert.equal(plugin.config, undefined);
assert.ok([...secrets.values()].every(v => !v));
assert.equal(files.size, 1);
console.log('ZIP smoke passed: setup, explicit export, scoped offline link, disconnect.');
