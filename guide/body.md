# A motion for any other body: snake, bird, spider, octopus, dog, dragon, machine
For everything that is not a person. You write a few poses, animscribe finds the chains in the skeleton, makes the steps for any number of legs, lets tails and tentacles follow, keeps feet on the ground and checks itself. No bones, no script, no pictures.
```
animscribe pose  BODY.glb                         # its chains with short names: body spine head tail leg1.l wing.r tentacle3 ..., and the things in the file
animscribe check f.rig                            # OK, or findings, each with -> the change that cures it
animscribe fix   f.rig                            # tries those changes, keeps what helps, writes them into f.rig (old one: f.rig.old)
animscribe tell  f.rig                            # the motion in words, instead of a picture
animscribe export f.rig --keep -o out.glb         # the body's own file with these clips added, nothing else changed
```
One to three rounds of `check` are normal. **Do not write your own script or turn bones by hand.** If the table cannot say something, deliver the nearest version and name what is missing. `check`, `path`, `tell` and `sheet` also take any finished .glb; `animscribe look f.rig 1.2,2.4 [CHAIN ...]` prints where body and tips are at these times. `export --verify` opens the written file again and checks it too: same `expect` lines, exit 2 and three pictures around the first finding.
```
creature from spider.glb                      # `faces -z` in the next line if `animscribe pose` has front and back wrong
nature body organic heavy                     # how it moves, for the whole body
nature tail fluid playful                     # and for single chains
clip Attack auto
poses
0 rest
1.2 at=0,80                                   # walks there by itself, steps included
1.6 crouch
1.8 body=0,12,15,0,-25 leg1.lr.tip=0,45,20    # rears up, both front legs lifted
2.1 body=0,-4,30,0,10 leg1.lr.tip=0,0,25 hit  # comes down hard
3.3 at=0,110 rest
expect leg1.l touches floor 2.1
```
**kind** `CHAIN leg|arm|tail|head|wing|fin|tentacle`, below `creature from`: only if `animscribe pose` took a chain for something else, `kind leg1.lr arm`. Legs carry the body, step and stay on the ground, all others are free. `animscribe pose f.rig` shows the new names, the old ones keep working.
**role** `CHAIN head|arm|tail|prop [JOINT [AXIS]]`, below `creature from`, for the lines `REVIEW` in `animscribe pose`: `role head1 prop` = cargo or decoration, never moves by itself. `role arm3.l head KopfOst y` = this chain is a head and turns only in the joint KopfOst (a bone name of the chain) about the axis y (`x y z -x -y -z`); the chain keeps its name, `.8 arm3.l=-45,0 arm3.r=45,0` turns two heads against each other. Not for legs that carry.
**nature** `[CHAINS] KIND [CHARACTER ...]`. Kinds: `organic` (muscles: winds up, settles, breathes), `mech` (motors: even speed, dead stops, no breathing), `fluid` (tentacle, tail, fin, cloth: waves, trails behind). Characters, several at once, `:.5` = half as much: `heavy light loose stiff playful calm nervous tired sneaky proud angry`. This decides wind-up, overshoot, step length and height, bounce, delay along a chain. Say it once at the top, or below a `clip` for that clip only. You need no rows for wind-up, settling or trailing tails.
**A row**: `TIME [at=X,Z] [face=DEG] [body=...] [CHAIN=...] [WORDS] [hold] [hit]`. A row is the whole pose at that time: what it does not name is at rest. Only `at` and `face` go on. `hold` = as the row before. `hit` = arrives at full speed and runs out briefly after it, a machine stops dead. `~` as time = as long as this body needs for it, the safe choice for every walk and reach. All numbers count from the resting pose, cm and degrees.
- `at=X,Z` how far it has moved, to its left and forward. `face=DEG` turned to its left. Legs step, a snake slithers, a fish swims, a bird without ground flies, all by themselves.
- `body=X,Y,Z,TURN,LEAN,TILT` moves the trunk: left, up, forward, turn left, nose down (minus = nose up), roll. Feet stay where they stand and the legs bend; raised further than they reach it jumps, and lands softly. A low trunk that leans, crouches or lands stays on the floor by itself; only your own `Y` pushes it in.
- `CHAIN=SIDE,UP,TWIST` bends a chain, degrees over its whole length. Middle chains (head, tail, spine): first number to its left. Side chains (wing, arm, leg, fin): first number forward. Second: up, a hanging one outward. `tail.end=0,40` bends only its last third, also `.base .mid`; on a spine `.front .back`.
- `CHAIN.curl=DEG` rolls it up, `CHAIN.tip=X,Y,Z` moves its end by cm from where it would be, `CHAIN.to=X,Y,Z` puts its visible end on a place in the scene (left, height, forward, as `animscribe path` prints it), `CHAIN.to=Crate` or `Crate.top` on a thing in the file. The chain bends evenly by itself and stays on the floor, y=0 lays its end down. Too far away? `check` says where the body has to stand.
- Several at once: `leg1.lr` `legs` `wings` `tentacle*`.
- Words: `rest`, `crouch` `rise` `spread` `fold` `curl`, with `:K` = how much, `spread.wing`.
**Lines** under the clip, beside the rows:
- `go KIND`: only if the automatic choice is wrong: `walk trot hop slither swim fly glide roll`. `go walk stride 40 lift 12` in cm. For a game that moves the figure itself: `clip Walk loop`, `go walk speed 90` (cm per second, stays in place), rows `0 rest` and `2 rest`.
- `wave CHAINS DEG [side|up] [rate 1.5] [waves 1] [0.5-2]` a wave through a chain. `flap wings DEG [rate 2] [0.5-2]`.
- `step leg1.l 0.4-0.8:X,Z up 15` one step you want to place yourself. Then no other steps are made.
- `life 0` no breathing and small stirrings, `life 1.5` more.
- `expect CHAIN touches floor|CHAIN|THING [2cm] [T|T-T] [for .3]` · `expect CHAIN clear floor|CHAIN|THING [2cm] [T-T]` · `expect CHAIN.y >.3 T` (x y z in metres, `<N` `>N` `A..B`, `end`) · `expect head.yaw -40..-30 .65` (degrees it has turned from rest, + = to its left, measured at the joint of its `role`, else at its last) · `expect leg2.lr planted [T-T]` · `expect CHAIN|body|figure still T-T` or `still last .3` · `expect length 2..3`. `tail.tip touches Ball` counts only its visible end, `tail touches Ball` any part of it. Every answer names the distance and the time: no stepping through times to find a touch. A time span means the whole span, no time = at least once, `leg2.lr` or `legs` every one of them. Only these forms work for a creature. One line for each thing your user asked for.
**What makes it good**: 4 to 8 rows for 2 to 4 seconds. Rows closer than .25s only for a blow: small moves in quick rows look hectic, `check` calls it `TIP JERK`; a playful body gets its bounce by itself, and wings, fins, arms or a trunk that hang free swing with its steps (more for `loose`, not on a machine): write no rows for that. The body leads, head and tail answer. The trunk has mass: it rounds off what is too fast for it, and `check` says `HEAVY` with the time that row needs. Steps come by themselves, none for a few centimetres: do not write `step` lines for a walk. A strike has a slow row before and a fast one with `hit` (.1-.25s), then a `hold` of .1-.3s. Big bodies take longer: twice as long, 1.4 times the time. A loop ends with the row it began with.
Examples: cobra rears and strikes: `.8 spine.mid=0,60 spine.front=0,-55`, `1.4 hold`, `1.55 spine.mid=0,20 spine.front=0,-20 body=0,0,20 hit`. Bird takes off: `.4 crouch spread.wing`, `.8 body=0,40,10 at=0,20`, `2 body=0,120 at=0,200`, line `flap wings 45 .5-2`. Walking machine aims: `nature body mech heavy`, `3 at=0,250`, `3.6 head=35,0`, `4 head=35,10`.
