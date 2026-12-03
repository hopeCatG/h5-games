/** 娃娃合成屋物理规则。逻辑坐标固定，绘制尺寸、主题图片和 Vue 独立于物理世界。 */
import Matter from 'matter-js'
import type { Body as PhysicsBody } from 'matter-js'

const { Bodies, Body, Composite, Engine, Events, Sleeping } = Matter

export const WIDTH = 360
export const HEIGHT = 444
export const FLOOR = 425
export const WARNING_Y = 114
export const DROP_Y = 46
export const STEP_MS = 1000 / 60
const WARNING_STEPS = 72
const DROP_COOLDOWN = 21
const MAX_SPEED = 12

export const RADII = [14, 18, 23, 29, 36, 43, 51, 60, 70, 81]
export const LEVELS = RADII.map((_, i) => i + 1)
export const MAX_LEVEL = LEVELS.length
export const radiusOf = (level: number) => RADII[level - 1]!

export interface DollState {
  id: number
  level: number
  x: number
  y: number
  vx: number
  vy: number
  angle: number
  spin: number
  entered: boolean
}

export interface ArenaState {
  pieces: DollState[]
  nextId: number
  dangerSteps: number
  cooldown: number
  ended: boolean
}

export interface Doll {
  id: number
  level: number
  body: PhysicsBody
  entered: boolean
}

export function drawLevel(random = Math.random): number {
  const n = random()
  return n < 0.55 ? 1 : n < 0.85 ? 2 : 3
}

export function clampDropX(x: number, level: number): number {
  const margin = radiusOf(level) + 4
  return Math.min(WIDTH - margin, Math.max(margin, x))
}

export class DollArena {
  private readonly engine = Engine.create({ enableSleeping: true })
  // 碰撞回调只收集候选，物理步结束后才增删刚体，避免碰撞遍历中修改世界。
  private readonly byBody = new Map<number, Doll>()
  private collisions: [number, number][] = []
  private nextId = 1
  private dangerSteps = 0
  private cooldown = 0
  ended = false

  constructor(state?: ArenaState) {
    const wall = { isStatic: true, friction: 0.45, restitution: 0.06 }
    Composite.add(this.engine.world, [
      Bodies.rectangle(WIDTH / 2, FLOOR + 24, WIDTH + 96, 48, wall),
      Bodies.rectangle(-24, HEIGHT / 2, 48, HEIGHT + 220, wall),
      Bodies.rectangle(WIDTH + 24, HEIGHT / 2, 48, HEIGHT + 220, wall),
    ])
    Events.on(this.engine, 'collisionStart', ({ pairs }) => {
      for (const pair of pairs) {
        const a = this.byBody.get(pair.bodyA.id)
        const b = this.byBody.get(pair.bodyB.id)
        if (a && b && a.level === b.level && a.level < MAX_LEVEL) {
          this.collisions.push([Math.min(a.id, b.id), Math.max(a.id, b.id)])
        }
      }
    })

    if (state) {
      for (const piece of state.pieces) this.add(piece)
      this.nextId = state.nextId
      this.dangerSteps = state.dangerSteps
      this.cooldown = state.cooldown
      this.ended = state.ended
    }
  }

  get ready(): boolean { return this.cooldown <= 0 && !this.ended }
  get warning(): number { return Math.min(1, this.dangerSteps / WARNING_STEPS) }

  pieces(): IterableIterator<Doll> {
    return this.byBody.values()
  }

  private add(state: DollState): void {
    const body = Bodies.circle(state.x, state.y, radiusOf(state.level), {
      friction: 0.45, frictionStatic: 0.55, frictionAir: 0.018, restitution: 0.1, sleepThreshold: 45,
    })
    Body.setAngle(body, state.angle)
    Body.setVelocity(body, { x: state.vx, y: state.vy })
    Body.setAngularVelocity(body, state.spin)
    Composite.add(this.engine.world, body)
    this.byBody.set(body.id, { id: state.id, level: state.level, entered: state.entered, body })
  }

