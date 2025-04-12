import fnetPrompt from '@fnet/prompt';

/**
 * A manager for handling interactive prompts with navigation capabilities.
 * Allows users to go back to previous prompts and change their answers.
 */
export default class PromptManager {
  constructor() {
    this.history = [];
    this.currentIndex = -1;
    this.results = {};
  }

  /**
   * Adds a prompt to the history.
   * 
   * @param {Object} prompt - The prompt configuration.
   * @param {string} prompt.name - The name of the prompt.
   * @param {string} prompt.message - The message to display.
   * @param {string} [prompt.type] - The type of prompt.
   * @param {any} [prompt.initial] - The initial value.
   * @param {Function} [prompt.validate] - The validation function.
   * @param {Array} [prompt.choices] - The choices for select prompts.
   */
  addPrompt(prompt) {
    this.history.push(prompt);
  }

  /**
   * Runs the prompts in sequence, allowing navigation.
   * 
   * @returns {Promise<Object>} The collected results.
   */
  async run() {
    this.currentIndex = 0;
    
    while (this.currentIndex < this.history.length) {
      const prompt = this.history[this.currentIndex];
      
      // Add navigation options
      const navigationPrompt = {
        ...prompt,
        footer: this.getNavigationFooter()
      };
      
      // Run the prompt
      const result = await fnetPrompt([navigationPrompt]);
      
      // Check for navigation commands
      const value = result[prompt.name];
      
      if (value === '__back' && this.currentIndex > 0) {
        this.currentIndex--;
        continue;
      }
      
      if (value === '__skip' && !prompt.required) {
        this.results[prompt.name] = undefined;
        this.currentIndex++;
        continue;
      }
      
      // Store the result and move forward
      this.results[prompt.name] = value;
      this.currentIndex++;
    }
    
    return this.results;
  }

  /**
   * Gets the navigation footer to display with prompts.
   * 
   * @returns {string} The navigation footer.
   */
  getNavigationFooter() {
    let footer = '';
    
    if (this.currentIndex > 0) {
      footer += 'Type "__back" to go back to the previous prompt. ';
    }
    
    if (!this.history[this.currentIndex]?.required) {
      footer += 'Type "__skip" to skip this prompt. ';
    }
    
    return footer;
  }

  /**
   * Resets the prompt manager.
   */
  reset() {
    this.history = [];
    this.currentIndex = -1;
    this.results = {};
  }
}
