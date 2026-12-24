// Visionneuse plein écran : défilement au doigt (glisser horizontal natif), flèches et clavier sur ordinateur.
import { hydratePhotos } from './api.js';
import { esc } from './format.js';
import { isPhotoMarked, setPhotoHidden } from './client.js';
import { toast } from './ui.js';

let current = null;

export function openLightbox(photos, start = 0, opts = {}) {
  if (!photos?.length) return;
  closeLightbox();
  const el = document.createElement('div');
  el.className = 'lb';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'Photos du bien');
  el.innerHTML = `
    <div class="lb-top">
      <span class="lb-count" aria-live="polite"></span>
      <span class="lb-room"></span>
      ${opts.clientToggle ? '<button type="button" class="lb-client" aria-pressed="false"></button>' : ''}
      <button type="button" class="lb-close" aria-label="Fermer les photos"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
    </div>
    <div class="lb-track" tabindex="0">${photos.map((p, i) => `<figure class="lb-slide">
      <img data-photo="${p.id}" alt="Photo ${i + 1}${p.room ? ' – ' + esc(p.room) : ''}" draggable="false"></figure>`).join('')}</div>
    ${photos.length > 1 ? `<button type="button" class="lb-nav lb-prev" aria-label="Photo précédente"><svg viewBox="0 0 24 24"><path d="m15 5-7 7 7 7"/></svg></button>
      <button type="button" class="lb-nav lb-next" aria-label="Photo suivante"><svg viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></svg></button>
      <div class="lb-dots">${photos.map(() => '<i></i>').join('')}</div>` : ''}`;
  document.body.append(el);
  document.documentElement.classList.add('lb-open');
  const track = el.querySelector('.lb-track');
  const count = el.querySelector('.lb-count'), room = el.querySelector('.lb-room');
  const dots = [...el.querySelectorAll('.lb-dots i')];
  let idx = -1;
  const update = () => {
    const i = Math.max(0, Math.min(photos.length - 1, Math.round(track.scrollLeft / track.clientWidth)));
    if (i === idx) return;
    idx = i;
    count.textContent = `${i + 1} / ${photos.length}`;
    room.textContent = photos[i].room || '';
    dots.forEach((d, k) => d.classList.toggle('on', k === i));
    showToggle();
    el.querySelector('.lb-prev')?.toggleAttribute('disabled', i === 0);
    el.querySelector('.lb-next')?.toggleAttribute('disabled', i === photos.length - 1);
  };
  // Mode professionnel : cette photo sera-t-elle montrée en mode client ?
  const tg = el.querySelector('.lb-client');
  function showToggle() {
    if (!tg || idx < 0) return;
    const h = isPhotoMarked(photos[idx].id);
    tg.setAttribute('aria-pressed', String(h));
    tg.textContent = h ? 'Masquée en mode client · la montrer' : 'Masquer en mode client';
  }
  tg?.addEventListener('click', async () => {
    const id = photos[idx].id, h = !isPhotoMarked(id);
    tg.disabled = true;
    try {
      await setPhotoHidden(id, h);
      toast(h ? 'Photo masquée en mode client (toujours visible ici).' : 'Photo de nouveau visible en mode client.', { type: 'ok' });
      opts.onChange?.();
    } catch (e) { toast(e.message || 'Opération impossible.', { type: 'err' }); }
    tg.disabled = false; showToggle();
  });
  const go = (d) => track.scrollTo({ left: (idx + d) * track.clientWidth, behavior: 'smooth' });
  track.addEventListener('scroll', update, { passive: true });
  el.querySelector('.lb-close').onclick = closeLightbox;
  el.querySelector('.lb-prev')?.addEventListener('click', () => go(-1));
  el.querySelector('.lb-next')?.addEventListener('click', () => go(1));
  const onKey = (e) => {
    if (e.key === 'Escape') closeLightbox();
    else if (e.key === 'ArrowRight') go(1);
    else if (e.key === 'ArrowLeft') go(-1);
  };
  document.addEventListener('keydown', onKey);
  const onResize = () => { track.scrollLeft = idx * track.clientWidth; };
  window.addEventListener('resize', onResize);
  current = { el, cleanup: () => { document.removeEventListener('keydown', onKey); window.removeEventListener('resize', onResize); } };
  hydratePhotos(el);
  track.scrollLeft = start * track.clientWidth;
  update();
  track.focus({ preventScroll: true });
}

export function closeLightbox() {
  if (!current) return;
  current.cleanup();
  current.el.remove();
  current = null;
  document.documentElement.classList.remove('lb-open');
}

export const lightboxOpen = () => Boolean(current);
