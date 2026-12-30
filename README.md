# AnimScribe

**Animation and rigging for AI agents, from short text.** An agent writes a few lines, AnimScribe turns them into a rigged, animated `.glb` and answers in words what is wrong with the motion. No Blender, no GPU, no packages: only Node.js 18 or newer.

![A figure sneaks up and thrusts with a dagger](docs/ambush.png)

These lines made the motion above. The steps, the weight shift and the follow-through are filled in by the tool:

```
figure h 1.75
part Dagger cyl .014,.11 at 1,1,0 mat wood
part Blade box .035,.2,.008 < Dagger at 1,1.155,0 mat steel
weapon Dagger hand.r

clip Ambush auto
poses
0 stand
.5 crouch
1.9 crouch at=0,110
2.3 crouch windup at=0,115
2.6 crouch:.5 thrust at=0,130
3 hold
3.4 crouch pull at=0,130
4.4 stand at=0,110
```

`animscribe check` then reports without any picture:

```
OK Ambush 4.4s
  balance ok
  fastest: hand.r 9.3m/s at 2.42, foot.r 7m/s, hips 3.6m/s
```

## Why

Language models can describe a motion but cannot see whether a foot slides or a hand goes through a table. AnimScribe closes that loop: it measures the result, names the time, the body part and often the line that cures it. `animscribe fix` tries these lines and keeps what helps.

## Try it

```
node bin/animscribe.js build examples/poses.rig -o out    # .glb, .png sheet, .html viewer
node bin/animscribe.js check examples/poses.rig           # feedback only
node bin/animscribe.js guide pose                         # the format, written for the agent
node --test                                           # tests
```

To use it with an agent, give it this folder and one sentence: *"Read `node bin/animscribe.js guide` first, then animate ..."*. The guides are written for the agent.

## What it can do

- **People**: a built-in figure or your own two-legged `.glb`. Walking, running, fighting, sitting, kneeling, carrying, throwing, with face and fingers if the model has them.
- **Animals**: dog, wolf, cat, bear, horse and dragon are built in.
- **Any other body**: snake, bird, spider, octopus, walking machine. AnimScribe reads the skeleton and gives the limbs short names.
- **Machines**: joints, gears, hydraulics, grippers.
- **Finished clips**: move them to another skeleton, change timing or target, join them into scenes.
- **Checks**: ground contact, sliding, balance, joint limits, collisions, jolts. Your own demands are one line: `expect hand.r touches Table 1.2`.

![A wolf at a gallop](docs/wolf.png)

The result is a normal `.glb`. Tested with Godot 4. Unity and Unreal should import it, but we have not tested that ourselves.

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
