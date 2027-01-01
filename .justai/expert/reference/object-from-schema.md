---
tags:
  - object-from-schema
  - flownet
  - json-schema
  - terminal
  - cli
  - prompt
  - reference

summary: |
  The reference for `@fnet/object-from-schema`: the Flownet node that takes a JSON Schema, asks
  for each value in a terminal and returns the object. It covers what the node is for, where
  Flownet uses it (`fnode input`, `fnet input`), the call as a function, as a flow step and from
  the command line, how the schema is walked, the question made for each type, `x-prompt`,
  `oneOf`, `anyOf`, `allOf`, conditions and dependencies, arrays, maps (`additionalProperties`),
  `$ref`, existing data given as `ref`, the output formats, which JSON Schema 2020-12 keywords are read and which are not, and
  the known faults.

queries:
  # Questions
  - "What is @fnet/object-from-schema?"
  - "How do I ask the user for an object that a JSON Schema describes?"
  - "How do I ask for a whole config in a flow without writing each question?"
  - "What does fnode input do?"
  - "How is a .fnet input file created from the input schema of a project?"
  - "How does object-from-schema decide which question to ask for a property?"
  - "What is x-prompt in a JSON Schema?"
  - "How do I change the question of one property of a schema?"
  - "How do I edit an existing object with object-from-schema?"
  - "How do I go back to the question before in object-from-schema?"
  - "How do I leave an optional question out?"
  - "Why is an optional field missing from the result?"
  - "Can object-from-schema write YAML with comments?"
  - "Which JSON Schema keywords does object-from-schema support?"
  - "Does object-from-schema support JSON Schema 2020-12?"
  - "How are oneOf and anyOf asked in the terminal?"
  - "How is an array asked in the terminal?"
  - "How do I ask for a map of names and values, such as env?"
  - "How are additionalProperties and patternProperties asked?"
  - "How does if then else of a JSON Schema change the questions?"
  - "Is the title of a property used in the question?"
  - "What is the difference between @fnet/prompt and @fnet/object-from-schema?"
  - "Can @fnet/object-from-schema ask an MCP client or an A2A agent?"
  - "How does object-from-schema batch questions behind globalThis[Symbol.for('fnet.asker')]?"

  # Noun/keyword phrases
  - "@fnet/object-from-schema"
  - "object from schema"
  - "schema driven prompts"
  - "JSON Schema to terminal questions"
  - "x-prompt"
  - "schema ref format"
  - "fnode input"
  - "fnet input"
  - ".fnet/<name>.fnet"
  - "YAML with comments from a schema"
  - "additionalProperties"
  - "patternProperties"
  - "if then else in a schema"
  - "$anchor"
  - "__skip"

  # Imperative/task forms
  - "Fill an object from a JSON Schema in the terminal"
  - "Call @fnet/object-from-schema from a flow"
  - "Create an input file for a project"
  - "Give a property a select through x-prompt"
  - "Use an existing file as the defaults"
  - "Ask for the entries of an env object"
  - "Require a property only when another has a value"

  # Symptoms
  - "Value must be of type: integer. (received: \"2\")"
  - "an enum of numbers cannot be answered"
  - "the result has the name of the choice and not its value"
  - "an optional number becomes 0"
  - "an optional field with a format cannot be left empty"
  - "TypeError: Cannot read properties of undefined (reading 'length') with prefixItems"
  - "a root array comes back as an object with an empty key"
  - "Reference #address not found in schema"
  - "Unknown JSON Schema type: undefined, falling back to 'input'."
  - "an object with additionalProperties comes back empty"
  - "an array inside an object comes back as [null]"
  - "a oneOf branch that is a $ref asks nothing"
  - "Cannot read properties of undefined (reading '$ref')"
---

# `@fnet/object-from-schema`

`@fnet/object-from-schema` fills an object from a JSON Schema. Give it the schema, and the data
there already is, if any. It asks for each value in a terminal, one question after another, and
returns the object.

```js
import objectFromSchema from '@fnet/object-from-schema';

const config = await objectFromSchema({
  schema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Your name' },
      plan: { type: 'string', description: 'Which plan?', enum: ['free', 'pro'], default: 'free' }
    },
    required: ['name']
  }
});
```

```text
? Your name (required) › Ada
? Which plan? [Current: free] …
❯ free
  pro
```

```js
{ name: 'Ada', plan: 'free' }
```

## What it is for

A program often needs more than one answer: a whole object, with texts, numbers, choices, lists
and objects inside objects. Written by hand that is a question for each value, each with its
type, its default and its checks. A JSON Schema already says all of that. The node reads the
schema and asks the questions that follow from it; the author writes the schema and nothing
else.

It is the second of Flownet's two nodes for interaction in a terminal:

