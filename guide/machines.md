# Parts
`part NAME SHAPE DIMS [< PARENT] [at POS] [pivot SIDE|x,y,z] [rot x,y,z] [axis x|y|z] [JOINT] [mat M]`; each becomes a named node with its origin at the pivot. Few parts with the right shape beat many small boxes.
- Simple: `box w,h,d` `cyl r,h` `cone rBottom,rTop,h` `tube rOut,rIn,h` `ball r` `cap r,h` `gear pitchR,h,teeth` `point` (invisible). Round ones stand along Y unless `axis x|z`.
- Finished: `track w,h,l` (crawler belt with wheels), `scoop w,h,d` (loader bucket: back wall at -Z, open to top and front, teeth at the front edge), `hoe w,h,d` (excavator bucket: the same turned round, wall at +Z, open to top and back: pulled toward the machine (-Z) it digs, turning + on `hinge x` curls it in and carries, turning - tips the load out below); sizes are outside, teeth included, a load needs a tenth less, `tray w,h,d` (open box: skip, truck bed), `wedge w,h,d` (high at the back, flat at the front).
- `at`: the pivot in world space at rest, never relative to the parent: `x,y,z` or `OTHER.top+0,.1,0` (without side = its pivot; subtract with `+-.1,0,0`). `pivot`: point on the shape from its center; default center. `part Arm box .1,.1,1 at 0,2,0 pivot back` starts at 0,2,0 and reaches 1 m forward.
- JOINT: `hinge x|y|z [min..max]`, `slide x|y|z [min..max]`, `ball [max]`, `free` (moves on its own), none = fixed to parent. Positive = counter-clockwise seen from the axis tip: `hinge x` + turns the front down, `hinge y` + turns front to the left. `rot` is in world axes and also turns the joint axis.
- `bar NAME w[,d] from POS to POS [< PARENT] [JOINT] [mat M]`: boom, strut or rod between two points, w sideways, d up; pivot at the first, `NAME.end` = the second. `slide along` moves it lengthwise.
- `ram NAME r PARTA x,y,z PARTB x,y,z [mat M]`: hydraulic cylinder between two points (world, at rest), follows by itself.
- `part G2 gear .08,.016,24 at .12,0,0 axis z meshes G1` places the teeth and turns with G1, no hinge or keys needed. Centers r1+r2 apart.
- `skin NAME [mat M] [blend .03] of PART PART ...` fuses ball/cap/cone parts into one smooth weighted mesh.
- `mirror` copies all parts ending `.l` to `.r` across X.

# Moving them
- Keys: `Arm 0:0 1:40`; free and ball parts `box.x/.y/.z` offset from rest, `box.rot 0:x,y,z`.
- `ik PART time:POS ... [aim x,y,z] [from PART]` drives all hinges and slides above PART; from = first joint used, aim = world direction from the last joint to PART. On slewing machines aim at a `point` on the turning base, or key the slew and keep targets local with `@Base+x,y,z`.
- Bucket: ik moves its hinge point, the tilt is separate: `part Tilt point < Base hinge x` with keys, and `Bucket = Tilt-Boom-Stick` keeps it level while the arm moves. Slide the bucket under the load at floor height until the load is inside (it rides up over the edge by itself), `hold Load Bucket 2-6 drop`, tip from 6 on: the load rolls out and lands in what stands below.
- `pin A+x,y,z B` closes a linkage (point in A's rest frame) by solving the joints neither keyed nor driven by ik, e.g. `pin Rod.end Piston`.
- `plant FOOT ...` keeps machine feet standing while the body moves.
- Walkers and insects: body `free`, each leg 2+ hinges below it (hinge z at the hip lets it sway; an ankle `hinge x` with a flat foot fixed below it keeps the sole level), then `march BODY FOOT FOOT ... [stride m] [lift m] [weight 1] [travel]`: step order, heavy footfall and leg ik are automatic for 2, 4, 6, 8 legs.
- Four or more feet: end the march line with `adaptive 1 dynamic 1 continuous 1 workspace 1`, e.g. `march trunk foot1.lr foot2.lr foot3.lr stride .5 adaptive 1 dynamic 1 continuous 1 workspace 1`. The weight moves over the standing feet before a foot lifts, legs swing without jumps, the loop closes, and on HIT, REACH or JUMP it tries other foot placements by itself (lower steps, same stride and time). Needs the trunk above the feet and flat ground; each switch needs the ones before it; `duty` has no effect with it. Slower and steadier than the plain march; leave it off for two or three feet or a stomping gait. Still HIT or REACH: smaller `stride` or `lift`. JUMP at a high `cycles`: a longer clip.

Use `cycles N` on a march line for N complete stride cycles within the clip. Stride and lift are per cycle. For example, `march body foot1.lr foot2.lr foot3.lr stride .67 cycles 5 travel` travels 3.35 metres. N must be a positive integer.
