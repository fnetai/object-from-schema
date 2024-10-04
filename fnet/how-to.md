# Developer Guide for @fnet/object-from-schema

## Overview

The `@fnet/object-from-schema` library is a powerful tool for developers looking to dynamically generate YAML or JSON objects based on defined JSON schemas. Primarily, it assists in generating and filling out complex objects by leveraging JSON schema definitions. This can be particularly useful in settings where you need structured data input from users or configuration files.

### Core Features:
- **JSON Schema Parsing:** Generate input prompts and construct YAML/JSON objects based on schema definitions.
- **Ref Support:** Integrate existing configuration (ref) as defaults for the schema.
- **YAML and JSON Output:** Convert the generated objects to YAML/JSON format with detailed comments.
- **Interactive Prompts:** Use interactive prompts to guide users through input collection.

## Installation

Install the library using npm or yarn. Ensure you have Node.js and npm/yarn installed:

```bash
npm install @fnet/object-from-schema
```

or using yarn:

```bash
yarn add @fnet/object-from-schema
```

## Usage

### Basic Usage

The main entry point for the library is the `index` function, which is accessible as the default export. Here's how you use it:

```javascript
import objectFromSchema from '@fnet/object-from-schema';

// Example schema
const schema = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'Your name' },
    age: { type: 'integer', description: 'Your age' },
  },
  required: ['name'],
};

(async () => {
  try {
    const yamlOutput = await objectFromSchema({
      schema,
      format: "yaml"
    });

    console.log(yamlOutput);
  } catch (error) {
    console.error("Error generating object:", error);
  }
})();
```

### Functions

#### `index({ schema, ref, format = "json" })`

- **Parameters:**
  - `schema`: A JSON schema (either a string representing a file path/URL or an object).
  - `ref`: (Optional) A reference object or file path/URL to use for default values.
  - `format`: (Optional, Default: "json") Determines the output format, can be "json", "yaml", or "all".

- **Returns:** A promise that resolves into a string (YAML or JSON) or an object containing both.

- **Throws:** Errors when loading schemas or invalid formats are provided.

## Directives Handling

In the code, any line containing the comment directive `// @howto: <explanation>` is included here to provide additional explanations for developers. This section's detailed explanations are visible within the implemented examples or usage only when pertinent to the public API.

## Examples

### Example 1: Generate an Object with Default Values

```javascript
const schema = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Enter the title', default: 'Default Title' },
    count: { type: 'integer', description: 'Enter the count' },
  },
  required: ['title'],
};

const refObject = { count: 5 };

// Generates YAML based on the schema and defaults
const yamlOutput = await objectFromSchema({
  schema,
  ref: refObject,
  format: "yaml"
});
console.log(yamlOutput);
```

### Example 2: Handling `oneOf` Options

```javascript
const schemaWithOneOf = {
  type: 'object',
  properties: {
    setting: { type: 'string', description: 'General setting' },
  },
  oneOf: [
    {
      properties: {
        typeA: { type: 'string', description: 'Type A setting' },
      }
    },
    {
      properties: {
        typeB: { type: 'integer', description: 'Type B setting' },
      }
    }
  ]
};

const output = await objectFromSchema({
  schema: schemaWithOneOf,
  format: "json"
});
console.log(output);
```

## Common Issues and Troubleshooting

1. **Error: Failed to load or parse the schema**
   - Double-check the path/URL provided for the schema or ref. Ensure it's accessible and in the correct format.

2. **Invalid format provided**
   - Ensure the `format` argument is one of "json", "yaml", or "all".

## Advanced Topics

### Customizing Prompts and Default Values

Through the schema, subtypes for enhanced input types are configurable:
- `subtypes`: Allow customizations like `password` for secure prompts or `multiselect` for list selections, enhancing user interaction based on schema fields.

### Optimization Tips

- When dealing with large schemas or references, ensure network/file accesses are optimized (e.g., caching schemas if fetched frequently).

The library emphasizes flexibility with its ability to adapt JSON schemas into interactive prompts rapidly, making it a