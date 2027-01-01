// The two contours use the same 64-unit coordinate system as assets/mark.svg.
// A rounded bevel, a machined edge and a separate violet backing share each outline.
function outline() {
  const rim = [
    [48, 14],
    [27, 14],
  ];
  function curve(x1, y1, x2, y2, x3, y3) {
    const [x0, y0] = rim.at(-1);
    for (let i = 1; i <= 16; i++) {
      const t = i / 16,
        s = 1 - t;
      const at = (a, b, c, d) => s ** 3 * a + 3 * s * s * t * b + 3 * s * t * t * c + t ** 3 * d;
      rim.push([at(x0, x1, x2, x3), at(y0, y1, y2, y3)]);
    }
  }
  curve(23, 14, 21, 15, 18, 19);
  rim.push([13, 26]);
  curve(11, 29, 12, 32, 16, 33);
  rim.push([34, 38], [30, 43], [14, 43], [8, 51], [31, 51]);
  curve(35, 51, 37, 50, 40, 46);
  rim.push([46, 38]);
  curve(48, 35, 47, 32, 43, 31);
  rim.push([25, 26], [29, 21], [43, 21]);
  return [
    rim,
    [
      [57, 15],
      [48, 23],
      [44, 28],
      [49, 33],
    ],
  ];
}

const cross = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
// Ear clipping is only run once on our two simple, counterclockwise contours.
function triangles(points) {
  const list = points.slice(),
    faces = [];
  while (list.length >= 3) {
    const i = list.findIndex((b, i) => {
      const a = list.at(i - 1),
        c = list[(i + 1) % list.length];
      return (
        cross(a, b, c) > 1e-6 &&
        !list.some(
          (p) =>
            p !== a &&
            p !== b &&
            p !== c &&
            cross(a, b, p) >= 0 &&
            cross(b, c, p) >= 0 &&
            cross(c, a, p) >= 0,
        )
      );
    });
    if (i < 0) throw new Error("Invalid mark contour");
    faces.push(list.at(i - 1), list[i], list[(i + 1) % list.length]);
    list.splice(i, 1);
  }
  return faces;
}

function geometry() {
  const vertices = [];
  for (const [part, shape] of outline().entries()) {
    const points = shape.map(([x, y]) => [x - 32, 32 - y]);
    const edge = points.map(([x, y], i) => {
      const [u, v] = points[(i + 1) % points.length];
      const n = Math.hypot(u - x, v - y);
      return [(v - y) / n, (x - u) / n];
    });
    const inset = (width) =>
      points.map(([x, y], i) => {
        const [a, b] = edge.at(i - 1),
          [c, d] = edge[i];
        const w = width / (1 + a * c + b * d);
        return [x - w * (a + c), y - w * (b + d)];
      });
    const radius = part ? 0.31 : 0.57;
    const face = inset(radius);
    for (const p of triangles(face)) vertices.push(...p, 4, 0, 0, 1, part);
    let last = face,
      z = 4,
      angle = 0;
    function strip(r, nextZ, nextAngle, material) {
      const ring = inset(r);
      for (let i = 0; i < ring.length; i++) {
        const j = (i + 1) % ring.length;
        // Smooth the small segments along each curved edge, keeping sharp corners.
        function normal(a, neighbour) {
          let [nx, ny] = edge[i];
          const [u, v] = neighbour;
          if (nx * u + ny * v > 0.96) {
            const len = Math.hypot(nx + u, ny + v);
            nx = (nx + u) / len;
            ny = (ny + v) / len;
          }
          return [nx * Math.sin(a), ny * Math.sin(a), Math.cos(a)];
        }
        const a = [...last[i], z, ...normal(angle, edge.at(i - 1)), material];
        const b = [...last[j], z, ...normal(angle, edge[j]), material];
        const c = [...ring[i], nextZ, ...normal(nextAngle, edge.at(i - 1)), material];
        const d = [...ring[j], nextZ, ...normal(nextAngle, edge[j]), material];
        vertices.push(...a, ...b, ...c, ...b, ...c, ...d);
      }
      last = ring;
      z = nextZ;
      angle = nextAngle;
    }
    for (let n = 1; n <= 8; n++) {
      const a = (n * Math.PI) / 16;
      strip(radius * (1 - Math.sin(a)), 4 - radius * (1 - Math.cos(a)), a, 2);
    }
    const side = Math.PI / 2;
    strip(0, 1.65, side, 3);
    strip(0.13, 1.49, side, 2);
    strip(0.13, 1.14, side, 4);
    strip(0, 0.99, side, 2);
    strip(0, -2, side, 3);
    strip(0.12, -2.2, side, 2);
    strip(0.12, -3.2, side, 4);
    strip(0, -3.4, side, 2);
    strip(0, -5.25, side, 3);
    strip(0.18, -5.4, side, 2);
  }
  return new Float32Array(vertices);
}

