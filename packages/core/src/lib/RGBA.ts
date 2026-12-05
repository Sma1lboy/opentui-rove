export type RGBTriplet = readonly [number, number, number]
export type ColorIntent = "rgb" | "indexed" | "default"
export type ColorInput = string | RGBA

export const DEFAULT_FOREGROUND_RGB: RGBTriplet = [255, 255, 255]
export const DEFAULT_BACKGROUND_RGB: RGBTriplet = [0, 0, 0]

const INTENT_RGB = 0
const INTENT_INDEXED = 1
const INTENT_DEFAULT = 2
const PACKED_SENTINEL = new Uint16Array(0)
let pendingC0 = 0
let pendingC1 = 0
let pendingC2 = 0
let pendingC3 = 0

const ANSI16_RGB: readonly RGBTriplet[] = [
  [0x00, 0x00, 0x00],
  [0x80, 0x00, 0x00],
  [0x00, 0x80, 0x00],
  [0x80, 0x80, 0x00],
  [0x00, 0x00, 0x80],
  [0x80, 0x00, 0x80],
  [0x00, 0x80, 0x80],
  [0xc0, 0xc0, 0xc0],
  [0x80, 0x80, 0x80],
  [0xff, 0x00, 0x00],
  [0x00, 0xff, 0x00],
  [0xff, 0xff, 0x00],
  [0x00, 0x00, 0xff],
  [0xff, 0x00, 0xff],
  [0x00, 0xff, 0xff],
  [0xff, 0xff, 0xff],
]

const ANSI_256_CUBE_LEVELS = [0, 95, 135, 175, 215, 255] as const

export interface NormalizedColorValue {
  rgba: RGBA
}

function packMeta(intent: number, slot = 0): number {
  return ((slot & 0xff) | ((intent & 0xff) << 8)) >>> 0
}

function toU8(value: number): number {
  return Math.round(Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0)) * 255)
}

function toByte(value: number): number {
  if ((value | 0) === value && value >= 0 && value <= 255) return value
  return Math.round(Math.max(0, Math.min(255, Number.isFinite(value) ? value : 0)))
}

function createPackedRGBA(c0: number, c1: number, c2: number, c3: number): RGBA {
  pendingC0 = c0
  pendingC1 = c1
  pendingC2 = c2
  pendingC3 = c3
  return new RGBA(PACKED_SENTINEL)
}

function packRGBA8(r: number, g: number, b: number, a: number, meta: number): RGBA {
  return createPackedRGBA(
    toByte(r) | (((meta >>> 0) & 0xff) << 8),
    toByte(g) | (((meta >>> 8) & 0xff) << 8),
    toByte(b) | (((meta >>> 16) & 0xff) << 8),
    toByte(a) | (((meta >>> 24) & 0xff) << 8),
  )
}

function rgbaForAnsi256Index(index: number): RGBA {
  const [r, g, b] = ansi256IndexToRgb(index)
  return RGBA.fromInts(r, g, b)
}

export function normalizeIndexedColorIndex(index: number): number {
  if (!Number.isInteger(index) || index < 0 || index > 255) {
    throw new RangeError(`Indexed color must be an integer in the range 0..255, got ${index}`)
  }

  return index
}

export function ansi256IndexToRgb(index: number): RGBTriplet {
  const normalizedIndex = normalizeIndexedColorIndex(index)

  if (normalizedIndex < ANSI16_RGB.length) {
    return ANSI16_RGB[normalizedIndex]
  }

  if (normalizedIndex < 232) {
    const cubeIndex = normalizedIndex - 16
    const r = Math.floor(cubeIndex / 36)
    const g = Math.floor(cubeIndex / 6) % 6
    const b = cubeIndex % 6
    return [ANSI_256_CUBE_LEVELS[r], ANSI_256_CUBE_LEVELS[g], ANSI_256_CUBE_LEVELS[b]]
  }

  const value = 8 + (normalizedIndex - 232) * 10
  return [value, value, value]
}

