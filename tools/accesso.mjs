// Dove tools/qa.mjs può scrivere la password d'entrata: il sito vero, in https, o la macchina su cui gira la prova.
// Il controllo vale sulla pagina arrivata (dopo eventuali rinvii) e sulla destinazione del modulo.
const SITO = "https://hornsandbricks.stellakamikaze.org";

export function accessoAmmesso(pagina, destinazione) {
  try {
    const p = new URL(pagina);
    const locale = p.protocol === "http:" && ["127.0.0.1", "localhost"].includes(p.hostname);
    return (p.origin === SITO || locale) && new URL(destinazione, pagina).href === `${p.origin}/entra`;
  } catch {
    return false;
  }
}
