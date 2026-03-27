# Smart Shopping Tool

Das Smart Shopping Tool ist eine moderne App zur Verwaltung deiner Einkaufslisten. Die Anwendung kombiniert ein schlankes, reaktionsschnelles Frontend mit einem robusten Backend. Sie bietet Funktionen zur intelligenten Ergänzung von Lebensmitteln, potenziell unterstützt durch KI-Integrationen (via Ollama).

## Architektur

Das Projekt basiert auf einem Monorepo und ist in zwei Hauptkomponenten unterteilt:

### Frontend (`/client`)
- **Framework**: React / Vite
- **Typ**: Progressive Web App (PWA)
- **Styling**: Tailwind CSS
- **Zweck**: Bietet eine schnelle, reaktionsschnelle und moderne Benutzeroberfläche für Endnutzer. Durch die PWA-Unterstützung kann die App auch problemlos auf mobilen Geräten installiert werden.

### Backend (`/server`)
- **Framework**: Node.js mit Express
- **Datenbank**: SQLite (unter Verwendung von `better-sqlite3`)
- **Zweck**: Stellt eine REST-API bereit und verarbeitet die Logik, wie z.B. Datenhaltung, Abrufe externer Food-APIs und KI-Prompts via lokaler Ollama-Integration.

## Deployment mit Podman

Die Anwendung kann vollständig isoliert mithilfe von Containern ausgeführt werden. Es wird standardmäßig ein `Containerfile` bereitgestellt, das ideal für die Nutzung mit **Podman** geeignet ist.

### Voraussetzungen

- [Podman](https://podman.io/)
- [Podman Compose](https://github.com/containers/podman-compose)

### Anwendung starten

Um die Anwendung (Frontend und Backend in einem Container gebündelt) zu bauen und zu starten, nutze den folgenden Befehl im Wurzelverzeichnis des Repositories:

```bash
podman compose up --build -d
```

- Der Befehl baut das Image anhand des `Containerfile`.
- Das Frontend wird im Container kompiliert und vom Node.js Backend ausgeliefert (typischerweise auf Port `8762`).
- Über die `docker-compose.yml` wird ein lokales Volume (`shop_data`) angelegt, welches die SQLite Datenbank persistent speichert.

### Umgebungsvariablen

In der `docker-compose.yml` können Umgebungsvariablen angepasst werden.
Eine wichtige Variable ist z.B. die URL für Ollama, falls du die KI-Funktionalität nutzt:
- `OLLAMA_URL`: Standardmäßig konfiguriert auf `http://host.containers.internal:11434/api/generate` (für Zugriff auf eine lokale Ollama Instanz auf dem Host-System).

## Entwicklungsmodus (Lokal)

Für die lokale Entwicklung ohne Container:

1. **Backend starten:**
   ```bash
   cd server
   npm install
   npm start # oder node index.js
   ```

2. **Frontend starten:**
   ```bash
   cd client
   npm install
   npm run dev
   ```
