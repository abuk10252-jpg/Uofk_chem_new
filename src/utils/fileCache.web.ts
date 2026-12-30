// نسخة الويب/ويندوز من تخزين الملفات: بتحفظ الملفات في IndexedDB عشان تفتح أوفلاين.
// (على الموبايل بيستخدم fileCache.ts العادي، وMetro بيختار الملف دا تلقائياً في الويب.)

const DB_NAME = 'uofk_files';
const STORE = 'files';

type Rec = { id: string; name: string; blob: Blob; savedAt: number };

const MIME_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
  mp4: 'video/mp4', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav',
  zip: 'application/zip', rar: 'application/x-rar-compressed',
};

function getMimeType(fileName: string): string {
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  return MIME_TYPES[ext] || 'application/octet-stream';
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getRec(id: string): Promise<Rec | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const r = db.transaction(STORE, 'readonly').objectStore(STORE).get(id);
      r.onsuccess = () => resolve((r.result as Rec) || null);
      r.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function putRec(rec: Rec): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(rec);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function desktop(): any {
  return typeof window !== 'undefined' ? (window as any).uofkDesktop : undefined;
}

async function fetchBlob(remoteUrl: string, fileName: string): Promise<Blob> {
  const d = desktop();
  // في تطبيق ويندوز: التحميل بيتم من جهة التطبيق الرئيسية (من غير مشاكل CORS)
  if (d?.download) {
    const r = await d.download(remoteUrl);
    if (!r?.ok) throw new Error(r?.error || 'Download failed');
    return new Blob([r.data], { type: getMimeType(fileName) });
  }
  const res = await fetch(remoteUrl);
  if (!res.ok) throw new Error(`Download failed with status ${res.status}`);
  const b = await res.blob();
  return new Blob([b], { type: getMimeType(fileName) });
}

/** هل الملف موجود محلياً؟ (بيرجع معرّف داخلي مش مسار حقيقي) */
export async function getLocalFileUri(fileId: string): Promise<string | null> {
  const rec = await getRec(fileId);
  return rec ? `idb:${fileId}` : null;
}

/** يحمّل الملف ويحفظو محلياً. لو موجود أصلاً ما بيحمّلو تاني. */
export async function downloadAndCacheFile(
  fileId: string,
  remoteUrl: string,
  fileName: string
): Promise<string> {
  const existing = await getRec(fileId);
  if (existing) return `idb:${fileId}`;
  const blob = await fetchBlob(remoteUrl, fileName);
  await putRec({ id: fileId, name: fileName, blob, savedAt: Date.now() });
  return `idb:${fileId}`;
}

async function openBlob(name: string, blob: Blob) {
  const d = desktop();
  if (d?.openFile) {
    const data = await blob.arrayBuffer();
    const r = await d.openFile(name, data);
    if (!r?.ok) throw new Error(r?.error || 'Open failed');
    return;
  }
  const url = URL.createObjectURL(blob);
  const viewable = /^(application\/pdf|image\/|video\/|audio\/|text\/plain)/.test(blob.type);
  if (viewable) {
    window.open(url, '_blank');
  } else {
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** يفتح الملف: من الجهاز لو محمّل (أوفلاين)، وإلا يحمّلو أول ويفتحو. */
export async function openFileOfflineAware(
  fileId: string,
  remoteUrl: string,
  fileName: string,
  isArabic: boolean
): Promise<void> {
  try {
    let rec = await getRec(fileId);
    if (!rec) {
      await downloadAndCacheFile(fileId, remoteUrl, fileName);
      rec = await getRec(fileId);
    }
    if (!rec) throw new Error('not cached');
    await openBlob(fileName, rec.blob);
  } catch {
    window.alert(
      isArabic
        ? 'فشل فتح الملف. تأكد من الاتصال بالإنترنت أول مرة لتحميله.'
        : 'Failed to open file. Connect to internet once to download it.'
    );
  }
}

/** هل الملف متخزن أوفلاين؟ */
export async function isFileCached(fileId: string): Promise<boolean> {
  return !!(await getRec(fileId));
}
