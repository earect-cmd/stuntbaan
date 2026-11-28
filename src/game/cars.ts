/**
 * Car definitions. To add a car, copy an entry, change the numbers and give it
 * a new id. Everything about handling and looks lives here.
 */
export interface CarConfig {
  id: string;
  name: string;
  /** kg */
  mass: number;
  /** Body size in metres: width, height, length. */
  size: { w: number; h: number; l: number };
  /** Centre of mass height offset relative to the body centre (negative = lower). */
  comY: number;
  /** Distance between front and rear axle. */
  wheelBase: number;
  /** Distance between left and right wheels. */
  track: number;
  wheelRadius: number;
  /** Suspension rest length, spring stiffness (N/m per wheel) and damping. */
  suspRest: number;
  suspTravel: number;
  suspStiffness: number;
  suspDamping: number;
  /** Engine power in watts and maximum drive force in newtons. */
  power: number;
  maxDriveForce: number;
  /** Fraction of drive on the rear wheels (1 = rear wheel drive). */
  rearDrive: number;
  brakeForce: number;
  reverseSpeed: number;
  /** Tyre grip (friction coefficient) on asphalt and on grass. */
  grip: number;
  gripOffroad: number;
  /** Rear grip multiplier while the handbrake is pulled. */
  handbrakeGrip: number;
  /** Maximum steering angle (radians) at low speed. */
  steerMax: number;
  /** Aerodynamic drag and downforce coefficients. */
  drag: number;
  downforce: number;
  /** Gear ratios for the engine sound / rpm display. */
  gears: number[];
  maxRpm: number;
  /** Look. */
  color: string;
  accent: string;
}

export const CARS: CarConfig[] = [
  {
    id: 'swift',
    name: 'Swift GT',
    mass: 1150,
    size: { w: 1.9, h: 1.05, l: 4.3 },
    comY: -0.3,
    wheelBase: 2.6,
    track: 1.62,
    wheelRadius: 0.36,
    suspRest: 0.45,
    suspTravel: 0.4,
    suspStiffness: 52000,
    suspDamping: 4200,
    power: 230000,
    maxDriveForce: 10500,
    rearDrive: 0.7,
    brakeForce: 16000,
    reverseSpeed: 11,
    grip: 1.25,
    gripOffroad: 0.8,
    handbrakeGrip: 0.35,
    steerMax: 0.6,
    drag: 0.82,
    downforce: 1.6,
    gears: [3.2, 2.1, 1.5, 1.15, 0.92, 0.76],
    maxRpm: 7800,
    color: '#f4845f',
    accent: '#fdf0d5',
  },
];

export function getCar(id?: string): CarConfig {
  return CARS.find((c) => c.id === id) ?? CARS[0];
}