  private remove(piece: Doll): void {
    Composite.remove(this.engine.world, piece.body)
    this.byBody.delete(piece.body.id)
  }

  drop(x: number, level: number): boolean {
    if (!this.ready) return false
    x = clampDropX(x, level)
    for (const piece of this.pieces()) {
      const { x: px, y: py } = piece.body.position
      if ((px - x) ** 2 + (py - DROP_Y) ** 2 < (radiusOf(level) + radiusOf(piece.level)) ** 2) return false
    }
    this.add({
      id: this.nextId++, level, x, y: DROP_Y,
      vx: 0, vy: 0, angle: 0, spin: 0, entered: false,
    })
    this.cooldown = DROP_COOLDOWN
    return true
  }

  step(): number[] {
    if (this.ended) return []
    this.collisions = []
    this.cooldown = Math.max(0, this.cooldown - 1)
    // 限制慢帧时仍可能出现的高速刚体，最小娃娃一次物理步不会跨过自身直径。
    for (const { body } of this.pieces()) {
      if (body.speed > MAX_SPEED) {
        const scale = MAX_SPEED / body.speed
        Body.setVelocity(body, { x: body.velocity.x * scale, y: body.velocity.y * scale })
      }
    }
    Engine.update(this.engine, STEP_MS)

    const merged: number[] = []
    if (this.collisions.length) {
      const byId = new Map(Array.from(this.pieces(), (piece) => [piece.id, piece]))
      // 同一帧出现三个以上同级娃娃时按编号优先，同一个刚体只消耗一次。
      this.collisions.sort(([a, b], [c, d]) => a - c || b - d)
      for (const [a, b] of this.collisions) {
        const left = byId.get(a)
        const right = byId.get(b)
        if (!left || !right) continue
        byId.delete(a)
        byId.delete(b)
        const level = left.level + 1
        const radius = radiusOf(level)
        const x = (left.body.position.x + right.body.position.x) / 2
        const y = (left.body.position.y + right.body.position.y) / 2
        this.remove(left)
        this.remove(right)
        this.add({
          id: this.nextId++, level, x: Math.max(radius + 1, Math.min(WIDTH - radius - 1, x)),
          y: Math.min(FLOOR - radius - 1, y), vx: 0, vy: 0, angle: 0, spin: 0,
          entered: left.entered || right.entered,
        })
        merged.push(level)
      }
    }

    const previous = this.dangerSteps
    const stackTooHigh = Array.from(this.pieces()).some(({ body, level, entered }) =>
      (entered || body.position.y >= DROP_Y + 14)
      && body.position.y - radiusOf(level) <= WARNING_Y
      && (Math.abs(body.velocity.y) < 0.6 || previous >= WARNING_STEPS / 2))
    for (const piece of this.pieces()) {
      if (piece.body.position.y >= DROP_Y + 14) piece.entered = true
    }
    this.dangerSteps = stackTooHigh ? previous + 1 : 0
    this.ended = this.dangerSteps >= WARNING_STEPS
    return merged
  }

  /** 复活效果由服务端返回编号，移除后唤醒原先在堆上睡眠的刚体，让它们自然落下。 */
  resumeAfterRevival(ids: number[]): void {
    for (const piece of this.pieces()) {
      if (ids.includes(piece.id)) this.remove(piece)
      else Sleeping.set(piece.body, false)
    }
    this.ended = false
    this.dangerSteps = 0
    this.cooldown = DROP_COOLDOWN
  }

  snapshot(): ArenaState {
    return {
      nextId: this.nextId, cooldown: this.cooldown, dangerSteps: this.dangerSteps, ended: this.ended,
      pieces: Array.from(this.pieces(), ({ body, id, level, entered }) => ({
        id, level, entered, x: body.position.x, y: body.position.y,
        vx: body.velocity.x, vy: body.velocity.y, angle: body.angle, spin: body.angularVelocity,
      })),
    }
  }

  dispose(): void {
    Events.off(this.engine, 'collisionStart')
    Composite.clear(this.engine.world, false)
    Engine.clear(this.engine)
    this.byBody.clear()
  }
}
