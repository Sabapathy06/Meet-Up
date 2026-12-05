import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { storedMedia } from '../db/schema.ts';

export type StoredMediaCategory = 'creator' | 'avatar' | 'feedback';

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const SAFE_FILENAME_RE = /^[a-zA-Z0-9_-]+\.(jpg|png|webp)$/;

export async function saveStoredMedia(input: {
  filename: string;
  category: StoredMediaCategory;
  mimeType: string;
  buffer: Buffer;
  uploadedBy?: string | null;
}): Promise<void> {
  if (!SAFE_FILENAME_RE.test(input.filename)) {
    throw new Error('Invalid media filename.');
  }
  if (!ALLOWED_IMAGE_MIMES.has(input.mimeType)) {
    throw new Error('Unsupported media MIME type.');
  }

  const dataBase64 = input.buffer.toString('base64');
  await db
    .insert(storedMedia)
    .values({
      filename: input.filename,
      category: input.category,
      mimeType: input.mimeType,
      dataBase64,
      sizeBytes: input.buffer.length,
      uploadedBy: input.uploadedBy || null,
    })
    .onConflictDoUpdate({
      target: storedMedia.filename,
      set: {
        category: input.category,
        mimeType: input.mimeType,
        dataBase64,
        sizeBytes: input.buffer.length,
        uploadedBy: input.uploadedBy || null,
      },
    });
}

export async function getStoredMedia(
  filename: string,
  category: StoredMediaCategory
): Promise<{ mimeType: string; buffer: Buffer } | null> {
  if (!SAFE_FILENAME_RE.test(filename)) return null;

  const [row] = await db
    .select({
      mimeType: storedMedia.mimeType,
      dataBase64: storedMedia.dataBase64,
    })
    .from(storedMedia)
    .where(and(eq(storedMedia.filename, filename), eq(storedMedia.category, category)))
    .limit(1);

  if (!row || !ALLOWED_IMAGE_MIMES.has(row.mimeType)) return null;
  return {
    mimeType: row.mimeType,
    buffer: Buffer.from(row.dataBase64, 'base64'),
  };
}

export async function deleteStoredMedia(
  filename: string,
  category: StoredMediaCategory
): Promise<void> {
  if (!SAFE_FILENAME_RE.test(filename)) return;
  await db
    .delete(storedMedia)
    .where(and(eq(storedMedia.filename, filename), eq(storedMedia.category, category)))
    .catch(() => {});
}
