# @fnet/object-from-schema Developer Guide

## Overview
The `@fnet/object-from-schema` library is designed for developers who need to generate YAML or JSON formatted objects from a given JSON schema. This library simplifies the process by leveraging interactive user prompts for input values and supports complex schema features such as `oneOf`, `anyOf`, `allOf`, conditional schemas (`if`/`then`/`else`), and dependencies, along with the ability to use default values from reference objects.

Key features include:
- Full JSON Schema validation (string, number, array, object constraints)
- Support for complex schemas (oneOf, anyOf, allOf, if/then/else, dependencies)
- Custom prompt types via x-prompt attribute
- Reference resolution (local, remote, file)
- Interactive navigation between prompts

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
Below is a step-by-step guide on using `@fnet/object-from-schema` to generate a YAML or JSON object based on a provided JSON schema.

### Basic Example
To generate an object from a schema, you can call the main function exported by the library. Here’s a simple use case:

```javascript
import objectFromSchema from '@fnet/object-from-schema';

const schema = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'Name of the person' },
    age: { type: 'number', description: 'Age of the person' },
  },
  required: ['name']
};

const ref = {
  name: 'John Doe'
};

(async () => {
  const result = await objectFromSchema({ schema, ref, format: 'yaml' });
  console.log(result); // Outputs a YAML string with comments
})();
```

### Using a Reference Object
The function can accept a reference object that provides default values for the schema properties, allowing easy overriding and default value usages:

```javascript
const ref = {
  name: 'Alice'
};

const result = await objectFromSchema({ schema, ref, format: 'json' });
console.log(result); // Outputs a JSON string with default values applied
```

### Output Formats
The library supports different output formats through the `format` option:
- `json`: Returns the result in JSON format.
- `yaml`: Returns the result in YAML format.
- `all`: Returns both formats.

```javascript
const result = await objectFromSchema({ schema, format: 'all' });
console.log(result.json); // JSON format output
console.log(result.yaml); // YAML format output
```

## Advanced Features

### Custom Prompt Types with `x-prompt`

The library supports customizing the prompt experience using the `x-prompt` attribute in your JSON Schema. This allows you to specify the prompt type, message, and other options.

#### Basic Usage

```javascript
const schema = {
  type: 'object',
  properties: {
    name: {
      type: 'string',
      description: 'Name of the person',
      x-prompt: 'What is your name?' // Simple string for custom message
    },
    favoriteColor: {
      type: 'string',
      enum: ['red', 'green', 'blue', 'yellow'],
      description: 'Favorite color',
      x-prompt: {
        type: 'select', // Use select prompt type
        message: 'Choose your favorite color:',
        choices: ['red', 'green', 'blue', 'yellow']
      }
    }
  }
};
```

#### Available Prompt Types

The library supports various prompt types from Enquirer through `@fnet/prompt`:

- `input`: Standard text input (default for string)
- `password`: Masked text input
- `number`: Numeric input (default for number/integer)
- `confirm`: Yes/No confirmation (default for boolean)
- `select`: Single option selection from a list
- `multiselect`: Multiple option selection from a list
- `text`: Multi-line text input
- `list`: Comma-separated list input
- `toggle`: On/Off toggle switch

#### Advanced Configuration

```javascript
const schema = {
  type: 'object',
  properties: {
    skills: {
      type: 'array',
      items: {
        type: 'string'
      },
      description: 'Your skills',
      x-prompt: {
        type: 'multiselect',
        message: 'Select your skills:',
        choices: [
          { name: 'JavaScript', value: 'javascript' },
          { name: 'Python', value: 'python' },
          { name: 'Java', value: 'java' },
          { name: 'C++', value: 'cpp' },
          { name: 'Ruby', value: 'ruby' }
        ],
        hint: 'Space to select, Enter to submit',
        prefix: '🔧'
      }
    }
  }
};
```

### Conditional Schemas with `if`/`then`/`else`

The library supports conditional schemas using the `if`/`then`/`else` keywords:

```javascript
const conditionalSchema = {
  type: 'object',
  properties: {
    userType: {
      type: 'string',
      enum: ['individual', 'company'],
      description: 'Type of user'
    },
    firstName: { type: 'string', description: 'First name' },
    lastName: { type: 'string', description: 'Last name' },
    ssn: { type: 'string', description: 'Social Security Number' },
    companyName: { type: 'string', description: 'Company name' },
    taxId: { type: 'string', description: 'Tax ID' }
  },
  required: ['userType'],
  allOf: [
    {
      if: {
        properties: { userType: { const: 'individual' } }
      },
      then: {
        required: ['firstName', 'lastName', 'ssn']
      }
    },
    {
      if: {
        properties: { userType: { const: 'company' } }
      },
      then: {
        required: ['companyName', 'taxId']
      }
    }
  ]
};
```

### Dependencies

The library supports dependencies using the `dependencies` or `dependentRequired` keywords:

```javascript
const dependenciesSchema = {
  type: 'object',
  properties: {
    creditCard: {
      type: 'boolean',
      description: 'Do you want to pay with credit card?'
    },
    cardNumber: {
      type: 'string',
      description: 'Credit card number'
    },
    expirationDate: {
      type: 'string',
      description: 'Expiration date'
    },
    cvv: {
      type: 'string',
      description: 'CVV code'
    }
  },
  required: ['creditCard'],
  dependentRequired: {
    creditCard: ['cardNumber', 'expirationDate', 'cvv']
  }
};
```

## Examples

### Example with `oneOf`

```javascript
const schemaWithOneOf = {
  type: 'object',
  oneOf: [
    {
      properties: {
        type: { const: 'student' },
        grade: { type: 'number', description: 'Grade of the student' }
      },
    },
    {
      properties: {
        type: { const: 'teacher' },
        subject: { type: 'string', description: 'Subject taught by the teacher' }
      },
    },
  ],
};

const result = await objectFromSchema({ schema: schemaWithOneOf, format: 'yaml' });
console.log(result); // Outputs YAML with the selected option
```

### Example with `anyOf`

```javascript
const schemaWithAnyOf = {
  type: 'object',
  anyOf: [
    { properties: { skill: { type: 'string', description: 'A skill' } } },
    { properties: { hobby: { type: 'string', description: 'A hobby' } } }
  ],
};

const result = await objectFromSchema({ schema: schemaWithAnyOf, format: 'json' });
console.log(result); // Outputs JSON with multiple selected options
```

## Acknowledgements

This library makes use of the following packages:

- `@fnet/yaml`: For YAML document construction and manipulation
- `@fnet/prompt`: For interactive command-line prompts (based on Enquirer)
- `Enquirer`: For the underlying prompt types and interactive UI

Many thanks to the developers of these packages for their contributions to simplifying YAML manipulations and interactive command-line interfaces in JavaScript.
