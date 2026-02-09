# PDF DSA v3 - PRD

## Original Problem Statement
App PDF DSA per studenti con DSA (Disturbi Specifici dell'Apprendimento). Importato da ZIP e migliorato con:
1. Redesign UI/UX - Tema moderno e accessibile
2. TTS migliorato con voci aggiuntive
3. Export PDF con annotazioni incluse
4. Miglioramento estrazione testo (parole unite)
5. Evidenziatore a mano libera per PDF non nativi

## Architecture
- **Frontend**: React 19, PDF.js 3.11, jsPDF, Lucide React icons, Tailwind CSS
- **Backend**: FastAPI, emergentintegrations (TTS + OCR)
- **Database**: MongoDB (status checks, annotations)
- **TTS**: Web Speech API (browser) + OpenAI tts-1 (9 voci)
- **OCR**: OpenAI GPT-4o Vision via emergentintegrations

## API Endpoints
- `GET /api/` - Health check
- `POST /api/tts` - Text-to-Speech OpenAI (9 voci)
- `POST /api/ocr` - OCR con GPT-4o Vision
- `POST /api/status` - Status check
- `GET /api/status` - Get status checks

## What's Been Implemented (9 Feb 2025)

### v3 - Redesign + Nuove Funzionalita

#### 1. UI/UX Redesign - Tema "Calm Paper"
- Tema chiaro accessibile (#FDFBF7 background) ottimizzato per DSA
- Font **Lexend** (reading fluency) + **Atkinson Hyperlegible** (data/numbers)
- Icone Lucide React (stroke-width 2) al posto degli emoji
- Bottoni pill-shaped con hover effects e active states
- Color swatches circolari per evidenziazione
- Layout a pannelli ridimensionabili
- Touch targets 44px+ per accessibilita tablet
- `aria-label` su tutti i pulsanti
- `prefers-reduced-motion` support
- Scrollbar personalizzate

#### 2. TTS Migliorato
- 9 voci OpenAI: Nova, Alloy, Ash, Coral, Echo, Fable, Onyx, Sage, Shimmer
- Descrizioni in italiano per ogni voce
- Switch Browser TTS / OpenAI TTS
- Word-by-word highlighting sincronizzato
- Controlli: Play, Tutto, Pausa, Riprendi, Stop

#### 3. Export PDF con Annotazioni
- Highlights overlay inclusi nell'export PDF
- Sottolineature incluse nell'export PDF
- Disegni a mano libera inclusi nell'export PDF
- Export PNG include tutte le annotazioni

#### 4. Estrazione Testo Migliorata
- Algoritmo migliorato per rilevare spazi tra parole (usa `avgCharWidth * 0.4`)
- Migliore rilevamento nuove righe (`height * 0.35` threshold)
- Ricongiungimento intelligente parole con trattino
- Post-processing: rimozione spazi multipli, rilevamento paragrafi

#### 5. Evidenziatore a Mano Libera
- Nuova modalita "Evidenziatore" per PDF scansionati/foto
- Tratto semi-trasparente (opacity 0.3, width 20px)
- 4 colori evidenziatore (giallo, verde, blu, rosa)
- Toggle tra Penna e Evidenziatore (mutualmente esclusivi)
- Badge indicatore modalita attiva
- Pulsante "Torna a selezione" per uscire

#### 6. Bug Fix OCR
- Corretto uso API emergentintegrations: `ImageContent` + `file_contents`
- OCR ora funziona correttamente con GPT-4o Vision

### Funzionalita Ereditate da v2
- PDF Viewer con rendering PDF.js
- Evidenziazione testo (4 colori) nel viewer e editor
- Sottolineatura (rosso/blu)
- Disegno a mano libera (penna)
- OCR per PDF scansionati
- Copia selezione / Copia pagina
- Salvataggio locale (localStorage)
- Export/Import annotazioni JSON
- Pannelli ridimensionabili

## Test Reports
- /app/test_reports/iteration_1.json - 91.7% backend, 95% frontend (OCR fix)
- /app/test_reports/iteration_2.json - 100% backend, 95% frontend (tutti i 4 bugfix verificati)

## Backlog / Task Futuri
- (P1) Persistenza su Cloud (MongoDB) per annotazioni
- (P2) Dark mode toggle
- (P2) Drag & drop PDF upload
- (P2) Ricerca testo nel PDF
- (P3) Compatibilita cross-browser avanzata
- (P3) Collaborazione real-time

## Note
- EMERGENT_LLM_KEY necessaria per TTS OpenAI e OCR
- Browser TTS funziona solo in browser con supporto voci
- Font Lexend caricato da Google Fonts CDN
