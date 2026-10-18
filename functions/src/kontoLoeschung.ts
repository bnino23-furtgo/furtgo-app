import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { logger } from 'firebase-functions/v2';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { getAuth } from 'firebase-admin/auth';

const REGION = 'europe-west6';

// Muss explizit stehen. getStorage().bucket() ohne Argument loest den Legacy-Default
// "<project>.appspot.com" auf, den dieses Projekt nicht hat -> jede Loeschung schlaegt
// fehl. Gleiche Konstante wie in rechnung.ts, gleicher Wert wie in firebase.json.
const STORAGE_BUCKET = 'meine-uber-app-a57aa.firebasestorage.app';

// Google-Play-Pflicht (User Data Policy, Account deletion): Wer ein Konto in der App
// anlegen kann, muss es in der App auch löschen können — und zwar inklusive der dazu
// gespeicherten Daten, nicht nur des Login-Eintrags. Vorher lief das Löschen rein
// client-seitig über deleteUser(): der Auth-Account verschwand, das nutzer-Dokument
// mit Name/Telefon/Adresse und die Ausweis-/Führerschein-/Strafregister-Fotos blieben
// liegen (verwaiste Daten, zudem revDSG-Problem).
//
// BEWUSST NICHT gelöscht:
//  - fahrer/{uid}/rechnungen + Storage rechnungen/{uid}/**  -> Buchhaltungsbelege,
//    10 Jahre Aufbewahrungspflicht (OR Art. 957a). Steht so in legal.html.
//  - fahrten  -> Geschäftsvorfall mit zwei Beteiligten; nach dem Löschen des
//    nutzer-Dokuments sind sie nur noch pseudonyme UIDs.

const AKTIVE_STATI = ['wartend', 'angenommen', 'unterwegs'];

/** Löscht alle Dokumente einer Subcollection in Blöcken. */
async function loescheSubcollection(pfad: string): Promise<number> {
  const db = getFirestore();
  let total = 0;
  for (;;) {
    const snap = await db.collection(pfad).limit(400).get();
    if (snap.empty) return total;
    const batch = db.batch();
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    total += snap.size;
    if (snap.size < 400) return total;
  }
}

/** Prüft, ob der Nutzer noch in einer laufenden Fahrt steckt (als Fahrgast oder Fahrer). */
async function hatAktiveFahrt(uid: string): Promise<boolean> {
  const db = getFirestore();
  const [alsGast, alsFahrer] = await Promise.all([
    db.collection('fahrten')
      .where('fahrgastId', '==', uid)
      .where('status', 'in', AKTIVE_STATI)
      .limit(1)
      .get(),
    db.collection('fahrten')
      .where('fahrerId', '==', uid)
      .where('status', 'in', AKTIVE_STATI)
      .limit(1)
      .get(),
  ]);
  return !alsGast.empty || !alsFahrer.empty;
}

/**
 * Löscht das eigene Konto samt Personendaten. Der Aufrufer kann nur sich selbst
 * löschen (uid kommt aus dem Auth-Context, nie aus den Request-Daten).
 */
export const loescheKonto = onCall({ region: REGION }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Login erforderlich');

  if (await hatAktiveFahrt(uid)) {
    throw new HttpsError(
      'failed-precondition',
      'Du hast eine laufende Fahrt. Beende sie zuerst, dann kannst du dein Konto löschen.',
    );
  }

  const db = getFirestore();
  const bucket = getStorage().bucket(STORAGE_BUCKET);
  const bericht: Record<string, number | boolean> = {};

  // 1. Ausweis-Foto + Fahrer-Dokumente (Führerschein, Fahrzeugausweis, Strafregister).
  //    BEWUSST als erster Schritt und mit hartem Abbruch: schlägt die Datei-Löschung
  //    fehl, bleiben Profil und Auth-Account stehen und der Nutzer kann es erneut
  //    versuchen. Umgekehrt (Profil weg, Dateien bleiben) hätte er keinen Weg mehr,
  //    an seine eigenen Daten zu kommen — genau das Waisen-Szenario, das diese
  //    Funktion verhindern soll.
  for (const prefix of [`ausweis/${uid}/`, `dokumente/${uid}/`]) {
    try {
      await bucket.deleteFiles({ prefix });
    } catch (e) {
      logger.error(`Storage-Löschung ${prefix} fehlgeschlagen:`, e);
      throw new HttpsError(
        'internal',
        'Deine Dateien konnten nicht gelöscht werden. Dein Konto bleibt bestehen — bitte versuche es später erneut oder melde dich beim Support.',
      );
    }
  }
  bericht.dateienGeloescht = true;

  // 2. Schichten (ARV-2) des Fahrers — eigene Arbeitszeit-Daten
  const schichten = await db.collection('schichten').where('fahrerId', '==', uid).get();
  for (const s of schichten.docs) {
    await loescheSubcollection(`schichten/${s.id}/changes`);
    await s.ref.delete();
  }
  bericht.schichten = schichten.size;

  // 3. Online-Events (Subcollection unter fahrer/{uid})
  bericht.onlineEvents = await loescheSubcollection(`fahrer/${uid}/online_events`);

  // 4. Fahrer- und Nutzer-Dokument. Rechnungen liegen als eigene Subcollection
  //    darunter und bleiben beim Löschen des Eltern-Dokuments erhalten (Firestore
  //    behandelt Dokumente unabhängig) — genau so gewollt.
  await db.collection('fahrer').doc(uid).delete().catch(() => {});
  await db.collection('nutzer').doc(uid).delete();
  bericht.profilGeloescht = true;

  // 5. Auth-Account zuletzt — danach kann der Client nicht mehr aufrufen.
  await getAuth().deleteUser(uid);

  logger.info(`Konto ${uid} gelöscht:`, bericht);
  return { success: true, ...bericht };
});

