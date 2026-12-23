// npm run sync: refresh the model catalog from the command line.
import { runSync, catalog } from './catalog/index.js'

const started = Date.now()
const result = await runSync('cli')
const { list } = catalog()
const last = result.last
console.log(`Sync ${last.status} in ${((Date.now() - started) / 1000).toFixed(1)} s`)
console.log(`Artificial Analysis: ${last.aaCount ?? 'failed'} models via ${last.aaMode ?? '-'}`)
console.log(`Arena: ${last.arenaCount ?? 'failed'} leaderboard entries`)
console.log(`Catalog: ${list.length} releases`)
if (last.message) console.log('Notes:\n  ' + last.message.split('\n').join('\n  '))
if (last.newModels.length) console.log('New: ' + last.newModels.join(', '))
for (const r of list.slice(0, 12)) {
  const s = r.summary
  console.log(
    `  ${r.name.padEnd(28)} ${String(r.creator).padEnd(10)} ${String(r.releaseDate ?? '').padEnd(10)}  II ${s.intelligence?.toFixed(1) ?? '  - '}  $/task ${s.costPerTask?.toFixed(2) ?? '-'}  text ${s.arenaText?.toFixed(0) ?? '-'}  code ${s.arenaWebdev?.toFixed(0) ?? '-'}  variants ${r.variants.length}`
  )
}
