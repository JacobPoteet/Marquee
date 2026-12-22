// The landscape behind the demo wall, drawn on the GPU: a mountain lake whose
// sun, clouds, fog and stars follow the wall's clock. Without WebGL 2 the app's
// own painted valley shows.
//
// Graphics drivers can take half a minute to compile a shader that works its
// noise out by arithmetic. So the noise and the mountains' outlines are drawn
// into textures here first, and the shader only looks them up.

const VERTEX = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D grain;    // 256 by 256 random values
uniform sampler2D outlines; // a row of heights for each range, over WIDTH of x
out vec4 color;
uniform vec2 size;
uniform float time;   // seconds, for drift
uniform float hour;   // 0 to 24
uniform float look;   // -1 to 1, the pointer across the screen

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return textureLod(grain, (i + f + .5) / 256., 0.).r;
}
const mat2 turn = mat2(.8, -.6, .6, .8);
float fbm(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 5; i++) { s += a * noise(p); p = turn * p * 2.03; a *= .5; } return s; }
// Sharp crests, for rock.
float crag(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 6; i++) { float n = 1. - abs(noise(p) * 2. - 1.); s += a * n * n; p = turn * p * 2.07; a *= .5; } return s; }

float sunUp() { return sin((hour - 6.4) / 11.6 * 3.14159); }
// Below the horizon the sine would come up again, so night is its own dip.
float elevation() { return (hour > 6.4 && hour < 18.) ? sunUp() : -min(1., min(abs(hour - 18.), min(abs(hour - 6.4), abs(hour + 24. - 18.))) * .55); }

// The crest of a range, far to near; row 5 is the pines on the near bank.
float outline(int row, float x) {
  float at = clamp((x + 1.) / 5., 0., 1.) * 8191.;
  int i = int(at);
  return mix(texelFetch(outlines, ivec2(i & 4095, row * 2 + (i >> 12)), 0).r, texelFetch(outlines, ivec2(min(i + 1, 8191) & 4095, row * 2 + (min(i + 1, 8191) >> 12)), 0).r, fract(at));
}

