import {
  BACKGROUND_FRAGMENT,
  BLUR_FRAGMENT,
  BRIGHT_FRAGMENT,
  COMPOSITE_FRAGMENT,
  DISC_FRAGMENT,
  DISC_VERTEX,
  DOWNSAMPLE_FRAGMENT,
  PARTICLE_FRAGMENT,
  PARTICLE_VERTEX,
  RING_FRAGMENT,
  RING_VERTEX,
  SCREEN_VERTEX,
  SMOOTH_RING_FRAGMENT
} from './shaders'
import { buildWaveform, drawLogo, drawOverlay, rgbCss, type WaveformArt } from './overlay'
import { canRenderHdr, createTarget, releaseTarget, type RenderTarget } from './framebuffer'
import type { Palette, Rgb } from '../artwork/palette'
import type { Artwork } from '../artwork/image'
import type { Logo, LogoPosition } from '../artwork/logo'
import { createRowSampler, readRow, readScalar, type RowSampler } from '../audio/analyse'
import { findSegment, type Timeline } from '../audio/timeline'

export type StyleState = {
  density: number
  smoothRing: boolean
  glow: number
  bloom: number
  blur: number
  dim: number
  grain: number
  vignette: number
  reactivity: number
  zoom: number
  backgroundRotation: number
  particles: number
  aberration: number
  discSpin: number
  paletteMode: 'auto' | 'custom'
  accent: string
  accentAlt: string
  textPosition: 'bottom' | 'none'
  textScale: number
  logoPosition: LogoPosition
  logoScale: number
  showTitle: boolean
  showArtist: boolean
  showWaveform: boolean
  showTimeline: boolean
}

export const DEFAULT_STYLE: StyleState = {
  density: 64,
  smoothRing: false,
  glow: 0.85,
  bloom: 0.9,
  blur: 0.45,
  dim: 0.52,
  grain: 0.035,
  vignette: 0.58,
  reactivity: 1,
  zoom: 1.05,
  backgroundRotation: 0,
  particles: 0.8,
  aberration: 0.35,
  discSpin: 8,
  paletteMode: 'auto',
  accent: '#d8d6cd',
  accentAlt: '#9a9ea6',
  textPosition: 'bottom',
  textScale: 1,
  logoPosition: 'top-left',
  logoScale: 0.25,
  showTitle: true,
  showArtist: true,
  showWaveform: false,
  showTimeline: true
}

export type FrameInput = {
  time: number
  duration: number
  palette: Palette
  style: StyleState
  logo: Logo | null
}

type ProgramInfo = {
  program: WebGLProgram
  uniforms: Map<string, WebGLUniformLocation | null>
  attributes: Map<string, number>
}

const MAX_SIDE = 128
const MAX_INSTANCES = MAX_SIDE * 2
const PARTICLE_COUNT = 256

const TRANSIENT_LOOKBACK = 0.03
const TRANSIENT_GATE = 0.05
const BAND_GATE = 0.04

function hexToRgb(hex: string): Rgb {
  const value = hex.replace('#', '')
  const full =
    value.length === 3
      ? value
          .split('')
          .map((part) => part + part)
          .join('')
      : value
  const parsed = Number.parseInt(full, 16)
  if (Number.isNaN(parsed)) return [1, 1, 1]
  return [((parsed >> 16) & 255) / 255, ((parsed >> 8) & 255) / 255, (parsed & 255) / 255]
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)
  if (!shader) throw new Error('Could not create a shader.')
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader)
    gl.deleteShader(shader)
    throw new Error(`Shader failed to compile: ${log ?? 'unknown error'}`)
  }
  return shader
}

