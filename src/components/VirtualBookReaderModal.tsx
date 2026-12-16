import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Headphones,
  Loader2,
  Maximize2,
  Minimize2,
  ShieldCheck,
  Square,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { useEffect, useRef, useState } from 'react';
import type { Book, Loan } from '../types/library';
import { formatDateId } from '../utils/format';
import { BookCover } from './BookCover';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface VirtualBookReaderModalProps {
  book: Book | null;
  loan?: Loan | null;
  authToken: string;
  isAdminPreview?: boolean;
  onClose: () => void;
}

interface PdfPageCanvasProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
}

function PdfPageCanvas({ pdfDoc, pageNumber, scale }: PdfPageCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isNearViewport, setIsNearViewport] = useState(pageNumber <= 3);
  const [rendering, setRendering] = useState(true);
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || isNearViewport) return;

    if (typeof IntersectionObserver === 'undefined') {
      setIsNearViewport(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsNearViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: '400px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [isNearViewport]);

  useEffect(() => {
    if (!isNearViewport) return;
    let cancelled = false;
    let renderTask: RenderTask | null = null;

    async function drawPage() {
      const canvas = canvasRef.current;
      if (!canvas) return;
      setRendering(true);
      setRenderError(null);
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        const cssViewport = page.getViewport({ scale });
        const pixelViewport = page.getViewport({ scale: scale * dpr });

        canvas.width = Math.max(1, Math.floor(pixelViewport.width));
        canvas.height = Math.max(1, Math.floor(pixelViewport.height));
        canvas.style.width = `${Math.floor(cssViewport.width)}px`;
        canvas.style.height = `${Math.floor(cssViewport.height)}px`;

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }

        renderTask = page.render({
          canvas,
          viewport: pixelViewport,
        });
        await renderTask.promise;
      } catch (err) {
        if (cancelled) return;
        const name = (err as { name?: string })?.name;
        if (name !== 'RenderingCancelledException') {
          setRenderError('Halaman PDF gagal dirender.');
        }
      } finally {
        if (!cancelled) setRendering(false);
      }
    }

    drawPage();

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // ignore cancellation error
        }
      }
    };
  }, [pdfDoc, pageNumber, scale, isNearViewport]);

  return (
    <div
      ref={containerRef}
      data-pdf-page={pageNumber}
      className="flex flex-col items-center gap-1.5"
    >
      <div className="relative bg-white rounded-lg border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden min-h-[320px] flex items-center justify-center">
        <canvas ref={canvasRef} className="block max-w-full h-auto" />
        {(!isNearViewport || rendering) && !renderError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/80 dark:bg-slate-900/75 text-slate-500 dark:text-slate-300 gap-2 pointer-events-none">
            <Loader2 className="w-5 h-5 animate-spin text-[#1A2B5E] dark:text-indigo-400" />
            <span className="text-[11px] font-mono">Memuat halaman {pageNumber}...</span>
          </div>
        )}
        {renderError && (
          <div className="p-6 text-xs text-red-600">{renderError}</div>
        )}
      </div>
      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
        Halaman {pageNumber} dari {pdfDoc.numPages}
      </span>
    </div>
  );
}

