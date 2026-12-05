# Sky Room ☁️📦

A cozy unpacking-and-arranging game in a little town on the clouds, made by KumoPlay. New residents are moving in. For each one, open their moving boxes, take out their things one by one, and find each a home in their room. Their story is told by their belongings alone. When the room is done, a short wordless scene shows them arriving home. A room takes about three to five minutes. Afterwards, My Room is yours to decorate however you like.

- Runs in phone and computer browsers, upright or sideways. Installable ("Add to Home Screen") and playable offline after the first visit.
- No server, no accounts, no ads, no purchases, no links out, no data collection, no chat. Progress is saved in the player's own browser.
- Cozy by design: no timer, no score, no failure. Things can go anywhere they fit. When the last box is empty, a soft glow shows anything that would rather be somewhere else, and the hint button shows where.
- Almost no words: buttons are pictures.

Play: <https://kumoplay.github.io/sky-room/>

More KumoPlay games: [Peek-a-Kumo](https://kumoplay.github.io/games/peek-a-kumo/), a cozy hidden-object game, [Bubble Pop](https://kumoplay.github.io/games/bubble-pop/), a cozy pocket fidget toy, [Kumo Farm](https://kumoplay.github.io/games/kumo-farm/), a cozy farm on a floating cloud island, and [Kumo Café](https://kumoplay.github.io/games/kumo-cafe/), a cozy café in the clouds. See them all at <https://kumoplay.github.io>.

## Run it

You need [Node.js](https://nodejs.org) 22.12 or newer (the deployment uses Node 24).

```sh
npm install
npm run dev
```

Open <http://localhost:5173/sky-room/>.

### Try it on your phone (same Wi-Fi)

```sh
npm run dev:phone
```

The terminal prints a line like `Network: http://192.168.1.23:5173/sky-room/`. Type that address into the phone's browser. The phone and the computer must be on the same Wi-Fi; if the computer asks whether Node may accept incoming connections, allow it.

Over this plain `http` address, browsers switch off a few things that only work on `https`: installing to the home screen, offline play, one-tap "Copy backup code" and the request to keep storage. They all work on the real site.

In the development server only, `window.skyRoom` in the browser console gives the open room's model, its controller and `solve()` (the solver's layout), for poking around.

## Check it

```sh
npm test          # game rules, saving, content checks, sounds, and "every room can be finished"
npm run build     # type-check, then build into dist/
npm run preview   # serve the built game at http://localhost:4173/sky-room/ (offline support works here)
```

The most important test is `src/content/completable.test.ts`. For every room it unpacks the boxes in order and finds a liked spot for each thing by dragging it there with the game's own drop code, then plays the same moves through the game's rules until the room says "complete". `src/content/content.test.ts` checks that every picture, surface, unlock and arrival a room names exists.

## Deploy

Every push to `main` runs the tests, builds the game and publishes it to GitHub Pages with `.github/workflows/deploy.yml`. The repository's Pages source must be set to "GitHub Actions" (on GitHub's free plan, Pages needs the repository to be public). If a test fails, nothing is published.

The game is served from `/sky-room/`. That path is set once, as `base` in `vite.config.ts`.

## Where things are

