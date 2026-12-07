// Earlier prototypes kept separate request/sheet and evidence databases on each device.
// Read them only to migrate or download a backup, without creating a missing database.
const workspaceName = 'org-review-workspace-v1';
const evidenceName = 'org-review-evidence-v1';
const directoryKey = 'org-review.prototype-directory.v1';

function openExisting(name) {
  if (!globalThis.indexedDB) return null;
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name);
    let missing = false;
    req.onupgradeneeded = () => {
      missing = true;
      req.transaction.abort();
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => missing ? resolve(null) : reject(req.error);
  });
}

function read(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readStores(name, stores, scan) {
  const db = await openExisting(name);
  if (!db) return null;
  try { return await scan(db.transaction(stores, 'readonly')); }
  finally { db.close(); }
}

export async function hasLegacyWorkspace() {
  if (globalThis.localStorage?.getItem(directoryKey) != null) return true;
  const counts = await Promise.all([
    readStores(workspaceName, ['records', 'batches'], tx => Promise.all(
      ['records', 'batches'].map(store => read(tx.objectStore(store).count())))),
    readStores(evidenceName, 'files', tx => read(tx.objectStore('files').count()))
  ]);
  return counts.flat().some(count => count > 0);
}

export async function readLegacyWorkspace(defaultDirectory, encodeAttachment) {
  const [tables, evidence] = await Promise.all([
    readStores(workspaceName, ['records','batches','sheets'], tx => Promise.all(
      ['records','batches','sheets'].map(store => read(tx.objectStore(store).getAll())))),
    readStores(evidenceName, 'files', tx => {
      const files = tx.objectStore('files');
      return Promise.all([read(files.getAllKeys()),read(files.getAll())]);
    })
  ]);
  const [records,batches,sheets] = tables || [[],[],[]];
  const [keys,blobs] = evidence || [[],[]];
  const directoryText = globalThis.localStorage?.getItem(directoryKey);
  if (!records.length && !batches.length && !sheets.length && !keys.length && !directoryText) return null;
  const attachments = [];
  for (const [index,key] of keys.entries()) attachments.push(await encodeAttachment(key,blobs[index]));
  return {
    schemaVersion:1, records:records.map(row => ({...row,version:row.version ?? 1})),
    batches, sheets, attachments, directory:directoryText ? JSON.parse(directoryText) : defaultDirectory()
  };
}
