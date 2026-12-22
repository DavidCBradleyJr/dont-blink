# Don't Blink

A first-person horror micro-game for the browser. You are in bed at 3:00 AM. Your webcam watches your eyelids, and every time they close, something gets closer.

## Run it

Needs Node 20.19 or newer.

```sh
npm install
npm run dev      # http://localhost:5173
npm test         # blink rules and scare paths
npm run build    # static site in dist/
```

The camera only works on `localhost` or `https`. Without one, choose **Test with Spacebar** and hold Space to close your eyes. On a phone, that option is **Play by touch**: hold the screen instead.

Every merge to `main` runs the tests and deploys to https://davidcbradleyjr.github.io/dont-blink/.

## Rules

- Eyes shut for 120 ms is one blink, and the threat usually moves one stage. Now and then a blink changes nothing, and once a run it may back off, then return at least as close as it was.
- Still shut at 600 ms, it moves again, and then every 500 ms until you look.
- The first beat fades in by itself after four calm seconds. The jumpscare comes on the fifth blink at the earliest, and the ninth at the latest.
- If the camera loses your face, you get a warning. After 1.5 seconds it counts as closed eyes.

Each run picks one of four paths at random, never the same one twice in a row. Pick a specific one in Settings.

| Key | |
| --- | --- |
| `C` | Clip Mode: your face and an eye bar in the corner |
| `Esc` | Settings, which also pauses |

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
