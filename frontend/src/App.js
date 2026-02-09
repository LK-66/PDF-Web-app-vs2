import React, { useState, useEffect, useRef, useCallback } from "react";
import * as pdfjsLib from "pdfjs-dist";
import { jsPDF } from "jspdf";
import axios from "axios";
import {
  FileText, Upload, ZoomIn, ZoomOut, Maximize2, Trash2,
  Highlighter, Pen, Eraser, Copy, Download, Image,
  Play, Pause, Square, SkipForward, Volume2, BookOpen,
  Save, FileDown, FileUp, Info, Lightbulb, ScanSearch,
  ChevronDown, X, MousePointer2
} from "lucide-react";
import "@/App.css";

pdfjsLib.GlobalWorkerOptions.workerSrc = `//cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js`;

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const HIGHLIGHT_COLORS = [
  { name: "yellow", class: "hl-yellow", color: "#FBBF24" },
  { name: "green", class: "hl-green", color: "#34D399" },
  { name: "blue", class: "hl-blue", color: "#60A5FA" },
  { name: "pink", class: "hl-pink", color: "#F472B6" },
];

const UNDERLINE_COLORS = [
  { name: "red", class: "ul-red", color: "#EF4444" },
  { name: "blue", class: "ul-blue", color: "#3B82F6" },
];

const TTS_VOICES = [
  { id: "nova", name: "Nova", desc: "Calda" },
  { id: "alloy", name: "Alloy", desc: "Neutra" },
  { id: "ash", name: "Ash", desc: "Morbida" },
  { id: "coral", name: "Coral", desc: "Narrativa" },
  { id: "echo", name: "Echo", desc: "Maschile" },
  { id: "fable", name: "Fable", desc: "Espressiva" },
  { id: "onyx", name: "Onyx", desc: "Profonda" },
  { id: "sage", name: "Sage", desc: "Chiara" },
  { id: "shimmer", name: "Shimmer", desc: "Vivace" },
];

const STORAGE_KEY = "pdf-dsa-annotations";

// ── PDF Page Component ──
const PdfPage = React.memo(({ pageNum, pdfDoc, scale, drawings, viewerHighlights, isDrawingMode, isHighlighterMode, penColor, penSize, highlighterColor, highlighterSize, onDrawingUpdate, onTextLayerReady }) => {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const drawCanvasRef = useRef(null);
  const textLayerRef = useRef(null);
  const renderTaskRef = useRef(null);
  const isDrawingRef = useRef(false);
  const tempCanvasRef = useRef(null); // Temp canvas for highlighter strokes

  useEffect(() => {
    let isMounted = true;
    const render = async () => {
      if (!pdfDoc || !canvasRef.current) return;
      if (renderTaskRef.current) { try { renderTaskRef.current.cancel(); } catch (e) {} }
      try {
        const page = await pdfDoc.getPage(pageNum);
        if (!isMounted) return;
        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        renderTaskRef.current = page.render({ canvasContext: ctx, viewport });
        await renderTaskRef.current.promise;
        if (!isMounted) return;

        if (drawCanvasRef.current) {
          drawCanvasRef.current.width = viewport.width;
          drawCanvasRef.current.height = viewport.height;
          if (drawings[pageNum]) {
            const img = new window.Image();
            img.onload = () => {
              if (drawCanvasRef.current) drawCanvasRef.current.getContext('2d').drawImage(img, 0, 0);
            };
            img.src = drawings[pageNum];
          }
        }

        if (textLayerRef.current) {
          textLayerRef.current.innerHTML = "";
          textLayerRef.current.style.width = viewport.width + "px";
          textLayerRef.current.style.height = viewport.height + "px";
          textLayerRef.current.style.setProperty('--scale-factor', scale);
          const textContent = await page.getTextContent();
          if (!isMounted) return;
          const hasText = textContent.items.some((item) => item.str && item.str.trim());

          if (pdfjsLib.renderTextLayer) {
            const task = pdfjsLib.renderTextLayer({
              textContentSource: textContent,
              container: textLayerRef.current,
              viewport,
              textDivs: [],
            });
            if (task?.promise) await task.promise;
            else await task;
          } else {
            textContent.items.forEach(item => {
              if (!item.str) return;
              const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
              const fontHeight = Math.sqrt(tx[0] * tx[0] + tx[1] * tx[1]);
              const span = document.createElement('span');
              span.textContent = item.str;
              span.style.left = tx[4] + 'px';
              span.style.top = (tx[5] - fontHeight) + 'px';
              span.style.fontSize = fontHeight + 'px';
              textLayerRef.current.appendChild(span);
            });
          }
          if (onTextLayerReady) onTextLayerReady(pageNum, !hasText);
        }
      } catch (err) {
        if (err.name !== 'RenderingCancelledException') console.error('Render error page', pageNum, err);
      }
    };
    render();
    return () => { isMounted = false; if (renderTaskRef.current) { try { renderTaskRef.current.cancel(); } catch (e) {} } };
  }, [pdfDoc, pageNum, scale, drawings, onTextLayerReady]);

  const getCoordinates = (e) => {
    if (!drawCanvasRef.current) return { x: 0, y: 0 };
    const rect = drawCanvasRef.current.getBoundingClientRect();
    const clientX = e.clientX ?? e.touches?.[0]?.clientX ?? 0;
    const clientY = e.clientY ?? e.touches?.[0]?.clientY ?? 0;
    return { x: clientX - rect.left, y: clientY - rect.top };
  };

  const startDrawing = (e) => {
    if (!isDrawingMode && !isHighlighterMode) return;
    if (!drawCanvasRef.current) return;
    e.preventDefault();
    isDrawingRef.current = true;
    const { x, y } = getCoordinates(e);

    if (isHighlighterMode) {
      // Create a temp offscreen canvas matching draw canvas size
      const dc = drawCanvasRef.current;
      const tmp = document.createElement('canvas');
      tmp.width = dc.width;
      tmp.height = dc.height;
      tempCanvasRef.current = tmp;
      const tctx = tmp.getContext('2d');
      tctx.strokeStyle = highlighterColor;
      tctx.lineWidth = highlighterSize;
      tctx.lineCap = 'round';
      tctx.lineJoin = 'round';
      tctx.globalAlpha = 1.0;
      tctx.beginPath();
      tctx.moveTo(x, y);
    } else {
      const ctx = drawCanvasRef.current.getContext('2d');
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1.0;
      ctx.strokeStyle = penColor;
      ctx.lineWidth = penSize;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(x, y);
    }
  };

  const draw = (e) => {
    if (!isDrawingRef.current || !drawCanvasRef.current) return;
    e.preventDefault();
    const { x, y } = getCoordinates(e);

    if (isHighlighterMode && tempCanvasRef.current) {
      const tctx = tempCanvasRef.current.getContext('2d');
      tctx.lineTo(x, y);
      tctx.stroke();
      // Show live preview: redraw main canvas + temp overlay
      const dc = drawCanvasRef.current;
      const ctx = dc.getContext('2d');
      // Restore previous drawings state
      ctx.clearRect(0, 0, dc.width, dc.height);
      if (drawings[pageNum]) {
        const img = new window.Image();
        img.src = drawings[pageNum];
        // Sync draw — img is likely cached from render
        if (img.complete) ctx.drawImage(img, 0, 0);
      }
      // Draw temp canvas with low alpha for preview
      ctx.globalAlpha = 0.25;
      ctx.drawImage(tempCanvasRef.current, 0, 0);
      ctx.globalAlpha = 1.0;
    } else {
      const ctx = drawCanvasRef.current.getContext('2d');
      ctx.lineTo(x, y);
      ctx.stroke();
    }
  };

  const stopDrawing = () => {
    if (!isDrawingRef.current || !drawCanvasRef.current) return;
    isDrawingRef.current = false;

    if (isHighlighterMode && tempCanvasRef.current) {
      // Composite temp canvas onto main drawing canvas with controlled alpha
      const dc = drawCanvasRef.current;
      const ctx = dc.getContext('2d');
      ctx.clearRect(0, 0, dc.width, dc.height);
      // Redraw existing drawings
      if (drawings[pageNum]) {
        const img = new window.Image();
        img.src = drawings[pageNum];
        if (img.complete) ctx.drawImage(img, 0, 0);
      }
      // Merge the highlighter stroke with uniform alpha (no overlap buildup)
      ctx.globalAlpha = 0.25;
      ctx.drawImage(tempCanvasRef.current, 0, 0);
      ctx.globalAlpha = 1.0;
      tempCanvasRef.current = null;
      onDrawingUpdate(pageNum, dc.toDataURL());
    } else {
      const ctx = drawCanvasRef.current.getContext('2d');
      ctx.closePath();
      ctx.globalAlpha = 1.0;
      ctx.globalCompositeOperation = 'source-over';
      onDrawingUpdate(pageNum, drawCanvasRef.current.toDataURL());
    }
  };

  const isActive = isDrawingMode || isHighlighterMode;

  return (
    <div ref={containerRef} className="page-wrapper" data-page={pageNum} data-testid={`pdf-page-${pageNum}`}>
      <div className="page-number-badge">Pag. {pageNum}</div>
      <canvas ref={canvasRef} className="pdf-canvas" />
      <div ref={textLayerRef} className={`text-layer ${isActive ? 'drawing-mode' : ''}`} />
      <div className="hl-overlay">
        {viewerHighlights.filter(h => h.page === pageNum).map(h => (
          <div key={h.id} className={`hl-box ${h.className}`}
            style={{
              left: h.x * scale,
              top: h.y * scale,
              width: h.w * scale,
              height: h.h * scale,
            }} />
        ))}
      </div>
      <canvas ref={drawCanvasRef}
        className={`drawing-canvas ${isActive ? 'active' : ''}`}
        style={isHighlighterMode ? { cursor: 'url("data:image/svg+xml,<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'24\' height=\'24\' viewBox=\'0 0 24 24\'><rect x=\'4\' y=\'8\' width=\'16\' height=\'8\' rx=\'2\' fill=\'%23FBBF24\' opacity=\'0.5\'/></svg>") 12 12, crosshair' } : undefined}
        onMouseDown={startDrawing} onMouseMove={draw}
        onMouseUp={stopDrawing} onMouseLeave={stopDrawing}
        onTouchStart={startDrawing} onTouchMove={draw} onTouchEnd={stopDrawing}
      />
    </div>
  );
});

