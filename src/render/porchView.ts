import { icon, parseViewBox, art } from '../art';
import { boxContents, boxGone, type BoxModel, type ItemModel, type RoomModel, type RoomState } from '../core';
import { t } from '../i18n';
import { itemSvg } from './roomView';

/**
 * The cloud porch outside the room where the moving boxes wait. Each box
 * shows closed or open; the thing just taken out floats above its box; Kumo
 * peeks over the rim of its box now and then.
 */
interface BoxEl {
  box: BoxModel;
  el: HTMLDivElement;
  peek: HTMLDivElement;
  loose: HTMLDivElement;
  looseId: string | null;
  gone: boolean;
}

/** How long Kumo stays up, and the pause between peeks (shorter once the box is empty). */
const PEEK_UP_MS = 2600;
const PEEK_PAUSE_MS: [number, number] = [5000, 9000];
const PEEK_PAUSE_EMPTY_MS: [number, number] = [2200, 4000];

export class PorchView {
  readonly el: HTMLDivElement;
  private readonly boxes = new Map<string, BoxEl>();
  private peekTimer: ReturnType<typeof setTimeout> | null = null;
  private state: RoomState | null = null;
  private looseScale = 0.4;
  private first = true;

  constructor(
    private readonly model: RoomModel,
    private readonly reduced: boolean,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'porch';
    for (const box of model.boxes) {
      const el = document.createElement('div');
      el.className = `box box-${box.look}`;
      el.dataset.box = box.id;
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', t('box'));
      const vb = parseViewBox(art(`boxes/${box.look}-closed`) ?? '');
      if (vb) el.style.aspectRatio = `${vb[2]} / ${vb[3]}`;
      const img = (cls: string, name: string) => `<img class="${cls}" src="${icon(name)}" alt="" draggable="false">`;
      el.innerHTML =
        img('box-closed', `boxes/${box.look}-closed`) +
        img('box-back', `boxes/${box.look}-open-back`) +
        (box.kumo ? `<div class="peek-clip"><div class="box-peek" data-kumo="1">${img('', 'kumo/front')}</div></div>` : '') +
        img('box-front', `boxes/${box.look}-open-front`) +
        (box.sticker ? img('box-sticker', `stickers/${box.sticker}`) : '');
      const loose = document.createElement('div');
      loose.className = 'loose';
      loose.dataset.loose = '1';
      loose.hidden = true;
      el.append(loose);
      this.el.append(el);
      this.boxes.set(box.id, {
        box,
        el,
        peek: el.querySelector<HTMLDivElement>('.box-peek') ?? document.createElement('div'),
        loose,
        looseId: null,
        gone: false,
      });
    }
  }

  /** How big the loose thing is drawn above its box (pixels per room unit). */
  setLooseScale(scale: number): void {
    this.looseScale = scale;
    if (this.state) this.sync(this.state);
  }

  sync(state: RoomState): void {
    this.state = state;
    for (const view of this.boxes.values()) {
      const { box, el } = view;
      const opened = state.opened.includes(box.id);
      const left = boxContents(state, box).length;
      el.classList.toggle('is-open', opened);
      el.classList.toggle('is-empty', opened && left === 0);
      const gone = boxGone(state, box);
      if (gone && !view.gone) {
        if (this.first) el.hidden = true;
        else this.fold(view);
      }
      if (!gone && view.gone) {
        view.gone = false;
        el.classList.remove('is-gone');
        el.hidden = false;
      }
      view.gone = gone;
      const looseHere = state.loose !== null && box.items.includes(state.loose) ? state.loose : null;
      if (looseHere !== view.looseId) {
        view.looseId = looseHere;
        if (looseHere) this.fillLoose(view, this.model.itemById.get(looseHere)!);
      }
      if (looseHere) this.sizeLoose(view, this.model.itemById.get(looseHere)!);
      view.loose.hidden = looseHere === null;
    }
    this.first = false;
    const showing = [...this.boxes.values()].filter((v) => !v.gone).length;
    this.el.classList.toggle('is-empty', showing === 0);
    this.el.style.setProperty('--count', String(Math.max(1, showing)));
    this.el.dataset.count = String(showing);
    this.schedulePeek();
  }

