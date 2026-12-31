# A new motion from a few poses
You say what happens and when. animscribe fills the time between, corrects itself and answers in text. **This page is all you need for a new motion.** Leave out `--help`, the examples and `guide figure` (long), they repeat it. Only to change a finished motion, sweep a hand over the face or compare three styles: `animscribe guide motion`.
```
animscribe pose  FIGURE.glb                       # size, reach, weapon, clips, start pose, and the head of your file
animscribe fix   f.rig                            # checks it, writes in every small change that helps (before: f.rig.old), then OK or what needs your decision
animscribe check f.rig                            # the same report in full, changes nothing
animscribe export f.rig CLIP --keep -o out.glb    # the figure's own file with this clip added, nothing else changed
```
Two or three rounds are normal. **Save steps:** write the file, `fix` it and draw the `sheet` in one command. `fix` prints every open finding, a `check` right after it adds nothing. `fix` has already tried the row changes it knows (with `clip NAME auto` also holding a contact longer), so what it leaves needs another pose or time from you. OK and a picture you like: export and stop. In `check`, a change behind `->` was tried and helps. Work from the first finding down, the later ones often go with it. `export` checks again by itself, `export --verify` also opens the written file.
**Stay with these commands.** Do not write your own script, solver, renderer or measuring tool and do not turn bones by hand: that costs many times more and loses the contacts, steps and corrections you get here. If somebody wants to see it: `animscribe sheet f.rig CLIP --views side,front --cols 8 -o x.png`, also for a .glb. If something cannot be said with this table, deliver the nearest version and tell your user in one sentence what is missing.
```
figure from character.glb                     # or: figure h 1.75
weapon Dagger hand.r                          # only if `animscribe pose` names one
clip Ambush auto
poses
0 idle                                        # a clip of the file (its first frame), CLIP@SECONDS, or stand
.5 crouch
1.9 crouch at=0,110
2.3 crouch windup at=0,115
2.6 crouch:.5 thrust at=0,130
3 hold
3.4 crouch pull at=0,130
4.4 idle+0,110                                # the same pose 110cm further forward
expect hand.r speed >5 2.4-2.7
```
**A row**: `TIME [CLIP[@SECONDS][+X,Z]] [WORDS] [hold] [at=X,Z] [face=DEG] [COLUMN=... or COLUMN+=...]`. Centimetres and degrees. `at` = how far the whole figure has moved from its start, `face` = how far it has turned (90 = to its left). A row is the whole pose at that time, only `at` and `face` go on until a later row changes them. `hold` = as in the row before.
**Words**, added up in one row (`wave` only raises the hand; waving to someone: `greet to DEG`, a clip of its own): `stand crouch low bow` · `guard windup overhead` then `thrust chop slash punch` then `pull` · `reach point raise wave carry cheer` · `cover recoil` · `lookleft lookright` · `kneel support`. `.l` = with the left hand (`punch.l`), `:K` = how much (`crouch:.5`, `windup:1.3`).
**Contacts**: say what lies where, animscribe does the bending, the height and the angle of the hand.
```
2.2 kneel.r support.l hand.r=chest            # right knee down, left palm flat on the floor beside it, right hand on the chest
3 hold
```
`kneel.l kneel.r kneel` (both) puts the knee on the floor. `support.l` = palm flat on the floor, `support.l=Table` on a part. `hand.l=` `floor`, `floor:X,Z` (cm in the world), a part (`Table`, `Table.top`, `Wall`), or `chest belly head face neck hip knee.l arm.l`, `head.top` (sheltering: the palm over forehead and skull), `head.front` (over the brow and eyes); on top of a motion plain `head` = where that motion already holds the hand. A contact holds as long as its rows say so (`hold` keeps it), the way there and back comes by itself. Beside `kneel` write no `hips` height and no `step`.
**Your own values** win over every word. Columns: `hips=x,y,z,turn,lean,tilt` (x,z,turn count from `at` and `face` of the row, not from the start), `chest= head=turn,lean,tilt`, `hand.r= hand.l=x,y,z` from its shoulder in the direction the hips face, `elbow.r=x,y,z` direction, or any joint like `hand.r.flex=20`, `grip.r=.8` (fingers, 0..1). Shorter lists leave the rest. A row that only names a pose of the file (`idle`, `CLIP@.5`) is hit exactly, fingers included; `check` measures it. x to its left, y up, z forward; turn + = to its left, lean + = forward. `+=` changes what the words give: `windup hand.r+=0,10,0 chest+=-15`. Many numbers: name the columns once, `poses hips chest hand.r`, then `1.2 0,80,10 -20,5 -10,0,45` (`-` = leave out).
**Face and hands**: often nothing to write, both follow the words (`point` points a finger, `punch` makes a fist, `cover` looks scared) and it blinks by itself. `check` prints what they do. Say more only where the task does:
```
1.2 point mood=angry eyes=Table fingers.r=point mouth=.3    # in a row, only for that row
mood 0:neutral 1.5:happy 3:sad:.6                           # or as lines under the clip, without a table too
eyes 0-1.2:Table 2-3:left                                   # a part, left right up down ahead, X,Y in degrees, shut, wide
say 1-2.4 the words as text
fingers.r 0:open 1.2:fist
```
Moods: `neutral happy laugh sad angry scared surprised disgusted pain effort focused tired smug confused relaxed asleep`, also moving head and shoulders. Fingers: `relaxed open flat spread fist point claw pinch cup thumbsup peace`. `:K` = how much. `mood=laugh` opens the mouth by itself, `mouth=` counts only in its own row. `eyes=left|right|up|down|X,Y` takes the head halfway along, `head=` in a row stops that. Do not turn bones of the face by hand. A figure without a face or fingers shows only the rest of the body, `check` says so (`TIP FACE`, `TIP HANDS`). A motion of the file keeps its own face until you write a `mood`; `face off` = leave the face alone.
**Before the rows, answer**: What does it look at first? Which leg carries, and when does that change (`hips` 3-6cm to the side, a small `step`)? What sinks or winds up before the action? Where is the one quick accent, and how does the body recover? A row that moves only a hand looks stiff: give `chest+=`, `head+=` and `hips+=` to it.
**What happens by itself**: it breathes, faster after effort, and shifts its weight while it stands, so a `hold` is not frozen: write no rows for that. The gaze goes first, then hips, chest, hands; a far look takes chest and hips along, a raised arm sends the weight to the other leg, the head comes towards a hand at the face; a hanging arm swings after the body, the heel of the leg without weight comes up; the trunk goes with the arms, leans into a start and a stop, and gives a little after a quick arrival; a windup before and a swing after a quick move; weight over the standing foot; steps wherever `at` or `face` changes, longer when it goes faster, body and arms in their rhythm; hands stay out of head and trunk and do not twitch on the way. First and last frame, a pose of the file and a `chest=` in numbers stand exactly as written. `poses fill .5` = half of it, `fill 0` = only what you wrote, `fill 1.5` = more. Make it your own: change timing, add one row that is not in the pattern, give the two sides different things to do.
- Time decides the effect: windup .3-.5s, blow .25-.4s (from windup to hit), `hold` .2-.5s after it, sneaking about 60cm/s, walking 130. `check` names the `fastest` hand: a wave or a knock peaks near 3 m/s, clapping, a reach or a drink 1.5, a blow 4-6 (figure of 1.75 m). Clearly below that it looks tired: shorten the times.
- Steps come by themselves, also for turning and going sideways: fewer and wider ones when time is short, and for turning round the feet step around each other (a half turn wants .5s or more). Only if you want other ones: `step foot.r .5-.9:X,Z[,TURN] 1.4-1.7:X,Z [up CM]`, places in cm in the world as `animscribe pose` prints the feet, TURN = where the toes point, `start` = where it stood at first. One `step` line switches all automatic steps off, then you write every step.
- A blade that goes in: `stab Dagger.tip 2.6-3:X,Y,Z` (metres): straight in, stays, straight out. Any point: `ik Dagger.tip 1-1.5:X,Y,Z [aim x,y,z]`, `ik hand.l 1-2:Table.top`. Without `aim` only the point counts: shoulder and elbow bring it there, the wrist stays calm.
- Things: `part Table box 1.2,.7,.6 at 0,.35,1.7`, `grab hands Box 1-3 to X,Y,Z`, `look 1-2:Table`, that is all most tasks need; `animscribe guide figure` only for something you need and do not find here.
- Every demand of your task as an `expect` line, here in METRES (or with `cm`): `check` answers with the measured number.
  `expect hand.r speed >5 2.4-2.7` · `foot.lr planted` · `figure still last .3` · `hips.z 1..1.3 end` (.x .y .z .top .low) · `fist.r touches Bag .6` · `hand.lr touches Box 1-3` · `figure clear Wall` · `length 5..6` · `knee.r.low -.02..0.02 2-3` · `hand.l.low 0..0.03 2-3` · `hand.l tilt <15 2-3` (0 = palm flat) · `head.yaw -15..15 2.2` (degrees, + = to its left) · `head.pitch -10..15 3` (+ = looks down) · `index.r.bend <25 2.9` (degrees between the first two segments; thumb index middle ring pinky) · `morph.jawOpen >.4 .8` (weight of a face shape of the file by its name; a wrong name lists them)
