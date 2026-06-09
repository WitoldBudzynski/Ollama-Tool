# Ollama Web Console

Angularowy panel WWW do zarządzania lokalną instancją Ollamy.

## Funkcje

- status lokalnego API Ollamy i wersja
- lista zainstalowanych modeli
- lista uruchomionych modeli
- zatrzymywanie uruchomionych modeli
- uruchamianie `ollama serve` z GUI
- podgląd szczegółów modelu: summary, Modelfile, parameters, template, system, license
- szybkie wykonywanie promptów przez lokalne API Ollamy
- `pull`, `push`, `copy`, `delete`, `create`
- log ostatnich operacji wykonywanych przez GUI

## Wymagania

- zainstalowana lokalnie Ollama CLI
- Node.js 24+

## Uruchomienie developerskie

```bash
npm install
npm start
```

To uruchamia równolegle:

- backend API na `http://localhost:3001`
- backend API na `http://localhost:3002`
- frontend Angular na `http://localhost:4201`

Frontend korzysta z proxy `/api` do backendu Node, a backend komunikuje się z lokalną Ollamą pod `http://127.0.0.1:11434`.

Jeżeli start developerski się wysypie, można rozdzielić procesy:

```bash
npm run start:server
npm run start:ui
```

Backend loguje teraz:

- start serwera i konfigurację hosta Ollamy
- każdy request HTTP i kod odpowiedzi
- wywołania do lokalnej Ollamy
- błędy procesu `uncaughtException` i `unhandledRejection`

## Build

```bash
npm run build
```

Artefakty frontendu trafiają do `dist/ollama-web`.

## Architektura

- `src/app/*`: główny interfejs Angular
- `server/index.js`: backend Express mapujący GUI na lokalne komendy i API Ollamy
- `proxy.conf.json`: proxy dla developmentu Angular
