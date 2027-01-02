import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { ESPLoader, Transport } from 'https://cdn.jsdelivr.net/npm/esptool-js@0.7.1/bundle.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const sb = createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = id => document.getElementById(id);
const out = t => { $('log').textContent += t; $('log').scrollTop = 1e9; };
const log = t => out(`${new Date().toLocaleTimeString()} ${t}\n`);
const say = t => { $('msg').textContent = t; $('loginMsg').textContent = t; if (t) toast(t); };
function toast(msg) {
  const t = el('div', msg, { className: 'toast' });
  $('toastBox').append(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 2600);
}
function confetti() {
  const bits = ['🎉', '✨', '🟢', '⚡', '🔧'];
  for (let i = 0; i < 24; i++) {
    const s = el('span', bits[i % bits.length], { className: 'confetti' });
    s.style.left = Math.random() * 100 + 'vw';
    s.style.animationDelay = Math.random() * .4 + 's';
    s.style.fontSize = (14 + Math.random() * 14) + 'px';
    document.body.append(s);
    setTimeout(() => s.remove(), 2200);
  }
}

function el(tag, text, props) {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  return Object.assign(e, props);
}
function row(item, sub, actions) {
  const r = el('article', '', { className: 'item' });
  if (item.image_url) r.append(el('img', '', { src: item.image_url, alt: item.name }));
  const d = el('div');
  d.append(el('h3', item.name), el('span', sub));
  r.append(d, ...actions);
  return r;
}

let current, site, shopData = [], fCache = [], sCache = [], custom = false, port, reader, monitoring, busy = false;
function choose(x) {
  current = x;
  $('fwName').textContent = x ? `${x.name} ${x.version || ''}` : 'Wala pang firmware.';
  $('fwInfo').textContent = x?.size ? `${(x.size / 1048576).toFixed(2)} MB (${x.size.toLocaleString()} B)` : '';
  $('sha').textContent = x?.sha256 || '—';
  $('parts').textContent = [x?.boot_url && `+ Bootloader @ 0x${x.boot_address.toString(16)}`, x?.part_url && `+ Partition @ 0x${x.part_address.toString(16)}`].filter(Boolean).join(' · ');
  for (const b of $('fwBtns').children) b.classList.toggle('on', !custom && b.dataset.id === String(x?.id));
  if (!custom) $('addr').value = '0x' + (x?.address || 0).toString(16);
  $('wiringTitle').textContent = x ? `${x.label || x.name} Wiring` : 'Wiring';
  const w = x?.wiring_url || site?.wiring_url;
  $('wiring').hidden = !w; if (w) $('wiring').src = w;
  $('linksTitle').textContent = x?.group_name ? `🛒 ${x.group_name} Links` : '🛒 Shop Links';
  $('notesBox').hidden = !x?.notes; $('notesTitle').textContent = x ? `${x.label || x.name} Notes` : 'Notes'; $('notesText').textContent = x?.notes || '';
  renderShop(x?.group_name);
}
function renderShop(onlyGroup) {
  const groups = [...new Map(shopData.map(x => [x.group_name, x.group_name])).keys()];
  const show = onlyGroup && groups.includes(onlyGroup) ? [onlyGroup] : groups;
  $('shopList').replaceChildren(...show.flatMap(g => [
    ...(show.length > 1 ? [el('h3', g)] : []),
    ...shopData.filter(x => x.group_name === g).map(x => {
      const r = row(x, '', []);
      r.querySelector('span').replaceWith(el('a', x.url, { href: /^https?:/i.test(x.url) ? x.url : '#', target: '_blank', rel: 'noopener' }));
      return r;
    })
  ]));
  if (!show.flatMap(g => shopData.filter(x => x.group_name === g)).length) $('shopList').textContent = 'Wala pang links.';
  $('groups').replaceChildren(...groups.map(g => el('option', '', { value: g })));
}
$('openLinks').onclick = () => $('linksDialog').showModal();
$('closeLinks').onclick = () => $('linksDialog').close();
async function load() {
 try {
  const [f, s, siteRes, p] = await Promise.all([sb.from('firmware').select('*').order('id', { ascending: false }),
    sb.from('shop_links').select('*').order('id'), sb.from('site').select('*').single(),
    sb.from('pcb_listings').select('*').order('id', { ascending: false })]);
  if (f.error || s.error) return log('Hindi ma-load. I-check ang config.js at SQL.');
  if (!p.error) {
    $('pcbList').replaceChildren(...p.data.map(x => {
      const r = row(x, [x.price, x.description].filter(Boolean).join(' · '),
        [el('a', x.sold ? 'Sold' : 'Bumili / Tingnan', { href: /^https?:/i.test(x.link) ? x.link : '#', target: '_blank', rel: 'noopener' })]);
      if (x.sold) r.style.opacity = '.55';
      return r;
    }));
    if (!p.data.length) $('pcbList').textContent = 'Wala pang PCB listing.';
    adminList('pcbAdmin', 'pcb_listings', 'pcbForm', p.data);
  }
  site = siteRes.data || {};
  applyDesign(site);
  applyProjectYellow(site);
  shopData = s.data; fCache = f.data; sCache = s.data;
  const hideAll = site.design?.hideAllFirmware;
  const pub = hideAll ? [] : f.data.filter(x => x.published !== false);
  $('fwBtns').replaceChildren(...pub.map(x => {
    const b = el('button', x.label || `${x.chip} · ${x.name}`, { onclick: () => { setMode(false); choose(x); } });
    b.dataset.id = x.id; return b;
  }));
  choose(pub.find(x => x.id === current?.id) || pub[0]);
  if (hideAll) $('fwName').textContent = 'Pansamantalang naka-off ang mga firmware.';
  $('fwList').replaceChildren(...pub.map(x => row(x, `${x.chip} ${x.description || ''}`,
    [el('button', 'Select', { onclick: () => { setMode(false); choose(x); tab('flasher'); } }),
      el('a', 'Download', { href: x.file_url + '?download' })])));
  adminList('fwAdmin', 'firmware', 'fwForm', f.data);
  adminList('shopAdmin', 'shop_links', 'shopForm', s.data);
 } catch (e) { log('Error: ' + e.message); }
}

