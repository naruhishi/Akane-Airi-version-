/**
 * Returns true if the provided environment variable represents a truthy value.
 *
 * Truthy values: `true`, `t`, `yes`, `y`, `on`, `1`
 */
export function isEnvTruthy(value: string | undefined | null): boolean {
  if (value == null)
    return false
  return /^(?:1|true|t|yes|y|on)$/i.test(value.trim())
}

export function isFluxPurchaseDisabled(): boolean {
  return isEnvTruthy(import.meta.env.VITE_DISABLE_FLUX_PURCHASE)
}

/** Public web billing key for RevenueCat purchases-js. Unset means web purchase is unavailable. */
export function getRevenuecatWebKey(): string | null {
  const key = import.meta.env.VITE_REVENUECAT_WEB_KEY as string | undefined
  return key && key.trim().length > 0 ? key : null
}

/**
 * A build needs a web key and enabled Flux purchases to sell a Capacitor.
 */
export function isCapacitorAvailable(): boolean {
  return !isFluxPurchaseDisabled() && getRevenuecatWebKey() != null
}

export function isCustomProvidersDisabled(): boolean {
  return isEnvTruthy(import.meta.env.VITE_DISABLE_CUSTOM_PROVIDERS)
}

/**
 * Returns true when the build works without an AIRI account and without AIRI Cloud.
 *
 * A local-only build hides sign-in and cloud providers. It also stops analytics, error reports,
 * remote feature flags, cloud chat sync, and update checks.
 * The app build configs set `VITE_LOCAL_ONLY` to `true` when it is not set.
 */
export function isLocalOnlyBuild(): boolean {
  return isEnvTruthy(import.meta.env.VITE_LOCAL_ONLY)
}
