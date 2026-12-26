#!/usr/bin/env bash
# Installs Piper (local text-to-speech) and three female German voices for read-aloud in the app.
# Everything lands in ~/piper-tts (override with HERMES_POCKET_PIPER_DIR); about 190 MB. Needs curl, python3, ffmpeg.
set -euo pipefail

DIR="${HERMES_POCKET_PIPER_DIR:-$HOME/piper-tts}"
PIPER_URL="https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_linux_x86_64.tar.gz"
VOICE_BASE="https://huggingface.co/rhasspy/piper-voices/resolve/main/de/de_DE"
VOICES=(kerstin/medium/de_DE-kerstin-medium ramona/low/de_DE-ramona-low eva_k/x_low/de_DE-eva_k-x_low)

[ "$(uname -m)" = "x86_64" ] || { echo "Nur x86_64 wird unterstützt (gefunden: $(uname -m))." >&2; exit 1; }
command -v ffmpeg >/dev/null || { echo "ffmpeg fehlt: sudo apt install ffmpeg" >&2; exit 1; }

mkdir -p "$DIR/voices"
if [ ! -x "$DIR/piper/piper" ]; then
  echo "Lade Piper …"
  curl -fsSL -o "$DIR/piper.tgz" "$PIPER_URL"
  tar xzf "$DIR/piper.tgz" -C "$DIR"
  rm -f "$DIR/piper.tgz"
fi

for v in "${VOICES[@]}"; do
  name="$(basename "$v")"
  if [ ! -s "$DIR/voices/$name.onnx" ]; then
    echo "Lade Stimme $name …"
    curl -fsSL -o "$DIR/voices/$name.onnx" "$VOICE_BASE/$v.onnx"
    curl -fsSL -o "$DIR/voices/$name.onnx.json" "$VOICE_BASE/$v.onnx.json"
  fi
done

# This Piper build only accepts single-character phonemes; newer voice files list a few diphthongs as well.
python3 - "$DIR/voices" <<'EOF'
import glob, json, sys
for f in glob.glob(sys.argv[1] + "/*.onnx.json"):
    d = json.load(open(f, encoding="utf-8"))
    m = d.get("phoneme_id_map", {})
    bad = [k for k in m if len(k) != 1]
    if bad:
        for k in bad:
            del m[k]
        json.dump(d, open(f, "w", encoding="utf-8"), ensure_ascii=False)
EOF

echo "Test …"
echo "Hallo, das ist ein Test." | "$DIR/piper/piper" --model "$DIR/voices/de_DE-kerstin-medium.onnx" --output_raw 2>/dev/null | head -c 1000 | wc -c | grep -q 1000 \
  && echo "Fertig: Stimmen in $DIR. Die App findet sie automatisch (Bot-Menü → Vorlesen → Stimme)." \
  || { echo "Piper hat keinen Ton erzeugt." >&2; exit 1; }
