import { strings } from './i18n.js';
import { hideInImage, hideInBlob, sealForPhoto, extractBlob, extractPhoto, sealedSize } from './stego.js';
import { bundle, unbundle } from './payload.js';
import { capacityBytes } from './pixels.js';
import { photoSize, photoCapacity, SHARES } from './photo.js';
import { MAX_PIXELS } from './png.js';
import { hideInText, readFromText } from './message.js';
import { suggestPassword, strength } from './password.js';
import { joinShares, shareInfo } from './split.js';
import { startScene } from './scene.js';

const $ = id => document.getElementById(id);
const all = selector => document.querySelectorAll(selector);
const MAX_BYTES = 200 * 1024 * 1024;
const AUDIO = /(\.(m4a|mp3|ogg|wav|aac|opus|flac)|^voice\.webm)$/i; // recordings made here are voice.webm
const VIDEO = /\.(mp4|m4v|mov|webm|mkv|3gp)$/i;
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf',
  txt: 'text/plain', mp4: 'video/mp4', mp3: 'audio/mpeg', m4a: 'audio/mp4', webm: 'video/webm', mov: 'video/quicktime', m4v: 'video/mp4', mkv: 'video/x-matroska', '3gp': 'video/3gpp', avi: 'video/x-msvideo', ogg: 'audio/ogg', wav: 'audio/wav', zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };

const scene = startScene($('scene'), () => {
  const mode = document.querySelector('[role=tab][aria-selected=true]').getAttribute('aria-controls');
  return { mode, cover: mode === 'hide' ? place() : from(), rtl: lang === 'ar' };
});
let lang = localStorage.getItem('lang') || (navigator.language.startsWith('en') ? 'en' : 'ar');
let shown = null;   // last message as [key, values], so switching language can redraw it
let output = null;  // File ready to save or share
let coverSize = null; // { width, height } of the chosen cover picture
let movedToFile = false; // "as a file" was chosen here because the content is too big for a photo
let voice = null;   // recorded File
let recorder = null;

const t = (key, values = {}) => strings[lang][key].replace(/\{(\w+)\}/g, (_, k) => values[k]);
const size = n => {
  const [v, unit] = n < 1024 ? [n, 'B'] : n < 1048576 ? [n / 1024, 'KB'] : [n / 1048576, 'MB'];
  return `\u2066${+v.toFixed(1)} ${unit}\u2069`;
};
const isolate = s => `\u2068${s}\u2069`;
const kind = () => document.querySelector('[name=kind]:checked').value;
const place = () => document.querySelector('[name=place]:checked').value;
const from = () => document.querySelector('[name=from]:checked').value;
const asPhoto = () => document.querySelector('[name=send]:checked').value === 'photo';
const cap = s => s[0].toUpperCase() + s.slice(1);
const bytesOf = async file => new Uint8Array(await file.arrayBuffer());
const toFile = (bytes, name) => new File([bytes], name, { type: MIME[name.split('.').pop().toLowerCase()] || 'application/octet-stream' });

/* ---------- Drawing the page ---------- */
function render() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.title = lang === 'ar' ? 'بصمة خفيّة | Hidden Print – إخفاء البيانات داخل الصور والملفات' : 'Hidden Print – hide data inside pictures and files';
  for (const el of all('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of all('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder);
  for (const el of all('[data-i18n-label]')) el.setAttribute('aria-label', t(el.dataset.i18nLabel));
  $('lang').textContent = t('otherLang');
  showChoices();
  all('.drop').forEach(showPicked);
  showMeter();
  showStrength();
  showRecorder();
  if (shown) $('message-line').textContent = t(...shown);
}

function showPicked(drop) {
  const files = drop.querySelector('input').files, label = drop.querySelector('.picked');
  const total = [...files].reduce((n, f) => n + f.size, 0);
  drop.classList.toggle('has', files.length > 0);
  label.textContent = !files.length ? t(label.dataset.empty)
    : `${files.length > 1 ? t('filesPicked', { count: files.length }) : isolate(files[0].name)} (${size(total)})`;
}

