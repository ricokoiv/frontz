import { DETAIL, KIND } from "./cityLayer";
import type { Strip } from "./cityPixels";
import { byLight, isDay } from "./day";
import {
  BAKE,
  CARS,
  CITY,
  FULLSCREEN,
  GAP,
  LEVELS,
  PICK,
  RAID,
  RAISE,
  TILTED,
  TOPS,
  TURF,
} from "./shaders";
import { Sharpness } from "./sharpness";
import { rise, TALL, toGround, toView } from "./tilt";

export type Rgb = readonly [number, number, number];

/** Seconds a captured block stays bright. */
const HEAT_STEP = 26;
/** Frames the bake is spread over: it is by far the most work a city takes. */
const BAKES = 24;

/** A page out of sight gets no frames, and needs none. */
const nextFrame = () =>
  document.hidden
    ? Promise.resolve()
    : new Promise<void>((done) => {
        requestAnimationFrame(() => done());
        setTimeout(done, 100);
      });

export class CityRenderer {
  readonly cam = { x: 600, y: 450, scale: 2, tilt: 0, turn: 0 };
  me = 0;
  /** Whether the city's open ground is sand rather than grey. */
  sandy = false;
  /** 0 to 1: how far the terrain view covers the city. */
  survey = 0;
  /** The gang lit up while the rest is dimmed, and how far, 0 to 1. */
  spot = { id: 0, on: 0 };
  private gl: WebGL2RenderingContext;
  private bake!: WebGLProgram;
  private turf!: WebGLProgram;
  private raid!: WebGLProgram;
  private cars!: WebGLProgram;
  private city!: WebGLProgram;
  /** What the tilted view needs. Null without it: it takes a lot of memory. */
  private deep: Record<
    "raise" | "tops" | "tilted" | "pick",
    WebGLProgram
  > | null = null;
  /** The tallest building, in metres. */
  private tallest = 0;
  /** A bit for each city pixel that is road. */
  private roads = new Uint8Array();
  private uniforms = new Map<
    WebGLProgram,
    Map<string, WebGLUniformLocation | null>
  >();
  private tex!: Record<
    | "baked"
    | "owner"
    | "palette"
    | "turf"
    | "raid"
    | "cars"
    | "heat"
    | "terrain"
    | "raised"
    | "tops"
    | "picked",
    WebGLTexture
  >;
  private fbo!: WebGLFramebuffer;
  private palette = new Uint8Array(4096 * 4);
  private heat = new Uint8Array(0);
  private hot = new Set<number>();
  private pickPixel = new Uint8Array(4);
  private sharpness = new Sharpness();
  /** Signalled once the chip has drawn the last frame. */
  private drawn: WebGLSync | null = null;
  /** Cities coming in. That slows frames too, and passes by itself. */
  private loading = 0;
  w = 0;
  h = 0;

  /** `emptied` runs when the city is gone and has to be set again. */
  constructor(
    private canvas: HTMLCanvasElement,
    emptied: () => void,
    /** Whether the camera can tilt. */
    private tilts = false,
  ) {
    const gl = canvas.getContext("webgl2", {
      antialias: false,
      alpha: false,
      powerPreference: "high-performance",
    });
    if (gl === null)
      throw new Error(
        "Frontz needs WebGL 2, which this browser has turned off or doesn't support.",
      );
    this.gl = gl;
    this.setUp();
    // A phone takes the graphics memory back while it's locked. The browser
    // only returns the context, empty, to a page that asks for it here.
    canvas.addEventListener("webglcontextlost", (e) => e.preventDefault());
    canvas.addEventListener("webglcontextrestored", () => {
      this.setUp();
      emptied();
    });
  }

  private setUp() {
    const gl = this.gl;
    this.uniforms.clear();
    this.drawn = null;
    this.bake = this.program(BAKE);
    this.turf = this.program(TURF);
    this.raid = this.program(RAID);
    this.cars = this.program(CARS);
    this.city = this.program(CITY);
    if (this.tilts)
      this.deep = {
        raise: this.program(RAISE),
        tops: this.program(TOPS),
        tilted: this.program(TILTED),
        pick: this.program(PICK),
      };
    this.fbo = gl.createFramebuffer();
    gl.bindVertexArray(gl.createVertexArray());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.tex = {
      baked: gl.createTexture(),
      owner: gl.createTexture(),
      palette: gl.createTexture(),
      turf: gl.createTexture(),
      raid: gl.createTexture(),
      cars: gl.createTexture(),
      heat: gl.createTexture(),
      terrain: gl.createTexture(),
      raised: gl.createTexture(),
      tops: gl.createTexture(),
      picked: gl.createTexture(),
    };
    this.sendPalette();
  }

