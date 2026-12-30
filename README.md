# AnimScribe

**Animation and rigging for AI agents, from short text.** An agent writes a few lines, AnimScribe turns them into a rigged, animated `.glb` and answers in words what is wrong with the motion. No Blender, no GPU, no packages: only Node.js 18 or newer.

**Any body. Any engine, or none. Editable line by line.**

- **Any body**: people, animals, dragons, tentacles, machines. Built from text, or your own `.glb` with a skeleton.
- **Any engine, or none**: the result is a standard `.glb` that depends on no engine. It is made to work wherever `.glb` files with animation load: a game engine, a web page, your own program. See [what we have tested](#where-it-runs).
- **Editable line by line**: a motion is a short text, not a finished block. Change the line for the left arm and keep the rest.

**Made for indie developers and hobby projects.** Many text-to-motion models learn from motion data that is licensed for non-commercial research only, such as [AMASS](https://amass.is.tue.mpg.de/license.html). AnimScribe contains no such data and no motion model: movement comes from rules, plus averaged walking and running values from [100STYLE](https://zenodo.org/record/8127870), a dataset whose CC BY 4.0 license allows commercial use with credit. Small companies can use AnimScribe for free, in games they sell too, see [License](#license).

![A man walks up, sinks to one knee for a salute, rises and walks on](docs/salute.gif)

These lines made the motion above. Stopping, the steps between the clips, the way down to the knee and walking on again are filled in by the tool:

```
figure h 1.8 top #3a5f8a pants #2b2f3a

clip Walk 1.1 loop
gait walk speed 1.25

clip Kneel auto
poses
0 stand
1.3 kneel.r hand.l=knee.l hand.r=chest head=0,20,0
2.6 hold
3.8 stand

clip Salute auto
chain Walk 3 Kneel Walk 3.4
```

`animscribe check` then reports without any picture (shortened):

```
OK Salute 12.6s
  always grounded; sole slide avg 0.4cm/s (limit 13)
  Walk 0, Walk>Kneel 3.28, Kneel 4.39, Kneel>Walk 8.19, Walk 9.19s
```

## Gallery

Every loop is rendered by AnimScribe itself, from the lines below it.

### Face and hands

![A figure points in surprise, then waves with a smile](docs/greeting.gif)

```
figure from Lio.glb
clip Recognizes auto
poses
0 stand mood=confused fingers.r=relaxed
.8 point mood=surprised fingers.r=point mouth=.5
1.35 hold
2.2 wave mood=happy fingers.r=spread
2.9 wave mood=happy fingers.r=peace
3.8 stand mood=relaxed fingers.r=relaxed
4.3 hold
```

[Full example](examples/greeting.rig)

### Animal

![A wolf at a gallop](docs/wolf.gif)

```
beast wolf
clip gallop .45 loop
gait gallop
```

[Full example](examples/wolf.rig)

### Fantasy creature

![A dragon hovers](docs/dragon.gif)

```
beast dragon
clip hover .9 loop
gait hover
```

[Full example](examples/dragon.rig)

### Tentacles

![An octopus moves its six arms](docs/octopus.gif)

```
clip lurk 5 loop
wave v.lr amp 18 rate 1 waves .8 both
wave s.lr amp 14 rate 1 waves 1.1 both
wave h.lr amp 16 rate 2 waves .9 side
```

The body is built from 7 more lines. [Full example](examples/octopus.rig)

### Machine

![A gripper robot moves a crate between two tables](docs/robot.gif)

```
clip move 10.6 loop
ik tip 0:0,.45,.5 .9:.55,.42,0 1.3-1.6:.55,.24,0 2.1:.55,.42,0 3:0,.45,.5 3.9:-.55,.42,0 4.3-4.6:-.55,.24,0 5.1-5.4:-.55,.42,0 5.9-6.2:-.55,.24,0 6.7:-.55,.42,0 7.6:0,.45,.5 8.5:.55,.42,0 8.9-9.2:.55,.24,0 9.7:.55,.42,0 10.6:0,.45,.5 aim 0,-1,0
jaw.lr 0-1.3:0 1.5-4.4:-.0175 4.6-5.9:0 6.1-9:-.0175 9.2-10.6:0
hold crate hand 1.5-4.4
hold crate hand 6.1-9
```

The arm, the tables and the crate are built from 17 more lines. The joint angles are solved by the tool. [Full example](examples/robot.rig)

## Why

Language models can describe a motion but cannot see whether a foot slides or a hand goes through a table. AnimScribe closes that loop: it measures the result, names the time, the body part and often the line that cures it. `animscribe fix` tries these lines and keeps what helps.

## Try it

```
git clone https://github.com/drproof/animscribe
cd animscribe
node bin/animscribe.js build examples/salute.rig -o out    # .glb, .png sheet, .html viewer
node bin/animscribe.js check examples/salute.rig           # feedback only
node bin/animscribe.js guide pose                         # the format, written for the agent
node --test                                           # tests
```

To use it with an agent, give it this folder and one sentence: *"Read `node bin/animscribe.js guide` first, then animate ..."*. The guides are written for the agent.

## What it can do

- **People**: a built-in figure or your own two-legged `.glb`. Walking, running, fighting, sitting, kneeling, carrying, throwing, with face and fingers if the model has them.
- **Animals**: dog, wolf, cat, bear, horse and dragon are built in.
- **Any other body**: snake, bird, spider, octopus, walking machine. AnimScribe reads the skeleton and gives the limbs short names.
- **Machines**: joints, gears, hydraulics, grippers.
- **Poses from pictures** (optional): the agent reads joint positions off single frames of a real movement seen from the side, `trace` turns them into poses and timing. Hidden arms and legs are filled in by rule or by one line of text. See `animscribe guide trace`.
- **Finished clips**: move them to another skeleton, change timing or target, join them into scenes.
- **Checks**: ground contact, sliding, balance, joint limits, collisions, jolts. Your own demands are one line: `expect hand.r touches Table 1.2`.

## Where it runs

The result is a standard `.glb` (glTF 2.0) with skeleton and clips.

- **Tested**: Godot 4. `animscribe build f.rig --godot` also writes each clip as a Godot animation.
- **Without an engine, tested in Chromium**: `animscribe build f.rig` also writes a web page that plays the `.glb` with three.js.
- **Not tested by us**: Unity, which needs a package such as [UnityGLTF](https://github.com/KhronosGroup/UnityGLTF) to import `.glb`, Unreal Engine 5, and other programs that load `.glb`.

## How good is it?

One small test on 30 December 2026: Claude Opus 5.6 at medium effort, two animation tasks, a fresh agent for each run, once with AnimScribe 0.54.1 and once without.

| | with AnimScribe | without |
|---|---|---|
| Requirements met | 20 of 20 | 20 of 20 |
| Time | 5.8 min | 13.8 min |
| Tokens in context at the end | 159,000 | 220,000 |
| Error points in an independent check | 19 | 5 |

So it was faster and used fewer tokens, but the motions had more small flaws, mostly tiny jolts in tentacles, once an arm up to 3.2 cm inside a leg. No run had a serious error. This is a single run per task and version, not proof, and one of the two tasks had been used before to improve the tool.

It also does not mean the motions look better. In an earlier blind comparison with older versions (0.47 and 0.50), the author preferred the motion made without the tool in three of seven pairs, saw no difference in four, and never preferred the one made with it. Calm, natural motion is what we are working on.

## Limits

- Fast running (above about 2.4 m/s) is extrapolated, not measured.
- Collisions are checked with simplified bodies.
- No cloth or full physics simulation.
- `.fbx` files have to be converted to `.glb` first.
- Clean measurements do not guarantee that a motion looks natural. Look at the result.

## Development

Pull requests are tested on Linux and Windows. The comments in the source code are still in German.

## License

[PolyForm Small Business 1.0.0](LICENSE.md): the source is available, but this is not open source as defined by the OSI. Free for companies with fewer than 100 people and less than 1 million USD revenue (2019, adjusted for inflation). Larger companies need a separate license.

The walking and running curves are derived from the [100STYLE dataset](https://zenodo.org/record/8127870) (Mason, Starke, Komura, CC BY 4.0), see [NOTICE](NOTICE). No recordings or third-party models are included.
