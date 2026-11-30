import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function getArg(flag, fallback) {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

const rawWad = getArg('--wad', process.env.DOOM_WAD || '');
const wadPath = rawWad
  ? (fs.existsSync(path.resolve(rawWad)) ? path.resolve(rawWad) : path.resolve(__dirname, rawWad))
  : path.resolve(__dirname, 'wads', 'freedoom1.wad');
const outSfxDir = path.resolve(__dirname, '..', 'packs', 'rp', 'sounds', 'doom');
const outDefsPath = path.resolve(__dirname, '..', 'packs', 'rp', 'sounds', 'sound_definitions.json');
const outManifestPath = path.resolve(__dirname, 'sfx_manifest.json');

fs.mkdirSync(outSfxDir, { recursive: true });

const wad = fs.readFileSync(wadPath);
const numLumps = wad.readInt32LE(4);
const dirOff = wad.readInt32LE(8);

const extracted = [];
let totalOggBytes = 0;

for (let i = 0; i < numLumps; i++) {
  const off = dirOff + i * 16;
  const pos = wad.readInt32LE(off);
  const size = wad.readInt32LE(off + 4);
  const lumpName = wad.subarray(off + 8, off + 16).toString('ascii').replace(/\0.*$/, '');
  if (!lumpName.startsWith('DS') || size <= 8) continue;

  const fmt = wad.readUInt16LE(pos);
  if (fmt !== 3) continue;

  const rate = wad.readUInt16LE(pos + 2);
  const count = wad.readUInt32LE(pos + 4);

  let pcmStart;
  let pcmLen;
  if (count > 32 && pos + 8 + count <= wad.length) {
    pcmStart = pos + 24;
    pcmLen = count - 32;
  } else {
    pcmStart = pos + 8;
    pcmLen = Math.min(count, size - 8);
  }
  const pcm = wad.subarray(pcmStart, pcmStart + pcmLen);
  const sfxName = lumpName.slice(2).toLowerCase();
  const outOgg = path.join(outSfxDir, `${sfxName}.ogg`);

  const res = spawnSync(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'u8',
      '-ar',
      String(rate),
      '-ac',
      '1',
      '-i',
      'pipe:0',
      '-ar',
      '22050',
      '-ac',
      '1',
      '-c:a',
      'libvorbis',
      '-q:a',
      '3',
      '-y',
      outOgg,
    ],
    {
      input: pcm,
      stdio: ['pipe', 'ignore', 'pipe'],
    },
  );
  if (res.status !== 0) {
    throw new Error(`ffmpeg failed for ${lumpName}: ${String(res.stderr)}`);
  }
  totalOggBytes += fs.statSync(outOgg).size;
  extracted.push(sfxName);
}

const uniqueSorted = [...new Set(extracted)].sort();
const soundDefs = {
  format_version: '1.14.0',
  sound_definitions: Object.fromEntries(
    uniqueSorted.map((sfxName) => [
      `doom.${sfxName}`,
      {
        category: 'player',
        sounds: [{ name: `sounds/doom/${sfxName}`, load_on_low_memory: true }],
      },
    ]),
  ),
};

fs.writeFileSync(outDefsPath, JSON.stringify(soundDefs, null, 2) + '\n', 'utf8');
fs.writeFileSync(outManifestPath, JSON.stringify(uniqueSorted, null, 2) + '\n', 'utf8');

console.log(
  JSON.stringify({
    count: uniqueSorted.length,
    totalOggKB: Math.round((totalOggBytes / 1024) * 10) / 10,
    outDefsPath,
    outManifestPath,
  }),
);
