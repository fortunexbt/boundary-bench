/**
 * Draws the foil a run is scratched into. The text is ordinary HTML in a native
 * scroller. The canvas sits inside that scroller, a little taller than the
 * viewport, and is moved to follow it, so marks and text scroll together even
 * between frames. Nothing is drawn while nothing changes.
 */
const VERTEX = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0., 1.); }`;

const MAX_STROKES = 24;
const MAX_GROOVES = 12;

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uSize;
uniform float uTop, uDpr, uEdge, uRail, uSpread;
uniform vec2 uLight;
uniform vec4 uStroke[${MAX_STROKES}];
uniform float uProgress[${MAX_STROKES}];
uniform vec4 uGroove[${MAX_GROOVES}];
uniform int uStrokes, uGrooves;
uniform vec4 uSlit;
uniform sampler2D uNoise;
out vec4 color;

float noise(vec2 p) { return texture(uNoise, p / 256.).r; }

// Oxide colours of heated metal, from bare through straw and violet to blue.
vec3 heat(vec3 bare, float t) {
  vec3 c = mix(bare, vec3(.95, .78, .42), smoothstep(.06, .30, t));
  c = mix(c, vec3(.76, .40, .27), smoothstep(.30, .46, t));
  c = mix(c, vec3(.50, .27, .56), smoothstep(.46, .62, t));
  c = mix(c, vec3(.23, .38, .74), smoothstep(.62, .82, t));
  return mix(c, vec3(.55, .74, .90), smoothstep(.86, 1., t));
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uSize.y * uDpr - gl_FragCoord.y) / uDpr;
  p.y += uTop;

  float ragged = (noise(vec2(p.x * 1.7, 11.)) - .5) * 5. + (noise(vec2(p.x * .23, 57.)) - .5) * 9.;
  float hole = 0.;
  float rim = 1e3;
  float above = 1e3;
  if (uSlit.z > 0.) {
    float reach = smoothstep(0., 1., (uSlit.z * (uSize.x + 240.) - abs(p.x - uSlit.w)) / 240.);
    float mid = .5 * (uSlit.x + uSlit.y);
    float half_ = .5 * (uSlit.y - uSlit.x) * reach;
    float top = mid - half_ + ragged * reach;
    float bottom = mid + half_ + (noise(vec2(p.x * 1.3, 131.)) - .5) * 7. * reach;
    if (half_ > .5) {
      hole = smoothstep(top - .7, top + .7, p.y) * (1. - smoothstep(bottom - .7, bottom + .7, p.y));
      rim = min(abs(p.y - top), abs(p.y - bottom));
      above = p.y - top;
    }
  }
  float edge = uEdge + ragged * 2.2;
  float torn = smoothstep(edge - .8, edge + .8, p.y);
  if (torn > .5) { hole = 1.; above = p.y - edge; }
  else if (edge - p.y < rim) rim = edge - p.y;

  // The foil was rolled along its length, so its grain runs with time.
  vec2 n = vec2(0.);
  float grain = noise(vec2(p.x * 1.9, p.y * .021)) - noise(vec2(p.x * 1.9 + 1.3, p.y * .021));
  float broad = noise(vec2(p.x * .31, p.y * .006 + 40.)) - noise(vec2(p.x * .31 + 2., p.y * .006 + 40.));
  n.x += grain * .13 + broad * .14;
  vec2 q = p * .021;
  n += (vec2(noise(q), noise(q + 91.)) - .5) * .16;

  float dark = 0.;
  float hot = 0.;
  for (int i = 0; i < uStrokes; i++) {
    vec4 s = uStroke[i];
    float dy = p.y - s.x;
    if (abs(dy) > 90. || uProgress[i] <= 0.) continue;
    float x1 = mix(s.y, s.z, uProgress[i]);
    bool crossed = s.w > .5;
    float w = crossed ? 2.7 : 1.5;
    dy += (noise(vec2(p.x * .6, s.x)) - .5) * (crossed ? 3.4 : 1.6);
    float inside = smoothstep(s.y - 2., s.y + 2., p.x) * (1. - smoothstep(x1 - 2., x1 + 2., p.x));
    float t = dy / w;
    n.y += inside * t * exp(-t * t) * (crossed ? 3.4 : 2.2);
    dark = max(dark, inside * exp(-t * t * 1.6) * (crossed ? .80 : .62));
    // Where the call reaches the server, the stylus digs in.
    vec2 d = p - vec2(x1, s.x);
    float r = length(d) / (crossed ? 9. : 5.);
    n += normalize(d + 1e-3) * r * exp(-r * r) * 2.4;
    dark = max(dark, exp(-r * r * 1.8) * .85);
    if (crossed) {
      float along = smoothstep(s.y, s.z, clamp(p.x, s.y, x1));
      vec2 far = vec2(p.x - clamp(p.x, s.y, x1), dy);
      float spread = mix(7., 34., along * along) + (noise(p * .35) - .5) * 9.;
      hot = max(hot, exp(-length(far) / (spread * uSpread)) * mix(.62, 1.02, along) * uProgress[i]);
    }
  }
  for (int i = 0; i < uGrooves; i++) {
    vec4 g = uGroove[i];
    float dx = p.x - g.x;
    if (abs(dx) > 14.) continue;
    dx += (noise(vec2(g.y, p.y * .5)) - .5) * 2.;
    float inside = smoothstep(g.y - 3., g.y + 3., p.y) * (1. - smoothstep(g.z - 3., g.z + 3., p.y));
    float t = dx / g.w;
    n.x += inside * t * exp(-t * t) * 2.8;
    dark = max(dark, inside * exp(-t * t * 1.4) * .78);
  }
  float rail = (p.x - uRail) / 1.1;
  if (abs(rail) < 4.) { n.x += rail * exp(-rail * rail) * 1.1; dark = max(dark, exp(-rail * rail) * .30); }

  // The cut edge curls up and catches the light.
  float curl = exp(-rim / 3.);
  n.y += curl * 1.1;

  vec3 normal = normalize(vec3(n, 1.));
  vec3 toLight = normalize(vec3(uLight - p, 420.));
  vec3 halfway = normalize(toLight + vec3(0., 0., 1.));
  float lit = max(dot(normal, toLight), 0.);
  float shine = pow(max(dot(normal, halfway), 0.), 26.);
  vec3 metal = heat(vec3(.795, .832, .852), hot);
  vec3 c = metal * (.60 + .40 * lit) + mix(vec3(1.), metal, .4) * shine * .22;
  c *= 1. - dark * .86;
  c += curl * .16;

  // Through a cut you see the casing, in the shadow of the metal above it.
  float shade = .62 * exp(-max(above, 0.) / 7.);
  color = mix(vec4(c, 1.), vec4(0., 0., 0., shade), hole);
}`;

