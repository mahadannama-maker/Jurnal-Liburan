export interface BatchStatement {
  sql: string;
  params?: unknown[];
}

export interface DbAdapter {
  get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]>;
  run(sql: string, ...params: unknown[]): Promise<{ changes: number }>;
  batch(statements: BatchStatement[]): Promise<void>;
  exec(sql: string): Promise<void>;
}

export interface EvidenceStore {
  put(fileKey: string, bytes: Uint8Array, mimeType: string): Promise<void>;
  get(fileKey: string): Promise<{ bytes: Uint8Array; mimeType: string } | null>;
  delete(fileKey: string): Promise<void>;
}

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch(statements: D1PreparedStatementLike[]): Promise<unknown[]>;
  exec(query: string): Promise<unknown>;
}

export interface R2ObjectLike {
  arrayBuffer(): Promise<ArrayBuffer>;
  httpMetadata?: { contentType?: string };
}

export interface R2BucketLike {
  put(
    key: string,
    value: ArrayBuffer | ArrayBufferView | string,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
  get(key: string): Promise<R2ObjectLike | null>;
  delete(key: string): Promise<void>;
}

function normalizeParam(value: unknown): string | number | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  return String(value);
}

export function createD1Adapter(d1: D1DatabaseLike): DbAdapter {
  return {
    async get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined> {
      const stmt = d1.prepare(sql);
      const bound = params.length > 0 ? stmt.bind(...params.map(normalizeParam)) : stmt;
      const row = await bound.first<T>();
      return row ?? undefined;
    },
    async all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]> {
      const stmt = d1.prepare(sql);
      const bound = params.length > 0 ? stmt.bind(...params.map(normalizeParam)) : stmt;
      const res = await bound.all<T>();
      return res.results ?? [];
    },
    async run(sql: string, ...params: unknown[]): Promise<{ changes: number }> {
      const stmt = d1.prepare(sql);
      const bound = params.length > 0 ? stmt.bind(...params.map(normalizeParam)) : stmt;
      const res = await bound.run();
      return { changes: Number(res.meta?.changes ?? 0) };
    },
    async batch(statements: BatchStatement[]): Promise<void> {
      if (statements.length === 0) return;
      const chunkSize = 80;
      for (let i = 0; i < statements.length; i += chunkSize) {
        const chunk = statements.slice(i, i + chunkSize).map((item) => {
          const stmt = d1.prepare(item.sql);
          const params = item.params ?? [];
          return params.length > 0 ? stmt.bind(...params.map(normalizeParam)) : stmt;
        });
        await d1.batch(chunk);
      }
    },
    async exec(sql: string): Promise<void> {
      await d1.exec(sql);
    },
  };
}

export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToUint8(base64: string): Uint8Array {
  const clean = base64.includes(',') ? base64.split(',')[1] : base64;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function createCloudflareEvidenceStore(db: DbAdapter, r2?: R2BucketLike): EvidenceStore {
  return {
    async put(fileKey: string, bytes: Uint8Array, mimeType: string): Promise<void> {
      if (r2) {
        await r2.put(fileKey, bytes, { httpMetadata: { contentType: mimeType } });
        return;
      }
      const b64 = uint8ToBase64(bytes);
      await db.run('UPDATE evidence_files SET data_base64 = ? WHERE file_key = ?', b64, fileKey);
    },
    async get(fileKey: string): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
      if (r2) {
        const obj = await r2.get(fileKey);
        if (obj) {
          const ab = await obj.arrayBuffer();
          return {
            bytes: new Uint8Array(ab),
            mimeType: obj.httpMetadata?.contentType || 'application/octet-stream',
          };
        }
      }
      const row = await db.get<{ data_base64: string | null; mime_type: string }>(
        'SELECT data_base64, mime_type FROM evidence_files WHERE file_key = ?',
        fileKey,
      );
      if (row && row.data_base64) {
        return {
          bytes: base64ToUint8(row.data_base64),
          mimeType: row.mime_type,
        };
      }
      return null;
    },
    async delete(fileKey: string): Promise<void> {
      if (r2) {
        await r2.delete(fileKey);
      }
    },
  };
}
