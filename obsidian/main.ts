import { getLanguage, Modal, Notice, Plugin, PluginSettingTab, requestUrl, Setting, TFile, type Vault } from 'obsidian';
import { en } from '../src/i18n/obsidian-en';
import { ru } from '../src/i18n/obsidian-ru';
import { Hub, origin, type Scope, type Transport } from './hub';
import { blocks, url } from './markdown';
import { emptyMemory, preview, type Action, type Config, type Files, type Memory } from './sync';

const t: typeof en = getLanguage().startsWith('ru') ? ru : en;
const storage = 'ondaero-settings';
const history = 'ondaero-history';
const transport: Transport = async (url, method, headers, body) => {
  const response = await requestUrl({ url, method, headers, body, throw: false });
  if (response.status === 409) throw Error('changed');
  if ([403, 404].includes(response.status)) throw Error('scope');
  if (response.status < 200 || response.status >= 300) throw Error('request');
  return response.json;
};

function message(error: unknown) {
  switch (error instanceof Error && error.message) {
    case 'changed': return t.changed;
    case 'scope': return t.scope;
    case 'expired': return t.expired;
    default: return t.fail;
  }
}

function vaultFiles(vault: Vault, config: Config): Files {
  const allowed = new Set(config.scopes.map(s => s.folder));
  if (config.daily) allowed.add(config.daily);
  function folderAt(path: string) {
    const folder = vault.getFolderByPath(path);
    if (!allowed.has(path) || !folder || folder.path !== path || folder.isRoot()) throw Error('scope');
    return folder;
  }
  function fileAt(path: string) {
    const folder = folderAt(path.slice(0, path.lastIndexOf('/')));
    const file = vault.getAbstractFileByPath(path);
    if (!path.endsWith('.md') || (file && (!(file instanceof TFile) || file.parent !== folder || file.path !== path))) {
      throw Error('scope');
    }
    return file;
  }
  return {
    notes: folder => folderAt(folder).children.flatMap(f => f instanceof TFile && f.extension === 'md' ? [f.path] : []),
    async read(path) {
      const file = fileAt(path);
      return file ? vault.read(file) : null;
    },
    async replace(path, before, after) {
      const file = fileAt(path);
      if (!file && before === null) await vault.create(path, after);
      else if (file && before !== null) {
        await vault.process(file, current => {
          if (file.path !== path || current !== before) throw Error('changed');
          return after;
        });
      } else throw Error('changed');
    },
  };
}

export default class Ondaero extends Plugin {
  config?: Config;
  busy = false;
  generation = 0;

  onload() {
    this.config = this.app.loadLocalStorage(storage) ?? undefined;
    this.addSettingTab(new Settings(this));
    this.addCommand({ id: 'preview', name: t.preview, callback: () => this.review() });
    this.addCommand({ id: 'configure', name: t.configure, callback: () => new Setup(this).open() });
    this.registerObsidianProtocolHandler('ondaero', async data => {
      const config = this.config;
      const scope = config?.scopes.find(s => s.list === data.list);
      if (!config || !scope || !data.task || data.web !== config.web || data.user !== config.user) {
        new Notice(t.noNote);
        return;
      }
      try {
        const files = vaultFiles(this.app.vault, config);
        const ref = '[Ondaero](' + url(config.web, scope, data.task) + ')';
        const matches = [];
        for (const path of files.notes(scope.folder)) {
          if (blocks(await files.read(path) ?? '').some(b => b.text.includes(ref))) matches.push(path);
        }
        const file = matches.length === 1 && this.app.vault.getFileByPath(matches[0]!);
        if (file && this.config === config) await this.app.workspace.getLeaf().openFile(file);
        else new Notice(t.noNote);
      } catch { new Notice(t.noNote); }
    });
  }

  review() {
    if (this.config) new Review(this, this.config).open();
    else new Setup(this).open();
  }

  setConfig(config?: Config) {
    if (this.busy) throw Error('changed');
    const old = this.config;
    if (old && old.secret !== config?.secret) this.app.secretStorage.setSecret(old.secret, '');
    if (!config || old?.user !== config.user || old.api !== config.api) this.app.saveLocalStorage(history, null);
    this.app.saveLocalStorage(storage, config ?? null);
    this.config = config;
  }
}

class Settings extends PluginSettingTab {
  constructor(private integration: Ondaero) { super(integration.app, integration); }
  display() {
    const { containerEl: el, integration: plugin } = this;
    el.empty();
    new Setting(el).setName(this.app.vault.getName()).setDesc(t.intro).addButton(b => b.setButtonText(t.configure)
      .onClick(() => new Setup(plugin, () => this.display()).open()));
    if (!plugin.config) return;
    new Setting(el).setName(t.sync).addButton(b => b.setButtonText(t.preview).setCta().onClick(() => plugin.review()));
    new Setting(el).setName(t.disconnect).setDesc(t.revoke).addButton(b => b.setButtonText(t.disconnect).onClick(() => {
      if (plugin.busy) { new Notice(t.busy); return; }
      plugin.setConfig();
      this.display();
    }));
  }
}

class Setup extends Modal {
  constructor(private plugin: Ondaero, private refresh?: () => void) { super(plugin.app); }