| Node | Asks |
| --- | --- |
| `@fnet/prompt` | one question, or a list of questions the author wrote |
| `@fnet/object-from-schema` | the questions a schema implies; each one is asked through `@fnet/prompt` |

The schema is JSON Schema 2020-12, chosen for what it can express. Not all of it is read yet;
"Which keywords are read" says what is and what is not.

## Where Flownet uses it

| Where | What it does |
| --- | --- |
| `fnode input [name]`, `fnet input [name]` | reads the `input:` schema of the project file, asks for the values and writes `.fnet/<name>.fnet` as YAML with comments. When the file exists, its values are the defaults, so the command also edits it |
| `fservice manifest` | asks for the manifest of a service, and edits an existing one (`ref`) |
| `fnode deploy` / `fnet deploy` to npm | when the target has no config file yet, asks for it by the schema of the npm target and writes `.fnet/<name>.fnet` |

`fnode input` in short: a node declares its input as a schema, and the CLI turns that schema
into a set of questions and a file of answers, with no code written for it.

## The call

One argument, an object:

| Key | Value | Meaning |
| --- | --- | --- |
| `schema` | an object, a file path or a URL | the JSON Schema. A path or URL is read with `@fnet/yaml`, so the file may be YAML or JSON |
| `ref` | an object, a file path or a URL | existing data; its values are the defaults of the questions |
| `format` | `json` (default), `yaml`, `all` | what is returned |

| `format` | Returns |
| --- | --- |
| `json` | the object |
| `yaml` | a YAML text: the `description` of a property as a comment above it, its `default` as a comment after the value |
| `all` | `{ json: <object>, yaml: <text> }` |

```yaml
#Your full name
name: Ada
#Your age
age: 25 #Default: 25
```

The comments are written for the properties of the root and of objects written in place; a
property reached through `$ref` gets none.

**From a flow.** There is no step key of its own; the node is called like any published node.
The build adds the dependency.

```yaml
main:
  steps:
    - ask:
        call: npm:@fnet/object-from-schema
        args:
          schema:
            type: object
            properties:
              name:
                type: string
                description: Your name
              plan:
                type: string
                description: Which plan?
                enum: [free, pro]
                default: free
            required: [name]
          ref:
            name: Ada
        result: answer            # { name: "Ada", plan: "pro" }

    - finish:
        return: v::answer
```

`schema` can be a path as well (`schema: ./schemas/user.yaml`), and `format: yaml` gives the
text to write to a file.

**From the command line.** The package installs `fnet-object-from-schema`:

```text
fnet-object-from-schema --schema ./user.yaml --ref ./user.existing.yaml --format yaml
```

Like every question of `@fnet/prompt`, these need a terminal.

## How the schema is walked

The node goes through the schema from the root, depth first, in the order the properties are
written. What it meets decides what it does:

| The schema says | The node |
| --- | --- |
| `type: object` with `properties` | goes into it and walks each property |
| `type: array` with `items` | asks for the items one by one |
| `additionalProperties` as a schema, `patternProperties` | asks for entries: a name, then its value |
| `oneOf` | asks which one (a select), then walks that branch |
| `anyOf` | asks which ones (a multiselect), walks each chosen branch and merges the results |
| `allOf` | walks every part and merges the results |
| `$ref` | puts the schema it points to in its place and goes on |
| anything else | asks one question: a leaf |

## The question for a leaf

**The prompt type** follows the type of the property:

| Schema | Question | Value |
| --- | --- | --- |
| `type: string` | a line of text (`input`) | text |
| `type: integer`, `type: number` | a number (`numeral`) | number |
| `type: boolean` | yes or no (`confirm`) | `true` or `false` |
| `enum` | a list to pick from (`select`) | the chosen member of the enum, with its type (the number `2`, not the text `"2"`) |
| `const` | not asked | the value of `const` |

**The message** is the `description` of the property, or its `title` when it has no
description; without either it is `Enter the value for <path>:`. `(required)` is added when the property is in `required`, and
`[Current: <value>]` when there is a default.

**The default** is the value in `ref` if there is one, otherwise `default` of the schema. Enter
alone takes it.

**The check** runs when the answer is submitted. A wrong answer shows the reason and the
question stays open.

| Keyword | Checked |
| --- | --- |
| `required` | the answer is not empty |
| `minLength`, `maxLength`, `pattern` | texts |
| `format` | `email`, `uri` / `url`, `date` (`YYYY-MM-DD`), `date-time`, `time`, `ipv4`, `ipv6`; another format prints a warning and is not checked |
| `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum`, `multipleOf` | numbers |
| `enum` | the answer is one of the values |
| `not` | the answer does not fit the schema written there: `not: { enum: [admin, root] }` refuses `admin` with `Value must not be one of: admin, root.` It is read for the keywords of this table |

