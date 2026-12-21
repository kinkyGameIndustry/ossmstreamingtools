// Effects over the whole picture: confetti, fireworks and more, drawn on one canvas.
// Used by the overlay, and by the settings to show an effect when you choose it.
import { EFFECTS } from './overlay-layout.js';

const PARTY = ['#ff4fa3', '#fbbf24', '#38bdf8', '#34d399', '#a78bfa', '#fb7185', '#ffffff'];
const MAX_PIECES = 900;
const between = (from, to) => from + Math.random() * (to - from);
const any = (list) => list[Math.floor(Math.random() * list.length)];

// Each shape is drawn around 0,0 with a size of about 1
const SHAPES = {
  paper(pen, p) { pen.scale(1, Math.cos(p.age * p.flip)); pen.fillRect(-.5, -.3, 1, .6); },
  heart(pen) {
    pen.beginPath();
    pen.moveTo(0, .45);
    pen.bezierCurveTo(-.75, -.05, -.45, -.6, 0, -.25);
    pen.bezierCurveTo(.45, -.6, .75, -.05, 0, .45);
    pen.fill();
  },
  star(pen) {
    pen.beginPath();
    for (let i = 0; i < 10; i++) pen.lineTo(Math.sin(i * Math.PI / 5) * (i % 2 ? .22 : .5), -Math.cos(i * Math.PI / 5) * (i % 2 ? .22 : .5));
    pen.fill();
  },
  coin(pen, p) {
    pen.scale(Math.max(.12, Math.abs(Math.cos(p.age * p.flip))), 1);
    for (const [radius, color] of [[.5, '#b7791f'], [.44, '#fcd34d'], [.3, '#f59e0b'], [.25, '#fde68a']]) {
      pen.fillStyle = color;
      pen.beginPath();
      pen.arc(0, 0, radius, 0, 7);
      pen.fill();
    }
  },
  balloon(pen) {
    pen.strokeStyle = '#ffffff90';
    pen.lineWidth = .02;
    pen.beginPath();
    pen.moveTo(0, .55);
    pen.quadraticCurveTo(.12, .85, 0, 1.25);
    pen.stroke();
    pen.beginPath();
    pen.ellipse(0, 0, .42, .52, 0, 0, 7);
    pen.moveTo(-.07, .6);
    pen.lineTo(.07, .6);
    pen.lineTo(0, .48);
    pen.fill();
    pen.fillStyle = '#ffffff70';
    pen.beginPath();
    pen.ellipse(-.16, -.2, .08, .15, .5, 0, 7);
    pen.fill();
  },
  bubble(pen) {
    pen.beginPath();
    pen.arc(0, 0, .48, 0, 7);
    pen.globalAlpha *= .16;
    pen.fill();
    pen.globalAlpha *= 5;
    pen.lineWidth = .035;
    pen.strokeStyle = pen.fillStyle;
    pen.stroke();
    pen.fillStyle = '#fff';
    pen.beginPath();
    pen.ellipse(-.2, -.22, .07, .13, .7, 0, 7);
    pen.fill();
  },
  petal(pen, p) {
    pen.scale(1, .55 + .45 * Math.cos(p.age * p.flip));
    pen.beginPath();
    pen.moveTo(0, .5);
    pen.bezierCurveTo(-.65, .1, -.4, -.5, 0, -.38);
    pen.bezierCurveTo(.4, -.5, .65, .1, 0, .5);
    pen.fill();
  },
  snow(pen) { pen.beginPath(); pen.arc(0, 0, .5, 0, 7); pen.fill(); },
};

