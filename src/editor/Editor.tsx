import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { allArtNames, art, artBox, loadArt, svgParts } from '../art';
import {
  BEATS,
  floors,
  furnitureById,
  furniturePieces,
  MATERIALS,
  MOUNTS,
  roomArtNames,
  rooms,
  shellById,
  shells,
  wallpapers,
  type BoxDef,
  type ContainerDef,
  type FurnitureDef,
  type HooksSurfaceDef,
  type ItemDef,
  type LineSurfaceDef,
  type Mount,
  type Point,
  type Rect,
  type RoomDef,
  type ShellDef,
  type SurfaceDef,
} from '../content';
import { tints } from '../content/colors';
import { asList } from '../content/format';
import { buildRoomModel, clone, newRoomState, okMatches, solveRoom, type RoomModel, type Surface } from '../core';
import { RoomView } from '../render/roomView';
import { shellSvg } from '../render/svg';
import { RoomController } from '../ui/play/controller';
import { formatJson, tidy } from './format';

/**
 * The Sky Room editor (dev server only). Three modes:
 *  - Room: put a shell and furniture together, add the resident's things,
 *    mark where each likes to go, fill the boxes, set the arrival, check,
 *    test-play and save.
 *  - Furniture: draw a piece's shelves, tops and hooks, and its containers.
 *  - Shell: the room itself: floor, walls, sills, door, Kumo's spot, windows.
 * Everything is saved as the same JSON files the game reads.
 */
type Mode = 'room' | 'furniture' | 'shell';

export function Editor() {
  const [mode, setMode] = useState<Mode>('room');
  return (
    <div class="ed">
      <header class="ed-head">
        <strong>Sky Room editor</strong>
        <nav>
          {(['room', 'furniture', 'shell'] as const).map((m) => (
            <button key={m} type="button" class={mode === m ? 'is-on' : ''} onClick={() => setMode(m)}>
              {m === 'room' ? 'Room' : m === 'furniture' ? 'Furniture' : 'Shell'}
            </button>
          ))}
        </nav>
        <span class="ed-muted">Developer tool · not part of the game</span>
      </header>
      {mode === 'room' && <RoomEditor />}
      {mode === 'furniture' && <FurnitureEditor />}
      {mode === 'shell' && <ShellEditor />}
    </div>
  );
}

// ─── Shared bits ────────────────────────────────────────────────────────────

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const num = (v: string, fallback = 0) => (Number.isFinite(Number(v)) && v.trim() !== '' ? Number(v) : fallback);
const round = (v: number) => Math.round(v);

function Field({ label, children }: { label: string; children: ComponentChildren }) {
  return (
    <label class="ed-field">
      <span>{label}</span>
      {children}
    </label>
  );
}

function Num({ value, onChange, step = 1 }: { value: number | undefined; onChange: (v: number) => void; step?: number }) {
  return <input type="number" step={step} value={value ?? ''} onChange={(e) => onChange(num((e.currentTarget as HTMLInputElement).value, value ?? 0))} />;
}

