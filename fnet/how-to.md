# Developer Guide for @fnet/object-from-schema

## Overview

The `@fnet/object-from-schema` library assists developers in generating YAML documents based on a provided JSON schema. This tool enables automatic population of a YAML structure by leveraging user inputs, with support for default values and structured prompts based on schema definitions like `oneOf`, `anyOf`, and `allOf`. The library also supports optional customization of input types via schema attributes.

## Installation

To install the `@fnet/object-from-schema` library, use either npm or yarn:

```bash
npm install @fnet/object-from-schema
```

or

```bash
yarn add @fnet/object-from-schema
```

## Usage

This library centers around an asynchronous function that processes a JSON schema to produce structured outputs. The outputs can be formatted as YAML, JSON, or both.

### Basic Example

Here is a step-by-step guide to using `@fnet/object-from-schema`:

```javascript
import objectFromSchema from '@fnet/object-from-schema';

// Define a sample JSON schema
const schema = {
  type: "object",
  properties: {
    name: {
      type: "string",
      description: "Your full name"
    },
    age: {
      type: "integer",
      description: "Your age"
    },
    subscribe: {
      type: "boolean",
      description: "Subscribe to newsletter?"
    }
  },
  required: ["name", "age"]
};

async function generateObject() {
  try {
    const result = await objectFromSchema({
      schema,
      format: "yaml" // Output format can be "json", "yaml", or "all"
    });
    console.log(result);
  } catch (error) {
    console.error("Error generating object:", error);
  }
}

generateObject();
```

### Advanced Usage

The function allows using a `ref` object to set default values for the schema properties, making it easy to revise existing configurations. Here's how you might use this feature:

```javascript
const refObject = {
  name: "John Doe",
  age: 30,
  subscribe: false
};

async function generateWithDefaults() {
  const result = await objectFromSchema({
    schema,
    ref: refObject, // Provide the reference object for defaults
    format: "json"
  });

  console.log("Generated Object:", result);
}

generateWithDefaults();
```

The library seamlessly facilitates generating schema-driven objects with options to match specific nested and complex schema requirements.

## Acknowledgement

Special thanks to the open-source community whose contributions help simplify schema-driven object generation.