export function VirtualBookReaderModal({
  book,
  loan,
  authToken,
  isAdminPreview = false,
  onClose,
}: VirtualBookReaderModalProps) {
  const [viewMode, setViewMode] = useState<'pdf' | 'text'>('pdf');
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoomScale, setZoomScale] = useState(1.15);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const modalCardRef = useRef<HTMLDivElement | null>(null);
  const wasNativeFullscreenRef = useRef(false);

  const bookId = book?.id ?? null;
  const bookHasPdf = Boolean(book?.hasPdf);
  const bookPdfUpdatedAt = book?.pdfUpdatedAt ?? '';

  useEffect(() => {
    if (!bookId) {
      setPdfBlobUrl(null);
      setPdfDoc(null);
      setNumPages(0);
      setCurrentPage(1);
      setPdfError(null);
      setPdfLoading(false);
      return;
    }

    setViewMode(bookHasPdf ? 'pdf' : 'text');
    setCurrentPage(1);

    if (!bookHasPdf || !authToken) {
      setPdfBlobUrl(null);
      setPdfDoc(null);
      setNumPages(0);
      setPdfError(null);
      setPdfLoading(false);
      return;
    }

    let cancelled = false;
    let activeObjectUrl: string | null = null;
    let activeLoadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    const controller = new AbortController();

    async function loadProtectedPdf() {
      if (!bookId) return;
      setPdfLoading(true);
      setPdfError(null);
      setPdfDoc(null);
      setNumPages(0);
      try {
        const pdfVersion = encodeURIComponent(bookPdfUpdatedAt || '1');
        const res = await fetch(`/api/books/${bookId}/pdf?v=${pdfVersion}`, {
          cache: 'no-store',
          headers: {
            Authorization: `Bearer ${authToken}`,
          },
          signal: controller.signal,
        });
        if (!res.ok) {
          let errMsg = 'Gagal membuka dokumen PDF virtual.';
          try {
            const errBody = (await res.json()) as { error?: string };
            if (errBody.error) errMsg = errBody.error;
          } catch {
            // ignore non-JSON error
          }
          if (!cancelled) {
            setPdfError(errMsg);
            setPdfBlobUrl(null);
          }
          return;
        }

        const arrayBuf = await res.arrayBuffer();
        if (cancelled) return;

        const typedBlob = new Blob([arrayBuf], { type: 'application/pdf' });
        activeObjectUrl = URL.createObjectURL(typedBlob);
        setPdfBlobUrl(activeObjectUrl);

        activeLoadingTask = pdfjsLib.getDocument({
          data: new Uint8Array(arrayBuf),
        });
        const doc = await activeLoadingTask.promise;
        if (cancelled) {
          void activeLoadingTask.destroy();
          return;
        }
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setCurrentPage(1);
      } catch (err) {
        if (!cancelled && !(err instanceof DOMException && err.name === 'AbortError')) {
          setPdfError(
            err instanceof Error && err.message
              ? `Gagal menampilkan dokumen PDF: ${err.message}`
              : 'Koneksi terputus saat memuat dokumen PDF virtual.'
          );
          setPdfBlobUrl(null);
          setPdfDoc(null);
        }
      } finally {
        if (!cancelled) setPdfLoading(false);
      }
    }

    loadProtectedPdf();

    return () => {
      cancelled = true;
      controller.abort();
      if (activeObjectUrl) {
        URL.revokeObjectURL(activeObjectUrl);
      }
      if (activeLoadingTask) {
        void activeLoadingTask.destroy();
      }
    };
  }, [bookId, bookHasPdf, bookPdfUpdatedAt, authToken]);

  useEffect(() => {
    setIsFullscreen(false);
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [bookId]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    function handleFullscreenChange() {
      const active = Boolean(document.fullscreenElement);
      if (active) {
        wasNativeFullscreenRef.current = true;
        setIsFullscreen(true);
      } else if (wasNativeFullscreenRef.current) {
        wasNativeFullscreenRef.current = false;
        setIsFullscreen(false);
      }
    }
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  useEffect(() => {
    if (!bookId || typeof window === 'undefined') return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (isFullscreen && !document.fullscreenElement) {
          e.preventDefault();
          setIsFullscreen(false);
        } else if (!isFullscreen) {
          if ('speechSynthesis' in window) {
            window.speechSynthesis.cancel();
            setIsSpeaking(false);
          }
          onClose();
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [bookId, isFullscreen, onClose]);

  if (!book) return null;

  function jumpToPage(targetPage: number) {
    const clamped = Math.max(1, Math.min(numPages || 1, targetPage));
    setCurrentPage(clamped);
    const el = scrollContainerRef.current?.querySelector<HTMLElement>(
      `[data-pdf-page="${clamped}"]`
    );
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function handleToggleSpeech() {
    if (!book || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }
    window.speechSynthesis.cancel();
    const text = `${book.title}, oleh ${book.author}. Sinopsis: ${book.synopsis}. ${
      book.sampleExcerpt || ''
    }`;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'id-ID';
    utterance.rate = 0.96;
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    setIsSpeaking(true);
    window.speechSynthesis.speak(utterance);
  }

  function toggleFullscreen() {
    const next = !isFullscreen;
    setIsFullscreen(next);
    if (typeof document === 'undefined') return;
    try {
      if (next) {
        if (
          modalCardRef.current &&
          typeof modalCardRef.current.requestFullscreen === 'function' &&
          !document.fullscreenElement
        ) {
          void modalCardRef.current.requestFullscreen().catch(() => {
            // CSS full-viewport expansion remains active inside embedded iframes
          });
        }
      } else {
        wasNativeFullscreenRef.current = false;
        if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => {
            // ignore exit errors
          });
        }
      }
    } catch {
      // CSS full-viewport expansion remains active
    }
  }

  function handleClose() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
    }
    wasNativeFullscreenRef.current = false;
    setIsFullscreen(false);
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    onClose();
  }

  const sizeLabel = book.pdfFileSize
    ? book.pdfFileSize >= 1024 * 1024
      ? `${(book.pdfFileSize / (1024 * 1024)).toFixed(2)} MB`
      : `${Math.max(1, Math.round(book.pdfFileSize / 1024))} KB`
    : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="virtual-reader-title"
      className={`fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/65 dark:bg-black/80 backdrop-blur-xs transition-all ${
        isFullscreen ? 'p-0' : 'p-3 sm:p-5'
      }`}
      onClick={handleClose}
    >
      <div
        ref={modalCardRef}
        className={`bg-white dark:bg-[#111723] shadow-2xl overflow-hidden flex flex-col transition-all ${
          isFullscreen
            ? 'w-screen h-screen max-w-none rounded-none border-0'
            : 'border border-slate-200/90 dark:border-slate-800 rounded-2xl w-full max-w-5xl h-[90vh]'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Bar */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-[#F6F7FA]/90 dark:bg-[#0B0F17]">
          <div className="flex items-center gap-3 min-w-0">
            <BookCover
              src={book.coverUrl}
              title={book.title}
              className="w-10 h-14 rounded-sm shrink-0 border border-slate-200 dark:border-slate-700"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                  {isAdminPreview ? (
                    <>
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>PRATINJAU PDF ADMIN</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>
                        AKSES VIRTUAL AKTIF{loan ? ` · ${loan.loanCode}` : ''}
                      </span>
                    </>
                  )}
                </span>
                {loan?.approvedBy && (
                  <span className="text-slate-500 dark:text-slate-400">
                    · ACC Petugas: {loan.approvedBy}
                    {loan.dueAt ? ` (s.d. ${formatDateId(loan.dueAt)})` : ''}
                  </span>
                )}
              </div>
              <h2
                id="virtual-reader-title"
                className="text-base font-bold text-slate-950 dark:text-slate-50 truncate mt-0.5"
              >
                {book.title}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {book.author} · {book.category}
                {book.pdfFileName ? ` · ${book.pdfFileName}` : ''}
                {sizeLabel ? ` (${sizeLabel})` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-900 rounded-lg border border-slate-200/60 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setViewMode('pdf')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === 'pdf'
                    ? 'bg-white dark:bg-[#1B2436] text-[#1A2B5E] dark:text-white shadow-xs font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Dokumen PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('text')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === 'text'
                    ? 'bg-white dark:bg-[#1B2436] text-[#1A2B5E] dark:text-white shadow-xs font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Naskah & Audio</span>
              </button>
            </div>

            {pdfBlobUrl && (
              <a
                href={pdfBlobUrl}
                download={book.pdfFileName || `${book.id}.pdf`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1A2B5E] hover:bg-[#132047] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh PDF</span>
              </a>
            )}

            <button
              type="button"
              onClick={toggleFullscreen}
              aria-pressed={isFullscreen}
              aria-label={isFullscreen ? 'Keluar dari layar penuh' : 'Tampilkan layar penuh'}
              title={isFullscreen ? 'Keluar layar penuh (Esc)' : 'Layar penuh'}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isFullscreen
                  ? 'border-[#1A2B5E] bg-[#1A2B5E]/10 text-[#1A2B5E] dark:border-indigo-500 dark:bg-indigo-500/20 dark:text-indigo-200'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1B2436] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>Keluar Layar Penuh</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Layar Penuh</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleClose}
              aria-label="Tutup pembaca virtual"
              className="p-2 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* PDF Controls Strip */}
        {viewMode === 'pdf' && book.hasPdf && pdfDoc && numPages > 0 && (
          <div className="px-5 py-2 border-b border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#111723] flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => jumpToPage(currentPage - 1)}
                aria-label="Halaman sebelumnya"
                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200 px-2">
                Halaman {currentPage} / {numPages}
              </span>
              <button
                type="button"
                disabled={currentPage >= numPages}
                onClick={() => jumpToPage(currentPage + 1)}
                aria-label="Halaman berikutnya"
                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={zoomScale <= 0.65}
                onClick={() => setZoomScale((z) => Math.max(0.65, Number((z - 0.15).toFixed(2))))}
                aria-label="Perkecil zoom"
                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200 w-12 text-center">
                {Math.round(zoomScale * 100)}%
              </span>
              <button
                type="button"
                disabled={zoomScale >= 2.2}
                onClick={() => setZoomScale((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
                aria-label="Perbesar zoom"
                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-1" />
              <button
                type="button"
                onClick={toggleFullscreen}
                aria-pressed={isFullscreen}
                aria-label={isFullscreen ? 'Keluar dari layar penuh' : 'Tampilkan layar penuh'}
                title={isFullscreen ? 'Keluar layar penuh' : 'Layar penuh'}
                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        )}

        {/* Body Viewport */}
        <div
          ref={scrollContainerRef}
          className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 bg-[#EEF1F6] dark:bg-[#090D14]"
        >
          {viewMode === 'pdf' ? (
            book.hasPdf ? (
              pdfLoading ? (
                <div className="h-full min-h-[360px] flex flex-col items-center justify-center gap-3 text-slate-600 dark:text-slate-300">
                  <Loader2 className="w-7 h-7 animate-spin text-[#1A2B5E] dark:text-indigo-400" />
                  <p className="text-sm font-medium">
                    Memuat dokumen PDF virtual terverifikasi...
                  </p>
                </div>
              ) : pdfError ? (
                <div className="h-full min-h-[360px] flex flex-col items-center justify-center p-6 text-center">
                  <div className="max-w-md bg-white dark:bg-[#111723] border border-red-200 dark:border-red-900/70 rounded-xl p-6 space-y-3">
                    <AlertCircle className="w-8 h-8 text-red-600 dark:text-red-400 mx-auto" />
                    <h3 className="text-base font-bold text-slate-950 dark:text-slate-50">
                      Akses PDF Tidak Tersedia
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {pdfError}
                    </p>
                    <button
                      type="button"
                      onClick={() => setViewMode('text')}
                      className="px-4 py-2 text-xs font-semibold text-white bg-[#1A2B5E] dark:bg-indigo-600 rounded-lg cursor-pointer"
                    >
                      Buka Naskah Digital & Audio
                    </button>
                  </div>
                </div>
              ) : pdfDoc && numPages > 0 ? (
                <div className="space-y-6 pb-4">
                  {Array.from({ length: numPages }, (_, idx) => (
                    <PdfPageCanvas
                      key={`${book.id}-p${idx + 1}`}
                      pdfDoc={pdfDoc}
                      pageNumber={idx + 1}
                      scale={zoomScale}
                    />
                  ))}
                </div>
              ) : null
            ) : (
              <div className="h-full min-h-[360px] flex flex-col items-center justify-center p-6 text-center">
                <div className="max-w-lg bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-xl p-6 space-y-3">
                  <FileText className="w-8 h-8 text-slate-400 mx-auto" />
                  <h3 className="text-base font-bold text-slate-950 dark:text-slate-50">
                    Berkas PDF Koleksi Belum Diunggah Petugas
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Peminjaman Anda sudah disetujui (ACC), namun petugas belum melampirkan file PDF untuk judul ini. Anda tetap dapat membaca naskah digital &amp; mendengarkan audio pembaca di tab Naskah &amp; Audio.
                  </p>
                  <button
                    type="button"
                    onClick={() => setViewMode('text')}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#1A2B5E] hover:bg-[#132047] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg cursor-pointer"
                  >
                    Baca Naskah Digital & Audio
                  </button>
                </div>
              </div>
            )
          ) : (
            <div className="max-w-3xl mx-auto bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-xl p-6 sm:p-8 space-y-6 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200/80 dark:border-slate-800">
                <div>
                  <div className="text-[11px] font-mono uppercase tracking-wider text-[#1A2B5E] dark:text-indigo-400">
                    Mode Naskah Digital Terverifikasi
                  </div>
                  <h3 className="text-xl font-bold text-slate-950 dark:text-slate-50 mt-1">
                    {book.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {book.author} · {book.publisher}, {book.year} · ISBN {book.isbn}
                  </p>
                </div>

                {typeof window !== 'undefined' && 'speechSynthesis' in window && (
                  <button
                    type="button"
                    onClick={handleToggleSpeech}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                      isSpeaking
                        ? 'border-red-300 bg-red-50 text-red-700 dark:bg-red-950/50 dark:border-red-800 dark:text-red-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    {isSpeaking ? (
                      <>
                        <Square className="w-3.5 h-3.5 fill-current" />
                        <span>Hentikan Audio</span>
                      </>
                    ) : (
                      <>
                        <Headphones className="w-3.5 h-3.5" />
                        <span>Dengarkan Materi</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Sinopsis Koleksi
                </h4>
                <p className="text-[15px] text-slate-700 dark:text-slate-300 leading-relaxed">
                  {book.synopsis}
                </p>
              </div>

              <div className="space-y-2 pt-4 border-t border-slate-100 dark:border-slate-800">
                <h4 className="text-xs font-mono uppercase tracking-wider text-[#1A2B5E] dark:text-indigo-400">
                  Naskah Bacaan Lengkap (Sampel Bab)
                </h4>
                <div className="p-5 rounded-xl bg-[#F6F7FA] dark:bg-[#0B0F17] border border-slate-200/80 dark:border-slate-800">
                  <p className="text-[15px] text-slate-900 dark:text-slate-100 leading-[1.85]">
                    {book.sampleExcerpt || book.synopsis}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
