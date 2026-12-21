// Menu natif supprimé : ses raccourcis utiles restent servis par main.js (fonction windowShortcut, lue dans la source).
const fs = require('fs'), path = require('path');
const SRC = process.env.SRC || path.resolve(__dirname, '..', '..', 'src');
const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
const a = main.indexOf('function windowShortcut(');
const windowShortcut = new Function(main.slice(a, main.indexOf('function runShortcut(')) + 'return windowShortcut;')();
let ko = 0; const t = (nom, ok) => { console.log((ok ? '✔ ' : '✘ ECHEC: ') + nom); if (!ok) ko++; };
const k = (key, o = {}) => windowShortcut({ type: 'keyDown', key, ...o });
t('la barre de menu est retirée avant la création de la fenêtre', main.indexOf('Menu.setApplicationMenu(null)') > 0 && main.indexOf('Menu.setApplicationMenu(null)') < main.lastIndexOf('makeWindow()'));
t('zoom, plein écran, rechargement, outils, fermer, réduire', [k('=', { control: true }), k('+', { control: true, shift: true }), k('-', { control: true }), k('0', { control: true }), k('F11'), k('r', { control: true }), k('R', { control: true, shift: true }), k('I', { control: true, shift: true }), k('w', { control: true }), k('m', { control: true })].join() === 'zoom-in,zoom-in,zoom-out,zoom-reset,fullscreen,reload,force-reload,devtools,close,minimize');
t('clavier AZERTY et pavé numérique : Ctrl+0 (touche « à »), Ctrl + et Ctrl - du pavé', [k('à', { control: true, code: 'Digit0' }), k('0', { control: true, code: 'Numpad0' }), k('+', { control: true, code: 'NumpadAdd' }), k('-', { control: true, code: 'NumpadSubtract' })].join() === 'zoom-reset,zoom-reset,zoom-in,zoom-out');
t('saisie normale et raccourcis d’édition laissés au champ (C, V, X, A, Z, B, I, U, virgule)', ['c', 'v', 'x', 'a', 'z', 'b', 'i', 'u', ','].every(x => k(x, { control: true }) === null) && ['r', 'w', '-', '0'].every(x => k(x) === null) && k('r', { control: true, alt: true }) === null);
process.exit(ko ? 1 : 0);
