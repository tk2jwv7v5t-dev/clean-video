#!/usr/bin/env bash
# Copies the in-browser inference runtimes and models into web/ so the site is fully static
# and never loads code from a third-party CDN. Run from the repo root.
set -euo pipefail
cd "$(dirname "$0")/.."
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

( cd "$TMP" && npm init -y >/dev/null && npm install --silent onnxruntime-web @litertjs/core esbuild mediabunny three@0.170.0 )

mkdir -p web/vendor web/models
ORT="$TMP/node_modules/onnxruntime-web/dist"
# older onnxruntime-web build without SIMD, for browsers that lack it (web/vendor/legacy: ort.wasm.min.js + ort-wasm.wasm from onnxruntime-web@1.16.3)
cp "$ORT/ort.wasm.min.mjs" "$ORT/ort-wasm-simd-threaded.mjs" "$ORT/ort-wasm-simd-threaded.wasm" web/vendor/

LRT="$TMP/node_modules/@litertjs/core"
"$TMP/node_modules/.bin/esbuild" "$LRT/dist/index.js" --bundle --format=esm --minify --outfile=web/vendor/litert.js --log-level=warning
cp "$LRT/wasm/litert_wasm_internal."{js,wasm} "$LRT/wasm/litert_wasm_compat_internal."{js,wasm} web/vendor/

# MKV -> MP4 remuxer for iPhones (MPL-2.0, license kept next to it).
cp "$TMP/node_modules/mediabunny/dist/bundles/mediabunny.min.mjs" web/vendor/
cp "$TMP/node_modules/mediabunny/LICENSE" web/vendor/mediabunny.LICENSE

# three.js (MIT) for the 3D globe on the home page (web/earth3d.js)
cp "$TMP/node_modules/three/build/three.module.min.js" web/vendor/
cp "$TMP/node_modules/three/LICENSE" web/vendor/three.LICENSE

# Models: NudeNet 320n ships inside its pip package; YAMNet is Apache-2.0 from TensorFlow.
PY="${PYTHON:-python3}"
NN="$($PY -c 'import nudenet,os;print(os.path.join(os.path.dirname(nudenet.__file__),"320n.onnx"))')"
cp "$NN" web/models/nudenet-320n.onnx
curl -fsSL -o web/models/yamnet.tflite \
  https://storage.googleapis.com/download.tensorflow.org/models/tflite/task_library/audio_classification/android/lite-model_yamnet_classification_tflite_1.tflite
# Which YAMNet output classes count as music (instruments, genres, sung voice), as indices.
python3 - <<'PY'
import json, re, zipfile
labels = zipfile.ZipFile("web/models/yamnet.tflite").read("yamnet_label_list.txt").decode().splitlines()
idx = [i for i, n in enumerate(labels) if 132 <= i <= 276 or re.search(r"Singing|Choir|Chant|Rapping|Yodeling|Lullaby", n)]
json.dump(idx, open("web/models/yamnet-music-classes.json", "w"))
print(len(idx), "music classes")
PY
echo "done"; du -sh web/vendor web/models
