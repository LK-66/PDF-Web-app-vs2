import React, { useState, useEffect, useRef, useCallback } from "react";
import * as pdfjsLib from "pdfjs-dist";
import { jsPDF } from "jspdf";
import axios from "axios";
import "@/App.css";

pdfjsLib.GlobalWorkerOptions.workerSrc = `//cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js`;

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const HIGHLIGHT_COLORS = [
  { name: "yellow", class: "hl-yellow", color: "#ffeb3b" },
  { name: "green", class: "hl-green", color: "#4caf50" },
  { name: "blue", class: "hl-blue", color: "#03a9f4" },
  { name: "pink", class: "hl-pink", color: "#e91e8c" },
];

const UNDERLINE_COLORS = [
  { name: "red", class: "ul-red", color: "#d32f2f" },
  { name: "blue", class: "ul-blue", color: "#1976d2" },
];

const TTS_VOICES = [
  { id: "nova", name: "Nova" },
  { id: "alloy", name: "Alloy" },
  { id: "echo", name: "Echo" },
  { id: "fable", name: "Fable" },
  { id: "onyx", name: "Onyx" },
  { id: "shimmer", name: "Shimmer" },
];

const STORAGE_KEY = "pdf-dsa-annotations";

// PDF Page Component
const PdfPage = React.memo(({ pageNum, pdfDoc, scale, drawings, viewerHighlights, isDrawingMode, penColor, penSize, onDrawingUpdate, onTextLayerReady }) => {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const drawCanvasRef = useRef(null);
  const textLayerRef = useRef(null);
  const renderTaskRef = useRef(null);
  const isDrawingRef = useRef(false);

  useEffect(() => {
    let isMounted = true;
    
    const render = async () => {
      if (!pdfDoc || !canvasRef.current) return;
      
      if (renderTaskRef.current) {
        try { renderTaskRef.current.cancel(); } catch (e) {}
      }
      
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
        
        // Setup drawing canvas
        if (drawCanvasRef.current) {
          drawCanvasRef.current.width = viewport.width;
          drawCanvasRef.current.height = viewport.height;
          if (drawings[pageNum]) {
            const img = new Image();
            img.onload = () => {
              if (drawCanvasRef.current) {
                drawCanvasRef.current.getContext('2d').drawImage(img, 0, 0);
              }
            };
            img.src = drawings[pageNum];
          }
        }
        
        // Text layer - use PDF.js official renderer for accurate selection
        if (textLayerRef.current) {
          textLayerRef.current.innerHTML = "";
          textLayerRef.current.style.width = viewport.width + "px";
          textLayerRef.current.style.height = viewport.height + "px";
          // Set the required CSS variable for PDF.js text layer
          textLayerRef.current.style.setProperty('--scale-factor', scale);

          const textContent = await page.getTextContent();
          if (!isMounted) return;

          const hasText = textContent.items.some((item) => item.str && item.str.trim());

          // Use official PDF.js renderTextLayer for accurate text selection
          if (pdfjsLib.renderTextLayer) {
            const task = pdfjsLib.renderTextLayer({
              textContentSource: textContent, // Use textContentSource instead of deprecated textContent
              container: textLayerRef.current,
              viewport,
              textDivs: [],
            });

            // renderTextLayer can return { promise } or directly a Promise depending on build
            if (task?.promise) await task.promise;
            else await task;
          } else {
            // Fallback: manual text layer creation
            console.warn("pdfjsLib.renderTextLayer not available");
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

          if (onTextLayerReady) {
            onTextLayerReady(pageNum, !hasText);
          }
        }

      } catch (err) {
        if (err.name !== 'RenderingCancelledException') {
          console.error('Render error page', pageNum, err);
        }
      }
    };
    
    render();
    
    return () => {
      isMounted = false;
      if (renderTaskRef.current) {
        try { renderTaskRef.current.cancel(); } catch (e) {}
      }
    };
  }, [pdfDoc, pageNum, scale, drawings, onTextLayerReady]);

  const getCoordinates = (e) => {
    if (!drawCanvasRef.current) return { x: 0, y: 0 };
    const rect = drawCanvasRef.current.getBoundingClientRect();
    const clientX = e.clientX ?? e.touches?.[0]?.clientX ?? 0;
    const clientY = e.clientY ?? e.touches?.[0]?.clientY ?? 0;
    return { x: clientX - rect.left, y: clientY - rect.top };
  };

  const startDrawing = (e) => {
    if (!isDrawingMode || !drawCanvasRef.current) return;
    e.preventDefault();
    isDrawingRef.current = true;
    const { x, y } = getCoordinates(e);
    const ctx = drawCanvasRef.current.getContext('2d');
    ctx.strokeStyle = penColor;
    ctx.lineWidth = penSize;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const draw = (e) => {
    if (!isDrawingRef.current || !drawCanvasRef.current) return;
    e.preventDefault();
    const { x, y } = getCoordinates(e);
    const ctx = drawCanvasRef.current.getContext('2d');
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const stopDrawing = () => {
    if (isDrawingRef.current && drawCanvasRef.current) {
      isDrawingRef.current = false;
      drawCanvasRef.current.getContext('2d').closePath();
      onDrawingUpdate(pageNum, drawCanvasRef.current.toDataURL());
    }
  };

  return (
    <div ref={containerRef} className="page-wrapper" data-page={pageNum} data-testid={`pdf-page-${pageNum}`}>
      <div className="page-number-badge">Pag. {pageNum}</div>
      <canvas ref={canvasRef} className="pdf-canvas" />
      <div 
        ref={textLayerRef} 
        className={`text-layer ${isDrawingMode ? 'drawing-mode' : ''}`}
      />
      <div className="hl-overlay">
        {viewerHighlights
          .filter(h => h.page === pageNum)
          .map(h => (
            <div
              key={h.id}
              className={`hl-box ${h.className}`}
              style={{
                left: h.x,
                top: h.y,
                width: h.w,
                height: h.h,
              }}
            />
          ))}
      </div>
      <canvas
        ref={drawCanvasRef}
        className={`drawing-canvas ${isDrawingMode ? 'active' : ''}`}
        onMouseDown={startDrawing}
        onMouseMove={draw}
        onMouseUp={stopDrawing}
        onMouseLeave={stopDrawing}
        onTouchStart={startDrawing}
        onTouchMove={draw}
        onTouchEnd={stopDrawing}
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
  const [viewerHighlights, setViewerHighlights] = useState([]);  // Overlay highlights per il viewer
  
  const [isDrawingMode, setIsDrawingMode] = useState(false);
  const [penColor, setPenColor] = useState("#ff5555");
  const [penSize, setPenSize] = useState(3);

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
  const lastSelectionRef = useRef(null);  // Salva ultima selezione valida

  // Load saved annotations from localStorage
  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        setSavedAnnotations(JSON.parse(saved));
      } catch (e) {
        console.error("Failed to load saved annotations", e);
      }
    }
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

  // Salva la selezione quando l'utente rilascia il mouse ovunque nel documento
  useEffect(() => {
    const handleMouseUp = (e) => {
      // Breve delay per permettere alla selezione di stabilizzarsi
      setTimeout(() => {
        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0) return;
        
        const selectedText = selection.toString();
        if (!selectedText || selectedText.trim().length === 0) {
          return; // Non cancellare la selezione salvata se non c'è nuova selezione
        }
        
        const range = selection.getRangeAt(0);
        const isInEditor = editorRef.current?.contains(range.commonAncestorContainer);
        const isInViewer = viewerRef.current?.contains(range.commonAncestorContainer);
        
        if (isInEditor || isInViewer) {
          // Clona il range per preservarlo anche quando la selezione viene persa
          const clonedRange = range.cloneRange();
          lastSelectionRef.current = {
            range: clonedRange,
            text: selectedText,
            isEditor: isInEditor
          };
          setHasSelection(true);
        }
      }, 10);
    };
    
    // Usa document per catturare tutti i mouseup
    document.addEventListener('mouseup', handleMouseUp);
    
    return () => {
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  useEffect(() => {
    const handleMouseMove = (e) => {
      if (!isResizing.current) return;
      const container = document.querySelector('.main-container');
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const percentage = ((e.clientX - rect.left) / rect.width) * 100;
      if (percentage > 25 && percentage < 75) setViewerWidth(percentage);
    };
    const handleMouseUp = () => { 
      isResizing.current = false; 
      document.body.style.cursor = ''; 
      document.body.style.userSelect = ''; 
    };
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    return () => { 
      document.removeEventListener('mousemove', handleMouseMove); 
      document.removeEventListener('mouseup', handleMouseUp); 
    };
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
      setPdfStatus(`PDF caricato - ${doc.numPages} pagine`);
    } catch (err) {
      console.error("Load PDF error:", err);
      setPdfStatus("Errore nel caricamento");
    }
  };

  const deletePdf = () => {
    setPdfDoc(null);
    setPdfFile(null);
    setNumPages(0);
    setPageNumbers([]);
    setDrawings({});
    setScannedPages({});
    if (fileInputRef.current) fileInputRef.current.value = '';
    setPdfStatus("PDF eliminato - Carica un nuovo PDF");
    if (isDrawingMode) setIsDrawingMode(false);
  };

  const zoomIn = () => setScale(s => Math.min(3, s + 0.15));
  const zoomOut = () => setScale(s => Math.max(0.3, s - 0.15));
  
  const fitWidth = async () => {
    if (!pdfDoc || !viewerRef.current) return;
    const page = await pdfDoc.getPage(1);
    const viewport = page.getViewport({ scale: 1.0 });
    const s = Math.max(0.3, Math.min(3, (viewerRef.current.clientWidth - 40) / viewport.width));
    setScale(s);
  };

  const clearAllDrawings = () => setDrawings({});

  // OCR function for scanned pages
  const runOCR = async (pageNum) => {
    if (!pdfDoc) return;
    setOcrLoading(true);
    setPdfStatus(`OCR in corso per pagina ${pageNum}...`);
    
    try {
      const page = await pdfDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale: 2.0 });
      
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const ctx = canvas.getContext('2d');
      
      await page.render({ canvasContext: ctx, viewport }).promise;
      
      const imageData = canvas.toDataURL('image/jpeg', 0.9);
      const base64 = imageData.replace(/^data:image\/jpeg;base64,/, '');
      
      const response = await axios.post(`${API}/ocr`, {
        image_base64: base64,
        page_number: pageNum
      });
      
      if (response.data.success && response.data.text) {
        if (editorRef.current) {
          editorRef.current.innerHTML += `<div><strong>— OCR Pagina ${pageNum} —</strong></div><div>${response.data.text.replace(/\n/g, '<br>')}</div><br>`;
        }
        setPdfStatus(`OCR completato - Pagina ${pageNum}`);
      } else {
        setPdfStatus("OCR: nessun testo rilevato");
      }
    } catch (err) {
      console.error("OCR error:", err);
      setPdfStatus(`Errore OCR: ${err.message}`);
    } finally {
      setOcrLoading(false);
    }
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

  // Export PDF with annotations
  const exportPdfWithAnnotations = async () => {
    if (!pdfDoc) return;
    setPdfStatus("Esportazione PDF...");
    
    try {
      const pdf = new jsPDF();
      const pageWrappers = document.querySelectorAll('.page-wrapper');
      
      for (let i = 0; i < pageWrappers.length; i++) {
        const wrapper = pageWrappers[i];
        const pdfCanvas = wrapper.querySelector('.pdf-canvas');
        const drawCanvas = wrapper.querySelector('.drawing-canvas');
        
        if (!pdfCanvas) continue;
        
        // Combine PDF canvas and drawing canvas
        const combined = document.createElement('canvas');
        combined.width = pdfCanvas.width;
        combined.height = pdfCanvas.height;
        const ctx = combined.getContext('2d');
        ctx.drawImage(pdfCanvas, 0, 0);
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
      
      pdf.save('documento-annotato.pdf');
      setPdfStatus("PDF esportato con successo");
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
      combined.width = pdfCanvas.width;
      combined.height = pdfCanvas.height;
      const ctx = combined.getContext('2d');
      ctx.drawImage(pdfCanvas, 0, 0);
      if (drawCanvas) ctx.drawImage(drawCanvas, 0, 0);
      const link = document.createElement('a');
      link.download = `pagina_${i + 1}.png`;
      link.href = combined.toDataURL('image/png');
      link.click();
    });
    setPdfStatus(`Esportate ${numPages} pagine PNG`);
  };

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
        const height = item.height || 12;
        
        if (lastItem) {
          const lastY = lastItem.transform?.[5] || 0;
          const lastX = lastItem.transform?.[4] || 0;
          const lastWidth = lastItem.width || 0;
          const lastEndX = lastX + lastWidth;
          
          // New line detection - if Y position changed significantly
          const yDiff = Math.abs(y - lastY);
          if (yDiff > height * 0.5) {
            // It's a new line
            if (text.endsWith("-")) {
              // Hyphenated word - remove hyphen and continue
              text = text.slice(0, -1);
            } else if (!text.endsWith("\n") && !text.endsWith(" ")) {
              text += " "; // Add space for line wrap
            }
          } else {
            // Same line - check for space between words
            const gap = x - lastEndX;
            const spaceWidth = height * 0.3; // Approximate space width
            
            if (gap > spaceWidth && !text.endsWith(" ") && !text.endsWith("\n")) {
              text += " ";
            }
          }
        }
        
        text += item.str;
        lastItem = item;
      });
      
      // Post-process: fix common issues
      let cleanedText = text
        .replace(/\s+/g, ' ')           // Multiple spaces to single
        .replace(/([a-zàèìòù])([A-Z])/g, '$1 $2')  // Add space before capital after lowercase
        .replace(/(\w)-\s+(\w)/g, '$1$2')  // Remove space after hyphen in words
        .trim();
      
      if (cleanedText) fullText += `— Pagina ${i} —\n${cleanedText}\n\n`;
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
    let text = "", lastY = null, lastX = null;
    
    content.items.forEach(item => {
      if (!item.str) return;
      
      const y = item.transform?.[5];
      const x = item.transform?.[4];
      const width = item.width || 0;
      
      if (lastY !== null && Math.abs(y - lastY) > 5) {
        if (text.endsWith("-")) {
          text = text.slice(0, -1);
        } else {
          text += "\n";
        }
      } else if (lastX !== null && x > lastX + 3) {
        if (!text.endsWith(" ") && !text.endsWith("\n")) {
          text += " ";
        }
      }
      
      text += item.str;
      lastY = y;
      lastX = x + width;
    });
    
    const cleanedText = text.replace(/\s+/g, ' ').trim();
    editorRef.current.innerHTML += `<div><strong>— Pagina ${pageNum} —</strong></div><div>${cleanedText.replace(/\n/g, '<br>')}</div><br>`;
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

  // Applica formattazione usando la selezione salvata
  const applyFormatting = (className, containerType) => {
    const saved = lastSelectionRef.current;
    
    if (!saved || !saved.text || !saved.range) {
      console.log("Nessuna selezione salvata valida");
      return;
    }
    
    const isEditorTarget = containerType === 'editor';
    if (saved.isEditor !== isEditorTarget) {
      console.log("Selezione in container diverso:", saved.isEditor ? 'editor' : 'viewer', '!=', containerType);
      return;
    }
    
    const container = isEditorTarget ? editorRef.current : viewerRef.current;
    if (!container) return;
    
    try {
      // Per il viewer - usa overlay rettangolari precisi sulla selezione
      if (!isEditorTarget) {
        const range = saved.range;

        // 1) trova la pagina (page-wrapper) che contiene la selezione
        const startEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
        const pageWrapper = startEl?.closest?.('.page-wrapper');

        if (!pageWrapper) {
          console.log("Selezione non dentro una pagina PDF");
          lastSelectionRef.current = null;
          window.getSelection()?.removeAllRanges();
          return;
        }

        const pageNumAttr = pageWrapper.getAttribute('data-page');
        const page = parseInt(pageNumAttr, 10) || 1;

        // 2) rettangoli PRECISI della selezione (parola/porzione)
        const pageRect = pageWrapper.getBoundingClientRect();
        const rects = Array.from(range.getClientRects())
          .filter(r => r.width > 1 && r.height > 1);

        // 3) crea highlight overlay per ogni rect (senza "allargare" a riga)
        const newHighlights = rects.map((r) => ({
          id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
          page,
          className,
          x: r.left - pageRect.left,
          y: r.top - pageRect.top,
          w: r.width,
          h: r.height,
        }));

        setViewerHighlights(prev => [...prev, ...newHighlights]);

        lastSelectionRef.current = null;
        window.getSelection()?.removeAllRanges();
        return;
      }
      
      // Per l'editor - usa il range clonato per wrappare il testo
      const range = saved.range;
      
      // Verifica che il range sia ancora valido nell'editor
      if (!container.contains(range.commonAncestorContainer)) {
        console.log("Range non più valido nell'editor");
        lastSelectionRef.current = null;
        return;
      }
      
      const wrapper = document.createElement("span");
      wrapper.className = className;
      
      // Estrai il contenuto e wrappalo
      const content = range.extractContents();
      wrapper.appendChild(content);
      range.insertNode(wrapper);
      
      container.normalize();
      
    } catch (err) {
      console.error("Errore formattazione:", err);
    }
    
    lastSelectionRef.current = null;
    window.getSelection()?.removeAllRanges();
  };

  const removeFormatting = (containerType) => {
    const container = containerType === 'editor' ? editorRef.current : viewerRef.current;
    const classes = [...HIGHLIGHT_COLORS.map(c => c.class), ...UNDERLINE_COLORS.map(c => c.class)];
    
    if (containerType === 'viewer') {
      // Rimuovi tutti gli highlight overlay nel viewer
      setViewerHighlights([]);
      return;
    }
    
    container?.querySelectorAll('span').forEach(span => {
      if (classes.some(c => span.classList.contains(c))) {
        const parent = span.parentNode;
        while (span.firstChild) {
          parent.insertBefore(span.firstChild, span);
        }
        parent.removeChild(span);
      }
    });
    container?.normalize();
  };

  // Save annotations to localStorage
  const saveAnnotations = () => {
    const annotationData = {
      id: Date.now().toString(),
      name: pdfFile?.name || "Documento",
      date: new Date().toLocaleDateString('it-IT'),
      editorContent: editorRef.current?.innerHTML || "",
      drawings: drawings,
      timestamp: Date.now()
    };
    
    const updated = [...savedAnnotations, annotationData];
    setSavedAnnotations(updated);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    setPdfStatus("Annotazioni salvate localmente");
  };

  const loadAnnotation = (annotation) => {
    if (editorRef.current) {
      editorRef.current.innerHTML = annotation.editorContent;
    }
    setDrawings(annotation.drawings || {});
    setPdfStatus(`Annotazioni "${annotation.name}" caricate`);
  };

  const deleteAnnotation = (id) => {
    const updated = savedAnnotations.filter(a => a.id !== id);
    setSavedAnnotations(updated);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  };

  const exportAnnotationsFile = () => {
    const data = {
      editorContent: editorRef.current?.innerHTML || "",
      drawings: drawings,
      exportDate: new Date().toISOString()
    };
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
        if (editorRef.current && data.editorContent) {
          editorRef.current.innerHTML = data.editorContent;
        }
        if (data.drawings) {
          setDrawings(data.drawings);
        }
        setPdfStatus("Annotazioni importate");
      } catch (err) {
        setPdfStatus("Errore import annotazioni");
      }
    };
    reader.readAsText(file);
  };

  const getEditorSelectedText = () => {
    const selection = window.getSelection();
    if (!selection || !editorRef.current?.contains(selection.anchorNode)) return "";
    return selection.toString().trim();
  };

  const getEditorText = () => editorRef.current?.innerText?.trim() || "";

  // Get text from cursor position to end
  const getTextFromCursor = () => {
    if (!editorRef.current) return "";
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return "";
    
    // Check if cursor is in editor
    if (!editorRef.current.contains(selection.anchorNode)) return "";
    
    // If there's a selection, return empty (use getEditorSelectedText instead)
    const selectedText = selection.toString().trim();
    if (selectedText) return "";
    
    // Get text from cursor to end
    try {
      const range = selection.getRangeAt(0);
      const endRange = document.createRange();
      endRange.selectNodeContents(editorRef.current);
      endRange.setStart(range.startContainer, range.startOffset);
      return endRange.toString().trim();
    } catch (e) {
      return "";
    }
  };

  // Simple: wrap all text in word spans for highlighting
  const prepareEditorForTTS = (text) => {
    if (!editorRef.current || !text) return [];
    
    const words = text.split(/(\s+)/);
    const wordSpans = [];
    let html = '';
    let idx = 0;
    
    words.forEach(part => {
      if (/^\s+$/.test(part)) {
        html += part.replace(/\n/g, '<br>');
      } else if (part) {
        html += `<span class="tts-word" data-idx="${idx}">${part}</span>`;
        wordSpans.push(part);
        idx++;
      }
    });
    
    editorRef.current.innerHTML = html;
    wordsArrayRef.current = wordSpans;
    setTotalWords(wordSpans.length);
    return wordSpans;
  };

  // Store interval ref to clear on stop
  const highlightIntervalRef = useRef(null);
  const wordTimingsRef = useRef([]);
  const currentWordIdxRef = useRef(-1);
  const animationFrameRef = useRef(null);

  const highlightWord = useCallback((idx) => {
    if (!editorRef.current) return;
    // Remove previous highlight
    const prevActive = editorRef.current.querySelector('.tts-word.tts-active');
    if (prevActive) prevActive.classList.remove('tts-active');
    // Add new highlight
    const word = editorRef.current.querySelector(`[data-idx="${idx}"]`);
    if (word) {
      word.classList.add('tts-active');
      word.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    currentWordIdxRef.current = idx;
    setCurrentWordIndex(idx);
  }, []);

  const cleanupTTS = useCallback(() => {
    if (!editorRef.current) return;
    editorRef.current.querySelectorAll('.tts-container').forEach(c => {
      const parent = c.parentNode;
      while (c.firstChild) {
        if (c.firstChild.classList?.contains('tts-word')) {
          parent.insertBefore(document.createTextNode(c.firstChild.textContent), c);
          c.removeChild(c.firstChild);
        } else parent.insertBefore(c.firstChild, c);
      }
      parent.removeChild(c);
      parent.normalize();
    });
    editorRef.current.querySelectorAll('.tts-word').forEach(s => {
      s.parentNode.replaceChild(document.createTextNode(s.textContent), s);
    });
    editorRef.current.normalize();
  }, []);

  const clearWordHighlights = useCallback(() => {
    editorRef.current?.querySelectorAll('.tts-word.tts-active').forEach(el => el.classList.remove('tts-active'));
    setCurrentWordIndex(-1);
  }, []);

  const stopTTS = useCallback(() => {
    window.speechSynthesis?.cancel();
    if (audioRef.current) { 
      audioRef.current.pause(); 
      audioRef.current.currentTime = 0; 
    }
    if (highlightIntervalRef.current) {
      clearInterval(highlightIntervalRef.current);
      highlightIntervalRef.current = null;
    }
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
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
          const msPerWord = (text.length / words.length) * 55 / ttsSpeed;
          let i = 0;
          fallbackTimer = setInterval(() => { if (i < words.length) highlightWord(i++); else clearInterval(fallbackTimer); }, msPerWord);
        }
      }, 300);
    };
    utterance.onpause = () => { setIsPaused(true); setTtsStatus("Pausa"); if(fallbackTimer) clearInterval(fallbackTimer); };
    utterance.onresume = () => { setIsPaused(false); setTtsStatus("Lettura..."); };
    utterance.onend = () => {
      setIsPlaying(false); setIsPaused(false); setTtsStatus("Completato");
      if(fallbackTimer) clearInterval(fallbackTimer);
      setTimeout(() => clearWordHighlights(), 800);
    };
    utterance.onerror = (e) => { 
      console.error("TTS error:", e);
      setIsPlaying(false); 
      setTtsStatus("Errore TTS - prova OpenAI"); 
      if(fallbackTimer) clearInterval(fallbackTimer); 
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
      if (words.length === 0) { 
        setTtsStatus("Nessun testo"); 
        setTtsLoading(false); 
        return; 
      }
      
      const response = await axios.post(`${API}/tts`, { 
        text: text.substring(0, 4096), 
        voice: ttsVoice, 
        speed: ttsSpeed, 
        model: "tts-1" 
      });
      
      // Create audio element
      const audio = new Audio(`data:audio/mp3;base64,${response.data.audio_base64}`);
      audioRef.current = audio;
      
      // Wait for audio to be ready
      await new Promise((resolve, reject) => {
        audio.addEventListener('canplaythrough', resolve, { once: true });
        audio.addEventListener('error', reject, { once: true });
        audio.load();
      });
      
      const duration = audio.duration * 1000;
      const totalChars = words.reduce((sum, w) => sum + w.length + 1, 0);
      
      // Build word timings
      let cumulative = 0;
      const timings = words.map((word) => {
        const wordDuration = ((word.length + 1) / totalChars) * duration;
        const t = { start: cumulative, end: cumulative + wordDuration };
        cumulative += wordDuration;
        return t;
      });
      
      // Highlight update function
      const updateHighlight = () => {
        if (!audio || audio.paused || audio.ended) return;
        
        const currentMs = audio.currentTime * 1000;
        for (let i = 0; i < timings.length; i++) {
          if (currentMs >= timings[i].start && currentMs < timings[i].end) {
            if (currentWordIdxRef.current !== i) {
              highlightWord(i);
            }
            break;
          }
        }
      };
      
      // Use timeupdate event - fires frequently during playback
      audio.ontimeupdate = updateHighlight;
      
      audio.onplay = () => {
        setIsPlaying(true);
        setIsPaused(false);
        setTtsStatus("Riproduzione...");
        currentWordIdxRef.current = -1;
        highlightWord(0); // Highlight first word immediately
      };
      
      audio.onpause = () => {
        if (!audio.ended) {
          setIsPaused(true);
          setTtsStatus("Pausa");
        }
      };
      
      audio.onended = () => {
        setIsPlaying(false);
        setIsPaused(false);
        setTtsStatus("Completato");
        currentWordIdxRef.current = -1;
        setTimeout(clearWordHighlights, 500);
      };
      
      audio.onerror = () => {
        setTtsStatus("Errore audio");
        cleanupTTS();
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

  // Play TTS - reads selected text, or from cursor, or all
  const playTTS = () => {
    // Priority: 1) Selected text, 2) Text from cursor, 3) All text
    const selectedText = getEditorSelectedText();
    if (selectedText) {
      setTtsStatus("Lettura selezione...");
      if (useBrowserTTS) playBrowserTTS(selectedText);
      else playOpenAITTS(selectedText);
      return;
    }
    
    const cursorText = getTextFromCursor();
    if (cursorText) {
      setTtsStatus("Lettura dal cursore...");
      if (useBrowserTTS) playBrowserTTS(cursorText);
      else playOpenAITTS(cursorText);
      return;
    }
    
    const allText = getEditorText();
    if (allText) {
      setTtsStatus("Lettura tutto...");
      if (useBrowserTTS) playBrowserTTS(allText);
      else playOpenAITTS(allText);
    } else {
      setTtsStatus("Nessun testo");
    }
  };

  // Force read all text from beginning
  const playTTSAll = () => {
    const text = getEditorText();
    if (!text) { setTtsStatus("Nessun testo"); return; }
    if (useBrowserTTS) playBrowserTTS(text);
    else playOpenAITTS(text);
  };

  const pauseTTS = () => { if (useBrowserTTS) window.speechSynthesis?.pause(); else audioRef.current?.pause(); setIsPaused(true); };
  const resumeTTS = () => { if (useBrowserTTS) window.speechSynthesis?.resume(); else audioRef.current?.play(); setIsPaused(false); };

  const ColorIcon = ({ color }) => <span style={{ display: "inline-block", width: 14, height: 14, backgroundColor: color, borderRadius: 3, border: "1px solid rgba(255,255,255,0.3)" }} />;
  const UnderlineIcon = ({ color }) => <span style={{ display: "inline-block", width: 14, height: 3, backgroundColor: color, borderRadius: 2 }} />;

  return (
    <div className="app-container" data-testid="app-container">
      <header className="app-header">
        <h1>PDF DSA - Editor + TTS</h1>
        <p className="header-sub">Carica PDF → scorri → evidenzia → leggi con TTS</p>
      </header>

      <div className="main-container">
        <div className="panel" style={{ flex: `0 0 ${viewerWidth}%` }}>
          <div className="panel-header">PDF Viewer</div>
          <div className="panel-body">
            <div className="controls">
              <input ref={fileInputRef} type="file" accept="application/pdf" onChange={(e) => e.target.files?.[0] && loadPdf(e.target.files[0])} className="file-input" data-testid="file-input" />
              {pdfDoc && <button className="btn danger" onClick={deletePdf} data-testid="delete-pdf-btn">🗑️ Elimina PDF</button>}
            </div>

            {pdfDoc && (
              <>
                <div className="controls">
                  <button className="btn" onClick={zoomOut} data-testid="zoom-out-btn">−</button>
                  <span className="pill">{Math.round(scale * 100)}%</span>
                  <button className="btn" onClick={zoomIn} data-testid="zoom-in-btn">+</button>
                  <button className="btn" onClick={fitWidth} data-testid="fit-width-btn">Adatta</button>
                  <span className="sep" />
                  <span className="pill">{numPages} pagine</span>
                </div>

                <div className="controls">
                  <span className="pill">Evidenzia:</span>
                  {HIGHLIGHT_COLORS.map(c => <button key={c.name} className="btn" onMouseDown={(e) => { e.preventDefault(); applyFormatting(c.class, 'viewer'); }} data-testid={`hl-${c.name}-viewer`}><ColorIcon color={c.color} /></button>)}
                  <span className="sep" />
                  {UNDERLINE_COLORS.map(c => <button key={c.name} className="btn" onMouseDown={(e) => { e.preventDefault(); applyFormatting(c.class, 'viewer'); }} data-testid={`ul-${c.name}-viewer`}><UnderlineIcon color={c.color} /></button>)}
                  <button className="btn" onMouseDown={(e) => { e.preventDefault(); removeFormatting('viewer'); }} data-testid="remove-format-viewer">✕</button>
                </div>

                <div className="controls">
                  <button className="btn primary" onClick={copySelectionToEditor} data-testid="copy-selection-btn">📋 Copia Selezione</button>
                  <button className={`btn ${isDrawingMode ? 'active' : ''}`} onClick={() => setIsDrawingMode(!isDrawingMode)} data-testid="drawing-mode-btn">✏️ {isDrawingMode ? 'ON' : 'Disegno'}</button>
                  {isDrawingMode && (
                    <>
                      <input type="color" value={penColor} onChange={(e) => setPenColor(e.target.value)} className="color-picker" />
                      <input type="range" min="1" max="10" value={penSize} onChange={(e) => setPenSize(parseInt(e.target.value))} className="pen-size" />
                      <button className="btn danger" onClick={clearAllDrawings}>🗑️</button>
                    </>
                  )}
                </div>

                <div className="controls">
                  <button className="btn" onClick={runOCRAllPages} disabled={ocrLoading} data-testid="ocr-all-btn">
                    {ocrLoading ? '⏳' : '🔍'} OCR Tutte
                  </button>
                </div>
              </>
            )}

            <div ref={viewerRef} className="viewer" data-testid="pdf-viewer">
              {!pdfDoc ? (
                <div className="empty-state"><span>📄</span><div>Carica un PDF per iniziare</div></div>
              ) : (
                pageNumbers.map(pageNum => (
                  <div key={pageNum} className="page-container">
                    <PdfPage 
                      pageNum={pageNum}
                      pdfDoc={pdfDoc}
                      scale={scale}
                      drawings={drawings}
                      viewerHighlights={viewerHighlights}
                      isDrawingMode={isDrawingMode}
                      penColor={penColor}
                      penSize={penSize}
                      onDrawingUpdate={handleDrawingUpdate}
                      onTextLayerReady={handleTextLayerReady}
                    />
                    <div className="page-actions">
                      <button className="btn-sm" onClick={() => copyPageToEditor(pageNum)} title="Copia pagina">📄</button>
                      {scannedPages[pageNum] && (
                        <button className="btn-sm" onClick={() => runOCR(pageNum)} disabled={ocrLoading} title="OCR pagina">🔍</button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            {pdfDoc && (
              <div className="controls">
                <button className="btn primary" onClick={exportPdfWithAnnotations} data-testid="export-pdf-btn">📥 Esporta PDF</button>
                <button className="btn" onClick={exportAllPng} data-testid="export-png-btn">🖼️ Esporta PNG</button>
              </div>
            )}
            <div className="status" data-testid="pdf-status">{pdfStatus}</div>
          </div>
        </div>

        <div className="resizer" onMouseDown={() => { isResizing.current = true; document.body.style.cursor = 'col-resize'; document.body.style.userSelect = 'none'; }} data-testid="resizer" />

        <div className="panel" style={{ flex: `0 0 ${100 - viewerWidth - 1}%` }}>
          <div className="panel-header">Editor + TTS</div>
          <div className="panel-body">
            <div className="controls">
              <button className="btn primary" onClick={importAll} data-testid="import-all-btn">Importa tutto</button>
              <button className="btn danger" onClick={() => editorRef.current && (editorRef.current.innerHTML = '')} data-testid="clear-editor-btn">Svuota</button>
            </div>

            <div className="controls">
              <span className="pill">Evidenzia:</span>
              {HIGHLIGHT_COLORS.map(c => <button key={c.name} className="btn" onMouseDown={(e) => { e.preventDefault(); applyFormatting(c.class, 'editor'); }} data-testid={`hl-${c.name}-editor`}><ColorIcon color={c.color} /></button>)}
              <span className="sep" />
              {UNDERLINE_COLORS.map(c => <button key={c.name} className="btn" onMouseDown={(e) => { e.preventDefault(); applyFormatting(c.class, 'editor'); }} data-testid={`ul-${c.name}-editor`}><UnderlineIcon color={c.color} /></button>)}
              <button className="btn" onMouseDown={(e) => { e.preventDefault(); removeFormatting('editor'); }} data-testid="remove-format-editor">✕</button>
            </div>

            <div ref={editorRef} className="editor" contentEditable suppressContentEditableWarning spellCheck={false} data-testid="editor">Importa testo dal PDF per iniziare...</div>

            <div className="controls tts-section">
              <span className="pill">TTS:</span>
              <button className="btn primary" onClick={playTTS} disabled={ttsLoading} data-testid="play-tts-btn" title="Leggi da cursore/selezione o tutto">
                {ttsLoading ? '⏳' : '▶'} Leggi
              </button>
              <button className="btn" onClick={playTTSAll} disabled={ttsLoading} data-testid="play-all-btn" title="Leggi tutto dall'inizio">
                📖 Tutto
              </button>
              <button className="btn" onClick={pauseTTS} disabled={!isPlaying || isPaused} data-testid="pause-tts-btn">⏸</button>
              <button className="btn" onClick={resumeTTS} disabled={!isPaused} data-testid="resume-tts-btn">▶</button>
              <button className="btn danger" onClick={stopTTS} disabled={!isPlaying && !isPaused} data-testid="stop-tts-btn">⏹</button>
            </div>

            <div className="tts-hint">
              💡 Clicca nell'editor per leggere da quel punto, seleziona testo per leggere solo quello, o usa "Tutto" per leggere tutto
            </div>

            <div className="controls">
              <label className="tts-toggle"><input type="checkbox" checked={useBrowserTTS} onChange={(e) => setUseBrowserTTS(e.target.checked)} /><span className="pill">{useBrowserTTS ? '🚀 Browser' : '🎵 OpenAI'}</span></label>
              {useBrowserTTS ? (
                <select value={selectedBrowserVoice} onChange={(e) => setSelectedBrowserVoice(e.target.value)} className="select" data-testid="browser-voice-select">
                  {browserVoices.map((v, i) => <option key={i} value={v.name}>{v.name.substring(0, 15)} ({v.lang})</option>)}
                </select>
              ) : (
                <select value={ttsVoice} onChange={(e) => setTtsVoice(e.target.value)} className="select" data-testid="openai-voice-select">
                  {TTS_VOICES.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                </select>
              )}
              <span className="pill">Vel:</span>
              <input type="range" min="0.5" max="2" step="0.1" value={ttsSpeed} onChange={(e) => setTtsSpeed(parseFloat(e.target.value))} className="range" data-testid="speed-slider" />
              <span className="pill">{ttsSpeed.toFixed(1)}x</span>
            </div>

            <div className="controls save-section">
              <span className="pill">💾 Salva:</span>
              <button className="btn" onClick={saveAnnotations} data-testid="save-annotations-btn">Salva Locale</button>
              <button className="btn" onClick={exportAnnotationsFile} data-testid="export-annotations-btn">Esporta File</button>
              <label className="btn">
                Importa File
                <input type="file" accept=".json" onChange={importAnnotationsFile} style={{ display: 'none' }} />
              </label>
            </div>

            {savedAnnotations.length > 0 && (
              <div className="saved-list">
                <span className="pill">Salvati:</span>
                {savedAnnotations.slice(-5).map(a => (
                  <div key={a.id} className="saved-item">
                    <button className="btn-sm" onClick={() => loadAnnotation(a)} title="Carica">{a.name.substring(0, 10)}... ({a.date})</button>
                    <button className="btn-sm danger" onClick={() => deleteAnnotation(a.id)} title="Elimina">✕</button>
                  </div>
                ))}
              </div>
            )}

            <div className="status" data-testid="tts-status">TTS: {ttsStatus} {currentWordIndex >= 0 && `(${currentWordIndex + 1}/${totalWords})`}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default App;
