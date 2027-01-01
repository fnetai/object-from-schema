# @fnet/object-from-schema

## Introduction

`@fnet/object-from-schema` is a utility that assists users in generating structured data objects that are compliant with a specified JSON schema. This tool facilitates users by interactively gathering input through prompts, using the schema to ensure validation and format. It can be especially beneficial for those needing to create JSON or YAML configurations based on predefined standards.

## How It Works

The tool operates by reading a JSON schema—either from a file, URL, or directly provided object—and guides the user to input data that conforms to this schema. By using dynamic prompts, it supports complex schema structures such as `oneOf`, `anyOf`, `allOf`, and conditional schemas like `if/then/else`. If a reference (`ref`) object is provided, its values are used as defaults, aiding users in completing similar forms more efficiently.

## Key Features

- **Interactive Prompts**: Collects user input interactively, ensuring data validity according to the schema.
- **Complex Schema Handling**: Supports advanced JSON Schema features like `oneOf`, `anyOf`, `allOf`, dependencies, and conditional logic (`if/then/else`).
- **Custom Prompts**: Allows customization of prompts using attributes like `x-prompt`.
- **Validation**: Enforces schema-based validation, ensuring the input data meets all constraints.
- **Schema and Reference Loading**: Loads schemas and reference data from various sources, including files and URLs.
- **Host Asker Integration**: When run inside an active `AsyncLocalStorage` at `globalThis[Symbol.for('fnet.asker')]` (such as an MCP tool or A2A skill), plain fields of each object are batched into one form call with `{ omit: true }`, Back is disabled (`__back` is literal text), notes and constraints are forwarded into prompt messages/descriptions instead of `console.log`, and password fields keep `PROMPT_NOT_ASKED`.
- **Output Formats**: Generates data in JSON or YAML format, or both, based on the user's preference.

## Conclusion

`@fnet/object-from-schema` is a practical tool for users needing to generate valid structured data from a JSON schema. By ensuring compliance through guided input collection, it simplifies the creation of schema-based configurations, making it easier for users to adhere to standards in their data formats.