import path from 'node:path'

export function pythonPaths(folder = '.',scriptDirectory) {
  const paths = new Map()
  const literal = /^(?:r(['"])([^'"]+)\1|(['"])([^'"\\]+)\3)$/
  function resolve(expression,depth = 0) {
    if (depth > 8) return
    const value = expression.trim()
    if (/^(?:pathlib\.)?Path\(__file__\)\.resolve\(\)\.parent$/.test(value)) return scriptDirectory
    if (/^(?:os\.getcwd|(?:pathlib\.)?Path\.cwd)\(\)$/.test(value)) return folder
    if (/^\w+$/.test(value)) return paths.get(value)
    const text = literal.exec(value)
    if (text) {
      const file = text[2] ?? text[4]
      if (!/[$%{}*?\[\]`\x00]/.test(file)) return file
      return
    }
    const join = /^(?:os\.path\.join|(?:pathlib\.)?Path)\((.+)\)$/.exec(value)
    const parts = join ? join[1].split(/\s*,\s*/) : value.split(/\s+\/\s+/)
    if (!join && parts.length < 2) return
    const base = resolve(parts.shift(),depth+1)
    if (!base) return
    const rest = parts.map(part => literal.test(part) ? resolve(part,depth+1) : undefined)
    if (rest.some(part => !part || path.isAbsolute(part) || /^[a-z]:/i.test(part))) return
    return path.join(base,...rest)
  }
  function observe(line) {
    const assignment = /^\s*(\w+)\s*(\+?=)\s*(.+?)\s*$/.exec(line)
    if (!assignment) return
    const [,name,operator,value] = assignment
    paths.set(name,operator === '=' && !paths.has(name) ? resolve(value) : undefined)
  }
  return {resolve,observe}
}

export function* pythonWrites(script,directory) {
  const paths = pythonPaths('.',directory)
  for (const line of script.split(/\r?\n/)) {
    paths.observe(line)
    const write = /^\s*(?:[\w.]+\.(?:save|to_csv|to_excel|savefig)\(([^,)]+)|(?:with\s+)?open\(([^,]+),\s*(?:mode\s*=\s*)?['"][wax][bt+]*['"]|(\w+|Path\([^)]+\))\.write_(?:bytes|text)\()/.exec(line)
    if (!write) continue
    const target = paths.resolve(write[1] ?? write[2] ?? write[3])
    if (target) yield target
  }
}
