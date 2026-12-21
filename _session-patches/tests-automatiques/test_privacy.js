// CONFIDENTIALITÉ TRANSPARENTE : « local » seulement si rien ne quitte l'ordinateur, d'après la configuration réelle.
const dir = process.env.SRC;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const P = require(dir + '/privacy.js');
const eng = [
  { name: 'Pollinations (gratuit, sans clé)', category: 'image', available: true, local: false }, { name: 'AI Horde', category: 'image', available: true, local: false },
  { name: 'Voix de Windows (hors ligne)', category: 'voice', available: true, local: true }, { name: 'Dictée de Windows (hors ligne)', category: 'audio', available: true, local: true },
  { name: 'Transcription Whisper (OpenAI)', category: 'audio', available: false, local: false }];
const R = P.rows({ instances: [{ name: 'OmniRoute A', port: 20128 }, { name: 'OmniRoute B', port: 20129 }], upstream: ['codex', 'gemini-web', 'cfp'], web: { enabled: true, providers: ['DuckDuckGo', 'Wikipédia'] }, engines: eng, memory: { entries: 3 } });
const by = k => R.find(r => r.fn.startsWith(k));
ok(!by('Conversation').local && /OmniRoute A :20128/.test(by('Conversation').where) && /codex, gemini-web, cfp/.test(by('Conversation').where) && /no_log/.test(by('Conversation').note), 'conversation : jamais « locale » (OmniRoute local MAIS fournisseurs en amont nommés) ; journaux et éphémère expliqués');
ok(!by('Recherche').local && /DuckDuckGo, Wikipédia/.test(by('Recherche').where), 'recherche activée : extérieure, fournisseurs nommés');
ok(P.rows({ web: { enabled: false } }).find(r => r.fn.startsWith('Recherche')).local === true, 'recherche désactivée : rien n’est envoyé');
ok(!by('Génération').local && /Pollinations.*AI Horde/.test(by('Génération').where) && /image d’origine aussi/.test(by('Génération').where), 'images : extérieur, la modification envoie l’image d’origine (dit clairement)');
ok(by('Lecture à voix').local && by('Transcription').local && !/Whisper/.test(by('Transcription').where), 'voix et dictée Windows : locales ; Whisper non configuré : non cité');
const R2 = P.rows({ engines: [...eng.slice(0, 4), { name: 'Transcription Whisper (OpenAI)', category: 'audio', available: true, local: false }] });
ok(R2.find(r => r.fn.startsWith('Transcription')).local === false && /Whisper.*fichier audio est envoyé/.test(R2.find(r => r.fn.startsWith('Transcription')).where), 'Whisper configuré : la transcription n’est PLUS dite locale (le fichier audio part chez OpenAI)');
ok(by('Mémoire').local && /3 élément/.test(by('Mémoire').where) && by('Clés').local && by('Lecture des documents').local && by('Montage').local, 'mémoire, clés, extraction de documents et montage : locaux');
console.log('\nPRIVACY: ' + pass + ' OK, ' + fail + ' échec');
process.exit(fail ? 1 : 0);
