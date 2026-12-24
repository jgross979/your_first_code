/**
 * Guided tours: a list of camera stops with captions.
 *
 * Step fields
 *   target     id of a body or region to fly to (required)
 *   radii      distance in radii of the target (bodies)            ┐ pick one,
 *   distance   distance in scene units                             │ or neither
 *   surface    { lat, lon, km } fly to a point above the surface   ┘ for the default
 *   view       'day' | 'night' | 'side' | 'above' — which side to look from
 *   date       ISO date-time to jump to, or 'now'
 *   rate       simulation speed (sim-seconds per second; 0 pauses)
 *   daylight   true: shift the clock so it's late morning at `surface`
 *   title, text   the caption
 *
 * Add a tour by appending an object here; it shows up in the Tours menu.
 */
export const TOURS = [
  {
    id: 'planets',
    title: 'Tour of the planets',
    blurb: 'Visit every planet, from scorching Mercury to icy Neptune.',
    steps: [
      { target: 'sun', radii: 5, view: 'day', rate: 3600, title: 'The Sun', text: 'Everything in the Solar System orbits this star. It holds 99.86% of all the mass here — the planets are leftovers.' },
      { target: 'mercury', view: 'day', title: 'Mercury', text: 'The smallest planet and the closest to the Sun. No air to hold heat, so days reach 430 °C and nights fall to −180 °C.' },
      { target: 'venus', view: 'day', title: 'Venus', text: 'Almost Earth\'s twin in size, but its thick carbon-dioxide air traps heat. At 465 °C it is hotter than Mercury.' },
      { target: 'earth', view: 'day', title: 'Earth', text: 'The only place we know of with life — and with liquid water on its surface. The day/night line you see is real for the date below.' },
      { target: 'moon', view: 'day', title: 'The Moon', text: 'Earth\'s companion always shows us the same face. Twelve people walked here between 1969 and 1972.' },
      { target: 'mars', view: 'day', title: 'Mars', text: 'A cold desert coloured by rust. Dry river valleys show water once flowed — rovers are searching for signs of ancient life.' },
      { target: 'solar-system', distance: 480, title: 'The asteroid belt', text: 'Between Mars and Jupiter orbit millions of rocky leftovers. They are far apart — spacecraft fly through without trouble.' },
      { target: 'jupiter', view: 'day', title: 'Jupiter', text: 'The giant: more than twice the mass of all other planets combined. Its Great Red Spot is a storm wider than Earth.' },
      { target: 'saturn', radii: 5.5, view: 'day', title: 'Saturn', text: 'Its rings are billions of chunks of ice, 280,000 km across but often only about 10 metres thick.' },
      { target: 'uranus', view: 'day', title: 'Uranus', text: 'An ice giant knocked onto its side. Each pole gets 42 years of daylight, then 42 years of night.' },
      { target: 'neptune', view: 'day', title: 'Neptune', text: 'The farthest planet, with the fastest winds — over 2,000 km/h. Sunlight takes about 4 hours to get here.' },
      { target: 'pluto', view: 'day', title: 'Pluto', text: 'A dwarf planet in the Kuiper Belt, a ring of icy worlds beyond Neptune. It has a heart-shaped glacier of nitrogen ice.' },
      { target: 'solar-system', distance: 2600, title: 'The whole family', text: 'Zoomed out, the Solar System is mostly empty space. Distances here are squeezed — in reality the planets would be invisible specks.' },
    ],
  },
  {
    id: 'seasons',
    title: 'Why we have seasons',
    blurb: 'It is not about distance from the Sun. See the tilt that causes summer and winter.',
    steps: [
      { target: 'earth', radii: 3.2, view: 'side', date: '2026-06-21T12:00:00Z', rate: 0, title: 'June: the north leans in', text: 'Earth\'s axis is tilted 23.4°. In June the northern half leans toward the Sun: long days, high Sun, summer. The south gets short days — winter.' },
      { target: 'earth', radii: 3.2, view: 'side', date: '2026-12-21T12:00:00Z', rate: 0, title: 'December: the south leans in', text: 'Six months later Earth is on the other side of the Sun, but the axis still points the same way in space. Now the southern half leans in.' },
      { target: 'earth', radii: 3.2, view: 'side', date: '2027-03-20T12:00:00Z', rate: 0, title: 'The equinox', text: 'In March and September the tilt points sideways to the Sun. The day/night line runs through both poles: day and night are about 12 hours everywhere.' },
      { target: 'solar-system', distance: 420, view: 'above', rate: 604800, title: 'A year in a minute', text: 'Watch Earth go round. Its axis always points toward the same spot in the sky (near the North Star) — which is why the seasons swap halfway round.' },
      { target: 'earth', radii: 3.6, view: 'day', date: 'now', rate: 3600, title: 'Distance isn\'t the reason', text: 'Fun fact: Earth is actually closest to the Sun in early January — in the middle of northern winter.' },
    ],
  },
  {
    id: 'distance',
    title: 'How far is the nearest star?',
    blurb: 'Measure the universe in light: seconds, minutes, hours… years.',
    steps: [
      { target: 'earth', radii: 3.5, view: 'day', rate: 3600, title: 'Start at home', text: 'Light travels 300,000 km every second. It could circle Earth 7.5 times in one second.' },
      { target: 'earth', distance: 30, view: 'above', title: 'To the Moon: 1.3 light-seconds', text: 'The Moon is 384,400 km away. Radio messages to Apollo astronauts took 1.3 seconds each way.' },
      { target: 'sun', radii: 6, view: 'day', title: 'To the Sun: 8 light-minutes', text: 'Sunlight takes 8 minutes 20 seconds to reach us. If the Sun vanished, we wouldn\'t know for 8 minutes.' },
      { target: 'neptune', view: 'day', title: 'To Neptune: 4 light-hours', text: 'Commands to Voyager 2 at Neptune in 1989 took over 4 hours to arrive.' },
      { target: 'local-neighborhood', distance: 60000, title: 'To the nearest star: 4.2 light-years', text: 'Zoomed out this far, the whole Solar System is a single dot. Proxima Centauri is about 40 trillion km away.' },
      { target: 'proxima', view: 'day', title: 'Proxima Centauri', text: 'A small red star with at least two planets. Our fastest spacecraft would need over 70,000 years to get here.' },
    ],
  },
  {
    id: 'oceans',
    title: 'Ocean worlds',
    blurb: 'Moons with hidden oceans — the best places to look for life beyond Earth.',
    steps: [
      { target: 'europa', view: 'day', rate: 3600, title: 'Europa', text: 'Under a cracked shell of ice lies a salty ocean with perhaps twice as much water as all of Earth\'s oceans.' },
      { target: 'ganymede', view: 'day', title: 'Ganymede', text: 'The largest moon in the Solar System — bigger than Mercury — with an ocean sandwiched between layers of ice.' },
      { target: 'enceladus', radii: 6, view: 'day', title: 'Enceladus', text: 'Geysers at its south pole spray ocean water into space. The Cassini spacecraft flew through them and found salt and organic molecules.' },
      { target: 'titan', view: 'day', title: 'Titan', text: 'Rivers, lakes and rain — of liquid methane. And deep below, probably a water ocean too.' },
      { target: 'earth', radii: 3.6, view: 'day', title: 'Back home', text: 'Water is common in the Solar System. Whether life is, too, is one of science\'s biggest open questions.' },
    ],
  },
  {
    id: 'street',
    title: 'From orbit to the street',
    blurb: 'Dive from space to famous places on Earth in one continuous zoom.',
    steps: [
      { target: 'earth', radii: 3.6, view: 'day', rate: 1, title: 'One continuous zoom', text: 'Map tiles stream onto the globe as you get closer, so space and the street map are the same view. Scroll anywhere to zoom in yourself.' },
      { target: 'earth', surface: { lat: 27.9881, lon: 86.925, km: 60 }, daylight: true, title: 'Mount Everest', text: 'The highest point on Earth, 8,849 m above sea level, on the border of Nepal and China. Its summit is marine limestone — it was once a sea floor.' },
      { target: 'earth', surface: { lat: 36.0577, lon: -112.1386, km: 30 }, daylight: true, title: 'The Grand Canyon', text: 'The Colorado River has carved this canyon over about 5–6 million years. Its walls show nearly 2 billion years of rock layers.' },
      { target: 'earth', surface: { lat: 29.9792, lon: 31.1342, km: 1.5 }, daylight: true, title: 'The Pyramids of Giza', text: 'Built about 4,500 years ago. The Great Pyramid was the tallest human-made structure on Earth for nearly 4,000 years.' },
      { target: 'earth', surface: { lat: 40.7829, lon: -73.9654, km: 4 }, daylight: true, title: 'Manhattan', text: 'The long green rectangle is Central Park, 4 km long. From here, zoom in or out yourself — or drag to explore.' },
      { target: 'earth', surface: { lat: -18.29, lon: 147.7, km: 120 }, daylight: true, title: 'The Great Barrier Reef', text: 'The largest structure built by living things, over 2,300 km long. It can be seen from space.' },
    ],
  },
];
