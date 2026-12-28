// "Session notes" form and the saved picture. The four lists are kept on the device.

import { drawPicture } from './panel.js';
import { longDate } from './lib/time.js';
import { esc, swap, load, store } from './ui.js';

const GROUPS = [
  { key: 'buddies', title: 'Buddies', noun: 'buddy', multi: true, max: 11, cols: () => 3, start: [] },   // names are added on the phone and stay there
  { key: 'boards', title: 'Board', noun: 'board', multi: false, max: 11, cols: (n) => (n >= 5 ? 3 : 2), start: ['JP 82', 'Fanatic 85', 'RRD 104', 'Starbrd 122'] },
  { key: 'sails', title: 'Sail size', noun: 'sail', multi: false, max: 5, cols: (n) => (n >= 7 ? 4 : 3), start: ['3.5', '4.0', '4.5', '5.2', '5.8', '6.4'] },
  { key: 'neo', title: 'Neoprene', noun: 'item', multi: true, max: 13, cols: () => 2, start: ['Winter suit', 'Booties', 'Gloves', 'Hat'] },
];
const byKey = Object.fromEntries(GROUPS.map((g) => [g.key, g]));

// Entries are { id, name }. Selections hold ids, so renaming an entry keeps it selected.
let lists = load('lists') ?? Object.fromEntries(GROUPS.map((g) => [g.key, g.start.map((name, i) => ({ id: i + 1, name }))]));
const NOTES_MAX = 200;   // keeps the saved picture within one phone screen
let picked, footage, notes, editing, snapshot, picture = null;

const root = document.getElementById('session');
const saveLists = () => store('lists', lists);
const nextId = () => Math.max(0, ...Object.values(lists).flat().map((e) => e.id)) + 1;
const named = (key) => lists[key].filter((e) => e.name.trim());

/** snap = { date: 'YYYY-MM-DD', model } captured when the form opens. */
export function openSession(snap) {
  snapshot = snap;
  picked = Object.fromEntries(GROUPS.map((g) => [g.key, []]));
  footage = false; notes = ''; editing = null;
  root.hidden = false;
  document.getElementById('main').inert = true;
  renderForm();
  root.querySelector('h1').focus();
}

function close() {
  finishEdit();
  root.hidden = true;
  root.innerHTML = '';
  document.getElementById('main').inert = false;
  if (picture) URL.revokeObjectURL(picture.url);
  picture = null;
  document.querySelector('[data-a="save"]')?.focus();
}

