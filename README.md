# Exile Toolkit

Desktop companion for Path of Exile 2 on Windows.

This product isn't affiliated with or endorsed by Grinding Gear Games in any way.

## Features

| Part | Content |
|---|---|
| Price check | Ctrl+D on an item in the game shows an estimate, then a price from trade listings, with an amount to list at |
| Currency exchange | Ctrl+D on an item in the currency exchange window shows its poe.ninja price |
| Build | Reads a Mobalytics PoE 2 guide of any class from its link. Shows gear, gems, skill keys, passives, quests and the next steps for the level of the character. Minion builds: the number of each minion and the Spirit of the stage. Lineage supports and runic gems: price and source |
| Gear | Compares copied items with the worn ones: damage, life, resistances, requirements. **Find next piece of gear** opens one trade search for the next slot, up to a highest price |
| Atlas | Atlas trees, Genesis Tree, atlas masters and temple rooms, with routes |
| Loot filter | Writes a filter for the build and one for maps, on top of NeverSink's filter |
| Runeshape rewards | Reads the rewards on screen on a key press and shows their prices |
| Ritual offers | Reads the offers of an altar on the same key and shows what to buy, defer or reroll |

## Install

1. Download the zip or the portable exe from **Releases**.
2. Zip: unpack it to a folder and start `Exile Toolkit.exe`. Portable: start the exe.
3. The file is not signed. Windows can show a warning on the first start.
4. Paste the link of a build in the setup window, press **Load build**, then **Save and start**. **Start without a build** skips this step. The Build page and the loot filter need a guide.

- Updates: the program looks for a new release on GitHub at the start and every 6 hours. Settings has the switch for the automatic install.
- Settings: `%APPDATA%\Exile Toolkit`. Checks and logs: `Documents\Exile Toolkit\capture`.

## Keys

| Key | Use |
|---|---|
| Ctrl+D | Price check of the item under the pointer |
| Ctrl+C | Copy of the game. The program reads the item text |
| Ctrl+Home | Shows or hides the window |
| Ctrl+Alt+T | Atlas |
| Ctrl+Shift+G | Scan: rewards, gems or stats on screen |

Settings has the list of the keys of the program. All of them except Ctrl+D can be changed there.

## Prices

- Source: asks of the public trade site, and poe.ninja for currency and unique items.
- Every figure comes from asks. An ask is an unsold offer.
- Request limits of the trade site: the program counts its requests and waits at the limit. It uses up to 260 of the 300 searches the site gives in 6 hours.
- Estimate: made from stored checks and poe.ninja prices, with no search.

## Build data

- Classes: all 10 playable classes with their ascendancies.
- Damage and defence figures are estimates. They are not checked against the damage in the game.
- Guide pages: when the site refuses the plain request, a press on **Refresh** opens the page in a window. The program reads the build from it and closes the window.

## What it touches

- Clipboard: the item text the game copies.
- Screen: one picture of the game's monitor for each press of the scan key, and for a press of Ctrl+D that gave no copy, read with the text recognition of Windows. It stays on the PC.
- Game log `Client.txt`: levels, passives, zones and deaths.
- Input: on Ctrl+D the program releases D and presses C once, so the game copies the item. It sends no click and no other key.
- Game settings: the file `poe2_production_Config.ini` in the game folder of Documents is read for the skill keys. It is not changed.
- Game: its memory is not read or changed. The program changes no file of the game. The loot filter is a new file in the filter folder.
- Network: the trade site, poe.ninja, mobalytics.gg and GitHub. No account, no cookie of yours and no telemetry.
- Grinding Gear Games does not certify third-party tools. Use is at your own judgment.

## Run from source

Needs Node.js 20 or newer.

```
npm install
npm start
```

- Tests: `node scripts/test-<name>.js`. Each file runs alone, with no window and no request to the trade site.
- Data: `scripts/build-*.js` write the files in `data`. The first lines of each script name its sources and arguments.
- `src/edition.js` holds the name, the repository and the switches of the program parts.

## Licence

- Code: MIT, see `LICENSE`.
- Game data and data of other projects: see `NOTICES.md`.
