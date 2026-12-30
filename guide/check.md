# Checking a motion you wrote yourself
You script the animation in your own way and write a GLB. animscribe gives you clips to start from and tells you in text what is wrong. No .rig file, no pictures.
```
animscribe clips motions.glb [word]                                  # names and lengths
animscribe path  motions.glb Sit_Down                                # table over time: hips, feet, hands, head, things in cm, when each foot stands
animscribe bones figure.glb                                          # which bone is hips, arm.l, elbow.l ..., where it rests; findings use these names
animscribe take  figure.glb motions.glb Sit_Down Stand_Up -o start.glb   # clips on YOUR figure; one 60 fps grid (--fps), feet already hold still, tiny jolts smoothed (--calm 0 = off)
animscribe check out.glb Scene --like motions.glb:Sit_Down,Stand_Up --base figure.glb \
  --part "Table box 1.2,.7,.6 at 0,.35,1.7" \
  -e "hand.lr touches Box 1.9-6" -e "Box touches Table.top end" -e "foot.lr planted" -e "figure still last .3"
```
- Easier than a script: a few poses in words, `animscribe guide pose`. And before you repair anything by hand: `animscribe fix out.glb CLIP -o fixed.glb` does feet, floor, arms, jumps and jolts by itself. For a `poses` table: `animscribe fix f.rig`.
- Start from `take`, not from the raw clip: size, rest pose, tempo and soles already fit. Then keep its body and timing where they are good.
- `path` answers what you would otherwise script: which clip fits, where the hips turn round, when a hand is where. Works on motions.glb, start.glb and out.glb; `--step .1` = finer, `--of hips,hand.r,knee.l.bend,Box` = only these (`.bend` for knee and elbow in degrees, 0 = straight).
- Things in out.glb next to the skeleton (Box, Ball, Cup) are found with their motion. `--part NAME box w,h,d at x,y,z` (center; also `cyl r,h`, `ball r`) adds what is fixed and not in the file: table, wall, seat. Many parts: `--part scene.txt`, one per line.
- A weapon, hat or book on a bone has its name too, `Sword.tip` = its point farthest from that bone: `path out.glb Slash --of Sword.tip,hand.r`, `-e "Sword.tip speed >6 .4"`, `-e "Sword clear leg.l"`. `check` prints its fastest moment and when it leaves the hand by its own track, HIT when it cuts into the own body.
- Meters, seconds, Y up, front +Z, left +X.
- `-e`: one per demand of the task, answered with OK or NO and the number, measured on the visible mesh. WHO = a joint, `fist.l`, `figure`, `arms`, a part. TIME = `.6`, `1-3`, `end`, `last .3`; none = at any time:
  `fist.l touches Bag .6` · `hand.lr touches Box 1-3` · `figure clear Wall` · `Box clear figure 3cm` · `arms clear figure` · `foot.lr planted` · `figure still last .3` · `hips.z 2.4..4 end` · `head.top <1.2 1-2` · `Box tilt <8` · `fist.l speed >2 .6` · `length 4..8`
- `--like` compares with the clips you used: `JERK hips: acceleration changes by 27m/s² within .07s at 4.13, in Lift at most 1.3`. This is what makes a motion look cheap although everything else is right. Usual causes: a correction that sets in within a few frames, a hard cut between two clips, an IK target with corners. Remedy: let corrections come and go over .3-.5 s with an ease curve, blend clips over .3 s or more, then smooth all rotations and the hips a little (Gauss, sigma .035 s) and set the standing feet again afterwards. Hits and releases may stay sharp.
- Clapping: about .25 s from clap to clap, wrists and fingers swing 10-20° and lag behind the forearm. `TIP CLAP` says when it is slow or stiff.
- Short steps (under 35 cm, up to a thing or into a stance) are low and quick in recordings: foot under 8 cm, about .35 s. `TIP STEP` names the ones that stalk.
- `unrest` is one number for tiny jolts from frame to frame. Use it to compare your own versions: lower = calmer. It is a hint, not a fault.
- Improving a clip that already exists: `check out.glb Panic --base old.glb` also compares with the old Panic: how far joints turned from it, which parts never move, whether a blow got slower (`TIP WEAK`). OK only means no faults. It does not mean better: below 20° (`TIP SMALL CHANGE`) people hardly see a difference. Fix the faults first, then work on the pose, on body before limbs, and on uneven timing. Smooth everything except the .15 s before a hit.
- `habit of the whole file` = a wrist or grip that looks the same in nearly every clip. Fine with a weapon in that hand, else a leftover to straighten.
- `--base` tells whether mesh, skeleton and names are still those of figure.glb.
- Findings: HIT = parts of the body or things inside each other (`5cm of it all the time` = clothing), FLOOR, SLIDE, JUMP, FLOATS (name what it stands on with --part), LOOSE = a thing moves although nobody touches it and it does not fall freely, STRETCH = a bone is moved instead of turned, BEND = a wrist, ankle or back bends further than a person can (often a hand kept on the floor or a wall while the body moves on), HOVERS = a resting hand floats 1-5cm above leg or table, LEFT BEHIND = skin stays where it was, BALANCE.
- `animscribe tell out.glb` puts the motion into words, `animscribe look out.glb 1.5 Scene hand.l Box` prints places.
