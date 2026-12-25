// Test stub for @deepseek-ai/schemastery: just enough of the chainable API
// the plugin's Config block uses.
function chain(type) {
  const s = {
    type,
    default(v) { s.defaultValue = v; return s },
    description(d) { s.description = d; return s },
    items(i) { s.items = i; return s },
  }
  return s
}

const Schema = {
  object: (shape) => ({ type: 'object', shape }),
  string: () => chain('string'),
  number: () => chain('number'),
  boolean: () => chain('boolean'),
  array: (item) => ({ type: 'array', item }),
}

export default Schema