export interface Marks {
  /** Content y where a torn edge ends the foil. */
  edge: number | null;
  grooves: { from: number; to: number; x: number }[];
  rail: number;
  slit: { at: number; from: number; to: number; x: number } | null;
  strokes: {
    at: number;
    crossed: boolean;
    from: number;
    to: number;
    y: number;
  }[];
}

/** How long one stroke takes to cross, and the slit to open. */
const STROKE_MS = 130;
const OVERSCAN = 0.3;

export class Foil {
  readonly #canvas: HTMLCanvasElement;
  readonly #gl: WebGL2RenderingContext;
  readonly #uniforms = new Map<string, WebGLUniformLocation | null>();
  #frame = 0;
  #height = 0;
  #light: [number, number] = [0.72, 0.12];
  #aim: [number, number] = [0.72, 0.12];
  #marks: Marks | null = null;
  #width = 0;
  /** The moment being shown, or null for the whole run. */
  #clock: (() => number | null) | null = null;
  /** Main-thread time of the last frames, for the performance check. */
  readonly costs: number[] = [];

  constructor(
    private readonly scroller: HTMLElement,
    private readonly still: boolean,
  ) {
    const canvas = document.createElement("canvas");
    canvas.className = "foil";
    canvas.setAttribute("aria-hidden", "true");
    const gl = canvas.getContext("webgl2", {
      antialias: false,
      premultipliedAlpha: false,
    });
    if (!gl) throw new Error("No WebGL2");
    this.#gl = gl;
    this.#canvas = canvas;
    this.#build();
    scroller.prepend(canvas);
    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      scroller.classList.remove("is-lit");
    });
    canvas.addEventListener("webglcontextrestored", () => {
      this.#build();
      scroller.classList.add("is-lit");
      this.draw();
    });
    scroller.addEventListener("scroll", () => this.draw(), { passive: true });
    if (!still)
      scroller.addEventListener("pointermove", (event) => {
        const box = scroller.getBoundingClientRect();
        this.#aim = [
          (event.clientX - box.left) / box.width,
          (event.clientY - box.top) / box.height,
        ];
        this.draw();
      });
    new ResizeObserver(() => this.draw()).observe(scroller);
    scroller.classList.add("is-lit");
  }

  #build(): void {
    const gl = this.#gl;
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, FRAGMENT],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(program) ?? "Shader failed");
    gl.useProgram(program);
    this.#uniforms.clear();
    for (const name of [
      "uSize",
      "uTop",
      "uDpr",
      "uEdge",
      "uRail",
      "uSpread",
      "uLight",
      "uStroke",
      "uProgress",
      "uGroove",
      "uStrokes",
      "uGrooves",
      "uSlit",
    ])
      this.#uniforms.set(name, gl.getUniformLocation(program, name));
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(
      gl.getAttribLocation(program, "a"),
      2,
      gl.FLOAT,
      false,
      0,
      0,
    );
    // A fixed seed, so the foil is the same sheet on every visit.
    let seed = 1958;
    const pixels = new Uint8Array(256 * 256).map(() => {
      seed = (seed * 48271) % 2147483647;
      return seed & 255;
    });
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R8,
      256,
      256,
      0,
      gl.RED,
      gl.UNSIGNED_BYTE,
      pixels,
    );
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR,
    );
  }

  show(marks: Marks, clock: (() => number | null) | null = null): void {
    this.#marks = marks;
    this.#clock = clock;
    this.draw();
  }

  draw(): void {
    if (this.#frame !== 0) return;
    this.#frame = requestAnimationFrame(() => {
      this.#frame = 0;
      const began = performance.now();
      this.#render();
      this.costs.push(performance.now() - began);
      if (this.costs.length > 240) this.costs.shift();
    });
  }

  #render(): void {
    const { clientHeight, clientWidth, scrollTop } = this.scroller;
    const marks = this.#marks;
    if (!marks || clientWidth === 0) return;
    const gl = this.#gl;
    const dpr = Math.min(devicePixelRatio, 2);
    const height = Math.ceil(clientHeight * (1 + 2 * OVERSCAN));
    if (this.#width !== clientWidth || this.#height !== height) {
      this.#width = clientWidth;
      this.#height = height;
      this.#canvas.width = Math.round(clientWidth * dpr);
      this.#canvas.height = Math.round(height * dpr);
      this.#canvas.style.height = `${height}px`;
    }
    const top = Math.round(scrollTop - clientHeight * OVERSCAN);
    this.#canvas.style.transform = `translateY(${top}px)`;

    // The light has some weight, so it arrives a little after the pointer.
    const gap = [this.#aim[0] - this.#light[0], this.#aim[1] - this.#light[1]];
    const moving = Math.hypot(gap[0]!, gap[1]!) > 0.002;
    this.#light = moving
      ? [this.#light[0] + gap[0]! * 0.12, this.#light[1] + gap[1]! * 0.12]
      : this.#aim;

    const now = this.#clock?.() ?? null;
    const progress = (at: number) =>
      now === null
        ? 1
        : 1 - (1 - Math.min(1, Math.max(0, (now - at) / STROKE_MS))) ** 2;
    const at = (name: string) => this.#uniforms.get(name)!;
    const strokes = marks.strokes.slice(0, MAX_STROKES);
    const grooves = marks.grooves.slice(0, MAX_GROOVES);
    gl.viewport(0, 0, this.#canvas.width, this.#canvas.height);
    gl.uniform2f(at("uSize"), clientWidth, height);
    gl.uniform1f(at("uTop"), top);
    gl.uniform1f(at("uDpr"), dpr);
    gl.uniform1f(at("uEdge"), marks.edge ?? 1e6);
    gl.uniform1f(at("uRail"), marks.rail);
    // On a narrow foil the words sit under the stroke, so the heat stays close.
    gl.uniform1f(at("uSpread"), clientWidth <= 900 ? 0.4 : 1);
    gl.uniform2f(
      at("uLight"),
      this.#light[0] * clientWidth,
      scrollTop + this.#light[1] * clientHeight,
    );
    gl.uniform1i(at("uStrokes"), strokes.length);
    gl.uniform1i(at("uGrooves"), grooves.length);
    if (strokes.length > 0) {
      gl.uniform4fv(
        at("uStroke"),
        strokes.flatMap(({ crossed, from, to, y }) => [
          y,
          from,
          to,
          crossed ? 1 : 0,
        ]),
      );
      gl.uniform1fv(
        at("uProgress"),
        strokes.map((stroke) => progress(stroke.at)),
      );
    }
    if (grooves.length > 0)
      gl.uniform4fv(
        at("uGroove"),
        grooves.flatMap(({ from, to, x }) => [x, from, to, 1.9]),
      );
    const { slit } = marks;
    gl.uniform4f(
      at("uSlit"),
      slit?.from ?? 0,
      slit?.to ?? 0,
      slit ? progress(slit.at) : 0,
      slit?.x ?? 0,
    );
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (now !== null || (moving && !this.still)) this.draw();
  }
}