  private fillLoose(view: BoxEl, item: ItemModel): void {
    const { html, style } = itemSvg(item);
    view.loose.style.visibility = '';
    view.loose.innerHTML = `<div class="pose">${html}</div>`;
    if (style) (view.loose.firstElementChild as HTMLElement).setAttribute('style', style);
    if (!this.reduced) {
      view.loose.classList.remove('pop');
      void view.loose.offsetWidth;
      view.loose.classList.add('pop');
    }
  }

  private sizeLoose(view: BoxEl, item: ItemModel): void {
    // Drawn at room size, but never smaller than a fingertip or bigger than the box area.
    const longest = Math.max(item.w, item.h);
    const scale = Math.min(Math.max(this.looseScale, 52 / longest), 120 / longest);
    view.loose.style.width = `${item.w * scale}px`;
    view.loose.style.height = `${item.h * scale}px`;
  }

  private fold(view: BoxEl): void {
    if (this.reduced) {
      view.el.hidden = true;
      return;
    }
    view.el.classList.add('is-gone');
    view.el.addEventListener('animationend', () => {
      if (view.gone) view.el.hidden = true;
    }, { once: true });
  }

  /** Screen rectangle of the thing floating above a box. */
  looseRect(): DOMRect | null {
    for (const view of this.boxes.values()) if (view.looseId && !view.loose.hidden) return view.loose.getBoundingClientRect();
    return null;
  }

  setLooseVisible(visible: boolean): void {
    for (const view of this.boxes.values()) view.loose.style.visibility = visible ? '' : 'hidden';
  }

  /** A little "not now" wiggle. */
  wiggle(boxId: string): void {
    const el = this.boxes.get(boxId)?.el;
    if (!el || this.reduced) return;
    el.classList.remove('wiggle');
    void el.offsetWidth;
    el.classList.add('wiggle');
  }

  /** The thing in hand hops, to say "put me somewhere first". */
  hopLoose(): void {
    for (const view of this.boxes.values()) {
      if (!view.looseId || this.reduced) continue;
      view.loose.classList.remove('hop', 'pop');
      void view.loose.offsetWidth;
      view.loose.classList.add('hop');
    }
  }

  /** Kumo was found: pop out of the box. */
  kumoFound(): void {
    for (const view of this.boxes.values()) {
      if (!view.box.kumo) continue;
      view.peek.classList.remove('peeking');
      view.peek.classList.add('found');
    }
    this.clearPeek();
  }

  private schedulePeek(): void {
    const state = this.state;
    const view = [...this.boxes.values()].find((v) => v.box.kumo);
    const waiting = !!state && !!view && state.opened.includes(view.box.id) && !state.kumo;
    if (!waiting || !view) {
      this.clearPeek();
      return;
    }
    if (this.reduced) {
      // No bobbing: Kumo just stays peeking, still and findable.
      view.peek.classList.add('peeking', 'still');
      return;
    }
    if (this.peekTimer) return;
    const empty = boxContents(state!, view.box).length === 0;
    const [lo, hi] = empty ? PEEK_PAUSE_EMPTY_MS : PEEK_PAUSE_MS;
    this.peekTimer = setTimeout(() => {
      view.peek.classList.add('peeking');
      this.peekTimer = setTimeout(() => {
        view.peek.classList.remove('peeking');
        this.peekTimer = null;
        this.schedulePeek();
      }, PEEK_UP_MS);
    }, lo + Math.random() * (hi - lo));
  }

  private clearPeek(): void {
    if (this.peekTimer) clearTimeout(this.peekTimer);
    this.peekTimer = null;
  }

  destroy(): void {
    this.clearPeek();
    this.el.remove();
  }
}
