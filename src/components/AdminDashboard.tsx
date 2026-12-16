import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  BookPlus,
  CalendarClock,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  FileUp,
  ImagePlus,
  Pencil,
  Plus,
  Printer,
  Radio,
  Receipt,
  RefreshCw,
  RotateCcw,
  Save,
  ScanBarcode,
  Search,
  Star,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  BOOK_CATEGORIES,
  type ActivityEvent,
  type AutomatedReport,
  type Book,
  type BookCategory,
  type HeroSlide,
  type LibraryStatistics,
  type Loan,
  type Member,
  type ReportFrequency,
  type ReportKind,
  type ReportSchedule,
  type Reservation,
  type StorageMode,
} from '../types/library';
import {
  formatDateId,
  formatDateTimeId,
  formatRelativeTimeId,
  formatRupiah,
  getDueCountdownText,
} from '../utils/format';
import { BookBarcodePlugin } from './BookBarcodePlugin';
import { BookCover } from './BookCover';
import { CirculationChart } from './CirculationChart';
import { HoverPop } from './HoverPop';
import { VirtualBookReaderModal } from './VirtualBookReaderModal';

export type AdminTab =
  | 'overview'
  | 'collections'
  | 'circulation'
  | 'members'
  | 'barcodes'
  | 'gallery'
  | 'reports';

interface AdminDashboardProps {
  activeTab: AdminTab;
  books: Book[];
  heroSlides: HeroSlide[];
  members: Member[];
  loans: Loan[];
  reservations: Reservation[];
  activities: ActivityEvent[];
  reports: AutomatedReport[];
  reportSchedule: ReportSchedule;
  stats: LibraryStatistics;
  sseConnected: boolean;
  connectedClients: number;
  isServerless?: boolean;
  storageMode?: StorageMode;
  authToken: string;
  onCreateBook: (
    payload: Omit<Book, 'id' | 'availableCopies' | 'coverUrl' | 'borrowCount' | 'createdAt'> & {
      coverUrl?: string;
    }
  ) => Promise<Book>;
  onUpdateBook: (id: string, payload: Partial<Book>) => Promise<void>;
  onDeleteBook: (id: string) => Promise<void>;
  onUploadBookPdf: (bookId: string, file: File) => Promise<void>;
  onDeleteBookPdf: (bookId: string) => Promise<void>;
  onUploadGalleryImage: (file: File) => Promise<string>;
  onSaveGallerySlides: (slides: HeroSlide[]) => Promise<void>;
  onResetGallerySlides: () => Promise<void>;
  onCreateLoan: (payload: { bookId: string; memberId: string; durationDays: 7 | 14 }) => Promise<void>;
  onApproveLoan: (loanId: string) => Promise<void>;
  onRejectLoan: (loanId: string, reason: string) => Promise<void>;
  onReturnLoan: (loanId: string) => Promise<void>;
  onExtendLoan: (loanId: string) => Promise<void>;
  onPayFine: (loanId: string) => Promise<void>;
  onRejectFineProof: (loanId: string, reason: string) => Promise<void>;
  onCancelReservation: (reservationId: string) => Promise<void>;
  onCreateMember: (payload: {
    name: string;
    email: string;
    department: string;
    memberCode?: string;
    status?: 'active' | 'suspended';
  }) => Promise<void>;
  onUpdateMember: (
    memberId: string,
    payload: {
      name: string;
      email: string;
      department: string;
      status: 'active' | 'suspended';
    }
  ) => Promise<void>;
  onDeleteMember: (memberId: string) => Promise<void>;
  onToggleMemberStatus: (memberId: string, status: 'active' | 'suspended') => Promise<void>;
  onGenerateReport: (kind: ReportKind) => Promise<void>;
  onUpdateSchedule: (payload: { enabled: boolean; frequency: ReportFrequency; runHour: number }) => Promise<void>;
  onNavigateTab: (tab: AdminTab) => void;
}

const CATEGORIES: BookCategory[] = [...BOOK_CATEGORIES];

const COVER_PRESETS = [
  {
    label: 'Filsafat & Sejarah',
    url: '/src/assets/images/cover_filsafat_nusantara_1795659500953.jpg',
  },
  {
    label: 'Arsitektur & Seni',
    url: '/src/assets/images/cover_arsitektur_tropis_1795659501240.jpg',
  },
  {
    label: 'Teknologi & Referensi',
    url: '/src/assets/images/cover_algoritma_data_1795659501461.jpg',
  },
  {
    label: 'Sastra & Bahasa',
    url: '/src/assets/images/cover_sastra_senja_1795659501618.jpg',
  },
  {
    label: 'Ekonomi & Hukum',
    url: '/src/assets/images/cover_ekonomi_hijau_1795659501820.jpg',
  },
  {
    label: 'Sains & Kesehatan',
    url: '/src/assets/images/cover_astronomi_kosmos_1795659502173.jpg',
  },
] as const;

const GALLERY_PRESETS = [
  {
    label: 'Atrium Utama Kazyfi',
    url: '/src/assets/images/hero_kazyfi_library_hall_1795706793499.jpg',
  },
  {
    label: 'Galeri Sastra Nusantara',
    url: '/src/assets/images/hero_indonesian_literature_archive_1797425233485.jpg',
  },
  {
    label: 'Ruang Studi Digital',
    url: '/src/assets/images/hero_digital_study_commons_1797425233433.jpg',
  },
  {
    label: 'Ruang Baca Virtual',
    url: '/src/assets/images/reading_room_digital_1795706794486.jpg',
  },
  {
    label: 'Sudut Baca Tenang',
    url: '/src/assets/images/hero_quiet_reading_alcove_1797425234638.jpg',
  },
] as const;

function isSafeBookCoverInput(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/.test(trimmed)) {
    return trimmed.replace(/\s+/g, '').length <= 900_000;
  }
  if (/^\/api\/(?:cover|gallery)-images\/(?:cov|gal)-[a-zA-Z0-9_-]{4,40}\.(?:jpg|jpeg|png|webp)$/.test(trimmed)) {
    return true;
  }
  if (/^\/(?:src\/)?assets\/(?:images|covers)\/[A-Za-z0-9_.-]+\.(?:jpg|jpeg|png|webp|svg)$/.test(trimmed)) {
    return true;
  }
  if (trimmed.length <= 2000) {
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  }
  return false;
}