| Folder | What is in it |
| --- | --- |
| `src/content/rooms/` | **One file per room** (`<id>.json`), as the room editor writes it. |
| `src/content/furniture/` | One file per piece of furniture: its picture and the surfaces things go on. |
| `src/content/shells/` | One file per room shell: floor, walls, sills, door, windows. |
| `src/content/` | `myroom.json` (My Room's starter set and the Kumo keepsakes), `wallpapers.json`, `floors.json`, `colors.ts` (colour sets), `format.ts` (every file format, with comments). |
| `src/art/` | **Every picture**, one SVG per file. Swap a file and keep its name. `src/art/index.ts` lists the naming rules. |
| `src/i18n/` | **Every word** the player reads or hears from a screen reader (`en.ts`). |
| `src/core/` | The game rules in plain TypeScript, with tests next to them. No drawing code. |
| `src/core/placement.ts` | Where things can go and where a dragged thing lands (snapping). |
| `src/core/room.ts` | Boxes, taking out, placing, flipping, the glow, completion, restoring a saved room. |
| `src/core/myroom.ts` | My Room: unlocks, furniture moves, putting things away. |
| `src/core/solver.ts` | "Can this room be finished?" (tests and editor). |
| `src/core/gestures.ts` | Fingers and mouse → tap, drag, pan, pinch. |
| `src/core/save/` | The save format, upgrades for old saves, and backup codes. |
| `src/render/` | Drawing a room, the box porch, the held thing, the camera, the arrival scene, photos. |
| `src/ui/` | The screens (Preact and plain CSS). `ui/play/controller.ts` runs a room, `ui/myroom/decor.ts` runs My Room. |
| `src/editor/` | The room editor (developer tool, not part of the game). |
| `src/sound/` | Sounds made in code (`recipes.ts`), the synth (`synth.ts`), calm music (`music.ts`). |
| `src/platform/` | Browser things: storage, home-screen install, offline support, gesture blocking. |
| `tools/` | The editor's "Save into project" (dev server only). |
| `public/` | The app icons. |

## How a room works

- **Boxes** wait on a cloud porch outside the room. Tap a box to open it, tap again to take out the next thing (in the order the room file lists). One thing is out at a time; it floats above its box until it is dragged into the room.
- **Dragging.** On touch screens the thing floats above the finger so it is never hidden; with a mouse it stays where it was grabbed. A faint ghost shows exactly where it will land; letting go there settles it with a tiny bounce and a sound that depends on its material. Letting go somewhere impossible sends it back.
- **Surfaces.** Things stand on lines (tops, shelves, sills, the inside of a chest), on the floor, hang on hooks, hang on walls, or lie flat on the floor (rugs). Lines can have fixed slots and a headroom (the tallest thing that fits under the shelf above). Neighbours slide apart instead of overlapping; nothing covers a window or door; nothing stands on the floor behind furniture (it would be hidden); things on wall shelves keep clear of pictures.
- **Containers** (chests, cabinets, drawers) open and close with a tap, or by holding a thing over them for a moment. Things inside are hidden while closed.
- **Tap** a placed thing to flip it. **Undo** goes back one step.
- **Zoom.** Pinch, or scroll with a mouse; drag empty space to look around. A press only becomes a drag once the finger moves a few pixels; a second finger before that makes it a pinch, and nothing moves. Dragging near the edge of a zoomed room scrolls it.
- **The rules only matter at the end.** Each thing has generous "liked spots". When the last box is empty, anything not in one glows softly (a closed container glows for what is inside). The hint button gently shows where the thing in hand, or a glowing one, likes to go. When every thing is somewhere it likes, the room is complete.
- **Kumo** hides in one box per room and peeks over the rim now and then: tap Kumo to find it. If its box is emptied first, the box stays on the porch (even in finished rooms) until Kumo is found. Finding Kumo is optional and gives a Kumo keepsake for My Room.
- **The arrival.** The resident comes in at the door, walks to their spot (or sits down), a heart pops up, and their room's moment plays: rain outside, the night sky, a warm loaf, paint hearts or petals. Their favourite thing sparkles, and turns into its "-done" picture if there is one (Rin's canvas becomes a painting of her new room). A tap skips the scene; with "reduce motion" on it is a few soft fades. Afterwards the resident lives in the room.
- **Saving inside a room.** Every change is saved, so closing the game and coming back continues exactly there, thing in hand included. If an update changes a room file, things stay where they were when that still works, settle nearby when the room changed a little, and go back into their box otherwise.
- **Finished rooms** can be rearranged freely (no glow), and have a photo button.
- **Opening rooms.** Room 1 is open from the start; finishing a room opens the next. This is worked out from what was finished, so new rooms slot in by themselves.

## My Room

My Room opens after the first finished room. It starts with a bed, a shelf and a few starter things. Its drawer has three tabs: things, furniture, and wallpaper & floor.

- Drag a tile into the room (or tap it, and it goes somewhere free). Unlocked things can be placed as many times as you like, up to 120 things and 16 pieces of furniture.
- Drag furniture to move it; everything on it moves along. Tap furniture to flip it (and everything on it). Tap a chest or cabinet to open it.
- Drop a thing or a piece on the drawer to put it away.
- Each finished room adds what its file lists under `unlocks`: a few of its things, a piece of furniture, a wallpaper or floor. Each Kumo found adds one Kumo keepsake (in room order, from `kumo` in `myroom.json`). The finish card shows what is new.
- Things in My Room are saved by reference (`"rainy-attic/frog-plush"`), so better art for a thing shows up in My Room too. If an update removes a thing, it is kept in the save but not drawn, so nobody's room is ever emptied.

