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
  `oneOf`, `anyOf`, `allOf`, conditions and dependencies, arrays, `$ref`, existing data given as
  `ref`, the output formats, which JSON Schema 2020-12 keywords are read and which are not, and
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
  - "Can object-from-schema write YAML with comments?"
  - "Which JSON Schema keywords does object-from-schema support?"
  - "Does object-from-schema support JSON Schema 2020-12?"
  - "How are oneOf and anyOf asked in the terminal?"
  - "How is an array asked in the terminal?"
  - "What is the difference between @fnet/prompt and @fnet/object-from-schema?"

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
  - "__skip"

  # Imperative/task forms
  - "Fill an object from a JSON Schema in the terminal"
  - "Call @fnet/object-from-schema from a flow"
  - "Create an input file for a project"
  - "Give a property a select through x-prompt"
  - "Use an existing file as the defaults"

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
| `enum` | a list to pick from (`select`) | the chosen text |

**The message** is the `description` of the property; without one it is
`Enter the value for <path>:`. `(required)` is added when the property is in `required`, and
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
| `enum`, `const` | the answer is one of the values, is the value |

**Leaving a question out.** A question that is not required shows
`Type "__skip" to skip this prompt.` Typing `__skip` gives `null` for that property. Enter on an
empty optional text gives `null` as well. The word works only where the question takes it as an
answer: a plain text. A number takes no letters, and a text with a `format` or a `pattern`
checks the word like any answer; see "Known faults".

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
| `choices` | the list of a `select` or `multiselect`; texts, or objects with `name` |
| `validate` | a function as a text; it takes the place of the checks made from the schema |
| `initial` | the default; `ref` and `default` of the schema are used when it is not given |
| any other key | passed on to the question (`hint`, `prefix`, `footer`, `enabled`, `disabled` …) |

For an array, `x-prompt` is read only as `type: multiselect` with `choices`: the array is then
one question, and the answer is the list of chosen names. Another type on an array (`list`,
for one) is not used; the array is asked item by item.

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
? Choose the option that best fits: …
  Option 1 (phone)
❯ Option 2 (email)
? Your email address (required) › a@b.c
```

```js
{ contact: { email: 'a@b.c' } }
```

`anyOf` asks `Choose the options that best fit:` as a multiselect and merges what the chosen
branches give (`{ identification: { passport: 'P123', idCard: 'ID9' } }`). `allOf` asks nothing
of its own: every part is walked, and `required` of each part holds for its properties.

A branch is labelled `Option <n> (<its first property>)`, or with the `$ref` it points to.

## Conditions and dependencies

**`if` / `then` inside `allOf`.** The properties named by `if` are asked first. Then the
condition is tried against the answers, and the properties that the matching `then` requires
are asked, as required. Properties that no matching branch requires are not asked.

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
`{ userType: 'company', companyName: 'Acme', taxId: 'T1' }`. The source tests `const`, `enum`,
`type` and `required` in a condition; `const` is the one that was run.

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
the result is `{ creditCard: false }`. The source reads `dependentSchemas` and the older
`dependencies` as well; they were not run for this document.

## Arrays

An array is asked item by item:

```text
Array constraints for tags:
Minimum items: 1
Maximum items: 5
Items must be unique
? Enter the value for tags[0]: › a
? Do you want to add another item to the array? (y/N)
```

- After each item the node asks whether to add another. Below `minItems` it does not ask and
  goes on to the next item; at `maxItems` it stops (both from the source).
- With `uniqueItems`, an item that is already there is refused, and the node offers to enter
  another.
- Items that are objects are walked like any object, so each item is a set of questions.
  Items can also be a `$ref`, `oneOf`, `anyOf` or `allOf`.

## `$ref`

| Form | Read from |
| --- | --- |
| `#/$defs/name`, `#/any/path` | the same schema |
| a file path | that file |
| `http://`, `https://` | that URL |

