import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { del, get as blobGet, list as blobList, put as blobPut, type BlobAccessType } from '@vercel/blob';
import type { StorageMode } from '../src/types/library.ts';

const REDIS_CHUNK_BASE64_LEN = 480_000; // ~360KB binary per Redis key, safely below 1MB REST limit

export interface StorageBackend {
  mode: StorageMode;
  isPersistent: boolean;
  getSyncVersion(): Promise<number>;
  loadDbState(): Promise<{ state: unknown | null; version: number }>;
  saveDbState(state: unknown, nextVersion: number): Promise<void>;
  savePdf(bookId: string, buffer: Buffer): Promise<void>;
  getPdf(bookId: string): Promise<Buffer | null>;
  deletePdf(bookId: string): Promise<void>;
  hasPdf(bookId: string): Promise<boolean>;
  savePdfChunk(uploadId: string, chunkIndex: number, buffer: Buffer): Promise<void>;
  assemblePdfChunks(uploadId: string, totalChunks: number): Promise<Buffer | null>;
  saveCoverImage(fileName: string, buffer: Buffer, mime: string): Promise<string>;
  getCoverImage(fileName: string): Promise<{ buffer: Buffer; mime: string } | null>;
  deleteCoverImage(fileName: string): Promise<void>;
  saveGalleryImage(fileName: string, buffer: Buffer, mime: string): Promise<string>;
  getGalleryImage(fileName: string): Promise<{ buffer: Buffer; mime: string } | null>;
  deleteGalleryImage(fileName: string): Promise<void>;
  listGalleryImages(): Promise<string[]>;
}

interface RedisClient {
  cmd<T = unknown>(args: Array<string | number>): Promise<T>;
}

function createRedisClient(url: string, token: string): RedisClient {
  const baseUrl = url.replace(/\/+$/, '');
  return {
    async cmd<T = unknown>(args: Array<string | number>): Promise<T> {
      const res = await fetch(baseUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(args),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`Redis REST error (${res.status}): ${text.slice(0, 160)}`);
      }
      const data = (await res.json()) as { result?: T; error?: string };
      if (data.error) {
        throw new Error(`Redis command error: ${data.error}`);
      }
      return data.result as T;
    },
  };
}

interface BlobHelper {
  putBuffer(pathname: string, body: Buffer | string, contentType: string, cacheMaxAge?: number): Promise<void>;
  getBuffer(pathname: string, useCache?: boolean): Promise<{ buffer: Buffer; contentType: string } | null>;
  exists(pathname: string): Promise<boolean>;
  remove(pathname: string): Promise<void>;
  listNames(prefix: string): Promise<string[]>;
}

function createBlobHelper(token: string): BlobHelper {
  let detectedAccess: BlobAccessType = 'public';

  async function withAccessFallback<T>(fn: (access: BlobAccessType) => Promise<T>): Promise<T> {
    try {
      return await fn(detectedAccess);
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      const name = err instanceof Error ? err.name : '';
      const shouldFlip =
        name === 'BlobAccessError' ||
        msg.includes('private') ||
        msg.includes('public access') ||
        msg.includes('access');
      if (shouldFlip) {
        const altAccess: BlobAccessType = detectedAccess === 'public' ? 'private' : 'public';
        const result = await fn(altAccess);
        detectedAccess = altAccess;
        return result;
      }
      throw err;
    }
  }

  return {
    async putBuffer(pathname, body, contentType, cacheMaxAge = 60) {
      await withAccessFallback(async (access) => {
        await blobPut(pathname, body, {
          access,
          token,
          allowOverwrite: true,
          addRandomSuffix: false,
          contentType,
          cacheControlMaxAge: cacheMaxAge,
        });
      });
    },
    async getBuffer(pathname, useCache = true) {
      return withAccessFallback(async (access) => {
        const result = await blobGet(pathname, {
          access,
          token,
          useCache,
        });
        if (!result || result.statusCode !== 200 || !result.stream) {
          return null;
        }
        const ab = await new Response(result.stream).arrayBuffer();
        return {
          buffer: Buffer.from(ab),
          contentType: result.blob.contentType || 'application/octet-stream',
        };
      });
    },
    async exists(pathname) {
      const listed = await blobList({ prefix: pathname, limit: 5, token });
      return listed.blobs.some((b) => b.pathname === pathname);
    },
    async remove(pathname) {
      try {
        await del(pathname, { token });
      } catch {
        // ignore missing blob on delete
      }
    },
    async listNames(prefix) {
      const listed = await blobList({ prefix, limit: 200, token });
      return listed.blobs.map((b) => path.posix.basename(b.pathname));
    },
  };
}

