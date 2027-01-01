# Unusual skeletons
Run `animscribe pose model.glb` once for chain and object names. Save f.rig beside the model.

```
creature from model.glb
clip Lift auto
nature body organic heavy
poses
0 rest
1.5 at=0,60
2 head.to=Fruit.top
2.3 hold
3 head=0,45
expect head.tip touches Fruit 2-2.3
```

Adapt names, distances and targets to the task. Repeat from clip for another motion, e.g. change heavy to playful. Use mech for motors, fluid for tentacles.
Seconds, cm, degrees. at=LEFT,FORWARD walks automatically. Only at and face persist. hold repeats a pose. CHAIN=SIDE,UP bends it. CHAIN.to=X,Y,Z reaches a scene point (Y up). Use ~ for automatic timing. Write one expect line for each thing the request asks for, e.g. expect motion taps A.tip floor 2, expect motion forward body 50, expect A clear B 1cm (use chain names).
Run `animscribe check f.rig`. FIX means correct the reported issues (or try `animscribe fix f.rig` once). REVIEW needs a decision. READY means stop editing. Style tips are optional.
When fix retimes a reach and hold, an exactly matching touch window follows them. Append fixed to that expectation for absolute times.
Deliver with `animscribe export f.rig --keep --verify -o out.glb`. Check the reopened result. No more guides needed.
