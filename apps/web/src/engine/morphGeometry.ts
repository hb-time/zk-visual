import * as THREE from 'three'

export type ShapeKey = 'orb' | 'crystal' | 'star' | 'hypercube'

export type MorphWeights = {
  orb: number
  crystal: number
  star: number
  hypercube: number
}

export function weightsForShape(shape: ShapeKey): MorphWeights {
  return {
    orb: shape === 'orb' ? 1 : 0,
    crystal: shape === 'crystal' ? 1 : 0,
    star: shape === 'star' ? 1 : 0,
    hypercube: shape === 'hypercube' ? 1 : 0,
  }
}

function projectToCrystal(v: THREE.Vector3): THREE.Vector3 {
  const l1 = Math.abs(v.x) + Math.abs(v.y) + Math.abs(v.z) + 1e-5
  return new THREE.Vector3((v.x / l1) * 1.28, (v.y / l1) * 1.62, (v.z / l1) * 1.28)
}

function projectToStar(v: THREE.Vector3): THREE.Vector3 {
  const ax = Math.abs(v.x)
  const ay = Math.abs(v.y)
  const az = Math.abs(v.z)
  const axialSpike = Math.pow(Math.max(ax, ay, az), 3.0)
  const diagSpike = Math.pow(Math.abs(v.x * v.y * v.z) * 5.2, 0.75)
  const r = 0.72 + axialSpike * 0.88 + diagSpike * 0.42
  return v.clone().multiplyScalar(r)
}

function projectToHypercube(v: THREE.Vector3): THREE.Vector3 {
  const p = 5.0
  const lp = Math.pow(
    Math.pow(Math.abs(v.x), p) + Math.pow(Math.abs(v.y), p) + Math.pow(Math.abs(v.z), p),
    1 / p,
  )
  return v.clone().multiplyScalar(1.04 / (lp + 1e-5))
}

function computeAttributeNormals(
  positions: Float32Array,
  index: THREE.BufferAttribute | null,
): Float32Array {
  const temp = new THREE.BufferGeometry()
  temp.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  if (index) {
    temp.setIndex(index)
  }
  temp.computeVertexNormals()
  const norm = temp.getAttribute('normal') as THREE.BufferAttribute
  const copy = new Float32Array(norm.array.length)
  copy.set(norm.array as Float32Array)
  temp.dispose()
  return copy
}

let sharedGeometry: THREE.BufferGeometry | null = null

/**
 * Creates (and caches) a unified topology BufferGeometry with 4 smooth
 * GPU-morphable shapes: Orb, Crystal, Star, and Hypercube.
 */
export function getSharedMorphGeometry(): THREE.BufferGeometry {
  if (sharedGeometry) return sharedGeometry

  // Non-indexed icosahedron gives crisp crystalline facets when morphed while keeping Orb smooth
  const base = new THREE.IcosahedronGeometry(1, 3)
  const posAttr = base.getAttribute('position') as THREE.BufferAttribute
  const count = posAttr.count

  const crystalPos = new Float32Array(count * 3)
  const starPos = new Float32Array(count * 3)
  const cubePos = new Float32Array(count * 3)

  const v = new THREE.Vector3()
  for (let i = 0; i < count; i++) {
    v.fromBufferAttribute(posAttr, i).normalize()
    // Ensure base orb is exact unit sphere
    posAttr.setXYZ(i, v.x, v.y, v.z)

    const c = projectToCrystal(v)
    crystalPos[i * 3] = c.x
    crystalPos[i * 3 + 1] = c.y
    crystalPos[i * 3 + 2] = c.z

    const s = projectToStar(v)
    starPos[i * 3] = s.x
    starPos[i * 3 + 1] = s.y
    starPos[i * 3 + 2] = s.z

    const b = projectToHypercube(v)
    cubePos[i * 3] = b.x
    cubePos[i * 3 + 1] = b.y
    cubePos[i * 3 + 2] = b.z
  }

  base.computeVertexNormals()
  const idx = base.getIndex()

  base.setAttribute('aCrystalPos', new THREE.BufferAttribute(crystalPos, 3))
  base.setAttribute(
    'aCrystalNorm',
    new THREE.BufferAttribute(computeAttributeNormals(crystalPos, idx), 3),
  )

  base.setAttribute('aStarPos', new THREE.BufferAttribute(starPos, 3))
  base.setAttribute(
    'aStarNorm',
    new THREE.BufferAttribute(computeAttributeNormals(starPos, idx), 3),
  )

  base.setAttribute('aCubePos', new THREE.BufferAttribute(cubePos, 3))
  base.setAttribute(
    'aCubeNorm',
    new THREE.BufferAttribute(computeAttributeNormals(cubePos, idx), 3),
  )

  sharedGeometry = base
  return sharedGeometry
}

