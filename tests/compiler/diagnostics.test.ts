import { describe, expect, it } from 'vitest'
import { compile } from '../../src/compiler'
import type { SourceSpan } from '../../src/contracts'

function invalid(source: string, code: string) {
  const result = compile(source)
  expect(result.ir).toBeUndefined()
  expect(result.diagnostics.some(d => d.severity === 'error' && d.code === code)).toBe(true)
  expect(result.diagnostics.some(d => d.code === 'E_INTERNAL')).toBe(false)
  for (const diagnostic of result.diagnostics) {
    expect(diagnostic.span?.start).toBeGreaterThanOrEqual(0)
    expect(diagnostic.span?.end).toBeLessThanOrEqual(source.length)
    expect(diagnostic.message).toMatch(/\p{Script=Han}/u)
  }
  return result
}

describe('editor symbols and ranges', () => {
  it('indexes UTF-16 offsets and one-based columns across CRLF and Unicode line separators', () => {
    const head = '// 🌙\r\nspell 星环(目标: Entity) {\u2028'
    const prefix = '  /* ✨ /* 🌍 */ */ let '
    const source = head + prefix + '𐐀 = 目标.position;\r\n  let 值 = 𐐀.x;\n}'
    const { diagnostics, symbols } = compile(source)
    expect(diagnostics).toEqual([])
    const variable = symbols.find(s => s.name === '𐐀')!
    expect(variable.definition).toEqual({
      start: head.length + prefix.length, end: head.length + prefix.length + 2,
      line: 3, column: prefix.length + 1, endLine: 3, endColumn: prefix.length + 3,
    })
    expect(variable.uses[0]).toMatchObject({ line: 4, endLine: 4, column: 11, endColumn: 13 })
    expect(variable.type).toBe('Vec3')
    for (const symbol of symbols) {
      for (const s of [symbol.definition, ...symbol.uses]) {
        expect(source.slice(s.start, s.end)).toBe(symbol.name)
      }
    }
  })
  it('links shadowed references, captures, named arguments and recursive calls to the original definition', () => {
    const source = `fn count(n: Int) -> Int { if n == 0 { return 0; } return count(n - 1); }
spell A(e: Entity) {
  var x = 1;
  { let x = x + 1; e.on_collision(|event| wait_ticks(x)); }
  x += count(n: 2);
}`
    const { diagnostics, symbols } = compile(source)
    expect(diagnostics).toEqual([])
    const [outer, inner] = symbols.filter(s => s.name === 'x')
    const starts = (uses: SourceSpan[]) => uses.map(span => span.start)
    expect(starts(outer.uses)).toEqual([source.indexOf('x + 1'), source.indexOf('x +=')])
    expect(starts(inner.uses)).toEqual([source.indexOf('x)')])
    expect(inner.scope.start).toBeGreaterThan(outer.scope.start)
    expect(inner.scope.end).toBeLessThan(outer.scope.end)
    expect(symbols.find(s => s.name === 'n')?.uses).toHaveLength(3)
    expect(symbols.find(s => s.name === 'count')).toMatchObject({
      signature: 'fn count(n: Int) -> Int', uses: [{ line: 1 }, { line: 5 }],
    })
  })
  it('recovers from incomplete statements while retaining later declarations for completion', () => {
    const source = 'spell A(t: Entity) {\n let x = ;\n let y = t.position;\n let z = y.\n'
    const result = invalid(source, 'E_SYNTAX')
    expect(result.symbols.map(s => s.name)).toEqual(['A', 't', 'y'])
    expect(result.diagnostics[0].span).toMatchObject({ line: 2, column: 10, endColumn: 11 })
    expect(result.diagnostics.at(-1)?.span).toMatchObject({ start: source.length, end: source.length })
    expect(compile(source)).toEqual(result)
  })
  it('keeps warnings, removes unreachable basic blocks and type-checks dead statements', () => {
    const result = compile('spell A() { if true { return; } else { return; } let x = 0; }')
    expect(result.diagnostics).toMatchObject([{ severity: 'warning', code: 'W_UNREACHABLE' }])
    expect(result.ir?.functions[0].blocks).toHaveLength(3)
    invalid('spell A() { return; let broken = 1 + true; }', 'E_OPERATOR')
  })
})

