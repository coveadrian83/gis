// Pornește la oră fixă acțiunea GitHub „Trafic TomTom Iași Sud” (.github/workflows/tomtom-iasi-sud.yml), pentru
// Studiul 8 (Imobilitatea traficului în zona Bucium): luni–vineri, din 15 în 15 minute între 06:30 și 09:00 ora
// României (11 porniri pe zi). Ca la tomtom-pornire.mjs, rulările „schedule” ale GitHub întârzie prea mult, așa că
// pornirea vine de aici, printr-un apel workflow_dispatch; colectarea (cheia TomTom, salvarea pe branch-ul date/tomtom)
// rămâne în GitHub. Netlify programează în UTC: funcția rulează la fiecare sfert de oră între 03:00 și 07:45 UTC și
// pornește acțiunea doar când ora locală (UTC+2 iarna, UTC+3 vara) e în fereastră. Fără GITHUB_ACTIONS_TOKEN nu face
// nimic. Se oprește după 30 aprilie 2027, odată cu studiul.
import { porneste } from './tomtom-pornire.mjs';

const WORKFLOW = 'tomtom-iasi-sud.yml';
const SFARSIT = '2027-04-30';
const INCEPUT_MIN = 6 * 60 + 30;
const SFARSIT_MIN = 9 * 60;

export function oraLocala(d) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
  return { data: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute, zi: p.weekday };
}

// true dacă acum e un sfert de oră din fereastra 06:30–09:00, luni–vineri, până la sfârșitul colectării
// (Netlify pornește funcția cu câteva secunde întârziere: minutul se rotunjește la sfertul de oră cel mai apropiat)
export function trebuiePornit(d = new Date()) {
  const o = oraLocala(d);
  const sfert = Math.round(o.min / 15) * 15;
  return o.data <= SFARSIT && ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].includes(o.zi) && sfert >= INCEPUT_MIN && sfert <= SFARSIT_MIN;
}

export default async function handler() {
  if (!trebuiePornit()) return new Response(JSON.stringify({ ok: true, pornit: false }), { status: 200 });
  const token = process.env.GITHUB_ACTIONS_TOKEN;
  if (!token) return new Response('lipsește GITHUB_ACTIONS_TOKEN', { status: 200 });
  const res = await porneste(token, fetch, WORKFLOW);
  if (!res.ok) console.warn('pornire TomTom Iași Sud: GitHub a răspuns', res.status);
  return new Response(JSON.stringify(res), { status: 200 });
}

export const config = { schedule: '0,15,30,45 3-7 * * 1-5' };
