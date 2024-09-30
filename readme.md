# @fnet/object-from-schema

The `@fnet/object-from-schema` project is focused on offering a user-friendly way to generate and manage configuration files in YAML format using predefined JSON schemas. Below, we explain its main purposes and functionalities from the perspective of an end-user.

## Main Purpose

**Generate YAML Documents:** This project aims to help users create YAML documentation files by leveraging JSON schemas. It reduces the complexity involved in manually editing YAML files and ensures consistency by adhering to given schemas.

## Key Functionalities

### **Flexible Input Collection**

- **Proactive User Prompts:** The tool prompts users to input values for each property defined in the provided JSON schema. It makes the interaction intuitive by providing descriptions and default values (if available), and it can handle complex schema elements such as nested objects and required fields.

- **Support for Default Values:** When a reference object or file (referred to as `ref`) is provided, the tool utilizes the values from this reference as defaults during its interactive prompts. This approach can be particularly useful for configurations that evolve over time but maintain a base structure.

### **Schema Handling**

- **Nested Schema Support:** The tool comprehensively handles nested schemas, allowing users to traverse and input values for deeply nested properties without confusion.

- **OneOf Selection:** For schemas that contain `oneOf` elements, the tool intelligently prompts the user to select one of the options, ensuring valid configurations based on the user's selection.

### **Output Formatting**

- **YAML Output:** The primary output of the tool is a YAML document. This document is not only formatted according to the schema but also enriched with useful comments derived from the schema's descriptions and default values, making the YAML file more understandable and maintainable.

- **Multiple Formats:** While the default output is a YAML string, the tool can also produce the configuration in JSON format or provide both formats as required by the user.

## How It Works

1. **Schema Loading:** Users provide a JSON schema directly or through a file/URL. The tool parses and validates this schema.
  
2. **Reference Loading:** Optionally, users can provide a reference configuration (ref), which the tool uses to prepopulate inputs.

3. **User Interaction:** The tool prompts the user interactively to collect necessary values as per the schema, supporting detailed descriptions and required inputs.

4. **YAML Construction:** Once all inputs are collected, it converts the data into a YAML format, adding comments and defaults for better clarity.

5. **Output Generation:** Finally, it outputs the resulting YAML document or provides it in the desired format (YAML string, JSON object, or both).

In summary, the `@fnet/object-from-schema` project simplifies the creation and management of YAML configuration files through an intuitive and interactive process guided by JSON schemas. It ensures valid, consistent, and well-documented configuration outputs, reducing manual errors and enhancing maintainability.