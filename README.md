# Ondaero for Obsidian

Connect a folder in your vault to an [Ondaero](https://app.ondaero.com) list. Preview individual changes before creating tasks, exporting notes or syncing checkboxes. Link tasks back to notes and add a My Day report to Daily Notes.

[Download the plugin](https://github.com/ondaero/obsidian-ondaero/releases/latest/download/ondaero-obsidian.zip) · [English and Russian setup guide](obsidian/README.md) · [Issues](https://github.com/ondaero/obsidian-ondaero/issues)

## Install

1. Use Obsidian 1.11.4 or later. Start with a separate test vault. Extract the ZIP into `.obsidian/plugins/` so that the plugin entry is `.obsidian/plugins/ondaero/main.js`. Restart Obsidian and enable Ondaero under Community plugins.
2. In [Ondaero settings](https://app.ondaero.com/app/settings), choose Obsidian and enter the vault name to enable links from this browser. Create a dedicated API key limited to the lists you need. Read access allows export. Import and checkbox changes require write access.
3. Enter the Hub origin, website origin and API key in the plugin settings. Select an existing folder for each list. Run **Ondaero → Preview changes** and review the destination and task text before each operation.

You need an Ondaero account or a compatible self-hosted Hub. Sync is manual. Title, due date, tags, priority and child steps transfer at creation. Subsequent sync covers completion of linked tasks and steps. The Tasks plugin is optional. Its default emoji format and ordinary checkboxes are supported. Custom statuses and recurrence are outside this release.

## Network and privacy

On request the plugin contacts the Hub you configure, using HTTPS or loopback HTTP. It reads account and list metadata and fetches tasks for mapped lists. It sends selected tasks, steps and checkbox changes. List members can see imported tasks. Other note text, vault names and paths stay local. Your vault backup or sync provider may copy exported files.

The API key uses Obsidian SecretStorage. Device-local vault storage holds configuration, previous states, retry information and report text. To disconnect, revoke the dedicated API key in Ondaero, disconnect in the plugin and clear the vault name in the browser. Existing tasks and notes are preserved.

## Development

Use Node.js 24 and npm. The plugin entry is `obsidian/main.ts`. The ZIP includes the bilingual guide from `obsidian/README.md`.

```sh
npm ci
npm run build
npm test
```

The build produces `dist/main.js`, `dist/manifest.json`, `dist/styles.css` and `dist/ondaero-obsidian.zip`. Tests exercise Markdown, scoped sync, conflict handling and the packaged entry. Version 0.1.0 was also tested with Tasks 8.7.0 on Windows and Debian with Obsidian 1.13.7 and on Android with Obsidian 1.15.1.

## License

[GNU GPL version 3 only](LICENSE)
