/**
 * AI opponents. Each one has its own driving style and car: how close to the
 * grip limit it corners, how late it brakes, how much it cuts corners and how
 * often it makes small mistakes. They all use the same physics as the player.
 */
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
  },
];

export function getDriver(id?: string | number | null): DriverProfile {
  // old saves stored a difficulty 0..2
  if (typeof id === 'number') return DRIVERS[[0, 1, 2][id] ?? 1];
  return DRIVERS.find((d) => d.id === id) ?? DRIVERS[1];
}