**Leaving a question out.** A question that is not required may be left empty or skipped with
`Ctrl+O` (in a terminal) or by typing `__skip` (also works in a pipe for text-like prompts). The
key is **omitted** from the result — and deleted if it was present in `ref` — unless the schema
itself allows `null` (`type` includes `"null"`, `const: null`, `enum` includes `null`, or
`nullable: true`), in which case it is written as `null`. A required question refuses an empty
answer with `This field is required.`

## The keys: go back (`Shift+Tab`), leave out (`Ctrl+O`)

In an interactive terminal, each prompt shows only the keys that apply in its footer:

| Key | Action |
| --- | --- |
| `Shift+Tab` | Go back to the previous question (single or multiple steps back). What you typed is offered again when you return — including the raw text typed before `x-prompt.result` — **except** for secret (`password`, `invisible`) questions, which are never stored or offered again. Back and skip render a neutral muted mark (`↩` / `↷`) instead of a red cross. |
| `Ctrl+O` | Leave an optional question out (omits the key, or clears an existing `ref` value; writes `null` only if the schema allows `null`). `Ctrl+O` is used rather than `Ctrl+X`, which Enquirer binds to `toggleCursor`. |

In a pipe (non-TTY), no key hints are printed in the footer. Word commands work on text-like
prompts:

- `__skip` leaves an optional question out (intercepted before `validate`, `result`, and coercion).
  On a required question it is treated as a normal answer and validated. Note: Enquirer's
  `NumberPrompt` ignores non-numeric characters, so for an optional number without a default send an
  empty line (or use `Ctrl+O` in a TTY).
- `__back` goes back on non-secret text prompts (`input`, `text`, `list`). It is **ignored** on
  secret (`password`, `invisible`) prompts so a password equal to `__back` is accepted literally;
  use `Shift+Tab` in a TTY to go back from a secret.

Both `Shift+Tab` and `Ctrl+O` work in macOS PTYs and Windows 11 ConPTY.

## `x-prompt`: the question, written by hand

A property can say how it wants to be asked. `x-prompt` is not a JSON Schema keyword; other
tools ignore it.

A text is the message:

```yaml
name:
  type: string
  x-prompt: What should we call you?
```

An object sets options of the question. Its keys are those of a question of `@fnet/prompt`:

```yaml
age:
  type: integer
  minimum: 0
  x-prompt:
    message: How old are you?
    initial: 30
    validate: "(value) => value >= 18 ? true : 'You must be at least 18 years old'"

favoriteColor:
  type: string
  enum: [red, green, blue]
  x-prompt:
    message: Pick your favorite color
    hint: Choose the color that makes you happy
    prefix: "🎨"

newsletter:
  type: boolean
  x-prompt:
    type: toggle
    enabled: "Yes"
    disabled: "No"

skills:
  type: array
  items:
    type: string
  x-prompt:
    type: multiselect
    message: Select your skills
    choices: [javascript, python, ruby]
```

| Key | Meaning |
| --- | --- |
| `message` | the question; `(required)` and `[Current: …]` are still added |
| `type` | the prompt type: `input`, `password`, `confirm`, `toggle`, `select`, `text` … |
| `choices` | the list of a `select` or `multiselect`; texts, or objects with `name` (what is shown) and `value` (what the result holds) |
| `validate` | a function as a text; it takes the place of the checks made from the schema |
| `result` | a function (or function as a text) that transforms the typed answer once before storing it |
| `styles` | an object mapping Enquirer style slots to color/modifier names or dot-chains (`cyan`, `bold.blue`, `dim`, `bgRed.white`, `noop`, etc.), functions, or boolean `enabled`/`visible`; unknown or invalid names throw a clear `Error` |
| `initial` | the default; `ref` and `default` of the schema are used when it is not given |
| any other key | passed on to the question (`hint`, `prefix`, `footer`, `enabled`, `disabled` …) |

An array or object with `x-prompt` is asked as **one question** in these cases:

- On an **array**: `type: list`, `type: multiselect` (with `choices`, `items.enum`, or
  `items.items.enum`), or any `x-prompt` that sets both `type` and `result`.
- On an **object / map**: any `x-prompt` that sets both `type` and `result` (including `input`,
  with no special case for `additionalProperties`).

`type: input` without `result` still asks item by item (array) or entry by entry (object).

```yaml
args:
  type: array
  items: { type: string }
  x-prompt:
    type: input
    message: "Arguments (separated by spaces):"
    result: "(r) => r ? r.split(' ') : []"

env:
  type: object
  additionalProperties: { type: string }
  x-prompt:
    type: input
    message: "Environment (KEY=VALUE, separated by spaces):"
    result: "(r) => Object.fromEntries((r || '').split(' ').filter(l => l.includes('=')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))"
```

## `oneOf`, `anyOf`, `allOf`

```yaml
contact:
  oneOf:
    - type: object
      properties:
        phone: { type: string, description: Your phone number }
      required: [phone]
    - type: object
      properties:
        email: { type: string, description: Your email address }
      required: [email]
```