function Text({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return <input type="text" value={value} placeholder={placeholder} onChange={(e) => onChange((e.currentTarget as HTMLInputElement).value)} />;
}

function Select({ value, options, onChange }: { value: string; options: readonly string[]; onChange: (v: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange((e.currentTarget as HTMLSelectElement).value)}>
      {!options.includes(value) && <option value={value}>{value || '—'}</option>}
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  );
}

/** Numbers as "a, b, c" text. */
function NumList({ value, onChange }: { value: number[] | undefined; onChange: (v: number[] | undefined) => void }) {
  return (
    <input
      type="text"
      value={(value ?? []).join(', ')}
      placeholder="none"
      onChange={(e) => {
        const parts = (e.currentTarget as HTMLInputElement).value.split(',').map((p) => p.trim()).filter(Boolean).map(Number).filter(Number.isFinite);
        onChange(parts.length ? parts : undefined);
      }}
    />
  );
}

function RectFields({ value, onChange }: { value: Rect; onChange: (r: Rect) => void }) {
  return (
    <span class="ed-quad">
      {(['x', 'y', 'w', 'h'] as const).map((k, i) => (
        <Num key={k} value={value[i]} onChange={(v) => onChange(value.map((n, j) => (j === i ? v : n)) as Rect)} />
      ))}
    </span>
  );
}

function Status({ text }: { text: string }) {
  return text ? <p class="ed-status">{text}</p> : null;
}

/** Saves a file into the project (dev server), or explains why not. */
async function saveIntoProject(kind: 'room' | 'furniture' | 'shell', id: string, text: string): Promise<string> {
  if (!ID.test(id)) return 'The id must be lowercase letters, numbers and dashes.';
  try {
    const res = await fetch('/__editor/save', { method: 'POST', body: JSON.stringify({ kind, id, text }) });
    return await res.text();
  } catch {
    return 'Could not reach the dev server. Use Download instead.';
  }
}

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ExportButtons({ kind, id, data, onStatus }: { kind: 'room' | 'furniture' | 'shell'; id: string; data: unknown; onStatus: (s: string) => void }) {
  const text = formatJson(tidy(data));
  return (
    <div class="ed-row">
      <button type="button" class="ed-go" onClick={() => void saveIntoProject(kind, id, text).then(onStatus)}>
        Save into project
      </button>
      <button type="button" onClick={() => download(`${id}.json`, text)}>
        Download .json
      </button>
      <button type="button" onClick={() => void navigator.clipboard.writeText(text).then(() => onStatus('Copied.'), () => onStatus('Copy failed.'))}>
        Copy
      </button>
    </div>
  );
}

/** Pointer position in an SVG's own units. */
function svgPoint(svg: SVGSVGElement, e: PointerEvent): Point {
  const ctm = svg.getScreenCTM();
  if (!ctm) return [0, 0];
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
  return [p.x, p.y];
}

/** A draggable dot on the canvas. */
function Handle({ x, y, onDrag, color = '#7c63d6', r = 9 }: { x: number; y: number; onDrag: (x: number, y: number) => void; color?: string; r?: number }) {
  return (
    <circle
      class="ed-handle"
      cx={x}
      cy={y}
      r={r}
      fill={color}
      onPointerDown={(e) => {
        e.stopPropagation();
        const el = e.currentTarget as SVGCircleElement;
        const svg = el.ownerSVGElement!;
        el.setPointerCapture(e.pointerId);
        const move = (ev: PointerEvent) => {
          const [px, py] = svgPoint(svg, ev);
          onDrag(round(px), round(py));
        };
        const up = () => {
          el.removeEventListener('pointermove', move);
          el.removeEventListener('pointerup', up);
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
      }}
    />
  );
}

/** Drag a whole shape by a delta. */
function dragBy(e: PointerEvent, onDelta: (dx: number, dy: number) => void): void {
  e.stopPropagation();
  const el = e.currentTarget as SVGGraphicsElement;
  const svg = el.ownerSVGElement!;
  el.setPointerCapture(e.pointerId);
  let last = svgPoint(svg, e);
  const move = (ev: PointerEvent) => {
    const p = svgPoint(svg, ev);
    const dx = round(p[0] - last[0]);
    const dy = round(p[1] - last[1]);
    if (dx || dy) {
      onDelta(dx, dy);
      last = [last[0] + dx, last[1] + dy];
    }
  };
  const up = () => {
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
  };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
}

/** A picture drawn inside an SVG at a rectangle (room units). */
function Picture({ name, rect, flip = false, opacity = 1 }: { name: string; rect: Rect; flip?: boolean; opacity?: number }) {
  const svg = art(name);
  if (!svg) return <rect x={rect[0]} y={rect[1]} width={rect[2]} height={rect[3]} fill="#f9a8c8" opacity=".4" />;
  const { viewBox, inner } = svgParts(svg);
  const cx = rect[0] + rect[2] / 2;
  return (
    <g transform={flip ? `translate(${cx} 0) scale(-1 1) translate(${-cx} 0)` : undefined} opacity={opacity}>
      <svg x={rect[0]} y={rect[1]} width={rect[2]} height={rect[3]} viewBox={viewBox} preserveAspectRatio="none" overflow="visible" dangerouslySetInnerHTML={{ __html: inner }} />
    </g>
  );
}

/** Lines, hooks and areas of a set of surfaces, in room units. */
function SurfaceShapes({ surfaces, liked, onPick }: { surfaces: Surface[]; liked?: (s: Surface) => boolean; onPick?: (s: Surface) => void }) {
  return (
    <g>
      {surfaces.map((s) => {
        const on = liked?.(s);
        const color = liked ? (on ? '#24a06b' : '#b8b0cc') : s.container ? '#f07ba8' : '#4ea3ea';
        const pick = onPick ? (e: PointerEvent) => (e.stopPropagation(), onPick(s)) : undefined;
        const label = <title>{s.id}</title>;
        if (s.kind === 'line') {
          return (
            <g key={s.id} class={onPick ? 'ed-pick' : ''} onPointerDown={pick}>
              {label}
              <line x1={s.x1} x2={s.x2} y1={s.y} y2={s.y} stroke={color} stroke-width={on ? 10 : 6} stroke-linecap="round" opacity=".85" />
              <line x1={s.x1} x2={s.x2} y1={s.y} y2={s.y} stroke="transparent" stroke-width="30" />
              {s.slots?.map((x) => <circle key={x} cx={x} cy={s.y} r="6" fill="#fff" stroke={color} stroke-width="3" />)}
              {s.headroom !== null && <line x1={s.x1} x2={s.x2} y1={s.y - s.headroom} y2={s.y - s.headroom} stroke={color} stroke-dasharray="6 6" stroke-width="2" />}
            </g>
          );
        }
        if (s.kind === 'hooks') {
          return (
            <g key={s.id} class={onPick ? 'ed-pick' : ''} onPointerDown={pick}>
              {label}
              {s.points.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={on ? 12 : 9} fill={color} opacity=".85" />)}
            </g>
          );
        }
        return (
          <g key={s.id} class={onPick ? 'ed-pick' : ''} onPointerDown={pick}>
            {label}
            <rect x={s.rect[0]} y={s.rect[1]} width={s.rect[2]} height={s.rect[3]} fill={on ? 'rgba(36,160,107,.12)' : 'rgba(78,163,234,.06)'} stroke={color} stroke-width={on ? 6 : 3} stroke-dasharray="14 8" />
            {s.blocked.map((b, i) => <rect key={i} x={b[0]} y={b[1]} width={b[2]} height={b[3]} fill="rgba(240,123,168,.18)" stroke="#f07ba8" stroke-width="2" />)}
          </g>
        );
      })}
    </g>
  );
}

/** Fits a W×H picture into its box: returns the scale. */
function useFit(ref: { current: HTMLElement | null }, w: number, h: number): number {
  const [scale, setScale] = useState(0.5);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setScale(Math.max(0.1, Math.min(el.clientWidth / w, el.clientHeight / h)));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [w, h]);
  return scale;
}

// ─── Room mode ──────────────────────────────────────────────────────────────

type RoomTool = 'move' | 'zones' | 'spot';

const blankRoom = (): RoomDef => ({
  format: 1,
  id: 'new-room',
  order: rooms.length + 1,
  name: 'New Room',
  shell: shells[0]?.id ?? 'attic',
  wallpaper: wallpapers[0]?.id ?? '',
  floor: floors[0]?.id ?? '',
  resident: { id: 'new-resident', name: 'New resident' },
  furniture: [],
  items: [],
  boxes: [{ id: 'box-1', look: 'wide', items: [], kumo: true }],
  unlocks: { items: [], furniture: [], wallpapers: [], floors: [] },
  arrival: { beat: 'bloom', pose: 'stand', spot: [500, 1080], favorite: '' },
});

