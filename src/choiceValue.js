/**
 * From what a prompt answers to the value the schema means.
 *
 * A select or a multiselect of enquirer answers with the name of a choice, and a name is a text.
 * Two things follow that the schema does not want:
 *
 *   - `enum: [1, 2, 3]` comes back as "2", which is not an integer;
 *   - `x-prompt.choices: [{ name: "JavaScript", value: "javascript" }]` comes back as
 *     "JavaScript", which is not in the enum.
 *
 * Both are put right here, after the answer and before it is checked.
 */

/**
 * The value of a choice, by its name.
 *
 * @param {Array<string|Object>} choices - Choices as given to the prompt.
 * @param {any} answer - A name, or a list of names.
 * @returns {any} The value of the choice (or of each choice); the answer itself when no choice
 *   has that name or the choice has no value.
 */
export function valueOfChoice(choices, answer) {
  if (!Array.isArray(choices)) return answer;
  if (Array.isArray(answer)) return answer.map(item => valueOfChoice(choices, item));

  const choice = choices.find(item => item && typeof item === 'object' && item.name === answer);
  return choice && choice.value !== undefined ? choice.value : answer;
}

/**
 * The member of an enum that an answer stands for.
 *
 * @param {Array} enumValues - The `enum` of the schema.
 * @param {any} answer - The answer; a text when it comes from a select.
 * @returns {any} The member of the enum with the same text; the answer itself when there is none.
 */
export function memberOfEnum(enumValues, answer) {
  if (!Array.isArray(enumValues)) return answer;
  if (Array.isArray(answer)) return answer.map(item => memberOfEnum(enumValues, item));

  const index = enumValues.findIndex(value => String(value) === String(answer));
  return index === -1 ? answer : enumValues[index];
}
