---
tags:
  - object-from-schema
  - flownet
  - index
  - json-schema
  - terminal

summary: |
  The index for `@fnet/object-from-schema` (repo `fnetai/object-from-schema`): the Flownet node
  that takes a JSON Schema, asks for each value in a terminal and returns the object. It names
  the reference document and the schemas the node is tried with.

queries:
  # Questions
  - "What is the fnetai/object-from-schema repo?"
  - "Where is the documentation of @fnet/object-from-schema?"
  - "Where are example schemas for @fnet/object-from-schema?"
  - "Which version of @fnet/object-from-schema do these documents describe?"

  # Noun/keyword phrases
  - "Index of @fnet/object-from-schema documents"
  - "fnetai/object-from-schema documents"

  # Imperative/task forms
  - "Find the document for asking for an object by a schema"
---

# `@fnet/object-from-schema`

The Flownet node that fills an object from a JSON Schema: give it the schema (and the data
there already is, if any), it asks for each value in a terminal with `@fnet/prompt` and returns
the object, as JSON or as YAML with comments. The Flownet CLI uses it for `fnode input` and
`fnet input`.

The documents describe `@fnet/object-from-schema` 0.2.0, built with the Bun runtime and
`@fnet/schema` 0.1.x (local tests run with `fnode build && bun test`); the reference says where
0.1.27, 0.1.26, and 0.1.25 differ.

## Documents

| Document | Holds |
| --- | --- |
| `expert/reference/object-from-schema.md` | the reference: what the node is for, where Flownet uses it, the call (function, flow step, command line), how the schema is walked, the question made for each type, `x-prompt`, `oneOf` / `anyOf` / `allOf`, conditions and dependencies, arrays, maps, `$ref`, existing data (`ref`), the output formats, which JSON Schema keywords are read and which are not, known faults |

## Schemas to try

`data/` holds the schemas the node is tried with. `frun test` builds the node and runs the
first seven, one after another, in the terminal.

| File in `data/` | Shows |
| --- | --- |
| `test-1.yaml` | text, integer with a default, boolean |
| `test-2.yaml`, `test-3.yaml`, `test-4.yaml` | `oneOf`, `anyOf`, `allOf` |
| `test-5.yaml`, `test-6.yaml` | `$ref` to `$defs` |
| `test-7.yaml` | a schema that refers to itself: lists of commands and groups of commands |
| `test-string-constraints.yaml`, `test-numeric-constraints.yaml` | `format`, `minLength`, `pattern`, `minimum`, `multipleOf` |
| `test-array-handling.yaml` | arrays of texts, numbers and objects; `minItems`, `maxItems`, `uniqueItems` |
| `test-conditional.yaml`, `test-dependencies.yaml` | `if` / `then` inside `allOf`; `dependentRequired` |
| `test-x-prompt.yaml`, `test-multiselect.yaml`, `test-prompt-types.yaml` | `x-prompt` |
| `test-values.yaml` | an `enum` of numbers, `const`, an optional number, `prefixItems`, a `oneOf` branch that is one value, `x-prompt` choices with a `value` |
| `test-keywords.yaml` | `title`, `not`, an `enum` and a `minimum` on the items of an array, maps (`additionalProperties`, `patternProperties`), `if` / `then` / `else` at the root, `$anchor`, a `oneOf` of `$ref`s |
| `test-root-array.yaml` | a schema whose root is an array |
| `ref-user.yaml`, `ref.yaml`, `ref-project.yaml` | existing data, given as `ref` |

## Related

- `fnetai/prompt`, `.justai/expert/reference/prompt.md`: the node that asks each question; the
  prompt types and options that `x-prompt` can name
