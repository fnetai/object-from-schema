# @fnet/object-from-schema

The **@fnet/object-from-schema** project is designed to create a JSON object based on a provided JSON schema. This project is particularly useful in situations where you need to collect user inputs and ensure those inputs adhere to a predetermined schema, whether the schema is simple or complex.

The program has a primary function that takes a JSON schema as the parameter and returns a JSON object that conforms to the given schema. The JSON object is built by prompting the user for input with help and hints derived from the schema.

## Core Functionalities

1. **Schema-driven Object Creation**: The project uses a JSON schema to drive the creation of an object. The schema outlines the structure of the object that needs to be created and helps guide the user input.

2. **Interactive User Prompts**: Based on the JSON schema provided, the function prompts the user for input in steps. The prompts use the details provided in the schema like properties names and default values.

3. **Input Validation**: The input given by the user is validated by the function to ensure it conforms to the requirements specified in the schema. For instance, if a field is marked as required in the schema, the function will not accept an empty string.

4. **Support for Custom Attributes**: The function allows for the use of custom attributes in the schema to enhance input types. For example, adding a `subtype` of 'password' will prompt the user for password input.

5. **Handling Nested Objects**: The function can handle schemas that have nested object structures by recursively generating prompts to collect inputs.

6. **Handling Disjunction**: When the JSON schema features a `oneOf` disjunction, which indicates multiple potential acceptable schemas, the user is prompted to select one option, and input is then collected according to the chosen schema.

Through these features, @fnet/object-from-schema offers users a way to interactively build data objects that strictly adhere to specified JSON schemas, leveraging a user-friendly approach to data input and collection that can dynamically adapt to complex schema structures.