// Re-run only the inputs. Do not write the reference file, even on a match.
import { replay } from '../tests/p0/replay.mjs'
import { samples, scenario } from '../tests/p0/samples.mjs'
import { source } from '../tests/p0/source.mjs'

const cases = []
for (const input of samples.cases.map(scenario)) {
  const outputs = await replay(input)
  cases.push({ ...input, ...outputs })
}
const result = { source, room: 'demo', omittedEnvelopeFields: ['id', 'ts'], cases }
console.log(JSON.stringify(result, null, 2))
