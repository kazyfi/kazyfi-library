import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  BOOK_CATEGORIES,
  type ActivityEvent,
  type AutomatedReport,
  type Book,
  type BookCategory,
  type BookReview,
  type CategoryDistributionPoint,
  type DailyCirculationPoint,
  type FinePaymentMethod,
  type FinePaymentProof,
  type HeroSlide,
  type LibraryStatistics,
  type Loan,
  type Member,
  type ReportFrequency,
  type ReportKind,
  type ReportSchedule,
  type Reservation,
  type UserRole,
} from '../src/types/library.ts';
import { createStorageBackend, type StorageBackend } from './storage.ts';

dotenv.config();

const FINE_PER_DAY = 2000;
const MAX_ACTIVE_LOANS_PER_MEMBER = 3;
const MAX_PDF_BYTES = 12 * 1024 * 1024;
const MAX_COVER_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_GALLERY_IMAGE_BYTES = 8 * 1024 * 1024;
const IS_VERCEL = process.env.VERCEL === '1';
const DATA_DIR = IS_VERCEL
  ? path.resolve('/tmp', 'kazyfi-library-data')
  : path.resolve(process.cwd(), 'data');
const PDF_DIR = path.resolve(DATA_DIR, 'pdfs');

function resolveSessionSecret(): string {
  const explicit = (process.env.SESSION_SECRET || '').trim();
  if (explicit) return explicit;
  const seedParts = [
    process.env.ADMIN_USERNAME || '',
    process.env.ADMIN_PASSWORD || '',
    process.env.BLOB_READ_WRITE_TOKEN || '',
    process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '',
    process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || '',
    'kazyfi-library-session-v1',
  ].join(':');
  return crypto.createHash('sha256').update(seedParts, 'utf-8').digest('hex');
}

const SESSION_SECRET = resolveSessionSecret();

interface AdminCredential {
  username: string;
  passwordHash: string;
  salt: string;
  updatedAt: string;
}

interface MemberCredential {
  passwordHash: string;
  salt: string;
  updatedAt: string;
}

interface DatabaseState {
  books: Book[];
  members: Member[];
  loans: Loan[];
  reservations: Reservation[];
  reviews: BookReview[];
  activities: ActivityEvent[];
  reports: AutomatedReport[];
  reportSchedule: ReportSchedule;
  heroSlides?: HeroSlide[];
  adminCredential?: AdminCredential | null;
  memberCredentials?: Record<string, MemberCredential>;
  seededIndonesianNovelsV1?: boolean;
  seededBookPdfsV1?: boolean;
}

interface SessionPayload {
  role: UserRole;
  userId: string;
  name: string;
  email: string;
  code: string;
  exp: number;
}

interface AuthenticatedRequest extends Request {
  session?: SessionPayload;
}

const VALID_CATEGORIES: BookCategory[] = [...BOOK_CATEGORIES];

const DEFAULT_COVER_BY_CATEGORY: Record<BookCategory, string> = {
  'Filsafat & Sejarah': '/src/assets/images/cover_filsafat_nusantara_1795659500953.jpg',
  'Arsitektur & Desain': '/src/assets/images/cover_arsitektur_tropis_1795659501240.jpg',
  'Teknologi & Data': '/src/assets/images/cover_algoritma_data_1795659501461.jpg',
  'Sastra & Fiksi': '/src/assets/images/cover_sastra_senja_1795659501618.jpg',
  'Ekonomi & Bisnis': '/src/assets/images/cover_ekonomi_hijau_1795659501820.jpg',
  'Sains & Astronomi': '/src/assets/images/cover_astronomi_kosmos_1795659502173.jpg',
  'Pendidikan & Pedagogi': '/src/assets/images/cover_filsafat_nusantara_1795659500953.jpg',
  'Hukum & Politik': '/src/assets/images/cover_ekonomi_hijau_1795659501820.jpg',
  'Psikologi & Pengembangan Diri': '/src/assets/images/cover_sastra_senja_1795659501618.jpg',
  'Kesehatan & Kedokteran': '/src/assets/images/cover_astronomi_kosmos_1795659502173.jpg',
  'Agama & Spiritualitas': '/src/assets/images/cover_filsafat_nusantara_1795659500953.jpg',
  'Seni, Musik & Budaya': '/src/assets/images/cover_arsitektur_tropis_1795659501240.jpg',
  'Bahasa & Linguistik': '/src/assets/images/cover_sastra_senja_1795659501618.jpg',
  'Ensiklopedia & Referensi': '/src/assets/images/cover_algoritma_data_1795659501461.jpg',
};

function sanitizeBookCoverUrl(rawCover: unknown): string | null {
  if (typeof rawCover !== 'string') return null;
  const trimmed = rawCover.trim();
  if (!trimmed) return null;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/.test(trimmed)) {
    return trimmed.length <= 900_000 ? trimmed.replace(/\s+/g, '') : null;
  }
  if (/^\/api\/(?:cover|gallery)-images\/(?:cov|gal)-[a-zA-Z0-9_-]{4,40}\.(?:jpg|jpeg|png|webp)$/.test(trimmed)) {
    return trimmed;
  }
  if (/^\/(?:src\/)?assets\/(?:images|covers)\/[A-Za-z0-9_.-]+\.(?:jpg|jpeg|png|webp|svg)$/.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.length <= 2000) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.toString();
      }
    } catch {
      return null;
    }
  }
  return null;
}

function getDefaultHeroSlides(): HeroSlide[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'sl-001',
      imageUrl: '/src/assets/images/hero_kazyfi_library_hall_1795706793499.jpg',
      caption: 'Atrium Utama Kazyfi Library',
      alt: 'Atrium utama perpustakaan digital modern Kazyfi Library',
      updatedAt: now,
    },
    {
      id: 'sl-002',
      imageUrl: '/src/assets/images/hero_indonesian_literature_archive_1797425233485.jpg',
      caption: 'Galeri Sastra & Arsip Nusantara',
      alt: 'Rak koleksi sastra Indonesia dan arsip pustaka dengan pencahayaan alami',
      updatedAt: now,
    },
    {
      id: 'sl-003',
      imageUrl: '/src/assets/images/hero_digital_study_commons_1797425233433.jpg',
      caption: 'Ruang Studi & Kolaborasi Digital',
      alt: 'Ruang studi bersama dan fasilitas literasi digital kampus',
      updatedAt: now,
    },
    {
      id: 'sl-004',
      imageUrl: '/src/assets/images/reading_room_digital_1795706794486.jpg',
      caption: 'Ruang Baca Virtual Interaktif',
      alt: 'Ruang Baca Virtual dengan fasilitas naskah digital dan audio',
      updatedAt: now,
    },
    {
      id: 'sl-005',
      imageUrl: '/src/assets/images/hero_quiet_reading_alcove_1797425234638.jpg',
      caption: 'Sudut Baca & Riset Mandiri',
      alt: 'Sudut baca tenang dengan pencahayaan pagi dan pemandangan taman',
      updatedAt: now,
    },
  ];
}

function sanitizeGalleryImageUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (/^\/api\/gallery-images\/gal-[a-zA-Z0-9_-]{4,40}\.(?:jpg|jpeg|png|webp)$/.test(trimmed)) {
    return trimmed;
  }
  if (/^\/(?:src\/)?assets\/(?:images|covers)\/[A-Za-z0-9_.-]+\.(?:jpg|jpeg|png|webp)$/.test(trimmed)) {
    return trimmed;
  }
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return trimmed.length <= 1_800_000 ? trimmed : null;
  }
  if (trimmed.length <= 500) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.toString();
      }
    } catch {
      return null;
    }
  }
  return null;
}

