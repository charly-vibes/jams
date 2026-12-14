# vendored tambor

This is a copy of `@charly-vibes/tambor`'s build output (`dist/`, without
`*.d.ts` and test files), imported directly as plain ESM by relative path —
no bundler, no import map, no npm install.

- Source: <https://github.com/charly-vibes/tambor> (built from the local
  checkout, `npm run build`, dist newer than src at vendoring time;
  corresponds to the 0.2.0 line)
- License: Apache-2.0
- Refresh: `rsync -a --exclude='*.d.ts' --exclude='*.test.mjs' \
  ../tambor/dist/ vendor/tambor/` (adjust the source path to your local
  tambor checkout)

Subpaths used by `main.js`: `effects/dispatch`, `components/textarea/*`,
`views/{nodes,layout}`, `ui/ambient-theme`, `render/dom`,
`interop/domhost`, `spa/{font,mount-wire,surface-input,extent,focus,mount-debug}`.
