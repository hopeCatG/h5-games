/** 内置主题作为离线回退。在线时后端的主题和素材 ID 是权威数据。 */
import type { Theme } from '../../api'
import { TILE_LEVELS } from './engine'

export const CLASSIC_THEME: Theme = {
  id: 'classic', code: 'classic', name: '经典数字', official: true, tiles: {},
}

export const BUILTIN_THEMES: Theme[] = [
  CLASSIC_THEME,
  ...[['cupcakes', '纸杯蛋糕'], ['cats', '猫猫']].map(([code, name]) => ({
    id: code!, code: code!, name: name!, official: true,
    tiles: Object.fromEntries(TILE_LEVELS.map((tile) => [
      tile, { id: '', url: `./game-assets/2048/${code}/${tile}.jpg` },
    ])),
  })),
]
