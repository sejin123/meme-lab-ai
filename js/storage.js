import { uid, validateProject } from './project.js';
import { validateProjectImages } from './image-io.js';

// 12 embedded 16 MB data URIs plus one chat avatar fit in an exported project.
const MAX_JSON_BYTES = 216 * 1024 * 1024;
const DB_NAME = 'meme-lab-ai';
let opening = null;
function storageFailure(error) {
  if (error?.name === 'QuotaExceededError')
    return new Error('기기 저장 공간이 부족합니다. 기존 작업은 유지됩니다. JSON으로 백업해 주세요.');
  if (error?.name === 'NotFoundError')
    return new Error('이 템플릿은 이미 삭제되었습니다. 새 템플릿으로 저장할 수 있습니다.');
  if (error?.name === 'SecurityError')
    return new Error('이 브라우저에서 기기 저장소를 사용할 수 없습니다. JSON으로 백업해 주세요.');
  return new Error('기기 저장소에 접근하지 못했습니다. JSON으로 백업한 후 다시 시도해 주세요.');
}

function openDatabase() {
  if (opening) return opening;
  opening = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('templates', { keyPath: 'id' });
      db.createObjectStore('drafts');
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        opening = null;
      };
      db.onclose = () => {
        opening = null;
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    opening = null;
    throw storageFailure(error);
  });
  return opening;
}

// Resolve after the transaction commits, including quota checks at commit time.
async function transaction(storeName, mode, issue) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    let value, reason;
    tx.oncomplete = () => resolve(value);
    tx.onabort = () => reject(reason || tx.error || new DOMException('작업이 중단되었습니다.', 'AbortError'));
    const output = (entry) => {
      value = entry;
    };
    const fail = (error) => {
      reason = error;
      tx.abort();
    };
    try {
      issue(tx.objectStore(storeName), output, fail);
    } catch (error) {
      fail(error);
    }
  }).catch((error) => {
    throw storageFailure(error);
  });
}

function templateName(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 120)
    throw new Error('템플릿 이름을 1~120자로 입력해 주세요.');
  return value.trim();
}

export async function saveTemplate(project, { id, name } = {}) {
  const snapshot = validateProject(project);
  const title = templateName(name ?? snapshot.name ?? snapshot.title);
  const stamp = new Date().toISOString();
  Object.assign(snapshot, { name: title, title, updatedAt: stamp });
  return transaction('templates', 'readwrite', (store, done, fail) => {
    const record = { id: id || uid(), name: title, project: snapshot, createdAt: stamp, updatedAt: stamp };
    if (!id) {
      store.add(record);
      done(record);
      return;
    }
    const reading = store.get(id);
    reading.onsuccess = () => {
      if (!reading.result) {
        fail(new DOMException('삭제된 템플릿입니다.', 'NotFoundError'));
        return;
      }
      record.createdAt = reading.result.createdAt;
      store.put(record);
      done(record);
    };
  });
}
export async function listTemplates() {
  const records = await transaction('templates', 'readonly', (store, done) => {
    const read = store.getAll();
    read.onsuccess = () => done(read.result);
  });
  return records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.name.localeCompare(b.name, 'ko'));
}
export async function deleteTemplate(id) {
  if (typeof id !== 'string' || !id) throw Error('삭제할 템플릿을 선택해 주세요.');
  await transaction('templates', 'readwrite', (store) => store.delete(id));
}

export async function saveDraft(project) {
  const snapshot = validateProject(project);
  await transaction('drafts', 'readwrite', (store) => store.put(snapshot, 'current'));
}
export async function loadDraft() {
  const draft = await transaction('drafts', 'readonly', (store, done) => {
    const read = store.get('current');
    read.onsuccess = () => done(read.result);
  });
  return draft ? validateProject(draft) : null;
}
export function serializeProject(project) {
  const snapshot = validateProject(project);
  return JSON.stringify(snapshot, null, 2);
}
export async function importProject(fileOrString) {
  if (typeof fileOrString !== 'string' && !(fileOrString instanceof Blob))
    throw new Error('JSON 백업 파일을 선택해 주세요.');
  const size = typeof fileOrString === 'string' ? fileOrString.length : fileOrString.size;
  if (size > MAX_JSON_BYTES) throw new Error('JSON 파일이 너무 큽니다.');
  const content = typeof fileOrString === 'string' ? fileOrString : await fileOrString.text();
  let raw;
  try {
    raw = JSON.parse(content.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('JSON 문법을 읽을 수 없습니다. 백업 파일을 확인해 주세요.');
  }
  if (raw && raw.schemaVersion !== undefined && raw.schemaVersion !== 1)
    throw new Error('지원하지 않는 작업 스키마 버전입니다.');
  const project = validateProject(raw);
  // Never write a draft during import. The caller decides whether to replace the active work.
  return await validateProjectImages(project);
}
export function exportProject(project) {
  const blob = new Blob([serializeProject(project)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob),
    a = document.createElement('a');
  a.href = url;
  a.download =
    (project.name || 'meme-lab').replace(/[\\/<>:"|?*\u0000-\u001f]/g, '_').slice(0, 100) + '.json';
  try {
    a.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
}