/** Sizes and speeds are in pixels of a picture 1080 high; `add` puts a piece in it, `later` runs something after a time. */
const SHOWS = {
  confetti({ add, later, width, height }) {
    const paper = (more) => add({ shape: 'paper', color: any(PARTY), size: between(14, 28), flip: between(4, 11), spin: between(-5, 5), gravity: 520, drag: .9, sway: 60, life: 6, ...more });
    for (const after of [0, 450]) {
      later(after, () => {
        for (const side of [0, 1]) {
          for (let i = 0; i < 70; i++) {
            const angle = between(.9, 1.45);
            const speed = between(900, 2300);
            paper({ x: side ? width : 0, y: height, vx: Math.cos(angle) * speed * (side ? -1 : 1), vy: -Math.sin(angle) * speed });
          }
        }
      });
    }
    later(700, () => { for (let i = 0; i < 90; i++) paper({ x: between(0, width), y: between(-500, -20), vx: 0, vy: between(100, 260), gravity: 160 }); });
  },
  fireworks({ add, later, width, height }) {
    const burst = (x, y) => {
      const colors = [any(PARTY), any(PARTY)];
      const speed = between(420, 720);
      for (let i = 0; i < 85; i++) {
        const angle = between(0, Math.PI * 2);
        const push = speed * (i % 3 ? between(.82, 1) : between(.2, .8));
        add({ shape: 'spark', color: any(colors), size: between(3, 5.5), x, y, vx: Math.cos(angle) * push, vy: Math.sin(angle) * push, gravity: 210, drag: 1.5, life: between(1.1, 1.9) });
      }
    };
    for (let i = 0; i < 9; i++) {
      later(i * 380 + between(0, 160), () => {
        const [x, top] = [between(.12, .88) * width, between(.14, .48) * height];
        const life = .75;
        add({ shape: 'spark', color: '#ffe9b0', size: 5, x, y: height, vx: between(-40, 40), vy: -(height - top) / life, gravity: 0, drag: 0, life, end: (p) => burst(p.x, p.y) });
      });
    }
  },
  hearts: rise('heart', { count: 60, sizes: [30, 84], speeds: [230, 520], colors: ['#ff3d7f', '#ff6fa5', '#ff9ec4', '#e11d62'], sway: 60 }),
  balloons: rise('balloon', { count: 26, sizes: [90, 150], speeds: [260, 430], colors: PARTY.slice(0, 6), sway: 30 }),
  bubbles: rise('bubble', { count: 60, sizes: [24, 110], speeds: [150, 380], colors: ['#a5f3fc', '#e9d5ff', '#fbcfe8'], sway: 50 }),
  stars({ add, later, width, height }) {
    for (let i = 0; i < 80; i++) {
      later(i * 28, () => add({ shape: 'star', color: any(['#fde68a', '#fbbf24', '#ffffff']), size: between(22, 62), x: between(0, width), y: between(0, height * .9), vy: between(10, 60), spin: between(-1.5, 1.5), life: between(1, 2), grow: true }));
    }
  },
  coins: fall('coin', { count: 90, sizes: [38, 62], speeds: [200, 500], gravity: 700, every: 24 }),
  petals: fall('petal', { count: 90, sizes: [26, 50], speeds: [120, 260], colors: ['#e11d48', '#fb7185', '#fda4af', '#be123c'], sway: 110, every: 40 }),
  snow: fall('snow', { count: 170, sizes: [5, 17], speeds: [110, 260], colors: ['#ffffff', '#e0f2fe'], sway: 45, every: 24 }),
};

function rise(shape, { count, sizes, speeds, colors, sway }) {
  return ({ add, later, width, height }) => {
    for (let i = 0; i < count; i++) {
      later(i * 2400 / count, () => {
        const size = between(...sizes);
        add({ shape, color: any(colors), size, x: between(0, width), y: height + size * 1.2, vy: -between(...speeds), sway, life: 7 });
      });
    }
  };
}
function fall(shape, { count, sizes, speeds, colors = ['#fff'], gravity = 0, sway = 0, every }) {
  return ({ add, later, width }) => {
    for (let i = 0; i < count; i++) {
      later(i * every, () => {
        const size = between(...sizes);
        add({ shape, color: any(colors), size, x: between(0, width), y: -size, vy: between(...speeds), gravity, sway, flip: between(2, 6), spin: gravity ? 0 : between(-1.5, 1.5), life: 11 });
      });
    }
  };
}

