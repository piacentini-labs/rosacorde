'use strict';
// ===== Copie et export d'une conversation (module PUR : aucun accès DOM, réseau ni disque) =====
// Chargé dans l'interface (window.chatExport) et testable seul (Node). Aucune dépendance externe : les fichiers DOCX et ODT sont
// de simples archives ZIP (méthode « stockée ») construites ici ; le PDF est produit par Electron (main.js) à partir de html().
// Deux niveaux : « propre » (échanges lisibles) et « technique » (+ heure, stratégie, modèle réel, instance, journal de l'agent).
(function (root) {
  const ROLE = { user: 'MOI', assistant: 'IA' };
  const PLACEHOLDER = /^(Réflexion…|Codex travaille…)$/;
  const PHASES = { search: 'Recherche', read: 'Lecture', edit: 'Modification', run: 'Exécution', verify: 'Vérification' };
  const PHASE_ICONS = { search: '🔎', read: '📖', edit: '✏️', run: '▶️', verify: '✅' };
  const VERIFY_CMD = /(^|[\s;&|])(npm\s+(run\s+)?(test|lint|build|check)|npx\s+(jest|vitest|eslint|tsc|mocha)|jest|vitest|mocha|pytest|eslint|tsc|ruff|flake8|mypy|cargo\s+(test|check|clippy)|go\s+(test|vet|build)|dotnet\s+(test|build)|node\s+--check|py_compile|test_\w+\.js|tests?\b)/i;

  const pad = n => String(n).padStart(2, '0');
  const hms = at => { const d = new Date(at); return isNaN(d) ? '' : pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); };
  const dateFr = at => { const d = new Date(at); return isNaN(d) ? '' : pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const clean = s => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '');

  // ---- Phase d'une action de l'agent : recherche / lecture / modification / exécution / vérification ----
  // Même convention que l'agent : relire ou lister APRÈS une modification = vérification ; une commande de test, de lint ou de build aussi.
  function phaseOf(tool, args, dirty) {
    const a = args || {};
    switch (tool) {
      case 'search': return dirty ? 'verify' : 'search';
      case 'list_dir': return dirty ? 'verify' : 'search';
      case 'read_file': return dirty ? 'verify' : 'read';
      case 'write_file': case 'replace_in_file': case 'delete_file': return 'edit';
      case 'run_command': return VERIFY_CMD.test(String(a.command || '')) ? 'verify' : 'run';
      default: return null;
    }
  }
  function phaseLine(counts) {
    const p = counts || {}, out = [];
    for (const k of Object.keys(PHASES)) if (p[k]) out.push(PHASE_ICONS[k] + ' ' + p[k] + ' ' + PHASES[k].toLowerCase() + (p[k] > 1 && k !== 'search' ? 's' : ''));
    return out.join(' · ');
  }

  // ---- Normalisation des messages d'une discussion ----
  function viaText(v) {
    if (!v) return '';
    const p = [];
    if (v.strategy) p.push((v.isStrategy ? 'stratégie ' : 'modèle ') + v.strategy);
    if (v.real) p.push('modèle réel ' + v.real); else if (v.strategy) p.push('modèle réel non exposé');
    if (v.provider) p.push('fournisseur ' + v.provider);
    if (v.instance) p.push('instance ' + v.instance + (v.account ? ' / ' + v.account : ''));
    if (v.decision) p.push('décision OmniRoute : ' + v.decision);
    return p.join(' · ');
  }
  function activitySummary(a, technical) {
    const L = [];
    const state = { running: 'en cours', done: 'terminée', stopped: 'arrêtée par l’utilisateur', guard: 'arrêtée par un garde-fou', human: 'en attente de l’utilisateur', error: 'erreur bloquante' }[a.state] || a.state;
    L.push('Tâche de l’agent — ' + state + (a.reason ? ' (' + a.reason + ')' : ''));
    if (a.goal) L.push('Objectif : ' + a.goal);
    const parts = [(a.actions || 0) + ' action(s)'];
    if ((a.files || []).length) parts.push((a.files || []).length + ' fichier(s) créé(s)/modifié(s)');
    if (a.recovered) parts.push(a.recovered + ' erreur(s) récupérée(s)');
    if (a.failed) parts.push(a.failed + ' échec(s) de commande');
    L.push(parts.join(' · '));
    const ph = phaseLine(a.phases); if (ph) L.push('Étapes : ' + ph);
    if ((a.files || []).length) L.push('Fichiers : ' + a.files.join(', '));
    if (a.model) L.push(a.model);
    if (Array.isArray(a.plan) && a.plan.length) L.push('Plan : ' + a.plan.map((p, i) => (i + 1) + '. ' + p.step + ' [' + p.status + ']').join(' ; '));
    if (technical) { const j = journalText(a); if (j) L.push('', 'Journal de travail :', j); }
    return L.join('\n');
  }
  // Journal lisible : heure · action · outil · fichier · résultat. Un événement « act » porte tool/file/ok/res (voir renderer.js).
  function journalLines(a) {
    const out = [];
    for (const ev of (a && a.events) || []) {
      if (!ev) continue;
      if (ev.k === 'act') out.push({ at: ev.at, time: hms(ev.at), action: clean(ev.t), tool: ev.tool || '', file: ev.file || '', cmd: ev.cmd || '', ok: ev.ok, res: ev.res || '', phase: ev.phase || '' });
      else if (ev.k === 'warn' || ev.k === 'err') out.push({ at: ev.at, time: hms(ev.at), action: clean(ev.t), tool: '', file: '', ok: ev.k === 'warn' ? undefined : false, res: ev.d ? clean(ev.d).split('\n')[0] : '', phase: '' });
    }
    return out;
  }
  function journalText(a) {
    return journalLines(a).map(l => (l.time ? l.time + ' · ' : '') + l.action + (l.tool ? ' · outil : ' + l.tool : '') + (l.file ? ' · fichier : ' + l.file : '') + (l.cmd ? ' · commande : ' + l.cmd : '') + (l.ok === false ? ' · ÉCHEC' : l.ok === true ? ' · OK' : '') + (l.res ? ' · ' + l.res : '')).join('\n');
  }
  function normalize(chat, opts) {
    const technical = !!(opts && opts.technical), out = [];
    for (const m of (chat && chat.messages) || []) {
      if (!m) continue;
      if (m.activity && typeof m.activity === 'object') { out.push({ role: 'assistant', kind: 'activity', text: activitySummary(m.activity, technical), at: m.at, activity: m.activity }); continue; }
      let text = clean(m.text);
      if (m.media && typeof m.media === 'object') {
        const t = m.media.trace || {};
        text = text + (m.media.prompt ? '\nDemande : ' + m.media.prompt : '') + (technical && t.used ? '\nMoteur : ' + t.used + (t.model ? ' / ' + t.model : '') : '') + (m.media.file ? '\nFichier : ' + m.media.file : '');
      }
      if (!text.trim() || PLACEHOLDER.test(text.trim())) continue;
      // Sources Internet consultées : sans elles, les renvois [1], [2]… d'une réponse exportée ou copiée ne mènent nulle part.
      if (m.role !== 'user' && Array.isArray(m.sources) && m.sources.length) {
        const d = s => { const x = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s.date || ''); return x ? ', ' + (s.dateKind || 'datée') + ' le ' + x[3] + '/' + x[2] + '/' + x[1] : ''; };
        text += '\n\n' + (m.deepQueries && m.deepQueries.length ? 'Sources consultées (recherche approfondie : ' + m.deepQueries.map(q => '« ' + clean(q) + ' »').join(', ') + ') :' : 'Sources consultées :') + '\n'
          + m.sources.slice(0, 40).map(s => '- [' + s.n + '] ' + clean(s.title || s.url) + ' — ' + clean(s.url) + d(s) + (s.read ? '' : ' (extrait du moteur de recherche seulement)')).join('\n');
      } else if (m.role !== 'user' && m.webNote) text += '\n\n' + clean(m.webNote);
      out.push({ role: m.role === 'user' ? 'user' : 'assistant', kind: m.meta ? 'note' : 'text', text, at: m.at, via: m.via });
    }
    return out;
  }
  const label = n => n.kind === 'note' ? 'NOTE' : n.kind === 'activity' ? 'AGENT' : ROLE[n.role];

  // ---- Copie : une réponse, un échange, toute la conversation (texte brut lisible) ----
  function block(n, technical) {
    let s = label(n) + ' :' + (technical && n.at ? ' [' + hms(n.at) + ']' : '') + '\n' + n.text;
    if (technical && n.via) { const v = viaText(n.via); if (v) s += '\n[' + v + ']'; }
    return s;
  }
  // idx = indice dans chat.messages. Répond à : « copier cette réponse » (ou ce message).
  function answerText(chat, idx, opts) {
    const m = chat && chat.messages && chat.messages[idx]; if (!m) return '';
    const n = normalize({ messages: [m] }, opts)[0]; return n ? n.text : '';
  }
  // « Copier l'échange » : la question de l'utilisateur et la réponse qui la suit (quel que soit celui des deux qui est visé).
  function exchangeText(chat, idx, opts) {
    const msgs = (chat && chat.messages) || []; if (!msgs[idx]) return '';
    let u = idx; while (u >= 0 && msgs[u].role !== 'user') u--;          // la question : ce message ou la dernière question avant lui
    const start = u < 0 ? idx : u;
    let e = start + 1; while (e < msgs.length && msgs[e].role !== 'user') e++;  // jusqu'à la question suivante (agent : plusieurs bulles)
    return normalize({ messages: msgs.slice(start, e) }, opts).map(n => block(n, !!(opts && opts.technical))).join('\n\n');
  }
  function conversationText(chat, opts) {
    const technical = !!(opts && opts.technical);
    return normalize(chat, opts).map(n => block(n, technical)).join('\n\n');
  }

  // ---- Export Markdown / TXT ----
  function header(chat, opts) {
    const o = opts || {};
    return { title: clean((chat && chat.title) || 'Discussion'), lines: [
      'Exporté le ' + dateFr(o.now || Date.now()) + (o.version ? ' — Rosacorde ' + o.version : ''),
      ...(chat && chat.id ? ['Discussion : ' + chat.id] : []),
      ...(o.technical && chat && chat.root ? ['Racine de travail : ' + chat.root] : [])
    ] };
  }
  function toMarkdown(chat, opts) {
    const h = header(chat, opts), technical = !!(opts && opts.technical), L = ['# ' + h.title, '', ...h.lines.map(x => '*' + x + '*'), ''];
    for (const n of normalize(chat, opts)) {
      L.push('## ' + { user: 'Moi', assistant: 'IA' }[n.role] + (n.kind === 'activity' ? ' (agent)' : n.kind === 'note' ? ' (note)' : '') + (technical && n.at ? ' — ' + hms(n.at) : ''), '');
      L.push(n.kind === 'activity' || n.kind === 'note' ? '```\n' + n.text.replace(/```/g, '’’’') + '\n```' : n.text, '');
      if (technical && n.via) { const v = viaText(n.via); if (v) L.push('> ' + v, ''); }
    }
    return L.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
  }
  function toText(chat, opts) {
    const h = header(chat, opts), line = '─'.repeat(60);
    return [h.title, line, ...h.lines, line, '', conversationText(chat, opts)].join('\n').trimEnd() + '\n';
  }

  // ---- Modèle de blocs (titres, paragraphes, listes, code) commun au HTML, DOCX et ODT ----
  function mdBlocks(text) {
    const lines = String(text).replace(/\r\n?/g, '\n').split('\n'), out = [];
    let para = [], code = null;
    const flush = () => { if (para.length) { out.push({ t: 'p', text: para.join(' ') }); para = []; } };
    for (const ln of lines) {
      if (code) { if (/^\s*```/.test(ln)) { out.push({ t: 'code', text: code.join('\n') }); code = null; } else code.push(ln); continue; }
      let m;
      if (/^\s*```/.test(ln)) { flush(); code = []; continue; }
      if (!ln.trim()) { flush(); continue; }
      if ((m = /^(#{1,6})\s+(.*)$/.exec(ln))) { flush(); out.push({ t: 'h', level: Math.min(m[1].length + 1, 4), text: m[2] }); continue; }
      if (/^\s*([-*_])\1{2,}\s*$/.test(ln)) { flush(); out.push({ t: 'hr' }); continue; }
      if ((m = /^\s*([-*•])\s+(.*)$/.exec(ln))) { flush(); out.push({ t: 'li', text: m[2], mark: '•' }); continue; }
      if ((m = /^\s*(\d+)[.)]\s+(.*)$/.exec(ln))) { flush(); out.push({ t: 'li', text: m[2], mark: m[1] + '.' }); continue; }
      if (/^\s*\|/.test(ln)) { flush(); const last = out[out.length - 1]; if (last && last.t === 'code' && last.table) last.text += '\n' + ln; else out.push({ t: 'code', text: ln, table: true }); continue; }
      if ((m = /^\s*>\s?(.*)$/.exec(ln))) { flush(); out.push({ t: 'p', text: m[1], quote: true }); continue; }
      para.push(ln.trim());
    }
    if (code) out.push({ t: 'code', text: code.join('\n') });
    flush();
    return out;
  }
  // Mise en forme en ligne : **gras**, `code` (le reste est littéral).
  function runs(text) {
    const out = [], re = /(\*\*[^*\n]+\*\*|`[^`\n]+`)/g; let last = 0, m;
    const s = String(text);
    while ((m = re.exec(s))) { if (m.index > last) out.push({ s: s.slice(last, m.index) }); const tok = m[0]; out.push(tok[0] === '`' ? { s: tok.slice(1, -1), code: true } : { s: tok.slice(2, -2), b: true }); last = m.index + tok.length; }
    if (last < s.length) out.push({ s: s.slice(last) });
    return out.length ? out : [{ s: '' }];
  }
  function docBlocks(chat, opts) {
    const h = header(chat, opts), technical = !!(opts && opts.technical), B = [];
    B.push({ t: 'h', level: 1, text: h.title });
    for (const x of h.lines) B.push({ t: 'p', text: x, small: true });
    for (const n of normalize(chat, opts)) {
      // opts.document : document autonome (rapport de l'Atelier…) — le contenu seul, sans les intitulés « Moi » / « IA ».
      if (!(opts && opts.document)) B.push({ t: 'h', level: 2, text: { user: 'Moi', assistant: 'IA' }[n.role] + (n.kind === 'activity' ? ' (agent)' : n.kind === 'note' ? ' (note)' : '') + (technical && n.at ? ' — ' + hms(n.at) : '') });
      if (n.kind === 'activity' || n.kind === 'note') B.push({ t: 'code', text: n.text });
      else { const mb = mdBlocks(n.text); if (opts && opts.document && mb[0] && mb[0].t === 'h' && mb[0].text.trim() === h.title.trim()) mb.shift(); B.push(...mb); } // document : titre non répété
      if (technical && n.via) { const v = viaText(n.via); if (v) B.push({ t: 'p', text: v, small: true }); }
    }
    return B;
  }

  // ---- HTML (source du PDF) ----
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const inlineHtml = t => runs(t).map(r => r.code ? '<code>' + esc(r.s) + '</code>' : r.b ? '<b>' + esc(r.s) + '</b>' : esc(r.s)).join('');
  function toHtml(chat, opts) {
    const B = docBlocks(chat, opts), o = [];
    for (const b of B) {
      if (b.t === 'h') o.push('<h' + b.level + '>' + esc(b.text) + '</h' + b.level + '>');
      else if (b.t === 'p') o.push('<p' + (b.small ? ' class="small"' : b.quote ? ' class="quote"' : '') + '>' + inlineHtml(b.text) + '</p>');
      else if (b.t === 'li') o.push('<p class="li"><span>' + esc(b.mark) + '</span> ' + inlineHtml(b.text) + '</p>');
      else if (b.t === 'code') o.push('<pre>' + esc(b.text) + '</pre>');
      else if (b.t === 'hr') o.push('<hr>');
    }
    return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>' + esc(header(chat, opts).title) + '</title><style>' +
      'body{font-family:Segoe UI,Arial,sans-serif;font-size:11pt;line-height:1.45;color:#111;margin:0}h1{font-size:20pt;margin:0 0 4pt}h2{font-size:13pt;margin:16pt 0 4pt;padding-top:6pt;border-top:1px solid #ccc}h3{font-size:12pt}h4{font-size:11pt}' +
      'p{margin:0 0 6pt;overflow-wrap:anywhere}p.small{font-size:9pt;color:#666}p.quote{border-left:3px solid #bbb;padding-left:8pt;color:#444}p.li{padding-left:14pt;text-indent:-12pt}p.li span{display:inline-block;width:12pt;text-indent:0}' +
      'pre{background:#f3f3f5;border:1px solid #ddd;border-radius:4pt;padding:6pt 8pt;font:9pt Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}code{font:9.5pt Consolas,monospace;background:#f3f3f5;padding:0 2pt}hr{border:0;border-top:1px solid #ccc}' +
      '</style></head><body>' + o.join('\n') + '</body></html>';
  }

  // ---- ZIP minimal (méthode « stockée », sans compression) ----
  const enc = new TextEncoder();
  let CRC = null;
  function crc32(u8) {
    if (!CRC) { CRC = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
    let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0;
  }
  function zip(files, when) {   // files : [{ name, data: string | Uint8Array }] — l'ordre est conservé (mimetype d'abord pour l'ODT)
    const d = new Date(when || Date.now()), dosT = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), dosD = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const parts = [], central = []; let off = 0;
    const u16 = n => [n & 255, (n >>> 8) & 255], u32 = n => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
    for (const f of files) {
      const name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = crc32(data);
      const lh = Uint8Array.from([0x50, 0x4b, 3, 4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(dosT), ...u16(dosD), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0)]);
      parts.push(lh, name, data);
      central.push(Uint8Array.from([0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(dosT), ...u16(dosD), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), name);
      off += lh.length + name.length + data.length;
    }
    const cdSize = central.reduce((s, p) => s + p.length, 0);
    const end = Uint8Array.from([0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(off), 0, 0]);
    const all = [...parts, ...central, end], out = new Uint8Array(all.reduce((s, p) => s + p.length, 0)); let p = 0;
    for (const a of all) { out.set(a, p); p += a.length; }
    return out;
  }

  // ---- DOCX (Office Open XML minimal : styles, titres, paragraphes, puces littérales, code) ----
  const x = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function docxRuns(text, base) {
    return runs(text).map(r => '<w:r><w:rPr>' + (r.b || (base && base.b) ? '<w:b/>' : '') + (r.code || (base && base.code) ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' : '') + (base && base.sz ? '<w:sz w:val="' + base.sz + '"/>' : '') + (base && base.color ? '<w:color w:val="' + base.color + '"/>' : '') + '</w:rPr><w:t xml:space="preserve">' + x(r.s) + '</w:t></w:r>').join('');
  }
  function toDocx(chat, opts) {
    const B = docBlocks(chat, opts), body = [];
    for (const b of B) {
      if (b.t === 'h') body.push('<w:p><w:pPr><w:pStyle w:val="Heading' + Math.min(b.level, 3) + '"/></w:pPr><w:r><w:t xml:space="preserve">' + x(b.text) + '</w:t></w:r></w:p>');
      else if (b.t === 'p') body.push('<w:p><w:pPr><w:pStyle w:val="Normal"/>' + (b.quote ? '<w:ind w:left="360"/>' : '') + '</w:pPr>' + docxRuns(b.text, b.small ? { sz: 18, color: '666666' } : null) + '</w:p>');
      else if (b.t === 'li') body.push('<w:p><w:pPr><w:pStyle w:val="Normal"/><w:ind w:left="540" w:hanging="270"/></w:pPr><w:r><w:t xml:space="preserve">' + x(b.mark + ' ') + '</w:t></w:r>' + docxRuns(b.text) + '</w:p>');
      else if (b.t === 'code') for (const ln of String(b.text).split('\n')) body.push('<w:p><w:pPr><w:pStyle w:val="Code"/></w:pPr><w:r><w:t xml:space="preserve">' + x(ln) + '</w:t></w:r></w:p>');
      else if (b.t === 'hr') body.push('<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="4" w:space="1" w:color="BBBBBB"/></w:pBdr></w:pPr></w:p>');
    }
    const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    const doc = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ' + NS + '><w:body>' + body.join('') + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>';
    const sty = (id, name, rpr, ppr) => '<w:style w:type="paragraph" w:styleId="' + id + '"><w:name w:val="' + name + '"/><w:basedOn w:val="Normal"/><w:qFormat/>' + (ppr ? '<w:pPr>' + ppr + '</w:pPr>' : '') + '<w:rPr>' + rpr + '</w:rPr></w:style>';
    const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ' + NS + '><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="fr-FR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
      sty('Heading1', 'heading 1', '<w:b/><w:sz w:val="40"/>', '<w:keepNext/><w:spacing w:before="0" w:after="120"/>') + sty('Heading2', 'heading 2', '<w:b/><w:sz w:val="28"/><w:color w:val="1F3864"/>', '<w:keepNext/><w:pBdr><w:top w:val="single" w:sz="4" w:space="4" w:color="CCCCCC"/></w:pBdr><w:spacing w:before="320" w:after="80"/>') + sty('Heading3', 'heading 3', '<w:b/><w:sz w:val="24"/>', '<w:keepNext/><w:spacing w:before="200" w:after="60"/>') +
      sty('Code', 'Code', '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="18"/>', '<w:shd w:val="clear" w:color="auto" w:fill="F3F3F5"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:ind w:left="120" w:right="120"/>') + '</w:styles>';
    return zip([
      { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>' },
      { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
      { name: 'word/_rels/document.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
      { name: 'word/document.xml', data: doc },
      { name: 'word/styles.xml', data: styles }
    ], opts && opts.now);
  }

  // ---- ODT (OpenDocument texte minimal) ----
  function odtRuns(text) {
    return runs(text).map(r => r.code ? '<text:span text:style-name="C">' + x(r.s) + '</text:span>' : r.b ? '<text:span text:style-name="B">' + x(r.s) + '</text:span>' : x(r.s)).join('').replace(/ {2,}/g, m => ' <text:s text:c="' + (m.length - 1) + '"/>');
  }
  function toOdt(chat, opts) {
    const B = docBlocks(chat, opts), body = [];
    for (const b of B) {
      if (b.t === 'h') body.push('<text:h text:style-name="H' + Math.min(b.level, 3) + '" text:outline-level="' + Math.min(b.level, 3) + '">' + x(b.text) + '</text:h>');
      else if (b.t === 'p') body.push('<text:p text:style-name="' + (b.small ? 'S' : b.quote ? 'Q' : 'P') + '">' + odtRuns(b.text) + '</text:p>');
      else if (b.t === 'li') body.push('<text:p text:style-name="L">' + x(b.mark) + ' ' + odtRuns(b.text) + '</text:p>');
      else if (b.t === 'code') for (const ln of String(b.text).split('\n')) body.push('<text:p text:style-name="K">' + (x(ln).replace(/ {2,}/g, m => ' <text:s text:c="' + (m.length - 1) + '"/>').replace(/\t/g, '<text:tab/>') || '') + '</text:p>');
      else if (b.t === 'hr') body.push('<text:p text:style-name="R"/>');
    }
    const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"';
    const ps = (n, fam, extra, txt) => '<style:style style:name="' + n + '" style:family="' + fam + '">' + (extra ? '<style:paragraph-properties ' + extra + '/>' : '') + (txt ? '<style:text-properties ' + txt + '/>' : '') + '</style:style>';
    const styles = ps('P', 'paragraph', 'fo:margin-bottom="0.2cm"', '') + ps('S', 'paragraph', 'fo:margin-bottom="0.1cm"', 'fo:font-size="9pt" fo:color="#666666"') + ps('Q', 'paragraph', 'fo:margin-left="0.6cm" fo:margin-bottom="0.2cm"', 'fo:color="#444444"') +
      ps('L', 'paragraph', 'fo:margin-left="0.9cm" fo:text-indent="-0.5cm" fo:margin-bottom="0.1cm"', '') + ps('K', 'paragraph', 'fo:background-color="#f3f3f5" fo:margin-left="0.2cm" fo:margin-right="0.2cm" fo:margin-top="0cm" fo:margin-bottom="0cm"', 'style:font-name="Consolas" fo:font-family="Consolas" fo:font-size="9pt"') +
      ps('R', 'paragraph', 'fo:border-bottom="0.5pt solid #bbbbbb" fo:margin-bottom="0.2cm"', '') + ps('H1', 'paragraph', 'fo:margin-bottom="0.2cm" fo:keep-with-next="always"', 'fo:font-size="20pt" fo:font-weight="bold"') +
      ps('H2', 'paragraph', 'fo:margin-top="0.5cm" fo:margin-bottom="0.15cm" fo:border-top="0.5pt solid #cccccc" fo:keep-with-next="always"', 'fo:font-size="14pt" fo:font-weight="bold" fo:color="#1f3864"') + ps('H3', 'paragraph', 'fo:margin-top="0.3cm" fo:margin-bottom="0.1cm" fo:keep-with-next="always"', 'fo:font-size="12pt" fo:font-weight="bold"') +
      ps('B', 'text', '', 'fo:font-weight="bold"') + ps('C', 'text', '', 'style:font-name="Consolas" fo:font-family="Consolas" fo:font-size="9.5pt"');
    const content = '<?xml version="1.0" encoding="UTF-8"?><office:document-content ' + NS + ' office:version="1.2"><office:font-face-decls><style:font-face style:name="Consolas" svg:font-family="Consolas"/></office:font-face-decls><office:automatic-styles>' + styles + '</office:automatic-styles><office:body><office:text>' + body.join('') + '</office:text></office:body></office:document-content>';
    return zip([
      { name: 'mimetype', data: 'application/vnd.oasis.opendocument.text' },
      { name: 'META-INF/manifest.xml', data: '<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:version="1.2" manifest:media-type="application/vnd.oasis.opendocument.text"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>' },
      { name: 'content.xml', data: content }
    ], opts && opts.now);
  }

  // Noms de fichier sûrs (Windows) : titre de la discussion + date.
  function fileName(chat, ext, opts) {
    const d = new Date((opts && opts.now) || Date.now());
    const t = clean((chat && chat.title) || 'discussion').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 50) || 'discussion';
    return t + ' - ' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + (opts && opts.technical ? ' (technique)' : '') + '.' + ext;
  }
  const FORMATS = {
    md: { label: 'Markdown (.md)', mime: 'text/markdown' }, txt: { label: 'Texte (.txt)', mime: 'text/plain' },
    docx: { label: 'Word (.docx)', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
    pdf: { label: 'PDF (.pdf)', mime: 'application/pdf' }, odt: { label: 'OpenDocument (.odt)', mime: 'application/vnd.oasis.opendocument.text' }
  };
  // Contenu prêt à écrire : { text } ou { bytes } ; le PDF renvoie { html } (rendu par Electron dans main.js).
  function build(chat, format, opts) {
    switch (format) {
      case 'md': return { text: toMarkdown(chat, opts) };
      case 'txt': return { text: toText(chat, opts) };
      case 'docx': return { bytes: toDocx(chat, opts) };
      case 'odt': return { bytes: toOdt(chat, opts) };
      case 'pdf': return { html: toHtml(chat, opts) };
      default: throw Error('Format d’export inconnu : ' + format);
    }
  }

  const api = { phaseOf, phaseLine, PHASES, PHASE_ICONS, viaText, journalLines, journalText, activitySummary, normalize, answerText, exchangeText, conversationText, toMarkdown, toText, toHtml, toDocx, toOdt, zip, crc32, mdBlocks, runs, build, fileName, FORMATS, hms };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.chatExport = api;
})(typeof window !== 'undefined' ? window : globalThis);