function buildProgram(
  gl: WebGL2RenderingContext,
  vertexSource: string,
  fragmentSource: string
): ProgramInfo {
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource)
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource)
  const program = gl.createProgram()
  if (!program) throw new Error('Could not create a program.')
  gl.attachShader(program, vertex)
  gl.attachShader(program, fragment)
  gl.linkProgram(program)
  gl.deleteShader(vertex)
  gl.deleteShader(fragment)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program)
    gl.deleteProgram(program)
    throw new Error(`Program failed to link: ${log ?? 'unknown error'}`)
  }

  const uniforms = new Map<string, WebGLUniformLocation | null>()
  const uniformCount = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number
  for (let i = 0; i < uniformCount; i++) {
    const info = gl.getActiveUniform(program, i)
    if (!info) continue
    const name = info.name.replace(/\[0\]$/, '')
    uniforms.set(name, gl.getUniformLocation(program, name))
  }

  const attributes = new Map<string, number>()
  const attributeCount = gl.getProgramParameter(program, gl.ACTIVE_ATTRIBUTES) as number
  for (let i = 0; i < attributeCount; i++) {
    const info = gl.getActiveAttrib(program, i)
    if (!info) continue
    attributes.set(info.name, gl.getAttribLocation(program, info.name))
  }

  return { program, uniforms, attributes }
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/** Deterministic particle seeds: identical in preview and export. */
function particleSeeds(count: number): Float32Array {
  const data = new Float32Array(count * 3)
  let state = 0x9e3779b9
  for (let i = 0; i < data.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    data[i] = state / 0x100000000
  }
  return data
}

/**
 * Deterministic visualiser renderer: a lit scene rendered into an HDR target,
 * then a bright-pass, separable blur and filmic composite. Every frame is a pure
 * function of its timestamp, so preview and export agree exactly.
 */
export class VisualScene {
  readonly width: number
  readonly height: number
  readonly canvas: HTMLCanvasElement | OffscreenCanvas

  private readonly gl: WebGL2RenderingContext
  private readonly glCanvas: HTMLCanvasElement | OffscreenCanvas
  private readonly context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
  private readonly programs: {
    background: ProgramInfo
    disc: ProgramInfo
    ring: ProgramInfo
    smoothRing: ProgramInfo
    particle: ProgramInfo
    bright: ProgramInfo
    blur: ProgramInfo
    downsample: ProgramInfo
    composite: ProgramInfo
  }
  private readonly vaos: {
    background: WebGLVertexArrayObject
    disc: WebGLVertexArrayObject
    ring: WebGLVertexArrayObject
    smoothRing: WebGLVertexArrayObject
    particle: WebGLVertexArrayObject
    bright: WebGLVertexArrayObject
    blur: WebGLVertexArrayObject
    downsample: WebGLVertexArrayObject
    composite: WebGLVertexArrayObject
  }
  private readonly screenBuffer: WebGLBuffer
  private readonly unitBuffer: WebGLBuffer
  private readonly tickBuffer: WebGLBuffer
  private readonly targets: {
    scene: RenderTarget
    halfA: RenderTarget
    halfB: RenderTarget
    quarterA: RenderTarget
    quarterB: RenderTarget
  }

  private readonly tickData = new Float32Array(MAX_INSTANCES * 3)
  private texture: WebGLTexture | null = null
  private artworkAspect = 1
  private artworkWidth = 1
  private artworkHeight = 1

  private timeline: Timeline | null = null
  private sampler: RowSampler = createRowSampler(64)
  private bandScratch = new Float32Array(64)
  private previousBands = new Float32Array(64)
  private peakScratch = new Float32Array(64)
  private smoothBands = new Float32Array(MAX_SIDE)

  private waveform: WaveformArt | null = null
  private waveformTimeline: Timeline | null = null
  private waveformAccent = ''

  private constructor(width: number, height: number, target?: HTMLCanvasElement) {
    this.width = width
    this.height = height

    const glCanvas = target ? document.createElement('canvas') : new OffscreenCanvas(width, height)
    glCanvas.width = width
    glCanvas.height = height

    const gl = glCanvas.getContext('webgl2', {
      alpha: false,
      antialias: true,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance'
    }) as WebGL2RenderingContext | null
    if (!gl) throw new Error('This graphics card does not support WebGL 2.')
    this.gl = gl
    this.glCanvas = glCanvas

    if (target) {
      target.width = width
      target.height = height
      const context = target.getContext('2d')
      if (!context) throw new Error('Canvas 2D is unavailable.')
      this.context = context
      this.canvas = target
    } else {
      const canvas = new OffscreenCanvas(width, height)
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas 2D is unavailable.')
      this.context = context
      this.canvas = canvas
    }

    this.programs = {
      background: buildProgram(gl, SCREEN_VERTEX, BACKGROUND_FRAGMENT),
      disc: buildProgram(gl, DISC_VERTEX, DISC_FRAGMENT),
      ring: buildProgram(gl, RING_VERTEX, RING_FRAGMENT),
      smoothRing: buildProgram(gl, SCREEN_VERTEX, SMOOTH_RING_FRAGMENT),
      particle: buildProgram(gl, PARTICLE_VERTEX, PARTICLE_FRAGMENT),
      bright: buildProgram(gl, SCREEN_VERTEX, BRIGHT_FRAGMENT),
      blur: buildProgram(gl, SCREEN_VERTEX, BLUR_FRAGMENT),
      downsample: buildProgram(gl, SCREEN_VERTEX, DOWNSAMPLE_FRAGMENT),
      composite: buildProgram(gl, SCREEN_VERTEX, COMPOSITE_FRAGMENT)
    }

    const screen = gl.createBuffer()
    const unit = gl.createBuffer()
    const tick = gl.createBuffer()
    if (!screen || !unit || !tick) throw new Error('Could not allocate buffers.')
    this.screenBuffer = screen
    this.unitBuffer = unit
    this.tickBuffer = tick

    gl.bindBuffer(gl.ARRAY_BUFFER, screen)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)

