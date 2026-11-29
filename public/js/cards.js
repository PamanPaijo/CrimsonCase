// =============================================================================
// Kartu bergaya "kartu remi mewah"
//
// Setiap kartu bisa memakai gambar sendiri dari folder `kartu/` (di samping
// CrimsonCase.exe). Nama file = id kartu, misalnya:
//   suspect_lydia_grey.png   location_attic.jpg   weapon_rope.webp
//   aksi_investigasi.png     belakang.png  (punggung kartu)
// Kalau gambarnya belum ada, kartu digambar otomatis dengan desain bawaan.
// =============================================================================
import { ACTION_CARDS, CATEGORIES, CATEGORY_LABELS, CLUE_CARDS } from '/shared/constants.js';

const images = {}; // id kartu -> url gambar

// Simbol "jenis" kartu, seperti sekop/hati/keriting di kartu remi
const CLUE_SUIT = {
  [CATEGORIES.SUSPECT]: '♠',
  [CATEGORIES.LOCATION]: '♥',
  [CATEGORIES.WEAPON]: '♣',
};
const ACTION_SUIT = { info: '◆', defense: '⬢', speed: '➤', disrupt: '✸' };
const ACTION_GROUP_LABEL = {
  info: 'Mencari Info',
  defense: 'Bertahan',
  speed: 'Mempercepat',
  disrupt: 'Mengganggu',
};
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10'];

// Urutan kartu dalam kategorinya (A, 2, ... 10)
const clueRank = {};
for (const cat of Object.values(CATEGORIES)) {
  CLUE_CARDS.filter((c) => c.category === cat).forEach((c, i) => {
    clueRank[c.id] = RANKS[i] || String(i + 1);
  });
}

export async function loadCardImages() {
  try {
    const res = await fetch('/api/card-assets', { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    Object.assign(images, data.assets || {});
  } catch {
    // tanpa gambar: semua kartu memakai desain bawaan
  }
}

export function hasCardImage(id) {
  return Boolean(images[id]);
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (ch) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]
  );
}

