# STUDY OR DIE

A pixel-art survival horror game where the monster is the examiner. It asks you questions taken from your own study notes, and knowing the answers is how you survive.

It is built with **only HTML, CSS and vanilla JavaScript**. There are no engines, frameworks or libraries, and no image or audio files. Every sprite, tile and sound is generated in code, and the whole project is about 250 KB.

## Running it

Pick either option:

```bash
# Option A: open the file directly
xdg-open index.html            # or double-click it

# Option B (recommended): a local server, needed for the microphone
python3 -m http.server 8000    # then visit http://localhost:8000
```

Speech recognition only works in a secure context (`https://` or `localhost`), which is why option B is recommended. Everything else works from `file://` too.

## Controls

| Key | Action |
|---|---|
| W A S D | Move |
| Shift | Sprint (uses stamina, and **it hears you**) |
| E | Interact: doors, items, notes, terminal, breaker, stairs, gate |
| F | Flashlight on/off (drains battery, and **it sees the beam**) |
| Q | Inventory and collected notes |
| Space | Hide in a locker, leave the locker, or stand still and **listen** for its direction |
| H | Use a first-aid kit |
| Esc | Pause (save, settings, quit) |

## The game

You wake up at a desk in the Ashgrove Institute for Accelerated Learning. The front doors are chained from the outside. The only way out is the old service gate in the basement.

**The route:** library (storage key) → storage room (fuse) → computer lab terminal (a question unlocks an access card) → security office (insert the fuse to restore power, take the basement key) → stairwell → basement → pull the gate lever and survive while it winds open.

You can do these steps in different orders. The map is full of extras along the way: a hidden passage the Examiner cannot fit through, lockers to hide in, security cameras that show which room it is in, puddles that make your footsteps louder, a blackboard that repeats something from *your* notes, and story notes scattered through the building.

### The Examiner (`js/monster.js`)

The Examiner runs on a state machine with these states: `dormant → wandering ⇄ investigating / hunting / searching / watching → chasing → attacking → (encounter) → stunned → retreating`.

- **Sight:** a vision cone with ray-cast line of sight. It spots you from further away when your flashlight is on, when you are standing in a lit room, or when your beam points at it. Suspicion builds before it gives chase, so a brief glimpse is survivable.
- **Hearing:** footsteps, sprinting, doors, alarms and the gate motor. It goes to *roughly* where it heard the noise, with an error that grows with distance.
- **Memory:** it keeps tracking you for a few seconds after losing sight, then searches the area.
- **Lockers:** if it saw you climb in, it drags you out. Otherwise it may check nearby lockers while searching.
- **Doors and floors:** it opens unlocked doors loudly, can't pass locked doors or the hidden shelf, and follows you down the stairs if it was on your trail.
- **Locating it by ear:** footsteps, breathing and its murmuring are panned left/right, quieter with distance, and muffled behind walls. A heartbeat rises as it gets close.

### The AI director (`js/ai-director.js`)

The director paces the game. It alternates build-up and relief:
- It sends the Examiner hunting when things have been quiet too long, and breaks off chases that run too long.
- It stages "presence" moments, where the Examiner stands at the end of a corridor, staring.
- It plays positional ambient sounds that hint at where the Examiner is.
- It decides **when a catch becomes a question** (there is a cooldown). Not every catch is a question; sometimes it just hurts.
- If you get 3 questions wrong in a row, it quietly slows the monster for a while.

### Question encounters

| Outcome | Effect |
|---|---|
| **Correct** | The Examiner is stunned (5–9 s by difficulty) and an escape timer appears. You also get a reward: +20% battery or full stamina. |
| **Wrong / out of time** | You lose health, the Examiner is **enraged** (faster) for a while, and you get only about a second to run. |
| **"I don't know"** | A penalty you choose: −25% battery (default), −15 health, or a shorter enrage. You still get a short escape. You are never locked out of progress. |

After every question you see the correct answer, an explanation, and **the exact passage from your notes** it came from.

You can answer by typing, by clicking an option (or pressing 1–4), or **by speaking**: press Mic, check or edit what it heard, then submit. The Examiner reads the question aloud with browser speech synthesis, delivered in fragments at slow, uneven speeds over a synthesized murmur.

## Study materials (`js/document-parser.js`)

All parsing happens in your browser, and nothing is uploaded.

