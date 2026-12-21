'use strict';
// ===== DROITS DES PROJETS (processus principal, module pur) — étape 3b =====
// La fiche d'un projet porte les droits SOUHAITÉS ; ils ne s'appliquent qu'après accord de l'utilisateur, pour la session en cours.
// Sans accord (ou après redémarrage), un dossier LIÉ est en LECTURE SEULE ; le dossier d'un projet autonome, créé par l'application, suit sa fiche. Le contrôle porte sur le chemin réel du fichier :
// il vaut aussi quand le dossier est ouvert par la navigation habituelle. Les dossiers sans projet ne sont pas concernés.
const fs = require('fs');
const path = require('path');
const { realKey } = require('./project-store');

const RANK = { lecture: 0, ecriture: 1, complet: 2 };
const LABEL = { lecture: 'lecture seule', ecriture: 'lecture et écriture', complet: 'gestion complète' };
const MAX_DELETIONS = 10;

function createProjectAccess({ store }) {
  const grants = new Map();    // identifiant → droits accordés pour la session
  const deletions = new Map(); // identifiant → suppressions depuis le dernier accord

  const level = p => { if (p.type === 'autonome') return p.access; const g = grants.get(p.id) || 'lecture'; return RANK[g] <= RANK[p.access] ? g : p.access; };
  const linked = () => store.list().filter(p => p.folder);
  function of(abs) {
    const k = realKey(abs);
    const p = linked().find(x => k.startsWith(realKey(x.folder)));
    return p ? { project: p, level: level(p) } : null;
  }
  // Projets touchés par un dossier : ceux qui le contiennent ou qu'il contient.
  const touching = abs => { const k = realKey(abs); return linked().filter(p => { const f = realKey(p.folder); return k.startsWith(f) || f.startsWith(k); }); };
  const readOnlyAt = abs => touching(abs).find(p => level(p) === 'lecture') || null;

  function writeRefusal(abs) {
    const hit = of(abs);
    return hit && hit.level === 'lecture' ? 'ACCÈS REFUSÉ : le projet « ' + hit.project.name + ' » est en lecture seule pour cette session (module « Mes projets » pour changer ses droits).' : '';
  }
  // { refuse } : interdit · { confirm } : accord demandé avant de continuer · {} : autorisé.
  function deletion(abs) {
    const list = touching(abs);
    if (!list.length) return {};
    const ro = list.find(p => level(p) === 'lecture');
    if (ro) return { refuse: writeRefusal(ro.folder) };
    let dir = false; try { dir = fs.statSync(abs).isDirectory() && fs.readdirSync(abs).length > 0; } catch {}
    const name = path.basename(abs);
    if (dir) return { confirm: 'Supprimer le dossier « ' + name + ' » et tout son contenu (projet « ' + list[0].name + ' »).' };
    const simple = list.find(p => level(p) === 'ecriture');
    if (simple) return { confirm: 'Supprimer « ' + name + ' » : le projet « ' + simple.name + ' » est en lecture et écriture, chaque suppression demande votre accord.' };
    const many = list.find(p => (deletions.get(p.id) || 0) >= MAX_DELETIONS);
    if (many) return { confirm: 'Déjà ' + deletions.get(many.id) + ' suppressions dans le projet « ' + many.name + ' » : continuer et supprimer « ' + name + ' » ?' };
    return {};
  }
  // Appelé après une suppression réellement faite ; un accord donné remet le compteur à zéro.
  function deleted(abs, confirmed) { for (const p of touching(abs)) deletions.set(p.id, confirmed ? 0 : (deletions.get(p.id) || 0) + 1); }

  return {
    of, touching, level, readOnlyAt, writeRefusal, deletion, deleted,
    grant(id) { const p = store.get(id); if (!p) throw Error('Projet introuvable.'); grants.set(id, p.access); deletions.delete(id); return level(p); },
    revoke(id) { grants.delete(id); deletions.delete(id); return 'lecture'; }
  };
}

module.exports = { createProjectAccess, LABEL, MAX_DELETIONS };
