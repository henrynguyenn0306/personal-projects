# Cube Tic Tac Toe — Game Plan

This is the design plan for Cube Tic Tac Toe, a 3D tic-tac-toe game played on a Rubik's cube. No code yet — this document is only the plan we agreed on, plus the questions still open and a suggested build order.

The finished game is meant to be a browser game. The planned stack is the same style as the other projects in this repo: plain HTML and JavaScript, with three.js for the 3D cube.

This file is the design plan, not the game itself. When the game is built, the web files in this folder can be uploaded to itch.io and also hosted on GitHub Pages. See [Release](#release-itchio-and-github-pages) for how that works.

## Concept

- The game is tic-tac-toe played on a 3x3x3 Rubik's cube in 3D, in the browser.
- The hidden center cube is not used (it never shows a face, so there is no sticker to mark).
- Marks go on the stickers, not on the little cubes. A 3x3x3 cube has 6 faces × 9 stickers = 54 spots.
- A player can twist a layer like a real Rubik's cube. When a layer turns, every mark on that layer moves with it.

## How a turn works

On a turn, a player can:

- Place a mark (one of the shapes below) on an empty sticker, or
- Twist one layer of the cube, which moves every mark on that layer.

Open question: is it place *or* twist, never both in the same turn? That is the current idea, but it is not locked in yet.

After both players have taken their turn, the attack phase runs. See [Shapes and health](#shapes-and-health).

## Win conditions

Win conditions are chosen in the settings before a game starts.

The main idea is **N in a row along a belt**, and lines wrap around the edges of the cube.

- A cube has **9 belts**: 3 around each axis (like 3 belts around the equator, and the same idea for the other two directions).
- Middle belts count, not only the outer edges.
- Each belt is a loop of **12 stickers**.
- N can be any length from 3 to 12.
- **N = 12** is a full ring: 4 rows connected to each other, going all the way around the cube like a belt.

A suggested extra option for quicker games: **3 in a row on one face** (no wrapping). That can live in the settings next to the belt / ring mode.

## Players and marks

- 2 players.
- Each player has their own color. Color is how you tell whose mark is whose. There are no plain X / O marks.
- The marks *are* the shapes, drawn in that player's color.

## Shapes and health

Every mark has health (HP). A hit takes 1 HP. When a mark reaches 0 HP, it is removed from the cube.

| Shape | Health | Role |
| --- | --- | --- |
| Circle | 2 HP | Can survive one hit. |
| Plus | 1 HP | Attacks the 1 square next to it in each of the 4 directions: up, down, left, and right. |
| X | 1 HP | Attacks the 1 square next to it on each of the 4 diagonals. |
| Arrow | 1 HP | Attacks a full row, then rotates 90 degrees after each attack round. |
| Wall | 5 HP | Does not count as the player's mark, but it blocks lines like a rock sitting on that square. |

Attack rules:

- Plus and X attacks do **not** wrap across cube edges. They only hit neighboring stickers on the same face.
- Attacks hit **both** players' marks. Friendly fire is on, so placement really matters.
- All attacks happen in one **attack phase**, after both players have moved (one round).

The Wall does not help you complete a line of your own, because it does not count as your mark. It can still break an opponent's line just by sitting on a square they need.

## Settings

Before a game, players can set:

- **Cube size.** 3x3x3 is the default. Other sizes are an open question (see below).
- **Win condition**, including the length N for "N in a row" on a belt (3 to 12 on a 3x3x3). A quicker "3 in a row on one face" mode can be one of the options.
- **Cube colors.** Classic Rubik's cube colors, or a plain cube. This is only for looks. The cube's colors have no special game meaning, and this setting lets players turn them on or off.

## Multiplayer

- First version: **2 players on 1 computer** (hot-seat / local play). That makes the rules easy to test.
- Later: **online play**.
- Keep the game logic separate from the rendering (the 3D view). That way, online play can be added later without rewriting everything.
- Online play needs a small server or hosting to connect the two players. That kind of account or hosting belongs to Trung (dad) and needs his OK before it is set up.

## Release: itch.io and GitHub Pages

The goal is to release the game on itch.io, and also on GitHub Pages (like the other projects in this repo).

This plan document is **not** what gets uploaded to itch.io. itch.io gets the finished web game.

When the game is ready:

1. Build it as a normal HTML5 browser game (the files in this folder: HTML, JavaScript, and anything else the page needs).
2. Zip the web folder.
3. Upload that zip to itch.io as an HTML5 game, and choose **Played in the browser**.
4. Also host it on GitHub Pages from this repo, so there is a live link to play.

The itch.io account and the actual publish belong to Trung (dad). He has to approve the release. We can still get the web build and the page text ready ourselves.

## Open questions

These are not decided yet, and we should settle them before or while building:

- Is a turn **place or twist**, never both?
- Do shapes have limited uses (for example, only a few Arrows or Walls per game)?
- How do other cube sizes work? A 2x2x2 or 4x4x4 would change belt length, the range of N, and maybe how twists work.
- In what order do attacks run in a round if two marks hit the same square?
- Does the Arrow also stop at cube edges, like Plus and X, or can its "full row" wrap around a belt?
- What does the Arrow's "row" mean exactly? A row on one face, a whole belt, or the line it is pointing along until it hits an edge?

## Suggested build order

Small steps, one feature at a time:

1. A 3D cube you can rotate the view of.
2. Click a sticker to place a mark.
3. Layer twisting that moves the marks with the layer.
4. Win check (N in a row on a belt, including the full ring when N = 12).
5. Shapes, HP, and the attack phase.
6. Settings screen (cube size, win condition, cube colors).
7. itch.io build (zip the web folder, page text ready; publish only with Trung's approval).
8. Online multiplayer (later; needs Trung's OK for any server or hosting).
