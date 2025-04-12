# @fnet/object-from-schema

A utility for generating structured objects from JSON schemas with interactive prompts.

## Overview

`@fnet/object-from-schema` is a powerful tool that allows you to create or update objects based on JSON Schema definitions. It provides an interactive command-line interface that guides users through the process of entering data according to the schema's structure and constraints.

## Features

- **Schema-Driven Input**: Generate objects that conform to JSON Schema specifications
- **Interactive Prompts**: User-friendly command-line prompts for data entry
- **Reference Objects**: Use existing objects as a starting point for updates
- **Validation**: Comprehensive validation based on JSON Schema constraints
- **Format Support**: Handles various data formats (email, URI, date, etc.)
- **Complex Schemas**: Support for nested objects, arrays, oneOf, anyOf, allOf, and more
- **Navigation**: Ability to go back to previous prompts and change answers
- **Multiple Output Formats**: Generate output in JSON, YAML, or both

## Installation

```bash
npm install @fnet/object-from-schema
# or
yarn add @fnet/object-from-schema
```

## Usage

### Basic Usage

```javascript
import objectFromSchema from '@fnet/object-from-schema';

// Generate an object from a schema
const result = await objectFromSchema({
  schema: './path/to/schema.yaml',
  format: 'json' // or 'yaml' or 'all'
});

console.log(result);
```

### With Reference Object

```javascript
import objectFromSchema from '@fnet/object-from-schema';

// Update an existing object based on a schema
const result = await objectFromSchema({
  schema: './path/to/schema.yaml',
  ref: './path/to/existing-object.yaml', // or an object directly
  format: 'json'
});

console.log(result);
```

### CLI Usage

```bash
fnode cli --schema ./path/to/schema.yaml [--ref ./path/to/existing-object.yaml] [--format json|yaml|all]
```

## Supported Schema Features

- **Types**: string, number, integer, boolean, array, object, null
- **Formats**: email, uri, date, date-time, time, ipv4, ipv6, etc.
- **Constraints**:
  - String: minLength, maxLength, pattern
  - Number: minimum, maximum, exclusiveMinimum, exclusiveMaximum, multipleOf
  - Array: minItems, maxItems, uniqueItems
  - Object: minProperties, maxProperties
- **Composition**: oneOf, anyOf, allOf
- **Conditionals**: if/then/else
- **Dependencies**: dependentRequired, dependentSchemas
- **References**: $ref (local, remote, and file references)

## Examples

### Person Schema

```yaml
type: object
properties:
  name:
    type: string
    description: "Full name"
  age:
    type: integer
    description: "Age in years"
    minimum: 0
  email:
    type: string
    format: email
    description: "Email address"
  address:
    type: object
    properties:
      street:
        type: string
      city:
        type: string
      zipCode:
        type: string
    required: ["street", "city"]
required: ["name", "email"]
```

### Contact Schema with oneOf

```yaml
type: object
properties:
  name:
    type: string
    description: "Contact name"
  contactMethod:
    oneOf:
      - type: object
        properties:
          email:
            type: string
            format: email
        required: ["email"]
      - type: object
        properties:
          phone:
            type: string
            pattern: "^\\d{10}$"
        required: ["phone"]
required: ["name", "contactMethod"]
```

## Dependencies

- `@fnet/yaml`: For YAML processing with extended capabilities
- `@fnet/prompt`: For interactive command-line prompts

## License

MIT
