# Ondaero for Obsidian · 0.1.0

## Подключение

1. В тестовом хранилище распакуйте ZIP в `.obsidian/plugins/`. Должны получиться `ondaero/main.js` и `ondaero/manifest.json`. Перезапустите Obsidian 1.11.4+ и включите Ondaero в сторонних плагинах.
2. В веб-приложении Ondaero откройте Настройки → ИИ-ассистенты и интеграции → Obsidian. Сохраните имя хранилища для обратных ссылок в этом браузере. Создайте отдельный ключ API с доступом только к выбранным спискам. Для экспорта достаточно чтения. Для импорта и изменения задач нужна запись.
3. В настройках плагина укажите адрес Hub и веб-приложения без пути, затем ключ. Для облака по умолчанию используется `https://app.ondaero.com`. Для своего Hub укажите защищённый адрес REST и отдельно адрес сайта. На том же компьютере допустим `http://127.0.0.1:47803`.
4. Загрузите списки. Каждому нужному списку назначьте отдельную существующую папку. Выбирайте папки с подходящим уровнем доступа. Экспортированные задачи останутся в хранилище, в том числе после отзыва доступа. Вложенные папки не читаются.
5. Вызовите команду Ondaero → Предпросмотр изменений. Каждое действие подтверждается отдельно. Проверьте пространство, список, путь и текст подзадач. Для задачи с конфликтом выберите, чьи отметки сохранить. Для повторной синхронизации снова вызовите команду.

Поддерживаются обычные строки в начале строки и один уровень вложения в 2–4 пробела. При создании переносятся название, теги, срок, приоритет и подзадачи. В дальнейшем синхронизируются отметки выполнения родительской задачи и связанных подзадач. Не удаляйте ссылки Ondaero. Не копируйте связанную строку между списками.

```md
- [ ] Проверить отчёт #работа ⏫ 📅 2026-12-20
    - [x] Собрать цифры
    - [ ] Обсудить с командой
```

Плагин Tasks не обязателен. Для совместимости используйте стандартные чекбоксы и формат emoji. Учитывайте свой глобальный фильтр Tasks. Свои статусы и повторяющиеся задачи не поддерживаются. Приоритеты P0–P3 соответствуют 🔺, ⏫, 🔼, 🔽.

Для «Моего дня» укажите папку Daily Notes и формат имени YYYY-MM-DD. Дата берётся с Hub. Отчёт добавляется по подтверждению для каждого списка, где есть задачи на сегодня. Шаблон заголовка заметки понимает `{title}`, шаблон отчёта — `{date}`, `{done}` и `{count}`. Дневной отчёт — снимок на момент обновления. Если список опустел, прежний отчёт сохраняется.

Без сети продолжайте работать с заметками. При восстановлении связи снова откройте предпросмотр. Если ответ при импорте потерян, повторите операцию с той же строкой до истечения 23 часов, не меняя файл, положение строки и ключ. Позже сначала проверьте список вручную.

Чтобы отключиться, отзовите ключ в Ondaero и нажмите «Отключить на устройстве» в настройках плагина. Очистите поле имени хранилища в браузере. Заметки и задачи сохранятся.

## Setup

Extract the ZIP into the selected test vault's `.obsidian/plugins/` directory. Restart Obsidian 1.11.4+ and enable Ondaero under Community plugins. In Ondaero web settings, choose Obsidian and save the vault name locally for task links. Create a dedicated key restricted to specific lists. Read access enables export. Import and checkbox writes require write access.

In plugin settings enter the REST and website origins, then the key. Use HTTPS or HTTP on loopback. Load lists and assign each selected list its own existing folder. Run **Ondaero → Preview changes**. Confirm individual operations. Run again after offline edits. For a conflict choose which side's checkboxes to keep. Don't remove or copy generated links. On an uncertain import retry the same unchanged line in place within 23 hours with the same key. After that check the list manually.

Use top-level checkboxes and 2–4 spaces for one level of steps. Creation transfers title, tags, due date, priority and steps. Subsequent sync covers linked checkboxes. Tasks emoji priorities 🔺, ⏫, 🔼, 🔽 map to P0 through P3. Recurrence and custom statuses are unsupported. Select a Daily Notes folder using YYYY-MM-DD filenames to append My Day snapshots in the Hub time zone. Note headings accept `{title}`. Daily headings accept `{date}`, `{done}` and `{count}`. Old reports remain if the list becomes empty.

## Data and permissions / Данные и доступ

The plugin contacts the configured Hub on request. It fetches account and list metadata, then tasks in mapped lists. Only approved tasks and steps are sent on import. It does not upload note bodies, vault names or paths. The key uses Obsidian SecretStorage. Mappings, retry state and previous checkboxes and reports use vault-local device storage. Vault sync or backups may copy exported content. Never export private team tasks to a shared vault without permission. To stop, revoke the key, disconnect in the plugin and clear the browser vault field. No notes or tasks are deleted.

Запросы к Hub выполняются вручную. Читаются данные аккаунта, перечень доступных списков и задачи сопоставленных списков. Передаются выбранные задачи с подзадачами. Содержимое заметок вне этих строк, имя хранилища и пути не передаются. Ключ хранится в SecretStorage, настройки и состояние повторов, отчётов и отметок — локально для хранилища на устройстве. Синхронизация самого хранилища и резервные копии могут распространить экспортированные данные.

GPL-3.0-only · Ondaero
