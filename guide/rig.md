# A skeleton for a model that has none
Only for a finished .glb or .obj without bones, for example from a 3D generator. `animscribe pose MODEL.glb` says "has no bones" then. A model with a skeleton needs nothing from here.
You look at pictures and name the joints. animscribe builds the bones, decides which skin follows which bone, and writes a .glb that works like any other. Mesh, material and texture stay as they are.
```
animscribe points cow.obj --height 140 -o p.png     # side, front, top with a ruler in cm. Look at it
animscribe points cow.bones -o p.png                # the same with your joints drawn in, numbered. Look once more
animscribe rig    cow.bones -o cow_rigged.glb       # OK, or findings, each with -> the change that cures it
animscribe pose   cow_rigged.glb                    # it prints how your .rig file starts, see "Afterwards"
```
**First picture**: in the side view the nose must point LEFT. If it points right, add `--faces -z`; if the side view shows the front, `--faces +x` or `-x`; if the body lies down, `--up z`. An .obj without .mtl: `--texture skin.png`.
```
skeleton for cow.obj
faces -z                       # the way it looks in its own file: +z (default) -z +x -x
height 140                     # cm, the size it should have
hips     0,58,-40              # LEFT,UP,FORWARD in cm as the ruler shows them. The first joint carries everything
spine    0,60,-14              # hangs on the line above
chest    0,62,10
head     0,84,20
nose     0,86,68 end           # an end is no joint, only how far the last bone reaches
ear.lr   22,118,36 < head      # .lr = both sides, you give the left one. `< NAME` = hangs on that joint
eartip.lr 37,120,32 end
leg.lr   16,44,-46 < hips
knee.lr  ?,25,-49              # ? = animscribe finds the middle of the flesh on this line, one per joint
foot.lr  ?,9,-49
toe.lr   ?,4,-42 end
```
**Where joints go**: inside the body, in the middle of the limb, where it bends: read UP and FORWARD from the side view, LEFT from the front view or `?`. The top joint of a leg lies inside the trunk, not where the leg leaves it.
**Which joints**: only what should move. Animal: hips, spine, chest, neck, head, tail in 1 to 4 parts, legs as below. Person: hips spine chest neck head, arms, legs. Horns, eyes and buttons need none. End every limb, tail and head with an `end` at its tip; without one the last bone runs straight on to the skin.
**Names** give the role, use these: person `arm elbow hand`, `leg knee foot toe`. Animal: per front leg `clav arm elbow hand paw`, per hind leg `leg knee foot toe`, neck neck1 neck2, tail1..tail4, wing.lr wing1.lr wing2.lr wingtip.lr. Fingers: `thumb1.lr thumb2.lr thumbtip.lr`, the same with index middle ring pinky, each beginning `< hand`. Read them off a close-up: `animscribe points f.bones --focus hand.l:14`.
**Shoulder of an animal**: `arm` = the point of the shoulder, at the front of the chest and low, about .8 of the height of the hips; `clav` = the top of the shoulder blade, above and a little behind, `< chest`. An `arm` set too high makes short steps.
**Hair, braids, clothes, jewellery get no bones.** They ride rigidly on the joint they hang on. If a braid lies on the back it would stick to the back: trace it with joints and end the first line with `rigid`: `braid1 0,150,-14 < head rigid`, then `braid2 ...`. That makes no bone, it only says that this skin belongs to the head. Only if it was asked for, leave `rigid` out and it becomes a chain that can swing.
**Mouth** for roaring, howling, biting. A closed mouth is one piece of skin, animscribe cuts it open and builds palate, tongue and teeth: two lines, read off a close-up (`--focus 0,64,42:12 --views side`, the lips show as an edge):
```
jaw 0,65.5,35 < head                            # the hinge, below the ear
lips 64,41.5 62.7,43.5 62,46 61.8,50 teeth 7    # UP,FORWARD from the corner of the mouth along the lips to just in front of the muzzle; `beak` = no teeth
```
A hooked beak: let the last points drop steeply between hook and lower beak. A model generated with an open mouth needs only the line `jaw`. Then `roar`, `howl`, `bite` open it, in rows `+jaw.flex 0:0 .5:26`, with `creature from` `jaw=0,-26`.
**Generated models**: from Tripo they look along `faces +x`. `compressed` in the error: `npx @gltf-transform/cli copy in.glb a.glb`, then `dequantize a.glb out.glb`. Look at the pictures before you rig: two tails, a twisted trunk or paws at different heights are cured by a new model, not by bones.
**Limits**: one resting pose with limbs apart from each other. Arms that touch the body in the mesh are one piece with it. Fingers and faces are possible but coarse.
Findings: OUTSIDE not inside the body. EMPTY the joint moves hardly any skin: a short thick neck needs none, drop it. SAME two joints in one place.
Afterwards bend it once and look: `animscribe sheet f.rig CLIP`. Then take the worked-out motions, they look far better than poses of your own:
- person: `figure from cow_rigged.glb`, one line per clip: `gait walk`, `idle look 1`, `greet to -35 times 3`, `strike slash` (`animscribe guide figure`)
- four legs, wings or not: `beast from cow_rigged.glb`: `gait walk|trot|gallop`, `idle`, `jump`, `howl`, `roar`; with wings `gait fly`, `takeoff`, `land`, all in one: `chain Stand .8 Takeoff Fly 3 Land Stand fit` (`animscribe guide creatures`)
- anything else, octopus, snake, bird, spider: `creature from cow_rigged.glb` (`animscribe guide body`). For the two above only if a pose is missing there.
**Rights**: the model needs a licence that allows your use, bones do not change that.
