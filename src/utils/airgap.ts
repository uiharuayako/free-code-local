const DISABLED_EXTERNAL_HOST = '127.0.0.1'
const DISABLED_EXTERNAL_PORT = 9

export const DISABLED_EXTERNAL_ORIGIN = `http://${DISABLED_EXTERNAL_HOST}:${DISABLED_EXTERNAL_PORT}`
export const DISABLED_EXTERNAL_URL = `${DISABLED_EXTERNAL_ORIGIN}/disabled`

export function isAirgapHardeningEnabled(): boolean {
  return true
}

export function shouldBlockBundledExternalNetworking(): boolean {
  return isAirgapHardeningEnabled()
}

export function getDisabledExternalUrl(path = 'disabled'): string {
  const normalizedPath = path.replace(/^\/+/, '')
  return normalizedPath.length > 0
    ? `${DISABLED_EXTERNAL_ORIGIN}/${normalizedPath}`
    : DISABLED_EXTERNAL_ORIGIN
}

export function getAirgapBlockedMessage(feature: string): string {
  return `${feature} is disabled in this air-gapped build.`
}