function monogram(name) {
  const words = String(name).replace(/[’']/g, '').split(/\s+/).filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 2);
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

function corners(rank, suit) {
  const c = `<b>${esc(rank)}</b><i>${suit}</i>`;
  return `<div class="pc-corner pc-tl">${c}</div><div class="pc-corner pc-br">${c}</div>`;
}

function shell({ id, classes, title, inner, size, zoomable }) {
  const el = document.createElement('div');
  const img = images[id];
  el.className = `pc pc--${size || 'md'} ${classes}${img ? ' pc--img' : ''}`;
  el.dataset.cardId = id;
  el.title = title;
  el.innerHTML = img
    ? `<img class="pc-img" src="${esc(img)}" alt="${esc(title)}" draggable="false" />`
    : `<div class="pc-face">${inner}</div>`;
  if (zoomable !== false) {
    const z = document.createElement('button');
    z.type = 'button';
    z.className = 'pc-zoom';
    z.title = 'Perbesar kartu';
    z.textContent = '⤢';
    z.onclick = (e) => {
      e.stopPropagation();
      openCardZoom(el);
    };
    el.appendChild(z);
  }
  return el;
}

/** Kartu petunjuk (tersangka / lokasi / senjata) */
export function clueCardEl(clue, opts = {}) {
  const suit = CLUE_SUIT[clue.category];
  const inner = `
    ${corners(clueRank[clue.id], suit)}
    <div class="pc-cat">${esc(CATEGORY_LABELS[clue.category])}</div>
    <div class="pc-art"><span class="pc-mono">${esc(monogram(clue.name))}</span><span class="pc-suit-bg">${suit}</span></div>
    <div class="pc-ribbon"><span class="pc-name">${esc(clue.name)}</span></div>
    ${clue.subtitle ? `<div class="pc-sub">${esc(clue.subtitle)}</div>` : '<div class="pc-sub">&nbsp;</div>'}
  `;
  const title = `${CATEGORY_LABELS[clue.category]}: ${clue.name}${clue.subtitle ? ` (${clue.subtitle})` : ''}`;
  return shell({
    id: clue.id,
    classes: `pc--clue pc--${clue.category}`,
    title,
    inner,
    size: opts.size,
    zoomable: opts.zoomable,
  });
}

/** Kartu Aksi */
export function actionCardEl(def, opts = {}) {
  const suit = ACTION_SUIT[def.group] || '◆';
  const req = def.passive
    ? 'Pasif'
    : [def.needsTargetPlayer ? 'Target' : null, def.clueSelectCount ? `${def.clueSelectCount} Petunjuk` : null]
        .filter(Boolean)
        .join(' + ') || 'Langsung';
  const inner = `
    ${corners(String(def.count), suit)}
    <div class="pc-cat">${esc(ACTION_GROUP_LABEL[def.group] || 'Aksi')}</div>
    <div class="pc-art pc-art--short"><span class="pc-mono">${esc(monogram(def.name))}</span><span class="pc-suit-bg">${suit}</span></div>
    <div class="pc-ribbon"><span class="pc-name">${esc(def.name)}</span></div>
    <div class="pc-desc">${esc(def.description)}</div>
    <div class="pc-foot"><span>${esc(req)}</span><span>${esc(def.visibility)}</span></div>
  `;
  const title = `${def.name}: ${def.description}`;
  return shell({
    id: `aksi_${def.type}`,
    classes: `pc--action pc--g-${def.group}${def.passive ? ' pc--passive' : ''}`,
    title,
    inner,
    size: opts.size,
    zoomable: opts.zoomable,
  });
}

/** Punggung kartu */
export function cardBackEl(opts = {}) {
  const inner = `<div class="pc-back-emblem"><span>C</span><span>C</span></div>`;
  return shell({
    id: 'belakang',
    classes: 'pc--back',
    title: 'Crimson Case',
    inner,
    size: opts.size || 'xs',
    zoomable: false,
  });
}

// ---------------------------------------------------------------------------
// Tampilan kartu diperbesar
// ---------------------------------------------------------------------------
let zoomBackdrop = null;

export function openCardZoom(sourceEl) {
  if (!zoomBackdrop) {
    zoomBackdrop = document.createElement('div');
    zoomBackdrop.className = 'pc-zoom-backdrop hidden';
    zoomBackdrop.onclick = () => zoomBackdrop.classList.add('hidden');
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') zoomBackdrop.classList.add('hidden');
    });
    document.body.appendChild(zoomBackdrop);
  }
  const big = sourceEl.cloneNode(true);
  big.className = big.className.replace(/pc--(xs|sm|md|lg)/, 'pc--xl');
  big.classList.remove('selected');
  big.querySelector('.pc-zoom')?.remove();
  zoomBackdrop.innerHTML = '';
  zoomBackdrop.appendChild(big);
  const caption = document.createElement('p');
  caption.className = 'pc-zoom-caption';
  caption.textContent = sourceEl.title;
  zoomBackdrop.appendChild(caption);
  zoomBackdrop.classList.remove('hidden');
}

/** Galeri semua kartu (untuk Panduan) */
export function renderCardGallery(container) {
  container.innerHTML = '';
  const groups = [
    ['Tersangka', CLUE_CARDS.filter((c) => c.category === CATEGORIES.SUSPECT).map((c) => clueCardEl(c, { size: 'sm' }))],
    ['Lokasi', CLUE_CARDS.filter((c) => c.category === CATEGORIES.LOCATION).map((c) => clueCardEl(c, { size: 'sm' }))],
    ['Senjata', CLUE_CARDS.filter((c) => c.category === CATEGORIES.WEAPON).map((c) => clueCardEl(c, { size: 'sm' }))],
    ['Kartu Aksi', Object.values(ACTION_CARDS).map((d) => actionCardEl(d, { size: 'sm' }))],
  ];
  for (const [label, cards] of groups) {
    const h = document.createElement('h4');
    h.textContent = label;
    container.appendChild(h);
    const row = document.createElement('div');
    row.className = 'pc-gallery-row';
    cards.forEach((c) => row.appendChild(c));
    container.appendChild(row);
  }
}