| Format | How it's read |
|---|---|
| TXT, CSV, LOG | As text |
| Markdown | Syntax stripped; headings become **topics** |
| HTML | Text content; h1–h3 become topics |
| JSON | String values flattened to text |
| **PDF** | A built-in minimal PDF reader. It handles compressed (FlateDecode) streams, object streams, ToUnicode CMaps (embedded Type0 fonts) and the Tj/TJ text operators, and works out spacing from text-cursor geometry. Tested on a Chromium-printed PDF with embedded fonts. |
| **DOCX, PPTX, ODT** | A built-in ZIP reader (using the browser's `DecompressionStream`) plus XML text extraction |
| Images | OCR only if available (see below) |

The parser is honest about what it can't read:
- **Encrypted PDFs** are reported as unreadable.
- **Scanned PDFs** (no text layer) are reported as needing OCR.
- **PDFs whose fonts can't be decoded** have their gibberish text **discarded with an explanation** rather than turned into questions.
- **Files with fewer than 30 readable words** are rejected.

You can also **paste notes** directly. The Study Materials screen shows the extracted text, the number of usable sentences, detected definitions, topics, and sample questions with answers.

Full text is stored in **IndexedDB**. If that is blocked, for example in some private-browsing modes, materials are kept in memory for the session and you are told so.

### OCR

There is no OCR library in the build, to keep it lightweight and dependency-free. Images are handled like this:
1. If the browser exposes the experimental `TextDetector` API, it is used.
2. Otherwise, register your own provider: `SOD.OCR.register(async (file) => "extracted text")`. You could wrap Tesseract.js or a server.
3. If neither is available, the UI clearly says OCR is unavailable and suggests pasting the text instead.

## Question generation (`js/questions.js`)

The **local generator** runs offline, is always on, and is fully grounded in your text:

1. It builds a knowledge base: sentences, topics from headings, definitions, and key terms. Definitions are detected from patterns like "X is a…", "X refers to…", "X: …", "X - …" and "… is called X"; key terms come from the definitions plus frequent words and word pairs.
2. It produces these question types:
   - **Definition:** "what is X?", multiple choice or typed
   - **Term recall:** "which term is described as…?"
   - **Fill the gap:** a line from your notes with a key term blanked out
   - **True / false:** an original line, or the line with one key term swapped for another (the explanation quotes the original)
   - **Relationships:** "which concept is discussed together with X?", where the wrong options never appear alongside X in your notes
3. Every question stores its question text, answer, explanation, **source passage**, topic, difficulty and type.
4. **Marking:**
   - Multiple choice accepts a letter, a number, "first/second", or the spoken or typed option text.
   - True/false accepts yes/no/true/false wording.
   - Typed terms use fuzzy matching (Levenshtein distance), with tolerance set by question difficulty.
   - Typed definitions are marked by key-word overlap.
5. **Choosing questions:** unseen and previously missed questions are preferred, the mix of formats follows question difficulty, and the same passage isn't repeated back to back.

Open-ended *application* and *why* questions can't be generated honestly from templates. They need a language model, which is what the optional AI endpoint below is for.

### Optional AI endpoint

Set a URL in **Settings → AI question endpoint**. When a game starts, the game sends:

```http
POST <your url>
Content-Type: application/json

{ "material": "…your notes (up to 60k chars)…", "topic": "all", "difficulty": "normal",
  "count": 30, "types": ["mcq","short","tf","conceptual","application","relationship"] }
```

It expects this back:

```json
{ "questions": [
  { "question": "…", "format": "mcq|tf|short", "options": ["…"], "answer": "…",
    "explanation": "…", "source": "verbatim passage copied from the material",
    "topic": "…", "difficulty": "…", "type": "application" }
] }
```

**Grounding check:** a returned question is **discarded** unless its `source` passage is found in your material, and multiple-choice answers must appear in their options. AI questions are labelled "AI-generated, source-verified" in the encounter. If the endpoint fails, the game says so and falls back to the local generator. API keys belong on your server, never in the browser.

## Difficulty

Survival difficulty and question difficulty are chosen **separately**.

| Survival | What changes |
|---|---|
| Easy | Slow, half-deaf monster; extra batteries and first-aid kits; 9 s stuns; 75 s to answer |
| Normal | Balanced |
| Hard | Sharper senses, fewer supplies, 6 s stuns |
| Nightmare | Wakes almost immediately, checks lockers often, very few supplies |

| Questions | What changes |
|---|---|
| Easy | Mostly multiple choice and true/false; lenient marking |
| Normal | A mix of formats |
| Hard | Mostly typed answers; strict marking |

## Saving

- **localStorage** holds settings, game progress, and question statistics overall and per topic. Progress covers your floor and position, health and battery, inventory, notes read, items taken, door and lock states, power and gate flags, objectives and run stats.
- **IndexedDB** holds the full text of your study materials.

The game saves automatically on pickups, unlocks, floor changes and power events, and manually from the pause menu. When you continue, the Examiner restarts far away and briefly dormant, so a reload never drops you straight into a death.

## Architecture

```
index.html                 all screens and overlays (DOM), script order
styles/
  main.css                 palette tokens, pixel borders (box-shadow), buttons, inputs
  game.css                 canvas stage, notes, inventory, encounter UI
  menus.css                menu, setup, materials, settings, end screens
  effects.css              CRT scanlines, stepped transitions, animations
js/
  util.js                  namespace (window.SOD), palette, math, seeded RNG
  font.js                  hand-drawn 3x5 bitmap font for in-canvas text
  sprites.js               pixel-grid sprites (player, Examiner, items) + CSS box-shadow portraits
  world.js                 tile maps, rooms, doors, lights, objects, story notes, world state
  tiles.js                 procedural pixel painter for every tile, baked once per floor
  collision.js             AABB tile collision, DDA ray casting, line of sight, A*
  input.js                 keyboard state with edge detection
  audio.js                 Web Audio synthesis: ambience, buzz, steps, doors, monster voice,
                           breathing, chase music, heartbeat, stings, positional panning
  save-system.js           localStorage + IndexedDB
  document-parser.js       TXT/MD/HTML/JSON/PDF/DOCX/PPTX/ODT extraction, OCR hook
  questions.js             knowledge base, local generator, marking, providers, question bank
  sample-material.js       built-in SAMPLE notes (clearly labelled)
  voice.js                 speech synthesis + recognition (swappable implementations)
  inventory.js             items, inventory model, inventory panel
  player.js                movement, stamina, battery, footsteps → noise, hiding
  monster.js               the Examiner's state machine and perception
  ai-director.js           pacing, encounter timing, difficulty presets
  lighting.js              half-res darkness buffer, ray-cast shadows, stepped falloff, LOS mask
  dialogue.js              notes, question encounters, feedback
  renderer.js              frame composition, post-FX, HUD, animated menu scene
  engine.js                Game (rules, interactions, encounters, objectives) + main loop
  net.js                   multiplayer interface (offline only, see below)
  ui.js                    menu/setup/materials/settings/pause/end screens
  main.js                  boot
```

There is no `assets/` folder because there are no asset files: art and audio are generated at runtime.

**Rendering pipeline:**
- The game draws at a fixed internal resolution of **320×180** with `imageSmoothingEnabled = false`, and scales up by whole-number factors.
- Static map layers are baked once per floor.
- Lighting is drawn at half resolution with three posterised bands and ray-cast shadows, plus a line-of-sight mask so rooms you can't see stay dark.
- The main loop uses `requestAnimationFrame` with delta time. A frame takes about 3 ms to render in Chromium.

## Multiplayer (not in this build)

Co-op needs a server that owns the monster and shared world state. `js/net.js` defines the interface (`OfflineSession`, plus a `WebSocketSession` transport skeleton) and documents the planned messages: join, player state, peers, monster, shared encounters, answers, revives and world sync. **The game does not simulate other players.** The interface is there so networking can be added without rewriting gameplay.

## Known limitations

- **PDF:** the PDF reader is deliberately small. Unusual encodings (LZW streams, some custom fonts) are reported, not guessed. Spacing comes from estimated glyph widths, so rare joins or splits can occur. You can check everything in the preview.
- **Speech:** speech recognition depends on the browser. Chrome and Edge support it (Chrome sends audio to Google's service); Firefox does not. Typing always works.
- **Voice output:** speech-synthesis audio can't be routed through Web Audio, so the "distortion" comes from the delivery (fragments, pacing, pitch) and a synthesized murmur layered underneath.
- **Mobile:** keyboard is the primary input. The menus work on phones, but movement needs a keyboard.