async function compressCoverFileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar cover.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar cover tidak valid.'));
      img.onload = () => {
        const maxWidth = 600;
        const maxHeight = 900;
        const scale = Math.min(
          1,
          img.width > maxWidth ? maxWidth / img.width : 1,
          img.height > maxHeight ? maxHeight / img.height : 1
        );
        const targetW = Math.max(1, Math.round(img.width * scale));
        const targetH = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas browser tidak tersedia.'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);

        const qualities = [0.86, 0.76, 0.66, 0.55];
        for (const q of qualities) {
          const dataUrl = canvas.toDataURL('image/jpeg', q);
          if (dataUrl.length <= 520_000) {
            resolve(dataUrl);
            return;
          }
        }
        resolve(canvas.toDataURL('image/jpeg', 0.48));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

const MAX_PDF_BYTES = 12 * 1024 * 1024;

function formatPdfSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function validatePdfFile(file: File): Promise<File> {
  const isPdfType =
    file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  if (!isPdfType) {
    throw new Error('Harap pilih dokumen berformat PDF (.pdf).');
  }
  if (file.size <= 0) {
    throw new Error('File PDF tidak boleh kosong.');
  }
  if (file.size > MAX_PDF_BYTES) {
    throw new Error('Ukuran file PDF melebihi batas maksimal 12 MB.');
  }
  const head = await file.slice(0, 64).text();
  const headerPos = head.indexOf('%PDF-');
  if (headerPos === -1 || headerPos > 16) {
    throw new Error('Isi file tidak valid. Pastikan file merupakan dokumen PDF asli (.pdf).');
  }
  return file;
}

export function AdminDashboard({
  activeTab,
  books,
  heroSlides,
  members,
  loans,
  reservations,
  activities,
  reports,
  reportSchedule,
  stats,
  sseConnected,
  connectedClients,
  isServerless = false,
  storageMode = 'local-fs',
  authToken,
  onCreateBook,
  onUpdateBook,
  onDeleteBook,
  onUploadBookPdf,
  onDeleteBookPdf,
  onUploadGalleryImage,
  onSaveGallerySlides,
  onResetGallerySlides,
  onCreateLoan,
  onApproveLoan,
  onRejectLoan,
  onReturnLoan,
  onExtendLoan,
  onPayFine,
  onRejectFineProof,
  onCancelReservation,
  onCreateMember,
  onUpdateMember,
  onDeleteMember,
  onToggleMemberStatus,
  onGenerateReport,
  onUpdateSchedule,
  onNavigateTab,
}: AdminDashboardProps) {
  const [bookSearch, setBookSearch] = useState('');
  const [bookCategoryFilter, setBookCategoryFilter] = useState<string>('all');
  const [bookStockFilter, setBookStockFilter] = useState<'all' | 'available' | 'low' | 'empty'>('all');
  const [bookModalOpen, setBookModalOpen] = useState(false);
  const [editingBook, setEditingBook] = useState<Book | null>(null);
  const [bookForm, setBookForm] = useState({
    title: '',
    author: '',
    isbn: '',
    publisher: '',
    year: 2025,
    category: 'Teknologi & Data' as BookCategory,
    shelfCode: 'RAK-C1',
    totalCopies: 3,
    coverUrl: '',
    synopsis: '',
    sampleExcerpt: '',
  });
  const [bookFormError, setBookFormError] = useState<string | null>(null);
  const [bookFormPdf, setBookFormPdf] = useState<File | null>(null);
  const [bookSubmitting, setBookSubmitting] = useState(false);

  const [coverModalOpen, setCoverModalOpen] = useState(false);
  const [coverBookId, setCoverBookId] = useState<string>(books[0]?.id ?? '');
  const [coverDraftUrl, setCoverDraftUrl] = useState('');
  const [coverError, setCoverError] = useState<string | null>(null);
  const [coverSaving, setCoverSaving] = useState(false);

  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [pdfBookId, setPdfBookId] = useState<string>(books[0]?.id ?? '');
  const [pdfDraftFile, setPdfDraftFile] = useState<File | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pdfSaving, setPdfSaving] = useState(false);
  const [previewPdfBookId, setPreviewPdfBookId] = useState<string | null>(null);

  const [loanFilter, setLoanFilter] = useState<
    'all' | 'pending_approval' | 'active' | 'overdue' | 'rejected' | 'returned'
  >('all');
  const [loanSearch, setLoanSearch] = useState('');
  const [loanModalOpen, setLoanModalOpen] = useState(false);
  const [newLoanForm, setNewLoanForm] = useState({
    bookId: books.find((b) => b.availableCopies > 0)?.id ?? '',
    memberId: members[0]?.id ?? '',
    durationDays: 7 as 7 | 14,
  });
  const [rejectLoanTarget, setRejectLoanTarget] = useState<Loan | null>(null);
  const [loanRejectReason, setLoanRejectReason] = useState('');
  const [loanRejectError, setLoanRejectError] = useState<string | null>(null);
  const [loanDecisionBusy, setLoanDecisionBusy] = useState(false);

  const [memberSearch, setMemberSearch] = useState('');
  const [memberStatusFilter, setMemberStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [memberModalOpen, setMemberModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const [memberForm, setMemberForm] = useState({
    name: '',
    email: '',
    department: '',
    memberCode: '',
    status: 'active' as 'active' | 'suspended',
  });
  const [deleteMemberTarget, setDeleteMemberTarget] = useState<Member | null>(null);
  const [deletingMemberBusy, setDeletingMemberBusy] = useState(false);
  const [reviewFineLoanId, setReviewFineLoanId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [fineReviewBusy, setFineReviewBusy] = useState(false);
  const [fineReviewError, setFineReviewError] = useState<string | null>(null);
  const [submittingActionId, setSubmittingActionId] = useState<string | null>(null);
  const [barcodeTargetBookId, setBarcodeTargetBookId] = useState<string | null>(null);

  const [selectedReportId, setSelectedReportId] = useState<string>(reports[0]?.id ?? '');
  const [scheduleDraft, setScheduleDraft] = useState({
    enabled: reportSchedule.enabled,
    frequency: reportSchedule.frequency,
    runHour: reportSchedule.runHour,
  });
  const [reportBusy, setReportBusy] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const [galleryDraft, setGalleryDraft] = useState<HeroSlide[]>(heroSlides);
  const [galleryDirty, setGalleryDirty] = useState(false);
  const [gallerySaving, setGallerySaving] = useState(false);
  const [galleryEditorTargetId, setGalleryEditorTargetId] = useState<string | null>(null);
  const [galleryIsAddingNew, setGalleryIsAddingNew] = useState(false);
  const [gallerySlideForm, setGallerySlideForm] = useState({
    imageUrl: '',
    caption: '',
    alt: '',
  });
  const [galleryUploadBusy, setGalleryUploadBusy] = useState(false);
  const [galleryModalError, setGalleryModalError] = useState<string | null>(null);

  useEffect(() => {
    if (!galleryDirty) {
      setGalleryDraft(heroSlides);
    }
  }, [heroSlides, galleryDirty]);

  const filteredBooks = useMemo(() => {
    const q = bookSearch.trim().toLowerCase();
    return books.filter((b) => {
      const matchesSearch =
        !q ||
        b.title.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q) ||
        b.isbn.toLowerCase().includes(q);
      const matchesCategory = bookCategoryFilter === 'all' || b.category === bookCategoryFilter;
      const matchesStock =
        bookStockFilter === 'all'
          ? true
          : bookStockFilter === 'available'
          ? b.availableCopies > 0
          : bookStockFilter === 'low'
          ? b.availableCopies > 0 && b.availableCopies <= 1
          : b.availableCopies === 0;
      return matchesSearch && matchesCategory && matchesStock;
    });
  }, [books, bookSearch, bookCategoryFilter, bookStockFilter]);

  const filteredLoans = useMemo(() => {
    const q = loanSearch.trim().toLowerCase();
    return loans.filter((l) => {
      const matchesFilter = loanFilter === 'all' || l.status === loanFilter;
      const matchesSearch =
        !q ||
        l.loanCode.toLowerCase().includes(q) ||
        l.bookTitle.toLowerCase().includes(q) ||
        l.memberName.toLowerCase().includes(q) ||
        l.memberCode.toLowerCase().includes(q);
      return matchesFilter && matchesSearch;
    });
  }, [loans, loanFilter, loanSearch]);

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return members.filter((m) => {
      const matchesStatus = memberStatusFilter === 'all' || m.status === memberStatusFilter;
      const matchesSearch =
        !q ||
        m.name.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.memberCode.toLowerCase().includes(q) ||
        m.department.toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [members, memberSearch, memberStatusFilter]);

  const activeReservations = useMemo(
    () => reservations.filter((r) => r.status === 'waiting' || r.status === 'ready'),
    [reservations]
  );

  const pendingFineProofLoans = useMemo(
    () =>
      loans.filter(
        (l) => l.fineAmount > 0 && !l.finePaid && l.finePaymentStatus === 'pending_verification'
      ),
    [loans]
  );

  const pendingApprovalLoans = useMemo(
    () => loans.filter((l) => l.status === 'pending_approval'),
    [loans]
  );

  const liveReviewFineLoan = useMemo(
    () => loans.find((l) => l.id === reviewFineLoanId) ?? null,
    [loans, reviewFineLoanId]
  );

  const previewPdfBook = useMemo(
    () => (previewPdfBookId ? books.find((b) => b.id === previewPdfBookId) ?? null : null),
    [books, previewPdfBookId]
  );

  const selectedReport =
    reports.find((r) => r.id === selectedReportId) ?? reports[0] ?? null;

  function openAddBookModal() {
    setEditingBook(null);
    setBookFormError(null);
    setBookFormPdf(null);
    setBookForm({
      title: '',
      author: '',
      isbn: `978-623-${Math.floor(100 + Math.random() * 899)}-${Math.floor(100 + Math.random() * 899)}-1`,
      publisher: 'Pustaka Cendekia',
      year: 2025,
      category: 'Teknologi & Data',
      shelfCode: 'RAK-C1',
      totalCopies: 3,
      coverUrl: '',
      synopsis: '',
      sampleExcerpt: '',
    });
    setBookModalOpen(true);
  }

  function openEditBookModal(book: Book) {
    setEditingBook(book);
    setBookFormError(null);
    setBookFormPdf(null);
    setBookForm({
      title: book.title,
      author: book.author,
      isbn: book.isbn,
      publisher: book.publisher,
      year: book.year,
      category: book.category,
      shelfCode: book.shelfCode,
      totalCopies: book.totalCopies,
      coverUrl: book.coverUrl,
      synopsis: book.synopsis,
      sampleExcerpt: book.sampleExcerpt ?? '',
    });
    setBookModalOpen(true);
  }

  async function handleBookFormCoverUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBookFormError(null);
    const lowerName = file.name.toLowerCase();
    const isImage =
      ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type) ||
      /\.(png|jpe?g|webp)$/.test(lowerName);
    if (!isImage) {
      setBookFormError('Harap pilih gambar berformat PNG, JPG, atau WEBP.');
      return;
    }
    try {
      const compressed = await compressCoverFileToDataUrl(file);
      setBookForm((prev) => ({ ...prev, coverUrl: compressed }));
    } catch (err) {
      setBookFormError(err instanceof Error ? err.message : 'Gagal memproses gambar cover.');
    }
  }

  async function handleBookFormPdfUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBookFormError(null);
    try {
      const validated = await validatePdfFile(file);
      setBookFormPdf(validated);
    } catch (err) {
      setBookFormError(err instanceof Error ? err.message : 'Gagal membaca file PDF.');
    }
  }

  function openCoverMenuModal(targetBook?: Book) {
    const chosen = targetBook ?? books[0] ?? null;
    if (!chosen) return;
    setCoverBookId(chosen.id);
    setCoverDraftUrl(chosen.coverUrl);
    setCoverError(null);
    setCoverModalOpen(true);
  }

  function openPdfMenuModal(targetBook?: Book) {
    const chosen = targetBook ?? books[0] ?? null;
    if (!chosen) return;
    setPdfBookId(chosen.id);
    setPdfDraftFile(null);
    setPdfError(null);
    setPdfModalOpen(true);
  }

  function handlePdfBookChange(nextBookId: string) {
    setPdfBookId(nextBookId);
    setPdfDraftFile(null);
    setPdfError(null);
  }

  async function handlePdfModalFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPdfError(null);
    try {
      const validated = await validatePdfFile(file);
      setPdfDraftFile(validated);
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'Gagal membaca file PDF.');
    }
  }

  async function handleSavePdfMenu(e: React.FormEvent) {
    e.preventDefault();
    if (!pdfBookId || !pdfDraftFile) {
      setPdfError('Pilih file PDF (.pdf) terlebih dahulu.');
      return;
    }
    setPdfSaving(true);
    setPdfError(null);
    try {
      await onUploadBookPdf(pdfBookId, pdfDraftFile);
      setPdfDraftFile(null);
      setPdfModalOpen(false);
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'Gagal menyimpan file PDF buku.');
    } finally {
      setPdfSaving(false);
    }
  }

  async function handleRemovePdfForBook(bookId: string) {
    setPdfSaving(true);
    setPdfError(null);
    try {
      await onDeleteBookPdf(bookId);
      setPdfDraftFile(null);
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'Gagal menghapus file PDF buku.');
    } finally {
      setPdfSaving(false);
    }
  }

  function handleCoverBookChange(nextBookId: string) {
    setCoverBookId(nextBookId);
    const chosen = books.find((b) => b.id === nextBookId);
    setCoverDraftUrl(chosen?.coverUrl ?? '');
    setCoverError(null);
  }

  async function handleCoverModalFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCoverError(null);
    const lowerName = file.name.toLowerCase();
    const isImage =
      ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type) ||
      /\.(png|jpe?g|webp)$/.test(lowerName);
    if (!isImage) {
      setCoverError('Harap pilih gambar berformat PNG, JPG, atau WEBP.');
      return;
    }
    try {
      const compressed = await compressCoverFileToDataUrl(file);
      setCoverDraftUrl(compressed);
    } catch (err) {
      setCoverError(err instanceof Error ? err.message : 'Gagal memproses gambar cover.');
    }
  }

  async function handleSaveCoverMenu(e: React.FormEvent) {
    e.preventDefault();
    if (!coverBookId) return;
    const trimmed = coverDraftUrl.trim();
    if (!isSafeBookCoverInput(trimmed)) {
      setCoverError('URL atau format gambar cover tidak valid. Gunakan PNG/JPG/WEBP atau URL https://.');
      return;
    }
    setCoverSaving(true);
    setCoverError(null);
    try {
      await onUpdateBook(coverBookId, { coverUrl: trimmed });
      setCoverModalOpen(false);
    } catch (err) {
      setCoverError(err instanceof Error ? err.message : 'Gagal menyimpan cover buku.');
    } finally {
      setCoverSaving(false);
    }
  }

  async function handleSaveBook(e: React.FormEvent) {
    e.preventDefault();
    if (!isSafeBookCoverInput(bookForm.coverUrl)) {
      setBookFormError('URL atau format gambar cover tidak valid. Gunakan PNG/JPG/WEBP atau URL https://.');
      return;
    }
    setBookSubmitting(true);
    setBookFormError(null);
    try {
      const payload = {
        ...bookForm,
        coverUrl: bookForm.coverUrl.trim(),
      };
      if (editingBook) {
        await onUpdateBook(editingBook.id, payload);
        if (bookFormPdf) {
          await onUploadBookPdf(editingBook.id, bookFormPdf);
        }
      } else {
        const created = await onCreateBook({
          ...payload,
          coverUrl: payload.coverUrl || undefined,
        });
        if (bookFormPdf && created?.id) {
          await onUploadBookPdf(created.id, bookFormPdf);
        }
      }
      setBookFormPdf(null);
      setBookModalOpen(false);
    } catch (err) {
      setBookFormError(err instanceof Error ? err.message : 'Gagal menyimpan koleksi buku.');
    } finally {
      setBookSubmitting(false);
    }
  }

  async function handleSaveLoan(e: React.FormEvent) {
    e.preventDefault();
    if (!newLoanForm.bookId || !newLoanForm.memberId) return;
    setSubmittingActionId('create-loan');
    try {
      await onCreateLoan(newLoanForm);
      setLoanModalOpen(false);
    } finally {
      setSubmittingActionId(null);
    }
  }

  function openAddMemberModal() {
    setEditingMember(null);
    setMemberForm({
      name: '',
      email: '',
      department: '',
      memberCode: '',
      status: 'active',
    });
    setMemberModalOpen(true);
  }

  function openEditMemberModal(member: Member) {
    setEditingMember(member);
    setMemberForm({
      name: member.name,
      email: member.email,
      department: member.department,
      memberCode: member.memberCode,
      status: member.status,
    });
    setMemberModalOpen(true);
  }

  function openBarcodeForBook(bookId: string) {
    setBarcodeTargetBookId(bookId);
    onNavigateTab('barcodes');
  }

  async function handleSaveMember(e: React.FormEvent) {
    e.preventDefault();
    setSubmittingActionId('save-member');
    try {
      if (editingMember) {
        await onUpdateMember(editingMember.id, {
          name: memberForm.name,
          email: memberForm.email,
          department: memberForm.department,
          status: memberForm.status,
        });
      } else {
        await onCreateMember({
          name: memberForm.name,
          email: memberForm.email,
          department: memberForm.department,
          memberCode: memberForm.memberCode || undefined,
          status: memberForm.status,
        });
      }
      setMemberForm({
        name: '',
        email: '',
        department: '',
        memberCode: '',
        status: 'active',
      });
      setEditingMember(null);
      setMemberModalOpen(false);
    } finally {
      setSubmittingActionId(null);
    }
  }

  async function handleConfirmDeleteMember() {
    if (!deleteMemberTarget) return;
    setDeletingMemberBusy(true);
    try {
      await onDeleteMember(deleteMemberTarget.id);
      setDeleteMemberTarget(null);
    } catch {
      // Error toast is handled by parent App.tsx
    } finally {
      setDeletingMemberBusy(false);
    }
  }

  const deleteMemberConfirmModal = deleteMemberTarget ? (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-member-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 dark:bg-black/75 backdrop-blur-xs p-4"
      onClick={() => {
        if (!deletingMemberBusy) setDeleteMemberTarget(null);
      }}
    >
      <div
        className="bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-2xl w-full max-w-md shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between px-6 pt-5 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200/80 dark:border-red-900/70 flex items-center justify-center text-red-600 dark:text-red-400 shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="delete-member-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100"
              >
                Konfirmasi Hapus Anggota
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Tindakan ini bersifat permanen
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={deletingMemberBusy}
            onClick={() => setDeleteMemberTarget(null)}
            aria-label="Tutup konfirmasi"
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Apakah Anda yakin ingin menghapus anggota berikut dari direktori{' '}
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              Kazyfi Library
            </span>
            ?
          </p>

          <div className="p-3.5 rounded-xl bg-[#F6F7FA] dark:bg-[#0B0F17] border border-slate-200/90 dark:border-slate-800 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {deleteMemberTarget.name}
              </span>
              <span className="text-xs font-mono tabular-nums font-medium text-[#1A2B5E] dark:text-indigo-400">
                {deleteMemberTarget.memberCode}
              </span>
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {deleteMemberTarget.email} · {deleteMemberTarget.department}
            </div>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            Data keanggotaan dan daftar bacaan tersimpan milik anggota ini akan dihapus permanen. Riwayat transaksi terdahulu tetap tercatat untuk keperluan audit.
          </p>
        </div>

        <div className="flex items-center justify-end gap-2.5 px-6 py-4 bg-[#F6F7FA]/80 dark:bg-[#0B0F17]/60 border-t border-slate-200/80 dark:border-slate-800">
          <button
            type="button"
            disabled={deletingMemberBusy}
            onClick={() => setDeleteMemberTarget(null)}
            className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={deletingMemberBusy}
            onClick={handleConfirmDeleteMember}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-500 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="w-4 h-4" />
            <span>{deletingMemberBusy ? 'Menghapus...' : 'Ya, Hapus Anggota'}</span>
          </button>
        </div>
      </div>
    </div>
  ) : null;

  function openFineReviewModal(loan: Loan) {
    setReviewFineLoanId(loan.id);
    setRejectReason('');
    setFineReviewError(null);
  }

  async function handleVerifyFineFromModal() {
    if (!liveReviewFineLoan) return;
    setFineReviewBusy(true);
    setFineReviewError(null);
    try {
      await onPayFine(liveReviewFineLoan.id);
      setReviewFineLoanId(null);
    } catch (err) {
      setFineReviewError(
        err instanceof Error ? err.message : 'Gagal memverifikasi pembayaran denda.'
      );
    } finally {
      setFineReviewBusy(false);
    }
  }

  async function handleRejectFineFromModal() {
    if (!liveReviewFineLoan) return;
    const reason = rejectReason.trim();
    if (reason.length < 4) {
      setFineReviewError('Tuliskan alasan penolakan minimal 4 karakter agar anggota dapat memperbaiki bukti.');
      return;
    }
    setFineReviewBusy(true);
    setFineReviewError(null);
    try {
      await onRejectFineProof(liveReviewFineLoan.id, reason);
      setReviewFineLoanId(null);
    } catch (err) {
      setFineReviewError(
        err instanceof Error ? err.message : 'Gagal menolak bukti pembayaran.'
      );
    } finally {
      setFineReviewBusy(false);
    }
  }

  const safeProofImageUrl =
    liveReviewFineLoan?.finePaymentProof?.proofImageDataUrl &&
    /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(
      liveReviewFineLoan.finePaymentProof.proofImageDataUrl
    )
      ? liveReviewFineLoan.finePaymentProof.proofImageDataUrl
      : '';

  const fineReviewModal = liveReviewFineLoan ? (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="fine-review-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 dark:bg-black/80 backdrop-blur-xs p-4 overflow-y-auto"
      onClick={() => {
        if (!fineReviewBusy) setReviewFineLoanId(null);
      }}
    >
      <div
        className="bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-2xl w-full max-w-2xl shadow-xl overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/80 dark:border-indigo-800 flex items-center justify-center text-[#1A2B5E] dark:text-indigo-400 shrink-0">
              <Receipt className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="fine-review-title"
                className="text-base font-bold text-slate-950 dark:text-slate-50"
              >
                Verifikasi Bukti Pembayaran Denda
              </h2>
              <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                {liveReviewFineLoan.loanCode} · {liveReviewFineLoan.memberName} ({liveReviewFineLoan.memberCode})
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={fineReviewBusy}
            onClick={() => setReviewFineLoanId(null)}
            aria-label="Tutup modal verifikasi"
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md cursor-pointer disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* Loan & Fine Summary */}
          <div className="p-4 rounded-xl bg-[#F6F7FA] dark:bg-[#0B0F17] border border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs text-slate-500 dark:text-slate-400">Buku Terkait</div>
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {liveReviewFineLoan.bookTitle}
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs text-slate-500 dark:text-slate-400">Nominal Denda</div>
              <div className="text-lg font-bold font-mono tabular-nums text-red-600 dark:text-red-400">
                {formatRupiah(liveReviewFineLoan.fineAmount)}
              </div>
            </div>
          </div>

          {liveReviewFineLoan.finePaymentProof ? (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
              <div className="md:col-span-6 space-y-3 text-xs">
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5 bg-white dark:bg-[#0B0F17]/60">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Status</span>
                    {liveReviewFineLoan.finePaid ? (
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        Terverifikasi Lunas
                      </span>
                    ) : liveReviewFineLoan.finePaymentStatus === 'pending_verification' ? (
                      <span className="font-semibold text-amber-700 dark:text-amber-400">
                        Menunggu Verifikasi
                      </span>
                    ) : (
                      <span className="font-semibold text-red-600 dark:text-red-400">
                        Bukti Ditolak
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Metode</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {liveReviewFineLoan.finePaymentProof.method === 'qris'
                        ? 'QRIS Instan'
                        : 'Transfer Rekening'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Tujuan</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200 text-right">
                      {liveReviewFineLoan.finePaymentProof.channelLabel}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">No. Referensi</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {liveReviewFineLoan.finePaymentProof.referenceCode}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Pengirim</span>
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {liveReviewFineLoan.finePaymentProof.payerName}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Diunggah</span>
                    <span className="font-mono text-slate-600 dark:text-slate-300">
                      {formatDateTimeId(liveReviewFineLoan.finePaymentProof.submittedAt)}
                    </span>
                  </div>
                  {liveReviewFineLoan.finePaymentProof.notes && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                      <span className="text-slate-500 dark:text-slate-400 block mb-1">
                        Catatan Anggota
                      </span>
                      <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                        {liveReviewFineLoan.finePaymentProof.notes}
                      </p>
                    </div>
                  )}
                  {liveReviewFineLoan.finePaymentProof.rejectionReason && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                      <span className="text-red-600 dark:text-red-400 font-medium block mb-0.5">
                        Alasan Penolakan Sebelumnya
                      </span>
                      <p className="text-red-700 dark:text-red-300">
                        {liveReviewFineLoan.finePaymentProof.rejectionReason}
                      </p>
                    </div>
                  )}
                </div>

                {!liveReviewFineLoan.finePaid && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Alasan Penolakan (isi jika bukti ditolak)
                    </label>
                    <input
                      type="text"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="Contoh: Nominal transfer kurang atau resi buram"
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                    />
                  </div>
                )}
              </div>

              <div className="md:col-span-6">
                <div className="text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Lampiran Bukti Bayar ({liveReviewFineLoan.finePaymentProof.proofFileName})
                </div>
                {safeProofImageUrl ? (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0B0F17] p-2 flex items-center justify-center">
                    <img
                      src={safeProofImageUrl}
                      alt={`Bukti pembayaran ${liveReviewFineLoan.loanCode}`}
                      className="max-h-72 w-auto rounded-lg object-contain"
                    />
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-6 text-center text-xs text-slate-500">
                    Gambar bukti tidak tersedia.
                  </div>
                )}
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Anggota belum mengunggah bukti pembayaran elektronik untuk pinjaman ini.
            </p>
          )}

          {fineReviewError && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {fineReviewError}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5 px-6 py-4 bg-[#F6F7FA]/80 dark:bg-[#0B0F17]/60 border-t border-slate-200/80 dark:border-slate-800">
          <button
            type="button"
            disabled={fineReviewBusy}
            onClick={() => setReviewFineLoanId(null)}
            className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 rounded-lg cursor-pointer disabled:opacity-50"
          >
            Tutup
          </button>
          {!liveReviewFineLoan.finePaid && liveReviewFineLoan.finePaymentProof && (
            <button
              type="button"
              disabled={fineReviewBusy}
              onClick={handleRejectFineFromModal}
              className="px-4 py-2 text-sm font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 hover:bg-red-100 dark:hover:bg-red-900/50 rounded-lg cursor-pointer disabled:opacity-50"
            >
              {fineReviewBusy ? 'Memproses...' : 'Tolak Bukti'}
            </button>
          )}
          {!liveReviewFineLoan.finePaid && (
            <button
              type="button"
              disabled={fineReviewBusy}
              onClick={handleVerifyFineFromModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{fineReviewBusy ? 'Memproses...' : 'Konfirmasi Lunas'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  ) : null;

  async function handleDownloadCsv(report: AutomatedReport) {
    setDownloadingId(report.id);
    try {
      const response = await fetch(`/api/reports/${report.id}/csv`, {
        headers: {
          Authorization: `Bearer ${authToken}`,
        },
      });
      if (!response.ok) return;
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${report.reportCode}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setDownloadingId(null);
    }
  }

  // =========================================================================
  // TAB 1: OVERVIEW & REAL-TIME STATISTICS
  // =========================================================================
  if (activeTab === 'overview') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200/90 dark:border-slate-800">
          <div>
            <h1 className="text-2xl font-bold tracking-[-0.02em] text-slate-950 dark:text-slate-50">
              Ringkasan & Pemantauan Real-Time
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Pantau sirkulasi buku, antrean reservasi, keterlambatan, dan transaksi secara langsung.
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
            <div className="flex items-center gap-1.5">
              <Radio
                className={`w-3.5 h-3.5 ${
                  sseConnected ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                }`}
              />
              <span className="font-medium text-slate-800 dark:text-slate-200">
                {sseConnected ? 'Aliran Real-Time Terhubung' : 'Menghubungkan ulang...'}
              </span>
            </div>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
              ·
            </span>
            <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {connectedClients} sesi aktif
            </span>
          </div>
        </div>

        {/* 4-Column KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <HoverPop
            className="h-full"
            placement="top"
            widthClass="w-64"
            content={
              <div className="space-y-1">
                <div className="text-xs font-bold text-[#1A2B5E] dark:text-indigo-300">
                  Ringkasan Inventaris Koleksi
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  Tersedia {stats.availableCopies} salinan siap pinjam dari total {stats.totalCopies} eksemplar across {CATEGORIES.length} kategori.
                </p>
              </div>
            }
          >
            <div className="h-full bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 hover:border-[#1A2B5E] dark:hover:border-indigo-500 rounded-xl p-5 hover-pop cursor-default">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Total Koleksi Pustaka
              </p>
              <p className="text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">
                {stats.totalTitles}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 font-mono tabular-nums">
                {stats.availableCopies} dari {stats.totalCopies} eksemplar tersedia
              </p>
            </div>
          </HoverPop>

          <HoverPop
            className="h-full"
            placement="top"
            widthClass="w-64"
            content={
              <div className="space-y-1">
                <div className="text-xs font-bold text-[#1A2B5E] dark:text-indigo-300">
                  Sirkulasi & Antrean Berjalan
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  Tingkat pemanfaatan koleksi {stats.utilizationRate}% dengan {stats.waitingReservationsCount} reservasi menunggu giliran.
                </p>
              </div>
            }
          >
            <div className="h-full bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 hover:border-[#1A2B5E] dark:hover:border-indigo-500 rounded-xl p-5 hover-pop cursor-default">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Peminjaman & Antrean Aktif
              </p>
              <p className="text-3xl font-bold font-mono tabular-nums text-[#1A2B5E] dark:text-indigo-400 mt-2">
                {stats.activeLoansCount}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 font-mono tabular-nums">
                Utilisasi {stats.utilizationRate}% · {stats.waitingReservationsCount} antrean reservasi
              </p>
            </div>
          </HoverPop>

          <HoverPop
            className="h-full"
            placement="top"
            widthClass="w-64"
            content={
              <div className="space-y-1">
                <div className="text-xs font-bold text-[#1A2B5E] dark:text-indigo-300">
                  Pemantauan Denda Keterlambatan
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  {pendingFineProofLoans.length > 0
                    ? `${pendingFineProofLoans.length} bukti transfer/QRIS menunggu verifikasi Admin.`
                    : `Tarif keterlambatan Rp 2.000/hari. Total tagihan aktif ${formatRupiah(stats.totalOutstandingFines)}.`}
                </p>
              </div>
            }
          >
            <div className="h-full bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 hover:border-[#1A2B5E] dark:hover:border-indigo-500 rounded-xl p-5 hover-pop cursor-default">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Keterlambatan & Denda
              </p>
              <p
                className={`text-3xl font-bold font-mono tabular-nums mt-2 ${
                  stats.overdueLoansCount > 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {stats.overdueLoansCount}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 font-mono tabular-nums">
                Denda belum lunas {formatRupiah(stats.totalOutstandingFines)}
              </p>
            </div>
          </HoverPop>

          <HoverPop
            className="h-full"
            placement="top"
            widthClass="w-64"
            content={
              <div className="space-y-1">
                <div className="text-xs font-bold text-[#1A2B5E] dark:text-indigo-300">
                  Kepatuhan Pengembalian Anggota
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  {stats.onTimeReturnRate}% transaksi dikembalikan sebelum jatuh tempo oleh {stats.activeMembersCount} anggota aktif.
                </p>
              </div>
            }
          >
            <div className="h-full bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 hover:border-[#1A2B5E] dark:hover:border-indigo-500 rounded-xl p-5 hover-pop cursor-default">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Ketepatan Pengembalian
              </p>
              <p className="text-3xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-2">
                {stats.onTimeReturnRate}%
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 font-mono tabular-nums">
                {stats.returnedLoansCount} selesai · {stats.activeMembersCount} anggota aktif
              </p>
            </div>
          </HoverPop>
        </div>

        {/* 2-Column Split: Circulation Chart + Real-Time Activity Stream */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-7 bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
            <CirculationChart data={stats.dailyTrend} />
            <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-3 gap-4 text-xs">
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">Rata-rata Harian</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 text-sm">
                  {(stats.dailyTrend.reduce((s, d) => s + d.borrowed, 0) / 7).toFixed(1)} pinjam/hari
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">Total Peminjaman (7H)</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 text-sm">
                  {stats.dailyTrend.reduce((s, d) => s + d.borrowed, 0)} buku
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">Total Pengembalian (7H)</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 text-sm">
                  {stats.dailyTrend.reduce((s, d) => s + d.returned, 0)} buku
                </span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-xl p-5 flex flex-col">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Aktivitas Transaksi Real-Time
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Log perubahan sirkulasi, reservasi, ulasan, dan katalog
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {activities.length} entri
              </span>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 overflow-y-auto max-h-72 pr-1">
              {activities.slice(0, 10).map((act) => (
                <div key={act.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 leading-snug">
                      {act.summary}
                    </p>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
                      {formatRelativeTimeId(act.timestamp)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {act.actorName} · {act.detail}
                  </p>
                </div>
              ))}
              {activities.length === 0 && (
                <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
                  Belum ada aktivitas transaksi tercatat.
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Top Popular Books & Category Distribution */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-xl p-5">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-4">
              Judul Paling Sering Dipinjam
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="pb-2.5 pr-4">Judul & Penulis</th>
                    <th className="pb-2.5 pr-4">Kategori</th>
                    <th className="pb-2.5 pr-4 text-right">Stok</th>
                    <th className="pb-2.5 text-right">Total Pinjam</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {stats.topBooks.map((item) => (
                    <tr
                      key={item.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <td className="py-2.5 pr-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {item.title}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {item.author}
                        </div>
                      </td>
                      <td className="py-2.5 pr-4 text-xs text-slate-600 dark:text-slate-300">
                        {item.category}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300">
                        {item.availableCopies}/{item.totalCopies}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {item.borrowCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-5 bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-xl p-5">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-4">
              Distribusi Peminjaman per Kategori
            </h3>
            <div className="space-y-4">
              {stats.categoryDistribution.map((cat) => {
                const maxBorrow = Math.max(
                  1,
                  ...stats.categoryDistribution.map((c) => c.borrowedCount)
                );
                const pct = Math.round((cat.borrowedCount / maxBorrow) * 100);
                return (
                  <div key={cat.category}>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {cat.category}
                      </span>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {cat.titles} judul · {cat.borrowedCount} kali dipinjam
                      </span>
                    </div>
                    <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden">
                      <div
                        style={{ width: `${pct}%` }}
                        className="h-full bg-[#1A2B5E] dark:bg-indigo-500 transition-all duration-300"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // TAB 2: COLLECTION MANAGEMENT (CRUD)
  // =========================================================================
  if (activeTab === 'collections') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200/90 dark:border-slate-800">
          <div>
            <h1 className="text-2xl font-bold tracking-[-0.02em] text-slate-950 dark:text-slate-50">
              Manajemen Koleksi Buku
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Kelola katalog pustaka, stok eksemplar, kode rak, dan cuplikan bacaan digital.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => openCoverMenuModal()}
              disabled={books.length === 0}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#111723] border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <ImagePlus className="w-4 h-4 text-[#1A2B5E] dark:text-indigo-400" />
              <span>Tambah Cover Buku</span>
            </button>
            <button
              type="button"
              onClick={() => openPdfMenuModal()}
              disabled={books.length === 0}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#111723] border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <FileUp className="w-4 h-4 text-[#1A2B5E] dark:text-indigo-400" />
              <span>Tambah PDF</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setBarcodeTargetBookId(books[0]?.id ?? null);
                onNavigateTab('barcodes');
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#111723] border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ScanBarcode className="w-4 h-4 text-[#1A2B5E] dark:text-indigo-400" />
              <span>Plugin Barcode</span>
            </button>
            <button
              type="button"
              onClick={openAddBookModal}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1A2B5E] hover:bg-[#132047] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <BookPlus className="w-4 h-4" />
              <span>Tambah Koleksi</span>
            </button>
          </div>
        </div>

        {isServerless && storageMode === 'ephemeral-tmp' && (
          <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/90 dark:bg-amber-950/30 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-900 dark:text-amber-200 space-y-1">
              <div className="font-semibold">
                Penyimpanan Cloud Vercel Belum Terhubung (Mode Sementara /tmp)
              </div>
              <p className="leading-relaxed text-amber-800 dark:text-amber-300/90">
                Perubahan yang di-push lewat GitHub otomatis terbaca di Vercel, tetapi edit yang dilakukan langsung di domain Vercel saat ini hanya tersimpan sementara di kontainer aktif. Hubungkan{' '}
                <span className="font-mono font-semibold">Vercel Blob</span> (<span className="font-mono">BLOB_READ_WRITE_TOKEN</span>) atau{' '}
                <span className="font-mono font-semibold">Upstash Redis / Vercel KV</span> (<span className="font-mono">KV_REST_API_URL</span> &amp;{' '}
                <span className="font-mono">KV_REST_API_TOKEN</span>) di dashboard Storage Vercel agar edit langsung dari domain Vercel tersimpan permanen dan real-time.
              </p>
            </div>
          </div>
        )}

        {/* Search & Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-64 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={bookSearch}
              onChange={(e) => setBookSearch(e.target.value)}
              placeholder="Cari judul, penulis, atau ISBN..."
              className="w-full pl-9 pr-4 py-2 text-sm bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-900/15 focus:border-[#1A2B5E] dark:focus:border-indigo-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              value={bookCategoryFilter}
              onChange={(e) => setBookCategoryFilter(e.target.value)}
              className="px-3 py-2 text-sm bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-xl text-slate-700 dark:text-slate-200 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
            >
              <option value="all">Semua Kategori ({CATEGORIES.length})</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg border border-slate-200/60 dark:border-slate-800">
              {(
                [
                  ['all', 'Semua'],
                  ['available', 'Tersedia'],
                  ['low', 'Menipis'],
                  ['empty', 'Habis'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setBookStockFilter(key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    bookStockFilter === key
                      ? 'bg-white dark:bg-[#1B2436] text-indigo-950 dark:text-white shadow-xs font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Collection Table */}
        <div className="bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-[#F6F7FA]/90 dark:bg-[#0B0F17]/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Buku & Penulis</th>
                  <th className="py-3 px-4">ISBN</th>
                  <th className="py-3 px-4">Kategori & Rak</th>
                  <th className="py-3 px-4 text-right">Ulasan</th>
                  <th className="py-3 px-4 text-right">Tersedia / Total</th>
                  <th className="py-3 px-4 text-right">Dipinjam</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {filteredBooks.map((book) => (
                  <tr
                    key={book.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3 px-4">
                      <HoverPop
                        placement="right"
                        widthClass="w-72"
                        content={
                          <div className="space-y-1.5">
                            <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                              {book.category} · {book.shelfCode}
                            </div>
                            <div className="text-xs font-bold text-slate-950 dark:text-slate-50">
                              {book.title}
                            </div>
                            <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-3">
                              {book.synopsis}
                            </p>
                          </div>
                        }
                      >
                        <div className="flex items-center gap-3">
                          <BookCover
                            src={book.coverUrl}
                            title={book.title}
                            className="w-10 h-14 rounded-sm shrink-0 border border-slate-200 dark:border-slate-700"
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-xs">
                              {book.title}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                              {book.author} · {book.publisher}, {book.year}
                            </div>
                          </div>
                        </div>
                      </HoverPop>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      <div>{book.isbn}</div>
                      <div className="mt-1">
                        {book.hasPdf ? (
                          <button
                            type="button"
                            onClick={() => setPreviewPdfBookId(book.id)}
                            className="inline-flex items-center gap-1 text-[11px] font-sans font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                          >
                            <FileCheck2 className="w-3 h-3 shrink-0" />
                            <span>PDF Tersedia ({formatPdfSize(book.pdfFileSize)})</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openPdfMenuModal(book)}
                            className="inline-flex items-center gap-1 text-[11px] font-sans text-slate-400 dark:text-slate-500 hover:text-[#1A2B5E] dark:hover:text-indigo-400 cursor-pointer"
                          >
                            <FileText className="w-3 h-3 shrink-0" />
                            <span>Belum ada PDF</span>
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        {book.category}
                      </div>
                      <div className="font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                        {book.shelfCode}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {book.ratingCount ? (
                        <span className="inline-flex items-center gap-1">
                          <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                          {book.ratingAvg} ({book.ratingCount})
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      <span
                        className={`font-semibold ${
                          book.availableCopies === 0
                            ? 'text-red-600 dark:text-red-400'
                            : book.availableCopies === 1
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {book.availableCopies}
                      </span>
                      <span className="text-slate-400"> / {book.totalCopies}</span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {book.borrowCount}x
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <HoverPop
                          as="span"
                          className="inline-flex"
                          placement="top"
                          widthClass="w-48"
                          content={
                            <div className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
                              Tambah / Kelola File PDF
                            </div>
                          }
                        >
                          <button
                            type="button"
                            onClick={() => openPdfMenuModal(book)}
                            aria-label={`Kelola PDF ${book.title}`}
                            className={`p-2 rounded-md transition-colors cursor-pointer hover-pop-subtle ${
                              book.hasPdf
                                ? 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50'
                                : 'text-slate-500 dark:text-slate-400 hover:text-[#1A2B5E] dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50'
                            }`}
                          >
                            <FileUp className="w-4 h-4" />
                          </button>
                        </HoverPop>
                        <HoverPop
                          as="span"
                          className="inline-flex"
                          placement="top"
                          widthClass="w-48"
                          content={
                            <div className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
                              Tambah / Ubah Cover Buku
                            </div>
                          }
                        >
                          <button
                            type="button"
                            onClick={() => openCoverMenuModal(book)}
                            aria-label={`Ubah cover ${book.title}`}
                            className="p-2 text-slate-500 dark:text-slate-400 hover:text-[#1A2B5E] dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 rounded-md transition-colors cursor-pointer hover-pop-subtle"
                          >
                            <ImagePlus className="w-4 h-4" />
                          </button>
                        </HoverPop>
                        <HoverPop
                          as="span"
                          className="inline-flex"
                          placement="top"
                          widthClass="w-48"
                          content={
                            <div className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
                              Buat & Cetak Barcode Buku
                            </div>
                          }
                        >
                          <button
                            type="button"
                            onClick={() => openBarcodeForBook(book.id)}
                            aria-label={`Buat barcode ${book.title}`}
                            className="p-2 text-slate-500 dark:text-slate-400 hover:text-[#1A2B5E] dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 rounded-md transition-colors cursor-pointer hover-pop-subtle"
                          >
                            <ScanBarcode className="w-4 h-4" />
                          </button>
                        </HoverPop>
                        <HoverPop
                          as="span"
                          className="inline-flex"
                          placement="top"
                          widthClass="w-44"
                          content={
                            <div className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
                              Edit Metadata Koleksi
                            </div>
                          }
                        >
                          <button
                            type="button"
                            onClick={() => openEditBookModal(book)}
                            aria-label={`Edit ${book.title}`}
                            className="p-2 text-slate-500 dark:text-slate-400 hover:text-[#1A2B5E] dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 rounded-md transition-colors cursor-pointer hover-pop-subtle"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                        </HoverPop>
                        <HoverPop
                          as="span"
                          className="inline-flex"
                          placement="top"
                          widthClass="w-44"
                          content={
                            <div className="text-[11px] font-medium text-red-700 dark:text-red-300">
                              Hapus Buku dari Katalog
                            </div>
                          }
                        >
                          <button
                            type="button"
                            onClick={() => onDeleteBook(book.id)}
                            aria-label={`Hapus ${book.title}`}
                            className="p-2 text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-md transition-colors cursor-pointer hover-pop-subtle"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </HoverPop>
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredBooks.length === 0 && (
                  <tr>
                    <td
                      colSpan={7}
                      className="py-12 text-center text-sm text-slate-500 dark:text-slate-400"
                    >
                      Tidak ada koleksi buku yang sesuai dengan filter pencarian.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Add/Edit Book Modal */}
        {bookModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 dark:bg-black/75 backdrop-blur-xs p-4">
            <div className="bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-2xl w-full max-w-xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  {editingBook ? 'Edit Koleksi Buku' : 'Tambah Koleksi Buku Baru'}
                </h2>
                <button
                  type="button"
                  onClick={() => setBookModalOpen(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleSaveBook} className="p-6 space-y-4 overflow-y-auto">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Judul Buku
                    </label>
                    <input
                      required
                      type="text"
                      value={bookForm.title}
                      onChange={(e) => setBookForm({ ...bookForm, title: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Penulis
                    </label>
                    <input
                      required
                      type="text"
                      value={bookForm.author}
                      onChange={(e) => setBookForm({ ...bookForm, author: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      ISBN
                    </label>
                    <input
                      required
                      type="text"
                      value={bookForm.isbn}
                      onChange={(e) => setBookForm({ ...bookForm, isbn: e.target.value })}
                      className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Kategori
                    </label>
                    <select
                      value={bookForm.category}
                      onChange={(e) =>
                        setBookForm({ ...bookForm, category: e.target.value as BookCategory })
                      }
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Penerbit
                    </label>
                    <input
                      type="text"
                      value={bookForm.publisher}
                      onChange={(e) => setBookForm({ ...bookForm, publisher: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-3 sm:col-span-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Tahun Terbit
                      </label>
                      <input
                        type="number"
                        min={1900}
                        max={2030}
                        value={bookForm.year}
                        onChange={(e) =>
                          setBookForm({ ...bookForm, year: Number(e.target.value) })
                        }
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Kode Rak
                      </label>
                      <input
                        type="text"
                        value={bookForm.shelfCode}
                        onChange={(e) =>
                          setBookForm({ ...bookForm, shelfCode: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Total Salinan
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={bookForm.totalCopies}
                        onChange={(e) =>
                          setBookForm({ ...bookForm, totalCopies: Number(e.target.value) })
                        }
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                      />
                    </div>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Cover Buku (Unggah Gambar, Pilih Template, atau URL)
                    </label>
                    <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F6F7FA]/80 dark:bg-[#0B0F17] space-y-3">
                      <div className="flex items-start gap-3">
                        <BookCover
                          src={bookForm.coverUrl}
                          title={bookForm.title || 'Pratinjau Cover'}
                          className="w-16 h-24 rounded-md shrink-0 border border-slate-200 dark:border-slate-700 shadow-xs"
                        />
                        <div className="flex-1 min-w-0 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1A2B5E] hover:bg-[#132047] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg cursor-pointer">
                              <ImagePlus className="w-3.5 h-3.5" />
                              <span>Unggah Gambar Cover</span>
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                onChange={handleBookFormCoverUpload}
                                className="sr-only"
                              />
                            </label>
                            {bookForm.coverUrl && (
                              <button
                                type="button"
                                onClick={() => setBookForm({ ...bookForm, coverUrl: '' })}
                                className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer"
                              >
                                Pakai Default Kategori
                              </button>
                            )}
                          </div>
                          <input
                            type="text"
                            value={bookForm.coverUrl.startsWith('data:') ? '' : bookForm.coverUrl}
                            onChange={(e) =>
                              setBookForm({ ...bookForm, coverUrl: e.target.value })
                            }
                            placeholder={
                              bookForm.coverUrl.startsWith('data:')
                                ? 'Gambar custom telah diunggah (siap disimpan)'
                                : 'Atau tempel URL gambar cover (https://...)'
                            }
                            className="w-full px-3 py-1.5 text-xs bg-white dark:bg-[#111723] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                          />
                        </div>
                      </div>
                      <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
                          Template:
                        </span>
                        {COVER_PRESETS.map((preset) => (
                          <button
                            key={preset.url}
                            type="button"
                            onClick={() => setBookForm({ ...bookForm, coverUrl: preset.url })}
                            title={preset.label}
                            className={`p-0.5 rounded border transition-all shrink-0 cursor-pointer ${
                              bookForm.coverUrl === preset.url
                                ? 'border-[#1A2B5E] ring-2 ring-[#1A2B5E]/30 dark:border-indigo-400'
                                : 'border-slate-200 dark:border-slate-700 opacity-80 hover:opacity-100'
                            }`}
                          >
                            <img
                              src={preset.url}
                              alt={preset.label}
                              className="w-7 h-10 object-cover rounded-xs"
                            />
                          </button>
                        ))}
                      </div>
                      {bookFormError && (
                        <p className="text-xs text-red-600 dark:text-red-400">{bookFormError}</p>
                      )}
                    </div>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Sinopsis Singkat
                    </label>
                    <textarea
                      rows={2}
                      value={bookForm.synopsis}
                      onChange={(e) => setBookForm({ ...bookForm, synopsis: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Cuplikan Bab Pembuka (untuk Pratinjau Baca Digital)
                    </label>
                    <textarea
                      rows={3}
                      value={bookForm.sampleExcerpt}
                      onChange={(e) =>
                        setBookForm({ ...bookForm, sampleExcerpt: e.target.value })
                      }
                      placeholder="Paragraf pembuka yang dapat dibaca dan didengarkan anggota..."
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      File PDF Buku Virtual (Opsional, Maks. 12 MB)
                    </label>
                    <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F6F7FA]/80 dark:bg-[#0B0F17] flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        {bookFormPdf ? (
                          <div className="text-xs">
                            <div className="font-semibold text-emerald-700 dark:text-emerald-400 truncate">
                              Siap diunggah: {bookFormPdf.name}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {formatPdfSize(bookFormPdf.size)}
                            </div>
                          </div>
                        ) : editingBook?.hasPdf ? (
                          <div className="text-xs">
                            <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                              PDF aktif: {editingBook.pdfFileName || `${editingBook.id}.pdf`}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {formatPdfSize(editingBook.pdfFileSize)} · Dapat diakses anggota setelah ACC
                            </div>
                          </div>
                        ) : (
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            Belum ada file PDF. Anggota hanya dapat mengakses PDF jika file diunggah dan peminjaman telah di-ACC petugas.
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1A2B5E] hover:bg-[#132047] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg cursor-pointer">
                          <FileUp className="w-3.5 h-3.5" />
                          <span>{bookFormPdf || editingBook?.hasPdf ? 'Ganti PDF' : 'Pilih PDF'}</span>
                          <input
                            type="file"
                            accept="application/pdf,.pdf"
                            onChange={handleBookFormPdfUpload}
                            className="sr-only"
                          />
                        </label>
                        {bookFormPdf && (
                          <button
                            type="button"
                            onClick={() => setBookFormPdf(null)}
                            className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer"
                          >
                            Batal File
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setBookModalOpen(false)}
                    className="px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={bookSubmitting}
                    className="px-4 py-2 text-sm font-medium text-white bg-[#1A2B5E] hover:bg-[#132047] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg disabled:opacity-50 cursor-pointer"
                  >
                    {bookSubmitting
                      ? 'Menyimpan...'
                      : editingBook
                      ? 'Simpan Perubahan'
                      : 'Simpan Buku'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Dedicated Add / Manage Book Cover Modal */}
        {coverModalOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="cover-modal-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 dark:bg-black/75 backdrop-blur-xs p-4"
            onClick={() => {
              if (!coverSaving) setCoverModalOpen(false);
            }}
          >
            <div
              className="bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-2xl w-full max-w-lg shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-lg bg-[#1A2B5E] dark:bg-indigo-600 text-white flex items-center justify-center shrink-0">
                    <ImagePlus className="w-4 h-4" />
                  </div>
                  <div>
                    <h2
                      id="cover-modal-title"
                      className="text-base font-bold text-slate-900 dark:text-slate-100"
                    >
                      Tambah & Kelola Cover Buku
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Unggah foto sampul baru, masukkan URL, atau pilih template cover
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={coverSaving}
                  onClick={() => setCoverModalOpen(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveCoverMenu} className="p-6 space-y-4 overflow-y-auto">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Pilih Buku Koleksi
                  </label>
                  <select
                    value={coverBookId}
                    onChange={(e) => handleCoverBookChange(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                  >
                    {books.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.title} ({b.category})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="p-4 rounded-xl bg-[#F6F7FA] dark:bg-[#0B0F17] border border-slate-200/80 dark:border-slate-800 flex items-center gap-4">
                  <BookCover
                    src={coverDraftUrl}
                    title={books.find((b) => b.id === coverBookId)?.title ?? 'Cover Buku'}
                    className="w-24 h-36 rounded-lg shrink-0 border border-slate-200 dark:border-slate-700 shadow-sm"
                  />
                  <div className="flex-1 min-w-0 space-y-2.5">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {books.find((b) => b.id === coverBookId)?.title ?? 'Pilih buku'}
                    </div>
                    <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1A2B5E] hover:bg-[#132047] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg cursor-pointer">
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>Unggah Foto Cover (PNG/JPG/WEBP)</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleCoverModalFileUpload}
                        className="sr-only"
                      />
                    </label>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Gambar otomatis dikompresi ke resolusi sampul yang optimal.
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Atau Tempel URL Gambar Cover
                  </label>
                  <input
                    type="text"
                    value={coverDraftUrl.startsWith('data:') ? '' : coverDraftUrl}
                    onChange={(e) => {
                      setCoverError(null);
                      setCoverDraftUrl(e.target.value);
                    }}
                    placeholder={
                      coverDraftUrl.startsWith('data:')
                        ? 'Gambar custom dari perangkat siap disimpan'
                        : 'https://contoh.com/sampul-buku.jpg'
                    }
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Pilih Template Cover Bawaan
                    </span>
                    <button
                      type="button"
                      onClick={() => setCoverDraftUrl('')}
                      className="text-[11px] font-medium text-[#1A2B5E] dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      Reset Default Kategori
                    </button>
                  </div>
                  <div className="grid grid-cols-6 gap-2">
                    {COVER_PRESETS.map((preset) => (
                      <button
                        key={preset.url}
                        type="button"
                        onClick={() => {
                          setCoverError(null);
                          setCoverDraftUrl(preset.url);
                        }}
                        className={`p-1 rounded-lg border text-center transition-all cursor-pointer ${
                          coverDraftUrl === preset.url
                            ? 'border-[#1A2B5E] ring-2 ring-[#1A2B5E]/25 dark:border-indigo-400 bg-indigo-50/40 dark:bg-indigo-950/30'
                            : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                        }`}
                        title={preset.label}
                      >
                        <img
                          src={preset.url}
                          alt={preset.label}
                          className="w-full h-16 object-cover rounded-sm"
                        />
                      </button>
                    ))}
                  </div>
                </div>

                {coverError && (
                  <p className="text-xs text-red-600 dark:text-red-400">{coverError}</p>
                )}

                <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={coverSaving}
                    onClick={() => setCoverModalOpen(false)}
                    className="px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={coverSaving}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#1A2B5E] hover:bg-[#132047] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg disabled:opacity-50 cursor-pointer"
                  >
                    <ImagePlus className="w-4 h-4" />
                    <span>{coverSaving ? 'Menyimpan...' : 'Simpan Cover Buku'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Dedicated Add / Manage Book PDF Modal */}
        {pdfModalOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pdf-modal-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 dark:bg-black/75 backdrop-blur-xs p-4"
            onClick={() => {
              if (!pdfSaving) setPdfModalOpen(false);
            }}
          >
            <div
              className="bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-2xl w-full max-w-lg shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-lg bg-[#1A2B5E] dark:bg-indigo-600 text-white flex items-center justify-center shrink-0">
                    <FileUp className="w-4 h-4" />
                  </div>
                  <div>
                    <h2
                      id="pdf-modal-title"
                      className="text-base font-bold text-slate-900 dark:text-slate-100"
                    >
                      Tambah & Kelola File PDF Buku
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Unggah dokumen PDF resmi koleksi untuk akses baca virtual anggota pasca-ACC
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={pdfSaving}
                  onClick={() => setPdfModalOpen(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {(() => {
                const selectedPdfBook = books.find((b) => b.id === pdfBookId) ?? null;
                return (
                  <form onSubmit={handleSavePdfMenu} className="p-6 space-y-4 overflow-y-auto">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Pilih Buku Koleksi
                      </label>
                      <select
                        value={pdfBookId}
                        onChange={(e) => handlePdfBookChange(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                      >
                        {books.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.title} {b.hasPdf ? '✓ [Ada PDF]' : '— [Belum ada PDF]'}
                          </option>
                        ))}
                      </select>
                    </div>

                    {selectedPdfBook && (
                      <div className="p-4 rounded-xl bg-[#F6F7FA] dark:bg-[#0B0F17] border border-slate-200/80 dark:border-slate-800 space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {selectedPdfBook.title}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {selectedPdfBook.author} · {selectedPdfBook.isbn}
                            </div>
                          </div>
                          {selectedPdfBook.hasPdf ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-md shrink-0">
                              <FileCheck2 className="w-3 h-3" />
                              PDF Aktif
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-md shrink-0">
                              Belum Ada PDF
                            </span>
                          )}
                        </div>

                        {selectedPdfBook.hasPdf && (
                          <div className="pt-2.5 border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="min-w-0">
                              <div className="font-mono text-slate-800 dark:text-slate-200 truncate">
                                {selectedPdfBook.pdfFileName || `${selectedPdfBook.id}.pdf`}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                Ukuran {formatPdfSize(selectedPdfBook.pdfFileSize)}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => setPreviewPdfBookId(selectedPdfBook.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1A2B5E] dark:text-indigo-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 rounded-md cursor-pointer"
                              >
                                <FileText className="w-3.5 h-3.5" />
                                <span>Pratinjau PDF</span>
                              </button>
                              <button
                                type="button"
                                disabled={pdfSaving}
                                onClick={() => handleRemovePdfForBook(selectedPdfBook.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 hover:bg-red-100 rounded-md cursor-pointer disabled:opacity-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Hapus PDF</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]/60 text-center space-y-2.5">
                      <FileUp className="w-7 h-7 mx-auto text-[#1A2B5E] dark:text-indigo-400" />
                      <div>
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {pdfDraftFile
                            ? `File terpilih: ${pdfDraftFile.name} (${formatPdfSize(pdfDraftFile.size)})`
                            : 'Pilih file PDF buku dari komputer Anda'}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Format wajib .pdf · Ukuran maksimal 12 MB
                        </p>
                      </div>
                      <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1A2B5E] hover:bg-[#132047] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg cursor-pointer">
                        <FileUp className="w-3.5 h-3.5" />
                        <span>{pdfDraftFile ? 'Ganti Pilihan PDF' : 'Pilih File PDF'}</span>
                        <input
                          type="file"
                          accept="application/pdf,.pdf"
                          onChange={handlePdfModalFileSelect}
                          className="sr-only"
                        />
                      </label>
                    </div>

                    {pdfError && (
                      <p className="text-xs text-red-600 dark:text-red-400">{pdfError}</p>
                    )}

                    <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        disabled={pdfSaving}
                        onClick={() => setPdfModalOpen(false)}
                        className="px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                      >
                        Tutup
                      </button>
                      <button
                        type="submit"
                        disabled={pdfSaving || !pdfDraftFile}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#1A2B5E] hover:bg-[#132047] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg disabled:opacity-50 cursor-pointer"
                      >
                        <FileUp className="w-4 h-4" />
                        <span>{pdfSaving ? 'Mengunggah...' : 'Simpan File PDF'}</span>
                      </button>
                    </div>
                  </form>
                );
              })()}
            </div>
          </div>
        )}

        {previewPdfBook && (
          <VirtualBookReaderModal
            book={previewPdfBook}
            authToken={authToken}
            isAdminPreview
            onClose={() => setPreviewPdfBookId(null)}
          />
        )}
      </div>
    );
  }

  // =========================================================================
  // TAB 3: CIRCULATION, RESERVATIONS & MEMBERS
  // =========================================================================
  if (activeTab === 'circulation') {
    const availableBooks = books.filter((b) => b.availableCopies > 0);
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200/90 dark:border-slate-800">
          <div>
            <h1 className="text-2xl font-bold tracking-[-0.02em] text-slate-950 dark:text-slate-50">
              Sirkulasi, Antrean & Anggota
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Proses peminjaman, pengembalian, pelunasan denda, antrean reservasi, dan status anggota.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={openAddMemberModal}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>Tambah Anggota</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setNewLoanForm({
                  bookId: availableBooks[0]?.id ?? '',
                  memberId: members.find((m) => m.status === 'active')?.id ?? '',
                  durationDays: 7,
                });
                setLoanModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1A2B5E] hover:bg-[#132047] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Catat Peminjaman</span>
            </button>
          </div>
        </div>

        {/* Filter Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-64 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={loanSearch}
              onChange={(e) => setLoanSearch(e.target.value)}
              placeholder="Cari kode pinjam, judul buku, atau anggota..."
              className="w-full pl-9 pr-4 py-2 text-sm bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-900/15 focus:border-[#1A2B5E] dark:focus:border-indigo-500"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg border border-slate-200/60 dark:border-slate-800">
            {(
              [
                ['all', `Semua (${loans.length})`],
                ['pending_approval', `Menunggu ACC (${pendingApprovalLoans.length})`],
                ['active', `Aktif (${loans.filter((l) => l.status === 'active').length})`],
                ['overdue', `Terlambat (${loans.filter((l) => l.status === 'overdue').length})`],
                ['rejected', `Ditolak (${loans.filter((l) => l.status === 'rejected').length})`],
                ['returned', `Selesai (${loans.filter((l) => l.status === 'returned').length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setLoanFilter(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  loanFilter === key
                    ? 'bg-white dark:bg-[#1B2436] text-indigo-950 dark:text-white shadow-xs font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Pending Officer Approval (ACC Petugas) Strip */}
        {pendingApprovalLoans.length > 0 && (
          <div className="bg-indigo-50/80 dark:bg-indigo-950/35 border border-indigo-200/90 dark:border-indigo-800/80 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-[#1A2B5E] dark:bg-indigo-600 flex items-center justify-center text-white shrink-0">
                  <Clock className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-indigo-950 dark:text-indigo-100">
                    {pendingApprovalLoans.length} pengajuan peminjaman menunggu ACC petugas
                  </p>
                  <p className="text-xs text-indigo-900/80 dark:text-indigo-300 mt-0.5">
                    Setelah di-ACC, stok buku akan terpotong dan anggota langsung dapat membuka buku virtual (PDF).
                  </p>
                </div>
              </div>
              {loanFilter !== 'pending_approval' && (
                <button
                  type="button"
                  onClick={() => setLoanFilter('pending_approval')}
                  className="px-3 py-1.5 text-xs font-semibold text-[#1A2B5E] dark:text-indigo-200 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-700 hover:bg-indigo-50 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Filter Menunggu ACC
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {pendingApprovalLoans.map((reqLoan) => {
                const targetBook = books.find((b) => b.id === reqLoan.bookId);
                const stockLeft = targetBook?.availableCopies ?? 0;
                return (
                  <div
                    key={reqLoan.id}
                    className="p-3.5 rounded-xl bg-white dark:bg-[#111723] border border-indigo-200/80 dark:border-slate-800 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-mono text-[#1A2B5E] dark:text-indigo-400 font-semibold">
                        {reqLoan.loanCode} · Durasi {reqLoan.requestedDurationDays ?? 7} Hari
                      </div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate mt-0.5">
                        {reqLoan.bookTitle}
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                        Pemohon: <span className="font-medium text-slate-800 dark:text-slate-200">{reqLoan.memberName}</span> ({reqLoan.memberCode}) · Stok: {stockLeft}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={submittingActionId === reqLoan.id || stockLeft <= 0}
                        onClick={async () => {
                          setSubmittingActionId(reqLoan.id);
                          try {
                            await onApproveLoan(reqLoan.id);
                          } finally {
                            setSubmittingActionId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>ACC</span>
                      </button>
                      <button
                        type="button"
                        disabled={submittingActionId === reqLoan.id}
                        onClick={() => {
                          setRejectLoanTarget(reqLoan);
                          setLoanRejectReason('');
                          setLoanRejectError(null);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 hover:bg-red-100 rounded-lg whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Tolak</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Pending Fine Proof Verification Strip */}
        {pendingFineProofLoans.length > 0 && (
          <div className="bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/90 dark:border-amber-800/80 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-amber-100 dark:bg-amber-900/60 flex items-center justify-center text-amber-800 dark:text-amber-300 shrink-0">
                <Receipt className="w-4 h-4" />
              </div>
              <div>
                <p className="text-sm font-semibold text-amber-950 dark:text-amber-100">
                  {pendingFineProofLoans.length} bukti pembayaran denda menunggu verifikasi admin
                </p>
                <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                  Periksa bukti transfer rekening atau QRIS dari anggota sebelum mengonfirmasi lunas.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => openFineReviewModal(pendingFineProofLoans[0])}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1A2B5E] hover:bg-[#132047] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Receipt className="w-3.5 h-3.5" />
              <span>Cek Bukti Pertama</span>
            </button>
          </div>
        )}

        {/* Loans Table */}
        <div className="bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-[#F6F7FA]/90 dark:bg-[#0B0F17]/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Kode</th>
                  <th className="py-3 px-4">Judul Buku</th>
                  <th className="py-3 px-4">Peminjam</th>
                  <th className="py-3 px-4">Tgl Pinjam</th>
                  <th className="py-3 px-4">Jatuh Tempo</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Denda</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {filteredLoans.map((loan) => (
                  <tr
                    key={loan.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {loan.loanCode}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 dark:text-slate-100 max-w-xs truncate">
                        {loan.bookTitle}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {loan.bookAuthor}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        {loan.memberName}
                      </div>
                      <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        {loan.memberCode}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {formatDateId(loan.borrowedAt)}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {loan.status === 'pending_approval' ? (
                        <div className="text-amber-700 dark:text-amber-400 font-sans font-medium">
                          Menunggu ACC ({loan.requestedDurationDays ?? 7} hr)
                        </div>
                      ) : loan.status === 'rejected' ? (
                        <div className="text-slate-400 dark:text-slate-500 font-sans">
                          Dibatalkan
                        </div>
                      ) : (
                        <>
                          <div>{formatDateId(loan.dueAt)}</div>
                          {loan.status !== 'returned' && (
                            <div
                              className={`text-[11px] mt-0.5 ${
                                loan.status === 'overdue'
                                  ? 'text-red-600 dark:text-red-400 font-medium'
                                  : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              {getDueCountdownText(loan.dueAt, loan.status)}
                            </div>
                          )}
                        </>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-xs font-medium">
                      {loan.status === 'pending_approval' ? (
                        <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
                          <Clock className="w-3.5 h-3.5" />
                          Menunggu ACC
                        </span>
                      ) : loan.status === 'rejected' ? (
                        <div>
                          <span className="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400">
                            <XCircle className="w-3.5 h-3.5" />
                            Ditolak
                          </span>
                          {loan.rejectionReason && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-normal max-w-[160px] truncate mt-0.5">
                              {loan.rejectionReason}
                            </div>
                          )}
                        </div>
                      ) : loan.status === 'returned' ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Dikembalikan
                        </span>
                      ) : loan.status === 'overdue' ? (
                        <span className="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Terlambat
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-[#1A2B5E] dark:text-indigo-400">
                          <Clock className="w-3.5 h-3.5" />
                          Dipinjam (ACC)
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                      {loan.fineAmount > 0 ? (
                        <div>
                          <span
                            className={
                              loan.finePaid
                                ? 'text-emerald-700 dark:text-emerald-400 line-through'
                                : 'text-red-600 dark:text-red-400 font-semibold'
                            }
                          >
                            {formatRupiah(loan.fineAmount)}
                          </span>
                          {loan.finePaid ? (
                            <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                              Lunas
                            </div>
                          ) : loan.finePaymentStatus === 'pending_verification' ? (
                            <div className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                              Menunggu Verifikasi
                            </div>
                          ) : loan.finePaymentStatus === 'rejected' ? (
                            <div className="text-[11px] font-medium text-red-600 dark:text-red-400">
                              Bukti Ditolak
                            </div>
                          ) : null}
                        </div>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">Rp 0</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {loan.finePaymentProof && (
                          <button
                            type="button"
                            onClick={() => openFineReviewModal(loan)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                              loan.finePaymentStatus === 'pending_verification'
                                ? 'text-white bg-[#1A2B5E] hover:bg-[#132047] dark:bg-indigo-600 dark:hover:bg-indigo-500'
                                : 'text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-200/70'
                            }`}
                          >
                            <Receipt className="w-3.5 h-3.5" />
                            <span>
                              {loan.finePaymentStatus === 'pending_verification'
                                ? 'Cek Bukti'
                                : 'Bukti'}
                            </span>
                          </button>
                        )}
                        {loan.fineAmount > 0 && !loan.finePaid && (
                          <button
                            type="button"
                            disabled={submittingActionId === loan.id}
                            onClick={async () => {
                              setSubmittingActionId(loan.id);
                              try {
                                await onPayFine(loan.id);
                              } finally {
                                setSubmittingActionId(null);
                              }
                            }}
                            className="px-2.5 py-1 text-xs font-medium text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 hover:bg-amber-100 rounded-md cursor-pointer"
                          >
                            Lunasi Denda
                          </button>
                        )}
                        {loan.status === 'pending_approval' ? (
                          <>
                            <button
                              type="button"
                              disabled={submittingActionId === loan.id}
                              onClick={async () => {
                                setSubmittingActionId(loan.id);
                                try {
                                  await onApproveLoan(loan.id);
                                } finally {
                                  setSubmittingActionId(null);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md cursor-pointer disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>ACC</span>
                            </button>
                            <button
                              type="button"
                              disabled={submittingActionId === loan.id}
                              onClick={() => {
                                setRejectLoanTarget(loan);
                                setLoanRejectReason('');
                                setLoanRejectError(null);
                              }}
                              className="px-2.5 py-1 text-xs font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 hover:bg-red-100 rounded-md cursor-pointer disabled:opacity-50"
                            >
                              Tolak
                            </button>
                          </>
                        ) : loan.status === 'active' || loan.status === 'overdue' ? (
                          <>
                            {loan.status === 'active' && loan.extendedCount === 0 && (
                              <button
                                type="button"
                                disabled={submittingActionId === loan.id}
                                onClick={async () => {
                                  setSubmittingActionId(loan.id);
                                  try {
                                    await onExtendLoan(loan.id);
                                  } finally {
                                    setSubmittingActionId(null);
                                  }
                                }}
                                className="px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 rounded-md cursor-pointer"
                              >
                                +7 Hari
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={submittingActionId === loan.id}
                              onClick={async () => {
                                setSubmittingActionId(loan.id);
                                try {
                                  await onReturnLoan(loan.id);
                                } finally {
                                  setSubmittingActionId(null);
                                }
                              }}
                              className="px-2.5 py-1 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md cursor-pointer"
                            >
                              Kembalikan
                            </button>
                          </>
                        ) : loan.status === 'rejected' ? (
                          <span className="text-xs font-mono text-red-500 dark:text-red-400">
                            {formatDateId(loan.rejectedAt ?? null)}
                          </span>
                        ) : (
                          <span className="text-xs font-mono text-slate-400">
                            {formatDateId(loan.returnedAt)}
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredLoans.length === 0 && (
                  <tr>
                    <td
                      colSpan={8}
                      className="py-10 text-center text-sm text-slate-500 dark:text-slate-400"
                    >
                      Tidak ada transaksi peminjaman pada filter ini.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Active Waitlist Reservations */}
        <div className="bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Antrean Reservasi Buku
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Anggota dipromosikan otomatis saat salinan buku dikembalikan
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {activeReservations.length} antrean aktif
            </span>
          </div>
          {activeReservations.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="pb-2.5 pr-4">Kode</th>
                    <th className="pb-2.5 pr-4">Judul Buku</th>
                    <th className="pb-2.5 pr-4">Anggota</th>
                    <th className="pb-2.5 pr-4">Status</th>
                    <th className="pb-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {activeReservations.map((resv) => (
                    <tr key={resv.id}>
                      <td className="py-2.5 pr-4 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300">
                        {resv.reservationCode}
                      </td>
                      <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-slate-100">
                        {resv.bookTitle}
                      </td>
                      <td className="py-2.5 pr-4 text-xs text-slate-600 dark:text-slate-300">
                        {resv.memberName} · {resv.memberCode}
                      </td>
                      <td className="py-2.5 pr-4 text-xs font-medium">
                        {resv.status === 'ready' ? (
                          <span className="text-emerald-700 dark:text-emerald-400">
                            Siap Diambil
                          </span>
                        ) : (
                          <span className="text-amber-700 dark:text-amber-400">
                            Menunggu Giliran
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => onCancelReservation(resv.id)}
                          className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                        >
                          Batalkan
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-3">
              Belum ada antrean reservasi buku saat ini.
            </p>
          )}
        </div>

        {/* Registered Members Directory */}
        <div className="bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Daftar Anggota Terdaftar
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {members.length} anggota terdaftar · Kuota maksimal 3 buku aktif per anggota
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="pb-2.5 pr-4">Kode Anggota</th>
                  <th className="pb-2.5 pr-4">Nama & Email</th>
                  <th className="pb-2.5 pr-4">Departemen / Unit</th>
                  <th className="pb-2.5 pr-4 text-right">Pinjaman Aktif</th>
                  <th className="pb-2.5 pr-4">Status</th>
                  <th className="pb-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {members.map((m) => {
                  const activeCount = loans.filter(
                    (l) =>
                      l.memberId === m.id &&
                      (l.status === 'pending_approval' ||
                        l.status === 'active' ||
                        l.status === 'overdue')
                  ).length;
                  return (
                    <tr key={m.id}>
                      <td className="py-2.5 pr-4 font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300">
                        {m.memberCode}
                      </td>
                      <td className="py-2.5 pr-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {m.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">{m.email}</div>
                      </td>
                      <td className="py-2.5 pr-4 text-xs text-slate-600 dark:text-slate-300">
                        {m.department}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {activeCount} / 3
                      </td>
                      <td className="py-2.5 pr-4 text-xs font-medium">
                        {m.status === 'active' ? (
                          <span className="text-emerald-700 dark:text-emerald-400">Aktif</span>
                        ) : (
                          <span className="text-red-600 dark:text-red-400">Ditangguhkan</span>
                        )}
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              onToggleMemberStatus(
                                m.id,
                                m.status === 'active' ? 'suspended' : 'active'
                              )
                            }
                            className="text-xs font-medium text-[#1A2B5E] dark:text-indigo-400 hover:underline cursor-pointer"
                          >
                            {m.status === 'active' ? 'Tangguhkan' : 'Aktifkan'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditMemberModal(m)}
                            aria-label={`Edit ${m.name}`}
                            title="Edit Anggota"
                            className="p-1 text-slate-400 hover:text-[#1A2B5E] dark:hover:text-indigo-400 rounded cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={activeCount > 0}
                            onClick={() => setDeleteMemberTarget(m)}
                            aria-label={`Hapus ${m.name}`}
                            title={
                              activeCount > 0
                                ? 'Tidak dapat dihapus selama masih ada pinjaman aktif'
                                : 'Hapus Anggota'
                            }
                            className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Create Loan Modal */}
        {loanModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 dark:bg-black/75 backdrop-blur-xs p-4">
            <div className="bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-2xl w-full max-w-md shadow-xl">
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  Catat Peminjaman Baru
                </h2>
                <button
                  type="button"
                  onClick={() => setLoanModalOpen(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleSaveLoan} className="p-6 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Pilih Anggota
                  </label>
                  <select
                    required
                    value={newLoanForm.memberId}
                    onChange={(e) =>
                      setNewLoanForm({ ...newLoanForm, memberId: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                  >
                    {members
                      .filter((m) => m.status === 'active')
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.memberCode})
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Pilih Buku Tersedia
                  </label>
                  <select
                    required
                    value={newLoanForm.bookId}
                    onChange={(e) => setNewLoanForm({ ...newLoanForm, bookId: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                  >
                    {availableBooks.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.title} (Sisa {b.availableCopies})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Durasi Peminjaman
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    {([7, 14] as const).map((days) => (
                      <button
                        key={days}
                        type="button"
                        onClick={() => setNewLoanForm({ ...newLoanForm, durationDays: days })}
                        className={`py-2 px-3 text-sm font-medium rounded-lg border transition-colors cursor-pointer ${
                          newLoanForm.durationDays === days
                            ? 'border-[#1A2B5E] bg-indigo-50/80 text-indigo-950 dark:bg-indigo-950/60 dark:text-indigo-200 dark:border-indigo-500'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {days} Hari
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setLoanModalOpen(false)}
                    className="px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-400 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={submittingActionId === 'create-loan' || availableBooks.length === 0}
                    className="px-4 py-2 text-sm font-medium text-white bg-[#1A2B5E] hover:bg-[#132047] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg disabled:opacity-50 cursor-pointer"
                  >
                    {submittingActionId === 'create-loan' ? 'Memproses...' : 'Simpan Peminjaman'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Add/Edit Member Modal */}
        {memberModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 dark:bg-black/75 backdrop-blur-xs p-4">
            <div className="bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-2xl w-full max-w-md shadow-xl">
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  {editingMember ? 'Edit Data Anggota' : 'Tambah Anggota Baru'}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setEditingMember(null);
                    setMemberModalOpen(false);
                  }}
                  className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleSaveMember} className="p-6 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nama Lengkap
                  </label>
                  <input
                    required
                    type="text"
                    placeholder="Contoh: Siti Rahmawati"
                    value={memberForm.name}
                    onChange={(e) => setMemberForm({ ...memberForm, name: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Email
                  </label>
                  <input
                    required
                    type="email"
                    placeholder="nama@kazyfilibrary.id"
                    value={memberForm.email}
                    onChange={(e) => setMemberForm({ ...memberForm, email: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Departemen / Unit
                  </label>
                  <input
                    required
                    type="text"
                    placeholder="Contoh: Teknik Informatika"
                    value={memberForm.department}
                    onChange={(e) =>
                      setMemberForm({ ...memberForm, department: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                  />
                </div>
                {!editingMember && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Kode Anggota (Opsional)
                    </label>
                    <input
                      type="text"
                      placeholder="Kosongkan untuk kode otomatis (AGT-2026-XXX)"
                      value={memberForm.memberCode}
                      onChange={(e) =>
                        setMemberForm({ ...memberForm, memberCode: e.target.value.toUpperCase() })
                      }
                      className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Status Keanggotaan
                  </label>
                  <select
                    value={memberForm.status}
                    onChange={(e) =>
                      setMemberForm({
                        ...memberForm,
                        status: e.target.value as 'active' | 'suspended',
                      })
                    }
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                  >
                    <option value="active">Aktif</option>
                    <option value="suspended">Ditangguhkan</option>
                  </select>
                </div>
                <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingMember(null);
                      setMemberModalOpen(false);
                    }}
                    className="px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-400 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={submittingActionId === 'save-member'}
                    className="px-4 py-2 text-sm font-medium text-white bg-[#1A2B5E] hover:bg-[#132047] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg disabled:opacity-50 cursor-pointer"
                  >
                    {submittingActionId === 'save-member'
                      ? 'Menyimpan...'
                      : editingMember
                      ? 'Simpan Perubahan'
                      : 'Simpan Anggota'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
        {deleteMemberConfirmModal}
        {fineReviewModal}

        {/* Reject Pending Loan Modal */}
        {rejectLoanTarget && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="reject-loan-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 dark:bg-black/75 backdrop-blur-xs p-4"
            onClick={() => {
              if (!loanDecisionBusy) setRejectLoanTarget(null);
            }}
          >
            <div
              className="bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-2xl w-full max-w-md shadow-xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
                <h2
                  id="reject-loan-title"
                  className="text-base font-bold text-slate-900 dark:text-slate-100"
                >
                  Tolak Pengajuan Peminjaman
                </h2>
                <button
                  type="button"
                  disabled={loanDecisionBusy}
                  onClick={() => setRejectLoanTarget(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const reason = loanRejectReason.trim();
                  if (reason.length < 4) {
                    setLoanRejectError('Tuliskan alasan penolakan minimal 4 karakter.');
                    return;
                  }
                  setLoanDecisionBusy(true);
                  setLoanRejectError(null);
                  try {
                    await onRejectLoan(rejectLoanTarget.id, reason);
                    setRejectLoanTarget(null);
                  } catch (err) {
                    setLoanRejectError(
                      err instanceof Error ? err.message : 'Gagal menolak pengajuan.'
                    );
                  } finally {
                    setLoanDecisionBusy(false);
                  }
                }}
                className="p-6 space-y-4"
              >
                <div className="p-3 rounded-xl bg-[#F6F7FA] dark:bg-[#0B0F17] border border-slate-200/80 dark:border-slate-800 text-xs space-y-1">
                  <div className="font-mono text-[#1A2B5E] dark:text-indigo-400 font-semibold">
                    {rejectLoanTarget.loanCode}
                  </div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {rejectLoanTarget.bookTitle}
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">
                    Pemohon: {rejectLoanTarget.memberName} ({rejectLoanTarget.memberCode})
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Alasan Penolakan
                  </label>
                  <input
                    type="text"
                    required
                    value={loanRejectReason}
                    onChange={(e) => setLoanRejectReason(e.target.value)}
                    placeholder="Contoh: Buku sedang dalam pemeliharaan atau melebihi batas pinjam"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                  />
                </div>
                {loanRejectError && (
                  <p className="text-xs text-red-600 dark:text-red-400">{loanRejectError}</p>
                )}
                <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={loanDecisionBusy}
                    onClick={() => setRejectLoanTarget(null)}
                    className="px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={loanDecisionBusy}
                    className="px-4 py-2 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg disabled:opacity-50 cursor-pointer"
                  >
                    {loanDecisionBusy ? 'Memproses...' : 'Tolak Pengajuan'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // TAB 4: DEDICATED MEMBER MANAGEMENT
  // =========================================================================
  if (activeTab === 'members') {
    const activeMembersTotal = members.filter((m) => m.status === 'active').length;
    const suspendedMembersTotal = members.filter((m) => m.status === 'suspended').length;
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200/90 dark:border-slate-800">
          <div>
            <h1 className="text-2xl font-bold tracking-[-0.02em] text-slate-950 dark:text-slate-50">
              Manajemen Anggota
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Tambahkan anggota baru, kelola data unit/departemen, pantau kuota peminjaman, dan atur status keanggotaan.
            </p>
          </div>
          <button
            type="button"
            onClick={openAddMemberModal}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#1A2B5E] hover:bg-[#132047] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>Tambah Anggota</span>
          </button>
        </div>

        {/* 3-Column Member Summary Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
              <span>Total Anggota Terdaftar</span>
              <Users className="w-4 h-4 text-[#1A2B5E] dark:text-indigo-400" />
            </div>
            <p className="text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">
              {members.length}
            </p>
          </div>
          <div className="bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Anggota Aktif</p>
            <p className="text-3xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-2">
              {activeMembersTotal}
            </p>
          </div>
          <div className="bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Status Ditangguhkan
            </p>
            <p className="text-3xl font-bold font-mono tabular-nums text-red-600 dark:text-red-400 mt-2">
              {suspendedMembersTotal}
            </p>
          </div>
        </div>

        {/* Search & Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-64 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={memberSearch}
              onChange={(e) => setMemberSearch(e.target.value)}
              placeholder="Cari kode anggota, nama, email, atau departemen..."
              className="w-full pl-9 pr-4 py-2 text-sm bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-900/15 focus:border-[#1A2B5E] dark:focus:border-indigo-500"
            />
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg border border-slate-200/60 dark:border-slate-800">
            {(
              [
                ['all', `Semua (${members.length})`],
                ['active', `Aktif (${activeMembersTotal})`],
                ['suspended', `Ditangguhkan (${suspendedMembersTotal})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setMemberStatusFilter(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  memberStatusFilter === key
                    ? 'bg-white dark:bg-[#1B2436] text-indigo-950 dark:text-white shadow-xs font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Members Directory Table */}
        <div className="bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-[#F6F7FA]/90 dark:bg-[#0B0F17]/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Kode Anggota</th>
                  <th className="py-3 px-4">Nama & Email</th>
                  <th className="py-3 px-4">Departemen / Unit</th>
                  <th className="py-3 px-4">Tgl Bergabung</th>
                  <th className="py-3 px-4 text-right">Pinjaman Aktif</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredMembers.map((m) => {
                  const activeCount = loans.filter(
                    (l) =>
                      l.memberId === m.id &&
                      (l.status === 'pending_approval' ||
                        l.status === 'active' ||
                        l.status === 'overdue')
                  ).length;
                  return (
                    <tr
                      key={m.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4 font-mono tabular-nums text-xs font-medium text-[#1A2B5E] dark:text-indigo-400 whitespace-nowrap">
                        {m.memberCode}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {m.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">{m.email}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300">
                        {m.department}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatDateId(m.joinedAt)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {activeCount} / 3
                      </td>
                      <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                        {m.status === 'active' ? (
                          <span className="text-emerald-700 dark:text-emerald-400">Aktif</span>
                        ) : (
                          <span className="text-red-600 dark:text-red-400">Ditangguhkan</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onToggleMemberStatus(
                                m.id,
                                m.status === 'active' ? 'suspended' : 'active'
                              )
                            }
                            className="px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 rounded-md cursor-pointer"
                          >
                            {m.status === 'active' ? 'Tangguhkan' : 'Aktifkan'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditMemberModal(m)}
                            aria-label={`Edit ${m.name}`}
                            title="Edit Anggota"
                            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-[#1A2B5E] dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 rounded-md transition-colors cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={activeCount > 0}
                            onClick={() => setDeleteMemberTarget(m)}
                            aria-label={`Hapus ${m.name}`}
                            title={
                              activeCount > 0
                                ? 'Tidak dapat dihapus selama masih ada pinjaman aktif'
                                : 'Hapus Anggota'
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-600 dark:text-red-400 bg-red-50/70 dark:bg-red-950/40 border border-red-200/80 dark:border-red-900/70 hover:bg-red-100 dark:hover:bg-red-900/50 rounded-md transition-colors disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Hapus</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredMembers.length === 0 && (
                  <tr>
                    <td
                      colSpan={7}
                      className="py-12 text-center text-sm text-slate-500 dark:text-slate-400"
                    >
                      Tidak ada anggota yang sesuai dengan filter pencarian.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Add/Edit Member Modal */}
        {memberModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 dark:bg-black/75 backdrop-blur-xs p-4">
            <div className="bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-2xl w-full max-w-md shadow-xl">
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  {editingMember ? 'Edit Data Anggota' : 'Tambah Anggota Baru'}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setEditingMember(null);
                    setMemberModalOpen(false);
                  }}
                  className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleSaveMember} className="p-6 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nama Lengkap
                  </label>
                  <input
                    required
                    type="text"
                    placeholder="Contoh: Siti Rahmawati"
                    value={memberForm.name}
                    onChange={(e) => setMemberForm({ ...memberForm, name: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Email
                  </label>
                  <input
                    required
                    type="email"
                    placeholder="nama@kazyfilibrary.id"
                    value={memberForm.email}
                    onChange={(e) => setMemberForm({ ...memberForm, email: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Departemen / Unit
                  </label>
                  <input
                    required
                    type="text"
                    placeholder="Contoh: Teknik Informatika"
                    value={memberForm.department}
                    onChange={(e) =>
                      setMemberForm({ ...memberForm, department: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                  />
                </div>
                {!editingMember && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Kode Anggota (Opsional)
                    </label>
                    <input
                      type="text"
                      placeholder="Kosongkan untuk kode otomatis (AGT-2026-XXX)"
                      value={memberForm.memberCode}
                      onChange={(e) =>
                        setMemberForm({ ...memberForm, memberCode: e.target.value.toUpperCase() })
                      }
                      className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Status Keanggotaan
                  </label>
                  <select
                    value={memberForm.status}
                    onChange={(e) =>
                      setMemberForm({
                        ...memberForm,
                        status: e.target.value as 'active' | 'suspended',
                      })
                    }
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                  >
                    <option value="active">Aktif</option>
                    <option value="suspended">Ditangguhkan</option>
                  </select>
                </div>
                <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingMember(null);
                      setMemberModalOpen(false);
                    }}
                    className="px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-400 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={submittingActionId === 'save-member'}
                    className="px-4 py-2 text-sm font-medium text-white bg-[#1A2B5E] hover:bg-[#132047] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg disabled:opacity-50 cursor-pointer"
                  >
                    {submittingActionId === 'save-member'
                      ? 'Menyimpan...'
                      : editingMember
                      ? 'Simpan Perubahan'
                      : 'Simpan Anggota'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
        {deleteMemberConfirmModal}
      </div>
    );
  }

  // =========================================================================
  // TAB 5: BOOK BARCODE GENERATOR PLUGIN
  // =========================================================================
  if (activeTab === 'barcodes') {
    return <BookBarcodePlugin books={books} initialBookId={barcodeTargetBookId} />;
  }

  // =========================================================================
  // TAB 6: GALERI FOTO BERANDA (HERO SLIDER MANAGER)
  // =========================================================================
  if (activeTab === 'gallery') {
    function openEditGallerySlide(slide: HeroSlide) {
      setGalleryIsAddingNew(false);
      setGalleryEditorTargetId(slide.id);
      setGallerySlideForm({
        imageUrl: slide.imageUrl,
        caption: slide.caption,
        alt: slide.alt,
      });
      setGalleryModalError(null);
    }

    function openAddGallerySlide() {
      setGalleryIsAddingNew(true);
      setGalleryEditorTargetId(null);
      setGallerySlideForm({
        imageUrl: GALLERY_PRESETS[0].url,
        caption: `Sorotan Kazyfi Library #${galleryDraft.length + 1}`,
        alt: 'Galeri perpustakaan Kazyfi Library',
      });
      setGalleryModalError(null);
    }

    function closeGallerySlideModal() {
      setGalleryIsAddingNew(false);
      setGalleryEditorTargetId(null);
      setGalleryModalError(null);
    }

    async function handleGalleryFilePicked(file: File) {
      const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
      if (!validTypes.includes(file.type) && !/\.(jpe?g|png|webp)$/i.test(file.name)) {
        setGalleryModalError('Format foto harus berupa JPG, PNG, atau WEBP.');
        return;
      }
      if (file.size > 8 * 1024 * 1024) {
        setGalleryModalError('Ukuran foto maksimal 8 MB.');
        return;
      }
      setGalleryModalError(null);
      setGalleryUploadBusy(true);
      try {
        const uploadedUrl = await onUploadGalleryImage(file);
        setGallerySlideForm((prev) => ({
          ...prev,
          imageUrl: uploadedUrl,
        }));
      } catch (err) {
        setGalleryModalError(
          err instanceof Error ? err.message : 'Gagal mengunggah foto galeri.'
        );
      } finally {
        setGalleryUploadBusy(false);
      }
    }

    async function handleApplyAndSaveSlide(e: React.FormEvent) {
      e.preventDefault();
      const imageUrl = gallerySlideForm.imageUrl.trim();
      const caption = gallerySlideForm.caption.trim() || 'Galeri Kazyfi Library';
      const alt = gallerySlideForm.alt.trim() || caption;
      if (!imageUrl) {
        setGalleryModalError('Silakan unggah foto, pilih preset, atau masukkan URL foto.');
        return;
      }

      let nextSlides: HeroSlide[];
      const now = new Date().toISOString();
      if (galleryIsAddingNew) {
        if (galleryDraft.length >= 10) {
          setGalleryModalError('Maksimal 10 foto slide pada galeri beranda.');
          return;
        }
        nextSlides = [
          ...galleryDraft,
          {
            id: `sl-${Date.now().toString(36)}`,
            imageUrl,
            caption,
            alt,
            updatedAt: now,
          },
        ];
      } else {
        nextSlides = galleryDraft.map((s) =>
          s.id === galleryEditorTargetId
            ? { ...s, imageUrl, caption, alt, updatedAt: now }
            : s
        );
      }

      setGallerySaving(true);
      setGalleryModalError(null);
      try {
        await onSaveGallerySlides(nextSlides);
        setGalleryDraft(nextSlides);
        setGalleryDirty(false);
        closeGallerySlideModal();
      } catch (err) {
        setGalleryModalError(
          err instanceof Error ? err.message : 'Gagal menyimpan foto galeri.'
        );
      } finally {
        setGallerySaving(false);
      }
    }

    async function handleSaveGalleryOrderOrCaptions() {
      if (galleryDraft.length === 0) return;
      setGallerySaving(true);
      try {
        await onSaveGallerySlides(galleryDraft);
        setGalleryDirty(false);
      } finally {
        setGallerySaving(false);
      }
    }

    function moveGallerySlide(index: number, direction: -1 | 1) {
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= galleryDraft.length) return;
      const copy = [...galleryDraft];
      const [item] = copy.splice(index, 1);
      copy.splice(targetIndex, 0, item);
      setGalleryDraft(copy);
      setGalleryDirty(true);
    }

    function removeGallerySlide(slideId: string) {
      if (galleryDraft.length <= 1) return;
      setGalleryDraft((prev) => prev.filter((s) => s.id !== slideId));
      setGalleryDirty(true);
    }

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200/90 dark:border-slate-800">
          <div>
            <h1 className="text-2xl font-bold tracking-[-0.02em] text-slate-950 dark:text-slate-50">
              Galeri Foto Beranda (Slide 5 Detik)
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Ubah, unggah, atur urutan, atau tambahkan foto spanduk beranda yang berganti otomatis setiap 5 detik.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={gallerySaving}
              onClick={async () => {
                setGallerySaving(true);
                try {
                  await onResetGallerySlides();
                  setGalleryDirty(false);
                } finally {
                  setGallerySaving(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Pulihkan Foto Bawaan</span>
            </button>
            <button
              type="button"
              disabled={galleryDraft.length >= 10 || gallerySaving}
              onClick={openAddGallerySlide}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1A2B5E] dark:text-indigo-200 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Slide ({galleryDraft.length}/10)</span>
            </button>
            <button
              type="button"
              disabled={!galleryDirty || gallerySaving}
              onClick={handleSaveGalleryOrderOrCaptions}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1A2B5E] hover:bg-[#132047] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{gallerySaving ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
            </button>
          </div>
        </div>

        {galleryDirty && (
          <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-medium text-amber-900 dark:text-amber-200">
              Ada perubahan urutan, keterangan, atau penghapusan slide yang belum disimpan ke Beranda.
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setGalleryDraft(heroSlides);
                  setGalleryDirty(false);
                }}
                className="px-3 py-1.5 text-xs font-medium text-amber-900 dark:text-amber-200 hover:underline cursor-pointer"
              >
                Batalkan
              </button>
              <button
                type="button"
                disabled={gallerySaving}
                onClick={handleSaveGalleryOrderOrCaptions}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#1A2B5E] hover:bg-[#132047] dark:bg-indigo-600 rounded-lg cursor-pointer"
              >
                Simpan ke Beranda Sekarang
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {galleryDraft.map((slide, index) => (
            <div
              key={slide.id}
              className="bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col justify-between"
            >
              <div>
                <div className="relative aspect-video bg-slate-900 overflow-hidden border-b border-slate-200/80 dark:border-slate-800">
                  <img
                    src={slide.imageUrl}
                    alt={slide.alt}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-3.5 py-2.5 flex items-center justify-between gap-2 text-white">
                    <span className="text-xs font-mono tabular-nums font-semibold">
                      Slide {String(index + 1).padStart(2, '0')}
                    </span>
                    <button
                      type="button"
                      onClick={() => openEditGallerySlide(slide)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold bg-white/95 text-slate-900 hover:bg-white rounded-md shadow-xs cursor-pointer whitespace-nowrap"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>Ganti Foto</span>
                    </button>
                  </div>
                </div>

                <div className="p-4 space-y-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Judul / Keterangan Slide
                    </label>
                    <input
                      type="text"
                      value={slide.caption}
                      maxLength={100}
                      onChange={(e) => {
                        const val = e.target.value;
                        setGalleryDraft((prev) =>
                          prev.map((s) =>
                            s.id === slide.id ? { ...s, caption: val } : s
                          )
                        );
                        setGalleryDirty(true);
                      }}
                      className="w-full px-3 py-1.5 text-sm bg-[#F6F7FA] dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                    />
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 dark:text-slate-500 truncate">
                    {slide.imageUrl}
                  </div>
                </div>
              </div>

              <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-[#0B0F17]/60">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={index === 0}
                    onClick={() => moveGallerySlide(index, -1)}
                    aria-label={`Geser slide ${index + 1} ke kiri`}
                    title="Geser maju"
                    className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35 cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={index === galleryDraft.length - 1}
                    onClick={() => moveGallerySlide(index, 1)}
                    aria-label={`Geser slide ${index + 1} ke kanan`}
                    title="Geser mundur"
                    className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35 cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openEditGallerySlide(slide)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1A2B5E] dark:text-indigo-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-md cursor-pointer whitespace-nowrap"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>Sunting</span>
                  </button>
                  <button
                    type="button"
                    disabled={galleryDraft.length <= 1}
                    onClick={() => removeGallerySlide(slide.id)}
                    title={
                      galleryDraft.length <= 1
                        ? 'Minimal harus ada 1 slide pada galeri beranda'
                        : 'Hapus slide ini'
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-600 dark:text-red-400 bg-red-50/80 dark:bg-red-950/40 border border-red-200/80 dark:border-red-900/70 hover:bg-red-100 rounded-md disabled:opacity-35 cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Hapus</span>
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Modal Edit / Upload / Add Gallery Slide Photo */}
        {(galleryIsAddingNew || galleryEditorTargetId) && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 dark:bg-black/75 backdrop-blur-xs p-4"
            onClick={closeGallerySlideModal}
          >
            <div
              className="bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-2xl w-full max-w-xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  {galleryIsAddingNew ? 'Tambah Foto Slide Beranda' : 'Ubah Foto Slide Beranda'}
                </h2>
                <button
                  type="button"
                  onClick={closeGallerySlideModal}
                  aria-label="Tutup dialog foto galeri"
                  className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleApplyAndSaveSlide} className="p-6 space-y-4 overflow-y-auto">
                <div className="relative aspect-video rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900">
                  {gallerySlideForm.imageUrl ? (
                    <img
                      src={gallerySlideForm.imageUrl}
                      alt={gallerySlideForm.alt || 'Pratinjau foto slide'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">
                      Belum ada foto dipilih
                    </div>
                  )}
                  {galleryUploadBusy && (
                    <div className="absolute inset-0 bg-black/60 flex items-center justify-center text-xs font-medium text-white">
                      Mengunggah foto ke server...
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Unggah Foto dari Perangkat (JPG, PNG, WEBP — Maks. 8 MB)
                  </label>
                  <label className="flex items-center justify-center gap-2 px-4 py-3 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl bg-[#F6F7FA] dark:bg-[#0B0F17] hover:border-[#1A2B5E] dark:hover:border-indigo-500 cursor-pointer transition-colors text-xs font-medium text-slate-700 dark:text-slate-200">
                    <Upload className="w-4 h-4 text-[#1A2B5E] dark:text-indigo-400" />
                    <span>
                      {galleryUploadBusy ? 'Mengunggah...' : 'Pilih File Foto dari Komputer'}
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={galleryUploadBusy}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void handleGalleryFilePicked(file);
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                  </label>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Atau Pilih Foto Preset Kazyfi Library
                  </label>
                  <div className="grid grid-cols-5 gap-2">
                    {GALLERY_PRESETS.map((preset) => {
                      const selected = gallerySlideForm.imageUrl === preset.url;
                      return (
                        <button
                          key={preset.url}
                          type="button"
                          onClick={() =>
                            setGallerySlideForm((prev) => ({
                              ...prev,
                              imageUrl: preset.url,
                            }))
                          }
                          title={preset.label}
                          className={`relative aspect-video rounded-lg overflow-hidden border-2 transition-all cursor-pointer ${
                            selected
                              ? 'border-[#1A2B5E] dark:border-indigo-400 ring-2 ring-[#1A2B5E]/25'
                              : 'border-slate-200 dark:border-slate-700 opacity-80 hover:opacity-100'
                          }`}
                        >
                          <img
                            src={preset.url}
                            alt={preset.label}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Atau Masukkan URL Foto (https://)
                  </label>
                  <input
                    type="text"
                    value={gallerySlideForm.imageUrl}
                    onChange={(e) =>
                      setGallerySlideForm((prev) => ({
                        ...prev,
                        imageUrl: e.target.value,
                      }))
                    }
                    placeholder="https://... atau /api/gallery-images/..."
                    className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Judul / Keterangan Slide
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={gallerySlideForm.caption}
                      onChange={(e) =>
                        setGallerySlideForm((prev) => ({
                          ...prev,
                          caption: e.target.value,
                        }))
                      }
                      placeholder="Contoh: Atrium Utama Kazyfi Library"
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Deskripsi Alt Aksesibilitas
                    </label>
                    <input
                      type="text"
                      maxLength={180}
                      value={gallerySlideForm.alt}
                      onChange={(e) =>
                        setGallerySlideForm((prev) => ({
                          ...prev,
                          alt: e.target.value,
                        }))
                      }
                      placeholder="Deskripsi singkat foto"
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
                    />
                  </div>
                </div>

                {galleryModalError && (
                  <p className="text-xs text-red-600 dark:text-red-400">
                    {galleryModalError}
                  </p>
                )}

                <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={closeGallerySlideModal}
                    className="px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-400 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={gallerySaving || galleryUploadBusy}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#1A2B5E] hover:bg-[#132047] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {gallerySaving ? 'Menyimpan...' : 'Simpan & Terapkan ke Beranda'}
                    </span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // TAB 4: AUTOMATED REPORTING SYSTEM
  // =========================================================================
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200/90 dark:border-slate-800 no-print">
        <div>
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-slate-950 dark:text-slate-50">
            Sistem Pelaporan Otomatis
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Penjadwalan rekapitulasi sirkulasi otomatis, audit keterlambatan, cetak PDF, dan ekspor CSV.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ['Harian', 'Buat Laporan Harian'],
              ['Mingguan', 'Rekap Mingguan'],
              ['Audit Keterlambatan', 'Audit Keterlambatan'],
            ] as const
          ).map(([kind, label]) => (
            <button
              key={kind}
              type="button"
              disabled={reportBusy}
              onClick={async () => {
                setReportBusy(true);
                try {
                  await onGenerateReport(kind);
                } finally {
                  setReportBusy(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1A2B5E] hover:bg-[#132047] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Scheduler Configuration */}
      <div className="bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-xl p-5 no-print">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-2.5">
            <CalendarClock className="w-5 h-5 text-[#1A2B5E] dark:text-indigo-400" />
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Konfigurasi Jadwal Pelaporan Otomatis
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Jadwal berikutnya:{' '}
                <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  {formatDateTimeId(reportSchedule.nextRunAt)}
                </span>{' '}
                · Terakhir dijalankan:{' '}
                <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  {formatDateTimeId(reportSchedule.lastRunAt)}
                </span>
              </p>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={scheduleDraft.enabled}
              onChange={(e) =>
                setScheduleDraft({ ...scheduleDraft, enabled: e.target.checked })
              }
              className="w-4 h-4 accent-[#1A2B5E] dark:accent-indigo-500 rounded"
            />
            <span>Aktifkan Penjadwalan Otomatis</span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Frekuensi Otomatis
            </label>
            <select
              value={scheduleDraft.frequency}
              onChange={(e) =>
                setScheduleDraft({
                  ...scheduleDraft,
                  frequency: e.target.value as ReportFrequency,
                })
              }
              className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
            >
              <option value="daily">Harian (Setiap Hari)</option>
              <option value="weekly">Mingguan (Setiap 7 Hari)</option>
              <option value="monthly">Bulanan (Akhir Periode)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Jam Eksekusi Sistem
            </label>
            <select
              value={scheduleDraft.runHour}
              onChange={(e) =>
                setScheduleDraft({
                  ...scheduleDraft,
                  runHour: Number(e.target.value),
                })
              }
              className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1A2B5E] dark:focus:border-indigo-500"
            >
              {[8, 12, 17, 20, 23].map((h) => (
                <option key={h} value={h}>
                  Pukul {String(h).padStart(2, '0')}:00 WIB
                </option>
              ))}
            </select>
          </div>
          <div>
            <button
              type="button"
              disabled={reportBusy}
              onClick={async () => {
                setReportBusy(true);
                try {
                  await onUpdateSchedule(scheduleDraft);
                } finally {
                  setReportBusy(false);
                }
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Simpan Pengaturan Jadwal</span>
            </button>
          </div>
        </div>
      </div>

      {/* Report Archive + Detailed Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-xl overflow-hidden no-print">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Arsip Laporan
            </h3>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {reports.length} dokumen
            </span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[32rem] overflow-y-auto">
            {reports.map((rep) => {
              const isSelected = selectedReport?.id === rep.id;
              return (
                <button
                  key={rep.id}
                  type="button"
                  onClick={() => setSelectedReportId(rep.id)}
                  className={`w-full text-left px-5 py-3.5 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-indigo-50/80 dark:bg-indigo-950/50'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono tabular-nums text-[#1A2B5E] dark:text-indigo-400 font-medium">
                      {rep.reportCode}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {rep.trigger === 'auto' ? 'Otomatis' : 'Manual'}
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1 flex items-center justify-between">
                    <span className="truncate">{rep.title}</span>
                    <ArrowUpRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                    {formatDateTimeId(rep.generatedAt)} · {rep.generatedBy}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-7 bg-white dark:bg-[#111723] border border-slate-200/90 dark:border-slate-800 rounded-xl p-6">
          {selectedReport ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-200/90 dark:border-slate-800">
                <div>
                  <div className="text-xs font-mono tabular-nums text-[#1A2B5E] dark:text-indigo-400 font-medium">
                    {selectedReport.reportCode} · {selectedReport.kind}
                  </div>
                  <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-1">
                    {selectedReport.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Dibuat {formatDateTimeId(selectedReport.generatedAt)} oleh{' '}
                    {selectedReport.generatedBy}
                  </p>
                </div>
                <div className="flex items-center gap-2 no-print">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Cetak / PDF</span>
                  </button>
                  <button
                    type="button"
                    disabled={downloadingId === selectedReport.id}
                    onClick={() => handleDownloadCsv(selectedReport)}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1A2B5E] dark:bg-indigo-600 hover:bg-[#132047] dark:hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {downloadingId === selectedReport.id ? 'Mengunduh...' : 'Unduh CSV'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Metrics Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                <div className="p-3.5 bg-[#F6F7FA] dark:bg-[#0B0F17] rounded-xl border border-slate-200/80 dark:border-slate-800">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Utilisasi Koleksi
                  </div>
                  <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                    {selectedReport.metrics.utilizationRate}%
                  </div>
                </div>
                <div className="p-3.5 bg-[#F6F7FA] dark:bg-[#0B0F17] rounded-xl border border-slate-200/80 dark:border-slate-800">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Sirkulasi Periode
                  </div>
                  <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                    +{selectedReport.metrics.borrowedInPeriod} / -
                    {selectedReport.metrics.returnedInPeriod}
                  </div>
                </div>
                <div className="p-3.5 bg-[#F6F7FA] dark:bg-[#0B0F17] rounded-xl border border-slate-200/80 dark:border-slate-800">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Tepat Waktu</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                    {selectedReport.metrics.onTimeRate}%
                  </div>
                </div>
                <div className="p-3.5 bg-[#F6F7FA] dark:bg-[#0B0F17] rounded-xl border border-slate-200/80 dark:border-slate-800">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Pinjaman Aktif</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                    {selectedReport.metrics.activeLoans}
                  </div>
                </div>
                <div className="p-3.5 bg-[#F6F7FA] dark:bg-[#0B0F17] rounded-xl border border-slate-200/80 dark:border-slate-800">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Terlambat</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-red-600 dark:text-red-400 mt-1">
                    {selectedReport.metrics.overdueLoans}
                  </div>
                </div>
                <div className="p-3.5 bg-[#F6F7FA] dark:bg-[#0B0F17] rounded-xl border border-slate-200/80 dark:border-slate-800">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Denda Belum Lunas
                  </div>
                  <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                    {formatRupiah(selectedReport.metrics.totalAccruedFines)}
                  </div>
                </div>
              </div>

              {/* Overdue Snapshot */}
              <div>
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                  Daftar Keterlambatan pada Snapshot Laporan
                </h4>
                {selectedReport.overdueSnapshot.length > 0 ? (
                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                          <th className="py-2 px-3">Kode</th>
                          <th className="py-2 px-3">Buku</th>
                          <th className="py-2 px-3">Anggota</th>
                          <th className="py-2 px-3 text-right">Terlambat</th>
                          <th className="py-2 px-3 text-right">Denda</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {selectedReport.overdueSnapshot.map((ov) => (
                          <tr key={ov.loanCode}>
                            <td className="py-2 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {ov.loanCode}
                            </td>
                            <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">
                              {ov.bookTitle}
                            </td>
                            <td className="py-2 px-3 text-slate-600 dark:text-slate-300">
                              {ov.memberName}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-red-600 dark:text-red-400">
                              {ov.daysLate} hari
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                              {formatRupiah(ov.estimatedFine)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 py-3">
                    Tidak ada keterlambatan pengembalian pada periode laporan ini.
                  </p>
                )}
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-10 text-center">
              Pilih laporan di samping untuk melihat rincian statistik.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
