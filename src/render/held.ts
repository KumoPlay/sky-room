import type { ItemModel } from '../core';
import { itemSvg } from './roomView';

/**
 * The thing under the finger while dragging, drawn in its own layer above
 * everything, in screen pixels. Only this element moves while dragging (a GPU
 * transform), so the room never has to redraw.
 */
export class HeldView {
  readonly el: HTMLDivElement;
  private readonly pose: HTMLDivElement;
  private w = 0;
  private h = 0;
  private cx = 0;
  private cy = 0;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'held';
    this.el.hidden = true;
    this.el.innerHTML = '<div class="held-shadow"></div><div class="pose"></div>';
    this.pose = this.el.lastElementChild as HTMLDivElement;
    parent.append(this.el);
  }

  show(item: ItemModel, flip: boolean, cx: number, cy: number, w: number, h: number): void {
    const { html, style } = itemSvg(item);
    this.pose.innerHTML = html;
    this.pose.setAttribute('style', style);
    this.pose.classList.toggle('flip', flip);
    this.el.classList.remove('flying');
    this.el.style.transition = '';
    this.el.hidden = false;
    this.resize(w, h);
    this.moveTo(cx, cy);
  }

  /** Shows any picture (a piece of furniture with its things on it). */
  showHtml(html: string, cx: number, cy: number, w: number, h: number): void {
    this.pose.innerHTML = html;
    this.pose.removeAttribute('style');
    this.pose.classList.remove('flip');
    this.el.classList.remove('flying');
    this.el.style.transition = '';
    this.el.hidden = false;
    this.resize(w, h);
    this.moveTo(cx, cy);
  }

  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
    this.el.style.width = `${w}px`;
    this.el.style.height = `${h}px`;
  }

  get size(): { w: number; h: number } {
    return { w: this.w, h: this.h };
  }

  get centre(): { x: number; y: number } {
    return { x: this.cx, y: this.cy };
  }

  moveTo(cx: number, cy: number): void {
    this.cx = cx;
    this.cy = cy;
    this.el.style.transform = `translate3d(${cx - this.w / 2}px, ${cy - this.h / 2}px, 0)`;
  }

  /** Glides into place (or back), then hides. */
  flyTo(cx: number, cy: number, w: number, h: number, ms: number): Promise<void> {
    if (ms <= 0) {
      this.hide();
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.el.classList.add('flying');
      this.el.style.transition = `transform ${ms}ms cubic-bezier(.2,.8,.3,1), width ${ms}ms ease, height ${ms}ms ease`;
      this.resize(w, h);
      this.moveTo(cx, cy);
      setTimeout(() => {
        this.hide();
        resolve();
      }, ms);
    });
  }

  hide(): void {
    this.el.hidden = true;
    this.el.classList.remove('flying');
    this.el.style.transition = '';
  }
}
