import { TOURS } from '../data/tours.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * Tours menu + caption card. Moving the camera is delegated to App via
 * `onStep(step)`, so tours stay plain data.
 */
export class TourPlayer {
  constructor({ menuButton, menu, card }, { onStep, onEnd }) {
    this.menuButton = menuButton;
    this.menu = menu;
    this.card = card;
    this.onStep = onStep;
    this.onEnd = onEnd;
    this.tour = null;
    this.index = 0;

    menu.innerHTML = `<div class="menu-head">Guided tours</div>${TOURS.map(
      (t) => `<button class="tour-item" data-tour="${t.id}"><strong>${esc(t.title)}</strong><span>${esc(t.blurb)}</span><em>${t.steps.length} stops</em></button>`,
    ).join('')}`;
    menuButton.addEventListener('click', () => menu.classList.toggle('open'));
    menu.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tour]');
      if (!b) return;
      menu.classList.remove('open');
      this.start(b.dataset.tour);
    });
    card.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'next') this.next();
      else if (act === 'prev') this.prev();
      else if (act === 'exit') this.stop();
    });
    for (const el of [menu, card]) for (const ev of ['pointerdown', 'wheel']) el.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
  }

  get active() {
    return !!this.tour;
  }

  start(id, step = 0) {
    const tour = TOURS.find((t) => t.id === id);
    if (!tour) return;
    this.tour = tour;
    this.go(Math.min(Math.max(step, 0), tour.steps.length - 1));
  }

  go(i) {
    this.index = i;
    const step = this.tour.steps[i];
    this.#render(step);
    // Speed carries over from earlier stops, so jumping in (or going back) matches playing through.
    let rate = step.rate;
    for (let j = i; rate == null && j >= 0; j--) rate = this.tour.steps[j].rate;
    this.onStep({ ...step, rate }, this.tour, i);
  }

  next() {
    if (!this.tour) return;
    if (this.index < this.tour.steps.length - 1) this.go(this.index + 1);
    else this.stop();
  }

  prev() {
    if (this.tour && this.index > 0) this.go(this.index - 1);
  }

  stop() {
    if (!this.tour) return;
    this.tour = null;
    this.card.classList.remove('open');
    this.onEnd?.();
  }

  #render(step) {
    const n = this.tour.steps.length;
    const last = this.index === n - 1;
    this.card.innerHTML = `
      <div class="tour-top"><span class="tour-name">${esc(this.tour.title)}</span><span class="tour-count">${this.index + 1} / ${n}</span>
        <button class="tour-x" data-act="exit" aria-label="End tour">×</button></div>
      <div class="tour-progress"><span style="width:${((this.index + 1) / n) * 100}%"></span></div>
      <h3>${esc(step.title)}</h3>
      <p>${esc(step.text)}</p>
      <div class="tour-nav">
        <button data-act="prev" ${this.index === 0 ? 'disabled' : ''}>← Back</button>
        <button data-act="next" class="primary">${last ? 'Finish' : 'Next →'}</button>
      </div>`;
    this.card.classList.add('open');
  }
}
