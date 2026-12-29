/** The replacement for react-dom. */
import * as React from 'react'
import { HostTransitionContext, reconciler as R } from './client.ts'

export const version = React.version
export function createPortal(children: React.ReactNode, container: any, key?: string | null): React.ReactPortal {
  if (!container || ![1, 9, 11].includes(container.nodeType)) throw new Error('Target container is not a DOM element.')
  return R.createPortal(children, container, null, key ?? null)
}
export function flushSync<T>(fn?: () => T): T | undefined {
  if (R.isAlreadyRendering()) console.error('flushSync was called from inside a lifecycle method. React cannot flush when React is already rendering.')
  return R.flushSyncFromReconciler(fn)
}
export function unstable_batchedUpdates<A, T>(fn: (a: A) => T, a: A): T { return R.batchedUpdates(fn, a) }

const none = () => {}
export const preconnect = none, prefetchDNS = none, preinit = none, preinitModule = none, preload = none, preloadModule = none

export const useFormState = React.useActionState
export function useFormStatus() { return React.useContext(HostTransitionContext) as { pending: boolean; data: any; method: string | null; action: any } }
export function requestFormReset(form: any) { queueMicrotask(() => form.reset()) }
export { addStyleSheet } from '@dominion/dom'

export default {
  version, createPortal, flushSync, unstable_batchedUpdates, preconnect, prefetchDNS, preinit, preinitModule, preload, preloadModule,
  useFormState, useFormStatus, requestFormReset,
}
