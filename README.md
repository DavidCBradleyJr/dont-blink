# Don't Blink

A first-person horror game for the browser. It is 3:00 AM, and your webcam watches your eyelids. There are two ways to play, picked on the title screen:

- **Keep it out:** get out of bed and shut the door, the window and the closet before something gets in. Each blink helps it.
- **Lie still:** stay in bed. Every time your eyes close, it gets closer.

## Run it

Needs Node 20.19 or newer.

```sh
npm install
npm run dev      # http://localhost:5173
npm test         # the rules of both games
npm run build    # static site in dist/
```

With the camera, the game first learns your open eyes for two seconds, then asks you to blink twice so it knows what your blink looks like, glasses included. If it still misses blinks, lower **Blink threshold** in Settings; if it counts squints, raise it.

The camera only works on `localhost` or `https`. Without one, choose **Play without a camera**. In Lie still, that option is **Test with Spacebar** (hold Space to close your eyes), or **Play by touch** on a phone (hold the screen).

Every merge to `main` runs the tests and deploys to https://davidcbradleyjr.github.io/dont-blink/.

## Keep it out

| | Keyboard and mouse | Controller | Touch |
| --- | --- | --- | --- |
| Walk | `W` `A` `S` `D`, or up and down arrows | Left stick, or d-pad up and down | Left thumb |
| Turn | Mouse, or left and right arrows | Right stick, or d-pad left and right | Right thumb |
| Use | `E` or the left button | A or RT | The button that appears |
| Blink (no camera) | `Space` | B or LT | Blink button |

On an iPhone or iPad, tap the page first and then press a button: Safari and Chrome hide controllers from a page until it has been tapped. Settings shows what the browser reports, and **Set up right stick** there fixes a stick that turns the wrong way.

- It tries one way in at a time. Stand close and tap Use fast to shut it: it keeps pushing between taps. Each blink lets it push 12% further. It may burst it open again just as it is about to shut, so keep tapping.
- Later on it may start without a sound. Look around.
- Later still, a blink while you are on your feet may let it in behind you. Listen for it and turn round.
- What is at the door, window or closet has its hands on it. It heaves every second or so, and the thing moves with it.
- When it is under the bed, get off the floor and stay in bed until it goes.
- If it gets in, it only moves while you aren't looking. Stare without blinking and it leaves: 4 seconds the first time, longer after that. From its second visit the lights cut out while you stare, and it is nearer when they return.
- Without a camera your eyes get heavy and shut by themselves every 7 to 10 seconds. Blink first to choose the moment.
- It gets faster all night, and it never ends. The game over screen keeps your longest time.

The rules are in `src/game/night.js`, where its hands go is in `src/scene/grips.js`, and their numbers are `NIGHT`, `BODY` and `WEARY` in `src/config.js`.

## Lie still

- Eyes shut for 120 ms is one blink, and the threat usually moves one stage. Now and then a blink changes nothing, and once a run it may back off, then return at least as close as it was.
- Still shut at 600 ms, it moves again, and then every 500 ms until you look.
- The first beat fades in by itself after four calm seconds. The jumpscare comes on the fifth blink at the earliest, and the ninth at the latest.
- If the camera loses your face, you get a warning. After 1.5 seconds it counts as closed eyes.

Each run picks one of four paths at random, never the same one twice in a row. Pick a specific one in Settings.

| Key | |
| --- | --- |
| `C` | Clip Mode: your face and an eye bar in the corner |
| `Esc` | Settings, which also pauses. Start on a controller |

## Make it yours

- **Models:** drop `.glb` files in `public/models/`. See [its README](public/models/README.md).
- **Sounds:** drop `.mp3`, `.wav` or `.ogg` files in `public/audio/`. See [its README](public/audio/README.md).
- **Tuning:** timings, thresholds, how often it holds back (`NERVE`), light levels and model placement are in `src/config.js`.
- **Scares:** each stage of each path is data in `src/game/paths.js`. So are the small things that change around the room (`WRONGS`). Jumpscare motion is in `src/scene/jumpscares.js`.

## Privacy

Face tracking runs in the page with MediaPipe, and its files are served from this site. Video is never recorded or sent.
One still is taken during the jumpscare for the game over screen. It is held in memory, never saved or sent, and dropped on the next run. Turn it off in Settings.
MediaPipe also tries to send usage metrics to Google. The page's content security policy blocks that, so the console shows a blocked request to `odml.pa.googleapis.com` after about a minute. That is expected.
To allow it, or to load anything from another host, edit the `Content-Security-Policy` tag in `index.html`.

## Credits

The intruder was generated with Tripo. Three.js (MIT), MediaPipe Tasks and its Face Landmarker and Selfie Segmenter models (Apache 2.0), EB Garamond (OFL).
