# Smart Shop

Eine smarte, selbst gehostete Einkaufslisten-App mit KI-Unterstützung, Alexa-Sync und PWA-Support.

![Smart Shop Screenshot](header_screenshot.png)

---

## Features

- **Intelligente Artikel-Eingabe** – Artikel mit Menge und Einheit in natürlicher Sprache eingeben (z.B. `2x Milch 1L`)
- **Zonenbasierte Sortierung** – Artikel werden automatisch nach Supermarkt-Zonen geordnet (Obst & Gemüse, Kühlregal, Tiefkühl, Getränke, ...)
- **KI-Klassifizierung** – Lokale KI via [Ollama](https://ollama.com) ordnet neue Artikel automatisch der passenden Zone zu
- **Alexa-Integration** – Bidirektionale Synchronisation mit der Amazon Alexa Einkaufsliste
- **Einkaufshistorie & Vorschläge** – KI-basierte Vorschläge auf Basis vergangener Einkäufe
- **Mehrere Listen** – Unterstützung mehrerer Einkaufslisten mit teilbaren Links
- **Progressive Web App (PWA)** – Auf dem Homescreen installierbar, funktioniert offline
- **Self-hosted** – Vollständig lokal betreibbar, keine Cloud-Abhängigkeit

---

## Tech Stack

| Bereich | Technologie |
|---|---|
| Frontend | React, Vite, Tailwind CSS, Zustand |
| Backend | Node.js, Express |
| Datenbank | SQLite (`better-sqlite3`) |
| KI | Ollama (lokales LLM) |
| Container | Podman / Docker |

---

## Schnellstart mit Podman (empfohlen)

### Voraussetzungen

- [Podman](https://podman.io/) + [Podman Compose](https://github.com/containers/podman-compose)  
  **oder** Docker + Docker Compose

### 1. Repository klonen

```bash
git clone <repo-url>
cd ShoppingList
```

### 2. Umgebungsvariablen konfigurieren

Lege eine `.env`-Datei im Wurzelverzeichnis an:

```env
# Port der Anwendung (Standard: 8762)
PORT=8762

# Ollama-URL für KI-Funktionen (optional)
# Für Zugriff auf eine lokale Ollama-Instanz auf dem Host:
OLLAMA_URL=http://host.containers.internal:11434/api/generate

# Alexa-Integration (optional, siehe unten)
ALEXA_CLIENT_ID=
ALEXA_CLIENT_SECRET=
```

### 3. Starten

```bash
podman compose up --build -d
```

Die App ist danach unter **http://localhost:8762** erreichbar.

> Die SQLite-Datenbank wird im Verzeichnis `./data/` persistent gespeichert.

### Stoppen

```bash
podman compose down
```

---

## Lokale Entwicklung (ohne Container)

### Backend

```bash
cd server
npm install
npm run dev   # Startet mit nodemon (auto-reload)
```

### Frontend

```bash
cd client
npm install
npm run dev   # Vite Dev-Server mit HMR
```

Das Frontend läuft standardmäßig auf Port `5173`, das Backend auf Port `8762`.

---

## KI-Integration (Ollama)

Die App nutzt ein lokal laufendes LLM via [Ollama](https://ollama.com), um:

- Neue Artikel automatisch einer Supermarkt-Zone zuzuordnen
- Einkaufsvorschläge auf Basis der Einkaufshistorie zu generieren

**Ollama installieren und Modell laden:**

```bash
# Ollama installieren: https://ollama.com/download
ollama pull llama3.2
```

Die `OLLAMA_URL` in der `.env` muss auf die laufende Ollama-Instanz zeigen. Ohne konfiguriertes Ollama funktioniert die App weiterhin – die automatische Klassifizierung entfällt dann.

---

## Alexa-Integration

Die App kann mit der Amazon Alexa Einkaufsliste synchronisiert werden (bidirektional).

Voraussetzungen:
1. Ein [Amazon Developer Account](https://developer.amazon.com/)
2. Eine registrierte Alexa Skill App mit den OAuth2-Zugangsdaten
3. `ALEXA_CLIENT_ID` und `ALEXA_CLIENT_SECRET` in der `.env`

Die Verknüpfung kann nach dem Start der App in den **Einstellungen** der App vorgenommen werden.

---

## Projektstruktur

```
ShoppingList/
├── client/          # React Frontend (Vite, PWA)
│   └── src/
│       ├── components/
│       ├── pages/
│       ├── api/
│       └── store/
├── server/          # Node.js Backend (Express, SQLite)
│   ├── db/
│   ├── ollama.js    # KI-Integration
│   ├── alexa.js     # Alexa-Integration
│   ├── foodApi.js   # Lebensmittel-API
│   └── index.js
├── Containerfile    # Container-Build (Podman/Docker)
├── docker-compose.yml
└── .env             # Umgebungsvariablen (selbst anlegen)
```