function detectImageFormatFromBuffer(buf: Buffer): { ext: 'png' | 'jpg' | 'webp'; mime: string } | null {
  if (buf.length < 12) return null;
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

function resolveCoverFileName(fileName: string): string | null {
  if (!/^cov-[a-zA-Z0-9_-]{4,40}\.(?:jpg|jpeg|png|webp)$/.test(fileName)) {
    return null;
  }
  return fileName;
}

function resolveGalleryFileName(fileName: string): string | null {
  if (!/^gal-[a-zA-Z0-9_-]{4,40}\.(?:jpg|jpeg|png|webp)$/.test(fileName)) {
    return null;
  }
  return fileName;
}

function resolveBookPdfPath(bookId: string): string | null {
  if (!/^bk-[a-zA-Z0-9_-]{1,32}$/.test(bookId)) return null;
  const resolved = path.resolve(PDF_DIR, `${bookId}.pdf`);
  if (!resolved.startsWith(PDF_DIR + path.sep)) return null;
  return resolved;
}

function sanitizePdfDisplayName(rawName: unknown, fallbackId: string): string {
  const base =
    typeof rawName === 'string'
      ? path
          .basename(rawName.trim())
          .replace(/[^a-zA-Z0-9._ -]/g, '_')
          .slice(0, 100)
      : '';
  if (!base) return `${fallbackId}.pdf`;
  return base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`;
}

function toAsciiPdfText(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[\u2014\u2013]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapLines(text: string, maxChars: number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxChars) {
      current = `${current} ${w}`;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function createSampleBookPdfBuffer(book: Book): Buffer {
  const contentOps: string[] = [
    '0.10 0.17 0.37 rg',
    '48 740 499 58 re f',
    '1 1 1 rg',
    'BT /F2 11 Tf 64 776 Td (KAZYFI LIBRARY - EDISI BACA VIRTUAL RESMI) Tj ET',
    'BT /F1 9 Tf 64 756 Td (Akses Digital Terverifikasi - Dokumen Koleksi Anggota) Tj ET',
    '0.08 0.10 0.14 rg',
  ];

  let y = 706;
  for (const titleLine of wrapLines(book.title, 48).slice(0, 2)) {
    contentOps.push(`BT /F2 16 Tf 48 ${y} Td (${toAsciiPdfText(titleLine)}) Tj ET`);
    y -= 22;
  }
  contentOps.push(
    `BT /F1 10.5 Tf 48 ${y} Td (${toAsciiPdfText(`${book.author} | ${book.publisher}, ${book.year}`)}) Tj ET`
  );
  y -= 16;
  contentOps.push(
    `BT /F1 9.5 Tf 48 ${y} Td (${toAsciiPdfText(`Kategori: ${book.category} | ISBN: ${book.isbn} | Rak: ${book.shelfCode}`)}) Tj ET`
  );
  y -= 14;
  contentOps.push(`0.82 0.85 0.90 RG 1 w 48 ${y} m 547 ${y} l S`);
  y -= 24;

  contentOps.push(`0.10 0.17 0.37 rg BT /F2 11 Tf 48 ${y} Td (SINOPSIS KOLEKSI) Tj ET 0.12 0.15 0.20 rg`);
  y -= 18;
  for (const line of wrapLines(book.synopsis, 82)) {
    if (y < 90) break;
    contentOps.push(`BT /F1 10.5 Tf 48 ${y} Td (${toAsciiPdfText(line)}) Tj ET`);
    y -= 15;
  }

  y -= 14;
  contentOps.push(`0.10 0.17 0.37 rg BT /F2 11 Tf 48 ${y} Td (NASKAH BACAAN DIGITAL) Tj ET 0.12 0.15 0.20 rg`);
  y -= 18;
  const excerptText = book.sampleExcerpt || book.synopsis;
  for (const line of wrapLines(excerptText, 82)) {
    if (y < 90) break;
    contentOps.push(`BT /F1 10.5 Tf 48 ${y} Td (${toAsciiPdfText(line)}) Tj ET`);
    y -= 15;
  }

  contentOps.push('0.45 0.50 0.58 rg BT /F1 8.5 Tf 48 48 Td (Kazyfi Library Digital Reading Room - Hak Akses Terlindungi untuk Peminjam Ter-ACC) Tj ET');

  const streamBody = contentOps.join('\n');
  const streamLen = Buffer.byteLength(streamBody, 'latin1');

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${streamLen} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

const FLAGSHIP_SAMPLE_PDF_IDS = ['bk-001', 'bk-009', 'bk-010', 'bk-013'] as const;

function ensureSeededBookPdfs(state: DatabaseState, writeToLocalFs: boolean = true): boolean {
  let changed = false;
  try {
    if (writeToLocalFs) {
      fs.mkdirSync(PDF_DIR, { recursive: true });
    }
    for (const bookId of FLAGSHIP_SAMPLE_PDF_IDS) {
      const book = state.books.find((b) => b.id === bookId);
      if (!book) continue;
      if (writeToLocalFs) {
        const pdfPath = resolveBookPdfPath(book.id);
        if (pdfPath && !fs.existsSync(pdfPath)) {
          const buf = createSampleBookPdfBuffer(book);
          fs.writeFileSync(pdfPath, buf);
          book.hasPdf = true;
          book.pdfFileName = sanitizePdfDisplayName(
            book.title.replace(/\s+/g, '-').toLowerCase(),
            book.id
          );
          book.pdfFileSize = buf.length;
          book.pdfUpdatedAt = book.pdfUpdatedAt || new Date().toISOString();
          changed = true;
          continue;
        }
      }
      if (!book.hasPdf) {
        const buf = createSampleBookPdfBuffer(book);
        book.hasPdf = true;
        book.pdfFileName = sanitizePdfDisplayName(
          book.title.replace(/\s+/g, '-').toLowerCase(),
          book.id
        );
        book.pdfFileSize = buf.length;
        book.pdfUpdatedAt = book.pdfUpdatedAt || new Date().toISOString();
        changed = true;
      }
    }
  } catch {
    // Gracefully skip if filesystem is read-only
  }
  return changed;
}

const DEFAULT_EXCERPTS: Record<string, string> = {
  'bk-001':
    'Bab 1 — Cakrawala Bahari: Sebelum peta-peta modern digambar dengan proyeksi garis lintang, para pelaut Nusantara membaca arah angin muson, warna arus selat, dan gugus bintang sebagai satu sistem pengetahuan hidup yang diwariskan lintas generasi.',
  'bk-002':
    'Bab 1 — Bernapas Bersama Iklim: Bangunan di garis khatulistiwa tidak dirancang untuk melawan matahari dan hujan tropis, melainkan bernegosiasi melalui teritisan lebar, kisi-kisi kayu yang menyaring silau, serta halaman dalam yang mengalirkan udara sejuk.',
  'bk-003':
    'Bab 1 — Konsistensi dalam Skala Besar: Ketika jutaan permintaan datang bersamaan ke simpul yang tersebar secara geografis, keandalan sistem bukan lagi sekadar soal kecepatan prosesor, melainkan bagaimana struktur data menjaga keteraturan tanpa mengorbankan ketersediaan.',
  'bk-004':
    'Bagian Pertama — Laci Arsip Nomor Tujuh: Setiap sore pukul lima, ketika kapal penyeberangan terakhir merapat di dermaga barat, Damar membuka laci arsip kayu jati dan menata surat-surat lama yang tintanya masih menyimpan bau garam laut.',
  'bk-005':
    'Bab 1 — Melampaui Ekonomi Linear: Selama satu abad terakhir, industri beroperasi dalam pola ambil-olah-buang. Model sirkular membalik logika tersebut dengan memperlakukan limbah sebagai bahan baku bernilai tinggi yang memperpanjang umur ekosistem.',
  'bk-006':
    'Bab 1 — Mengukur Jarak Bintang: Cahaya yang menyentuh lensa observatorium malam ini telah menempuh perjalanan ribuan tahun melintasi ruang hampa, membawa rekaman komposisi kimia dan sejarah evolusi galaksi jauh.',
  'bk-007':
    'Bab 1 — Arsitektur Berbasis Kejadian: Dalam sistem informasi modern, mencatat perubahan keadaan sebagai aliran kejadian yang tidak dapat diubah memberi transparansi audit penuh sekaligus memampukan pembaruan antarmuka secara seketika.',
  'bk-008':
    'Bab 1 — Ruang Bersama di Tengah Kota: Alun-alun, selasar pasar, dan taman tepi sungai di Asia Tenggara selalu menjadi ruang demokratis tempat warga lintas usia dan latar belakang bertemu tanpa sekat ekonomi.',
  'bk-009':
    'Bab 1 — Sepuluh Murid Pertama: Pagi itu halaman sekolah Muhammadiyah di Belitung terasa tegang menunggu murid kesepuluh agar sekolah tua yang hampir roboh itu tidak ditutup, sementara langit timur perlahan membuka cahayanya.',
  'bk-010':
    'Bab 1 — Catatan Harian Seorang Terpelajar: Di pengujung abad ke-19, Minke belajar bahwa pena dan gagasan sanggup mengguncang tatanan kolonial jauh lebih kuat daripada sekadar kemarahan yang tak terucap.',
  'bk-011':
    'Bagian Pembuka — Radar Neptunus: Kugy melipat kertas tipis menjadi perahu kecil dan menghanyutkannya di aliran sungai, percaya bahwa setiap doa dan rahasia hati memiliki jalannya sendiri menuju samudra.',
  'bk-012':
    'Bab 1 — Halimunda di Tepi Laut: Di kota pelabuhan kecil yang dipenuhi kisah kelam sekaligus keajaiban, sejarah keluarga Dewi Ayu berputar melintasi masa kolonial, pendudukan, hingga kemerdekaan.',
  'bk-013':
    'Prolog — Di Dasar Samudra: Namaku Biru Laut; di bawah permukaan air yang sunyi dan dingin, aku menghitung waktu sembari mengingat aroma masakan ibu, tumpukan buku terlarang, dan sahabat-sahabatku.',
  'bk-014':
    'Bab 1 — Man Jadda Wajada: Di bawah menara masjid Pondok Madani yang menjulang ke langit senja, lima sahabat menatap awan yang membentuk benua-benua jauh, berjanji menaklukkan dunia dengan ilmu.',
  'bk-015':
    'Bab 1 — Tentang Mengingat dan Melupakan: Lail berdiri di ruang terapi saraf abad ke-21, menimbang apakah kenangan tentang Esok dan hujan yang mempertemukan mereka pantas dihapus demi ketenangan hati.',
  'bk-016':
    'Catatan Milea — Jalan Buah Batu 1990: Bandung waktu itu masih sejuk oleh gerimis sore ketika seorang siswa bermotor tua mendekat dan melontarkan ramalan jenaka bahwa kami akan bertemu di kantin.',
  'bk-017':
    'Bagian Pertama — Paris, 1965: Dimas Suryo tidak pernah menyangka perjalanan jurnalistiknya menuju Chili akan terhenti di Paris dan menjadikannya eksil politik yang merindukan aroma tanah air.',
  'bk-018':
    'Bagian Awal — Tabah dan Arif: Tak ada yang lebih tabah dari hujan bulan Juni, yang diam-diam menunda rintik rindunya kepada pohon berbunga itu hingga waktu merangkai jawabannya sendiri.',
  'bk-019':
    'Kisah Pertama — Tiara dan Secangkir Ben: Di kedai Filosofi Kopi, Ben meracik setiap biji nusantara seperti mencari rumus kehidupan yang sempurna, hingga suatu tantangan sederhana mengubah cara pandangnya.',
  'bk-020':
    'Bab 1 — Padang di Awal Abad: Sitti Nurbaya dan Samsulbahri menumbuhkan harapan di tepian pantai Padang sebelum utang budi dan kuasa Datuk Meringgih memisahkan jalan hidup mereka.',
};

function daysFromNow(offsetDays: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return date.toISOString();
}

function calculateDaysLate(dueAtIso: string, referenceDate: Date = new Date()): number {
  const dueTime = new Date(dueAtIso).getTime();
  const diffMs = referenceDate.getTime() - dueTime;
  if (diffMs <= 0) return 0;
  return Math.floor(diffMs / (1000 * 60 * 60 * 24));
}

function reconcileLoansAndBooks(
  state: DatabaseState,
  options?: { syncLocalPdfFs?: boolean }
): void {
  const now = new Date();
  const activeCountByBook = new Map<string, number>();

  for (const loan of state.loans) {
    if (loan.status === 'rejected') {
      continue;
    }
    if (loan.status === 'pending_approval') {
      loan.fineAmount = 0;
      continue;
    }
    if (loan.returnedAt) {
      loan.status = 'returned';
      continue;
    }
    const lateDays = calculateDaysLate(loan.dueAt, now);
    if (lateDays > 0) {
      loan.status = 'overdue';
      if (!loan.finePaid) {
        loan.fineAmount = lateDays * FINE_PER_DAY;
      }
    } else {
      loan.status = 'active';
      loan.fineAmount = 0;
    }
    activeCountByBook.set(loan.bookId, (activeCountByBook.get(loan.bookId) ?? 0) + 1);
  }

  const reviewStats = new Map<string, { sum: number; count: number }>();
  for (const rev of state.reviews) {
    const prev = reviewStats.get(rev.bookId) ?? { sum: 0, count: 0 };
    prev.sum += rev.rating;
    prev.count += 1;
    reviewStats.set(rev.bookId, prev);
  }

  const syncLocalPdfFs = options?.syncLocalPdfFs === true;

  for (const book of state.books) {
    const activeBorrowed = activeCountByBook.get(book.id) ?? 0;
    book.availableCopies = Math.max(0, book.totalCopies - activeBorrowed);
    if (!book.sampleExcerpt) {
      book.sampleExcerpt =
        DEFAULT_EXCERPTS[book.id] ||
        `Cuplikan Pembuka — ${book.title}: ${book.synopsis}`;
    }
    if (syncLocalPdfFs) {
      const pdfPath = resolveBookPdfPath(book.id);
      if (pdfPath && fs.existsSync(pdfPath)) {
        book.hasPdf = true;
        if (!book.pdfFileSize) {
          try {
            book.pdfFileSize = fs.statSync(pdfPath).size;
          } catch {
            // ignore
          }
        }
        if (!book.pdfFileName) {
          book.pdfFileName = `${book.id}.pdf`;
        }
      } else {
        book.hasPdf = false;
      }
    } else {
      book.hasPdf = Boolean(book.hasPdf);
    }
    const rStat = reviewStats.get(book.id);
    book.ratingCount = rStat?.count ?? 0;
    book.ratingAvg = rStat && rStat.count > 0 ? Number((rStat.sum / rStat.count).toFixed(1)) : 0;
  }
}

function computeStatistics(
  state: DatabaseState,
  options?: { syncLocalPdfFs?: boolean }
): LibraryStatistics {
  reconcileLoansAndBooks(state, options);
  const totalTitles = state.books.length;
  const totalCopies = state.books.reduce((sum, b) => sum + b.totalCopies, 0);
  const availableCopies = state.books.reduce((sum, b) => sum + b.availableCopies, 0);
  const activeLoans = state.loans.filter((l) => l.status === 'active' || l.status === 'overdue');
  const overdueLoans = state.loans.filter((l) => l.status === 'overdue');
  const returnedLoans = state.loans.filter((l) => l.status === 'returned');
  const activeMembersCount = state.members.filter((m) => m.status === 'active').length;
  const waitingReservationsCount = state.reservations.filter(
    (r) => r.status === 'waiting' || r.status === 'ready'
  ).length;

  const borrowedCopies = Math.max(0, totalCopies - availableCopies);
  const utilizationRate = totalCopies > 0 ? Math.round((borrowedCopies / totalCopies) * 100) : 0;

  const onTimeReturns = returnedLoans.filter((l) => l.fineAmount === 0).length;
  const onTimeReturnRate =
    returnedLoans.length > 0 ? Math.round((onTimeReturns / returnedLoans.length) * 100) : 100;

  const totalOutstandingFines = state.loans
    .filter((l) => !l.finePaid && l.fineAmount > 0)
    .reduce((sum, l) => sum + l.fineAmount, 0);

  const dailyTrend: DailyCirculationPoint[] = [];
  const dayFormatter = new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: 'numeric' });
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - i);
    const nextD = new Date(d);
    nextD.setDate(d.getDate() + 1);
    const dayKey = d.toISOString().slice(0, 10);

    const borrowed = state.loans.filter((l) => {
      const t = new Date(l.borrowedAt).getTime();
      return t >= d.getTime() && t < nextD.getTime();
    }).length;

    const returned = state.loans.filter((l) => {
      if (!l.returnedAt) return false;
      const t = new Date(l.returnedAt).getTime();
      return t >= d.getTime() && t < nextD.getTime();
    }).length;

    dailyTrend.push({
      date: dayKey,
      label: dayFormatter.format(d),
      borrowed,
      returned,
    });
  }

  const catMap = new Map<string, CategoryDistributionPoint>();
  for (const cat of VALID_CATEGORIES) {
    catMap.set(cat, { category: cat, titles: 0, totalCopies: 0, borrowedCount: 0 });
  }
  for (const book of state.books) {
    const entry = catMap.get(book.category) ?? {
      category: book.category,
      titles: 0,
      totalCopies: 0,
      borrowedCount: 0,
    };
    entry.titles += 1;
    entry.totalCopies += book.totalCopies;
    entry.borrowedCount += book.borrowCount;
    catMap.set(book.category, entry);
  }
  const categoryDistribution = Array.from(catMap.values()).filter((c) => c.titles > 0);

  const topBooks = [...state.books]
    .sort((a, b) => b.borrowCount - a.borrowCount)
    .slice(0, 5)
    .map((b) => ({
      id: b.id,
      title: b.title,
      author: b.author,
      category: b.category,
      borrowCount: b.borrowCount,
      availableCopies: b.availableCopies,
      totalCopies: b.totalCopies,
    }));

  return {
    totalTitles,
    totalCopies,
    availableCopies,
    activeLoansCount: activeLoans.length,
    overdueLoansCount: overdueLoans.length,
    returnedLoansCount: returnedLoans.length,
    activeMembersCount,
    waitingReservationsCount,
    utilizationRate,
    onTimeReturnRate,
    totalOutstandingFines,
    dailyTrend,
    categoryDistribution,
    topBooks,
  };
}

function buildReportSnapshot(
  state: DatabaseState,
  kind: ReportKind,
  trigger: 'auto' | 'manual',
  generatedBy: string
): AutomatedReport {
  const now = new Date();
  const stats = computeStatistics(state);
  const periodDays = kind === 'Bulanan' ? 30 : kind === 'Mingguan' ? 7 : 1;
  const periodStartDate = new Date(now);
  periodStartDate.setDate(now.getDate() - periodDays);

  const borrowedInPeriod = state.loans.filter(
    (l) => new Date(l.borrowedAt).getTime() >= periodStartDate.getTime()
  ).length;
  const returnedInPeriod = state.loans.filter(
    (l) => l.returnedAt && new Date(l.returnedAt).getTime() >= periodStartDate.getTime()
  ).length;

  const overdueSnapshot = state.loans
    .filter((l) => l.status === 'overdue')
    .map((l) => ({
      loanCode: l.loanCode,
      bookTitle: l.bookTitle,
      memberName: l.memberName,
      daysLate: calculateDaysLate(l.dueAt, now),
      estimatedFine: l.fineAmount,
    }));

  const reportNum = String(state.reports.length + 1).padStart(3, '0');
  const datePart = now.toISOString().slice(0, 10).replace(/-/g, '');

  const kindLabelMap: Record<ReportKind, string> = {
    Harian: 'Laporan Sirkulasi Harian',
    Mingguan: 'Laporan Rekapitulasi Mingguan',
    Bulanan: 'Laporan Statistik Bulanan',
    'Audit Keterlambatan': 'Audit Keterlambatan & Denda',
    Otomatis: 'Laporan Otomatis Terjadwal',
  };

  return {
    id: `rep-${crypto.randomUUID().slice(0, 8)}`,
    reportCode: `LAP-${datePart}-${reportNum}`,
    title: kindLabelMap[kind],
    kind,
    trigger,
    generatedBy,
    generatedAt: now.toISOString(),
    periodStart: periodStartDate.toISOString(),
    periodEnd: now.toISOString(),
    metrics: {
      totalTitles: stats.totalTitles,
      totalCopies: stats.totalCopies,
      availableCopies: stats.availableCopies,
      activeLoans: stats.activeLoansCount,
      overdueLoans: stats.overdueLoansCount,
      returnedInPeriod,
      borrowedInPeriod,
      onTimeRate: stats.onTimeReturnRate,
      utilizationRate: stats.utilizationRate,
      totalAccruedFines: stats.totalOutstandingFines,
    },
    topBooks: stats.topBooks.slice(0, 3).map((b) => ({
      bookId: b.id,
      title: b.title,
      author: b.author,
      borrowCount: b.borrowCount,
    })),
    overdueSnapshot,
  };
}

function createInitialSeedState(): DatabaseState {
  const books: Book[] = [
    {
      id: 'bk-001',
      isbn: '978-602-481-104-2',
      title: 'Sejarah Pemikiran Nusantara',
      author: 'Prof. Dr. Hendra Wijaya',
      publisher: 'Pustaka Cendekia',
      year: 2023,
      category: 'Filsafat & Sejarah',
      shelfCode: 'RAK-A1',
      totalCopies: 5,
      availableCopies: 3,
      coverUrl: '/src/assets/images/cover_filsafat_nusantara_1795659500953.jpg',
      synopsis:
        'Penelusuran mendalam mengenai perkembangan gagasan maritim, etika sosial, dan tradisi intelektual di kepulauan Nusantara dari abad ke-14 hingga era modern.',
      sampleExcerpt: DEFAULT_EXCERPTS['bk-001'],
      borrowCount: 28,
      createdAt: daysFromNow(-120),
    },
    {
      id: 'bk-002',
      isbn: '978-602-851-392-0',
      title: 'Arsitektur Tropis Kontemporer',
      author: 'Ar. Larasati Kusuma',
      publisher: 'Balai Rupa Press',
      year: 2024,
      category: 'Arsitektur & Desain',
      shelfCode: 'RAK-B2',
      totalCopies: 4,
      availableCopies: 3,
      coverUrl: '/src/assets/images/cover_arsitektur_tropis_1795659501240.jpg',
      synopsis:
        'Kajian prinsip ventilasi silang, pencahayaan alami, serta material lokal berkelanjutan dalam perancangan ruang publik dan hunian iklim khatulistiwa.',
      sampleExcerpt: DEFAULT_EXCERPTS['bk-002'],
      borrowCount: 19,
      createdAt: daysFromNow(-95),
    },
    {
      id: 'bk-003',
      isbn: '978-623-712-084-5',
      title: 'Struktur Data & Algoritma Terdistribusi',
      author: 'Dr. Bagas Pradipta',
      publisher: 'Informatika Mandiri',
      year: 2025,
      category: 'Teknologi & Data',
      shelfCode: 'RAK-C4',
      totalCopies: 6,
      availableCopies: 4,
      coverUrl: '/src/assets/images/cover_algoritma_data_1795659501461.jpg',
      synopsis:
        'Panduan praktis perancangan struktur graf, indeks pencarian, konsistensi terdistribusi, serta optimasi komputasi berskala besar.',
      sampleExcerpt: DEFAULT_EXCERPTS['bk-003'],
      borrowCount: 34,
      createdAt: daysFromNow(-80),
    },
    {
      id: 'bk-004',
      isbn: '978-602-039-441-8',
      title: 'Senja di Pelabuhan Sunyi',
      author: 'Ratna Sari Dewi',
      publisher: 'Lentera Aksara',
      year: 2022,
      category: 'Sastra & Fiksi',
      shelfCode: 'RAK-D1',
      totalCopies: 4,
      availableCopies: 3,
      coverUrl: '/src/assets/images/cover_sastra_senja_1795659501618.jpg',
      synopsis:
        'Novel sastra tentang perjalanan seorang pustakawan pesisir yang merawat arsip surat-surat tua dan ingatan kolektif kota pelabuhan.',
      sampleExcerpt: DEFAULT_EXCERPTS['bk-004'],
      borrowCount: 25,
      createdAt: daysFromNow(-70),
    },
    {
      id: 'bk-005',
      isbn: '978-623-554-210-1',
      title: 'Ekonomi Sirkular & Kebijakan Hijau',
      author: 'Dr. Aditya Mahendra',
      publisher: 'Gema Ekonomi',
      year: 2024,
      category: 'Ekonomi & Bisnis',
      shelfCode: 'RAK-E3',
      totalCopies: 3,
      availableCopies: 2,
      coverUrl: '/src/assets/images/cover_ekonomi_hijau_1795659501820.jpg',
      synopsis:
        'Analisis transisi energi, rantai pasok rendah karbon, dan instrumen pembiayaan berkelanjutan untuk negara berkembang.',
      sampleExcerpt: DEFAULT_EXCERPTS['bk-005'],
      borrowCount: 16,
      createdAt: daysFromNow(-55),
    },
    {
      id: 'bk-006',
      isbn: '978-602-424-882-7',
      title: 'Peta Kosmos & Mekanika Langit',
      author: 'Prof. Nirmala Putra',
      publisher: 'Observatorium Nusantara',
      year: 2025,
      category: 'Sains & Astronomi',
      shelfCode: 'RAK-F1',
      totalCopies: 4,
      availableCopies: 4,
      coverUrl: '/src/assets/images/cover_astronomi_kosmos_1795659502173.jpg',
      synopsis:
        'Pengantar astrofisika observasional, dinamika orbit planet, dan pemetaan katalog bintang di belahan langit selatan.',
      sampleExcerpt: DEFAULT_EXCERPTS['bk-006'],
      borrowCount: 21,
      createdAt: daysFromNow(-40),
    },
    {
      id: 'bk-007',
      isbn: '978-623-008-551-9',
      title: 'Sistem Basis Data Modern & Arsitektur Event',
      author: 'Dimas Setiawan, M.Kom.',
      publisher: 'Informatika Mandiri',
      year: 2024,
      category: 'Teknologi & Data',
      shelfCode: 'RAK-C2',
      totalCopies: 3,
      availableCopies: 2,
      coverUrl: '/src/assets/images/cover_algoritma_data_1795659501461.jpg',
      synopsis:
        'Membahas pemodelan data transaksional, replikasi real-time, serta strategi audit log untuk sistem informasi organisasi.',
      sampleExcerpt: DEFAULT_EXCERPTS['bk-007'],
      borrowCount: 22,
      createdAt: daysFromNow(-30),
    },
    {
      id: 'bk-008',
      isbn: '978-602-199-731-4',
      title: 'Tata Kota & Ruang Komunal Asia Tenggara',
      author: 'Ir. Kemal Santoso',
      publisher: 'Balai Rupa Press',
      year: 2021,
      category: 'Arsitektur & Desain',
      shelfCode: 'RAK-B5',
      totalCopies: 2,
      availableCopies: 2,
      coverUrl: '/src/assets/images/cover_arsitektur_tropis_1795659501240.jpg',
      synopsis:
        'Studi komparatif ruang terbuka hijau, koridor pejalan kaki, dan revitalisasi kawasan bersejarah di kota-kota Asia Tenggara.',
      sampleExcerpt: DEFAULT_EXCERPTS['bk-008'],
      borrowCount: 12,
      createdAt: daysFromNow(-20),
    },
    {
      id: 'bk-009',
      isbn: '978-979-306-279-2',
      title: 'Laskar Pelangi',
      author: 'Andrea Hirata',
      publisher: 'Bentang Pustaka',
      year: 2005,
      category: 'Sastra & Fiksi',
      shelfCode: 'RAK-D2',
      totalCopies: 6,
      availableCopies: 6,
      coverUrl: '/src/assets/images/cover_laskar_pelangi_1797421176681.jpg',
      synopsis:
        'Kisah inspiratif sepuluh anak Belitung di SD Muhammadiyah yang berjuang mengejar mimpi dengan penuh persahabatan, ketekunan, dan harapan di tengah keterbatasan.',
      sampleExcerpt: DEFAULT_EXCERPTS['bk-009'],
      borrowCount: 46,
      createdAt: daysFromNow(-18),
    },
    {
      id: 'bk-010',
      isbn: '978-979-973-123-4',
      title: 'Bumi Manusia',
      author: 'Pramoedya Ananta Toer',
      publisher: 'Lentera Dipantara',
      year: 1980,
      category: 'Sastra & Fiksi',
      shelfCode: 'RAK-D3',
      totalCopies: 5,
      availableCopies: 5,
      coverUrl: '/src/assets/images/cover_bumi_manusia_1797421177446.jpg',
      synopsis:
        'Roman sejarah tetralogi Pulau Buru tentang Minke, pemuda pribumi terpelajar yang menghadapi ketimpangan kolonial Hindia Belanda bersama Nyai Ontosoroh dan Annelies.',
      sampleExcerpt: DEFAULT_EXCERPTS['bk-010'],
      borrowCount: 44,
      createdAt: daysFromNow(-17),
    },
    {
      id: 'bk-011',
      isbn: '978-979-122-778-0',
      title: 'Perahu Kertas',
      author: 'Dee Lestari',
      publisher: 'Bentang Pustaka',
      year: 2009,
      category: 'Sastra & Fiksi',
      shelfCode: 'RAK-D4',
      totalCopies: 5,
      availableCopies: 5,
      coverUrl: '/src/assets/images/cover_perahu_kertas_1797421175770.jpg',
      synopsis:
        'Perjalanan Kugy dan Keenan menemukan jati diri di antara dunia dongeng, seni lukis, persahabatan, dan cinta yang menempuh arus waktu seperti perahu kertas.',
      sampleExcerpt: DEFAULT_EXCERPTS['bk-011'],
      borrowCount: 38,
      createdAt: daysFromNow(-16),
    },
    {
      id: 'bk-012',
      isbn: '978-602-031-258-3',
      title: 'Cantik Itu Luka',
      author: 'Eka Kurniawan',
      publisher: 'Gramedia Pustaka Utama',
      year: 2002,
      category: 'Sastra & Fiksi',
      shelfCode: 'RAK-D5',
      totalCopies: 4,
      availableCopies: 4,
      coverUrl: '/src/assets/images/cover_cantik_itu_luka_1797421177764.jpg',
      synopsis:
        'Karya sastra realisme magis yang memadukan tragedi sejarah Indonesia, mitos pesisir, dan kisah keluarga Dewi Ayu di kota imajiner Halimunda.',
      sampleExcerpt: DEFAULT_EXCERPTS['bk-012'],
      borrowCount: 35,
      createdAt: daysFromNow(-15),
    },
    {
      id: 'bk-013',
      isbn: '978-602-424-694-5',
      title: 'Laut Bercerita',
      author: 'Leila S. Chudori',
      publisher: 'Kepustakaan Populer Gramedia',
      year: 2017,
      category: 'Sastra & Fiksi',
      shelfCode: 'RAK-D6',
      totalCopies: 6,
      availableCopies: 6,
      coverUrl: '/src/assets/images/cover_laut_bercerita_1797421176226.jpg',
      synopsis:
        'Novel menyentuh tentang perjuangan aktivis mahasiswa tahun 1998, persahabatan Biru Laut bersama rekan-rekannya, serta keteguhan keluarga yang terus mencari keadilan.',
      sampleExcerpt: DEFAULT_EXCERPTS['bk-013'],
      borrowCount: 49,
      createdAt: daysFromNow(-14),
    },
    {
      id: 'bk-014',
      isbn: '978-979-224-861-6',
      title: 'Negeri 5 Menara',
      author: 'Ahmad Fuadi',
      publisher: 'Gramedia Pustaka Utama',
      year: 2009,
      category: 'Sastra & Fiksi',
      shelfCode: 'RAK-D7',
      totalCopies: 5,
      availableCopies: 5,
      coverUrl: '/src/assets/images/cover_negeri_5_menara_1797421176186.jpg',
      synopsis:
        'Kisah Alif dan lima sahabatnya menimba ilmu di Pondok Madani dengan semangat man jadda wajada—siapa yang bersungguh-sungguh pasti akan berhasil.',
      sampleExcerpt: DEFAULT_EXCERPTS['bk-014'],
      borrowCount: 37,
      createdAt: daysFromNow(-13),
    },
    {
      id: 'bk-015',
      isbn: '978-602-032-478-4',
      title: 'Hujan',
      author: 'Tere Liye',
      publisher: 'Gramedia Pustaka Utama',
      year: 2016,
      category: 'Sastra & Fiksi',
      shelfCode: 'RAK-D8',
      totalCopies: 5,
      availableCopies: 5,
      coverUrl: '/assets/covers/hujan_tere_liye.svg',
      synopsis:
        'Kisah persahabatan, bencana alam, dan teknologi penghapus memori antara Lail dan Esok di dunia masa depan yang penuh pengorbanan serta ketegaran.',
      sampleExcerpt: DEFAULT_EXCERPTS['bk-015'],
      borrowCount: 33,
      createdAt: daysFromNow(-12),
    },
    {
      id: 'bk-016',
      isbn: '978-602-787-041-3',
      title: 'Dilan: Dia Adalah Dilanku Tahun 1990',
      author: 'Pidi Baiq',
      publisher: 'Pastel Books',
      year: 2014,
      category: 'Sastra & Fiksi',
      shelfCode: 'RAK-D9',
      totalCopies: 4,
      availableCopies: 4,
      coverUrl: '/assets/covers/dilan_1990.svg',
      synopsis:
        'Nostalgia masa SMA di Bandung tahun 1990 melalui sudut pandang Milea tentang sosok Dilan yang unik, puitis, jenaka, dan tak terduga.',
      sampleExcerpt: DEFAULT_EXCERPTS['bk-016'],
      borrowCount: 31,
      createdAt: daysFromNow(-11),
    },
    {
      id: 'bk-017',
      isbn: '978-979-910-515-8',
      title: 'Pulang',
      author: 'Leila S. Chudori',
      publisher: 'Kepustakaan Populer Gramedia',
      year: 2012,
      category: 'Sastra & Fiksi',
      shelfCode: 'RAK-D10',
      totalCopies: 4,
      availableCopies: 4,
      coverUrl: '/assets/covers/pulang_leila_chudori.svg',
      synopsis:
        'Drama keluarga lintas generasi para eksil Indonesia di Paris pascaperistiwa 1965, mengisahkan rindu akan tanah air, identitas, dan makna kata pulang.',
      sampleExcerpt: DEFAULT_EXCERPTS['bk-017'],
      borrowCount: 29,
      createdAt: daysFromNow(-10),
    },
    {
      id: 'bk-018',
      isbn: '978-602-031-843-1',
      title: 'Hujan Bulan Juni',
      author: 'Sapardi Djoko Damono',
      publisher: 'Gramedia Pustaka Utama',
      year: 2015,
      category: 'Sastra & Fiksi',
      shelfCode: 'RAK-D11',
      totalCopies: 4,
      availableCopies: 4,
      coverUrl: '/assets/covers/hujan_bulan_juni.svg',
      synopsis:
        'Novel liris pengembangan puisi ikonik karya Sapardi Djoko Damono tentang kisah cinta Sarwono dan Pingkan yang berbalut budaya Jawa, Manado, dan Jepang.',
      sampleExcerpt: DEFAULT_EXCERPTS['bk-018'],
      borrowCount: 27,
      createdAt: daysFromNow(-9),
    },
    {
      id: 'bk-019',
      isbn: '978-979-306-291-4',
      title: 'Filosofi Kopi',
      author: 'Dee Lestari',
      publisher: 'Bentang Pustaka',
      year: 2006,
      category: 'Sastra & Fiksi',
      shelfCode: 'RAK-D12',
      totalCopies: 4,
      availableCopies: 4,
      coverUrl: '/assets/covers/filosofi_kopi.svg',
      synopsis:
        'Kumpulan cerita bernuansa reflektif tentang pencarian makna kesempurnaan hidup melalui racikan kopi Ben dan Jody serta renungan puitis tentang cinta dan takdir.',
      sampleExcerpt: DEFAULT_EXCERPTS['bk-019'],
      borrowCount: 26,
      createdAt: daysFromNow(-8),
    },
    {
      id: 'bk-020',
      isbn: '978-979-407-167-0',
      title: 'Sitti Nurbaya: Kasih Tak Sampai',
      author: 'Marah Rusli',
      publisher: 'Balai Pustaka',
      year: 1922,
      category: 'Sastra & Fiksi',
      shelfCode: 'RAK-D13',
      totalCopies: 4,
      availableCopies: 4,
      coverUrl: '/assets/covers/sitti_nurbaya.svg',
      synopsis:
        'Karya sastra klasik Angkatan Balai Pustaka yang memotret benturan tradisi adat, kehormatan keluarga, dan cinta sejati antara Sitti Nurbaya dan Samsulbahri.',
      sampleExcerpt: DEFAULT_EXCERPTS['bk-020'],
      borrowCount: 24,
      createdAt: daysFromNow(-7),
    },
  ];

  const members: Member[] = [
    {
      id: 'mem-001',
      memberCode: 'AGT-2026-001',
      name: 'Budi Santoso',
      email: 'budi.santoso@kazyfilibrary.id',
      department: 'Teknik Informatika',
      status: 'active',
      bookmarkIds: ['bk-002', 'bk-006'],
      joinedAt: daysFromNow(-180),
    },
    {
      id: 'mem-002',
      memberCode: 'AGT-2026-002',
      name: 'Nadia Putri',
      email: 'nadia.putri@kazyfilibrary.id',
      department: 'Arsitektur',
      status: 'active',
      bookmarkIds: ['bk-001', 'bk-008'],
      joinedAt: daysFromNow(-145),
    },
    {
      id: 'mem-003',
      memberCode: 'AGT-2026-003',
      name: 'Raka Pratama',
      email: 'raka.pratama@kazyfilibrary.id',
      department: 'Ilmu Ekonomi',
      status: 'active',
      bookmarkIds: ['bk-005'],
      joinedAt: daysFromNow(-90),
    },
    {
      id: 'mem-004',
      memberCode: 'AGT-2026-004',
      name: 'Dewi Anggraini',
      email: 'dewi.anggraini@kazyfilibrary.id',
      department: 'Sastra Indonesia',
      status: 'active',
      bookmarkIds: ['bk-004'],
      joinedAt: daysFromNow(-60),
    },
  ];

  const loans: Loan[] = [
    {
      id: 'ln-001',
      loanCode: 'PJM-2611-001',
      bookId: 'bk-001',
      bookTitle: 'Sejarah Pemikiran Nusantara',
      bookAuthor: 'Prof. Dr. Hendra Wijaya',
      bookIsbn: '978-602-481-104-2',
      memberId: 'mem-001',
      memberName: 'Budi Santoso',
      memberCode: 'AGT-2026-001',
      borrowedAt: daysFromNow(-4),
      dueAt: daysFromNow(3),
      returnedAt: null,
      extendedCount: 0,
      fineAmount: 0,
      finePaid: false,
      status: 'active',
    },
    {
      id: 'ln-002',
      loanCode: 'PJM-2611-002',
      bookId: 'bk-003',
      bookTitle: 'Struktur Data & Algoritma Terdistribusi',
      bookAuthor: 'Dr. Bagas Pradipta',
      bookIsbn: '978-623-712-084-5',
      memberId: 'mem-001',
      memberName: 'Budi Santoso',
      memberCode: 'AGT-2026-001',
      borrowedAt: daysFromNow(-10),
      dueAt: daysFromNow(-3),
      returnedAt: null,
      extendedCount: 0,
      fineAmount: 6000,
      finePaid: false,
      status: 'overdue',
    },
    {
      id: 'ln-003',
      loanCode: 'PJM-2611-003',
      bookId: 'bk-002',
      bookTitle: 'Arsitektur Tropis Kontemporer',
      bookAuthor: 'Ar. Larasati Kusuma',
      bookIsbn: '978-602-851-392-0',
      memberId: 'mem-002',
      memberName: 'Nadia Putri',
      memberCode: 'AGT-2026-002',
      borrowedAt: daysFromNow(-2),
      dueAt: daysFromNow(5),
      returnedAt: null,
      extendedCount: 0,
      fineAmount: 0,
      finePaid: false,
      status: 'active',
    },
    {
      id: 'ln-004',
      loanCode: 'PJM-2611-004',
      bookId: 'bk-004',
      bookTitle: 'Senja di Pelabuhan Sunyi',
      bookAuthor: 'Ratna Sari Dewi',
      bookIsbn: '978-602-039-441-8',
      memberId: 'mem-004',
      memberName: 'Dewi Anggraini',
      memberCode: 'AGT-2026-004',
      borrowedAt: daysFromNow(-1),
      dueAt: daysFromNow(6),
      returnedAt: null,
      extendedCount: 0,
      fineAmount: 0,
      finePaid: false,
      status: 'active',
    },
    {
      id: 'ln-005',
      loanCode: 'PJM-2611-005',
      bookId: 'bk-005',
      bookTitle: 'Ekonomi Sirkular & Kebijakan Hijau',
      bookAuthor: 'Dr. Aditya Mahendra',
      bookIsbn: '978-623-554-210-1',
      memberId: 'mem-003',
      memberName: 'Raka Pratama',
      memberCode: 'AGT-2026-003',
      borrowedAt: daysFromNow(-9),
      dueAt: daysFromNow(-2),
      returnedAt: null,
      extendedCount: 0,
      fineAmount: 4000,
      finePaid: false,
      status: 'overdue',
    },
    {
      id: 'ln-006',
      loanCode: 'PJM-2611-006',
      bookId: 'bk-007',
      bookTitle: 'Sistem Basis Data Modern & Arsitektur Event',
      bookAuthor: 'Dimas Setiawan, M.Kom.',
      bookIsbn: '978-623-008-551-9',
      memberId: 'mem-002',
      memberName: 'Nadia Putri',
      memberCode: 'AGT-2026-002',
      borrowedAt: daysFromNow(-3),
      dueAt: daysFromNow(11),
      returnedAt: null,
      extendedCount: 1,
      fineAmount: 0,
      finePaid: false,
      status: 'active',
    },
    {
      id: 'ln-007',
      loanCode: 'PJM-2611-007',
      bookId: 'bk-001',
      bookTitle: 'Sejarah Pemikiran Nusantara',
      bookAuthor: 'Prof. Dr. Hendra Wijaya',
      bookIsbn: '978-602-481-104-2',
      memberId: 'mem-003',
      memberName: 'Raka Pratama',
      memberCode: 'AGT-2026-003',
      borrowedAt: daysFromNow(-5),
      dueAt: daysFromNow(2),
      returnedAt: null,
      extendedCount: 0,
      fineAmount: 0,
      finePaid: false,
      status: 'active',
    },
    {
      id: 'ln-008',
      loanCode: 'PJM-2611-008',
      bookId: 'bk-003',
      bookTitle: 'Struktur Data & Algoritma Terdistribusi',
      bookAuthor: 'Dr. Bagas Pradipta',
      bookIsbn: '978-623-712-084-5',
      memberId: 'mem-004',
      memberName: 'Dewi Anggraini',
      memberCode: 'AGT-2026-004',
      borrowedAt: daysFromNow(-1),
      dueAt: daysFromNow(6),
      returnedAt: null,
      extendedCount: 0,
      fineAmount: 0,
      finePaid: false,
      status: 'active',
    },
    {
      id: 'ln-009',
      loanCode: 'PJM-2611-009',
      bookId: 'bk-006',
      bookTitle: 'Peta Kosmos & Mekanika Langit',
      bookAuthor: 'Prof. Nirmala Putra',
      bookIsbn: '978-602-424-882-7',
      memberId: 'mem-001',
      memberName: 'Budi Santoso',
      memberCode: 'AGT-2026-001',
      borrowedAt: daysFromNow(-6),
      dueAt: daysFromNow(1),
      returnedAt: daysFromNow(-1),
      extendedCount: 0,
      fineAmount: 0,
      finePaid: false,
      status: 'returned',
    },
    {
      id: 'ln-010',
      loanCode: 'PJM-2611-010',
      bookId: 'bk-008',
      bookTitle: 'Tata Kota & Ruang Komunal Asia Tenggara',
      bookAuthor: 'Ir. Kemal Santoso',
      bookIsbn: '978-602-199-731-4',
      memberId: 'mem-002',
      memberName: 'Nadia Putri',
      memberCode: 'AGT-2026-002',
      borrowedAt: daysFromNow(-5),
      dueAt: daysFromNow(2),
      returnedAt: daysFromNow(-2),
      extendedCount: 0,
      fineAmount: 0,
      finePaid: false,
      status: 'returned',
    },
    {
      id: 'ln-011',
      loanCode: 'PJM-2611-011',
      bookId: 'bk-004',
      bookTitle: 'Senja di Pelabuhan Sunyi',
      bookAuthor: 'Ratna Sari Dewi',
      bookIsbn: '978-602-039-441-8',
      memberId: 'mem-003',
      memberName: 'Raka Pratama',
      memberCode: 'AGT-2026-003',
      borrowedAt: daysFromNow(-4),
      dueAt: daysFromNow(3),
      returnedAt: daysFromNow(0),
      extendedCount: 0,
      fineAmount: 0,
      finePaid: false,
      status: 'returned',
    },
    {
      id: 'ln-012',
      loanCode: 'PJM-2611-012',
      bookId: 'bk-007',
      bookTitle: 'Sistem Basis Data Modern & Arsitektur Event',
      bookAuthor: 'Dimas Setiawan, M.Kom.',
      bookIsbn: '978-623-008-551-9',
      memberId: 'mem-001',
      memberName: 'Budi Santoso',
      memberCode: 'AGT-2026-001',
      borrowedAt: daysFromNow(-3),
      dueAt: daysFromNow(4),
      returnedAt: daysFromNow(0),
      extendedCount: 0,
      fineAmount: 0,
      finePaid: false,
      status: 'returned',
    },
  ];

  const reviews: BookReview[] = [
    {
      id: 'rev-001',
      bookId: 'bk-001',
      memberId: 'mem-002',
      memberName: 'Nadia Putri',
      rating: 5,
      comment: 'Referensi sejarah intelektual Nusantara yang sangat jernih dan tertata rapi.',
      createdAt: daysFromNow(-12),
    },
    {
      id: 'rev-002',
      bookId: 'bk-003',
      memberId: 'mem-001',
      memberName: 'Budi Santoso',
      rating: 5,
      comment: 'Penjelasan graf terdistribusi mudah dipahami dan langsung relevan dengan praktik.',
      createdAt: daysFromNow(-8),
    },
    {
      id: 'rev-003',
      bookId: 'bk-004',
      memberId: 'mem-003',
      memberName: 'Raka Pratama',
      rating: 4,
      comment: 'Prosa yang tenang dan puitis, cocok dibaca pada akhir pekan.',
      createdAt: daysFromNow(-2),
    },
    {
      id: 'rev-004',
      bookId: 'bk-006',
      memberId: 'mem-001',
      memberName: 'Budi Santoso',
      rating: 5,
      comment: 'Ilustrasi mekanika orbitnya membantu memahami peta langit selatan.',
      createdAt: daysFromNow(-1),
    },
    {
      id: 'rev-005',
      bookId: 'bk-009',
      memberId: 'mem-004',
      memberName: 'Dewi Anggraini',
      rating: 5,
      comment: 'Kisah Laskar Pelangi selalu menghangatkan hati dan penuh semangat pendidikan.',
      createdAt: daysFromNow(-3),
    },
    {
      id: 'rev-006',
      bookId: 'bk-013',
      memberId: 'mem-002',
      memberName: 'Nadia Putri',
      rating: 5,
      comment: 'Penuturan Laut Bercerita sangat emosional, kuat secara sejarah, dan sulit dilupakan.',
      createdAt: daysFromNow(-2),
    },
    {
      id: 'rev-007',
      bookId: 'bk-010',
      memberId: 'mem-001',
      memberName: 'Budi Santoso',
      rating: 5,
      comment: 'Karya monumental Pramoedya yang wajib dibaca oleh setiap pencinta sastra Indonesia.',
      createdAt: daysFromNow(-1),
    },
  ];

  const reservations: Reservation[] = [];

  const activities: ActivityEvent[] = [
    {
      id: 'act-001',
      type: 'loan:returned',
      actorName: 'Budi Santoso',
      actorRole: 'member',
      summary: 'Pengembalian tepat waktu: Sistem Basis Data Modern & Arsitektur Event',
      detail: 'Kode PJM-2611-012 · Denda Rp 0',
      timestamp: daysFromNow(0),
    },
    {
      id: 'act-002',
      type: 'loan:created',
      actorName: 'Dewi Anggraini',
      actorRole: 'member',
      summary: 'Peminjaman baru: Struktur Data & Algoritma Terdistribusi',
      detail: 'Kode PJM-2611-008 · Durasi 7 hari',
      timestamp: daysFromNow(-1),
    },
    {
      id: 'act-003',
      type: 'loan:created',
      actorName: 'Nadia Putri',
      actorRole: 'member',
      summary: 'Peminjaman baru: Arsitektur Tropis Kontemporer',
      detail: 'Kode PJM-2611-003 · Durasi 7 hari',
      timestamp: daysFromNow(-2),
    },
    {
      id: 'act-004',
      type: 'loan:extended',
      actorName: 'Nadia Putri',
      actorRole: 'member',
      summary: 'Perpanjangan masa pinjam (+7 hari): Sistem Basis Data Modern & Arsitektur Event',
      detail: 'Kode PJM-2611-006',
      timestamp: daysFromNow(-2),
    },
  ];

  const reportSchedule: ReportSchedule = {
    enabled: true,
    frequency: 'daily',
    runHour: 17,
    lastRunAt: daysFromNow(-1),
    nextRunAt: daysFromNow(1),
  };

  const initialState: DatabaseState = {
    books,
    members,
    loans,
    reservations,
    reviews,
    activities,
    reports: [],
    reportSchedule,
    heroSlides: getDefaultHeroSlides(),
    adminCredential: null,
    memberCredentials: {},
    seededIndonesianNovelsV1: true,
    seededBookPdfsV1: true,
  };

  ensureSeededBookPdfs(initialState);
  reconcileLoansAndBooks(initialState);
  initialState.reports.push(
    buildReportSnapshot(initialState, 'Harian', 'auto', 'Penjadwal Otomatis Sistem')
  );

  return initialState;
}

async function normalizeLoadedState(
  rawState: Partial<DatabaseState>,
  options?: { syncLocalPdfFs?: boolean }
): Promise<DatabaseState> {
  const seed = createInitialSeedState();
  const rawAdmin = rawState.adminCredential;
  const adminCredential: AdminCredential | null =
    rawAdmin &&
    typeof rawAdmin.username === 'string' &&
    typeof rawAdmin.passwordHash === 'string' &&
    typeof rawAdmin.salt === 'string'
      ? rawAdmin
      : null;

  const memberCredentials: Record<string, MemberCredential> = {};
  if (rawState.memberCredentials && typeof rawState.memberCredentials === 'object') {
    for (const [id, cred] of Object.entries(rawState.memberCredentials)) {
      if (
        cred &&
        typeof cred.passwordHash === 'string' &&
        typeof cred.salt === 'string'
      ) {
        memberCredentials[id] = cred;
      }
    }
  }

  const books = Array.isArray(rawState.books) ? [...rawState.books] : [...seed.books];
  const needsNovelPackMigration = !rawState.seededIndonesianNovelsV1;
  if (needsNovelPackMigration) {
    const existingIds = new Set(books.map((b) => b.id));
    for (const seededBook of seed.books) {
      if (!existingIds.has(seededBook.id)) {
        books.push(seededBook);
      }
    }
  }

  const reviews = Array.isArray(rawState.reviews) ? [...rawState.reviews] : [...seed.reviews];
  if (needsNovelPackMigration) {
    const existingReviewIds = new Set(reviews.map((r) => r.id));
    for (const seededReview of seed.reviews) {
      if (!existingReviewIds.has(seededReview.id)) {
        reviews.push(seededReview);
      }
    }
  }

  const state: DatabaseState = {
    books,
    members: Array.isArray(rawState.members)
      ? rawState.members.map((m) => ({
          ...m,
          bookmarkIds: Array.isArray(m.bookmarkIds) ? m.bookmarkIds : [],
        }))
      : seed.members,
    loans: Array.isArray(rawState.loans)
      ? rawState.loans.map((l) => ({
          ...l,
          finePaid: Boolean(l.finePaid),
          finePaymentStatus: l.finePaid
            ? 'verified'
            : l.finePaymentStatus ?? 'unpaid',
          finePaymentProof: l.finePaymentProof ?? null,
        }))
      : seed.loans,
    reservations: Array.isArray(rawState.reservations) ? rawState.reservations : [],
    reviews,
    activities: Array.isArray(rawState.activities) ? rawState.activities : seed.activities,
    reports: Array.isArray(rawState.reports) ? rawState.reports : seed.reports,
    reportSchedule: rawState.reportSchedule ?? seed.reportSchedule,
    heroSlides:
      Array.isArray(rawState.heroSlides) && rawState.heroSlides.length > 0
        ? rawState.heroSlides
            .map((slide, idx) => {
              const safeUrl = sanitizeGalleryImageUrl(slide?.imageUrl);
              if (!safeUrl) return null;
              return {
                id:
                  typeof slide?.id === 'string' && slide.id.trim()
                    ? slide.id.trim().slice(0, 40)
                    : `sl-${idx + 1}`,
                imageUrl: safeUrl,
                caption: sanitizeText(slide?.caption, 100) || `Galeri Kazyfi ${idx + 1}`,
                alt:
                  sanitizeText(slide?.alt, 180) ||
                  sanitizeText(slide?.caption, 100) ||
                  'Galeri Kazyfi Library',
                updatedAt:
                  typeof slide?.updatedAt === 'string'
                    ? slide.updatedAt
                    : new Date().toISOString(),
              } satisfies HeroSlide;
            })
            .filter((s): s is HeroSlide => Boolean(s))
        : seed.heroSlides,
    adminCredential,
    memberCredentials,
    seededIndonesianNovelsV1: true,
    seededBookPdfsV1: Boolean(rawState.seededBookPdfsV1),
  };
  if (!state.heroSlides || state.heroSlides.length === 0) {
    state.heroSlides = getDefaultHeroSlides();
  }
  if (!rawState.seededBookPdfsV1) {
    ensureSeededBookPdfs(state, options?.syncLocalPdfFs === true);
    state.seededBookPdfsV1 = true;
  }
  reconcileLoansAndBooks(state, options);
  return state;
}

function asyncHandler(
  fn: (req: AuthenticatedRequest, res: Response, next: NextFunction) => Promise<void> | void
) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function decodeImageDataUrl(rawInput: string): { buffer: Buffer; ext: 'png' | 'jpg' | 'webp'; mime: string } | null {
  const match = /^data:image\/(?:png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(rawInput.trim());
  if (!match) return null;
  const buf = Buffer.from(match[1].replace(/\s+/g, ''), 'base64');
  if (buf.length < 32 || buf.length > MAX_COVER_IMAGE_BYTES) return null;
  const detected = detectImageFormatFromBuffer(buf);
  if (!detected) return null;
  return { buffer: buf, ext: detected.ext, mime: detected.mime };
}

function extractManagedCoverFileName(coverUrl?: string | null): string | null {
  if (!coverUrl || typeof coverUrl !== 'string') return null;
  const cleanUrl = coverUrl.split('?')[0];
  if (!cleanUrl.startsWith('/api/cover-images/')) return null;
  return resolveCoverFileName(cleanUrl.slice('/api/cover-images/'.length));
}

function signSessionToken(payload: SessionPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as SessionPayload;
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sesi autentikasi diperlukan.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Token sesi tidak valid atau kedaluwarsa.' });
    return;
  }
  req.session = payload;
  next();
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.session || req.session.role !== 'admin') {
    res.status(403).json({ error: 'Akses khusus Administrator Pustakawan.' });
    return;
  }
  next();
}

function computeNextRunAt(frequency: ReportFrequency, runHour: number): string {
  const next = new Date();
  next.setMinutes(0, 0, 0);
  next.setHours(runHour);
  if (next.getTime() <= Date.now()) {
    if (frequency === 'daily') next.setDate(next.getDate() + 1);
    else if (frequency === 'weekly') next.setDate(next.getDate() + 7);
    else next.setMonth(next.getMonth() + 1);
  }
  return next.toISOString();
}

function sanitizeText(input: unknown, maxLen: number): string {
  if (typeof input !== 'string') return '';
  return input.trim().slice(0, maxLen);
}

function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

function formatAdminDisplayName(username: string): string {
  return (
    username
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ') || 'Administrator'
  );
}

function hashAdminPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const digestA = crypto.createHmac('sha256', SESSION_SECRET).update(a, 'utf-8').digest();
  const digestB = crypto.createHmac('sha256', SESSION_SECRET).update(b, 'utf-8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

function getAdminAuthConfig(state: DatabaseState): {
  configured: boolean;
  source: 'env' | 'claimed' | 'unconfigured';
  envUsername?: string;
  envPassword?: string;
  claimed?: AdminCredential;
} {
  const envUsername = (process.env.ADMIN_USERNAME || '').trim();
  const envPassword = process.env.ADMIN_PASSWORD || '';
  if (envUsername && envPassword) {
    return { configured: true, source: 'env', envUsername, envPassword };
  }
  if (
    state.adminCredential?.username &&
    state.adminCredential?.passwordHash &&
    state.adminCredential?.salt
  ) {
    return { configured: true, source: 'claimed', claimed: state.adminCredential };
  }
  return { configured: false, source: 'unconfigured' };
}

function issueAdminSessionResponse(username: string) {
  const payload: SessionPayload = {
    role: 'admin',
    userId: 'adm-001',
    name: formatAdminDisplayName(username),
    email: 'admin@kazyfilibrary.id',
    code: 'ADMIN-KAZYFI',
    exp: Date.now() + 1000 * 60 * 60 * 12,
  };
  const token = signSessionToken(payload);
  return {
    token,
    role: payload.role,
    userId: payload.userId,
    name: payload.name,
    email: payload.email,
    code: payload.code,
  };
}

export function createApiApp(options?: { enableBackgroundScheduler?: boolean }) {
  const storage: StorageBackend = createStorageBackend({
    isVercel: IS_VERCEL,
    dataDir: DATA_DIR,
  });
  let db: DatabaseState = createInitialSeedState();
  let currentSyncVersion = 1;
  let initialized = false;
  let initPromise: Promise<void> | null = null;

  async function seedFlagshipPdfsInStorage(state: DatabaseState): Promise<void> {
    for (const bookId of FLAGSHIP_SAMPLE_PDF_IDS) {
      const book = state.books.find((b) => b.id === bookId);
      if (!book) continue;
      try {
        const exists = await storage.hasPdf(book.id);
        if (!exists) {
          const buf = createSampleBookPdfBuffer(book);
          await storage.savePdf(book.id, buf);
          book.hasPdf = true;
          book.pdfFileName =
            book.pdfFileName ||
            sanitizePdfDisplayName(book.title.replace(/\s+/g, '-').toLowerCase(), book.id);
          book.pdfFileSize = buf.length;
          book.pdfUpdatedAt = book.pdfUpdatedAt || new Date().toISOString();
        }
      } catch {
        // Non-fatal: GET /api/books/:id/pdf also has on-the-fly fallback for flagship books
      }
    }
  }

  function mergeById<T extends { id: string }>(preferred: T[], existing: T[]): T[] {
    const seen = new Set(preferred.map((item) => item.id));
    return [...preferred, ...existing.filter((item) => !seen.has(item.id))];
  }

  async function syncBundledAssetsToStorage(
    bundle: NonNullable<ReturnType<StorageBackend['getBundledSnapshot']>>,
    bundledBooks: Book[]
  ): Promise<void> {
    if (!storage.isPersistent) return;
    for (const fileName of bundle.coverFiles) {
      const asset = storage.getBundledCoverImage(fileName);
      if (asset) {
        await storage.saveCoverImage(fileName, asset.buffer, asset.mime);
      }
    }
    for (const fileName of bundle.galleryFiles) {
      const asset = storage.getBundledGalleryImage(fileName);
      if (asset) {
        await storage.saveGalleryImage(fileName, asset.buffer, asset.mime);
      }
    }
    const bundledPdfSet = new Set(bundle.pdfFiles);
    for (const fileName of bundle.pdfFiles) {
      const bookId = fileName.replace(/\.pdf$/i, '');
      const buf = storage.getBundledPdf(bookId);
      if (buf) {
        await storage.savePdf(bookId, buf);
      }
    }
    for (const book of bundledBooks) {
      if (!book.hasPdf && !bundledPdfSet.has(`${book.id}.pdf`)) {
        await storage.deletePdf(book.id);
      }
    }
  }

  async function ensureInitialized(): Promise<void> {
    if (initialized) return;
    if (!initPromise) {
      initPromise = (async () => {
        try {
          const loaded = await storage.loadDbState();
          const bundle = storage.getBundledSnapshot();

          if (bundle && bundle.state && typeof bundle.state === 'object') {
            const storedFp = await storage.getBundledFingerprintMarker();
            const rawBundle = bundle.state as Partial<DatabaseState>;

            if (!loaded.state || typeof loaded.state !== 'object') {
              const normalizedBundle = await normalizeLoadedState(rawBundle, {
                syncLocalPdfFs: false,
              });
              await syncBundledAssetsToStorage(bundle, normalizedBundle.books);
              if (!rawBundle.seededIndonesianNovelsV1 || !rawBundle.seededBookPdfsV1) {
                await seedFlagshipPdfsInStorage(normalizedBundle);
              }
              reconcileLoansAndBooks(normalizedBundle, { syncLocalPdfFs: false });
              db = normalizedBundle;
              currentSyncVersion = Math.max(1, bundle.version, loaded.version);
              await storage.saveDbState(db, currentSyncVersion);
              await storage.setBundledFingerprintMarker(bundle.fingerprint);
              return;
            }

            if (storedFp !== bundle.fingerprint) {
              const liveState = await normalizeLoadedState(loaded.state as Partial<DatabaseState>, {
                syncLocalPdfFs: false,
              });
              const bundleState = await normalizeLoadedState(rawBundle, {
                syncLocalPdfFs: false,
              });
              await syncBundledAssetsToStorage(bundle, bundleState.books);

              const merged: DatabaseState = {
                ...liveState,
                ...bundleState,
                books: bundleState.books,
                heroSlides: bundleState.heroSlides ?? liveState.heroSlides,
                members: mergeById(bundleState.members, liveState.members),
                loans: mergeById(bundleState.loans, liveState.loans),
                reservations: mergeById(bundleState.reservations, liveState.reservations),
                reviews: mergeById(bundleState.reviews, liveState.reviews),
                reports: mergeById(bundleState.reports, liveState.reports),
                activities: mergeById(bundleState.activities, liveState.activities).slice(0, 60),
                reportSchedule: bundleState.reportSchedule ?? liveState.reportSchedule,
                adminCredential: liveState.adminCredential ?? bundleState.adminCredential ?? null,
                memberCredentials: {
                  ...(bundleState.memberCredentials ?? {}),
                  ...(liveState.memberCredentials ?? {}),
                },
              };
              if (!rawBundle.seededIndonesianNovelsV1 || !rawBundle.seededBookPdfsV1) {
                await seedFlagshipPdfsInStorage(merged);
              }
              reconcileLoansAndBooks(merged, { syncLocalPdfFs: false });
              db = merged;
              currentSyncVersion = Math.max(loaded.version, bundle.version) + 1;
              await storage.saveDbState(db, currentSyncVersion);
              await storage.setBundledFingerprintMarker(bundle.fingerprint);
              return;
            }
          }

          if (loaded.state && typeof loaded.state === 'object') {
            const rawParsed = loaded.state as Partial<DatabaseState>;
            db = await normalizeLoadedState(rawParsed, {
              syncLocalPdfFs: storage.mode === 'local-fs',
            });
            currentSyncVersion = Math.max(1, loaded.version);
            if (!rawParsed.seededIndonesianNovelsV1 || !rawParsed.seededBookPdfsV1) {
              await seedFlagshipPdfsInStorage(db);
              await storage.saveDbState(db, currentSyncVersion);
            }
          } else {
            const seeded = createInitialSeedState();
            ensureSeededBookPdfs(seeded, false);
            seeded.seededBookPdfsV1 = true;
            await seedFlagshipPdfsInStorage(seeded);
            reconcileLoansAndBooks(seeded, { syncLocalPdfFs: false });
            db = seeded;
            currentSyncVersion = 1;
            await storage.saveDbState(db, currentSyncVersion);
          }
        } catch {
          const fallback = createInitialSeedState();
          ensureSeededBookPdfs(fallback, false);
          db = fallback;
          currentSyncVersion = 1;
        } finally {
          initialized = true;
        }
      })();
    }
    await initPromise;
  }

  async function refreshIfRemoteChanged(): Promise<void> {
    if (storage.mode === 'local-fs' || storage.mode === 'ephemeral-tmp') {
      return;
    }
    try {
      const remoteVersion = await storage.getSyncVersion();
      if (remoteVersion > currentSyncVersion) {
        const loaded = await storage.loadDbState();
        if (loaded.state && typeof loaded.state === 'object') {
          db = await normalizeLoadedState(loaded.state as Partial<DatabaseState>, {
            syncLocalPdfFs: false,
          });
          currentSyncVersion = Math.max(remoteVersion, loaded.version);
        }
      }
    } catch {
      // Retain in-memory snapshot if transient network read fails
    }
  }

  async function persistDatabase(): Promise<void> {
    currentSyncVersion += 1;
    await storage.saveDbState(db, currentSyncVersion);
  }

  const app = express();
  const standardJsonParser = express.json({ limit: '2mb' });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (
      (req.method === 'POST' && /^\/api\/books\/[^/]+\/pdf(?:\/chunk)?$/i.test(req.path)) ||
      (req.method === 'POST' && req.path === '/api/books/cover-upload') ||
      (req.method === 'POST' && req.path === '/api/gallery/upload') ||
      (req.method === 'PUT' && req.path === '/api/gallery')
    ) {
      next();
      return;
    }
    standardJsonParser(req, res, next);
  });

  app.use(
    '/api',
    asyncHandler(async (_req: Request, _res: Response, next: NextFunction) => {
      await ensureInitialized();
      await refreshIfRemoteChanged();
      next();
    })
  );

  const sseClients = new Set<Response>();

  function broadcastEvent(eventName: string, payload: unknown): void {
    const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const client of sseClients) {
      client.write(data);
    }
  }

  function recordActivity(
    type: ActivityEvent['type'],
    actorName: string,
    actorRole: ActivityEvent['actorRole'],
    summary: string,
    detail: string
  ): ActivityEvent {
    const event: ActivityEvent = {
      id: `act-${crypto.randomUUID().slice(0, 8)}`,
      type,
      actorName,
      actorRole,
      summary,
      detail,
      timestamp: new Date().toISOString(),
    };
    db.activities.unshift(event);
    if (db.activities.length > 60) {
      db.activities = db.activities.slice(0, 60);
    }
    return event;
  }

  async function buildSyncPayload(
    eventName: string,
    activity?: ActivityEvent,
    buildOptions?: { skipSave?: boolean }
  ) {
    const stats = computeStatistics(db, {
      syncLocalPdfFs: storage.mode === 'local-fs',
    });
    if (!buildOptions?.skipSave) {
      await persistDatabase();
    }
    return {
      eventName,
      activity,
      books: db.books,
      members: db.members,
      loans: db.loans,
      reservations: db.reservations,
      reviews: db.reviews,
      activities: db.activities,
      reports: db.reports,
      reportSchedule: db.reportSchedule,
      heroSlides: db.heroSlides ?? getDefaultHeroSlides(),
      stats,
      connectedClients: Math.max(1, sseClients.size),
      syncVersion: currentSyncVersion,
      isServerless: IS_VERCEL,
      storageMode: storage.mode,
    };
  }

  async function emitFullSync(eventName: string, activity?: ActivityEvent) {
    const payload = await buildSyncPayload(eventName, activity);
    broadcastEvent('sync', payload);
    return payload;
  }

  app.get('/api/events', (req: Request, res: Response) => {
    if (IS_VERCEL) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.write(
        `event: mode\ndata: ${JSON.stringify({
          serverless: true,
          storageMode: storage.mode,
          syncVersion: currentSyncVersion,
        })}\n\n`
      );
      res.end();
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    sseClients.add(res);
    broadcastEvent('presence', { connectedClients: sseClients.size });

    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
      broadcastEvent('presence', { connectedClients: Math.max(1, sseClients.size) });
    });
  });

  app.get(
    '/api/sync',
    asyncHandler(async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const clientVersionRaw = Number(req.query.version);
      const clientVersion = Number.isFinite(clientVersionRaw) ? clientVersionRaw : 0;
      if (clientVersion > 0 && clientVersion === currentSyncVersion) {
        res.json({
          changed: false,
          version: currentSyncVersion,
          connectedClients: Math.max(1, sseClients.size),
          isServerless: IS_VERCEL,
          storageMode: storage.mode,
        });
        return;
      }
      const payload = await buildSyncPayload('sync:poll', undefined, { skipSave: true });
      res.json({
        changed: true,
        version: currentSyncVersion,
        sync: payload,
      });
    })
  );

  app.get('/api/auth/admin-status', (_req: Request, res: Response) => {
    const cfg = getAdminAuthConfig(db);
    res.json({
      configured: cfg.configured,
      source: cfg.source,
    });
  });

  app.post(
    '/api/auth/admin-setup',
    asyncHandler(async (req: Request, res: Response) => {
      const cfg = getAdminAuthConfig(db);
      if (cfg.source !== 'unconfigured') {
        res.status(409).json({
          error: 'Akun admin sudah dikonfigurasi. Silakan masuk melalui menu Login Admin.',
        });
        return;
      }

      const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
      const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';

      if (rawUsername.length < 3 || rawUsername.length > 64) {
        res.status(400).json({ error: 'Username admin harus terdiri dari 3 hingga 64 karakter.' });
        return;
      }
      if (rawPassword.length < 6 || rawPassword.length > 128) {
        res.status(400).json({ error: 'Password admin harus terdiri dari 6 hingga 128 karakter.' });
        return;
      }

      const salt = crypto.randomBytes(16).toString('hex');
      const passwordHash = hashAdminPassword(rawPassword, salt);
      db.adminCredential = {
        username: rawUsername,
        passwordHash,
        salt,
        updatedAt: new Date().toISOString(),
      };
      await persistDatabase();

      res.status(201).json(issueAdminSessionResponse(rawUsername));
    })
  );

  app.post('/api/auth/admin-login', (req: Request, res: Response) => {
    const cfg = getAdminAuthConfig(db);
    if (!cfg.configured) {
      res.status(409).json({
        error: 'Akun admin belum diaktivasi. Lakukan aktivasi akun admin terlebih dahulu.',
      });
      return;
    }

    const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!rawUsername || !rawPassword) {
      res.status(400).json({ error: 'Username dan password admin wajib diisi.' });
      return;
    }

    let valid = false;
    let displayUsername = rawUsername;

    if (cfg.source === 'env' && cfg.envUsername && cfg.envPassword) {
      const userOk = timingSafeStringEqual(
        normalizeUsername(rawUsername),
        normalizeUsername(cfg.envUsername)
      );
      const passOk = timingSafeStringEqual(rawPassword, cfg.envPassword);
      valid = userOk && passOk;
      displayUsername = cfg.envUsername;
    } else if (cfg.source === 'claimed' && cfg.claimed) {
      const userOk = timingSafeStringEqual(
        normalizeUsername(rawUsername),
        normalizeUsername(cfg.claimed.username)
      );
      const computedBuf = crypto.scryptSync(rawPassword, cfg.claimed.salt, 64);
      const storedBuf = Buffer.from(cfg.claimed.passwordHash, 'hex');
      const passOk =
        computedBuf.length === storedBuf.length && crypto.timingSafeEqual(computedBuf, storedBuf);
      valid = userOk && passOk;
      displayUsername = cfg.claimed.username;
    }

    if (!valid) {
      res.status(401).json({ error: 'Username atau password admin salah.' });
      return;
    }

    res.json(issueAdminSessionResponse(displayUsername));
  });

  function issueMemberSessionResponse(member: Member) {
    const payload: SessionPayload = {
      role: 'member',
      userId: member.id,
      name: member.name,
      email: member.email,
      code: member.memberCode,
      exp: Date.now() + 1000 * 60 * 60 * 12,
    };
    const token = signSessionToken(payload);
    return {
      token,
      role: payload.role,
      userId: payload.userId,
      name: payload.name,
      email: payload.email,
      code: payload.code,
    };
  }

  function generateNextMemberCode(): string {
    let maxNum = db.members.length;
    for (const m of db.members) {
      const match = m.memberCode.match(/(\d+)$/);
      if (match) {
        const parsed = Number(match[1]);
        if (Number.isFinite(parsed) && parsed > maxNum) maxNum = parsed;
      }
    }
    return `AGT-2026-${String(maxNum + 1).padStart(3, '0')}`;
  }

  app.post(
    '/api/auth/member-register',
    asyncHandler(async (req: Request, res: Response) => {
      const name = sanitizeText(req.body?.name, 80);
      const email = sanitizeText(req.body?.email, 100).toLowerCase();
      const department = sanitizeText(req.body?.department, 80) || 'Umum';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (name.length < 2) {
        res.status(400).json({ error: 'Nama lengkap minimal 2 karakter.' });
        return;
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'Format alamat email tidak valid.' });
        return;
      }
      if (password.length < 6 || password.length > 128) {
        res.status(400).json({ error: 'Kata sandi harus terdiri dari 6 hingga 128 karakter.' });
        return;
      }
      if (db.members.some((m) => m.email.toLowerCase() === email)) {
        res.status(409).json({
          error: 'Email tersebut sudah terdaftar. Silakan masuk melalui menu Login Anggota.',
        });
        return;
      }

      const memberCode = generateNextMemberCode();
      const newMember: Member = {
        id: `mem-${crypto.randomUUID().slice(0, 8)}`,
        memberCode,
        name,
        email,
        department,
        status: 'active',
        bookmarkIds: [],
        joinedAt: new Date().toISOString(),
      };

      const salt = crypto.randomBytes(16).toString('hex');
      const passwordHash = hashAdminPassword(password, salt);

      db.members.unshift(newMember);
      if (!db.memberCredentials) db.memberCredentials = {};
      db.memberCredentials[newMember.id] = {
        passwordHash,
        salt,
        updatedAt: new Date().toISOString(),
      };

      const activity = recordActivity(
        'member:created',
        newMember.name,
        'member',
        `Pendaftaran anggota mandiri: ${newMember.name}`,
        `${newMember.memberCode} · ${newMember.department}`
      );
      const sync = await emitFullSync('member:registered', activity);
      res.status(201).json({
        session: issueMemberSessionResponse(newMember),
        member: newMember,
        sync,
      });
    })
  );

  app.post('/api/auth/member-login', (req: Request, res: Response) => {
    const identifier = sanitizeText(req.body?.identifier, 120).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!identifier || !password) {
      res.status(400).json({ error: 'Email atau kode anggota dan kata sandi wajib diisi.' });
      return;
    }

    const member = db.members.find(
      (m) =>
        m.email.toLowerCase() === identifier ||
        m.memberCode.toLowerCase() === identifier
    );

    if (!member) {
      res.status(401).json({ error: 'Email/kode anggota atau kata sandi salah.' });
      return;
    }

    const cred = db.memberCredentials?.[member.id];
    if (!cred) {
      res.status(409).json({
        code: 'NEEDS_ACTIVATION',
        email: member.email,
        memberCode: member.memberCode,
        error:
          'Akun anggota ini belum memiliki kata sandi. Silakan lakukan Aktivasi Sandi terlebih dahulu menggunakan Email dan Kode Anggota Anda.',
      });
      return;
    }

    const computedBuf = crypto.scryptSync(password, cred.salt, 64);
    const storedBuf = Buffer.from(cred.passwordHash, 'hex');
    const valid =
      computedBuf.length === storedBuf.length && crypto.timingSafeEqual(computedBuf, storedBuf);

    if (!valid) {
      res.status(401).json({ error: 'Email/kode anggota atau kata sandi salah.' });
      return;
    }

    if (member.status === 'suspended') {
      res.status(403).json({
        error: 'Status keanggotaan Anda sedang ditangguhkan. Silakan hubungi pustakawan admin.',
      });
      return;
    }

    res.json({ session: issueMemberSessionResponse(member) });
  });

  app.post(
    '/api/auth/member-activate',
    asyncHandler(async (req: Request, res: Response) => {
      const email = sanitizeText(req.body?.email, 100).toLowerCase();
      const memberCode = sanitizeText(req.body?.memberCode, 32).toUpperCase();
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!email || !memberCode) {
        res.status(400).json({ error: 'Email dan kode anggota (contoh: AGT-2026-001) wajib diisi.' });
        return;
      }
      if (password.length < 6 || password.length > 128) {
        res.status(400).json({ error: 'Kata sandi baru minimal 6 karakter.' });
        return;
      }

      const member = db.members.find(
        (m) =>
          m.email.toLowerCase() === email &&
          m.memberCode.toUpperCase() === memberCode
      );
      if (!member) {
        res.status(404).json({
          error: 'Kombinasi email dan kode anggota tidak cocok dengan data keanggotaan.',
        });
        return;
      }

      if (db.memberCredentials?.[member.id]) {
        res.status(409).json({
          error: 'Akun anggota ini sudah aktif memiliki kata sandi. Silakan masuk melalui Login Anggota.',
        });
        return;
      }

      if (member.status === 'suspended') {
        res.status(403).json({
          error: 'Status keanggotaan Anda sedang ditangguhkan. Hubungi pustakawan admin.',
        });
        return;
      }

      const salt = crypto.randomBytes(16).toString('hex');
      const passwordHash = hashAdminPassword(password, salt);
      if (!db.memberCredentials) db.memberCredentials = {};
      db.memberCredentials[member.id] = {
        passwordHash,
        salt,
        updatedAt: new Date().toISOString(),
      };
      await persistDatabase();

      res.json({ session: issueMemberSessionResponse(member) });
    })
  );

  app.post('/api/auth/session', (_req: Request, res: Response) => {
    res.status(403).json({
      error: 'Autentikasi wajib melalui menu Login Anggota, Daftar Anggota, atau Login Admin.',
    });
  });

  app.get('/api/bootstrap', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const stats = computeStatistics(db, {
      syncLocalPdfFs: storage.mode === 'local-fs',
    });
    res.json({
      books: db.books,
      members: db.members,
      loans: db.loans,
      reservations: db.reservations,
      reviews: db.reviews,
      activities: db.activities,
      reports: db.reports,
      reportSchedule: db.reportSchedule,
      heroSlides: db.heroSlides ?? getDefaultHeroSlides(),
      stats,
      connectedClients: Math.max(1, sseClients.size),
      syncVersion: currentSyncVersion,
      isServerless: IS_VERCEL,
      storageMode: storage.mode,
    });
  });

  // Cover Image Delivery & Upload
  app.get(
    '/api/cover-images/:fileName',
    asyncHandler(async (req: Request, res: Response) => {
      const safeName = resolveCoverFileName(req.params.fileName);
      if (!safeName) {
        res.status(404).json({ error: 'Sampul buku tidak ditemukan.' });
        return;
      }
      const asset = await storage.getCoverImage(safeName);
      if (!asset) {
        res.status(404).json({ error: 'Sampul buku tidak ditemukan.' });
        return;
      }
      res.setHeader('Content-Type', asset.mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.send(asset.buffer);
    })
  );

  app.post(
    '/api/books/cover-upload',
    express.raw({
      type: ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'],
      limit: '5mb',
    }),
    express.json({ limit: '6mb' }),
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      let imageBuffer: Buffer | null = null;
      if (Buffer.isBuffer(req.body)) {
        imageBuffer = req.body;
      } else if (typeof req.body?.coverDataUrl === 'string') {
        const decoded = decodeImageDataUrl(req.body.coverDataUrl);
        if (decoded) {
          imageBuffer = decoded.buffer;
        }
      }

      if (!imageBuffer || imageBuffer.length < 32 || imageBuffer.length > MAX_COVER_IMAGE_BYTES) {
        res.status(400).json({
          error: 'Ukuran gambar sampul tidak valid atau melebihi batas maksimal 4 MB.',
        });
        return;
      }

      const detected = detectImageFormatFromBuffer(imageBuffer);
      if (!detected) {
        res.status(400).json({
          error: 'Format sampul tidak didukung. Gunakan gambar JPG, PNG, atau WEBP asli.',
        });
        return;
      }

      const fileName = `cov-${crypto.randomUUID().slice(0, 12)}.${detected.ext}`;
      const coverUrl = await storage.saveCoverImage(fileName, imageBuffer, detected.mime);
      res.status(201).json({
        coverUrl,
        size: imageBuffer.length,
        mime: detected.mime,
      });
    })
  );

  // Homepage Gallery Image Delivery & Admin Management
  app.get(
    '/api/gallery-images/:fileName',
    asyncHandler(async (req: Request, res: Response) => {
      const safeName = resolveGalleryFileName(req.params.fileName);
      if (!safeName) {
        res.status(404).json({ error: 'Foto galeri tidak ditemukan.' });
        return;
      }
      const asset = await storage.getGalleryImage(safeName);
      if (!asset) {
        res.status(404).json({ error: 'Foto galeri tidak ditemukan.' });
        return;
      }
      res.setHeader('Content-Type', asset.mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.send(asset.buffer);
    })
  );

  app.post(
    '/api/gallery/upload',
    express.raw({
      type: ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'],
      limit: '10mb',
    }),
    express.json({ limit: '10mb' }),
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      let imageBuffer: Buffer | null = null;
      if (Buffer.isBuffer(req.body)) {
        imageBuffer = req.body;
      } else if (typeof req.body?.imageDataUrl === 'string') {
        const match = /^data:image\/(?:png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(
          req.body.imageDataUrl.trim()
        );
        if (match) {
          imageBuffer = Buffer.from(match[1].replace(/\s+/g, ''), 'base64');
        }
      }

      if (!imageBuffer || imageBuffer.length < 32 || imageBuffer.length > MAX_GALLERY_IMAGE_BYTES) {
        res.status(400).json({
          error: 'Ukuran foto tidak valid atau melebihi batas maksimal 8 MB.',
        });
        return;
      }

      const detected = detectImageFormatFromBuffer(imageBuffer);
      if (!detected) {
        res.status(400).json({
          error: 'Format foto tidak didukung. Harap unggah gambar JPG, PNG, atau WEBP asli.',
        });
        return;
      }

      const fileName = `gal-${crypto.randomUUID().slice(0, 12)}.${detected.ext}`;
      const imageUrl = await storage.saveGalleryImage(fileName, imageBuffer, detected.mime);

      res.status(201).json({
        imageUrl,
        size: imageBuffer.length,
        mime: detected.mime,
      });
    })
  );

  app.put(
    '/api/gallery',
    express.json({ limit: '4mb' }),
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const rawSlides = req.body?.slides;
      if (!Array.isArray(rawSlides) || rawSlides.length === 0) {
        res.status(400).json({ error: 'Galeri beranda wajib memiliki minimal 1 foto slide.' });
        return;
      }
      if (rawSlides.length > 10) {
        res.status(400).json({ error: 'Maksimal 10 foto slide pada galeri beranda.' });
        return;
      }

      const now = new Date().toISOString();
      const validatedSlides: HeroSlide[] = [];
      for (let i = 0; i < rawSlides.length; i += 1) {
        const item = rawSlides[i] as Partial<HeroSlide> | null;
        const safeImageUrl = sanitizeGalleryImageUrl(item?.imageUrl);
        if (!safeImageUrl) {
          res.status(400).json({
            error: `Foto pada slide ke-${i + 1} tidak valid. Gunakan file JPG/PNG/WEBP atau URL https:// yang sah.`,
          });
          return;
        }
        const rawId =
          typeof item?.id === 'string'
            ? item.id.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40)
            : '';
        const caption = sanitizeText(item?.caption, 100) || `Galeri Kazyfi ${i + 1}`;
        const alt = sanitizeText(item?.alt, 180) || caption;
        validatedSlides.push({
          id: rawId || `sl-${crypto.randomUUID().slice(0, 8)}`,
          imageUrl: safeImageUrl,
          caption,
          alt,
          updatedAt: now,
        });
      }

      db.heroSlides = validatedSlides;

      const usedGalleryFiles = new Set(
        validatedSlides
          .map((s) => s.imageUrl)
          .filter((u) => u.startsWith('/api/gallery-images/'))
          .map((u) => u.slice('/api/gallery-images/'.length))
      );
      try {
        const existingFiles = await storage.listGalleryImages();
        for (const existingFile of existingFiles) {
          if (!usedGalleryFiles.has(existingFile)) {
            await storage.deleteGalleryImage(existingFile);
          }
        }
      } catch {
        // Ignore non-critical orphan cleanup error
      }

      const activity = recordActivity(
        'gallery:updated',
        req.session!.name,
        'admin',
        `Memperbarui galeri foto beranda (${validatedSlides.length} slide)`,
        validatedSlides.map((s) => s.caption).slice(0, 3).join(' · ')
      );
      const sync = await emitFullSync('gallery:updated', activity);
      res.json({ heroSlides: db.heroSlides, sync });
    })
  );

  app.post(
    '/api/gallery/reset',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      db.heroSlides = getDefaultHeroSlides();
      try {
        const existingFiles = await storage.listGalleryImages();
        for (const existingFile of existingFiles) {
          await storage.deleteGalleryImage(existingFile);
        }
      } catch {
        // Ignore cleanup error
      }
      const activity = recordActivity(
        'gallery:updated',
        req.session!.name,
        'admin',
        'Memulihkan galeri foto bawaan beranda (5 slide)',
        'Galeri arsitektur & ruang baca Kazyfi Library'
      );
      const sync = await emitFullSync('gallery:updated', activity);
      res.json({ heroSlides: db.heroSlides, sync });
    })
  );

  app.post(
    '/api/books',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const title = sanitizeText(req.body.title, 140);
      const author = sanitizeText(req.body.author, 100);
      const publisher = sanitizeText(req.body.publisher, 100) || 'Penerbit Nasional';
      const isbn = sanitizeText(req.body.isbn, 32);
      const shelfCode = sanitizeText(req.body.shelfCode, 24) || 'RAK-UMUM';
      const synopsis =
        sanitizeText(req.body.synopsis, 600) ||
        'Koleksi pustaka terkurasi yang tersedia untuk peminjaman anggota Kazyfi Library.';
      const sampleExcerpt =
        sanitizeText(req.body.sampleExcerpt, 800) ||
        `Cuplikan Pembuka — ${title}: ${synopsis}`;
      const rawBarcode = sanitizeText(req.body.barcodeCode, 48).replace(/[^a-zA-Z0-9-]/g, '').toUpperCase();
      const barcodeCode = rawBarcode || isbn.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
      const category = VALID_CATEGORIES.includes(req.body.category)
        ? (req.body.category as BookCategory)
        : 'Teknologi & Data';
      const yearNum = Number(req.body.year);
      const year = Number.isFinite(yearNum) && yearNum >= 1900 && yearNum <= 2030 ? Math.round(yearNum) : 2025;
      const copiesNum = Number(req.body.totalCopies);
      const totalCopies =
        Number.isFinite(copiesNum) && copiesNum >= 1 && copiesNum <= 100 ? Math.round(copiesNum) : 1;

      if (!title || !author || !isbn) {
        res.status(400).json({ error: 'Judul, penulis, dan ISBN wajib diisi.' });
        return;
      }

      const bookId = `bk-${crypto.randomUUID().slice(0, 8)}`;
      let resolvedCoverUrl = DEFAULT_COVER_BY_CATEGORY[category];
      if (typeof req.body.coverUrl === 'string' && req.body.coverUrl.trim() !== '') {
        const validCover = sanitizeBookCoverUrl(req.body.coverUrl);
        if (!validCover) {
          res.status(400).json({
            error: 'Cover buku harus berupa gambar PNG/JPG/WEBP yang valid atau URL https:// yang sah.',
          });
          return;
        }
        if (validCover.startsWith('data:image/')) {
          const decoded = decodeImageDataUrl(validCover);
          if (!decoded) {
            res.status(400).json({
              error: 'Gambar cover tidak valid atau melebihi batas ukuran.',
            });
            return;
          }
          const coverFileName = `cov-${bookId}-${crypto.randomUUID().slice(0, 8)}.${decoded.ext}`;
          resolvedCoverUrl = await storage.saveCoverImage(
            coverFileName,
            decoded.buffer,
            decoded.mime
          );
        } else {
          resolvedCoverUrl = validCover;
        }
      }

      const newBook: Book = {
        id: bookId,
        isbn,
        title,
        author,
        publisher,
        year,
        category,
        shelfCode,
        totalCopies,
        availableCopies: totalCopies,
        coverUrl: resolvedCoverUrl,
        synopsis,
        sampleExcerpt,
        barcodeCode,
        borrowCount: 0,
        ratingAvg: 0,
        ratingCount: 0,
        createdAt: new Date().toISOString(),
      };

      db.books.unshift(newBook);
      const activity = recordActivity(
        'book:created',
        req.session!.name,
        'admin',
        `Menambahkan koleksi baru: ${newBook.title}`,
        `${newBook.totalCopies} eksemplar · ${newBook.category}`
      );
      const sync = await emitFullSync('book:created', activity);
      res.status(201).json({ book: newBook, sync });
    })
  );

  app.put(
    '/api/books/:id',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const book = db.books.find((b) => b.id === req.params.id);
      if (!book) {
        res.status(404).json({ error: 'Buku tidak ditemukan.' });
        return;
      }

      const activeLoansCount = db.loans.filter(
        (l) => l.bookId === book.id && (l.status === 'active' || l.status === 'overdue')
      ).length;

      const title = sanitizeText(req.body.title, 140) || book.title;
      const author = sanitizeText(req.body.author, 100) || book.author;
      const publisher = sanitizeText(req.body.publisher, 100) || book.publisher;
      const isbn = sanitizeText(req.body.isbn, 32) || book.isbn;
      const shelfCode = sanitizeText(req.body.shelfCode, 24) || book.shelfCode;
      const synopsis = sanitizeText(req.body.synopsis, 600) || book.synopsis;
      const sampleExcerpt = sanitizeText(req.body.sampleExcerpt, 800) || book.sampleExcerpt;
      const rawBarcode =
        typeof req.body.barcodeCode === 'string'
          ? sanitizeText(req.body.barcodeCode, 48).replace(/[^a-zA-Z0-9-]/g, '').toUpperCase()
          : undefined;
      const category = VALID_CATEGORIES.includes(req.body.category)
        ? (req.body.category as BookCategory)
        : book.category;
      const yearNum = Number(req.body.year);
      const year = Number.isFinite(yearNum) && yearNum >= 1900 && yearNum <= 2030 ? Math.round(yearNum) : book.year;

      const copiesNum = Number(req.body.totalCopies);
      const requestedCopies =
        Number.isFinite(copiesNum) && copiesNum >= 1 && copiesNum <= 100
          ? Math.round(copiesNum)
          : book.totalCopies;

      if (requestedCopies < activeLoansCount) {
        res.status(400).json({
          error: `Jumlah total salinan tidak boleh kurang dari jumlah yang sedang dipinjam (${activeLoansCount}).`,
        });
        return;
      }

      const previousManagedCover = extractManagedCoverFileName(book.coverUrl);
      let nextCoverUrl = book.coverUrl;
      if (typeof req.body.coverUrl === 'string') {
        const trimmedCover = req.body.coverUrl.trim();
        if (!trimmedCover) {
          nextCoverUrl = DEFAULT_COVER_BY_CATEGORY[category];
        } else {
          const validCover = sanitizeBookCoverUrl(trimmedCover);
          if (!validCover) {
            res.status(400).json({
              error: 'Cover buku harus berupa gambar PNG/JPG/WEBP yang valid atau URL https:// yang sah.',
            });
            return;
          }
          if (validCover.startsWith('data:image/')) {
            const decoded = decodeImageDataUrl(validCover);
            if (!decoded) {
              res.status(400).json({
                error: 'Gambar cover tidak valid atau melebihi batas ukuran.',
              });
              return;
            }
            const coverFileName = `cov-${book.id}-${crypto.randomUUID().slice(0, 8)}.${decoded.ext}`;
            nextCoverUrl = await storage.saveCoverImage(
              coverFileName,
              decoded.buffer,
              decoded.mime
            );
          } else {
            nextCoverUrl = validCover;
          }
        }
      }

      const nextManagedCover = extractManagedCoverFileName(nextCoverUrl);
      if (previousManagedCover && previousManagedCover !== nextManagedCover) {
        await storage.deleteCoverImage(previousManagedCover);
      }

      book.title = title;
      book.author = author;
      book.publisher = publisher;
      book.isbn = isbn;
      book.shelfCode = shelfCode;
      book.synopsis = synopsis;
      book.sampleExcerpt = sampleExcerpt;
      if (rawBarcode !== undefined) {
        book.barcodeCode = rawBarcode || isbn.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
      }
      book.category = category;
      book.year = year;
      book.coverUrl = nextCoverUrl;
      book.totalCopies = requestedCopies;
      book.availableCopies = requestedCopies - activeLoansCount;

      const activity = recordActivity(
        'book:updated',
        req.session!.name,
        'admin',
        `Memperbarui data koleksi: ${book.title}`,
        `Total ${book.totalCopies} salinan · Tersedia ${book.availableCopies}`
      );
      const sync = await emitFullSync('book:updated', activity);
      res.json({ book, sync });
    })
  );

  // Chunked PDF upload endpoint (bypasses Vercel 4.5 MB single-request limit for PDFs up to 12 MB)
  app.post(
    '/api/books/:id/pdf/chunk',
    express.raw({ type: ['application/octet-stream', 'application/pdf'], limit: '4mb' }),
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const book = db.books.find((b) => b.id === req.params.id);
      if (!book) {
        res.status(404).json({ error: 'Buku tidak ditemukan.' });
        return;
      }
      if (!/^bk-[a-zA-Z0-9_-]{1,32}$/.test(book.id)) {
        res.status(400).json({ error: 'ID koleksi tidak valid untuk penyimpanan PDF.' });
        return;
      }

      const rawUploadId = req.headers['x-upload-id'];
      const uploadId =
        typeof rawUploadId === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(rawUploadId.trim())
          ? rawUploadId.trim()
          : '';
      const chunkIndex = Number(req.headers['x-chunk-index']);
      const totalChunks = Number(req.headers['x-total-chunks']);

      if (
        !uploadId ||
        !Number.isInteger(chunkIndex) ||
        !Number.isInteger(totalChunks) ||
        chunkIndex < 0 ||
        totalChunks < 1 ||
        totalChunks > 20 ||
        chunkIndex >= totalChunks
      ) {
        res.status(400).json({ error: 'Metadata potongan unggahan PDF tidak valid.' });
        return;
      }

      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: 'Potongan berkas PDF kosong.' });
        return;
      }

      if (chunkIndex === 0) {
        const headerPos = req.body.subarray(0, 64).indexOf('%PDF-');
        if (headerPos === -1 || headerPos > 16) {
          res.status(400).json({
            error: 'Isi berkas tidak valid. Pastikan file merupakan dokumen PDF asli (%PDF-).',
          });
          return;
        }
      }

      await storage.savePdfChunk(uploadId, chunkIndex, req.body);

      if (chunkIndex < totalChunks - 1) {
        res.json({ ok: true, completed: false, chunkIndex, totalChunks });
        return;
      }

      const pdfBuffer = await storage.assemblePdfChunks(uploadId, totalChunks);
      if (!pdfBuffer || pdfBuffer.length < 32 || pdfBuffer.length > MAX_PDF_BYTES) {
        res.status(400).json({
          error: 'Ukuran berkas PDF tidak valid atau melebihi batas maksimal 12 MB.',
        });
        return;
      }

      const headerPos = pdfBuffer.subarray(0, 64).indexOf('%PDF-');
      if (headerPos === -1 || headerPos > 16) {
        res.status(400).json({
          error: 'Isi berkas tidak valid. Pastikan file merupakan dokumen PDF asli (%PDF-).',
        });
        return;
      }

      await storage.savePdf(book.id, pdfBuffer);

      let rawFileName: unknown;
      const headerName = req.headers['x-pdf-filename'];
      if (typeof headerName === 'string' && headerName.trim()) {
        try {
          rawFileName = decodeURIComponent(headerName.trim());
        } catch {
          rawFileName = headerName.trim();
        }
      }

      const displayName = sanitizePdfDisplayName(rawFileName, book.id);
      book.hasPdf = true;
      book.pdfFileName = displayName;
      book.pdfFileSize = pdfBuffer.length;
      book.pdfUpdatedAt = new Date().toISOString();

      const activity = recordActivity(
        'book:pdf-updated',
        req.session!.name,
        'admin',
        `Mengunggah berkas PDF virtual: ${book.title}`,
        `${displayName} · ${(pdfBuffer.length / 1024).toFixed(0)} KB`
      );
      const sync = await emitFullSync('book:pdf-updated', activity);
      res.json({ ok: true, completed: true, book, sync });
    })
  );

  app.post(
    '/api/books/:id/pdf',
    express.raw({ type: 'application/pdf', limit: '16mb' }),
    express.json({ limit: '20mb' }),
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const book = db.books.find((b) => b.id === req.params.id);
      if (!book) {
        res.status(404).json({ error: 'Buku tidak ditemukan.' });
        return;
      }

      if (!/^bk-[a-zA-Z0-9_-]{1,32}$/.test(book.id)) {
        res.status(400).json({ error: 'ID koleksi tidak valid untuk penyimpanan PDF.' });
        return;
      }

      let pdfBuffer: Buffer | null = null;
      let rawFileName: unknown = req.body?.fileName;

      if (Buffer.isBuffer(req.body)) {
        pdfBuffer = req.body;
        const headerName = req.headers['x-pdf-filename'];
        if (typeof headerName === 'string' && headerName.trim()) {
          try {
            rawFileName = decodeURIComponent(headerName.trim());
          } catch {
            rawFileName = headerName.trim();
          }
        }
      } else {
        const rawInput =
          typeof req.body?.pdfDataUrl === 'string'
            ? req.body.pdfDataUrl.trim()
            : typeof req.body?.pdfBase64 === 'string'
            ? req.body.pdfBase64.trim()
            : '';
        if (!rawInput) {
          res.status(400).json({ error: 'File PDF wajib dipilih.' });
          return;
        }

        let base64Part = rawInput;
        if (rawInput.startsWith('data:')) {
          const match = /^data:[^,]*;base64,([A-Za-z0-9+/=\s]+)$/i.exec(rawInput);
          if (!match) {
            res.status(400).json({ error: 'Format file harus berupa dokumen PDF (.pdf).' });
            return;
          }
          base64Part = match[1].replace(/\s+/g, '');
        }
        pdfBuffer = Buffer.from(base64Part, 'base64');
      }

      if (!pdfBuffer || pdfBuffer.length < 32 || pdfBuffer.length > MAX_PDF_BYTES) {
        res.status(400).json({
          error: 'Ukuran berkas PDF tidak valid atau melebihi batas maksimal 12 MB.',
        });
        return;
      }

      const headerPos = pdfBuffer.subarray(0, 64).indexOf('%PDF-');
      if (headerPos === -1 || headerPos > 16) {
        res.status(400).json({
          error: 'Isi berkas tidak valid. Pastikan file merupakan dokumen PDF asli (%PDF-).',
        });
        return;
      }

      try {
        await storage.savePdf(book.id, pdfBuffer);
      } catch {
        res.status(500).json({ error: 'Gagal menyimpan berkas PDF ke penyimpanan server.' });
        return;
      }

      const displayName = sanitizePdfDisplayName(rawFileName, book.id);
      book.hasPdf = true;
      book.pdfFileName = displayName;
      book.pdfFileSize = pdfBuffer.length;
      book.pdfUpdatedAt = new Date().toISOString();

      const activity = recordActivity(
        'book:pdf-updated',
        req.session!.name,
        'admin',
        `Mengunggah berkas PDF virtual: ${book.title}`,
        `${displayName} · ${(pdfBuffer.length / 1024).toFixed(0)} KB`
      );
      const sync = await emitFullSync('book:pdf-updated', activity);
      res.json({ book, sync });
    })
  );

  app.delete(
    '/api/books/:id/pdf',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const book = db.books.find((b) => b.id === req.params.id);
      if (!book) {
        res.status(404).json({ error: 'Buku tidak ditemukan.' });
        return;
      }

      await storage.deletePdf(book.id);

      book.hasPdf = false;
      delete book.pdfFileName;
      delete book.pdfFileSize;
      delete book.pdfUpdatedAt;

      const activity = recordActivity(
        'book:pdf-updated',
        req.session!.name,
        'admin',
        `Menghapus berkas PDF virtual: ${book.title}`,
        `ISBN ${book.isbn}`
      );
      const sync = await emitFullSync('book:pdf-updated', activity);
      res.json({ book, sync });
    })
  );

  app.get(
    '/api/books/:id/pdf',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const book = db.books.find((b) => b.id === req.params.id);
      if (!book) {
        res.status(404).json({ error: 'Buku tidak ditemukan.' });
        return;
      }

      reconcileLoansAndBooks(db, {
        syncLocalPdfFs: storage.mode === 'local-fs',
      });

      if (req.session!.role !== 'admin') {
        const member = db.members.find((m) => m.id === req.session!.userId);
        if (!member || member.status !== 'active') {
          res.status(403).json({ error: 'Keanggotaan Anda tidak aktif atau ditangguhkan.' });
          return;
        }

        const hasApprovedActiveLoan = db.loans.some(
          (l) =>
            l.bookId === book.id &&
            l.memberId === member.id &&
            (l.status === 'active' || l.status === 'overdue')
        );
        if (!hasApprovedActiveLoan) {
          res.status(403).json({
            error:
              'Akses virtual ditolak. Pengajuan peminjaman buku harus disetujui (ACC) oleh petugas dan berstatus aktif.',
          });
          return;
        }
      }

      let pdfBuffer = await storage.getPdf(book.id);
      if (
        !pdfBuffer &&
        book.hasPdf &&
        (FLAGSHIP_SAMPLE_PDF_IDS as readonly string[]).includes(book.id)
      ) {
        pdfBuffer = createSampleBookPdfBuffer(book);
        await storage.savePdf(book.id, pdfBuffer).catch(() => {});
      }

      if (!pdfBuffer) {
        res.status(404).json({
          error: 'Berkas PDF untuk koleksi ini belum diunggah oleh petugas pustaka.',
        });
        return;
      }

      const downloadName = sanitizePdfDisplayName(book.pdfFileName, book.id).replace(/"/g, '');
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${downloadName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.send(pdfBuffer);
    })
  );

  app.delete(
    '/api/books/:id',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const idx = db.books.findIndex((b) => b.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'Buku tidak ditemukan.' });
        return;
      }

      const book = db.books[idx];
      const hasOpenLoan = db.loans.some(
        (l) =>
          l.bookId === book.id &&
          (l.status === 'pending_approval' || l.status === 'active' || l.status === 'overdue')
      );
      if (hasOpenLoan) {
        res.status(400).json({
          error: 'Buku tidak dapat dihapus karena masih memiliki peminjaman aktif atau pengajuan menunggu ACC.',
        });
        return;
      }

      await storage.deletePdf(book.id);
      const managedCover = extractManagedCoverFileName(book.coverUrl);
      if (managedCover) {
        await storage.deleteCoverImage(managedCover);
      }

      db.books.splice(idx, 1);
      const activity = recordActivity(
        'book:deleted',
        req.session!.name,
        'admin',
        `Menghapus koleksi: ${book.title}`,
        `ISBN ${book.isbn}`
      );
      const sync = await emitFullSync('book:deleted', activity);
      res.json({ deletedId: book.id, sync });
    })
  );

  // Member Reviews
  app.post(
    '/api/books/:id/reviews',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const book = db.books.find((b) => b.id === req.params.id);
      if (!book) {
        res.status(404).json({ error: 'Buku tidak ditemukan.' });
        return;
      }
      const ratingNum = Number(req.body.rating);
      const rating = Number.isFinite(ratingNum) ? Math.min(5, Math.max(1, Math.round(ratingNum))) : 5;
      const comment = sanitizeText(req.body.comment, 300);

      if (!comment || comment.length < 4) {
        res.status(400).json({ error: 'Ulasan minimal 4 karakter.' });
        return;
      }

      const review: BookReview = {
        id: `rev-${crypto.randomUUID().slice(0, 8)}`,
        bookId: book.id,
        memberId: req.session!.userId,
        memberName: req.session!.name,
        rating,
        comment,
        createdAt: new Date().toISOString(),
      };
      db.reviews.unshift(review);

      const activity = recordActivity(
        'review:created',
        req.session!.name,
        req.session!.role,
        `Memberi ulasan (${rating}/5): ${book.title}`,
        comment.slice(0, 80)
      );
      const sync = await emitFullSync('review:created', activity);
      res.status(201).json({ review, sync });
    })
  );

  // Member Bookmarks
  app.post(
    '/api/members/:id/bookmarks',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const memberId = req.params.id;
      if (req.session!.role !== 'admin' && req.session!.userId !== memberId) {
        res.status(403).json({ error: 'Akses ditolak.' });
        return;
      }
      const member = db.members.find((m) => m.id === memberId);
      if (!member) {
        res.status(404).json({ error: 'Anggota tidak ditemukan.' });
        return;
      }
      const bookId = sanitizeText(req.body.bookId, 64);
      if (!db.books.some((b) => b.id === bookId)) {
        res.status(404).json({ error: 'Buku tidak ditemukan.' });
        return;
      }

      const list = member.bookmarkIds ?? [];
      const exists = list.includes(bookId);
      member.bookmarkIds = exists ? list.filter((id) => id !== bookId) : [bookId, ...list];

      const sync = await emitFullSync('member:bookmark-updated');
      res.json({ bookmarkIds: member.bookmarkIds, saved: !exists, sync });
    })
  );

  // Member Registration & Status Management (Admin)
  app.post(
    '/api/members',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const name = sanitizeText(req.body.name, 80);
      const email = sanitizeText(req.body.email, 100).toLowerCase();
      const department = sanitizeText(req.body.department, 80) || 'Umum';
      const customCode = sanitizeText(req.body.memberCode, 32)
        .replace(/[^a-zA-Z0-9-]/g, '')
        .toUpperCase();
      const status = req.body.status === 'suspended' ? 'suspended' : 'active';

      if (!name || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'Nama lengkap dan format email anggota yang valid wajib diisi.' });
        return;
      }

      if (db.members.some((m) => m.email.toLowerCase() === email)) {
        res.status(409).json({ error: 'Email anggota sudah terdaftar.' });
        return;
      }

      let memberCode = customCode;
      if (!memberCode) {
        let maxNum = db.members.length;
        for (const m of db.members) {
          const match = m.memberCode.match(/(\d+)$/);
          if (match) {
            const parsed = Number(match[1]);
            if (Number.isFinite(parsed) && parsed > maxNum) maxNum = parsed;
          }
        }
        memberCode = `AGT-2026-${String(maxNum + 1).padStart(3, '0')}`;
      } else if (db.members.some((m) => m.memberCode.toUpperCase() === memberCode)) {
        res.status(409).json({ error: `Kode anggota ${memberCode} sudah digunakan.` });
        return;
      }

      const newMember: Member = {
        id: `mem-${crypto.randomUUID().slice(0, 8)}`,
        memberCode,
        name,
        email,
        department,
        status,
        bookmarkIds: [],
        joinedAt: new Date().toISOString(),
      };

      db.members.unshift(newMember);
      const activity = recordActivity(
        'member:created',
        req.session!.name,
        'admin',
        `Mendaftarkan anggota baru: ${newMember.name}`,
        `${newMember.memberCode} · ${newMember.department}`
      );
      const sync = await emitFullSync('member:created', activity);
      res.status(201).json({ member: newMember, sync });
    })
  );

  app.put(
    '/api/members/:id',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const member = db.members.find((m) => m.id === req.params.id);
      if (!member) {
        res.status(404).json({ error: 'Anggota tidak ditemukan.' });
        return;
      }

      const name = sanitizeText(req.body.name, 80) || member.name;
      const email = (sanitizeText(req.body.email, 100) || member.email).toLowerCase();
      const department = sanitizeText(req.body.department, 80) || member.department;
      const status = req.body.status === 'suspended' ? 'suspended' : 'active';

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'Format email anggota tidak valid.' });
        return;
      }

      if (db.members.some((m) => m.id !== member.id && m.email.toLowerCase() === email)) {
        res.status(409).json({ error: 'Email sudah digunakan oleh anggota lain.' });
        return;
      }

      member.name = name;
      member.email = email;
      member.department = department;
      member.status = status;

      const activity = recordActivity(
        'member:updated',
        req.session!.name,
        'admin',
        `Memperbarui data anggota: ${member.name}`,
        `${member.memberCode} · ${member.department}`
      );
      const sync = await emitFullSync('member:updated', activity);
      res.json({ member, sync });
    })
  );

  app.delete(
    '/api/members/:id',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const idx = db.members.findIndex((m) => m.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'Anggota tidak ditemukan.' });
        return;
      }

      const member = db.members[idx];
      const hasOpenLoan = db.loans.some(
        (l) =>
          l.memberId === member.id &&
          (l.status === 'pending_approval' || l.status === 'active' || l.status === 'overdue')
      );
      if (hasOpenLoan) {
        res.status(400).json({
          error: 'Anggota tidak dapat dihapus karena masih memiliki peminjaman aktif, tertunggak, atau menunggu ACC.',
        });
        return;
      }

      db.members.splice(idx, 1);
      if (db.memberCredentials) {
        delete db.memberCredentials[member.id];
      }
      const activity = recordActivity(
        'member:deleted',
        req.session!.name,
        'admin',
        `Menghapus anggota: ${member.name}`,
        `${member.memberCode} · ${member.department}`
      );
      const sync = await emitFullSync('member:deleted', activity);
      res.json({ deletedId: member.id, sync });
    })
  );

  app.patch(
    '/api/members/:id/status',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const member = db.members.find((m) => m.id === req.params.id);
      if (!member) {
        res.status(404).json({ error: 'Anggota tidak ditemukan.' });
        return;
      }
      const nextStatus = req.body.status === 'suspended' ? 'suspended' : 'active';
      member.status = nextStatus;

      const activity = recordActivity(
        'member:status',
        req.session!.name,
        'admin',
        `Mengubah status ${member.name}: ${nextStatus === 'active' ? 'Aktif' : 'Ditangguhkan'}`,
        member.memberCode
      );
      const sync = await emitFullSync('member:status', activity);
      res.json({ member, sync });
    })
  );

  // Reservations (Waitlist Queue)
  app.post(
    '/api/reservations',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const { bookId, memberId } = req.body as { bookId?: string; memberId?: string };
      const targetMemberId = req.session!.role === 'admin' && memberId ? memberId : req.session!.userId;
      const member = db.members.find((m) => m.id === targetMemberId);
      if (!member) {
        res.status(404).json({ error: 'Data anggota tidak ditemukan.' });
        return;
      }
      if (member.status !== 'active') {
        res.status(403).json({ error: 'Keanggotaan sedang ditangguhkan.' });
        return;
      }

      const book = db.books.find((b) => b.id === bookId);
      if (!book) {
        res.status(404).json({ error: 'Buku tidak ditemukan.' });
        return;
      }

      reconcileLoansAndBooks(db, {
        syncLocalPdfFs: storage.mode === 'local-fs',
      });
      if (book.availableCopies > 0) {
        res.status(400).json({ error: 'Buku masih tersedia, Anda dapat meminjam langsung.' });
        return;
      }

      const duplicate = db.reservations.some(
        (r) =>
          r.bookId === book.id &&
          r.memberId === member.id &&
          (r.status === 'waiting' || r.status === 'ready')
      );
      if (duplicate) {
        res.status(400).json({ error: 'Anda sudah berada dalam antrean reservasi buku ini.' });
        return;
      }

      const resNum = String(db.reservations.length + 1).padStart(3, '0');
      const reservation: Reservation = {
        id: `res-${crypto.randomUUID().slice(0, 8)}`,
        reservationCode: `RSV-2611-${resNum}`,
        bookId: book.id,
        bookTitle: book.title,
        memberId: member.id,
        memberName: member.name,
        memberCode: member.memberCode,
        status: 'waiting',
        createdAt: new Date().toISOString(),
        readyAt: null,
      };

      db.reservations.push(reservation);
      const activity = recordActivity(
        'reservation:created',
        member.name,
        req.session!.role,
        `Masuk antrean reservasi: ${book.title}`,
        `Kode ${reservation.reservationCode}`
      );
      const sync = await emitFullSync('reservation:created', activity);
      res.status(201).json({ reservation, sync });
    })
  );

  app.delete(
    '/api/reservations/:id',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const reservation = db.reservations.find((r) => r.id === req.params.id);
      if (!reservation) {
        res.status(404).json({ error: 'Reservasi tidak ditemukan.' });
        return;
      }
      if (req.session!.role !== 'admin' && reservation.memberId !== req.session!.userId) {
        res.status(403).json({ error: 'Tidak memiliki izin membatalkan reservasi ini.' });
        return;
      }
      if (reservation.status === 'fulfilled' || reservation.status === 'cancelled') {
        res.status(400).json({ error: 'Reservasi sudah selesai atau dibatalkan.' });
        return;
      }

      reservation.status = 'cancelled';
      const activity = recordActivity(
        'reservation:cancelled',
        req.session!.name,
        req.session!.role,
        `Membatalkan reservasi: ${reservation.bookTitle}`,
        reservation.reservationCode
      );
      const sync = await emitFullSync('reservation:cancelled', activity);
      res.json({ reservation, sync });
    })
  );

  // Loans (Borrow / Return / Extend / Settle Fine)
  app.post(
    '/api/loans',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const { bookId, memberId, durationDays } = req.body as {
        bookId?: string;
        memberId?: string;
        durationDays?: number;
      };

      const targetMemberId = req.session!.role === 'admin' && memberId ? memberId : req.session!.userId;
      const member = db.members.find((m) => m.id === targetMemberId);
      if (!member) {
        res.status(404).json({ error: 'Data anggota tidak ditemukan.' });
        return;
      }
      if (member.status !== 'active') {
        res.status(403).json({ error: 'Status keanggotaan ditangguhkan.' });
        return;
      }

      const book = db.books.find((b) => b.id === bookId);
      if (!book) {
        res.status(404).json({ error: 'Buku tidak ditemukan dalam katalog.' });
        return;
      }

      reconcileLoansAndBooks(db, {
        syncLocalPdfFs: storage.mode === 'local-fs',
      });
      if (book.availableCopies <= 0) {
        res.status(400).json({ error: 'Stok buku ini sedang habis dipinjam. Gunakan antrean reservasi.' });
        return;
      }

      const memberOpenLoans = db.loans.filter(
        (l) =>
          l.memberId === member.id &&
          (l.status === 'pending_approval' || l.status === 'active' || l.status === 'overdue')
      );
      if (memberOpenLoans.length >= MAX_ACTIVE_LOANS_PER_MEMBER) {
        res.status(400).json({
          error: `Batas maksimal ${MAX_ACTIVE_LOANS_PER_MEMBER} buku aktif atau pengajuan per anggota telah tercapai.`,
        });
        return;
      }

      if (memberOpenLoans.some((l) => l.bookId === book.id)) {
        res.status(400).json({ error: 'Anda sudah meminjam atau sedang mengajukan judul buku yang sama.' });
        return;
      }

      const validDays: 7 | 14 = durationDays === 14 ? 14 : 7;
      const now = new Date();
      const due = new Date(now);
      due.setDate(now.getDate() + validDays);
      const isAdminDirect = req.session!.role === 'admin';

      const loanNum = String(db.loans.length + 1).padStart(3, '0');
      const newLoan: Loan = {
        id: `ln-${crypto.randomUUID().slice(0, 8)}`,
        loanCode: `PJM-2611-${loanNum}`,
        bookId: book.id,
        bookTitle: book.title,
        bookAuthor: book.author,
        bookIsbn: book.isbn,
        memberId: member.id,
        memberName: member.name,
        memberCode: member.memberCode,
        borrowedAt: now.toISOString(),
        dueAt: due.toISOString(),
        returnedAt: null,
        requestedDurationDays: validDays,
        approvedAt: isAdminDirect ? now.toISOString() : null,
        approvedBy: isAdminDirect ? req.session!.name : null,
        rejectedAt: null,
        rejectedBy: null,
        rejectionReason: null,
        extendedCount: 0,
        fineAmount: 0,
        finePaid: false,
        status: isAdminDirect ? 'active' : 'pending_approval',
      };

      if (isAdminDirect) {
        const matchingReservation = db.reservations.find(
          (r) =>
            r.bookId === book.id &&
            r.memberId === member.id &&
            (r.status === 'ready' || r.status === 'waiting')
        );
        if (matchingReservation) {
          matchingReservation.status = 'fulfilled';
        }
        book.borrowCount += 1;
      }

      db.loans.unshift(newLoan);
      reconcileLoansAndBooks(db, {
        syncLocalPdfFs: storage.mode === 'local-fs',
      });

      const activity = recordActivity(
        'loan:created',
        isAdminDirect ? `${req.session!.name} (untuk ${member.name})` : member.name,
        req.session!.role,
        isAdminDirect
          ? `Peminjaman baru (ACC langsung): ${book.title}`
          : `Pengajuan pinjam (menunggu ACC petugas): ${book.title}`,
        `Kode ${newLoan.loanCode} · Durasi ${validDays} hari`
      );
      const sync = await emitFullSync('loan:created', activity);
      res.status(201).json({ loan: newLoan, sync });
    })
  );

  app.post(
    '/api/loans/:id/approve',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const loan = db.loans.find((l) => l.id === req.params.id);
      if (!loan) {
        res.status(404).json({ error: 'Transaksi peminjaman tidak ditemukan.' });
        return;
      }
      if (loan.status !== 'pending_approval') {
        res.status(400).json({ error: 'Hanya pengajuan berstatus menunggu ACC yang dapat disetujui.' });
        return;
      }

      const book = db.books.find((b) => b.id === loan.bookId);
      if (!book) {
        res.status(404).json({ error: 'Koleksi buku tidak ditemukan.' });
        return;
      }

      reconcileLoansAndBooks(db, {
        syncLocalPdfFs: storage.mode === 'local-fs',
      });
      if (book.availableCopies <= 0) {
        res.status(400).json({
          error: 'Stok salinan buku sedang habis. Pengajuan tidak dapat di-ACC saat ini.',
        });
        return;
      }

      const validDays = loan.requestedDurationDays === 14 ? 14 : 7;
      const now = new Date();
      const due = new Date(now);
      due.setDate(now.getDate() + validDays);

      loan.status = 'active';
      loan.borrowedAt = now.toISOString();
      loan.dueAt = due.toISOString();
      loan.approvedAt = now.toISOString();
      loan.approvedBy = req.session!.name;
      loan.rejectedAt = null;
      loan.rejectedBy = null;
      loan.rejectionReason = null;

      const matchingReservation = db.reservations.find(
        (r) =>
          r.bookId === book.id &&
          r.memberId === loan.memberId &&
          (r.status === 'ready' || r.status === 'waiting')
      );
      if (matchingReservation) {
        matchingReservation.status = 'fulfilled';
      }

      book.borrowCount += 1;
      reconcileLoansAndBooks(db, {
        syncLocalPdfFs: storage.mode === 'local-fs',
      });

      const activity = recordActivity(
        'loan:approved',
        req.session!.name,
        'admin',
        `ACC peminjaman (${loan.memberName}): ${loan.bookTitle}`,
        `Kode ${loan.loanCode} · Akses virtual dibuka (${validDays} hari)`
      );
      const sync = await emitFullSync('loan:approved', activity);
      res.json({ loan, sync });
    })
  );

  app.post(
    '/api/loans/:id/reject',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const loan = db.loans.find((l) => l.id === req.params.id);
      if (!loan) {
        res.status(404).json({ error: 'Transaksi peminjaman tidak ditemukan.' });
        return;
      }
      if (loan.status !== 'pending_approval') {
        res.status(400).json({ error: 'Hanya pengajuan berstatus menunggu ACC yang dapat ditolak.' });
        return;
      }

      const reason =
        sanitizeText(req.body?.reason, 200) ||
        'Pengajuan peminjaman ditolak oleh petugas pustaka.';
      loan.status = 'rejected';
      loan.rejectedAt = new Date().toISOString();
      loan.rejectedBy = req.session!.name;
      loan.rejectionReason = reason;
      reconcileLoansAndBooks(db, {
        syncLocalPdfFs: storage.mode === 'local-fs',
      });

      const activity = recordActivity(
        'loan:rejected',
        req.session!.name,
        'admin',
        `Menolak pengajuan pinjam (${loan.memberName}): ${loan.bookTitle}`,
        `${loan.loanCode} · ${reason}`
      );
      const sync = await emitFullSync('loan:rejected', activity);
      res.json({ loan, sync });
    })
  );

  app.post(
    '/api/loans/:id/return',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const loan = db.loans.find((l) => l.id === req.params.id);
      if (!loan) {
        res.status(404).json({ error: 'Transaksi peminjaman tidak ditemukan.' });
        return;
      }

      if (req.session!.role !== 'admin' && loan.memberId !== req.session!.userId) {
        res.status(403).json({ error: 'Anda tidak memiliki izin untuk memproses pinjaman ini.' });
        return;
      }

      if (loan.status === 'pending_approval' || loan.status === 'rejected') {
        res.status(400).json({ error: 'Peminjaman belum disetujui petugas sehingga belum dapat dikembalikan.' });
        return;
      }

      if (loan.status === 'returned') {
        res.status(400).json({ error: 'Buku ini sudah dikembalikan sebelumnya.' });
        return;
      }

      const now = new Date();
      const lateDays = calculateDaysLate(loan.dueAt, now);
      loan.returnedAt = now.toISOString();
      loan.fineAmount = lateDays * FINE_PER_DAY;
      loan.status = 'returned';
      reconcileLoansAndBooks(db, {
        syncLocalPdfFs: storage.mode === 'local-fs',
      });

      const fineText =
        loan.fineAmount > 0 ? `Denda Rp ${loan.fineAmount.toLocaleString('id-ID')}` : 'Tepat waktu';
      const activity = recordActivity(
        'loan:returned',
        req.session!.name,
        req.session!.role,
        `Pengembalian buku: ${loan.bookTitle}`,
        `Kode ${loan.loanCode} · ${fineText}`
      );

      const nextWaiting = db.reservations.find(
        (r) => r.bookId === loan.bookId && r.status === 'waiting'
      );
      if (nextWaiting) {
        nextWaiting.status = 'ready';
        nextWaiting.readyAt = now.toISOString();
        recordActivity(
          'reservation:ready',
          'Sistem Antrean',
          'system',
          `Buku tersedia untuk antrean: ${nextWaiting.bookTitle}`,
          `${nextWaiting.memberName} (${nextWaiting.reservationCode}) dapat meminjam sekarang`
        );
      }

      const sync = await emitFullSync('loan:returned', activity);
      res.json({ loan, sync });
    })
  );

  app.post(
    '/api/loans/:id/extend',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const loan = db.loans.find((l) => l.id === req.params.id);
      if (!loan) {
        res.status(404).json({ error: 'Transaksi peminjaman tidak ditemukan.' });
        return;
      }

      if (req.session!.role !== 'admin' && loan.memberId !== req.session!.userId) {
        res.status(403).json({ error: 'Anda tidak memiliki izin untuk memperpanjang pinjaman ini.' });
        return;
      }

      reconcileLoansAndBooks(db, {
        syncLocalPdfFs: storage.mode === 'local-fs',
      });
      if (loan.status === 'pending_approval' || loan.status === 'rejected') {
        res.status(400).json({ error: 'Peminjaman belum disetujui (ACC) oleh petugas.' });
        return;
      }
      if (loan.status === 'returned') {
        res.status(400).json({ error: 'Buku sudah dikembalikan.' });
        return;
      }
      if (loan.status === 'overdue') {
        res.status(400).json({ error: 'Pinjaman yang terlambat tidak dapat diperpanjang otomatis.' });
        return;
      }
      if (loan.extendedCount >= 1) {
        res.status(400).json({ error: 'Batas perpanjangan maksimal 1 kali telah digunakan.' });
        return;
      }

      const due = new Date(loan.dueAt);
      due.setDate(due.getDate() + 7);
      loan.dueAt = due.toISOString();
      loan.extendedCount += 1;

      const activity = recordActivity(
        'loan:extended',
        req.session!.name,
        req.session!.role,
        `Perpanjangan masa pinjam (+7 hari): ${loan.bookTitle}`,
        `Kode ${loan.loanCode}`
      );
      const sync = await emitFullSync('loan:extended', activity);
      res.json({ loan, sync });
    })
  );

  app.post(
    '/api/loans/:id/submit-fine-proof',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const loan = db.loans.find((l) => l.id === req.params.id);
      if (!loan) {
        res.status(404).json({ error: 'Transaksi peminjaman tidak ditemukan.' });
        return;
      }
      if (req.session!.role !== 'admin' && loan.memberId !== req.session!.userId) {
        res.status(403).json({ error: 'Anda tidak memiliki izin untuk membayar denda pinjaman ini.' });
        return;
      }

      reconcileLoansAndBooks(db, {
        syncLocalPdfFs: storage.mode === 'local-fs',
      });
      if (loan.fineAmount <= 0 || loan.finePaid) {
        res.status(400).json({ error: 'Tidak ada tagihan denda yang perlu dibayar pada transaksi ini.' });
        return;
      }

      const rawMethod = req.body?.method;
      if (rawMethod !== 'bank_transfer' && rawMethod !== 'qris') {
        res.status(400).json({ error: 'Metode pembayaran harus Transfer Rekening atau QRIS.' });
        return;
      }
      const method: FinePaymentMethod = rawMethod;
      const channelLabel = sanitizeText(req.body?.channelLabel, 80);
      const referenceCode = sanitizeText(req.body?.referenceCode, 64);
      const payerName = sanitizeText(req.body?.payerName, 80) || req.session!.name;
      const notes = sanitizeText(req.body?.notes, 200);
      const proofFileName = sanitizeText(req.body?.proofFileName, 80) || 'bukti-pembayaran.jpg';
      const rawProofImage = typeof req.body?.proofImageDataUrl === 'string' ? req.body.proofImageDataUrl.trim() : '';

      if (!channelLabel || referenceCode.length < 3) {
        res.status(400).json({
          error: 'Tujuan pembayaran dan nomor referensi transaksi (minimal 3 karakter) wajib diisi.',
        });
        return;
      }

      const validImagePattern = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;
      if (!validImagePattern.test(rawProofImage) || rawProofImage.length > 650_000) {
        res.status(400).json({
          error: 'Bukti pembayaran harus berupa gambar PNG, JPG, atau WEBP dengan ukuran maksimal ~450KB.',
        });
        return;
      }

      const proof: FinePaymentProof = {
        method,
        channelLabel,
        referenceCode,
        proofImageDataUrl: rawProofImage,
        proofFileName,
        payerName,
        notes: notes || undefined,
        submittedAt: new Date().toISOString(),
        verifiedAt: null,
        verifiedBy: null,
        rejectionReason: null,
      };

      loan.finePaymentStatus = 'pending_verification';
      loan.finePaymentProof = proof;

      const methodText = method === 'qris' ? 'QRIS' : 'Transfer Rekening';
      const activity = recordActivity(
        'fine:submitted',
        req.session!.name,
        req.session!.role,
        `Mengunggah bukti bayar denda (${methodText}): Rp ${loan.fineAmount.toLocaleString('id-ID')}`,
        `Kode ${loan.loanCode} · Ref ${referenceCode}`
      );
      const sync = await emitFullSync('fine:submitted', activity);
      res.json({ loan, sync });
    })
  );

  app.post(
    '/api/loans/:id/pay-fine',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const loan = db.loans.find((l) => l.id === req.params.id);
      if (!loan) {
        res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
        return;
      }
      if (loan.fineAmount <= 0 || loan.finePaid) {
        res.status(400).json({ error: 'Tidak ada denda belum lunas pada transaksi ini.' });
        return;
      }
      loan.finePaid = true;
      loan.finePaymentStatus = 'verified';
      if (loan.finePaymentProof) {
        loan.finePaymentProof.verifiedAt = new Date().toISOString();
        loan.finePaymentProof.verifiedBy = req.session!.name;
        loan.finePaymentProof.rejectionReason = null;
      }
      const activity = recordActivity(
        'fine:paid',
        req.session!.name,
        'admin',
        `Pelunasan denda (${loan.memberName}): Rp ${loan.fineAmount.toLocaleString('id-ID')}`,
        `Kode ${loan.loanCode} · ${loan.bookTitle}`
      );
      const sync = await emitFullSync('fine:paid', activity);
      res.json({ loan, sync });
    })
  );

  app.post(
    '/api/loans/:id/reject-fine-proof',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const loan = db.loans.find((l) => l.id === req.params.id);
      if (!loan) {
        res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
        return;
      }
      if (!loan.finePaymentProof || loan.finePaid) {
        res.status(400).json({ error: 'Tidak ada bukti pembayaran tertunda pada transaksi ini.' });
        return;
      }
      const reason =
        sanitizeText(req.body?.reason, 200) ||
        'Bukti transfer atau nominal tidak sesuai. Silakan unggah ulang bukti yang jelas.';
      loan.finePaid = false;
      loan.finePaymentStatus = 'rejected';
      loan.finePaymentProof.rejectionReason = reason;
      loan.finePaymentProof.verifiedAt = new Date().toISOString();
      loan.finePaymentProof.verifiedBy = req.session!.name;

      const activity = recordActivity(
        'fine:rejected',
        req.session!.name,
        'admin',
        `Menolak bukti bayar denda (${loan.memberName}): ${loan.loanCode}`,
        reason
      );
      const sync = await emitFullSync('fine:rejected', activity);
      res.json({ loan, sync });
    })
  );

  app.post(
    '/api/reports/generate',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const allowedKinds: ReportKind[] = [
        'Harian',
        'Mingguan',
        'Bulanan',
        'Audit Keterlambatan',
        'Otomatis',
      ];
      const kind: ReportKind = allowedKinds.includes(req.body.kind) ? req.body.kind : 'Harian';
      const report = buildReportSnapshot(db, kind, 'manual', req.session!.name);
      db.reports.unshift(report);
      if (db.reports.length > 40) {
        db.reports = db.reports.slice(0, 40);
      }

      const activity = recordActivity(
        'report:generated',
        req.session!.name,
        'admin',
        `Membuat ${report.title}`,
        `${report.reportCode} · ${report.metrics.activeLoans} pinjaman aktif`
      );
      const sync = await emitFullSync('report:generated', activity);
      res.status(201).json({ report, sync });
    })
  );

  app.put(
    '/api/reports/schedule',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const enabled = Boolean(req.body.enabled);
      const freqList: ReportFrequency[] = ['daily', 'weekly', 'monthly'];
      const frequency: ReportFrequency = freqList.includes(req.body.frequency)
        ? req.body.frequency
        : db.reportSchedule.frequency;
      const hourNum = Number(req.body.runHour);
      const runHour = Number.isFinite(hourNum) && hourNum >= 0 && hourNum <= 23 ? Math.round(hourNum) : 17;

      db.reportSchedule = {
        ...db.reportSchedule,
        enabled,
        frequency,
        runHour,
        nextRunAt: computeNextRunAt(frequency, runHour),
      };

      const freqText = frequency === 'daily' ? 'Harian' : frequency === 'weekly' ? 'Mingguan' : 'Bulanan';
      const activity = recordActivity(
        'report:generated',
        req.session!.name,
        'admin',
        `Memperbarui jadwal pelaporan otomatis (${enabled ? 'Aktif' : 'Nonaktif'})`,
        `Frekuensi ${freqText} · Pukul ${String(runHour).padStart(2, '0')}:00`
      );
      const sync = await emitFullSync('report:schedule-updated', activity);
      res.json({ reportSchedule: db.reportSchedule, sync });
    })
  );

  app.get('/api/reports/:id/csv', requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const report = db.reports.find((r) => r.id === req.params.id);
    if (!report) {
      res.status(404).json({ error: 'Laporan tidak ditemukan.' });
      return;
    }

    const escapeCsv = (val: string | number) => {
      const str = String(val).replace(/"/g, '""');
      return `"${str}"`;
    };

    const lines: string[] = [
      ['Kode Laporan', report.reportCode].map(escapeCsv).join(','),
      ['Judul', report.title].map(escapeCsv).join(','),
      ['Jenis', report.kind].map(escapeCsv).join(','),
      ['Dibuat Oleh', report.generatedBy].map(escapeCsv).join(','),
      ['Waktu Pembuatan', new Date(report.generatedAt).toLocaleString('id-ID')].map(escapeCsv).join(','),
      '',
      ['Metrik Sirkulasi', 'Nilai'].map(escapeCsv).join(','),
      ['Total Judul Koleksi', report.metrics.totalTitles].map(escapeCsv).join(','),
      ['Total Eksemplar', report.metrics.totalCopies].map(escapeCsv).join(','),
      ['Eksemplar Tersedia', report.metrics.availableCopies].map(escapeCsv).join(','),
      ['Peminjaman Aktif', report.metrics.activeLoans].map(escapeCsv).join(','),
      ['Peminjaman Terlambat', report.metrics.overdueLoans].map(escapeCsv).join(','),
      ['Dipinjam dalam Periode', report.metrics.borrowedInPeriod].map(escapeCsv).join(','),
      ['Dikembalikan dalam Periode', report.metrics.returnedInPeriod].map(escapeCsv).join(','),
      ['Rasio Pengembalian Tepat Waktu (%)', report.metrics.onTimeRate].map(escapeCsv).join(','),
      ['Tingkat Utilisasi Koleksi (%)', report.metrics.utilizationRate].map(escapeCsv).join(','),
      ['Estimasi Total Denda Berjalan (Rp)', report.metrics.totalAccruedFines].map(escapeCsv).join(','),
      '',
      ['Daftar Keterlambatan', 'Judul Buku', 'Anggota', 'Hari Terlambat', 'Estimasi Denda (Rp)']
        .map(escapeCsv)
        .join(','),
      ...report.overdueSnapshot.map((o) =>
        [o.loanCode, o.bookTitle, o.memberName, o.daysLate, o.estimatedFine].map(escapeCsv).join(',')
      ),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${report.reportCode}.csv"`);
    res.send(`\uFEFF${lines.join('\n')}`);
  });

  if (options?.enableBackgroundScheduler !== false && !IS_VERCEL) {
    setInterval(() => {
      void (async () => {
        try {
          await ensureInitialized();
          if (!db.reportSchedule.enabled) return;
          const nowMs = Date.now();
          const nextRunMs = new Date(db.reportSchedule.nextRunAt).getTime();
          if (nowMs >= nextRunMs) {
            const kindMap: Record<ReportFrequency, ReportKind> = {
              daily: 'Harian',
              weekly: 'Mingguan',
              monthly: 'Bulanan',
            };
            const report = buildReportSnapshot(
              db,
              kindMap[db.reportSchedule.frequency],
              'auto',
              'Penjadwal Otomatis Sistem'
            );
            db.reports.unshift(report);
            db.reportSchedule.lastRunAt = new Date().toISOString();
            db.reportSchedule.nextRunAt = computeNextRunAt(
              db.reportSchedule.frequency,
              db.reportSchedule.runHour
            );
            const activity = recordActivity(
              'report:generated',
              'Sistem Otomatis',
              'system',
              `Pelaporan otomatis selesai: ${report.title}`,
              `${report.reportCode} · Utilisasi ${report.metrics.utilizationRate}%`
            );
            await emitFullSync('report:auto-generated', activity);
          }
        } catch {
          // Ignore background scheduler failure
        }
      })();
    }, 60000);
  }

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api')) {
      next(err);
      return;
    }
    const errObj = err as { type?: string; status?: number; message?: string };
    if (errObj?.type === 'entity.too.large' || errObj?.status === 413) {
      res.status(413).json({
        error: 'Ukuran berkas yang dikirim terlalu besar untuk diproses server (maksimal 12 MB).',
      });
      return;
    }
    if (errObj?.type === 'entity.parse.failed' || errObj?.status === 400) {
      res.status(400).json({
        error: 'Format permintaan tidak valid.',
      });
      return;
    }
    res.status(500).json({
      error: 'Terjadi kesalahan internal pada server.',
    });
  });

  return app;
}