vec3 scene(vec2 p, float wide) {
  float e = elevation();
  float day = smoothstep(-.12, .3, e), night = 1. - smoothstep(-.5, -.06, e);
  // Afternoons stay golden longer than mornings.
  float gold = exp(-pow((e - .06) / (hour > 12. ? .5 : .3), 2.));
  float lateGold = hour > 12. ? 1. : .72;

  vec3 zenith = mix(vec3(.022, .038, .105), vec3(.30, .53, .80), day);
  zenith = mix(zenith, vec3(.60, .53, .72), gold * .75);
  vec3 horizon = mix(vec3(.13, .18, .34), vec3(.80, .89, .95), day);
  horizon = mix(horizon, mix(vec3(1., .74, .58), vec3(1., .60, .34), lateGold), gold * .92);

  vec2 sun = vec2(wide * mix(.18, .86, clamp((hour - 6.4) / 11.6, 0., 1.)), .44 + .50 * max(e, -.4));
  float h2 = hour < 12. ? hour + 24. : hour;
  vec2 moon = vec2(wide * (.80 - (h2 - 21.) * .05), .67 + .05 * (h2 - 21.));
  vec2 light = night > .5 ? moon : sun;
  vec3 sunlight = mix(vec3(1., .97, .90), vec3(1., .66, .38), gold) * (1. - night) + vec3(.50, .60, .88) * night * .85;

  // Sky
  float up = clamp((p.y - .38) / .62, 0., 1.);
  vec3 sky = mix(horizon, zenith, pow(up, .62));
  float toSun = distance(p, sun);
  sky += sunlight * (1. - night) * (.50 * exp(-toSun * 5.) + .22 * exp(-toSun * 1.8)) * (.35 + .65 * gold);

  if (night > .01) {
    vec2 g = p * 190.; vec2 cell = floor(g); float r = hash(cell);
    vec2 at = fract(g) - .5 - (vec2(hash(cell + 3.), hash(cell + 9.)) - .5) * .6;
    float twinkle = .7 + .3 * sin(time * (1. + r * 2.) + r * 90.);
    float band = exp(-pow((p.y - .52 - (p.x - wide * .3) * .34) / .15, 2.));
    float dust = fbm(p * vec2(4., 6.) + 7.);
    float star = smoothstep(.968 - band * .05, 1., r) * smoothstep(.30, .0, length(at)) * twinkle;
    sky += night * star * mix(vec3(.75, .85, 1.), vec3(1., .88, .72), hash(cell + 1.)) * 1.25;
    sky += night * band * dust * dust * vec3(.17, .17, .28);
    float m = distance(p, moon), disc = smoothstep(.036, .0345, m);
    float seas = .80 + .28 * fbm((p - moon) * 42. + 4.);
    sky = mix(sky, vec3(.97, .95, .88) * seas, disc * night);
    sky += night * vec3(.42, .50, .68) * (.30 * exp(-m * 11.) + .10 * exp(-m * 3.));
  }
  sky += (1. - night) * sunlight * smoothstep(.040, .036, toSun) * 1.2;

  // Clouds, thinner overhead, lit from the sun's side.
  vec2 c = vec2(p.x * 1.25 + time * .006, (p.y - .3) * 3.6);
  float warp = fbm(c * 1.4 + 3.);
  float cloud = smoothstep(.47, .80, fbm(c + warp * .9)) * smoothstep(.40, .56, p.y) * (1. - .45 * up);
  float edge = fbm(c + warp * .9 + normalize(light - p) * .10);
  float lit = clamp(.62 + (fbm(c + warp * .9) - edge) * 3.8, 0., 1.);
  vec3 shade = mix(mix(zenith, horizon, .45) * .86, vec3(.05, .065, .12), night);
  vec3 bright = mix(vec3(1.), mix(horizon, vec3(1., .82, .68), .5), gold) * (1. - night) + vec3(.20, .24, .36) * night;
  sky = mix(sky, mix(shade, bright, lit), cloud * .82);

  // Ranges: the nearest one that covers this point.
  int hit = -1; float crest = 0.; float x = 0.;
  for (int i = 4; i >= 0; i--) {
    float near = float(i) / 4.;
    x = p.x + look * .022 * (.15 + near * near);
    crest = outline(i, x);
    if (p.y < crest) { hit = i; break; }
  }
  if (hit < 0) return sky;

  float near = float(hit) / 4., below = crest - p.y;
  vec2 q = vec2(x, p.y) * mix(5.5, 9., near) + float(hit) * 13.;
  q.x += (fbm(q * .6) - .5) * 1.6;
  float d = .035, h = crag(q);
  vec2 slope = vec2(crag(q + vec2(d, 0)) - h, crag(q + vec2(0, d)) - h) / d;
  vec2 toward = normalize(light - p + vec2(0., .12));
  float facing = clamp(.42 - dot(slope, toward) * .24, 0., 1.);

  vec3 rock = mix(vec3(.36, .37, .43), vec3(.20, .24, .22), smoothstep(0., .5, near));
  vec3 forest = mix(vec3(.17, .27, .20), vec3(.045, .085, .065), smoothstep(.3, 1., near));
  vec3 ground = mix(rock, forest, smoothstep(.2, .6, near));
  if (hit < 2) {
    float line = .50 + (fbm(q * .8) - .5) * .16 + (hit == 1 ? .045 : 0.);
    float snow = smoothstep(line - .025, line + .035, p.y - (1. - facing) * .035);
    ground = mix(ground, vec3(.90, .93, 1.), snow * .92);
  }
  vec3 ambient = mix(zenith, horizon, .35) * mix(1.1, .95, day) + .02;
  vec3 col = ground * (ambient + sunlight * facing * facing * mix(1.35, .75, near));
  // Light catching the crest on the sun's side.
  col += sunlight * smoothstep(.010, 0., below) * (1. - near) * .20 * (.3 + gold);

  // Air between here and there, then fog lying in the valleys.
  vec3 air = mix(horizon, zenith, .22) * mix(1., .9, night);
  air += sunlight * (1. - night) * .20 * exp(-abs(p.x - sun.x) * 2.4) * gold;
  col = mix(col, air, mix(.60, .04, pow(near, .62)) );
  float drift = fbm(vec2(p.x * 2.6 - time * .012 * (1. + near), p.y * 7. + near * 9.));
  float fog = smoothstep(.02, .17, below) * (1. - near * .72) * smoothstep(.18, .68, drift + .12);
  return mix(col, mix(air, vec3(1.), .16 * day), fog * .85);
}