const X = (color, size) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round"><path d="M6 6L18 18M18 6L6 18"/></svg>`;
const CHEV = (d) => `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#0B5F69" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;

function groupHtml(g) {
  const edit = editing === g.key, items = named(g.key);
  const head = `<div class="g-head"><div class="caps" id="t-${g.key}">${g.title}</div>
    <button class="link" data-a="edit" data-g="${g.key}" data-k="edit-${g.key}" aria-label="${edit ? 'Finish editing' : 'Edit'} ${g.title.toLowerCase()}">${edit ? 'Done' : 'Edit'}</button></div>`;
  if (!edit) {
    return `<div class="card group">${head}<div class="chips" role="${g.multi ? 'group' : 'radiogroup'}" aria-labelledby="t-${g.key}" style="grid-template-columns:repeat(${g.cols(items.length)},minmax(0,1fr))">
      ${items.map((e) => {
        const on = picked[g.key].includes(e.id);
        return `<button class="chip${on ? ' on' : ''}" role="${g.multi ? 'checkbox' : 'radio'}" aria-checked="${on}" data-a="pick" data-g="${g.key}" data-id="${e.id}" data-k="${g.key}-${e.id}">${on ? '<span class="tick" aria-hidden="true">\u2713</span>' : ''}<span class="name">${esc(e.name)}</span></button>`;
      }).join('')}</div>${items.length ? '' : `<div class="hint">Tap Edit to add a ${g.noun}.</div>`}</div>`;
  }
  const all = lists[g.key];
  return `<div class="card group">${head}<div class="rows">${all.map((e, i) => {
    const n = esc(e.name || 'entry'), b = `data-g="${g.key}" data-id="${e.id}"`;
    return `<div class="row"><input type="text" autocomplete="off" maxlength="${g.max}" placeholder="Name" aria-label="${g.title} name" value="${esc(e.name)}" ${b} data-k="in-${e.id}">
      <button data-a="up" ${b} data-k="up-${e.id}" aria-label="Move ${n} up" aria-disabled="${i === 0}">${CHEV('M6 15L12 9L18 15')}</button>
      <button data-a="down" ${b} data-k="down-${e.id}" aria-label="Move ${n} down" aria-disabled="${i === all.length - 1}">${CHEV('M6 9L12 15L18 9')}</button>
      <button class="rm" data-a="remove" ${b} aria-label="Remove ${n}">${X('#B3261E', 18)}</button></div>`;
  }).join('')}<button class="add" data-a="add" data-g="${g.key}" data-k="add-${g.key}">+ Add ${g.noun}</button></div></div>`;
}

function renderForm() {
  const scroll = root.querySelector('.form-body')?.scrollTop ?? 0;
  swap(root, `<div class="form">
    <header><h1 tabindex="-1">Session notes</h1><div class="date">${longDate(snapshot.date)}</div>
      <button class="round" data-a="cancel" aria-label="Cancel"><span>${X('#0B5F69', 16)}</span></button></header>
    <div class="form-body">${GROUPS.map(groupHtml).join('')}
      <button class="card footage" role="checkbox" aria-checked="${footage}" data-a="footage" data-k="footage"><span class="box${footage ? ' on' : ''}" aria-hidden="true">${footage ? '\u2713' : ''}</span><span class="caps">Footage</span></button>
      <label class="card group"><span class="caps">Notes</span><textarea rows="3" maxlength="${NOTES_MAX}" placeholder="Conditions, gear, how it went\u2026" data-a="notes" data-k="notes">${esc(notes)}</textarea></label></div>
    <button class="primary" data-a="picture" data-k="picture"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#FFF" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5V19M19 12L12 19L5 12"/></svg>Save picture</button>
  </div>`);
  root.querySelector('.form-body').scrollTop = scroll;
}

/** Leaving edit mode drops blank entries and anything selected that no longer exists. */
function finishEdit() {
  if (!editing) return;
  lists[editing] = named(editing).map((e) => ({ ...e, name: e.name.trim() }));
  picked[editing] = picked[editing].filter((id) => lists[editing].some((e) => e.id === id));
  editing = null;
  saveLists();
}

const answers = () => {
  const names = (key) => named(key).filter((e) => picked[key].includes(e.id)).map((e) => e.name.trim()).join(', ');
  return [
    ['Buddies', names('buddies') || 'Solo'], ['Board', names('boards') || '\u2013'], ['Sail', names('sails') || '\u2013'],
    ['Neoprene', names('neo') || 'None'], ['Footage', footage ? 'Yes' : 'No'],
    ...(notes.trim() ? [['Notes', notes.trim()]] : []),
  ];
};

function renderDone(status, again) {
  root.innerHTML = `<div class="done"><div class="status" role="status">${again ? '' : '<span class="ok" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#FFF" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12L10 18L20 6"/></svg></span>'}${status}</div>
    <div class="shot"><img src="${picture.url}" alt="Picture of the wind panel with your session notes"></div>
    <div class="done-buttons">${again ? '<button class="primary" data-a="deliver">Save picture</button>' : ''}<button class="plain" data-a="done">Done</button></div></div>`;
}

/**
 * A web app cannot write to Photos by itself. On a phone the share sheet offers "Save Image";
 * elsewhere the picture is downloaded.
 */
async function deliver() {
  const file = new File([picture.blob], `great-south-bay-${snapshot.date}.png`, { type: 'image/png' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    renderDone('Choose \u201cSave Image\u201d to add it to Photos', true);
    try { await navigator.share({ files: [file] }); if (picture) renderDone('Picture shared', false); }
    catch (err) { if (picture) renderDone(err.name === 'AbortError' ? 'Not saved yet' : 'Tap Save picture to try again', true); }
    return;
  }
  Object.assign(document.createElement('a'), { href: picture.url, download: file.name }).click();
  renderDone('Saved to Downloads', false);
}

async function makePicture() {
  finishEdit();
  try {
    const blob = await drawPicture({ date: longDate(snapshot.date), model: snapshot.model, session: answers() });
    picture = { blob, url: URL.createObjectURL(blob) };
  } catch (err) {
    console.error(err);
    renderForm();
    alert('The picture could not be made. Please try again.');
    return;
  }
  await deliver();
}

root.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-a]');
  if (!b) return;
  const { a, g: key } = b.dataset, id = Number(b.dataset.id);
  if (a === 'notes') return;   // just typing
  if (a === 'cancel' || a === 'done') return close();
  if (a === 'picture') return void makePicture();
  if (a === 'deliver') return void deliver();
  if (a === 'footage') footage = !footage;
  if (a === 'pick') {
    const now = picked[key];
    picked[key] = !byKey[key].multi ? [id] : now.includes(id) ? now.filter((x) => x !== id) : [...now, id];
  }
  if (a === 'edit') { const was = editing; finishEdit(); if (was !== key) editing = key; }
  if (a === 'add') lists[key].push({ id: nextId(), name: '' });
  if (a === 'remove') { lists[key] = lists[key].filter((e) => e.id !== id); picked[key] = picked[key].filter((x) => x !== id); }
  if (a === 'up' || a === 'down') {
    const l = lists[key], i = l.findIndex((e) => e.id === id), j = i + (a === 'up' ? -1 : 1);
    if (j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]];
  }
  if (['add', 'remove', 'up', 'down'].includes(a)) saveLists();
  renderForm();
  if (a === 'add') root.querySelector(`[data-k="in-${lists[key].at(-1).id}"]`)?.focus();
});

root.addEventListener('input', (ev) => {
  const { a, g: key, id } = ev.target.dataset;
  if (a === 'notes') notes = ev.target.value;
  if (!key) return;
  lists[key].find((e) => e.id === Number(id)).name = ev.target.value;
  saveLists();
});

root.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') close();
  if (ev.key === 'Enter' && ev.target.matches('input')) ev.target.blur();
});