/** Returns { play(name), stop() } for a canvas. It only draws while something moves. */
export function createEffects(canvas) {
  const pen = canvas.getContext('2d');
  let pieces = [];
  let plans = []; // { at, run }
  let last = 0;
  let clock = 0;

  const height = 1080;
  const size = () => {
    const ratio = canvas.clientHeight / height || 1;
    return { width: canvas.clientWidth / ratio, ratio };
  };
  const add = (piece) => {
    if (pieces.length < MAX_PIECES) pieces.push({ vx: 0, vy: 0, gravity: 0, drag: 0, spin: 0, sway: 0, flip: 0, age: 0, turn: piece.spin ? between(0, 6) : 0, phase: between(0, 6), ...piece });
  };

  function frame(now) {
    if (!last) return; // stopped
    const { width, ratio } = size();
    const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    // After a hitch everything goes on from where it was
    const dt = Math.min(.05, Math.max(0, (now - last) / 1000));
    last = now;
    clock += dt * 1000;
    const due = plans.filter(({ at }) => at <= clock);
    plans = plans.filter(({ at }) => at > clock);
    for (const { run } of due) run();

    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, w, h);
    const ended = [];
    pieces = pieces.filter((p) => {
      p.age += dt;
      const slow = Math.exp(-p.drag * dt);
      p.vx *= slow;
      p.vy = p.vy * slow + p.gravity * dt;
      p.x += (p.vx + Math.cos(p.age * 2 + p.phase) * p.sway) * dt;
      p.y += p.vy * dt;
      p.turn += p.spin * dt;
      if (p.age >= p.life) { ended.push(p); return false; }
      return (p.vy <= 0 || p.y < height + p.size * 2) && p.y > -600;
    });
    for (const p of ended) p.end?.(p);
    for (const p of pieces) {
      const left = p.life - p.age;
      pen.setTransform(ratio, 0, 0, ratio, p.x * ratio, p.y * ratio);
      pen.globalAlpha = Math.min(1, left / Math.min(.8, p.life / 2));
      pen.fillStyle = pen.strokeStyle = p.color;
      if (p.shape === 'spark') {
        pen.lineCap = 'round';
        pen.lineWidth = p.size;
        pen.beginPath();
        pen.moveTo(0, 0);
        pen.lineTo(-p.vx * .045, -p.vy * .045);
        pen.stroke();
        continue;
      }
      pen.rotate(p.turn);
      const scale = p.size * (p.grow ? Math.sin(Math.PI * p.age / p.life) : 1);
      pen.scale(scale, scale);
      SHAPES[p.shape](pen, p);
    }
    if (pieces.length || plans.length) requestAnimationFrame(frame);
    else stop();
  }

  function stop() {
    pieces = [];
    plans = [];
    last = 0;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, canvas.width, canvas.height);
  }
  return {
    play(name) {
      if (name === 'surprise') name = any(Object.keys(SHOWS));
      // Nothing is drawn while the page is hidden: do not save it up
      if (!Object.hasOwn(SHOWS, name) || document.hidden) return;
      const { width } = size();
      SHOWS[name]({ add, width, height, later: (ms, run) => plans.push({ at: clock + ms, run }) });
      if (last) return;
      last = performance.now();
      requestAnimationFrame(frame);
    },
    stop,
  };
}

let page = null;
/** A choice of effects that shows the chosen one over the page. `first`: options before the effects. */
export function effectSelect(label, value, set, first = {}) {
  const select = document.createElement('select');
  select.setAttribute('aria-label', label);
  for (const [id, name] of Object.entries({ ...first, ...EFFECTS })) select.add(new Option(name, id));
  select.value = value;
  select.onchange = () => {
    if (!page) {
      const canvas = document.createElement('canvas');
      canvas.setAttribute('aria-hidden', 'true');
      Object.assign(canvas.style, { position: 'fixed', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 50 });
      document.body.append(canvas);
      page = createEffects(canvas);
    }
    page.stop();
    page.play(select.value);
    set(select.value);
  };
  return select;
}