function showThumb(drop) {
  const [file] = drop.querySelector('input').files, img = drop.querySelector('img');
  URL.revokeObjectURL(img.src);
  img.hidden = true;
  img.onload = () => { img.hidden = false; };
  if (file && file.type.startsWith('image/')) img.src = URL.createObjectURL(file);
  else img.removeAttribute('src');
}

/** Shows only the controls that fit the chosen place and kind of secret. */
function showChoices() {
  const inText = place() === 'text', secret = inText ? 'text' : kind();
  $('plain').hidden = !inText;
  $('cover-drop').hidden = inText;
  $('kinds').hidden = inText;
  $('text-only').hidden = !inText;
  $('text').hidden = secret !== 'text';
  $('secret-drop').hidden = secret === 'text';
  $('voice').hidden = secret !== 'audio';
  const accept = { image: 'image/*', audio: 'audio/*', video: 'video/*' };
  $('cover').accept = accept[place()] || '';
  $('secret').accept = accept[secret] || '';
  if (!inText) $('cover-drop').querySelector('.picked').dataset.empty = 'cover' + cap(place());
  if (secret !== 'text') $('secret-drop').querySelector('.picked').dataset.empty = 'secret' + cap(secret);
  $('received').hidden = from() !== 'text';
  $('source-drop').hidden = from() === 'text';
  $('source').accept = accept[from()] || '';
  if (from() !== 'text') $('source-drop').querySelector('.picked').dataset.empty = 'source' + cap(from());
}

