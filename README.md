# Pathfinding Visualizer

Draw a maze on an endless grid and watch five classic pathfinding algorithms search it, one step at a time.

**[Try it live →](https://amazurek10.github.io/maze-pathfinder/)**

Every square the search reaches is labelled with the number the algorithm is working with, so you can follow its reasoning as it goes. Compare mode splits the screen and races two algorithms against each other on the same maze.

## Features

- **Five algorithms**: Dijkstra, A*, breadth-first search (BFS), depth-first search (DFS) and Bellman-Ford
- **Step-by-step playback**: run at speeds from 1 to 1,500 squares per second, pause and resume, or advance one step at a time
- **Numbers on every square**: each square shows its distance from the start. A* shows its score *f*, with *g* (distance so far) and *h* (estimated distance left) in the corners when zoomed in
- **Live stats**: the square being checked, squares visited, frontier size and path length update as the search runs
- **Compare mode**: two algorithms race side by side on the same maze, each with its own stats, a timer and its real computing time
- **Easy editing**: drag the start and end markers, undo and redo any change, and use keyboard shortcuts for every tool
- **Endless grid**: pan and zoom freely with a mouse, trackpad, touch screen or keyboard
- **Light and dark themes**: follows your system setting

## How to use it

1. Click **Start**, then click a square to place the start. Do the same with **End**.
2. Click **Wall** and drag across the grid to draw walls. Starting a drag on an existing wall erases instead. Click **Wall** again, or press **Esc**, to go back to moving the grid.
3. Pick an algorithm and press **Run**, or press **Step** to go one move at a time.
4. To race two algorithms, click **Compare**. The left half uses the algorithm in the top bar, and the right half has its own menu.

### Colors

| Color | Meaning |
| --- | --- |
| Faint blue | **Visited**: the algorithm has finished with this square |
| Stronger blue | **Frontier**: found, but not processed yet |
| Orange | **Current**: the square being processed right now |
| Pink outline | **Next**: the square the algorithm will take next |
| Yellow | **Path**: the route from start to end |

### Controls

| Action | Mouse / trackpad | Keyboard |
| --- | --- | --- |
| Start, End or Wall tool | Click the button | `S`, `E`, `W` |
| Turn off the current tool | Click the tool again | `Esc` |
| Move the start or end | Drag the **S** or **E** marker | |
| Undo / redo | | `Ctrl+Z` / `Ctrl+Y` (or `Ctrl+Shift+Z`) |
| Run or pause | **Run** | `Space` |
| One step | **Step** | `N` (hold to keep stepping) |
| Compare mode | **Compare** | `C` |
| Move the grid | Drag (right-drag also works while drawing walls) | Arrow keys |
| Zoom | Scroll wheel or pinch | `+` and `-` |
| Reset the view | Click the zoom percentage | `0` |
| Place at the center of the view | | `Enter` |

The numbers on squares appear once you're zoomed in to about 85% or more.

## The algorithms

Moves go up, down, left or right, and every move costs 1.

| Algorithm | How it explores | Always finds the shortest path? |
| --- | --- | --- |
| **Dijkstra** | Always processes the closest unfinished square | Yes |
| **A\*** | Like Dijkstra, but adds a guess of the distance left (squares across + squares down), so it heads toward the end | Yes |
| **Breadth-first (BFS)** | Processes squares in the order they were found, spreading out one ring at a time | Yes, when every move costs the same |
| **Depth-first (DFS)** | Follows one route as far as it can before backing up | No |
| **Bellman-Ford** | Sweeps every square in rounds until nothing changes | Yes |

Because the grid never ends, each search stays inside a box that reaches 10 squares past the outermost start, end or wall. That box is shown as a dashed outline.

## Running it locally

There's nothing to install or build. Download or clone the repository and open `index.html` in any modern browser:

```
git clone https://github.com/amazurek10/maze-pathfinder.git
```

## Project structure

| File | What's in it |
| --- | --- |
| `index.html` | Page layout, styles and controls |
| `pathfinder.js` | Grid drawing, pan and zoom, maze editing, and the five algorithms |

Built with plain HTML, CSS and JavaScript, drawing on an HTML `<canvas>`, with no libraries or frameworks.
