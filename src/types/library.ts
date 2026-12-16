export type UserRole = 'admin' | 'member';

export const BOOK_CATEGORIES = [
  'Filsafat & Sejarah',
  'Arsitektur & Desain',
  'Teknologi & Data',
  'Sastra & Fiksi',
  'Ekonomi & Bisnis',
  'Sains & Astronomi',
  'Pendidikan & Pedagogi',
  'Hukum & Politik',
  'Psikologi & Pengembangan Diri',
  'Kesehatan & Kedokteran',
  'Agama & Spiritualitas',
  'Seni, Musik & Budaya',
  'Bahasa & Linguistik',
  'Ensiklopedia & Referensi',
] as const;

export type BookCategory = (typeof BOOK_CATEGORIES)[number];

export interface Book {
  id: string;
  isbn: string;
  title: string;
  author: string;
  publisher: string;
  year: number;
  category: BookCategory;
  shelfCode: string;
  totalCopies: number;
  availableCopies: number;
  coverUrl: string;
  synopsis: string;
  sampleExcerpt?: string;
  barcodeCode?: string;
  hasPdf?: boolean;
  pdfFileName?: string;
  pdfFileSize?: number;
  pdfUpdatedAt?: string;
  borrowCount: number;
  ratingAvg?: number;
  ratingCount?: number;
  createdAt: string;
}

export interface HeroSlide {
  id: string;
  imageUrl: string;
  caption: string;
  alt: string;
  updatedAt: string;
}

export interface Member {
  id: string;
  memberCode: string;
  name: string;
  email: string;
  department: string;
  status: 'active' | 'suspended';
  bookmarkIds?: string[];
  joinedAt: string;
}

export type LoanStatus = 'pending_approval' | 'active' | 'overdue' | 'returned' | 'rejected';

export type FinePaymentMethod = 'bank_transfer' | 'qris';
export type FinePaymentStatus = 'unpaid' | 'pending_verification' | 'verified' | 'rejected';

export interface FinePaymentProof {
  method: FinePaymentMethod;
  channelLabel: string;
  referenceCode: string;
  proofImageDataUrl: string;
  proofFileName: string;
  payerName: string;
  notes?: string;
  submittedAt: string;
  verifiedAt?: string | null;
  verifiedBy?: string | null;
  rejectionReason?: string | null;
}

export interface Loan {
  id: string;
  loanCode: string;
  bookId: string;
  bookTitle: string;
  bookAuthor: string;
  bookIsbn: string;
  memberId: string;
  memberName: string;
  memberCode: string;
  borrowedAt: string;
  dueAt: string;
  returnedAt: string | null;
  requestedDurationDays?: 7 | 14;
  approvedAt?: string | null;
  approvedBy?: string | null;
  rejectedAt?: string | null;
  rejectedBy?: string | null;
  rejectionReason?: string | null;
  extendedCount: number;
  fineAmount: number;
  finePaid?: boolean;
  finePaymentStatus?: FinePaymentStatus;
  finePaymentProof?: FinePaymentProof | null;
  status: LoanStatus;
  notes?: string;
}

export type ReservationStatus = 'waiting' | 'ready' | 'fulfilled' | 'cancelled';

export interface Reservation {
  id: string;
  reservationCode: string;
  bookId: string;
  bookTitle: string;
  memberId: string;
  memberName: string;
  memberCode: string;
  status: ReservationStatus;
  createdAt: string;
  readyAt: string | null;
}

export interface BookReview {
  id: string;
  bookId: string;
  memberId: string;
  memberName: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export type ActivityType =
  | 'loan:created'
  | 'loan:approved'
  | 'loan:rejected'
  | 'loan:returned'
  | 'loan:extended'
  | 'fine:submitted'
  | 'fine:paid'
  | 'fine:rejected'
  | 'book:created'
  | 'book:updated'
  | 'book:pdf-updated'
  | 'book:deleted'
  | 'gallery:updated'
  | 'member:created'
  | 'member:updated'
  | 'member:deleted'
  | 'member:status'
  | 'reservation:created'
  | 'reservation:ready'
  | 'reservation:cancelled'
  | 'review:created'
  | 'report:generated';

export interface ActivityEvent {
  id: string;
  type: ActivityType;
  actorName: string;
  actorRole: UserRole | 'system';
  summary: string;
  detail: string;
  timestamp: string;
}

export type ReportFrequency = 'daily' | 'weekly' | 'monthly';
export type ReportKind = 'Harian' | 'Mingguan' | 'Bulanan' | 'Audit Keterlambatan' | 'Otomatis';

export interface ReportSchedule {
  enabled: boolean;
  frequency: ReportFrequency;
  runHour: number;
  lastRunAt: string | null;
  nextRunAt: string;
}

export interface AutomatedReport {
  id: string;
  reportCode: string;
  title: string;
  kind: ReportKind;
  trigger: 'auto' | 'manual';
  generatedBy: string;
  generatedAt: string;
  periodStart: string;
  periodEnd: string;
  metrics: {
    totalTitles: number;
    totalCopies: number;
    availableCopies: number;
    activeLoans: number;
    overdueLoans: number;
    returnedInPeriod: number;
    borrowedInPeriod: number;
    onTimeRate: number;
    utilizationRate: number;
    totalAccruedFines: number;
  };
  topBooks: Array<{
    bookId: string;
    title: string;
    author: string;
    borrowCount: number;
  }>;
  overdueSnapshot: Array<{
    loanCode: string;
    bookTitle: string;
    memberName: string;
    daysLate: number;
    estimatedFine: number;
  }>;
}

export interface DailyCirculationPoint {
  date: string;
  label: string;
  borrowed: number;
  returned: number;
}

export interface CategoryDistributionPoint {
  category: string;
  titles: number;
  totalCopies: number;
  borrowedCount: number;
}

export interface LibraryStatistics {
  totalTitles: number;
  totalCopies: number;
  availableCopies: number;
  activeLoansCount: number;
  overdueLoansCount: number;
  returnedLoansCount: number;
  activeMembersCount: number;
  waitingReservationsCount: number;
  utilizationRate: number;
  onTimeReturnRate: number;
  totalOutstandingFines: number;
  dailyTrend: DailyCirculationPoint[];
  categoryDistribution: CategoryDistributionPoint[];
  topBooks: Array<{
    id: string;
    title: string;
    author: string;
    category: string;
    borrowCount: number;
    availableCopies: number;
    totalCopies: number;
  }>;
}

export interface SessionInfo {
  token: string;
  role: UserRole;
  userId: string;
  name: string;
  email: string;
  code: string;
}

export interface AccessibilityPrefs {
  theme: 'light' | 'dark';
  fontScale: 'normal' | 'lg' | 'xl';
  highContrast: boolean;
  dyslexiaSpacing: boolean;
}

export type StorageMode = 'redis+blob' | 'redis' | 'blob' | 'local-fs' | 'ephemeral-tmp';

export interface LibraryBootstrapPayload {
  books: Book[];
  members: Member[];
  loans: Loan[];
  reservations: Reservation[];
  reviews: BookReview[];
  activities: ActivityEvent[];
  reports: AutomatedReport[];
  reportSchedule: ReportSchedule;
  stats: LibraryStatistics;
  connectedClients: number;
  heroSlides?: HeroSlide[];
  syncVersion?: number;
  isServerless?: boolean;
  storageMode?: StorageMode;
}
