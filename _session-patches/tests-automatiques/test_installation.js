// Installation simplifiée (installer.ps1, Installer-ou-verifier.bat, Demarrer-Rosacorde.bat) : garanties vérifiées statiquement
// + analyse syntaxique RÉELLE par le moteur PowerShell de Windows + exécution réelle en mode « vérification seule » (n'installe rien).
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const root = path.resolve(process.env.SRC, '..');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const ps1 = path.join(root, 'installer.ps1'), raw = fs.readFileSync(ps1), src = raw.toString('utf8');

console.log('\n[I1] Garanties de l’installateur');
ok(raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf, 'UTF-8 avec BOM (accents lisibles par Windows PowerShell 5.1)');
ok(!src.includes('’'), 'aucune apostrophe typographique (délimiteur de chaîne pour PowerShell)');
const code = src.split('\n').filter(l => !/^\s*#/.test(l)).join('\n');
// Exigence MODIFIÉE (mission « développement maximal », priorité 5) : l'installation globale d'OmniRoute est permise, mais UNIQUEMENT
// sur demande explicite de l'utilisateur (option -InstallerOmniRoute) ; sans cette option, rien n'est installé hors du projet.
const globals = code.split('\n').filter(l => /&\s*npm\s+install\s+-g/.test(l.replace(/'[^']*'/g, "''")));
ok(globals.length === 1 && /-InstallerOmniRoute|InstallerOmniRoute/.test(code.slice(Math.max(0, code.indexOf(globals[0]) - 400), code.indexOf(globals[0]))) && /if \(-not \(Test-Path \$omni\) -and \$InstallerOmniRoute -and -not \$VerifierSeulement/.test(code), 'installation globale d’OmniRoute seulement avec -InstallerOmniRoute (jamais par défaut, jamais en vérification)');
ok(/Push-Location \$racine[\s\S]*npm install --no-audit --no-fund[\s\S]*Pop-Location/.test(code), 'npm install exécuté uniquement dans le dossier du projet');
ok(!/Remove-Item|rm -|del \/|rmdir|Stop-Process|Set-Service|New-Service|docker/i.test(code.replace(/'[^']*'/g, "''")), 'ni suppression, ni arrêt de processus, ni service Windows, ni Docker');
ok(/if \(\$Raccourci -and -not \$VerifierSeulement\)/.test(code), 'raccourci sur le Bureau seulement sur demande explicite (-Raccourci)');
ok(/Get-NetTCPConnection -State Listen/.test(code) && !/Start-Process/.test(code), 'ports : simple lecture (aucune instance démarrée ni arrêtée)');
const bat = fs.readFileSync(path.join(root, 'Demarrer-Rosacorde.bat'), 'utf8');
ok(/electron\.exe/.test(bat) && /installer\.ps1/.test(bat), 'lanceur : démarre l’application, ou lance l’installation guidée si Electron manque');
ok(fs.existsSync(path.join(root, 'Lancer-la-copie.bat')), 'ancien lanceur conservé');
const bats = ['Demarrer-Rosacorde.bat', 'Installer-ou-verifier.bat', 'Lancer-la-copie.bat', path.join('outils-construction', 'windows-sans-exe', 'Installer.bat'), path.join('outils-construction', 'windows-portable', 'Lancer-Rosacorde.bat'), path.join('outils-construction', 'windows-portable', 'Ajouter-OmniRoute.bat')].filter(f => fs.existsSync(path.join(root, f)));
ok(bats.length === 6 && bats.every(f => { const t = fs.readFileSync(path.join(root, f), 'latin1'); return !/[^\r]\n/.test(t) && !/[\x80-\xff]/.test(t); }), 'fichiers .bat : fins de ligne Windows (CRLF) et ASCII seulement (' + bats.length + ')');

console.log('\n[I2] Analyse syntaxique et exécution réelle (vérification seule)');
if (process.platform !== 'win32') { ok(true, 'hors Windows : étape ignorée'); }
else {
  const parse = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "$e=$null;$t=$null;[void][System.Management.Automation.Language.Parser]::ParseFile('" + ps1.replace(/'/g, "''") + "',[ref]$t,[ref]$e);if($e.Count){$e|%{$_.Message};exit 1}else{'OK'}"], { encoding: 'utf8', timeout: 60000 });
  ok(parse.status === 0 && /OK/.test(parse.stdout), 'syntaxe PowerShell valide' + (parse.status ? ' : ' + (parse.stdout + parse.stderr).slice(0, 300) : ''));
  const run = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', ps1, '-VerifierSeulement'], { encoding: 'utf8', timeout: 120000 });
  const out = (run.stdout || '') + (run.stderr || '');
  ok(/1\. Node\.js/.test(out) && /2\. D/.test(out) && /3\. OmniRoute/.test(out) && /4\. Fichiers/.test(out) && !/5\. Raccourci/.test(out), 'exécution : 4 étapes de diagnostic, aucun raccourci créé sans demande');
  ok(/Electron présent|Electron absent/.test(out) && /Fichiers de lʼapplication présents/.test(out), 'diagnostic lisible (accents corrects), fichiers de l’application trouvés');
}
console.log('\nRésultat : ' + pass + ' réussis, ' + fail + ' échecs');
process.exit(fail ? 1 : 0);
