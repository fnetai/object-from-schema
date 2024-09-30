# @fnet/object-from-schema

### Overview
The **@fnet/object-from-schema** project is designed to assist users in generating or updating JSON objects based on a specified JSON schema. This capability is particularly crucial when dealing with configuration files or setting up structured data that conforms to predefined formats.

### Main Purpose
The primary purpose of this project is to offer an interactive way to create a JSON object that aligns with a provided schema. It achieves this through a series of user prompts that collect necessary data, ensuring that the final object adheres to predefined requirements, default values, and types. Optionally, it can also use an existing reference object as a basis, incorporating those values as defaults where applicable.

### Key Functionalities

1. **JSON Schema Parsing and Loading**
   - Users can provide a JSON schema that defines the structure and constraints of the JSON object they wish to create.
   - This schema can be loaded from various sources, including direct objects, file paths, or URLs.

2. **Reference Object Integration**
   - If a reference object is provided, it serves as a foundation by supplying default values where applicable, streamlining the user input process.

3. **Recursive Input Collection**
   - Handles nested objects and complex schema constructs such as `oneOf`, which allows users to select from multiple schema options.
   - Ensures that all required fields are addressed and validated, guiding users through the schema step-by-step.

4. **User-friendly Prompts**
   - Utilizes interactive prompts to collect user input, automatically generating questions based on the schema's structure and any specified descriptions.
   - Supports enhanced input types, such as distinguishing between regular text fields and secure password inputs.

5. **Default Values and Validation**
   - Incorporates default values specified within the schema or reference object, limiting the need for redundant user input.
   - Validates required fields to ensure completeness and correctness of the input.

### User Experience
From an end-user perspective, the **@fnet/object-from-schema** tool simplifies the often complex task of creating JSON objects that conform to specific schema rules. By guiding users through a series of prompts and leveraging available default values, it minimizes error and ensures compliance with the defined structure.

### Significance
This project is significant for developers and system administrators who often need to generate or update configuration and data files that must adhere to strict formats. The interactive nature of the tool reduces the likelihood of errors, enhances productivity, and ensures that the resulting JSON objects are both valid and correctly structured.

In summary, **@fnet/object-from-schema** provides an efficient, user-friendly solution for generating JSON objects based on given schemas, making it a valuable tool for anyone working extensively with JSON data and schemas.