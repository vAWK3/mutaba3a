# Goal pictures for MTB3A

MTB3A is an Arabic-first money app. On its personal side, people save toward a goal: a trip, a car, a home. The goal's picture opens the screen. It starts as an outline and fills with colour from the bottom up as the person saves. When it is full, they have reached it.

Look at `screens/` first. The pictures in them are placeholders: use them for size and place, not for style. The style to match is in `reference/illustrations/`.

**How they relate to the existing art:** today's illustrations are single objects in purple outline, with pale fills and one orange accent. Goal pictures are fuller: a whole scene, filled edge to edge. Keep the same rounded shapes, the 3 px line where a line is needed, and the calm. The line version should look at home beside the existing art.

## 1. Six pictures

| File name | Subject | Notes |
|---|---|---|
| `goal-trip` | Any trip | No landmark, flag or place of worship. The placeholder skyline is only a stand-in. |
| `goal-car` | A car | No brand |
| `goal-home` | A home | Suits a flat or a house |
| `goal-wedding` | A wedding | No people |
| `goal-cushion` | Money kept for the unexpected | Calm and safe, not an alarm |
| `goal-other` | Any other goal | Open and hopeful, no specific object |

**Two files for each picture:**
- `goal-trip-colour.svg`: the finished picture.
- `goal-trip-line.svg`: the same drawing in outline.

The app lays one exactly over the other and shows the colour up to the saved level, so every shape must sit in the same place in both.

**It has to work at any level.** Please check 5%, 25%, 50%, 75% and 95%:
- At 5% there is already something to see at the foot.
- At 50% the subject is recognisable.
- Keep one good detail near the top, so the last part is worth waiting for.
- The colour's edge is a straight horizontal line. Avoid large empty areas where the level would seem not to move.

**Size:** `viewBox="0 0 320 200"`, drawn to the edges; the app rounds the corners. It is also shown at 54 x 40, so keep the main shape bold.

**Direction:** one version for Arabic and English. Nothing should look wrong when it isn't mirrored.

## 2. The "goal reached" moment

About 1.2 seconds, starting as the last of the colour arrives. Calm and proud. No confetti, no text, no loop. One motion that works on all six pictures is better than six.

Please give:
- a short spec in the form of `reference/motion/motion-pilot-ended-settle-spec.md`: which part moves, from what to what, when, and the easing
- a still for people who turn motion off

## 3. Two icons

| File name | Used for |
|---|---|
| `goal.svg` | The Goals tab |
| `road.svg` | The Your year tab, where the year is drawn as a road |

24 x 24, 2 px round line, `currentColor`, with one solid dot as part of the drawing. Match `reference/icons/`. The dot has `id="nuqta"`. If the road reads wrongly in Arabic, add `road-rtl.svg`.

## Drawing rules (the app's importer refuses anything else)

**Colours in the pictures:** only these nine, written as hex. Draw light mode only. The app turns each one into its dark value by itself, so no dark files are needed.

| Name | Use this | Becomes in dark mode |
|---|---|---|
| Purple | `#795DBA` | `#BCA9F7` |
| Lavender | `#E0D7FF` | `#453A64` |
| Pale lavender | `#F4F2FB` | `#3B334C` |
| Orange | `#E89960` | `#EEA471` |
| Peach | `#FED4B9` | `#5F371B` |
| Green | `#51B48D` | `#62C49D` |
| Mint | `#BAEBD4` | `#134E39` |
| Butter | `#F6E8B3` | `#57451E` |
| Surface | `#FFFCF7` | `#2E273C` |

**Two more, added on 2026-12-24 after the first three pictures:** they stay light in dark mode, for clouds, stripes, stars, lit windows and lamps.

| Name | Use this | Becomes in dark mode |
|---|---|---|
| Cloud | `#FDF8F0` | `#F4EEE4` |
| Glow | `#FBE7A1` | `#F0DE99` |

Adding them to the importer (`tool/illustration_set.dart`, `IllustrationColor`) is part of MUT-2457, which also swaps them into trip, car and home.

There is no blue, black or grey. Pale tones turn deep in dark mode, so check that neighbouring shapes still separate. `palette.svg` shows both sets.

**Line version:** lines in purple `#795DBA`, on a pale lavender `#F4F2FB` ground.

**Allowed:** `svg`, `g`, `path`, `rect`, `circle`; flat `fill` and `stroke`; `stroke-width`, `stroke-linecap`, `stroke-linejoin`, `stroke-dasharray`; `transform="rotate(angle cx cy)"`.

**Not allowed:** gradients, opacity, filters, masks, clip paths, text, images, `use`, `style` or `class`, `ellipse`, `line`, `polygon`, other transforms.

Give each main part an `id`, the same one in both files.

## Please deliver

```
pictures/  goal-trip-colour.svg, goal-trip-line.svg, and so on (12 files)
motion/    goal-reached-spec.md, goal-reached-still.svg
icons/     goal.svg, road.svg
preview.png  all six pictures at 5, 25, 50, 75, 95 and 100%, in light and dark
```

If you're short on time, start with trip, car and home.
