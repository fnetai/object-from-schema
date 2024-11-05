export default class {
  #parent;

  #data;
  #schema;

  #dataPath;
  #schemaPath;

  constructor({ data, schema, dataPath = '', schemaPath = '', parent }) {
    this.#data = data;
    this.#schema = schema;
    this.#dataPath = dataPath;
    this.#schemaPath = schemaPath;

    this.#parent = parent;
  }

  get actualData() {
    return this.rootData?.get(this.#dataPath);
  }

  set actualData(value) {
    this.rootData?.set(this.#dataPath, value);
  }

  get parentActualData() {
    return this.rootData?.parent(this.#dataPath);
  }

  get parent() {
    return this.#parent;
  }

  get actualSchema() {
    return this.rootSchema?.get(this.#schemaPath);
  }

  get parentActualSchema() {
    return this.rootSchema?.parent(this.#schemaPath);
  }

  get rootData() {
    return this.#data || this.parent?.rootData;
  }

  get rootSchema() {
    return this.#schema || this.parent?.rootSchema;
  }

  get dataPath() {
    return this.#dataPath;
  }

  get schemaPath() {
    return this.#schemaPath;
  }

  get schemaKey() {
    return this.rootSchema?.key(this.#schemaPath);
  }

  get dataKey() {
    return this.rootData?.key(this.#dataPath);
  }

  get hasOneOf() {
    const schema = this.actualSchema;
    schema ? Reflect.has(schema, 'oneOf') : false;
  }

  get hasAnyOf() {
    const schema = this.actualSchema;
    schema ? Reflect.has(schema, 'anyOf') : false;
  }

  get hasAllOf() {
    const schema = this.actualSchema;
    schema ? Reflect.has(schema, 'allOf') : false;
  }

  get hasProperties() {
    const schema = this.actualSchema;
    schema ? Reflect.has(schema, 'properties') : false;
  }

  get hasItems() {
    const schema = this.actualSchema;
    schema ? Reflect.has(schema, 'items') : false;
  }

  get properties() {
    return this.actualSchema?.properties;
  }

  get items() {
    return this.actualSchema?.items;
  }

  get oneOf() {
    return this.actualSchema?.oneOf;
  }

  get anyOf() {
    return this.actualSchema?.anyOf;
  }

  get allOf() {
    return this.actualSchema?.allOf;
  }

  get required() {
    return this.actualSchema?.required || [];
  }
}