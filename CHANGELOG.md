# Changelog

## 1.3.0

- Modules with their own page (`public/index.html`) now show an **Open page** link on their card.

## 1.2.0

- Settings hints now come from `config.schema.json` (JSON Schema), the existing MagicMirror convention. Modules that ship one get dropdowns, descriptions and input checks automatically. Thanks @KristjanESPERANTO.
- `config-editor.json` is deprecated but still read when a module has no `config.schema.json`.

## 1.1.0

- New `shortcut` option: `http://<mirror-ip>:8080/settings` now opens the editor. Set a different path, or `""` to turn it off.

## 1.0.0

- First release: structured editor for every module, option discovery from module defaults,
  raw editors for config.js and custom.css, validation before save, automatic backups and restore,
  live custom.css reload, optional `config-editor.json` hints.
