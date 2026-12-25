// Test stub for @deepseek-ai/dsh-tools (only defineTool is used by the plugin).
export function defineTool(def) {
  return { ...def, __isTool: true }
}