  private program(fragment: string): WebGLProgram {
    const gl = this.gl;
    const p = gl.createProgram();
    for (const [type, src] of [
      [gl.VERTEX_SHADER, FULLSCREEN],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(s) ?? "shader");
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(p) ?? "link");
    return p;
  }

  private u(p: WebGLProgram, name: string): WebGLUniformLocation | null {
    let of = this.uniforms.get(p);
    if (of === undefined) this.uniforms.set(p, (of = new Map()));
    let loc = of.get(name);
    if (loc === undefined)
      of.set(name, (loc = this.gl.getUniformLocation(p, name)));
    return loc;
  }

  private bind(p: WebGLProgram, unit: number, name: string, t: WebGLTexture) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.uniform1i(this.u(p, name), unit);
  }

  private filter(min: number, mag: number) {
    const gl = this.gl;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mag);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /**
   * Takes a new city in, a little each frame, so the page keeps moving. The
   * old city stays until `clear`, which waits for it to be out of sight.
   * Gives up, and returns false, once `wanted` says no or the context is lost.
   */
  async setCity(
    strips: AsyncIterable<Strip>,
    clear: () => Promise<void>,
    wanted: () => boolean,
  ): Promise<boolean> {
    const gl = this.gl;
    const live = () => wanted() && !gl.isContextLost();
    const src = gl.createTexture();
    let width = 0;
    let height = 0;
    let roads = new Uint8Array();
    let tallest = 0;
    this.loading++;
    try {
      for await (const s of strips) {
        if (!live()) return false;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, src);
        if (width === 0) {
          ({ width, height } = s);
          const max = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
          if (width > max)
            throw new Error(
              `This device can't draw a map this large (${max}px limit).`,
            );
          this.filter(gl.NEAREST, gl.NEAREST);
          gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
          roads = new Uint8Array(Math.ceil((width * height) / 8));
        }
        for (let i = 0, p = s.y * width; i < s.pix.length; i += 4, p++) {
          const kind = s.pix[i + 1];
          if (s.pix[i] > tallest) tallest = s.pix[i];
          if (kind === KIND.street || kind === KIND.avenue)
            roads[p >> 3] |= 1 << (p & 7);
        }
        gl.texSubImage2D(
          gl.TEXTURE_2D,
          0,
          0,
          s.y,
          width,
          s.pix.length / 4 / width,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          s.pix,
        );
        await nextFrame();
      }
      if (!live()) return false;
      await clear();
      if (!live()) return false;
      this.size(width, height);
      this.roads = roads;
      const rows = Math.ceil(height / BAKES);
      for (let y = 0; y < height; y += rows) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
        gl.framebufferTexture2D(
          gl.FRAMEBUFFER,
          gl.COLOR_ATTACHMENT0,
          gl.TEXTURE_2D,
          this.tex.baked,
          0,
        );
        gl.viewport(0, 0, width, height);
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(0, y, width, rows);
        gl.useProgram(this.bake);
        this.bind(this.bake, 0, "uCity", src);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.disable(gl.SCISSOR_TEST);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        await nextFrame();
        if (!live()) return false;
      }
      this.tallest = tallest;
      if (this.deep !== null) {
        for (let y = 0; y < height; y += rows) {
          this.target(this.tex.raised, 0, width, height);
          gl.enable(gl.SCISSOR_TEST);
          gl.scissor(0, y, width, rows);
          gl.useProgram(this.deep.raise);
          this.bind(this.deep.raise, 0, "uCity", src);
          this.bind(this.deep.raise, 1, "uBaked", this.tex.baked);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          gl.disable(gl.SCISSOR_TEST);
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          await nextFrame();
          if (!live()) return false;
        }
        this.stack(this.deep.tops, width, height);
      }
    } finally {
      this.loading--;
      gl.deleteTexture(src);
    }
    this.setTerrain(new Uint8Array(this.w * this.h));
    this.setOwners(new Uint16Array(this.w * this.h));
    return true;
  }

  /** Draws into a texture from here on. */
  private target(t: WebGLTexture, level: number, w: number, h: number) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      t,
      level,
    );
    gl.viewport(0, 0, w, h);
  }

  /** Each level of `tops` from the one below it, the first from the city. */
  private stack(p: WebGLProgram, width: number, height: number) {
    const gl = this.gl;
    gl.useProgram(p);
    for (let level = 0; level < LEVELS; level++) {
      const from = level === 0 ? this.tex.raised : this.tex.tops;
      this.bind(p, 0, "uFrom", from);
      // A texture can't be read and drawn into at once, but for other levels.
      if (level > 0) {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, level - 1);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, level - 1);
      }
      // texelFetch counts from the base level.
      gl.uniform1i(this.u(p, "uLevel"), 0);
      this.target(
        this.tex.tops,
        level,
        Math.max(1, (width >> 1) >> level),
        Math.max(1, (height >> 1) >> level),
      );
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.tex.tops);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, 0);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, LEVELS - 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Whether a city pixel is road: DETAIL of them to a tile, on each axis. */
  isRoad(px: number, py: number): boolean {
    const p = py * this.w * DETAIL + px;
    return (this.roads[p >> 3] & (1 << (p & 7))) !== 0;
  }

  /** Makes the textures that hold a city this large, in city pixels. */
  private size(width: number, height: number) {
    const gl = this.gl;
    this.w = width / DETAIL;
    this.h = height / DETAIL;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex.baked);
    this.filter(gl.NEAREST, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      width,
      height,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
    if (this.deep !== null) {
      // Their size is fixed once made, so another city gets new ones.
      for (const key of ["raised", "tops", "picked"] as const) {
        gl.deleteTexture(this.tex[key]);
        this.tex[key] = gl.createTexture();
      }
      gl.bindTexture(gl.TEXTURE_2D, this.tex.raised);
      this.filter(gl.NEAREST, gl.NEAREST);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
      gl.bindTexture(gl.TEXTURE_2D, this.tex.tops);
      this.filter(gl.NEAREST_MIPMAP_NEAREST, gl.NEAREST);
      gl.texStorage2D(gl.TEXTURE_2D, LEVELS, gl.R8, width >> 1, height >> 1);
      gl.bindTexture(gl.TEXTURE_2D, this.tex.picked);
      this.filter(gl.NEAREST, gl.NEAREST);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16UI, 1, 1);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.tex.turf);
    this.filter(gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      this.w / 4,
      this.h / 4,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
    gl.bindTexture(gl.TEXTURE_2D, this.tex.raid);
    this.filter(gl.LINEAR, gl.LINEAR);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R8,
      this.w,
      this.h,
      0,
      gl.RED,
      gl.UNSIGNED_BYTE,
      null,
    );
    gl.bindTexture(gl.TEXTURE_2D, this.tex.cars);
    this.filter(gl.NEAREST, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA16UI,
      ...this.carGrid(),
      0,
      gl.RGBA_INTEGER,
      gl.UNSIGNED_SHORT,
      null,
    );
    this.heat = new Uint8Array(this.w * this.h);
    this.hot.clear();
    gl.bindTexture(gl.TEXTURE_2D, this.tex.heat);
    this.filter(gl.LINEAR, gl.LINEAR);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R8,
      this.w,
      this.h,
      0,
      gl.RED,
      gl.UNSIGNED_BYTE,
      this.heat,
    );
  }

  /** Two tries for each cell. Light reaches a cell past the map, and roofs one more. */
  private carGrid(): [number, number] {
    const cells = (tiles: number) => Math.ceil((tiles * DETAIL) / GAP) + 3;
    return [cells(this.w) * 2, cells(this.h)];
  }

  /** Per tile: 0 water, then 1 to 3 from quick to slow to take. */
  setTerrain(classes: Uint8Array) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex.terrain);
    this.filter(gl.NEAREST, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R8,
      this.w,
      this.h,
      0,
      gl.RED,
      gl.UNSIGNED_BYTE,
      classes,
    );
  }

  setColor(id: number, c: Rgb) {
    this.palette.set([...byLight(c), 255], id * 4);
    this.sendPalette();
  }

  private sendPalette() {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex.palette);
    this.filter(gl.NEAREST, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      4096,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      this.palette,
    );
  }

  /** The engine's tile state: the owner is the low 12 bits. */
  setOwners(state: Uint16Array, changed: readonly number[] = []) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex.owner);
    this.filter(gl.NEAREST, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R16UI,
      this.w,
      this.h,
      0,
      gl.RED_INTEGER,
      gl.UNSIGNED_SHORT,
      state,
    );

    for (const t of this.hot) {
      this.heat[t] = Math.max(0, this.heat[t] - HEAT_STEP);
      if (this.heat[t] === 0) this.hot.delete(t);
    }
    for (const t of changed) {
      if ((state[t] & 0xfff) === 0) continue;
      this.heat[t] = 255;
      this.hot.add(t);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.tex.heat);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      this.w,
      this.h,
      gl.RED,
      gl.UNSIGNED_BYTE,
      this.heat,
    );

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      this.tex.turf,
      0,
    );
    gl.viewport(0, 0, this.w / 4, this.h / 4);
    gl.useProgram(this.turf);
    this.bind(this.turf, 0, "uOwner", this.tex.owner);
    this.bind(this.turf, 1, "uPalette", this.tex.palette);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      this.tex.raid,
      0,
    );
    gl.viewport(0, 0, this.w, this.h);
    gl.useProgram(this.raid);
    this.bind(this.raid, 0, "uOwner", this.tex.owner);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      this.tex.cars,
      0,
    );
    gl.viewport(0, 0, ...this.carGrid());
    gl.useProgram(this.cars);
    this.bind(this.cars, 0, "uOwner", this.tex.owner);
    this.bind(this.cars, 1, "uBaked", this.tex.baked);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex.turf);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  /** Zoomed all the way out, the whole city fits with a margin. */
  minScale(): number {
    const c = Math.abs(Math.cos(this.cam.turn));
    const s = Math.abs(Math.sin(this.cam.turn));
    return (
      0.9 *
      Math.min(
        this.canvas.clientWidth / (this.w * c + this.h * s),
        this.canvas.clientHeight / (this.w * s + this.h * c),
      )
    );
  }

  clampCam() {
    const c = this.cam;
    c.scale = Math.min(16, Math.max(this.minScale(), c.scale));
    // Any point of the map, corners included, can sit mid-screen.
    c.x = Math.min(this.w, Math.max(0, c.x));
    c.y = Math.min(this.h, Math.max(0, c.y));
  }

  /** `up`: metres above the ground. */
  toScreen(x: number, y: number, up = 0): [number, number] {
    const { cam } = this;
    const [vx, vy] = toView(cam, x - cam.x, y - cam.y);
    const lift = up === 0 ? 0 : (up * TALL * rise(cam)) / DETAIL;
    return [
      vx * cam.scale + this.canvas.clientWidth / 2,
      (vy - lift) * cam.scale + this.canvas.clientHeight / 2,
    ];
  }

  toWorld(sx: number, sy: number): [number, number] {
    const { cam } = this;
    const [x, y] = toGround(
      cam,
      (sx - this.canvas.clientWidth / 2) / cam.scale,
      (sy - this.canvas.clientHeight / 2) / cam.scale,
    );
    return [x + cam.x, y + cam.y];
  }

  /** Moves the camera by this many pixels of the screen. */
  pan(sx: number, sy: number) {
    const { cam } = this;
    const [x, y] = toGround(cam, sx / cam.scale, sy / cam.scale);
    cam.x += x;
    cam.y += y;
  }

  /** From tiles to the screen, for a canvas. */
  matrix(): DOMMatrix {
    const { cam } = this;
    const [a, b] = toView(cam, cam.scale, 0);
    const [c, d] = toView(cam, 0, cam.scale);
    return new DOMMatrix([a, b, c, d, ...this.toScreen(0, 0)]);
  }

  private isTilted(cam: CityRenderer["cam"]) {
    return this.deep !== null && (cam.tilt > 0.001 || cam.turn !== 0);
  }

  /** What a ray needs to know of the camera. */
  private aimRays(p: WebGLProgram, unit: number, cam: CityRenderer["cam"]) {
    const gl = this.gl;
    this.bind(p, unit, "uRaised", this.tex.raised);
    this.bind(p, unit + 1, "uTops", this.tex.tops);
    gl.uniform2f(this.u(p, "uBack"), ...toGround(cam, 0, rise(cam)));
    gl.uniform1f(this.u(p, "uTop"), this.tallest * TALL);
  }

  private pickTilted(
    p: WebGLProgram,
    x: number,
    y: number,
  ): [number, number] | null {
    const gl = this.gl;
    this.target(this.tex.picked, 0, 1, 1);
    gl.useProgram(p);
    this.aimRays(p, 0, this.cam);
    gl.uniform2f(this.u(p, "uFromHere"), x * DETAIL, y * DETAIL);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const got = new Uint32Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA_INTEGER, gl.UNSIGNED_INT, got);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (got[0] === 0) return null;
    return [
      Math.floor((got[0] - 1) / DETAIL),
      Math.floor((got[1] - 1) / DETAIL),
    ];
  }

  /** The tile drawn at a screen point: a roof belongs to the ground under it. */
  pick(sx: number, sy: number): [number, number] | null {
    const [x, y] = this.toWorld(sx, sy);
    if (this.deep !== null && this.isTilted(this.cam))
      return this.pickTilted(this.deep.pick, x, y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return null;
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      this.tex.baked,
      0,
    );
    gl.readPixels(
      Math.floor(x * DETAIL),
      Math.floor(y * DETAIL),
      1,
      1,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      this.pickPixel,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return [
      Math.floor(x),
      Math.min(this.h - 1, Math.floor(y + this.pickPixel[1] / DETAIL)),
    ];
  }

  /** Whether the chip is still at the last frame. */
  private behind(): boolean {
    const gl = this.gl;
    if (this.drawn === null) return false;
    const done = gl.getSyncParameter(this.drawn, gl.SYNC_STATUS);
    gl.deleteSync(this.drawn);
    this.drawn = null;
    return done === gl.UNSIGNALED && this.loading === 0;
  }

  draw(time: number) {
    const gl = this.gl;
    const dpr =
      Math.min(devicePixelRatio, 2) *
      this.sharpness.frame(performance.now(), this.behind());
    const w = Math.round(this.canvas.clientWidth * dpr);
    const h = Math.round(this.canvas.clientHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    if (this.w === 0) return;
    this.clampCam();
    this.render(w, h, { ...this.cam, scale: this.cam.scale * dpr }, time);
    this.drawn = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
  }

  /**
   * The city as it stands, as a picture this large, around `x` where it doesn't
   * all fit. The next frame draws over it.
   */
  photo(width: number, height: number, x: number): HTMLCanvasElement {
    const copy = document.createElement("canvas");
    copy.width = width;
    copy.height = height;
    if (this.w === 0) return copy;
    this.canvas.width = copy.width;
    this.canvas.height = copy.height;
    const { survey, spot } = this;
    this.survey = 0;
    this.spot = { id: 0, on: 0 };
    const scale = Math.max(width / this.w, height / this.h);
    const half = width / scale / 2;
    const cam = {
      x: Math.min(this.w - half, Math.max(half, x)),
      y: this.h / 2,
      scale,
      tilt: 0,
      turn: 0,
    };
    this.render(copy.width, copy.height, cam, 0);
    this.survey = survey;
    this.spot = spot;
    // At once: the browser clears the canvas after the frame.
    copy.getContext("2d")!.drawImage(this.canvas, 0, 0);
    return copy;
  }

  /** One picture of the city. The camera's scale is in the canvas's pixels. */
  private render(w: number, h: number, cam: CityRenderer["cam"], time: number) {
    const gl = this.gl;
    gl.viewport(0, 0, w, h);
    const tilted = this.isTilted(cam);
    const p = tilted ? this.deep!.tilted : this.city;
    gl.useProgram(p);
    if (tilted) this.aimRays(p, 8, cam);
    gl.uniformMatrix2fv(this.u(p, "uGround"), false, [
      ...toGround(cam, 1, 0),
      ...toGround(cam, 0, 1),
    ]);
    this.bind(p, 0, "uBaked", this.tex.baked);
    this.bind(p, 1, "uOwner", this.tex.owner);
    this.bind(p, 2, "uPalette", this.tex.palette);
    this.bind(p, 3, "uTurf", this.tex.turf);
    this.bind(p, 4, "uHeat", this.tex.heat);
    this.bind(p, 5, "uTerrain", this.tex.terrain);
    this.bind(p, 6, "uRaid", this.tex.raid);
    this.bind(p, 7, "uCars", this.tex.cars);
    gl.uniform1f(this.u(p, "uSurvey"), this.survey);
    gl.uniform2f(this.u(p, "uCam"), cam.x, cam.y);
    gl.uniform1f(this.u(p, "uScale"), cam.scale);
    gl.uniform2f(this.u(p, "uRes"), w, h);
    gl.uniform1f(this.u(p, "uTime"), time);
    gl.uniform1i(this.u(p, "uDay"), +isDay());
    gl.uniform1i(this.u(p, "uSandy"), +this.sandy);
    gl.uniform1i(this.u(p, "uMe"), this.me);
    gl.uniform1i(this.u(p, "uPicked"), this.spot.id);
    gl.uniform1f(this.u(p, "uSpot"), this.spot.on);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
