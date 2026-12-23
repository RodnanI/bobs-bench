// npm run demo: start a second bench with sample results in ./data-demo.
process.env.BENCH_DATA ||= 'data-demo'
process.env.BENCH_DEMO = '1'
process.env.PORT ||= '4311'
await import('./index.js')