function RoomEditor() {
  const [draft, setDraft] = useState<RoomDef>(() => clone(rooms[0] ?? blankRoom()));
  const [model, setModel] = useState<RoomModel | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [tool, setTool] = useState<RoomTool>('move');
  const [showThings, setShowThings] = useState(true);
  const [status, setStatus] = useState('');
  const [check, setCheck] = useState<string[]>([]);
  const [playing, setPlaying] = useState(false);
  const canvas = useRef<HTMLDivElement>(null);
  const update = (fn: (d: RoomDef) => void) => {
    const next = clone(draft);
    fn(next);
    setDraft(next);
  };

  useEffect(() => {
    let alive = true;
    void loadArt(roomArtNames(draft)).then(() => {
      if (alive) setModel(buildRoomModel({ room: draft, shell: shellById(draft.shell), furniture: furnitureById, artBox }));
    });
    return () => {
      alive = false;
    };
  }, [draft]);

  const solved = useMemo(() => (model && showThings ? solveRoom(model) : null), [model, showThings]);
  const itemArt = useMemo(() => allArtNames().filter((n) => n.startsWith('items/') && !n.endsWith('-done')), []);
  const item = draft.items.find((i) => i.id === selected) ?? null;
  const allBoxes = draft.boxes.map((b) => b.id);
  const boxOf = (id: string) => draft.boxes.find((b) => b.items.includes(id))?.id ?? '';

  const runCheck = () => {
    if (!model) return;
    const lines = [...model.problems];
    for (const it of model.items) {
      const ok = model.surfaces.filter((s) => it.ok.some((e) => okMatches(e, s)));
      if (ok.length === 0) lines.push(`"${it.id}" likes no surface.`);
    }
    const result = solveRoom(model, 8000);
    lines.push(result.ok ? `✓ The room can be finished (${model.items.length} things, ${model.boxes.length} boxes).` : `✗ Stuck on "${result.stuck}": no liked spot left for it. Give it more liked spots, or make room.`);
    setCheck(lines);
  };

  const toggleOk = (s: Surface) => {
    if (!item) return setStatus('Select a thing first.');
    const exact = item.ok.includes(s.id);
    const viaOther = !exact && item.ok.some((e) => okMatches(e, s));
    if (viaOther) return setStatus(`"${s.id}" is liked through "${item.ok.find((e) => okMatches(e, s))}". Remove that entry in the list to change it.`);
    update((d) => {
      const it = d.items.find((i) => i.id === item.id)!;
      it.ok = exact ? it.ok.filter((e) => e !== s.id) : [...it.ok, s.id];
    });
  };

  const addItem = (artName: string) => {
    const base = artName.split('/').pop() ?? 'thing';
    let id = base;
    for (let n = 2; draft.items.some((i) => i.id === id); n += 1) id = `${base}-${n}`;
    update((d) => {
      d.items.push({ id, art: artName, mount: 'stand', material: 'wood', ok: [] });
      (d.boxes[0] ?? (d.boxes[0] = { id: 'box-1', look: 'wide', items: [] })).items.push(id);
    });
    setSelected(id);
  };

  const moveInBox = (id: string, delta: number) =>
    update((d) => {
      const box = d.boxes.find((b) => b.items.includes(id));
      if (!box) return;
      const i = box.items.indexOf(id);
      const j = Math.max(0, Math.min(box.items.length - 1, i + delta));
      box.items.splice(i, 1);
      box.items.splice(j, 0, id);
    });

  const scale = useFit(canvas, model?.size[0] ?? 1000, model?.size[1] ?? 1250);
  return (
    <div class="ed-main">
      <div class="ed-canvas-wrap">
        <div class="ed-toolbar">
          {(['move', 'zones', 'spot'] as const).map((t) => (
            <button key={t} type="button" class={tool === t ? 'is-on' : ''} onClick={() => setTool(t)}>
              {t === 'move' ? 'Move furniture' : t === 'zones' ? 'Liked spots (click surfaces)' : 'Set arrival spot'}
            </button>
          ))}
          <label class="ed-check">
            <input type="checkbox" checked={showThings} onChange={() => setShowThings(!showThings)} /> Show things (solver layout)
          </label>
        </div>
        <div class="ed-canvas" ref={canvas}>
          {model && (
            <RoomCanvas
              model={model}
              scale={scale}
              placed={solved?.placed ?? {}}
              overlay={
                <>
                  <SurfaceShapes
                    surfaces={model.surfaces}
                    liked={tool === 'zones' && item ? (s) => item.ok.some((e) => okMatches(e, s)) : undefined}
                    onPick={tool === 'zones' ? toggleOk : undefined}
                  />
                  {tool === 'move' &&
                    model.furniture.map((f, i) => (
                      <rect
                        key={f.id}
                        class="ed-drag"
                        x={f.rect[0]}
                        y={f.rect[1]}
                        width={f.rect[2]}
                        height={f.rect[3]}
                        fill="transparent"
                        stroke="#7c63d6"
                        stroke-dasharray="6 6"
                        onPointerDown={(e) =>
                          dragBy(e, (dx, dy) =>
                            update((d) => {
                              const p = d.furniture[i]!;
                              p.x += dx;
                              p.y += dy;
                            }),
                          )
                        }
                      >
                        <title>{f.id}</title>
                      </rect>
                    ))}
                  <circle cx={draft.arrival.spot[0]} cy={draft.arrival.spot[1]} r="12" fill="#f07ba8" stroke="#3d3566" stroke-width="3" />
                  <circle cx={model.shell.door[0]} cy={model.shell.door[1]} r="10" fill="#ffdf85" stroke="#3d3566" stroke-width="3" />
                </>
              }
              onCanvasClick={
                tool === 'spot'
                  ? (x, y) => update((d) => void (d.arrival.spot = [round(x), round(y)]))
                  : undefined
              }
            />
          )}
        </div>
      </div>
      <aside class="ed-panel">
        <section>
          <h3>Room</h3>
          <div class="ed-row">
            <Select value={draft.id} options={rooms.map((r) => r.id)} onChange={(id) => setDraft(clone(rooms.find((r) => r.id === id)!))} />
            <button type="button" onClick={() => setDraft(blankRoom())}>
              New
            </button>
            <label class="ed-file">
              Open file…
              <input
                type="file"
                accept=".json"
                onChange={(e) => {
                  const f = (e.currentTarget as HTMLInputElement).files?.[0];
                  if (f) void f.text().then((t) => setDraft(JSON.parse(t) as RoomDef));
                }}
              />
            </label>
          </div>
          <Field label="id">
            <Text value={draft.id} onChange={(v) => update((d) => void (d.id = v))} />
          </Field>
          <Field label="name">
            <Text value={draft.name} onChange={(v) => update((d) => void (d.name = v))} />
          </Field>
          <Field label="order">
            <Num value={draft.order} onChange={(v) => update((d) => void (d.order = v))} />
          </Field>
          <Field label="shell">
            <Select value={draft.shell} options={shells.map((s) => s.id)} onChange={(v) => update((d) => void (d.shell = v))} />
          </Field>
          <Field label="wallpaper">
            <Select value={draft.wallpaper} options={wallpapers.map((w) => w.id)} onChange={(v) => update((d) => void (d.wallpaper = v))} />
          </Field>
          <Field label="floor">
            <Select value={draft.floor} options={floors.map((f) => f.id)} onChange={(v) => update((d) => void (d.floor = v))} />
          </Field>
          <Field label="resident id">
            <Text value={draft.resident.id} onChange={(v) => update((d) => void (d.resident.id = v))} />
          </Field>
          <Field label="resident name">
            <Text value={draft.resident.name} onChange={(v) => update((d) => void (d.resident.name = v))} />
          </Field>
        </section>

        <section>
          <h3>Furniture</h3>
          {draft.furniture.map((f, i) => (
            <div key={i} class="ed-item">
              <Text value={f.id} onChange={(v) => update((d) => void (d.furniture[i]!.id = v))} />
              <Select value={f.piece} options={furniturePieces.map((p) => p.id)} onChange={(v) => update((d) => void (d.furniture[i]!.piece = v))} />
              <span class="ed-quad">
                <Num value={f.x} onChange={(v) => update((d) => void (d.furniture[i]!.x = v))} />
                <Num value={f.y} onChange={(v) => update((d) => void (d.furniture[i]!.y = v))} />
              </span>
              <label class="ed-check">
                <input type="checkbox" checked={!!f.flip} onChange={() => update((d) => void (d.furniture[i]!.flip = !f.flip))} /> flip
              </label>
              <button type="button" onClick={() => update((d) => void d.furniture.splice(i, 1))}>
                ✕
              </button>
            </div>
          ))}
          <div class="ed-row">
            <Select
              value=""
              options={furniturePieces.map((p) => p.id)}
              onChange={(piece) =>
                update((d) => {
                  let id = piece;
                  for (let n = 2; d.furniture.some((f) => f.id === id); n += 1) id = `${piece}-${n}`;
                  d.furniture.push({ id, piece, x: 500, y: furnitureById(piece)?.mount === 'wall' ? 600 : 1040 });
                })
              }
            />
            <span class="ed-muted">add a piece</span>
          </div>
        </section>

        <section>
          <h3>Things ({draft.items.length})</h3>
          <div class="ed-chips">
            {draft.items.map((it) => (
              <button key={it.id} type="button" class={it.id === selected ? 'is-on' : ''} onClick={() => setSelected(it.id)}>
                {it.id}
              </button>
            ))}
          </div>
          <div class="ed-row">
            <Select value="" options={itemArt} onChange={addItem} />
            <span class="ed-muted">add a thing (pick its picture)</span>
          </div>
          {item && (
            <ItemFields
              item={item}
              box={boxOf(item.id)}
              boxes={allBoxes}
              itemArt={itemArt}
              onChange={(fn) => update((d) => fn(d.items.find((i) => i.id === item.id)!))}
              onRename={(id) => {
                if (!ID.test(id) || draft.items.some((i) => i.id === id)) return setStatus('That id is taken or not valid.');
                update((d) => {
                  d.items.find((i) => i.id === item.id)!.id = id;
                  for (const b of d.boxes) b.items = b.items.map((x) => (x === item.id ? id : x));
                  d.unlocks.items = d.unlocks.items.map((x) => (x === item.id ? id : x));
                  if (d.arrival.favorite === item.id) d.arrival.favorite = id;
                });
                setSelected(id);
              }}
              onBox={(boxId) =>
                update((d) => {
                  for (const b of d.boxes) b.items = b.items.filter((x) => x !== item.id);
                  d.boxes.find((b) => b.id === boxId)?.items.push(item.id);
                })
              }
              onMove={(delta) => moveInBox(item.id, delta)}
              onRemove={() => {
                update((d) => {
                  d.items = d.items.filter((i) => i.id !== item.id);
                  for (const b of d.boxes) b.items = b.items.filter((x) => x !== item.id);
                  d.unlocks.items = d.unlocks.items.filter((x) => x !== item.id);
                });
                setSelected(null);
              }}
            />
          )}
        </section>

        <section>
          <h3>Boxes</h3>
          {draft.boxes.map((b, i) => (
            <BoxFields
              key={i}
              box={b}
              onChange={(fn) => update((d) => fn(d.boxes[i]!))}
              onKumo={() => update((d) => d.boxes.forEach((x, j) => (x.kumo = j === i)))}
              onRemove={() =>
                update((d) => {
                  const [gone] = d.boxes.splice(i, 1);
                  if (gone && d.boxes[0]) d.boxes[0].items.push(...gone.items);
                })
              }
            />
          ))}
          <button type="button" onClick={() => update((d) => void d.boxes.push({ id: `box-${d.boxes.length + 1}`, look: 'wide', items: [] }))}>
            Add a box
          </button>
        </section>

        <section>
          <h3>Unlocks for My Room</h3>
          <div class="ed-chips">
            {draft.items.map((it) => (
              <label key={it.id} class="ed-check">
                <input
                  type="checkbox"
                  checked={draft.unlocks.items.includes(it.id)}
                  onChange={() =>
                    update((d) => {
                      d.unlocks.items = d.unlocks.items.includes(it.id) ? d.unlocks.items.filter((x) => x !== it.id) : [...d.unlocks.items, it.id];
                    })
                  }
                />
                {it.id}
              </label>
            ))}
          </div>
          {(['furniture', 'wallpapers', 'floors'] as const).map((k) => (
            <Field key={k} label={k}>
              <Text
                value={draft.unlocks[k].join(', ')}
                placeholder="ids, separated by commas"
                onChange={(v) => update((d) => void (d.unlocks[k] = v.split(',').map((x) => x.trim()).filter(Boolean)))}
              />
            </Field>
          ))}
        </section>

        <section>
          <h3>Arrival</h3>
          <Field label="beat">
            <Select value={draft.arrival.beat} options={BEATS} onChange={(v) => update((d) => void (d.arrival.beat = v as RoomDef['arrival']['beat']))} />
          </Field>
          <Field label="pose">
            <Select value={draft.arrival.pose} options={['stand', 'sit']} onChange={(v) => update((d) => void (d.arrival.pose = v as 'stand' | 'sit'))} />
          </Field>
          <Field label="favourite">
            <Select value={draft.arrival.favorite} options={draft.items.map((i) => i.id)} onChange={(v) => update((d) => void (d.arrival.favorite = v))} />
          </Field>
          <Field label="spot">
            <span class="ed-quad">
              <Num value={draft.arrival.spot[0]} onChange={(v) => update((d) => void (d.arrival.spot[0] = v))} />
              <Num value={draft.arrival.spot[1]} onChange={(v) => update((d) => void (d.arrival.spot[1] = v))} />
            </span>
          </Field>
          <p class="ed-muted">Pink dot: the spot (feet when standing, hips when sitting). Yellow dot: the shell's door.</p>
        </section>

        <section>
          <h3>Check, play, save</h3>
          <div class="ed-row">
            <button type="button" onClick={runCheck}>
              Check
            </button>
            <button type="button" disabled={!model} onClick={() => setPlaying(true)}>
              Test play
            </button>
          </div>
          {check.length > 0 && (
            <ul class="ed-list">
              {check.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
          )}
          <ExportButtons kind="room" id={draft.id} data={draft} onStatus={setStatus} />
          <Status text={status} />
        </section>
      </aside>
      {playing && model && <TestPlay model={model} onClose={() => setPlaying(false)} />}
    </div>
  );
}

function ItemFields({
  item,
  box,
  boxes,
  itemArt,
  onChange,
  onRename,
  onBox,
  onMove,
  onRemove,
}: {
  item: ItemDef;
  box: string;
  boxes: string[];
  itemArt: string[];
  onChange: (fn: (it: ItemDef) => void) => void;
  onRename: (id: string) => void;
  onBox: (id: string) => void;
  onMove: (delta: number) => void;
  onRemove: () => void;
}) {
  const mounts = asList(item.mount);
  const box_ = artBox(item.art);
  return (
    <div class="ed-card">
      <Field label="id">
        <Text value={item.id} onChange={onRename} />
      </Field>
      <Field label="picture">
        <Select value={item.art} options={itemArt} onChange={(v) => onChange((it) => void (it.art = v))} />
      </Field>
      <Field label={`width (picture: ${box_ ? box_[2] : '?'})`}>
        <Num value={item.w} onChange={(v) => onChange((it) => void (it.w = v > 0 ? v : undefined))} />
      </Field>
      <Field label="mount">
        <span class="ed-row">
          {MOUNTS.map((m) => (
            <label key={m} class="ed-check">
              <input
                type="checkbox"
                checked={mounts.includes(m)}
                onChange={() =>
                  onChange((it) => {
                    const next: Mount[] = mounts.includes(m) ? mounts.filter((x) => x !== m) : [...mounts, m];
                    it.mount = next.length === 1 ? next[0]! : next.length ? next : 'stand';
                  })
                }
              />
              {m}
            </label>
          ))}
        </span>
      </Field>
      <Field label="material">
        <Select value={item.material} options={MATERIALS} onChange={(v) => onChange((it) => void (it.material = v as ItemDef['material']))} />
      </Field>
      <Field label="colour set">
        <Select value={item.tint ?? ''} options={['', ...Object.keys(tints)]} onChange={(v) => onChange((it) => void (it.tint = v || undefined))} />
      </Field>
      <Field label="liked spots">
        <Text value={item.ok.join(', ')} placeholder="bed, shelf.top, wall…" onChange={(v) => onChange((it) => void (it.ok = v.split(',').map((x) => x.trim()).filter(Boolean)))} />
      </Field>
      <Field label="box">
        <Select value={box} options={boxes} onChange={onBox} />
      </Field>
      <div class="ed-row">
        <button type="button" onClick={() => onMove(-1)}>
          ↑ earlier
        </button>
        <button type="button" onClick={() => onMove(1)}>
          ↓ later
        </button>
        <button type="button" class="ed-danger" onClick={onRemove}>
          Remove
        </button>
      </div>
    </div>
  );
}

function BoxFields({ box, onChange, onKumo, onRemove }: { box: BoxDef; onChange: (fn: (b: BoxDef) => void) => void; onKumo: () => void; onRemove: () => void }) {
  const looks = allArtNames().filter((n) => n.startsWith('boxes/') && n.endsWith('-closed')).map((n) => n.slice(6, -7));
  const stickers = allArtNames().filter((n) => n.startsWith('stickers/')).map((n) => n.slice(9));
  return (
    <div class="ed-card">
      <div class="ed-row">
        <Text value={box.id} onChange={(v) => onChange((b) => void (b.id = v))} />
        <Select value={box.look} options={looks} onChange={(v) => onChange((b) => void (b.look = v))} />
        <Select value={box.sticker ?? ''} options={['', ...stickers]} onChange={(v) => onChange((b) => void (b.sticker = v || undefined))} />
        <label class="ed-check">
          <input type="radio" checked={!!box.kumo} onChange={onKumo} /> Kumo
        </label>
        <button type="button" onClick={onRemove}>
          ✕
        </button>
      </div>
      <ol class="ed-order">
        {box.items.map((id) => (
          <li key={id}>{id}</li>
        ))}
      </ol>
    </div>
  );
}

/** The room drawn with the game's own renderer, with editing shapes on top. */
function RoomCanvas({
  model,
  scale,
  placed,
  overlay,
  onCanvasClick,
}: {
  model: RoomModel;
  scale: number;
  placed: Record<string, import('../core').Placement>;
  overlay: ComponentChildren;
  onCanvasClick?: (x: number, y: number) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!host.current) return;
    const view = new RoomView(model);
    const state = { ...newRoomState(), placed, open: [...model.containerByKey.keys()] };
    view.sync(state);
    host.current.replaceChildren(view.el);
    return () => view.destroy();
  }, [model, placed]);
  const [w, h] = model.size;
  return (
    <div class="ed-room" style={{ width: `${w}px`, height: `${h}px`, transform: `scale(${scale})` }}>
      <div ref={host} />
      <svg
        class="ed-overlay"
        viewBox={`0 0 ${w} ${h}`}
        width={w}
        height={h}
        onPointerDown={(e) => {
          if (!onCanvasClick) return;
          const [x, y] = svgPoint(e.currentTarget as SVGSVGElement, e);
          onCanvasClick(x, y);
        }}
      >
        <rect x={model.view[0]} y={model.view[1]} width={model.view[2]} height={model.view[3]} fill="none" stroke="#f07ba8" stroke-width="2" stroke-dasharray="4 10" />
        {overlay}
      </svg>
    </div>
  );
}

