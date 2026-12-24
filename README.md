# Emberglyph

*Working title.* A parkour action game for phones, on the rooftops of a rainy city of
the future. Steer with one
thumb; with the other, draw gestures you design yourself to jump, dash and cast
spells.

Right now there are two prototypes: a **3D parkour sandbox** on two rooftops, for
getting the movement and the look right, and an earlier **2D arena** with
monsters, levelling and upgrades.

The design, and the reasoning behind it, is in [docs/DESIGN.md](docs/DESIGN.md).

## Run it

```sh
npm install
npm run dev          # then open the network address it prints on your phone:
                     #   /sandbox.html is the parkour sandbox, / is the arena
npm run build        # writes the sandbox to dist/sandbox.html
npm run build:arena  # writes the arena to dist/index.html
```

On a computer: WASD or arrow keys to run, draw with the mouse. Space jumps,
Shift dashes. In the sandbox C slides and R restarts; in the arena 1-4 cast the
runes you have found and P pauses.

The game plays on two rooftops in the rain. `/rooftop.html` draws one still picture of them, for
judging the look (its options are listed in `src/view/night/still.ts`).

## Check it

```sh
npm test         # gestures, movement, a full run of the course, game rules
npm run balance  # bots play many runs and report how far they get
```

## Find your way around

| Path | What is there |
| --- | --- |
| `src/gestures/` | Recognising strokes, casting mid-stroke, and the player's rune book |
| `src/motion/runner.ts` | How the character moves: running, jumping, walls, ledges |
| `src/motion/rig.ts` | The skeleton and its animation |
| `src/motion/rooftops.ts` | The two roofs and everything on them, for both the scene and the movement |
| `src/motion/course.ts` | The older, longer obstacle course, now only used by the tests |
| `src/motion/pilot.ts` | A scripted run of the course, used for the demo and as a test |
| `src/view/` | Camera, the runner's body, water and other effects |
| `src/view/night/` | The city: roofs, towers, signs, rain, and the lens that draws it all |
| `src/sandbox/` | The sandbox: menu, sliders, sounds, game loop |
| `src/game/` | The arena's rules: world, monsters, runes, perks, permanent upgrades |
| `src/render/` | The arena's drawing: sprites, the arena, the heads-up display |
| `src/input/` | Joystick and stroke capture |
| `src/ui/` | Menus, cards and the rune-drawing screen |
| `src/main.ts` | Ties the arena together: game loop, lessons, sound cues |
| `test/bot.ts` | The stand-in player used for balancing |

Rules and movement never touch the screen, so they can be tested and simulated
without a browser.

Fonts: Chakra Petch, Grenze and Grenze Gotisch, under the SIL Open Font License. Other
borrowed material is listed in [docs/CREDITS.md](docs/CREDITS.md).
