// Einzige Quelle fuer die Abo-Anzeige (Profil + Admin).
// - `abo` schreibt Stripe: nextChargeAt = bezahlt bis / naechste Belastung.
// - `aboGueltigBis` ist die manuelle Freischaltung im Admin (Knopf "+30 Tage").
// Bei laufendem Stripe-Abo zaehlt immer das Stripe-Datum.

type Zeit = { toMillis?: () => number; seconds?: number } | null | undefined;

export interface FahrerAboFelder {
  abo?: { status?: string; nextChargeAt?: Zeit } | null;
  aboGueltigBis?: number | null;
}

export interface AboInfo {
  aktiv: boolean;
  bis: number | null;
  stripeAktiv: boolean;
}

const inMs = (z: Zeit): number => {
  if (typeof z?.toMillis === 'function') return z.toMillis();
  return typeof z?.seconds === 'number' ? z.seconds * 1000 : 0;
};

/** null = der Fahrer hatte noch nie ein Abo */
export function aboInfo(f: FahrerAboFelder | null | undefined, jetzt = Date.now()): AboInfo | null {
  const status = f?.abo?.status;
  const stripeBis = inMs(f?.abo?.nextChargeAt);
  const manuellBis = typeof f?.aboGueltigBis === 'number' ? f.aboGueltigBis : 0;

  if (status === 'aktiv') return { aktiv: true, bis: stripeBis || null, stripeAktiv: true };

  // Gekuendigt: Zugang bis Ende der bezahlten Zeit. Bei fehlgeschlagener Zahlung ist
  // nextChargeAt kein bezahltes Datum, dann zaehlt nur die manuelle Freischaltung.
  const bis = Math.max(status === 'gekuendigt' ? stripeBis : 0, manuellBis);
  return bis ? { aktiv: bis > jetzt, bis, stripeAktiv: false } : null;
}