const VERTEX_SHADER = /* glsl */ `
  attribute vec3 aCrystalPos;
  attribute vec3 aCrystalNorm;
  attribute vec3 aStarPos;
  attribute vec3 aStarNorm;
  attribute vec3 aCubePos;
  attribute vec3 aCubeNorm;

  uniform vec4 uWeights;
  uniform float uTime;
  uniform float uHighlight;
  uniform float uPulseBoost;
  uniform float uSeed;

  varying vec3 vNormalWorld;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;

  void main() {
    vec4 w = max(uWeights, vec4(0.0));
    float sumW = w.x + w.y + w.z + w.w + 1e-5;
    w /= sumW;

    vec3 morphedPos =
      position * w.x +
      aCrystalPos * w.y +
      aStarPos * w.z +
      aCubePos * w.w;

    vec3 morphedNorm = normalize(
      normal * w.x +
      aCrystalNorm * w.y +
      aStarNorm * w.z +
      aCubeNorm * w.w
    );

    // Subtle harmonic energy ripple when highlighted or morphing
    float ripple = sin(morphedPos.y * 5.0 + uTime * 3.2 + uSeed) * 0.032 * (0.28 + uHighlight * 0.72 + uPulseBoost);
    morphedPos += morphedNorm * ripple;

    vLocalPos = morphedPos;
    vec4 worldPos = modelMatrix * vec4(morphedPos, 1.0);
    vNormalWorld = normalize(mat3(modelMatrix) * morphedNorm);
    vViewDir = normalize(cameraPosition - worldPos.xyz);

    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`

const FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uBaseColor;
  uniform vec3 uRimColor;
  uniform float uTime;
  uniform float uHighlight;
  uniform float uPulseBoost;
  uniform float uOpacity;
  uniform float uSeed;

  varying vec3 vNormalWorld;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(vViewDir);
    vec3 L1 = normalize(vec3(0.65, 0.85, 0.55));
    vec3 L2 = normalize(vec3(-0.7, -0.35, -0.5));

    float diff1 = max(dot(N, L1), 0.0);
    float diff2 = max(dot(N, L2), 0.0) * 0.35;
    vec3 H = normalize(L1 + V);
    float spec = pow(max(dot(N, H), 0.0), 28.0);

    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.25);

    // Subtle sci-fi holographic contour band traveling vertically
    float scan = smoothstep(0.75, 1.0, sin(vLocalPos.y * 8.5 - uTime * 2.6 + uSeed) * 0.5 + 0.5);

    vec3 core = uBaseColor * (0.28 + diff1 * 0.62 + diff2 * 0.85);
    vec3 rim = uRimColor * fresnel * (0.92 + uHighlight * 0.55 + uPulseBoost * 0.9);
    vec3 energyBand = uRimColor * scan * (0.12 + uHighlight * 0.2 + uPulseBoost * 0.35);
    vec3 specular = mix(uRimColor, vec3(1.0), 0.55) * spec * (0.48 + uHighlight * 0.35);

    vec3 color = core + rim + energyBand + specular;
    color *= (0.94 + uHighlight * 0.22 + uPulseBoost * 0.38);

    float alpha = clamp(uOpacity * (0.86 + fresnel * 0.14), 0.0, 1.0);
    gl_FragColor = vec4(color, alpha);
  }
`

export function createMorphMaterial(
  baseColor: THREE.ColorRepresentation,
  rimColor: THREE.ColorRepresentation,
  seed: number,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    transparent: true,
    depthWrite: true,
    uniforms: {
      uWeights: { value: new THREE.Vector4(1, 0, 0, 0) },
      uBaseColor: { value: new THREE.Color(baseColor) },
      uRimColor: { value: new THREE.Color(rimColor) },
      uTime: { value: 0 },
      uHighlight: { value: 0 },
      uPulseBoost: { value: 0 },
      uOpacity: { value: 1 },
      uSeed: { value: seed },
    },
  })
}
