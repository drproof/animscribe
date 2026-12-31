# AnimScribe

**Animation and rigging for AI agents, from short text.** An agent writes a few lines, AnimScribe turns them into a rigged, animated `.glb` and answers in words what is wrong with the motion. No Blender, no GPU, no packages: only Node.js 18 or newer.

**Any body. Any engine, or none. Editable line by line.**

- **Any body**: people, animals, dragons, tentacles, machines. Built from text, or your own `.glb`, with or without a skeleton.
- **Any engine, or none**: the result is a standard `.glb` that depends on no engine. It is made to work wherever `.glb` files with animation load: a game engine, a web page, your own program. See [what we have tested](#where-it-runs).
- **Editable line by line**: a motion is a short text, not a finished block. Change the line for the left arm and keep the rest.

**Made for indie developers and hobby projects.** Many text-to-motion models learn from motion data that is licensed for non-commercial research only, such as [AMASS](https://amass.is.tue.mpg.de/license.html). AnimScribe contains no such data and no motion model: movement comes from rules, plus averaged walking and running values from [100STYLE](https://zenodo.org/record/8127870), a dataset whose CC BY 4.0 license allows commercial use with credit. Small companies can use AnimScribe for free, in games they sell too, see [License](#license).

![A green dragon takes off, flies and lands](docs/dragon-flight.webp)

These lines describe the motion above. The steps between the clips are filled in by the tool:

```
clip Stand 6 loop
idle

clip Fly 1 loop
gait fly

clip Takeoff 3
takeoff

clip Land 3
land

clip Flight 11
chain Stand .8 Takeoff Fly 3 Land Stand fit
```

Put `beast dragon` on top and they run today with the built-in dragon: [full example](examples/flight.rig). `animscribe check` then reports without any picture (shortened):

```
OK Takeoff 3s
  leaves the ground at 1.26s, ends like gait fly at height 2.2m
OK Land 3s
  touches down at 1.80s, ends like idle
OK Flight 11s
  Stand 0, Stand>Takeoff 0.8, Takeoff 1.6, Takeoff>Fly 3.9, Fly 4.6, Fly>Land 7.6, Land 8.34, Stand 10.62s
```

## Gallery

| | |
|:---:|:---:|
| ![A warrior walks, waves and strikes](docs/warrior.webp)<br>**Warrior**: `gait walk`, `greet`, `strike slash` | ![A robot walks, waves and kicks](docs/robot.webp)<br>**Robot**: `gait walk`, `greet`, `strike kick` |
| ![A wolf walks, trots, gallops and howls](docs/wolf.webp)<br>**Wolf**: `gait walk`, `trot`, `gallop`, `howl` | ![A griffin takes off, flies and lands](docs/griffin.webp)<br>**Griffin**: `takeoff`, `gait fly`, `land` |
| ![An octopus floats, attacks and swims](docs/octopus.webp)<br>**Octopus**: `wave tentacle*` and a few poses | ![A dragon roars with its mouth open](docs/dragon-roar.webp)<br>**Dragon**: `roar` |

The six models were made with [Tripo](https://www.tripo3d.ai) and came without a skeleton. AnimScribe gave them their bones, their motion and, for the dragon's roar, a mouth that opens: the agent looks at pictures of the model and names the joints, `animscribe rig` does the rest. See `animscribe guide rig`.

### Two lines, two hands

![The warrior moves a cube with her right hand and a ball with her left](docs/warrior-grab.webp)

```
grab hand.r Cube 1-2.8 to -.03,.95,.48
grab hand.l Ball 4.4-6.2 to .11,.95,.48
```

The thumb closes on one side, the fingers on the other. Where they go is read off the model's own hand: length and thickness of each finger, and its skin. This works for boxes and balls about 8 to 15 cm wide while the figure stands, on the built-in figure and on models with three bones in each finger. The warrior was measured in 30 scenes with this grip, without a finding.

More to try in the [examples](examples): [walk and salute](examples/salute.rig), [face and hands](examples/greeting.rig), [wolf](examples/wolf.rig), [dragon](examples/dragon.rig), [octopus](examples/octopus.rig), [gripper robot](examples/robot.rig).

## Why

Language models can describe a motion but cannot see whether a foot slides or a hand goes through a table. AnimScribe closes that loop: it measures the result, names the time, the body part and often the line that cures it. `animscribe fix` tries these lines and keeps what helps.

## Try it

```
git clone https://github.com/drproof/animscribe
cd animscribe
node bin/animscribe.js build examples/flight.rig -o out    # .glb, .png sheet, .html viewer
node bin/animscribe.js check examples/flight.rig           # feedback only
node bin/animscribe.js guide pose                         # the format, written for the agent
node --test                                           # tests
```

To use it with an agent, give it this folder and one sentence: *"Read `node bin/animscribe.js guide` first, then animate ..."*. The guides are written for the agent.

## What it can do

- **People**: a built-in figure or your own two-legged `.glb`. Walking, running, fighting, sitting, kneeling, carrying, throwing, with face and fingers if the model has them.
- **Animals**: dog, wolf, cat, bear, horse and dragon are built in.
- **Any other body**: snake, bird, spider, octopus, walking machine. AnimScribe reads the skeleton and gives the limbs short names.
- **Models without a skeleton**: `animscribe rig` builds the bones and decides which skin follows which bone. Mesh and texture stay as they are, unless you ask for a mouth that opens.
- **Machines**: joints, gears, hydraulics, grippers.
  Walkers with four or more feet can shift their weight before each step and look for better footholds by themselves, see `animscribe guide machines`.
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