/** The room in the real game controller, with a throwaway state (no saving). */
function TestPlay({ model, onClose }: { model: RoomModel; onClose: () => void }) {
  const area = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const porch = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!area.current || !stage.current || !porch.current || !overlay.current) return;
    let c: RoomController | null = null;
    c = new RoomController(
      { area: area.current, stage: stage.current, porch: porch.current, overlay: overlay.current },
      model,
      newRoomState(),
      'unpack',
      false,
      {
        onState: () => undefined,
        onInfo: () => undefined,
        onComplete: () => {
          setDone(true);
          setTimeout(() => void c?.playArrival(), 300);
        },
        onKumo: () => undefined,
        onPlaced: () => undefined,
      },
    );
    return () => c?.destroy();
  }, [model]);
  return (
    <div class="ed-play">
      <div class="play">
        <div class="topbar">
          <button class="button button-small" type="button" onClick={onClose}>
            Close test play
          </button>
          {done && <strong>Finished!</strong>}
        </div>
        <div class="play-area" ref={area}>
          <div class="stage" ref={stage} />
          <div class="porch-slot" ref={porch} />
        </div>
        <div class="overlay" ref={overlay} />
      </div>
    </div>
  );
}

// ─── Furniture mode ─────────────────────────────────────────────────────────

const blankPiece = (): FurnitureDef => ({ format: 1, id: 'new-piece', art: 'furniture/low-shelf', mount: 'floor', depth: 40, surfaces: [] });

