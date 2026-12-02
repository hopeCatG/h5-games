/** 纯棋盘规则。Vue、存储、图片和请求都在外层，便于独立测试和扩展。 */
export const SIZE = 4
export const TARGET = 2048
export const RULES_VERSION = 1
export const TILE_LEVELS = Array.from({ length: 13 }, (_, rank) => 2 ** (rank + 1))

export type Direction = 'left' | 'right' | 'up' | 'down'
export type Board = number[]

export interface MoveResult {
  board: Board
  scoreDelta: number
  changed: boolean
}

function laneIndex(direction: Direction, lane: number, offset: number): number {
  // 每条线都从移动目的端往回读。四个方向因此可复用同一套合并逻辑。
  switch (direction) {
    case 'left': return lane * SIZE + offset
    case 'right': return lane * SIZE + (SIZE - 1 - offset)
    case 'up': return offset * SIZE + lane
    case 'down': return (SIZE - 1 - offset) * SIZE + lane
  }
}

export function moveBoard(board: Board, direction: Direction): MoveResult {
  const next = Array<number>(SIZE * SIZE).fill(0)
  let scoreDelta = 0
  for (let lane = 0; lane < SIZE; lane++) {
    const indexes = Array.from({ length: SIZE }, (_, offset) => laneIndex(direction, lane, offset))
    const tiles = indexes.map((index) => board[index]!).filter((tile) => tile !== 0)
    let destination = 0
    for (let source = 0; source < tiles.length; source++) {
      let tile = tiles[source]!
      if (tile === tiles[source + 1]) {
        tile *= 2
        scoreDelta += tile
        // 一次直接越过已参与合并的两个输入，产出的方块只能在下一次移动再合并。
        source++
      }
      next[indexes[destination++]!] = tile
    }
  }
  return { board: next, scoreDelta, changed: next.some((tile, index) => tile !== board[index]) }
}

export function spawnTile(board: Board, random = Math.random): Board {
  const spaces = board.flatMap((tile, index) => (tile === 0 ? [index] : []))
  if (!spaces.length) return board
  const next = board.slice()
  next[spaces[Math.floor(random() * spaces.length)]!] = random() < 0.9 ? 2 : 4
  return next
}

export function newBoard(random = Math.random): Board {
  return spawnTile(spawnTile(Array<number>(SIZE * SIZE).fill(0), random), random)
}

export function isGameOver(board: Board): boolean {
  if (board.includes(0)) return false
  return !board.some((tile, index) =>
    (index % SIZE < SIZE - 1 && tile === board[index + 1]) ||
    (index < SIZE * (SIZE - 1) && tile === board[index + SIZE]),
  )
}
