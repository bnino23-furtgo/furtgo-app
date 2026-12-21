# Furtgo im Google Play Store — Checkliste

Stand 2026-10-18. Alles, was nicht im Code steht, sondern in der Play Console
eingetragen werden muss. Reihenfolge ist die sinnvolle Abarbeitungsreihenfolge.

---

## 1. Developer-Account

**Als Organisation registrieren, nicht als Privatperson.**

- Name: Bajic Mobility Solutions, mit UID
- Einmalgebühr USD 25
- Grund: Privat-Accounts müssen vor der Produktions-Freigabe 12 Tester × 14 Tage
  Closed Testing nachweisen. Organisations-Accounts nicht. Mit der Firma sparst du
  diese Runde komplett.
- Die D-U-N-S-Nummer wird bei Organisations-Accounts verlangt — kostenlos bei
  Dun & Bradstreet beantragen, dauert ein paar Tage. **Früh starten, das ist der
  längste Wartepunkt im ganzen Prozess.**

---

## 2. Build & Upload

`eas.json` ist vorbereitet: `production` baut ein AAB, `appVersionSource: remote`
mit `autoIncrement` — EAS zählt den versionCode selbst hoch, du musst nichts
manuell pflegen.

```bash
eas build -p android --profile production --non-interactive
```

Erster Upload des AAB per Hand in der Console (damit Google die App-Signatur
anlegt). Danach optional automatisch:

```bash
eas submit -p android --latest
```

Dafür braucht `./play-service-account.json` einen Service-Account-Key aus der
Play Console (Setup → API-Zugriff). Die Datei gehört in `.gitignore`.

> `--local` funktioniert auf Windows nicht — immer Cloud-Build.

---

## 3. Permission-Deklarationen

Drei Berechtigungen lösen eine manuelle Prüfung aus. Texte zum Einfügen:

### ACCESS_BACKGROUND_LOCATION (eigenes Formular + Demo-Video)

> Furtgo ist eine Taxi-Vermittlung. Fahrgäste suchen auf einer Karte nach freien
> Fahrern in ihrer Nähe. Damit ein Fahrer auffindbar bleibt, während er das Handy
> in der Halterung hat und eine andere App im Vordergrund ist, muss die Position
> auch im Hintergrund aktualisiert werden. Die Erfassung läuft ausschliesslich,
> solange der Fahrer den Online-Schalter aktiviert hat, und wird beim
> Offline-Gehen sofort beendet. Fahrgäste benötigen diese Berechtigung nicht.

**Stand 2026-12-21:** Video fertig und geprüft → `store-grafiken/furtgo-hintergrund-standort-demo.mp4`
(41 s, Login mit E-Mail herausgeschnitten). Als „Nicht gelistet“ auf YouTube hochladen, Link hier
eintragen: _____. Die Original-Aufnahme `Screen_Recording_…mp4` zeigt die Login-E-Mail → nicht verwenden.

Das Demo-Video (unlisted YouTube-Link genügt) muss zeigen:
1. die In-App-Erklärung vor dem System-Dialog (ist eingebaut, `fahrer.bgStandortText`),
2. den System-Dialog mit „Immer zulassen",
3. die laufende Benachrichtigung während der Hintergrund-Erfassung,
4. das Offline-Schalten, das die Erfassung beendet.

Die Prominent Disclosure ist Pflicht und sitzt in `app/fahrer/index.tsx` direkt vor
`requestBackgroundPermissionsAsync` — ohne sie wird das Formular abgelehnt.

### SYSTEM_ALERT_WINDOW (Floating Bubble)

> Ein Fahrer verpasst Aufträge, wenn Furtgo nicht im Vordergrund ist. Eine kleine
> Bubble über anderen Apps zeigt den Online-Status und führt per Tap zurück zur
> Auftragsannahme. Sie erscheint nur, wenn der Fahrer online ist, der Nutzer
> erteilt die Overlay-Berechtigung manuell in den Systemeinstellungen und kann sie
> jederzeit widerrufen. Kein Overlay über Systemdialogen oder fremden Eingabefeldern.

### Foreground Services

Zwei Dienste, beide in der Console zu deklarieren:

