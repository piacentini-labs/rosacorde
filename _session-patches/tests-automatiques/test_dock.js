// Dispositions de la nouvelle interface : modèle (dock-layouts.js) et persistance par le VRAI magasin de configuration.
const fs = require('fs'), path = require('path'), os = require('os');
const SRC = process.env.SRC || path.resolve(__dirname, '..', '..', 'src');
const D = require(path.join(SRC, 'dock-layouts.js'));
let ko = 0; const t = (nom, ok) => { console.log((ok ? '✔ ' : '✘ ECHEC: ') + nom); if (!ok) ko++; };
const mods = l => D.zones(l).flatMap(z => z.tabs);
const count = id => D.zones(D.PRESETS[id].build()).filter(z => !z.nav).length;

t('minimal 1 zone, côte à côte 2, superposées 2, quatre 4, six 6', [count('minimal'), count('cote'), count('pile'), count('quatre'), count('six')].join() === '1,2,2,4,6');
t('la disposition « six » reprend l’interface classique (modules et largeurs)', (() => { const l = D.fromClassic({ slots: ['chats', null, 'conversation', 'input', 'logs', 'media'], colW: [0.3, 0.5, 0.2], rowSplit: [0.6, 0.7, 0.5] }); return mods(l).join() === 'chats,conversation,input,logs,media' && l.w.join() === '0.3,0.5,0.2'; })());
let l = D.PRESETS.quatre.build();
t('masquer retire le module et les zones vides', D.hide(l, 'project') && !D.zoneOf(l, 'project') && D.zones(l).length === 3);
t('afficher un module le rend actif, sans doublon', (() => { D.show(l, 'logs'); D.show(l, 'logs'); return D.zoneOf(l, 'logs').active === 'logs' && mods(l).filter(m => m === 'logs').length === 1; })());
t('déplacer un module au centre le met en onglet', (() => { const c = D.zoneOf(l, 'conversation'); return D.move(l, { tab: 'logs' }, c, 'center') && D.zoneOf(l, 'logs') === c && c.active === 'logs'; })());
t('déplacer sur un bord crée une colonne avec sa largeur', (() => { const n = l.cols.length; return D.move(l, { tab: 'logs' }, D.zoneOf(l, 'chats'), 'right') && l.cols.length === n + 1 && l.w.length === l.cols.length; })());
t('échanger deux zones', (() => { const a = D.zoneOf(l, 'chats'), b = D.zoneOf(l, 'conversation'); D.move(l, { zone: a }, b, 'center'); return b.tabs.includes('chats') && a.tabs.includes('conversation'); })());
t('aucun module perdu ni doublé après les déplacements', (() => { const m = mods(l); return new Set(m).size === m.length && ['chats', 'conversation', 'logs', 'tasks', 'media'].every(x => m.includes(x)); })());
const s = D.sanitizeState({ enabled: 1, layout: { w: [1], cols: [[{ tabs: ['conversation', 'conversation', '<x>'] }, { tabs: [] }]] }, configs: [{ name: ' A ', layout: l }, { name: 'A', layout: l }, { name: 'vide' }, null] });
t('état assaini : doublons, identifiants et configurations invalides écartés', mods(s.layout).join() === 'conversation' && D.zones(s.layout).length === 1 && s.configs.length === 1 && s.configs[0].name === 'A');
// Exigence modifiée : interface unique ; sans choix enregistré, la disposition de l'utilisateur est reprise (layout null).
t('état vide ou corrompu → aucune disposition imposée', (() => { const v = D.sanitizeState('x'); return v.layout === null && v.current === 'preset:six' && !('enabled' in v); })());
t('vue six zones : aller-retour fidèle, zones réduites comprises', (() => { const c = { slots: ['chats', null, 'conversation', 'input', 'logs', 'media'], colW: [0.3, 0.5, 0.2], rowSplit: [0.6, 0.7, 0.5], collapsed: [false, false, false, false, true, false] }; const v = D.toClassic(D.sanitizeLayout(D.fromClassic(c))); return JSON.stringify([v.slots, v.collapsed, v.colW.map(x => x.toFixed(2))]) === JSON.stringify([c.slots, c.collapsed, ['0.30', '0.50', '0.20']]); })());

const shown = (id, cur) => D.matchPreset(D.PRESETS[id].build(), cur, D.DEF_CLASSIC);
t('un seul bouton coloré : chaque disposition se reconnaît, même si le dernier clic disait autre chose', ['minimal', 'cote', 'pile', 'quatre', 'six'].every(id => shown(id, 'preset:' + id) === id && shown(id, 'preset:six') === id && shown(id, 'config:x') === id));
t('disposition modifiée à la main : plus aucun bouton, ou celui de sa nouvelle forme', (() => { const l2 = D.PRESETS.quatre.build(); D.hide(l2, 'project'); const a = D.matchPreset(l2, 'preset:quatre', D.DEF_CLASSIC); const m = D.PRESETS.cote.build(); D.hide(m, 'tasks'); D.hide(m, 'media'); D.hide(m, 'activity'); return a === null && D.matchPreset(m, 'preset:cote', D.DEF_CLASSIC) === 'minimal'; })());
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dock-'));
const open = () => require(path.join(SRC, 'config-schemas.js')).registerAll(require(path.join(SRC, 'config-store.js')).createConfigStore({ dir }));
open().set(D.NAMESPACE, { space: 'general', spaces: { etudes: { layout: D.PRESETS.cote.build() } }, current: 'config:Travail', layout: l, configs: [{ name: 'Travail', layout: l }, { name: 'Lecture', layout: D.PRESETS.minimal.build() }] });
const r = open().get(D.NAMESPACE);
t('les configurations sont relues depuis le disque par un nouveau magasin', r.space === 'general' && D.zones(r.spaces.etudes.layout).length === 3 && r.current === 'config:Travail' && r.configs.map(c => c.name).join() === 'Travail,Lecture' && JSON.stringify(r.layout) === JSON.stringify(l));
fs.rmSync(dir, { recursive: true, force: true });
process.exit(ko ? 1 : 0);
