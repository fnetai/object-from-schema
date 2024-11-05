import getValue from "get-value";
import setValue from "set-value";

export default class {
  #data = {};

  constructor({ data }) {
    this.#data = data;
  }

  get data() {
    return this.#data;
  }

  get(path) {
    if (!path || path === '') return this.#data;
    else return getValue(this.#data, path);
  }

  set(path, value) {
    if (!path || path === '') this.#data = value;
    else setValue(this.#data, path, value);
  }

  parentPath(path) {
    const parts = path.split(".");
    parts.pop();
    const parentPath = parts.join(".");
    return parentPath;
  }

  key(path) {
    const parts = path.split(".");
    return parts.pop();
  }

  parent(path) {
    const parentPath = this.parentPath(path);
    return parentPath ? this.get(parentPath) : null;
  }  
}