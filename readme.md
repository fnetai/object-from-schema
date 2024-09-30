# @fnet/object-from-schema

This project is designed to **generate a JSON object based on a provided JSON schema**, leveraging **custom attributes** to enhance the user input experience. The primary functionality revolves around a single asynchronous function which prompts the user for inputs in an interactive manner, ensuring that the final JSON object conforms to the provided schema. Below, we explain the main features and capabilities of the project from an end-user's perspective.

### Main Features

1. **Custom Attribute Handling**:
    - The system not only respects standard JSON schema attributes but also supports custom attributes such as `subtype` to provide specialized input types, for instance, password fields.

2. **Dynamic Input Prompts**:
    - Through a series of prompts, the user is asked to input the required data. Depending on the schema, different types of inputs (like text and password) are supported. This interaction is facilitated by an intuitive user-interface managed by prompts.

3. **Support for Nested Objects**:
    - If the schema includes nested objects, the function handles these by recursively prompting for the inner object's properties, ensuring comprehensive data collection.

4. **Handling Conditional Schemas**:
    - Supports schemas with `oneOf` conditions, allowing users to choose among different schema options. Based on the user's selection, the appropriate subsequent inputs are requested.

5. **Default Values and Validation**:
    - The prompts respect default values defined in the schema and validate required fields, ensuring that all mandatory information is collected before generating the final JSON object.

### Enhanced Schema Loading

- **Flexible Input Sources**:
    - The project allows the schema to be provided directly as an object or through a string that could be a file path or URL. This flexibility makes it easy to integrate the schema definition from various sources.
  
- **YAML/JSON Support**:
    - The function to load the schema can parse both YAML and JSON formats, making it versatile in handling different schema definition styles.

### User Workflow

1. **Provide Schema**: The user provides a JSON schema, either as a direct JavaScript object or a string pointing to a file or URL where the schema is defined.
2. **Interactive Prompts**: Based on the schema, the user is prompted to input values. Prompts are dynamically generated to match the schema's requirements, including any custom subtype attributes.
3. **Generate JSON Object**: The user's inputs are collected and compiled into a JSON object that adheres to the supplied schema.

### Significance

This project significantly simplifies the process of generating valid JSON objects from schemas, making it especially useful for end-users who need to input structured data without manually doing so directly in JSON format. With enhanced input types and interactive guidance, it ensures that the final output is both accurate and complete, aligned with the specified schema.