function tab(name) {
  for (const b of document.querySelectorAll('[data-tab]')) b.classList.toggle('on', b.dataset.tab === name);
  for (const id of ['flasher', 'vault', 'guide', 'pcb', 'yellow', 'studio']) $(id).hidden = id !== name;
  $(name).querySelectorAll('.card').forEach(c => { c.style.animation = 'none'; void c.offsetHeight; c.style.animation = ''; });
}
document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => tab(b.dataset.tab));
function setMode(c) {
  custom = c; $('custom').hidden = !c; $('adminBox').hidden = c; $('addr').readOnly = !c;
  $('mCustom').classList.toggle('on', c); choose(current);
}
$('mCustom').onclick = () => setMode(true);

async function pick() {
  if (!navigator.serial) throw new Error('Walang Web Serial sa browser na ito. Gumamit ng Chrome o Edge sa computer.');
  port = await navigator.serial.requestPort(); $('portState').textContent = 'COM port selected';
}
$('pick').onclick = async () => { try { await stopMonitor(); await pick(); } catch (e) { log(e.message); } };

async function stopMonitor() { await reader?.cancel(); await monitoring; }
async function readLoop() {
  const dec = new TextDecoder();
  try { for (;;) { const { value, done } = await reader.read(); if (done) break; out(dec.decode(value, { stream: true })); } }
  catch (e) { log(e.message); }
  finally { reader.releaseLock(); reader = null; await port.close().catch(() => {}); $('mon').classList.remove('on'); }
}
$('mon').onclick = async () => {
  if (busy) return;
  if (reader) return stopMonitor();
  try {
    if (!port) await pick();
    await port.open({ baudRate: 115200 });
    reader = port.readable.getReader(); $('mon').classList.add('on'); monitoring = readLoop();
  } catch (e) { log(e.message); }
};
$('send').onsubmit = async e => {
  e.preventDefault();
  if (!reader) return log('Buksan muna ang UART Monitor.');
  const w = port.writable.getWriter();
  await w.write(new TextEncoder().encode($('cmd').value + '\r\n')); w.releaseLock(); $('cmd').value = '';
};
$('copy').onclick = () => navigator.clipboard.writeText($('log').textContent);
$('copySha').onclick = () => { if ($('sha').textContent !== '—') { navigator.clipboard.writeText($('sha').textContent); toast('Na-copy ang SHA-256'); } };
$('clear').onclick = () => $('log').textContent = '';

