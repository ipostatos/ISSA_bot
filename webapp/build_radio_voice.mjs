// Озвучка тренажёра «Вызов по рации»: webapp/radio/*.mp3 из текстов radio_data.js.
// Файлов шесть и они маленькие, поэтому лежат в репозитории, а не собираются на
// деплое. Нужны edge-tts ≥ 7.4 (бесплатный голос) и ffmpeg (полоса рации).
// Запуск после правки текстов: node webapp/build_radio_voice.mjs
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
const R = createRequire(import.meta.url)("./radio_data.js");
const DIR = fileURLToPath(new URL("./radio/", import.meta.url));
const VOICE = { yacht: "en-GB-RyanNeural", coast: "en-GB-SoniaNeural" };

mkdirSync(DIR, { recursive: true });
const index = {};
for (const [name, v] of Object.entries(R.voices())) {
  const raw = DIR + name + ".raw.mp3";
  execFileSync(process.env.PYTHON || "python", ["-m", "edge_tts", "--voice", VOICE[v.who], "--rate=-8%", "--text", v.text, "--write-media", raw]);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", raw, "-af", "highpass=f=350,lowpass=f=3200,acompressor,loudnorm=I=-16",
    "-ac", "1", "-ar", "22050", "-b:a", "40k", "-map_metadata", "-1", DIR + name + ".mp3"]);
  rmSync(raw);
  index[name] = createHash("sha1").update(v.text).digest("hex");
  console.log(name + ": " + v.text);
}
writeFileSync(DIR + "index.json", JSON.stringify(index, null, 1) + "\n");
