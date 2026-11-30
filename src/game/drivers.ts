/**
 * AI opponents. Each one has its own driving style, car and portrait: how
 * close to the grip limit it corners, how late it brakes, how much it cuts
 * corners and how often it makes small mistakes. They all use the same
 * physics as the player.
 */
export interface Face {
  skin: string;
  hair: string;
  hairStyle: 'short' | 'long' | 'bun' | 'curly' | 'bald' | 'mohawk' | 'bob';
  glasses?: 'round' | 'shades';
  beard?: boolean;
  /** -1 worried/kind ... 0 calm ... 1 fierce */
  mood: number;
}

export interface DriverProfile {
  id: string;
  name: string;
  /** Short name for the HUD chip. */
  short: string;
  /** Car id (see cars.ts). */
  car: string;
  style: string;
  /** Multiplier on the speed plan. */
  speed: number;
  /** Fraction of the tyre grip used in corners. */
  gripUse: number;
  /** Braking deceleration planned for (m/s^2): higher = brakes later. */
  brakeA: number;
  /** 0..1: how far it cuts to the inside of corners. */
  cut: number;
  /** 0..1: size of small steering / throttle mistakes. */
  wobble: number;
  face: Face;
}

export const DRIVERS: DriverProfile[] = [
  {
    id: 'clara',
    name: 'Careful Clara',
    short: 'Clara',
    car: 'brute',
    style: 'Brakes early, takes wide lines and never takes a risk.',
    speed: 0.82,
    gripUse: 0.62,
    brakeA: 6.5,
    cut: 0,
    wobble: 0,
    face: { skin: '#f1c7a5', hair: '#c9a26b', hairStyle: 'bun', glasses: 'round', mood: -0.7 },
  },
  {
    id: 'sam',
    name: 'Steady Sam',
    short: 'Sam',
    car: 'swift',
    style: 'Smooth and consistent. A fair fight.',
    speed: 0.9,
    gripUse: 0.74,
    brakeA: 8.5,
    cut: 0.35,
    wobble: 0,
    face: { skin: '#8d5b3f', hair: '#2b2118', hairStyle: 'short', beard: true, mood: 0 },
  },
  {
    id: 'gabi',
    name: 'Gravel Gabi',
    short: 'Gabi',
    car: 'rally',
    style: 'Rally driver: sideways and happy on dirt and ice, careful on jumps.',
    speed: 0.92,
    gripUse: 0.8,
    brakeA: 8.5,
    cut: 0.5,
    wobble: 0.15,
    face: { skin: '#e8b98f', hair: '#7a3b2e', hairStyle: 'curly', mood: 0.2 },
  },
  {
    id: 'rex',
    name: 'Risky Rex',
    short: 'Rex',
    car: 'kestrel',
    style: 'Brakes late and clips the apex. Fast, now and then too fast.',
    speed: 0.97,
    gripUse: 0.8,
    brakeA: 9.5,
    cut: 0.7,
    wobble: 0.35,
    face: { skin: '#f3d0b5', hair: '#1f1f2b', hairStyle: 'mohawk', glasses: 'shades', mood: 0.6 },
  },
  {
    id: 'frank',
    name: 'Full-throttle Frank',
    short: 'Frank',
    car: 'thunder',
    style: 'Muscle and noise: flat out on the straights, late on the brakes, wide in the corners.',
    speed: 0.98,
    gripUse: 0.76,
    brakeA: 10.5,
    cut: 0.3,
    wobble: 0.5,
    face: { skin: '#e9b48a', hair: '#9c9c9c', hairStyle: 'bald', beard: true, mood: 0.8 },
  },
  {
    id: 'pia',
    name: 'Precise Pia',
    short: 'Pia',
    car: 'proto',
    style: 'Endurance pro: perfect lines, never a mistake, very hard to beat.',
    speed: 1.0,
    gripUse: 0.84,
    brakeA: 9.5,
    cut: 0.65,
    wobble: 0,
    face: { skin: '#f6dcc4', hair: '#1c1c1c', hairStyle: 'bob', mood: 0.1 },
  },
  {
    id: 'wanda',
    name: 'Wild Wanda',
    short: 'Wanda',
    car: 'bolt',
    style: 'Flat out everywhere. Very fast - when she stays on the road.',
    speed: 1.04,
    gripUse: 0.9,
    brakeA: 11,
    cut: 1,
    wobble: 0.9,
    face: { skin: '#c68a62', hair: '#e5566d', hairStyle: 'long', glasses: 'shades', mood: 1 },
  },
  {
    id: 'ace',
    name: 'Ace Ayla',
    short: 'Ayla',
    car: 'indy',
    style: 'Single-seater champion. The fastest of them all.',
    speed: 1.04,
    gripUse: 0.88,
    brakeA: 10,
    cut: 0.8,
    wobble: 0.1,
    face: { skin: '#6f4630', hair: '#141414', hairStyle: 'long', mood: 0.5 },
  },
];

export function getDriver(id?: string | number | null): DriverProfile {
  // old saves stored a difficulty 0..2
  if (typeof id === 'number') return getDriver(['clara', 'sam', 'rex'][id] ?? 'sam');
  return DRIVERS.find((d) => d.id === id) ?? DRIVERS[1];
}
