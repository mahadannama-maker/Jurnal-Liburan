import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { base64ToUint8, type BatchStatement, type DbAdapter, type EvidenceStore } from './dbAdapter.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const EVIDENCE_DIR = path.join(DATA_DIR, 'evidence');
const DB_PATH = path.join(DATA_DIR, 'jurnal_liburan.db');

let cachedSqlite: DatabaseSync | null = null;

function getSqliteInstance(): DatabaseSync {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(EVIDENCE_DIR)) {
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  }
  if (!cachedSqlite) {
    cachedSqlite = new DatabaseSync(DB_PATH);
    cachedSqlite.exec('PRAGMA journal_mode = WAL;');
    cachedSqlite.exec('PRAGMA foreign_keys = ON;');
  }
  return cachedSqlite;
}

function toSqlInput(value: unknown): SQLInputValue {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  return String(value);
}

export function createNodeDbAdapter(): DbAdapter {
  const sqlite = getSqliteInstance();
  return {
    async get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined> {
      return sqlite.prepare(sql).get(...params.map(toSqlInput)) as T | undefined;
    },
    async all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]> {
      return sqlite.prepare(sql).all(...params.map(toSqlInput)) as T[];
    },
    async run(sql: string, ...params: unknown[]): Promise<{ changes: number }> {
      const info = sqlite.prepare(sql).run(...params.map(toSqlInput));
      return { changes: Number(info.changes ?? 0) };
    },
    async batch(statements: BatchStatement[]): Promise<void> {
      if (statements.length === 0) return;
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        for (const item of statements) {
          sqlite.prepare(item.sql).run(...(item.params ?? []).map(toSqlInput));
        }
        sqlite.exec('COMMIT');
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
    async exec(sql: string): Promise<void> {
      sqlite.exec(sql);
    },
  };
}

export function createNodeEvidenceStore(db: DbAdapter): EvidenceStore {
  getSqliteInstance();
  return {
    async put(fileKey: string, bytes: Uint8Array): Promise<void> {
      const targetPath = path.resolve(EVIDENCE_DIR, fileKey);
      if (!targetPath.startsWith(EVIDENCE_DIR + path.sep)) {
        throw new Error('Jalur berkas tidak valid.');
      }
      fs.writeFileSync(targetPath, bytes);
    },
    async get(fileKey: string): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
      const targetPath = path.resolve(EVIDENCE_DIR, fileKey);
      if (!targetPath.startsWith(EVIDENCE_DIR + path.sep)) return null;
      const meta = await db.get<{ mime_type: string; data_base64?: string | null }>(
        'SELECT mime_type, data_base64 FROM evidence_files WHERE file_key = ?',
        fileKey,
      );
      if (fs.existsSync(targetPath)) {
        const buf = fs.readFileSync(targetPath);
        return {
          bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
          mimeType: meta?.mime_type || 'application/octet-stream',
        };
      }
      if (meta?.data_base64) {
        return {
          bytes: base64ToUint8(meta.data_base64),
          mimeType: meta.mime_type || 'application/octet-stream',
        };
      }
      return null;
    },
    async delete(fileKey: string): Promise<void> {
      const targetPath = path.resolve(EVIDENCE_DIR, fileKey);
      if (targetPath.startsWith(EVIDENCE_DIR + path.sep) && fs.existsSync(targetPath)) {
        fs.unlinkSync(targetPath);
      }
    },
  };
}
