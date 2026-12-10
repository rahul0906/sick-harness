/** Host Loader entry for the browser Models settings page and welcome notice. */
import type { Context } from '@deepseek-ai/cordis'

/**
 * Register the browser plugin without Host behavior; the Loader validates the entry's Config, and the browser face
 * receives its volatile fields.
 * @param _ctx - Host context; unused.
 */
export function apply(_ctx: Context): void {}