void main() {
  vec2 p = gl_FragCoord.xy / size.y;
  float wide = size.x / size.y;
  const float WATER = .255;
  // The lake is the scene upside down, broken by ripples that shorten with
  // distance.
  float depth = max(0., WATER - p.y), ripple = 0., fine = 0.;
  vec2 m = p;
  if (depth > 0.) {
    ripple = noise(vec2(p.x * 16. + time * .25, 9. / (depth + .035) + time * .9)) - .5;
    fine = noise(vec2(p.x * 70. - time * .3, 30. / (depth + .05) - time * 1.3)) - .5;
    m = vec2(p.x + (ripple * .035 + fine * .012) * (.25 + depth * 3.), WATER + depth * 1.35 + ripple * .02 * (depth * 6. + .2));
  }
  vec3 col = scene(m, wide);
  if (depth > 0.) {
    float e = elevation();
    vec3 water = mix(vec3(.022, .038, .085), vec3(.09, .19, .25), smoothstep(-.1, .3, e));
    col = mix(col * .86, water, .20 + depth * 1.35);
    col += smoothstep(.30, .5, fine + ripple * .4) * .10 * smoothstep(-.4, .2, e) * exp(-depth * 5.);
    col = mix(col, col * 1.35 + .02, smoothstep(.006, 0., depth));
  }
  // The near bank and its reeds of pine at both corners.
  float x = p.x + look * .05;
  float bank = -.03 + .20 * pow(abs(x / wide - .5) * 2., 3.) * (.7 + .6 * noise(vec2(x * 3., 2.))) + outline(5, x) * 1.5 * smoothstep(.42, 1., abs(x / wide - .5) * 2.);
  float lum = smoothstep(-.3, .5, elevation());
  col = mix(col, mix(vec3(.006, .010, .012), vec3(.045, .075, .06), lum), smoothstep(.0025, -.0015, p.y - bank));

  col = clamp(col, 0., 1.);
  col = mix(col, col * col * (3. - 2. * col), .28);
  col += (hash(gl_FragCoord.xy + fract(time)) - .5) / 90.;
  color = vec4(col, 1.);
}`;

// ---- The textures ----

const GRAIN = 256;
// Outlines run from x = -1 to 4, screen heights, over two rows of 4096.
const POINTS = 8192;

// The same landscape every time.
function randoms(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) >>> 0;
    return state / 2 ** 32;
  };
}

function outlinesOf(grain: Float32Array): Float32Array {
  const cell = (x: number, y: number) => grain[(((y % GRAIN) + GRAIN) % GRAIN) * GRAIN + (((x % GRAIN) + GRAIN) % GRAIN)]!;
  const noise = (x: number, y: number) => {
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
    const [u, v] = [ease(x - i), ease(y - j)];
    const mix = (a: number, b: number, t: number) => a + (b - a) * t;
    return mix(mix(cell(i, j), cell(i + 1, j), u), mix(cell(i, j + 1), cell(i + 1, j + 1), u), v);
  };
  // Noise on noise, finer and fainter. Sharp folds it into crests, for rock.
  const layers = (x: number, y: number, sharp: boolean) => {
    let sum = 0;
    let size = 0.5;
    for (let i = 0; i < 7; i++) {
      const n = noise(x, y);
      sum += size * (sharp ? (1 - Math.abs(n * 2 - 1)) ** 2 : n);
      [x, y] = [(0.8 * x + 0.6 * y) * 2.05, (-0.6 * x + 0.8 * y) * 2.05];
      size /= 2;
    }
    return sum;
  };
  // One conifer in each cell, its edges stepped like branches.
  const pines = (x: number, scale: number, seed: number) => {
    const c = x * scale;
    let best = 0;
    for (let id = Math.floor(c) - 1; id <= Math.floor(c) + 1; id++) {
      const r = cell(id, seed);
      const away = Math.abs(c - (id + 0.5 + (r - 0.5) * 0.7));
      const step = (away * 9 + r) % 1;
      best = Math.max(best, 0.45 + 0.75 * cell(id, seed + 7) - away * (2.6 + r) - 0.09 * Math.abs(step - 0.5));
    }
    return best / scale;
  };
  const ranges: Array<(x: number) => number> = [
    (x) => 0.4 + 0.3 * layers(x * 0.95 + 3.1, 1.7, true),
    (x) => 0.36 + 0.22 * layers(x * 1.25 + 9.4, 4.2, true),
    (x) => 0.345 + 0.15 * layers(x * 1.7 + 21, 8, false),
    (x) => 0.305 + 0.13 * layers(x * 1.9 + 33, 3, false) + pines(x, 95, 3) * 0.8,
    (x) => 0.27 + 0.16 * ((x - 0.95) / 0.95) ** 2 * layers(x * 2.4 + 50, 5, false) + pines(x, 46, 5) * 0.95,
    (x) => pines(x, 13, 11),
  ];
  const out = new Float32Array(ranges.length * POINTS);
  ranges.forEach((range, row) => {
    for (let i = 0; i < POINTS; i++) out[row * POINTS + i] = range((i / (POINTS - 1)) * 5 - 1);
  });
  return out;
}

// A frame every 33 ms is plenty for fog, and leaves the GPU to the tiles.
const FRAME_MS = 32;
const MOST_PIXELS = 800_000;

export type Sky = { hour: (hour: number) => void; look: (x: number) => void };

export function startSky(): Sky | null {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "high-performance" });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, "p");
  gl.linkProgram(program);

  const random = randoms(7);
  const grain = Float32Array.from({ length: GRAIN * GRAIN }, random);
  const texture = (unit: number, format: number, width: number, height: number, data: Float32Array, filter: number, wrap: number) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, format, width, height, 0, gl.RED, gl.FLOAT, data);
    for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, name, filter);
    for (const name of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, name, wrap);
  };
  const heights = outlinesOf(grain);
  texture(0, gl.R16F, GRAIN, GRAIN, grain, gl.LINEAR, gl.REPEAT);
  texture(1, gl.R32F, POINTS / 2, heights.length / (POINTS / 2), heights, gl.NEAREST, gl.CLAMP_TO_EDGE);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const root = document.documentElement;
  canvas.className = "vista";
  document.body.prepend(canvas);
  root.classList.add("has-sky");
  const giveUp = () => {
    root.classList.remove("has-sky");
    canvas.remove();
  };
  canvas.addEventListener("webglcontextlost", giveUp);

  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let hour = 7.2, wantHour = 7.2, look = 0, wantLook = 0, last = 0, dirty = true;

  const resize = () => {
    const [w, h] = [window.innerWidth, window.innerHeight];
    const scale = Math.min(window.devicePixelRatio, Math.sqrt(MOST_PIXELS / Math.max(1, w * h)));
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    gl.viewport(0, 0, canvas.width, canvas.height);
    dirty = true;
  };
  window.addEventListener("resize", resize);
  canvas.addEventListener("webglcontextlost", () => document.documentElement.classList.remove("has-sky"));
  resize();

  const start = () => {
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn(gl.getProgramInfoLog(program));
      return giveUp();
    }
    gl.useProgram(program);
    const at = (name: string) => gl.getUniformLocation(program, name);
    gl.uniform1i(at("grain"), 0);
    gl.uniform1i(at("outlines"), 1);
    const [size, time, hourAt, lookAt] = [at("size"), at("time"), at("hour"), at("look")];
    const draw = (now: number) => {
      if (!canvas.isConnected) return;
      requestAnimationFrame(draw);
      if (now - last < FRAME_MS || (still.matches && !dirty)) return;
      const step = Math.min(0.1, (now - last) / 1000);
      last = now;
      dirty = false;
      // The sun takes about two seconds to reach a new hour.
      hour = still.matches ? wantHour : hour + (wantHour - hour) * (1 - Math.exp(-step * 2.4));
      look += (wantLook - look) * (1 - Math.exp(-step * 3));
      gl.uniform2f(size, canvas.width, canvas.height);
      gl.uniform1f(time, still.matches ? 40 : now / 1000 + 40);
      gl.uniform1f(hourAt, hour);
      gl.uniform1f(lookAt, look);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    requestAnimationFrame(draw);
    canvas.classList.add("is-up");
  };
  // The driver compiles on its own time where it can, and the page goes on.
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  const wait = () => {
    if (parallel && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) setTimeout(wait, 50);
    else start();
  };
  wait();

  return {
    hour: (next) => {
      wantHour = next;
      dirty = true;
    },
    look: (x) => {
      if (!still.matches) wantLook = x;
    },
  };
}
