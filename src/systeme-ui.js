// ===== Libellés exacts selon le système (Windows, Linux) et le mode (installé, portable) =====
// Chargé en premier. Sans processus principal (tests, aperçu) : libellés Windows installés, comme en 0.1.0.
(() => {
  const e = (window.api && window.api.env) || {}, linux = e.plateforme === 'linux', portable = e.mode === 'portable', c = e.chiffrement;
  window.SYS = {
    linux, portable,
    cles: portable || c === 'fichier' ? (portable ? 'avec la clé locale de ce dossier portable' : 'avec une clé locale lisible par vous seul') : linux ? 'par le trousseau de votre session' : 'par Windows',
    clesDetail: portable ? 'chiffrées avec une clé rangée dans « Donnees-personnelles » : ne partagez jamais ce dossier'
      : c === 'fichier' ? 'chiffrées avec une clé locale lisible par votre seul compte (aucun trousseau de bureau détecté)' : linux ? 'chiffrées par le trousseau de votre session' : 'chiffrées par Windows (DPAPI, liées à votre session)',
    ocr: linux ? 'OCR du système (Tesseract)' : 'OCR Windows', voix: linux ? 'voix du système hors ligne' : 'voix de Windows hors ligne'
  };
})();
