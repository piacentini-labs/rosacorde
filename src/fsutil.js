'use strict';
// Écriture atomique robuste (Windows) : fichier temporaire puis renommage. Sous Windows, le renommage vers un fichier existant
// peut échouer brièvement (EPERM/EBUSY/EACCES) si l'antivirus ou l'indexeur lit le fichier : on réessaie avec une courte
// attente, puis, en dernier recours, on écrit directement. Le fichier temporaire n'est jamais laissé derrière.
const fs = require('fs');
const path = require('path');
const RETRY = new Set(['EPERM', 'EBUSY', 'EACCES']);
const pause = ms => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { const t = Date.now() + ms; while (Date.now() < t) {} } };
function writeFileAtomic(file, data, { renameSync = fs.renameSync, retries = 8 } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid + '-' + Math.random().toString(36).slice(2, 8);
  fs.writeFileSync(tmp, data);
  for (let i = 0; ; i++) {
    try { renameSync(tmp, file); return { retries: i, fallback: false }; }
    catch (e) {
      if (RETRY.has(e && e.code) && i < retries) { pause(20 * (i + 1)); continue; }
      try { fs.writeFileSync(file, data); return { retries: i, fallback: true }; }
      catch { throw e; }
      finally { try { fs.rmSync(tmp, { force: true }); } catch {} }
    }
  }
}
module.exports = { writeFileAtomic };
