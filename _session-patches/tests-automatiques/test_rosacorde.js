// Identité Rosacorde : nom visible, identifiants de données, titre, logo, icône, notice et licence.
const fs = require('fs'), path = require('path');
const SRC = process.env.SRC || path.resolve(__dirname, '..', '..', 'src'), R = path.resolve(SRC, '..');
const lire = f => fs.readFileSync(path.join(R, f), 'utf8');
let ko = 0; const t = (nom, ok) => { console.log((ok ? '✔ ' : '✘ ECHEC: ') + nom); if (!ok) ko++; };
const pkg = JSON.parse(lire('package.json'));
t('nom technique du paquet et dossier de données : pas de productName', pkg.name === 'rosacorde' && !pkg.productName && !/app\.setName\(/.test(lire('src/main.js')));
t('marque des connexions OmniRoute et formats de données', lire('src/omni-admin.js').includes("'(Rosacorde)'") && lire('src/config-store.js').includes('rosacorde/config') && lire('src/chat-mirror.js').includes('rosacorde/discussions'));
const html = lire('src/index.html');
t('titre, logo en lettres dessinées (sans police) et « À propos »', html.includes('<title>Rosacorde</title>') && /class="brand-logo"[^>]*aria-label="Rosacorde"/.test(html) && html.includes('about-ui.js'));
t('icône de fenêtre fournie', lire('src/main.js').includes("'brand', 'rosacorde.ico'") && fs.readFileSync(path.join(SRC, 'brand', 'rosacorde.ico')).readUInt16LE(2) === 1);
const n = lire('NOTICE-BRAND.md');
t('notice : transparence, signalement, contact ; aucun détail de recherche', ['ne constituent ni un avis juridique ni une garantie', 'Signalement', 'jessypiacentini1984@gmail.com'].every(x => n.includes(x)) && !/ROSACOR\b|TMview|INPI|UKIPO|à compléter/.test(n));
t('PDF de la notice présent', lire('NOTICE-BRAND.pdf').startsWith('%PDF'));
t('GPL-3.0 : texte officiel, titulaire, mention MIT du catalogue repris, déclaration', /GNU GENERAL PUBLIC LICENSE\s+Version 3, 29 June 2007/.test(lire('LICENSE')) && lire('NOTICE').includes('Jessy Piacentini') && lire('NOTICE').includes('MIT License') && pkg.license === 'GPL-3.0-only' && lire('README.md').includes('GPL-3.0'));
process.exit(ko ? 1 : 0);
