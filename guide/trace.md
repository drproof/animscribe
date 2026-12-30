# Poses from pictures (optional)
Only if you have pictures of a real movement: single frames of a phone video, a photo series. Without pictures use `animscribe guide pose` or `body`, they need no help from here.
You look at each picture and write down where the joints are, in pixels. animscribe turns that into angles and timing for your body, plants the feet and writes an ordinary .rig file.
```
animscribe trace  run.trace -o run.rig      # points -> .rig
animscribe check  run.rig                   # then as always: check, sheet, build, export
```
```
beast horse                                 # or: figure h 1.75, figure from hero.glb, beast from fox.glb
clip Gallop .5 loop
trace right                                 # the way the body faces in the pictures: left or right
pictures 15                                 # the rows are picture 1..15, evenly spread; without this line: seconds
ground 520                                  # pixel height of the floor, or ground=Y in a row if it changes
+tail1.flex 0:-42 .5:-42                    # your own lines stay in the clip
1 hips=237,326 chest=527,315 neck=515,215 head=625,165,705,275 arm.l=470,385,483,475,410,468 leg.l=?,240,418,315,460 down=arm.r
```
**What works**: a person or a four-legged body, seen from the side, whole body in the picture. Pixels count from the top left corner. Pictures of a front view, a turn or a moving zoom do not work.
**A row** (one line): `hips` = the hip joint and `chest` = the shoulder joint, both always. `neck` = base of the neck (withers), `head` = top of the head, then the nose if you see it.
- Person: `arm.l=` elbow, wrist. `leg.l=` knee, ankle, ball of the foot.
- Four legs: `arm.l=` (front) elbow, wrist, fetlock or paw joint. `leg.l=` (hind) knee, hock, fetlock or paw joint. One more point = the tip of the hoof or paw.
- `?` for one hidden joint. A whole limb you cannot see: write `arm.l=hidden` (or leave it out). **Never invent a position for it.**
- `down=leg.l,arm.r`: these feet carry weight in this picture. **The most important entry**: it sets the rhythm and keeps feet from sliding.
**Hidden limbs** of a person: a gap up to .25 s is bridged from the pictures around it. A longer one follows a rule, and the answer names it: in a loop the limb does what the other side does half a cycle later; otherwise an arm swings out and hangs, a leg goes with the other leg.
**Text beats picture**: lines below `trace` replace one limb for a while, the rest stays as filmed. For a hidden arm you know better, or to change the movement:
```
set arm.l 1-1.5 like arm.r                  # or a word: hang forward raise back guard chest
set arm.l .4-.85 up=110 bend=70 out=10      # degrees: up from hanging to the front, bend of the elbow or knee, out to the side; in= turns the forearm in front of the body
```
The words are loose poses with a bent elbow and keep some of the filmed swing. A straight arm in front of or above the body reads as a salute: keep `bend` at 40 or more unless that is what you want. Look at the result with `sheet` before you show it. Hands are relaxed unless you write a `fingers` line.
**Left and right**: decide in the picture where the legs are farthest apart and follow each leg from picture to picture. Swapped legs are the most common mistake.
**Loop**: exactly one stride. If the last picture shows the first pose again, leave it out and count one less.
**Camera**: `camera follows` (default for a loop) = in place, the answer names the speed. `camera fixed` (default without loop) = the body moves through the picture and through the scene, planted feet stay on their spot.
Zoom in before you read points: 10 pixels off on a lower leg of 80 pixels is 7 degrees. 8 to 16 pictures for a stride are enough. Then compare: `animscribe sheet run.rig --views side --cols 8 -o x.png` beside your pictures, and correct the row that differs.
`runs M/S` in the result = speed of the floor for a clip in place that you keyed yourself, `check` uses it for sliding feet.
**Rights**: use your own recordings, or pictures whose licence allows your use. Only angles and times are taken over, but note the source as a `#` comment. Example: `examples/gallop.trace` (Eadweard Muybridge, 1887).
