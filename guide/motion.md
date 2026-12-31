# Change a finished motion, and three extras for a poses table
Rows, words and columns: `animscribe guide pose`.

## Start from a finished motion
Look for one first: `animscribe clips library.glb schlag` (German or English). Then change only what differs, the rest stays as it is, feet included:
```
motions from library.glb Slash_1              # under the figure line
clip LowSlash auto
motion Slash_1
poses
.3 same                                       # as in the motion
.8 crouch:.6 chest+=-20                       # lower and more turned here
1.4 same
```
Between the rows the change comes and goes smoothly. A hand that rests on the head there stays on the same spot by itself, whatever you do to head and chest, and comes out of the skin: write no `hand` for it. Words and columns as above; `at`, `face`, `step` do not work here. A single pose of it in your own table: `.8 Slash_1@.65`.
`calm 0-.4` under `motion` takes the edge off a jolt that sits in the motion itself (`calm 0-.4 2` = more), hips and feet stay as they are. `check` names the places: `TIP JOLT`.
A clip of the figure's own file, changed under its own name: no `motions from` line, only `clip Slash_1 auto`, `motion Slash_1`, `poses`, rows as above.

## A finished .glb
`animscribe fix out.glb CLIP -o fixed.glb` repairs sliding feet, toes in the floor, arms in the body, jumps and tiny jolts by itself, leaves hits sharp and first and last frame alone, and prints only what is left for you.

## A hand over the face
On `head.front` and `face` a place in cm moves the hand over the skin (X to the figure's left, Y up): `hand.r=head.front:6,3.6 elbow.r+=-.4,.4,0`, half a second later `hand.r=head.front:-7,3`, then `hand.r+=-18,-8,2` wipes the brow and flings the hand off. Best on top of a recorded motion.

## Three styles
**Three readings of one table**: `animscribe variants f.rig CLIP -o out` writes the same rows as `poses style urgent` (gaze and left hand lead), `weary` (hips first, hands late) and `steady` (all close together) with a viewer that switches at the same moment. Key times and contacts stay. Keep one by writing `poses style urgent` in your file. `cover` and `recoil` are defence: they get no windup like a blow.