// Mix a reflection of the landscape with broad studio lights on the brushed face.
const vertex = `
attribute vec3 position, normal;
attribute float finish;
uniform vec3 angles;
uniform float travel;
varying vec3 p, n;
varying float layer;
mat2 rotate(float a) { return mat2(cos(a),sin(a),-sin(a),cos(a)); }
void main(){
  p = position;
  layer = finish;
  vec3 v = position;
  n = normal;
  v.yz = rotate(angles.x)*v.yz;
  n.yz = rotate(angles.x)*n.yz;
  v.xz = rotate(angles.y)*v.xz;
  n.xz = rotate(angles.y)*n.xz;
  v.xy = rotate(angles.z)*v.xy;
  n.xy = rotate(angles.z)*n.xy;
  // A short push towards the viewer, then a retreat as the editor comes forward.
  float zoom = 1. + .055*sin(travel*3.14159) - .12*travel*travel;
  gl_Position = vec4(zoom*v.xy/32.,-v.z/55.,1.-v.z/108.);
}`;
const fragment = `
precision highp float;
varying vec3 p, n;
varying float layer;
uniform vec3 angles;
uniform sampler2D landscape;
float lamp(float x,float width){ return exp(-x*x/(width*width)); }
void main(){
  vec3 N=normalize(n);
  vec3 R=reflect(normalize(vec3(p.xy*.006,-1.)),N);
  vec3 lilac=vec3(.67,.61,1.), frost=vec3(.94,.96,1.);
  vec2 uv=vec2(.66+.18*R.x+.009*p.x,.62+.24*R.y-.008*p.y);
  vec3 sky=texture2D(landscape,clamp(uv,.01,.99)).rgb;
  float u=p.x*.021+p.y*.012+angles.y*.68;
  float line=u+.04*sin(p.y*.16);
  float v=R.y*.67+R.x*.36+R.z*.17+line*.24;
  float spec=lamp(v-.13,.08)+lamp(v+.50,.11)+lamp(v-.66,.045);
  float grain=fract(sin(dot(floor(p.xy*vec2(1.3,24.)),vec2(42.31,65.93)))*14768.)-.5;
  vec3 color;
  if (layer<.5){
    float a=.50+.22*sin(line*7.5+.4)+.19*lamp(line+.42,.22);
    color=mix(vec3(.20,.23,.38),frost,a)+sky*.20;
    color+=.28*lamp(line+.13,.18)+.16*lamp(line-.46,.09)*lilac;
    color+=vec3(.18,.12,.08)*lamp(p.y+16.,4.)+.025*grain;
  } else if (layer<1.5){
    color=mix(vec3(.28,.19,.78),vec3(1.,.81,.90),clamp((p.y-1.)*.06,0.,1.));
    color+=.25*lamp(line-.88,.035);
  } else if(layer<2.5){
    color=mix(vec3(.12,.14,.27),frost,.42+.41*sin(v*21.));
    color+=spec*.68+lamp(v,.07)*.45+.32*sky;
  } else if(layer<3.5){
    float glint=lamp(fract(p.z*.29+.5)-.5,.20);
    color=vec3(.036,.04,.09)+lilac*(glint*.17+.075*sin(v*16.)+.35*spec);
    color+=.48*sky+lilac*(.30*lamp(line-.09,.048)+.48*lamp(line-.62,.024));
  } else {
    color=mix(vec3(.34,.28,.92),vec3(.99,.89,1.),.48+.38*cos(line*10.));
  }
  gl_FragColor=vec4(color,1.);
}`;

