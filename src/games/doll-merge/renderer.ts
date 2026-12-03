/** 所有画面使用物理逻辑坐标，Canvas 像素密度只影响清晰度。 */
import type { Theme } from '../../api'
import { DROP_Y, FLOOR, HEIGHT, LEVELS, WARNING_Y, WIDTH, radiusOf } from './engine'
import type { DollArena } from './engine'

const colors = ['#ffeaaa', '#ffd1d5', '#b8eee0', '#c4d9ff', '#e2d5ff', '#ffd4a8', '#bce4a8', '#f2bfa4', '#a9e7f2', '#e3c0f7']

export type Textures = Map<number, HTMLImageElement>

export function themeTextures(theme: Theme): Textures {
  const textures: Textures = new Map()
  for (const level of LEVELS) {
    const asset = theme.tiles[level]
    if (!asset) continue
    const image = new Image()
    image.src = asset.url
    textures.set(level, image)
  }
  return textures
}

function drawDoll(context: CanvasRenderingContext2D, textures: Textures, level: number, x: number, y: number, angle: number): void {
  const radius = radiusOf(level)
  const image = textures.get(level)
  context.save()
  context.translate(x, y)
  context.rotate(angle)
  context.beginPath()
  context.arc(0, 0, radius, 0, Math.PI * 2)
  context.clip()
  context.fillStyle = colors[level - 1]!
  context.fillRect(-radius, -radius, 2 * radius, 2 * radius)
  if (image?.complete && image.naturalWidth > 0) {
    const edge = Math.min(image.naturalWidth, image.naturalHeight)
    context.drawImage(image, (image.naturalWidth - edge) / 2, (image.naturalHeight - edge) / 2, edge, edge,
      -radius, -radius, 2 * radius, 2 * radius)
  } else {
    context.fillStyle = '#473546'
    context.font = 'bold ' + Math.max(12, radius * 0.6) + 'px system-ui'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText(String(level), 0, 1)
  }
  context.restore()

  context.beginPath()
  context.arc(x, y, radius - 0.5, 0, Math.PI * 2)
  context.strokeStyle = '#513b5055'
  context.lineWidth = 1.35
  context.stroke()
}

export function drawArena(
  context: CanvasRenderingContext2D, arena: DollArena, textures: Textures, guide: { x: number; level: number } | null,
): void {
  context.clearRect(0, 0, WIDTH, HEIGHT)
  const floor = context.createLinearGradient(0, 0, 0, HEIGHT)
  floor.addColorStop(0, '#fffdf7')
  floor.addColorStop(1, '#fff0d8')
  context.fillStyle = floor
  context.fillRect(0, 0, WIDTH, HEIGHT)
  context.fillStyle = '#ead3a6'
  context.fillRect(0, FLOOR, WIDTH, HEIGHT - FLOOR)
  context.strokeStyle = '#b6985970'
  context.lineWidth = 2
  context.strokeRect(1, 0, WIDTH - 2, FLOOR)

  if (guide) {
    // 用圆与竖线的第一个接触面估出投放线终点，娃娃滚动时仍可继续瞄准。
    const { x, level } = guide
    let landing = FLOOR - radiusOf(level)
    for (const piece of arena.pieces()) {
      const dx = x - piece.body.position.x
      const combined = radiusOf(level) + radiusOf(piece.level)
      if (Math.abs(dx) < combined) {
        landing = Math.min(landing, piece.body.position.y - Math.sqrt(combined ** 2 - dx ** 2))
      }
    }
    const start = DROP_Y + radiusOf(level) + 3
    context.setLineDash([4, 5])
    context.strokeStyle = '#7c6246a0'
    context.beginPath()
    context.moveTo(x, start)
    context.lineTo(x, Math.max(start, landing))
    context.stroke()
    context.setLineDash([])
  }

  context.setLineDash([6, 5])
  context.strokeStyle = arena.warning ? '#c04049' : '#bf827b'
  context.lineWidth = arena.warning ? 2.5 : 1.25
  context.beginPath()
  context.moveTo(0, WARNING_Y)
  context.lineTo(WIDTH, WARNING_Y)
  context.stroke()
  context.setLineDash([])
  for (const { body, level } of arena.pieces()) {
    drawDoll(context, textures, level, body.position.x, body.position.y, body.angle)
  }
  if (guide) drawDoll(context, textures, guide.level, guide.x, DROP_Y, 0)
}