## Photo mode

Finished rooms and My Room have a camera button. The buttons step away and a shutter button saves the room as a PNG (about 2000 pixels wide, with the resident and Kumo if found) as a plain download. If a browser refuses the download, the photo is shown on screen to be saved with a long press.

## The room editor

```sh
npm run editor
```

This opens <http://localhost:5173/sky-room/editor.html>. The editor only exists in the development server; it is not built into the game or the offline download. It has three modes:

- **Room**
  - Pick a room, start a **New** one, or **Open file…**.
  - Set the shell, wallpaper, floor and resident.
  - **Furniture:** add pieces from the list, then drag them on the picture ("Move furniture") or type their numbers. A piece's `y` is where it stands.
  - **Things:** "add a thing" picks its picture from `src/art/items/`. For the selected thing, set its width (leave empty to use the picture's own width), mount (stand, hang, lie), material, colour set and box. ↑/↓ moves it earlier or later in its box.
  - **Liked spots:** choose "Liked spots (click surfaces)", select a thing, then click surfaces on the picture to add or remove them. Green surfaces are liked. In the text box you can also use whole pieces ("bed"), shell surfaces ("floor", "sill") or groups ("wall", every wall area).
  - **Boxes:** look, sticker, which one hides Kumo (exactly one), and the order things come out.
  - **Unlocks** for My Room, and the **Arrival**: the beat, standing or sitting, the favourite thing, and the spot ("Set arrival spot", then click: the feet when standing, the hips when sitting).
  - **Check** lists problems in plain words and runs the solver. **Test play** plays the room in the real game with a throwaway save, arrival scene included.
- **Furniture:** pick a piece or start a new one. Add tops or shelves (drag their ends, or the whole line), hooks (drag the dots), slots and headroom, and containers (open picture, front picture, tap area; "show open" previews it).
- **Shell:** the floor and wall areas and the parts nothing may cover (drag the corners), sills, windows (for rain and night in arrival scenes), the door (yellow dot), Kumo's spot (white dot) and the view (the pink dashed area that fits on screen; the roof and island outside it may be cut off on small screens).

Each mode saves with **Save into project** (writes the JSON file into `src/content/…` directly), **Download .json** or **Copy**.

### Adding a room

1. Draw the pictures:
   - the resident's things in `src/art/items/<room-id>/` (see "Adding a thing");
   - any new furniture in `src/art/furniture/`, and set it up in the editor's Furniture mode;
   - a new shell in `src/art/shells/<shell-id>/` (`back.svg` and `front.svg`), set up in Shell mode, or reuse one;
   - the resident in `src/art/residents/<id>/`: `stand.svg` (0,0 at the feet), `sit.svg` (0,0 at the seat under the hips) and `face.svg` (viewBox 0 0 100 100, for the town);
   - a wallpaper or floor tile if you like (add it to `wallpapers.json` or `floors.json`), and box stickers in `src/art/stickers/`.
2. `npm run editor`, Room mode, **New**. Set the shell and furniture, add the things, mark their liked spots, fill the boxes, pick Kumo's box, the unlocks and the arrival.
3. **Check** until it says the room can be finished, **Test play** it, then **Save into project**.
4. `npm test`, then push. The room appears in the town after the rooms before it (`order`).

### Adding a thing

1. Draw `src/art/items/<room-id>/<id>.svg` at its real size in room units (a room is about 1000 units wide; a frog plush is about 86 × 78). Standing things touch the bottom of their viewBox; hanging things hang from the top-centre of it. Use plum outlines and flat colours, no text.
2. For a recoloured copy of the same picture, mark its colourable parts as `var(--c1, …)`, `var(--c2, …)` and `var(--c3, …)` and give the thing a `tint` (sets in `src/content/colors.ts`).
3. Add it in the editor (or to the room file), with its mount, material and liked spots, and put it in a box.

### Adding furniture

1. Draw `src/art/furniture/<id>.svg` in room units with 0,0 where it stands (its bottom-centre). A container needs `<id>-open.svg` (drawn instead while open) and optionally `<id>-front.svg` (drawn in front of the things inside, like a chest's front panel), with the same origin.
2. Editor, Furniture mode, **New**: pick the picture, set floor or wall, draw its surfaces and containers, **Save into project**.

## File formats

The comments are only for this explanation; real files are plain JSON. `src/content/format.ts` describes every field.

```jsonc
// src/content/rooms/rainy-attic.json
{
  "format": 1, "id": "rainy-attic", "order": 1, "name": "Rainy-Day Attic",
  "shell": "attic", "wallpaper": "raindrops", "floor": "honey-boards",
  "resident": { "id": "mimi", "name": "Mimi" },
  "furniture": [ { "id": "bed", "piece": "small-bed", "x": 760, "y": 1042 } ],
  "items": [
    { "id": "frog-plush", "art": "items/rainy-attic/frog-plush", "mount": "stand", "material": "fabric",
      "ok": ["bed", "shelf", "chest", "floor"] },             // a piece, a surface ("bed.top") or a shell surface/group
    { "id": "umbrella", "art": "items/rainy-attic/umbrella", "mount": ["stand", "hang"], "material": "fabric", "ok": ["rail", "floor"] }
  ],
  "boxes": [ { "id": "bedroom", "look": "wide", "sticker": "bed", "items": ["frog-plush"], "kumo": true } ],  // first listed comes out first
  "unlocks": { "items": ["frog-plush"], "furniture": ["toy-chest"], "wallpapers": ["raindrops"], "floors": [] },
  "arrival": { "beat": "rain", "pose": "sit", "spot": [700, 940], "favorite": "frog-plush" }
}

// src/content/furniture/low-shelf.json (positions relative to the piece's bottom-centre)
{
  "format": 1, "id": "low-shelf", "art": "furniture/low-shelf", "mount": "floor", "depth": 40,
  "surfaces": [
    { "id": "top", "kind": "line", "x1": -116, "x2": 116, "y": -212 },
    { "id": "middle", "kind": "line", "x1": -100, "x2": 100, "y": -112, "slots": [-66, 0, 66], "headroom": 84 }
  ]
}
// A container: "containers": [{ "id": "lid", "openArt": "furniture/toy-chest-open", "frontArt": "furniture/toy-chest-front", "hit": [-90, -134, 180, 134] }]
// and its surfaces say "in": "lid". Hooks: { "id": "pegs", "kind": "hooks", "points": [[-70, -28], [0, -28]] }.

// src/content/shells/attic.json
{
  "format": 1, "id": "attic", "size": [1000, 1250], "view": [16, 26, 968, 1196], "art": "attic",
  "surfaces": [
    { "id": "floor", "kind": "floor", "rect": [72, 996, 856, 114] },
    { "id": "wall", "kind": "wall", "rect": [80, 430, 840, 540], "blocked": [[76, 734, 130, 262]] },
    { "id": "wall-high", "kind": "wall", "group": "wall", "rect": [330, 244, 340, 176] },
    { "id": "sill", "kind": "line", "x1": 560, "x2": 720, "y": 706 }
  ],
  "kumo": [905, 1168], "door": [140, 994], "windows": [{ "rect": [545, 505, 190, 190], "round": true }]
}
```

| Field | Meaning |
| --- | --- |
| `mount` | `stand` (rests its bottom on a line or the floor), `hang` (hangs from its top-centre on a wall or hook), `lie` (flat on the floor, under everything), or a list. |
| `material` | `wood`, `fabric`, `glass`, `paper`, `metal` or `ceramic`: the sound it makes when put down. |
| `ok` | Where it likes to go. Be generous: these only decide the soft glow at the end. |
| `w` | Width in room units; leave out to use the picture's own width. |
| `depth` | How deep a floor piece is, front to back. |
| `beat` | `rain`, `night`, `bake`, `paint` or `bloom`. Rain and night need `windows` in the shell. |
| `view` | The part of the shell that must fit on screen. |

## Tuning

| What | Where |
| --- | --- |
| Snapping: how far things slide, overlap, how near a drop must be | `PLACEMENT` in `src/core/placement.ts` |
| Lift above the finger, fingertip size, zoom range, how long to hover to open a chest | the constants at the top of `src/ui/play/controller.ts` (and `src/ui/myroom/decor.ts`) |
| What counts as a tap, a drag or a pinch | `defaultGestureOptions` in `src/core/gestures.ts` |
| How often Kumo peeks | the constants at the top of `src/render/porchView.ts` |
| Arrival walking speed | `WALK_SPEED` in `src/render/arrival.ts` |
| My Room limits | `MY_ROOM_LIMITS` in `src/core/myroom.ts` |

Run `npm test` afterwards: the "can be finished" test catches changes that would leave a thing with nowhere to go.

## Swapping in better art

Replace an SVG in `src/art/` and keep its file name. Nothing else changes. Keep the same viewBox size for furniture and shells (their surfaces are measured in it); things may change shape, since their size comes from the room file's `w` (or the viewBox width). Keep pictures flat for phones: no gradients, no filters and no `id` attributes.

The home-screen icons in `public/` were exported from `src/art/app/icon.svg`; `public/favicon.svg` is the same picture with rounded corners. After changing the icon:

```sh
rsvg-convert -w 512 -h 512 src/art/app/icon.svg -o public/icon-512.png
rsvg-convert -w 192 -h 192 src/art/app/icon.svg -o public/icon-192.png
rsvg-convert -w 180 -h 180 src/art/app/icon.svg -o public/apple-touch-icon.png
rsvg-convert -w 32 -h 32 public/favicon.svg -o public/favicon-32.png
```

## Text and languages

All text is in `src/i18n/en.ts`. Room and resident names come from their room files, and a language can rename them by id under `rooms` and `residents`. To add Thai, copy `en.ts` to `th.ts`, translate the values, and choose it in `src/i18n/index.ts`. Words in `{curly braces}` are filled in by the game and must stay. The Nunito font has no Thai letters, so Thai also needs a font added in `src/ui/styles.css`.

## Sounds and music

Sounds are made in code with the Web Audio API, no audio files: `src/sound/recipes.ts` has one recipe per material and moment, each rolled with slight random changes so no two placements sound the same. `recipes.test.ts` checks that nothing gets too loud, sharp or long. Nothing plays until the first tap. Calm music (a slow music box, `src/sound/music.ts`) is off by default and can be switched on in Settings. Sound follows the iPhone silent switch.

## How saving works

- Progress (finished rooms, rooms in progress, Kumo finds, My Room, settings) is saved in IndexedDB (database `sky-room`), with a mirror in localStorage (`sky-room.save`). On load the newest good copy wins, and a copy of the last save that loaded fine is kept as a backup.
- Every saved name starts with `sky-room`, and the service worker only covers `/sky-room/` with cache names starting `sky-room`, so the KumoPlay games that share kumoplay.github.io never touch each other's saves or caches.
- The game asks the browser to keep its storage (after the first thing is put down) and, once a room is finished, gently suggests "Add to Home Screen": some browsers, Safari on iPhone in particular, may clear a website's storage after a while without visits.
- Settings has a backup code (copy, or save as a file) and a way to load one, to move progress to another device. A backup code from another KumoPlay game is recognised and politely refused. "Reset progress" asks first and needs a press-and-hold.
- A second tab takes over politely: the older tab stops saving, so two tabs never overwrite each other.

### Changing the save format

When the shape of the saved progress changes (`SaveState` in `src/core/progress.ts`):

1. Raise `SAVE_VERSION` in `src/core/save/schema.ts` by one.
2. Add a step under the old version number in `src/core/save/migrations.ts`. It receives the old shape and returns the new one.
3. Add a test with an example of the old save in `src/core/save/save.test.ts`.

Old saves are upgraded step by step when they load, and loaded data is checked and repaired (`normalizeState`), so a damaged save, a removed room or a removed thing cannot crash the game or empty My Room.

## Offline and install

`vite-plugin-pwa` builds a service worker that keeps a copy of the whole game on the device (about 0.6 MB). The first visit only downloads the town; each room's pictures load when the room opens, and everything else comes down quietly afterwards. When a new version has been downloaded, the town shows an "Update" button rather than changing mid-room. The web app manifest (name, colours, icons) is in `vite.config.ts`.
