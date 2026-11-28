#!/usr/bin/env node
/**
 * generate-representer-video.mjs — 1-minute CINEMATIC spokesperson video (Google Flow).
 * Strategy:
 *   - Real cinematic characters via Google Vertex AI (gemini-2.5-flash-image)
 *   - Edge-TTS voiceover (EN/FR/ES)
 *   - Ken Burns motion + crossfades + vignette + color grade
 *   - navy (#0a1a3a) + gold (#d4af37) luxury grade
 * Output: artifacts/representer/resumora-representer.mp4 (1080x1920@30, H.264 + AAC).
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const ROOT = 'D:/BossMind/bossmind-resumora';
const OUT = path.join(ROOT, 'artifacts', 'representer');
const VOICE = path.join(OUT, 'voice');
const FONT_SRC = 'C:/Windows/Fonts/georgia.ttf';
const FONT = path.join(OUT, 'georgia.ttf');
const FONT_REL = 'artifacts/representer/georgia.ttf';

mkdirSync(OUT, { recursive: true });
if (!existsSync(FONT)) copyFileSync(FONT_SRC, FONT);

const W = 1080, H = 1920, D = 60;
const NAVY = '0x0a1a3a';
const GOLD = '0xd4af37';
const WHITE = '0xffffff';

// ---------------------------------------------------------------- 60s ambient bed
const AMBIENT = path.join(OUT, 'ambient60.wav');
if (!existsSync(AMBIENT)) {
  execFileSync('ffmpeg', [
    '-y',
    '-f', 'lavfi', '-i', 'sine=frequency=220:duration=60',
    '-f', 'lavfi', '-i', 'sine=frequency=277.18:duration=60',
    '-f', 'lavfi', '-i', 'sine=frequency=329.63:duration=60',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=60',
    '-filter_complex',
    '[0:a][1:a][2:a][3:a]amix=inputs=4,lowpass=f=720,volume=0.12,afade=t=in:st=0:d=2.5,afade=t=out:st=56:d=4[a]',
    '-map', '[a]', '-c:a', 'pcm_s16le', AMBIENT,
  ]);
}

function fadeAlpha(start, dur = 0.7) {
  return `if(lt(t,${start}),0,if(lt(t,${start + dur}),(t-${start})/${dur},1))`;
}
function window(start, end, fi = 0.7, fo = 0.7) {
  return `if(lt(t,${start}),0,if(lt(t,${start + fi}),(t-${start})/${fi},if(lt(t,${end - fo}),1,if(lt(t,${end}),(${end}-t)/${fo},0))))`;
}
function drawText({ text, y, fontsize, color, enable = '1', a = '1' }) {
  return (
    `drawtext=fontfile=${FONT_REL}:text='${text}':fontcolor=${color}:fontsize=${fontsize}:` +
    `x=(w-text_w)/2:y=${y}:alpha='${a}':enable='${enable}'`
  );
}

// Ken Burns: full-width portrait with a slow push-in
function charChain(idx, st, en) {
  return (
    `[${idx}:v]scale=w='trunc(1080+100*t/60)':h='trunc(1080+100*t/60)':eval=frame,` +
    `format=rgba,fade=t=in:st=${st}:d=1:alpha=1,fade=t=out:st=${en - 1}:d=1:alpha=1[c${idx}]`
  );
}

// ---------------------------------------------------------------- timeline
const segs = [
  { en: 'hero-en.png', fr: 'hero-fr.png', es: 'hero-es.png' }, // placeholder refs
];
const messages = [
  { s: 3.0, e: 17.5, text: "Your résumé. Your next chapter.", tag: 'EN', img: 'hero-en.png' },
  { s: 18.0, e: 32.5, text: "Votre CV. Un nouveau départ.", tag: 'FR', img: 'hero-fr.png' },
  { s: 33.0, e: 47.5, text: "Tu currículum. Tu próximo capítulo.", tag: 'ES', img: 'hero-es.png' },
];

const f = [];
f.push('[0:v]scale=1080:1920,setsar=1[bg]');
f.push(charChain(1, 0.5, 17.5)); // en
f.push(charChain(2, 17.5, 32.5)); // fr
f.push(charChain(3, 32.5, 47.5)); // es

f.push('[bg][c1]overlay=(W-w)/2:300:format=auto[o1]');
f.push('[o1][c2]overlay=(W-w)/2:300:format=auto[o2]');
f.push('[o2][c3]overlay=(W-w)/2:300:format=auto[o3]');

// title
f.push(`[o3]` + drawText({ text: 'RESUMORA', y: 150, fontsize: 88, color: GOLD, a: fadeAlpha(0.4, 1.2) }) + `[t0]`);

// 3 sentences + tags
let prev = 't0';
messages.forEach((m, i) => {
  const label = `m${i}`;
  f.push(
    `[${prev}]` +
      drawText({ text: m.tag, y: 1430, fontsize: 34, color: GOLD, enable: `between(t,${m.s},${m.e})`, a: window(m.s, m.e) }) +
      `[tag${i}]`
  );
  f.push(
    `[tag${i}]` +
      drawText({ text: m.text, y: 1520, fontsize: 50, color: WHITE, enable: `between(t,${m.s},${m.e})`, a: window(m.s, m.e) }) +
      `[${label}]`
  );
  prev = label;
});

// divider
f.push(`[${prev}]drawbox=x=440:y=1610:w=200:h=4:color=${GOLD}:t=fill:enable='between(t,3,47.5)'[d1]`);

// CTA
f.push(
  `[d1]` + drawText({ text: 'resumora.net', y: 1700, fontsize: 54, color: GOLD, enable: 'between(t,49,60)', a: fadeAlpha(49) }) + `[c1]`
);
f.push(`[c1]vignette=PI/4,eq=contrast=1.06:saturation=1.1,format=yuv420p[v]`);

// ---------------------------------------------------------------- audio
const a = [];
a.push('[4:a]lowpass=f=720,volume=0.10[bed]');
a.push('[5:a]adelay=3000:all=1[en]');
a.push('[6:a]adelay=18000:all=1[fr]');
a.push('[7:a]adelay=33000:all=1[es]');
a.push('[bed][en][fr][es]amix=inputs=4:duration=longest:normalize=0,afade=t=out:st=57:d=3[a]');

const filter = f.join(';') + ';' + a.join(';');
const out = path.join(OUT, 'resumora-representer.mp4');

execFileSync('ffmpeg', [
  '-y',
  '-f', 'lavfi', '-i', `color=c=${NAVY}:s=${W}x${H}:d=${D}:r=30`,
  '-loop', '1', '-t', String(D), '-i', path.join(OUT, 'hero-en.png'),
  '-loop', '1', '-t', String(D), '-i', path.join(OUT, 'hero-fr.png'),
  '-loop', '1', '-t', String(D), '-i', path.join(OUT, 'hero-es.png'),
  '-i', AMBIENT,
  '-i', path.join(VOICE, 'en.mp3'),
  '-i', path.join(VOICE, 'fr.mp3'),
  '-i', path.join(VOICE, 'es.mp3'),
  '-filter_complex', filter,
  '-map', '[v]', '-map', '[a]',
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-b:a', '128k', '-ac', '2',
  '-movflags', '+faststart',
  '-t', String(D),
  out,
]);

console.log('CREATED', out);
