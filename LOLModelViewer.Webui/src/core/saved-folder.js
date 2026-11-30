async function access(mode, operation) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('lol-viewer-directories', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('folders');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('folders', mode);
      const request = operation(tx.objectStore('folders'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const readSavedFolder = () => access('readonly', (store) => store.get('last'));
export const saveFolder = (handle) => access('readwrite', (store) => store.put(handle, 'last'));

export async function authorizeFolder(handle, interactive) {
  const options = { mode: 'read' };
  // 点击按钮时直接请求授权，避免先等待存储或其他异步操作而丢失用户手势。
  return (await (interactive ? handle.requestPermission(options) : handle.queryPermission(options))) === 'granted';
}
