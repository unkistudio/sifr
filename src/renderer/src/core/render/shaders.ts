/** Fullscreen triangle strip, shared by the background and every post pass. */
export const SCREEN_VERTEX = /* glsl */ `#version 300 es
in vec2 aPos;
out vec2 vUv;

void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`

export const BACKGROUND_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uArtwork;
uniform float uHasArtwork;
uniform vec2 uResolution;
uniform vec2 uImageScale;
uniform vec2 uTexel;
uniform float uAspect;
uniform float uZoom;
uniform float uRotation;
uniform vec2 uDrift;
uniform float uDim;
uniform float uGrain;
uniform float uVignette;
uniform float uBlurLod;
uniform float uTime;
uniform vec2 uCenterUv;
uniform vec3 uTint;
uniform float uBass;
uniform vec3 uBaseTop;
uniform vec3 uBaseBottom;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

void main() {
  vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
  float rotationCos = cos(uRotation);
  float rotationSin = sin(uRotation);
  vec2 rotated = vec2(
    p.x * rotationCos + p.y * rotationSin,
    -p.x * rotationSin + p.y * rotationCos
  );
  vec2 centred = rotated * uImageScale / uZoom + 0.5;
  // ImageBitmap uploads are top-down; flip the sample so the backdrop is upright.
  centred.y = 1.0 - centred.y;
  centred += uDrift;
  vec3 color = mix(uBaseBottom, uBaseTop, vUv.y);

  if (uHasArtwork > 0.5) {
    if (uBlurLod < 0.05) {
      color = textureLod(uArtwork, centred, 0.0).rgb;
    } else {
      vec2 offset = uTexel * (1.0 + uBlurLod * 1.6);
      vec3 sum = textureLod(uArtwork, centred, uBlurLod).rgb * 2.0;
      sum += textureLod(uArtwork, centred + vec2(offset.x, offset.y), uBlurLod).rgb;
      sum += textureLod(uArtwork, centred + vec2(-offset.x, offset.y), uBlurLod).rgb;
      sum += textureLod(uArtwork, centred + vec2(offset.x, -offset.y), uBlurLod).rgb;
      sum += textureLod(uArtwork, centred + vec2(-offset.x, -offset.y), uBlurLod).rgb;
      color = sum / 6.0;
    }
  }

  color *= 1.0 - uDim;

  // Colour spill: a soft wash of the accent behind the ring and into the corners.
  vec2 toCentre = (vUv - uCenterUv) * vec2(uAspect, 1.0);
  color += uTint * exp(-dot(toCentre, toCentre) / 0.075) * (0.022 + 0.05 * uBass);

  vec2 edge = abs(vUv - 0.5) * 2.0;
  float corner = pow(max(edge.x, edge.y), 3.0);
  color += uTint * corner * 0.035;

  vec2 vignetteUv = (vUv - 0.5) * vec2(uAspect, 1.0);
  float vignette = smoothstep(1.15, 0.2, length(vignetteUv));
  color *= mix(1.0 - uVignette, 1.0, vignette);

  float noise = hash(floor(vUv * uResolution * 0.8) + uTime * 53.0);
  color += (noise - 0.5) * uGrain;

  fragColor = vec4(max(color, 0.0), 1.0);
}
`

export const DISC_VERTEX = /* glsl */ `#version 300 es
in vec2 aQuad;

uniform vec2 uResolution;
uniform vec2 uCenter;
uniform float uRadius;
uniform float uScale;

out vec2 vUv;

void main() {
  vUv = aQuad;
  vec2 point = uCenter + (aQuad - 0.5) * 2.0 * uRadius * uScale;
  vec2 clip = point / uResolution * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}
`

export const DISC_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uArtwork;
uniform float uHasArtwork;
uniform float uAngle;
uniform vec2 uCrop;
uniform float uScale;
uniform float uBrightness;
uniform float uGroove;
uniform vec3 uAccent;
uniform float uRim;

void main() {
  vec2 p = (vUv - 0.5) * 2.0 * uScale;
  float radius = length(p);
  if (radius > uScale) discard;

  float cosine = cos(uAngle);
  float sine = sin(uAngle);
  vec2 rotated = vec2(p.x * cosine - p.y * sine, p.x * sine + p.y * cosine);

  vec2 uv = (rotated * 0.5) * uCrop + 0.5;
  vec3 color = vec3(0.055, 0.055, 0.065);
  if (uHasArtwork > 0.5) color = texture(uArtwork, clamp(uv, 0.0, 1.0)).rgb;

  color *= 1.0 - uGroove * 0.18 * (0.5 + 0.5 * sin(radius * 190.0));
  color *= mix(0.66, 1.0, smoothstep(1.0, 0.28, radius));

  float disc = smoothstep(1.0, 0.972, radius);
  if (disc <= 0.002) discard;

  vec3 lit = color * uBrightness;
  float rim = smoothstep(0.88, 1.0, radius);
  lit += uAccent * rim * uRim * 2.3;

  fragColor = vec4(lit, disc);
}
`

