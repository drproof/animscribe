# animscribe
**A new motion for a person or a two-legged character? Read `animscribe guide pose` instead (one page) and nothing else.** You write a few poses in words, the tool does the rest. Walking, idling, greeting, a blow, a jump are ready: one line each, `animscribe guide figure`.
**Four legs, with or without wings (dog, horse, dragon, griffin), from a file or built in? `beast from FILE.glb` or `beast cat`: gaits, jump, howl, flight and landing are worked out. Read `animscribe guide creatures`**, a cat example stands below.
**Any other body from a file (snake, bird, spider, octopus, machine), any skeleton? Read `animscribe guide body` instead (one page) and nothing else.**
You write the motion with your own script and only want clips and a check of your .glb? Read `animscribe guide check` instead.
A finished model without a skeleton? `animscribe guide rig` first (one page).
Text in, rigged and animated .glb out. Meters, degrees, seconds. Y up, front = +Z, left = +X. `#` starts a comment at line start.
Write f.rig, run `animscribe check f.rig [clip]`, fix issues, then `animscribe build f.rig --verify -o out`. Read `animscribe tell f.rig [clip]` for the motion in words. Use `animscribe variants f.rig CLIP -o out` to compare three readings of one figure poses clip.
`--verify` on build or export reopens the delivered GLB. The maximum joint difference on the source time grid is informational. GLB CHECK uses independent sampling and checks, including the requested expectations. Inspect any .verify.png near the first timed GLB finding. A finding gives exit code 2. A clean check does not rate acting.

Save as cat.rig and run `animscribe build cat.rig Jagd --verify -o out`:
```
beast cat h .34 tail 1.3 fur #c36731 belly #ffe2af
clip Schleichen .9 loop
gait walk speed .42 head -10 tail -12
clip Lauern 2 loop
idle look 0 tail .35
clip Satz 3.4
jump height .28 forward .82
clip Jagd 7
chain Schleichen 1.8 Lauern .55 Satz blend 1.6 fit
expect hips.z 1.5..2.5 end
expect figure still last .2
```
**Several versions, animscribe picks**: `animscribe select f.rig CLIP -o out` makes a new folder with every candidate as .glb, `ranking.json`, `compare.html` and, if one passes both the check of the source and of the reopened file, `winner.glb`. Exit 2 = none passed. Mandatory contacts and times belong in `expect` lines, they rule a candidate out.
- A `poses` clip (fill above 0): the plain table against `poses style urgent|steady|weary`, least unrest in the written file wins.
- A `chain` with a fixed length and `fit`: blend .8 to 2, least sole slide wins, the first one on a tie.
- A creature with `role CHAIN head PIVOT AXIS` and `--horizontal`: the axes x y z -y for all heads, the smallest error against the keyed turn wins, more than 10 degrees is ruled out. Only for upright heads that face +Z at rest.
The ranking measures only these numbers. Look at `compare.html` before you deliver.
**First turn every demand of your task into an `expect` line** under its clip (or ask once: `animscribe check f.rig -e "fist.l touches Bag .6"`). `check` answers each with OK or NO and the number, measured on the visible mesh and between frames, so no measuring script of your own is needed:
```
expect fist.l touches Bag .6            # at .6 s (surfaces within 1cm, NO when more than 2.5cm deep inside; `touches Bag 3cm .6`, `touches Table.top`, `touches x,y,z`)
expect hand.lr touches Box 1-3          # the whole time; without a time = at least once, `for .15` = that long without a break
expect figure clear Wall                # nothing deeper than 1cm; also `arms clear figure`, `fist.l clear Bag 4cm`
expect foot.lr planted                  # soles do not slide more than 2cm while they stand; `foot.l still` = does not move at all
expect figure still last .3             # moves less than 2cm; `hips still 2-3.5`
expect hips.z 2.4..4 end                # .x .y .z .top .low with LO..HI, <N or >N in metres: `head.top <1.2 1-2`
expect Cup tilt <15 0-1                 # also `fist.l speed >2 .6` (m/s), `hand.lr above head 1`, `stands end`, `length 4..8`
```
WHO = a joint, `figure`, `arms`, `feet`, `fist.l`, or a part. Times are plain numbers (`1.2`, `1-3`, `start`, `end`, `last .3`), distances carry `cm` or `m`.
With a library of finished animations start with `motion climb*`: it compares all matching clips against these lines and takes the best one (`guide figure`).
Only one clip in the character's own file, everything else in it unchanged: `animscribe export f.rig CLIP -o out.glb`, with your own parts (ball, box, weapon) in it: `--parts`.
Closer: `animscribe sheet f.rig [clip] --focus PART --views side --times 1.2,1.4` (picture, follows the part), `animscribe look f.rig 0,1.5 [clip] [PART ...]` (positions).

First read the topic you need: `animscribe guide figure` (people, two-legged characters, finished animations from any .glb), `creatures` (dog cat horse dragon, wings, tentacles, foreign animals), `machines` (parts, joints, grippers, vehicles, walkers). A complete file:
```
figure h 1.8 top #a03030
clip walk 1.1 loop
gait walk
```

