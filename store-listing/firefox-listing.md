# Listing on addons.mozilla.org

Copy each part into the matching field. The other files in this folder come from the original extension and are not ours to use.

- **File:** `for-distribution/mega-exploding-frog-<version>.zip`, made by `python scripts/build-firefox-zip.py`
- **Works on:** Firefox and Firefox for Android
- **Does it need source code?** No. Nothing is minified or generated.
- **Screenshots:** `store-listing/firefox-1-popup.png`, `store-listing/firefox-2-blocked.png`

## Name

MEGA EXPLODING FROG

## Web address

mega-exploding-frog

## Summary

Hides distractions on websites. Hide feeds and Reels, set timers, or lock in from Google Calendar.

## Description

Hide the parts of websites that waste your time.

**Hide distractions**
Hide the distracting parts of YouTube, Instagram, Facebook, X, Reddit, LinkedIn, Google and WhatsApp Web: feeds, Shorts, Reels, comments and more. On any other site, pick whatever you want gone.

**Set timers**
Hide Reels after 10 minutes and block the whole site after 20, or get redirected somewhere better. Every item can have its own timer, and they start over at midnight. When time runs out, a frog walks up and blows it away (you can turn that off). A small sign on the page can show the time left.

**Lock in**
Block a set of sites, or everything except a few, for as long as you choose. Or keep a site open and only hide parts of it, right away or after some minutes. Start now, or connect Google Calendar and add an event with the name of a mode, like "Lock in" or "MEGA FOCUS". It starts and ends by itself on every device you set up. Delete the event and it stops.

**Also**
Turn a site greyscale, wait before it opens, get sent somewhere better, or lock all your settings so undoing them takes a wait, a password or a sliding puzzle of a frog.

**Private**
Your settings stay in your browser. There are no accounts, ads or tracking. The only thing it contacts is Google Calendar, to read your calendar, and only if you connect it.

It works on websites in Firefox, not on phone apps.

Free and open source (GPL-3.0-only). Based on Digital Habits: Focus by the Centre for Digital Habits, which does not make or endorse this version.

## Categories

Social & Communication; Other (or the closest ones offered)

## Homepage and support site

https://github.com/syomazh/mega-exploding-frog

https://github.com/syomazh/mega-exploding-frog/issues

## Licence

GNU General Public License v3.0 only

## Privacy policy

MEGA EXPLODING FROG collects nothing and sends nothing to its developer.

Your settings, timers, modes and today's minutes on sites with a timer are kept in your browser. If you use Firefox Sync for add-ons, Mozilla may sync your settings between your computers.

If you connect Google Calendar, the extension downloads that calendar from Google using the private address you pasted. It keeps the address and the times and titles of events that start a lock-in ("lock in" in the title, or the name of a mode) on your device, and ignores the rest. The address is only ever sent to Google. Disconnect to delete both.

## Notes to the reviewer

This is a fork of Digital Habits: Focus (https://github.com/digitalhabits/dh-focus, GPL-3.0-only), with its own name, icon and look, and new features: timers for single items and whole sites, and lock-ins from Google Calendar with modes. Source: https://github.com/syomazh/mega-exploding-frog. There is no build step.

To try it: open any website, click the toolbar button and press Continue. The calendar icon in the popup opens Lock in. Choose a mode and a length and press Start twice; its sites are then blocked, for example instagram.com. No account is needed.

To try the calendar: paste the "Secret address in iCal format" of any Google calendar and add an event called "lock in". The only request the extension makes is a GET of that address on calendar.google.com, in lockins-background.js. The address is not sent anywhere else, so data collection is declared as "none".

It runs on all sites because people can hide parts of, set timers for, or block any site.

Two parts of the original are left in but never run here: the usage count in background.js (SEND_USAGE_PING is false) and native messaging (the permission is not requested). The remaining innerHTML uses in popup.js are the original's fixed templates.
