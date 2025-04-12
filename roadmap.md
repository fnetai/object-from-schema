# @fnet/object-from-schema Enhancement Roadmap

This roadmap outlines the planned improvements to fully support JSON Schema in the @fnet/object-from-schema utility.

## Phase 1: Core Feature Completion

### 1.1 Basic Type Validation and Constraints

- [x] Implement string format validation (email, uri, date-time, etc.)
- [x] Add support for string constraints (minLength, maxLength, pattern)
- [x] Add support for numeric constraints (minimum, maximum, multipleOf)
- [x] Implement proper validation for all primitive types
- [x] Add support for multiple types (e.g., `type: ["string", "number"]`)

### 1.2 Array and Object Enhancements

- [x] Implement array constraints (minItems, maxItems, uniqueItems)
- [x] Add support for object constraints (minProperties, maxProperties)
- [x] Improve handling of nested arrays and objects
- [ ] Support for additionalProperties and propertyNames
- [x] Support for custom x-prompt attributes

### 1.3 Schema References

- [x] Enhance $ref resolution to handle more complex scenarios
- [x] Add support for remote references
- [x] Implement circular reference detection

## Phase 2: Advanced Features

### 2.1 Conditional Schemas

- [x] Implement if/then/else logic
- [x] Add support for dependentRequired
- [x] Add support for dependentSchemas

### 2.2 Format and Content

- [ ] Implement format validation for common formats
- [ ] Add support for custom formats
- [ ] Implement contentMediaType and contentEncoding

### 2.3 Advanced Validation

- [x] Add support for const validation
- [x] Enhance enum validation
- [x] Implement uniqueItems and pattern validation
- [ ] Implement contains validation

## Phase 3: User Experience and Edge Cases

### 3.1 Interactive Improvements

- [x] Add ability to navigate back to previous prompts
- [ ] Implement progress indicators for complex schemas
- [x] Improve display of default values and current values
- [ ] Add support for non-interactive mode (for scripting)
- [x] Support for custom prompt types via x-prompt attribute
- [x] Enhanced UI with select, multiselect, and other prompt types

### 3.2 Error Handling

- [x] Improve error messages and validation feedback
- [x] Add graceful handling of circular references
- [x] Implement better handling of invalid schemas

### 3.3 Performance Optimizations

- [x] Optimize for large schemas
- [x] Implement caching for repeated schema elements
- [x] Add lazy loading for remote references

## Phase 4: Documentation and Testing

### 4.1 Documentation

- [x] Create comprehensive API documentation
- [x] Add examples for common use cases
- [x] Document all supported schema features

### 4.2 Testing

- [ ] Create unit tests for each schema feature
- [ ] Implement integration tests for the entire flow
- [ ] Add edge case tests for complex schemas
- [ ] Perform performance testing with large schemas

## Current Focus

We have completed:

- Phase 1.1: Basic Type Validation and Constraints ✅
- Phase 1.2: Array and Object Constraints (mostly) ✅
- Phase 1.3: Schema References ✅
- Phase 2.1: Conditional Schemas ✅
- Phase 2.3: Advanced Validation (partially) ✅
- Phase 3.1: Interactive Improvements (mostly) ✅
  - Including full support for custom prompt types via x-prompt
  - Enhanced UI with select, multiselect, confirm, and other prompt types
- Phase 3.2: Error Handling ✅
- Phase 3.3: Performance Optimizations ✅
- Phase 4.1: Documentation ✅

We are currently working on:

- Phase 2.2: Format and Content
- Phase 4.2: Testing
- Remaining items from Phase 1.2 (additionalProperties and propertyNames)
- Remaining items from Phase 2.3 (contains validation)
- Remaining items from Phase 3.1 (progress indicators and non-interactive mode)