describe('static errors', () => {
  it.each([
    ['', 'E_ENTRY'],
    ['fn only() {}', 'E_ENTRY'],
    ['spell A() {} spell B() {}', 'E_ENTRY'],
    ['spell A(x: Int) {}', 'E_ENTRY'],
    ['spell A() -> Bool { return true; }', 'E_ENTRY'],
    ['spell A() {} fn f(x: Int, x: Float) {}', 'E_DUPLICATE'],
    ['spell A() {} fn vec3() {}', 'E_DUPLICATE'],
    ['spell A() {} fn f(x: Int) -> Int { if x > 0 { return x; } }', 'E_RETURN'],
    ['spell A() { return 2; }', 'E_RETURN'],
    ['spell A() { /*', 'E_COMMENT'],
    ['spell A() { 💫 }', 'E_CHAR'],
    ['spell A() { let a = 2e-; }', 'E_NUMBER'],
    ['spell A() { let a = 1e999; }', 'E_NUMBER'],
    ['spell A() { let a = 1__0; }', 'E_NUMBER'],
    ['spell A() { let a = 3 }', 'E_SYNTAX'],
    ['spell A() { let a: Number = 2; }', 'E_TYPE_NAME'],
    ['spell A() { let a = []; }', 'E_INFER'],
    ['spell A() { let a = [[1]]; }', 'E_ARRAY'],
    ['spell A() { let a = [1, false]; }', 'E_TYPE'],
    ['spell A() { [1][2.5] = 1; }', 'E_TYPE'],
    ['spell A() { let a = [1]; a.push(2.5); }', 'E_TYPE'],
    ['spell A() { let a = [1]; a = [2]; }', 'E_IMMUTABLE'],
    ['spell A() { let a = 1; let a = 2; }', 'E_DUPLICATE'],
    ['spell A() { var a = 1; a += 1.5; }', 'E_TYPE'],
    ['spell A() { var a: Int = 1.5; }', 'E_TYPE'],
    ['spell A() { if 0 {} }', 'E_TYPE'],
    ['spell A() { while true { parallel for i in 0..1 { break; } } }', 'E_BREAK'],
    ['spell A() { for i in 0..2 {} wait_ticks(i); }', 'E_NAME'],
    ['spell A() { for i in 2 {} }', 'E_ITERABLE'],
    ['spell A() { for i in 1.0..3 {} }', 'E_TYPE'],
    ['spell A() { A(); }', 'E_CALL'],
    ['spell A() { let x = wait_ticks(1); }', 'E_VOID'],
    ['spell A() { let x = vec3(0,1,2).constructor; }', 'E_FIELD'],
    ['spell A() { let x = vec3(0,1,2).__proto__; }', 'E_FIELD'],
    ['spell A() { let x = vec3(1, 2); }', 'E_ARITY'],
    ['spell A() { vec3(x: 1, x: 2, z: 3); }', 'E_ARGUMENT'],
    ['spell A() { vec3(z: 3, 2, 1); }', 'E_ARGUMENT'],
    ['spell A() { let bad = 2.0 % 1.0; }', 'E_OPERATOR'],
    ['spell A() { let bad = vec2(1, 2) * vec2(3, 4); }', 'E_OPERATOR'],
    ['spell A(t: Entity) { t.position = vec3(0, 0, 0); }', 'E_ASSIGN'],
    ['spell A(t: Entity) { on_collision(t, t); }', 'E_CALLBACK'],
    ['spell A(t: Entity) { t.on_collision(|e| e.nope); }', 'E_FIELD'],
    ['spell A() { mana_limit(); }', 'E_MANA'],
    ['spell A() { mana_limit(0); }', 'E_MANA'],
    ['spell A() { mana_limit(32769); }', 'E_MANA'],
    ['spell A() { mana_limit(1 + 2); }', 'E_MANA'],
    ['spell A() { if true { mana_limit(1); } }', 'E_MANA'],
    ['spell A() { mana_limit(42); mana_limit(42); }', 'E_MANA'],
  ])('rejects %s with %s', (source, code) => { invalid(source, code) })
})

describe('bounded compilation', () => {
  it('checks both sides of the integer precision boundary', () => {
    const limit = 1n << 4096n
    expect(compile('spell A(){ let n = ' + (limit - 1n) + '; }').ir).toBeDefined()
    invalid('spell A(){ let n = ' + limit + '; }', 'E_LIMIT')
  })
  it('bounds lexer, parser, deeply left-associated ASTs, repeated operands and diagnostic output', () => {
    invalid(' '.repeat(131073), 'E_LIMIT')
    invalid('('.repeat(32769), 'E_LIMIT')
    invalid('spell A(){' + '{'.repeat(2000), 'E_LIMIT')
    invalid('spell A(){let x = ' + '1+'.repeat(4000) + '1;}', 'E_LIMIT')
    invalid('spell A(){let a = [0; 4097];}', 'E_LIMIT')
    invalid('spell A(){let ' + 'a'.repeat(129) + ' = 1;}', 'E_LIMIT')
    expect(invalid('@'.repeat(2000), 'E_LIMIT').diagnostics.length).toBeLessThanOrEqual(65)
  })
  it('limits real captures while allowing unused enclosing bindings', () => {
    const names = Array.from({ length: 33 }, (_, i) => 'n' + i)
    const decls = names.map(name => 'let ' + name + ' = 1;').join('')
    const source = (n: number) => 'spell A(){' + decls + 'parallel for i in 0..2 { wait_ticks('
      + names.slice(0, n).join('+') + '); }}'
    expect(compile(source(32)).ir).toBeDefined()
    invalid(source(33), 'E_LIMIT')
  })
})