    gl.bindBuffer(gl.ARRAY_BUFFER, unit)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)

    gl.bindBuffer(gl.ARRAY_BUFFER, tick)
    gl.bufferData(gl.ARRAY_BUFFER, this.tickData.byteLength, gl.DYNAMIC_DRAW)

    const seeds = gl.createBuffer()
    if (!seeds) throw new Error('Could not allocate buffers.')
    gl.bindBuffer(gl.ARRAY_BUFFER, seeds)
    gl.bufferData(gl.ARRAY_BUFFER, particleSeeds(PARTICLE_COUNT), gl.STATIC_DRAW)

    const screenVao = (info: ProgramInfo): WebGLVertexArrayObject => {
      const vao = gl.createVertexArray()
      if (!vao) throw new Error('Could not allocate a vertex array.')
      gl.bindVertexArray(vao)
      gl.bindBuffer(gl.ARRAY_BUFFER, screen)
      const location = info.attributes.get('aPos')
      if (location !== undefined) {
        gl.enableVertexAttribArray(location)
        gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0)
      }
      gl.bindVertexArray(null)
      return vao
    }

    const unitVao = (info: ProgramInfo): WebGLVertexArrayObject => {
      const vao = gl.createVertexArray()
      if (!vao) throw new Error('Could not allocate a vertex array.')
      gl.bindVertexArray(vao)
      gl.bindBuffer(gl.ARRAY_BUFFER, unit)
      const location = info.attributes.get('aQuad')
      if (location !== undefined) {
        gl.enableVertexAttribArray(location)
        gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0)
      }
      gl.bindVertexArray(null)
      return vao
    }

    this.vaos = {
      background: screenVao(this.programs.background),
      bright: screenVao(this.programs.bright),
      blur: screenVao(this.programs.blur),
      downsample: screenVao(this.programs.downsample),
      composite: screenVao(this.programs.composite),
      disc: unitVao(this.programs.disc),
      ring: unitVao(this.programs.ring),
      smoothRing: screenVao(this.programs.smoothRing),
      particle: unitVao(this.programs.particle)
    }

    // Instanced attributes live in their own VAOs.
    const ringVao = gl.createVertexArray()
    if (!ringVao) throw new Error('Could not allocate a vertex array.')
    gl.bindVertexArray(ringVao)
    gl.bindBuffer(gl.ARRAY_BUFFER, unit)
    const ringQuad = this.programs.ring.attributes.get('aQuad')
    if (ringQuad !== undefined) {
      gl.enableVertexAttribArray(ringQuad)
      gl.vertexAttribPointer(ringQuad, 2, gl.FLOAT, false, 0, 0)
    }
    const ringTick = this.programs.ring.attributes.get('aTick')
    if (ringTick !== undefined) {
      gl.bindBuffer(gl.ARRAY_BUFFER, tick)
      gl.enableVertexAttribArray(ringTick)
      gl.vertexAttribPointer(ringTick, 3, gl.FLOAT, false, 0, 0)
      gl.vertexAttribDivisor(ringTick, 1)
    }
    gl.bindVertexArray(null)
    this.vaos.ring = ringVao

    const particleVao = gl.createVertexArray()
    if (!particleVao) throw new Error('Could not allocate a vertex array.')
    gl.bindVertexArray(particleVao)
    gl.bindBuffer(gl.ARRAY_BUFFER, unit)
    const particleQuad = this.programs.particle.attributes.get('aQuad')
    if (particleQuad !== undefined) {
      gl.enableVertexAttribArray(particleQuad)
      gl.vertexAttribPointer(particleQuad, 2, gl.FLOAT, false, 0, 0)
    }
    const particleSeed = this.programs.particle.attributes.get('aSeed')
    if (particleSeed !== undefined) {
      gl.bindBuffer(gl.ARRAY_BUFFER, seeds)
      gl.enableVertexAttribArray(particleSeed)
      gl.vertexAttribPointer(particleSeed, 3, gl.FLOAT, false, 0, 0)
      gl.vertexAttribDivisor(particleSeed, 1)
    }
    gl.bindVertexArray(null)
    this.vaos.particle = particleVao

    const probeHdr = (): boolean => {
      if (!canRenderHdr(gl)) return false
      try {
        const probe = createTarget(gl, 8, 8, true)
        releaseTarget(gl, probe)
        return true
      } catch {
        return false
      }
    }

    const hdr = probeHdr()
    const halfWidth = Math.max(1, Math.floor(width / 2))
    const halfHeight = Math.max(1, Math.floor(height / 2))
    const quarterWidth = Math.max(1, Math.floor(width / 4))
    const quarterHeight = Math.max(1, Math.floor(height / 4))

    this.targets = {
      scene: createTarget(gl, width, height, hdr),
      halfA: createTarget(gl, halfWidth, halfHeight, hdr),
      halfB: createTarget(gl, halfWidth, halfHeight, hdr),
      quarterA: createTarget(gl, quarterWidth, quarterHeight, hdr),
      quarterB: createTarget(gl, quarterWidth, quarterHeight, hdr)
    }

    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.CULL_FACE)
  }

  static create(width: number, height: number, target?: HTMLCanvasElement): VisualScene {
    return new VisualScene(width, height, target)
  }

  setTimeline(timeline: Timeline | null): void {
    this.timeline = timeline
    this.waveform = null
    this.waveformTimeline = null
    this.waveformAccent = ''
  }

  setArtwork(artwork: Artwork | null): void {
    const gl = this.gl
    if (this.texture) {
      gl.deleteTexture(this.texture)
      this.texture = null
    }
    if (!artwork) return

    const texture = gl.createTexture()
    if (!texture) return
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, artwork.bitmap)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)

    this.texture = texture
    this.artworkAspect = artwork.width / artwork.height
    this.artworkWidth = artwork.width
    this.artworkHeight = artwork.height
  }

  private uniform(program: ProgramInfo, name: string): WebGLUniformLocation | null {
    return program.uniforms.get(name) ?? null
  }

  private applyDensity(count: number): void {
    const clamped = Math.max(8, Math.min(MAX_SIDE, count))
    if (this.sampler.count === clamped) return
    this.sampler = createRowSampler(clamped)
    this.bandScratch = new Float32Array(clamped)
    this.previousBands = new Float32Array(clamped)
    this.peakScratch = new Float32Array(clamped)
  }

  private ensureWaveform(accent: Rgb): void {
    if (!this.timeline || this.timeline.waveform.length === 0) {
      this.waveform = null
      return
    }
    const unit = Math.min(this.width, this.height) / 1080
    const accentKey = rgbCss(accent)
    if (
      this.waveformTimeline === this.timeline &&
      this.waveformAccent === accentKey &&
      this.waveform
    ) {
      return
    }
    this.waveformTimeline = this.timeline
    this.waveformAccent = accentKey
    this.waveform = buildWaveform(
      this.timeline.waveform,
      this.width - unit * 156,
      Math.max(8, unit * 52),
      accent
    )
  }

  render(input: FrameInput): void {
    const gl = this.gl
    const { width, height } = this
    const style = input.style
    const accent = style.paletteMode === 'custom' ? hexToRgb(style.accent) : input.palette.accent
    const accentAlt =
      style.paletteMode === 'custom' ? hexToRgb(style.accentAlt) : input.palette.accentAlt

    const unit = Math.min(width, height)
    const frameAspect = width / height
    const centreX = width / 2
    const centreY = height * (frameAspect >= 1 ? 0.435 : 0.45)
    const discRadius = unit * 0.135
    const ringRadius = unit * 0.158
    const maxLength = unit * 0.2
    const progress = input.duration > 0 ? Math.min(1, input.time / input.duration) : 0

    this.applyDensity(Math.round(style.density))

    const count = this.sampler.count
    const bands = this.bandScratch
    const previousBands = this.previousBands
    const peaks = this.peakScratch
    const segment = findSegment(this.timeline, input.time)
    const localTime = segment ? input.time - segment.start : 0
    const transitionGain = segment
      ? Math.min(
          smoothstep(segment.start, segment.start + 0.3, input.time),
          1 - smoothstep(segment.end - 0.3, segment.end, input.time)
        )
      : 0

    if (segment) {
      readRow(segment.track.analysis, segment.track.analysis.bands, this.sampler, localTime, bands)
      readRow(segment.track.analysis, segment.track.analysis.peaks, this.sampler, localTime, peaks)
      // A short look-back gives the bars an attack component, so they jump on
      // hits instead of simply tracking the current loudness.
      readRow(
        segment.track.analysis,
        segment.track.analysis.bands,
        this.sampler,
        Math.max(0, localTime - TRANSIENT_LOOKBACK),
        previousBands
      )
      if (transitionGain < 0.999) {
        for (let index = 0; index < count; index++) {
          bands[index] *= transitionGain
          previousBands[index] *= transitionGain
          peaks[index] *= transitionGain
        }
      }
    } else {
      bands.fill(0)
      previousBands.fill(0)
      peaks.fill(0)
    }

    const bass = segment
      ? readScalar(segment.track.analysis, segment.track.analysis.bass, localTime) * transitionGain
      : 0
    const pulse = segment
      ? readScalar(segment.track.analysis, segment.track.analysis.pulse, localTime) * transitionGain
      : 0
    const reactivity = Math.max(0, style.reactivity)

    if (style.smoothRing) {
      const smoothBands = this.smoothBands
      for (let index = 0; index < count; index++) {
        const previous = bands[Math.max(0, index - 1)]
        const next = bands[Math.min(count - 1, index + 1)]
        const blended = (previous + bands[index] * 2 + next) * 0.25 * reactivity
        const value = Math.min(1.2, Math.max(0, blended))
        smoothBands[index] = value < BAND_GATE ? 0 : Math.pow(value, 1.15)
      }
    } else {
      const ticks = this.tickData
      let cursor = 0
      for (let index = 0; index < count; index++) {
        const position = count === 1 ? 0 : index / (count - 1)
        const rightAngle = Math.PI / 2 - position * Math.PI
        const leftAngle = Math.PI / 2 + position * Math.PI
        const left = bands[index > 0 ? index - 1 : index]
        const right = bands[index < count - 1 ? index + 1 : index]
        const current = left * 0.15 + bands[index] * 0.7 + right * 0.15
        const leftBefore = previousBands[index > 0 ? index - 1 : index]
        const rightBefore = previousBands[index < count - 1 ? index + 1 : index]
        const before =
          leftBefore * 0.15 + previousBands[index] * 0.7 + rightBefore * 0.15
        const present = Math.min(1.15, Math.max(0, current * reactivity))
        const body = present < BAND_GATE ? 0 : Math.pow(present, 1.25)
        const transient = Math.max(
          0,
          (current - before - TRANSIENT_GATE) * reactivity
        )
        const slope =
          index > 0 ? Math.max(0, bands[index] - bands[index - 1]) * 0.1 * reactivity : 0
        const length = Math.min(1.2, body + transient * 0.9 + slope)
        const peak = Math.min(1.25, peaks[index] * reactivity)
        ticks[cursor++] = rightAngle
        ticks[cursor++] = length
        ticks[cursor++] = peak
        ticks[cursor++] = leftAngle
        ticks[cursor++] = length
        ticks[cursor++] = peak
      }
    }

    const rotation = (style.backgroundRotation * Math.PI) / 180
    const rotationCos = Math.abs(Math.cos(rotation))
    const rotationSin = Math.abs(Math.sin(rotation))
    const artworkAspect = this.artworkAspect
    // Cover scale for the rotated image, so no empty corners are exposed.
    const requiredScale = Math.max(
      (frameAspect * rotationCos + rotationSin) / artworkAspect,
      frameAspect * rotationSin + rotationCos
    )
    const imageScale: [number, number] = [
      1 / (requiredScale * artworkAspect),
      1 / requiredScale
    ]
    const discCrop: [number, number] =
      this.artworkAspect > 1 ? [1 / this.artworkAspect, 1] : [1, this.artworkAspect]

    const zoom = style.zoom * (1 + 0.045 * progress)
    const driftX = Math.sin(input.time * 0.09) * 0.006
    const driftY = Math.cos(input.time * 0.07) * 0.005
    const discAngle = (input.time * style.discSpin * Math.PI) / 180 + Math.sin(input.time * 0.3) * 0.004

    // ---- scene pass ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.targets.scene.framebuffer)
    gl.viewport(0, 0, width, height)
    gl.disable(gl.BLEND)
    gl.clearColor(0.012, 0.012, 0.016, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)

    const background = this.programs.background
    gl.useProgram(background.program)
    gl.bindVertexArray(this.vaos.background)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    gl.uniform1i(this.uniform(background, 'uArtwork'), 0)
    gl.uniform1f(this.uniform(background, 'uHasArtwork'), this.texture ? 1 : 0)
    gl.uniform2f(this.uniform(background, 'uResolution'), width, height)
    gl.uniform2f(this.uniform(background, 'uImageScale'), imageScale[0], imageScale[1])
    gl.uniform1f(this.uniform(background, 'uRotation'), rotation)
    gl.uniform2f(this.uniform(background, 'uTexel'), 1 / this.artworkWidth, 1 / this.artworkHeight)
    gl.uniform1f(this.uniform(background, 'uAspect'), frameAspect)
    gl.uniform1f(this.uniform(background, 'uZoom'), zoom)
    gl.uniform2f(this.uniform(background, 'uDrift'), driftX, driftY)
    gl.uniform1f(this.uniform(background, 'uDim'), style.dim)
    gl.uniform1f(this.uniform(background, 'uGrain'), style.grain)
    gl.uniform1f(this.uniform(background, 'uVignette'), style.vignette * 0.3)
    gl.uniform1f(this.uniform(background, 'uBlurLod'), style.blur * 6)
    gl.uniform1f(this.uniform(background, 'uTime'), input.time)
    gl.uniform2f(this.uniform(background, 'uCenterUv'), centreX / width, 1 - centreY / height)
    gl.uniform3f(this.uniform(background, 'uTint'), accent[0], accent[1], accent[2])
    gl.uniform1f(this.uniform(background, 'uBass'), bass)
    gl.uniform3f(this.uniform(background, 'uBaseTop'), 0.07, 0.07, 0.085)
    gl.uniform3f(this.uniform(background, 'uBaseBottom'), 0.02, 0.02, 0.028)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    gl.bindVertexArray(null)

    if (this.texture) {
      const disc = this.programs.disc
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
      gl.useProgram(disc.program)
      gl.bindVertexArray(this.vaos.disc)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, this.texture)
      gl.uniform1i(this.uniform(disc, 'uArtwork'), 0)
      gl.uniform1f(this.uniform(disc, 'uHasArtwork'), 1)
      gl.uniform2f(this.uniform(disc, 'uResolution'), width, height)
      gl.uniform2f(this.uniform(disc, 'uCenter'), centreX, centreY)
      gl.uniform1f(this.uniform(disc, 'uRadius'), discRadius)
      gl.uniform1f(this.uniform(disc, 'uScale'), 1.12)
      gl.uniform1f(this.uniform(disc, 'uAngle'), discAngle)
      gl.uniform2f(this.uniform(disc, 'uCrop'), discCrop[0], discCrop[1])
      gl.uniform1f(this.uniform(disc, 'uBrightness'), 1.05)
      gl.uniform1f(this.uniform(disc, 'uGroove'), 0.35)
      gl.uniform3f(this.uniform(disc, 'uAccent'), accent[0], accent[1], accent[2])
      gl.uniform1f(this.uniform(disc, 'uRim'), 0.55 + pulse * 0.35)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      gl.bindVertexArray(null)
    }

    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)

    if (style.smoothRing) {
      const ring = this.programs.smoothRing
      gl.useProgram(ring.program)
      gl.bindVertexArray(this.vaos.smoothRing)
      gl.uniform2f(this.uniform(ring, 'uResolution'), width, height)
      gl.uniform2f(this.uniform(ring, 'uCenter'), centreX, centreY)
      gl.uniform1f(this.uniform(ring, 'uRadius'), ringRadius)
      gl.uniform1f(this.uniform(ring, 'uMaxLength'), maxLength)
      gl.uniform1f(this.uniform(ring, 'uBass'), bass)
      gl.uniform1f(this.uniform(ring, 'uCount'), count)
      gl.uniform1f(this.uniform(ring, 'uIntensity'), style.glow * (0.85 + pulse * 0.3))
      gl.uniform3f(this.uniform(ring, 'uColorLow'), accent[0], accent[1], accent[2])
      gl.uniform3f(this.uniform(ring, 'uColorHigh'), accentAlt[0], accentAlt[1], accentAlt[2])
      gl.uniform1fv(this.uniform(ring, 'uBands'), this.smoothBands)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      gl.bindVertexArray(null)
    } else {
      const ring = this.programs.ring
      gl.useProgram(ring.program)
      gl.bindVertexArray(this.vaos.ring)
      gl.bindBuffer(gl.ARRAY_BUFFER, this.tickBuffer)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.tickData.subarray(0, count * 6))
      gl.uniform2f(this.uniform(ring, 'uResolution'), width, height)
      gl.uniform2f(this.uniform(ring, 'uCenter'), centreX, centreY)
      gl.uniform1f(this.uniform(ring, 'uRadius'), ringRadius)
      gl.uniform1f(this.uniform(ring, 'uMaxLength'), maxLength)
      gl.uniform1f(
        this.uniform(ring, 'uBarWidth'),
        Math.min(unit * 0.0092, ((2 * Math.PI * ringRadius) / Math.max(count * 2, 1)) * 0.6)
      )
      gl.uniform1f(this.uniform(ring, 'uBass'), bass)
      gl.uniform1f(this.uniform(ring, 'uPeakWidth'), unit * 0.0038)
      gl.uniform1f(this.uniform(ring, 'uIntensity'), style.glow * (0.85 + pulse * 0.3))
      gl.uniform3f(this.uniform(ring, 'uColorLow'), accent[0], accent[1], accent[2])
      gl.uniform3f(this.uniform(ring, 'uColorHigh'), accentAlt[0], accentAlt[1], accentAlt[2])
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count * 2)
      gl.bindVertexArray(null)
    }

    if (style.particles > 0.01) {
      const particle = this.programs.particle
      gl.blendFunc(gl.ONE, gl.ONE)
      gl.useProgram(particle.program)
      gl.bindVertexArray(this.vaos.particle)
      gl.uniform2f(this.uniform(particle, 'uResolution'), width, height)
      gl.uniform2f(this.uniform(particle, 'uCenter'), centreX, centreY)
      gl.uniform1f(this.uniform(particle, 'uUnit'), unit)
      gl.uniform1f(this.uniform(particle, 'uRadius'), ringRadius)
      gl.uniform1f(this.uniform(particle, 'uTime'), input.time)
      gl.uniform1f(this.uniform(particle, 'uPulse'), pulse)
      gl.uniform1f(this.uniform(particle, 'uIntensity'), style.particles)
      gl.uniform3f(this.uniform(particle, 'uColorA'), accent[0], accent[1], accent[2])
      gl.uniform3f(this.uniform(particle, 'uColorB'), accentAlt[0], accentAlt[1], accentAlt[2])
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, PARTICLE_COUNT)
      gl.bindVertexArray(null)
    }
    gl.disable(gl.BLEND)

    // ---- bloom ----
    this.brightPass()
    this.blurPass(this.targets.halfA.texture, this.targets.halfB, 1, 0, 1)
    this.blurPass(this.targets.halfB.texture, this.targets.halfA, 0, 1, 1)
    this.downsamplePass()
    this.blurPass(this.targets.quarterA.texture, this.targets.quarterB, 1, 0, 1.4)
    this.blurPass(this.targets.quarterB.texture, this.targets.quarterA, 0, 1, 1.4)

    // ---- composite ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, width, height)
    gl.disable(gl.BLEND)
    const composite = this.programs.composite
    gl.useProgram(composite.program)
    gl.bindVertexArray(this.vaos.composite)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.targets.scene.texture)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.targets.halfA.texture)
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, this.targets.quarterA.texture)
    gl.uniform1i(this.uniform(composite, 'uScene'), 0)
    gl.uniform1i(this.uniform(composite, 'uBloomHalf'), 1)
    gl.uniform1i(this.uniform(composite, 'uBloomQuarter'), 2)
    gl.uniform1f(this.uniform(composite, 'uBloom'), style.bloom)
    gl.uniform1f(this.uniform(composite, 'uAberration'), style.aberration)
    gl.uniform1f(this.uniform(composite, 'uVignette'), style.vignette)
    gl.uniform1f(this.uniform(composite, 'uGrain'), style.grain)
    gl.uniform1f(this.uniform(composite, 'uAspect'), frameAspect)
    gl.uniform2f(this.uniform(composite, 'uResolution'), width, height)
    gl.uniform1f(this.uniform(composite, 'uTime'), input.time)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    gl.bindVertexArray(null)

    // Release the bloom units so the next frame cannot see a feedback loop.
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, null)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, null)
    gl.activeTexture(gl.TEXTURE0)

    // ---- overlay, after post so type stays crisp ----
    this.ensureWaveform(accent)
    const context = this.context
    context.setTransform(1, 0, 0, 1, 0, 0)
    context.globalAlpha = 1
    context.globalCompositeOperation = 'source-over'
    context.drawImage(this.glCanvas as CanvasImageSource, 0, 0, width, height)

    const overlayOpacity = Math.min(1, 0.45 + smoothstep(0, 0.7, input.time))
    const textOpacity = segment
      ? Math.min(
          smoothstep(segment.start, segment.start + 0.35, input.time),
          1 - smoothstep(segment.end - 0.35, segment.end, input.time)
        )
      : 0

    drawOverlay(context, {
      width,
      height,
      title: style.showTitle ? (segment?.track.title ?? '') : '',
      artist: style.showArtist ? (segment?.track.artist ?? '') : '',
      position: style.textPosition,
      opacity: overlayOpacity,
      textOpacity,
      scale: style.textScale,
      progress,
      elapsed: input.time,
      duration: input.duration,
      accent,
      waveform: this.waveform,
      showWaveform: style.showWaveform,
      showTimeline: style.showTimeline,
      markers: this.timeline?.markers ?? []
    })

    if (input.logo) {
      drawLogo(context, {
        width,
        height,
        logo: input.logo,
        position: style.logoPosition,
        scale: style.logoScale,
        opacity: overlayOpacity,
        textOverlay: style.textPosition !== 'none'
      })
    }
  }

  private brightPass(): void {
    const gl = this.gl
    const program = this.programs.bright
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.targets.halfA.framebuffer)
    gl.viewport(0, 0, this.targets.halfA.width, this.targets.halfA.height)
    gl.useProgram(program.program)
    gl.bindVertexArray(this.vaos.bright)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.targets.scene.texture)
    gl.uniform1i(this.uniform(program, 'uScene'), 0)
    gl.uniform1f(this.uniform(program, 'uThreshold'), 0.58)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    gl.bindVertexArray(null)
  }

  private blurPass(
    source: WebGLTexture,
    target: RenderTarget,
    dx: number,
    dy: number,
    spread: number
  ): void {
    const gl = this.gl
    const program = this.programs.blur
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer)
    gl.viewport(0, 0, target.width, target.height)
    gl.useProgram(program.program)
    gl.bindVertexArray(this.vaos.blur)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, source)
    gl.uniform1i(this.uniform(program, 'uSource'), 0)
    gl.uniform2f(
      this.uniform(program, 'uStep'),
      (dx * spread) / target.width,
      (dy * spread) / target.height
    )
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    gl.bindVertexArray(null)
  }

  private downsamplePass(): void {
    const gl = this.gl
    const program = this.programs.downsample
    const source = this.targets.halfA
    const target = this.targets.quarterA
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer)
    gl.viewport(0, 0, target.width, target.height)
    gl.useProgram(program.program)
    gl.bindVertexArray(this.vaos.downsample)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, source.texture)
    gl.uniform1i(this.uniform(program, 'uSource'), 0)
    gl.uniform2f(this.uniform(program, 'uTexel'), 1 / source.width, 1 / source.height)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    gl.bindVertexArray(null)
  }

  dispose(): void {
    const gl = this.gl
    if (this.texture) gl.deleteTexture(this.texture)
    gl.deleteBuffer(this.screenBuffer)
    gl.deleteBuffer(this.unitBuffer)
    gl.deleteBuffer(this.tickBuffer)
    for (const vao of Object.values(this.vaos)) gl.deleteVertexArray(vao)
    for (const program of Object.values(this.programs)) gl.deleteProgram(program.program)
    for (const target of Object.values(this.targets)) releaseTarget(gl, target)
    this.texture = null
    this.waveform = null
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
