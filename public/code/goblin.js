// Goblin 0.51.26, the browser build that Sheriff Cloud ships in its goblin_repl glam. To update it, replace goblin_wasm.js and the gzipped .wasm beside it.
import init, { GoblinRepl } from './goblin_wasm.js'

const file = await fetch(new URL('./goblin_wasm_bg.wasm.gz', import.meta.url))
if (!file.ok) throw new Error(`Goblin could not be loaded (${file.status})`)
await init({ module_or_path: await new Response(file.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() })
const goblin = new GoblinRepl()

self.onmessage = ({ data: { id, codes } }) => {
  postMessage({ id, started: true })
  postMessage({ id, results: codes.map(code => {
    const output = code.trim() ? goblin.run(code).trimEnd() : ''
    const failed = /^(?:error|compile error|runtime error):/i.test(output)
    // Goblin reports a block that is not closed yet as a surprise at the end of the file.
    return { output, failed, unfinished: failed && output.includes('EOF') }
  }) })
}
postMessage({ ready: true })
