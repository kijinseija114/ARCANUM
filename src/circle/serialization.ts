import { check, LIMIT, ProgramError } from '../ir/checks'
import { decode, DecodedCircle } from './graph'
import type { MagicCircle } from './model'
import { readSvg } from './svg-reader'

export function serialize(graph: MagicCircle): string {
  decode(graph)
  // JSON.stringify normally loses the sign of floating-point -0. The sentinel
  // cannot be a valid string literal (only BodyKind and decimal Int use strings).
  const json = JSON.stringify(graph, (key, value) =>
    key === 'literal' && Object.is(value, -0) ? '#-0' : value).replaceAll('"literal":"#-0"', '"literal":-0')
  check(json.length <= LIMIT.json, '符文图超出 JSON 格式的长度上限。', 'E_LIMIT')
  return json
}

// Bound the work of JSON.parse itself, before the full schema checks.
function readJson(text: string): MagicCircle {
  check(text.length <= LIMIT.json, '符文图文件过大。', 'E_LIMIT')
  let quoted = false, depth = 0, separate = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted && c === '\\') i++
    else if (c === '"') quoted = !quoted
    else if (!quoted) {
      if (c === '{' || c === '[') check(++depth <= 10, '符文图的嵌套层数过多。', 'E_LIMIT')
      if (c === '}' || c === ']') depth--
      if (c === ',') check(++separate <= 4_000_000, '符文图字段数量过多。', 'E_LIMIT')
    }
  }
  try {
    return JSON.parse(text)
  } catch {
    throw new ProgramError('符文图 JSON 格式错误。', 'E_JSON')
  }
}

export function deserializeSvg(text: string): MagicCircle {
  const graph = readSvg(text)
  decode(graph)
  return graph
}

export function decodeDocument(text: string) {
  check(typeof text === 'string' && text.length <= LIMIT.svg, '无效的符文图文件或文件过大。', 'E_LIMIT')
  const body = text.trimStart()
  const graph = body.startsWith('<') ? readSvg(body) : readJson(body)
  return new DecodedCircle(graph)
}

export function deserialize(text: string): MagicCircle {
  return decodeDocument(text).graph
}
