import type { Recipe } from '@proj-airi/core-agent'
import type { ComposerTranslation } from 'vue-i18n'

/**
 * Builds the system prompt of one run: format rules, then the identity of the run's persona.
 * The format rules come in the current language. Only listed languages load in the renderer, so every code block names its language.
 *
 * Use when:
 * - A chat run starts. Identity is read for its persona then, so history never stores it.
 */
export function composeSystemPrompt(identity: string, t: ComposerTranslation) {
  return t('base.prompt.format') + identity
}

/**
 * Prompt part of a session that is a recipe's own space. It follows the identity and stays the same for every run there, so the prefix stays cacheable.
 * The recipe reports a result to the conversation.
 */
export function composeRecipeSpacePrompt(recipe: Recipe, t: ComposerTranslation) {
  const description = recipe.description.trim()
  const purpose = description ? `${t('base.prompt.recipe.purpose', { description })}\n` : ''
  const steps = `${purpose}${t('base.prompt.recipe.steps')}\n${recipe.instructions.trim()}`
  return `\n\n${t('base.prompt.recipe.space', { name: recipe.name })}\n\n${steps}`
}