## Clips
`clip NAME SECONDS [loop] [fps 30]`, then lines:
- `JOINT time:value from-to:value ... [lin|step]`: smooth, no overshoot, holds before the first and after the last key. Replaces a ready-made move, `+JOINT ...` adds to it. `.l .r .lr` = left, right, both. Values count from rest (0 = as built).
- `[+]JOINT = expr` with t, u (0..1), dur, other joints, + - * / ^, sin cos tan asin acos atan2 sqrt min max abs in degrees.
- POS in ik and `at`: `x,y,z` world, `PART.side+x,y,z` its rest place (top bottom left right front back center), `@PART.side+x,y,z` follows it live and turns with it.
- `ik END time:POS ... [fade .25]` active from first to last key, blends in before and out after.
- `look from-to:TARGET ... [fade .5] [body 1]`: gaze of a figure or beast, TARGET = PART, x,y,z or DEGREES (+ left, from its own front) or DEGREES,UP. Head leads, neck and chest follow; it has arrived at `from` and lets go after `to`. E.g. `look 1-2:Door 3-4:-60`.
- `hold PART HOLDER from-to [drop]`: a free part rides on HOLDER, then stays (later keys of PART count from there) or, with `drop`, falls and comes to rest on what is below. `drop PART time` falls without a holder. `hold` moves no jaws: close them on two opposite sides, or carry from below, else HOLD says what is open and when.
- `bridge CLIP[@time] CLIP[@time]`: a clip of its own (no loop, nothing else in it) that leads from one clip into the other, for people, beasts and parts: both keep running, gaits change in step, feet stick or take small steps, head and hips go first, arms follow. Without @time a one-shot starts at its end, a gait is entered or left at the moment that fits. The line after OK says when to leave the first clip, where to start the second and how the speed changes. People: stand to walk 1.6 s (weight shifts first, then the step), walk to stand 2.1, walk to run .85, run to walk 1.1, a snappy game half of that; beasts one stride, 1.5 looks calmer; HIT or SLIDE inside a bridge: a little longer. From sitting or lying use the ready-made way (`sit back`, `rise`) first.
- `chain CLIP [SECONDS] CLIP [SECONDS] ... CLIP [blend 1]`: a whole scene in one line, e.g. `chain Idle 1 Walk 3 Run 2 Idle` (`clip Scene auto` = as long as it needs). Builds every bridge itself, moves the figure over the ground, SECONDS = how long a clip plays before the next one follows (loop: at least that, one-shot: to its end if left out), the last clip fills the rest. `blend .5` = quicker bridges. Before a stop the last two steps slow down by themselves (`brake 0` = stops dead, 1.5 = softer). `Walk 1 Slash Walk`: strike, cast, block, hit or greet between the same walk/run clip happens in stride, the hit lands with the opposite foot; put a short `Idle` between to stop for it. Clips in place, without travel. `turn` clips and `gait ... turn` curves steer it, the line after OK says where it ends and which way it faces. Add `fit` at the end to get exactly the clip's length: shorter pauses, quicker bridges, brisker steps. Lines under the chain lie on top of the whole scene, times count from its start: `look 3.5-6:Door`, `+torso.flex ...`, `ik palm.l ...`, keys and `hold` for parts. For films; games use the single clips and bridges.
- Goals in a chain, for people and beasts: `chain Idle .5 Walk to 3,2 Idle 1 Walk to Chair SitDown Seated 2`. `to X,Z [X,Z ...]` or `to PART`: name only the target. Works for `gait` clips and for recorded walks and runs that loop in place (`motions from`). The figure sets off in a curve, looks at the target on the way, every step differs a little, and turns run into the next movement without a stop. The tool bends the path, goes around parts on the floor, picks steps and pace and arrives there exactly; the clip gets as long as it takes. `face DEG|PART` = where to look on arrival (0 = +z, 90 = +x), also on its own: `Idle 1 face Door`. Before a PART it stops at arm's (beasts: muzzle's) length, `gap M` sets the distance; followed by a `sit` clip it sits down on it, height and front read from the part (a backrest is a child part). Followed by another gait it passes the point without stopping. The line after OK tells path, arrival time and place. No `turn` clips needed.
- `loose PART ... [soft .5] [hang]`: antennas, bags, chains lag and swing, `hang` = pendulum. `natural [1]`: keyed figure/beast joints follow through softly.
`ok A B` allows contact (`ok A *` any). `ground off`: no floor. `mat NAME #rrggbb [metal 0..1] [rough 0..1]`; ready: steel iron brass copper red yellow green blue white black wood glass.

## Feedback
Causes come first, fix them before the rest. LIMIT past joint range. REACH target too far. AIM wrong direction. HIT parts intersect. FLOOR below ground. SLIDE soles skid, or hips slip across a seat. JUMP body skips to another place. LOOSE free part moves untouched. FLOATS ends unsupported. BALANCE mass outside feet while it stands (a run, a take-off or a landing is no finding, `balance in motion` names it). FLICKER two colors in one plane. LOOP seam. JUMP pop. PIN, RAM, GEAR linkage does not fit. WRAP tentacle too short. HOLD load too big for the holder, or it rides along although nothing grips it. Also read the lines after OK: they say where dropped parts end. STRIDE step too long.
TIP lines are about the feel, not errors: STIFF part stays rigid, NO WINDUP, DEAD STOP, FROZEN, PLANTED weight does not follow, UNISON joints stop together, TWIN arms mirrored, LINEAR. For `gait walk|run` they compare with measured people at the same speed: STIFF, EXAGGERATED, TEMPO. Each carries its fix, often a line to paste. Leave them out where stiff is right (robots, a guard on duty).
