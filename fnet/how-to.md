# Developer Guide for `@fnet/object-from-schema`

## Overview

The `@fnet/object-from-schema` library simplifies the generation of objects adhering to a specified JSON Schema. Its main purpose is to create YAML or JSON formatted outputs by guiding users through schema-based inputs, automatically incorporating predefined defaults or existing references. This is particularly useful for generating configuration files or data entry forms governed by a schema, without manually inputting every detail.

## Installation

To install the library, use either npm or yarn:

```bash
npm install @fnet/object-from-schema
```

or

```bash
yarn add @fnet/object-from-schema
```

## Usage

The core function of the `@fnet/object-from-schema` library is `index`, which enables you to generate an object formatted as JSON or YAML from a given JSON Schema. You can also include default values through a reference object.

### Example Usage

First, import the library in your JavaScript file:

```javascript
import objectFromSchema from '@fnet/object-from-schema';
```

#### Basic Example

Suppose you have a JSON schema and want to generate a configuration file in YAML format:

```javascript
const schema = {
  type: "object",
  properties: {
    name: { type: "string", description: "Your name" },
    age: { type: "number", description: "Your age", default: 30 },
    email: { type: "string", description: "Your email address" }
  },
  required: ["name", "email"]
};

// Call the function with the schema, optional ref object, and desired format
objectFromSchema({ schema, format: "yaml" })
  .then(yamlOutput => {
    console.log(yamlOutput);
  })
  .catch(error => {
    console.error('Error creating object from schema:', error);
  });
```

#### With Reference Object

You can also use an existing reference to prepopulate some of the fields:

```javascript
const ref = {
  name: "John Doe",
  email: "john.doe@example.com"
};

// Generate YAML output with reference values
objectFromSchema({ schema, ref, format: "yaml" })
  .then(yamlOutput => {
    console.log(yamlOutput);
  })
  .catch(error => {
    console.error('Error creating object from schema:', error);
  });
```

This will prompt for missing or optional fields not filled by the ref object.

## Examples

### JSON Output

Generate an object in JSON format:

```javascript
objectFromSchema({ schema, format: "json" })
  .then(jsonOutput => {
    console.log(jsonOutput);
  });
```

### Handling `oneOf` and Nested Objects

The function can manage nested properties and schemas with `oneOf`:

```javascript
const complexSchema = {
  type: "object",
  properties: {
    address: {
      type: "object",
      properties: {
        street: { type: "string", description: "Street address" },
        city: { type: "string", description: "City" }
      }
    },
    contact: {
      oneOf: [
        { properties: { phone: { type: "string", description: "Phone number" }}},
        { properties: { email: { type: "string", description: "Email address" }}}
      ]
    }
  }
};

// Use the schema
objectFromSchema({ schema: complexSchema, format: "yaml" })
  .then(yamlOutput => {
    console.log(yamlOutput);
  });
```

## Acknowledgement

This library does not require specific acknowledgements but was developed using well-established JavaScript practices and libraries for YAML manipulation and user prompting.