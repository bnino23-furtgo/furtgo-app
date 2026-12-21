import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions/v2';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import nodemailer from 'nodemailer';
import { GMAIL_APP_PASSWORD } from './rechnung';

// === Eigener Mail-Versand (ersetzt die Firebase-Extension firestore-send-email) ===
// Firebase Extensions werden am 31.03.2027 abgeschaltet. Diese Function liest
// die `mail`-Collection im selben Format wie die Extension (`to`, `replyTo?`,
// `message.{subject,text,html}`) und schreibt `delivery` im selben Schema
// (state PROCESSING/SUCCESS/ERROR, attempts, error, startTime/endTime).
// Erneut senden: `delivery.state` auf 'RETRY' setzen.

const REGION = 'europe-west6';
const ABSENDER = 'support.furtgo@gmail.com';
const FROM = `Furtgo <${ABSENDER}>`;

export const mailAusliefern = onDocumentWritten(
  { document: 'mail/{mailId}', region: REGION, secrets: [GMAIL_APP_PASSWORD], retry: false },
  async (event) => {
    const after = event.data?.after;
    if (!after?.exists) return;
    const data = after.data() ?? {};
    const state = (data.delivery as { state?: string } | undefined)?.state;
    if (state !== undefined && state !== 'RETRY') return;

    // Doppelversand verhindern: nur wer den Status atomar auf PROCESSING setzt, sendet.
    const db = getFirestore();
    const darfSenden = await db.runTransaction(async (tx) => {
      const snap = await tx.get(after.ref);
      const s = (snap.data()?.delivery as { state?: string } | undefined)?.state;
      if (s !== undefined && s !== 'RETRY') return false;
      tx.update(after.ref, {
        'delivery.state': 'PROCESSING',
        'delivery.startTime': FieldValue.serverTimestamp(),
        'delivery.attempts': FieldValue.increment(1),
        'delivery.error': null,
      });
      return true;
    });
    if (!darfSenden) return;

    const message = (data.message ?? {}) as { subject?: string; text?: string; html?: string };
    const to = Array.isArray(data.to) ? data.to : data.to ? [data.to] : [];

    try {
      if (to.length === 0) throw new Error('Kein Empfänger (to) angegeben');
      const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: { user: ABSENDER, pass: GMAIL_APP_PASSWORD.value().replace(/\s/g, '') },
      });
      const info = await transporter.sendMail({
        from: FROM,
        to,
        ...(data.replyTo ? { replyTo: data.replyTo } : {}),
        subject: message.subject ?? '',
        ...(message.text ? { text: message.text } : {}),
        ...(message.html ? { html: message.html } : {}),
      });
      await after.ref.update({
        'delivery.state': 'SUCCESS',
        'delivery.endTime': Timestamp.now(),
        'delivery.info': { messageId: info.messageId ?? null, accepted: info.accepted ?? [], rejected: info.rejected ?? [] },
      });
    } catch (e) {
      logger.error(`Mail ${event.params.mailId} fehlgeschlagen`, e);
      await after.ref.update({
        'delivery.state': 'ERROR',
        'delivery.endTime': Timestamp.now(),
        'delivery.error': String(e),
      });
    }
  }
);
