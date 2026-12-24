# Emberglyph: game design

*Emberglyph is a working title.*

A neon fantasy action game for phones. One thumb steers a hooded mage; the
other draws runes in light to dash, jump and cast spells. **The player invents
the runes.**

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
| Camera | Top-down, slightly angled | One thumb can steer freely in every direction |
| Gestures | Players draw their own shapes | The hook of the game |
| Structure | Short runs with permanent upgrades | Suits a phone and needs less content to be fun |
| Setting | Neon fantasy | Runes of light make the controls part of the world |
| Joystick | Left or right, set by the player | Both hands are supported equally |
| Platform | Web first, one HTML file | Playable on any phone straight away; can be wrapped as an app later |

## Controls

- **Steering thumb:** the joystick appears wherever the thumb lands.
- **Drawing thumb:** one stroke, one rune. It casts when the thumb lifts.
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

1. **Playtest the runes.** Which shapes do people choose? Which get misread?
2. **Combos.** Two runes in quick succession become something new, such as
   Jump then Nova for a meteor slam.
3. **More places.** A second arena with its own monsters and boss.
4. **Relics.** Rare finds that change how a rune behaves.
5. **Music** that builds with the crowd.
6. **Phone app.** Wrap the build for the App Store and Google Play.