export class RGBA {
  private _c0: number
  private _c1: number
  private _c2: number
  private _c3: number
  private _buf: Uint16Array | undefined = undefined

  constructor(buffer: Uint16Array) {
    if (buffer === PACKED_SENTINEL) {
      this._c0 = pendingC0
      this._c1 = pendingC1
      this._c2 = pendingC2
      this._c3 = pendingC3
      return
    }
    if (buffer instanceof Uint16Array && buffer.length === 4) {
      this._c0 = buffer[0]
      this._c1 = buffer[1]
      this._c2 = buffer[2]
      this._c3 = buffer[3]
      return
    }
    const copy = new Uint16Array(4)
    copy.set(buffer.subarray(0, 4))
    this._c0 = copy[0]
    this._c1 = copy[1]
    this._c2 = copy[2]
    this._c3 = copy[3]
  }

  get buffer(): Uint16Array {
    if (this._buf === undefined) {
      const b = new Uint16Array(4)
      b[0] = this._c0
      b[1] = this._c1
      b[2] = this._c2
      b[3] = this._c3
      this._buf = b
    }
    return this._buf
  }

  set buffer(value: Uint16Array) {
    this._buf = value
  }

  /** @internal Fast path for FFI color encoding without materializing a Uint16Array. */
  _writeChannels(out: Uint16Array, offset: number): boolean {
    if (this._buf !== undefined) return false
    const c0 = this._c0
    const c1 = this._c1
    const c2 = this._c2
    const c3 = this._c3
    const intent = c1 >>> 8
    if (c2 > 255 || c3 > 255 || intent > 2 || (intent !== 1 && c0 > 255)) {
      throw new RangeError("Invalid terminal color intent")
    }
    out[offset] = c0
    out[offset + 1] = c1
    out[offset + 2] = c2
    out[offset + 3] = c3
    return true
  }

  static fromArray(array: Uint16Array): RGBA {
    return new RGBA(array)
  }

  static fromValues(r: number, g: number, b: number, a: number = 1): RGBA {
    return createPackedRGBA(toU8(r), toU8(g), toU8(b), toU8(a))
  }

  static clone(rgba: RGBA): RGBA {
    if (rgba._buf === undefined) {
      return createPackedRGBA(rgba._c0, rgba._c1, rgba._c2, rgba._c3)
    }
    return new RGBA(rgba._buf)
  }

  static fromInts(r: number, g: number, b: number, a: number = 255): RGBA {
    return createPackedRGBA(toByte(r), toByte(g), toByte(b), toByte(a))
  }

  static fromHex(hex: string): RGBA {
    return hexToRgb(hex)
  }

  static fromIndex(index: number, snapshot?: ColorInput): RGBA {
    const normalized = normalizeIndexedColorIndex(index)
    const rgba = snapshot ? parseColor(snapshot) : rgbaForAnsi256Index(normalized)
    const [r, g, b, a] = rgba.toInts()
    return packRGBA8(r, g, b, a, packMeta(INTENT_INDEXED, normalized))
  }

  static defaultForeground(snapshot?: ColorInput): RGBA {
    const rgba = snapshot ? parseColor(snapshot) : RGBA.fromInts(...DEFAULT_FOREGROUND_RGB)
    const [r, g, b, a] = rgba.toInts()
    return packRGBA8(r, g, b, a, packMeta(INTENT_DEFAULT))
  }

  static defaultBackground(snapshot?: ColorInput): RGBA {
    const rgba = snapshot ? parseColor(snapshot) : RGBA.fromInts(...DEFAULT_BACKGROUND_RGB)
    const [r, g, b, a] = rgba.toInts()
    return packRGBA8(r, g, b, a, packMeta(INTENT_DEFAULT))
  }

  toInts(): [number, number, number, number] {
    const b = this._buf
    if (b === undefined) {
      return [this._c0 & 0xff, this._c1 & 0xff, this._c2 & 0xff, this._c3 & 0xff]
    }
    return [b[0] & 0xff, b[1] & 0xff, b[2] & 0xff, b[3] & 0xff]
  }

