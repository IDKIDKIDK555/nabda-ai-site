// Marsa Noor — scroll scrubs one continuous film (seven chained shots) from the sky into Villa 09.
// The film is fetched whole into a Blob so every frame is seekable on any static host.

const $ = (s) => document.querySelector(s);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

const IS_TOUCH = matchMedia('(pointer: coarse)').matches;
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SMALL = Math.min(screen.width, screen.height) <= 760;
const FILM = SMALL || IS_TOUCH ? 'film/flight-m.mp4' : 'film/flight.mp4';
const POSTER = 'film/poster.jpg';

// Seven shots, equal length. Overlay timing is expressed in scroll progress (0..1).
const LANES = [
  { num: '01', name: 'Dune Walk' },
  { num: '02', name: 'Palm Court' },
  { num: '03', name: 'Lagoon Row' },
];
const ROOMS = [
  { a: 0.44, b: 0.55, k: 'Entry gallery', v: 'Double height, under a hand-blown glass chandelier' },
  { a: 0.58, b: 0.655, k: 'Living', v: 'Floor-to-ceiling glass, facing due east' },
  { a: 0.66, b: 0.71, k: 'Kitchen', v: 'A marble island that seats six' },
  { a: 0.73, b: 0.845, k: 'Terrace', v: 'An infinity pool over the lagoon' },
];
const RAIL_MARKS = [0, 0.143, 0.286, 0.43, 0.57, 0.71, 0.9];

const film = $('#film');
const ui = {
  copies: [...document.querySelectorAll('.copy')].map((el) => ({ el, a: +el.dataset.a, b: +el.dataset.b, on: false })),
  laneCard: $('#laneCard'), laneNum: $('#laneNum'), laneName: $('#laneName'), laneRows: [...document.querySelectorAll('.lc-rows span')],
  chip: $('#chip'), room: $('#room'), roomK: $('#roomK'), roomV: $('#roomV'),
  rail: [...document.querySelectorAll('.rail button')], prog: $('#prog'), hint: $('#hint'),
  ask: $('#ask'), card: $('#card'), toast: $('#toast'),
};
document.querySelectorAll('.title').forEach((t) => [...t.children].filter((c) => c.tagName === 'SPAN').forEach((s, i) => s.style.setProperty('--i', i)));

/* ------------------------------------------------------------ overlays */
let laneShown = -1, roomShown = -1, askOn = false, cardOn = false, cardWanted = false;
function setLane(i) {
  if (i === laneShown) return;
  const span = ui.laneNum, first = laneShown < 0;
  laneShown = i;
  ui.laneRows.forEach((r, k) => r.classList.toggle('on', k <= i));
  if (first) { span.textContent = LANES[i].num; ui.laneName.textContent = LANES[i].name; return; }
  span.classList.add('out');
  setTimeout(() => {
    span.textContent = LANES[i].num; ui.laneName.textContent = LANES[i].name;
    span.classList.remove('out'); span.classList.add('in');
    void span.offsetWidth;
    span.classList.remove('in');
  }, 260);
}
let toastT;
function toast(msg) {
  ui.toast.textContent = msg; ui.toast.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => ui.toast.classList.remove('on'), 2600);
}
const maxScroll = () => Math.max(1, document.documentElement.scrollHeight - innerHeight);
function jumpTo(t) { window.scrollTo({ top: t * maxScroll(), behavior: REDUCED ? 'auto' : 'smooth' }); }

function setAsk(on) {
  if (on === askOn) return;
  askOn = on;
  ui.ask.classList.toggle('on', on);
  ui.ask.setAttribute('aria-hidden', String(!on));
}
function snapshot() {
  if (!film.videoWidth) return;
  const c = document.createElement('canvas');
  const w = Math.min(1280, film.videoWidth);
  c.width = w; c.height = Math.round((film.videoHeight / film.videoWidth) * w);
  c.getContext('2d').drawImage(film, 0, 0, c.width, c.height);
  $('#snap').src = c.toDataURL('image/jpeg', 0.86);
}
function openCard() {
  cardWanted = false;
  snapshot();
  setAsk(false);
  cardOn = true;
  showPane('main');
  ui.card.classList.add('on');
  ui.card.setAttribute('aria-hidden', 'false');
  setTimeout(() => $('#book').focus({ preventScroll: true }), 300);
}
function closeCard() {
  if (!cardOn) return;
  cardOn = false;
  ui.card.classList.remove('on');
  ui.card.setAttribute('aria-hidden', 'true');
}
function showPane(which) {
  $('#cardMain').hidden = which !== 'main';
  $('#bookForm').hidden = which !== 'book';
  $('#booked').hidden = which !== 'done';
}

