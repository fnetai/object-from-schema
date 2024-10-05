# @fnet/object-from-schema

## Introduction

The `@fnet/object-from-schema` project is designed to assist users in generating YAML-formatted objects from a JSON schema. This tool is handy when you need to create structured data files with ease, especially if you want to include default values or use existing data as a reference. By guiding users through a series of prompts, the tool helps in crafting documents with detailed comments reflecting schema properties.

## How It Works

At its core, the project takes a JSON schema and optionally a reference object. It then engages the user through prompts based on the schema to gather input, thereby building the desired object. These inputs are collected recursively, allowing support for nested structures and complex conditions within the schema. The final output is a YAML document, complete with comments derived from the schema's descriptions and default values.

## Key Features

- **Schema-Based Input:** Users provide inputs via prompts tailored by the JSON schema, ensuring relevant and accurate data entry.
- **Support for Default Values:** If available, default values from a reference object or the schema itself can automatically populate fields, which can save time.
- **Recursive Structure Handling:** The tool handles nested objects and complex conditions, like `oneOf`, within schemas.
- **Multiple Output Formats:** Users can choose to export their data in `json`, `yaml`, or both formats, according to their needs.
- **Commented YAML Output:** Generated YAML includes comments that describe each field, aiding in understanding and future edits.

## Conclusion

`@fnet/object-from-schema` is beneficial for anyone needing to create well-structured YAML or JSON documents based on a predefined schema. By simplifying the data entry process and supporting detailed documentation through comments, it provides an efficient solution for working with structured data.