import { Type, type Static, type TSchema } from 'typebox'
import { Value } from 'typebox/value'

interface SchemaIssue { path: string[]; message: string }

class SchemaValidationError extends Error {
  readonly issues: SchemaIssue[]
  constructor(issues: SchemaIssue[]) {
    super(issues.map(issue => `${issue.path.join('.') || 'input'}: ${issue.message}`).join('; '))
    this.name = 'SchemaValidationError'
    this.issues = issues
  }
}

export function parseSchema<T extends TSchema>(schema: T, raw: unknown): Static<T> {
  const value = Value.Default(schema, structuredClone(raw))
  if (!Value.Check(schema, value)) {
    throw new SchemaValidationError([...Value.Errors(schema, value)].map(error => ({
      path: error.instancePath.split('/').filter(Boolean), message: error.message,
    })))
  }
  return value as Static<T>
}

/** Pi's Google-compatible string enum shape, built with its TypeBox version. */
export function StringEnum<T extends readonly string[]>(values: T, options?: { description?: string; default?: T[number] }) {
  return Type.Unsafe<T[number]>({ type: 'string', enum: [...values], ...options })
}