  get r(): number {
    return ((this._buf === undefined ? this._c0 : this._buf[0]) & 0xff) / 255
  }

  set r(value: number) {
    const u8 = toU8(value)
    if (this._buf === undefined) this._c0 = (this._c0 & 0xff00) | u8
    else this._buf[0] = (this._buf[0] & 0xff00) | u8
  }

  get g(): number {
    return ((this._buf === undefined ? this._c1 : this._buf[1]) & 0xff) / 255
  }

  set g(value: number) {
    const u8 = toU8(value)
    if (this._buf === undefined) this._c1 = (this._c1 & 0xff00) | u8
    else this._buf[1] = (this._buf[1] & 0xff00) | u8
  }

  get b(): number {
    return ((this._buf === undefined ? this._c2 : this._buf[2]) & 0xff) / 255
  }

  set b(value: number) {
    const u8 = toU8(value)
    if (this._buf === undefined) this._c2 = (this._c2 & 0xff00) | u8
    else this._buf[2] = (this._buf[2] & 0xff00) | u8
  }

  get a(): number {
    return ((this._buf === undefined ? this._c3 : this._buf[3]) & 0xff) / 255
  }

  set a(value: number) {
    const u8 = toU8(value)
    if (this._buf === undefined) this._c3 = (this._c3 & 0xff00) | u8
    else this._buf[3] = (this._buf[3] & 0xff00) | u8
  }

  get meta(): number {
    const b = this._buf
    const c0 = b === undefined ? this._c0 : b[0]
    const c1 = b === undefined ? this._c1 : b[1]
    const c2 = b === undefined ? this._c2 : b[2]
    const c3 = b === undefined ? this._c3 : b[3]
    return (((c0 >>> 8) | ((c1 >>> 8) << 8) | ((c2 >>> 8) << 16) | ((c3 >>> 8) << 24)) >>> 0)
  }

  get intent(): ColorIntent {
    switch ((this.meta >>> 8) & 0xff) {
      case INTENT_INDEXED:
        return "indexed"
      case INTENT_DEFAULT:
        return "default"
      default:
        return "rgb"
    }
  }

  get slot(): number {
    return this.meta & 0xff
  }

  map<R>(fn: (value: number) => R): [R, R, R, R] {
    return [fn(this.r), fn(this.g), fn(this.b), fn(this.a)]
  }

  toString(): string {
    return `rgba(${this.r.toFixed(2)}, ${this.g.toFixed(2)}, ${this.b.toFixed(2)}, ${this.a.toFixed(2)})`
  }

  equals(other?: RGBA): boolean {
    if (!other) return false
    const a = this._buf
    const b = other._buf
    if (a === undefined && b === undefined) {
      return this._c0 === other._c0 && this._c1 === other._c1 && this._c2 === other._c2 && this._c3 === other._c3
    }
    const ab = a ?? this.buffer
    const bb = b ?? other.buffer
    return ab[0] === bb[0] && ab[1] === bb[1] && ab[2] === bb[2] && ab[3] === bb[3]
  }
}

export function normalizeColorValue(value: ColorInput | null | undefined): NormalizedColorValue | null {
  if (value == null) return null
  return { rgba: parseColor(value) }
}

function hexNibble(code: number): number {
  if (code >= 48 && code <= 57) return code - 48
  if (code >= 65 && code <= 70) return code - 55
  if (code >= 97 && code <= 102) return code - 87
  return -1
}