```text
? Choose the option for contact: …
  Option 1 (phone)
❯ Option 2 (email)
? Your email address (required) › a@b.c
```

```js
{ contact: { email: 'a@b.c' } }
```

The question is the `description` of the property that holds the `oneOf`, or its `title`
(`payment: { description: "How do you pay?", oneOf: [...] }` asks `How do you pay?`). Without
either it is `Choose the option for <path>:`, and at the root of the schema, where there is no
path, `Choose the option that best fits:`.

`anyOf` asks the same way (`Choose the options for <path>:`, at the root
`Choose the options that best fit:`) as a multiselect and merges what the chosen
branches give (`{ identification: { passport: 'P123', idCard: 'ID9' } }`). `allOf` asks nothing
of its own: every part is walked, and `required` of each part holds for its properties.

A branch is labelled `Option <n> (<description>)`: the `description` of the branch, or its
`title`, or the names of its properties, or its type.

A branch need not be an object:

- One that is a text, a number, a yes or no, an `enum` or a `const` is asked just like a property
  with that schema: with its `description`, `x-prompt`, checks, and the list of its `enum` (in a
  pipe the text of the choice is taken as well).
- One that is an array is asked as an array property is, and the array is the value:
  `{ pay: ['A'] }`.
- `type: null` asks nothing more: choosing it gives `null`.
- In a list (`items: { oneOf: [...] }`) the answer is required, unless the branch allows `null`.

When `ref` holds a value of another kind than the chosen branch (an array or a text, and the
object branch is chosen), it is not used.

When the property is optional, `Ctrl+O` at the choice leaves the whole property out.

A branch can be a `$ref`. It is then the schema it points to: that schema's `description` or
`title` is the label (the `$ref` itself when it has neither), and its properties are what is
asked.

```yaml
payment:
  oneOf:
    - $ref: "#/$defs/card"        # title: Card
    - $ref: "#bank"               # $anchor: bank, title: Bank transfer
```

```text
? Choose the option for payment: …
❯ Option 1 (Card)
  Option 2 (Bank transfer)
```

## Conditions and dependencies

**`if` / `then` inside `allOf`.** Properties are sorted into three groups:
1. Properties read by an `if` and named by no other element's `then` or `else` are asked in the first walk, in the order of `properties`, whether required or not.
2. Properties named by a `then` or `else` (and not required by the schema) are asked only when that branch holds, also when a later `if` reads them. So conditions can be chained: `kind` decides whether `provider` is asked, and `provider` whether `region` is. A property in `then` or `else` that is also required by the schema is asked in the first walk.
3. Properties named by none of `if`, `then`, or `else` are ordinary properties and are asked in the first walk.

```yaml
type: object
properties:
  userType: { type: string, enum: [individual, company], description: Type of user }
  companyName: { type: string, description: Company name }
  taxId: { type: string, description: Company tax ID }
  firstName: { type: string, description: First name }
required: [userType]
allOf:
  - if:
      properties: { userType: { const: company } }
      required: [userType]
    then:
      required: [companyName, taxId]
```

Choosing `company` asks for the company name and the tax ID and returns
`{ userType: 'company', companyName: 'Acme', taxId: 'T1' }`. Conditions are evaluated with
`@fnet/schema` (`conditionHolds`), so keywords such as `minimum`, `pattern`, `not`, and nested
objects are checked (a property named by `if` that is absent, `undefined`, or `null` unless the
condition admits `null` makes the condition not hold).

**`if` / `then` / `else` at the root of an object.** A property that `then` or `else` names
(in `required` or in `properties`) is asked after the others, when it is known which of the two
holds. The branch that holds decides: what it requires is asked as required, and what it says
about a property is added to what the schema says. A property that only the other branch
names is still a property of the schema, so it is asked last, as the schema has it.

```yaml
type: object
properties:
  country: { type: string, enum: [US, NL] }
  zip: { type: string }
  postcode: { type: string }
if:
  properties: { country: { const: US } }
then:
  required: [zip]
else:
  required: [postcode]
```

```text
✔ Enter the value for country: · NL
✔ Enter the value for postcode: (required) · 1011AB
✔ Enter the value for zip: ·
{ country: 'NL', postcode: '1011AB' }
```

With `US` it is `zip` that is required and asked first. To ask a property only in one case,
write it in `properties` of `then` or `else` and not in those of the schema: a branch's own
properties are asked only when that branch holds.

The two forms differ in one thing. Inside `allOf`, a group-2 property (named only by a branch and
not required by the schema) is not asked when no matching branch names it; at the root it is
asked, as optional. Ordinary properties named by none of `if`, `then`, or `else` are asked in
the first walk in both forms.

**`dependentRequired`.** The properties that depend on another are asked only when that one has
a value that counts as yes:

