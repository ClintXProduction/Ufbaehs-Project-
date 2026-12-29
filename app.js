import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { ESPLoader, Transport } from 'https://cdn.jsdelivr.net/npm/esptool-js@0.5.7/bundle.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const sb = createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = id => document.getElementById(id);
const out = t => { $('log').textContent += t; $('log').scrollTop = 1e9; };
const log = t => out(`${new Date().toLocaleTimeString()} ${t}\n`);
const say = t => $('msg').textContent = t;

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

let current, custom = false, port, reader, monitoring, busy = false;
function choose(x) {
  current = x;
  $('fwName').textContent = x ? `${x.name} ${x.version || ''}` : 'Wala pang firmware.';
  $('fwInfo').textContent = x?.size ? `${(x.size / 1048576).toFixed(2)} MB (${x.size.toLocaleString()} B)` : '';
  $('sha').textContent = x?.sha256 || '—';
  if (!custom) $('addr').value = '0x' + (x?.address || 0).toString(16);
}
async function load() {
  const [f, s, site] = await Promise.all([sb.from('firmware').select('*').order('id', { ascending: false }),
    sb.from('shop_links').select('*').order('id'), sb.from('site').select('*').single()]);
  if (f.error || s.error) return log('Hindi ma-load. I-check ang config.js at SQL.');
  for (const [id, url] of [['logo', site.data?.logo_url], ['wiring', site.data?.wiring_url]])
    if (url) { $(id).src = url; $(id).hidden = false; }
  choose(f.data.find(x => x.id === current?.id) || f.data[0]);
  $('fwList').replaceChildren(...f.data.map(x => row(x, `${x.chip} ${x.description || ''}`,
    [el('button', 'Select', { onclick: () => { setMode(false); choose(x); tab('flasher'); } })])));
  $('shopList').replaceChildren(...s.data.map(x => row(x, '', [])).map((r, i) => {
    const url = s.data[i].url;
    r.querySelector('span').replaceWith(el('a', url, { href: /^https?:/i.test(url) ? url : '#', target: '_blank', rel: 'noopener' }));
    return r;
  }));
  adminList('fwAdmin', 'firmware', 'fwForm', f.data);
  adminList('shopAdmin', 'shop_links', 'shopForm', s.data);
}

function tab(name) {
  for (const b of document.querySelectorAll('[data-tab]')) b.classList.toggle('on', b.dataset.tab === name);
  for (const id of ['flasher', 'vault']) $(id).hidden = id !== name;
}
document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => tab(b.dataset.tab));
function setMode(c) {
  custom = c; $('custom').hidden = !c; $('adminBox').hidden = c; $('addr').readOnly = !c;
  $('mCustom').classList.toggle('on', c); $('mAdmin').classList.toggle('on', !c); choose(current);
}
$('mAdmin').onclick = () => setMode(false);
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
$('clear').onclick = () => $('log').textContent = '';

$('go').onclick = async () => {
  if (busy) return;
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
    let blob = file;
    if (!custom) {
      const res = await fetch(fw.file_url);
      if (!res.ok) throw new Error('Hindi ma-download ang firmware.');
      blob = await res.blob();
    }
    const data = loader.ui8ToBstr(new Uint8Array(await blob.arrayBuffer()));
    await loader.writeFlash({ fileArray: [{ data, address }], flashSize: 'keep', flashMode: 'keep', flashFreq: 'keep',
      eraseAll: $('erase').checked, compress: true,
      reportProgress: (i, done, total) => { $('bar').value = done / total * 100; $('pct').textContent = Math.round(done / total * 100) + '%'; } });
    await loader.after();
    log('Tapos na!');
  } catch (e) { log('Error: ' + e.message); }
  finally { await transport?.disconnect().catch(() => {}); busy = false; $('go').disabled = false; }
};

function adminList(box, table, formId, items) {
  $(box).replaceChildren(...items.map(x => row(x, '', [
    el('button', 'Edit', { type: 'button', onclick: () => {
      const f = $(formId); f.reset();
      for (const k of ['id', 'name', 'chip', 'version', 'description', 'url', 'address'])
        if (f.elements[k]) f.elements[k].value = k === 'address' ? '0x' + x[k].toString(16) : x[k] ?? '';
      f.scrollIntoView();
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
    const { id, file, image } = v;
    delete v.id; delete v.file; delete v.image;
    try {
      say('Saving…');
      if ('address' in v) {
        v.address = Number(v.address);
        if (!Number.isInteger(v.address) || v.address < 0) throw new Error('Mali ang flash address.');
        if (!id && !file.size) throw new Error('Maglagay ng .bin file.');
      }
      if (file?.size) {
        const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
        v.sha256 = [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('');
        v.size = file.size;
        v.file_url = await upload(file);
      }
      if (image?.size) v.image_url = await upload(image);
      const { error } = id ? await sb.from(table).update(v).eq('id', id) : await sb.from(table).insert(v);
      if (error) throw error;
      form.reset(); form.elements.id.value = ''; say('Saved'); load();
    } catch (err) { say(err.message); }
  };
  $(formId).onreset = () => $(formId).elements.id.value = '';
}
saver('fwForm', 'firmware');
saver('shopForm', 'shop_links');

async function refreshAuth() {
  const { data } = await sb.from('admins').select('user_id');
  const ok = !!data?.length;
  $('login').hidden = ok; $('panel').hidden = !ok;
  return ok;
}
// admins table: sariling row lang ang nababasa (tingnan setup.sql)
addEventListener('keydown', e => {
  if (e.shiftKey && e.key === 'F9') { e.preventDefault(); if (!$('admin').open) { $('admin').showModal(); refreshAuth(); } }
});
$('close').onclick = () => $('admin').close();
$('login').onsubmit = async e => {
  e.preventDefault();
  const { user, password } = Object.fromEntries(new FormData(e.target));
  // Ang username ay ginagawang email para sa Supabase Auth
  const email = user.includes('@') ? user : user.trim().toLowerCase() + '@example.com';
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) return say(error.message);
  e.target.reset();
  say(await refreshAuth() ? '' : 'Hindi admin ang account na ito.');
};
$('logout').onclick = async () => { await sb.auth.signOut(); refreshAuth(); };
$('passForm').onsubmit = async e => {
  e.preventDefault();
  const { error } = await sb.auth.updateUser({ password: e.target.elements.password.value });
  say(error ? error.message : 'Napalitan na ang password.'); e.target.reset();
};
$('siteForm').onsubmit = async e => {
  e.preventDefault();
  try {
    const v = {};
    for (const [k, file] of new FormData(e.target)) if (file.size) v[k] = await upload(file);
    if (!Object.keys(v).length) return say('Pumili ng picture.');
    const { error } = await sb.from('site').update(v).eq('id', 1);
    if (error) throw error;
    e.target.reset(); say('Saved'); load();
  } catch (err) { say(err.message); }
};
log('Web Serial ready @ 115200 baud.');
load();
sb.rpc('visit').then(({ data }) => { if (data) $('visits').textContent = data.toLocaleString(); });
