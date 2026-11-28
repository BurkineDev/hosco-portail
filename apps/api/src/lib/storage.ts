// Stockage privé des documents. Les fichiers sont chiffrés (AES-256-GCM) avant écriture,
// quel que soit le fournisseur ; aucune URL publique n'est jamais exposée.
import fs from 'node:fs/promises';
import path from 'node:path';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { config } from '../config.js';
import { encryptBuffer, decryptBuffer } from './crypto.js';
import { pool } from '../db/client.js';

export interface StorageDriver {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
}

class LocalStorage implements StorageDriver {
  constructor(private root: string) {}
  private resolve(key: string) {
    if (!/^[a-z0-9/_-]+$/i.test(key)) throw new Error('Clé de stockage invalide');
    const full = path.resolve(this.root, key);
    if (!full.startsWith(path.resolve(this.root) + path.sep)) throw new Error('Clé de stockage invalide');
    return full;
  }
  async put(key: string, data: Buffer) {
    const p = this.resolve(key);
    await fs.mkdir(path.dirname(p), { recursive: true, mode: 0o700 });
    await fs.writeFile(p, encryptBuffer(data), { mode: 0o600 });
  }
  async get(key: string) {
    return decryptBuffer(await fs.readFile(this.resolve(key)));
  }
  async remove(key: string) {
    await fs.rm(this.resolve(key), { force: true });
  }
}

class R2Storage implements StorageDriver {
  private s3 = new S3Client({
    region: 'auto',
    endpoint: `https://${config.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: config.R2_ACCESS_KEY!, secretAccessKey: config.R2_SECRET_KEY! },
  });
  async put(key: string, data: Buffer) {
    await this.s3.send(new PutObjectCommand({ Bucket: config.R2_BUCKET, Key: key, Body: encryptBuffer(data), ContentType: 'application/octet-stream' }));
  }
  async get(key: string) {
    const out = await this.s3.send(new GetObjectCommand({ Bucket: config.R2_BUCKET, Key: key }));
    return decryptBuffer(Buffer.from(await out.Body!.transformToByteArray()));
  }
  async remove(key: string) {
    await this.s3.send(new DeleteObjectCommand({ Bucket: config.R2_BUCKET, Key: key }));
  }
}

/** Fichiers chiffrés stockés dans PostgreSQL — démonstration sur disque éphémère. R2 recommandé en production. */
class DatabaseStorage implements StorageDriver {
  async put(key: string, data: Buffer) {
    await pool.query('INSERT INTO file_blobs(key, data) VALUES ($1, $2)', [key, encryptBuffer(data)]);
  }
  async get(key: string) {
    const r = await pool.query('SELECT data FROM file_blobs WHERE key = $1', [key]);
    if (!r.rows[0]) throw new Error('Fichier introuvable');
    return decryptBuffer(r.rows[0].data);
  }
  async remove(key: string) {
    await pool.query('DELETE FROM file_blobs WHERE key = $1', [key]);
  }
}

export const storage: StorageDriver =
  config.STORAGE_DRIVER === 'r2' ? new R2Storage()
  : config.STORAGE_DRIVER === 'database' ? new DatabaseStorage()
  : new LocalStorage(path.resolve(config.STORAGE_LOCAL_DIR));
