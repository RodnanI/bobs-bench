// Starter prompts written for single-file HTML outputs. Each one probes a
// different skill so results stay comparable across model generations.
const RULES = `Deliver exactly one complete, self-contained HTML file. Put all CSS and JavaScript inline. Do not load external images or fonts. If you need a library, load at most one script from a public CDN. The page must work when opened directly from disk.`

export const STARTER_PROMPTS = [
  {
    title: 'Solar system in 3D',
    category: '3D',
    body: `Build an interactive 3D model of the solar system.

- The Sun and all eight planets, with relative orbit speeds and believable (not to scale) sizes.
- Saturn has rings and Earth has the Moon.
- Drag to orbit the camera, scroll to zoom, and click a planet to fly the camera to it and show a small info card.
- A slider controls simulation speed, with a pause button.
- A starfield background and soft lighting from the Sun.

${RULES}`,
  },
  {
    title: 'Balls in a spinning heptagon',
    category: 'Physics',
    body: `Write a physics simulation of 20 numbered balls bouncing inside a spinning heptagon.

- The heptagon rotates at a constant speed around its centre.
- Balls start at the centre and fall under gravity.
- Implement collisions between balls and between balls and the rotating walls, with friction and restitution.
- Each ball shows its number and spins according to its angular velocity.
- Do not use a physics library. Write the collision detection and response yourself.
- Keep it stable at 60 fps on a laptop.

${RULES}`,
  },
  {
    title: 'Pelican riding a bicycle',
    category: 'SVG',
    body: `Draw an SVG of a pelican riding a bicycle, then animate it.

- The bicycle needs two wheels with spokes, a frame, pedals and a chain.
- The pelican sits on the saddle, holds the handlebars and pedals with its feet.
- Animate the wheels turning and the legs pedalling in sync, while the background scrolls to suggest motion.
- Use clean, hand-written SVG paths. No raster images.

${RULES}`,
  },
  {
    title: 'Playable Tetris',
    category: 'Game',
    body: `Create a polished, fully playable Tetris clone.

- Standard 10 by 20 board, all seven tetrominoes, the 7-bag randomiser and wall kicks.
- Hold piece, next queue of three, ghost piece, hard and soft drop.
- Scoring with levels that increase speed, plus line-clear animations.
- Keyboard controls shown on screen, and a pause and game over screen.
- High score saved in localStorage.

${RULES}`,
  },
  {
    title: 'Landing page for a coffee roaster',
    category: 'Design',
    body: `Design a landing page for "Ember & Oak", a small-batch coffee roaster.

- A striking hero section, a section about the sourcing story, three featured coffees with tasting notes and prices, a subscription offer, testimonials and a footer.
- Distinctive typography and a considered colour palette. Avoid generic templates.
- Subtle scroll-driven animations and hover states.
- Fully responsive from 360 px to 1600 px wide.
- Draw any illustrations with CSS or inline SVG.

${RULES}`,
  },
  {
    title: 'Generative music visualiser',
    category: 'Audio',
    body: `Build a generative ambient music player with a reactive visualiser.

- Synthesise the music in the browser with the Web Audio API: a slow chord progression, an arpeggio and a soft drum pattern.
- A large canvas visualiser reacts to the audio through an AnalyserNode.
- Controls for play and pause, tempo, a key selector and master volume.
- Audio starts only after the user presses play.

${RULES}`,
  },
  {
    title: 'Voxel terrain explorer',
    category: '3D',
    body: `Create a procedurally generated voxel landscape you can fly through.

- Generate terrain with layered noise: water, sand, grass, rock and snow at different heights, plus a few trees.
- First-person flying controls with WASD and the mouse (pointer lock), and a speed boost.
- Load chunks around the player as they move.
- A day and night cycle with fog that matches the sky colour.
- Show the frame rate and position in a small overlay.

${RULES}`,
  },
  {
    title: 'Analytics dashboard',
    category: 'Data',
    body: `Build an analytics dashboard for a fictional online store.

- Generate a believable dataset for 12 months in JavaScript.
- Show KPI cards, a revenue line chart, an orders bar chart by weekday, a donut of sales by category and a sortable table of top products.
- Draw every chart yourself with SVG or canvas. Do not use a chart library.
- Add a date range filter that updates every chart with smooth transitions.
- Include a dark and a light theme toggle.

${RULES}`,
  },
]