| Typ | Wofür | Wo |
|---|---|---|
| `location` | Standort-Heartbeat während Online | `tasks/standortTask.ts` |
| `specialUse` | Floating Bubble | `modules/floating-bubble/.../FloatingBubbleService.kt` |

Für `specialUse` fragt Google nach einer Begründung — den SYSTEM_ALERT_WINDOW-Text
von oben verwenden.

---

## 4. Data-Safety-Formular

Alles „erhoben" (collected), nichts „geteilt" (shared) — Firebase und Stripe sind
Auftragsverarbeiter, das zählt nach Googles Definition nicht als Sharing.
Übertragung verschlüsselt: **ja** (HTTPS/Firebase). Löschung möglich: **ja**
(in-App, siehe Punkt 5).

| Kategorie | Datentyp | Pflicht? | Zweck |
|---|---|---|---|
| Personal info | Name | ja | App-Funktion, Konto |
| Personal info | E-Mail | ja | App-Funktion, Konto |
| Personal info | Telefonnummer | ja | App-Funktion (Kontakt Fahrer/Fahrgast) |
| Personal info | Adresse | ja | App-Funktion, Rechnungsstellung |
| Personal info | Sonstiges (UID, Firmenname, Fahrzeugdaten) | nur Fahrer | Account-Verwaltung, Verifikation |
| Financial info | Kaufhistorie | nur Fahrer | App-Funktion (Abo-Rechnungen) |
| Location | Genauer Standort | ja | App-Funktion (Vermittlung) |
| Photos | Fotos | ja | Account-Verwaltung (Ausweis, Führerschein, Fahrzeugausweis, Strafregisterauszug) |
| Messages | Sonstige In-App-Nachrichten | nein | App-Funktion (Chat während der Fahrt) |
| App activity | App-Interaktionen | ja | App-Funktion (Fahrtenverlauf) |
| Device IDs | Geräte- oder andere IDs | ja | App-Funktion (Push-Token) |

Bei „Werden Daten für Werbung/Marketing genutzt?" → **nein**.
Bei „Datenerhebung durch den Nutzer optional?" → Chat ja, alles andere nein.

**Aufbewahrung:** Rechnungen bleiben nach der Kontolöschung 10 Jahre bestehen
(OR Art. 957a). Das gehört in das Freitextfeld und steht so auch in `legal.html`.

Datenschutzerklärung-URL: `https://furtgo.ch/legal.html`

---

## 5. Konto-Löschung (Play-Pflicht)

**In-App: erledigt.** Profil → „Konto löschen" ruft die Callable `loescheKonto`
(`functions/src/kontoLoeschung.ts`) auf. Sie löscht nutzer- und fahrer-Dokument,
Schichten samt Audit-Log, Online-Events, Ausweis-/Führerschein-/Fahrzeugausweis-/
Strafregister-Fotos im Storage und zuletzt den Auth-Account. Rechnungen bleiben
bewusst stehen. Läuft noch eine Fahrt, wird abgebrochen mit Hinweis.

