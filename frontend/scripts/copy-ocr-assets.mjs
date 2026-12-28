// Copies the text-recognition engine (tesseract.js worker + WebAssembly core + English model) into public/ocr so the
// room-name reader runs entirely from this app: nothing is downloaded from a CDN and no image leaves the browser.
// Runs automatically after `npm install`, before `npm run dev` and before `npm run build`.
import { cpSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public", "ocr");
const modules = join(root, "node_modules");

const files = [
  ["tesseract.js/dist/worker.min.js", "worker.min.js"],
  ["tesseract.js-core/tesseract-core-lstm.wasm.js", "tesseract-core-lstm.wasm.js"],
  ["tesseract.js-core/tesseract-core-simd-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js"],
  ["tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js", "tesseract-core-relaxedsimd-lstm.wasm.js"],
  ["@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "eng.traineddata.gz"],
];

mkdirSync(out, { recursive: true });
let missing = 0;
for (const [from, to] of files) {
  const source = join(modules, from);
  if (!existsSync(source)) {
    console.warn(`[ocr] ${from} not found: run "npm install" (reading room names from images will be unavailable)`);
    missing++;
    continue;
  }
  const target = join(out, to);
  if (!existsSync(target)) cpSync(source, target);
}
if (!missing) console.log("[ocr] text-recognition files are in public/ocr");