function setup(gl) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const data = geometry();
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  for (const [name, count, offset] of [
    ["position", 3, 0],
    ["normal", 3, 3],
    ["finish", 1, 6],
  ]) {
    const id = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(id);
    gl.vertexAttribPointer(id, count, gl.FLOAT, false, 28, offset * 4);
  }
  const angles = gl.getUniformLocation(program, "angles");
  const travel = gl.getUniformLocation(program, "travel");
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([84, 91, 142, 255]));
  const landscape = new Image();
  landscape.onload = () => {
    if (!gl.isTexture(texture)) return;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, landscape);
    requestDraw();
  };
  landscape.src = "/assets/first-light.webp";
  gl.enable(gl.DEPTH_TEST);
  return (x, y, z, progress) => {
    gl.uniform1f(travel, progress);
    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform3f(angles, x, y, z);
    gl.drawArrays(gl.TRIANGLES, 0, data.length / 7);
  };
}

const canvas = document.querySelector(".sculpture canvas");
const mark = canvas.parentElement;
const scene = mark.closest(".universe");
const still = mark.querySelector("img");
const toggle = document.querySelector(".logo-motion");
const pause = document.querySelector(".pause-motion");
let paused = false;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const preferenceKey = "sxclaw.logo.fullMotion";
let optedIn = false;
try {
  optedIn = localStorage.getItem(preferenceKey) === "yes";
} catch {
  // Storage is optional, including in private windows.
}

let draw, frame, progress;
let visible = false, fullMotion = false, triedWebGL = false;
let distance = 1, target = 0, side = 640, drift = 0;
let tx = 0, ty = 0, x = 0, y = 0, last = 0, time = 0;

function requestDraw() {
  if (!frame && visible && !document.hidden && !paused) frame = requestAnimationFrame(tick);
}

function trackScroll() {
  const next = Math.max(0, Math.min(1, window.scrollY / distance));
  if (next === target) return;
  target = next;
  requestDraw();
}

// Measure a non-moving parent. The S starts below the headline on phones.
function measureScene() {
  const rect = scene.getBoundingClientRect();
  distance = Math.max(1, rect.top + window.scrollY + 0.38 * rect.height);
  drift = reduced.matches ? 6 : window.innerWidth <= 730 ? 10 : 15;
  // Keep specular edges smooth on standard-density desktop displays.
  side = Math.min(1220, Math.ceil(canvas.clientWidth * Math.min(2, Math.max(1.5, devicePixelRatio))));
  trackScroll();
  requestDraw();
}

function renderCanvas(active) {
  canvas.classList.toggle("ready", active);
  mark.classList.toggle("rendered", active);
}