function App() {
  const [pdfDoc, setPdfDoc] = useState(null);
  const [pdfFile, setPdfFile] = useState(null);
  const [scale, setScale] = useState(1.0);
  const [pdfStatus, setPdfStatus] = useState("Pronto - Carica un PDF");
  const [numPages, setNumPages] = useState(0);
  const [drawings, setDrawings] = useState({});
  const [pageNumbers, setPageNumbers] = useState([]);
  const [scannedPages, setScannedPages] = useState({});
  const [viewerHighlights, setViewerHighlights] = useState([]);

  // Drawing modes
  const [isDrawingMode, setIsDrawingMode] = useState(false);
  const [isHighlighterMode, setIsHighlighterMode] = useState(false);
  const [penColor, setPenColor] = useState("#EF4444");
  const [penSize, setPenSize] = useState(3);
  const [highlighterColor, setHighlighterColor] = useState("#FBBF24");
  const [highlighterSize, setHighlighterSize] = useState(20);

  const [viewerWidth, setViewerWidth] = useState(55);
  const isResizing = useRef(false);

  const editorRef = useRef(null);
  const [hasSelection, setHasSelection] = useState(false);

  const [ttsStatus, setTtsStatus] = useState("idle");
  const [ttsVoice, setTtsVoice] = useState("nova");
  const [ttsSpeed, setTtsSpeed] = useState(1.0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [ttsLoading, setTtsLoading] = useState(false);
  const [currentWordIndex, setCurrentWordIndex] = useState(-1);
  const [totalWords, setTotalWords] = useState(0);
  const [useBrowserTTS, setUseBrowserTTS] = useState(true);
  const [browserVoices, setBrowserVoices] = useState([]);
  const [selectedBrowserVoice, setSelectedBrowserVoice] = useState("");

  const [ocrLoading, setOcrLoading] = useState(false);
  const [savedAnnotations, setSavedAnnotations] = useState([]);

  const audioRef = useRef(null);
  const wordsArrayRef = useRef([]);
  const viewerRef = useRef(null);
  const fileInputRef = useRef(null);
  const lastSelectionRef = useRef(null);

  // Load saved annotations
  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) { try { setSavedAnnotations(JSON.parse(saved)); } catch (e) {} }
  }, []);

  useEffect(() => {
    const loadVoices = () => {
      const voices = window.speechSynthesis?.getVoices() || [];
      const italianVoices = voices.filter(v => v.lang.startsWith('it'));
      const defaultVoices = voices.filter(v => v.lang.startsWith('en'));
      setBrowserVoices([...italianVoices, ...defaultVoices.slice(0, 3)]);
      if (italianVoices.length > 0) setSelectedBrowserVoice(italianVoices[0].name);
    };
    loadVoices();
    window.speechSynthesis?.addEventListener('voiceschanged', loadVoices);
    return () => window.speechSynthesis?.removeEventListener('voiceschanged', loadVoices);
  }, []);

  // Save selection on mouseup
  useEffect(() => {
    const handleMouseUp = () => {
      setTimeout(() => {
        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0) return;
        const selectedText = selection.toString();
        if (!selectedText || selectedText.trim().length === 0) return;
        const range = selection.getRangeAt(0);
        const isInEditor = editorRef.current?.contains(range.commonAncestorContainer);
        const isInViewer = viewerRef.current?.contains(range.commonAncestorContainer);
        if (isInEditor || isInViewer) {
          lastSelectionRef.current = { range: range.cloneRange(), text: selectedText, isEditor: isInEditor };
          setHasSelection(true);
        }
      }, 10);
    };
    document.addEventListener('mouseup', handleMouseUp);
    return () => document.removeEventListener('mouseup', handleMouseUp);
  }, []);

  // Resizer logic
  useEffect(() => {
    const handleMouseMove = (e) => {
      if (!isResizing.current) return;
      const container = document.querySelector('.main-container');
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const percentage = ((e.clientX - rect.left) / rect.width) * 100;
      if (percentage > 25 && percentage < 75) setViewerWidth(percentage);
    };
    const handleMouseUp = () => { isResizing.current = false; document.body.style.cursor = ''; document.body.style.userSelect = ''; };
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    return () => { document.removeEventListener('mousemove', handleMouseMove); document.removeEventListener('mouseup', handleMouseUp); };
  }, []);

  const handleDrawingUpdate = useCallback((pageNum, dataUrl) => {
    setDrawings(prev => ({ ...prev, [pageNum]: dataUrl }));
  }, []);

  const handleTextLayerReady = useCallback((pageNum, isScanned) => {
    setScannedPages(prev => ({ ...prev, [pageNum]: isScanned }));
  }, []);

  const loadPdf = async (file) => {
    try {
      setPdfStatus("Caricamento PDF...");
      setPdfFile(file);
      const arrayBuffer = await file.arrayBuffer();
      const doc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      setPdfDoc(doc);
      setNumPages(doc.numPages);
      setPageNumbers(Array.from({ length: doc.numPages }, (_, i) => i + 1));
      setScale(1.0);
      setDrawings({});
      setScannedPages({});
      setViewerHighlights([]);
      setPdfStatus(`PDF caricato - ${doc.numPages} pagine`);
    } catch (err) {
      console.error("Load PDF error:", err);
      setPdfStatus("Errore nel caricamento");
    }
  };

  const deletePdf = () => {
    setPdfDoc(null); setPdfFile(null); setNumPages(0); setPageNumbers([]);
    setDrawings({}); setScannedPages({}); setViewerHighlights([]);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setPdfStatus("PDF eliminato - Carica un nuovo PDF");
    setIsDrawingMode(false); setIsHighlighterMode(false);
  };

  const zoomIn = () => setScale(s => Math.min(3, s + 0.15));
  const zoomOut = () => setScale(s => Math.max(0.3, s - 0.15));

  const fitWidth = async () => {
    if (!pdfDoc || !viewerRef.current) return;
    const page = await pdfDoc.getPage(1);
    const viewport = page.getViewport({ scale: 1.0 });
    setScale(Math.max(0.3, Math.min(3, (viewerRef.current.clientWidth - 40) / viewport.width)));
  };

  const clearAllDrawings = () => setDrawings({});

  const toggleDrawing = () => {
    if (isDrawingMode) { setIsDrawingMode(false); }
    else { setIsDrawingMode(true); setIsHighlighterMode(false); }
  };

  const toggleHighlighter = () => {
    if (isHighlighterMode) { setIsHighlighterMode(false); }
    else { setIsHighlighterMode(true); setIsDrawingMode(false); }
  };

  // ── OCR ──
  const runOCR = async (pageNum) => {
    if (!pdfDoc) return;
    setOcrLoading(true);
    setPdfStatus(`OCR in corso per pagina ${pageNum}...`);
    try {
      const page = await pdfDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale: 2.0 });
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width; canvas.height = viewport.height;
      const ctx = canvas.getContext('2d');
      await page.render({ canvasContext: ctx, viewport }).promise;
      const imageData = canvas.toDataURL('image/jpeg', 0.9);
      const base64 = imageData.replace(/^data:image\/jpeg;base64,/, '');
      const response = await axios.post(`${API}/ocr`, { image_base64: base64, page_number: pageNum });
      if (response.data.success && response.data.text) {
        if (editorRef.current) {
          editorRef.current.innerHTML += `<div><strong>--- OCR Pagina ${pageNum} ---</strong></div><div>${response.data.text.replace(/\n/g, '<br>')}</div><br>`;
        }
        setPdfStatus(`OCR completato - Pagina ${pageNum}`);
      } else { setPdfStatus("OCR: nessun testo rilevato"); }
    } catch (err) {
      console.error("OCR error:", err);
      setPdfStatus(`Errore OCR: ${err.message}`);
    } finally { setOcrLoading(false); }
  };

  const runOCRAllPages = async () => {
    if (!pdfDoc) return;
    setOcrLoading(true);
    for (let i = 1; i <= numPages; i++) {
      setPdfStatus(`OCR pagina ${i}/${numPages}...`);
      await runOCR(i);
    }
    setOcrLoading(false);
    setPdfStatus("OCR completato per tutte le pagine");
  };

  // ── Export PDF with annotations (highlights + drawings) ──
  const exportPdfWithAnnotations = async () => {
    if (!pdfDoc) return;
    setPdfStatus("Esportazione PDF con annotazioni...");
    try {
      const pdf = new jsPDF();
      const pageWrappers = document.querySelectorAll('.page-wrapper');
      for (let i = 0; i < pageWrappers.length; i++) {
        const wrapper = pageWrappers[i];
        const pdfCanvas = wrapper.querySelector('.pdf-canvas');
        const drawCanvas = wrapper.querySelector('.drawing-canvas');
        if (!pdfCanvas) continue;

        const combined = document.createElement('canvas');
        combined.width = pdfCanvas.width;
        combined.height = pdfCanvas.height;
        const ctx = combined.getContext('2d');
        // 1) Draw original PDF
        ctx.drawImage(pdfCanvas, 0, 0);

        // 2) Draw highlight overlays
        const pageNum = parseInt(wrapper.getAttribute('data-page'), 10);
        const pageHighlights = viewerHighlights.filter(h => h.page === pageNum);
        pageHighlights.forEach(h => {
          if (h.className.startsWith('hl-')) {
            const colorMap = { 'hl-yellow': '#FBBF24', 'hl-green': '#34D399', 'hl-blue': '#60A5FA', 'hl-pink': '#F472B6' };
            ctx.globalAlpha = 0.45;
            ctx.fillStyle = colorMap[h.className] || '#FBBF24';
            ctx.fillRect(h.x * scale, h.y * scale, h.w * scale, h.h * scale);
            ctx.globalAlpha = 1.0;
          } else if (h.className.startsWith('ul-')) {
            const ulColorMap = { 'ul-red': '#EF4444', 'ul-blue': '#3B82F6' };
            ctx.strokeStyle = ulColorMap[h.className] || '#EF4444';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(h.x * scale, (h.y + h.h) * scale);
            ctx.lineTo((h.x + h.w) * scale, (h.y + h.h) * scale);
            ctx.stroke();
          }
        });

        // 3) Draw freehand drawings
        if (drawCanvas) ctx.drawImage(drawCanvas, 0, 0);

        const imgData = combined.toDataURL('image/jpeg', 0.92);
        if (i > 0) pdf.addPage();
        const pageWidth = pdf.internal.pageSize.getWidth();
        const pageHeight = pdf.internal.pageSize.getHeight();
        const ratio = Math.min(pageWidth / combined.width, pageHeight / combined.height);
        const imgWidth = combined.width * ratio;
        const imgHeight = combined.height * ratio;
        const x = (pageWidth - imgWidth) / 2;
        const y = (pageHeight - imgHeight) / 2;
        pdf.addImage(imgData, 'JPEG', x, y, imgWidth, imgHeight);
      }
      const fileName = pdfFile?.name ? pdfFile.name.replace('.pdf', '-annotato.pdf') : 'documento-annotato.pdf';
      pdf.save(fileName);
      setPdfStatus("PDF esportato con annotazioni");
    } catch (err) {
      console.error("Export error:", err);
      setPdfStatus(`Errore esportazione: ${err.message}`);
    }
  };

  const exportAllPng = () => {
    if (!pdfDoc) return;
    document.querySelectorAll('.page-wrapper').forEach((wrapper, i) => {
      const pdfCanvas = wrapper.querySelector('.pdf-canvas');
      const drawCanvas = wrapper.querySelector('.drawing-canvas');
      if (!pdfCanvas) return;
      const combined = document.createElement('canvas');
      combined.width = pdfCanvas.width; combined.height = pdfCanvas.height;
      const ctx = combined.getContext('2d');
      ctx.drawImage(pdfCanvas, 0, 0);
      // Draw highlights
      const pageNum = parseInt(wrapper.getAttribute('data-page'), 10);
      viewerHighlights.filter(h => h.page === pageNum).forEach(h => {
        if (h.className.startsWith('hl-')) {
          const colorMap = { 'hl-yellow': '#FBBF24', 'hl-green': '#34D399', 'hl-blue': '#60A5FA', 'hl-pink': '#F472B6' };
          ctx.globalAlpha = 0.45;
          ctx.fillStyle = colorMap[h.className] || '#FBBF24';
          ctx.fillRect(h.x * scale, h.y * scale, h.w * scale, h.h * scale);
          ctx.globalAlpha = 1.0;
        }
      });
      if (drawCanvas) ctx.drawImage(drawCanvas, 0, 0);
      const link = document.createElement('a');
      link.download = `pagina_${i + 1}.png`;
      link.href = combined.toDataURL('image/png');
      link.click();
    });
    setPdfStatus(`Esportate ${numPages} pagine PNG`);
  };

  // ── Improved Text Extraction ──
  const extractAllText = async () => {
    if (!pdfDoc) return "";
    let fullText = "";
    for (let i = 1; i <= pdfDoc.numPages; i++) {
      const page = await pdfDoc.getPage(i);
      const content = await page.getTextContent();
      let text = "";
      let lastItem = null;

      content.items.forEach(item => {
        if (!item.str) return;
        const y = item.transform?.[5] || 0;
        const x = item.transform?.[4] || 0;
        const height = item.height || item.transform ? Math.sqrt(item.transform[0] ** 2 + item.transform[1] ** 2) : 12;
        const width = item.width || 0;

        if (lastItem) {
          const lastY = lastItem.transform?.[5] || 0;
          const lastX = lastItem.transform?.[4] || 0;
          const lastWidth = lastItem.width || 0;
          const lastHeight = lastItem.height || (lastItem.transform ? Math.sqrt(lastItem.transform[0] ** 2 + lastItem.transform[1] ** 2) : 12);
          const lastEndX = lastX + lastWidth;
          const yDiff = Math.abs(y - lastY);

          if (yDiff > Math.min(height, lastHeight) * 0.35) {
            // New line
            if (text.endsWith("-")) {
              text = text.slice(0, -1); // Join hyphenated words
            } else {
              text += "\n";
            }
          } else {
            // Same line - detect word gaps
            const gap = x - lastEndX;
            const avgCharWidth = lastWidth / Math.max(lastItem.str.length, 1);
            const spaceThreshold = avgCharWidth * 0.4;
            if (gap > spaceThreshold && !text.endsWith(" ") && !text.endsWith("\n")) {
              text += " ";
            }
          }
        }
        text += item.str;
        lastItem = item;
      });

      // Post-process: clean up while preserving structure
      let lines = text.split('\n');
      let cleanedLines = lines.map(line => {
        return line
          .replace(/\s{2,}/g, ' ')  // Multiple spaces -> single
          .trim();
      }).filter(line => line.length > 0);

      // Rejoin lines intelligently
      let result = '';
      for (let j = 0; j < cleanedLines.length; j++) {
        const line = cleanedLines[j];
        const nextLine = cleanedLines[j + 1];

        result += line;

        if (nextLine) {
          // Check if line ends with sentence-ending punctuation
          const endsWithPunctuation = /[.!?:;]$/.test(line);
          // Check if next line starts with uppercase (new paragraph/sentence)
          const nextStartsUpper = /^[A-ZÀÈÌÒÙÁÉÍÓÚ]/.test(nextLine);
          // Check if line is very short (likely a title or heading)
          const isShortLine = line.length < 40;

          if (endsWithPunctuation || (nextStartsUpper && isShortLine)) {
            result += '\n';
          } else {
            result += ' ';
          }
        }
      }

      if (result.trim()) fullText += `--- Pagina ${i} ---\n${result.trim()}\n\n`;
    }
    return fullText;
  };

  const importAll = async () => {
    if (!pdfDoc || !editorRef.current) return;
    const text = await extractAllText();
    editorRef.current.innerHTML = `<div>${text.replace(/\n/g, '<br>')}</div>`;
    setPdfStatus("Testo importato nell'editor");
  };

  const copyPageToEditor = async (pageNum) => {
    if (!pdfDoc || !editorRef.current) return;
    const page = await pdfDoc.getPage(pageNum);
    const content = await page.getTextContent();
    let text = "", lastY = null, lastX = null, lastWidth = 0, lastStr = "";

    content.items.forEach(item => {
      if (!item.str) return;
      const y = item.transform?.[5];
      const x = item.transform?.[4];
      const width = item.width || 0;
      const height = item.height || (item.transform ? Math.sqrt(item.transform[0] ** 2 + item.transform[1] ** 2) : 12);

      if (lastY !== null && Math.abs(y - lastY) > height * 0.35) {
        if (text.endsWith("-")) { text = text.slice(0, -1); }
        else { text += "\n"; }
      } else if (lastX !== null) {
        const gap = x - (lastX + lastWidth);
        const avgCharWidth = lastWidth / Math.max(lastStr.length, 1);
        if (gap > avgCharWidth * 0.4 && !text.endsWith(" ") && !text.endsWith("\n")) {
          text += " ";
        }
      }

      text += item.str;
      lastY = y; lastX = x; lastWidth = width; lastStr = item.str;
    });

    const cleanedText = text.replace(/\s{2,}/g, ' ').trim();
    editorRef.current.innerHTML += `<div><strong>--- Pagina ${pageNum} ---</strong></div><div>${cleanedText.replace(/\n/g, '<br>')}</div><br>`;
    setPdfStatus(`Pagina ${pageNum} copiata nell'editor`);
  };

  const copySelectionToEditor = () => {
    const selection = window.getSelection();
    const selectedText = selection?.toString().trim();
    if (!selectedText) { setPdfStatus("Seleziona testo nel viewer"); return; }
    if (editorRef.current) {
      editorRef.current.innerHTML += `<div>${selectedText.replace(/\n/g, '<br>')}</div>`;
      setPdfStatus("Copiato nell'editor");
    }
    selection.removeAllRanges();
  };

  // ── Formatting (highlights/underline) ──
  const applyFormatting = (className, containerType) => {
    const saved = lastSelectionRef.current;
    if (!saved || !saved.text || !saved.range) return;
    const isEditorTarget = containerType === 'editor';
    if (saved.isEditor !== isEditorTarget) return;
    const container = isEditorTarget ? editorRef.current : viewerRef.current;
    if (!container) return;

    try {
      if (!isEditorTarget) {
        const range = saved.range;
        const startEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
        const pageWrapper = startEl?.closest?.('.page-wrapper');
        if (!pageWrapper) { lastSelectionRef.current = null; window.getSelection()?.removeAllRanges(); return; }
        const page = parseInt(pageWrapper.getAttribute('data-page'), 10) || 1;
        const pageRect = pageWrapper.getBoundingClientRect();
        const rects = Array.from(range.getClientRects()).filter(r => r.width > 1 && r.height > 1);
        const newHighlights = rects.map((r) => ({
          id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
          page, className,
          x: (r.left - pageRect.left) / scale,
          y: (r.top - pageRect.top) / scale,
          w: r.width / scale,
          h: r.height / scale,
        }));
        setViewerHighlights(prev => [...prev, ...newHighlights]);
        lastSelectionRef.current = null;
        window.getSelection()?.removeAllRanges();
        return;
      }

      const range = saved.range;
      if (!container.contains(range.commonAncestorContainer)) { lastSelectionRef.current = null; return; }
      const wrapper = document.createElement("span");
      wrapper.className = className;
      const content = range.extractContents();
      wrapper.appendChild(content);
      range.insertNode(wrapper);
      container.normalize();
    } catch (err) { console.error("Errore formattazione:", err); }
    lastSelectionRef.current = null;
    window.getSelection()?.removeAllRanges();
  };

  const removeFormatting = (containerType) => {
    if (containerType === 'viewer') { setViewerHighlights([]); return; }
    const container = editorRef.current;
    const classes = [...HIGHLIGHT_COLORS.map(c => c.class), ...UNDERLINE_COLORS.map(c => c.class)];
    container?.querySelectorAll('span').forEach(span => {
      if (classes.some(c => span.classList.contains(c))) {
        const parent = span.parentNode;
        while (span.firstChild) parent.insertBefore(span.firstChild, span);
        parent.removeChild(span);
      }
    });
    container?.normalize();
  };

  // ── Save/Load ──
  const saveAnnotations = () => {
    const data = {
      id: Date.now().toString(),
      name: pdfFile?.name || "Documento",
      date: new Date().toLocaleDateString('it-IT'),
      editorContent: editorRef.current?.innerHTML || "",
      drawings, viewerHighlights,
      timestamp: Date.now()
    };
    const updated = [...savedAnnotations, data];
    setSavedAnnotations(updated);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    setPdfStatus("Annotazioni salvate");
  };

  const loadAnnotation = (annotation) => {
    if (editorRef.current) editorRef.current.innerHTML = annotation.editorContent;
    setDrawings(annotation.drawings || {});
    if (annotation.viewerHighlights) setViewerHighlights(annotation.viewerHighlights);
    setPdfStatus(`Annotazioni "${annotation.name}" caricate`);
  };

  const deleteAnnotation = (id) => {
    const updated = savedAnnotations.filter(a => a.id !== id);
    setSavedAnnotations(updated);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  };

  const exportAnnotationsFile = () => {
    const data = { editorContent: editorRef.current?.innerHTML || "", drawings, viewerHighlights, exportDate: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.download = `annotazioni-${Date.now()}.json`;
    link.href = URL.createObjectURL(blob);
    link.click();
    setPdfStatus("Annotazioni esportate");
  };

  const importAnnotationsFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = JSON.parse(ev.target.result);
        if (editorRef.current && data.editorContent) editorRef.current.innerHTML = data.editorContent;
        if (data.drawings) setDrawings(data.drawings);
        if (data.viewerHighlights) setViewerHighlights(data.viewerHighlights);
        setPdfStatus("Annotazioni importate");
      } catch (err) { setPdfStatus("Errore import annotazioni"); }
    };
    reader.readAsText(file);
  };

  // ── TTS ──
  const getEditorSelectedText = () => {
    const selection = window.getSelection();
    if (!selection || !editorRef.current?.contains(selection.anchorNode)) return "";
    return selection.toString().trim();
  };
  const getEditorText = () => editorRef.current?.innerText?.trim() || "";

  const getTextFromCursor = () => {
    if (!editorRef.current) return "";
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return "";
    if (!editorRef.current.contains(selection.anchorNode)) return "";
    if (selection.toString().trim()) return "";
    try {
      const range = selection.getRangeAt(0);
      const endRange = document.createRange();
      endRange.selectNodeContents(editorRef.current);
      endRange.setStart(range.startContainer, range.startOffset);
      return endRange.toString().trim();
    } catch (e) { return ""; }
  };

  const prepareEditorForTTS = (text) => {
    if (!editorRef.current || !text) return [];
    const words = text.split(/(\s+)/);
    const wordSpans = [];
    let html = '', idx = 0;
    words.forEach(part => {
      if (/^\s+$/.test(part)) html += part.replace(/\n/g, '<br>');
      else if (part) { html += `<span class="tts-word" data-idx="${idx}">${part}</span>`; wordSpans.push(part); idx++; }
    });
    editorRef.current.innerHTML = html;
    wordsArrayRef.current = wordSpans;
    setTotalWords(wordSpans.length);
    return wordSpans;
  };

  const highlightIntervalRef = useRef(null);
  const currentWordIdxRef = useRef(-1);
  const animationFrameRef = useRef(null);

  const highlightWord = useCallback((idx) => {
    if (!editorRef.current) return;
    const prevActive = editorRef.current.querySelector('.tts-word.tts-active');
    if (prevActive) prevActive.classList.remove('tts-active');
    const word = editorRef.current.querySelector(`[data-idx="${idx}"]`);
    if (word) { word.classList.add('tts-active'); word.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    currentWordIdxRef.current = idx;
    setCurrentWordIndex(idx);
  }, []);

  const cleanupTTS = useCallback(() => {
    if (!editorRef.current) return;
    editorRef.current.querySelectorAll('.tts-container').forEach(c => {
      const parent = c.parentNode;
      while (c.firstChild) { if (c.firstChild.classList?.contains('tts-word')) { parent.insertBefore(document.createTextNode(c.firstChild.textContent), c); c.removeChild(c.firstChild); } else parent.insertBefore(c.firstChild, c); }
      parent.removeChild(c); parent.normalize();
    });
    editorRef.current.querySelectorAll('.tts-word').forEach(s => s.parentNode.replaceChild(document.createTextNode(s.textContent), s));
    editorRef.current.normalize();
  }, []);

  const clearWordHighlights = useCallback(() => {
    editorRef.current?.querySelectorAll('.tts-word.tts-active').forEach(el => el.classList.remove('tts-active'));
    setCurrentWordIndex(-1);
  }, []);

  const stopTTS = useCallback(() => {
    window.speechSynthesis?.cancel();
    if (audioRef.current) { audioRef.current.pause(); audioRef.current.currentTime = 0; }
    if (highlightIntervalRef.current) { clearInterval(highlightIntervalRef.current); highlightIntervalRef.current = null; }
    if (animationFrameRef.current) { cancelAnimationFrame(animationFrameRef.current); animationFrameRef.current = null; }
    currentWordIdxRef.current = -1;
    clearWordHighlights();
    cleanupTTS();
    setIsPlaying(false);
    setIsPaused(false);
    setTtsStatus("Stop");
  }, [clearWordHighlights, cleanupTTS]);

  const playBrowserTTS = useCallback((text) => {
    if (!text) { setTtsStatus("Nessun testo"); return; }
    if (!window.speechSynthesis) { setTtsStatus("TTS non supportato"); return; }
    stopTTS();
    const words = prepareEditorForTTS(text);
    if (words.length === 0) { setTtsStatus("Nessun testo"); return; }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = ttsSpeed;
    utterance.lang = 'it-IT';
    const voices = window.speechSynthesis.getVoices();
    const voice = voices.find(v => v.name === selectedBrowserVoice) || voices.find(v => v.lang.startsWith('it'));
    if (voice) utterance.voice = voice;

    let wordIdx = 0, fallbackTimer = null;
    utterance.onboundary = (e) => { if (e.name === 'word' && wordIdx < words.length) highlightWord(wordIdx++); };
    utterance.onstart = () => {
      setIsPlaying(true); setIsPaused(false); setTtsStatus("Lettura...");
      setTimeout(() => {
        if (wordIdx === 0) {
          // Fallback: estimate per-word timing with punctuation awareness
          const punctPause = { '.': 1.6, '!': 1.5, '?': 1.5, ',': 1.2, ';': 1.3, ':': 1.3 };
          const baseMs = 60 / ttsSpeed; // ms per character base
          let i = 0;
          const advanceWord = () => {
            if (i >= words.length) return;
            highlightWord(i);
            const word = words[i];
            const lastChar = word.slice(-1);
            const pause = punctPause[lastChar] || 1.0;
            const delay = (word.length + 1) * baseMs * pause;
            i++;
            fallbackTimer = setTimeout(advanceWord, delay);
          };
          advanceWord();
        }
      }, 300);
    };
    utterance.onpause = () => { setIsPaused(true); setTtsStatus("Pausa"); if (fallbackTimer) clearTimeout(fallbackTimer); };
    utterance.onresume = () => { setIsPaused(false); setTtsStatus("Lettura..."); };
    utterance.onend = () => {
      setIsPlaying(false); setIsPaused(false); setTtsStatus("Completato");
      if (fallbackTimer) clearTimeout(fallbackTimer);
      setTimeout(() => clearWordHighlights(), 800);
    };
    utterance.onerror = (e) => {
      console.error("TTS error:", e);
      setIsPlaying(false); setTtsStatus("Errore TTS - prova OpenAI");
      if (fallbackTimer) clearTimeout(fallbackTimer);
      cleanupTTS();
    };
    window.speechSynthesis.speak(utterance);
  }, [ttsSpeed, selectedBrowserVoice, highlightWord, clearWordHighlights, cleanupTTS, stopTTS]);

  const playOpenAITTS = async (text) => {
    if (!text) { setTtsStatus("Nessun testo"); return; }
    if (ttsLoading) return;
    stopTTS();
    setTtsLoading(true);
    setTtsStatus("Generazione audio...");
    try {
      const words = prepareEditorForTTS(text);
      if (words.length === 0) { setTtsStatus("Nessun testo"); setTtsLoading(false); return; }
      const response = await axios.post(`${API}/tts`, { text: text.substring(0, 4096), voice: ttsVoice, speed: ttsSpeed, model: "tts-1" });
      const audio = new Audio(`data:audio/mp3;base64,${response.data.audio_base64}`);
      audioRef.current = audio;
      await new Promise((resolve, reject) => {
        audio.addEventListener('canplaythrough', resolve, { once: true });
        audio.addEventListener('error', reject, { once: true });
        audio.load();
      });
      const duration = audio.duration * 1000;

      // Improved word timing with punctuation awareness
      const punctuationPause = { '.': 1.6, '!': 1.5, '?': 1.5, ',': 1.2, ';': 1.3, ':': 1.3 };
      const rawWeights = words.map((word) => {
        let weight = word.length + 1;
        const lastChar = word.slice(-1);
        if (punctuationPause[lastChar]) weight *= punctuationPause[lastChar];
        return weight;
      });
      const totalWeight = rawWeights.reduce((s, w) => s + w, 0);
      let cumulative = 0;
      const timings = words.map((_, i) => {
        const wordDuration = (rawWeights[i] / totalWeight) * duration;
        const t = { start: cumulative, end: cumulative + wordDuration };
        cumulative += wordDuration;
        return t;
      });

      // Use requestAnimationFrame for smoother word tracking
      const trackWords = () => {
        if (!audio || audio.paused || audio.ended) return;
        const currentMs = audio.currentTime * 1000;
        for (let i = 0; i < timings.length; i++) {
          if (currentMs >= timings[i].start && currentMs < timings[i].end) {
            if (currentWordIdxRef.current !== i) highlightWord(i);
            break;
          }
        }
        animationFrameRef.current = requestAnimationFrame(trackWords);
      };

      audio.onplay = () => {
        setIsPlaying(true); setIsPaused(false); setTtsStatus("Riproduzione...");
        currentWordIdxRef.current = -1; highlightWord(0);
        animationFrameRef.current = requestAnimationFrame(trackWords);
      };
      audio.onpause = () => {
        if (!audio.ended) { setIsPaused(true); setTtsStatus("Pausa"); }
        if (animationFrameRef.current) { cancelAnimationFrame(animationFrameRef.current); animationFrameRef.current = null; }
      };
      audio.onended = () => {
        setIsPlaying(false); setIsPaused(false); setTtsStatus("Completato");
        if (animationFrameRef.current) { cancelAnimationFrame(animationFrameRef.current); animationFrameRef.current = null; }
        currentWordIdxRef.current = -1; setTimeout(clearWordHighlights, 500);
      };
      audio.onerror = () => {
        setTtsStatus("Errore audio"); cleanupTTS();
        if (animationFrameRef.current) { cancelAnimationFrame(animationFrameRef.current); animationFrameRef.current = null; }
      };
      setTtsLoading(false);
      await audio.play();
    } catch (err) {
      console.error("TTS Error:", err);
      setTtsStatus(`Errore: ${err.message}`);
      cleanupTTS();
      setTtsLoading(false);
    }
  };

  const playTTS = () => {
    const selectedText = getEditorSelectedText();
    if (selectedText) { if (useBrowserTTS) playBrowserTTS(selectedText); else playOpenAITTS(selectedText); return; }
    const cursorText = getTextFromCursor();
    if (cursorText) { if (useBrowserTTS) playBrowserTTS(cursorText); else playOpenAITTS(cursorText); return; }
    const allText = getEditorText();
    if (allText) { if (useBrowserTTS) playBrowserTTS(allText); else playOpenAITTS(allText); }
    else setTtsStatus("Nessun testo");
  };

  const playTTSAll = () => {
    const text = getEditorText();
    if (!text) { setTtsStatus("Nessun testo"); return; }
    if (useBrowserTTS) playBrowserTTS(text); else playOpenAITTS(text);
  };

  const pauseTTS = () => { if (useBrowserTTS) window.speechSynthesis?.pause(); else audioRef.current?.pause(); setIsPaused(true); };
  const resumeTTS = () => { if (useBrowserTTS) window.speechSynthesis?.resume(); else audioRef.current?.play(); setIsPaused(false); };

  // ── Render ──
  return (
    <div className="app-container" data-testid="app-container">
      <header className="app-header">
        <h1>
          <span className="logo-icon"><FileText size={16} /></span>
          PDF DSA
        </h1>
        <span className="header-sub">Carica un PDF, evidenzia, annota e ascolta con TTS</span>
        <div className="header-right">
          <span className="pill" data-testid="page-count-badge">
            {pdfDoc ? `${numPages} pagine` : 'Nessun PDF'}
          </span>
        </div>
      </header>

      <div className="main-container">
        {/* ── LEFT PANEL: PDF Viewer ── */}
        <div className="panel" style={{ flex: `0 0 ${viewerWidth}%` }}>
          <div className="panel-header">
            <FileText size={16} /> PDF Viewer
          </div>
          <div className="panel-body">
            {/* Upload + Delete */}
            <div className="controls">
              <input ref={fileInputRef} type="file" accept="application/pdf"
                onChange={(e) => e.target.files?.[0] && loadPdf(e.target.files[0])}
                className="file-input" data-testid="file-input"
                aria-label="Carica file PDF" />
              {pdfDoc && (
                <button className="btn danger" onClick={deletePdf} data-testid="delete-pdf-btn" aria-label="Elimina PDF">
                  <Trash2 size={14} /> Elimina
                </button>
              )}
            </div>

            {pdfDoc && (
              <>
                {/* Zoom controls */}
                <div className="controls">
                  <div className="toolbar-group">
                    <button className="btn-icon" onClick={zoomOut} data-testid="zoom-out-btn" aria-label="Zoom indietro"><ZoomOut size={16} /></button>
                    <span className="pill" data-testid="zoom-level">{Math.round(scale * 100)}%</span>
                    <button className="btn-icon" onClick={zoomIn} data-testid="zoom-in-btn" aria-label="Zoom avanti"><ZoomIn size={16} /></button>
                    <button className="btn-icon" onClick={fitWidth} data-testid="fit-width-btn" aria-label="Adatta larghezza"><Maximize2 size={16} /></button>
                  </div>
                </div>

                {/* Highlight + Underline for Viewer */}
                <div className="controls">
                  <span className="pill"><Highlighter size={12} /> Evidenzia:</span>
                  {HIGHLIGHT_COLORS.map(c => (
                    <button key={c.name} className="color-swatch" data-testid={`hl-${c.name}-viewer`}
                      onMouseDown={(e) => { e.preventDefault(); applyFormatting(c.class, 'viewer'); }}
                      aria-label={`Evidenzia ${c.name}`}>
                      <span className="swatch-inner" style={{ backgroundColor: c.color }} />
                    </button>
                  ))}
                  <span className="sep" />
                  {UNDERLINE_COLORS.map(c => (
                    <button key={c.name} className="color-swatch underline-swatch" data-testid={`ul-${c.name}-viewer`}
                      onMouseDown={(e) => { e.preventDefault(); applyFormatting(c.class, 'viewer'); }}
                      aria-label={`Sottolinea ${c.name}`}>
                      <span className="swatch-inner" style={{ backgroundColor: c.color }} />
                    </button>
                  ))}
                  <button className="btn-icon" onMouseDown={(e) => { e.preventDefault(); removeFormatting('viewer'); }}
                    data-testid="remove-format-viewer" aria-label="Rimuovi formattazione">
                    <Eraser size={16} />
                  </button>
                </div>

                {/* Tools: Copy, Draw, Highlighter, OCR */}
                <div className="controls">
                  <button className="btn primary" onClick={copySelectionToEditor} data-testid="copy-selection-btn" aria-label="Copia selezione">
                    <Copy size={14} /> Copia Selezione
                  </button>
                  <span className="sep" />
                  <button className={`btn ${isDrawingMode ? 'active' : ''}`} onClick={toggleDrawing} data-testid="drawing-mode-btn" aria-label="Modalita disegno">
                    <Pen size={14} /> Penna
                  </button>
                  <button className={`btn ${isHighlighterMode ? 'active' : ''}`} onClick={toggleHighlighter} data-testid="highlighter-mode-btn" aria-label="Evidenziatore a mano libera">
                    <Highlighter size={14} /> Evidenziatore
                  </button>

                  {isDrawingMode && (
                    <>
                      <input type="color" value={penColor} onChange={(e) => setPenColor(e.target.value)} className="color-picker" aria-label="Colore penna" />
                      <input type="range" min="1" max="10" value={penSize} onChange={(e) => setPenSize(parseInt(e.target.value))} className="pen-size" aria-label="Dimensione penna" />
                    </>
                  )}
                  {isHighlighterMode && (
                    <div className="toolbar-group">
                      {HIGHLIGHT_COLORS.map(c => (
                        <button key={c.name} className={`color-swatch ${highlighterColor === c.color ? 'active' : ''}`}
                          onClick={() => setHighlighterColor(c.color)} data-testid={`hl-free-${c.name}`}
                          aria-label={`Evidenziatore ${c.name}`}
                          style={highlighterColor === c.color ? { borderColor: 'var(--brand)', borderWidth: '2px' } : undefined}>
                          <span className="swatch-inner" style={{ backgroundColor: c.color }} />
                        </button>
                      ))}
                      <span className="sep" />
                      <span className="pill">Spessore:</span>
                      <input type="range" min="8" max="40" value={highlighterSize}
                        onChange={(e) => setHighlighterSize(parseInt(e.target.value))}
                        className="pen-size" data-testid="highlighter-size-slider"
                        aria-label="Spessore evidenziatore" />
                      <span className="pill" data-testid="highlighter-size-value">{highlighterSize}px</span>
                    </div>
                  )}
                  {(isDrawingMode || isHighlighterMode) && (
                    <button className="btn danger" onClick={clearAllDrawings} data-testid="clear-drawings-btn" aria-label="Cancella tutti i disegni">
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>

                {/* Mode indicator */}
                {(isDrawingMode || isHighlighterMode) && (
                  <div className="controls">
                    <span className={`mode-badge ${isHighlighterMode ? 'highlighter' : ''}`}>
                      {isDrawingMode ? <><Pen size={12} /> Penna attiva - Disegna sul PDF</> : <><Highlighter size={12} /> Evidenziatore attivo - Evidenzia a mano libera</>}
                    </span>
                    <button className="btn-sm" onClick={() => { setIsDrawingMode(false); setIsHighlighterMode(false); }}>
                      <MousePointer2 size={12} /> Torna a selezione
                    </button>
                  </div>
                )}

                {/* OCR */}
                <div className="controls">
                  <button className="btn" onClick={runOCRAllPages} disabled={ocrLoading} data-testid="ocr-all-btn" aria-label="OCR tutte le pagine">
                    <ScanSearch size={14} /> {ocrLoading ? 'OCR in corso...' : 'OCR Tutte le Pagine'}
                  </button>
                </div>
              </>
            )}

            {/* PDF Viewer Area */}
            <div ref={viewerRef} className="viewer" data-testid="pdf-viewer">
              {!pdfDoc ? (
                <div className="empty-state" data-testid="empty-state">
                  <Upload size={64} />
                  <div className="empty-title">Carica un PDF per iniziare</div>
                  <div className="empty-desc">Trascina un file o usa il pulsante in alto per caricare il tuo documento</div>
                </div>
              ) : (
                pageNumbers.map(pageNum => (
                  <div key={pageNum} className="page-container">
                    <PdfPage
                      pageNum={pageNum} pdfDoc={pdfDoc} scale={scale} drawings={drawings}
                      viewerHighlights={viewerHighlights}
                      isDrawingMode={isDrawingMode} isHighlighterMode={isHighlighterMode}
                      penColor={penColor} penSize={penSize} highlighterColor={highlighterColor} highlighterSize={highlighterSize}
                      onDrawingUpdate={handleDrawingUpdate} onTextLayerReady={handleTextLayerReady}
                    />
                    <div className="page-actions">
                      <button className="btn-sm" onClick={() => copyPageToEditor(pageNum)} data-testid={`copy-page-${pageNum}`} aria-label={`Copia pagina ${pageNum}`}>
                        <Copy size={12} /> Copia
                      </button>
                      {scannedPages[pageNum] && (
                        <button className="btn-sm" onClick={() => runOCR(pageNum)} disabled={ocrLoading}
                          data-testid={`ocr-page-${pageNum}`} aria-label={`OCR pagina ${pageNum}`}>
                          <ScanSearch size={12} /> OCR
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Export */}
            {pdfDoc && (
              <div className="controls">
                <button className="btn primary" onClick={exportPdfWithAnnotations} data-testid="export-pdf-btn" aria-label="Esporta PDF con annotazioni">
                  <Download size={14} /> Esporta PDF
                </button>
                <button className="btn" onClick={exportAllPng} data-testid="export-png-btn" aria-label="Esporta tutte le pagine come PNG">
                  <Image size={14} /> Esporta PNG
                </button>
              </div>
            )}

            <div className="status" data-testid="pdf-status">
              <Info size={14} /> {pdfStatus}
            </div>
          </div>
        </div>

        {/* ── RESIZER ── */}
        <div className="resizer" data-testid="resizer"
          onMouseDown={() => { isResizing.current = true; document.body.style.cursor = 'col-resize'; document.body.style.userSelect = 'none'; }} />

        {/* ── RIGHT PANEL: Editor + TTS ── */}
        <div className="panel" style={{ flex: `0 0 ${100 - viewerWidth - 1}%` }}>
          <div className="panel-header">
            <BookOpen size={16} /> Editor + TTS
          </div>
          <div className="panel-body">
            {/* Import / Clear */}
            <div className="controls">
              <button className="btn primary" onClick={importAll} data-testid="import-all-btn" aria-label="Importa tutto il testo dal PDF">
                <FileDown size={14} /> Importa tutto
              </button>
              <button className="btn danger" onClick={() => editorRef.current && (editorRef.current.innerHTML = '')}
                data-testid="clear-editor-btn" aria-label="Svuota editor">
                <Trash2 size={14} /> Svuota
              </button>
            </div>

            {/* Editor Highlights */}
            <div className="controls">
              <span className="pill"><Highlighter size={12} /> Evidenzia:</span>
              {HIGHLIGHT_COLORS.map(c => (
                <button key={c.name} className="color-swatch" data-testid={`hl-${c.name}-editor`}
                  onMouseDown={(e) => { e.preventDefault(); applyFormatting(c.class, 'editor'); }}
                  aria-label={`Evidenzia ${c.name}`}>
                  <span className="swatch-inner" style={{ backgroundColor: c.color }} />
                </button>
              ))}
              <span className="sep" />
              {UNDERLINE_COLORS.map(c => (
                <button key={c.name} className="color-swatch underline-swatch" data-testid={`ul-${c.name}-editor`}
                  onMouseDown={(e) => { e.preventDefault(); applyFormatting(c.class, 'editor'); }}
                  aria-label={`Sottolinea ${c.name}`}>
                  <span className="swatch-inner" style={{ backgroundColor: c.color }} />
                </button>
              ))}
              <button className="btn-icon" onMouseDown={(e) => { e.preventDefault(); removeFormatting('editor'); }}
                data-testid="remove-format-editor" aria-label="Rimuovi formattazione editor">
                <Eraser size={16} />
              </button>
            </div>

            {/* Editor */}
            <div ref={editorRef} className="editor" contentEditable suppressContentEditableWarning spellCheck={false}
              data-testid="editor" aria-label="Area editor testo">
              Importa testo dal PDF per iniziare...
            </div>

            {/* TTS Controls */}
            <div className="controls tts-section">
              <span className="pill"><Volume2 size={12} /> TTS:</span>
              <button className="btn primary" onClick={playTTS} disabled={ttsLoading} data-testid="play-tts-btn" aria-label="Leggi testo">
                {ttsLoading ? <span>Caricamento...</span> : <><Play size={14} /> Leggi</>}
              </button>
              <button className="btn" onClick={playTTSAll} disabled={ttsLoading} data-testid="play-all-btn" aria-label="Leggi tutto il testo">
                <BookOpen size={14} /> Tutto
              </button>
              <span className="sep" />
              <button className="btn-icon" onClick={pauseTTS} disabled={!isPlaying || isPaused} data-testid="pause-tts-btn" aria-label="Pausa">
                <Pause size={16} />
              </button>
              <button className="btn-icon" onClick={resumeTTS} disabled={!isPaused} data-testid="resume-tts-btn" aria-label="Riprendi">
                <Play size={16} />
              </button>
              <button className="btn-icon" onClick={stopTTS} disabled={!isPlaying && !isPaused} data-testid="stop-tts-btn" aria-label="Stop"
                style={isPlaying || isPaused ? { color: 'var(--danger)' } : undefined}>
                <Square size={16} />
              </button>
            </div>

            <div className="tts-hint">
              <Lightbulb size={16} />
              <span>Clicca nell'editor per leggere da quel punto, seleziona testo per leggere solo quello, o usa "Tutto" per leggere dall'inizio</span>
            </div>

            {/* TTS Settings */}
            <div className="controls">
              <label className="tts-toggle">
                <input type="checkbox" checked={useBrowserTTS} onChange={(e) => setUseBrowserTTS(e.target.checked)} />
                <span className="pill">{useBrowserTTS ? 'Browser TTS' : 'OpenAI TTS'}</span>
              </label>
              {useBrowserTTS ? (
                <select value={selectedBrowserVoice} onChange={(e) => setSelectedBrowserVoice(e.target.value)}
                  className="select" data-testid="browser-voice-select" aria-label="Seleziona voce browser">
                  {browserVoices.map((v, i) => <option key={i} value={v.name}>{v.name.substring(0, 20)} ({v.lang})</option>)}
                </select>
              ) : (
                <select value={ttsVoice} onChange={(e) => setTtsVoice(e.target.value)}
                  className="select" data-testid="openai-voice-select" aria-label="Seleziona voce OpenAI">
                  {TTS_VOICES.map(v => <option key={v.id} value={v.id}>{v.name} - {v.desc}</option>)}
                </select>
              )}
              <span className="pill">Vel:</span>
              <input type="range" min="0.5" max="2" step="0.1" value={ttsSpeed}
                onChange={(e) => setTtsSpeed(parseFloat(e.target.value))}
                className="range" data-testid="speed-slider" aria-label="Velocita lettura" />
              <span className="pill" data-testid="speed-value">{ttsSpeed.toFixed(1)}x</span>
            </div>

            {/* Save / Export Annotations */}
            <div className="controls save-section">
              <span className="pill"><Save size={12} /> Salva:</span>
              <button className="btn" onClick={saveAnnotations} data-testid="save-annotations-btn" aria-label="Salva annotazioni">
                <Save size={14} /> Salva Locale
              </button>
              <button className="btn" onClick={exportAnnotationsFile} data-testid="export-annotations-btn" aria-label="Esporta annotazioni come file">
                <FileDown size={14} /> Esporta
              </button>
              <label className="btn" aria-label="Importa annotazioni da file">
                <FileUp size={14} /> Importa
                <input type="file" accept=".json" onChange={importAnnotationsFile} style={{ display: 'none' }} />
              </label>
            </div>

            {savedAnnotations.length > 0 && (
              <div className="saved-list">
                <span className="pill">Salvati:</span>
                {savedAnnotations.slice(-5).map(a => (
                  <div key={a.id} className="saved-item">
                    <button className="btn-sm" onClick={() => loadAnnotation(a)}
                      data-testid={`load-annotation-${a.id}`} aria-label={`Carica ${a.name}`}>
                      {a.name.substring(0, 12)}... ({a.date})
                    </button>
                    <button className="btn-sm danger" onClick={() => deleteAnnotation(a.id)}
                      data-testid={`delete-annotation-${a.id}`} aria-label="Elimina annotazione">
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="status" data-testid="tts-status">
              <Volume2 size={14} /> TTS: {ttsStatus} {currentWordIndex >= 0 && `(${currentWordIndex + 1}/${totalWords})`}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default App;