function FurnitureEditor() {
  const [draft, setDraft] = useState<FurnitureDef>(() => clone(furniturePieces[0] ?? blankPiece()));
  const [showOpen, setShowOpen] = useState(false);
  const [status, setStatus] = useState('');
  const [, setLoaded] = useState(0);
  const canvas = useRef<HTMLDivElement>(null);
  const update = (fn: (d: FurnitureDef) => void) => {
    const next = clone(draft);
    fn(next);
    setDraft(next);
  };
  const furnitureArt = useMemo(() => allArtNames().filter((n) => n.startsWith('furniture/')), []);
  useEffect(() => {
    const names = [draft.art, ...(draft.containers ?? []).flatMap((c) => [c.openArt, c.frontArt].filter((x): x is string => !!x))];
    void loadArt(names).then(() => setLoaded((n) => n + 1));
  }, [draft]);

  const box = artBox(draft.art) ?? [-120, -200, 240, 200];
  const pad = 60;
  const vb: Rect = [box[0] - pad, box[1] - pad, box[2] + pad * 2, box[3] + pad * 2];
  const scale = useFit(canvas, vb[2], vb[3]);
  const container = draft.containers?.[0];
  const openBox = container ? artBox(container.openArt) : undefined;
  const frontBox = container?.frontArt ? artBox(container.frontArt) : undefined;

  return (
    <div class="ed-main">
      <div class="ed-canvas-wrap">
        <div class="ed-toolbar">
          <button type="button" onClick={() => update((d) => void d.surfaces.push({ id: `top-${d.surfaces.length + 1}`, kind: 'line', x1: box[0] + 10, x2: box[0] + box[2] - 10, y: box[1] + 20 }))}>
            Add a top or shelf
          </button>
          <button type="button" onClick={() => update((d) => void d.surfaces.push({ id: `hooks-${d.surfaces.length + 1}`, kind: 'hooks', points: [[0, box[1] + 20]] }))}>
            Add hooks
          </button>
          <button type="button" onClick={() => update((d) => void (d.containers = [...(d.containers ?? []), { id: 'door', openArt: d.art, hit: [box[0], box[1], box[2], box[3]] }]))}>
            Add a container
          </button>
          {container && (
            <label class="ed-check">
              <input type="checkbox" checked={showOpen} onChange={() => setShowOpen(!showOpen)} /> show open
            </label>
          )}
        </div>
        <div class="ed-canvas" ref={canvas}>
          <svg class="ed-piece" viewBox={vb.join(' ')} width={vb[2] * scale} height={vb[3] * scale}>
            <line x1={vb[0]} x2={vb[0] + vb[2]} y1="0" y2="0" stroke="#ddd5f6" stroke-width="2" />
            <line x1="0" x2="0" y1={vb[1]} y2={vb[1] + vb[3]} stroke="#ddd5f6" stroke-width="2" />
            {showOpen && container && openBox ? <Picture name={container.openArt} rect={openBox} /> : <Picture name={draft.art} rect={box} />}
            {showOpen && frontBox && container?.frontArt && <Picture name={container.frontArt} rect={frontBox} opacity={0.85} />}
            {draft.containers?.map((c, i) => (
              <g key={i}>
                <rect x={c.hit[0]} y={c.hit[1]} width={c.hit[2]} height={c.hit[3]} fill="rgba(240,123,168,.08)" stroke="#f07ba8" stroke-dasharray="6 6" stroke-width="2" />
                <Handle x={c.hit[0]} y={c.hit[1]} color="#f07ba8" r={6} onDrag={(x, y) => update((d) => void (d.containers![i]!.hit = [x, y, c.hit[0] + c.hit[2] - x, c.hit[1] + c.hit[3] - y]))} />
                <Handle x={c.hit[0] + c.hit[2]} y={c.hit[1] + c.hit[3]} color="#f07ba8" r={6} onDrag={(x, y) => update((d) => void (d.containers![i]!.hit = [c.hit[0], c.hit[1], x - c.hit[0], y - c.hit[1]]))} />
              </g>
            ))}
            {draft.surfaces.map((s, i) =>
              s.kind === 'line' ? (
                <g key={i}>
                  <line
                    class="ed-drag"
                    x1={s.x1}
                    x2={s.x2}
                    y1={s.y}
                    y2={s.y}
                    stroke={s.in ? '#f07ba8' : '#4ea3ea'}
                    stroke-width="6"
                    stroke-linecap="round"
                    onPointerDown={(e) =>
                      dragBy(e, (dx, dy) =>
                        update((d) => {
                          const l = d.surfaces[i] as LineSurfaceDef;
                          l.x1 += dx;
                          l.x2 += dx;
                          l.y += dy;
                          if (l.slots) l.slots = l.slots.map((x) => x + dx);
                        }),
                      )
                    }
                  >
                    <title>{s.id}</title>
                  </line>
                  {s.slots?.map((x) => <circle key={x} cx={x} cy={s.y} r="5" fill="#fff" stroke="#4ea3ea" stroke-width="2" />)}
                  {s.headroom !== undefined && <line x1={s.x1} x2={s.x2} y1={s.y - s.headroom} y2={s.y - s.headroom} stroke="#4ea3ea" stroke-dasharray="5 5" />}
                  <Handle x={s.x1} y={s.y} onDrag={(x, y) => update((d) => Object.assign(d.surfaces[i]!, { x1: x, y }))} r={6} />
                  <Handle x={s.x2} y={s.y} onDrag={(x, y) => update((d) => Object.assign(d.surfaces[i]!, { x2: x, y }))} r={6} />
                </g>
              ) : s.kind === 'hooks' ? (
                <g key={i}>
                  {s.points.map(([x, y], j) => (
                    <Handle key={j} x={x} y={y} color="#24a06b" r={7} onDrag={(nx, ny) => update((d) => void ((d.surfaces[i] as HooksSurfaceDef).points[j] = [nx, ny]))} />
                  ))}
                </g>
              ) : null,
            )}
          </svg>
        </div>
      </div>
      <aside class="ed-panel">
        <section>
          <h3>Piece</h3>
          <div class="ed-row">
            <Select value={draft.id} options={furniturePieces.map((p) => p.id)} onChange={(id) => setDraft(clone(furniturePieces.find((p) => p.id === id)!))} />
            <button type="button" onClick={() => setDraft(blankPiece())}>
              New
            </button>
          </div>
          <p class="ed-muted">Draw the picture with 0,0 where the piece stands (its bottom-centre), in room units.</p>
          <Field label="id">
            <Text value={draft.id} onChange={(v) => update((d) => void (d.id = v))} />
          </Field>
          <Field label="picture">
            <Select value={draft.art} options={furnitureArt} onChange={(v) => update((d) => void (d.art = v))} />
          </Field>
          <Field label="mount">
            <Select value={draft.mount} options={['floor', 'wall']} onChange={(v) => update((d) => void (d.mount = v as 'floor' | 'wall'))} />
          </Field>
          <Field label="depth on the floor">
            <Num value={draft.depth} onChange={(v) => update((d) => void (d.depth = v))} />
          </Field>
        </section>
        <section>
          <h3>Surfaces</h3>
          {draft.surfaces.map((s, i) => (
            <SurfaceFields
              key={i}
              surface={s}
              containers={(draft.containers ?? []).map((c) => c.id)}
              onChange={(fn) => update((d) => fn(d.surfaces[i]!))}
              onRemove={() => update((d) => void d.surfaces.splice(i, 1))}
            />
          ))}
        </section>
        {draft.containers && draft.containers.length > 0 && (
          <section>
            <h3>Containers</h3>
            {draft.containers.map((c, i) => (
              <ContainerFields
                key={i}
                container={c}
                furnitureArt={furnitureArt}
                onChange={(fn) => update((d) => fn(d.containers![i]!))}
                onRemove={() => update((d) => void d.containers!.splice(i, 1))}
              />
            ))}
          </section>
        )}
        <section>
          <h3>Save</h3>
          <ExportButtons kind="furniture" id={draft.id} data={draft} onStatus={setStatus} />
          <Status text={status} />
        </section>
      </aside>
    </div>
  );
}

