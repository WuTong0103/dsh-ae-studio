// 用 `node --import ./test/stubs/register.mjs <test>.mjs` 启动测试进程，
// 让插件里的 `@deepseek-ai/*` 解析到 test/stubs/ 下的桩（不写插件目录）。
import { register } from 'node:module'

register('./hooks.mjs', import.meta.url)
