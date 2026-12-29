import {strict as assert} from 'node:assert'
import {parameterLabel} from '../src/model-library/parameterLabel.ts'

// Synthetic display names only. No weights, registry or engine needed.
for (const [name, total, active] of [
  ['95B-A7B', '95B', '7B'],
  ['Example-22b-a2.5b-GPTQ-NVFP4.basalt', '22B', '2.5B'],
  ['Example_30B_A3B_Q4_K_M.gguf', '30B', '3B'],
  ['Example 1.5B A250M', '1.5B', '250M'],
  ['Glimmer-1.5-30B-Uncensored-gptq-NVFP4.basalt', '30B'],
  ['Qwen3VL-4B-Instruct-Q4_K_M.gguf', '4B'],
  ['qwen2.5-0.5b-instruct-q4_k_m.gguf', '0.5B'],
  ['smollm2-360m-instruct-q8_0.gguf', '360M'],
  ['model:1.5b', '1.5B'],
  ['family-7B-GGUF/model-7b.Q8_0.gguf', '7B'],
  ['model-4B · 2800 MB · 12GB', '4B'],
  ['family-95B-A7B/95b-a7b', '95B', '7B'],
]) {
  assert.deepEqual(parameterLabel(name), active ? {total,active} : {total}, name)
}

for (const name of [
  '', 'Glimmer 1.5', 'Q4_K_M', 'NVFP4-8bit', 'demo-12GB-390MB', '16GiB 900MiB', 'A7B',
  'MoE-8x7B', '8 × 7b', 'MoE 8 x 7B', '7B x 8', 'Mix-8x7B-47B', '8x22B-A7B',
  'Example3B', 'model-1.2.3B', 'v1.5B', '12,500M', '0B', '0005M', '0.0B', '-7B',
  '999999999B', '30B-A31B', '360M-A1B', '95B-A0B', '95B-A7GB', '95B-A7',
  '22B-A2.5B-A1B', '95B-A7B/95B-A8B', 'model-7B-or-13B', '4B-360M',
]) {
  assert.equal(parameterLabel(name), undefined, name)
}
console.log('PASS model parameter labels')