function SurfaceFields({ surface: s, containers, onChange, onRemove }: { surface: SurfaceDef; containers: string[]; onChange: (fn: (s: SurfaceDef) => void) => void; onRemove: () => void }) {
  return (
    <div class="ed-card">
      <div class="ed-row">
        <Text value={s.id} onChange={(v) => onChange((x) => void (x.id = v))} />
        <span class="ed-muted">{s.kind}</span>
        <button type="button" onClick={onRemove}>
          ✕
        </button>
      </div>
      {s.kind === 'line' && (
        <>
          <Field label="x1, x2, y">
            <span class="ed-quad">
              <Num value={s.x1} onChange={(v) => onChange((x) => void ((x as LineSurfaceDef).x1 = v))} />
              <Num value={s.x2} onChange={(v) => onChange((x) => void ((x as LineSurfaceDef).x2 = v))} />
              <Num value={s.y} onChange={(v) => onChange((x) => void ((x as LineSurfaceDef).y = v))} />
            </span>
          </Field>
          <Field label="slots (x)">
            <NumList value={s.slots} onChange={(v) => onChange((x) => void ((x as LineSurfaceDef).slots = v))} />
          </Field>
          <Field label="headroom">
            <Num value={s.headroom} onChange={(v) => onChange((x) => void ((x as LineSurfaceDef).headroom = v > 0 ? v : undefined))} />
          </Field>
        </>
      )}
      {s.kind === 'hooks' && (
        <Field label="points">
          <span class="ed-row">
            <button type="button" onClick={() => onChange((x) => void (x as HooksSurfaceDef).points.push([0, -20]))}>
              + point
            </button>
            <button type="button" onClick={() => onChange((x) => void (x as HooksSurfaceDef).points.pop())}>
              − point
            </button>
            <span class="ed-muted">{s.points.length} hooks, drag them on the picture</span>
          </span>
        </Field>
      )}
      {(s.kind === 'floor' || s.kind === 'wall') && (
        <>
          <Field label="rect">
            <RectFields value={s.rect} onChange={(r) => onChange((x) => void ((x as typeof s).rect = r))} />
          </Field>
          <Field label="blocked">
            <span class="ed-row">
              <button type="button" onClick={() => onChange((x) => void ((x as typeof s).blocked = [...(s.blocked ?? []), [s.rect[0] + 20, s.rect[1] + 20, 100, 100]]))}>
                + blocked
              </button>
              <span class="ed-muted">{s.blocked?.length ?? 0}</span>
            </span>
          </Field>
          {(s.blocked ?? []).map((b, j) => (
            <Field key={j} label={`blocked ${j + 1}`}>
              <RectFields
                value={b}
                onChange={(r) =>
                  onChange((x) => {
                    const area = x as typeof s;
                    area.blocked = (area.blocked ?? []).map((bb, k) => (k === j ? r : bb));
                  })
                }
              />
            </Field>
          ))}
        </>
      )}
      {(s.kind === 'line' || s.kind === 'hooks') && containers.length > 0 && (
        <Field label="inside">
          <Select value={s.in ?? ''} options={['', ...containers]} onChange={(v) => onChange((x) => void ((x as LineSurfaceDef).in = v || undefined))} />
        </Field>
      )}
      <Field label="group">
        <Text value={s.group ?? ''} placeholder="(optional)" onChange={(v) => onChange((x) => void (x.group = v || undefined))} />
      </Field>
    </div>
  );
}

