/* eslint-disable */
// Fuegt den Key "fehlerRegistrierung" in den login-Block aller Locale-JSONs ein.
// Gebraucht fuer den Rollback-Pfad in app/login.tsx: wenn das Auth-Konto erstellt
// wurde, aber das nutzer-Dokument nicht geschrieben werden konnte.
// Haelt sich an das Format jeder Datei (pretty 2-space vs. compact Einzeiler),
// gleiches Vorgehen wie scripts/update-verlauf-i18n.js.

const fs = require('fs');
const path = require('path');

const LOCALES_DIR = path.join(__dirname, '..', 'i18n', 'locales');
const KEY = 'fehlerRegistrierung';

const T = {
  de: 'Registrierung fehlgeschlagen. Bitte prüfe deine Internetverbindung und versuche es erneut.',
  en: 'Registration failed. Please check your internet connection and try again.',
  fr: "L'inscription a échoué. Vérifie ta connexion Internet et réessaie.",
  it: 'Registrazione non riuscita. Controlla la tua connessione Internet e riprova.',
  es: 'El registro ha fallado. Comprueba tu conexión a Internet e inténtalo de nuevo.',
  pt: 'O registo falhou. Verifica a tua ligação à Internet e tenta novamente.',
  nl: 'Registratie mislukt. Controleer je internetverbinding en probeer het opnieuw.',
  pl: 'Rejestracja nie powiodła się. Sprawdź połączenie internetowe i spróbuj ponownie.',
  ro: 'Înregistrarea a eșuat. Verifică conexiunea la internet și încearcă din nou.',
  hr: 'Registracija nije uspjela. Provjeri internetsku vezu i pokušaj ponovno.',
  sr: 'Регистрација није успела. Проверите интернет везу и пробајте поново.',
  bs: 'Registracija nije uspjela. Provjeri internet konekciju i pokušaj ponovo.',
  sl: 'Registracija ni uspela. Preveri internetno povezavo in poskusi znova.',
  sk: 'Registrácia sa nepodarila. Skontroluj pripojenie k internetu a skús to znova.',
  cs: 'Registrace se nezdařila. Zkontroluj připojení k internetu a zkus to znovu.',
  hu: 'A regisztráció nem sikerült. Ellenőrizd az internetkapcsolatot, és próbáld újra.',
  el: 'Η εγγραφή απέτυχε. Έλεγξε τη σύνδεσή σου στο διαδίκτυο και δοκίμασε ξανά.',
  bg: 'Регистрацията не бе успешна. Проверете интернет връзката си и опитайте отново.',
  mk: 'Регистрацијата не успеа. Проверете ја интернет врската и обидете се повторно.',
  sq: 'Regjistrimi dështoi. Kontrollo lidhjen e internetit dhe provo përsëri.',
  ar: 'فشل التسجيل. يرجى التحقق من اتصالك بالإنترنت والمحاولة مرة أخرى.',
  tr: 'Kayıt başarısız oldu. İnternet bağlantını kontrol et ve tekrar dene.',
  ru: 'Регистрация не удалась. Проверьте подключение к интернету и попробуйте снова.',
  sw: 'Usajili haukufanikiwa. Tafadhali angalia muunganisho wako wa intaneti na ujaribu tena.',
  zh: '注册失败。请检查您的网络连接后重试。',
  ja: '登録に失敗しました。インターネット接続を確認して、もう一度お試しください。',
};

function findMatchingBrace(text, startIndex) {
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = startIndex; i < text.length; i++) {
    const c = text[i];
    if (escape) { escape = false; continue; }
    if (c === '\\' && inString) { escape = true; continue; }
    if (c === '"') { inString = !inString; continue; }
    if (inString) continue;
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return i; }
  }
  return -1;
}

function compactSerialize(obj) {
  return '{ ' + Object.entries(obj).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(', ') + ' }';
}

function prettySerialize(obj, baseIndent) {
  const innerIndent = baseIndent + '  ';
  const entries = Object.entries(obj).map(([k, v]) => `${innerIndent}${JSON.stringify(k)}: ${JSON.stringify(v)}`);
  return '{\n' + entries.join(',\n') + '\n' + baseIndent + '}';
}

const files = fs.readdirSync(LOCALES_DIR).filter((f) => f.endsWith('.json'));
let ok = 0;

for (const file of files) {
  const lang = path.basename(file, '.json');
  const text = T[lang];
  if (!text) { console.warn(`[skip] keine Uebersetzung fuer ${lang}`); continue; }

  const full = path.join(LOCALES_DIR, file);
  const original = fs.readFileSync(full, 'utf8');

  const keyMatch = original.match(/(^|\n)([ \t]*)"login":\s*\{/);
  if (!keyMatch) { console.warn(`[skip] kein login-Key in ${file}`); continue; }

  const baseIndent = keyMatch[2];
  const braceStart = keyMatch.index + keyMatch[0].lastIndexOf('{');
  const braceEnd = findMatchingBrace(original, braceStart);
  if (braceEnd < 0) { console.warn(`[skip] Klammer unvollstaendig in ${file}`); continue; }

  const block = original.slice(braceStart, braceEnd + 1);
  let login;
  try { login = JSON.parse(block); } catch (e) {
    console.warn(`[skip] login-Block in ${file} nicht parsebar: ${e.message}`); continue;
  }

  if (login[KEY] !== undefined) { console.log(`[schon da] ${file}`); continue; }
  login[KEY] = text;

  const isPretty = /\{\s*\n/.test(block);
  const replacement = isPretty ? prettySerialize(login, baseIndent) : compactSerialize(login);

  fs.writeFileSync(full, original.slice(0, braceStart) + replacement + original.slice(braceEnd + 1), 'utf8');
  console.log(`[ok] ${file}`);
  ok++;
}

console.log(`\n${ok} Datei(en) ergaenzt.`);
