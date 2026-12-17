// Who runs the app and how to reach them, from the deployment's settings (.env).
export const OPERATOR = (import.meta.env.VITE_OPERATOR_NAME ?? '').trim() || 'the Labada team'
export const CONTACT = (import.meta.env.VITE_UPGRADE_CONTACT ?? '').trim()