export function hexToRgb(hex: string): RGBA {
  const start = hex.length > 0 && hex.charCodeAt(0) === 35 ? 1 : 0
  const len = hex.length - start

  if (len === 6 || len === 8) {
    const r0 = hexNibble(hex.charCodeAt(start))
    const r1 = hexNibble(hex.charCodeAt(start + 1))
    const g0 = hexNibble(hex.charCodeAt(start + 2))
    const g1 = hexNibble(hex.charCodeAt(start + 3))
    const b0 = hexNibble(hex.charCodeAt(start + 4))
    const b1 = hexNibble(hex.charCodeAt(start + 5))
    if ((r0 | r1 | g0 | g1 | b0 | b1) >= 0) {
      if (len === 6) {
        return createPackedRGBA((r0 << 4) | r1, (g0 << 4) | g1, (b0 << 4) | b1, 255)
      }
      const a0 = hexNibble(hex.charCodeAt(start + 6))
      const a1 = hexNibble(hex.charCodeAt(start + 7))
      if ((a0 | a1) >= 0) {
        return createPackedRGBA((r0 << 4) | r1, (g0 << 4) | g1, (b0 << 4) | b1, (a0 << 4) | a1)
      }
    }
  } else if (len === 3 || len === 4) {
    const r = hexNibble(hex.charCodeAt(start))
    const g = hexNibble(hex.charCodeAt(start + 1))
    const b = hexNibble(hex.charCodeAt(start + 2))
    if ((r | g | b) >= 0) {
      if (len === 3) {
        return createPackedRGBA((r << 4) | r, (g << 4) | g, (b << 4) | b, 255)
      }
      const a = hexNibble(hex.charCodeAt(start + 3))
      if (a >= 0) {
        return createPackedRGBA((r << 4) | r, (g << 4) | g, (b << 4) | b, (a << 4) | a)
      }
    }
  }

  const stripped = start === 1 ? hex.slice(1) : hex
  console.warn(`Invalid hex color: ${stripped}, defaulting to magenta`)
  return createPackedRGBA(255, 0, 255, 255)
}

export function rgbToHex(rgb: RGBA): string {
  const [r, g, b, a] = rgb.toInts()
  const components = a === 255 ? [r, g, b] : [r, g, b, a]
  return "#" + components.map((x) => x.toString(16).padStart(2, "0")).join("")
}

export function hsvToRgb(h: number, s: number, v: number): RGBA {
  let r = 0,
    g = 0,
    b = 0

  const i = Math.floor(h / 60) % 6
  const f = h / 60 - Math.floor(h / 60)
  const p = v * (1 - s)
  const q = v * (1 - f * s)
  const t = v * (1 - (1 - f) * s)

  switch (i) {
    case 0:
      r = v
      g = t
      b = p
      break
    case 1:
      r = q
      g = v
      b = p
      break
    case 2:
      r = p
      g = v
      b = t
      break
    case 3:
      r = p
      g = q
      b = v
      break
    case 4:
      r = t
      g = p
      b = v
      break
    case 5:
      r = v
      g = p
      b = q
      break
  }

  return RGBA.fromValues(r, g, b, 1)
}

const CSS_COLOR_NAMES: Record<string, string> = {
  black: "#000000",
  white: "#FFFFFF",
  red: "#FF0000",
  green: "#008000",
  blue: "#0000FF",
  yellow: "#FFFF00",
  cyan: "#00FFFF",
  magenta: "#FF00FF",
  silver: "#C0C0C0",
  gray: "#808080",
  grey: "#808080",
  maroon: "#800000",
  olive: "#808000",
  lime: "#00FF00",
  aqua: "#00FFFF",
  teal: "#008080",
  navy: "#000080",
  fuchsia: "#FF00FF",
  purple: "#800080",
  orange: "#FFA500",
  brightblack: "#666666",
  brightred: "#FF6666",
  brightgreen: "#66FF66",
  brightblue: "#6666FF",
  brightyellow: "#FFFF66",
  brightcyan: "#66FFFF",
  brightmagenta: "#FF66FF",
  brightwhite: "#FFFFFF",
}

export function parseColor(color: ColorInput): RGBA {
  if (typeof color === "string") {
    if (color.length > 0 && color.charCodeAt(0) === 35) {
      return hexToRgb(color)
    }
    const lowerColor = color.toLowerCase()

    if (lowerColor === "transparent") {
      return createPackedRGBA(0, 0, 0, 0)
    }

    const named = CSS_COLOR_NAMES[lowerColor]
    if (named) {
      return hexToRgb(named)
    }

    return hexToRgb(color)
  }
  return color
}