$('go').onclick = async () => {
  if (busy) return;
  if (!custom && current?.platform === 'ameba') {
    log('Ito ay Ameba/BW16 (RTL8720) firmware. Ibang protocol ang ginagamit nito, hindi esptool, kaya hindi ito dapat i-flash dito para hindi mag-bootloop.');
    log('Buksan ang opisyal na Realtek Ameba Web Flash Tool, i-download muna ang .bin gamit ang Download button sa Firmware Vault, tapos i-upload doon.');
    window.open('https://aiot.realmcu.com/en/resource/web_flash_tool.html', '_blank', 'noopener');
    return record(false, 'Ameba/BW16: idinirekta sa opisyal na tool');
  }
  busy = true; $('go').disabled = true; $('bar').value = 0; $('pct').textContent = '0%';
  let transport;
  try {
    const file = $('custom').files[0], address = Number($('addr').value), fw = current;
    if (custom ? !file : !fw) throw new Error('Pumili muna ng firmware.');
    if (!Number.isInteger(address) || address < 0) throw new Error('Mali ang flash address.');
    const chip = custom ? 'ESP32-C5' : fw.chip;
    await stopMonitor();
    if (!port) await pick();
    transport = new Transport(port, true);
    const loader = new ESPLoader({ transport, baudrate: 115200, terminal: { clean() {}, writeLine: log, write() {} } });
    await loader.main();
    if (loader.chip.CHIP_NAME !== chip) throw new Error(`Para sa ${chip} ito, pero ${loader.chip.CHIP_NAME} ang nakasaksak.`);
    const list = custom ? [[file, address]] : [[fw.boot_url, fw.boot_address], [fw.part_url, fw.part_address], [fw.file_url, address]].filter(p => p[0]);
    const fileArray = [];
    for (let [src, at] of list) {
      if (typeof src === 'string') {
        const res = await fetch(src);
        if (!res.ok) throw new Error('Hindi ma-download ang firmware.');
        src = await res.blob();
      }
      fileArray.push({ data: new Uint8Array(await src.arrayBuffer()), address: at });
    }
    fileArray.sort((a, b) => a.address - b.address);
    if (fileArray.some((p, i) => i && fileArray[i - 1].address + fileArray[i - 1].data.length > p.address))
      throw new Error('Nagpapatong ang mga file. I-check ang address (app: 0x10000).');
    await loader.writeFlash({ fileArray, flashSize: 'keep', flashMode: 'keep', flashFreq: 'keep',
      eraseAll: $('erase').checked, compress: true,
      reportProgress: (i, done, total) => { const n = (i + done / total) / fileArray.length * 100; $('bar').value = n; $('pct').textContent = Math.round(n) + '%'; } });
    await loader.after();
    log('Tapos na!'); record(true, 'Success'); confetti(); toast('✅ Tapos na ang pag-flash!');
  } catch (e) { log('Error: ' + e.message); record(false, e.message); }
  finally { await transport?.disconnect().catch(() => {}); busy = false; $('go').disabled = false; }
};

const fileName = u => u ? decodeURIComponent(u.split('/').pop()).replace(/^\d+-/, '') : 'wala';
const savedFiles = x => `App: ${fileName(x.file_url)}\nBootloader: ${fileName(x.boot_url)}\nPartition: ${fileName(x.part_url)}`;
function adminList(box, table, formId, items) {
  $(box).replaceChildren(...items.map(x => row(x, table === 'firmware' ? savedFiles(x).replaceAll('\n', ' · ') : '', [
    el('button', 'Edit', { type: 'button', onclick: () => {
      const f = $(formId); f.reset();
      for (const k of ['id', 'name', 'chip', 'version', 'description', 'url', 'address', 'image_url', 'label', 'boot_address', 'part_address', 'group_name', 'wiring_url', 'notes', 'platform', 'price', 'link', 'sold'])
        if (f.elements[k]) { if (f.elements[k].type === 'checkbox') f.elements[k].checked = x[k] !== false; else f.elements[k].value = k.endsWith('address') ? '0x' + x[k].toString(16) : x[k] ?? ''; }
      if (table === 'firmware') $('saved').textContent = 'Naka-save na files (pumili lang kung papalitan):\n' + savedFiles(x);
      f.scrollIntoView();
    } }),
el('button', 'Duplicate', { type: 'button', onclick: async () => {
      const copy = { ...x }; delete copy.id;
      if ('name' in copy) copy.name += ' (copy)';
      const { error } = await sb.from(table).insert(copy);
      say(error ? error.message : 'Duplicated'); load();
    } }),
    el('button', 'Delete', { type: 'button', onclick: async event => {
      const b = event.target;
      if (b.textContent === 'Delete') return b.textContent = 'Sure? Delete';
      const { error } = await sb.from(table).delete().eq('id', x.id);
      say(error ? error.message : 'Deleted'); load();
    } })
  ])));
}