function showCoverNote() {
  const [file] = $('cover').files, name = file ? file.name : '';
  $('send-as').hidden = !coverSize;
  const key = place() === 'text' ? null
    : coverSize ? (asPhoto() ? 'notePhoto' : 'noteOriginal')
    : place() === 'video' ? 'noteVideo'
    : /\.mp3$/i.test(name) ? 'noteMp3'
    : place() === 'audio' ? 'noteAudio'
    : /\.(svg|json|xml|html?)$/i.test(name) ? 'noteWhole'
    : file && (/^text\//.test(file.type) || /\.(txt|csv|md)$/i.test(name)) ? 'noteText' : null;
  $('cover-note').hidden = !key;
  const photoRoom = coverSize && photoCapacity(coverSize.width, coverSize.height);
  if (key) $('cover-note').textContent = movedToFile ? t('noteTooBig', { need: size(secretSize()), room: size(photoRoom) }) : t(key);
}

/** The files chosen as the secret; for audio, either a chosen clip or the recording. */
const secretFiles = () => $('secret').files.length ? [...$('secret').files] : kind() === 'audio' && voice ? [voice] : [];

function secretSize() {
  const text = kind() === 'text' ? new TextEncoder().encode($('text').value).length : 0;
  const files = kind() === 'text' ? [] : secretFiles();
  return sealedSize({ name: '', data: { length: files.reduce((n, f) => n + f.size + f.name.length * 2 + 7, text) } });
}

/** A normal photo carries little. When the content is too big for it, "as a file" is chosen instead, and back again. */
function showMeter() {
  const photo = document.querySelector('[name=send][value=photo]'), file = document.querySelector('[name=send][value=file]');
  const used = secretSize(), room = coverSize ? photoCapacity(coverSize.width, coverSize.height) : Infinity, tooBig = used > room;
  photo.disabled = tooBig;
  if (tooBig && photo.checked) movedToFile = file.checked = true;
  if (!tooBig && movedToFile) {
    movedToFile = false;
    photo.checked = true;
  }
  showCoverNote();
  $('meter').hidden = !coverSize || !asPhoto();
  if ($('meter').hidden) return;
  $('meter').querySelector('i').style.width = `${Math.max(1, used / room * 100)}%`;
  $('meter').querySelector('p').textContent = t('meter', { used: size(used), room: size(room) });
}

function showStrength() {
  const level = strength($('pw').value);
  document.querySelector('.strength').dataset.level = level;
  $('pw-note').textContent = t('pw' + level);
}

function showRecorder() {
  $('record').textContent = t(recorder ? 'stop' : voice ? 'recordAgain' : 'record');
  $('record').classList.toggle('on', !!recorder);
}

/* ---------- Result window ---------- */
function clearStatus() {
  shown = output = null;
  $('found').value = '';
  $('files').replaceChildren();
  $('play').pause();
  $('watch').pause();
  for (const id of ['append', 'found', 'files', 'peek', 'play', 'watch', 'copy', 'save', 'share', 'send-note']) $(id).hidden = true;
}

function say(key, values, bad = false) {
  shown = [key, values];
  $('status').classList.toggle('bad', bad);
  $('status').classList.toggle('busy', key === 'working');
  $('message-line').textContent = t(key, values);
  if (!$('status').open) $('status').showModal();
}
const fail = (key, values) => say(key, values, true);

function setAudio(el, file) {
  URL.revokeObjectURL(el.src);
  el.src = URL.createObjectURL(file);
  el.hidden = false;
}

function offer(file) {
  output = file;
  $('save').hidden = false;
  $('share').hidden = !(navigator.canShare && navigator.canShare({ files: [file] }));
}

function preview(file) {
  if (AUDIO.test(file.name)) setAudio($('play'), file);
  else if (VIDEO.test(file.name)) setAudio($('watch'), file);
  if (!file.type.startsWith('image/')) return;
  URL.revokeObjectURL($('peek').src);
  $('peek').onload = () => { $('peek').hidden = false; };
  $('peek').src = URL.createObjectURL(file);
}

function listFiles(files) {
  for (const file of files) {
    const li = document.createElement('li'), label = document.createElement('span'), save = document.createElement('button');
    label.textContent = `${isolate(file.name)} (${size(file.size)})`;
    save.type = 'button';
    save.textContent = t('save');
    save.setAttribute('aria-label', `${t('save')} ${file.name}`);
    save.addEventListener('click', () => {
      download(file);
      save.classList.add('done');
    });
    li.append(label, save);
    $('files').append(li);
  }
  $('files').hidden = false;
}

function offerText(text) {
  $('found').value = text;
  $('found').hidden = $('copy').hidden = false;
}

function download(file) {
  const url = URL.createObjectURL(file), a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function run(work) {
  clearStatus();
  all('.main').forEach(b => { b.disabled = true; });
  say('working');
  await new Promise(r => setTimeout(r, 40)); // let "working" appear before heavy work
  try {
    if (await work()) {
      scene.pulse();
    }
  } catch (e) {
    console.error(e);
    fail({ damaged: 'damaged', 'message-long': 'messageLong', 'too-large': 'tooLarge', 'parts-mixed': 'partsMixed' }[e.message] || 'failed');
  }
  all('.main').forEach(b => { b.disabled = false; });
}

/* ---------- Work ---------- */
/** Draws a picture, at its own size or at the given one, on white if asked. Returns null when it is too large. */
async function drawImage(source, resize, white) {
  const bitmap = await createImageBitmap(source), canvas = document.createElement('canvas');
  const { width, height } = resize ? resize(bitmap.width, bitmap.height) : bitmap;
  if (width * height > MAX_PIXELS) { bitmap.close(); return null; }
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext('2d', { willReadFrequently: true });
  c.imageSmoothingQuality = 'high';
  if (white) {
    c.fillStyle = '#fff';
    c.fillRect(0, 0, width, height);
  }
  c.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return canvas;
}
function pixelsOf(canvas) {
  const { width, height } = canvas;
  return { width, height, data: new Uint8Array(canvas.getContext('2d').getImageData(0, 0, width, height).data.buffer) };
}
const readPixels = async (file, ...how) => {
  const canvas = await drawImage(file, ...how).catch(() => null);
  return canvas && pixelsOf(canvas);
};
const jpegOf = (canvas, quality) => new Promise(done => canvas.toBlob(done, 'image/jpeg', quality));

/** Hides secret in a JPEG meant to be sent as a normal photo, and checks it still opens after strong compression. */
async function embedPhoto(cover, secret, password) {
  const canvas = await drawImage(cover, photoSize, true).catch(() => null);
  if (!canvas) return { problem: ['noPixels'] };
  const need = sealedSize(secret), space = photoCapacity(canvas.width, canvas.height);
  if (need > space) return { problem: ['photoTooPlain'] };
  const original = pixelsOf(canvas), { write, check } = await sealForPhoto(secret, password);
  // Touch as little of the picture as possible: use more of it only when a badly compressed copy would not open.
  for (const share of SHARES) {
    const data = original.data.slice();
    write({ ...original, data }, share);
    canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data.buffer), canvas.width, canvas.height), 0, 0);
    const blob = await jpegOf(canvas, .93);
    const smaller = (w, h) => ({ width: Math.round(w * .8), height: Math.round(h * .8) });
    const copies = [[null, .55], [smaller, .75]]; // squeezed hard; shrunk and compressed
    let opens = true;
    for (const [resize, quality] of copies) opens &&= check(await readPixels(await jpegOf(await drawImage(blob, resize), quality), photoSize));
    if (!opens) continue;
    return { file: toFile(blob, cover.name.replace(/\.[^.]+$/, '') + '.jpg') };
  }
  return { problem: ['photoTooPlain'] };
}

