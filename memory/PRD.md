# PDF DSA v2 - PRD

## Original Problem Statement
Migliorare il codice PDF DSA per studenti con DSA:
1. Migliorare selezione testo
2. Evidenziare testo sia nella preview che nell'editor
3. Icone colorate per evidenziazione
4. TTS avanzato come Word Online

## What's Been Implemented

### Core Features (Completato)
- ✅ PDF.js per rendering e selezione testo
- ✅ Icone colorate per evidenziazione (giallo, verde, blu, rosa)
- ✅ Evidenziazione indipendente viewer/editor
- ✅ Sottolineatura rosso/blu
- ✅ Disegno a mano libera (tablet/Apple Pencil)
- ✅ Pannelli ridimensionabili
- ✅ Scrolling continuo PDF (fix CSS)
- ✅ Badge numero pagina su ogni pagina

### TTS Features (Completato)
- ✅ **Browser TTS** (Web Speech API) - istantaneo
- ✅ **OpenAI TTS** (alta qualità) - via backend
- ✅ **Word highlighting** sincronizzato durante lettura
- ✅ **Leggi dal cursore** - clicca dove vuoi iniziare
- ✅ **Leggi selezione** - seleziona il testo da leggere
- ✅ **Leggi tutto** - legge tutto il contenuto
- ✅ Controlli: play, pause, resume, stop
- ✅ Slider velocità (0.5x - 2.0x)
- ✅ Selezione voce (Browser o OpenAI)

### OCR & Export (Completato)
- ✅ **OCR per PDF scansionati** - OpenAI GPT-4o Vision
- ✅ **Esportazione PDF** con annotazioni (jsPDF)
- ✅ **Esportazione PNG** di ogni pagina
- ✅ **Copia pagina singola** nell'editor

### Persistenza (Completato)
- ✅ **Salva locale** (localStorage)
- ✅ **Export/Import JSON** annotazioni

## Bug Fix (6 Febbraio 2025)
- ✅ **FIX P0: Evidenziazione e Sottolineatura** - Corretto bug critico che impediva evidenziazione/sottolineatura sia nell'editor che nel viewer
  - Causa: la selezione veniva persa quando si cliccava sui pulsanti di formattazione
  - Soluzione: `document.addEventListener('mouseup')` per salvare la selezione in un ref, `range.cloneRange()` per preservarla, pulsanti con `onMouseDown` + `e.preventDefault()`
  - Test: 14/14 test passati (iteration_8.json)

## Miglioramenti (7 Febbraio 2025)
- ✅ **Text Layer PDF.js Ufficiale** - Usato `pdfjsLib.renderTextLayer()` per selezione testo più precisa
- ✅ **Evidenziazione Parola per Parola nel Viewer** - Nuovo sistema con overlay rettangolari:
  - Usa `range.getClientRects()` per ottenere i rettangoli precisi della selezione
  - Overlay layer separato (`hl-overlay`) con z-index corretto
  - Supporta highlight (giallo, verde, blu, rosa) e sottolineature (rosso, blu)
  - Ogni parola può essere evidenziata individualmente

## Tech Stack
- Frontend: React 19, PDF.js, jsPDF
- Backend: FastAPI, emergentintegrations
- TTS: Web Speech API (browser) + OpenAI tts-1
- OCR: OpenAI GPT-4o Vision

## API Endpoints
- `POST /api/tts` - Text-to-Speech OpenAI
- `POST /api/ocr` - OCR con Vision

## Test Reports
- /app/test_reports/iteration_7.json - 100% success rate
- /app/test_reports/iteration_8.json - 100% success rate (bug fix verification)

## Backlog / Task Futuri
- (P1) Integrazione Microsoft Azure TTS - playbook ottenuto, in attesa chiave API
- (P1) Esportazione PDF con annotazioni visibili - attualmente le evidenziazioni non sono incluse nel PDF esportato
- (P2) Migliorare fluidità evidenziazione TTS con transizioni CSS
- (P2) Migliorare estrazione testo (a volte unisce le parole)
- (P3) Persistenza su Cloud (Google Drive)
- (P3) Compatibilità cross-browser

## Note
Il TTS Browser (Web Speech API) richiede un browser con supporto voci. 
In ambiente headless o browser senza voci, usa OpenAI TTS come fallback.