export const RING_VERTEX = /* glsl */ `#version 300 es
in vec2 aQuad;
in vec3 aTick;

uniform vec2 uResolution;
uniform vec2 uCenter;
uniform float uRadius;
uniform float uMaxLength;
uniform float uBarWidth;
uniform float uBass;

out float vLength;
out float vPeak;
out float vAcross;
out float vRadius;
out float vInner;

void main() {
  vec2 dir = vec2(cos(aTick.x), sin(aTick.x));
  vec2 perp = vec2(-dir.y, dir.x);

  float inner = uRadius * (1.0 + 0.14 * uBass);
  float outer = inner + max(aTick.y, aTick.z) * uMaxLength + 4.0;

  float radius = mix(inner, outer, aQuad.y);
  float halfWidth = uBarWidth * (0.5 + 0.55 * aQuad.y);
  vec2 point = uCenter + dir * radius + perp * (aQuad.x - 0.5) * 2.0 * halfWidth;

  vLength = aTick.y;
  vPeak = aTick.z;
  vAcross = (aQuad.x - 0.5) * 2.0;
  vRadius = radius;
  vInner = inner;

  vec2 clip = point / uResolution * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}
`

export const RING_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;

in float vLength;
in float vPeak;
in float vAcross;
in float vRadius;
in float vInner;

uniform float uMaxLength;
uniform float uPeakWidth;
uniform vec3 uColorLow;
uniform vec3 uColorHigh;
uniform float uIntensity;

out vec4 fragColor;

void main() {
  float barEnd = vInner + vLength * uMaxLength;
  float bar = 1.0 - smoothstep(barEnd - 3.0, barEnd, vRadius);
  bar *= 1.0 - smoothstep(0.64, 1.0, abs(vAcross));

  float peakCenter = vInner + vPeak * uMaxLength;
  float peak = 1.0 - smoothstep(uPeakWidth * 0.5, uPeakWidth * 0.5 + 1.5, abs(vRadius - peakCenter));
  peak *= 1.0 - smoothstep(0.4, 0.95, abs(vAcross));
  peak *= smoothstep(0.015, 0.08, vPeak);

  float alpha = max(bar, peak * 0.95);
  if (alpha < 0.004) discard;

  float along = clamp((vRadius - vInner) / max(uMaxLength, 1.0), 0.0, 1.0);
  vec3 color = mix(vec3(1.25), uColorLow * 1.35, smoothstep(0.0, 0.4, along));
  color = mix(color, uColorHigh * 1.4, smoothstep(0.4, 1.0, along));
  color = mix(color, vec3(1.9), peak * 0.55);
  color *= uIntensity;

  fragColor = vec4(color * alpha, alpha);
}
`

export const SMOOTH_RING_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform vec2 uCenter;
uniform float uRadius;
uniform float uMaxLength;
uniform float uBass;
uniform float uCount;
uniform float uIntensity;
uniform vec3 uColorLow;
uniform vec3 uColorHigh;
uniform float uBands[128];

const float PI = 3.14159265359;

void main() {
  vec2 p = vec2(vUv.x, 1.0 - vUv.y) * uResolution - uCenter;
  float radius = length(p);
  float inner = uRadius * (1.0 + 0.14 * uBass);
  float aa = max(fwidth(radius) * 1.25, 0.75);

  if (radius < inner - aa || radius > inner + uMaxLength * 1.3 + aa) discard;

  // Mirrored halves: bass at the bottom, highs at the top, same as the bars.
  float angle = atan(p.y, p.x);
  float t;
  if (p.x >= 0.0) {
    t = (PI * 0.5 - angle) / PI;
  } else {
    t = angle > 0.0 ? (angle - PI * 0.5) / PI : (angle + PI * 1.5) / PI;
  }
  t = clamp(t, 0.0, 1.0);

  float position = t * max(uCount - 1.0, 1.0);
  float low = floor(position);
  float high = min(low + 1.0, uCount - 1.0);
  float blend = position - low;
  blend = blend * blend * (3.0 - 2.0 * blend);
  float band = mix(uBands[int(low)], uBands[int(high)], blend);

  // Fade out at rest instead of leaving a hard circle.
  float presence = smoothstep(0.005, 0.035, band);
  float barEnd = inner + band * uMaxLength;
  float innerEdge = smoothstep(inner - aa, inner + aa, radius);
  float outerEdge = 1.0 - smoothstep(barEnd - aa, barEnd + aa, radius);
  float fill = innerEdge * outerEdge * presence;

  float rim = 1.0 - smoothstep(0.0, aa * 2.2, abs(radius - barEnd));
  rim *= presence * innerEdge;

  float along = clamp((radius - inner) / max(uMaxLength, 1.0), 0.0, 1.0);
  float body = fill * mix(0.55, 0.9, smoothstep(0.0, 0.22, along));
  float alpha = max(body, rim);
  if (alpha < 0.004) discard;

  vec3 color = mix(vec3(1.15), uColorLow * 1.35, smoothstep(0.0, 0.4, along));
  color = mix(color, uColorHigh * 1.4, smoothstep(0.4, 1.0, along));
  color *= uIntensity;
  color = mix(color, vec3(1.9), rim * 0.7);

  fragColor = vec4(color * alpha, alpha);
}
`