// Animated GIF and SVG would lose what they are as a PNG, so they get the tail method.
const usesPixels = file => file.type.startsWith('image/') && !/gif|svg/.test(file.type);

/** Turns typed text (a string) or chosen files into a secret, or null when there is nothing. */
async function makeSecret(from) {
  if (typeof from === 'string') return from ? { type: 'text', name: '', data: new TextEncoder().encode(from) } : null;
  const files = await Promise.all(from.map(async f => ({ name: f.name, data: await bytesOf(f) })));
  return files.length > 1 ? bundle(files) : files.length ? { type: 'file', ...files[0] } : null;
}

/** Hides secret in cover and reads it back. Returns { file } or { problem: [text key, values] }. */
async function embed(cover, secret, password, append) {
  if (!append && usesPixels(cover) && asPhoto()) return embedPhoto(cover, secret, password);
  let result = null, name = cover.name;
  const image = !append && usesPixels(cover) && await readPixels(cover);
  if (image && sealedSize(secret) <= capacityBytes(image.width, image.height)) {
    result = await hideInImage(image, secret, password);
    name = name.replace(/\.[^.]+$/, '') + '.png';
  } else { // too much for the pixels, or not a picture: it goes after the end of the file
    result = await hideInBlob(cover, secret, password);
  }
  const file = toFile(result, name), back = await extractBlob(file, password).catch(() => null);
  const same = back && back.data.length === secret.data.length && back.data.every((v, i) => v === secret.data[i]);
  return same ? { file } : { problem: ['checkFailed'] };
}

async function hideText() {
  const cover = $('plain').value.trim(), secret = $('text').value, password = $('pw').value;
  if (!cover) return fail('needPlain');
  if (!secret) return fail('needSecret');
  if (!password) return fail('needPw');
  if (password !== $('pw2').value) return fail('pwDiffer');
  const text = await hideInText(cover, secret, password);
  if (await readFromText(text, password).catch(() => null) !== secret) return fail('checkFailed');
  say('written');
  offerText(text);
  return true;
}

