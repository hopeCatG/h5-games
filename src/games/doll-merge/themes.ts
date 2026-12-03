/** H5 自带官方素材，联网时同一批图片由主题接口提供对应素材 ID。 */
import type { Theme } from '../../api'
import { LEVELS } from './engine'

export const THEMES: Theme[] = [
  ['plush', '毛绒动物'], ['sweets', '甜点布偶'],
].map(([code, name]) => ({
  id: code!, code: code!, name: name!, official: true,
  tiles: Object.fromEntries(LEVELS.map((level) => [
    level, { id: '', url: `./game-assets/doll_merge/${code}/${level}.jpg` },
  ])),
}))
