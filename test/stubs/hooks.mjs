// Module resolve hooks: map the two DSH peer packages to local stubs.
//
// 为什么用 loader hook 而不是往插件目录写 node_modules：
// 以前测试会在 `插件/dsh-sketchup-studio/node_modules` 里放 @deepseek-ai 桩，
// 一旦测试异常中断没清理，真实 DSH 加载插件时会解析到桩（defineTool/Schema
// 变成假实现），表现为"插件看上去加载了但工具很奇怪"。桩放在 test/stubs/ 下、
// 只在测试进程里映射，插件目录永远干净。
const STUBS = {
  '@deepseek-ai/dsh-tools': new URL('./dsh-tools.mjs', import.meta.url).href,
  '@deepseek-ai/schemastery': new URL('./schemastery.mjs', import.meta.url).href,
}

export async function resolve(specifier, context, nextResolve) {
  if (Object.prototype.hasOwnProperty.call(STUBS, specifier)) {
    return { url: STUBS[specifier], shortCircuit: true }
  }
  return nextResolve(specifier, context)
}
