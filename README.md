# MEGA EXPLODING FROG

![A red-eyed tree frog riding an atomic bomb, with a mushroom cloud behind it](docs/cover.jpg)

Hides distractions on websites. A browser extension for Firefox on desktop and Android; it should also work in Chrome and Edge.

| In the popup | What it does |
| --- | --- |
| **Hide distractions** | Hides feeds, Shorts, comments and other parts of YouTube, Facebook, X, Instagram, LinkedIn, Reddit, Google and WhatsApp Web |
| **Pick…** | Hides anything you click, on any website |
| **Greyscale** | Turns the site greyscale |
| **Delay** | Makes you wait before the site opens |
| **Redirect** | Sends you to another page instead |
| **Time limit** | Blocks the whole site after so many minutes a day |
| **The clock beside any item** | Hides just that item after so many minutes a day |
| **The calendar icon** | Locks in: blocks a set of sites, or all but some, for a while. Start one now, or put it in Google Calendar |
| **The padlock** | Locks your settings, so undoing any of this takes a wait |

When time runs out for something while you are looking at it, a frog walks up and leaves a bomb, and it goes in an explosion that suits its size. When the whole site is blocked, the page goes. The show takes a few seconds; a blocked site can't be used while it plays. It doesn't play when a page loads, or if your device is set to show less motion, and you can turn off **Frog and bombs** in the settings.

Your settings, and the minutes counted on sites with a timer or a limit, stay in your browser. The only thing it ever contacts is Google Calendar, to read yours, and only if you connect it.

## Lock in from Google Calendar

1. On a computer, open [Google Calendar's settings](https://calendar.google.com/calendar/u/0/r/settings), click your calendar on the left, and under **Integrate calendar** copy the **Secret address in iCal format**. Anyone with this address can read your calendar, so don't share it.
2. Click the calendar icon in the popup, paste it and click **Connect**.
3. For your phone, click **Add a device** there, scan the code, and paste the text into the same box on the phone.

Then an event named after one of your modes, or with "lock in" in its title, starts a lock-in on every device you set up:

| Event title | What it blocks |
| --- | --- |
| Lock in | What your first mode says |
| Study | What the mode called Study says |
| Lock in: Study | The same |
| Lock in only: reddit, youtube | Just those |
| Lock in except: docs.google.com | All but that |

To start a mode with other events, type their names into "Started by events called" in that mode, with commas between them. Capitals, spaces, punctuation and a one-letter typo don't matter, but names with a number in them, like "Math 51", have to be right.

A mode doesn't have to block a whole site. Click a site in it to choose:

- **Block it**
- **Block it after** some minutes there
- **Hide parts of it**, like Shorts or comments, or anything you picked with **Pick…**, each right away or after some minutes there

The minutes are the time you spend on that site during that one lock-in. The next one starts again from zero, and your daily timers go on as usual. Changes to a mode are saved as you make them and count at once, even for an event that has already started. Only a lock-in started from the popup stays as it was.

Each check downloads the whole calendar, so **How often to check**, under Google Calendar in the same panel, lets you choose for each device:

| | When it checks |
| --- | --- |
| **Quick** | Every half a minute while a page is on screen. Uses the most data |
| **Balanced** | When you open or switch to a page, if the last check was over a minute ago, and every five minutes |
| **Light** | About every 15 minutes. Uses the least data |

Deleting or shortening the event cancels or shortens the lock-in, even while it is running; a blocked page notices within about half a minute (two minutes on Light). A lock-in started from the popup can't be stopped early. It works on websites in the browser, not on phone apps.

## Try it

- **Firefox:** open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…** and choose `Shared (Extension)/Resources/manifest.json`.
- **Firefox on Android:** turn on USB debugging on the phone and "Remote debugging via USB" in Firefox's settings, plug it in, then run `npx web-ext run --target firefox-android --android-device <id from adb devices> --source-dir "Shared (Extension)/Resources"`.
- **Chrome or Edge:** open `chrome://extensions`, turn on Developer mode, click **Load unpacked** and choose `Shared (Extension)/Resources`.

## Where things are

The extension is in [`Shared (Extension)/Resources`](Shared%20(Extension)/Resources). The look is in `theme.css`, on top of the original's `popup.css`. The frog is in `frog.js`, and its pictures are made in [`animation-creation`](animation-creation). The iOS and macOS app folders come from the original and are not maintained here.

## Credit and licence

Based on [Digital Habits: Focus](https://github.com/digitalhabits/dh-focus), copyright © Centre for Digital Habits CIC and contributors, and changed since December 2026. It is not made or endorsed by them.

Licensed under the GNU General Public License, version 3 only (`GPL-3.0-only`). See [`LICENSE`](LICENSE) and [`NOTICE.md`](NOTICE.md).
