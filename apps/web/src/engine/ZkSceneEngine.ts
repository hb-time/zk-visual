import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { animate } from 'motion'

import type { GraphEdge, GraphNode, MorphShape, ViewMode } from '@/types/graph'
import type { LayoutResult, NodeLayoutTarget } from './layout'
import {
  createMorphMaterial,
  getSharedMorphGeometry,
  weightsForShape,
  type ShapeKey,
} from './morphGeometry'

type AnimationHandle = ReturnType<typeof animate>

interface NodeVisual {
  id: string
  node: GraphNode
  group: THREE.Group
  mesh: THREE.Mesh
  material: THREE.ShaderMaterial
  auraRing: THREE.Mesh
  auraMaterial: THREE.MeshBasicMaterial

  // Motion-animated numeric states
  posState: { x: number; y: number; z: number }
  scaleState: { s: number }
  morphState: { orb: number; crystal: number; star: number; hypercube: number }
  fxState: { opacity: number; highlight: number; pulse: number }

  // Active Motion animation handles so transitions smoothly interrupt & blend
  posAnim?: AnimationHandle
  scaleAnim?: AnimationHandle
  morphAnim?: AnimationHandle
  fxAnim?: AnimationHandle

  // Metadata from latest layout
  baseScale: number
  visible: boolean
  hop?: number
  expanded?: boolean
  expandableCount?: number
  totalNeighbors?: number
  manualOffset: THREE.Vector3
  seed: number
  rotSpeed: number
  currentShape: ShapeKey
}

interface EdgeVisual {
  edge: GraphEdge
  line: THREE.Line
  geometry: THREE.BufferGeometry
  material: THREE.LineBasicMaterial
  curvePoints: THREE.Vector3[]
  speed: number
  phase: number
}

interface ExpandBadgeHitbox {
  nodeId: string
  x: number
  y: number
  w: number
  h: number
}

export interface EngineCallbacks {
  onSelectNode: (node: GraphNode | null) => void
  onHoverNode: (node: GraphNode | null) => void
  onDoubleClickNode: (node: GraphNode) => void
  onExpandBadgeClick: (nodeId: string) => void
  onLinkPairSelected: (sourceId: string, targetId: string) => void
}

const FOLDER_PALETTE: Array<[number, number]> = [
  [0x0ea5e9, 0x38e8ff], // cyan
  [0x8b5cf6, 0xc084fc], // violet
  [0x10b981, 0x34d399], // emerald
  [0xf59e0b, 0xfde68a], // amber
  [0xec4899, 0xf9a8d4], // rose
  [0x6366f1, 0x93c5fd], // indigo
]

