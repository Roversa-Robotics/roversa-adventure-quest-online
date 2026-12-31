# Roversa Adventure Quest (online)

A browser game for all ages, based on the Roversa Adventure Quest classroom game
from [Roversa Robotics](https://roversa.com). Line up Roversa puzzle pieces to build an
algorithm, press **GO**, and watch the robot drive to every destination.

**[▶ Play it now](https://quest.roversa.com/)** at https://quest.roversa.com

Works on computers, tablets and phones. No build step: it is plain HTML, CSS
and JavaScript.

## Installing it like an app

The game can be installed with its own Roversa icon and opens full screen:

- **Android and Chromebooks (Chrome)**: tap **Install app** on the title screen,
  or use the browser menu's *Install app* / *Add to Home screen*.
- **iPhone and iPad (Safari)**: tap **Share**, then **Add to Home Screen**. The
  title screen shows this hint until it is closed.

Once installed (or after one visit), it also works offline.

## Ways to play

- **Adventures**: starts with **Meet Roversa**, a guided tutorial where a pointing
  hand shows which end is Roversa's front and how puzzle pieces line up into an
  algorithm. It opens on its own the first time. Then ten short levels introduce
  one idea at a time (Forward, Turn Left and Turn Right, obstacles, Backward,
  repeat, Wild). A **Your mission** card shows the bouncing pictures to visit
  and the obstacles to drive around the first time a map has new ones, and a
  **Visit** bar above the map ticks each one off. A level with a new puzzle
  piece then shows what it does. If an
  algorithm misses, Roversa shows where it stopped, then goes back to the start,
  where every GO begins. Earn up to three stars by using the fewest pieces.
  Each world ends with a **Find the Square** level: the algorithm is already
  built, and players tap the square where they think Roversa will stop. A wrong
  guess shows where Roversa was after each puzzle piece, then moves on to a new
  algorithm. Three stars for getting the first one right.
- **Dice Quest**: the classroom game. Roll the Roversa die five times, arrange all
  five pieces, and run them. Roversa stays where it stops. First robot to visit
  all three treasures wins. One or two players on one device (or against the AI
  Opponent), each picking a robot costume, or 2 to 4 players on their own
  devices (see below). Each player's card on top is the color of their robot's
  flag and wheels, and a small tag with their costume sits next to their robot on
  the map, so players can tell the robots apart without relying on color.
- **Roversa Code Quest** ("Code Quest" for short; prototype, issues #138, #142 and #144), the purple
  button on the title screen: building algorithms in four levels.
  - Level 1: Forward, Backward, Turn Left and Turn Right with a count of 1 to 9,
    and Beep.
  - Level 2 adds Loop and Loop end, Wait, Play a sound and Show a picture (21
    pictures, including blank and pairs for animations, like a big and a small
    heart for a heartbeat). The sounds are the micro:bit V2's built-in sounds
    (giggle, happy, hello, mysterious, sad, slide, soaring, spring, twinkle,
    yawn) plus Beep, so the robot can play them too. The screen makes them
    the way the micro:bit does (`js/microbit-sounds.js`, a copy of CODAL's
    sound synthesizer), so they sound alike; `node tools/check-sounds.js`
    checks it.
  - Level 3 adds Wait for clap and Wait for shadow (each with a time limit),
    Make a tune and Draw a picture, plus the map settings.
  - Level 4 adds When Roversa bumps, Yes or no and Stop (in the bump rule, Stop
    ends the algorithm instead of carrying on).
  - Tap a piece in the algorithm to set it up with sliders, pictures or bells
    (no keyboard); press and hold any piece (or tap ? on the tray, then a piece) for its help card. Tapping the same
    piece again counts it up (Forward three times makes Forward 3).
  - The red Back to start button puts Roversa back on the start square and
    keeps the algorithm; the gray Clear button empties the algorithm. Go always
    starts from the start square.
  - It runs on the screen only for now: pictures show on a copy of Roversa's red
    5x5 lights (only Show a picture and Draw a picture change them; sensor
    prompts play over them and then go away), sounds play on the device, and
    big buttons stand in for the clap and shadow sensors.
  - From Level 3 the microphone button (bottom right of the map) listens for
    claps, and the camera button turns the device's camera into a light sensor:
    cover it with a hand to make a shadow (it looks for the picture getting
    darker, or flat and blurry). The camera picture is never shown or kept: the
    prompt shows a light meter. Both are worked out on the device; nothing is
    sent anywhere.
  - The map grows as Roversa drives past its edges. The map button (bottom left
    of the map) clears the obstacles and puts Roversa back, and from Level 3
    also sets the size (5×5 up to 15×13), walls (Roversa bumps into them), the
    ground (Build anything grass or one of the Adventures worlds) and which of
    that world's obstacles a tap puts down. Tapping an obstacle switches it to
    the world's next obstacle, and after the last one the square is empty again.
  - A run stops with a curious "hmm" and a **?** at 100 moves, or when a wait
    gives up. The eye button hides the map so the algorithm gets the whole
    screen. Each level keeps its own algorithm on the device; the saved data has
    a version number so later versions can upgrade it. Code: `js/code.js`.

## Playing on several devices

**Play on 2-4 devices** (on the Dice Quest screen) lets each player use their own
tablet, phone or computer. One player starts a game and gets a code made of 4
pictures; the others tap **Join a game** and tap the same pictures. Everyone picks
a robot, the first player presses **Start**, and each device shows the other
players' rolls, algorithms and runs as they happen.

How it works:

- The game itself stays on GitHub Pages. Only tiny moves travel between devices
  (the map, each roll, each algorithm), through a small relay on Cloudflare
  ([`relay/`](relay/)): a Worker, plus one Durable Object per game that keeps the
  game's moves so a device that drops can catch up. Every device plays the moves
  out with the same rules ([`js/engine.js`](js/engine.js)).
- Nothing about players is stored: no names, no accounts, no logs. A game is
  deleted 10 minutes after its last device leaves, after 15 minutes if nobody
  starts it, after 20 minutes with no moves, and after 3 hours at most.
- Nothing else in the game uses the relay. If it can't be reached, Adventures,
  Dice Quest on one device and the AI Opponent work as usual; only the
  2-4 devices screens say "Can't connect". The button stays hidden until a
  relay is set up.
- [`js/net.js`](js/net.js) has `VERSION`. Bump it whenever the messages between
  devices change: a device on an older version is asked to update before
  joining, and games already running are not affected.
- Players who drop are skipped after a minute until they come back. A player
  idle for 2 minutes on their own turn is asked "Are you still there?".

### Setting up the relay (once)

All on Cloudflare's free plan, with no credit card:

1. Create a free Cloudflare account (a shared Roversa email is best, with
   two-factor sign-in). A new account gets its `workers.dev` name only after
   its first Worker, so in Workers & Pages click **Create application** >
   **Start with Hello World!** > **Deploy** once (that Worker can be deleted).
2. Create an API token from the **Edit Cloudflare Workers** template.
3. In this repository, Settings > Secrets and variables > Actions:
   - Secrets: `CLOUDFLARE_API_TOKEN` (the token) and `CLOUDFLARE_ACCOUNT_ID`
     (from the Cloudflare dashboard).
   - Variables: `RELAY_URL`, the relay's address: `https://relay.roversa.com`.
     [`relay/wrangler.toml`](relay/wrangler.toml) gives the relay that address
     (roversa.com must be on the same Cloudflare account), because school
     networks that block GitHub may block `workers.dev` too. The relay's
     `workers.dev` address also keeps working.
4. Run Actions > **Dice Quest relay** > Run workflow (it also runs on every merge
   that changes `relay/`), then Actions > **Deploy to GitHub Pages** > Run
   workflow, so the game picks up `RELAY_URL`.

While players wait for a game to start, **Copy invite** (and **Share** on
phones) gives a message with the game's pictures and a link,
`index.html#join-0123`, that opens the game and joins that game.

[`relay/wrangler.toml`](relay/wrangler.toml) lists the pages allowed to open
games (`ALLOWED_ORIGINS`); add a new address there if the game moves.

### Testing it

- `node tools/check-relay.js` checks the relay's rules.
- `index.html?relay=local` plays with no relay at all: open the game in two or
  more tabs of one browser, start a game in one tab and join it from the others.
  The tab that started the game runs it, so closing that tab ends it.
- To run the real relay on a computer, `npx wrangler dev` in `relay/` (port 8787),
  serve the game on port 8000 (above), and open
  `http://localhost:8000/?relay=http://localhost:8787`.

## Puzzle pieces

The pieces match the 3D-printed ones in
[roversa-quest](https://github.com/Roversa-Robotics/roversa-quest), and the Dice
Quest die has the same six faces.

| Piece | Name | Color | What it does |
| --- | --- | --- | --- |
| Up arrow | Forward | purple | Drive one square forward |
| Down arrow | Backward | yellow | Drive one square backward (no turning) |
| Curved arrows | Turn Left, Turn Right | orange (left), blue (right) | Turn 90 degrees in place |
| Roversa word | Repeat | red | Repeat the piece before it |
| Roversa logo | Wild | green | Becomes any arrow you choose |

The game always calls the directions **Forward**, **Backward**, **Turn Left** and
**Turn Right**.

## Driving a real Roversa

Two places drive a real Roversa: **Code Quest** (the purple button on the
title screen) and **Play on a Roversa Robot** on the Dice Quest screen. Each
first opens a page that connects the robot over Web Bluetooth (Chrome or Edge
on Android, Chromebooks, Windows and Mac), with a "How to connect" pop-up for
the device in use, and explains what to do where Web Bluetooth isn't
available (on iPhone and iPad, the Bluefy browser). Once connected it goes on
by itself: to the Code Quest editor, or to Roll 5. With a robot already
connected, both buttons skip the page. Code Quest's page also has **Open Code
Quest**, to play on the screen.

**Roll 5 pieces** (from Dice Quest): roll 5 puzzle pieces, as in Dice Quest,
and use them all, on an **open floor**: an endless grid with no edges or
obstacles, since the real robot may be driving down a hallway. Roversa starts
on the start square facing up, draws its route as a dashed line with a dot
where each piece ended, and the view zooms out to keep the whole route in
sight. A step counter sits on top. Under the pieces, "Ready to do more? Check
out Code Quest." links to Code Quest. (Build anything is gone; its old
address opens the Code Quest editor.)

**GO** and **STEP** send the algorithm to the real Roversa. The robot on the
screen waits for the real one to start each piece, so they move together, and
the end-of-run message waits until the real robot has finished. Roversa stays
where it stopped, like the real robot, and the route keeps growing until
**Start over** clears it and puts Roversa back on the start. Without a robot
connected, only Roversa on the screen drives. Adventures and Dice Quest's
other games never drive the real robot.

**Code Quest** connects with the Bluetooth button in its header. With a robot
connected, the robot runs the algorithm and the screen follows it: the robot
sends a line as it starts each piece (round by round in loops), and Roversa on
the screen waits for it. The map then has no obstacles or walls and can't be
edited, and the microphone and camera buttons go away, because the real
robot's own floor and sensors count. ▶| uses the robot's step mode: it pauses
after each piece until the next ▶|, and ▶ carries on without pausing. Which
pieces a robot can run comes from the capabilities in its HELLO reply
(`steps` in firmware 3.3.0 covers Levels 1 and 2; `tune`, `clap`, `shadow`
and `choice` cover Make a tune, Wait for clap / shadow and Yes or no; see
roversa-firmware #43). The robot listens with its own microphone and light
sensor; for a Yes or no it says which side it picked (`PICK,Y` / `PICK,N`)
and the screen shows that side. With `bumprule` the bump rule goes up as `BUMP,<step>`
lines; when the robot bumps it sends `BUMP`, `BSTEP,<k>` for each rule piece
and `BACK`, and the screen wiggles and runs the rule along with it.
Pieces and levels it can't run are dimmed with a **?** badge, and ▶ then
offers to run on the screen only or to take those pieces out. A robot on
firmware 3.2 can still run moves (sent as letters), but not step mode.
`node tools/check-robot.js` checks the protocol against a pretend robot.

The robot needs Roversa firmware 3.2.0 or later, which speaks this protocol
over the Bluetooth UART service. Each message is one line. The app's lines are
at most 20 bytes; the robot's HELLO reply is longer and arrives in pieces.

| App sends | Robot answers |
| --- | --- |
| `HELLO` | `ROVERSA,fw=<version>,proto=<n>,cmdmax=<max steps>,caps=prog+lock,name=<XXX>,mode=open\|locked,lock=wait\|ok` |
| `CLR` (clear the program) | `OK,0` |
| `ADD,<up to 15 letters>` | nothing |
| `END,<count>` | `OK,<count>` or `ERR,...` |
| `RUN` | `RUN,<count>`, then `STEP,<i>` as each step starts (from 0), then `DONE` |
| `STOP` | `STOPPED` |

After `ROVERSA`, the HELLO fields are `key=value` in any order, and `caps`
lists the robot's features joined by `+`. The app needs `prog` (program
upload) and ignores fields and features it doesn't know, so newer firmware can
add them. A command the robot doesn't have gets `ERR,UNKNOWN,<command>`.

**Locked robots.** The robot's Bluetooth menu can be Open (the default),
Locked or Off. A Locked robot answers HELLO with `lock=wait`: someone at the
robot has to press **Play** before it takes any other command (until then it
answers `ERR,LOCKED`, except `STOP`). The app then shows "Press ▶ on Roversa
[XXX]" with a Cancel button, and waits for the robot to send one of:

| Robot sends | Meaning | The app |
| --- | --- | --- |
| `LOCK,OK` | Play was pressed | Connects as usual |
| `LOCK,NO` | Stop was pressed; the robot drops the link | Says Stop was pressed, try again |
| `LOCK,TIMEOUT` | Nobody answered in 15 s; the robot drops the link | Says nobody pressed Play in time |

Firmware without the Bluetooth menu has no `mode` or `lock` fields and is
treated as Open. `node tools/check-robot.js` checks all of this against a
pretend robot.

The letters are the engine's commands: `F` Forward, `B` Backward, `L` Turn Left,
`R` Turn Right. Repeat and Wild pieces are turned into these before sending.
The code is in [`js/robot.js`](js/robot.js).

## Running it locally

Open `index.html` in a browser, or serve the folder:

```
python3 -m http.server 8000
```

Links to the three main screens: `#adventures`, `#dice-quest` and
`#enter-code-quest` (for example
https://quest.roversa.com/#enter-code-quest; the old `#roversa-robot` still works)
open that screen, the same as tapping its button on the title screen. The
screen addresses work too (`.../adventures`, `.../dice-quest`,
`.../enter-code-quest`, and the old `.../roversa-robot`): `404.html` sends them to the matching `#` link.
roversa.com links to these.

Shortcuts for testing: `index.html#level=3` opens level 3, `index.html#quest=2`
starts a two-player Dice Quest, `index.html?relay=local` turns on
**Play on 2-4 devices** between tabs of one browser, and `index.html#join-0123`
joins the game with pictures 0, 1, 2, 3.

## Adding or changing levels

Levels live in [`js/levels.js`](js/levels.js). Each one is a small text map plus
the pieces the player gets; the key is at the top of the file. After editing, run

```
node tools/check-levels.js
```

to make sure every level can be solved and to see the shortest solution (that
number is what earns three stars).

## Random Challenges

The Random Challenges after the last world make a fresh map each time, from one
world's tiles: Easy is Duck Pond, Medium is Roversa Island and Hard is Under the
Sea. The sizes, obstacles and puzzle pieces for each difficulty are at the top of
[`js/random.js`](js/random.js). A map is only shown after the solver finds it can
be won, so after changing them, run

```
node tools/check-random.js
```

to make lots of challenges for each difficulty, check them, and see how long
they take to make.

## AI Opponent

The AI Opponent's moves are worked out in [`js/ai.js`](js/ai.js). After changing
it, run

```
node tools/check-ai.js
```

to play whole games from tricky spots (like a player boxed in on a treasure the
AI still needs) at each skill level and check they always end. In Dice Quest a
robot that ends 3 turns in a row on the same square goes back to its start
(`STAY_LIMIT` in [`js/engine.js`](js/engine.js)); the same rule holds for players and
the AI Opponent, so a stuck robot can never stop the game.

## Publishing

The game's home is **https://quest.roversa.com**, on Cloudflare Pages. It moved
there from `roversa-robotics.github.io` because many school networks block
GitHub. [`tools/build.sh`](tools/build.sh) builds it into `_site/`: it copies
the files, replaces each `__BUILD__` in the HTML and JavaScript with the commit
id, and fills in the relay address from `RELAY_URL`.

### Cloudflare Pages (quest.roversa.com)

Every merge to `main` publishes the game, and every pull request gets its own
preview address (Cloudflare posts it on the PR). The Pages project settings:

- Workers & Pages > Create > Pages > **Connect to Git**, this repository.
- Production branch: `main`.
- Build command: `bash tools/build.sh`. Build output directory: `_site`.
- Environment variable (Production and Preview): `RELAY_URL`, the same relay
  address as the GitHub variable below.
- Custom domains: `quest.roversa.com`.

[`_headers`](_headers) keeps the `*.pages.dev` copies out of search engines.
The roversa.com site links to the game through `www.roversa.com/play/`
(`public/_redirects` in the website repository), so the game's address is in
one place there.

### Moving players from the old address

On the old github.io address, [`js/move.js`](js/move.js) sends browser
visitors straight to quest.roversa.com, keeping the screen they asked for
(for example `#roversa-robot`). An installed app stays tied to the address it
was installed from, so instead it shows a note at the top of the title screen:
"Roversa Quest has moved to quest.roversa.com. Open the new address, install
it again from there, and then remove this app." Saved
progress (stars, settings) stays with the old address.

### GitHub Pages (old address)

Settings > Pages > Build and deployment > Source: **GitHub Actions**.

Every merge to `main` runs [`.github/workflows/pages.yml`](.github/workflows/pages.yml),
which runs the same build and publishes it at the old github.io address. To
publish again by hand: Actions > Deploy to GitHub Pages > Run workflow.

## Visitor counts

The game counts visits with [Cloudflare Web Analytics](https://www.cloudflare.com/web-analytics/),
on the same Cloudflare account as the relay. It sets no cookies, stores nothing
on the device, and doesn't identify or follow anyone. It only reports page views
with the browser, device type and country. The counting script loads only on
quest.roversa.com (and the old github.io address), so PR previews and local
copies aren't counted, and
it skips quietly when an ad blocker or school filter blocks it (the game works
the same). The game is one page, so on the real site and on PR previews (`*.pages.dev`)
each screen gets its own address (`adventures`, `level-3`, `tutorial`,
`dice-quest`, `dice-quest-play`, `dice-quest-devices`, `dice-quest-devices-play`,
`enter-code-quest` (Code Quest's start page, which was `roversa-robot` before), `dice-quest-robot`,
`roversa-robot-roll-5`, `code-quest`, which was `roversa-code` before;
`roversa-robot-build-anything` opens `code-quest`) and Cloudflare counts every
screen change as a page view,
listed by path (on the real site only). The browser's Back button works like
the game's back and Home buttons. Refreshing or sharing one of those addresses
reopens that screen through `404.html`, except a Dice Quest game in progress,
which opens the title screen (a game on several devices rejoins on its own).
The numbers are in the Cloudflare dashboard under **Web analytics**.
The site token is in `index.html`.

## Updates and the offline copy

[`sw.js`](sw.js) is a small offline helper (service worker). It loads every
file **from the network first**, so a player who is online always gets the
newest release, and keeps a saved copy only for when there is no connection.

- The build stamp is added to every script, style and image link
  (`?v=<commit>`), so a browser never mixes old and new files, even without
  the helper. This replaces the old "hard refresh to see new text" problem.
- Each release has its own saved copy, and the old one is deleted.
- If an update lands while the game is open, the title screen shows
  **New version! Tap to refresh**. It never interrupts a puzzle.
- **Off switch**: set `OFFLINE = false` in `sw.js` and merge. Each device
  deletes its saved copy and removes the helper the next time it opens the
  game online.

The app icons in `icons/` are built from the robot sprite by
`python3 tools/make-icons.py` (needs Pillow).

## Art

The robot, treasures and robot costumes (octopus, turtle, monkey, tiger, elephant and
manatee) are 8-bit versions of Roversa brand
art. Reduced copies of the originals live in `assets/source/`, and
`python3 tools/pixelate.py` (needs Pillow) rebuilds `assets/sprites/` from them.
The top-down robot is drawn pixel by pixel in that script so the micro:bit and
button pad stay readable. Map tiles (grass, trees, rocks, water) are drawn in
`js/sprites.js`.

Fonts and colors follow the Roversa Brand Guidelines (May 2026): Bevan for
headings, Open Sans for body text and Space Mono for labels, all from Google
Fonts. The pixel font Press Start 2P stays on the title and buttons for the
8-bit look. The brand colors are CSS tokens at the top of `style.css`.

## Credits

Game design: Roversa Adventure Quest by Roversa Robotics LLC, CC BY-NC-SA 4.0.