function guessImageMimeFromName(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

export function createStorageBackend(options: {
  isVercel: boolean;
  dataDir: string;
}): StorageBackend {
  const { isVercel, dataDir } = options;
  const pdfDir = path.resolve(dataDir, 'pdfs');
  const coverDir = path.resolve(dataDir, 'covers');
  const galleryDir = path.resolve(dataDir, 'gallery');
  const chunksDir = path.resolve(dataDir, 'chunks');
  const dbFile = path.resolve(dataDir, 'library-db.json');
  const versionFile = path.resolve(dataDir, 'library-version.txt');

  const redisUrl = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').trim();
  const redisToken = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  const blobToken = (process.env.BLOB_READ_WRITE_TOKEN || '').trim();

  const redis = redisUrl && redisToken ? createRedisClient(redisUrl, redisToken) : null;
  const blob = blobToken ? createBlobHelper(blobToken) : null;

  const mode: StorageMode =
    redis && blob
      ? 'redis+blob'
      : redis
      ? 'redis'
      : blob
      ? 'blob'
      : isVercel
      ? 'ephemeral-tmp'
      : 'local-fs';

  const isPersistent = mode !== 'ephemeral-tmp';

  function ensureLocalDirs() {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.mkdirSync(pdfDir, { recursive: true });
      fs.mkdirSync(coverDir, { recursive: true });
      fs.mkdirSync(galleryDir, { recursive: true });
      fs.mkdirSync(chunksDir, { recursive: true });
    } catch {
      // ignore if read-only
    }
  }

  function safeLocalPath(dir: string, fileName: string): string | null {
    const clean = path.basename(fileName);
    if (!clean || clean !== fileName || clean.includes('..')) return null;
    const resolved = path.resolve(dir, clean);
    if (!resolved.startsWith(dir + path.sep)) return null;
    return resolved;
  }

  // Local FS helpers
  function readLocalVersion(): number {
    try {
      if (fs.existsSync(versionFile)) {
        const parsed = Number(fs.readFileSync(versionFile, 'utf-8').trim());
        if (Number.isFinite(parsed) && parsed > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return 1;
  }

  function writeLocalVersion(v: number): void {
    try {
      ensureLocalDirs();
      fs.writeFileSync(versionFile, String(v), 'utf-8');
    } catch {
      // ignore
    }
  }

  // Redis keys
  const REDIS_DB_KEY = 'kazyfi:db:v1';
  const REDIS_VERSION_KEY = 'kazyfi:db:version';

  // Blob paths
  const BLOB_DB_PATH = 'kazyfi-state/library-db.json';
  const BLOB_VERSION_PATH = 'kazyfi-state/version.txt';

  return {
    mode,
    isPersistent,

    async getSyncVersion() {
      if (redis) {
        try {
          const val = await redis.cmd<string | number | null>(['GET', REDIS_VERSION_KEY]);
          const num = Number(val);
          return Number.isFinite(num) && num > 0 ? num : 1;
        } catch {
          return 1;
        }
      }
      if (blob) {
        try {
          const res = await blob.getBuffer(BLOB_VERSION_PATH, false);
          if (res) {
            const num = Number(res.buffer.toString('utf-8').trim());
            if (Number.isFinite(num) && num > 0) return num;
          }
        } catch {
          // ignore
        }
        return 1;
      }
      return readLocalVersion();
    },

    async loadDbState() {
      if (redis) {
        try {
          const [rawDb, rawVer] = await redis.cmd<Array<string | null>>([
            'MGET',
            REDIS_DB_KEY,
            REDIS_VERSION_KEY,
          ]);
          const version = Number(rawVer) > 0 ? Number(rawVer) : 1;
          if (typeof rawDb === 'string' && rawDb.trim()) {
            return { state: JSON.parse(rawDb), version };
          }
          return { state: null, version };
        } catch {
          // fallback if redis has no state yet
        }
      }
      if (blob) {
        try {
          const [dbRes, verRes] = await Promise.all([
            blob.getBuffer(BLOB_DB_PATH, false),
            blob.getBuffer(BLOB_VERSION_PATH, false),
          ]);
          const version = verRes
            ? Math.max(1, Number(verRes.buffer.toString('utf-8').trim()) || 1)
            : 1;
          if (dbRes) {
            return { state: JSON.parse(dbRes.buffer.toString('utf-8')), version };
          }
          return { state: null, version };
        } catch {
          // ignore
        }
      }
      try {
        ensureLocalDirs();
        if (!fs.existsSync(dbFile)) {
          return { state: null, version: readLocalVersion() };
        }
        const raw = fs.readFileSync(dbFile, 'utf-8');
        return { state: JSON.parse(raw), version: readLocalVersion() };
      } catch {
        return { state: null, version: 1 };
      }
    },

    async saveDbState(state, nextVersion) {
      const json = JSON.stringify(state);
      if (redis) {
        await redis.cmd(['SET', REDIS_DB_KEY, json]);
        await redis.cmd(['SET', REDIS_VERSION_KEY, String(nextVersion)]);
        return;
      }
      if (blob) {
        await Promise.all([
          blob.putBuffer(BLOB_DB_PATH, json, 'application/json', 0),
          blob.putBuffer(BLOB_VERSION_PATH, String(nextVersion), 'text/plain', 0),
        ]);
        return;
      }
      try {
        ensureLocalDirs();
        const tmpFile = `${dbFile}.${crypto.randomUUID().slice(0, 8)}.tmp`;
        fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf-8');
        fs.renameSync(tmpFile, dbFile);
        writeLocalVersion(nextVersion);
      } catch {
        // Fallback gracefully if filesystem is read-only
      }
    },

    async savePdf(bookId, buffer) {
      if (blob) {
        await blob.putBuffer(`kazyfi-pdfs/${bookId}.pdf`, buffer, 'application/pdf', 60);
        return;
      }
      if (redis) {
        const b64 = buffer.toString('base64');
        const oldMetaRaw = await redis.cmd<string | null>(['GET', `kazyfi:pdf:${bookId}:meta`]);
        if (oldMetaRaw) {
          try {
            const oldMeta = JSON.parse(oldMetaRaw) as { chunks?: number };
            if (oldMeta.chunks && oldMeta.chunks > 0) {
              const delKeys = Array.from(
                { length: oldMeta.chunks },
                (_, idx) => `kazyfi:pdf:${bookId}:c:${idx}`
              );
              await redis.cmd(['DEL', ...delKeys]);
            }
          } catch {
            // ignore
          }
        }
        const chunks: string[] = [];
        for (let offset = 0; offset < b64.length; offset += REDIS_CHUNK_BASE64_LEN) {
          chunks.push(b64.slice(offset, offset + REDIS_CHUNK_BASE64_LEN));
        }
        for (let i = 0; i < chunks.length; i += 1) {
          await redis.cmd(['SET', `kazyfi:pdf:${bookId}:c:${i}`, chunks[i]]);
        }
        await redis.cmd([
          'SET',
          `kazyfi:pdf:${bookId}:meta`,
          JSON.stringify({ chunks: chunks.length, size: buffer.length }),
        ]);
        return;
      }
      ensureLocalDirs();
      const target = safeLocalPath(pdfDir, `${bookId}.pdf`);
      if (!target) throw new Error('Invalid PDF path');
      const tmp = `${target}.${crypto.randomUUID().slice(0, 8)}.tmp`;
      fs.writeFileSync(tmp, buffer);
      fs.renameSync(tmp, target);
    },

    async getPdf(bookId) {
      if (blob) {
        const res = await blob.getBuffer(`kazyfi-pdfs/${bookId}.pdf`, false);
        return res ? res.buffer : null;
      }
      if (redis) {
        const metaRaw = await redis.cmd<string | null>(['GET', `kazyfi:pdf:${bookId}:meta`]);
        if (!metaRaw) return null;
        const meta = JSON.parse(metaRaw) as { chunks: number };
        if (!meta.chunks || meta.chunks <= 0) return null;
        const keys = Array.from({ length: meta.chunks }, (_, idx) => `kazyfi:pdf:${bookId}:c:${idx}`);
        const parts = await redis.cmd<Array<string | null>>(['MGET', ...keys]);
        if (parts.some((p) => typeof p !== 'string')) return null;
        return Buffer.from(parts.join(''), 'base64');
      }
      const target = safeLocalPath(pdfDir, `${bookId}.pdf`);
      if (!target || !fs.existsSync(target)) return null;
      return fs.readFileSync(target);
    },

    async deletePdf(bookId) {
      if (blob) {
        await blob.remove(`kazyfi-pdfs/${bookId}.pdf`);
        return;
      }
      if (redis) {
        const metaRaw = await redis.cmd<string | null>(['GET', `kazyfi:pdf:${bookId}:meta`]);
        const keys = [`kazyfi:pdf:${bookId}:meta`];
        if (metaRaw) {
          try {
            const meta = JSON.parse(metaRaw) as { chunks?: number };
            for (let i = 0; i < (meta.chunks || 0); i += 1) {
              keys.push(`kazyfi:pdf:${bookId}:c:${i}`);
            }
          } catch {
            // ignore
          }
        }
        await redis.cmd(['DEL', ...keys]);
        return;
      }
      const target = safeLocalPath(pdfDir, `${bookId}.pdf`);
      if (target && fs.existsSync(target)) {
        try {
          fs.unlinkSync(target);
        } catch {
          // ignore
        }
      }
    },

    async hasPdf(bookId) {
      if (blob) {
        return blob.exists(`kazyfi-pdfs/${bookId}.pdf`);
      }
      if (redis) {
        const exists = await redis.cmd<number>(['EXISTS', `kazyfi:pdf:${bookId}:meta`]);
        return exists === 1;
      }
      const target = safeLocalPath(pdfDir, `${bookId}.pdf`);
      return Boolean(target && fs.existsSync(target));
    },

    async savePdfChunk(uploadId, chunkIndex, buffer) {
      if (blob) {
        await blob.putBuffer(
          `kazyfi-chunks/${uploadId}/${chunkIndex}.part`,
          buffer,
          'application/octet-stream',
          0
        );
        return;
      }
      if (redis) {
        const b64 = buffer.toString('base64');
        const subChunks: string[] = [];
        for (let offset = 0; offset < b64.length; offset += REDIS_CHUNK_BASE64_LEN) {
          subChunks.push(b64.slice(offset, offset + REDIS_CHUNK_BASE64_LEN));
        }
        for (let i = 0; i < subChunks.length; i += 1) {
          await redis.cmd([
            'SET',
            `kazyfi:up:${uploadId}:${chunkIndex}:${i}`,
            subChunks[i],
            'EX',
            900,
          ]);
        }
        await redis.cmd([
          'SET',
          `kazyfi:up:${uploadId}:${chunkIndex}:count`,
          String(subChunks.length),
          'EX',
          900,
        ]);
        return;
      }
      ensureLocalDirs();
      const target = safeLocalPath(chunksDir, `${uploadId}-${chunkIndex}.part`);
      if (!target) throw new Error('Invalid chunk path');
      fs.writeFileSync(target, buffer);
    },

    async assemblePdfChunks(uploadId, totalChunks) {
      const parts: Buffer[] = [];
      if (blob) {
        const pathnames: string[] = [];
        for (let i = 0; i < totalChunks; i += 1) {
          const p = `kazyfi-chunks/${uploadId}/${i}.part`;
          pathnames.push(p);
          const item = await blob.getBuffer(p, false);
          if (!item) return null;
          parts.push(item.buffer);
        }
        await Promise.all(pathnames.map((p) => blob.remove(p)));
        return Buffer.concat(parts);
      }
      if (redis) {
        const keysToDelete: string[] = [];
        for (let i = 0; i < totalChunks; i += 1) {
          const countKey = `kazyfi:up:${uploadId}:${i}:count`;
          keysToDelete.push(countKey);
          const countRaw = await redis.cmd<string | null>(['GET', countKey]);
          const count = Number(countRaw);
          if (!Number.isFinite(count) || count <= 0) return null;
          const subKeys = Array.from(
            { length: count },
            (_, j) => `kazyfi:up:${uploadId}:${i}:${j}`
          );
          keysToDelete.push(...subKeys);
          const subVals = await redis.cmd<Array<string | null>>(['MGET', ...subKeys]);
          if (subVals.some((v) => typeof v !== 'string')) return null;
          parts.push(Buffer.from(subVals.join(''), 'base64'));
        }
        if (keysToDelete.length > 0) {
          await redis.cmd(['DEL', ...keysToDelete]).catch(() => {});
        }
        return Buffer.concat(parts);
      }
      for (let i = 0; i < totalChunks; i += 1) {
        const target = safeLocalPath(chunksDir, `${uploadId}-${i}.part`);
        if (!target || !fs.existsSync(target)) return null;
        parts.push(fs.readFileSync(target));
      }
      for (let i = 0; i < totalChunks; i += 1) {
        const target = safeLocalPath(chunksDir, `${uploadId}-${i}.part`);
        if (target && fs.existsSync(target)) {
          try {
            fs.unlinkSync(target);
          } catch {
            // ignore
          }
        }
      }
      return Buffer.concat(parts);
    },

    async saveCoverImage(fileName, buffer, mime) {
      if (blob) {
        await blob.putBuffer(`kazyfi-covers/${fileName}`, buffer, mime, 31536000);
        return `/api/cover-images/${fileName}`;
      }
      if (redis) {
        await redis.cmd([
          'SET',
          `kazyfi:cover:${fileName}`,
          JSON.stringify({ mime, b64: buffer.toString('base64') }),
        ]);
        return `/api/cover-images/${fileName}`;
      }
      ensureLocalDirs();
      const target = safeLocalPath(coverDir, fileName);
      if (!target) throw new Error('Invalid cover path');
      const tmp = `${target}.${crypto.randomUUID().slice(0, 8)}.tmp`;
      fs.writeFileSync(tmp, buffer);
      fs.renameSync(tmp, target);
      return `/api/cover-images/${fileName}`;
    },

    async getCoverImage(fileName) {
      if (blob) {
        const res = await blob.getBuffer(`kazyfi-covers/${fileName}`, true);
        if (!res) return null;
        return { buffer: res.buffer, mime: guessImageMimeFromName(fileName) };
      }
      if (redis) {
        const raw = await redis.cmd<string | null>(['GET', `kazyfi:cover:${fileName}`]);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { mime?: string; b64?: string };
        if (!parsed.b64) return null;
        return {
          buffer: Buffer.from(parsed.b64, 'base64'),
          mime: parsed.mime || guessImageMimeFromName(fileName),
        };
      }
      const target = safeLocalPath(coverDir, fileName);
      if (!target || !fs.existsSync(target)) return null;
      return { buffer: fs.readFileSync(target), mime: guessImageMimeFromName(fileName) };
    },

    async deleteCoverImage(fileName) {
      if (blob) {
        await blob.remove(`kazyfi-covers/${fileName}`);
        return;
      }
      if (redis) {
        await redis.cmd(['DEL', `kazyfi:cover:${fileName}`]);
        return;
      }
      const target = safeLocalPath(coverDir, fileName);
      if (target && fs.existsSync(target)) {
        try {
          fs.unlinkSync(target);
        } catch {
          // ignore
        }
      }
    },

    async saveGalleryImage(fileName, buffer, mime) {
      if (blob) {
        await blob.putBuffer(`kazyfi-gallery/${fileName}`, buffer, mime, 31536000);
        return `/api/gallery-images/${fileName}`;
      }
      if (redis) {
        await redis.cmd([
          'SET',
          `kazyfi:gallery:${fileName}`,
          JSON.stringify({ mime, b64: buffer.toString('base64') }),
        ]);
        return `/api/gallery-images/${fileName}`;
      }
      ensureLocalDirs();
      const target = safeLocalPath(galleryDir, fileName);
      if (!target) throw new Error('Invalid gallery path');
      const tmp = `${target}.${crypto.randomUUID().slice(0, 8)}.tmp`;
      fs.writeFileSync(tmp, buffer);
      fs.renameSync(tmp, target);
      return `/api/gallery-images/${fileName}`;
    },

    async getGalleryImage(fileName) {
      if (blob) {
        const res = await blob.getBuffer(`kazyfi-gallery/${fileName}`, true);
        if (!res) return null;
        return { buffer: res.buffer, mime: guessImageMimeFromName(fileName) };
      }
      if (redis) {
        const raw = await redis.cmd<string | null>(['GET', `kazyfi:gallery:${fileName}`]);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { mime?: string; b64?: string };
        if (!parsed.b64) return null;
        return {
          buffer: Buffer.from(parsed.b64, 'base64'),
          mime: parsed.mime || guessImageMimeFromName(fileName),
        };
      }
      const target = safeLocalPath(galleryDir, fileName);
      if (!target || !fs.existsSync(target)) return null;
      return { buffer: fs.readFileSync(target), mime: guessImageMimeFromName(fileName) };
    },

    async deleteGalleryImage(fileName) {
      if (blob) {
        await blob.remove(`kazyfi-gallery/${fileName}`);
        return;
      }
      if (redis) {
        await redis.cmd(['DEL', `kazyfi:gallery:${fileName}`]);
        return;
      }
      const target = safeLocalPath(galleryDir, fileName);
      if (target && fs.existsSync(target)) {
        try {
          fs.unlinkSync(target);
        } catch {
          // ignore
        }
      }
    },

    async listGalleryImages() {
      if (blob) {
        return blob.listNames('kazyfi-gallery/');
      }
      if (redis) {
        return [];
      }
      try {
        if (!fs.existsSync(galleryDir)) return [];
        return fs.readdirSync(galleryDir);
      } catch {
        return [];
      }
    },
  };
}
