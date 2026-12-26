import { onRequest } from 'firebase-functions/v2/https';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

const ARTEN = ['aufruf', 'scan', 'bild', 'qr', 'kontakt'];

/**
 * Zählt die Nutzung von furtgo.ch/visitenkarte.html (POST ?art=…).
 * Speichert nur Summen: statistik/visitenkarte (gesamt) und
 * statistik/visitenkarte_JJJJ-MM-TT (pro Tag). Keine Personendaten.
 */
export const visitenkarteZaehler = onRequest(
  { region: 'europe-west6', maxInstances: 2, memory: '256MiB' },
  async (req, res) => {
    if (req.method !== 'POST') { res.sendStatus(405); return; }
    if (req.get('origin') !== 'https://furtgo.ch') { res.sendStatus(403); return; }
    const art = String(req.query.art ?? '');
    if (!ARTEN.includes(art)) { res.sendStatus(400); return; }

    const tag = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Zurich' });
    const db = getFirestore();
    const plusEins = { [art]: FieldValue.increment(1) };
    const batch = db.batch();
    batch.set(db.doc('statistik/visitenkarte'), plusEins, { merge: true });
    batch.set(db.doc(`statistik/visitenkarte_${tag}`), { tag, ...plusEins }, { merge: true });
    await batch.commit();
    res.sendStatus(204);
  }
);
