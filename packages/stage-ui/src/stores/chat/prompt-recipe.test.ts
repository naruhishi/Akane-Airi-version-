import type { ComposerTranslation, NamedValue } from 'vue-i18n'

import en from '@proj-airi/i18n/locales/en'
import es from '@proj-airi/i18n/locales/es'

import { describe, expect, it } from 'vitest'
import { createI18n } from 'vue-i18n'

import { composeRecipeSpacePrompt, composeSystemPrompt } from './prompt-recipe'

/** Renders the real messages. The prompt builders take the untyped translator that `useI18n()` gives the app. */
function translatorFor(locale: string) {
  const { t } = createI18n({ legacy: false, locale, fallbackLocale: 'en', messages: { en, es } }).global
  return ((key: string, named: NamedValue = {}) => t(key, named)) as ComposerTranslation
}

const t = translatorFor('en')
const tEs = translatorFor('es')

describe('chat prompt recipe', () => {
  // https://github.com/moeru-ai/airi/discussions/2239
  it('adds the AIRI chat math syntax before the identity', () => {
    const content = composeSystemPrompt('You are AIRI.', t)

    expect(content).toContain('Use $$...$$ for inline math.')
    expect(content).toContain('Use a separate multiline $$ block for each display equation.')
    expect(content).toContain('Use a latex fence for a list of independent one-line equations.')
    expect(content).toContain('Use a math fence for one multiline equation or LaTeX environment.')
    expect(content).toContain('Do not use single dollar signs as math delimiters.')
    expect(content).not.toContain('eg: $ x^3 $')
    expect(content.endsWith('You are AIRI.')).toBe(true)
  })
  // A recipe runs in its own session, so its steps join that session's prefix and never the conversation's.
  it('describes a task recipe space', () => {
    const recipe = { id: 'user:look', name: 'Look', description: '', instructions: 'Read the screen slot.', keywords: [], source: 'user' as const, enabled: true, approved: true }

    expect(composeRecipeSpacePrompt(recipe, t)).toContain('Your reply is the recipe\'s result')
    expect(composeRecipeSpacePrompt(recipe, t)).toContain('Recipe steps:\nRead the screen slot.')
    // The steps can leave each run to the model, so they come after the recipe's purpose.
    expect(composeRecipeSpacePrompt({ ...recipe, description: 'Checks on the owner late at night.' }, t))
      .toContain('Purpose: Checks on the owner late at night.\nRecipe steps:\nRead the screen slot.')
  })

  // A Spanish user must not get an English frame around a Spanish reply.
  it('writes the frame in the current language', () => {
    const recipe = { id: 'user:look', name: 'Mirar', description: 'Revisa la pantalla.', instructions: 'Lee la pantalla.', keywords: [], source: 'user' as const, enabled: true, approved: true }

    expect(composeSystemPrompt('Eres Iru.', tEs)).toContain('No uses un solo signo de dólar como delimitador matemático.')
    expect(composeSystemPrompt('Eres Iru.', tEs)).not.toContain('Use $$...$$ for inline math.')
    expect(composeRecipeSpacePrompt(recipe, tEs)).toContain('Ejecutas la receta "Mirar"')
    expect(composeRecipeSpacePrompt(recipe, tEs)).toContain('Propósito: Revisa la pantalla.\nPasos de la receta:\nLee la pantalla.')
  })
})
