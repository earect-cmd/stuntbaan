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
  /** Extra grip on loose and slippery ground (dirt, ice, grass); 1 = normal. */
  looseGrip?: number;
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
  /** Look: body shape and colours. */
  style: CarStyle;
  color: string;
  accent: string;
  /** One line for the car picker. */
  blurb: string;
}

export type CarStyle = 'gt' | 'super' | 'wedge' | 'pickup' | 'hatch' | 'italian' | 'proto' | 'openwheel' | 'rally' | 'muscle';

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
    power: 380000,
    maxDriveForce: 9500,
    rearDrive: 0.55,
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
    style: 'gt',
    color: '#f4845f',
    accent: '#fdf0d5',
    blurb: 'All-rounder: quick, grippy and forgiving.',
  },
  {
    id: 'bolt',
    name: 'Bolt V12',
    mass: 1450,
    size: { w: 2.05, h: 0.95, l: 4.6 },
    comY: -0.32,
    wheelBase: 2.75,
    track: 1.72,
    wheelRadius: 0.37,
    suspRest: 0.42,
    suspTravel: 0.36,
    suspStiffness: 64000,
    suspDamping: 5200,
    power: 560000,
    maxDriveForce: 11500,
    rearDrive: 0.8,
    brakeForce: 19000,
    reverseSpeed: 11,
    grip: 1.15,
    gripOffroad: 0.7,
    handbrakeGrip: 0.35,
    steerMax: 0.52,
    drag: 0.74,
    downforce: 2.2,
    gears: [3.0, 2.0, 1.45, 1.12, 0.9, 0.74],
    maxRpm: 8200,
    style: 'super',
    color: '#e76f8a',
    accent: '#2f3245',
    blurb: 'Supercar: the highest top speed, heavy and a handful in corners.',
  },
  {
    id: 'kestrel',
    name: 'Kestrel',
    mass: 980,
    size: { w: 1.85, h: 0.98, l: 4.1 },
    comY: -0.28,
    wheelBase: 2.5,
    track: 1.58,
    wheelRadius: 0.35,
    suspRest: 0.43,
    suspTravel: 0.38,
    suspStiffness: 46000,
    suspDamping: 3300,
    power: 330000,
    maxDriveForce: 10500,
    rearDrive: 0.9,
    brakeForce: 15000,
    reverseSpeed: 11,
    grip: 1.3,
    gripOffroad: 0.75,
    handbrakeGrip: 0.32,
    steerMax: 0.66,
    drag: 0.86,
    downforce: 1.5,
    gears: [3.3, 2.2, 1.6, 1.2, 0.95, 0.78],
    maxRpm: 8600,
    style: 'wedge',
    color: '#7cc8a4',
    accent: '#fdf0d5',
    blurb: 'Light mid-engine wedge: fierce acceleration, sharp steering, jumpy on landings.',
  },
  {
    id: 'brute',
    name: 'Brute 4x4',
    mass: 1850,
    size: { w: 2.0, h: 1.3, l: 4.7 },
    comY: -0.42,
    wheelBase: 2.95,
    track: 1.76,
    wheelRadius: 0.46,
    suspRest: 0.52,
    suspTravel: 0.5,
    suspStiffness: 64000,
    suspDamping: 7000,
    power: 380000,
    maxDriveForce: 13500,
    rearDrive: 0.5,
    brakeForce: 23000,
    reverseSpeed: 10,
    grip: 1.08,
    gripOffroad: 1.0,
    looseGrip: 1.25,
    handbrakeGrip: 0.4,
    steerMax: 0.55,
    drag: 1.0,
    downforce: 0.8,
    gears: [3.6, 2.3, 1.6, 1.2, 0.95],
    maxRpm: 6200,
    style: 'pickup',
    color: '#f2c14e',
    accent: '#2f3245',
    blurb: 'Pick-up: slower, but soaks up hard landings and grips on grass.',
  },
  {
    id: 'sprint',
    name: 'Sprint Hatch',
    mass: 950,
    size: { w: 1.75, h: 1.18, l: 3.7 },
    comY: -0.3,
    wheelBase: 2.4,
    track: 1.5,
    wheelRadius: 0.33,
    suspRest: 0.42,
    suspTravel: 0.38,
    suspStiffness: 42000,
    suspDamping: 3400,
    power: 250000,
    maxDriveForce: 8600,
    rearDrive: 0,
    brakeForce: 14000,
    reverseSpeed: 11,
    grip: 1.32,
    gripOffroad: 0.85,
    handbrakeGrip: 0.3,
    steerMax: 0.68,
    drag: 0.92,
    downforce: 1.0,
    gears: [3.4, 2.2, 1.55, 1.18, 0.95],
    maxRpm: 7200,
    style: 'hatch',
    color: '#7fb7e6',
    accent: '#fdf0d5',
    blurb: 'Small and nimble: lower top speed, easy to place on the road.',
  },
  {
    id: 'furia',
    name: 'Furia V12',
    mass: 1490,
    size: { w: 2.0, h: 0.95, l: 4.2 },
    comY: -0.32,
    wheelBase: 2.5,
    track: 1.62,
    wheelRadius: 0.37,
    suspRest: 0.42,
    suspTravel: 0.36,
    suspStiffness: 60000,
    suspDamping: 5000,
    power: 470000,
    maxDriveForce: 11200,
    rearDrive: 1,
    brakeForce: 18000,
    reverseSpeed: 11,
    grip: 1.2,
    gripOffroad: 0.72,
    handbrakeGrip: 0.33,
    steerMax: 0.55,
    drag: 0.8,
    downforce: 1.7,
    gears: [3.1, 2.05, 1.5, 1.15, 0.92],
    maxRpm: 8000,
    style: 'italian',
    color: '#f6d365',
    accent: '#2f3245',
    blurb: 'Italian wedge with a V12 behind your head: brutal and loud, twitchy at the limit.',
  },
  {
    id: 'proto',
    name: 'Endurance P1',
    mass: 950,
    size: { w: 2.0, h: 0.85, l: 4.8 },
    comY: -0.26,
    wheelBase: 2.8,
    track: 1.66,
    wheelRadius: 0.34,
    suspRest: 0.42,
    suspTravel: 0.38,
    suspStiffness: 52000,
    suspDamping: 4200,
    power: 520000,
    maxDriveForce: 10500,
    rearDrive: 1,
    brakeForce: 17000,
    reverseSpeed: 11,
    grip: 1.42,
    gripOffroad: 0.65,
    handbrakeGrip: 0.35,
    steerMax: 0.5,
    drag: 0.66,
    downforce: 3.4,
    gears: [2.9, 2.0, 1.5, 1.18, 0.96, 0.8],
    maxRpm: 8400,
    style: 'proto',
    color: '#f1faee',
    accent: '#e76f51',
    blurb: 'Le Mans prototype: huge grip and top speed, hates grass and hard landings.',
  },
  {
    id: 'indy',
    name: 'Indy Racer',
    mass: 760,
    size: { w: 1.0, h: 0.8, l: 4.6 },
    comY: -0.2,
    wheelBase: 3.0,
    track: 1.75,
    wheelRadius: 0.36,
    suspRest: 0.42,
    suspTravel: 0.38,
    suspStiffness: 42000,
    suspDamping: 3500,
    power: 470000,
    maxDriveForce: 9800,
    rearDrive: 1,
    brakeForce: 15000,
    reverseSpeed: 10,
    grip: 1.5,
    gripOffroad: 0.6,
    handbrakeGrip: 0.35,
    steerMax: 0.5,
    drag: 0.7,
    downforce: 3.8,
    gears: [2.8, 2.0, 1.55, 1.25, 1.02, 0.86],
    maxRpm: 9000,
    style: 'openwheel',
    color: '#e5566d',
    accent: '#fdf0d5',
    blurb: 'Open-wheel single-seater: the most grip of all, but fragile and lost off the road.',
  },
  {
    id: 'rally',
    name: 'Rallye 4',
    mass: 1250,
    size: { w: 1.8, h: 1.15, l: 4.3 },
    comY: -0.32,
    wheelBase: 2.5,
    track: 1.52,
    wheelRadius: 0.36,
    suspRest: 0.48,
    suspTravel: 0.45,
    suspStiffness: 50000,
    suspDamping: 4800,
    power: 330000,
    maxDriveForce: 11800,
    rearDrive: 0.5,
    brakeForce: 16000,
    reverseSpeed: 11,
    grip: 1.2,
    gripOffroad: 1.0,
    looseGrip: 1.3,
    handbrakeGrip: 0.3,
    steerMax: 0.62,
    drag: 0.9,
    downforce: 1.2,
    gears: [3.4, 2.3, 1.65, 1.25, 1.0],
    maxRpm: 7400,
    style: 'rally',
    color: '#f4f1de',
    accent: '#e07a5f',
    blurb: 'Four-wheel-drive rally coupe: at home on dirt, ice and grass, tough on landings.',
  },
  {
    id: 'thunder',
    name: 'Thunder ZR',
    mass: 1560,
    size: { w: 1.95, h: 1.05, l: 4.6 },
    comY: -0.34,
    wheelBase: 2.7,
    track: 1.62,
    wheelRadius: 0.37,
    suspRest: 0.44,
    suspTravel: 0.38,
    suspStiffness: 56000,
    suspDamping: 4800,
    power: 480000,
    maxDriveForce: 11500,
    rearDrive: 1,
    brakeForce: 17500,
    reverseSpeed: 11,
    grip: 1.12,
    gripOffroad: 0.75,
    handbrakeGrip: 0.3,
    steerMax: 0.55,
    drag: 0.86,
    downforce: 1.2,
    gears: [2.9, 1.9, 1.35, 1.0, 0.8],
    maxRpm: 6800,
    style: 'muscle',
    color: '#b8b8ff',
    accent: '#ffffff',
    blurb: 'American muscle: a mountain of torque on straights, a boat in tight corners.',
  },
];

/** Rough 0..1 ratings for the car picker, derived from the physics numbers. */
export function carStats(c: CarConfig) {
  const top = Math.cbrt(c.power / c.drag); // where engine power meets air drag
  const accel = Math.min(c.maxDriveForce, c.power / 15) / c.mass;
  const clamp = (v: number) => Math.max(0.08, Math.min(1, v));
  return {
    speed: clamp((top - 60) / 30),
    accel: clamp((accel - 4) / 8),
    grip: clamp((c.grip - 0.95) / 0.45),
    tough: clamp((c.suspDamping * c.suspTravel) / 3500 - 0.1),
  };
}

export function getCar(id?: string): CarConfig {
  return CARS.find((c) => c.id === id) ?? CARS[0];
}
