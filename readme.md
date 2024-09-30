# @fnet/object-from-schema

**@fnet/object-from-schema** is a utility designed to assist users in generating structured JSON objects based on specified JSON schemas. From an end-user perspective, the tool's primary function is to enable the creation of complex and nested JSON configurations through a series of interactive prompts, which guide the user step-by-step.

### Main Purpose

The purpose of **@fnet/object-from-schema** is to simplify the process of creating JSON objects, particularly when dealing with intricate schemas that may include nested objects, optional fields, default values, and conditional structures like `oneOf`. This can be particularly useful for applications requiring user-configured settings or inputs that must conform to a specific schema format.

### Key Functionalities

- **Interactive User Prompts:** The tool prompts users interactively to enter values for each field defined in the provided JSON schema. This ensures that users provide all necessary information in the correct format.

- **Support for Nested Objects:** Users can define schemas with nested objects. The tool will handle these nested structures seamlessly, prompting for inputs at the appropriate depth within the overall JSON structure.

- **Custom Attributes:** The schema can include custom attributes such as `subtype` (e.g., for password inputs) to enhance the type of user input collected. This makes the tool flexible and adaptable for various input needs.

- **Default Values and Optional Fields:** The tool supports default values for fields and can handle optional fields, guiding users when a field can be skipped or when a default value will be used.

- **Conditional Structures (`oneOf`):** For schemas that use `oneOf` to define conditional structures, the tool lets users choose from multiple options, each with its own sub-schema, and then collects inputs according to the selected option.

### Usage Scenario

Imagine you need to configure an application's settings file that requires precise formatting and may include various nested configurations. Instead of manually writing this JSON file, you can use **@fnet/object-from-schema** to provide a schema. The tool will then guide you through filling out the necessary fields step-by-step, ensuring that the final JSON object adheres to the given schema. This interactive approach reduces the likelihood of errors and saves time, especially when dealing with complex configurations.

In summary, **@fnet/object-from-schema** empowers users to produce valid and well-structured JSON objects by providing a user-friendly, interactive means to fill out schemas. This ensures both accuracy and ease of use, making it a valuable tool for any context requiring structured JSON data input.