# Motion goals for creature clips

## Plan from a short request

After the clip declaration, include one original request. Keep authoring poses as usual.

```
intent Der Fühler tastet zweimal über den Boden.
```

For general creature clips the planner recognizes a limited set of German and English phrases for contacts, sequencing, paired swings, waves, reaching, travel, bowing and vertical motion. It uses rest geometry, object names, relative sizes and heights to bind the request. An unspecified wave direction allows either order (`motion ripple`). The derived checks appear under EXPECT. Check these against the request, especially on ambiguous rigs. Unrecognized requests need review. A partially recognized sentence can leave some requirements unchecked.

An intent permits bounded pose repairs. Checks without an intent remain pure assertions. Repairs can project numeric targets toward objects, lift transfer waypoints, refine paired spacing, correct mirrored directions and change vertical offsets. The planner tests at most 24 alternatives and accepts a repair only after checking the pose result and its reopened GLB. AUTO prints the change and previous issues. Source files are never rewritten by this planner. Declared expectations stay in force. A clean preview is no substitute for verifying the actual delivery file with export --keep --verify.

## Declare precise checks

Put a measurable request after the poses. These checks use the solved animation. They also work with `check file.glb -e "motion fall body 20"`. With at least one motion goal, all of the clip's expectations travel in the animation extras under animscribeGoals. Reopening the exported GLB measures them again. If a third-party editor removes extras, pass the goals again. Always check the source as well, since IK errors are properties of the original request.

```
expect motion sequence head.tip Pearl Cube
expect motion return head 4
```

Replace the names with chains and things from the model guide. Use one of the following forms per line.

| After expect motion | Measurement |
|---|---|
| touch A.tip Box | At least one contact |
| taps A.tip floor 2 | Two approaches and releases, beginning and ending clear |
| together A.tip:Box B.tip:Ball | All pairs touch in a common frame |
| sequence A.tip Box Ball | Last touch of each object precedes first touch of the next |
| rise body 30 | Maximum ascent of at least 30 cm relative to the first sample |
| fall head 20 | Maximum descent of the tip by at least 20 cm |
| forward body 50 | At least 50 cm along the initial forward axis |
| return body 2 | Leave a 2 cm radius and finish within that radius |
| excursion A 5 | Tip moves at least 5 cm in body coordinates |
| opposed tail.l tail.r | Lateral swings relative to the body with correlation at most −0.75, a reversal and at least 5% of each chain length in travel |
| wave A B C | Three or more tips cross 25% of their own peak excursions in the named order. Excursions must reach 5% of chain length |
| reach A Box | Tip comes within 2% of chain length of the ideal gap from a fully extended chain. This is a geometric bound. Use touch for mandatory contact |

Contact uses surface samples within 3 mm. A gap above 6 mm resets a tap. Floor or object penetration deeper than 3 mm fails the contact rule. Independent collision checks still apply. Add a regular timed expectation for dwell, for example `expect head.tip touches Pearl 0.3cm 1-1.3`. Use `expect legs planted` or `expect figure still last .4` for stance and stops.

READY covers the checks and declared goals only. Style, intent outside the rules, joint-limited optimality and motion between samples still need judgment.