function tick(now) {
  frame = 0;
  if (!visible || document.hidden) return;
  if (!fullMotion) {
    // No clock, parallax or inertia in reduced motion. Only the scroll
    // position changes the viewing angle of the stationary image.
    still.style.transform = `perspective(850px) rotateY(${-18 * target}deg) rotateX(${8 * target}deg) rotateZ(${-4 * target}deg)`;
    return;
  }

  if (!triedWebGL) {
    triedWebGL = true;
    try {
      const gl = canvas.getContext("webgl", { alpha: true, antialias: true, powerPreference: "low-power" });
      if (gl) draw = setup(gl);
    } catch (error) {
      console.warn("Using the CSS logo renderer", error);
    }
  }

  // Keep full frame rate during interaction, throttle the idle glint.
  if (draw && progress === target && Math.abs(tx - x) + Math.abs(ty - y) < 0.005 && now - last < 32) {
    requestDraw();
    return;
  }
  const elapsed = Math.min(100, now - last);
  last = now;
  time += elapsed / 1000;
  progress ??= target;
  progress += (target - progress) * (1 - Math.exp(-elapsed / 68));
  if (Math.abs(target - progress) < 0.0005) progress = target;
  const arc = Math.sin(progress * Math.PI);
  const turn = Math.sin(progress * 2.14);
  const lift = draw ? 0.85 * Math.sin(time * 0.9) : 0;
  // Translate independently of the renderer so the S visibly follows the
  // first wheel or touch gesture, even without GPU or scroll-timeline support.
  mark.style.transform = `translate3d(${-6 * arc}%, ${drift * progress + lift}%, 0) rotate(${-16 * arc + 6 * progress}deg)`;
  if (draw) {
    const ease = 1 - Math.exp(-elapsed / 160);
    x += (tx - x) * ease;
    y += (ty - y) * ease;
    if (side !== canvas.width) canvas.width = canvas.height = side;
    draw(
      0.27 + 0.045 * Math.sin(time * 0.74) + 0.16 * y - 0.78 * progress,
      -0.36 + 0.055 * Math.sin(time * 0.51) + 0.25 * x + 1.37 * turn,
      0.09 + 0.035 * Math.sin(time * 0.59) - 0.12 * progress,
      progress,
    );
    if (!canvas.classList.contains("ready")) renderCanvas(true);
  } else {
    still.style.transform = `perspective(850px) rotateY(${-53 * turn}deg) rotateX(${24 * progress}deg) scale(${1 - 0.1 * progress})`;
  }
  if (draw || progress !== target) requestDraw();
}

function activate() {
  cancelAnimationFrame(frame);
  frame = 0;
  progress = undefined;
  last = performance.now();
  requestDraw();
}

function configureMotion() {
  fullMotion = !reduced.matches || optedIn;
  setPaused(false);
  pause.hidden = reduced.matches;
  toggle.hidden = !reduced.matches;
  toggle.setAttribute("aria-pressed", String(fullMotion));
  toggle.querySelector("span").textContent = fullMotion ? "Reduce motion" : "Enable 3D motion";
  mark.style.transform = still.style.transform = "";
  if (!fullMotion) renderCanvas(false);
  measureScene();
  activate();
}

function setPaused(value) {
  paused = value;
  pause.title = paused ? "Resume logo animation" : "Pause logo animation";
  pause.setAttribute("aria-label", pause.title);
  pause.querySelector("use").setAttribute("href", paused ? "#play" : "#pause");
  if (paused) {
    cancelAnimationFrame(frame);
    frame = 0;
  } else {
    last = performance.now();
    requestDraw();
  }
}
pause.addEventListener("click", () => setPaused(!paused));

toggle.addEventListener("click", () => {
  optedIn = !optedIn;
  try {
    if (optedIn) localStorage.setItem(preferenceKey, "yes");
    else localStorage.removeItem(preferenceKey);
  } catch {
    // The selection still works for this page.
  }
  configureMotion();
});
canvas.addEventListener("webglcontextlost", (event) => {
  event.preventDefault();
  draw = null;
  renderCanvas(false);
  activate();
});
canvas.addEventListener("webglcontextrestored", () => {
  triedWebGL = false;
  activate();
});
document.addEventListener("visibilitychange", activate);
reduced.addEventListener("change", configureMotion);
window.addEventListener("scroll", trackScroll, { passive: true });
window.addEventListener("resize", measureScene);
window.addEventListener(
  "pointermove",
  (event) => {
    if (!visible || !fullMotion || event.pointerType !== "mouse") return;
    tx = event.clientX / window.innerWidth - 0.5;
    ty = event.clientY / window.innerHeight - 0.5;
  },
  { passive: true },
);
configureMotion();
new ResizeObserver(measureScene).observe(document.querySelector(".stage"));
new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  activate();
}).observe(scene);