**Web-URL: erledigt.** <https://furtgo.ch/konto-loeschen.html> beschreibt den
In-App-Weg, bietet die E-Mail-Anfrage als Alternative und listet auf, was gelöscht
wird und was aus gesetzlichen Gründen bleibt. Verlinkt aus `legal.html` (Navigation
und Abschnitt „Deine Rechte") sowie aus `hilfe.html`. Diese URL gehört in der Play
Console in das Feld **Datenlöschung** der Data-Safety-Sektion.

**Serverseitiges Aufräumen.** `raeumeHalbeKontenAuf` (gleiche Datei) läuft täglich
um 03:30 und entfernt Auth-Konten, die älter als 24 h sind und kein nutzer-Dokument
haben — der Fall, in dem eine Registrierung nach dem Anlegen des Kontos abbricht und
auch der Rollback in `app/login.tsx` die Verbindung verliert. Der Job bricht ab,
ohne zu löschen, wenn mehr als 20 Konten oder mehr als die Hälfte aller Konten
betroffen wären (Schutz gegen Fehlalarm bei einem Firestore-Ausfall).

---

## 6. Store-Eintrag

**App-Name (30 Zeichen):**
`Furtgo – Taxi Schweiz`

**Kurzbeschreibung (80 Zeichen):**
`Taxi in der Schweiz bestellen – faire Preise, echte Fahrer aus deiner Region.`

**Vollständige Beschreibung:**

```
Furtgo bringt dich zuverlässig an dein Ziel – mit Taxifahrern aus deiner Region.

FÜR FAHRGÄSTE
• Taxi in der Nähe finden und direkt bestellen
• Preis vor der Fahrt sehen, keine Überraschungen
• Fahrer live auf der Karte verfolgen
• Chat und SOS-Button während der Fahrt
• In 26 Sprachen bedienbar

FÜR FAHRER
• Keine Provision auf deinen Umsatz
• Feste CHF 60 pro Monat, sonst nichts
• Du bestimmst deinen Tarif selbst
• Schicht-Übersicht als Hilfsmittel zur Arbeitszeit

Furtgo ist eine Vermittlungsplattform. Die Fahrt selbst erbringt der jeweilige
Taxiunternehmer in eigener Verantwortung.

Betreiberin: Bajic Mobility Solutions, Schweiz
AGB und Datenschutz: https://furtgo.ch/legal.html
```

**Kategorie:** Karten & Navigation
**Tags:** Taxi, Mitfahrgelegenheit
**Kontakt:** support.furtgo@gmail.com, 078 315 75 16, https://furtgo.ch

---

## 7. Grafiken

| Asset | Format | Status |
|---|---|---|
| App-Icon | 512 × 512 PNG, kein Alpha | ✅ `store-grafiken/icon-512.png` |
| Feature-Graphic | 1024 × 500 PNG | ✅ `store-grafiken/feature-graphic.png` (Quelle: `feature-graphic.html`, mit Edge headless gerendert) |
| Screenshots Handy | min. 2, max. 8, Seitenverhältnis max. 1:2 | ✅ 6 Stück in `store-grafiken/play-screenshots/` (1080 × 2115, Status-/Navigationsleiste abgeschnitten, Fahrername + Kennzeichen durch Beispieldaten ersetzt) |
| Tablet-Screenshots | optional | nicht nötig |

Screenshots, die den Nutzen zeigen (am A54 aufnehmen):
1. Fahrgast-Karte mit freien Fahrern in der Nähe
2. Tarif-Auswahl mit sichtbarem Preis
3. Laufende Fahrt mit Fahrer auf der Karte
4. Fahrer-Dashboard online
5. Fahrer-Einstellungen mit „CHF 60/Monat, keine Provision"

> Keine Screenshots mit echten Namen, Adressen oder Telefonnummern von Fahrern
> oder Fahrgästen.

---

## 8. Restliche Formulare

- **Content Rating:** Fragebogen ausfüllen → ergibt PEGI 3 / USK 0
- **Zielgruppe:** 18+ (Personentransport, Zahlungsabwicklung)
- **Enthält Werbung:** nein
- **Nachrichten-App:** nein
- **Finanz-App:** nein (Abo läuft über Stripe Checkout im Browser, keine
  Finanzdienstleistung in der App)
- **Regierungs-App:** nein
- **Länder:** zuerst nur Schweiz und Liechtenstein

---

## 9. Offene Entscheidungen

1. **Web-Seite zur Löschanfrage** (Punkt 5) — muss vor dem Review stehen.
2. **READ_MEDIA_IMAGES:** Die App fragt in `app/fahrer/dokumente.tsx` die
   Galerie-Berechtigung ab. Googles Photo-and-Video-Permissions-Policy verlangt
   dafür eine zusätzliche Deklaration. Da Dokumente ohnehin fast immer per Kamera
   erfasst werden und `launchImageLibraryAsync` auf Android 13+ über den
   System-Photo-Picker auch ohne Berechtigung funktioniert, liesse sich das
   Formular einsparen — braucht aber einen Test auf einem Android-12-Gerät.
3. **Paketname** ist `com.nino.furtgo` und nach der Veröffentlichung für immer
   fixiert. Falls `ch.furtgo.app` gewünscht ist: **jetzt** ändern, danach nie mehr.
   Achtung, das zieht ein neues `google-services.json` und neue Maps-Keys nach sich.
4. **Review-Risiko Personentransport:** Google fragt bei Taxi-/Mitfahr-Apps nach
   dem Nachweis, dass die Vermittlung zulässig ist. UID und Firmensitz bereithalten.
   Erste Review dauert bei neuen Accounts bis zu 7 Tage.