async function upload(file) {
  const path = `${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`;
  const { error } = await sb.storage.from('files').upload(path, file);
  if (error) throw error;
  return sb.storage.from('files').getPublicUrl(path).data.publicUrl;
}

function saver(formId, table) {
  $(formId).onsubmit = async e => {
    e.preventDefault();
    const form = e.target, v = Object.fromEntries(new FormData(form));
    const { id, file, image, wiring } = v;
    delete v.id; delete v.file; delete v.image; delete v.wiring; v.image_url ||= null;
    if (table === 'firmware') v.published = form.elements.published.checked;
    if (table === 'pcb_listings') v.sold = form.elements.sold.checked;
    try {
      say('Saving…');
      if ('address' in v) {
        v.address = Number(v.address);
        if (!Number.isInteger(v.address) || v.address < 0) throw new Error('Mali ang flash address.');
        if (!id && !file.size) throw new Error('Maglagay ng .bin file.');
      }
      for (const p of ['boot', 'part']) {
        const part = v[p], drop = v[p + '_remove'];
        delete v[p]; delete v[p + '_remove'];
        if (p + '_address' in v) {
          v[p + '_address'] = Number(v[p + '_address']);
          if (!Number.isInteger(v[p + '_address']) || v[p + '_address'] < 0) throw new Error('Mali ang address.');
        }
        if (part?.size) v[p + '_url'] = await upload(part);
        else if (drop) v[p + '_url'] = null;
      }
      if (file?.size) {
        const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
        v.sha256 = [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('');
        v.size = file.size;
        v.file_url = await upload(file);
      }
      if (image?.size) v.image_url = await upload(image);
      if (table === 'firmware') {
        if (wiring?.size) v.wiring_url = await upload(wiring);
        else v.wiring_url ||= null;
        v.group_name ||= null;
      }
      const { error } = id ? await sb.from(table).update(v).eq('id', id) : await sb.from(table).insert(v);
      if (error) throw error;
      form.reset(); form.elements.id.value = ''; say('Saved'); load();
    } catch (err) { say(err.message); }
  };
  $(formId).onreset = () => { $(formId).elements.id.value = ''; if (table === 'firmware') $('saved').textContent = ''; };
}
saver('fwForm', 'firmware');
saver('shopForm', 'shop_links');
saver('pcbForm', 'pcb_listings');

const base = { title: 'Ufbaehs Project', headline: 'BLACK PACKET', subtitle: 'Single Merged Binary Web Serial Flasher for ESP32-C5',
  notice: '', disclaimer: $('disclaimer').textContent, green: '#05c27c', bg: '#000000', card: '#0f172a', mode: 'admin', wiringOn: true, shopOn: true, consoleOn: true };
const guideBase = { guideTitle1: $('guideTitle1').textContent, guideSteps: $('guideSteps').textContent.trim(),
  guideTitle2: $('guideTitle2').textContent, guideTrouble: $('guideTrouble').textContent.trim(), hideAllFirmware: false };

// --- Project Yellow page ---
const pyBase = { pyTitle: $('pyTitle').textContent, pyVideo: '', pyStepsTitle: $('pyStepsTitle').textContent, pySteps: '' };
function youtubeEmbed(url) {
  const m = (url || '').match(/(?:youtu\.be\/|v=|embed\/)([\w-]{11})/);
  return m ? `https://www.youtube.com/embed/${m[1]}` : '';
}
function applyProjectYellow(site) {
  const y = { ...pyBase, ...site.design?.py };
  $('pyTitle').textContent = y.pyTitle; $('pyStepsTitle').textContent = y.pyStepsTitle; $('pySteps').textContent = y.pySteps;
  const src = youtubeEmbed(y.pyVideo);
  $('pyVideoBox').hidden = !src; $('pyVideo').src = src || '';
  const yf = $('yellowForm').elements;
  yf.pyTitle.value = y.pyTitle; yf.pyVideo.value = y.pyVideo; yf.pyStepsTitle.value = y.pyStepsTitle; yf.pySteps.value = y.pySteps;
}

// --- Master: lahat ng ibang text sa site (nav, buttons, pin labels, atbp.) ---
const textFields = [
  ['navFlasher', '[data-tab="flasher"]', 'text', 'Tab: Flasher'],
  ['navVault', '[data-tab="vault"]', 'text', 'Tab: Firmware Vault'],
  ['navGuide', '[data-tab="guide"]', 'text', 'Tab: Guide'],
  ['shareBtn', '#share', 'text', 'Button: Share link'],
  ['saveLogBtn', '#saveLog', 'text', 'Button: Download console log'],
  ['customBtn', '#mCustom', 'text', 'Button: Custom Merge .BIN'],
  ['comDefault', '#portState', 'text', 'Default: No COM port connected'],
  ['pickBtn', '#pick', 'text', 'Button: Select COM Port'],
  ['fwHeading', '#fwHeading', 'text', 'Heading: Firmware (.bin)'],
  ['eraseLabel', '#eraseLabelText', 'text', 'Label: Erase full SPI flash'],
  ['goBtn', '#go', 'text', 'Button: Flash Single .BIN'],
  ['flashStateLabel', '#flashStateLabel', 'text', 'Label: Flash State:'],
  ['monBtn', '#mon', 'text', 'Button: UART Monitor'],
  ['copyBtn', '#copy', 'text', 'Button: Copy (console)'],
  ['clearBtn', '#clear', 'text', 'Button: Clear (console)'],
  ['cmdPlaceholder', '#cmd', 'placeholder', 'Placeholder: UART command box'],
  ['sendBtn', '#sendBtn', 'text', 'Button: Send (UART)'],
  ['shopLinksBtn', '#openLinks', 'text', 'Button: Shop Links'],
  ['pinT1', '#pinT1', 'text', 'Wiring pin 1 title'], ['pinD1', '#pinD1', 'text', 'Wiring pin 1 desc'],
  ['pinT2', '#pinT2', 'text', 'Wiring pin 2 title'], ['pinD2', '#pinD2', 'text', 'Wiring pin 2 desc'],
  ['pinT3', '#pinT3', 'text', 'Wiring pin 3 title'], ['pinD3', '#pinD3', 'text', 'Wiring pin 3 desc'],
  ['pinT4', '#pinT4', 'text', 'Wiring pin 4 title'], ['pinD4', '#pinD4', 'text', 'Wiring pin 4 desc'],
  ['disclaimerTitle', '#disclaimerTitle', 'text', 'Heading: DISCLAIMER'],
  ['devCreditText', '#devCredit', 'text', 'Dev credit (Guide page)'],
];
const textsBase = {};
for (const [key, sel, prop] of textFields) { const n = document.querySelector(sel); textsBase[key] = prop === 'placeholder' ? n.placeholder : n.textContent; }

// --- EN / FIL language switch ---
// Ito ang English na bersyon ng mga DEFAULT na text lang (hindi kasama ang sarili mong custom text
// na na-save mo na sa Master text editor — mananatili iyon sa wika na in-type mo).
const i18nEN = {
  navFlasher: 'Flasher', navVault: 'Firmware Vault', navGuide: 'Guide', shareBtn: 'Share link',
  saveLogBtn: 'Download console log', customBtn: 'Custom Merge .BIN', comDefault: 'No COM port connected',
  pickBtn: 'Select COM Port', fwHeading: 'Firmware (.bin)', eraseLabel: 'Erase full SPI flash before writing',
  goBtn: 'Flash Single .BIN (Connect COM & Auto-Flash)', flashStateLabel: 'Flash State:', monBtn: 'UART Monitor',
  copyBtn: 'Copy', clearBtn: 'Clear', cmdPlaceholder: 'Start UART Monitor to send commands', sendBtn: 'Send',
  shopLinksBtn: '🛒 Shop Links', pinT1: 'USB D+ / D-', pinD1: 'Serial ROM download', pinT2: 'GPIO28 (BOOT)',
  pinD2: 'LOW for UART download', pinT3: 'EN (CHIP_PU)', pinD3: 'Reset via RTS', pinT4: '3V3 / GND',
  pinD4: 'Common ground, 3.3V logic', disclaimerTitle: 'DISCLAIMER', devCreditText: '👨‍💻 Web Designer: CLTX4',
};
const i18nGuideEN = {
  guideTitle1: 'How to flash', guideTitle2: "Can't connect?",
  guideSteps: '1. Use Chrome or Edge on a computer.\n2. Plug in the board with a USB data cable.\n3. Click Select COM Port.\n4. Click Flash and wait until 100%.',
  guideTrouble: 'Hold BOOT, press and release RESET, release BOOT, then try again. Also close other apps using the COM port.',
};
const disclaimerEN = 'This device is designed for educational purposes, cybersecurity research, and authorized penetration testing only.';
const disclaimerFIL = base.disclaimer;
let lang = localStorage.getItem('lang') === 'en' ? 'en' : 'fil';
$('langEN').classList.toggle('on', lang === 'en'); $('langFIL').classList.toggle('on', lang === 'fil');
base.disclaimer = lang === 'en' ? disclaimerEN : disclaimerFIL;
function curTextsBase() { return lang === 'en' ? { ...textsBase, ...i18nEN } : textsBase; }
function curGuideBase() { return lang === 'en' ? { ...guideBase, ...i18nGuideEN } : guideBase; }
function setLang(l) {
  lang = l; localStorage.setItem('lang', l);
  base.disclaimer = l === 'en' ? disclaimerEN : disclaimerFIL;
  $('langEN').classList.toggle('on', l === 'en'); $('langFIL').classList.toggle('on', l === 'fil');
  if (site) applyDesign(site);
}
$('langEN').onclick = () => setLang('en');
$('langFIL').onclick = () => setLang('fil');

function applyTexts(texts) {
  const t = { ...curTextsBase(), ...texts };
  for (const [key, sel, prop] of textFields) {
    const n = document.querySelector(sel);
    if (prop === 'placeholder') n.placeholder = t[key]; else n.textContent = t[key];
  }
}
function buildTextsForm() {
  $('textsGrid').replaceChildren(...textFields.map(([key, , , label]) => {
    const l = el('label', label);
    l.append(el('input', '', { name: key }));
    return l;
  }));
}
buildTextsForm();
let started = false;
function applyDesign(site) {
  const d = { ...base, ...site.design };
  const g = { ...curGuideBase(), ...site.design };
  for (const [id, k] of [['guideTitle1', 'guideTitle1'], ['guideSteps', 'guideSteps'], ['guideTitle2', 'guideTitle2'], ['guideTrouble', 'guideTrouble']]) $(id).textContent = g[k];
  const mf = $('masterForm').elements;
  for (const k of ['guideTitle1', 'guideSteps', 'guideTitle2', 'guideTrouble']) mf[k].value = g[k];
  $('hideAllForm').elements.hideAllFirmware.checked = g.hideAllFirmware;
  applyTexts(site.design?.texts);
  const tf = $('textsForm').elements;
  const t = { ...curTextsBase(), ...site.design?.texts };
  for (const [key] of textFields) tf[key].value = t[key];
  for (const [id, k] of [['siteName', 'title'], ['headline', 'headline'], ['subtitle', 'subtitle'], ['notice', 'notice'], ['disclaimer', 'disclaimer']]) $(id).textContent = d[k];
  $('headline').setAttribute('aria-label', d.headline);
  $('headline').replaceChildren(...[...d.headline].map((c, i) => el('span', c, { ariaHidden: 'true', style: `animation-delay:${i * 0.09}s` })));
  document.title = d.title; $('notice').hidden = !d.notice;
  for (const k of ['green', 'bg', 'card']) document.documentElement.style.setProperty('--' + k, d[k]);
  document.body.style.background = d.bg;
  $('wiringBox').hidden = !d.wiringOn; $('openLinks').hidden = !d.shopOn; $('consoleBox').hidden = !d.consoleOn;
  for (const id of ['logo', 'wiring']) { const u = site[id + '_url']; $(id).hidden = !u; if (u) $(id).src = u; }
  const f = $('siteForm').elements;
  for (const k in base) f[k].type === 'checkbox' ? f[k].checked = d[k] : f[k].value = d[k];
  f.logo_url.value = site.logo_url || ''; f.wiring_url.value = site.wiring_url || '';
  if (!started) { started = true; if (d.mode === 'custom') setMode(true); }
}
const record = (ok, message) => sb.from('flash_logs').insert({ ok, message: message.slice(0, 290), name: (custom ? 'Custom .bin' : current?.name || '').slice(0, 190) }).then(() => {});
async function saveSite(v) {
  const { error } = await sb.from('site').update(v).eq('id', 1);
  say(error ? error.message : 'Saved'); load();
}
$('siteForm').onsubmit = async e => {
  e.preventDefault();
  const f = e.target.elements;
  try {
    const design = {};
    for (const k in base) design[k] = f[k].type === 'checkbox' ? f[k].checked : f[k].value;
    const v = { design };
    for (const n of ['logo', 'wiring']) {
      const file = f[n + 'File'].files[0];
      v[n + '_url'] = file ? await upload(file) : f[n + '_url'].value || null;
      f[n + 'File'].value = '';
    }
    await saveSite(v);
  } catch (err) { say(err.message); }
};
$('defaults').onclick = () => saveSite({ design: {} });
$('masterForm').onsubmit = async e => {
  e.preventDefault();
  const f = e.target.elements;
  const design = { ...(site.design || {}) };
  for (const k of ['guideTitle1', 'guideSteps', 'guideTitle2', 'guideTrouble']) design[k] = f[k].value;
  await saveSite({ design });
};
$('textsForm').onsubmit = async e => {
  e.preventDefault();
  const texts = {};
  for (const [key] of textFields) texts[key] = e.target.elements[key].value;
  await saveSite({ design: { ...(site.design || {}), texts } });
};
$('yellowForm').onsubmit = async e => {
  e.preventDefault();
  const f = e.target.elements;
  const py = { pyTitle: f.pyTitle.value, pyVideo: f.pyVideo.value, pyStepsTitle: f.pyStepsTitle.value, pySteps: f.pySteps.value };
  await saveSite({ design: { ...(site.design || {}), py } });
};
$('hideAllForm').onsubmit = async e => {
  e.preventDefault();
  const design = { ...(site.design || {}), hideAllFirmware: e.target.elements.hideAllFirmware.checked };
  await saveSite({ design });
};

const bucket = () => sb.storage.from('files');
async function loadFiles() {
  const { data, error } = await bucket().list('saved');
  if (error) return say(error.message);
  $('fileList').replaceChildren(...data.map(x => {
    const path = 'saved/' + x.name, url = bucket().getPublicUrl(path).data.publicUrl;
    return row({ name: x.name }, '', [el('button', 'Copy link', { onclick: () => navigator.clipboard.writeText(url) }),
      el('button', 'Delete', { onclick: async e => {
        if (e.target.textContent === 'Delete') return e.target.textContent = 'Sure? Delete';
        await bucket().remove([path]); loadFiles();
      } })]);
  }));
}
$('fileForm').onsubmit = async e => {
  e.preventDefault();
  const file = e.target.elements.file.files[0];
  const { error } = await bucket().upload(`saved/${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`, file);
  say(error ? error.message : 'Uploaded'); e.target.reset(); loadFiles();
};
async function loadLogs() {
  const { data, error } = await sb.from('flash_logs').select('*').order('id', { ascending: false }).limit(50);
  if (error) return say(error.message);
  $('logList').replaceChildren(...data.map(x => row({ name: `${x.ok ? '✅' : '❌'} ${x.name}` }, `${new Date(x.created_at).toLocaleString()} · ${x.message}`, [])));
}
document.querySelectorAll('[data-sub]').forEach(b => b.onclick = () => {
  for (const x of document.querySelectorAll('[data-sub]')) x.classList.toggle('on', x === b);
  for (const p of document.querySelectorAll('[data-pane]')) p.hidden = p.dataset.pane !== b.dataset.sub;
  if (b.dataset.sub === 'files') loadFiles();
  if (b.dataset.sub === 'logs') loadLogs();
  if (b.dataset.sub === 'dash') loadDash();
});
async function loadDash() {
  const [a, b] = await Promise.all([
    sb.from('flash_logs').select('*', { count: 'exact', head: true }),
    sb.from('flash_logs').select('*', { count: 'exact', head: true }).eq('ok', true)
  ]);
  const stats = [['Firmware', fCache.length], ['Published', fCache.filter(x => x.published !== false).length],
    ['Shop links', sCache.length], ['Flash attempts', a.count || 0], ['Successful flashes', b.count || 0],
    ['Visitors', $('visits').textContent]];
  $('statsGrid').replaceChildren(...stats.map(([label, val]) => {
    const d = el('div', '', { className: 'item' });
    d.append(el('small', label), el('h3', String(val)));
    return d;
  }));
}
$('search').oninput = e => { for (const r of $('fwList').children) r.hidden = !r.textContent.toLowerCase().includes(e.target.value.toLowerCase()); };

let myRole = 'admin';
async function isAdmin() {
  const { data } = await sb.from('admins').select('role');
  myRole = data?.[0]?.role || 'admin';
  return !!data?.length;
}
function openStudio() {
  $('studioTab').hidden = false; $('masterTabBtn').hidden = myRole !== 'master';
  $('admin').close(); tab('studio');
}
async function tryAdminAccess() {
  if (await isAdmin()) openStudio(); else if (!$('admin').open) $('admin').showModal();
}
addEventListener('keydown', e => {
  if (!e.shiftKey || e.key !== 'F9') return;
  e.preventDefault();
  tryAdminAccess();
});
$('bolt').onclick = tryAdminAccess;
$('close').onclick = () => $('admin').close();
const toEmail = u => u.includes('@') ? u : u.trim().toLowerCase() + '@example.com';
$('login').onsubmit = async e => {
  e.preventDefault();
  const { user, password } = Object.fromEntries(new FormData(e.target));
  const { error } = await sb.auth.signInWithPassword({ email: toEmail(user), password });
  if (error) return say(error.message);
  e.target.reset(); say('');
  if (await isAdmin()) openStudio(); else say('Hindi admin ang account na ito. I-run ang v3.sql.');
};
$('logout').onclick = async () => { await sb.auth.signOut(); $('studioTab').hidden = true; $('masterTabBtn').hidden = true; myRole = 'admin'; tab('flasher'); };
$('passForm').onsubmit = async e => {
  e.preventDefault();
  const { current: old, user, password, confirm } = Object.fromEntries(new FormData(e.target));
  if (password !== confirm) return say('Hindi magkapareho ang bagong password.');
  const { data } = await sb.auth.getUser();
  let { error } = await sb.auth.signInWithPassword({ email: data.user.email, password: old });
  if (!error && password) ({ error } = await sb.auth.updateUser({ password }));
  if (!error && user) ({ error } = await sb.rpc('rename_admin', { new_user: user }));
  say(error ? error.message : 'Saved'); if (!error) e.target.reset();
};
$('support').textContent = navigator.serial ? '🟢 Supported ang browser' : '🔴 Walang Web Serial: gumamit ng Chrome o Edge';
$('share').onclick = async () => {
  try {
    if (navigator.share) await navigator.share({ title: document.title, url: location.href });
    else { await navigator.clipboard.writeText(location.href); $('share').textContent = 'Copied!'; }
  } catch {}
};
$('saveLog').onclick = () => el('a', '', { href: URL.createObjectURL(new Blob([$('log').textContent])), download: 'flash-log.txt' }).click();
log('Web Serial ready @ 115200 baud.');
load();
sb.rpc('visit').then(({ data }) => { if (data) $('visits').textContent = data.toLocaleString(); });

// --- image lightbox: click any picture to zoom ---
document.addEventListener('click', e => {
  const img = e.target.closest('.item img, #wiring, #logo');
  if (!img || !img.src || img.hidden) return;
  $('lightboxImg').src = img.src;
  $('lightbox').showModal();
});
$('lightbox').onclick = () => $('lightbox').close();
