#!/bin/sh
# Traccia base del gioco: separa un brano in 4 stem con Demucs e li codifica in mp3 per i 4 deck.
# Uso: scripts/stem.sh "<file audio>"
#   1. htdemucs_ft sul brano: batteria, basso, voce, resto;
#   2. htdemucs_6s sul "resto": chitarra e piano (lo skank) contro tutto il rimanente.
# Deck: 1 batteria · 2 basso · 3 skank (chitarra + piano) · 4 melodie (fiati, synth, voce, residui).
# Il venv .venv-stem, stem/ e gli mp3 in public/audio/ restano fuori da git: il brano ha i suoi diritti.
#   python3.12 -m venv .venv-stem && .venv-stem/bin/pip install torch==2.5.1 torchaudio==2.5.1 demucs==4.0.1 soundfile
# Demucs gira su CPU: su MPS una convoluzione supera il limite di canali e il ripiego non scatta.
# --float32: senza, Demucs riscala ogni stem che passa 0 dBFS e il bilanciamento si sposta di ~2 dB;
# poi -3 dB uguali per tutti gli stem, così nessuno satura nell'mp3.
set -eu
cd "$(dirname "$0")/.."
SORGENTE="${1:?serve il file audio}"
[ -f "$SORGENTE" ] || { echo "non trovo $SORGENTE" >&2; exit 1; }
NOME=$(basename "${SORGENTE%.*}")
OPZIONI="-d cpu -j 4 --shifts 2 --float32"
DEMUCS=".venv-stem/bin/python -m demucs $OPZIONI"

# Le separazioni già fatte si riusano. La cartella porta l'impronta del brano e delle opzioni, non il nome:
# una versione nuova dello stesso file, o un omonimo, non trova gli stem di un altro.
CARTELLA="stem/$( { echo "$OPZIONI"; cat "$SORGENTE"; } | shasum -a 256 | cut -c1-16)"
completa() { c=$1; shift; for s in "$@"; do [ -s "$c/$s.wav" ] || return 1; done; }
A="$CARTELLA/htdemucs_ft/$NOME"
completa "$A" drums bass vocals other || $DEMUCS -o "$CARTELLA" -n htdemucs_ft "$SORGENTE"
B="$CARTELLA/6s/htdemucs_6s/other"
completa "$B" guitar piano || $DEMUCS -o "$CARTELLA/6s" -n htdemucs_6s "$A/other.wav"

mkdir -p public/audio
# mp3 <uscita> <ingressi e filtri>: niente copertina né metadati del brano negli stem
mp3() { u=$1; shift; ffmpeg -y -loglevel error "$@" -vn -map_metadata -1 -codec:a libmp3lame -b:a 192k "$u"; }
mp3 public/audio/drums.mp3 -i "$A/drums.wav" -af volume=-3dB
mp3 public/audio/bass.mp3 -i "$A/bass.wav" -af volume=-3dB
mp3 public/audio/skank.mp3 -i "$B/guitar.wav" -i "$B/piano.wav" -filter_complex "amix=inputs=2:normalize=0,volume=-3dB"
# melodie = brano meno gli altri tre deck: la somma dei 4 deck a fader pari rifà il brano esatto
# (htdemucs_ft usa un modello per stem, e le sue uscite sommate lasciano un residuo a -12 dB)
mp3 public/audio/melodie.mp3 -i "$SORGENTE" -i "$A/drums.wav" -i "$A/bass.wav" -i "$B/guitar.wav" -i "$B/piano.wav" \
  -filter_complex "[1:a][2:a][3:a][4:a]amix=inputs=4:normalize=0,volume=-1[r];[0:a][r]amix=inputs=2:normalize=0,volume=-3dB"
rm -f public/audio/other.mp3 public/audio/vocals.mp3
ls -la public/audio
