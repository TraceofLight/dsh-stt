/** Host half: exposes the configured STT API to the browser client through a local proxy on 127.0.0.1:18230. */
import z from '@deepseek-ai/schemastery'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { createProxy } from './proxy.js'

export const inject = ['credentials']

export const Config = z.object({
  baseURL: z.string().default('').volatile(),
  model: z.string().default('whisper-1').volatile(),
  apiKeyEnv: z.string().role('credential-ref').default('DSH_STT_API_KEY').volatile(),
  stopKey: z.string().default('Enter').volatile(),
})

/** Read the key value for a reference per request; an invalid reference resolves to undefined. */
function resolverFor(ctx) {
  return async (ref) => {
    try {
      return (await ctx.credentials.resolve(credentialRef(ref)))?.value
    } catch {
      return undefined
    }
  }
}

export function apply(ctx, config) {
  try {
    const proxy = createProxy({
      getConfig: () => ({
        baseURL: config.baseURL.get(),
        model: config.model.get(),
        apiKeyEnv: config.apiKeyEnv.get(),
        stopKey: config.stopKey.get(),
      }),
      resolveKey: resolverFor(ctx),
    })
    ctx.effect(() => {
      void proxy.start()
      return () => proxy.stop()
    })
  } catch (err) {
    console.warn(`[dsh-stt] failed to start (${err?.name ?? 'Error'})`)
  }
}