// --- Aufräumen halb angelegter Konten ---------------------------------------
//
// app/login.tsx rollt ein fehlgeschlagenes Registrieren selbst zurück. Der
// häufigste Auslöser ist aber eine abbrechende Verbindung — und dann kann auch
// der Rollback nicht mehr durchkommen. Übrig bleibt ein Auth-Konto ohne
// nutzer-Dokument: der Betroffene kann sich einloggen, hat kein Profil, und
// seine E-Mail ist für einen neuen Versuch gesperrt. Dieser Job fängt genau
// diese Reste ein.

/** Mindestalter, damit eine laufende Registrierung nie erwischt wird. */
const MIN_ALTER_MS = 24 * 60 * 60 * 1000;

/**
 * Sicherheitsnetz: Findet der Job auffällig viele Kandidaten, löscht er NICHTS.
 * Ein Firestore-Ausfall oder ein Rules-/Pfad-Fehler sieht von hier aus genauso
 * aus wie "niemand hat ein Profil" — ohne Bremse hätte der Job dann die ganze
 * Nutzerbasis gelöscht.
 *
 * Zwei Grenzen, weil eine allein nicht reicht: die absolute greift bei grosser
 * Nutzerbasis, die relative bei kleiner. Bei aktuell einer Handvoll Konten wäre
 * eine reine Obergrenze von 20 wirkungslos — alle Konten lägen darunter.
 */
const MAX_PRO_LAUF = 20;
const MAX_ANTEIL = 0.5;

export const raeumeHalbeKontenAuf = onSchedule(
  { schedule: '30 3 * * *', timeZone: 'Europe/Zurich', region: REGION },
  async () => {
    const db = getFirestore();
    const auth = getAuth();
    const grenze = Date.now() - MIN_ALTER_MS;

    const kandidaten: string[] = [];
    let gesamt = 0;
    let seite = await auth.listUsers(1000);
    for (;;) {
      for (const u of seite.users) {
        gesamt++;
        if (new Date(u.metadata.creationTime).getTime() > grenze) continue;
        // Wirft bei Firestore-Problemen -> Job bricht ab, nichts wird gelöscht.
        const [nutzer, fahrer] = await Promise.all([
          db.collection('nutzer').doc(u.uid).get(),
          db.collection('fahrer').doc(u.uid).get(),
        ]);
        if (!nutzer.exists && !fahrer.exists) kandidaten.push(u.uid);
      }
      if (!seite.pageToken) break;
      seite = await auth.listUsers(1000, seite.pageToken);
    }

    if (kandidaten.length === 0) {
      logger.info(`Aufräumen: ${gesamt} Konten geprüft, nichts zu tun.`);
      return;
    }

    if (kandidaten.length > MAX_PRO_LAUF || kandidaten.length > gesamt * MAX_ANTEIL) {
      logger.error(
        `Aufräumen ABGEBROCHEN: ${kandidaten.length} von ${gesamt} Konten hätten kein Profil. ` +
          `Das ist zu viel für einen normalen Lauf — vermutlich ein Datenproblem, nicht ${kandidaten.length} ` +
          `abgebrochene Registrierungen. Es wurde nichts gelöscht. Bitte manuell prüfen.`,
      );
      return;
    }

    const bucket = getStorage().bucket(STORAGE_BUCKET);
    for (const uid of kandidaten) {
      try {
        for (const prefix of [`ausweis/${uid}/`, `dokumente/${uid}/`]) {
          await bucket.deleteFiles({ prefix });
        }
        await auth.deleteUser(uid);
        logger.info(`Aufräumen: halb angelegtes Konto ${uid} entfernt.`);
      } catch (e) {
        logger.error(`Aufräumen: ${uid} konnte nicht entfernt werden:`, e);
      }
    }

    logger.info(`Aufräumen fertig: ${kandidaten.length} von ${gesamt} Konten entfernt.`);
  },
);