The first form was run; the file and URL forms are in the source (`src/resolveRef.js`) and were
not run. A schema may refer to itself (`data/test-7.yaml`: a group of commands holds groups of commands);
the node follows as deep as the answers go.

## Existing data: `ref`

`ref` turns the node from a form to fill into a form to edit. Every value in it is the default
of its question and is shown as `[Current: …]`; enter keeps it.

```text
fnet-object-from-schema --schema ./data/test-1.yaml --ref ./data/ref-user.yaml
✔ Your full name [Current: John Doe] · John Doe
✔ Your age [Current: 30] · 30
```

This is how `fnode input dev` works the second time: the file it wrote is the `ref` of the next
run.

## Which keywords are read

Read, and run for this document:

`type` (`object`, `array`, `string`, `integer`, `number`, `boolean`), `properties`, `required`,
`description`, `default`, `enum` of texts, `minLength`, `maxLength`, `pattern`, `format`,
`minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum`, `multipleOf`, `items`, `minItems`,
`maxItems`, `uniqueItems`, `oneOf`, `anyOf`, `allOf`, `if` / `then` inside `allOf`,
`dependentRequired`, `$ref`, `$defs`.

Not read today (`fnetai/object-from-schema#3`):

| Keyword | What happens |
| --- | --- |
| `title` | not used for the message or for the label of a branch |
| `additionalProperties`, `patternProperties` | an object that has only these, a map, asks nothing and returns `{}` |
| `prefixItems` | not read |
| `enum` and the constraints of `items` | not offered and not checked for an array of texts or numbers |
| `if` / `then` / `else` at the root of an object | no effect; inside `allOf` it works |
| `not` | ignored |
| `$anchor` | `$ref: "#name"` fails with `Reference #name not found in schema` |

## Known faults

Measured with 0.1.25; tracked in `fnetai/object-from-schema#2` and `#4`.

| What you see | Why | Until it is mended |
| --- | --- | --- |
| `Value must be of type: integer. (received: "2")` at an `enum` of numbers; the question never closes | the select gives the choice as a text, and the type check refuses it | write the enum as texts, or leave `enum` out and use `minimum` / `maximum` |
| the result holds `JavaScript` where the schema allows `javascript` | `value` of an `x-prompt` choice is not used; the answer is the `name` | give choices whose `name` is the value |
| a number left empty is `0` | the number question answers `0` for nothing, and takes no letters, so `__skip` cannot be typed | none: an optional number gets a value |
| an optional text with `format`, `minLength` or `pattern` refuses enter, and refuses `__skip` too | the check runs on the empty answer and on the word `__skip` | none: the field has to be given a valid value |
| a schema whose root is an array returns `{ "": [...] }` | the root is treated as a property with no name | wrap the array in an object |
| `TypeError: Cannot read properties of undefined (reading 'length')` | an array without `items` (only `prefixItems`) becomes a multiselect with no choices | give the array `items` |
| `const` is asked, and `Unknown JSON Schema type: undefined` is printed | a `const` without `type` is treated as a text to type | add `type` and `default` with the same value |
| a `oneOf` branch that is a text or a number returns `{}` | only object branches are walked | make each branch an object |
| an optional array asks for an item | there is no question before the first item | none: the array gets at least one item |
| `__back` does nothing | each question is run on its own, so there is no question to go back to | none |
| an optional text left empty is `null` | the empty answer is kept as `null`, not left out | remove `null` values from the result |

## What this document was checked with

`@fnet/object-from-schema` 0.1.25 (the `main` branch, built with the Flownet CLI 1.28.0), with
`@fnet/prompt` 0.2.16, on Node.js 24.12 and macOS. The schemas in `data/` and a set of small
schemas for single keywords were run in a pseudo terminal; the call from a flow was built with
`fnet build` and run on Bun 1.4.5. Where the source and a run disagreed, the run is what is
written.