export const PARTICLE_VERTEX = /* glsl */ `#version 300 es
in vec2 aQuad;
in vec3 aSeed;

uniform vec2 uResolution;
uniform vec2 uCenter;
uniform float uUnit;
uniform float uRadius;
uniform float uTime;
uniform float uPulse;
uniform float uIntensity;
uniform vec3 uColorA;
uniform vec3 uColorB;

out vec2 vLocal;
out float vAlpha;
out vec3 vColor;

void main() {
  float angle = aSeed.x * 6.2831853 + uTime * 0.045 + aSeed.y * 0.7;
  float speed = 0.016 + aSeed.y * 0.05;
  float life = fract(aSeed.z + uTime * speed);
  float radius = mix(uRadius * 1.15, uUnit * 0.62, life);
  float size = uUnit * (0.0018 + aSeed.y * 0.0026) * (1.0 + uPulse * 1.5);

  vec2 dir = vec2(cos(angle), sin(angle));
  vec2 point = uCenter + dir * radius + (aQuad - 0.5) * 2.0 * size;

  vLocal = (aQuad - 0.5) * 2.0;
  vAlpha = (1.0 - life) * (1.0 - life) * (0.16 + uPulse * 0.55) * uIntensity;
  vColor = mix(uColorB, vec3(1.0), aSeed.y * 0.65);

  vec2 clip = point / uResolution * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}
`

export const PARTICLE_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;

in vec2 vLocal;
in float vAlpha;
in vec3 vColor;

out vec4 fragColor;

void main() {
  float falloff = smoothstep(1.0, 0.0, length(vLocal));
  float alpha = falloff * vAlpha;
  if (alpha < 0.003) discard;
  fragColor = vec4(vColor * alpha, 1.0);
}
`

export const BRIGHT_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uScene;
uniform float uThreshold;

void main() {
  vec3 color = texture(uScene, vUv).rgb;
  float luminance = max(max(color.r, color.g), color.b);
  float ramp = smoothstep(uThreshold * 0.8, uThreshold * 1.35, luminance);
  float contribution = max(luminance - uThreshold, 0.0) / max(luminance, 1e-4);
  fragColor = vec4(color * contribution * ramp, 1.0);
}
`

export const BLUR_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSource;
uniform vec2 uStep;

void main() {
  vec3 color = texture(uSource, vUv).rgb * 0.2270270;
  color += texture(uSource, vUv + uStep * 1.3846154).rgb * 0.3162162;
  color += texture(uSource, vUv - uStep * 1.3846154).rgb * 0.3162162;
  color += texture(uSource, vUv + uStep * 3.2307692).rgb * 0.0702703;
  color += texture(uSource, vUv - uStep * 3.2307692).rgb * 0.0702703;
  fragColor = vec4(color, 1.0);
}
`

export const DOWNSAMPLE_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSource;
uniform vec2 uTexel;

void main() {
  vec3 color = texture(uSource, vUv + vec2(-uTexel.x, -uTexel.y)).rgb;
  color += texture(uSource, vUv + vec2(uTexel.x, -uTexel.y)).rgb;
  color += texture(uSource, vUv + vec2(-uTexel.x, uTexel.y)).rgb;
  color += texture(uSource, vUv + vec2(uTexel.x, uTexel.y)).rgb;
  fragColor = vec4(color * 0.25, 1.0);
}
`

export const COMPOSITE_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uScene;
uniform sampler2D uBloomHalf;
uniform sampler2D uBloomQuarter;
uniform float uBloom;
uniform float uAberration;
uniform float uVignette;
uniform float uGrain;
uniform float uAspect;
uniform vec2 uResolution;
uniform float uTime;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

/** Only rolls off values above 1.0, so the graded image keeps its contrast. */
vec3 rollOff(vec3 color) {
  vec3 low = min(color, vec3(1.0));
  vec3 high = max(color - 1.0, vec3(0.0));
  return low + high / (1.0 + high);
}

void main() {
  vec2 dir = vUv - 0.5;
  float distance2 = dot(dir, dir);
  float shift = 0.0026 * uAberration * distance2;

  vec3 scene;
  scene.r = texture(uScene, vUv + dir * shift).r;
  scene.g = texture(uScene, vUv).g;
  scene.b = texture(uScene, vUv - dir * shift).b;

  vec3 bloom = texture(uBloomHalf, vUv).rgb * 0.58 + texture(uBloomQuarter, vUv).rgb * 0.42;
  vec3 color = rollOff(scene + bloom * uBloom);

  float vignette = smoothstep(1.45, 0.3, length(dir * vec2(uAspect, 1.0)));
  color *= mix(1.0 - uVignette, 1.0, vignette);

  float noise = hash(floor(vUv * uResolution * 0.8) + uTime * 41.0);
  color += (noise - 0.5) * uGrain;

  fragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`
