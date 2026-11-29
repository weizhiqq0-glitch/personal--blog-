import { api } from './api';

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('mowu-personal-v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('entries');
    request.onsuccess = () => resolve(request.result);
    request.onerror = request.onblocked = () => reject(Error('浏览器存储不可用。'));
  });
}

async function access(mode, operation) {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('entries', mode);
      const request = operation(tx.objectStore('entries'));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = tx.onabort = () => reject(tx.error || Error('浏览器存储失败。'));
    });
  } finally {
    db.close();
  }
}

const range = prefix => IDBKeyRange.bound(prefix + ':', prefix + ':\uffff');
const localList = prefix => access('readonly', store => store.getAll(range(prefix)));
export const guestEntries = kind => localList('guest:' + kind);
export const draftEntries = (kind, user) => localList('draft:' + user + ':' + kind);
const localKey = (prefix, id) => prefix + ':' + id;

export function writeDraft(kind, user, entry) {
  return access('readwrite', store => store.put(entry, localKey('draft:' + user + ':' + kind, entry.id)));
}
export function clearDraft(kind, user, id) {
  return access('readwrite', store => store.delete(localKey('draft:' + user + ':' + kind, id)));
}

export function entryStore(kind, user, token) {
  const prefix = 'guest:' + kind;
  if (!user) return {
    list: () => guestEntries(kind),
    async save(entry) {
      const saved = { ...entry, revision: entry.revision + 1, updatedAt: Date.now() };
      await localUpdate(prefix, entry, saved);
      return saved;
    },
    remove: entry => localUpdate(prefix, entry, null),
  };
  const path = '/personal/' + kind;
  return {
    list: signal => api(path, { signal, token }),
    save: entry => api(path + '/' + entry.id, { token, method:'PUT', body:JSON.stringify(entry) }),
    remove: entry => api(path + '/' + entry.id, { token, method:'DELETE', body:JSON.stringify({revision:entry.revision}) }),
  };
}

async function localUpdate(prefix, entry, saved) {
  const db = await openDatabase();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction('entries','readwrite'), store = tx.objectStore('entries');
      const key = localKey(prefix, entry.id), request = store.get(key);
      let conflict;
      request.onsuccess = () => {
        if ((request.result?.revision || 0) !== entry.revision) {
          conflict = Object.assign(Error('浏览器记录已在其他页面更改，请读取最新版本。'),{status:409});
          tx.abort(); return;
        }
        if (saved) store.put(saved,key); else store.delete(key);
      };
      tx.oncomplete = resolve;
      tx.onerror = tx.onabort = () => reject(conflict || tx.error || Error('浏览器存储失败。'));
    });
  } finally { db.close(); }
}