const hide = append => run(async () => {
  if (place() === 'text') return hideText();
  const [cover] = $('cover').files, password = $('pw').value;
  if (!cover) return fail('need' + cap(place()));
  if (secretSize() > MAX_BYTES) return fail('tooLarge');
  const secret = await makeSecret(kind() === 'text' ? $('text').value : secretFiles());
  if (!secret) return fail('needSecret');
  if (!password) return fail('needPw');
  if (password !== $('pw2').value) return fail('pwDiffer');
  const { file, problem } = await embed(cover, secret, password, append);
  if (problem) {
    fail(...problem);
    $('append').hidden = problem[0] === 'checkFailed';
    return false;
  }
  say('hidden', { name: isolate(file.name), size: size(file.size) });
  offer(file);
  $('send-note').textContent = t(!append && usesPixels(cover) && asPhoto() ? 'sendPhotoNote' : 'sendNote');
  $('send-note').hidden = false;
  return true;
});

async function revealText() {
  if (!$('received').value) return fail('needReceived');
  if (!$('pw3').value) return fail('needPw');
  const text = await readFromText($('received').value, $('pw3').value);
  if (text === null) return fail('nothing');
  say('foundTextMsg');
  offerText(text);
  return true;
}

const reveal = () => run(async () => {
  if (from() === 'text') return revealText();
  const sources = [...$('source').files], password = $('pw3').value;
  if (!sources.length) return fail('needSource');
  if (!password) return fail('needPw');
  const found = [];
  for (const source of sources) {
    let one = await extractBlob(source, password);
    if (!one && source.type.startsWith('image/')) {
      const image = await readPixels(source, photoSize, true);
      one = image && await extractPhoto(image, password);
    }
    if (!one) return sources.length > 1 ? fail('nothingIn', { name: isolate(source.name) }) : fail('nothing');
    found.push(one);
  }
  let [secret] = found;
  if (found.every(f => f.type === 'share')) {
    const shares = found.map(f => f.data), { count } = shareInfo(shares[0]);
    const have = new Set(shares.map(d => shareInfo(d).id + shareInfo(d).index)).size;
    if (have < count) return fail('partsMissing', { have, need: count });
    secret = joinShares(shares);
  } else if (found.length > 1) return fail('partsMixed');
  if (secret.type === 'text') {
    say('foundTextMsg');
    offerText(new TextDecoder().decode(secret.data));
  } else if (secret.type === 'file') {
    say('foundFile', { name: isolate(secret.name), size: size(secret.data.length) });
    offer(toFile(secret.data, secret.name));
    preview(output);
  } else {
    const files = unbundle(secret.data).map(f => toFile(f.data, f.name));
    say('foundFiles', { count: files.length });
    listFiles(files);
  }
  return true;
});

function clearPick(id) {
  $(id).value = '';
  $(id).dispatchEvent(new Event('change', { bubbles: true }));
}

async function toggleRecording() {
  if (recorder) return recorder.stop();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    clearStatus();
    return fail('micDenied');
  }
  const chunks = [], began = Date.now();
  const tick = () => { const s = Math.floor((Date.now() - began) / 1000); $('clock').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const timer = setInterval(tick, 500);
  recorder = new MediaRecorder(stream);
  recorder.ondataavailable = e => chunks.push(e.data);
  recorder.onstop = () => {
    clearInterval(timer);
    stream.getTracks().forEach(track => track.stop());
    const type = recorder.mimeType || 'audio/webm';
    voice = new File(chunks, `voice.${/mp4/.test(type) ? 'm4a' : /ogg/.test(type) ? 'ogg' : 'webm'}`, { type });
    recorder = null;
    clearPick('secret');
    setAudio($('voice-play'), voice);
    showRecorder();
    showMeter();
  };
  recorder.start();
  tick();
  $('voice-play').hidden = true;
  showRecorder();
}