function hashString(str: string): number {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

function colorsForNode(node: GraphNode, mode: ViewMode, hop?: number): [number, number] {
  if (mode === 'relation') {
    if (hop === 0) return [0xf59e0b, 0xfef08a] // radiant solar gold center
    if (hop === 1) return [0x06b6d4, 0x67e8f9] // crisp cyan direct relations
    if (hop === 2) return [0x8b5cf6, 0xd8b4fe] // luminous violet secondary relations
    return [0x10b981, 0x6ee7b7] // emerald deep hops
  }

  if (node.kind === 'root') {
    return [0xf59e0b, 0xfde68a]
  }
  const topSegment = node.path.split('/')[0] || node.title
  const idx = hashString(topSegment) % FOLDER_PALETTE.length
  const [base, rim] = FOLDER_PALETTE[idx]
  if (node.kind === 'directory') {
    return [base, rim]
  }
  // Slightly cooler luminous core for note nodes
  return [base, rim]
}

export class ZkSceneEngine {
  private container: HTMLElement
  private overlayCanvas: HTMLCanvasElement
  private overlayCtx: CanvasRenderingContext2D
  private callbacks: EngineCallbacks

  private scene: THREE.Scene
  private camera: THREE.PerspectiveCamera
  private renderer: THREE.WebGLRenderer
  private composer: EffectComposer
  private bloomPass: UnrealBloomPass
  private controls: OrbitControls

  private nodesGroup = new THREE.Group()
  private edgesGroup = new THREE.Group()
  private atmosphereGroup = new THREE.Group()
  private astrolabeGroup = new THREE.Group()
  private particlesMesh: THREE.Points
  private particlesGeom: THREE.BufferGeometry

  private visuals = new Map<string, NodeVisual>()
  private edges: EdgeVisual[] = []
  private edgeSignature = ''
  private badgeHitboxes: ExpandBadgeHitbox[] = []

  private mode: ViewMode = 'directory'
  private globalMorphShape: MorphShape = 'auto'
  private customNodeShapes = new Map<string, ShapeKey>()
  private collapsedDirs = new Set<string>()
  private selectedNodeId: string | null = null
  private hoveredNodeId: string | null = null
  private searchHighlightIds = new Set<string>()

  // Link creation mode state
  private linkModeActive = false
  private linkSourceId: string | null = null

  // Camera Motion animation state
  private camAnim?: AnimationHandle
  private camState = { cx: 0, cy: 20, cz: 36, tx: 0, ty: 1, tz: 0 }

  // Interaction & drag state
  private raycaster = new THREE.Raycaster()
  private pointerNdc = new THREE.Vector2(-99, -99)
  private pointerPx = { x: 0, y: 0 }
  private pointerDownPos = { x: 0, y: 0 }
  private draggingVisual: NodeVisual | null = null
  private dragPlane = new THREE.Plane()
  private dragOffset = new THREE.Vector3()
  private isDraggingNode = false
  private lastClickTime = 0
  private lastClickNodeId: string | null = null

  private clock = new THREE.Clock()
  private rafId = 0
  private disposed = false
  private width = 1
  private height = 1
  private dpr = 1
  private resizeObserver: ResizeObserver

  constructor(
    container: HTMLElement,
    overlayCanvas: HTMLCanvasElement,
    callbacks: EngineCallbacks,
  ) {
    this.container = container
    this.overlayCanvas = overlayCanvas
    const ctx = overlayCanvas.getContext('2d')
    if (!ctx) throw new Error('2D canvas context unavailable')
    this.overlayCtx = ctx
    this.callbacks = callbacks

    this.width = Math.max(1, container.clientWidth)
    this.height = Math.max(1, container.clientHeight)
    this.dpr = Math.min(window.devicePixelRatio || 1, 2)

    this.scene = new THREE.Scene()
    this.scene.fog = new THREE.FogExp2(0x050814, 0.0085)

    this.camera = new THREE.PerspectiveCamera(48, this.width / this.height, 0.2, 450)
    this.camera.position.set(0, 22, 38)

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    })
    this.renderer.setPixelRatio(this.dpr)
    this.renderer.setSize(this.width, this.height)
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.12
    container.appendChild(this.renderer.domElement)

    // Game-like bloom post-processing
    this.composer = new EffectComposer(this.renderer)
    this.composer.addPass(new RenderPass(this.scene, this.camera))
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(this.width, this.height),
      0.34, // crisp glow without blowing out 3D facets
      0.36, // radius
      0.54, // threshold
    )
    this.composer.addPass(this.bloomPass)
    this.composer.addPass(new OutputPass())

    // Silky damped OrbitControls
    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.065
    this.controls.rotateSpeed = 0.72
    this.controls.zoomSpeed = 0.92
    this.controls.minDistance = 6
    this.controls.maxDistance = 140
    this.controls.target.set(0, 1, 0)
    this.controls.addEventListener('start', () => {
      this.stopCameraAnimation()
    })

    this.scene.add(this.atmosphereGroup)
    this.scene.add(this.astrolabeGroup)
    this.scene.add(this.edgesGroup)
    this.scene.add(this.nodesGroup)

    // Flowing energy packets along active edges
    this.particlesGeom = new THREE.BufferGeometry()
    const particleMat = new THREE.PointsMaterial({
      size: 0.42,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    })
    this.particlesMesh = new THREE.Points(this.particlesGeom, particleMat)
    this.scene.add(this.particlesMesh)

    this.buildAtmosphere()
    this.buildAstrolabeFloor()
    this.resizeOverlayCanvas()
    this.bindEvents()

    this.resizeObserver = new ResizeObserver(() => this.handleResize())
    this.resizeObserver.observe(container)

    this.animateFrame()
  }

  private buildAtmosphere() {
    // Deep starfield layer
    const starCount = 1200
    const positions = new Float32Array(starCount * 3)
    const colors = new Float32Array(starCount * 3)
    const palette = [
      new THREE.Color(0x93c5fd),
      new THREE.Color(0x67e8f9),
      new THREE.Color(0xd8b4fe),
      new THREE.Color(0xfef08a),
      new THREE.Color(0xe2e8f0),
    ]

    for (let i = 0; i < starCount; i++) {
      const r = 65 + Math.random() * 145
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(2 * Math.random() - 1)
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta)
      positions[i * 3 + 1] = r * Math.cos(phi)
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta)

      const c = palette[i % palette.length]
      const brightness = 0.45 + Math.random() * 0.55
      colors[i * 3] = c.r * brightness
      colors[i * 3 + 1] = c.g * brightness
      colors[i * 3 + 2] = c.b * brightness
    }

    const geom = new THREE.BufferGeometry()
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    const mat = new THREE.PointsMaterial({
      size: 0.65,
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    this.atmosphereGroup.add(new THREE.Points(geom, mat))
  }

  private buildAstrolabeFloor() {
    const floorY = -9.5
    const radii = [10, 18, 28, 40]
    radii.forEach((radius, idx) => {
      const ringGeom = new THREE.RingGeometry(radius - 0.05, radius + 0.05, 96)
      ringGeom.rotateX(-Math.PI / 2)
      const ringMat = new THREE.MeshBasicMaterial({
        color: idx % 2 === 0 ? 0x38e8ff : 0x8b5cf6,
        transparent: true,
        opacity: idx === 0 ? 0.24 : 0.12,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      const ring = new THREE.Mesh(ringGeom, ringMat)
      ring.position.y = floorY
      this.astrolabeGroup.add(ring)
    })

    // Subtle radial tactical compass spokes
    const spokePositions: number[] = []
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2
      spokePositions.push(
        Math.cos(angle) * 10,
        floorY,
        Math.sin(angle) * 10,
        Math.cos(angle) * 40,
        floorY,
        Math.sin(angle) * 40,
      )
    }
    const spokeGeom = new THREE.BufferGeometry()
    spokeGeom.setAttribute('position', new THREE.Float32BufferAttribute(spokePositions, 3))
    const spokeMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.09,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    this.astrolabeGroup.add(new THREE.LineSegments(spokeGeom, spokeMat))
  }

  private resizeOverlayCanvas() {
    this.overlayCanvas.width = Math.floor(this.width * this.dpr)
    this.overlayCanvas.height = Math.floor(this.height * this.dpr)
    this.overlayCanvas.style.width = `${this.width}px`
    this.overlayCanvas.style.height = `${this.height}px`
  }

  private handleResize() {
    if (this.disposed) return
    this.width = Math.max(1, this.container.clientWidth)
    this.height = Math.max(1, this.container.clientHeight)
    this.camera.aspect = this.width / this.height
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(this.width, this.height)
    this.composer.setSize(this.width, this.height)
    this.bloomPass.setSize(this.width, this.height)
    this.resizeOverlayCanvas()
  }

  public getCurrentPositions(): Map<string, THREE.Vector3> {
    const out = new Map<string, THREE.Vector3>()
    for (const [id, vis] of this.visuals.entries()) {
      if (vis.visible) {
        out.set(id, new THREE.Vector3(vis.posState.x, vis.posState.y, vis.posState.z))
      }
    }
    return out
  }

  public setCollapsedDirs(dirs: Set<string>) {
    this.collapsedDirs = new Set(dirs)
  }

  public setSelectedNodeId(id: string | null) {
    const prev = this.selectedNodeId
    this.selectedNodeId = id
    if (prev && prev !== id) {
      const prevVis = this.visuals.get(prev)
      if (prevVis) this.refreshVisualEmphasis(prevVis)
    }
    if (id) {
      const nextVis = this.visuals.get(id)
      if (nextVis) {
        this.refreshVisualEmphasis(nextVis)
        this.triggerNodePulse(id, 1.0)
      }
    }
  }

  public setSearchHighlights(ids: Set<string>) {
    this.searchHighlightIds = ids
    for (const vis of this.visuals.values()) {
      this.refreshVisualEmphasis(vis)
    }
  }

  public setGlobalMorphShape(shape: MorphShape) {
    this.globalMorphShape = shape
    let index = 0
    for (const vis of this.visuals.values()) {
      if (!vis.visible) continue
      const targetShape = this.resolveTargetShape(vis)
      this.animateNodeMorph(vis, targetShape, Math.min(0.32, index * 0.012))
      index++
    }
  }

  public setNodeMorphShape(nodeId: string, shape: ShapeKey) {
    this.customNodeShapes.set(nodeId, shape)
    const vis = this.visuals.get(nodeId)
    if (vis) {
      this.animateNodeMorph(vis, shape, 0)
      this.triggerNodePulse(nodeId, 1.1)
    }
  }

  public clearCustomNodeMorphs() {
    this.customNodeShapes.clear()
    this.setGlobalMorphShape(this.globalMorphShape)
  }

  public setLinkMode(active: boolean, sourceId: string | null = null) {
    this.linkModeActive = active
    this.linkSourceId = active ? sourceId : null
    if (sourceId) {
      this.triggerNodePulse(sourceId, 1.2)
    }
  }

  public triggerNodePulse(nodeId: string, intensity = 1.0) {
    const vis = this.visuals.get(nodeId)
    if (!vis) return
    vis.fxState.pulse = intensity
    animate(vis.fxState, { pulse: 0 }, { duration: 0.85, ease: 'easeOut' })
  }

  /**
   * Applies a new layout snapshot (Directory Mode or Relation Mode) with full
   * Motion spring choreography: staggered node emergence, smooth morphing,
   * color shifts, and camera framing!
   */
  public applyLayout(
    mode: ViewMode,
    layout: LayoutResult,
    options: { fitCamera?: boolean; focusNodeId?: string; resetManualOffsets?: boolean } = {},
  ) {
    const modeChanged = this.mode !== mode
    this.mode = mode

    if (options.resetManualOffsets || modeChanged) {
      for (const vis of this.visuals.values()) {
        vis.manualOffset.set(0, 0, 0)
      }
    }

    // 1. Fade out & dissolve visuals not in this layout
    for (const [id, vis] of this.visuals.entries()) {
      const target = layout.nodes.get(id)
      if (!target || !target.visible) {
        vis.visible = false
        const collapsePos = target?.position ?? new THREE.Vector3(0, 0, 0)
        vis.posAnim?.stop()
        vis.posAnim = animate(
          vis.posState,
          { x: collapsePos.x, y: collapsePos.y, z: collapsePos.z },
          { type: 'spring', stiffness: 150, damping: 22 },
        )
        vis.scaleAnim?.stop()
        vis.scaleAnim = animate(
          vis.scaleState,
          { s: 0.001 },
          { type: 'spring', stiffness: 210, damping: 22 },
        )
        vis.fxAnim?.stop()
        vis.fxAnim = animate(vis.fxState, { opacity: 0, highlight: 0 }, { duration: 0.35 })
      }
    }

    // 2. Create or smoothly spring-animate every visible node in the layout
    let emergeIdx = 0
    for (const [id, target] of layout.nodes.entries()) {
      if (!target.visible) continue

      let vis = this.visuals.get(id)
      const isNew = !vis
      const wasHidden = vis ? !vis.visible : true

      if (!vis) {
        vis = this.createNodeVisual(target)
        this.visuals.set(id, vis)
        this.nodesGroup.add(vis.group)
      }

      vis.node = target.node
      vis.baseScale = target.scale
      vis.visible = true
      vis.hop = target.hop
      vis.expanded = target.expanded
      vis.expandableCount = target.expandableCount
      vis.totalNeighbors = target.totalNeighbors

      // Update palette for mode & hop
      const [baseCol, rimCol] = colorsForNode(target.node, mode, target.hop)
      vis.material.uniforms.uBaseColor.value.setHex(baseCol)
      vis.material.uniforms.uRimColor.value.setHex(rimCol)
      vis.auraMaterial.color.setHex(
        target.expandableCount && target.expandableCount > 0 ? 0xfbbf24 : rimCol,
      )

      // Show orbital aura ring for special roles
      const showAura =
        target.node.kind === 'root' ||
        (mode === 'relation' &&
          (target.hop === 0 ||
            Boolean(target.expanded) ||
            (target.expandableCount ?? 0) > 0)) ||
        (mode === 'directory' && target.node.kind === 'directory' && this.collapsedDirs.has(id))
      vis.auraRing.visible = showAura

      // If newly emerging (e.g. secondary node expansion!), start from parent spawn origin!
      if ((isNew || wasHidden) && target.spawnFrom) {
        vis.posState.x = target.spawnFrom.x
        vis.posState.y = target.spawnFrom.y
        vis.posState.z = target.spawnFrom.z
        vis.scaleState.s = 0.04
        vis.fxState.opacity = 0.05
        vis.fxState.pulse = 1.15
      }

      const destX = target.position.x + vis.manualOffset.x
      const destY = target.position.y + vis.manualOffset.y
      const destZ = target.position.z + vis.manualOffset.z

      const staggerDelay = isNew || wasHidden || modeChanged ? Math.min(0.36, emergeIdx * 0.018) : 0
      emergeIdx++

      // Spring-animate 3D position via Motion
      vis.posAnim?.stop()
      vis.posAnim = animate(
        vis.posState,
        { x: destX, y: destY, z: destZ },
        {
          type: 'spring',
          stiffness: modeChanged ? 115 : 145,
          damping: modeChanged ? 18 : 19,
          mass: 0.92,
          delay: staggerDelay,
        },
      )

      // Spring-animate 3D scale via Motion
      const emphasisBoost = this.selectedNodeId === id ? 1.24 : 1.0
      vis.scaleAnim?.stop()
      vis.scaleAnim = animate(
        vis.scaleState,
        { s: target.scale * emphasisBoost },
        {
          type: 'spring',
          stiffness: 200,
          damping: 17,
          delay: staggerDelay,
        },
      )

      // Animate opacity & pulse decay
      vis.fxAnim?.stop()
      vis.fxAnim = animate(
        vis.fxState,
        {
          opacity: 1,
          highlight: this.computeHighlightLevel(id),
          pulse: 0,
        },
        { duration: 0.65, delay: staggerDelay, ease: 'easeOut' },
      )

      // Spring-morph geometry shape according to role/mode!
      const desiredShape = this.resolveTargetShape(vis)
      this.animateNodeMorph(vis, desiredShape, staggerDelay)
    }

    // 3. Rebuild curved energy edges
    this.rebuildEdges(layout.edges)

    // 4. Smoothly fly camera to ideal vantage point if requested
    if (options.focusNodeId) {
      const target = layout.nodes.get(options.focusNodeId)
      if (target && target.visible) {
        const dist = mode === 'relation' ? Math.max(24, layout.boundsRadius * 1.55) : 22
        this.flyCameraTo(
          target.position,
          new THREE.Vector3(
            target.position.x + dist * 0.25,
            target.position.y + dist * 0.52,
            target.position.z + dist * 0.92,
          ),
        )
      }
    } else if (options.fitCamera || modeChanged) {
      const radius = Math.max(15, layout.boundsRadius)
      if (mode === 'relation') {
        const d = Math.min(62, Math.max(24, radius * 1.62))
        this.flyCameraTo(new THREE.Vector3(0, 0, 0), new THREE.Vector3(d * 0.18, d * 0.44, d * 0.92))
      } else {
        const d = Math.min(82, Math.max(30, radius * 1.48))
        this.flyCameraTo(new THREE.Vector3(0, 0.5, 0), new THREE.Vector3(d * 0.22, d * 0.58, d * 0.88))
      }
    }
  }

  public focusNode(nodeId: string) {
    const vis = this.visuals.get(nodeId)
    if (!vis || !vis.visible) return
    const p = new THREE.Vector3(vis.posState.x, vis.posState.y, vis.posState.z)
    this.flyCameraTo(p, new THREE.Vector3(p.x + 6, p.y + 8, p.z + 16))
    this.triggerNodePulse(nodeId, 1.2)
  }

  public resetCamera(boundsRadius = 26) {
    const d = Math.min(76, Math.max(26, boundsRadius * 1.45))
    this.flyCameraTo(
      new THREE.Vector3(0, this.mode === 'directory' ? 0.5 : 0, 0),
      new THREE.Vector3(d * 0.2, d * 0.52, d * 0.9),
    )
  }

  private flyCameraTo(target: THREE.Vector3, camPos: THREE.Vector3) {
    this.stopCameraAnimation()
    this.camState.cx = this.camera.position.x
    this.camState.cy = this.camera.position.y
    this.camState.cz = this.camera.position.z
    this.camState.tx = this.controls.target.x
    this.camState.ty = this.controls.target.y
    this.camState.tz = this.controls.target.z

    this.camAnim = animate(
      this.camState,
      {
        cx: camPos.x,
        cy: camPos.y,
        cz: camPos.z,
        tx: target.x,
        ty: target.y,
        tz: target.z,
      },
      {
        type: 'spring',
        stiffness: 82,
        damping: 19,
        mass: 1.05,
        onUpdate: () => {
          this.camera.position.set(this.camState.cx, this.camState.cy, this.camState.cz)
          this.controls.target.set(this.camState.tx, this.camState.ty, this.camState.tz)
        },
      },
    )
  }

  private stopCameraAnimation() {
    this.camAnim?.stop()
    this.camAnim = undefined
  }

  private createNodeVisual(target: NodeLayoutTarget): NodeVisual {
    const seed = (hashString(target.id) % 1000) / 100
    const [baseCol, rimCol] = colorsForNode(target.node, this.mode, target.hop)
    const material = createMorphMaterial(baseCol, rimCol, seed)
    const mesh = new THREE.Mesh(getSharedMorphGeometry(), material)
    mesh.userData = { nodeId: target.id }

    const auraGeom = new THREE.TorusGeometry(1.58, 0.045, 10, 48)
    auraGeom.rotateX(Math.PI / 2)
    const auraMaterial = new THREE.MeshBasicMaterial({
      color: rimCol,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const auraRing = new THREE.Mesh(auraGeom, auraMaterial)
    auraRing.visible = false

    const group = new THREE.Group()
    group.add(mesh)
    group.add(auraRing)

    const initialPos = target.spawnFrom ?? target.position
    const initialShape: ShapeKey =
      target.node.kind === 'root'
        ? 'star'
        : target.node.kind === 'directory'
          ? 'crystal'
          : 'orb'
    const initialWeights = weightsForShape(initialShape)

    return {
      id: target.id,
      node: target.node,
      group,
      mesh,
      material,
      auraRing,
      auraMaterial,
      posState: { x: initialPos.x, y: initialPos.y, z: initialPos.z },
      scaleState: { s: 0.04 },
      morphState: { ...initialWeights },
      fxState: { opacity: 0.05, highlight: 0, pulse: 0.8 },
      baseScale: target.scale,
      visible: true,
      hop: target.hop,
      expanded: target.expanded,
      expandableCount: target.expandableCount,
      totalNeighbors: target.totalNeighbors,
      manualOffset: new THREE.Vector3(),
      seed,
      rotSpeed: 0.22 + (seed % 0.35),
      currentShape: initialShape,
    }
  }

  private resolveTargetShape(vis: NodeVisual): ShapeKey {
    const custom = this.customNodeShapes.get(vis.id)
    if (custom) return custom
    if (this.globalMorphShape !== 'auto') return this.globalMorphShape

    if (this.mode === 'relation') {
      if (vis.hop === 0) return 'star'
      if (vis.expanded) return 'hypercube'
      if ((vis.expandableCount ?? 0) > 0) return 'crystal'
      return 'orb'
    }

    // Directory mode auto-shapes
    if (vis.node.kind === 'root') return 'star'
    if (vis.node.kind === 'directory') {
      return this.collapsedDirs.has(vis.id) ? 'hypercube' : 'crystal'
    }
    // Hovered or selected notes morph dynamically toward crystal!
    if (vis.id === this.selectedNodeId) return 'star'
    if (vis.id === this.hoveredNodeId) return 'crystal'
    if (vis.node.inDegree + vis.node.outDegree >= 4) return 'crystal'
    return 'orb'
  }

  private animateNodeMorph(vis: NodeVisual, shape: ShapeKey, delay = 0) {
    vis.currentShape = shape
    const w = weightsForShape(shape)
    vis.morphAnim?.stop()
    vis.morphAnim = animate(vis.morphState, w, {
      type: 'spring',
      stiffness: 155,
      damping: 16,
      mass: 0.85,
      delay,
    })
  }

  private computeHighlightLevel(id: string): number {
    if (id === this.selectedNodeId || id === this.linkSourceId) return 1.0
    if (id === this.hoveredNodeId) return 0.82
    if (this.searchHighlightIds.has(id)) return 0.9
    return 0.0
  }

  private refreshVisualEmphasis(vis: NodeVisual) {
    if (!vis.visible) return
    const isSelected = vis.id === this.selectedNodeId
    const isHovered = vis.id === this.hoveredNodeId
    const boost = isSelected ? 1.24 : isHovered ? 1.15 : 1.0

    vis.scaleAnim?.stop()
    vis.scaleAnim = animate(
      vis.scaleState,
      { s: vis.baseScale * boost },
      { type: 'spring', stiffness: 260, damping: 18 },
    )

    animate(
      vis.fxState,
      { highlight: this.computeHighlightLevel(vis.id) },
      { duration: 0.22, ease: 'easeOut' },
    )

    const targetShape = this.resolveTargetShape(vis)
    if (targetShape !== vis.currentShape) {
      this.animateNodeMorph(vis, targetShape, 0)
    }
  }

  private rebuildEdges(edges: GraphEdge[]) {
    const sig = `${this.mode}|${edges.map((e) => e.id).join(',')}`
    if (sig === this.edgeSignature) return
    this.edgeSignature = sig

    for (const ev of this.edges) {
      this.edgesGroup.remove(ev.line)
      ev.geometry.dispose()
      ev.material.dispose()
    }
    this.edges = []

    const segments = 20
    for (let i = 0; i < edges.length; i++) {
      const edge = edges[i]
      const positions = new Float32Array((segments + 1) * 3)
      const geom = new THREE.BufferGeometry()
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3))

      const isRel = edge.kind !== 'hierarchy'
      const mat = new THREE.LineBasicMaterial({
        color: isRel ? 0x38e8ff : 0x3b82f6,
        transparent: true,
        opacity: isRel ? 0.56 : 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })

      const line = new THREE.Line(geom, mat)
      this.edgesGroup.add(line)

      const curvePoints: THREE.Vector3[] = []
      for (let k = 0; k <= segments; k++) {
        curvePoints.push(new THREE.Vector3())
      }

      this.edges.push({
        edge,
        line,
        geometry: geom,
        material: mat,
        curvePoints,
        speed: isRel ? 0.32 + (i % 5) * 0.05 : 0.18 + (i % 4) * 0.03,
        phase: (i * 0.37) % 1,
      })
    }

    // Allocate flowing energy pulse particle buffers (2 packets per edge)
    const packetCount = this.edges.length * 2
    const pPos = new Float32Array(packetCount * 3)
    const pCol = new Float32Array(packetCount * 3)
    this.particlesGeom.setAttribute('position', new THREE.BufferAttribute(pPos, 3))
    this.particlesGeom.setAttribute('color', new THREE.BufferAttribute(pCol, 3))
  }

  private updateEdgesAndParticles(elapsed: number) {
    const pPosAttr = this.particlesGeom.getAttribute('position') as THREE.BufferAttribute | undefined
    const pColAttr = this.particlesGeom.getAttribute('color') as THREE.BufferAttribute | undefined

    const p0 = new THREE.Vector3()
    const p2 = new THREE.Vector3()
    const mid = new THREE.Vector3()
    const pt = new THREE.Vector3()

    const cCyan = new THREE.Color(0x67e8f9)
    const cGold = new THREE.Color(0xfde047)
    const cViolet = new THREE.Color(0xd8b4fe)

    for (let i = 0; i < this.edges.length; i++) {
      const ev = this.edges[i]
      const src = this.visuals.get(ev.edge.source)
      const dst = this.visuals.get(ev.edge.target)
      if (!src || !dst || !src.visible || !dst.visible) {
        ev.line.visible = false
        continue
      }
      ev.line.visible = true

      p0.set(src.posState.x, src.posState.y, src.posState.z)
      p2.set(dst.posState.x, dst.posState.y, dst.posState.z)
      const dist = p0.distanceTo(p2)
      mid.addVectors(p0, p2).multiplyScalar(0.5)
      // Gentle upward arc for sci-fi trajectory feel
      mid.y += Math.min(3.8, dist * 0.14)

      const posAttr = ev.geometry.getAttribute('position') as THREE.BufferAttribute
      const segments = ev.curvePoints.length - 1
      for (let s = 0; s <= segments; s++) {
        const t = s / segments
        const omt = 1 - t
        const x = omt * omt * p0.x + 2 * omt * t * mid.x + t * t * p2.x
        const y = omt * omt * p0.y + 2 * omt * t * mid.y + t * t * p2.y
        const z = omt * omt * p0.z + 2 * omt * t * mid.z + t * t * p2.z
        posAttr.setXYZ(s, x, y, z)
      }
      posAttr.needsUpdate = true

      // Highlight edges touching selected or hovered node
      const activeTouch =
        ev.edge.source === this.selectedNodeId ||
        ev.edge.target === this.selectedNodeId ||
        ev.edge.source === this.hoveredNodeId ||
        ev.edge.target === this.hoveredNodeId

      if (ev.edge.kind !== 'hierarchy') {
        ev.material.color.setHex(activeTouch ? 0xfde047 : 0x38e8ff)
        ev.material.opacity = activeTouch ? 0.92 : 0.48
      } else {
        ev.material.color.setHex(activeTouch ? 0x67e8f9 : 0x3b82f6)
        ev.material.opacity = activeTouch ? 0.78 : 0.28
      }

      // Stream 2 energy packets along each edge
      if (pPosAttr && pColAttr) {
        for (let k = 0; k < 2; k++) {
          const idx = i * 2 + k
          const t = (elapsed * ev.speed + ev.phase + k * 0.5) % 1
          const omt = 1 - t
          pt.set(
            omt * omt * p0.x + 2 * omt * t * mid.x + t * t * p2.x,
            omt * omt * p0.y + 2 * omt * t * mid.y + t * t * p2.y,
            omt * omt * p0.z + 2 * omt * t * mid.z + t * t * p2.z,
          )
          pPosAttr.setXYZ(idx, pt.x, pt.y, pt.z)
          const col = activeTouch ? cGold : ev.edge.kind !== 'hierarchy' ? cCyan : cViolet
          pColAttr.setXYZ(idx, col.r, col.g, col.b)
        }
      }
    }

    if (pPosAttr) pPosAttr.needsUpdate = true
    if (pColAttr) pColAttr.needsUpdate = true
  }

  private renderTacticalOverlay(elapsed: number) {
    const ctx = this.overlayCtx
    ctx.save()
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    ctx.clearRect(0, 0, this.width, this.height)

    this.badgeHitboxes = []

    const proj = new THREE.Vector3()
    interface ProjectedItem {
      vis: NodeVisual
      sx: number
      sy: number
      depth: number
      priority: number
    }
    const items: ProjectedItem[] = []

    for (const vis of this.visuals.values()) {
      if (!vis.visible || vis.fxState.opacity < 0.15) continue
      proj.set(vis.posState.x, vis.posState.y, vis.posState.z).project(this.camera)
      if (proj.z < -1 || proj.z > 1) continue

      const sx = (proj.x * 0.5 + 0.5) * this.width
      const sy = (-proj.y * 0.5 + 0.5) * this.height
      if (sx < -120 || sx > this.width + 120 || sy < -60 || sy > this.height + 60) continue

      let priority = 10
      if (vis.id === this.selectedNodeId) priority = 100
      else if (vis.id === this.hoveredNodeId) priority = 95
      else if (vis.id === this.linkSourceId) priority = 92
      else if (this.searchHighlightIds.has(vis.id)) priority = 88
      else if (vis.hop === 0 || vis.node.kind === 'root') priority = 85
      else if (vis.node.kind === 'directory') priority = 65
      else if ((vis.expandableCount ?? 0) > 0) priority = 60
      else if (vis.hop === 1) priority = 55
      else priority = Math.max(1, 35 - proj.z * 25)

      items.push({ vis, sx, sy, depth: proj.z, priority })
    }

    items.sort((a, b) => b.priority - a.priority)

    const occupied: Array<{ x1: number; y1: number; x2: number; y2: number }> = []
    const overlaps = (x1: number, y1: number, x2: number, y2: number) =>
      occupied.some((r) => !(x2 < r.x1 || x1 > r.x2 || y2 < r.y1 || y1 > r.y2))

    // Draw live targeting laser beam when in Link Creation Mode
    if (this.linkModeActive && this.linkSourceId) {
      const srcItem = items.find((it) => it.vis.id === this.linkSourceId)
      if (srcItem) {
        const snapTarget =
          this.hoveredNodeId && this.hoveredNodeId !== this.linkSourceId
            ? items.find((it) => it.vis.id === this.hoveredNodeId && it.vis.node.kind === 'note')
            : undefined
        const tx = snapTarget ? snapTarget.sx : this.pointerPx.x
        const ty = snapTarget ? snapTarget.sy : this.pointerPx.y

        ctx.save()
        ctx.strokeStyle = snapTarget ? '#fbbf24' : '#38e8ff'
        ctx.lineWidth = 2
        ctx.setLineDash([7, 5])
        ctx.lineDashOffset = -elapsed * 42
        ctx.shadowColor = snapTarget ? '#fbbf24' : '#38e8ff'
        ctx.shadowBlur = 12
        ctx.beginPath()
        ctx.moveTo(srcItem.sx, srcItem.sy)
        ctx.lineTo(tx, ty)
        ctx.stroke()
        ctx.restore()
      }
    }

    for (const item of items) {
      const { vis, sx, sy } = item
      const isSelected = vis.id === this.selectedNodeId
      const isHovered = vis.id === this.hoveredNodeId
      const isLinkSrc = vis.id === this.linkSourceId
      const isFocal = this.mode === 'relation' && vis.hop === 0

      // 1. Game-like animated targeting reticle around selected / hovered / focal node
      if (isSelected || isHovered || isLinkSrc || isFocal) {
        this.drawTargetingReticle(
          ctx,
          sx,
          sy,
          isFocal ? 34 : isSelected ? 28 : 22,
          elapsed,
          isLinkSrc || isFocal ? '#fbbf24' : isSelected ? '#38e8ff' : '#c084fc',
        )
      }

      // 2. Clickable secondary-node expansion badge (+N 次级) in Relation Mode
      if (
        this.mode === 'relation' &&
        (vis.expandableCount ?? 0) > 0 &&
        vis.hop !== 0
      ) {
        const badgeText = `+${vis.expandableCount} 展开`
        ctx.font = '700 11px "Space Grotesk", "PingFang SC", sans-serif'
        const tw = ctx.measureText(badgeText).width
        const bw = tw + 16
        const bh = 21
        const bx = sx + 18
        const by = sy - 26

        ctx.save()
        ctx.fillStyle = 'rgba(251, 191, 36, 0.22)'
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.9)'
        ctx.lineWidth = 1.25
        roundRect(ctx, bx, by, bw, bh, 10)
        ctx.fill()
        ctx.stroke()

        ctx.fillStyle = '#fef3c7'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(badgeText, bx + bw / 2, by + bh / 2 + 0.5)
        ctx.restore()

        this.badgeHitboxes.push({ nodeId: vis.id, x: bx, y: by, w: bw, h: bh })
      }

      // 3. Crisp node title pill with smart collision culling
      const label =
        vis.node.title.length > 22 ? `${vis.node.title.slice(0, 21)}…` : vis.node.title
      const isStrong =
        isSelected || isHovered || isFocal || vis.node.kind !== 'note' || this.searchHighlightIds.has(vis.id)
      ctx.font = isStrong
        ? '600 12px "Space Grotesk", "PingFang SC", sans-serif'
        : '500 11px "Space Grotesk", "PingFang SC", sans-serif'

      const textWidth = ctx.measureText(label).width
      const padX = 8
      const pillW = textWidth + padX * 2
      const pillH = isStrong ? 22 : 19
      const lx = sx - pillW / 2
      const ly = sy + (isFocal ? 28 : vis.node.kind === 'note' ? 18 : 22)

      const mustDraw = isSelected || isHovered || isFocal || isLinkSrc || this.searchHighlightIds.has(vis.id)
      if (!mustDraw && overlaps(lx - 4, ly - 2, lx + pillW + 4, ly + pillH + 2)) {
        continue
      }
      occupied.push({ x1: lx - 4, y1: ly - 2, x2: lx + pillW + 4, y2: ly + pillH + 2 })

      ctx.save()
      ctx.globalAlpha = Math.min(1, vis.fxState.opacity) * (isStrong ? 0.96 : 0.82)
      ctx.fillStyle = isSelected
        ? 'rgba(10, 28, 54, 0.92)'
        : isFocal
          ? 'rgba(42, 26, 6, 0.88)'
          : 'rgba(6, 12, 26, 0.76)'
      ctx.strokeStyle = isSelected
        ? 'rgba(56, 232, 255, 0.9)'
        : isFocal
          ? 'rgba(251, 191, 36, 0.85)'
          : vis.node.kind === 'directory'
            ? 'rgba(168, 85, 247, 0.55)'
            : 'rgba(148, 163, 184, 0.28)'
      ctx.lineWidth = isSelected || isFocal ? 1.3 : 1
      roundRect(ctx, lx, ly, pillW, pillH, 6)
      ctx.fill()
      ctx.stroke()

      ctx.fillStyle = isFocal ? '#fef08a' : isSelected ? '#ffffff' : '#e2e8f0'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(label, sx, ly + pillH / 2 + 0.5)
      ctx.restore()
    }

    ctx.restore()
  }

  private drawTargetingReticle(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
    elapsed: number,
    color: string,
  ) {
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(elapsed * 0.7)
    ctx.strokeStyle = color
    ctx.lineWidth = 1.6
    ctx.shadowColor = color
    ctx.shadowBlur = 10

    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2)
      ctx.beginPath()
      ctx.arc(0, 0, radius, -0.32, 0.32)
      ctx.stroke()
    }

    ctx.rotate(-elapsed * 1.4)
    ctx.strokeStyle = `${color}88`
    ctx.lineWidth = 1
    ctx.setLineDash([3, 5])
    ctx.beginPath()
    ctx.arc(0, 0, radius + 6, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  private animateFrame = () => {
    if (this.disposed) return
    this.rafId = requestAnimationFrame(this.animateFrame)

    const elapsed = this.clock.getElapsedTime()
    this.controls.update()

    // Gentle parallax rotation of starfield & holographic astrolabe floor
    this.atmosphereGroup.rotation.y = elapsed * 0.009
    this.astrolabeGroup.rotation.y = -elapsed * 0.032

    // Sync Motion states into Three.js transforms & GPU morph uniforms
    for (const vis of this.visuals.values()) {
      const floatY = Math.sin(elapsed * 1.35 + vis.seed * 2.1) * 0.14
      vis.group.position.set(vis.posState.x, vis.posState.y + floatY, vis.posState.z)
      const s = Math.max(0.0001, vis.scaleState.s)
      vis.group.scale.setScalar(s)
      vis.group.visible = vis.fxState.opacity > 0.015 && s > 0.01

      vis.mesh.rotation.y = elapsed * vis.rotSpeed + vis.seed
      vis.mesh.rotation.x = Math.sin(elapsed * 0.55 + vis.seed) * 0.22

      if (vis.auraRing.visible) {
        vis.auraRing.rotation.z = elapsed * 0.8 + vis.seed
        vis.auraRing.rotation.x = Math.PI / 2 + Math.sin(elapsed * 0.9 + vis.seed) * 0.35
        const pulseScale = 1 + Math.sin(elapsed * 3.0 + vis.seed) * 0.07
        vis.auraRing.scale.setScalar(pulseScale)
      }

      const u = vis.material.uniforms
      u.uWeights.value.set(
        vis.morphState.orb,
        vis.morphState.crystal,
        vis.morphState.star,
        vis.morphState.hypercube,
      )
      u.uTime.value = elapsed
      u.uHighlight.value = vis.fxState.highlight
      u.uPulseBoost.value = vis.fxState.pulse
      u.uOpacity.value = vis.fxState.opacity
    }

    this.updateEdgesAndParticles(elapsed)
    this.composer.render()
    this.renderTacticalOverlay(elapsed)
  }

  private bindEvents() {
    const dom = this.renderer.domElement
    dom.addEventListener('pointermove', this.onPointerMove)
    dom.addEventListener('pointerdown', this.onPointerDown)
    dom.addEventListener('pointerup', this.onPointerUp)
    dom.addEventListener('pointerleave', this.onPointerLeave)
  }

  private updatePointer(e: PointerEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect()
    this.pointerPx.x = e.clientX - rect.left
    this.pointerPx.y = e.clientY - rect.top
    this.pointerNdc.x = (this.pointerPx.x / rect.width) * 2 - 1
    this.pointerNdc.y = -(this.pointerPx.y / rect.height) * 2 + 1
  }

  private hitTestBadge(x: number, y: number): string | null {
    for (const box of this.badgeHitboxes) {
      if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) {
        return box.nodeId
      }
    }
    return null
  }

  private pickVisual(): NodeVisual | null {
    this.raycaster.setFromCamera(this.pointerNdc, this.camera)
    const meshes: THREE.Object3D[] = []
    for (const vis of this.visuals.values()) {
      if (vis.visible && vis.group.visible) {
        meshes.push(vis.mesh)
      }
    }
    const hits = this.raycaster.intersectObjects(meshes, false)
    if (hits.length === 0) return null
    const nodeId = hits[0].object.userData?.nodeId as string | undefined
    return nodeId ? (this.visuals.get(nodeId) ?? null) : null
  }

  private onPointerMove = (e: PointerEvent) => {
    this.updatePointer(e)

    if (this.draggingVisual) {
      const dx = this.pointerPx.x - this.pointerDownPos.x
      const dy = this.pointerPx.y - this.pointerDownPos.y
      if (!this.isDraggingNode && Math.hypot(dx, dy) > 5) {
        this.isDraggingNode = true
        this.controls.enabled = false
      }
      if (this.isDraggingNode) {
        this.raycaster.setFromCamera(this.pointerNdc, this.camera)
        const hitPt = new THREE.Vector3()
        if (this.raycaster.ray.intersectPlane(this.dragPlane, hitPt)) {
          const nextPos = hitPt.add(this.dragOffset)
          const vis = this.draggingVisual
          const deltaX = nextPos.x - vis.posState.x
          const deltaY = nextPos.y - vis.posState.y
          const deltaZ = nextPos.z - vis.posState.z
          vis.manualOffset.x += deltaX
          vis.manualOffset.y += deltaY
          vis.manualOffset.z += deltaZ
          vis.posAnim?.stop()
          vis.posState.x = nextPos.x
          vis.posState.y = nextPos.y
          vis.posState.z = nextPos.z
        }
        return
      }
    }

    const badgeHit = this.hitTestBadge(this.pointerPx.x, this.pointerPx.y)
    if (badgeHit) {
      this.renderer.domElement.style.cursor = 'pointer'
      return
    }

    const picked = this.pickVisual()
    const nextHoverId = picked?.id ?? null
    this.renderer.domElement.style.cursor = nextHoverId ? 'pointer' : 'grab'

    if (nextHoverId !== this.hoveredNodeId) {
      const prevId = this.hoveredNodeId
      this.hoveredNodeId = nextHoverId
      if (prevId) {
        const prevVis = this.visuals.get(prevId)
        if (prevVis) this.refreshVisualEmphasis(prevVis)
      }
      if (nextHoverId && picked) {
        this.refreshVisualEmphasis(picked)
        this.callbacks.onHoverNode(picked.node)
      } else {
        this.callbacks.onHoverNode(null)
      }
    }
  }

  private onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return
    this.updatePointer(e)
    this.pointerDownPos.x = this.pointerPx.x
    this.pointerDownPos.y = this.pointerPx.y
    this.isDraggingNode = false

    // Check expand badge hit before 3D dragging
    const badgeNodeId = this.hitTestBadge(this.pointerPx.x, this.pointerPx.y)
    if (badgeNodeId) {
      return
    }

    const picked = this.pickVisual()
    if (picked && !this.linkModeActive) {
      this.draggingVisual = picked
      const camNormal = new THREE.Vector3()
      this.camera.getWorldDirection(camNormal)
      const nodePos = new THREE.Vector3(picked.posState.x, picked.posState.y, picked.posState.z)
      this.dragPlane.setFromNormalAndCoplanarPoint(camNormal.negate(), nodePos)
      this.raycaster.setFromCamera(this.pointerNdc, this.camera)
      const intersect = new THREE.Vector3()
      if (this.raycaster.ray.intersectPlane(this.dragPlane, intersect)) {
        this.dragOffset.subVectors(nodePos, intersect)
      } else {
        this.dragOffset.set(0, 0, 0)
      }
    }
  }

  private onPointerUp = (e: PointerEvent) => {
    if (e.button !== 0) return
    this.updatePointer(e)

    const wasDragging = this.isDraggingNode
    this.draggingVisual = null
    this.isDraggingNode = false
    this.controls.enabled = true

    if (wasDragging) return

    // Check click on 2D Canvas "+N 展开" badge
    const badgeNodeId = this.hitTestBadge(this.pointerPx.x, this.pointerPx.y)
    if (badgeNodeId) {
      this.triggerNodePulse(badgeNodeId, 1.35)
      this.callbacks.onExpandBadgeClick(badgeNodeId)
      return
    }

    const picked = this.pickVisual()
    if (!picked) {
      if (
        Math.hypot(
          this.pointerPx.x - this.pointerDownPos.x,
          this.pointerPx.y - this.pointerDownPos.y,
        ) < 5
      ) {
        this.callbacks.onSelectNode(null)
      }
      return
    }

    // Link creation workflow: pick source -> pick target
    if (this.linkModeActive && picked.node.kind === 'note') {
      if (!this.linkSourceId) {
        this.linkSourceId = picked.id
        this.triggerNodePulse(picked.id, 1.3)
        this.callbacks.onSelectNode(picked.node)
      } else if (this.linkSourceId !== picked.id) {
        const src = this.linkSourceId
        this.triggerNodePulse(picked.id, 1.45)
        this.callbacks.onLinkPairSelected(src, picked.id)
      }
      return
    }

    const now = performance.now()
    if (this.lastClickNodeId === picked.id && now - this.lastClickTime < 340) {
      this.lastClickTime = 0
      this.lastClickNodeId = null
      this.triggerNodePulse(picked.id, 1.4)
      this.callbacks.onDoubleClickNode(picked.node)
    } else {
      this.lastClickTime = now
      this.lastClickNodeId = picked.id
      this.callbacks.onSelectNode(picked.node)
    }
  }

  private onPointerLeave = () => {
    if (this.draggingVisual) {
      this.draggingVisual = null
      this.isDraggingNode = false
      this.controls.enabled = true
    }
  }

  public dispose() {
    this.disposed = true
    cancelAnimationFrame(this.rafId)
    this.stopCameraAnimation()
    this.resizeObserver.disconnect()

    const dom = this.renderer.domElement
    dom.removeEventListener('pointermove', this.onPointerMove)
    dom.removeEventListener('pointerdown', this.onPointerDown)
    dom.removeEventListener('pointerup', this.onPointerUp)
    dom.removeEventListener('pointerleave', this.onPointerLeave)

    for (const vis of this.visuals.values()) {
      vis.posAnim?.stop()
      vis.scaleAnim?.stop()
      vis.morphAnim?.stop()
      vis.fxAnim?.stop()
      vis.material.dispose()
      vis.auraRing.geometry.dispose()
      vis.auraMaterial.dispose()
    }
    for (const ev of this.edges) {
      ev.geometry.dispose()
      ev.material.dispose()
    }
    this.particlesGeom.dispose()
    ;(this.particlesMesh.material as THREE.Material).dispose()
    this.controls.dispose()
    this.composer.dispose()
    this.renderer.dispose()
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom)
    }
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}
