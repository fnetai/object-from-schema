# Developer Guide: `@fnet/object-from-schema`

## 1. Overview
The `@fnet/object-from-schema` library is designed to facilitate the creation of objects from JSON schemas with additional support for custom input types through user prompts. The core functionality allows developers to generate YAML or JSON outputs based on a schema, with the capability to incorporate default values from a reference object. The primary exported function, `index`, is designed to handle nested structures, optional fields, and the `oneOf` schema directive with support for commenting in YAML outputs.

## 2. Installation
To install the `@fnet/object-from-schema` library, use npm or yarn:

```bash
npm install @fnet/object-from-schema
```

or

```bash
yarn add @fnet/object-from-schema
```

## 3. Usage
The main entry point for using the `@fnet/object-from-schema` library is through the `index` function. This function takes a schema, an optional reference object, and an output format to generate a structured result based on user inputs, as shown below:

```javascript
import generateObject from '@fnet/object-from-schema';

const schema = {
  type: "object",
  properties: {
    name: { type: "string", description: "Enter your name", default: "John Doe" },
    age: { type: "integer", description: "Enter your age" },
  },
  required: ["name"]
};

(async () => {
  const yamlOutput = await generateObject({
    schema: schema,
    format: "yaml"  // Choose between 'json', 'yaml', or 'all'
  });

  console.log(yamlOutput);
})();
```

## 4. Examples

### Basic Example
Given a simple schema, generate an object:

```javascript
import generateObject from '@fnet/object-from-schema';

const schema = {
  type: "object",
  properties: {
    username: { type: "string", description: "Enter your username" },
    password: { type: "string", description: "Enter your password" },
    newsletter: { type: "boolean", description: "Subscribe to newsletter?", default: true }
  },
  required: ["username", "password"]
};

(async () => {
  const output = await generateObject({
    schema: schema
  });

  console.log(output); // JS object in JSON format
})();
```

### Using a Reference Object
You can provide default values using a reference object:

```javascript
import generateObject from '@fnet/object-from-schema';

const schema = {
  type: "object",
  properties: {
    email: { type: "string", description: "Enter your email" },
    notifications: { type: "boolean", description: "Enable notifications?", default: false }
  },
  required: ["email"]
};

const ref = {
  email: "user@example.com"
};

(async () => {
  const yamlOutput = await generateObject({
    schema: schema,
    ref: ref,
    format: "yaml"
  });

  console.log(yamlOutput); // YAML with default from ref
})();
```

## 5. Acknowledgement
We acknowledge the developers and contributors of the underlying libraries used in this project, including `yaml`, which handles YAML manipulation and parsing, and Enquirer for prompt management. Their contributions are foundational for the functionality provided in this library.