```yaml
properties:
  creditCard: { type: boolean, description: Pay with credit card? }
  cardNumber: { type: string, description: Credit card number }
dependentRequired:
  creditCard: [cardNumber]
```

With `creditCard: true` the card number is asked as required; with `false` it is not asked and
the result is `{ creditCard: false }`. A dependent field is asked as the property it is: by
its `description`, with the question of its type and with its checks, also inside an object
that is itself a property.

```text
✔ Pay with credit card? (y/N) · true
Because "creditCard" is present, "cardNumber" is also required.
✔ Credit card number (required) · 4111
``` The source reads `dependentSchemas` and the older
`dependencies` as well; they were not run for this document.

## Arrays

An array is asked item by item (unless it has a single-question `x-prompt` above):

- If an optional array (no `minItems > 0`) is empty or absent in `ref`, the node asks
  `Add an item to <label>? (y/N)` first; declining omits the field (or returns `[]` when `ref` had
  an empty array or when the schema's root is an array).
- If an array already has items in `ref`, those items are preserved; the node prints a summary
  (`tags already has 2 item(s): a, b`, or item count only when the items are secret) and asks
  `Do you want to add another item to <label>? (y/N)`.

```text
tags: Tags (between 1-5 unique tags)
Array constraints for tags:
Minimum items: 1
Maximum items: 5
Items must be unique
? Enter the value for tags[0]: › a
? Do you want to add another item to tags? (y/N)
```

- The first line is the `description` of the array, or its `title`; an array with neither
  starts with its constraints, or with its first item.

- After each item the node asks whether to add another. Below `minItems` it does not ask and
  goes on to the next item; at `maxItems` it stops (both from the source).
- With `uniqueItems`, an item that is already there is refused, and the node offers to enter
  another.
- An item is held to its schema as a property is. `enum` makes each item a select, and
  `minimum`, `pattern`, `format` and the other checks of a leaf are run on it:
  `ports[0]: Input must be greater than or equal to 1024.`
- Items that are objects are walked like any object, so each item is a set of questions.
  Items can also be a `$ref`, `oneOf`, `anyOf` or `allOf`, or arrays themselves
  (`Enter the value for list[0][0]:`, result `[['A']]`). A `$ref` to one value (a text, a
  number, a yes or no) is asked as that value.
- An array given by position (`prefixItems`) asks one question for each place, each of them
  required: `point: { type: array, prefixItems: [{ type: number }, { type: number }] }` gives
  `[1.5, 2]`. An array with neither `items` nor `prefixItems` is asked as a list of texts.
- A schema whose root is an array returns the array.

## Maps: `additionalProperties`, `patternProperties`

A map is an object whose names the schema does not list: the schema says what a value is, and
the one who answers gives the names. `env` is the usual one.

```yaml
env:
  type: object
  additionalProperties:
    type: string
```

```text
✔ Do you want to add an entry to env? (y/N) · true
✔ Name of the entry in env: · NODE_ENV
✔ Enter the value for env.NODE_ENV: (required) · production
✔ Do you want to add another entry to env? (y/N) · false
{ env: { NODE_ENV: 'production' } }
```

Each entry is a yes or no, a name and a value. Enter at the first question leaves the map
empty (`{}`), which is what the node returned for a map before it read these keywords.

- **The value** is asked by its schema like any property: a text, a number with a `minimum`,
  an `enum`, an object with properties of its own, an array.
- **`patternProperties`** gives a schema by the shape of the name. The first pattern that
  fits the name decides; a name that fits none takes `additionalProperties`. With
  `additionalProperties: false` such a name is refused: `The name must match one of: ^[a-z]+$`.
  With nothing said about other names, their value is asked as a text.
- **The name** must not be empty and must not be there already (`env already has NODE_ENV.`).
  `propertyNames` is checked for it (`pattern` and `maxLength` were run; `minLength` and
  `enum` go the same way). A name may hold a dot (`a.b`).
- **`minProperties`, `maxProperties`.** Below the least number the next entry is asked without
  the yes or no; at the most the node stops asking.
- The entries come after the `properties` of the same object.
- `additionalProperties: true`, or leaving it out, describes no entry and asks nothing.
- Entries that `ref` already holds are kept as they are; they are not asked again.

## `$ref`

| Form | Read from |
| --- | --- |
| `#/$defs/name`, `#/any/path` | the same schema |
| `#name` | the schema inside the same schema that has `$anchor: name` |
| a file path | that file |
| `http://`, `https://` | that URL |

The first two forms were run; the file and URL forms are in the source (`src/resolveRef.js`) and were
not run. A schema may refer to itself (`data/test-7.yaml`: a group of commands holds groups of commands);
the node follows as deep as the answers go.

## Existing data: `ref`

`ref` turns the node from a form to fill into a form to edit. Every scalar value in it is the
default of its question and is shown as `[Current: …]`; enter keeps it. Secret fields
(`password`, `invisible`) never echo `[Current: …]`.

```text
fnet-object-from-schema --schema ./data/test-1.yaml --ref ./data/ref-user.yaml
✔ Your full name [Current: John Doe] · John Doe
✔ Your age [Current: 30] · 30
```

- **Optional fields:** pressing `Ctrl+O` (or typing `__skip` on text-like prompts) clears an
  existing optional field and deletes it from the result (or sets it to `null` if the schema allows
  `null`).
- **Arrays:** existing items in `ref` are kept rather than overwritten at item `0`. The node prints
  how many items exist (and previews non-secret primitives; secret items show count only) and asks
  `Do you want to add another item to <label>? (y/N)`.
- **Single-question `result` fields with an existing array/object:** a single-line prompt cannot
  pre-fill the existing structure, so the prompt shows a safe summary — `[Enter keeps: 2 items]`
  for arrays, or key names only (`[Enter keeps: API_TOKEN, MODE]`) for objects, never values (and
  hidden for secrets). Pressing Enter on an empty line keeps the existing value untouched without
  running `result`; pressing `Ctrl+O` clears it.

This is how `fnode input dev` works the second time: the file it wrote is the `ref` of the next
run.

## Which keywords are read

Read, and run for this document:

`type` (`object`, `array`, `string`, `integer`, `number`, `boolean`), `properties`, `required`,
`title`, `description`, `default`, `enum`, `minLength`, `maxLength`, `pattern`, `format`,
`minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum`, `multipleOf`, `not`, `items`,
`minItems`, `maxItems`, `uniqueItems`, `prefixItems`, `additionalProperties`,
`patternProperties`, `propertyNames`, `minProperties` and `maxProperties` of a map, `const`,
`oneOf`, `anyOf`, `allOf`, `if` / `then` / `else` at the root of an object, `if` / `then`
inside `allOf`, `dependentRequired`, `$ref`, `$anchor`, `$defs`.

Not read today (`fnetai/object-from-schema#3`):

| Keyword | What happens |
| --- | --- |
| `type` as a list (`[string, "null"]`) | the question is a line of text, with `Unknown JSON Schema type` printed |
| `not` on an object or an array | ignored; `not` is read for one value only |
| `contains`, `unevaluatedProperties`, `readOnly`, `examples`, `$dynamicRef` | ignored |

The last two rows are from the source; they were not run one by one.

## Known faults

Tracked in `fnetai/object-from-schema#3` and remaining edge cases:

| What you see | Why | Until it is mended |
| --- | --- | --- |
| `dependentRequired` reads truthy values rather than property presence | `false`, `0`, or `""` does not trigger dependent fields | kept for compatibility with existing schemas |
| typing `__skip` in a piped `number` / `numeral` prompt is swallowed by Enquirer's `NumberPrompt` | Enquirer rejects non-numeric keypresses on number prompts | send an empty line (no default) or use `Ctrl+O` in a TTY |

## When a host supplies an asker

When a host program (such as an MCP server or an A2A agent built by the Flownet CLI) installs an
`AsyncLocalStorage` at `globalThis[Symbol.for('fnet.asker')]` whose store provides
`{ version: 1, ask(questions, options) }`, `@fnet/object-from-schema` routes its questions through
that store instead of the terminal. It only reads the symbol and never imports `node:async_hooks`,
so browser builds stay free of Node built-ins. This needs `@fnet/object-from-schema` 0.2.2 or later
and a host that installs the asker: a Flownet CLI newer than 1.77.1.

- **One form per object:** before walking an object's properties, eligible plain fields of that
  object (texts, numbers, booleans, selects, autocompletes, multiselects) are asked together as
  one question list named by their property keys, keeping `title`, `description`, and numeric
  bounds (`float: false`, `min`, `max`). Nested objects, maps, arrays, `oneOf`/`anyOf`/`allOf`,
  deferred `if`/`then`/`else` and `allOf` fields, dependency targets, secrets, and dynamic
  `x-prompt` fields (with `skip`, function `initial`/`choices`, or context-reading
  `validate`/`result`) stay outside the batch and are asked as the walk reaches them.
- **Optional fields (`omit: true`):** every call to `store.ask` passes `{ omit: true }` (and
  `about` when there are waiting notes or an object header). An optional field with no `initial`
  that the client leaves out is absent from the returned answers (neither `validate` nor `result`
  runs), so optional booleans, numbers, enums, and lists are omitted from the result object (or
  set to `null` when the schema allows `null`) instead of receiving `false`, `0`, the first
  choice, or `[]`.
- **Context and notes (`about`):** each object batch sends `about` with waiting notes and the
  object path and title/description (`db: Database`, `e[0]: Entry`; omitted for an untitled root
  with no notes). `message` and `description` stay those of the schema, and `description` is left
  out when `message` already uses that same description. Notes left after the last question (such
  as a `minProperties` warning) are sent to `console.warn` instead of stdout.
- **Back is disabled:** `__back` is treated as an ordinary literal answer, and terminal key hints
  (`Shift+Tab`, `Ctrl+O`) are not added to the footer.
- **Secrets stay refused:** secret fields (`password`, `invisible`, `subtype: 'password'`) are
  never batched, never carry a `ref` value in `initial`, and keep the host's `PROMPT_NOT_ASKED`
  refusal without leaking the secret value or name.

## Changed in 0.2.2

- Called inside a tool, a resource or a skill of a program built by a Flownet CLI newer than 1.77.1,
  it asks the client (an agent, or the person behind it) instead of the terminal: one form per object
  (see "When a host supplies an asker").
- In a terminal and with piped input nothing changed: the questions, keys and answers are those of
  0.2.1.

## Changed in 0.2.1

- Single-value, `enum`, `const` and `x-prompt` branches in `oneOf` and `anyOf` are now asked as
  ordinary properties (with their `description`, checks, `enum` select list, and `x-prompt`), and
  empty answers inside an array are refused instead of producing `null`.
- A `ref` value whose kind does not match the chosen `oneOf` / `anyOf` branch (such as an array
  or scalar when choosing an object branch) is ignored rather than spread into the object.

## Changed in 0.2.0

For anyone upgrading from 0.1.27:

- **Empty optional fields are omitted** instead of written as `null` (and deleted when cleared in
  `ref`), unless the schema itself allows `null`.
- **Navigation works:** `Shift+Tab` goes back (restoring what was typed, except for secrets) and
  `Ctrl+O` skips or clears an optional question. Key hints appear only in a TTY; `__back` is
  ignored on secrets, and `__skip` runs before validation and `result`.
- **Arrays preserve `ref` data and ask before starting empty optional arrays:** existing items are
  kept with `Do you want to add another item to <label>?`, and empty optional arrays ask
  `Add an item to <label>?` first. Secret item summaries show only the count.
- **Single-question `x-prompt` (`fnetai/object-from-schema#7`):** `type: list`, `type: multiselect`
  (with `choices` or `items.enum`), and any `x-prompt` with both `type` and `result` on an array
  or object/map are asked as one question. Pressing Enter on an empty line keeps an existing
  array/object in `ref` without calling `result` (shown as `[Enter keeps: …]`).
- **Labels:** object items in arrays and `oneOf`/`anyOf` branches keep dotted paths (`list[0].a`,
  `o.a`); plain values inside `oneOf` ask `Enter the value for <path>:`; duplicate-item retries no
  longer expose internal retry numbers in messages.
- **`x-prompt.styles` (`fnetai/object-from-schema#13`):** color/modifier names and dot-chains now
  work (including `data/test-prompt-types.yaml`); unknown or invalid styles throw a clear `Error`.
- **Arrays inside a choice or an array:** an array chosen in `oneOf` / `anyOf`, or reached by a
  `$ref` in `items`, is the value itself (`{ pay: ['A'] }`); it came back as
  `{ pay: { pay: ['A'] } }`. An array of arrays is asked; it stopped with a `TypeError`.
- **Non-cloneable values in `ref`** (such as functions) are left as-is instead of throwing.
- **`frun test`** runs `fnode build` and `bun test`.

## Mended in 0.1.26

These hold for 0.1.25 and before, and are gone in 0.1.26
(`fnetai/object-from-schema#2`; the five rows after those were found while the keywords of
`fnetai/object-from-schema#3` were added; the last three are from `fnetai/object-from-schema#4`):

| What you saw in 0.1.25 | Now |
| --- | --- |
| `Value must be of type: integer. (received: "2")` at an `enum` of numbers; the question never closed | the answer is the number |
| the result held `JavaScript` where the schema allows `javascript` (`value` of an `x-prompt` choice was not used) | the result holds the value |
| a number left empty was `0` | a required number is asked again; an optional one is `null` |
| an optional text with `format`, `minLength` or `pattern` refused enter and `__skip` | both leave it out |
| a schema whose root is an array returned `{ "": [...] }` | it returns the array |
| `TypeError: Cannot read properties of undefined (reading 'length')` for an array without `items` | `prefixItems` is asked by position; an array without either is a list of texts |
| `const` was asked, and `Unknown JSON Schema type: undefined` was printed | the value is taken without a question |
| a `oneOf` branch that is a text or a number returned `{}` | the branch is asked as one question |
| an array of texts or numbers inside an object came back as `[null]`: `{ a: { tags: [null] } }` | the items are kept |
| a property whose name has a dot (`"dotted.key"`) came back as `null` | the answer is kept |
| a `oneOf` or `anyOf` branch written as a `$ref` asked nothing and returned `{}` | the schema it points to is asked |
| `Cannot read properties of undefined (reading '$ref')` for a `oneOf` item of an array that points anywhere but `#/$defs/...` | every form of `$ref` is read there |
| an array whose `items` is a `$ref` to a number or a text returned `[{}]` | the item is asked as that value |
| `Choose the option that best fits:` and `Do you want to add another item to the array?` did not say what they were about; the `description` of an array or of a `oneOf` property was never shown | the question names its property, or is its `description` |
| a dependent field was asked as `Enter value for cardCVV (required):`, as a text whatever its type; inside a nested object its checks were not run | it is asked as the property it is |
| an error wrote the constraint out after the message: `(constraint: string constraints: {"minLength":8,...})` | the message, and what was received |

## Read from 0.1.26

These keywords were not read in 0.1.25 and before, and are read from 0.1.26 on
(`fnetai/object-from-schema#3`):

| Keyword | In 0.1.25 | Now |
| --- | --- | --- |
| `title` | not used | the message of a property without `description`, the label of a branch without one |
| `additionalProperties` as a schema, `patternProperties` | a map asked nothing and returned `{}` | the entries are asked: a name, then its value |
| `enum` and the constraints of `items` | each item was a free text, not checked | the item is a select, or is checked like a property |
| `if` / `then` / `else` at the root of an object | a branch that only says `required` had no effect: every property was asked as optional. A branch with `properties` of its own was asked | the branch that holds says what is required, also for the properties of the schema |
| `not` | ignored | checked for one value |
| `$anchor` | `Reference #name not found in schema` | `$ref: "#name"` finds the schema |

## Changed in 0.1.27

- Validation, condition evaluation (`conditionHolds`), and local `$ref` / `$anchor` resolution
  now use `@fnet/schema` (`buildSchemaModel`, `check`, `checkFormat`, `resolveLocalRef`,
  `formatFaultLines`) without refusing schemas via `inspectSchema`.
- Error messages use `formatFaultLines(..., { mode: 'pipeline' })` (first fault per question)
  and no longer append `(received: ...)`, so typed values on password prompts are never echoed.
  `"This field is required."` is unchanged.
- `allOf` with `if` partitions properties into three groups (read by `if` and not owned by another
  element's `then`/`else`, deferred branch-only optional including chained conditions, and
  ordinary properties), removing the hardcoded `userType` exception.
- Local `$ref` caching is now scoped per root schema, and relative file `$ref` caching uses the
  resolved absolute path (avoiding cross-schema and cross-`cwd` collisions in the same process).
- **Kept compatible with 0.1.26:** `format: "url"` (checked as `uri`, including inside `not` and
  `if`), `format: "time"` short forms (`14:30`, `14:30:00`), `format: "date-time"` short forms
  (`2026-01-01`, `2026-12-28 10:00`), invalid `pattern` regexes and uncompilable `$ref`/`not`
  (drop only that keyword, warn once, keep checking the rest), uncheckable `not` subschemas
  (e.g. unknown `format`, `title`, `contentEncoding`), `$anchor` fallback outside standard paths
  (e.g. `components:`), and `not` naming forbidden `enum` / `const` values (`must not be one of: ...`
  / `must not be ...`).
- **Newly refused:** invalid calendar/clock values such as `25:99` (`time`), `2026-02-31` and
  `Dec 28, 2026` (`date-time`), `999.1.1.1` (`ipv4`), `a..b@c.de` (`email`), and invalid `uuid` /
  `hostname`.
- **Newly accepted:** `14:30:00Z` (`time`), `::1` (`ipv6`), and `0.3` for `multipleOf: 0.1`.
- **Conditions now enforced:** `minimum`, `pattern`, `not`, `$ref`, boolean `if: true`/`false`,
  and nested object checks inside `if` (unanswered/`null` values still fail unless admitted by
  the condition, and are stripped before evaluating `not: { required: [...] }`).
- **Known pre-existing fault:** `data/test-prompt-types.yaml` passes string `styles` values
  (`"cyan"`) directly to Enquirer and throws a `TypeError`.

## Local verification (`bun test`)

Run `fnode build && bun test` locally to verify all scripted PTY transcripts against the `0.2.0`
baseline (`test/baseline-0.2.0.json`), the three-group `allOf`/`if` cases, `@fnet/schema`
compatibility rules, and `test/v020.test.js` (invariants, navigation, single-question `x-prompt`,
and style resolution).

## What this document was checked with

`@fnet/object-from-schema` 0.2.0 (built with the Bun runtime and `@fnet/schema` 0.1.x), compared
side-by-side against published 0.1.27 from npm (`test/baseline-0.1.26.json` is retained for history).
All 20 `data/test-*.yaml` schemas (plus paired `ref-user.yaml` and `ref-project.yaml` runs) were
exercised in a pseudo terminal via `bun test`.