function ContainerFields({ container: c, furnitureArt, onChange, onRemove }: { container: ContainerDef; furnitureArt: string[]; onChange: (fn: (c: ContainerDef) => void) => void; onRemove: () => void }) {
  return (
    <div class="ed-card">
      <div class="ed-row">
        <Text value={c.id} onChange={(v) => onChange((x) => void (x.id = v))} />
        <button type="button" onClick={onRemove}>
          ✕
        </button>
      </div>
      <Field label="open picture">
        <Select value={c.openArt} options={furnitureArt} onChange={(v) => onChange((x) => void (x.openArt = v))} />
      </Field>
      <Field label="front picture">
        <Select value={c.frontArt ?? ''} options={['', ...furnitureArt]} onChange={(v) => onChange((x) => void (x.frontArt = v || undefined))} />
      </Field>
      <Field label="tap area">
        <RectFields value={c.hit} onChange={(r) => onChange((x) => void (x.hit = r))} />
      </Field>
    </div>
  );
}

// ─── Shell mode ─────────────────────────────────────────────────────────────

function ShellEditor() {
  const [draft, setDraft] = useState<ShellDef>(() => clone(shells[0]!));
  const [status, setStatus] = useState('');
  const [html, setHtml] = useState('');
  const canvas = useRef<HTMLDivElement>(null);
  const update = (fn: (d: ShellDef) => void) => {
    const next = clone(draft);
    fn(next);
    setDraft(next);
  };
  const folders = useMemo(() => [...new Set(allArtNames().filter((n) => n.startsWith('shells/')).map((n) => n.split('/')[1]!))], []);
  useEffect(() => {
    const names = [`shells/${draft.art}/back`, `shells/${draft.art}/front`, wallpapers[0]?.art ?? '', floors[0]?.art ?? ''];
    void loadArt(names).then(() =>
      setHtml(shellSvg(draft.art, 'back', draft.size, wallpapers[0], floors[0], 'ed') + shellSvg(draft.art, 'front', draft.size, undefined, undefined, 'ed')),
    );
  }, [draft.art, draft.size[0], draft.size[1]]);
  const [w, h] = draft.size;
  const scale = useFit(canvas, w, h);
  const model = useMemo(
    () => buildRoomModel({ room: { ...blankRoom(), shell: draft.id, boxes: [] }, shell: draft, furniture: () => undefined, artBox }),
    [draft],
  );
  const areaHandles = (i: number, r: Rect, set: (r: Rect) => void) => (
    <>
      <Handle x={r[0]} y={r[1]} r={8} onDrag={(x, y) => set([x, y, r[0] + r[2] - x, r[1] + r[3] - y])} />
      <Handle x={r[0] + r[2]} y={r[1] + r[3]} r={8} onDrag={(x, y) => set([r[0], r[1], x - r[0], y - r[1]])} />
      <text x={r[0] + 8} y={r[1] + 24} font-size="20" fill="#3d3566">
        {i}
      </text>
    </>
  );
  return (
    <div class="ed-main">
      <div class="ed-canvas-wrap">
        <div class="ed-toolbar">
          <button type="button" onClick={() => update((d) => void d.surfaces.push({ id: `wall-${d.surfaces.length + 1}`, kind: 'wall', group: 'wall', rect: [300, 300, 200, 120] }))}>
            Add a wall area
          </button>
          <button type="button" onClick={() => update((d) => void d.surfaces.push({ id: `sill-${d.surfaces.length + 1}`, kind: 'line', x1: 400, x2: 600, y: 700 }))}>
            Add a sill
          </button>
          <button type="button" onClick={() => update((d) => void (d.windows = [...(d.windows ?? []), { rect: [450, 450, 200, 200] }]))}>
            Add a window
          </button>
        </div>
        <div class="ed-canvas" ref={canvas}>
          <div class="ed-room" style={{ width: `${w}px`, height: `${h}px`, transform: `scale(${scale})` }}>
            <div class="ed-shell" dangerouslySetInnerHTML={{ __html: html }} />
            <svg class="ed-overlay" viewBox={`0 0 ${w} ${h}`} width={w} height={h}>
              <rect x={draft.view[0]} y={draft.view[1]} width={draft.view[2]} height={draft.view[3]} fill="none" stroke="#f07ba8" stroke-width="3" stroke-dasharray="4 10" />
              {areaHandles(0, draft.view, (r) => update((d) => void (d.view = r)))}
              <SurfaceShapes surfaces={model.surfaces} />
              {draft.surfaces.map((s, i) =>
                s.kind === 'floor' || s.kind === 'wall' ? (
                  <g key={i}>
                    {areaHandles(i + 1, s.rect, (r) => update((d) => void ((d.surfaces[i] as typeof s).rect = r)))}
                    {(s.blocked ?? []).map((b, j) => (
                      <g key={j}>
                        <Handle x={b[0]} y={b[1]} r={6} color="#f07ba8" onDrag={(x, y) => update((d) => void ((d.surfaces[i] as typeof s).blocked![j] = [x, y, b[0] + b[2] - x, b[1] + b[3] - y]))} />
                        <Handle x={b[0] + b[2]} y={b[1] + b[3]} r={6} color="#f07ba8" onDrag={(x, y) => update((d) => void ((d.surfaces[i] as typeof s).blocked![j] = [b[0], b[1], x - b[0], y - b[1]]))} />
                      </g>
                    ))}
                  </g>
                ) : s.kind === 'line' ? (
                  <g key={i}>
                    <Handle x={s.x1} y={s.y} r={7} onDrag={(x, y) => update((d) => Object.assign(d.surfaces[i]!, { x1: x, y }))} />
                    <Handle x={s.x2} y={s.y} r={7} onDrag={(x, y) => update((d) => Object.assign(d.surfaces[i]!, { x2: x, y }))} />
                  </g>
                ) : null,
              )}
              {(draft.windows ?? []).map((win, i) => (
                <g key={`w${i}`}>
                  <rect x={win.rect[0]} y={win.rect[1]} width={win.rect[2]} height={win.rect[3]} rx={win.round ? win.rect[2] / 2 : 6} fill="rgba(42,37,70,.18)" stroke="#2a2546" stroke-width="2" />
                  <Handle x={win.rect[0]} y={win.rect[1]} r={6} color="#2a2546" onDrag={(x, y) => update((d) => void (d.windows![i]!.rect = [x, y, win.rect[0] + win.rect[2] - x, win.rect[1] + win.rect[3] - y]))} />
                  <Handle x={win.rect[0] + win.rect[2]} y={win.rect[1] + win.rect[3]} r={6} color="#2a2546" onDrag={(x, y) => update((d) => void (d.windows![i]!.rect = [win.rect[0], win.rect[1], x - win.rect[0], y - win.rect[1]]))} />
                </g>
              ))}
              <Handle x={draft.door[0]} y={draft.door[1]} r={12} color="#ffdf85" onDrag={(x, y) => update((d) => void (d.door = [x, y]))} />
              <Handle x={draft.kumo[0]} y={draft.kumo[1]} r={12} color="#ffffff" onDrag={(x, y) => update((d) => void (d.kumo = [x, y]))} />
            </svg>
          </div>
        </div>
      </div>
      <aside class="ed-panel">
        <section>
          <h3>Shell</h3>
          <div class="ed-row">
            <Select value={draft.id} options={shells.map((s) => s.id)} onChange={(id) => setDraft(clone(shells.find((s) => s.id === id)!))} />
          </div>
          <p class="ed-muted">Pink dashed: the part shown whole on screen ("view"). Yellow dot: the door. White dot: where Kumo floats.</p>
          <Field label="id">
            <Text value={draft.id} onChange={(v) => update((d) => void (d.id = v))} />
          </Field>
          <Field label="picture folder">
            <Select value={draft.art} options={folders} onChange={(v) => update((d) => void (d.art = v))} />
          </Field>
          <Field label="view">
            <RectFields value={draft.view} onChange={(r) => update((d) => void (d.view = r))} />
          </Field>
        </section>
        <section>
          <h3>Surfaces</h3>
          {draft.surfaces.map((s, i) => (
            <SurfaceFields key={i} surface={s} containers={[]} onChange={(fn) => update((d) => fn(d.surfaces[i]!))} onRemove={() => update((d) => void d.surfaces.splice(i, 1))} />
          ))}
        </section>
        <section>
          <h3>Windows</h3>
          {(draft.windows ?? []).map((win, i) => (
            <div key={i} class="ed-row">
              <RectFields value={win.rect} onChange={(r) => update((d) => void (d.windows![i]!.rect = r))} />
              <label class="ed-check">
                <input type="checkbox" checked={!!win.round} onChange={() => update((d) => void (d.windows![i]!.round = !win.round))} /> oval
              </label>
              <button type="button" onClick={() => update((d) => void d.windows!.splice(i, 1))}>
                ✕
              </button>
            </div>
          ))}
        </section>
        <section>
          <h3>Save</h3>
          <ExportButtons kind="shell" id={draft.id} data={draft} onStatus={setStatus} />
          <Status text={status} />
        </section>
      </aside>
    </div>
  );
}
