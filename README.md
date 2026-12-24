# Emberglyph

*Working title.* A neon fantasy action game for phones. Steer with one thumb;
with the other, draw runes you design yourself to dash, jump and cast spells.

The design, and the reasoning behind it, is in [docs/DESIGN.md](docs/DESIGN.md).

## Run it

```sh
npm install
npm run dev      # then open the network address it prints on your phone
npm run build    # writes the whole game to dist/index.html
```

On a computer: WASD or arrow keys to walk, draw with the mouse. Space jumps,
Shift dashes, 1-4 cast the runes you have found, P pauses.

## Check it

```sh
npm test         # rune recognition and game rules
npm run balance  # bots play many runs and report how far they get
```

## Find your way around

| Path | What is there |
| --- | --- |
| `src/gestures/` | Recognising strokes, and the player's rune book |
| `src/game/` | The rules: world, monsters, runes, perks, permanent upgrades |
| `src/render/` | Drawing: sprites, the arena, the heads-up display |
| `src/input/` | Joystick and stroke capture |
| `src/ui/` | Menus, cards and the rune-drawing screen |
| `src/main.ts` | Ties it together: game loop, lessons, sound cues |
| `test/bot.ts` | The stand-in player used for balancing |

The game rules never touch the screen, so they can be tested and simulated
without a browser.

Fonts: Grenze and Grenze Gotisch, under the SIL Open Font License.