document.querySelectorAll('[data-jump]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); closeCard(); jumpTo(+b.dataset.jump); }));
$('#enquire').addEventListener('click', () => { cardWanted = true; jumpTo(1); if (progress > 0.95) openCard(); });
$('#yes').addEventListener('click', openCard);
$('#notyet').addEventListener('click', () => { setAsk(false); jumpTo(0); toast('Back to the shore. Take the flight again.'); });
$('#cardX').addEventListener('click', () => { closeCard(); setAsk(progress > 0.955); });
$('#again').addEventListener('click', () => { closeCard(); jumpTo(0); });
$('#again2').addEventListener('click', () => { closeCard(); jumpTo(0); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && cardOn) { closeCard(); setAsk(progress > 0.955); } });

/* ------------------------------------------------------------ booking (.ics) */
(function booking() {
  const days = $('#days'), times = $('#times');
  const now = new Date();
  const fmtD = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'Asia/Dubai' });
  const fmtN = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Dubai' });
  const iso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' });
  for (let i = 1; i <= 6; i++) {
    const d = new Date(now.getTime() + i * 86400000);
    days.insertAdjacentHTML('beforeend', `<label><input type="radio" name="day" value="${iso.format(d)}" ${i === 1 ? 'checked' : ''}><span>${fmtD.format(d)}<small>${fmtN.format(d)}</small></span></label>`);
  }
  ['09:30', '12:00', '16:30'].forEach((t, i) => times.insertAdjacentHTML('beforeend', `<label><input type="radio" name="time" value="${t}" ${i === 0 ? 'checked' : ''}><span>${t}</span></label>`));
  let ics = null;
  const download = () => {
    if (!ics) return;
    const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'villa-09-viewing.ics';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  $('#book').addEventListener('click', () => { showPane('book'); setTimeout(() => $('#bname').focus(), 50); });
  $('#bookBack').addEventListener('click', () => showPane('main'));
  $('#ics').addEventListener('click', download);
  $('#bookForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const name = String(f.get('name') || '').trim();
    if (name.length < 2) { $('#ferr').textContent = 'Add your name so the concierge knows who to meet.'; $('#bname').focus(); return; }
    $('#ferr').textContent = '';
    const day = String(f.get('day')), time = String(f.get('time'));
    const [Y, Mo, D] = day.split('-').map(Number), [hh, mm] = time.split(':').map(Number);
    const start = new Date(Date.UTC(Y, Mo - 1, D, hh - 4, mm)); // Gulf Standard Time = UTC+4, no DST
    const end = new Date(start.getTime() + 45 * 60000);
    const z = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const safe = name.replace(/[\\,;\n\r]/g, ' ');
    ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Marsa Noor//Viewing//EN', 'BEGIN:VEVENT',
      `UID:${Date.now()}-villa09@marsa-noor`, `DTSTAMP:${z(new Date())}`, `DTSTART:${z(start)}`, `DTEND:${z(end)}`,
      'SUMMARY:Private viewing · Villa 09\\, Lagoon Row', `DESCRIPTION:Viewing for ${safe}. Meet at the gate of Villa 09.`,
      'LOCATION:Villa 09\\, Lagoon Row\\, Marsa Noor', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const when = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Dubai' }).format(start);
    $('#bookedT').textContent = `${when}, ${time}.`;
    $('#bookedP').textContent = `${safe.split(' ')[0]}, we'll meet you at the gate of Villa 09. Your calendar file just downloaded.`;
    showPane('done');
    download();
  });
})();

