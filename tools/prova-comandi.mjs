// La parte di tools/prova-suono.mjs che prova comandi, file e guasti: accensione che fallisce, microfono,
// caricamenti che si incrociano, deck vuoti, due dita sul pannello, avvisi, cambio di vista.
// Da sola: node tools/prova-suono.mjs <url> <cartella> --solo=comandi

import http from "node:http";

const attendi = (ms) => new Promise((r) => setTimeout(r, ms));

// Un server davanti alla pagina che può negare un file: così un pezzo del motore non arriva, come con la rete giù.
async function conGuasti(base) {
  const stato = { nega: null };
  const srv = http.createServer(async (req, res) => {
    // senza il banner dei cookie, che può stare sopra i tasti da premere
    if (stato.nega?.test(req.url) || req.url.startsWith("/js/consenso/")) return res.writeHead(503).end();
    const r = await fetch(new URL(req.url, base));
    const h = Object.fromEntries([...r.headers].filter(([k]) => !/^(content-encoding|content-length|transfer-encoding|connection)$/.test(k)));
    res.writeHead(r.status, h).end(Buffer.from(await r.arrayBuffer()));
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  return { stato, url: `http://127.0.0.1:${srv.address().port}/`, chiudi: () => srv.close() };
}

// Conta i Worker e i contesti audio ancora vivi, e tiene ogni flusso del microfono; il permesso arriva dopo mezzo secondo.
const SPIE = `(() => {
  const s = (window.spie = { worker: 0, contesti: 0, flussi: [], negato: false });
  const W = window.Worker;
  window.Worker = class extends W {
    constructor(...a) { super(...a); s.worker++; }
    terminate() { s.worker--; super.terminate(); }
  };
  const C = window.AudioContext;
  window.AudioContext = class extends C {
    constructor(...a) { super(...a); s.contesti++; }
    close() { s.contesti--; return super.close(); }
  };
  navigator.mediaDevices.getUserMedia = async () => {
    await new Promise((r) => setTimeout(r, 500));
    if (s.negato) throw new DOMException("negato", "NotAllowedError");
    const f = new AudioContext({ sampleRate: 48000 }).createMediaStreamDestination().stream;
    s.contesti--;
    s.flussi.push(f);
    return f;
  };
})()`;

// Un file wav di prova, e il trascinamento su un deck. La decodifica può essere rallentata per nome di file.
const AIUTI = `(() => {
  window.wav = (nome, secondi) => {
    const n = secondi * 48000, b = new DataView(new ArrayBuffer(44 + n * 2));
    const t = (o, s) => [...s].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
    t(0, "RIFF"); b.setUint32(4, 36 + n * 2, true); t(8, "WAVEfmt "); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
    b.setUint32(24, 48000, true); b.setUint32(28, 96000, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); t(36, "data"); b.setUint32(40, n * 2, true);
    for (let k = 0; k < n; k++) b.setInt16(44 + k * 2, 8000 * Math.sin(k / 20), true);
    const f = new File([b.buffer], nome, { type: "audio/wav" });
    f.arrayBuffer = async () => { await new Promise((r) => setTimeout(r, window.lentezza?.[nome] ?? 0)); return b.buffer.slice(0); };
    return f;
  };
  window.trascina = (deck, f) => {
    const r = document.querySelector('[data-deck="' + deck + '"]').getBoundingClientRect();
    const ev = new MouseEvent("drop", { bubbles: true, cancelable: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 });
    Object.defineProperty(ev, "dataTransfer", { value: { files: [f] } });
    window.dispatchEvent(ev);
  };
  window.scegliFile = (f) => {
    const vero = HTMLInputElement.prototype.click;
    HTMLInputElement.prototype.click = function () {
      HTMLInputElement.prototype.click = vero;
      Object.defineProperty(this, "files", { value: [f], configurable: true });
      this.dispatchEvent(new Event("change"));
      delete this.files;
    };
    document.querySelector("[data-traccia=file]").click();
  };
})()`;

export async function provaComandi(base, apri, controllo) {
  const srv = await conGuasti(base);
  // la vista dall'alto: qui si provano i comandi, e senza cortile la pagina risponde subito
  const p = await apri({ url: `${srv.url}?qualita=minima`, prima: SPIE });
  const leggi = async (expr) => JSON.parse(await p.valuta(`JSON.stringify(${expr})`));
  const finche = async (expr, secondi = 10) => {
    for (let i = 0; i < secondi * 10; i++) {
      if (await p.valuta(expr)) return true;
      await attendi(100);
    }
    return false;
  };
  // la pagina è pronta quando la nota dice che cosa carica: subito dopo il tasto Accendi risponde
  const PRONTA = "document.querySelector('#nota-avvio')?.textContent.startsWith('Carico')";
  await finche(PRONTA, 20);
  await attendi(300);
  const vivi = "[spie.worker, spie.contesti]";
  const RIPROVA = "document.querySelector('#accendi').textContent === 'Riprova' && !document.querySelector('#accendi').disabled";

  for (const [nome, nega] of [["un processore", /mc-ret/], ["il worklet d'uscita", /uscita\.worklet/]]) {
    srv.stato.nega = nega;
    await p.clicca("#accendi");
    const torna = await finche(RIPROVA);
    controllo(`accensione: se ${nome} non arriva il tasto torna su Riprova`, torna, await p.valuta("document.querySelector('#nota-avvio').textContent"));
    if (!torna) {
      await p.cdp("Page.reload");
      await attendi(1000);
      await finche(PRONTA, 20);
      continue;
    }
    const resta = await leggi(vivi);
    controllo(`accensione: se ${nome} non arriva non restano Worker né contesti audio`, resta.join() === "0,0", `Worker e contesti vivi: ${resta.join(", ")}`);
  }
  srv.stato.nega = null;
  await p.clicca("#accendi");
  const parte = await finche("document.body.classList.contains('accesa')", 20);
  controllo("accensione: riprovando la pagina parte", parte, await p.valuta("document.querySelector('#accendi').textContent + ' · ' + document.querySelector('#nota-avvio').textContent"));
  if (!parte) {
    await p.cdp("Page.reload");
    await attendi(1000);
    await finche(PRONTA, 20);
    await p.clicca("#accendi");
    await finche("document.body.classList.contains('accesa')", 20);
  }
  await p.valuta(AIUTI);
  await attendi(500);

  // microfono: due richieste prima del permesso, poi spento
  await p.valuta("void maelcum.motore.microfono(true); void maelcum.motore.microfono(true)");
  await attendi(900);
  await p.valuta("maelcum.motore.microfono(false)");
  const tracce = await leggi("spie.flussi.flatMap((f) => f.getTracks().map((t) => t.readyState))");
  controllo("microfono: spento, nessun flusso resta aperto", tracce.length > 0 && tracce.every((t) => t === "ended"), tracce.join(", "));
  await p.clicca("#mic");
  controllo("microfono: durante la richiesta il tasto aspetta", await p.valuta("document.querySelector('#mic').disabled"), "");
  await attendi(900);
  await p.clicca("#mic");
  await p.valuta("spie.negato = true");
  await attendi(300);
  await p.clicca("#mic");
  await attendi(1500);
  controllo("avvisi: il microfono negato si legge ancora dopo un secondo", (await p.valuta("document.querySelector('#stato').textContent")).includes("Microfono non disponibile"), "");

  // caricamenti che si incrociano sullo stesso deck
  const titoli = () => leggi("[...document.querySelectorAll('.deck strong')].map((e) => e.textContent)");
  await p.valuta("window.lentezza = { 'grande.wav': 1200 }; trascina(1, wav('grande.wav', 2)); trascina(1, wav('piccolo.wav', 3))");
  await attendi(2000);
  const durata = await p.valuta("maelcum.motore.meter.deck[1].durata / maelcum.motore.ctx.sampleRate");
  controllo("caricamenti: vince l'ultimo file scelto, anche se il primo finisce dopo", (await titoli())[1] === "piccolo" && Math.round(durata) === 3, `${(await titoli())[1]}, ${durata} s`);
  await p.valuta("trascina(2, wav('grande.wav', 2)); document.querySelector('[data-traccia=riddim]').click()");
  await finche("!document.querySelector('[data-traccia=riddim]').disabled");
  await attendi(1500);
  controllo("caricamenti: la traccia nuova annulla un file ancora in arrivo", (await titoli())[2] === "Skank", (await titoli()).join(" | "));
  await p.valuta("trascina(1, new File(['niente'], 'rotto.wav'))");
  await attendi(1000);
  controllo("avvisi: un file illeggibile lo dice e il deck tiene la sua traccia", (await titoli())[1] === "Basso" && (await p.valuta("document.querySelector('#stato').textContent")).includes("non si legge"), (await titoli())[1]);

  // un file intero mentre il deck 1 suona: resta fermo all'inizio
  await p.valuta("maelcum.motore.play([0, 1, 2, 3], true)");
  await attendi(1000);
  await p.valuta("scegliFile(wav('intero.wav', 5))");
  await attendi(1000);
  const d0 = await leggi("maelcum.motore.meter.deck[0]");
  controllo("traccia: il file nuovo aspetta Play dal primo campione", !d0.suona && d0.pos === 0 && Math.round(d0.durata) > 0, `posizione ${d0.pos}`);

  // deck vuoti
  await p.clicca("#tutti");
  await attendi(500);
  const suona = await leggi("maelcum.motore.meter.deck.map((d) => d.suona)");
  controllo("deck vuoti: Play generale muove solo il deck pieno", suona.join() === "true,false,false,false", suona.join(", "));
  controllo("deck vuoti: il loro Play è spento", (await leggi("[...document.querySelectorAll('.deck .play')].map((b) => b.disabled)")).join() === "false,true,true,true", "");
  await finche("document.querySelector('[data-deck=\"0\"] .play').getAttribute('aria-pressed') === 'true'");
  await p.clicca("[data-deck='0'] .play");
  controllo("deck vuoti: fermato l'unico pieno, il tasto generale torna Play", await finche("document.querySelector('#tutti span').textContent === 'Play'", 5), "");

  // due dita su due KILL a molla
  const kill = (await leggi("[...maelcum.visivi.keys()].filter((k) => k.startsWith('5-WAY') && k.endsWith('KILL'))")).slice(0, 2);
  const punto = async (id) => leggi(`(() => { const { camera, visivi, THREE } = maelcum; const o = visivi.get(${JSON.stringify(id)}).presa; o.updateWorldMatrix(true, false); const v = o.localToWorld(new THREE.Vector3(0, -0.004, -0.006)).project(camera); return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight }; })()`);
  const dita = [{ ...(await punto(kill[0])), id: 1 }, { ...(await punto(kill[1])), id: 2 }];
  const tocco = (type, touchPoints) => p.cdp("Input.dispatchTouchEvent", { type, touchPoints });
  const valori = () => leggi(`${JSON.stringify(kill)}.map((k) => maelcum.mani.valori.get(k))`);
  await tocco("touchStart", [dita[0]]);
  await tocco("touchStart", dita);
  const giu = await valori();
  await tocco("touchEnd", [dita[1]]);
  const uno = await valori();
  await tocco("touchEnd", []);
  const su = await valori();
  controllo("due dita: ogni KILL a molla torna su col suo dito", giu.join() === "-1,-1" && uno.join() === "-1,0" && su.join() === "0,0", `${kill.join(" e ")}: ${giu.join(" ")} / ${uno.join(" ")} / ${su.join(" ")}`);

  // cambio di vista: ricarica la pagina, quindi prima lo chiede
  let chiesto = "";
  p.eventi.set("Page.javascriptDialogOpening", (e) => {
    if (e.type !== "confirm") return void p.cdp("Page.handleJavaScriptDialog", { accept: true });
    chiesto = e.message;
    void p.cdp("Page.handleJavaScriptDialog", { accept: false });
  });
  await p.clicca("#cambia-scena");
  await attendi(1500);
  controllo("cambio di vista: a mixer acceso chiede prima, e con un no resta tutto", chiesto !== "" && (await p.valuta("Boolean(window.maelcum?.motore)")), chiesto);

  controllo("comandi: nessuna eccezione in pagina", p.errori.length === 0, p.errori.join(" / ") || "0");
  p.chiudi();
  srv.chiudi();
}