  onOpen() {
    const current = this.plugin.config;
    this.contentEl.addClass('ondaero-panel');
    this.setTitle(t.setup + ' · ' + this.app.vault.getName());
    const el = this.contentEl;
    el.createEl('p', { text: t.intro });
    let api = current?.api ?? 'https://app.ondaero.com';
    let web = current?.web ?? api;
    let key = '';
    new Setting(el).setName(t.api).addText(c => c.setValue(api).onChange(v => { api = v; }));
    new Setting(el).setName(t.web).addText(c => c.setValue(web).onChange(v => { web = v; }));
    new Setting(el).setName(t.key).setDesc(current ? t.keep : '').addText(c => {
      c.inputEl.type = 'password';
      c.inputEl.autocomplete = 'off';
      c.onChange(v => { key = v.trim(); });
    });
    new Setting(el).addButton(button => button.setButtonText(t.connect).setCta().onClick(async () => {
      button.setDisabled(true);
      try {
        const base = origin(api);
        const site = origin(web);
        const token = key || (base === current?.api && this.app.secretStorage.getSecret(current.secret));
        if (!token || this.plugin.config !== current) throw Error('request');
        const catalog = await new Hub(base, token, transport).catalog();
        if (this.plugin.config !== current) throw Error('changed');
        const previous = current?.api === base && current.user === catalog.user ? current : undefined;
        el.empty();
        el.createEl('p', { text: base + ' · ' + site });
        el.createEl('p', { text: t.folders });
        const folders = this.app.vault.getAllFolders(false).map(f => f.path).sort();
        const select = (title: string, value: string, change: (value: string) => void) => {
          new Setting(el).setName(title).addDropdown(d => {
            d.addOption('', t.none);
            for (const folder of folders) d.addOption(folder, folder);
            d.setValue(value).onChange(change);
          });
        };
        const scopes: Scope[] = [];
        for (const list of catalog.lists) {
          const old = previous?.scopes.find(s => s.list === list.id && s.space === list.space_id);
          const scope = { list: list.id, space: list.space_id, folder: old && folders.includes(old.folder) ? old.folder : '' };
          scopes.push(scope);
          select(list.space_name + ' › ' + list.name + (!catalog.write || list.role === 'viewer' ? ' · ' + t.readOnly : ''),
            scope.folder, v => { scope.folder = v; });
        }
        let daily = previous?.daily && folders.includes(previous.daily) ? previous.daily : '';
        select(t.dailyFolder, daily, v => { daily = v; });
        let noteTemplate = previous?.noteTemplate ?? '# {title}';
        let reportTemplate = previous?.reportTemplate ?? t.reportDefault;
        new Setting(el).setName(t.note).addText(c => c.setValue(noteTemplate).onChange(v => { noteTemplate = v; }));
        new Setting(el).setName(t.report).addText(c => c.setValue(reportTemplate).onChange(v => { reportTemplate = v; }));
        new Setting(el).addButton(b => b.setButtonText(t.save).setCta().onClick(() => {
          const chosen = scopes.filter(s => s.folder);
          if (!chosen.length || new Set(chosen.map(s => s.folder)).size !== chosen.length) { new Notice(t.scope); return; }
          if (this.plugin.busy || this.plugin.config !== current) { new Notice(t.busy); return; }
          const secret = previous?.secret ?? 'ondaero-' + crypto.randomUUID();
          this.app.secretStorage.setSecret(secret, token);
          this.plugin.setConfig({ user: catalog.user, web: site, api: base, scopes: chosen,
            secret, daily, noteTemplate, reportTemplate });
          this.close();
          this.refresh?.();
          this.plugin.review();
        }));
      } catch (error) { new Notice(message(error)); button.setDisabled(false); }
    }));
  }
}

class Review extends Modal {
  constructor(private plugin: Ondaero, private config: Config) { super(plugin.app); }

  onOpen() {
    this.setTitle(t.preview + ' · ' + this.app.vault.getName());
    this.contentEl.addClass('ondaero-panel');
    void this.run();
  }

  async run(apply?: () => Promise<void>) {
    const { plugin, config, contentEl: el } = this;
    if (plugin.busy) { new Notice(t.busy); return; }
    plugin.busy = true;
    const generation = ++plugin.generation;
    el.empty();
    el.createEl('p', { text: t.loading });
    try {
      if (plugin.config !== config) throw Error('scope');
      const token = this.app.secretStorage.getSecret(config.secret);
      if (!token) throw Error('request');
      if (apply) { await apply(); new Notice(t.done); }
      const memory: Memory = this.app.loadLocalStorage(history) ?? emptyMemory();
      const changes = await preview(new Hub(config.api, token, transport), config,
        vaultFiles(this.app.vault, config), memory, () => this.app.saveLocalStorage(history, memory));
      el.empty();
      el.createEl('p', { text: changes.length ? t.summary : t.empty });
      for (const change of changes) {
        const entry = new Setting(el).setName(change.list).setDesc(change.path);
        entry.descEl.createDiv({ cls: 'ondaero-diff', text: change.detail });
        if (change.warning) entry.descEl.createEl('strong', { text: t[change.warning] });
        for (const action of Object.keys(change.actions) as Action[]) {
          entry.addButton(b => b.setButtonText(t[action]).onClick(() => {
            if (generation !== plugin.generation) { new Notice(t.changed); return; }
            return this.run(change.actions[action]);
          }));
        }
      }
    } catch (error) {
      el.empty();
      el.createEl('p', { text: message(error) });
      new Setting(el).addButton(b => b.setButtonText(t.again).onClick(() => this.run()));
    } finally { plugin.busy = false; }
  }
}