/* ---------- Events ---------- */
for (const [id, work] of [['hide', () => hide(false)], ['extract', reveal]]) {
  $(id + '-form').addEventListener('submit', e => { e.preventDefault(); work(); });
}
$('append').addEventListener('click', () => hide(true));
$('record').addEventListener('click', toggleRecording);
$('save').addEventListener('click', () => download(output));
$('share').addEventListener('click', () => navigator.share({ files: [output] }).catch(() => {}));
$('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('found').value);
    $('copy').textContent = t('copied');
    setTimeout(() => { $('copy').textContent = t('copy'); }, 1500);
  } catch {
    $('found').select();
  }
});
$('close').addEventListener('click', () => $('status').close());
$('status').addEventListener('cancel', e => { if ($('status').classList.contains('busy')) e.preventDefault(); });
$('status').addEventListener('close', () => { $('play').pause(); $('watch').pause(); });

$('lang').addEventListener('click', () => {
  lang = lang === 'ar' ? 'en' : 'ar';
  localStorage.setItem('lang', lang);
  render();
});

const tabs = [...all('[role=tab]')];
for (const tab of tabs) {
  tab.addEventListener('click', () => {
    for (const other of tabs) {
      const on = other === tab;
      other.setAttribute('aria-selected', on);
      other.tabIndex = on ? 0 : -1;
      $(other.getAttribute('aria-controls')).hidden = !on;
    }
    scrollTo(0, 0);
  });
  tab.addEventListener('keydown', e => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    const next = tabs[(tabs.indexOf(tab) + (lang === 'ar' ? -step : step) + tabs.length) % tabs.length];
    next.click();
    next.focus();
  });
}

// A new choice needs a new file, so the old one is let go.
for (const [name, input] of [['place', 'cover'], ['kind', 'secret'], ['from', 'source']]) {
  for (const radio of all(`[name=${name}]`)) radio.addEventListener('change', () => {
    showChoices();
    if (input) clearPick(input);
  });
}
for (const radio of all('[name=send]')) radio.addEventListener('change', showMeter);
$('text').addEventListener('input', showMeter);
$('pw').addEventListener('input', showStrength);
for (const box of all('.show-pw')) box.addEventListener('change', () => {
  for (const input of box.form.querySelectorAll('input[autocomplete]')) input.type = box.checked ? 'text' : 'password';
});
$('suggest').addEventListener('click', () => {
  $('pw').value = $('pw2').value = suggestPassword();
  const box = $('hide').querySelector('.show-pw');
  box.checked = true;
  box.dispatchEvent(new Event('change'));
  showStrength();
});
for (const drop of all('.drop')) {
  drop.addEventListener('change', () => { showPicked(drop); showThumb(drop); showMeter(); });
  drop.addEventListener('dragover', () => drop.classList.add('over'));
  for (const type of ['dragleave', 'drop']) drop.addEventListener(type, () => drop.classList.remove('over'));
}
$('cover').addEventListener('change', async () => {
  const [file] = $('cover').files;
  coverSize = null;
  showMeter();
  if (!file || !usesPixels(file)) return;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap || $('cover').files[0] !== file) return;
  coverSize = { width: bitmap.width, height: bitmap.height };
  bitmap.close();
  showMeter();
});
$('secret').addEventListener('change', () => {
  if (!$('secret').files.length) return;
  voice = null;
  $('voice-play').hidden = true;
  $('clock').textContent = '';
  showRecorder();
});

const isApple = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let installPrompt = null; // Chrome and Edge offer one; elsewhere the button explains the steps
$('install').hidden = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; });
addEventListener('appinstalled', () => { $('install').hidden = true; });
$('install').addEventListener('click', () => {
  if (installPrompt) {
    installPrompt.prompt();
    installPrompt = null; // it can be shown only once
    return;
  }
  const device = isApple ? 'Apple' : /Android/.test(navigator.userAgent) ? 'Android' : /Mac/.test(navigator.userAgent) ? 'Mac' : 'Desktop';
  $('install-steps').textContent = t('install' + device);
  $('install-help').showModal();
});
$('install-close').addEventListener('click', () => $('install-help').close());

render();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
