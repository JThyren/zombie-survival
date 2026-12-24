# Emberglyph: game design

*Emberglyph is a working title.*

A neon fantasy parkour action game for phones, in 3D. One thumb steers; the
other draws moves in light to jump, dash and cast spells. **The player invents
the gestures.**

There are two prototypes:

- **The parkour sandbox** (`sandbox.html`) is where the game is heading: real
  3D, a stick-figure skeleton, and movement as the main pleasure.
- **The arena** (`index.html`) was the first version: 2D, waves of monsters,
  levelling up and permanent upgrades. Its rules are kept to bring back once
  moving around feels right. Everything from "Dash and Jump are different
  tools" down describes it.

## What makes it different

Most phone action games put a cluster of buttons under the right thumb. Here
there are no buttons. You decide that a spiral means Nova and a quick flick
means Dash, and the game learns your handwriting. Finding a new rune during a
run means stopping to decide how *you* will draw it.

Everything else should protect that idea. If a feature would work just as well
with buttons, it is probably not the feature to build next.

## Decisions so far

| Question | Decision | Why |
| --- | --- | --- |
| Movement | 3D parkour: crevices, walls, ledges | The first version felt flat and stiff; moving should be fun before anything else is added |
| Order of work | Movement with a stick figure first, models later | Cheap to change while the feel is being found |
| Camera | Follows behind by itself; high angle as an option | Both thumbs are busy, so nobody can steer it. To be settled by playing |
| Gestures | Players draw their own shapes | The hook of the game |
| Structure | Short runs with permanent upgrades | Suits a phone and needs less content to be fun |
| Setting | A realistic city of the future on a rainy night | You run on real rooftops; neon only comes from signs, windows and traffic. Glowing blocks were tried and rejected. The playable version has two roofs with an alley between them (`src/motion/rooftops.ts`); the long course in `src/motion/course.ts` only lives on in the tests until it is rebuilt as rooftops |
| Joystick | Left or right, set by the player | Both hands are supported equally |
| Platform | Web first, one HTML file | Playable on any phone straight away; can be wrapped as an app later |

## The parkour sandbox

### Three moves are drawn, the rest happen by themselves

| Drawn | On the ground | In the air | On a wall |
| --- | --- | --- | --- |
| **Jump** (flick up) | Jump; held, it floats further | Flip, once per flight | Kick off to the other side |
| **Dash** (flick right) | Burst of speed; jump out of it for the longest leap | Air dash; homes in on lanterns, which give the dash back | Dash off along it |
| **Slide** (flick down) | Slide under beams and down ramps; jump out of it for a long leap | Dive, then roll out of the landing | |

Vaulting, wall running, climbing, pulling up over ledges and rolling out of big
falls need no gesture. They follow from where you run and how fast.

### What makes it feel kinetic

- **Moves are cast mid-stroke.** A flick counts after about 5 mm, before the
  finger lifts, and one stroke can chain several: up, then right, is a jump and
  a dash. If two shapes begin the same way, they wait for the lift instead.
- **Flow.** Every move that leads into another adds speed, up to 40%. Stopping
  loses it.
- **Forgiveness.** A jump counts slightly after the edge or slightly before the
  landing. Walls draw you in, and ledges are caught if you fall a little short.
- **The skeleton has no recorded animations.** Each pose is worked out from
  what the body is doing, springs carry it from one pose to the next, and hands
  and feet are placed on the walls and edges they touch. A real character model
  can later be hung on the same skeleton.

### What the colours mean

Violet: run along it. Gold: vault it. Green: climb it. Red: slide under it.
Blue slope: slide down it.

### Questions for playtesting

1. Is the camera behind or from above the better one?
2. Which feel settings are right? The menu has sliders and a button that copies them.
3. Which move is missing? Candidates: grappling to a point, swinging on a bar,
   grinding along an edge, a ground slam.
4. How should fighting work at this speed? Dashing through monsters, as with
   the lanterns, is the likely start.

## Controls

- **Steering thumb:** the joystick appears wherever the thumb lands.
- **Drawing thumb:** one stroke, one rune. In the arena it casts when the thumb
  lifts; in the sandbox, as soon as the shape is clear.
- **Time slows while drawing** a longer shape, so a spiral is usable in a
  crowd. Quick flicks finish before the slowdown begins and stay instant.
- **Sparks fire on their own** at the nearest monster. Both thumbs are busy.
- A rune drawn slightly before it has recharged is cast the moment it is ready.

### Teaching the game a rune

1. Draw any shape, or accept the suggestion.
2. Draw it again. If the two don't match, start over: a shape you can't repeat
   now won't work in a fight.
3. A shape too close to another of your runes is refused, by name.

Direction matters for open shapes (flick up is not flick right). Closed shapes
work from any starting point, either way round.

## Dash and Jump are different tools

| | Passes through | Stopped by |
| --- | --- | --- |
| **Dash** | Monsters and their bolts | Ground shockwaves, wells |
| **Jump** | Monsters, shockwaves, wells | Bolts |

Each monster asks for one of them, and always shows what it is about to do.

| Monster | Behaviour | Answer |
| --- | --- | --- |
| Shade | Drifts towards you | Keep moving |
| Gnaw | Crouches, then pounces in a line | Sidestep or dash |
| Hexer | Keeps its distance, throws slow bolts | Dash through |
| Golem | Raises its fists, sends out a shockwave | Jump over |
| The Hollow King | Shockwaves, fans of bolts, reinforcements | All of it |

## Runes

A run starts with Dash and Jump. Up to four more are found on the way, each with
three levels.

| Rune | Effect | Suggested shape |
| --- | --- | --- |
| Dash | Streak forward | Flick right |
| Jump | Leap, landing with a small slam | Flick up |
| Nova | Burst that throws monsters back | Circle |
| Chain bolt | Lightning from monster to monster | Z |
| Frost | Freeze everything nearby | Peak |
| Ward | Shield that swallows a hit | V |
| Starfall *(unlock)* | Stars on the thickest crowd | Spiral |
| Wisps *(unlock)* | Burning spirits circle you | Infinity |

## A run

Survive for 4:30, then face the Hollow King. Monsters drop soul light; each
level offers three powers to choose from: new runes, stronger runes, or perks
such as Split spark and Afterburn. The first choice is always between runes.

Win or lose, a run pays **embers**, spent in the **Sanctum** on permanent
upgrades and on unlocking Starfall and Wisps.

### Balance targets

Checked with `npm run balance`, where bots of three skill levels play many runs.

- A clumsy first run lasts over two minutes.
- A skilled player with no upgrades reaches the king sometimes and rarely wins.
- With everything bought, a skilled player wins most runs.

Bots don't misdraw under pressure the way people do, so real players will find
it somewhat harder.

## Look and sound

Dark flagstones and standing stones, with everything alive outlined in light.
You and your runes are cool colours and gold; **anything that can hurt you is
pink, red or violet**. All art and sound is generated in code.

## Where it could go next

Roughly in order of how much each would add:

1. **Settle the movement** in the sandbox, then bring monsters, levels and
   spells from the arena into it.
2. **Playtest the runes.** Which shapes do people choose? Which get misread?
3. **Combos.** Two runes in quick succession become something new, such as
   Jump then Nova for a meteor slam.
4. **Character and world models**, once the moves they need are known.
5. **Relics.** Rare finds that change how a rune behaves.
6. **Music** that builds with the crowd.
7. **Phone app.** Wrap the build for the App Store and Google Play.
