const request = (mode, operation) =>
  new Promise((resolve, reject) => {
    const open = indexedDB.open("formfolio", 1);
    open.onupgradeneeded = () =>
      open.result.createObjectStore("documents", { keyPath: "id" });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const transaction = db.transaction("documents", mode);
      const result = operation(transaction.objectStore("documents"));
      transaction.oncomplete = () => {
        db.close();
        resolve(result.result);
      };
      transaction.onerror = transaction.onabort = () => {
        db.close();
        reject(transaction.error);
      };
    };
  });
export const save = (record) =>
  request("readwrite", (store) => store.put(record));
export const get = (id) => request("readonly", (store) => store.get(id));
export const keys = () => request("readonly", (store) => store.getAllKeys());
export const remove = (id) => request("readwrite", (store) => store.delete(id));
