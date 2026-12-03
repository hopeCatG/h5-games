# h5-games

摸鱼游戏大厅、2048 和娃娃合成屋。运行 `npm run dev` 本地开发，`npm run build` 生成 `dist/`。
开发代理默认访问 `http://127.0.0.1:8000`，可用环境变量 `GAMES_PROXY_TARGET` 指定其他地址。
连通后端前也可以在浏览器试玩本地棋盘与官方主题，登录后的通关记录和自定义主题会同步到服务端。

## 二次开发

- `src/App.vue` 管理游戏列表、hash 路由和一次性入场票据。新游戏在后端目录和这里的路由中分别注册。
- `src/api.ts` 封装会话、上传、主题和成绩请求。数据库 ID 在 API 和前端均以字符串传递。
- `src/games/2048/engine.ts` 是独立的 4×4 规则，包括移动合并、随机生成和终局判断。改动计分规则时，需与后端同步更新 `rulesVersion`。
- `src/games/2048/storage.ts` 按账号保存棋盘和待同步成绩。结算后用同一局 UUID 补传，后端确认后移出队列。
- `Game2048.vue` 处理触摸、键盘、结算与历史界面，`ThemePanel.vue` 管理主题，`TileCrop.vue` 统一预览与裁剪坐标。
- `src/games/doll-merge/` 中，`engine.ts` 负责 Matter.js 固定步长、碰撞合成和警戒线判定，`renderer.ts` 在 Canvas 2D 绘制实时画面，`storage.ts` 管理按账号保存的终盘和成绩。改等级或警戒线时，同步后端校验与复活规则。
- 娃娃合成屋的素材随 `public/game-assets/doll_merge/` 一起构建。管理员配置的主题数据来自游戏主题接口。

## 尺寸适配

游戏区域居中，宽度取当前视口宽度和视口高度的 `9/16` 中较小的值。页面嵌在 iframe 中时，以 iframe 的可视尺寸为准。

样式按 `375px` 宽的设计稿编写。游戏区域宽 `375px` 时，`1rem` 等于 `16px`。在 SCSS 中引入 `src/styles/_game-units.scss`，用 `game.rem(24)` 将设计稿上的 `24px` 转成 rem。

## 微信小程序接入

把 `dist/` 放到 HTTPS 网站的 `/games/`，小程序默认从现有 API 域名的该目录打开。
可在小程序 `config/app-config.json` 增加 `gamesH5Url` 覆盖游戏地址。上线时将 H5 域名添加为微信小程序业务域名。

同域部署下，`/api/v1/` 仍转发到 FastAPI，`/games/` 服务静态文件，入口地址带末尾斜杠或 `index.html`。
例如 Nginx 的网站根目录为 `/var/www` 时，将构建产物放在 `/var/www/games/`。

```nginx
location ^~ /games/ {
    root /var/www;
    index index.html;
    access_log off;
}
```

不同域名部署时，构建 H5 前通过 `VITE_GAMES_API_ORIGIN` 配置 API 源站，并在后端 `CORS_ALLOW_ORIGINS` 中加入 H5 的源地址。
独立 H5 宿主页也可以用 iframe 加载同一入口，给 iframe 指定宽高，并由宿主页处理安全区。