/* ------------------------------------------------------------ scroll → time */
let progress = 0, target = 0, duration = 0;
const readScroll = () => { target = clamp(scrollY / maxScroll(), 0, 1); };
addEventListener('scroll', readScroll, { passive: true });

// iOS paints a muted, never-played video blank after a seek: prime it once on first touch.
let primed = false;
function prime() {
  if (primed) return;
  primed = true;
  const p = film.play();
  if (p && p.then) p.then(() => film.pause()).catch(() => {});
}
addEventListener('touchstart', prime, { once: true, passive: true });

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  progress += (target - progress) * (1 - Math.exp(-dt * (REDUCED ? 14 : 6)));
  if (Math.abs(target - progress) < 1e-5) progress = target;
  if (duration) {
    const t = Math.min(duration - 0.04, progress * duration);
    // coalesce: never queue a seek while the decoder is still seeking (keeps fast flicks from freezing)
    if (!film.seeking && Math.abs(film.currentTime - t) > 1 / 60) film.currentTime = t;
  }
  updateUI(progress);
}

function updateUI(p) {
  ui.prog.style.transform = `scaleX(${p})`;
  ui.hint.classList.toggle('on', p < 0.015);
  for (const c of ui.copies) {
    const v = (c.a < 0 ? 1 : smooth(c.a, c.a + 0.025, p)) * (1 - smooth(c.b - 0.025, c.b, p));
    c.el.style.setProperty('--v', v.toFixed(3));
    const on = v > 0.001;
    if (on !== c.on) { c.on = on; c.el.classList.toggle('on', on); }
  }
  const laneOn = p > 0.015 && p < 0.14;
  ui.laneCard.classList.toggle('on', laneOn);
  if (laneOn) setLane(p < 0.05 ? 0 : p < 0.095 ? 1 : 2);
  ui.chip.classList.toggle('on', p > 0.3 && p < 0.93);
  let r = -1;
  ROOMS.forEach((rm, i) => { if (p > rm.a && p < rm.b) r = i; });
  if (r !== roomShown) {
    roomShown = r;
    ui.room.classList.remove('on');
    if (r >= 0) setTimeout(() => { if (roomShown === r) { ui.roomK.textContent = ROOMS[r].k; ui.roomV.textContent = ROOMS[r].v; ui.room.classList.add('on'); } }, 180);
  }
  let active = 0; RAIL_MARKS.forEach((m, i) => { if (p >= m) active = i; });
  ui.rail.forEach((b, i) => b.classList.toggle('on', i === active));
  document.body.classList.toggle('at-end', p > 0.95);
  if (p > 0.955) {
    if (cardWanted && !cardOn) openCard();
    else if (!cardOn) setAsk(true);
  } else {
    setAsk(false);
    if (p < 0.93) closeCard();
  }
}

/* ------------------------------------------------------------ boot: fetch film with progress */
async function boot() {
  const bar = $('#loadBar'), pct = $('#loadPct'), step = $('#loadStep');
  film.poster = POSTER;
  step.textContent = 'Loading the flight';
  const res = await fetch(FILM);
  if (!res.ok) throw new Error(`film ${res.status}`);
  const total = +res.headers.get('content-length') || 0;
  let blob;
  if (res.body && total) {
    const reader = res.body.getReader(), chunks = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); got += value.length;
      const v = got / total;
      bar.style.transform = `scaleX(${v})`; pct.textContent = `${Math.round(v * 100)}%`;
    }
    blob = new Blob(chunks, { type: 'video/mp4' });
  } else blob = await res.blob();
  film.src = URL.createObjectURL(blob);
  await new Promise((ok, fail) => { film.addEventListener('loadeddata', ok, { once: true }); film.addEventListener('error', () => fail(film.error), { once: true }); });
  duration = film.duration;
  readScroll(); progress = target;
  film.currentTime = Math.min(duration - 0.04, progress * duration);
  bar.style.transform = 'scaleX(1)'; pct.textContent = '100%';
  document.body.classList.add('ready');
  window.__marsa = { ready: true, get progress() { return progress; } };
  requestAnimationFrame(frame);
}
boot().catch((err) => {
  console.error(err);
  $('#fallback').hidden = false;
  $('#loader').remove();
});
