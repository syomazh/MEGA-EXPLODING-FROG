# Focused Ah Horse

<img src="Shared%20(Extension)/Resources/images/icon-128.png" alt="A dark roan horse looking at you" width="128"/>

A horse that puts blinkers on distracting websites. A browser extension for Firefox on desktop and Android; it should also work in Chrome and Edge.

| In the popup | What it does |
| --- | --- |
| **Put blinkers on** | Hides feeds, Shorts, comments and other parts of YouTube, Facebook, X, Instagram, LinkedIn, Reddit, Google and WhatsApp Web |
| **Lasso…** | Hides anything you click, on any website |
| **Dapple grey** | Turns the site greyscale |
| **Hold your horses** | Makes you wait before the site opens |
| **Trot elsewhere** | Sends you to another page instead |
| **Back to the stable** | Blocks the whole site after so many minutes a day |
| **The clock beside any item** | Hides just that item after so many minutes a day |
| **The calendar icon** | Locks in: blocks a set of sites, or all but some, for a while. Start one now, or put it in Google Calendar |
| **The padlock** | Locks the stable, so undoing any of this takes a wait |

Your settings, and today's minutes on sites with a timer, stay in your browser. The only thing it ever contacts is Google Calendar, to read yours, and only if you connect it.

## Lock in from Google Calendar

1. On a computer, open [Google Calendar's settings](https://calendar.google.com/calendar/u/0/r/settings), click your calendar on the left, and under **Integrate calendar** copy the **Secret address in iCal format**. Anyone with this address can read your calendar, so don't share it.
2. Click the calendar icon in the popup, paste it and click **Connect**.
3. For your phone, click **Add a device** there, scan the code, and paste the text into the same box on the phone.

Then any event with "lock in" in its title blocks sites on every device you set up:

| Event title | What it blocks |
| --- | --- |
| Lock in | What your first mode says |
| Lock in: Everything | What the mode called Everything says |
| Lock in only: reddit, youtube | Just those |
| Lock in except: docs.google.com | All but that |

While a page is on screen, it looks for changes about every half a minute (a minute on a phone), and otherwise every five minutes. Deleting or shortening the event cancels or shortens the lock-in, even while it is running; a blocked page notices within about half a minute. A lock-in started from the popup can't be stopped early. It works on websites in the browser, not on phone apps.

## Try it

- **Firefox:** open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…** and choose `Shared (Extension)/Resources/manifest.json`.
- **Firefox on Android:** turn on USB debugging on the phone and "Remote debugging via USB" in Firefox's settings, plug it in, then run `npx web-ext run --target firefox-android --android-device <id from adb devices> --source-dir "Shared (Extension)/Resources"`.
- **Chrome or Edge:** open `chrome://extensions`, turn on Developer mode, click **Load unpacked** and choose `Shared (Extension)/Resources`.

## Where things are

The extension is in [`Shared (Extension)/Resources`](Shared%20(Extension)/Resources). The look is in `theme.css`, on top of the original's `popup.css`. The iOS and macOS app folders come from the original and are not maintained here.

## Credit and licence

Based on [Digital Habits: Focus](https://github.com/digitalhabits/dh-focus), copyright © Centre for Digital Habits CIC and contributors, and changed since December 2026. It is not made or endorsed by them.

Licensed under the GNU General Public License, version 3 only (`GPL-3.0-only`). See [`LICENSE`](LICENSE) and [`NOTICE.md`](NOTICE.md).

Icon: cropped from [Nokota Horses](https://commons.wikimedia.org/wiki/File:Nokota_Horses_cropped.jpg) by François Marchal, [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).
