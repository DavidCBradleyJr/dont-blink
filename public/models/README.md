# Drop-in models

Put any of these `.glb` files here. The dev server reloads and uses it in place of the built-in mesh.
Files that are not here are never requested.

| File | Used for |
| --- | --- |
| `figure.glb` | The intruder in every scare. Rigged, and posed in `src/scene/rig.js` |
| `figure_peek.glb` | Leaning around the bedroom door |
| `figure_stand.glb` | Standing in the room, at the foot of the bed, beside the pillow |
| `figure_lunge.glb` | Crawling onto the bed, and every jumpscare |
| `bed.glb` | Bed with its bedding |
| `nightstand.glb` | Nightstand (the clock stays, because it is the timer) |
| `chair.glb` | Chair in the corner |
| `wardrobe.glb` | The closet on the left wall |

The three `figure_*` files are optional. Each one replaces `figure.glb` for its own scares only.

- `figure.glb` needs a skeleton with Mixamo bone names (Tripo: rig as biped, spec `mixamo`). If you swap it, re-measure `eyes` and `jaw` under `figure` in `src/config.js`.
- Models are centred, stood on the floor and scaled to fit automatically.
- The front should face +Z. If it doesn't, set `rotationY` for that model in `src/config.js`.
- Name a node `head` in a figure to aim jumpscares exactly at its face. Otherwise tune `face` in `src/config.js`.
- Name a node `door` in the wardrobe and put its origin on the hinge, and it will swing open.
  Hinge it on the right as you face it, or the open door hides what is inside from the bed.
  A wardrobe that is one solid mesh rattles and leans instead, with the eyes showing at its front.
- Meshopt-compressed files work. Draco and KTX2 files don't, so export without them.
