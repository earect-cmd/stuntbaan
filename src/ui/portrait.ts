import type { DriverProfile } from '../game/drivers';
import { getCar } from '../game/cars';

/**
 * Drawn portrait of an AI opponent (no image files): shoulders in a racing
 * suit in their car's colours, face, hair, glasses and an expression that
 * matches how they drive. Cached per driver and size.
 */
const cache = new Map<string, string>();

export function portraitURL(d: DriverProfile, size = 96): string {
  const key = d.id + '@' + size;
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  drawPortrait(c.getContext('2d')!, d, size);
  const url = c.toDataURL();
  cache.set(key, url);
  return url;
}

export function portraitImg(d: DriverProfile, size: number, cls = 'portrait'): HTMLImageElement {
  const img = new Image(size, size);
  img.className = cls;
  img.alt = d.name;
  img.src = portraitURL(d, Math.min(256, size * 2)); // sharp on hi-dpi screens
  return img;
}

function drawPortrait(g: CanvasRenderingContext2D, d: DriverProfile, S: number) {
  const car = getCar(d.car);
  const f = d.face;
  const u = S / 100; // drawing units: 100 x 100
  const P = (x: number) => x * u;
  g.save();
  // round frame + background in a light tint of the car colour
  g.beginPath();
  g.arc(P(50), P(50), P(50), 0, Math.PI * 2);
  g.clip();
  g.fillStyle = mix(car.color, '#ffffff', 0.55);
  g.fillRect(0, 0, S, S);

  // shoulders: racing suit with a stripe
  g.fillStyle = car.color;
  g.beginPath();
  g.ellipse(P(50), P(106), P(42), P(30), 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = car.accent;
  g.fillRect(P(46), P(76), P(8), P(30));
  // neck
  g.fillStyle = shade(f.skin, -0.12);
  g.fillRect(P(42), P(64), P(16), P(14));

  // long hair behind the head
  g.fillStyle = f.hair;
  if (f.hairStyle === 'long') roundRect(g, P(26), P(26), P(48), P(52), P(18));
  if (f.hairStyle === 'bob') roundRect(g, P(27), P(24), P(46), P(40), P(16));

  // head
  g.fillStyle = f.skin;
  g.beginPath();
  g.ellipse(P(50), P(46), P(19), P(23), 0, 0, Math.PI * 2);
  g.fill();
  // ears
  g.beginPath();
  g.ellipse(P(31), P(48), P(3.5), P(6), 0, 0, Math.PI * 2);
  g.ellipse(P(69), P(48), P(3.5), P(6), 0, 0, Math.PI * 2);
  g.fill();

  // hair on top
  g.fillStyle = f.hair;
  switch (f.hairStyle) {
    case 'short':
      g.beginPath();
      g.ellipse(P(50), P(30), P(20), P(11), 0, Math.PI, Math.PI * 2);
      g.fill();
      g.fillRect(P(30), P(28), P(40), P(5));
      break;
    case 'long':
    case 'bob':
      g.beginPath();
      g.ellipse(P(50), P(31), P(21), P(13), 0, Math.PI, Math.PI * 2);
      g.fill();
      g.beginPath(); // fringe
      g.ellipse(P(44), P(31), P(13), P(6), 0.3, 0, Math.PI * 2);
      g.fill();
      break;
    case 'bun':
      g.beginPath();
      g.ellipse(P(50), P(31), P(20), P(12), 0, Math.PI, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.arc(P(50), P(14), P(8), 0, Math.PI * 2);
      g.fill();
      break;
    case 'curly':
      for (let k = 0; k < 9; k++) {
        const a = Math.PI + (k / 8) * Math.PI;
        g.beginPath();
        g.arc(P(50 + Math.cos(a) * 19), P(34 + Math.sin(a) * 15), P(7), 0, Math.PI * 2);
        g.fill();
      }
      break;
    case 'mohawk':
      g.beginPath();
      g.moveTo(P(45), P(30));
      g.lineTo(P(50), P(8));
      g.lineTo(P(55), P(30));
      g.fill();
      g.fillStyle = shade(f.hair, 0.3);
      g.fillRect(P(32), P(30), P(36), P(3));
      break;
    case 'bald':
      g.fillStyle = shade(f.skin, 0.12); // a shine on the head
      g.beginPath();
      g.ellipse(P(43), P(30), P(6), P(3), -0.4, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = f.hair;
      g.fillRect(P(30), P(42), P(4), P(8));
      g.fillRect(P(66), P(42), P(4), P(8));
      break;
  }

  // beard
  if (f.beard) {
    g.fillStyle = f.hair;
    g.beginPath();
    g.ellipse(P(50), P(60), P(16), P(10), 0, 0, Math.PI);
    g.fill();
    g.fillRect(P(34), P(52), P(5), P(9));
    g.fillRect(P(61), P(52), P(5), P(9));
  }

  // eyebrows: kind (outer ends down) ... fierce (inner ends down)
  const m = f.mood;
  g.strokeStyle = shade(f.hair === '#9c9c9c' ? '#6b6b6b' : f.hair, -0.1);
  g.lineWidth = P(2.6);
  g.lineCap = 'round';
  for (const sx of [-1, 1]) {
    const inner = 50 + sx * 4, outer = 50 + sx * 15;
    g.beginPath();
    g.moveTo(P(inner), P(38 + m * 3));
    g.lineTo(P(outer), P(38 - m * 2));
    g.stroke();
  }

  // eyes or glasses
  if (f.glasses === 'shades') {
    g.fillStyle = '#2f3245';
    roundRect(g, P(34), P(42), P(14), P(8), P(3));
    roundRect(g, P(52), P(42), P(14), P(8), P(3));
    g.fillRect(P(47), P(44), P(6), P(2));
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.fillRect(P(36), P(43.5), P(4), P(1.5));
    g.fillRect(P(54), P(43.5), P(4), P(1.5));
  } else {
    g.fillStyle = '#2f3245';
    for (const x of [42, 58]) {
      g.beginPath();
      g.arc(P(x), P(46), P(2.6), 0, Math.PI * 2);
      g.fill();
    }
    if (f.glasses === 'round') {
      g.strokeStyle = '#2f3245';
      g.lineWidth = P(1.6);
      for (const x of [42, 58]) {
        g.beginPath();
        g.arc(P(x), P(46), P(6), 0, Math.PI * 2);
        g.stroke();
      }
      g.beginPath();
      g.moveTo(P(48), P(46));
      g.lineTo(P(52), P(46));
      g.stroke();
    }
  }

  // cheeks
  g.fillStyle = 'rgba(244, 132, 95, 0.25)';
  g.beginPath();
  g.arc(P(37), P(55), P(4), 0, Math.PI * 2);
  g.arc(P(63), P(55), P(4), 0, Math.PI * 2);
  g.fill();

  // mouth: a soft smile for the careful ones, a grin for the fierce
  g.strokeStyle = '#7a3b3b';
  g.lineWidth = P(2.2);
  g.beginPath();
  if (m > 0.5) {
    g.fillStyle = '#ffffff';
    g.moveTo(P(41), P(58));
    g.quadraticCurveTo(P(50), P(66), P(59), P(58));
    g.closePath();
    g.fill();
    g.stroke();
  } else {
    g.moveTo(P(43), P(58));
    g.quadraticCurveTo(P(50), P(62 - m * 2), P(57), P(58));
    g.stroke();
  }
  g.restore();
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
  g.fill();
}

function parse(c: string): [number, number, number] {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a: string, b: string, t: number) {
  const pa = parse(a), pb = parse(b);
  return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(',')})`;
}
function shade(c: string, t: number) {
  return t >= 0 ? mix(c, '#ffffff', t) : mix(c, '#000000', -t);
}
