# Badders

A badminton session manager that runs entirely in your web browser. Add your club, courts and players, run a session, and let the app pick fair, evenly matched games and keep player strengths up to date.

There is no server and no sign-up. All data is saved in your browser on this computer (in `localStorage`). Use **Backup & settings → Download backup** to keep a copy or move to another computer.

## How to run it

1. Download the code: on GitHub press **Code → Download ZIP** and unzip it (or `git clone` it).
2. Double-click `index.html`. It opens in your browser and is ready to use. The app always opens on the **Current session** page (or the Club page the very first time, before you've added a club).

That's it. Nothing to install. It works in any recent Chrome, Edge, Firefox or Safari, on a computer, tablet or phone. On a tablet held upright the courts and player list sit side by side; on a phone, buttons at the top of the session page jump between courts and players.

> Your data belongs to the browser you use. If you open the app in a different browser, or clear your browsing data, you will start empty. Download a backup regularly.

## How to use it

1. **Club**: enter the club name and how many courts you have, then **Save**. You can rename courts here too.
   - **Add players in bulk**: on **Backup & settings**, choose an Excel (.xlsx) or CSV file. You'll see a preview of who will be added or updated (and any rows with problems) before you press **Import**. See [Importing players](#importing-and-exporting-players-excel-or-csv) below.
   - **Restore a backup**: also on **Backup & settings**.
2. **Players**: add each player with a name, strength (default 50), gender, an optional preferred partner, a play type (default All) and a game preference (default Balanced).
3. **Sessions**: add a session with a start and end date and time. Press **Start** when play begins. Only one session can be in progress at a time.
4. **Current session**:
   - Add players from the registered list as they arrive (or **Add all**). Remove them if they leave.
   - Press **Choose next game** to get a suggested game, then pick a free court and **Assign to court**. Or press **Pick a game for this court** on a free court to do both in one go.
   - When a game ends, type the scores under the court and **Save score**. Strengths update straight away.
   - **Close court** / **Open court** to control which courts can be used. Games only go to open courts.
   - **Pause** stops the clock (paused time doesn't count when working out who is owed games), **Complete** finishes the session, **Abandon** cancels it.
5. **Sessions → Details** shows each player's games, strength, wins and losses for that session.

## Importing and exporting players (Excel or CSV)

Start from the template: [`templates/players-template.xlsx`](templates/players-template.xlsx) or [`templates/players-template.csv`](templates/players-template.csv) (the CSV is also on the Backup & settings page under **Download template**).

Put the column headings in the first row, then one player per row:

| Column | Required? | What to enter |
|---|---|---|
| Name | Yes | The player's name. If a player with this name is already at the club, they are updated instead of added again. |
| Strength | No | A number above 0. Blank means 50. |
| Gender | Yes | M or F (Male / Female also work). |
| Preferred Partner | No | The partner's name, spelled as in the Name column or your player list. |
| Game Preference | No | Social, Balanced or Competitive. Blank means Balanced. |
| Play Type | No | All, Singles, Mixed Singles, Level Doubles, Mixed Doubles or Cross Doubles. Blank means All. |

**Exporting:** the Players page (and Backup & settings) has **Export players (Excel)** and **Export players (CSV)**. The file uses the same columns, so you can edit it, for example to change strengths, and import it again to update everyone at once.

Headings aren't case sensitive and the columns can be in any order. Only the first sheet of an Excel file is read. Old `.xls` files aren't supported: in Excel use **File → Save As** and pick `.xlsx` or CSV.

## How games are picked

The aim is fair, balanced games.

1. **Who plays next.** For every waiting player the app works out how many games they "should" have had: the session's average games per minute × the minutes they have been available (paused time excluded). Players furthest behind go first. A player who arrives late is only owed games for the time they have been there, so they don't get extra games to catch up. Ties go to whoever has waited longest.
2. **What kind of game.** The player most owed a game decides singles or doubles, based on their play type.
3. **Who against whom.** From the players most owed a game (and anyone within half a game of them), the app tries every line-up and picks the one where the two sides' total strengths are closest. It uses each player's current strength.
4. **Game preference.** Balanced players (the default) are kept in games with players of a similar level: two players more than 10 points apart in the same game cost 0.25 per extra point. That gap is allowed with no cost if the stronger player is **Social** (happy to play with clearly weaker players) or the weaker player is **Competitive** (happy to play with clearly stronger players). Either way, the two sides are still matched as evenly as possible, and fair turns always come first.
5. **Preferred partners** are put on the same side when they are in the same game, as long as it doesn't make the game much less even. The app also avoids giving someone the same partner twice in a row where it can.
6. **Play types:**
   - All (the default): happy to play anything, singles or doubles, with anyone. When an "All" player is first in line they get doubles if enough people can play doubles, otherwise singles. They also fill gaps in other players' games, as long as those players' own rules are met.
   - Singles: singles against the same gender.
   - Mixed Singles: singles against anyone.
   - Level Doubles: all four players the same gender.
   - Mixed Doubles: each side is one man and one woman.
   - Cross Doubles: any pairing, e.g. M+M vs F+F.

   If nobody waiting fits these rules, the app relaxes the gender rules (it never mixes singles players into doubles) and labels the game "play type relaxed" so you can see why.

## How strengths change

After each game:

- Every winner goes up, and every loser goes down, by **score difference × 0.1**. So 21–15 is ±0.6 and 21–5 is ±1.6.
- If the **weaker side wins** (lower total strength), each winner gets an extra **+0.05** and each loser an extra **−0.05**.
- If the stronger side wins, there is no extra.

Both numbers can be changed on **Backup & settings**.

## For developers

- Plain HTML, CSS and JavaScript. No build step and no dependencies.
- `js/logic.js`: game picking and strength rules (no browser code, so it is unit tested).
- `js/store.js`: saving, loading, backup and restore.
- `js/importers.js`: reading and writing player lists as CSV and `.xlsx` (no library: `.xlsx` files are unzipped with the browser's built-in `DecompressionStream` and written as a plain zip).
- `js/app.js`: the pages.
- Run the tests with Node.js 18 or newer: `npm test` (or `node --test`).
